import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {setImmediate} from 'node:timers/promises';
import {build} from 'esbuild';
import {ROOT} from '../src/config.mjs';
import {baselineViewConfig} from '../src/map-block.mjs';
import {createMapEditorDOM} from './helpers/map-editor-dom.mjs';
import {mountBlockGestures} from '../obsidian/taelgarverse/maps/block-editor-gestures.mjs';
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

function gestureMap(){
  const layers=new Set();
  const layer=(_points,options)=>({options,setBounds(){},setLatLng(){},setLatLngs(points){this.points=points;}});
  return {
    layers,
    L:{svg:()=>({remove(){}}),rectangle:layer,circleMarker:layer,polyline:layer,layerGroup:()=>({
      addTo(){return this;},hasLayer:item=>layers.has(item),addLayer:item=>layers.add(item),
      removeLayer:item=>layers.delete(item),remove:()=>layers.clear()
    })},
    map:{createPane:()=>({style:{}}),getZoom:()=>0,mouseEventToContainerPoint:event=>event,
      containerPointToLatLng:({clientX,clientY})=>({lat:manifest.height-clientY,lng:clientX})}
  };
}

function host({initialBlock=initial,realGestures=false}={}){
  const dom=createMapEditorDOM(),root=dom.document.createElement('main');
  const module={exports:{}},views=[],saves=[];
  const {L,map,layers}=gestureMap();
  let authorCanvas;
  let gestures,conflict=true,canceled=false;
  const deps={
    'test-renderer':{mountMap(figure,options){
      const view={config:JSON.parse(figure.dataset.map),figure};
      views.push(view);
      const canvas=figure.querySelector('.map-canvas');
      if(!authorCanvas)authorCanvas=canvas;
      const cleanup=options.decorate?.({L,map,canvas});
      const dispose=()=>{cleanup?.();view.disposed=true;};
      dispose.update=config=>{view.config=config;};
      dispose.updatePresentation=config=>{view.config={...view.config,...config};};
      return dispose;
    }},
    'test-gestures':{mountBlockGestures(options){
      gestures=options;
      return realGestures?mountBlockGestures(options):{redraw(){},cancel(){},fitCrop(){},dispose(){}};
    }},
    'test-paths':{},
  };
  vm.runInNewContext(artifact.outputFiles[0].text,{module,exports:module.exports,console,
    require:name=>deps[name]??require(name)});
  const config=baselineViewConfig(initialBlock,manifest,'app://core.png');
  const control=module.exports.mountMapBlockEditor(root,{block:initialBlock,manifest,config,onSave:async patch=>{
    saves.push(patch);
    if(conflict)throw new Error('Selected map changed. Your draft is retained.');
    return {block:{...initialBlock,...patch,id:'map-test'}};
  },onCancel:()=>{canceled=true;}});
  const button=text=>[...root.querySelectorAll('button')].find(item=>item.textContent===text);
  const click=text=>button(text).click();
  const label=text=>[...root.querySelectorAll('label')].find(item=>item.textContent===text).querySelector('input');
  const status=()=>root.querySelector('.map-block-editor-status').textContent;
  const flip=()=>{conflict=false;};
  const pointer=(type,[x,y],pointerType='mouse')=>{
    const event=new dom.window.Event(type,{bubbles:true,cancelable:true});
    Object.assign(event,{pointerId:1,button:0,pointerType,clientX:x-manifest.sourceOffset[0],clientY:y-manifest.sourceOffset[1]});
    authorCanvas.dispatchEvent(event);
    return event;
  };
  return {control,views,saves,gestures,button,click,label,status,flip,root,dom,layers,pointer,
    get canceled(){return canceled;}};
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

test('Delete point shows contour anchors, handles a tap, and groups each deletion into one Undo',()=>{
  const h=host({realGestures:true});
  h.click('Focus');
  const anchors=()=>[...h.layers].find(layer=>layer.options.className==='map-block-focus-points');
  assert.equal(anchors(),undefined);
  h.click('Delete point');
  assert.equal(h.button('Delete point').getAttribute('aria-pressed'),'true');
  assert.equal(anchors().points.length,4);
  assert.equal(h.pointer('pointerdown',[5500,5505]).defaultPrevented,false,'edges between anchors still pan');
  h.pointer('pointerdown',outline[0]);
  h.pointer('pointerup',[5250,5505]);
  assert.equal(h.control.isDirty(),false,'dragging an anchor does not delete it');
  h.pointer('pointerdown',outline[0],'touch');
  h.pointer('pointerup',[5210,5505],'touch');
  const triangle={...focus,outline:outline.slice(1)};
  assert.deepEqual(plain(h.views[0].config.focus),triangle);
  assert.equal(anchors().points.length,3);
  h.pointer('pointerdown',outline[1]);
  h.pointer('pointerup',outline[1]);
  assert.match(h.status(),/at least three points/);
  assert.deepEqual(plain(h.views[0].config.focus),triangle);
  h.click('Preview');
  assert.deepEqual(plain(h.views[1].config.focus),triangle);
  h.click('Undo');
  assert.deepEqual(plain(h.views[1].config.focus),focus);
  h.click('Back to editing');
  assert.equal(h.control.isDirty(),false);
  assert.equal(anchors().points.length,4);
  h.click('Redraw');
  assert.equal(anchors(),undefined);
  assert.equal(h.button('Delete point').getAttribute('aria-pressed'),'false');
  h.control.dispose();
});

test('Delete point rejects a new crossing and keeps the previous contour',()=>{
  const concave={...focus,outline:[[0,0],[20,0],[20,20],[12,20],[12,4],[8,4],[8,20],[0,20],[0,14],[6,12],[0,10]]
    .map(([x,y])=>[5300+x*20,5570+y*20])};
  const h=host({initialBlock:{...initial,focus:concave},realGestures:true});
  h.click('Focus');
  h.click('Delete point');
  h.pointer('pointerdown',concave.outline[6]);
  h.pointer('pointerup',concave.outline[6]);
  assert.match(h.status(),/must not cross or touch itself/);
  assert.deepEqual(plain(h.views[0].config.focus),concave);
  assert.equal(h.control.isDirty(),false);
  assert.equal(h.button('Undo').disabled,true);
  h.control.dispose();
});

test('fade input and readout use whole percentages and feather edits preserve authored fractional fade',async()=>{
  const fractional={...focus,outsideFade:62.6};
  const h=host({initialBlock:{...initial,focus:fractional}});
  h.click('Focus');
  const range=h.root.querySelector('input[type="range"]');
  const readout=h.root.querySelector('.map-block-editor-fade-value');
  const input=(node,type,value)=>{
    node.value=value;
    node.dispatchEvent(new h.dom.window.Event(type));
  };
  assert.equal(range.step,'1');
  assert.equal(range.value,'63');
  assert.equal(readout.textContent,'63%');
  assert.equal(h.views[0].config.focus.outsideFade,62.6);
  input(h.label('Feather (px)'),'change','35');
  h.flip();
  h.click('Save');await setImmediate();
  assert.deepEqual(plain(h.saves[0]),{focus:{...fractional,featherPx:35}});
  input(range,'input','48.9');
  assert.equal(h.views[0].config.focus.outsideFade,49);
  assert.equal(readout.textContent,'49%');
  assert.equal(h.control.isDirty(),false);
  input(range,'change','48.9');
  assert.equal(h.control.isDirty(),true);
  assert.equal(range.value,'49');
  assert.equal(h.views[0].config.focus.outsideFade,49);
  h.click('Undo');
  assert.equal(h.views[0].config.focus.outsideFade,62.6);
  assert.equal(readout.textContent,'63%');
  h.control.dispose();
});
