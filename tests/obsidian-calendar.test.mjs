import {indexedCampaigns} from './helpers/indexed-campaigns.mjs';
import {serviceExports} from './helpers/obsidian-services.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {setTimeout as pause} from 'node:timers/promises';
import {build} from 'esbuild';
import {ROOT} from '../src/config.mjs';
import {calendarDefinitionsPath} from '../src/calendar-engine.mjs';
import {registryPath} from '../src/campaign-registry.mjs';
import {data as calendarData} from './helpers/calendar.mjs';
import {eventCalendarRuntime} from '../src/event-time.mjs';
import {extractEventSource} from '../src/event-sources.mjs';
import {imageDOM} from './helpers/image-dom.mjs';

const require=createRequire(import.meta.url);
const compiled=await build({absWorkingDir:ROOT,stdin:{contents:"export * from './obsidian/taelgarverse/features/calendar.mjs';"+serviceExports,resolveDir:ROOT},write:false,bundle:true,platform:'node',format:'cjs',external:['obsidian'],logLevel:'silent'});
const registry={campaigns:{alpha:{name:'Alpha',code:'a',campaignRoot:'Campaigns/A'},beta:{name:'Beta',code:'b',campaignRoot:'Campaigns/B'}}};
function emitter(){const listeners=new Map(),calls=[];return {
  on(name,callback){const list=listeners.get(name)??new Set();list.add(callback);listeners.set(name,list);return ()=>list.delete(callback);},
  trigger(name,...args){calls.push([name,...args]);for(const callback of listeners.get(name)??[])callback(...args);},calls,
  get count(){return [...listeners.values()].reduce((sum,list)=>sum+list.size,0);}
};}
function host(saved={}){
  const indexed=indexedCampaigns(registry);
  indexed.files.get(indexed.index.a).metadata.campaignType='full';
  indexed.files.get(indexed.index.b).metadata.campaignType='miniseries';
  class Component{
    constructor(){this.disposers=[];this.children=new Set();}
    register(dispose){this.disposers.push(dispose);}
    registerEvent(dispose){this.disposers.push(dispose);}
    addChild(child){this.children.add(child);child.onload?.();return child;}
    removeChild(child){this.children.delete(child);child.unload();}
    unload(){this.onunload?.();for(const child of this.children)child.unload();this.children.clear();for(const dispose of this.disposers)dispose();}
  }
  const settings=[];
  class Setting {
    constructor(){this.value={};settings.push(this.value);}
    setName(value){this.value.name=value;return this;}setDesc(value){this.value.desc=value;return this;}setHeading(){return this;}
    control(kind,callback){const record=this.value,control={addOption(id,label){(record.options??={})[id]=label;return control;},setValue(value){record.value=value;return control;},getValue(){return record.value;},setPlaceholder(){return control;},setButtonText(value){record.button=value;return control;},onChange(fn){record.change=fn;return control;},onClick(fn){record.click=fn;return control;}};record.kind=kind;callback(control);return this;}
    addDropdown(fn){return this.control('dropdown',fn);}addButton(fn){return this.control('button',fn);}addText(fn){return this.control('text',fn);}addToggle(fn){return this.control('toggle',fn);}
  }
  class ItemView {
    constructor(leaf){this.leaf=leaf;this.contentEl=leaf.contentEl;}
  }
  const module={exports:{}},globals={module,exports:module.exports,console,setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},require:name=>name==='obsidian'?{Component,ItemView,Setting}:require(name)};
  vm.runInNewContext(compiled.outputFiles[0].text,globals);
  const cache=emitter(),vault=emitter(),workspace=emitter(),files=[
    {path:'Campaigns/A/Session.md',metadata:{tags:['session-note'],campaign:'Alpha',DR:'1748-07-19',DR_end:'1748-07-23',sessionNumber:43}},
    {path:'Campaigns/B/Session.md',metadata:{tags:['session-note'],campaign:'Beta',DR:'1715-05-02'}},
    {path:'Events/Shared.md',metadata:{tags:['event'],DR:'1748-07-21'}},
  ];
  const commands=[],views=new Map();let saves=0,renders=0,ribbons=0,reads=0,closed=0;
  let calendarText=JSON.stringify(calendarData);
  const read=async path=>{
    reads++;
    if(path===calendarDefinitionsPath){
      if(calendarText===undefined)throw new Error('File missing');
      return calendarText;
    }
    assert.equal(path,registryPath);
    return JSON.stringify(indexed.index);
  };
  const app={metadataCache:{...cache,getFileCache:file=>({frontmatter:file.metadata})},
    vault:{...vault,getAbstractFileByPath:path=>indexed.files.get(path),adapter:{read},getMarkdownFiles:()=>files,cachedRead(){throw new Error('The minimal calendar must not read event bodies');}},
    workspace:{...workspace,detachLeavesOfType(){closed++;}},setting:{open(){},openTabById(){}}};
  const plugin={app,manifest:{id:'taelgarverse'},settings:{calendarEnabled:true,calendarCampaign:'a',imageViewer:true,...saved},saveData:async()=>{saves++;},registerView:(id,factory)=>views.set(id,factory),addCommand:command=>commands.push(command),
    addRibbonIcon(){ribbons++;return {remove(){ribbons--;}};}};
  const dates=new module.exports.ObsidianDateService(app);dates.onload();dates.subscribe(()=>{renders++;});
  const feature=new module.exports.CalendarFeature(plugin);feature.onload();
  const dispose=()=>{feature.unload();dates.unload();};
  return {feature,plugin,dates,dispose,globals,files,indexed,cache,vault,workspace,commands,views,settings,
    set calendarText(value){calendarText=value;},get saves(){return saves;},get renders(){return renders;},get ribbons(){return ribbons;},get reads(){return reads;},get closed(){return closed;}};
}

