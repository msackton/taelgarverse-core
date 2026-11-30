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

test('the first visible phase drives the glyph and full-rise dots use the civil date',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-04-06',loadCalendar:async()=>data});
  try{
    await calendar.ready;
    const control=date=>root.querySelector('[data-night-date="'+date+'"]');
    const icon=date=>control(date).querySelector('.tc-moon-icon');
    const marker=date=>control(date).querySelector('.tc-moon-marker')?.dataset.phase;
    const label=date=>control(date).querySelector('.tc-night-label').textContent;
    assert.match(label('1748-04-03'),/waxing gibbous moon is up at sunset/i);
    assert.equal(marker('1748-04-03'),undefined,'the Moon becomes full after rising');
    for(const [index,date] of ['1748-04-04','1748-04-05','1748-04-06'].entries()) {
      assert.equal(icon(date).innerHTML,icon('1748-04-06').innerHTML);
      assert.equal(marker(date),'full');
      assert.match(label(date),new RegExp('Full Moon · Night '+(index+1)));
    }
    assert.match(label('1748-04-07'),/waning gibbous moon rises/i);
    assert.notEqual(icon('1748-04-07').innerHTML,icon('1748-04-06').innerHTML);
    for(const date of ['1748-04-18','1748-04-19','1748-04-20'])assert.equal(marker(date),'new');
    assert.equal(marker('1748-04-21'),undefined);
    assert.equal(icon('1748-04-20').textContent,'—');
    assert.match(label('1748-04-21'),/waxing crescent moon is up at sunset/i);
  }finally{calendar.dispose();}
});

test('mouse and keyboard previews describe the sky and click opens grouped watch details',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');h.document.body.append(root);
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-04-06',loadCalendar:async()=>data});
  try{
    await calendar.ready;
    const april6=root.querySelector('[data-night-date="1748-04-06"]');
    const tooltip=h.document.body.querySelector('.taelgar-calendar-tooltip');
    const details=root.querySelector('.tc-moon-details');
    assert.equal(tooltip.parentElement,h.document.body,'a clipped workspace pane cannot contain the tooltip');
    assert.equal(april6.closest('[aria-label], [title]'),null,'Obsidian also reads aria-label from ancestors');
    h.event(april6,'mousemove');
    assert.equal(tooltip.hidden,false);
    assert.match(tooltip.textContent,/full moon rises about 1 hour after sunset.*waning gibbous.*2 hours after sunset/i);
    h.event(april6,'mouseout');
    assert.equal(tooltip.hidden,true);
    h.event(april6,'focusin');
    assert.equal(tooltip.hidden,false);

    h.click(april6);
    assert.equal(tooltip.hidden,true);
    assert.equal(details.hidden,false);
    assert.equal(april6.getAttribute('aria-expanded'),'true');
    assert.equal(details.querySelector('h3').textContent,'Night of April 6–7, 1748 DR');
    assert.deepEqual([...details.querySelectorAll('dt')].map(el=>el.textContent),['Dusk','Midnight through dawn']);
    assert.match(details.querySelector('.tc-moon-marker-detail').textContent,/Full Moon · Night 3 · Rises at 19:03/);
    h.event(details.querySelector('h3'),'keydown',{key:'Escape'});
    assert.equal(details.hidden,true);
    assert.equal(h.document.activeElement,april6);
    assert.match(root.querySelector('.tc-current').textContent,/Alpha.*1748-07-23/);
    const cue=date=>root.querySelector('[data-calendar-date="'+date+'"] .tc-moon-cue').textContent;
    assert.equal(cue('1748-04-09'),'Last 8½h');
    assert.equal(cue('1748-04-20'),'New Moon');
    assert.equal(cue('1748-04-21'),'First 1¼h');
    h.click(root.querySelector('[data-calendar-action="today"]'));
    assert.equal(cue('1748-07-02'),'All night');
    calendar.dispose();
    assert.equal(tooltip.isConnected,false);
  }finally{calendar.dispose();}
});

test('hollow dots number each moonless new-Moon evening and a dawn rise keeps its civil date',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');
  h.document.body.append(root);
  const calendar=mountCampaignCalendar(root,{initialDate:'1747-09-24',loadCalendar:async()=>data});
  try{
    await calendar.ready;
    const evening=root.querySelector('[data-night-date="1747-09-24"]');
    const tooltip=h.document.body.querySelector('.taelgar-calendar-tooltip');
    for(const [index,date] of ['1747-09-24','1747-09-25','1747-09-26'].entries()) {
      const control=root.querySelector('[data-night-date="'+date+'"]');
      assert.equal(control.querySelector('.tc-moon-marker').dataset.phase,'new');
      h.event(control,'mousemove');
      assert.match(tooltip.textContent,new RegExp('New Moon · Night '+(index+1)));
    }
    assert.equal(root.querySelector('[data-calendar-date="1747-09-24"] .tc-moon-cue').textContent,'New Moon');
    h.event(evening,'mousemove');
    assert.match(tooltip.textContent,
      /Moonless all night\. The new Moon rises about 25 minutes before sunrise \(1747-09-25 05:35\), while dark\. New Moon · Night 1/);
    h.click(evening);
    const details=root.querySelector('.tc-moon-details');
    assert.equal(details.querySelector('h3').textContent,'Night of September 24–25, 1747 DR');
    assert.deepEqual([...details.querySelectorAll('dt')].map(el=>el.textContent),['Dusk through midnight','Dawn']);
    assert.match(details.querySelector('dd:last-child').textContent,/new Moon rises.*1747-09-25 05:35/);
    assert.equal(details.querySelector('.tc-moon-marker-detail').textContent,'New Moon · Night 1');
  }finally{calendar.dispose();}
});

test('a refreshed vault calendar updates the phases and calendar labels',async()=>{
  const h=imageDOM(),root=h.document.createElement('div');
  h.document.body.append(root);
  let value=data;
  const calendar=mountCampaignCalendar(root,{initialDate:'1748-04-06',loadCalendar:async()=>value});
  const moonLabel=date=>root.querySelector('[data-night-date="'+date+'"] .tc-night-label').textContent;
  try{
    await calendar.ready;
    assert.match(moonLabel('1748-04-06'),/full moon rises/i);
    assert.equal(root.querySelector('.tc-grid caption').textContent,'April 1748 DR');

    const edited=structuredClone(definitions);
    edited.calendars.DR.monthNames[3]='Bloom';
    edited.calendars.DR.weekdays[0]='Restday';
    edited.moon={periodHours:240,fullMoon:'CY 5881-01-23 06:00',fullWindowHours:30,newWindowHours:30,dailySampleHour:18};
    const fresh=parseVaultCalendar(JSON.stringify(edited));
    const freshCivil=createCampaignCalendar(fresh.backend,fresh.data);
    value={...data,civil:freshCivil,lunar:createLunarCalendar(fresh.backend,fresh.data,freshCivil)};
    await calendar.refresh();

    assert.deepEqual(calendar.state,{year:1748,month:4});
    assert.equal(root.querySelector('.tc-grid caption').textContent,'Bloom 1748 DR');
    assert.equal(root.querySelector('[data-calendar-field="month"] [value="4"]').textContent,'Bloom');
    assert.equal(root.querySelector('.tc-weekdays th').title,'Restday');
    assert.match(moonLabel('1748-04-06'),/waxing gibbous moon is up at sunset/i);
    assert.match(moonLabel('1748-04-08'),/full moon rises/i);
    assert.match(moonLabel('1748-04-18'),/full moon rises/i);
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
