import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {setImmediate} from 'node:timers/promises';
import {build} from 'esbuild';
import {ROOT} from '../src/config.mjs';
import {baselineViewConfig} from '../src/map-block.mjs';
import {createMapEditorDOM} from './helpers/map-editor-dom.mjs';
import {dragCrop,finishFocusStroke,nearestFocusEdge,prepareFocusPull,
  previewFocusStroke,pullFocusOutline} from '../obsidian/taelgarverse/maps/block-editor-geometry.mjs';

const style={featherPx:0,outsideFade:100};
const outline=[[5205,5505],[5800,5505],[5800,5900],[5205,5900]];
const focus={...style,outline};
const manifest={version:2,image:'core.png',sourceOffset:[5200,5500],width:1000,height:800};
const source='assets/core.map.json';
const initial={version:2,source,crop:{topLeft:'140.132',bottomRight:'150.145'},focus,
  numberedMarkers:[{number:1,at:{x:5400,y:5600},text:'Marsh'},{number:4,at:{x:5550,y:5700},text:'Harbor'},{number:9,at:{x:5900,y:6000}}],showKey:true};

test('lasso simplifies the closed outline and rejects a raw crossing',()=>{
  const input=[[0,0],[10,0],[20,0],[20,10],[20,20],[5,20],[0,20],[0,0]];
  const expected={...style,outline:[[0,0],[20,0],[20,20],[0,20]]};
  assert.deepEqual(finishFocusStroke(input,style,1),expected);
  assert.deepEqual(previewFocusStroke(input.slice(0,-1),style,1),expected);
  const crossing=[[0,0],[20,20],[0,20],[20,0]];
  assert.throws(()=>finishFocusStroke(crossing,style,100),/cross|area/);
  assert.equal(previewFocusStroke(crossing,style,1),undefined);
});

test('pulling a sparse contour keeps the rest of a long edge in place',()=>{
  const shape=[[0,100],[10000,100],[10000,500],[0,500]];
  const closest=nearestFocusEdge(shape,[5000,102],3);
  assert.deepEqual(closest,{index:0,t:.5,distance:2});
  const bent=pullFocusOutline(prepareFocusPull(shape,closest,100),[0,-50]);
  for(const expected of [[0,100],[4900,100],[5000,50],[5100,100],[10000,100],[0,500]]){
    assert.ok(bent.some(point=>String(point)===String(expected)),'keeps point '+expected.join(', '));
  }
  assert.ok(bent.find(([x])=>x===4960)[1]>50);
});

test('crop gestures use native offsets and clamp framing to the available export',()=>{
  const extent={x:5200,y:5500,width:1000,height:800},rect={x:5400,y:5700,width:300,height:200};
  assert.deepEqual(dragCrop('draw',rect,[5600,5800],[5100,5400],extent),{x:5200,y:5500,width:400,height:300});
  assert.deepEqual(dragCrop('move',rect,[5500,5800],[6200,6300],extent),{x:5900,y:6100,width:300,height:200});
  assert.deepEqual(dragCrop('nw',rect,[5400,5700],[5650,5750],extent),{x:5650,y:5750,width:50,height:150});
  assert.deepEqual(dragCrop('move',extent,[5500,5800],[6000,6100],extent),extent);
});

const artifact=await build({absWorkingDir:ROOT,entryPoints:['obsidian/taelgarverse/maps/block-editor.mjs'],
  bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian'],plugins:[{name:'editor host',setup(build){
    for(const [pattern,path] of [[/\/map-view\.mjs$/,'test-renderer'],[/\/block-editor-gestures\.mjs$/,'test-gestures'],[/\/paths\.mjs$/,'test-paths']]){
      build.onResolve({filter:pattern},()=>({path,external:true}));
    }
  }}]});
const require=createRequire(import.meta.url);
const plain=value=>JSON.parse(JSON.stringify(value));

