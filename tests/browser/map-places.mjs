import assert from 'node:assert/strict';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../../',import.meta.url));
const {outputFiles:[fixture]}=await build({absWorkingDir:root,entryPoints:['tests/fixtures/map-places-browser.mjs'],bundle:true,
  format:'iife',platform:'browser',target:'es2022',write:false});
const native=(x,y)=>[5207+x,5533+y];
const placement=(id,name,x,y,fields={})=>({id,name,importance:'world',labelPoint:native(x,y),...fields});
const namedPin=(id,name,x,y,fields={})=>placement(id,name,x,y,{point:native(x,y),symbol:'square',labelAtPin:true,...fields});
const places=[
  placement('00-world','The World Crossing',760,484),
  placement('00-competing','Crossing Marsh',760,484,{importance:'regional'}),
  placement('01-center','Great Marsh',500,300),
  namedPin('02-gate','Cairn Gate',920,375,{href:'/page/cairn-gate?context=dunmar',symbol:'gate'}),
  placement('03-east','Ālendā Shore',1230,440,{href:'https://taelgar.org/page/east'}),
  {id:'04-plain',name:'Unmarked Exact Place',point:native(700,690),importance:'world'},
  namedPin('05-outside','Beyond the crop',180,400),
  namedPin('06-near','Longwater Watch',1080,750,{importance:'detail'}),
  namedPin('07-pin-only','Moor Cross',550,720,{labelPoint:undefined}),
  ...Array.from({length:48},(_,index)=>{
    const x=700+(index%8)*18,y=520+Math.floor(index/8)*15;
    const position=placement('crowded-'+String(index).padStart(2,'0'),['Orchard','South Gate','Cairn','Flint bridge','Abbot’s Ford','Upper Moss'][index%6]+' '+(1+index),x,y,{labelAtPin:true,importance:index%4?'regional':'world'});
    if(index%5===0)Object.assign(position,{point:native(x,y),symbol:'dot'});
    return position;
  }),
];
const config={version:2,image:'/image.svg',bounds:[[0,0],[1000,1600]],crop:{x:200,y:100,width:1200,height:800},sourceOffset:native(0,0),
  fitBounds:true,minZoom:-3,maxZoom:4,measurement:null,places};
const at=(x,y)=>{const [nativeX,nativeY]=native(x,y);return {x:nativeX,y:nativeY};};
const presentation={...config,focus:{outline:[[500,250],[1050,250],[1050,720],[500,720]].map(([x,y])=>native(x,y)),featherPx:100,outsideFade:70},
  numberedMarkers:[
    {number:9,at:at(1200,550),text:'<b>Shore</b>'},
    {number:4,at:at(760,484),text:'The Crossing'},
    {number:1,at:at(620,600),text:'Marsh'},
    {number:6,at:at(920,375)},
    {number:14,at:at(200,900),text:'Outside the crop'},
  ],showKey:true};
const figure=(id,settings)=>`<figure id="${id}" class="leaflet-map" data-map='${JSON.stringify(settings).replaceAll("'",'&#39;')}'>
  <div class="map-canvas" tabindex="0" role="region" aria-label="Map canvas"></div><figcaption><span class="map-status"></span></figcaption></figure>`;
