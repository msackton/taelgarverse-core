import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {parseNote} from '../src/content-store.mjs';
import {createEventIndex,parseEvents,queryEvents} from '../src/events.mjs';
import {collectEventSources,extractEventSource} from '../src/event-sources.mjs';
import {compileEvents} from '../scripts/compile-events.mjs';
import {headerFixture} from './helpers/header-fixture.mjs';
import {data as calendarDefinitions} from './helpers/calendar.mjs';
import {eventCalendarRuntime} from '../src/event-time.mjs';

const note=(id,source)=>({id,note:parseNote(source)});
const registry={campaigns:{frontier:{code:'dufr',name:'Dunmari Frontier',aliases:['Frontier']},adder:{code:'adma',name:'Addermarch'}}};
const subject=note('People/Visitor.md','---\ntags: [person]\nknownTo: [dufr]\nborn: 1740\nwhereabouts: [{type: home, location: Haven, start: 1741}]\n---\n- (DR:: 1742), fall: Visited the *old house*.');
const war=note('Elsewhere/War.md','---\ntags: [event]\nDR: 1740-10\nDR_end: 1742-06-15\nsummary: The conflict ends.\n---\n- (DR:: 1740): The war starts.');
const session=note('Records/Recap.md','---\ntags: [session-note]\ncampaign: Dunmari Frontier\nDR: 1741-02-03\n---\n- (DR:: 1741-02-03), evening: Group arrives.');
const other=note('People/Stranger.md','---\ntags: [person]\nknownTo: []\n---\n- (DR:: 1741): The stranger arrives.');
const self=note('Timeline.md','---\nDR: 1740\n---\nSelf.');
const draft=note('Records/_generated/Draft.md','---\ntags: [event]\nDR: 1740\n---\nDraft.');
const entries=[subject,war,session,other,self,draft];
const {runtime}=headerFixture({baseNotes:Object.fromEntries(entries.map(({id,note})=>[id,note.metadata])),campaignRegistry:registry});
const index=createEventIndex(collectEventSources(entries));
const run=(options='',extra={})=>queryEvents(index,runtime,parseEvents('yearStart: 1740\nyearEnd: 1742\n'+options),
  {sourcePath:self.id,date:'1742-12-31',...extra});

test('event source selectors combine fields, allow alternatives and take exclusions before row generation',()=>{
  const selected=run('sources:\n  - {type: event}\n  - {type: person, knownTo: Frontier}\n  - {folder: People, note: Visitor}\nincludeLifecycle: true\nincludeTravel: true');
  assert.deepEqual(new Set(selected.map(row=>row.path)),new Set([war.id,subject.id]));
  assert.deepEqual(selected.filter(row=>row.path===subject.id).map(row=>row.kind),['start','travel','inline']);
  assert.match(selected.find(row=>row.kind==='travel').text,/moved to Haven/);
  assert.equal(run('sources: [{type: event, knownTo: dufr}]').length,0);
  assert.equal(run('sources: [{type: session-note, campaign: dufr}]').length,2);
  assert.deepEqual(new Set(run('excludeSources: [{type: person}]').map(row=>row.path)),new Set([war.id,session.id]));
  assert.throws(()=>run('sources: [{knownTo: bogus}]'),/Unknown campaign/);
  assert.throws(()=>parseEvents('yearStart: 1740\nincludeTravel: yes'),/must be true or false/);
});