function host(){
  const dom=createMapEditorDOM(),root=dom.document.createElement('main');
  const module={exports:{}},views=[],saves=[];
  let gestures,conflict=true,canceled=false;
  const deps={
    'test-renderer':{mountMap(figure,options){
      const view={config:JSON.parse(figure.dataset.map),figure};
      views.push(view);
      options.decorate?.({canvas:figure.querySelector('.map-canvas')});
      const dispose=()=>{view.disposed=true;};
      dispose.update=config=>{view.config=config;};
      dispose.updatePresentation=config=>{view.config={...view.config,...config};};
      return dispose;
    }},
    'test-gestures':{mountBlockGestures(options){gestures=options;return {redraw(){},cancel(){},fitCrop(){},dispose(){}};}},
    'test-paths':{},
  };
  vm.runInNewContext(artifact.outputFiles[0].text,{module,exports:module.exports,console,
    require:name=>deps[name]??require(name)});
  const config=baselineViewConfig(initial,manifest,'app://core.png');
  const control=module.exports.mountMapBlockEditor(root,{block:initial,manifest,config,onSave:async patch=>{
    saves.push(patch);
    if(conflict)throw new Error('Selected map changed. Your draft is retained.');
    return {block:{...initial,...patch,id:'map-test'}};
  },onCancel:()=>{canceled=true;}});
  const button=text=>[...root.querySelectorAll('button')].find(item=>item.textContent===text);
  const click=text=>button(text).click();
  const label=text=>[...root.querySelectorAll('label')].find(item=>item.textContent===text).querySelector('input');
  const status=()=>root.querySelector('.map-block-editor-status').textContent;
  const flip=()=>{conflict=false;};
  return {control,views,saves,gestures,button,click,label,status,flip,root,dom,get canceled(){return canceled;}};
}

test('the draft retains native geometry when reframed, supports undo, and previews the actual crop',()=>{
  const h=host();
  assert.deepEqual(h.views[0].config.crop,{x:0,y:0,width:1000,height:800});
  assert.equal(h.views[0].config.focus,undefined,'the base remains visible in crop mode');
  h.gestures.onCrop({x:5300,y:5590,width:250,height:175});
  assert.match(h.root.querySelector('.map-block-editor-crop-value').textContent,/Pixel crop · X 5300, Y 5590/);
  assert.equal(h.control.isDirty(),true);
  h.click('Preview');
  assert.deepEqual(plain(h.views[1].config.crop),{x:100,y:90,width:250,height:175});
  assert.deepEqual(plain(h.views[1].config.focus),focus);
  assert.deepEqual(plain(h.views[1].config.numberedMarkers),initial.numberedMarkers);
  assert.equal(h.views[1].config.showKey,true);
  h.click('Undo');
  assert.deepEqual(plain(h.views[1].config.crop),{x:40,y:60,width:560,height:440});
  assert.equal(h.control.isDirty(),false);
  assert.equal(h.saves.length,0);
  h.control.dispose();
});

test('number changes preserve grid endpoints and a rejected save retains the editable draft',async()=>{
  const h=host();
  h.click('Numbers');
  h.root.querySelector('.map-block-editor-number-row[data-number="4"]').click();
  h.click('Delete marker');
  h.click('Add number');
  assert.equal(h.label('Number').value,'10');
  h.label('Number').value='12';
  h.label('Key text').value='<b>East</b>';
  h.gestures.onPlace([6200,6300]);
  assert.deepEqual(plain(h.views[0].config.numberedMarkers.at(-1)),{number:12,at:{x:6199.99,y:6299.99},text:'<b>East</b>'});
  assert.equal(h.root.querySelector('.map-block-editor-number-row[data-number="12"] b'),null);
  h.click('Save');await setImmediate();
  assert.equal(h.status(),'Selected map changed. Your draft is retained.');
  assert.equal(h.control.isDirty(),true);
  assert.deepEqual(Object.keys(h.saves[0]),['numberedMarkers']);
  assert.deepEqual(plain(h.saves[0].numberedMarkers.map(item=>item.number)),[1,9,12]);
  h.flip();h.click('Save');await setImmediate();
  assert.equal(h.status(),'Map saved.');
  assert.equal(h.control.isDirty(),false);
  assert.deepEqual(plain(h.saves[1]),plain(h.saves[0]));
  assert.equal(h.button('Undo').disabled,true);
  h.click('Cancel');assert.equal(h.canceled,true);
  h.control.dispose();
});

test('focus can be cleared or replaced and an Undo restores the last whole edit',()=>{
  const h=host();
  h.click('Focus');
  assert.deepEqual(plain(h.views[0].config.focus),focus);
  const changed={...focus,outline:[[5210,5510],[5700,5510],[5700,5900],[5210,5900]]};
  h.gestures.onLive({focus:changed});
  assert.deepEqual(plain(h.views[0].config.focus),changed);
  assert.equal(h.control.isDirty(),false,'a provisional outline does not change the saved draft');
  h.gestures.onLive({});
  h.gestures.onFocus(changed);
  h.click('Clear focus');
  assert.equal(h.views[0].config.focus,undefined);
  h.click('Undo');
  assert.deepEqual(plain(h.views[0].config.focus),changed);
  h.click('Undo');
  assert.deepEqual(plain(h.views[0].config.focus),focus);
  assert.equal(h.control.isDirty(),false);
  h.control.dispose();
});
