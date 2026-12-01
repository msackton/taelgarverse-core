import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalendarEvents} from '../src/calendar-events.mjs';
import {createCampaignCalendar} from '../src/campaign-calendar.mjs';
import {createLunarCalendar} from '../src/lunar.mjs';
import {backend,data as definitions} from './helpers/calendar.mjs';

const civil=createCampaignCalendar(backend,definitions);
const lunar=createLunarCalendar(backend,definitions,civil);
const index=date=>civil.parseDate(date).start;
const compile=notes=>createCalendarEvents(notes,{backend,definitions,civil,lunar});
const event=(name,entry)=>({path:name+'.md',metadata:{calendarEvents:[entry]}});
const annual=(calendar,start,end)=>({annual:{calendar,start,end}});
const anchor=(id,start)=>event(id,{id,kind:'solar',...annual('DR',start)});
const dates=events=>events.map(({title,start,end})=>[title,civil.dateString(start),civil.dateString(end)]);

test('session filters use campaign identities and complete in-world date ranges',()=>{
  const registry={campaigns:{dufr:{name:'Dunmari Frontier',campaignRoot:'Campaigns/Dunmar'}}};
  const session=(path,metadata)=>({path,metadata:{tags:['session-note'],realWorldDate:'2022-03-25',...metadata}});
  const single=session('Single.md',{campaign:'Dunmari Frontier',DR:'1748-07-23',sessionNumber:'43.5',name:'A short session'});
  const travel=session('Campaigns/Dunmar/Travel.md',{DR:'1748-07-21',DR_end:'1748-08-01'});
  const compiled=createCalendarEvents([single,travel,
    session('Unknown.md',{DR:'1748-07-23',campaign:'unregistered'}),
    ...[{DR:'1748-07'}, {DR:'1748-07-22',DR_end:'1748-08'}, {DR:'1748-07-24',DR_end:'1748-07-18'},
      {DR_end:'1748-07-23'}, {}].map((fields,i)=>session('Undated'+i+'.md',{campaign:'dufr',...fields})),
  ],{backend,definitions,civil,lunar,registry});
  assert.deepEqual([...compiled.sessionCampaigns],['dufr']);
  const range=[index('1700-01-01'),index('2023-01-01')];
  assert.deepEqual(compiled.forRange(...range).events,[]);
  const {events}=compiled.forRange(...range,new Set(['dufr']));
  assert.deepEqual(dates(events),[['Travel','1748-07-21','1748-08-01'],['A short session','1748-07-23','1748-07-23']]);
  assert.equal(events[1].sessionNumber,'43.5');
});

test('annual dates follow their own year, including ordinals and year-spanning ranges',()=>{
  const events=compile([
    event('Year end',annual('DR','YR-12-31','YR/2')),
    event('New Dawn',annual('DN','YR/1')),
    event('Harvest Veil',annual('DN','YR-11-01')),
    event('Jaankar',annual('DR','YR/202','YR-07-22')),
  ]);
  const first=events.forRange(index('1749-01-01'),index('1750-01-01'));
  assert.deepEqual(first.issues,[]);
  assert.deepEqual(dates(first.events),[
    ['Year end','1748-12-31','1749-01-02'],
    ['New Dawn','1749-01-23','1749-01-23'],
    ['Jaankar','1749-07-21','1749-07-22'],
    ['Harvest Veil','1749-11-16','1749-11-16'],
    ['Year end','1749-12-31','1750-01-02'],
  ]);
});

test('explicit one-off dates refine the same-note DR shortcut and preserve other entries',()=>{
  const compiled=compile([{path:'Note.md',metadata:{tags:['event'],DR:'1748-04-05',DR_end:'1748-04-06',calendarEvents:[
    {id:'observed',name:'Observed',once:{calendar:'DR',start:'1748/95',end:'1748-04-06'},startAt:'Dusk',endAt:'14:30'},
    {id:'annual',name:'Annual',...annual('DR','YR-04-07')},
  ]}}]);
  const {events,issues}=compiled.forRange(index('1748-04-01'),index('1748-05-01'));
  assert.deepEqual(issues,[]);
  assert.deepEqual(dates(events),[['Observed','1748-04-05','1748-04-06'],['Annual','1748-04-07','1748-04-07']]);
  assert.equal(events[0].startAt,'during Dusk watch');
  assert.equal(events[0].endAt,'at 14:30');
});

