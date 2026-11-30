import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {mountCampaignCalendar} from '../src/browser/campaign-calendar.mjs';
import {parseVaultCalendar} from '../src/calendar-engine.mjs';
import {createCampaignCalendar} from '../src/campaign-calendar.mjs';
import {createLunarCalendar} from '../src/lunar.mjs';
import {backend,data as definitions} from './helpers/calendar.mjs';
import {imageDOM} from './helpers/image-dom.mjs';

const campaigns=[
  {id:'alpha',label:'Alpha',date:'1748-07-23',available:true,mainCampaign:true,source:'Campaigns/A/Session.md'},
  {id:'beta',label:'Beta',date:'1748-07-23',available:true,mainCampaign:true,source:'Campaigns/B/Session.md'},
  {id:'old',label:'Old campaign',date:'1715-05-02',available:true,mainCampaign:true,source:'Campaigns/Old/Session.md'},
  {id:'undated',label:'Undated',date:null,available:false,unavailableReason:'No published session date'},
];
const civil=createCampaignCalendar(backend,definitions);
const lunar=createLunarCalendar(backend,definitions,civil);
const data={context:campaigns[0],campaigns,civil,lunar};

test('Show all campaigns switches cards and dots locally and survives refreshes and month browsing',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);let reads=0;
  const side={id:'side',label:'Side adventure',date:'1748-07-23',available:true,mainCampaign:false};
  let value={...data,context:side,campaigns:[...campaigns.map(c=>c.id==='undated'?{...c,mainCampaign:true}:c),side]};
  const calendar=mountCampaignCalendar(root,{initialDate:side.date,loadCalendar:async()=>{reads++;return value;}});
  try{
    await calendar.ready;
    const checkbox=root.querySelector('input[type="checkbox"]');
    assert.equal(checkbox.checked,false);assert.match(checkbox.parentElement.textContent,/Show all campaigns/);
    assert.equal(root.querySelectorAll('.tc-campaign').length,3);
    assert.equal(root.querySelectorAll('.tc-date-dots .tc-campaign-dot').length,2);
    checkbox.checked=true;h.event(checkbox,'change');
    assert.equal(root.querySelectorAll('.tc-campaign').length,5);
    assert.equal(root.querySelectorAll('.tc-date-dots .tc-campaign-dot').length,3);
    assert.equal(root.querySelector('.tc-campaign[data-calendar-campaign="undated"]').disabled,true);
    assert.match(root.querySelector('.tc-current').textContent,/Side adventure/);assert.equal(reads,1);
    h.click(root.querySelector('[data-calendar-action="next"]'));assert.equal(checkbox.checked,true);
    value={...value,campaigns:value.campaigns.filter(c=>c.id!=='old')};await calendar.refresh();
    assert.equal(root.querySelectorAll('.tc-campaign').length,4);assert.equal(checkbox.checked,true);
    checkbox.checked=false;h.event(checkbox,'change');
    assert.equal(root.querySelectorAll('.tc-campaign').length,2);
    assert.equal(root.querySelector('.tc-campaign[data-calendar-campaign="side"]'),null);
    assert.match(root.querySelector('.tc-current').textContent,/Side adventure/);assert.equal(reads,2);
  }finally{calendar.dispose();}
});

