import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {build} from 'esbuild';
import {parseHTML} from 'linkedom';
import {ROOT} from '../src/config.mjs';
import {eventCalendarRuntime} from '../src/event-time.mjs';
import {data} from './helpers/calendar.mjs';
import {codeMirrorHost} from './helpers/codemirror-host.mjs';

const compiled=await build({absWorkingDir:ROOT,entryPoints:['obsidian/taelgarverse/features/live-dates.mjs'],
  write:false,bundle:true,platform:'node',format:'cjs',external:['obsidian','@codemirror/*'],logLevel:'silent'});

function editorHost(lines,{live=true,calendar=Promise.resolve(eventCalendarRuntime(data)),protectedText=[]}={}){
  const cm=codeMirrorHost(),module={exports:{}},listeners=new Set();
  const {document}=parseHTML('<div></div>'),language={syntaxTree:state=>state.tree,tokenClassNodeProp:Symbol()};
  const host={obsidian:{Component:class{},editorLivePreviewField:Symbol()},'@codemirror/state':cm.state,
    '@codemirror/view':cm.view,'@codemirror/language':language};
  vm.runInNewContext(compiled.outputFiles[0].text,{module,exports:module.exports,console,require:name=>host[name]});
  let editorClass;
  new module.exports.LiveDatesFeature({events:{getCalendar:()=>calendar,subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);}},
    registerEditorExtension:value=>{editorClass=value;}}).onload();
  const source=lines.join('\n');
  let offset=0;
  const positions=lines.map((text,i)=>{const from=offset,to=from+text.length;offset=to+1;return {from,to,text,number:i+1};});
  // Syntax node classes match those supplied by Obsidian's Markdown parser.
  const nodes=protectedText.map(([text,syntax])=>{
    const from=source.indexOf(text);assert.notEqual(from,-1);
    return {from,to:from+text.length,name:syntax,type:{prop:()=>syntax}};
  }).sort((a,b)=>a.from-b.from);
  const doc={line:n=>positions[n-1],lineAt:pos=>positions.find(line=>line.to>=pos)};
  const tree={length:source.length,iterate({from,to,enter}){for(const node of nodes)if(from<node.to && to>node.from)enter(node);}};
  const view={dom:document.body,visibleRanges:[{from:0,to:source.length}],state:{field:()=>live,
    selection:{ranges:[{from:0,to:0}]},doc,tree},dispatch:({effects})=>update({}, {transactions:[{effects:[effects]}]})};
  const editor=new editorClass(view);
  function update(fields,changes){
    const startState=view.state;
    view.state={...startState,...fields};
    editor.update({startState,state:view.state,view,transactions:[],...changes});
  }
  return {source,editor,listeners,flush:()=>new Promise(resolve=>setImmediate(resolve)),widgets:()=>Array.from(editor.decorations.ranges,r=>{
    const el=r.value.widget.toDOM(view);
    return {raw:source.slice(r.from,r.to),label:el.textContent,error:el.title,code:el.classList.contains('cm-inline-code')};
  }),select(...ranges){update({selection:{ranges:ranges.map(([from,to=from])=>({from,to}))}},{selectionSet:true});},
  live(value){update({field:()=>value},{});},
  calendar(promise){calendar=promise;for(const listener of listeners)listener();}};
}

test('Live Preview projects visible calendar fields while examples, frontmatter, comments and fenced code retain their spelling',async()=>{
  const field='(DR:: 1748-03-17){as=CY format=long}';
  const lines=['---','field: (DR:: 1730)','---','Outside '+field+' and (recharge:: mist).',
    'Write `'+field+'` here.','%% (DR:: 1748) %%','```yaml','field: (DR:: 1720)','```'];
  const h=editorHost(lines,{protectedText:[['field: (DR:: 1730)','hmd-frontmatter'],['`'+field+'`','inline-code'],
    ['%% (DR:: 1748) %%','comment'],['field: (DR:: 1720)','HyperMD-codeblock']]});
  await h.flush();
  assert.deepEqual(h.widgets().map(x=>[x.label,x.code]),[['CY 5881-01-01',false],[field,true]]);
  const position=h.source.indexOf('{as=');
  h.select([position+2]);
  assert.deepEqual(h.widgets().map(x=>[x.raw,x.label]),[['(DR:: 1748-03-17)','(DR:: 1748-03-17)'],[field,field]]);
  h.select([position-4]);
  assert.deepEqual(h.widgets().map(x=>x.label),[field]);
  h.live(false);assert.equal(h.widgets().length,0);
  h.live(true);h.select([0]);assert.equal(h.widgets()[0].label,'CY 5881-01-01');
  h.editor.destroy();assert.equal(h.listeners.size,0);
});

test('Live Preview keeps malformed ranges literal beside unrelated Dataview fields and exposes each selection',async()=>{
  const bad='(DR:: 1748) - (DR:: 1749)',unknown='[QQ:: 4]';
  const h=editorHost(['Ordinary (charge:: full).','Example '+bad+' and '+unknown]);
  await h.flush();
  assert.deepEqual(h.widgets().map(x=>x.label),[bad,unknown]);
  assert.match(h.widgets()[0].error,/Multiple inline start dates/);
  assert.match(h.widgets()[1].error,/Unknown calendar/);
  h.select([h.source.indexOf('1748')],[h.source.indexOf('QQ')]);
  assert.deepEqual(h.widgets().map(x=>x.label),['(DR:: 1749)']);
  h.select([h.source.indexOf('1748'),h.source.indexOf('1749')+1]);
  assert.deepEqual(h.widgets().map(x=>x.label),[unknown]);
  h.editor.destroy();
});

test('calendar loading across a Source Mode toggle and calendar changes refresh existing live editors',async()=>{
  let resolveCalendar;
  const h=editorHost(['Start.','On (DR:: 1748-03-17){as=CY}.'],{calendar:new Promise(r=>{resolveCalendar=r;})});
  h.live(false);resolveCalendar(eventCalendarRuntime(data));await h.flush();
  assert.equal(h.widgets().length,0);
  h.live(true);assert.equal(h.widgets()[0].label,'CY 5881-01-01');
  h.calendar(Promise.resolve(eventCalendarRuntime()));await h.flush();
  assert.match(h.widgets()[0].error,/Unknown display calendar/);
  h.calendar(Promise.reject(new Error('Invalid calendar definitions')));await h.flush();
  assert.equal(h.widgets().length,0);
  h.calendar(Promise.resolve(eventCalendarRuntime(data)));await h.flush();
  assert.equal(h.widgets()[0].label,'CY 5881-01-01');
  h.editor.destroy();
});
