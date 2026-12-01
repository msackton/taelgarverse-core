import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {parseHTML} from 'linkedom';
import {ROOT} from '../src/config.mjs';
import {headerFixture} from './helpers/header-fixture.mjs';
import {calendarDefinitionsPath} from '../src/calendar-engine.mjs';
import {data as calendarData} from './helpers/calendar.mjs';

const require=createRequire(import.meta.url);
const compiled=await build({absWorkingDir:ROOT,stdin:{contents:"export * from './obsidian/taelgarverse/services/events.mjs'; export * from './obsidian/taelgarverse/features/events.mjs';",resolveDir:ROOT},
  write:false,bundle:true,platform:'node',format:'cjs',external:['obsidian'],logLevel:'silent'});

function host(extraFiles=[]) {
  const {document}=parseHTML('<div></div>');
  const files=new Map([['History/A.md','- (DR:: 1740): First record.'],['History/B.md','- (DR:: 1740): Second record.'],
    ['History/_generated/Draft.md','- (DR:: 1740): Draft record.'],...extraFiles]);
  let calendarText=JSON.stringify(calendarData);
  const counts=new Map(),handlers=new Map(),reloads=[],workspaceListeners=new Map(),leaves=[];
  class Component {
    constructor(){this.children=[];this.cleanup=[];}
    addChild(child){this.children.push(child);child.ready=child.onload?.();return child;}
    removeChild(child){this.children=this.children.filter(item=>item!==child);child.unload();}
    register(cleanup){this.cleanup.push(cleanup);}
    registerEvent(cleanup){this.register(cleanup);}
    unload(){this.onunload?.();this.children.forEach(child=>child.unload());this.cleanup.forEach(fn=>fn());}
  }
  class MarkdownRenderChild extends Component {constructor(el){super();this.containerEl=el;}}
  const MarkdownRenderer={async render(app,text,cell,path){cell.textContent=text;cell.dataset.source=path;}};
  const module={exports:{}};
  vm.runInNewContext(compiled.outputFiles[0].text,{module,exports:module.exports,structuredClone,setTimeout,clearTimeout,
    require:name=>name==='obsidian'?{Component,MarkdownRenderChild,MarkdownRenderer}:require(name)});
  const app={vault:{
    on(name,callback){handlers.set(name,callback);return ()=>handlers.delete(name);},
    getMarkdownFiles:()=>[...files.keys()].map(path=>({path})),
    adapter:{read:async path=>{
      assert.equal(path,calendarDefinitionsPath);
      counts.set(path,(counts.get(path) || 0)+1);
      return calendarText;
    }},
    cachedRead:async({path})=>{counts.set(path,(counts.get(path) || 0)+1);return files.get(path);}
  },metadataCache:{getFirstLinkpathDest:target=>files.has(target)?{path:target}:null},workspace:{
    openLinkText(){},getLeavesOfType:()=>leaves,
    on(name,callback){workspaceListeners.set(name,callback);return ()=>workspaceListeners.delete(name);},
    trigger(name){workspaceListeners.get(name)?.();}
  }};
  const events=new module.exports.ObsidianEventService(app);
  events.onload();
  const snapshot={runtime:headerFixture({baseNotes:Object.fromEntries([...files.keys()].map(path=>[path,{}]))}).runtime,fallback:'1740-12-31'};
  const processors=new Map();let inline;
  const feature=new module.exports.EventsFeature({app,events,snapshots:{getSnapshot:async()=>snapshot,subscribe:()=>()=>{}},
    registerMarkdownPostProcessor:callback=>{inline=callback;},
    registerMarkdownCodeBlockProcessor:(language,callback)=>processors.set(language,callback)});
  feature.onload();
  return {files,counts,events,handlers,reloads,document,inline,leaves,setCalendar(data){calendarText=JSON.stringify(data);},render(source='yearStart: 1740',language='taelgar-events') {
    const el=document.createElement('div'),parent=new Component();
    const child=processors.get(language)(source,el,{sourcePath:'Timeline.md',addChild:child=>parent.addChild(child)});
    const render=child.render.bind(child);
    child.render=()=>{const pending=render();reloads.push(pending);return pending;};
    return {el,child,parent};
  }};
}

