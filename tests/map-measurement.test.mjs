import test from 'node:test';
import assert from 'node:assert/strict';
import {routeDistance,formatDistance,routeArea,formatArea} from '../src/map-distance.mjs';
import {addMeasurement} from '../src/browser/map-measurement.mjs';
import {repairClosedRoute,shapeLabelPoint,routeLabelPoint,traceBoundaryPoint} from '../src/map-path.mjs';

test('planar measurement uses calibration once for every segment, regardless of coordinate origin',()=>{
  const points=[{lat:1000,lng:-200},{lat:1003,lng:-196},{lat:1003,lng:-186}];
  assert.equal(routeDistance(points),15);
  assert.equal(routeDistance(points,{xScale:0.5,yScale:0.5}),7.5);
  assert.equal(routeDistance(points,{xScale:0.6,yScale:0.6}),9);
  assert.equal(routeDistance([]),0);assert.equal(routeDistance(points.slice(0,1)),0);
  assert.match(formatDistance(7.5,'miles'),/7[.,]5 miles/);
});

function setup({scale=0.5,zoomEnabled=true,screenScale,animated=false,strokeMode='trace'}={}) {
  let focus,enabled=zoomEnabled;const frames=new Map();let nextFrame=0;
  class Element {
    constructor(){this.children=[];this.listeners={};this.attributes={};this.hidden=false;this.disabled=false;this.classes=new Set();this.classList={contains:value=>this.classes.has(value),toggle:(value,on)=>on?this.classes.add(value):this.classes.delete(value)};}
    append(...children){this.children.push(...children);}
    setAttribute(key,value){this.attributes[key]=value;}
    addEventListener(name,handler){this.listeners[name]=handler;}
    removeEventListener(name){delete this.listeners[name];}
    setPointerCapture(id){this.capture=id;}
    hasPointerCapture(id){return this.capture===id;}
    releasePointerCapture(){this.capture=null;}
    remove(){this.removed=true;}
    focus(){focus=this;}
    click(){if(!this.disabled)this.listeners.click?.();}
  }
  const doc={createElement:()=>new Element()},canvas=new Element(),figure=new Element();canvas.ownerDocument=doc;
  if(animated)doc.defaultView={requestAnimationFrame:fn=>{frames.set(++nextFrame,fn);return nextFrame;},cancelAnimationFrame:id=>frames.delete(id)};
  const handler=(initial=true)=>{let enabled=initial;return {enabled:()=>enabled,enable(){enabled=true;},disable(){enabled=false;}};};
  const events={},map={on:(name,handler)=>{events[name]=handler;},off:name=>{delete events[name];},
    mouseEventToLatLng:event=>({lng:event.clientX,lat:event.clientY}),dragging:handler(),touchZoom:handler(),boxZoom:handler(false),
    doubleClickZoom:{enabled:()=>enabled,enable:()=>{enabled=true;},disable:()=>{enabled=false;}}};
  if(screenScale)map.latLngToContainerPoint=point=>({x:point.lng*screenScale,y:point.lat*screenScale});
  const groups=[];
  const makeLayer=(kind,points,options={})=>({kind,points:structuredClone(points),options,
    addTo(group){group.children.push(this);return this;},setLatLngs(points){this.updates=(this.updates??0)+1;this.points=structuredClone(points);},setLatLng(point){this.points={...point};}});
  const L={layerGroup:()=>{const group={children:[],addTo(){groups.push(this);return this;},clearLayers(){this.children=[];},remove(){this.clearLayers();}};return group;},
    divIcon:options=>options,marker:(point,options)=>makeLayer('label',point,options),polygon:points=>makeLayer('polygon',points),
    polyline:points=>makeLayer('path',points),circleMarker:point=>makeLayer('marker',point)};
  const items=kind=>groups.flatMap(group=>group.children).filter(item=>item.kind===kind);
  const bounds={getWest:()=>0,getSouth:()=>0,getEast:()=>100,getNorth:()=>100,contains:point=>point.lat>=0 && point.lng>=0 && point.lat<=100 && point.lng<=100};
  const dispose=addMeasurement(L,map,canvas,figure,{xScale:scale,yScale:scale,unit:'miles'},bounds,{strokeMode});
  return {canvas,map,summary:dispose.summary,dispose,groups,frames,flush:()=>{for(const [id,fn] of frames){frames.delete(id);fn();}},
    viewChange:()=>events['movestart zoomstart'](),
    pointer:(name,x,y,extra={})=>{
      const event={pointerId:1,clientX:x,clientY:y,button:0,target:canvas,preventDefault(){this.prevented=true;},...extra};
      canvas.listeners[name](event);return event;
    },
    key:(key,target=canvas)=>{const event={key,target,preventDefault(){this.prevented=true;}};figure.listeners.keydown(event);return event;},
    get focus(){return focus;},get paths(){return items('path').map(item=>item.points);},get polygons(){return items('polygon').map(item=>item.points);},get markers(){return items('marker').map(item=>item.points);},get labels(){return items('label').map(item=>({point:item.points,...item.options}));},get zoomEnabled(){return enabled;}};
}