test('lunar rules place both endpoints relative to the selected full or new phase',()=>{
  const compiled=compile([
    anchor('spring-equinox','YR-03-21'),anchor('summer-solstice','YR-06-21'),
    anchor('autumn-equinox','YR-09-21'),anchor('winter-solstice','YR-12-21'),
    event('Rebirth',{lunar:{phase:'full',from:'spring-equinox',start:{sunset:2},durationDays:2},startAt:'sunset'}),
    event('After summer darkness',{lunar:{phase:'new',from:'summer-solstice',start:{night:1,visible:'none',offsetDays:1}}}),
    event('Second winter darkness',{lunar:{phase:'new',from:'winter-solstice',start:{night:2,visible:'none'}},startAt:'sunset'}),
    event('After first full',{lunar:{phase:'full',from:{calendar:'DR',date:'YR-01-01'},start:{point:'midpoint',offsetDays:1}}}),
    event('Before visible full',{lunar:{phase:'full',from:'autumn-equinox',start:{night:1,visible:'full',offsetDays:-1}}}),
    event('Timed full phase',{lunar:{phase:'full',from:{calendar:'DR',date:'YR-08-01'},start:{point:'start'},end:{sunset:1,after:'end'}},
      startAt:'sunset',endAt:'sunset'}),
  ]);
  let range=compiled.forRange(index('1748-01-01'),index('1749-04-01'));
  assert.deepEqual(range.issues,[]);
  const observed=dates(range.events.filter(item=>item.kind!=='solar'));
  assert.deepEqual(observed,[
    ['After first full','1748-01-08','1748-01-08'],
    ['Rebirth','1748-04-05','1748-04-06'],
    ['After summer darkness','1748-07-17','1748-07-17'],
    ['Timed full phase','1748-08-29','1748-09-01'],
    ['Before visible full','1748-09-26','1748-09-26'],
    ['Second winter darkness','1749-01-10','1749-01-10'],
    ['After first full','1749-01-26','1749-01-26'],
    ['Rebirth','1749-03-25','1749-03-26'],
  ]);
  range=compiled.forRange(index('1748-09-01'),index('1748-09-02'));
  assert.equal(range.events[0].endAt,'at sunset');
  assert.deepEqual(dates(range.events),[['Timed full phase','1748-08-29','1748-09-01']]);
});

test('phase selection can use midpoint or end without changing the placement selector',()=>{
  const from={calendar:'DR',date:'YR-08-01'};
  const samePhase=compile([
    event('Start',{lunar:{phase:'full',from,start:{point:'start'}}}),
    event('Midpoint',{lunar:{phase:'full',from,compareAt:'midpoint',start:{point:'start'}}}),
    event('End',{lunar:{phase:'full',from,compareAt:'end',start:{point:'start'}}}),
  ]);
  const {events,issues}=samePhase.forRange(index('1748-07-01'),index('1748-09-01'));
  assert.deepEqual(issues,[]);
  assert.deepEqual(dates(events),[
    ['End','1748-07-31','1748-07-31'],
    ['Midpoint','1748-07-31','1748-07-31'],
    ['Start','1748-08-29','1748-08-29'],
  ]);
});

test('Bhishma begins on the date of the last moonless night of the third new phase after Rebirth',()=>{
  const compiled=compile([
    event('Feast of Bhishma',{lunar:{
      phase:'new',from:{after:'festival-of-rebirth'},occurrence:3,
      start:{night:'last',visible:'none'},durationDays:2,
    },startAt:'dawn'}),
    event('Festival of Rebirth',{id:'festival-of-rebirth',lunar:{
      phase:'full',from:'spring-equinox',start:{sunset:2},durationDays:2,
    },startAt:'sunset'}),
    anchor('spring-equinox','YR-03-21'),
  ]);
  for(const [start,end] of [
    ['1748-06-18','1748-06-19'],
    ['1749-06-07','1749-06-08'],
    ['1752-07-03','1752-07-04'],
  ]){
    // A narrow query for the last day must still find its spring anchor.
    const {events,issues}=compiled.forRange(index(end),index(end)+1);
    assert.deepEqual(issues,[]);
    assert.deepEqual(dates(events),[['Feast of Bhishma',start,end]]);
    assert.equal(events[0].startAt,'during Dawn watch');
  }
});

