import test from 'node:test';
import assert from 'node:assert/strict';
import {addMapBaseline,gridDetail,SQUARE_DETAIL_MIN_PIXELS} from '../src/browser/map-baseline.mjs';

function setup({visible=true,showCoordinates=true,view='grid',zoom=0,sourceOffset,registration,grid={},latitude=false,
  crop={x:100,y:100,width:300,height:300},viewport={x:0,y:0,width:500,height:500}}={}) {
  const layers=[],events=new Map(),frames=new Map();let nextFrame=0,copied;
  class Element {
    constructor(){this.children=[];this.listeners={};this.style={};this.textContent='';this.classes=new Set();this.classList={contains:name=>this.classes.has(name)};}
    setAttribute(name,value){this[name]=value;}
    append(...items){this.children.push(...items);}
    addEventListener(name,fn){this.listeners[name]=fn;}
    removeEventListener(name){delete this.listeners[name];}
    focus(){this.focused=true;}
    remove(){this.removed=true;}
    click(){if(!this.disabled && !this.hidden)return this.listeners.click?.();}
  }
  const doc={createElement:()=>new Element(),createElementNS:()=>new Element(),createTextNode:text=>({textContent:text}),defaultView:{
    requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame;},cancelAnimationFrame:id=>frames.delete(id),
    navigator:{clipboard:{writeText:async text=>{copied=text;}}},
  }};
  const canvas=new Element(),caption=new Element(),figure={querySelector:()=>caption};canvas.ownerDocument=doc;
  const map={on(names,fn){for(const name of names.split(' '))events.set(name,fn);},off(names){for(const name of names.split(' '))events.delete(name);},
    zoom,getZoom(){return this.zoom;},getZoomScale:(to,from)=>2**(to-from),
    overlayPane:new Element(),panes:[],getPane(){return this.overlayPane;},
    createPane(name,parent){const pane=new Element();parent.append(pane);this.panes.push(pane);return pane;},
    center:{lat:800,lng:200},getCenter(){return this.center;},
    viewport,getBounds(){const rect=this.viewport;return {getNorth:()=>1000-rect.y,getSouth:()=>1000-rect.y-rect.height,getWest:()=>rect.x,getEast:()=>rect.x+rect.width};}};
  const layer=(kind,points,options)=>({kind,points,options,children:[],addTo(parent){layers.push(this);parent.children?.push(this);return this;},
    setLatLngs(points){this.points=points;this.updates=(this.updates??0)+1;},setStyle(style){Object.assign(this.options,style);},bringToBack(){this.atBack=true;return this;},bringToFront(){return this;},
    removeLayer(child){this.children=this.children.filter(item=>item!==child);child.remove();},
    clearLayers(){for(const child of this.children)child.remove();this.children=[];},remove(){this.clearLayers();this.removed=true;}});
  const L={DomEvent:{disableClickPropagation:element=>{element.disabledPropagation=true;}},canvas:options=>layer('renderer',[],options),layerGroup:()=>layer('group',[]),svgOverlay:(svg,bounds,options)=>({...layer('svg',bounds,options),svg}),
    marker:(points,options)=>layer('marker',points,options),divIcon:options=>options,
    polygon:(points,options)=>layer('polygon',points,options),polyline:(points,options)=>layer('line',points,options)};
  const dispose=addMapBaseline(L,map,canvas,figure,{bounds:[[0,0],[1000,1000]],crop,sourceOffset,registration,
    grid:{visible,view,showCoordinates,...grid}},{latitude});
  const controls=caption.children[0],[label,latitudeLabel]=controls.children,select=label.children[1],latitudeSelect=latitudeLabel?.children[1];
  const [readout]=canvas.children,[state,output,nativeOutput,...remaining]=readout.children;
  const latitudeOutput=latitude?remaining.shift():undefined;
  const [hint,keyboardHint,copy,copyNative,clear,status]=remaining;
  const [fineLines,gridLines,atlasLines,parentHighlight,selection,minorLatitude,majorLatitude]=layers.filter(item=>item.kind==='line');
  return {layers,canvas,readout,state,output,hint,keyboardHint,copy,copyNative,nativeOutput,clear,status,select,controls,events,frames,map,dispose,
    fineLines,gridLines,atlasLines,parentHighlight,selection,latitudeOutput,latitudeSelect,minorLatitude,majorLatitude,get copied(){return copied;},
    get markers(){return layers.filter(l=>l.kind==='marker' && !l.removed);},
    event:(name,point=[200,200],target)=>events.get(name)?.({latlng:{lng:point[0],lat:1000-point[1]},originalEvent:{target}}),
    key:(key,modifiers)=>canvas.listeners.keydown?.({target:canvas,key,...modifiers,preventDefault(){this.defaultPrevented=true;}}),
    changeLayer:value=>{select.value=value;select.listeners.change();},
    changeLatitude:value=>{latitudeSelect.value=value;latitudeSelect.listeners.change();},
    flush:()=>{for(const [id,fn] of frames){frames.delete(id);fn();}}};
}