test('closed outlines measure calibrated square miles, concavity and winding independently of map origin',()=>{
  const p=(x,y)=>({lng:x+1_000_000,lat:y-1_000_000});
  const concave=[p(0,0),p(4,0),p(4,1),p(1,1),p(1,4),p(0,4),p(0,0)];
  assert.equal(routeArea(concave,{xScale:2,yScale:3}),42);
  assert.equal(routeArea([...concave].reverse(),{xScale:2,yScale:3}),42);
  assert.equal(routeArea(concave.slice(0,-1)),null);
  assert.equal(routeArea([p(0,0),p(1,0),p(2,0),p(0,0)]),null);
  assert.equal(routeArea([p(0,0),p(4,4),p(0,3),p(4,0),p(0,0)]),null,'crossed outlines have no unambiguous area');
  assert.equal(routeArea([p(0,0),p(4,0),p(2,0),p(2,3),p(0,0)]),null,'retraced adjacent edges are rejected');
  assert.equal(routeArea([p(0,0),p(4,0),p(4,4),p(2,0),p(0,4),p(0,0)]),null,'nonadjacent touching edges are rejected');
  assert.equal(routeArea([p(0,0),p(0,0),p(4,0),p(4,4),p(0,4),p(0,0)]),16);
  assert.equal(formatArea(42,'miles'),'42 square miles');assert.equal(formatArea(42,'map units'),'42 square map units');
  const circle=Array.from({length:1000},(_,i)=>p(10*Math.cos(i*2*Math.PI/1000),10*Math.sin(i*2*Math.PI/1000)));
  circle.push(circle[0]);assert.ok(Math.abs(routeArea(circle)-Math.PI*100)<0.01,'dense freehand outlines retain their bends');
});

test('forgiving closure removes large edge loops and retraces at any zoom, retaining the main outline and its concavity',()=>{
  const p=([lng,lat])=>({lng,lat});
  const outlines=[
    [[10,10],[90,10],[90,90],[10,90],[10,40],[30,60],[0,60],[10,70],[10,10]],
    [[10,10],[90,10],[90,90],[10,90],[10,-20],[10,10]],
    [[10,10],[90,10],[90,90],[10,90],[10,40],[40,40],[10,40],[10,10]],
  ];
  for(const outline of outlines.map(r=>r.map(p)))for(const direction of [outline,[...outline].reverse()]){
    for(const scale of [0.1,1,10]){
      const repaired=repairClosedRoute(direction,point=>({x:Math.round(point.lng*scale),y:Math.round(point.lat*scale)}),{forgiving:true});
      assert.equal(routeArea(repaired),6400);assert.ok(repaired.length<direction.length);
    }
    assert.equal(routeArea(repairClosedRoute(direction,null,{forgiving:true})),6400);
  }
  const concave=[[0,0],[60,0],[60,20],[20,20],[20,60],[0,60],[0,0]].map(p);
  assert.deepEqual(repairClosedRoute(concave,null,{forgiving:true}),concave,'valid concave outlines are not replaced with a hull');
  const line=[[0,0],[20,0],[40,0],[0,0]].map(p);
  assert.equal(routeArea(repairClosedRoute(line,null,{forgiving:true})),null,'no area is invented for a line');
});