test('an event anchor starts the search after its final civil date',()=>{
  const compiled=compile([
    event('Fixed feast',{id:'fixed-feast',once:{calendar:'DR',start:'1748-06-14',end:'1748-06-16'}}),
    event('Next new moon',{lunar:{phase:'new',from:{after:'fixed-feast'},start:{point:'start'}}}),
  ]);
  const {events,issues}=compiled.forRange(index('1748-06-17'),index('1748-08-01'));
  assert.deepEqual(issues,[]);
  assert.deepEqual(dates(events),[['Next new moon','1748-07-16','1748-07-16']]);
});

test('circular and missing event anchors leave independent events available',()=>{
  const dependent=(id,after)=>({id,lunar:{phase:'new',from:{after},start:{point:'start'}}});
  const compiled=compile([
    event('First',dependent('first','second')),
    event('Second',dependent('second','first')),
    event('Missing',dependent('missing','unknown')),
    event('Jaankar',annual('DR','YR-07-21','YR-07-22')),
  ]);
  const {events,issues}=compiled.forRange(index('1748-07-01'),index('1748-08-01'));
  assert.deepEqual(dates(events),[['Jaankar','1748-07-21','1748-07-22']]);
  assert.equal(issues.length,3);
  assert.equal(issues.filter(issue=>issue.includes('Circular calendar event reference')).length,2);
  assert.ok(issues.some(issue=>issue.includes('Missing calendar event anchor unknown')));
});

test('invalid entries are reported without hiding valid events or a sunset outside its phase',()=>{
  const compiled=compile([
    anchor('spring-equinox','YR-03-21'),
    event('Bad template',annual('DR','YR1-03-21')),
    event('No anchor',{lunar:{phase:'new',from:'missing',start:{point:'start'}}}),
    event('No night',{lunar:{phase:'full',from:'spring-equinox',start:{night:5,visible:'full'}}}),
    event('Late sunset',{lunar:{phase:'full',from:'spring-equinox',start:{sunset:4}}}),
  ]);
  const {events,issues}=compiled.forRange(index('1748-04-01'),index('1748-05-01'));
  assert.deepEqual(dates(events),[['Late sunset','1748-04-07','1748-04-07']]);
  assert.equal(issues.length,4);
  assert.ok(issues.some(issue=>issue.includes('Bad template.md') && issue.includes('YR-MM-DD')));
  assert.ok(issues.some(issue=>issue.includes('No anchor.md') && issue.includes('missing')));
  assert.ok(issues.some(issue=>issue.includes('No night.md') && issue.includes('night 5')));
  assert.ok(issues.some(issue=>issue.includes('Late sunset.md') && issue.includes('falls after the phase')));
});

test('single occurrences use one path for untagged shorthand, alternative calendars and incomplete dates',()=>{
  const compiled=compile([
    {path:'Storms.md',metadata:{DR:'1709-06',DR_end:'1709-08',calendarEvents:[
      {name:'Raid season',once:{calendar:'DR',start:'1709-06',end:'1709-08'}}]}},
    {path:'March.md',metadata:{DR:'1748-03-17',calendarEvents:[
      {id:'new-year',name:'New year',startAt:'14:32',once:{calendar:'CY',start:'5881-01-01'}},
      {id:'audience',name:'Audience',once:{calendar:'DR',start:'1748/76'}}]}},
    {path:'Other.md',metadata:{DR:'1748-03-17'}},
    event('Founding',{once:{calendar:'CY',start:3902}}),
  ]);
  const july=compiled.forRange(index('1709-07-01'),index('1709-08-01'));
  assert.deepEqual(july.events,[]);
  assert.deepEqual(july.periodEvents.map(e=>[e.title,e.type,e.time.first.precision]),
    [['Raid season','once','month']]);
  const march=compiled.forRange(index('1748-03-17'),index('1748-03-18'));
  assert.deepEqual(march.events.map(e=>e.title),['Audience','New year','Other']);
  assert.equal(march.events[1].startAt,'at 14:32');
  assert.equal(new Set(march.events.map(e=>e.key)).size,3);
  assert.equal(compiled.queryHours([backend.resolveDate('CY 3902')]).events[0].title,'Founding');
});