test('minimal calendar shows one moon per day and separate campaign dots; browsing never selects a campaign or rereads notes',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);let reads=0;
  const calendar=mountCampaignCalendar(root,{initialDate:data.context.date,loadCalendar:async()=>{reads++;return data;}});
  try{
    await calendar.ready;
    assert.equal(root.querySelectorAll('.tc-weekdays th').length,7);assert.equal(root.querySelectorAll('.tc-moon-icon').length,31);
    assert.equal(root.querySelectorAll('.tc-campaign').length,3);
    const dots=root.querySelectorAll('[data-calendar-date="1748-07-23"] .tc-date-dots .tc-campaign-dot');
    assert.equal(dots.length,2);assert.match(dots[0].getAttribute('aria-label'),/Alpha/);assert.match(dots[1].getAttribute('aria-label'),/Beta/);
    assert.equal(root.querySelector('.tc-campaign[data-calendar-campaign="undated"]'),null);
    assert.equal(root.querySelector('.tc-agenda'),null);assert.equal(root.querySelector('.tc-layers'),null);
    h.click(root.querySelector('.tc-campaign[data-calendar-campaign="old"]'));
    assert.deepEqual(calendar.state,{year:1715,month:5});assert.equal(root.querySelectorAll('.tc-date-dots .tc-campaign-dot').length,1);
    assert.match(root.querySelector('.tc-current').textContent,/Alpha.*1748-07-23/);
    h.click(root.querySelector('[data-calendar-action="today"]'));assert.deepEqual(calendar.state,{year:1748,month:7});
    h.click(root.querySelector('[data-calendar-action="previous"]'));assert.deepEqual(calendar.state,{year:1748,month:6});assert.equal(root.querySelectorAll('.tc-moon-icon').length,30);
    assert.equal(root.querySelector('[data-calendar-action="settings"]'),null);assert.equal(reads,1);
    const control=root.querySelector('[data-calendar-action="next"]');calendar.dispose();h.click(control);assert.equal(calendar.state.month,6);
  }finally{calendar.dispose();}
});

test('a custom current date has its own dot without changing registered campaign dates',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);
  let value={...data,context:{id:'custom',kind:'custom',label:'Custom',date:'1748-07-24',available:true}};
  const calendar=mountCampaignCalendar(root,{initialDate:value.context.date,loadCalendar:async()=>value});
  try{
    await calendar.ready;
    assert.equal(root.querySelectorAll('.tc-campaign').length,4);
    assert.match(root.querySelector('[data-calendar-date="1748-07-24"] .tc-campaign-dot').title,/Custom/);
    assert.equal(root.querySelectorAll('[data-calendar-date="1748-07-23"] .tc-date-dots .tc-campaign-dot').length,2);
    h.click(root.querySelector('[data-calendar-action="previous"]'));
    h.click(root.querySelector('.tc-campaign[data-calendar-campaign="custom"]'));
    assert.deepEqual(calendar.state,{year:1748,month:7});
    value={...value,context:{...value.context,date:'0001-01-01'}};await calendar.refresh();
    h.click(root.querySelector('[data-calendar-action="today"]'));
    h.click(root.querySelector('[data-calendar-action="previous"]'));
    assert.deepEqual(calendar.state,{year:1,month:1});
    value={...value,context:{...value.context,date:'9999-12-31'}};await calendar.refresh();
    h.click(root.querySelector('[data-calendar-action="today"]'));
    h.click(root.querySelector('[data-calendar-action="next"]'));
    assert.deepEqual(calendar.state,{year:9999,month:12});
    value=data;await calendar.refresh();assert.equal(root.querySelector('.tc-campaign[data-calendar-campaign="custom"]'),null);
  }finally{calendar.dispose();}
});

test('days sampled during the full phase share a label and icon',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-04-06',loadCalendar:async()=>data});
  try{
    await calendar.ready;
    const icon=date=>root.querySelector('[data-calendar-date="'+date+'"] .tc-moon-icon');
    assert.equal(icon('1748-04-03').title,'1748-04-03 · Waxing gibbous');
    for(const date of ['1748-04-04','1748-04-05','1748-04-06']) {
      const moon=icon(date);
      assert.equal(moon.title,date+' · Full moon');
      assert.equal(moon.getAttribute('aria-label'),moon.title);
      assert.equal(moon.innerHTML,icon('1748-04-06').innerHTML);
      assert.equal(moon.className,icon('1748-04-06').className);
    }
    assert.equal(icon('1748-04-07').title,'1748-04-07 · Waning gibbous');
    assert.notEqual(icon('1748-04-07').innerHTML,icon('1748-04-06').innerHTML);
    assert.equal(icon('1748-04-21').title,'1748-04-21 · New moon');
    assert.equal(icon('1748-04-20').innerHTML,icon('1748-04-21').innerHTML);
  }finally{calendar.dispose();}
});