test('calendar main-campaign flags follow index type and main-only continuity without restricting date settings',async()=>{
  const h=host();
  try{
    await h.feature.ready;
    const index=h.indexed.files.get(h.indexed.index.a);
    for(const [campaignType,continuity,expected] of [
      ['full',['main'],true],['full','main',true],['miniseries',['main'],false],
      ['oneshot',['main'],false],[undefined,['main'],false],['unknown',['main'],false],
      ['full',['taelgar-2'],false],['full',['main','taelgar-2'],false],['full',[],false],['full',undefined,false],
    ]){
      Object.assign(index.metadata,{campaignType,continuity,canon:'selective'});
      await h.feature.refresh();
      const data=await h.feature.data();
      assert.equal(data.campaigns.find(c=>c.id==='a').mainCampaign,expected,JSON.stringify({campaignType,continuity}));
      assert.equal(data.campaigns.length,2);assert.equal(data.context.id,'a');
      assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-23');
    }
    index.metadata.continuity=['main'];h.cache.trigger('changed',index);await pause(230);await h.feature.ready;
    assert.equal((await h.feature.data()).campaigns.find(c=>c.id==='a').mainCampaign,true);
  }finally{h.dispose();}
});

test('regular campaign setting supplies query dates and all campaign dots without event-body reads',async()=>{
  const h=host();try{
    await h.feature.ready;assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-23');
    const data=await h.feature.data();assert.equal(data.campaigns.length,2);assert.equal(data.campaigns.find(c=>c.id==='b').date,'1715-05-02');
    const copy=h.globals.TaelgarverseCalendar.getCampaignDates();copy[0].date='1700-01-01';
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-23');
    h.feature.renderSettings({},()=>{});const campaign=h.settings.find(item=>item.name==='Active campaign');
    assert.equal(campaign.kind,'dropdown');assert.equal(campaign.options.a,'Alpha');assert.equal(campaign.options.custom,'Custom');
    assert.equal(h.settings.some(item=>item.button==='Open calendar'),false);
    assert.equal(h.settings.some(item=>item.name==='Current date'),false);
    assert.equal(h.settings.some(item=>/source|world events/i.test(item.name)),false);
    const before=h.renders;await campaign.change('b');
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1715-05-02');assert.ok(h.renders>before,'open header and index children refresh immediately');
    assert.equal(h.plugin.settings.imageViewer,true);assert.ok(h.workspace.calls.some(([name])=>name==='dataview:refresh-views'));
    await h.feature.selectCampaign('a');
    h.files[0].metadata.DR_end='1748-07-24';h.cache.trigger('changed',h.files[0]);await pause(230);await h.feature.ready;
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-24');assert.equal(h.commands[0].id,'open-campaign-calendar');
  }finally{h.dispose();}
  assert.equal(h.globals.TaelgarverseCalendar,undefined);assert.equal(h.cache.count,0);assert.equal(h.vault.count,0);
});

