import test from 'node:test';
import assert from 'node:assert/strict';
import {parseNote} from '../src/content-store.mjs';
import {collectEventSources,extractEventSource} from '../src/event-sources.mjs';
import {eventCalendarRuntime} from '../src/event-time.mjs';
import {renderInlineDates,scanInlineDates} from '../src/inline-dates.mjs';
import {data} from './helpers/calendar.mjs';

const definitions=structuredClone(data);
definitions.calendars.TEST={...definitions.calendars.CY,anchor:{date:'0001-01-01',equals:{calendar:'CY',date:'0001-01-01'}}};
const context=eventCalendarRuntime(definitions);
const extract=source=>extractEventSource('History/Chronicle.md',parseNote(source),context);

test('date keys follow the active registry and inline display leaves event identity alone',()=>{
  const source=[
    'The feast fell on (DN:: Nayan 192-11-01){as=DR format=long}.',
    '- [TEST:: 3902]: A record before DR.',
    '- (DR:: 1748-03-17){as=CY format=short}: An anniversary.',
    '- (SR:: 7-02-02 09:00 Robert I): A meeting.',
    '- (recharge:: mirror) A mechanical note.',
  ].join('\n');
  const record=extract(source);
  assert.deepEqual(record.warnings,[]);
  assert.deepEqual(record.rows.map(row=>[row.time.first.calendar,row.text]),[
    ['TEST','A record before DR.'],['DR','An anniversary.'],['SR','A meeting.']]);
  assert.equal(record.rows[0].start,undefined);
  assert.equal(record.rows[1].start,17480317);
  assert.equal(record.rows[2].time.first.precision,'hour');
  assert.equal(renderInlineDates(source.split('\n')[0],context),'The feast fell on November 16, 1749 DR.');
  assert.equal(renderInlineDates('((DR:: 1749-03-17)) and (CY::3902){as=DR}',context),'(Mar 17, 1749 DR) and CY 3902 (DR unavailable)');
});

test('malformed and unknown inline events carry source lines and omit the entire affected row',()=>{
  const record=extract([
    '---','name: Chronicle','---',
    '- (DR:: 1719-03-12) - (DR:: 1719-03-18): Two starts.',
    '- (XX:: 1690): Unregistered start.',
    '- (DR:: 1720-02): Begin,','  (XX_end:: 1800): Invalid end.',
    '- (DR:: 1709-06) to (DR_end:: 1709-08): The raid.',
    '- (DR:: 1749-07-01) (recharge:: mirror): Kept.',
    '- (DR:: 1748-02-30) Invalid day.',
    '- (DR:: 1749-04-01){as=ZZ} Unknown display calendar.',
    '%%^Campaign:none%%','- ((ZZ:: 1749)): Restricted.','%%^End%%',
    '%%','- (XX:: 1749): Editorial.','%%',
    '~~~md','- (XX:: 1749): Example.','~~~',
  ].join('\n'));
  assert.deepEqual(record.rows.map(row=>row.text),['The raid.','(recharge:: mirror): Kept.']);
  assert.deepEqual(record.diagnostics.map(({line,code})=>[line,code]),[
    [4,'duplicate-start'],[5,'unknown-calendar'],[7,'unknown-calendar'],[10,'invalid-inline-date'],
    [11,'unknown-calendar'],[13,'unknown-calendar']]);
  assert.deepEqual(record.diagnostics.at(-1).when,[{campaign:'none'}]);
  assert.ok(record.diagnostics.every(issue=>issue.path==='History/Chronicle.md'));
  const warnings=[];
  assert.equal(renderInlineDates('(XX:: 1690)',context,{warn:issue=>warnings.push(issue)}),'(XX:: 1690)');
  assert.match(warnings[0],/Unknown calendar/);
});

test('legacy fields, source exclusion and mixed endpoint calendars preserve authored precision',()=>{
  const record=extract([
    '- ((DR:: 1740)), fall: Visited.',
    '- (DR:: 1740 to 1741): Town rebuilt.',
    '- DR:: 1749-5-2 Dawn: News arrived.',
    '- (DR:: 1749-11-16) [DN_end:: Nayan 192-11-02]: Spanned two days.',
    '- (CY:: 5192): The plague.',
    '- (DR:: 1749): `(XX:: 1700)` is literal.',
    '- ((DR:: 1209) - (DR_end:: 1211)): Tentative reign.',
  ].join('\n'));
  assert.deepEqual(record.warnings,[]);
  const [visit,rebuilt,news,span,plague]=record.rows;
  assert.equal(visit.label,'(DR 1740), fall');
  assert.equal(rebuilt.time.last.precision,'year');
  assert.equal(news.start,17490502);
  assert.equal(news.qualifier,'Dawn');
  assert.equal(span.time.last.calendar,'DN');
  assert.deepEqual([span.start,span.end],[17491116,17491117]);
  assert.equal(plague.time.first.precision,'year');
  assert.equal(plague.time.last,undefined);
  assert.equal(record.rows.at(-1).label,'(DR 1209) - (DR 1211)');
});