test('a refreshed vault calendar updates the phases and calendar labels',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');
  h.document.body.append(root);
  let value=data;
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-04-06',loadCalendar:async()=>value});
  const moonLabel=date=>root.querySelector('[data-calendar-date="'+date+'"] .tc-moon-icon').getAttribute('aria-label');
  try{
    await calendar.ready;
    assert.equal(moonLabel('1748-04-06'),'1748-04-06 · Full moon');
    assert.equal(root.querySelector('.tc-grid').getAttribute('aria-label'),'April 1748 DR');

    const edited=structuredClone(definitions);
    edited.calendars.DR.monthNames[3]='Bloom';
    edited.calendars.DR.weekdays[0]='Restday';
    edited.moon={periodHours:240,fullMoon:'CY 5881-01-23 06:00',fullWindowHours:30,newWindowHours:30,dailySampleHour:18};
    const fresh=parseVaultCalendar(JSON.stringify(edited));
    const freshCivil=createCampaignCalendar(fresh.backend,fresh.data);
    value={...data,civil:freshCivil,lunar:createLunarCalendar(fresh.backend,fresh.data,freshCivil)};
    await calendar.refresh();

    assert.deepEqual(calendar.state,{year:1748,month:4});
    assert.equal(root.querySelector('.tc-grid').getAttribute('aria-label'),'Bloom 1748 DR');
    assert.equal(root.querySelector('[data-calendar-field="month"] [value="4"]').textContent,'Bloom');
    assert.equal(root.querySelector('.tc-weekdays th').title,'Restday');
    assert.equal(moonLabel('1748-04-06'),'1748-04-06 · Waxing gibbous');
    assert.equal(moonLabel('1748-04-08'),'1748-04-08 · Full moon');
    assert.equal(moonLabel('1748-04-18'),'1748-04-18 · Full moon');
  }finally{calendar.dispose();}
});

test('session-date refresh moves dots and preserves the browsed month even when the active campaign is unavailable',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);let value=data;
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-07-23',loadCalendar:async()=>value});
  try{
    await calendar.ready;
    value={...data,context:null,error:'Alpha: latest session has no full DR date',campaigns:[{...campaigns[0],available:false,date:null},campaigns[1]]};
    await calendar.refresh();
    assert.match(root.querySelector('.tc-status').textContent,/no full DR date/);
    assert.equal(root.querySelectorAll('.tc-date-dots .tc-campaign-dot').length,1);
    assert.equal(root.querySelectorAll('.tc-moon-icon').length,31);
    assert.equal(root.querySelector('[data-calendar-action="today"]').disabled,true);
    value={...data,context:{...campaigns[0],date:'1748-07-24'},campaigns:[{...campaigns[0],date:'1748-07-24'},campaigns[1]]};
    await calendar.refresh();
    assert.equal(root.querySelectorAll('[data-calendar-date="1748-07-24"] .tc-campaign-dot').length,1);
    assert.deepEqual(calendar.state,{year:1748,month:7});
  }finally{calendar.dispose();}
});

test('late asynchronous loads cannot replace newer campaign dates or an unloaded view',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);const pending=[];
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-07-23',loadCalendar:()=>new Promise(resolve=>pending.push(resolve))});
  const refreshing=calendar.refresh();pending[1]({...data,context:campaigns[1]});await refreshing;
  const before=root.textContent;pending[0](data);await calendar.ready;assert.equal(root.textContent,before);
  const closing=calendar.refresh();calendar.dispose();pending[2](data);await closing;await pause(0);assert.equal(root.textContent,before);
});