test('recurrences are independently selectable and can use anchors outside the selected source notes',()=>{
  const compiled=compile([anchor('spring-equinox','YR-03-21'),event('Rebirth',{
    lunar:{from:'spring-equinox',phase:'full',start:{sunset:2},durationDays:2}}),
    event('New Dawn',annual('DN','YR/1')),event('One-off',{once:{calendar:'DR',start:'1749/2'}})]);
  const window=[backend.resolveDate('DR 1749')];
  const titles=options=>compiled.queryHours(window,options).events.map(e=>e.title);
  assert.deepEqual(titles({}),['One-off']);
  assert.deepEqual(titles({includeRecurring:['annual']}),['One-off','New Dawn','spring-equinox']);
  assert.deepEqual(titles({includeRecurring:['lunar'],acceptSource:path=>path==='Rebirth.md'}),['Rebirth']);
  assert.deepEqual(titles({includeRecurring:['lunar'],visibleSource:path=>path!=='spring-equinox.md'}),['One-off']);
  const windows=[backend.resolveDate('1749-03-25'),backend.resolveDate('1749-03-26')];
  assert.equal(compiled.queryHours(windows,{includeRecurring:['lunar']}).events.length,1);
});

test('source diagnostics identify the authored rule and respect reader visibility',()=>{
  const broken=event('Broken',{id:'bad',once:{calendar:'ZZ',start:'1'}});
  const compiled=compile([broken,event('Intact',{once:{calendar:'DR',start:1749}})]);
  assert.equal(compiled.diagnostics[0].path,'Broken.md');
  assert.equal(compiled.diagnostics[0].field,'calendarEvents[1]');
  const result=compiled.queryHours([backend.resolveDate('1749')],{visibleSource:p=>p!=='Broken.md'});
  assert.deepEqual(result.issues,[]);
  assert.equal(result.events.length,1);
});

test('a session layer and an explicitly authored observance keep independent identities',()=>{
  const registry={campaigns:{dufr:{name:'Dunmar'}}};
  const notes=[{path:'Recap.md',metadata:{tags:['session-note'],campaign:'dufr',DR:'1748-03-17',
    descTitle:'The journey',calendarEvents:[{name:'Opening rites',once:{calendar:'CY',start:'5881-01-01'}}]}}];
  const engine=createCalendarEvents(notes,{backend,definitions,civil,lunar,registry});
  const bounds=[index('1748-03-17'),index('1748-03-18')];
  assert.deepEqual(engine.forRange(...bounds).events.map(e=>e.title),['Opening rites']);
  assert.deepEqual(engine.forRange(...bounds,new Set(['dufr'])).events.map(e=>e.title),['Opening rites','The journey']);
});

test('a bare explicit once on a session follows its session filter, title and identity',()=>{
  const registry={campaigns:{dufr:{name:'Dunmar'}}};
  const common={tags:['session-note'],campaign:'dufr',descTitle:'The journey',sessionNumber:15};
  const dr={DR:'1748-03-17'},cy={calendarEvents:[{once:{calendar:'CY',start:'5881-01-01'}}]};
  let expected;
  for(const encoding of [dr,cy,{...dr,...cy}]){
    const engine=createCalendarEvents([{path:'Recap.md',metadata:{...common,...encoding}}],
      {backend,definitions,civil,lunar,registry});
    const bounds=[index('1748-03-17'),index('1748-03-18')];
    assert.deepEqual(engine.forRange(...bounds).events,[]);
    const events=engine.forRange(...bounds,new Set(['dufr'])).events;
    const actual=events.map(e=>[e.key,e.kind,e.campaign,e.title,e.sessionNumber,e.start,e.end]);
    if(expected)assert.deepEqual(actual,expected);else expected=actual;
    const timeline=engine.queryHours([backend.resolveDate('1748')],{includeSessions:true});
    assert.deepEqual(timeline.events.map(e=>e.key),events.map(e=>e.key));
  }
  assert.equal(expected.length,1);
});