test('the layer selector stands alone, and on-map copy actions require explicit selection',async()=>{
  const m=setup();
  assert.deepEqual(m.select.children.map(option=>option.textContent),['Off','Grid','Grid atlas']);
  assert.equal(m.controls.children.length,1,'the coordinate readout is outside the layer controls');
  assert.equal(m.readout.hidden,false);
  assert.equal(m.hint.textContent,'Click a square to select');
  assert.equal(m.keyboardHint.textContent,'Press Enter to select the center');
  assert.equal(m.state.hidden,true);
  assert.equal(m.clear.hidden,true);
  assert.ok(m.gridLines.points.length);
  for(const busy of ['map-measuring','map-editing']){
    m.canvas.classes.add(busy);m.key('Enter');m.event('click');
    assert.equal(m.copy.hidden,true);m.canvas.classes.delete(busy);
  }
  m.event('mousemove');assert.equal(m.output.textContent,'006.006 · 24-mile square');assert.equal(m.copy.hidden,true);
  for(const modifier of ['repeat','metaKey','ctrlKey','altKey','shiftKey']){
    m.key('Enter',{[modifier]:true});assert.equal(m.state.hidden,true);
  }
  m.key('Enter');assert.equal(m.copy.hidden,false);assert.equal(m.clear.hidden,false);
  assert.equal(m.state.textContent,'Selected');assert.equal(m.state.hidden,false);
  m.event('mousemove',[300,300]);assert.equal(m.output.textContent,'006.006 · 24-mile square');
  await m.copy.click();assert.equal(m.copied,'006.006');assert.equal(m.status.textContent,'Grid reference copied');
  await m.copyNative.click();assert.equal(m.copied,'200,200');
  m.key('Escape');assert.equal(m.copy.hidden,true);assert.equal(m.clear.hidden,true);
  m.changeLayer('off');assert.equal(m.copy.hidden,true);assert.equal(m.readout.hidden,true);
  assert.equal(m.output.textContent,'');
  assert.ok([m.fineLines,m.gridLines,m.atlasLines,m.selection,m.parentHighlight].every(line=>line.points.length===0));
  m.changeLayer('grid');assert.equal(m.readout.hidden,false);assert.equal(m.copy.hidden,true);m.dispose();
});

test('only real map targets select a location; transient hover clears outside the map and when the view moves',()=>{
  const m=setup();
  const target=selector=>({closest:selectors=>selectors.split(',').includes(selector)?{}:null});
  m.event('mousemove');assert.equal(m.output.hidden,false);
  m.canvas.listeners.mouseleave();assert.equal(m.output.hidden,true);
  m.event('mousemove');m.event('movestart');assert.equal(m.output.hidden,true);
  m.event('mousemove');assert.equal(m.output.hidden,true,'hover waits for the map to settle');
  m.event('moveend');m.flush();m.event('mousemove');assert.equal(m.output.hidden,false);
  m.event('zoomstart');assert.equal(m.output.hidden,true);m.event('zoomend');m.flush();
  for(const selector of ['.leaflet-control','.leaflet-marker-icon','a','button']){
    m.event('click',[200,200],target(selector));assert.equal(m.state.hidden,true);
  }
  assert.equal(m.readout.disabledPropagation,true);
  m.event('click');m.canvas.listeners.mouseleave();m.event('movestart');
  assert.equal(m.state.hidden,false,'an explicit selection survives movement');
  m.event('moveend');m.flush();m.dispose();
});