test('the whole calendar is opt-in, stops on disable, and retains campaign and custom-date settings',async()=>{
  const h=host({calendarEnabled:false});let disposed=0;
  try{
    await h.feature.ready;
    assert.equal(h.globals.TaelgarverseCalendar,undefined);assert.equal(h.reads,0);assert.equal(h.ribbons,0);
    assert.equal(h.cache.count,0);assert.equal(h.vault.count,0);assert.equal(h.commands[0].checkCallback(true),false);
    h.feature.renderSettings({},()=>{});
    assert.deepEqual(h.settings.map(row=>row.name),['Campaign calendar','Enable campaign calendar']);
    const toggle=h.settings.find(row=>row.kind==='toggle');assert.equal(toggle.value,false);
    await toggle.change(true);
    assert.equal(h.ribbons,1);assert.equal(h.commands[0].checkCallback(true),true);
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-23');
    await h.feature.selectCampaign('custom');await h.feature.setCustomDate('1748-04-06');
    const api=h.globals.TaelgarverseCalendar;
    h.feature.views.add({calendar:{dispose(){disposed++;}}});
    const closed=h.closed;await h.feature.setEnabled(false);
    assert.equal(h.globals.TaelgarverseCalendar,undefined);assert.equal(h.ribbons,0);assert.equal(disposed,1);assert.ok(h.closed>closed);
    assert.equal(h.cache.count,0);assert.equal(h.vault.count,0);assert.equal(h.commands[0].checkCallback(false),false);
    assert.throws(()=>api.getCurrentDate(),/disabled/);await assert.rejects(h.feature.data(),/disabled/);
    const reads=h.reads;h.cache.trigger('changed',h.files[0]);await h.feature.refresh();assert.equal(h.reads,reads);
    assert.equal(h.plugin.settings.calendarCampaign,'custom');assert.equal(h.plugin.settings.calendarCustomDate,'1748-04-06');
    await h.feature.setEnabled(true);
    assert.equal(h.ribbons,1);assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-04-06');
    const listeners=h.cache.count;await h.feature.setEnabled(true);assert.equal(h.ribbons,1);assert.equal(h.cache.count,listeners);
  }finally{h.dispose();}
  assert.equal(h.ribbons,0);assert.equal(h.cache.count,0);assert.equal(h.vault.count,0);
});

test('turning off during an asynchronous load cannot publish the calendar API afterwards',async()=>{
  const h=host({calendarEnabled:false});let release;
  try{
    const previous={getCurrentDate:()=> '1700-01-01'};h.globals.TaelgarverseCalendar=previous;
    const read=h.plugin.app.vault.adapter.read;
    h.plugin.app.vault.adapter.read=path=>path===registryPath
      ?new Promise(resolve=>{release=()=>resolve(read(path));}):read(path);
    const enabling=h.feature.setEnabled(true);await pause(0);
    await h.feature.setEnabled(false);release();await enabling;
    assert.equal(h.globals.TaelgarverseCalendar,previous);assert.equal(h.ribbons,0);assert.equal(h.feature.state,null);
    h.plugin.app.vault.adapter.read=read;
    await h.feature.setEnabled(true);assert.notEqual(h.globals.TaelgarverseCalendar,previous);
    await h.feature.setEnabled(false);assert.equal(h.globals.TaelgarverseCalendar,previous);
  }finally{h.dispose();}
});