test('closure trims tiny edge loops, touches and retraced overshoots in screen pixels without changing substantial crossings',()=>{
  const p=([lng,lat])=>({lng,lat}),project=point=>({x:point.lng,y:point.lat});
  const overshoot=[[10,10],[50,10],[50,50],[10,50],[10,8],[10,10]].map(p);
  const edgeLoop=[[10,10],[50,10],[50,50],[10,50],[10,28],[12,30],[8,30],[10,32],[10,10]].map(p);
  const touch=[[10,10],[50,10],[50,50],[10,50],[10,30],[12,32],[10,30],[10,10]].map(p);
  for(const outline of [overshoot,edgeLoop,touch]){
    const original=structuredClone(outline);
    assert.equal(routeArea(outline),null);
    assert.equal(routeArea(repairClosedRoute(outline,project)),1600);
    assert.equal(routeArea(repairClosedRoute([...outline].reverse(),project)),1600);
    assert.deepEqual(outline,original,'correction does not mutate the actions used by Undo');
  }
  const zoomed=point=>({x:point.lng*10,y:point.lat*10});
  assert.equal(routeArea(repairClosedRoute(edgeLoop,zoomed)),null,'visibly large loops remain invalid');
  assert.deepEqual(repairClosedRoute(edgeLoop,null),edgeLoop,'no map-coordinate tolerance is guessed');
  for(const size of [4,40]){
    const bowtie=[[0,0],[size,size],[0,size],[size,0],[0,0]].map(p);
    assert.equal(routeArea(repairClosedRoute(bowtie,project)),null,'a crossed shape is not reduced to one lobe');
  }
});

test('shape labels stay inside concave outlines in either winding and at large coordinate origins',()=>{
  const outline=[[0,0],[6,0],[6,6],[4,6],[4,2],[2,2],[2,6],[0,6],[0,0]].map(([lng,lat])=>({lng:lng+1e6,lat:lat-1e6}));
  for(const ring of [outline,[...outline].reverse()]){
    const label=shapeLabelPoint(ring),x=label.lng-1e6,y=label.lat+1e6;
    assert.ok(x>0 && x<6 && y>0 && y<6);
    assert.ok(x<2 || x>4 || y<2,'the label avoids the empty center of the U');
  }
});

test('freehand measures winding geometry, keeps disconnected strokes separate, and Undo removes one stroke',()=>{
  const m=setup({scale:1});m.dispose.activate();
  assert.equal(m.map.dragging.enabled(),false);assert.equal(m.map.touchZoom.enabled(),false);
  m.pointer('pointerdown',60,50);
  const points=[{lat:50,lng:60}];
  for(let i=1;i<=100;i++){
    const angle=i/100*Math.PI/2,x=50+10*Math.cos(angle),y=50+10*Math.sin(angle);
    // Coalesced pointer samples retain bends that a single final event misses.
    points.push({lat:y,lng:x});
  }
  m.pointer('pointermove',50,60,{getCoalescedEvents:()=>points.slice(1).map(p=>({pointerId:1,clientX:p.lng,clientY:p.lat}))});
  m.pointer('pointerup',50,60);
  assert.ok(Math.abs(routeDistance(m.paths[0])-Math.PI*5)<0.1);
  assert.ok(routeDistance(m.paths[0])>Math.hypot(10,10)+1);
  m.pointer('pointerdown',10,10);m.pointer('pointermove',13,14);m.pointer('pointerup',13,14);
  assert.equal(m.paths.length,2);assert.match(m.summary.textContent,/20[.,]7 miles/);
  m.dispose.undo();assert.equal(m.paths.length,1);assert.match(m.summary.textContent,/15[.,]7 miles/);
  m.dispose.stop();assert.equal(m.map.dragging.enabled(),true);assert.equal(m.map.touchZoom.enabled(),true);assert.equal(m.map.boxZoom.enabled(),false);
  assert.equal(m.paths.length,1,'stopping the tool keeps completed measurements');
  m.dispose.undo();assert.equal(m.paths.length,0);m.dispose();
});