test('X/Y tracks actual hovered pixels at native zoom and requires a new precise selection after zooming in',async()=>{
  const m=setup({zoom:-.25,sourceOffset:[5200,5500]});
  m.event('mousemove',[264.9,194.1]);assert.equal(m.nativeOutput.hidden,true);
  m.event('click',[264.9,194.1]);
  assert.equal(m.output.textContent,'143.137 · 24-mile square');
  assert.equal(m.hint.textContent,'Zoom in for X/Y');
  m.map.zoom=0;m.event('zoomend');m.flush();
  assert.equal(m.output.textContent,'143.137 · 24-mile square','native resolution has its own zoom threshold');
  assert.equal(m.nativeOutput.hidden,true);assert.equal(m.copyNative.hidden,true);
  assert.equal(m.hint.textContent,'Click the map again for X/Y');
  m.clear.click();assert.equal(m.canvas.focused,true);
  m.event('mousemove',[266.8,196.5]);assert.equal(m.nativeOutput.textContent,'X 5466, Y 5696');assert.equal(m.copyNative.hidden,true);
  m.event('mousemove',[264.9,194.1]);assert.equal(m.nativeOutput.textContent,'X 5464, Y 5694');
  m.event('click',[264.9,194.1]);await m.copyNative.click();assert.equal(m.copied,'5464,5694');
  m.map.zoom=-.25;m.event('zoomend');m.flush();
  assert.equal(m.nativeOutput.hidden,true);assert.equal(m.copyNative.hidden,true);
  m.map.zoom=0;m.event('zoomend');m.flush();
  assert.equal(m.nativeOutput.textContent,'X 5464, Y 5694');
  await m.copyNative.click();assert.equal(m.copied,'5464,5694','a selection made at native resolution retains its precision');m.dispose();
});

test('the same selected source pixel yields both reference formats and survives hidden detail',async()=>{
  const m=setup({sourceOffset:[5200,5500]});
  m.event('click',[264.9,194.1]);
  await m.copy.click();assert.equal(m.copied,'143.137');
  assert.equal(m.nativeOutput.textContent,'X 5464, Y 5694');
  const updates=m.selection.updates;
  m.changeLayer('atlas');await m.copy.click();assert.equal(m.copied,'15.14.26');
  assert.equal(m.selection.updates,updates,'changing the reference syntax keeps the same selected square');
  m.map.zoom=1;m.event('zoomend');m.flush();
  await m.copy.click();assert.equal(m.copied,'15.14.26/12');
  assert.equal(m.parentHighlight.points.length,4);assert.equal(m.selection.points.length,4);
  m.changeLayer('grid');await m.copy.click();assert.equal(m.copied,'143.137/12');
  m.map.zoom=5;m.event('zoomend');m.flush();
  await m.copy.click();assert.equal(m.copied,'143.137/12','the fine level is the last subdivision');
  m.map.zoom=-2;m.event('zoomend');m.flush();
  assert.equal(m.nativeOutput.hidden,true);assert.equal(m.selection.points.length,0);
  assert.equal(m.hint.textContent,'Zoom in for 24-mile squares');
  assert.equal(m.state.hidden,false);assert.equal(m.clear.hidden,false);assert.equal(m.copy.hidden,true);
  m.event('mousemove',[300,300]);
  m.changeLayer('atlas');assert.match(m.output.textContent,/^15\.14 · atlas box$/);
  assert.equal(m.copy.hidden,true,'overview box IDs cannot be copied as crop references');
  assert.equal(m.copyNative.hidden,true,'overview is below native resolution');
  m.changeLayer('grid');
  m.map.zoom=0;m.event('zoomend');m.flush();
  await m.copy.click();assert.equal(m.copied,'143.137');
  await m.copyNative.click();assert.equal(m.copied,'5464,5694');
  assert.equal(m.clear.hidden,false);
  m.map.zoom=-2;m.event('zoomend');m.flush();m.key('Escape');
  assert.equal(m.state.hidden,true);assert.equal(m.clear.hidden,true);
  m.map.zoom=0;m.event('zoomend');m.flush();assert.equal(m.output.hidden,true);m.dispose();
});

test('grid detail uses the same screen size threshold for 24-mile and 6-mile squares',()=>{
  for(const view of ['grid','atlas']){
    assert.equal(gridDetail((SQUARE_DETAIL_MIN_PIXELS-.01)/40,view),view==='atlas'?'atlas':'hidden');
    assert.equal(gridDetail(SQUARE_DETAIL_MIN_PIXELS/40,view),'grid');
    assert.equal(gridDetail((SQUARE_DETAIL_MIN_PIXELS-.01)/10,view),'grid');
    assert.equal(gridDetail(SQUARE_DETAIL_MIN_PIXELS/10,view),'fine');
  }
});