test('an open Obsidian calendar and its conversion API follow vault definition changes',async()=>{
  const h=host(),{document}=imageDOM(),root=document.createElement('div');
  document.body.append(root);
  const view=h.views.get('taelgar-campaign-calendar')({contentEl:root});
  const file={path:calendarDefinitionsPath};
  const dataviewRefreshes=()=>h.workspace.calls.filter(([event])=>event==='dataview:refresh-views').length;
  try{
    await view.onOpen();
    assert.equal(root.querySelectorAll('.tc-moon-icon').length,31);
    const api=h.globals.TaelgarverseCalendar,refreshes=dataviewRefreshes();
    assert.equal(api.convertDate('DR 1748-03-17','CY').first.day,1);

    const revised=structuredClone(calendarData),dr=revised.calendars.DR;
    dr.anchor.equals.date='5881-01-02';
    dr.monthNames[6]='Highsun';
    dr.monthLengths[6]=30;dr.monthLengths[7]=32;
    dr.weekdays=['Aurora','Dawn','Glint','Day','Evening'];dr.weekdayAnchor.weekday='Glint';
    revised.moon={periodHours:720,fullMoon:'DR 1748-07-23 05:00',fullWindowHours:64,newWindowHours:64};
    h.calendarText=JSON.stringify(revised);
    h.vault.trigger('modify',file);await pause(230);await h.feature.ready;

    assert.equal(api.getCurrentDate(),'1748-07-23');
    assert.equal(api.resolveDate('DR 1748-03-17').startHour,api.resolveDate('CY 5881-01-02').startHour);
    assert.equal(api.convertDate('DR 1748-03-17','CY').first.day,2);
    assert.equal(dataviewRefreshes(),refreshes+1);
    assert.equal(root.querySelector('[data-calendar-field="month"] option[value="7"]').textContent,'Highsun');
    assert.deepEqual([...root.querySelectorAll('.tc-weekdays th')].map(cell=>cell.title),dr.weekdays);
    assert.equal(root.querySelectorAll('.tc-moon-icon').length,30);
    assert.match(root.querySelector('[data-night-date="1748-07-23"] .tc-night-label').textContent,/1748-07-23.*full moon/i);
    await assert.rejects(h.feature.setCustomDate('1748-07-31'),/not a valid DR date/);

    await h.feature.refresh();
    assert.equal(dataviewRefreshes(),refreshes+1,'unchanged definitions do not trigger another Dataview refresh');
    h.calendarText=undefined;h.vault.trigger('delete',file);await pause(230);await h.feature.ready;
    assert.match(root.querySelector('.tc-status').textContent,/Cannot read _tools\/Config\/Calendar Definitions\.json/);
    assert.equal(root.querySelectorAll('.tc-moon-icon').length,0);
    assert.throws(()=>api.resolveDate('1748-03-17'),/File missing/);

    h.calendarText=JSON.stringify(revised);h.vault.trigger('create',file);await pause(230);await h.feature.ready;
    assert.equal(root.querySelectorAll('.tc-moon-icon').length,30);
    assert.equal(api.convertDate('DR 1748-03-17','CY').first.day,2);
  }finally{view.onClose();h.dispose();}
});

test('the calendar lists imprecise dates once and loads lifecycle and inline rows on demand',async()=>{
  const h=host(),dom=imageDOM(),root=dom.document.createElement('div');
  dom.document.body.append(root);
  const records=[
    {path:'Places/Harbour.md',metadata:{DR:'1748-07',calendarEvents:[{once:{calendar:'DR',start:'1748-07'}}]}},
    {path:'Events/Occupation.md',metadata:{calendarEvents:[{once:{calendar:'DR',start:'1748-06',end:'1748-08'}}]}},
    {path:'People/Witness.md',metadata:{born:'1748-07-19'},body:'- (DR:: 1748-07-20) The [[Harbour]] opens.'},
  ];
  h.files.push(...records);
  let indexRequests=0;
  h.plugin.events={getIndex:async()=>{
    indexRequests++;
    return {rows:records.flatMap(note=>extractEventSource(note.path,{...note,body:note.body??''},eventCalendarRuntime(calendarData))
      .rows.map(row=>({...row,path:note.path})))};
  }};
  const view=h.views.get('taelgar-campaign-calendar')({contentEl:root});
  const select=date=>dom.click(root.querySelector('[data-night-date="'+date+'"]'));
  const toggle=async(key,checked)=>{
    const field=root.querySelector('[data-calendar-field="event-layer"][value="'+key+'"]');
    field.checked=checked;dom.event(field,'change');await pause(0);
  };
  const dated=()=>root.querySelector('.tc-dated-events').textContent;
  try {
    await h.feature.refresh();await view.onOpen();
    assert.equal(indexRequests,0);
    assert.deepEqual([...root.querySelectorAll('.tc-period-events a')].map(link=>link.textContent).sort(),['Harbour','Occupation']);
    select('1748-07-19');
    assert.doesNotMatch(dated(),/Witness|Harbour|Occupation/);
    assert.match(root.querySelector('.tc-ongoing-events').textContent,/Occupation/);
    assert.doesNotMatch(root.querySelector('.tc-ongoing-events').textContent,/Harbour/);
    await toggle('born',true);
    assert.ok(indexRequests>0);
    assert.match(dated(),/Witness was born/);
    select('1748-07-20');assert.doesNotMatch(dated(),/Harbour opens/);
    await toggle('inline',true);assert.match(dated(),/Harbour opens/);
    await toggle('inline',false);assert.doesNotMatch(dated(),/Harbour opens/);
  }finally{view.onClose();h.dispose();}
});