test('cancelled or secondary-pointer strokes do not change the result, and disposal restores navigation',()=>{
  const m=setup();m.dispose.activate();
  m.pointer('pointerdown',5,5,{isPrimary:false});assert.equal(m.paths.length,0);
  m.pointer('pointerdown',5,5);m.pointer('pointermove',10,10);m.pointer('pointermove',20,20,{pointerId:2});
  assert.equal(m.paths[0].at(-1).lat,10);
  m.pointer('pointercancel',10,10);assert.equal(m.paths.length,0);assert.equal(m.canvas.capture,null);
  m.pointer('pointerdown',5,5);m.pointer('pointermove',10,10);m.viewChange();assert.equal(m.paths.length,0);
  m.pointer('pointerdown',5,5);m.pointer('pointermove',10,10);m.key('Escape');assert.equal(m.paths.length,0);assert.equal(m.map.dragging.enabled(),true);
  m.dispose.activate();m.pointer('pointerdown',5,5);m.pointer('pointermove',10,10);m.dispose();
  assert.equal(m.map.dragging.enabled(),true);assert.deepEqual(m.canvas.listeners,{});
});

test('freehand batches display frames, reuses preview geometry, and preserves every sampled bend',()=>{
  const h=setup({animated:true,scale:1});h.dispose.activate();h.pointer('pointerdown',10,10);h.pointer('pointerup',20,10);
  const completed=h.groups[0].children.slice();h.pointer('pointerdown',30,30);
  const preview=h.groups[1].children[0];
  h.pointer('pointermove',40,30);h.pointer('pointermove',40,40);h.pointer('pointermove',50,40);
  assert.equal(h.frames.size,1);assert.equal(preview.updates,undefined);
  h.flush();assert.equal(preview.updates,1);assert.deepEqual(h.groups[0].children,completed);
  assert.match(h.summary.textContent,/^Total: 40 miles/);assert.equal(h.groups[1].children[0],preview);
  h.pointer('pointermove',50,50);h.pointer('pointerup',60,50);
  assert.equal(h.frames.size,0,'pointerup flushes the final state synchronously');
  assert.match(h.summary.textContent,/^Total: 60 miles/);assert.equal(h.paths[1].length,6);
  h.pointer('pointerdown',60,60);h.pointer('pointermove',70,60);assert.equal(h.frames.size,1);
  h.viewChange();assert.equal(h.frames.size,0);assert.equal(h.paths.length,2,'a view change discards unfinished work');
  h.pointer('pointerdown',60,60);h.pointer('pointermove',70,60);h.dispose();assert.equal(h.frames.size,0);assert.equal(h.paths.length,0);
});


test('measurement closes near the start on release, ignores a stationary gesture and stays ready after Clear',()=>{
  const ui=setup({screenScale:1});ui.dispose.activate();
  ui.pointer('pointerdown',20,20);ui.pointer('pointerup',20,20);
  assert.equal(ui.paths.length,0);assert.equal(ui.dispose.canUndo(),false);
  const trace=()=>{ui.pointer('pointerdown',20,20);ui.pointer('pointermove',60,20);ui.pointer('pointermove',60,60);ui.pointer('pointermove',20,60);ui.pointer('pointerup',20,25);};
  trace();assert.equal(ui.polygons.length,1);assert.match(ui.summary.textContent,/Area: 400 square miles/);
  assert.deepEqual(ui.paths[0][0],ui.paths[0].at(-1));
  ui.dispose.clear();assert.equal(ui.paths.length,0);assert.equal(ui.canvas.classList.contains('map-tracing'),true);
  ui.dispose.undo();assert.equal(ui.polygons.length,1);ui.dispose.redo();assert.equal(ui.polygons.length,0);
  trace();assert.equal(ui.polygons.length,1);ui.dispose.undo();assert.equal(ui.paths.length,0);
  ui.dispose.redo();assert.equal(ui.polygons.length,1);ui.dispose();
});