const art='<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000"><rect width="1600" height="1000" fill="#d8d4aa"/><path fill="#b4cbd0" d="M0 0H1600V270L1170 270Q1100 410 980 345Q780 250 690 260L0 230ZM0 690Q380 610 560 650Q670 720 785 695L800 950 0 1000Z"/><path fill="none" d="M230 574Q410 425 670 480Q800 530 920 375Q1020 320 1250 650" stroke="#918f6e" stroke-width="4" stroke-dasharray="12 8"/></svg>';
const routes=new Map([
  ['/fixture.js',['text/javascript',fixture.contents]],
  ['/theme/leaflet.css',['text/css',await fs.readFile(path.join(root,'node_modules/leaflet/dist/leaflet.css'))]],
  ['/theme/maps.css',['text/css',await fs.readFile(path.join(root,'public/maps.css'))]],
  ['/image.svg',['image/svg+xml',art]],
]);
for(const file of ['latin.woff2','latin-ext.woff2'])routes.set('/theme/fonts/map-labels/'+file,['font/woff2',await fs.readFile(path.join(root,'public/fonts/map-labels',file))]);
let releaseFonts;
const waitForFonts=new Promise(resolve=>{releaseFonts=resolve;});
const server=createServer(async (req,res)=>{
  const route=routes.get(req.url);
  if(route){
    if(route[0]==='font/woff2')await waitForFonts;
    res.setHeader('Content-Type',route[0]);res.end(route[1]);return;
  }
  res.setHeader('Content-Type','text/html');
  if(req.url.startsWith('/page/')){res.end('<h1>Cairn Gate</h1>');return;}
  res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="/theme/leaflet.css"><link rel="stylesheet" href="/theme/maps.css">
    <style>body{margin:0;font-family:system-ui} figure{margin:1rem auto;width:90%;max-width:850px}.map-canvas{height:520px}
      .theme-dark button:not(.clickable-icon):where(.map-place-name) { font:700 21px/1.5 system-ui; min-width:180px; padding:12px; background:#111;
        text-transform:uppercase; letter-spacing:.12em; text-shadow:0 0 6px #fff; }
    </style></head><body class="theme-dark">
    ${figure('read',config)}${figure('editor',config)}${figure('empty',{...config,places:[]})}${figure('presentation',presentation)}<script src="/fixture.js"></script></body></html>`);
}).listen(0,'127.0.0.1');
await once(server,'listening');
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
let browser;
try{
  browser=await chromium.launch({executablePath});
  const page=await browser.newPage({viewport:{width:1000,height:760}});
  page.setDefaultTimeout(5000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'domcontentloaded'});
  const read=page.locator('#read'),editor=page.locator('#editor'),empty=page.locator('#empty');
  const pin=(map,id)=>map.locator(`.map-place-pin[data-place-id="${id}"]`);
  const label=(map,id)=>map.locator(`.map-place-name[data-place-id="${id}"]`);
  const center=label(read,'01-center');
  await center.waitFor();
  const fallbackWidth=(await center.boundingBox()).width;
  releaseFonts();
  await page.waitForFunction(()=>[...document.fonts].filter(face=>face.family==='Radley' && face.status==='loaded').length===2);
  await page.waitForFunction(()=>document.querySelector('#read .map-place-name[data-place-id="01-center"]').getBoundingClientRect().width>0);
  const metrics=await center.evaluate(node=>({font:getComputedStyle(node).fontFamily,width:node.getBoundingClientRect().width}));
  assert.match(metrics.font,/^Radley/);assert.notEqual(metrics.width,fallbackWidth,'the bundled font changes the measured label');

  async function snapshot(map){
    return map.evaluate(figure=>[...figure.querySelectorAll('.leaflet-pane .map-place-name')].map(node=>{
      const {x,y,width,height}=node.getBoundingClientRect();return {id:node.dataset.placeId,x,y,width,height};
    }));
  }
  function noCollisions(labels){
    for(const [i,a] of labels.entries())for(const b of labels.slice(i+1)){
      assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y,`${a.id} overlaps ${b.id}`);
    }
  }
  const project=async (x,y)=>read.evaluate((figure,[x,y])=>{
    const canvas=figure.querySelector('.map-canvas'),frame=canvas.getBoundingClientRect();
    const point=window.mapViews.read.map.latLngToContainerPoint([1000-y,x]);
    return {x:frame.x+canvas.clientLeft+point.x,y:frame.y+canvas.clientTop+point.y};
  },[x,y]);
  const coordinate=await project(500,300),centerBox=await center.boundingBox();
  assert.ok(Math.abs(centerBox.x+centerBox.width/2-coordinate.x)<1 && Math.abs(centerBox.y+centerBox.height/2-coordinate.y)<1,
    'the named square stays exactly centered in the non-zero native source frame after the font loads');
  const gate=pin(read,'02-gate'),gateBox=await gate.boundingBox(),gateName=await label(read,'02-gate').boundingBox(),gatePoint=await project(920,375);
  assert.ok(Math.abs(gateBox.x+gateBox.width/2-gatePoint.x)<1 && Math.abs(gateBox.y+gateBox.height/2-gatePoint.y)<1);
  assert.ok(gateName.x>gatePoint.x && gateName.x-gatePoint.x<30,'the name uses a nearby offset around its pin');
  const nameMetrics=node=>{
    const {width,height}=node.getBoundingClientRect();
    const style=getComputedStyle(node);
    return {width,height,fontFamily:style.fontFamily,fontSize:style.fontSize,fontWeight:style.fontWeight,
      fontVariantCaps:style.fontVariantCaps,letterSpacing:style.letterSpacing,textTransform:style.textTransform,
      textShadow:style.textShadow,backgroundColor:style.backgroundColor,
      strokeWidth:style.webkitTextStrokeWidth,strokeColor:style.webkitTextStrokeColor,paintOrder:style.paintOrder};
  };
  const gateTypography=await label(read,'02-gate').evaluate(nameMetrics);
  assert.deepEqual(await label(editor,'02-gate').evaluate(nameMetrics),gateTypography,
    'Obsidian-style buttons use the same label typography and sizing as web links');
  assert.equal(gateTypography.fontVariantCaps,'small-caps');
  assert.equal(gateTypography.strokeWidth,'5px','the pale halo extends 2.5 pixels outside the lettering');
  assert.match(gateTypography.paintOrder,/^stroke\b/,'the fill paints over the inner half of the halo');
  assert.equal(await pin(read,'04-plain').count(),0);assert.equal(await label(read,'05-outside').count(),0);
  assert.equal(await pin(read,'05-outside').count(),0);assert.equal(await pin(read,'06-near').count(),0);
  assert.equal(await pin(read,'07-pin-only').count(),1);assert.equal(await label(read,'07-pin-only').count(),0);
  const overview=await snapshot(read);
  assert.ok(overview.some(place=>place.id==='00-world'));assert.ok(!overview.some(place=>place.id==='00-competing'));
  const overviewCrowd=overview.filter(place=>place.id.startsWith('crowded-'));
  assert.ok(overviewCrowd.length>=2 && overviewCrowd.length<12,'only some of the world labels fit');
  assert.ok(overviewCrowd.every(({id})=>Number(id.slice('crowded-'.length))%4===0),'regional names wait for realm zoom');
  noCollisions(overview);
  const stable=await read.evaluate((figure,places)=>{
    const pin=figure.querySelector('.map-place-pin[data-place-id="02-gate"]');
    const label=figure.querySelector('.map-place-name[data-place-id="01-center"]');
    window.mapViews.read.dispose.updatePlaces(places);
    return pin===figure.querySelector('.map-place-pin[data-place-id="02-gate"]') && label===figure.querySelector('.map-place-name[data-place-id="01-center"]');
  },[...places].reverse());
  assert.equal(stable,true,'equivalent updates retain both live symbol and label nodes');
  assert.deepEqual(await snapshot(read),overview,'tie breaking and coordinates survive a reversed feature array');

  const singleEdit=await read.evaluate((figure,places)=>{
    const pin=figure.querySelector('.map-place-pin[data-place-id="02-gate"]');
    const name=figure.querySelector('.map-place-name[data-place-id="01-center"]');
    const measure=Element.prototype.getBoundingClientRect;
    let measured=0;
    Element.prototype.getBoundingClientRect=function(...args){
      if(this.closest('.map-place-measure'))measured++;
      return measure.apply(this,args);
    };
    try{
      places.find(item=>item.id==='01-center').name='The Great Marsh';
      window.mapViews.read.dispose.updatePlaces(places);
      return {measured,pinRetained:pin===figure.querySelector('.map-place-pin[data-place-id="02-gate"]'),
        nameChanged:name!==figure.querySelector('.map-place-name[data-place-id="01-center"]')};
    }finally{Element.prototype.getBoundingClientRect=measure;}
  },places);
  assert.deepEqual(singleEdit,{measured:1,pinRetained:true,nameChanged:true});
  assert.equal(await center.textContent(),'The Great Marsh');
  const pinRetained=await read.evaluate((figure,places)=>{
    const gate=places.find(item=>item.id==='02-gate'),pin=figure.querySelector('.map-place-pin[data-place-id="02-gate"]');
    gate.point[0]+=40;gate.labelPoint[0]+=40;
    window.mapViews.read.dispose.updatePlaces(places);
    return pin===figure.querySelector('.map-place-pin[data-place-id="02-gate"]');
  },places);
  const movedGate=await gate.boundingBox(),movedPoint=await project(960,375);
  assert.ok(pinRetained && Math.abs(movedGate.x+movedGate.width/2-movedPoint.x)<1,'moving a place repositions the existing pin');
  await page.evaluate(places=>window.mapViews.read.dispose.updatePlaces(places),places);

  const layers=map=>map.getByText('Layers',{exact:true});
  await layers(read).click();
  await read.getByLabel('Points of interest').uncheck();assert.equal(await gate.count(),0);assert.equal(await label(read,'02-gate').count(),1);
  await read.getByLabel('Place names (beta)').uncheck();assert.equal((await snapshot(read)).length,0);
  await read.getByLabel('Points of interest').check();assert.equal(await gate.count(),1);assert.equal((await snapshot(read)).length,0);
  await read.getByLabel('Place names (beta)').check();await layers(read).click();
  assert.equal(await label(read,'03-east').getAttribute('href'),'https://taelgar.org/page/east','catalogue links retain their public origin');

  const panLayout=await read.evaluate(async figure=>{
    const {map}=window.mapViews.read,center=map.getCenter(),zoom=map.getZoom();
    const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    map.setView([625,920],1,{animate:false});await tick();
    const name=()=>figure.querySelector('.map-place-name[data-place-id="02-gate"]');
    const offset=()=>[name()?.style.left,name()?.style.top];
    const before=offset(),point=map.latLngToContainerPoint([625,920]);
    map.panBy([point.x-map.getSize().x+24,0],{animate:false});await tick();
    const after=offset(),text=name()?.getBoundingClientRect(),edge=figure.querySelector('.map-canvas').getBoundingClientRect().right;
    map.setView(center,zoom,{animate:false});await tick();
    return {before,after,clipped:text && text.left<edge && text.right>edge};
  });
  assert.deepEqual(panLayout.after,panLayout.before);assert.equal(panLayout.clipped,true);

  await page.evaluate(()=>window.mapViews.read.map.setView([507,760],2,{animate:false}));
  await label(read,'00-world').waitFor();
  await label(read,'03-east').waitFor({state:'detached'});
  const zoomed=await snapshot(read);noCollisions(zoomed);
  assert.ok(zoomed.length>overview.length,'zoom reveals additional independent labels');
  assert.equal(await label(read,'03-east').count(),0,'offscreen anchors leave the rendered viewport');
  await page.evaluate(()=>{window.mapViews.read.map.options.inertia=false;});
  const view=await read.locator('.map-canvas').boundingBox();
  const beforeDrag=await project(760,484);
  await page.mouse.move(view.x+view.width*.68,view.y+view.height*.25);
  await page.mouse.down();
  await page.mouse.move(view.x+view.width*.28,view.y+view.height*.25,{steps:10});
  await page.mouse.up();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.ok(Math.abs((await project(760,484)).x-beforeDrag.x)>100,'the panned map reprojects the source anchor');
  noCollisions(await snapshot(read));
  await page.evaluate(()=>window.mapViews.read.map.setView([250,1080],2,{animate:false}));
  await pin(read,'06-near').waitFor();assert.equal(await label(read,'00-world').count(),0);
  noCollisions(await snapshot(read));
  await page.setViewportSize({width:560,height:730});
  await page.waitForFunction(()=>window.mapViews.read.map.getSize().x<560);
  noCollisions(await snapshot(read));
  await page.evaluate(()=>window.mapViews.read.map.fitBounds(window.mapViews.read.map.options.maxBounds,{animate:false}));
  await label(read,'02-gate').waitFor();
  await Promise.all([page.waitForURL('**/page/cairn-gate?context=dunmar'),label(read,'02-gate').click()]);
  await page.goBack();

  await pin(editor,'02-gate').click();await label(editor,'02-gate').click();
  assert.deepEqual(await page.evaluate(()=>window.openedPlaces),['02-gate','02-gate']);
  const updateCheck=await editor.evaluate((figure,place)=>{
    const view=window.mapViews.editor,canvas=figure.querySelector('.map-canvas'),toolbar=figure.querySelector('.map-tools'),center=view.map.getCenter();
    view.dispose.updatePlaces([place]);
    return [canvas===figure.querySelector('.map-canvas'),toolbar===figure.querySelector('.map-tools'),center.equals(view.map.getCenter())];
  },placement('saved','New name',750,455));
  assert.deepEqual(updateCheck,[true,true,true]);await label(editor,'saved').waitFor();assert.equal(await pin(editor,'02-gate').count(),0);
  const beforeHide=namedPin('hidden-old','Previous place',750,455);
  await page.evaluate(place=>window.mapViews.editor.dispose.updatePlaces([place]),beforeHide);
  await pin(editor,'hidden-old').waitFor();await label(editor,'hidden-old').waitFor();
  const hiddenUpdate=await editor.evaluate(async figure=>{
    const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const markerCount=()=>figure.querySelectorAll('.leaflet-pane .map-place-pin,.leaflet-pane .map-place-name').length;
    figure.style.display='none';await tick();
    const width=figure.querySelector('.map-canvas').clientWidth;
    window.mapViews.editor.dispose.updatePlaces([]);
    const whileHidden=markerCount();
    figure.style.display='';await tick();
    return {width,whileHidden,afterReveal:markerCount()};
  });
  assert.deepEqual(hiddenUpdate,{width:0,whileHidden:0,afterReveal:0},'removed places are gone before the map becomes visible');
  await editor.evaluate(async (figure,place)=>{
    const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    figure.style.display='none';await tick();
    window.mapViews.editor.dispose.updatePlaces([place]);await tick();
    figure.style.display='';
  },namedPin('hidden-new','Revealed place',750,455));
  await pin(editor,'hidden-new').waitFor();await label(editor,'hidden-new').click();
  assert.deepEqual(await page.evaluate(()=>window.openedPlaces),['02-gate','02-gate','hidden-new']);
  await layers(empty).click();assert.equal(await empty.getByLabel('Points of interest').isVisible(),true);
  const levels=await empty.evaluate(async figure=>{
    const {map,dispose}=window.mapViews.empty;
    const tiers=['world','continent','regional','realm','local','detail'];
    const point=[5207+800,5533+500];
    dispose.updatePlaces(tiers.map((importance,i)=>({id:importance,name:importance,importance,symbol:'square',
      point:[point[0]+i*8,point[1]],...(i===0?{labelPoint:[point[0],point[1]+132],labelAngle:-25}:{})})));
    map.setMinZoom(-5);
    const states=[];
    for(const zoom of [-5,-4,-3,-2,-1,-.25,.5,2]){
      map.setView([434,800],zoom,{animate:false});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const name=figure.querySelector('.leaflet-pane .map-place-name');
      const pins=figure.querySelectorAll('.map-place-pin'),world=figure.querySelector('.map-place-pin[data-place-id="world"]');
      states.push({count:pins.length,angle:name?.style.transform??null,
        artHeight:world.querySelector('img').getBoundingClientRect().height,targetHeight:world.getBoundingClientRect().height});
    }
    dispose.updatePlaces([]);
    return states;
  });
  assert.deepEqual(levels.map(s=>[s.count,s.angle]),[...[1,1,1].map(n=>[n,null]),...[2,3,4,5,6].map(n=>[n,'rotate(-25deg)'])]);
  assert.deepEqual(levels.slice(0,4).map(s=>s.artHeight),[5,5,7.5,9],'World art scales back up to its Continent size');
  assert.ok(levels.every(s=>s.targetHeight>=22),'small symbols retain their full click targets');
  const tierVisibility=await empty.evaluate(async figure=>{
    const {map,dispose}=window.mapViews.empty,center=[500,800],nativeCenter=[6007,6033];
    const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const pinned=()=>!!figure.querySelector('.leaflet-pane .map-place-pin');
    const named=()=>!!figure.querySelector('.leaflet-pane .map-place-name');
    map.setMaxZoom(2);
    const states=[];
    for(const [importance,pinZoom,nameZoom] of [
      ['world',-3,-2.5],['continent',-2.5,-1],['regional',-1,-.25],
      ['realm',-.25,.5],['local',.5,1.75],['detail',1.75,2],
    ]){
      dispose.updatePlaces([{id:importance,name:importance,importance,symbol:'square',point:nativeCenter,
        labelPoint:nativeCenter,labelAtPin:true}]);
      map.setView(center,pinZoom,{animate:false});await tick();
      const pinState=[pinned(),named()];
      map.setView(center,nameZoom,{animate:false});await tick();
      states.push([importance,pinState,[pinned(),named()]]);
    }
    dispose.updatePlaces([{id:'standalone',name:'Mosswood',importance:'detail',labelPoint:nativeCenter}]);
    map.setView(center,1.75,{animate:false});await tick();
    const standaloneHidden=!named();
    map.setView(center,2,{animate:false});await tick();
    const standaloneVisible=named() && !pinned();
    return {states,standaloneHidden,standaloneVisible};
  });
  assert.deepEqual(tierVisibility,{states:['world','continent','regional','realm','local','detail'].map(tier=>
    [tier,[true,false],[true,true]]),standaloneHidden:true,standaloneVisible:true});

  const responsiveNames=await empty.evaluate(async figure=>{
    const {map,dispose}=window.mapViews.empty,center=[500,800];
    const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const importanceLevels=['world','continent','regional','realm','local','detail'];
    const text=importance=>figure.querySelector(`.leaflet-pane .map-place-name[data-importance="${importance}"]`);
    const fontSize=node=>parseFloat(getComputedStyle(node).fontSize);
    dispose.updatePlaces([]);
    const draft=document.createElement('span');
    draft.className='map-place-name';draft.dataset.importance='world';window.styleDraftLabel(draft,'world');draft.textContent='Silverbough';
    figure.querySelector('.map-canvas').append(draft);
    map.setView(center,-2.5,{animate:false});await tick();
    const draftOverview=fontSize(draft);
    map.setView(center,2,{animate:false});await tick();
    const draftClose=fontSize(draft);
    draft.remove();
    map.setView(center,-2.5,{animate:false});await tick();
    dispose.updatePlaces(importanceLevels.map((importance,i)=>({id:importance,name:'Silverbough',importance,
      labelPoint:[6007,5988+i*18]})));
    await tick();
    const label=text('world'),overview=fontSize(label);
    const original=Element.prototype.getBoundingClientRect,measurements={};
    Element.prototype.getBoundingClientRect=function(...args){
      if(this.closest('.map-place-measure'))measurements[this.dataset.importance]=fontSize(this);
      return original.apply(this,args);
    };
    try{
      map.setView(center,2,{animate:false});await tick();
      const close=importanceLevels.map(importance=>fontSize(text(importance)));
      return {overview,draftOverview,draftClose,close,measurements,retained:label===text('world')};
    }finally{Element.prototype.getBoundingClientRect=original;dispose.updatePlaces([]);}
  });
  assert.ok(responsiveNames.overview>=22 && responsiveNames.overview<23,'world labels enter at about 22 pixels');
  assert.equal(responsiveNames.draftOverview,responsiveNames.overview);
  assert.equal(responsiveNames.draftClose,responsiveNames.close[0],'the first draft scales on a map with no saved places');
  assert.deepEqual(responsiveNames.close,[30.5,27,23,21,18.5,16.5],'the six tiers have distinct sizes at close zoom');
  assert.deepEqual(Object.values(responsiveNames.measurements),responsiveNames.close,'collision layout uses the rendered type sizes');
  assert.equal(responsiveNames.retained,true);
  assert.equal(await empty.getByLabel('Place names (beta)').isVisible(),true);
  await page.evaluate(()=>window.mapViews.editor.dispose());assert.equal(await label(editor,'hidden-new').count(),0);
  const raster=await page.evaluate(()=>window.checkLocalImageTiles());
  const blue=[34,68,102,255],red=[153,51,34,255],transparent=[0,0,0,0];
  assert.deepEqual(raster.samples,[blue,transparent,red,transparent,red,blue]);
  assert.equal(raster.clip,'inset(0% 0% 0% 1.5625%)');
  assert.deepEqual([raster.decodes,raster.remaining,raster.released,raster.fallback],[1,4101,true,true]);
  await page.addStyleTag({path:path.join(root,'obsidian/taelgarverse/maps/authoring.css')});
  const widths=await page.evaluate(()=>{
    const host=document.createElement('div');host.className='taelgar-placement-view';
    host.innerHTML='<div class="map-placement"><div class="map-placement-sidebar"><section class="map-placement-filters"><label>Place<select></select></label></section></div></div>';
    const sidebar=host.querySelector('.map-placement-sidebar'),select=host.querySelector('select');
    select.add(new Option('A long selected place name · Selected outside filters'));
    select.add(new Option('An identically named place · Gazetteer/'+'Long nested folder/'.repeat(12)+'Place.md'));
    document.body.append(host);
    try{
      return [910,320].map(width=>{
        host.style.width=width+'px';
        return sidebar.scrollWidth===sidebar.clientWidth && select.getBoundingClientRect().right<=sidebar.getBoundingClientRect().right;
      });
    }finally{host.remove();}
  });
  assert.deepEqual(widths,[true,true],'long place options stay inside wide and stacked placement sidebars');
  const presentationMap=page.locator('#presentation'),number=number=>presentationMap.locator(`.map-number-marker[data-number="${number}"]`);
  const key=presentationMap.getByRole('list',{name:'Map key'});
  await page.addStyleTag({path:path.join(root,'public/vendor/material.css')});
  await page.addStyleTag({path:path.join(root,'public/quiet-library.css')});
  await presentationMap.evaluate(figure=>{
    figure.ownerDocument.documentElement.dir='ltr';
    const prose=figure.ownerDocument.createElement('div');
    prose.className='md-typeset';
    figure.before(prose);
    prose.append(figure);
  });
  await page.setViewportSize({width:1000,height:760});
  await presentationMap.scrollIntoViewIfNeeded();
  await number(4).waitFor();
  assert.equal(await number(4).evaluate(node=>node.tagName),'SPAN');
  assert.equal(await label(presentationMap,'00-world').count(),0,'a numbered marker reserves its space ahead of automatic labels');
  assert.deepEqual(await key.locator('.map-number-key-number').allTextContents(),['1','4','9']);
  assert.deepEqual(await key.evaluate(list=>[getComputedStyle(list).display,getComputedStyle(list).paddingInlineStart,
    new Set([...list.children].map(item=>item.offsetTop)).size]),['flex','0px',1],'the article theme keeps short key entries on one row');
  assert.equal(await key.getByText('<b>Shore</b>',{exact:true}).count(),1,'key text displays literally');
  const keyBadges=await presentationMap.evaluate((figure,config)=>{
    const {dispose}=window.mapViews.presentation;
    const numbers=[1,42,274,Number.MAX_SAFE_INTEGER];
    dispose.updatePresentation({...config,numberedMarkers:numbers.map((number,index)=>({
      ...config.numberedMarkers[index],number,text:'A key entry with a long label that wraps on a narrow map',
    }))});
    const list=figure.querySelector('.map-number-key');
    try{
      return [760,180].map(width=>{
        list.style.width=width+'px';
        return [...list.children].map(item=>{
          const [badge,label]=item.children;
          const range=document.createRange();
          range.selectNodeContents(badge);
          const circle=badge.getBoundingClientRect(),text=range.getBoundingClientRect();
          return {number:badge.textContent,width:circle.width,height:circle.height,
            fits:text.left>circle.left && text.right<circle.right && range.getClientRects().length===1,
            centered:Math.abs(text.left+text.width/2-circle.left-circle.width/2)<1
              && Math.abs(text.top+text.height/2-circle.top-circle.height/2)<1,
            wrapped:label.getBoundingClientRect().height>parseFloat(getComputedStyle(label).lineHeight)*1.5,
            rowFits:item.getBoundingClientRect().right<=list.getBoundingClientRect().right};
        });
      });
    }finally{dispose.updatePresentation(config);list.style.width='';}
  },presentation);
  const [wideBadges,narrowBadges]=keyBadges;
  assert.deepEqual(narrowBadges.map(badge=>badge.number),['1','42','274',String(Number.MAX_SAFE_INTEGER)]);
  for(const [index,badge] of narrowBadges.entries()){
    assert.ok(badge.width===badge.height && badge.width===wideBadges[index].width && badge.fits && badge.centered && badge.wrapped && badge.rowFits,
      `the key keeps a centered circular badge beside a wrapping label: ${JSON.stringify(badge)}`);
  }
  assert.equal(await number(6).count(),1,'a marker may have no key entry');
  assert.equal(await number(14).count(),0,'a marker at the crop’s far edge is excluded');
  const overlap=number(6), linkedPin=pin(presentationMap,'02-gate');
  const originalView=await presentationMap.evaluate(()=>{
    const {map}=window.mapViews.presentation;
    const center=map.getCenter(), zoom=map.getZoom();
    map.options.inertia=false;
    map.setView([625,920],1,{animate:false});
    return {center,zoom};
  });
  await linkedPin.waitFor();
  await presentationMap.evaluate(figure=>{
    window.presentationLinkClicks=0;
    figure.addEventListener('click',event=>{
      if(!event.target.closest('.map-place-pin[data-place-id="02-gate"]'))return;
      window.presentationLinkClicks++;
      event.preventDefault();
    });
  });
  const overlapDistance=await linkedPin.evaluate(pin=>{
    const pinBox=pin.getBoundingClientRect();
    const badgeBox=pin.closest('figure').querySelector('.map-number-marker[data-number="6"]').getBoundingClientRect();
    return Math.hypot(pinBox.x+pinBox.width/2-badgeBox.x-badgeBox.width/2,pinBox.y+pinBox.height/2-badgeBox.y-badgeBox.height/2);
  });
  assert.ok(overlapDistance<1,
    'linked place and unlinked number share an anchor');
  await overlap.click();
  assert.equal(await page.evaluate(()=>window.presentationLinkClicks),0,'clicking the number does not open the underlying pin');
  await overlap.evaluate(node=>{node.style.visibility='hidden';});
  await linkedPin.click();
  assert.equal(await page.evaluate(()=>window.presentationLinkClicks),1,'the uncovered pin can handle a click');
  await overlap.evaluate(node=>{node.style.visibility='';});
  await overlap.click({trial:true});
  const badgeBox=await overlap.boundingBox();
  const clickX=badgeBox.x+badgeBox.width/2, clickY=badgeBox.y+badgeBox.height/2;
  await page.mouse.move(clickX,clickY);
  await page.mouse.down();
  await page.mouse.move(clickX-75,clickY+20,{steps:8});
  await page.mouse.up();
  assert.ok(Math.abs((await overlap.boundingBox()).x-badgeBox.x)>35,'a drag from a numeral still pans a reader map');
  await page.evaluate(({center,zoom})=>window.mapViews.presentation.map.setView(center,zoom,{animate:false}),originalView);
  await page.waitForFunction(()=>{
    const {map}=window.mapViews.presentation;
    const mask=document.querySelector('#presentation .map-focus-layer');
    return mask && !map._animatingZoom && Math.abs(mask.getBoundingClientRect().width-1200*map.getZoomScale(map.getZoom(),0))<=4;
  });
  const fade=await presentationMap.evaluate(async (figure,config)=>{
    const {map,dispose}=window.mapViews.presentation;
    const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const layer=()=>figure.querySelector('.map-focus-layer');
    const readPixel=(x,y)=>{
      const display=layer(),rect=display.getBoundingClientRect();
      const canvas=figure.querySelector('.map-canvas'),canvasRect=canvas.getBoundingClientRect();
      const point=map.latLngToContainerPoint([1000-y,x]);
      const px=Math.floor((point.x+canvasRect.left+canvas.clientLeft-rect.left)*display.width/rect.width);
      const py=Math.floor((point.y+canvasRect.top+canvas.clientTop-rect.top)*display.height/rect.height);
      return [...display.getContext('2d').getImageData(px,py,1,1).data];
    };
    await tick();
    const readAlpha=(x,y)=>readPixel(x,y)[3];
    const samples=[readAlpha(520,480),readAlpha(450,480),readAlpha(380,480),readAlpha(470,220)];
    const opacity=layer().style.opacity;
    const badge=figure.querySelector('.map-number-marker[data-number="4"]');
    const badgeWidth=badge.getBoundingClientRect().width;
    const sharp={...config.focus,featherPx:0,outsideFade:100};
    dispose.updatePresentation({...config,focus:sharp});
    await tick();
    const sharpSamples=[readAlpha(520,480),readAlpha(498,480)];
    const sharpOpacity=layer().style.opacity;
    const exterior=readPixel(480,480);
    const background=getComputedStyle(figure.querySelector('.map-canvas')).backgroundColor;
    dispose.updatePresentation({...config,focus:{...sharp,outsideFade:0}});
    await tick();
    const noFocus=layer()===null;
    dispose.updatePresentation(config);
    map.setView([515,755],2,{animate:false});
    await tick();
    const mask=layer(),key=figure.querySelector('.map-number-key'),keyHTML=key.innerHTML;
    let rasterUpdates=0;
    const observer=new MutationObserver(records=>{rasterUpdates+=records.length;});
    observer.observe(mask,{attributes:true,attributeFilter:['width','height']});
    for(let i=0;i<6;i++){map.panBy([12,0],{animate:false});await tick();}
    rasterUpdates+=observer.takeRecords().length;
    observer.disconnect();
    const bounded=mask.width*mask.height<=2_600_000;
    const sameKey=key===figure.querySelector('.map-number-key') && keyHTML===key.innerHTML;
    const sameWidth=badgeWidth===badge.getBoundingClientRect().width;
    return {samples,opacity,sharpSamples,sharpOpacity,exterior,background,noFocus,rasterUpdates,bounded,sameKey,sameWidth};
  },presentation);
  assert.equal(fade.samples[0],0,'focus interior is clear');
  assert.ok(Math.abs(fade.samples[1]-128)<=5,`straight edge feathers by native distance: ${JSON.stringify(fade)}`);
  assert.equal(fade.samples[2],255,'beyond the feather has full authored fade');
  assert.ok(Math.abs(fade.samples[3]-108)<=5,`corners feather by radial distance: ${JSON.stringify(fade)}`);
  assert.deepEqual({...fade,samples:undefined},{samples:undefined,opacity:'0.7',sharpSamples:[0,255],sharpOpacity:'1',exterior:[141,140,132,255],background:'rgb(141, 140, 132)',
    noFocus:true,rasterUpdates:0,bounded:true,sameKey:true,sameWidth:true});
  await presentationMap.evaluate((figure,config)=>{
    const view=window.mapViews.presentation;
    view.dispose.update({...config,crop:{x:520,y:280,width:480,height:400}});
  },presentation);
  assert.equal(await number(9).count(),0);
  assert.deepEqual(await key.locator('.map-number-key-number').allTextContents(),['1','4']);
  await presentationMap.evaluate((figure,config)=>{
    const view=window.mapViews.presentation;
    view.dispose.update(config);
    view.dispose.updatePresentation({...config,numberedMarkers:config.numberedMarkers.filter(item=>item.number!==4),showKey:false});
  },presentation);
  assert.equal(await number(4).count(),0);assert.equal(await number(9).count(),1);assert.equal(await key.count(),0);
  await presentationMap.evaluate((figure,config)=>window.mapViews.presentation.dispose.updatePresentation({
    ...config,numberedMarkers:config.numberedMarkers.filter(item=>item.number!==4),
  }),presentation);
  assert.deepEqual(await key.locator('.map-number-key-number').allTextContents(),['1','9']);
  assert.deepEqual(errors,[]);
  console.log(`Map places browser checks passed with ${overview.length} labels at overview and ${zoomed.length} at close zoom.`);
}finally{
  releaseFonts();await browser?.close();await new Promise(resolve=>server.close(resolve));
}
