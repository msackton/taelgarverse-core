import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {build} from 'esbuild';
import {parseHTML} from 'linkedom';
import {ROOT} from '../src/config.mjs';
import {baselineViewConfig} from '../src/map-block.mjs';

const bundle=await build({absWorkingDir:ROOT,entryPoints:['src/browser/map-view.mjs'],bundle:true,write:false,format:'cjs',platform:'node',external:['leaflet'],
  plugins:[{name:'presentation-fixtures',setup(builder){builder.onResolve({filter:/map-(baseline|tools)\.mjs$/},args=>({path:args.path.includes('baseline')?'baseline':'tools',external:true}));}}]});
const config={version:2,image:'map.png',sourceOffset:[0,0],bounds:[[0,0],[1000,1000]],crop:{x:200,y:100,width:200,height:200},
  minZoom:-5,maxZoom:3,fitBounds:true,measurement:null};
function setup(value=config){
  const {document}=parseHTML('<figure><div class="map-canvas"></div><figcaption><span class="map-status"></span><a href="map.png">Source</a></figcaption></figure>');
  const figure=document.querySelector('figure'),canvas=figure.querySelector('.map-canvas');figure.dataset.map=JSON.stringify(value);
  Object.assign(canvas,{clientWidth:640,clientHeight:400});
  const maps=[],images=[],baselines=[],tools=[],errors=[];let observer;
  const bounds=points=>({points,getEast:()=>points[1][1],getWest:()=>points[0][1],getNorth:()=>points[1][0],getSouth:()=>points[0][0],getCenter:()=>({lat:(points[0][0]+points[1][0])/2,lng:(points[0][1]+points[1][1])/2})});
  const L={CRS:{Simple:{}},latLngBounds:bounds,map:(canvas,options)=>{
    const map={options,on(){},off(){},invalidateSize(){},setMinZoom(value){this.minZoom=value;},fitBounds(value){this.fitted=value;},
      setView(){},setMaxBounds(value){this.maxBounds=value;},getBounds:()=>options.maxBounds,getZoom:()=>1,getZoomScale:(to,from)=>2**(to-from),
      createPane:()=>document.createElement('div'),remove(){this.removed=true;}};
    maps.push(map);return map;
  },imageOverlay:(url,bounds)=>{
    const events=new Map();
    const image={url,bounds,element:document.createElement('img'),on(){return this;},off(){},remove(){this.removed=true;},
      once(event,callback){events.set(event,callback);return this;},
      fire(event){const callback=events.get(event);events.delete(event);callback?.();},
      setOpacity(opacity){this.opacity=opacity;return this;},
      addTo(){return this;},getElement(){return this.element;}};

    images.push(image);return image;
  }};
  const presentation=list=>(...args)=>{const item={args,disposed:false};list.push(item);return ()=>{item.disposed=true;};};
  const module={exports:{}};vm.runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,console:{error:(...args)=>errors.push(args)},
    require:name=>name==='leaflet'?L:name==='baseline'?{addMapBaseline:presentation(baselines),cropInset:()=>''}:{addMapTools:presentation(tools)},
    ResizeObserver:class{constructor(fn){observer=this;this.resize=fn;}observe(){}disconnect(){this.disconnected=true;}}});
  const dispose=module.exports.mountMap(figure);
  return {dispose,figure,canvas,maps,images,baselines,tools,errors,observer};
}

test('cropped views fit the rectangle and limit zoom-out; geometry updates retain map and imagery',()=>{
  const h=setup(),map=h.maps[0];assert.equal(map.options.maxBoundsViscosity,1);assert.equal(map.minZoom,1);assert.equal(map.options.zoomSnap,.25);
  assert.deepEqual(JSON.parse(JSON.stringify(map.fitted.points)),[[700,200],[900,400]]);
  const next=structuredClone(config);next.crop={x:100,y:100,width:500,height:500};
  h.dispose.update(next);assert.equal(h.maps.length,1);assert.equal(h.images.length,1);assert.equal(map.minZoom,-.5);
  assert.deepEqual(JSON.parse(JSON.stringify(map.maxBounds.points)),[[400,100],[900,600]]);assert.equal(h.baselines[0].disposed,true);assert.equal(h.tools[0].disposed,true);
  const fitted=map.fitted;h.dispose.update({...next,grid:{visible:true}});assert.equal(map.fitted,fitted,'style/grid changes preserve the camera');
  h.canvas.clientWidth=200;h.observer.resize();assert.equal(map.minZoom,-1.5);
  assert.throws(()=>h.dispose.update({...next,image:'other.png'}),/same source/);assert.equal(map.removed,undefined);
  h.dispose();assert.equal(map.removed,true);assert.equal(h.observer.disconnected,true);assert.ok(h.baselines.every(b=>b.disposed));
});

test('local imagery swaps only after the latest replacement loads and keeps the current view and tools',async()=>{
  const h=setup(),original=h.images[0],bounds=h.maps[0].fitted;
  const first=h.dispose.replaceImage('map-first.png');
  const broken=h.dispose.replaceImage('map-broken.png');
  assert.equal(await first,false);
  assert.equal(h.images[1].removed,true);
  h.images[1].fire('load');
  h.images[2].fire('error');
  await assert.rejects(broken,/Map imagery could not load/);
  assert.equal(original.removed,undefined);
  assert.equal(h.figure.querySelector('a').href,'map.png');

  const good=h.dispose.replaceImage('map-fresh.png');
  const next=h.images[3];
  assert.equal(next.opacity,0);
  next.fire('load');
  assert.equal(await good,true);
  assert.equal(next.opacity,1);
  assert.equal(original.removed,true);
  assert.equal(h.figure.querySelector('a').href,'map-fresh.png');
  assert.equal(JSON.parse(h.figure.dataset.map).image,'map-fresh.png');
  assert.equal(h.maps[0].fitted,bounds);
  assert.equal(h.tools.length,1);

  const pending=h.dispose.replaceImage('map-pending.png');
  h.dispose();
  assert.equal(await pending,false);
  assert.equal(h.images[4].removed,true);
});
test('cached square-grid views recover the native offset and mount the common tools',()=>{
  const sourceOffset=[8000,9000],value=baselineViewConfig({version:2,source:'map.map.json'},
    {version:2,image:'map.png',width:1000,height:1000,sourceOffset},'map.png');
  delete value.sourceOffset;
  const h=setup(value);
  const shown=h.baselines[0].args[4];
  assert.deepEqual(Array.from(shown.sourceOffset),sourceOffset);
  assert.equal(h.tools.length,1);
  assert.equal(h.figure.dataset.mapReady,'true');
  h.dispose();
});

test('unsupported map blocks fail before Leaflet or the toolbar is initialized',()=>{
  const h=setup({...config,version:undefined});
  assert.equal(h.maps.length,0);
  assert.equal(h.tools.length,0);
  assert.equal(h.figure.dataset.mapReady,undefined);
  assert.equal(h.canvas.hidden,true);
  assert.match(h.errors[0][1].message,/requires a version 2 map/);
  h.dispose.updateTools({editable:false});
  h.dispose.showPing({x:20,y:30});
  h.dispose.update(config);
  h.dispose.updatePlaces([]);
  h.dispose.updatePresentation({});
  h.dispose.setPreviewLabel(null);
  h.dispose.stopTools();
  h.dispose();
  assert.equal(h.maps.length,0);
});