test('trace measurement cancels interrupted gestures and preserves straight-line distance',()=>{
  const ui=setup();ui.dispose.activate();
  ui.pointer('pointerdown',20,20);ui.pointer('pointermove',60,20);ui.pointer('pointercancel',60,20);
  assert.equal(ui.paths.length,0);assert.equal(ui.dispose.canUndo(),false);
  ui.pointer('pointerdown',20,20);ui.pointer('pointermove',40,20);ui.pointer('pointerup',60,20);
  assert.equal(ui.polygons.length,0);assert.equal(routeDistance(ui.paths[0],{xScale:.5,yScale:.5}),20);
  ui.dispose.clear();ui.pointer('pointerdown',20,20);ui.pointer('pointermove',60,20);ui.pointer('pointermove',60,60);
  ui.pointer('pointermove',120,120);assert.equal(ui.polygons.length,0,'leaving the image keeps the clipped trace open');assert.deepEqual(ui.paths[0].at(-1),{lat:100,lng:100});const clipped=structuredClone(ui.paths);ui.pointer('pointermove',10,10);ui.pointer('pointerup',10,10);assert.deepEqual(ui.paths,clipped,'reentering while still pressed does not connect across the outside');ui.dispose();
});


test('trace measurement snaps only endpoints within ten screen pixels at different zoom levels',()=>{
  for(const screenScale of [.5,2])for(const gap of [9,10,11]){
    const ui=setup({screenScale});ui.dispose.activate();
    ui.pointer('pointerdown',20,20);ui.pointer('pointermove',60,20);ui.pointer('pointermove',60,60);ui.pointer('pointermove',20,60);ui.pointer('pointerup',20,20+gap/screenScale);
    assert.equal(ui.polygons.length,gap<=10?1:0,`endpoint ${gap} screen pixels away at scale ${screenScale}`);ui.dispose();
  }
});


test('line numbers sit halfway along the calibrated route, including its bends',()=>{
  const route=[{lat:0,lng:0},{lat:0,lng:30},{lat:10,lng:30}];
  assert.deepEqual(routeLabelPoint(route),{lat:0,lng:20});
  assert.deepEqual(routeLabelPoint(route,{xScale:2,yScale:1}),{lat:0,lng:17.5});
  assert.deepEqual(routeLabelPoint([{lat:2,lng:3},{lat:2,lng:3}]),{lat:2,lng:3});
});

test('each measured line and shape has its own number and calibrated distance across undo, redo and clearing',()=>{
  const ui=setup({screenScale:1});ui.dispose.activate();
  ui.pointer('pointerdown',10,10);ui.pointer('pointerup',30,10);
  ui.pointer('pointerdown',40,30);ui.pointer('pointerup',40,70);
  assert.match(ui.summary.textContent,/Total: 30 miles · Line 1: 10 miles · Line 2: 20 miles/);
  assert.deepEqual(ui.labels.map(label=>label.icon.html),['1','2']);assert.deepEqual(ui.labels.map(label=>label.title),['Line 1','Line 2']);
  assert.deepEqual(ui.labels.map(label=>label.point),[{lat:10,lng:20},{lat:50,lng:40}]);
  ui.pointer('pointerdown',60,60);ui.pointer('pointermove',80,60);ui.pointer('pointermove',80,80);ui.pointer('pointermove',60,80);ui.pointer('pointerup',60,61);
  assert.match(ui.summary.textContent,/Shape 3: Perimeter: 40 miles · Area: 100 square miles/);assert.deepEqual(ui.labels.map(label=>label.icon.html),['1','2','3']);
  ui.dispose.undo();assert.deepEqual(ui.labels.map(label=>label.icon.html),['1','2']);assert.doesNotMatch(ui.summary.textContent,/Shape 3/);
  ui.dispose.redo();assert.deepEqual(ui.labels.map(label=>label.icon.html),['1','2','3']);
  ui.dispose.clear();assert.equal(ui.labels.length,0);ui.dispose.undo();assert.deepEqual(ui.labels.map(label=>label.icon.html),['1','2','3']);assert.match(ui.summary.textContent,/Line 2: 20 miles/);ui.dispose();
});