test('Dunmar sessions link to their notes on all five days, including the July 23 overlap',async()=>{
  const h=host(),dom=imageDOM(),root=dom.document.createElement('div');
  dom.document.body.append(root);
  const folder='Campaigns/Dunmari Frontier Campaign';
  const campaignName='Dunmari Frontier Campaign';
  const indexPath='Campaigns/_Index/Dunmari Frontier Index.md';
  h.indexed.index.dufr=indexPath;
  h.indexed.files.set(indexPath,{path:indexPath,metadata:{name:campaignName,campaignDirectory:folder}});
  const note=(number,title,start,end)=>({
    path:folder+'/Session Notes/Session '+number+' (DuFr).md',
    metadata:{tags:['session-note'],campaign:'dufr',sessionNumber:number,descTitle:title,
      name:'Dunmari Frontier - Session '+number,DR:start,DR_end:end},
  });
  const ambush=note(43,'Ambushes and Alliances','1748-07-19','1748-07-23');
  const charm=note(44,'Charm and Conflict','1748-07-23','1748-07-23');
  const onward=note(45,'Onward to Darba','1748-07-23','1748-08-08');
  h.files.push(ambush,charm,onward);
  const opened=[];
  h.plugin.app.workspace.openLinkText=path=>opened.push(path);
  const view=h.views.get('taelgar-campaign-calendar')({contentEl:root});
  const day=date=>root.querySelector('[data-night-date="'+date+'"]');
  const titles=date=>[...day(date).querySelectorAll('.tc-session-title')].map(label=>label.textContent);
  const toggle=(campaign,checked)=>{
    const checkbox=root.querySelector('.tc-session-options input[value="'+campaign+'"]');
    checkbox.checked=checked;
    dom.event(checkbox,'change');
  };
  const links=()=>[...root.querySelectorAll('.tc-dated-events a')];
  try{
    await h.feature.refresh();
    await view.onOpen();
    assert.equal(root.querySelector('.tc-session-filter summary').textContent,'Sessions');
    assert.deepEqual(titles('1748-07-23'),[]);
    assert.deepEqual(links(),[]);
    toggle('dufr',true);
    assert.deepEqual(titles('1748-07-18'),[]);
    for(const number of [19,20,21,22,23]) {
      const date='1748-07-'+number;
      const sessions=number===23?[ambush,charm,onward]:[ambush];
      assert.deepEqual(titles(date),sessions.map(session=>session.metadata.descTitle));
      dom.click(day(date).querySelector('.tc-session-title'));
      for(const session of sessions) {
        const link=links().find(link=>link.textContent===session.metadata.descTitle);
        assert.equal(link.parentNode.querySelector('.tc-event-span').textContent,
          campaignName+' · Session '+session.metadata.sessionNumber);
        dom.click(link);
        assert.equal(opened.at(-1),session.path);
      }
    }
    assert.deepEqual(titles('1748-07-24'),['Onward to Darba']);
    toggle('a',true);
    assert.equal(titles('1748-07-23').length,4);
    toggle('a',false);
    dom.click(root.querySelector('[data-calendar-action="next"]'));
    await h.feature.refresh();
    await view.calendar.refresh();
    assert.equal(root.querySelector('.tc-session-options input[value="dufr"]').checked,true);
    for(const date of ['1748-08-01','1748-08-08']) {
      assert.deepEqual(titles(date),['Onward to Darba']);
      dom.click(day(date));
      dom.click(links()[0]);
      assert.equal(opened.at(-1),onward.path);
    }
    assert.deepEqual(titles('1748-08-09'),[]);
    dom.click(root.querySelector('[data-calendar-action="previous"]'));
    dom.click(day('1748-07-23'));
    toggle('dufr',false);
    assert.equal(root.querySelector('.tc-session-title'),null);
    assert.deepEqual(links(),[]);
    assert.equal(h.feature.api.getContext().id,'a');
    assert.equal(h.feature.api.getCurrentDate(),'1748-07-23');
    assert.equal(h.saves,0);
  }finally{view.onClose();h.dispose();}
});