test('two native Obsidian timelines share the first scan and reread only the edited file',async t=>{
  const h=host();
  t.after(()=>h.events.unload());
  const first=h.render(),second=h.render();
  t.after(()=>{first.parent.unload();second.parent.unload();});
  await Promise.all([first.child.ready,second.child.ready]);
  assert.deepEqual([...h.counts],[[calendarDefinitionsPath,1],['History/A.md',1],['History/B.md',1]]);
  assert.match(first.el.textContent,/First record.*Second record/);
  assert.equal(second.el.querySelector('[data-source]').dataset.source,'History/A.md');
  h.files.set('History/A.md','- (DR:: 1740): Edited record.');
  h.handlers.get('modify')({path:'History/A.md'});
  await new Promise(resolve=>setTimeout(resolve,110));
  await Promise.all(h.reloads);
  assert.deepEqual([...h.counts],[[calendarDefinitionsPath,1],['History/A.md',2],['History/B.md',1]]);
  assert.match(first.el.textContent,/Edited record/);
  assert.match(second.el.textContent,/Edited record/);
});

test('Obsidian timelines show the selected calendar and preserve uncertain dates and qualifiers',async t=>{
  const h=host([
    ['Events/Early.md','---\ntags: [event]\nDR: 1500\n---\n'],
    ['Events/Harvest.md','---\ntags: [event]\nDR: 1749-11-16\nDR_end: 1749-11-17\n---\n- ((DR:: 1749-11-18)) Morning: A record.'],
  ]);
  const timeline=h.render('yearStart: 1500\nyearEnd: 1749\nsources: [{ folder: Events }]\ndateCalendar: DN');
  t.after(()=>{timeline.parent.unload();h.events.unload();});
  await timeline.child.ready;
  const dates=()=>[...timeline.el.querySelectorAll('tbody tr td:first-child')];
  assert.equal(timeline.el.querySelector('th').textContent,'Date (DN)');
  assert.match(dates()[0].textContent,/1500/);
  assert.match(dates()[0].title,/DN/);
  assert.equal(dates()[1].textContent,'Nayan 192 · November 1–2');
  assert.equal(dates()[2].textContent,'(Nayan 192 · November 3), Morning');
  const edited=structuredClone(calendarData);
  edited.calendars.DN.monthNames[10]='Harvest';
  h.setCalendar(edited);h.handlers.get('modify')({path:calendarDefinitionsPath});
  await new Promise(resolve=>setTimeout(resolve,110));await Promise.all(h.reloads);
  assert.equal(dates()[1].textContent,'Nayan 192 · Harvest 1–2');
  assert.equal(h.counts.get('Events/Harvest.md'),1);
  assert.equal(h.counts.get(calendarDefinitionsPath),2);
});

test('date review follows the parser and clears after source corrections',async t=>{
  const path='History/Problems.md';
  const h=host([[path,'- (DR:: 1740-01-02) - (DR:: 1740-01-04): Wrong range.\n- (ZZ:: 42): Unknown reckoning.\n\n> [!info] The company\n> *Featuring: the travelers*\n> *In Taelgar: (DR:: 1748) to (DR:: 1749)*']]);
  const review=h.render('','taelgar-date-review'),timeline=h.render();
  t.after(()=>{review.parent.unload();timeline.parent.unload();h.events.unload();});
  await Promise.all([review.child.ready,timeline.child.ready]);
  assert.equal(review.el.querySelectorAll('tbody tr').length,3);
  assert.match(review.el.textContent,/line 6.*Session header.*Multiple inline start dates/);
  assert.match(review.el.textContent,/line 1/);assert.match(review.el.textContent,/line 2/);
  assert.doesNotMatch(timeline.el.textContent,/Wrong range|Unknown reckoning/);
  h.files.set(path,'- (DR:: 1740-01-02) - (DR_end:: 1740-01-04): Corrected range.');
  h.handlers.get('modify')({path});
  await new Promise(resolve=>setTimeout(resolve,110));await Promise.all(h.reloads);
  assert.match(review.el.textContent,/No date issues/);
  assert.match(timeline.el.textContent,/Corrected range/);
});