test('traces intersect the first crossed map edge without sliding along it',()=>{
  const box={x:10,y:20,width:100,height:60};
  assert.deepEqual(traceBoundaryPoint({x:60,y:40},{x:160,y:60},box),{x:110,y:50});
  assert.deepEqual(traceBoundaryPoint({x:60,y:40},{x:-40,y:60},box),{x:10,y:50});
  assert.deepEqual(traceBoundaryPoint({x:60,y:40},{x:80,y:120},box),{x:70,y:80});
  assert.deepEqual(traceBoundaryPoint({x:60,y:40},{x:80,y:-40},box),{x:65,y:20});
  assert.deepEqual(traceBoundaryPoint({x:110,y:40},{x:160,y:60},box),{x:110,y:40});
});


test('straight measurement keeps only its endpoints and live distance across a wandering drag',()=>{
  const ui=setup({strokeMode:'line'});ui.dispose.activate();
  ui.pointer('pointerdown',10,10);ui.pointer('pointermove',40,10);ui.pointer('pointermove',40,50);ui.pointer('pointermove',10,50);ui.pointer('pointerup',10,30);
  assert.deepEqual(ui.paths,[[{lat:10,lng:10},{lat:30,lng:10}]]);assert.equal(ui.polygons.length,0);assert.match(ui.summary.textContent,/Line 1: 10 miles/);
  ui.dispose.undo();assert.equal(ui.paths.length,0);ui.dispose.redo();assert.equal(ui.paths.length,1);
  ui.pointer('pointerdown',50,50);ui.pointer('pointermove',80,80);ui.pointer('pointerup',50,50);assert.equal(ui.paths.length,1,'returning exactly to the start adds no zero-length line');ui.dispose();
});

test('switching measure modes keeps completed lines, shapes and their history',()=>{
  const ui=setup({screenScale:1,strokeMode:'line'});ui.dispose.activate();
  ui.pointer('pointerdown',10,10);ui.pointer('pointerup',30,10);ui.dispose.setStrokeMode('trace');
  ui.pointer('pointerdown',50,50);ui.pointer('pointermove',80,50);ui.pointer('pointermove',80,80);ui.pointer('pointermove',50,80);ui.pointer('pointerup',50,51);
  assert.equal(ui.polygons.length,1);assert.match(ui.summary.textContent,/Line 1: 10 miles.*Shape 2:/);
  ui.dispose.setStrokeMode('line');ui.dispose.undo();assert.equal(ui.paths.length,1);ui.dispose.redo();assert.equal(ui.polygons.length,1);
  ui.dispose.clear();ui.dispose.undo();assert.equal(ui.paths.length,2);ui.dispose();
});

test('straight measurement clips the anchored line at the boundary instead of following pointer bends',()=>{
  const ui=setup({strokeMode:'line'});ui.dispose.activate();ui.pointer('pointerdown',20,20);ui.pointer('pointermove',20,80);ui.pointer('pointermove',120,80);
  assert.deepEqual(ui.paths,[[{lat:20,lng:20},{lat:68,lng:100}]]);ui.pointer('pointermove',30,30);ui.pointer('pointerup',30,30);assert.equal(ui.paths.length,1);ui.dispose();
});