test('the day panel reads event ranges from frontmatter and saves the second calendar per campaign',async()=>{
  const h=host(),dom=imageDOM(),root=dom.document.createElement('div');
  dom.document.body.append(root);
  const view=h.views.get('taelgar-campaign-calendar')({contentEl:root});
  const event={path:'Events/Caravan Camp.md',metadata:{tags:['event'],name:'Caravan camp',DR:'1748-07-22',DR_end:'1748-07-24'}};
  h.files.push(event,
    {path:'Events/Uncertain.md',metadata:{tags:['event'],DR:'1748-07-23',DR_end:'1748-08'}},
    {path:'_DM_/Hidden.md',metadata:{tags:['event'],DR:'1748-07-23'}});
  const opened=[];
  h.plugin.app.workspace.openLinkText=(...args)=>opened.push(args);
  try{
    await view.onOpen();
    const panel=root.querySelector('.tc-day-panel');
    const selector=root.querySelector('[data-calendar-field="date-labels"]');
    const pick=id=>{
      [...selector.options].find(option=>option.value===id).selected=true;
      dom.event(selector,'change');
    };
    assert.match(panel.querySelector('h3').textContent,/23 July 1748 DR$/);
    assert.deepEqual([...panel.querySelectorAll('.tc-day-events a')].map(link=>link.textContent),['Caravan camp']);
    assert.equal(panel.querySelector('.tc-event-span').textContent,'Through 24 July DR');
    for(const day of [22,23,24])assert.ok(root.querySelector('[data-night-date="1748-07-'+day+'"] .tc-event-mark'));
    dom.click(panel.querySelector('a'));
    assert.deepEqual(opened.map(([path])=>path),[event.path]);

    pick('DN');await h.feature.displayCalendarSave;
    assert.equal(panel.querySelector('h3').textContent,'Nayan 191 · July 1');
    assert.match(panel.querySelector('.tc-reference-date').textContent,/23 July 1748 DR$/);
    assert.equal(h.plugin.settings.campaignDisplayCalendars.a,'DN');
    await h.feature.selectCampaign('b');await view.calendar.refresh();
    assert.equal(selector.value,'');
    pick('SR');await h.feature.displayCalendarSave;
    assert.equal(h.plugin.settings.campaignDisplayCalendars.b,'SR');
    await h.feature.selectCampaign('a');await view.calendar.refresh();
    assert.equal(selector.value,'DN');
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-23');

    event.metadata.DR_end='1748-07-22';
    h.cache.trigger('changed',event);await pause(230);await h.feature.ready;
    assert.equal(panel.querySelector('.tc-day-events').textContent,'No dated events');
    assert.equal(root.querySelector('[data-night-date="1748-07-23"] .tc-event-mark'),null);
  }finally{view.onClose();h.dispose();}
});

test('the Obsidian month view puts annual events and their watches beside solar dates',async()=>{
  const h=host(),dom=imageDOM(),root=dom.document.createElement('div');
  dom.document.body.append(root);
  const view=h.views.get('taelgar-campaign-calendar')({contentEl:root});
  h.files.push(
    {path:'Festival.md',metadata:{name:'Festival',calendarEvents:[{
      annual:{calendar:'DR',start:'YR-07-23'},startAt:'afternoon',
    }]}},
    {path:'Sky.md',metadata:{calendarEvents:[{id:'solar',name:'Solar date',kind:'solar',
      annual:{calendar:'DR',start:'YR-07-24'},
    }]}},
  );
  try{
    await view.onOpen();
    const panel=root.querySelector('.tc-day-panel');
    const day=date=>root.querySelector('[data-night-date="'+date+'"]');
    assert.ok(day('1748-07-23').querySelector('.tc-event-mark'));
    assert.equal(panel.querySelector('.tc-day-events a').textContent,'Festival');
    assert.equal(panel.querySelector('.tc-day-events .tc-event-span').textContent,'Begins during Afternoon watch');
    assert.equal(day('1748-07-24').querySelector('.tc-event-mark'),null);
    dom.click(day('1748-07-24'));
    assert.equal(panel.querySelector('.tc-solar-events a').textContent,'Solar date');
    assert.equal(panel.querySelector('.tc-day-events a'),null);
    assert.equal(root.querySelector('.tc-event-issues').hidden,true);
  }finally{view.onClose();h.dispose();}
});