test('date extraction distinguishes typed lifecycle, movement, and note dates and retains agenda inputs',()=>{
  const n=parseNote(['---','name: An archive','DR: 1749-01-25','born: 1718','died: "0001"',
    'whereabouts: [{location: One, start: 9999}, {location: Two, start: "1748-01"}]',
    'calendarEvents: [{once: {calendar: DN, start: "Nayan 192-01-03"}}]','---',''].join('\n'));
  const compiled=collectEventSources([{id:'Events/A.md',note:n},{id:'_DM_/Hidden.md',note:n}],undefined,context);
  assert.deepEqual(compiled.diagnostics,[]);
  const rows=compiled.notes[0][1];
  assert.deepEqual(rows.map(r=>[r.kind,r.field]),[['note','DR'],['start','born'],['travel','whereabouts[2].start']]);
  assert.deepEqual([rows[1].start,rows[1].end],[17180101,17181231]);
  assert.equal(compiled.calendarNotes.length,1);
  assert.equal(compiled.calendarNotes[0].metadata.DR,'1749-01-25');
  assert.equal(extract('---\nDR: 1740\nDR_end: 1742\n---\n').rows.length,1);
  assert.equal(scanInlineDates('(recharge:: mirror)',context).length,0);
});

test('prose diagnostics preserve malformed ranges and independent dates remain translatable',()=>{
  const pair='(DR:: 1748-03-17){as=CY} to [DR:: 1748-03-20]';
  const sentence='The vigil lasted from '+pair+'.';
  const independent='She left (DR:: 1748-03-17){as=CY} and returned on (DR:: 1748-03-20).';
  const warnings=[];
  assert.equal(renderInlineDates(sentence,context,{warn:warning=>warnings.push(warning)}),sentence);
  assert.equal(warnings.length,1);
  assert.equal(renderInlineDates(independent,context),'She left CY 5881-01-01 and returned on Mar 20, 1748 DR.');
  const record=extract([
    '> [!info] Session summary','> *Featuring: the company*',
    '> *In Taelgar: '+pair+'*',
    '> Related context. '+sentence,
    '',independent,'',sentence,
    '','%%^Campaign:none%%','A year in an unknown reckoning (ZZ:: 48).','%%^End%%',
  ].join('\n'));
  assert.deepEqual(record.rows,[]);
  assert.deepEqual(record.diagnostics.map(({line,code,value})=>[line,code,value]),[
    [3,'duplicate-start',pair],[4,'duplicate-start',pair],[8,'duplicate-start',pair],[11,'unknown-calendar','(ZZ:: 48)']]);
  assert.deepEqual(record.diagnostics.map(issue=>issue.section),['Session header',undefined,undefined,undefined]);
  assert.deepEqual(record.diagnostics.at(-1).when,[{campaign:'none'}]);
  assert.equal(extract('> [!info] Elsewhere\n> *In Taelgar: '+pair+'*').diagnostics[0].line,2);
  const marked=extract('The vigil lasted from **(DR:: 1748)** through _(DR:: 1749)_.\n\n(DR:: 1748) to `another record` (DR:: 1749).');
  assert.deepEqual(marked.diagnostics.map(issue=>issue.code),['duplicate-start']);
});

test('registry IDs have documented uppercase spelling and lowercase Dataview fields remain plain metadata',()=>{
  for(const bad of ['test','Test']) {
    const invalid=structuredClone(definitions);
    invalid.calendars[bad]=invalid.calendars.TEST;
    assert.throws(()=>eventCalendarRuntime(invalid),/Invalid calendar ID/);
  }
  const record=extract('An example (cY:: 4000); another [dr_end:: 1500]. A plain field (recharge:: mirror).');
  assert.deepEqual(record.diagnostics.map(({code,value})=>[code,value]),[
    ['unknown-calendar','(cY:: 4000)'],['unknown-calendar','[dr_end:: 1500]']]);
  assert.match(record.diagnostics[0].message,/Use CY/);
});