test('dated bullets keep uncertainty, ranges, qualifiers, and eligibility without interpreting hidden prose or code',()=>{
  const source=note('History/Chronicle.md',`---
tags: [background]
---
- ((DR:: 1740)), fall: Some *history*.
  - (DR:: 1740-06-15) to ((DR_end:: 1740-07)): [[Another|another event]].
- Narrative with \`(DR:: 1740)\` code.
- A normal row (DR:: 1740). %% local comment %%
- (DR:: 1740 to 1741): An explicit range.

%%^Campaign:dufr%%
- [DR:: 1740-12-31] Campaign row.
%%^End%%
%%^Date:1741b%%
- (DR:: 1740) Before row.
%%^End%%
%%^Campaign:none%%
- (DR:: 1740) Private row.
%%^End%%
%%^Lint%%
- (DR:: 1740) Editorial row.
%%^End%%
%%
- (DR:: 1740) Ordinary comment row.
%%
<!--
- (DR:: 1740) HTML comment row.
-->
\`\`\`md
- (DR:: 1740) Example.
\`\`\`
`);
  const record=extractEventSource(source.id,source.note);
  assert.deepEqual(record.warnings,[]);
  assert.equal(record.rows.length,7);
  assert.equal(record.rows.find(row=>row.text==='Some *history*.').label,'(DR 1740), fall');
  const nested=record.rows.find(row=>row.text.includes('another event'));
  assert.equal(nested.label,'June 15th, 1740 - (July 1740)');
  assert.equal(nested.end,17400731);
  assert.equal(nested.line,5);
  assert.ok(record.rows.some(row=>row.text==='A normal row.'));
  const history=headerFixture({baseNotes:{[source.id]:source.note.metadata},campaignRegistry:registry}).runtime;
  const data=createEventIndex(collectEventSources([source])),options=parseEvents('yearStart: 1740\nyearEnd: 1741');
  const view=(date,campaigns=[],dm=false)=>queryEvents(data,history,options,{date,context:{date,campaigns,dm}}).map(row=>row.text);
  assert.deepEqual(view('1740-06-30'),[]);
  assert.match(view('1740-12-31').join(),/Before row/);
  assert.doesNotMatch(view('1740-12-31').join(),/Campaign row|Private row|explicit range/);
  assert.match(view('1741-12-31',['dufr'],true).join(),/Campaign row.*Private row|Private row.*Campaign row/);
  assert.match(view('1741-12-31').join(),/An explicit range/);
  assert.doesNotMatch(view('1741-12-31').join(),/Before row/);
});

test('publication caches extracted notes and invalidates changes or removed paths',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'taelgar-events-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const cache=path.join(dir,'notes.json');
  const first=compileEvents({entries:[subject,war]},cache);
  assert.deepEqual(compileEvents({entries:[subject,war]},cache),first);
  const changed={...subject,note:{...subject.note,body:'- (DR:: 1743): Updated.'}};
  const next=compileEvents({entries:[changed]},cache);
  assert.deepEqual(next.notes.map(([id])=>id),[subject.id]);
  assert.equal(next.notes[0][1].find(row=>row.kind==='inline').text,'Updated.');
  assert.deepEqual(JSON.parse(fs.readFileSync(cache,'utf8')).notes.map(([id])=>id),[subject.id]);
});

test('publication refreshes rules edited in YAML and dates resolved against a new calendar revision',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'taelgar-rule-cache-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const cache=path.join(dir,'cache.json');
  const file=day=>note('History/Record.md','---\ncalendarEvents: [{annual: {calendar: DR, start: YR-07-'+day+'}}]\n---\n- (CY:: 5881-01-01) Arrival.');
  const compile=(day,definitions)=>compileEvents({entries:[file(day)]},cache,definitions);
  const first=compile('08',calendarDefinitions),second=compile('09',calendarDefinitions);
  assert.equal(first.calendarNotes[0].metadata.calendarEvents[0].annual.start,'YR-07-08');
  assert.equal(second.calendarNotes[0].metadata.calendarEvents[0].annual.start,'YR-07-09');
  const adjusted=structuredClone(calendarDefinitions);
  adjusted.calendars.DR.anchor.date='1748-03-18';
  assert.equal(second.notes[0][1][0].start,17480317);
  assert.equal(compile('09',adjusted).notes[0][1][0].start,17480318);
});

test('a v1 published event table still reads its saved date label and selected-calendar projection',()=>{
  const id='History/Record.md',snapshot=headerFixture({baseNotes:{[id]:{}}}).runtime;
  const data={version:1,calendarDefinitions,notes:[[id,[{kind:'inline',text:'Recorded.',
    start:17491116,end:17491116,precision:'day',sort:638704,label:'November 16th, 1749'}]]]};
  const run=options=>queryEvents(createEventIndex(data),snapshot,parseEvents('yearStart: 1749\n'+options),{date:'1750-01-01'});
  assert.equal(run('')[0].displayDate,'November 16th, 1749');
  assert.equal(run('dateCalendar: DN')[0].displayDate,'Nayan 192 · November 1');
});

function calendarQuery(files) {
  const calendar=eventCalendarRuntime(calendarDefinitions);
  const entries=Object.entries(files).map(([id,source])=>note(id,source));
  const snapshot=headerFixture({baseNotes:Object.fromEntries(entries.map(e=>[e.id,e.note.metadata]))}).runtime;
  const data=collectEventSources(entries,undefined,calendar);
  const index=createEventIndex({...data,calendarDefinitions},calendar);
  return (options,extra={})=>queryEvents(index,snapshot,parseEvents(options),{date:'1750-01-01',...extra});
}

