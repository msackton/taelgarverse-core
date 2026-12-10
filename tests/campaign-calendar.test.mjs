import test from 'node:test';
import assert from 'node:assert/strict';
import {Contexts} from '../src/contexts.mjs';
import {calendarContext} from '../src/campaign-calendar-context.mjs';
import {createCampaignCalendar,calendarSourcePath} from '../src/campaign-calendar.mjs';
import {createCalendarBackend} from '../src/calendar-engine.mjs';
import {backend,data} from './helpers/calendar.mjs';

const civil=createCampaignCalendar(backend,data);
const registry={campaigns:{alpha:{name:'Alpha',code:'a',aliases:['Campaign A'],campaignRoot:'Campaigns/A'},beta:{name:'Beta',code:'b',campaignRoot:'Campaigns/B'}}};
const note=(path,metadata={})=>({path,metadata});
const session=(path,metadata={})=>note(path,{tags:['session-note'],campaign:'Alpha',DR:'1748-07-01',realWorldDate:'2025-01-01',sessionNumber:1,...metadata});

test('weekday columns agree with both vault session anchors across 34 no-leap years',()=>{
  assert.equal(civil.weekday(civil.parseDate('1715-05-02').start),0);
  assert.equal(civil.weekday(civil.parseDate('1749-04-18').start),6);
  assert.equal(civil.weekday(civil.parseDate('1748-07-21').start),1);
  const feb=civil.month(1748,2);assert.equal(feb.days,28);
  assert.equal(civil.dateString(feb.endExclusive),'1748-03-01');
});

test('the calendar uses website session ranking, aliases and latest session end date',()=>{
  const notes=[session('Campaigns/A/Old.md',{DR:'1750-01-01'}),session('Campaigns/A/New.md',{campaign:'Campaign A',realWorldDate:'2026-01-01',DR:'1748-07-19',DR_end:'1748-07-23'}),
    session('Campaigns/A/Hidden.md',{realWorldDate:'2025-01-01',DR:'1748-07-01',excludePublish:['all']}),
    session('Campaigns/B/B.md',{campaign:'Beta',DR:'1715-05-02'}),session('_tools/Templates/Session.md',{realWorldDate:'zzz',DR:null}),session('Worldbuilding/Session.md',{realWorldDate:'zzz',DR:null})];
  const state=calendarContext(notes,registry,'a');
  assert.equal(state.context.id,'alpha');assert.equal(state.context.date,'1748-07-23');assert.equal(state.context.source,'Campaigns/A/New.md');
  assert.equal(calendarContext(notes,registry,'modern').context.date,'1748-07-23');
  const missing=calendarContext([...notes,session('Campaigns/A/Undated.md',{realWorldDate:'2028-01-01',DR:null})],registry,'alpha');
  assert.equal(missing.context,undefined);assert.match(missing.error,/no full DR date/);
  assert.ok(missing.contexts.byId.has('beta'),'settings remain usable when a campaign has no date');
});

test('campaign and Modern clocks follow the session span in either calendar encoding',()=>{
  const path='Campaigns/A/Played.md';
  const explicit=(start,end)=>({calendarEvents:[{once:{calendar:'CY',start,end}}]});
  function check(fields,expected) {
    const notes=[session('Campaigns/A/Older.md',{sessionNumber:1,DR:'1751-04-01'}),
      session(path,{sessionNumber:2,DR:undefined,...fields})];
    const entries=notes.map(({path:id,metadata})=>({id,note:{metadata}}));
    const website=Contexts.forWebsite({entries},registry,{default_date:'1750-01-01'},backend);
    const calendar=calendarContext(notes,registry,'a',undefined,civil);
    for(const contexts of [website,calendar.contexts]){
      const preset=contexts.byId.get('alpha');
      assert.deepEqual([preset.source,preset.date,preset.available],[path,expected,!!expected]);
      assert.equal(contexts.resolve('modern').date,expected??'1750-01-01');
    }
  }
  const shorthand={DR:'1748-03-17',DR_end:'1748-03-19'};
  const once=explicit('5881-01-01','5881-01-03');
  for(const fields of [shorthand,once,{...shorthand,...once}])check(fields,'1748-03-19');
  check(explicit('5881-01-01','5881-02'),'1748-03-17');
  check(explicit('5881-01','5881-01-03'),'1748-03-19');
  check(explicit('5881-01-01',''),'1748-03-17');
  check(explicit(5881,''),null);
  check(explicit('3902-01-01'),null);
  check({calendarEvents:[{...once.calendarEvents[0],name:'Separate event'}]},null);
  check({calendarEvents:[{...once.calendarEvents[0],startAt:'sunrise'}]},null);
});

test('DR dates round-trip across month and year boundaries without leap days',()=>{
  for(const date of ['0001-01-01','1748-02-28','1748-03-01','1748-12-31','1749-01-01','9999-12-31']){
    const parsed=civil.parseDate(date);
    assert.equal(civil.dateString(parsed.start),date);
    assert.deepEqual(civil.dateAtDay(parsed.start),{year:parsed.year,month:parsed.month,day:parsed.day});
  }
  assert.equal(civil.parseDate(1748).endExclusive-civil.parseDate(1748).start,365);
  for(const invalid of ['1748-02-29','1748-04-31','0000-01-01','10000-01-01',null])assert.throws(()=>civil.parseDate(invalid));
  const month=civil.month(1748,7);assert.equal(month.days,31);assert.equal(month.offset,2);assert.equal(month.weeks,5);
});

test('a fixed calendar can show a cycle longer than 99 days with its own weekday names',()=>{
  const config={clock:'AE',defaultCalendar:'AE',calendars:{AE:{type:'fixed',monthLengths:[365],
    monthNames:['Whole year'],weekdays:['A','B','C'],weekdayAnchor:{date:'1-01-100',weekday:'C'}}}};
  const backend=createCalendarBackend(config),calendar=createCampaignCalendar(backend,config);
  assert.equal(calendar.month(1,1).days,365);
  assert.equal(calendar.weekday(calendar.parseDate('1-01-100').start),2);
  assert.equal(calendar.dateString(calendar.parseDate('1-1-365').start),'0001-01-365');
  const invalid=structuredClone(config);invalid.calendars.AE.monthNames.push('Unexpected');
  assert.throws(()=>createCalendarBackend(invalid),/one name per month/);
  invalid.calendars.AE.monthNames.pop();
  invalid.calendars.AE.weekdays[0]='   ';
  assert.throws(()=>createCalendarBackend(invalid),/unique weekdays/);
});

test('custom date resolution remains independent of session dates and validates full DR dates',()=>{
  const notes=[session('Campaigns/A/Session.md')];
  const custom=calendarContext(notes,registry,'custom','1748-04-06',civil);
  assert.equal(custom.context.kind,'custom');assert.equal(custom.context.date,'1748-04-06');assert.equal(custom.context.dateSource,'custom-setting');
  assert.equal(custom.contexts.resolve('alpha').date,'1748-07-01');
  const invalid=calendarContext(notes,registry,'custom','1748-02-29',civil);
  assert.equal(invalid.context,undefined);assert.match(invalid.error,/no leap days/);
});

test('calendar session sources exclude templates, private folders, and generated paths',()=>{
  for(const path of ['_tools/Templates/Session.md','_DM_/Secret.md','Worldbuilding/Session.md','.obsidian/Session.md','assets/DM/Session.md','AGENTS.md'])assert.equal(calendarSourcePath(path),false,path);
  assert.equal(calendarSourcePath('Campaigns/A/Session.md'),true);
});