test('latitude lines toggle independently and both lines and readout use the native Photoshop Y',()=>{
  const m=setup({latitude:true,visible:false,zoom:-4,sourceOffset:[5200,10400],
    crop:{x:110,y:70,width:200,height:860}});
  assert.deepEqual(m.latitudeSelect.children.map(option=>option.textContent),['Off','Major','Major + 5°']);
  assert.equal(m.readout.hidden,true);
  assert.deepEqual(m.majorLatitude.points,[]);
  m.changeLatitude('major');
  assert.deepEqual(m.majorLatitude.points,[[[200.5,110],[200.5,310]]],'the equator crosses the crop at native Y 11199.5');
  assert.deepEqual(m.minorLatitude.points,[]);
  assert.equal(m.majorLatitude.options.interactive,false);
  m.event('mousemove',[200,799.5]);
  assert.equal(m.latitudeOutput.textContent,'0°');
  assert.equal(m.output.hidden,true);
  m.event('click',[200,869.5]);
  m.event('mousemove',[200,799.5]);
  assert.equal(m.latitudeOutput.textContent,'0.5° S','the selected latitude stays visible as the cursor moves');
  assert.equal(m.copyNative.hidden,true);
  m.changeLatitude('all');
  assert.deepEqual(m.minorLatitude.points,[[[900.5,110],[900.5,310]]],'the 5° N minor line keeps its world position');
  assert.ok(m.minorLatitude.options.dashArray);
  m.changeLatitude('off');
  assert.equal(m.readout.hidden,true);
  assert.deepEqual(m.majorLatitude.points,[]);
  assert.deepEqual(m.minorLatitude.points,[]);
  m.changeLayer('grid');
  m.event('mousemove',[200,99.5]);
  assert.equal(m.latitudeOutput.textContent,'5.0° N','the readout also works with the grid at overview zoom');
  assert.equal(m.output.hidden,true);
  m.dispose();
});

test('atlas boundaries persist from overview through fine detail and track the viewport',()=>{
  const m=setup({view:'atlas',zoom:-3,crop:{x:0,y:0,width:1000,height:1000},viewport:{x:250,y:300,width:200,height:300}});
  assert.equal(m.hint.textContent,'Click a box to select');
  assert.deepEqual(m.atlasLines.points,[[[700,400],[400,400]],[[600,250],[600,450]]]);
  const overview=structuredClone(m.atlasLines.points);
  assert.equal(m.atlasLines.options.interactive,false);
  assert.ok(m.atlasLines.options.weight>m.gridLines.options.weight);
  assert.deepEqual(m.gridLines.points,[]);
  assert.equal(m.map.panes[0].style.zIndex,'40');
  assert.deepEqual(m.map.overlayPane.children,m.map.panes,'grid lines share the image pane transform');
  for(const zoom of [-1,1,2]){
    m.map.zoom=zoom;m.event('zoomend');m.flush();
    assert.deepEqual(m.atlasLines.points,overview);
    assert.ok(m.gridLines.points.length);
    assert.equal(m.markers.length,0,'coordinates only appear in the readout');
  }
  m.map.viewport={x:100,y:100,width:200,height:200};m.event('moveend');m.flush();
  assert.deepEqual(m.atlasLines.points,[],'the viewport contains no atlas boundary');
  m.map.viewport={x:700,y:100,width:200,height:100};m.event('resize');m.flush();
  assert.deepEqual(m.atlasLines.points,[[[900,800],[800,800]]]);
  m.changeLayer('grid');assert.deepEqual(m.atlasLines.points,[]);m.dispose();
});

test('square lines and selection use the translated native anchor and clip to the crop',()=>{
  const m=setup({sourceOffset:[5207,5533],
    crop:{x:105,y:107,width:50,height:70},viewport:{x:110,y:100,width:100,height:70}});
  assert.deepEqual(m.gridLines.points,[
    [[893,113],[830,113]],[[893,153],[830,153]],[[893,110],[893,155]],[[853,110],[853,155]],
  ]);
  m.event('mousemove',[108,110]);
  assert.deepEqual(m.selection.points,[[[893,113],[853,113]],[[893,105],[893,113]],[[853,105],[853,113]]]);
  m.event('mousemove',[100,100]);assert.equal(m.output.textContent,'');
  assert.deepEqual(m.selection.points,[]);m.dispose();
});

test('grid picking excludes the crop’s far edges and includes its top-left pixel',async()=>{
  const m=setup({crop:{x:120,y:160,width:120,height:120}});
  m.event('click',[240,200]);assert.equal(m.copy.hidden,true);
  m.event('click',[140,280]);assert.equal(m.copy.hidden,true);
  m.event('click',[120,160]);await m.copyNative.click();assert.equal(m.copied,'120,160');
  await m.copy.click();assert.equal(m.copied,'005.004');m.dispose();
});