test('the Obsidian date API queries a particular night by its DR evening date',async()=>{
  const h=host();
  try{
    await h.feature.ready;
    const api=h.globals.TaelgarverseCalendar;
    const activeDate=api.getCurrentDate();
    const night=api.nightVisibility('1748-07-02');
    assert.deepEqual(api.nightVisibility('DR 1748/183'),night);
    assert.equal(night.date,'1748-07-02');
    assert.equal(night.aboveHorizon[0].rise.minutesAfterSunset,-13);
    assert.equal(night.visible[0].kind,'full');
    assert.equal(night.visible[0].endExclusive.minutesAfterSunset,720);
    assert.throws(()=>api.nightVisibility('1748-07'),/complete DR date/);
    assert.equal(api.getCurrentDate(),activeDate);
  }finally{h.dispose();}
});

test('Custom settings validate and remember a manual date and refresh query consumers',async()=>{
  const h=host();let saved;
  try{
    await h.feature.ready;await h.feature.selectCampaign('custom');
    assert.equal(h.plugin.settings.calendarCustomDate,'1748-07-23','first selection starts at the active campaign date');
    assert.equal(h.globals.TaelgarverseCalendar.getContext().kind,'custom');
    h.feature.renderSettings({},()=>{});const date=h.settings.find(item=>item.name==='Custom date');
    const saves=h.saves,renders=h.renders;date.value='1748-02-29';await date.click();
    assert.match(date.desc,/no leap days/);assert.equal(h.saves,saves);
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-07-23');
    date.value=' DR 1748/96 ';await date.click();
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-04-06');assert.ok(h.renders>renders);
    assert.equal(h.plugin.settings.calendarCustomDate,'1748-04-06');
    for(const invalid of ['1748-04-31','1748-4-6','0000-01-01',''])await assert.rejects(h.feature.setCustomDate(invalid));
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-04-06');
    h.files[0].metadata.DR_end='1749-01-01';h.feature.ready=h.feature.refresh();await h.feature.ready;
    assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-04-06','session edits do not move the custom date');
    await h.feature.selectCampaign('b');assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1715-05-02');
    await h.feature.selectCampaign('custom');assert.equal(h.globals.TaelgarverseCalendar.getCurrentDate(),'1748-04-06');
    saved={...h.plugin.settings};
  }finally{h.dispose();}
  const reopened=host(saved);
  try{await reopened.feature.ready;assert.equal(reopened.globals.TaelgarverseCalendar.getCurrentDate(),'1748-04-06');}
  finally{reopened.dispose();}
});

test('unavailable active dates remain explicit while other campaigns and moon browsing remain available',async()=>{
  const h=host();await h.feature.ready;
  h.files[0].metadata.DR=null;delete h.files[0].metadata.DR_end;h.feature.ready=h.feature.refresh();await h.feature.ready;
  assert.throws(()=>h.globals.TaelgarverseCalendar.getCurrentDate(),/no full DR date/);
  const data=await h.feature.data();assert.equal(data.context,null);assert.match(data.error,/no full DR date/);assert.equal(data.campaigns.find(c=>c.id==='b').available,true);
  h.dispose();
  const pending=host();pending.dispose();await pending.feature.ready;assert.equal(pending.globals.TaelgarverseCalendar,undefined);
});

test('switching campaigns with an open calendar cannot deadlock its date provider',async()=>{
  const h=host();let rendering;
  try{
    await h.feature.ready;
    h.feature.views.add({calendar:{refresh(){rendering=h.feature.data();return rendering;},dispose(){}}});
    await Promise.race([h.feature.selectCampaign('b'),pause(800).then(()=>{throw new Error('Context refresh deadlocked');})]);
    assert.equal((await rendering).context.id,'b');
    h.feature.ready=h.feature.refresh();await h.feature.ready;assert.equal((await rendering).context.date,'1715-05-02');
  }finally{h.dispose();}
});