test('reading view translates dates in prose and leaves source code alone',async t=>{
  const h=host();t.after(()=>h.events.unload());
  const element=h.document.createElement('div');
  element.innerHTML='<p>On (DR:: 1748-03-17){as=CY}.</p><pre><code>(DR:: 1748-03-17){as=CY}</code></pre>';
  await h.inline(element);
  assert.equal(element.querySelector('p').textContent,'On CY 5881-01-01.');
  assert.equal(element.querySelector('code').textContent,'(DR:: 1748-03-17){as=CY}');
  element.innerHTML='<p><strong>(DR:: 1748){as=CY}</strong> through <em>(DR:: 1749)</em>.</p><p>In <strong>(DR:: 1748)</strong> she left on <em>(DR:: 1748-04-02)</em>.</p>';
  await h.inline(element);
  assert.deepEqual([...element.querySelectorAll('p')].map(p=>p.textContent),
    ['(DR:: 1748){as=CY} through (DR:: 1749).','In DR 1748 she left on Apr 2, 1748 DR.']);
});

test('open reading views refresh inline dates when definitions change or recover',async t=>{
  const h=host();t.after(()=>h.events.unload());
  const containerEl=h.document.createElement('div');
  let pending,redraws=0;
  const raw='(DR:: 1748-03-17){as=CY}';
  const redraw=()=>{containerEl.textContent=raw;pending=h.inline(containerEl);redraws++;};
  h.leaves.push({view:{containerEl,getMode:()=>'preview',previewMode:{rerender:redraw}}});
  redraw();await pending;assert.equal(containerEl.textContent,'CY 5881-01-01');
  h.setCalendar({});h.handlers.get('modify')({path:calendarDefinitionsPath});
  await pending;assert.equal(containerEl.textContent,raw);
  h.setCalendar(calendarData);h.handlers.get('modify')({path:calendarDefinitionsPath});
  await pending;assert.equal(containerEl.textContent,'CY 5881-01-01');
  h.handlers.get('modify')({path:'History/A.md'});assert.equal(redraws,3);
});

test('reading view retains date source and ordinary fields during concurrent Dataview rendering',async t=>{
  const h=host();t.after(()=>h.events.unload());
  const element=h.document.createElement('div');
  element.innerHTML='<p>On (DR:: 1748-03-17){as=CY format=long}; (recharge:: mirror).</p>'
    +'<p><em>(DR:: 1748)</em> to <strong>(DR:: 1749)</strong> and [ZZ:: 400].</p>'
    +'<p>Write <code>(DR:: 1748-03-17){as=CY}</code> to display (DR:: 1748-03-17){as=CY}.</p>';
  function prettyRenderFields(){
    // Dataview's pretty renderer reads serialized HTML and recreates all
    // children of a paragraph where it finds any field, invalidating handles.
    for(const p of element.querySelectorAll('p')){
      const html=p.innerHTML.replace(/[[(]([A-Za-z]+)::\s*([^\])]+)[\])]/g,(_raw,key,value)=>
        '<span class="dataview inline-field"><span data-dv-key="'+key+'">'+(key==='DR'?'March 17, 1748':value)+'</span></span>');
      if(html!==p.innerHTML)p.innerHTML=html;
    }
  }
  const pending=h.inline(element);
  prettyRenderFields();
  assert.match(element.textContent,/March 17, 1748/);
  await pending;
  prettyRenderFields();
  assert.equal(element.querySelector('p').textContent,'On CY 5881-01-01; mirror.');
  assert.equal(element.querySelector('[data-dv-key="recharge"]').textContent,'mirror');
  assert.equal(element.querySelectorAll('p')[1].textContent,'(DR:: 1748) to (DR:: 1749) and [ZZ:: 400].');
  assert.equal(element.querySelector('em').textContent,'(DR:: 1748)');
  assert.equal(element.querySelector('code').textContent,'(DR:: 1748-03-17){as=CY}');
  assert.equal(element.querySelectorAll('p')[2].textContent,'Write (DR:: 1748-03-17){as=CY} to display CY 5881-01-01.');
  assert.equal(element.querySelectorAll('[data-taelgar-inline-slot]').length,0);
});