test('a partially visible pixel can select a square even if its native origin is outside the crop',async()=>{
  const m=setup({sourceOffset:[5200,5500],crop:{x:264.5,y:194.5,width:49,height:49}});
  m.event('click',[265,195]);await m.copyNative.click();assert.equal(m.copied,'5465,5695');
  for(const point of [[264.75,195.5],[266.25,194.75]]){
    m.event('click',point);
    assert.equal(m.nativeOutput.hidden,true);assert.equal(m.nativeOutput.textContent,'');
    assert.equal(m.copyNative.hidden,true);assert.equal(m.clear.hidden,false);
    await m.copy.click();assert.equal(m.copied,'143.137');
  }
  m.clear.click();assert.equal(m.clear.hidden,true);assert.equal(m.output.textContent,'');m.dispose();
});

test('the native frame follows the source offset and allows older square configs',()=>{
  const m=setup({sourceOffset:[5200,5500],grid:{squareOrigin:[0,0]}});
  m.event('mousemove',[265,195]);assert.equal(m.output.textContent,'143.137 · 24-mile square');m.dispose();
  const previous=setup({grid:{squareOrigin:[-5200,-5500]}});
  previous.event('mousemove',[265,195]);assert.equal(previous.output.textContent,'143.137 · 24-mile square');previous.dispose();
});

test('showCoordinates suppresses selection in every layer, without suppressing lines',()=>{
  const m=setup({showCoordinates:false,view:'atlas',latitude:true,sourceOffset:[0,11000]});
  assert.ok(m.atlasLines.points.length>0);
  m.changeLatitude('all');
  assert.equal(m.majorLatitude.points.length,1);
  for(const view of ['atlas','grid','off']){
    m.changeLayer(view);m.event('mousemove');m.event('click');m.key('Enter');
    assert.equal(m.readout.hidden,true);assert.equal(m.copy.hidden,true);assert.equal(m.copyNative.hidden,true);
    assert.equal(m.output.textContent,'');assert.equal(m.selection.points.length,0);assert.equal(m.latitudeOutput.hidden,true);
  }
  m.dispose();
});

test('maps isolate layer controls, coalesce viewport redraws, and clean up on disposal',()=>{
  const first=setup(),second=setup({visible:false,view:'atlas'});
  first.event('move');first.event('move');assert.equal(first.frames.size,0,'drag frames never regenerate grid geometry');
  first.event('moveend');first.event('resize');assert.equal(first.frames.size,1);
  first.flush();assert.equal(first.frames.size,0);
  first.changeLayer('atlas');assert.equal(second.select.value,'off');
  assert.equal(second.readout.hidden,true);
  first.event('zoomend');first.dispose();assert.equal(first.frames.size,0);assert.equal(first.events.size,0);
  assert.equal(first.controls.removed,true);assert.equal(first.readout.removed,true);
  assert.deepEqual(first.canvas.listeners,{});
  assert.ok(first.layers.every(layer=>layer.removed));assert.ok(first.map.panes.every(pane=>pane.removed));
  assert.equal(second.events.size,7);second.dispose();
});

test('unchanged views and same-cell hover avoid rebuilding geometry',()=>{
  const m=setup(),updates=m.gridLines.updates;
  m.event('moveend');m.event('zoomend');m.flush();assert.equal(m.gridLines.updates,updates);
  m.event('mousemove');const selected=m.selection.updates;
  for(let i=0;i<20;i++)m.event('mousemove',[200+i*.01,200]);
  assert.equal(m.selection.updates,selected);m.event('click');assert.equal(m.copy.hidden,false);
  m.clear.click();m.event('mousemove');assert.equal(m.selection.updates,selected+2,'clearing the selection clears the cached cell');m.dispose();
});

test('landmark registration rotates the grid and copies the world pixel at an image click',async()=>{
  const registration={x:6100,y:5500,a:.08,b:-.06,scale:.1};
  const m=setup({registration,sourceOffset:[6100,5500],zoom:-1});
  m.event('click',[200,300]);
  assert.equal(m.nativeOutput.textContent,'X 6134, Y 5512');
  await m.copyNative.click();
  assert.equal(m.copied,'6134,5512');
  const lines=m.layers.filter(layer=>layer.kind==='line').flatMap(layer=>layer.points);
  assert.ok(lines.some(([a,b])=>a[0]!==b[0] && a[1]!==b[1]));
});