test('DR and explicit one-offs share default dates, cross-calendar deduplication, and source selection',()=>{
  const query=calendarQuery({
    'Dates/Short.md':'---\ntags: [event]\nDR: 1749-11-16\n---',
    'Dates/Long.md':'---\ncalendarEvents: [{once: {calendar: DN, start: "Nayan 192-11-01"}}]\n---',
    'Dates/Both.md':'---\nDR: 1749-11-16\ncalendarEvents: [{name: Refined, once: {calendar: CY, start: "5882-04-26"}}]\n---',
    'Dates/Year.md':'---\ncalendarEvents: [{once: {calendar: CY, start: "3902"}}]\n---',
  });
  const rows=query('from: DN Nayan 192-11-01');
  assert.deepEqual(rows.map(row=>row.file).sort(),['Both','Long','Short']);
  assert.deepEqual(new Set(rows.map(row=>row.displayDate)),new Set(['November 16th, 1749']));
  assert.match(rows.find(row=>row.file==='Both').text,/Refined/);
  const ancient=query('from: CY 3902\nsources: [{folder: Dates}]');
  assert.equal(ancient.length,1);
  assert.equal(ancient[0].displayDate,'CY 3902');
  assert.match(ancient[0].dateNotice,/No certain DR date/);
});

test('only requested recurring types appear and a visible dependency can live outside the selected source',()=>{
  const query=calendarQuery({
    'Sky/Anchor.md':'---\ncalendarEvents: [{id: spring, kind: solar, annual: {calendar: DR, start: YR-03-21}}]\n---',
    'Holidays/Feast.md':'---\ncalendarEvents: [{lunar: {phase: full, from: spring, start: {sunset: 2}, durationDays: 2}}]\n---',
    'Holidays/Fixed.md':'---\ncalendarEvents: [{annual: {calendar: DR, start: YR-07-21}}]\n---',
  });
  const block='yearStart: 1749\nsources: [{folder: Holidays}]';
  assert.equal(query(block).length,0);
  assert.deepEqual(query(block+'\nincludeRecurring: [lunar]').map(row=>row.file),['Feast']);
  assert.deepEqual(query(block+'\nincludeRecurring: [annual]').map(row=>row.file),['Fixed']);
  assert.equal(query(block+'\nincludeRecurring: true').length,2);
  assert.equal(query(block+'\nincludeRecurring: [lunar]',{visible:path=>!path.startsWith('Sky/')}).length,0);
  assert.throws(()=>parseEvents(block+'\nincludeRecurring: [once]'),/annual, lunar/);
});

test('lifecycle selection uses possible dates, an independent reader ceiling, and stable whereabouts',()=>{
  const query=calendarQuery({
    'People/Stable.md':'---\ntags: [person]\nborn: 1662\nwhereabouts: Home\n---',
    'People/Moving.md':'---\ntags: [person]\nborn: 1662\nwhereabouts: [{type: home, location: Here}, {type: home, location: Elsewhere, start: 1662-04-01, end: 1662-04-15}]\n---',
    'People/Unknown.md':'---\ntags: [person]\ndied: "0001"\n---',
    'Events/Day.md':'---\nDR: 1662-07-01\n---',
  });
  const block='from: DR 1662-06\nincludeLifecycle: [born]';
  const rows=query(block);
  assert.deepEqual(rows.map(row=>row.file),['Moving','Stable']);
  assert.doesNotMatch(rows[0].text,/Here|Elsewhere/);
  assert.match(rows[1].text,/Home/);
  assert.equal(query(block,{context:{date:'1662-06-30',campaigns:[]}}).length,0);
  assert.equal(query('from: 1\nthrough: 1662\nincludeLifecycle: [died]').length,1);
});

test('lifecycle selectors on mixed notes describe the individual source field',()=>{
  const query=calendarQuery({'People/Mixed.md':'---\ntags: [person]\nborn: 1662\ncreated: 1663\ndied: 1700\ndestroyed: 1701\ndisplayDefaults: {endStatus: passed away}\n---'});
  const find=field=>query('from: 1662\nthrough: 1701\nincludeLifecycle: ['+field+']')[0].text;
  assert.match(find('born'),/born/);
  assert.match(find('created'),/created/);
  assert.match(find('died'),/passed away/);
  assert.match(find('destroyed'),/destroyed/);
});
