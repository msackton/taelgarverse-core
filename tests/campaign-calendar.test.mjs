import test from 'node:test';
import assert from 'node:assert/strict';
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
    session('Campaigns/B/B.md',{campaign:'Beta',DR:'1715-05-02'}),session('_templates/Session.md',{realWorldDate:'zzz',DR:null}),session('Worldbuilding/Session.md',{realWorldDate:'zzz',DR:null})];
  const state=calendarContext(notes,registry,'a');
  assert.equal(state.context.id,'alpha');assert.equal(state.context.date,'1748-07-23');assert.equal(state.context.source,'Campaigns/A/New.md');
  assert.equal(calendarContext(notes,registry,'modern').context.date,'1748-07-23');
  const missing=calendarContext([...notes,session('Campaigns/A/Undated.md',{realWorldDate:'2028-01-01',DR:null})],registry,'alpha');
  assert.equal(missing.context,undefined);assert.match(missing.error,/no full DR date/);
  assert.ok(missing.contexts.byId.has('beta'),'settings remain usable when a campaign has no date');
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
  const config={clock:'AE',defaultCalendar:'AE',calendars:{AE:{type:'fixed',firstHour:0,monthLengths:[365],
    monthNames:['Whole year'],weekdays:['A','B','C'],weekdayAnchor:{date:'1-01-100',weekday:2}}}};
  const backend=createCalendarBackend(config),calendar=createCampaignCalendar(backend,config);
  assert.equal(calendar.month(1,1).days,365);
  assert.equal(calendar.weekday(calendar.parseDate('1-01-100').start),2);
  assert.equal(calendar.dateString(calendar.parseDate('1-1-365').start),'0001-01-365');
  const invalid=structuredClone(config);invalid.calendars.AE.monthNames.push('Unexpected');
  assert.throws(()=>createCampaignCalendar(backend,invalid),/one name per month/);
  invalid.calendars.AE.weekdays[0]='   ';
  assert.throws(()=>createCampaignCalendar(backend,invalid),/weekdays and a weekday anchor/);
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
  for(const path of ['_templates/Session.md','_DM_/Secret.md','Worldbuilding/Session.md','.obsidian/Session.md','assets/DM/Session.md','AGENTS.md'])assert.equal(calendarSourcePath(path),false,path);
  assert.equal(calendarSourcePath('Campaigns/A/Session.md'),true);
});
