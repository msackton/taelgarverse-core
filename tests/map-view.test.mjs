import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {build} from 'esbuild';
import {parseHTML} from 'linkedom';
import {ROOT} from '../src/config.mjs';
import {baselineViewConfig} from '../src/map-block.mjs';

const bundle=await build({absWorkingDir:ROOT,entryPoints:['src/browser/map-view.mjs'],bundle:true,write:false,format:'cjs',platform:'node',external:['leaflet'],
  plugins:[{name:'presentation-fixtures',setup(builder){builder.onResolve({filter:/map-(baseline|measurement)\.mjs$/},args=>({path:args.path.includes('baseline')?'baseline':'measurement',external:true}));}}]});
const config={version:2,image:'map.png',sourceOffset:[0,0],bounds:[[0,0],[1000,1000]],crop:{x:200,y:100,width:200,height:200},
  minZoom:-5,maxZoom:3,fitBounds:true,measurement:null};
function setup(value=config){
  const {document}=parseHTML('<figure><div class="map-canvas"></div><figcaption><span class="map-status"></span></figcaption></figure>');
  const figure=document.querySelector('figure'),canvas=figure.querySelector('.map-canvas');figure.dataset.map=JSON.stringify(value);
  Object.assign(canvas,{clientWidth:640,clientHeight:400});
  const maps=[],images=[],overlays=[],baselines=[],measurements=[];let observer;
  const bounds=points=>({points,pad(){return this;},getEast:()=>points[1][1],getWest:()=>points[0][1],getNorth:()=>points[1][0],getSouth:()=>points[0][0],getCenter:()=>({lat:(points[0][0]+points[1][0])/2,lng:(points[0][1]+points[1][1])/2})});
  const L={CRS:{Simple:{}},latLngBounds:bounds,map:(canvas,options)=>{
    const map={options,on(){},off(){},invalidateSize(){},setMinZoom(value){this.minZoom=value;},fitBounds(value){this.fitted=value;},
      setView(){},setMaxBounds(value){this.maxBounds=value;},getBounds:()=>options.maxBounds,getZoom:()=>1,
      createPane:()=>document.createElement('div'),remove(){this.removed=true;}};
    maps.push(map);return map;
  },imageOverlay:(url,bounds)=>{
    const image={url,bounds,element:document.createElement('img'),on(){return this;},off(){},remove(){this.removed=true;},addTo(){return this;},getElement(){return this.element;}};
    images.push(image);return image;
  },svgOverlay:svg=>{
    const layer={svg,addTo(){return this;},remove(){this.removed=true;}};overlays.push(layer);return layer;
  }};
  const presentation=list=>(...args)=>{const item={args,disposed:false};list.push(item);return ()=>{item.disposed=true;};};
  const module={exports:{}};vm.runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,console,
    require:name=>name==='leaflet'?L:name==='baseline'?{addMapBaseline:presentation(baselines),cropInset:()=>''}:{addMeasurement:presentation(measurements)},
    ResizeObserver:class{constructor(fn){observer=this;this.resize=fn;}observe(){}disconnect(){this.disconnected=true;}}});
  const dispose=module.exports.mountMap(figure);
  return {dispose,figure,canvas,maps,images,overlays,baselines,measurements,observer};
}

test('cropped views fit the rectangle and limit zoom-out; geometry updates retain map and imagery',()=>{
  const h=setup(),map=h.maps[0];assert.equal(map.options.maxBoundsViscosity,1);assert.equal(map.minZoom,1);assert.equal(map.options.zoomSnap,.25);
  assert.deepEqual(JSON.parse(JSON.stringify(map.fitted.points)),[[700,200],[900,400]]);
  const next=structuredClone(config);next.crop={x:100,y:100,width:500,height:500};
  h.dispose.update(next);assert.equal(h.maps.length,1);assert.equal(h.images.length,1);assert.equal(map.minZoom,-.5);
  assert.deepEqual(JSON.parse(JSON.stringify(map.maxBounds.points)),[[400,100],[900,600]]);assert.equal(h.baselines[0].disposed,true);assert.equal(h.measurements[0].disposed,true);
  const fitted=map.fitted;h.dispose.update({...next,grid:{visible:true}});assert.equal(map.fitted,fitted,'style/grid changes preserve the camera');
  h.canvas.clientWidth=200;h.observer.resize();assert.equal(map.minZoom,-1.5);
  assert.throws(()=>h.dispose.update({...next,image:'other.png'}),/same source/);assert.equal(map.removed,undefined);
  h.dispose();assert.equal(map.removed,true);assert.equal(h.observer.disconnected,true);assert.ok(h.baselines.every(b=>b.disposed));
});

test('a plain offset map can add and remove region and detail layers without resetting its native frame',()=>{
  const sourceOffset=[5207,5533],value=baselineViewConfig({version:2,source:'map.map.json'},
    {version:2,image:'map.png',width:1000,height:1000,sourceOffset},'map.png');
  const h=setup(value),serialized=()=>JSON.parse(h.figure.dataset.map);
  assert.deepEqual(serialized().sourceOffset,sourceOffset);
  assert.equal(serialized().detailLayers,undefined);
  assert.equal(serialized().regionLayers,undefined);
  const regions=[{key:'layers#one',name:'Layers',regions:[{id:'one',name:'One',points:[[5307,5733],[5337,5733],[5337,5753]]}]}];
  h.dispose.updateRegions(regions);
  assert.equal(h.overlays[0].svg.querySelector('polygon').getAttribute('points'),'100,200 130,200 130,220');
  const detail={name:'One',image:'detail.png',worldBounds:{x:5307,y:5733,width:30,height:20},fadeZoom:[0,2]};
  h.dispose.updateDetails([detail]);
  assert.equal(h.images[1].url,'detail.png');
  assert.deepEqual(JSON.parse(JSON.stringify(h.images[1].bounds)),[[780,100],[800,130]]);
  assert.deepEqual(serialized().sourceOffset,sourceOffset);
  h.dispose.updateRegions([]);h.dispose.updateDetails([]);
  assert.equal(h.overlays[0].removed,true);assert.equal(h.images[1].removed,true);
  assert.deepEqual(serialized().sourceOffset,sourceOffset);
  h.dispose();
});

test('cached square-grid views recover the native offset for current and later overlays',()=>{
  const sourceOffset=[8000,9000],value=baselineViewConfig({version:2,source:'map.map.json'},
    {version:2,image:'map.png',width:1000,height:1000,sourceOffset},'map.png');
  delete value.sourceOffset;
  const h=setup(value);
  const detail={name:'Detail',image:'detail.png',worldBounds:{x:8010,y:9010,width:30,height:20},fadeZoom:[0,2]};
  h.dispose.updateDetails([detail]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.images[1].bounds)),[[970,10],[990,40]]);
  h.dispose.update(value);
  h.dispose.updateRegions([{key:'areas',name:'Areas',regions:[
    {id:'one',name:'One',points:[[8010,9010],[8040,9010],[8040,9030]]}]}]);
  assert.equal(h.overlays.at(-1).svg.querySelector('polygon').getAttribute('points'),'10,10 40,10 40,30');
  assert.deepEqual(JSON.parse(h.figure.dataset.map).sourceOffset,sourceOffset);
  h.dispose();
});

test('legacy maps retain their authored zoom-out range',()=>{
  const h=setup({...config,version:undefined});assert.equal(h.maps[0].minZoom,-5);assert.equal(h.maps[0].options.maxBoundsViscosity,.8);h.dispose();
});
