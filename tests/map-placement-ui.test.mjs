import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {ROOT} from '../src/config.mjs';
import {captureMapRecord,patchWorldLocation} from '../src/map-locator-record.mjs';
import {importanceVisible,MAP_IMPORTANCE} from '../src/map-importance.mjs';
import {MAP_SYMBOLS} from '../src/map-symbols.mjs';
import symbols from '../src/map-symbols.json' with {type:'json'};
import {createMapEditorDOM} from './helpers/map-editor-dom.mjs';

const require=createRequire(import.meta.url);
const bundle=await build({absWorkingDir:ROOT,stdin:{contents:`
  export {MapsFeature} from './obsidian/taelgarverse/features/maps.mjs';
  export {openPlacePlacement} from './obsidian/taelgarverse/maps/place-view.mjs';
  export {watchReadingPlaces} from './obsidian/taelgarverse/maps/place-visibility.mjs';
`,resolveDir:ROOT},bundle:true,write:false,format:'cjs',platform:'node',external:['obsidian'],plugins:[{
  name:'placement-host',setup(builder){builder.onResolve({filter:/\/browser\/map-view\.mjs$/},()=>({path:'map-renderer',external:true}));},
}]});

const markdown=(type,body='',additional='')=>`---\ntags: [place]\ntypeOf: ${type}\n${additional}---\n\nProse.\n\n${body}`;
const mapRecord=(version,body)=>`%%^Metadata:map:v${version}%%\nlocations:\n${body}\n%%^End%%\n`;
const mapSource='assets/maps/current-world-map.map.json';
const poiDefaults='assets/maps/poi-symbols.yaml';
const plain=value=>JSON.parse(JSON.stringify(value));
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(){
  const {document,window}=createMapEditorDOM(),renders=[],leaves=[],subscribers=[];
  const commands=new Map(),views=new Map(),notices=[];
  let scans=0,reads=0,writes=0,activeEditor,activeFile,inViewport=true;
  class TFile{constructor(path){this.path=path;this.basename=path.split('/').at(-1).replace(/\.md$/,'');}}
  const paths={
    arch:'Gazetteer/Greater Dunmar/Carbon Country/Arch.md',
    bastion:'Gazetteer/Greater Dunmar/Border/Bastion.md',
    cairn:'Gazetteer/Greater Dunmar/Carbon Country/Cairn.md',
    dock:'Gazetteer/Greater Dunmar/Dock.md',
    falls:'Gazetteer/Greater Sembara/Falls.md',
    trade:'Gazetteer/Greater Dunmar/Trade.md',
  };
  const rows=[
    [paths.arch,'topographic feature',markdown('topographic feature',mapRecord(1,'  - {map: world, locator: "12.11.C24"}'),'aliases: [Stone Bow]\nmapLocation: {x: 6, y: 10}\n')],
    [paths.bastion,'structure',markdown('structure',mapRecord(2,'  - {map: world, label: {at: {x: 5100, y: 7150}}}'))],
    [paths.cairn,'structure',markdown('structure',mapRecord(2,'  - {map: world, locator: "179.128"}'))],
    [paths.dock,'structure',markdown('structure',mapRecord(2,'  - {map: world, locator: {x: 5100.25, y: 7150.75}, symbol: gate, label: {at: {x: 5225, y: 7325}}, importance: world}'))],
    [paths.falls,'waterfall',markdown('waterfall')],
    [paths.trade,'article','---\ntags: [background]\n---\nBackground.'],
  ];
  const files=new Map(rows.map(([path,type,text])=>[path,{file:new TFile(path),text,cache:{frontmatter:{tags:[path===paths.trade?'background':'place'],typeOf:type,...(path===paths.arch?{aliases:['Stone Bow']}:{})}}}]));
  files.set(mapSource,{file:new TFile(mapSource),text:'{"version":2,"sourceOffset":[5000,7000],"image":"core.png"}'});
  files.set('assets/maps/core.png',{file:new TFile('assets/maps/core.png')});
  files.set(poiDefaults,{file:new TFile(poiDefaults),text:'default: {world: square, regional: square, local: dot, detail: dot}\nbyType:\n  topographic feature: {local: triangle}\n'});
  const png=new Uint8Array(33),header=new DataView(png.buffer);
  for(const [byte,value] of [[0,0x89504e47],[4,0x0d0a1a0a],[12,0x49484452],[16,1000],[20,800]])header.setUint32(byte,value);
  const event=(name,fn)=>{const row={name,fn,active:true};subscribers.push(row);return row;};
  const offref=ref=>{ref.active=false;};
  const app={vault:{on:event,offref,getMarkdownFiles(){scans++;return [...files.values()].filter(row=>row.cache).map(row=>row.file);},
    getAbstractFileByPath:path=>files.get(path)?.file,readBinary:async()=>png.buffer,getResourcePath:()=> 'app://local/core.png',
    read:async file=>{reads++;return files.get(file.path).text;},
    process:async(file,patch)=>{const row=files.get(file.path);row.text=patch(row.text);writes++;}},
    metadataCache:{on:event,offref,getFileCache:file=>files.get(file.path)?.cache,getFirstLinkpathDest:path=>files.get(path)?.file},
    workspace:{getActiveFile:()=>activeFile,getLeavesOfType:()=>activeEditor?[activeEditor]:[],revealLeaf:async()=>{},getLeaf(){
      const leaf={app,containerEl:document.createElement('div'),async setViewState({type,state}){
        this.view=views.get(type)(this);
        await this.view.open(this.containerEl);
        await this.view.setState(state,{});
      }};
      leaves.push(leaf);return leaf;
    }}};

  function mountMap(figure,options){
    const listeners=new Map();let center={lat:400,lng:500},zoom=-2;
    const canvas=figure.querySelector('.map-canvas');
    const row={config:JSON.parse(figure.dataset.map),figure,disposed:false,options,updates:[],cameraChanges:[],draftRectangles:[],draftMarkers:[]};renders.push(row);
    const layer=()=>({addTo(){return this;},remove(){},clearLayers(){}});
    const L={layerGroup:()=>({...layer(),clearLayers(){row.draftMarkers=[];}}),
      rectangle:bounds=>{row.draftRectangles.push(plain(bounds));return layer();},divIcon:opts=>opts,
      marker:(point,opts)=>{row.draftMarkers.push([plain(point),opts.icon.html.textContent]);return layer();}};
    const map={on(events,fn){for(const key of events.split(' '))listeners.set(key,fn);},off(events){for(const key of events.split(' '))listeners.delete(key);},
      getCenter:()=>center,getZoom:()=>zoom,getBounds:()=>({contains:()=>inViewport}),
      setView(position,nextZoom){center={lat:position[0],lng:position[1]};zoom=nextZoom;row.cameraChanges.push([position,nextZoom]);listeners.get('moveend')?.();},
      panTo(position){inViewport=true;map.setView(position,zoom);},
      fitBounds(bounds){row.cameraChanges.push(bounds);}};
    row.pick=(x,y)=>listeners.get('click')({latlng:{lat:800-y,lng:x}});
    row.pan=map.setView;
    const decoration=options.decorate({config:row.config,canvas,L,map});
    const dispose=()=>{row.disposed=true;decoration();};
    dispose.updatePlaces=features=>row.updates.push(plain(features));
    return dispose;
  }

  class ItemView{
    constructor(leaf){this.leaf=leaf;this.app=leaf.app;this.contentEl=document.createElement('main');}
    async open(parent){parent.append(this.contentEl);await this.onOpen();}
    async setState(){}
  }
  const module={exports:{}};
  const obsidian={ItemView,TFile,Component:class{registerEvent(){}},MarkdownRenderChild:class{},Notice:class{constructor(message){notices.push(message);}}};
  vm.runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,console,URL,setTimeout,clearTimeout,require:name=>name==='obsidian'?obsidian:name==='map-renderer'?{mountMap}:require(name)});
  const api=module.exports;
  const feature=new api.MapsFeature({app,registerView:(id,create)=>views.set(id,create),
    addCommand:command=>commands.set(command.id,command),registerMarkdownCodeBlockProcessor(){}});
  feature.onload();
  const launch=async options=>{const view=await api.openPlacePlacement(feature,options);await settle();return view;};
  return {api,paths,files,feature,launch,renders,leaves,subscribers,window,commands,notices,
    get writes(){return writes;},get reads(){return reads;},get scans(){return scans;},
    set editor(value){activeEditor=value;},set active(path){activeFile=files.get(path)?.file;},set inViewport(value){inViewport=value;},
    addPlace(path,type,text,metadata={}){files.set(path,{file:new TFile(path),text,cache:{frontmatter:{tags:['place'],typeOf:type,...metadata}}});},
    edit(path,fn){const row=files.get(path);row.text=fn(row.text);},
    entry(path){return captureMapRecord(files.get(path).text).location;}};
}

const field=(view,label)=>[...view.contentEl.querySelectorAll('label')].find(node=>node.firstChild.textContent===label).querySelector('input,select');
function change(h,view,label,value,event='change'){
  const el=field(view,label);
  if(el.type==='checkbox')el.checked=value;
  else el.value=value;
  el.dispatchEvent(new h.window.Event(event,{bubbles:true}));
}
const button=(view,name)=>[...view.contentEl.querySelectorAll('button')].find(el=>el.textContent===name);
const selected=view=>view.contentEl.querySelector('.map-placement-edit strong').textContent;
const queue=view=>[...field(view,'Place').options].filter(option=>option.value && !option.textContent.includes('Selected outside filters')).map(option=>option.textContent);

test('restoring a placement tab with a missing map uses the configured world map',async()=>{
  const h=fixture();
  const path='assets/maps/another.map.json',original=h.files.get(mapSource);
  h.files.set(path,{file:new original.file.constructor(path),text:original.text});
  h.feature.plugin.settings={worldMapManifest:path};
  h.feature.plugin.saveData=async()=>{};
  const missing='assets/maps/retired.map.json';
  const obsolete={source:missing,sourcePath:'A.md',blockSource:JSON.stringify({version:2,source:missing}),camera:{zoom:1}};
  h.feature.placementState=obsolete;
  const view=await h.launch({});
  assert.equal(view.getState().source,path);
  await view.setState(obsolete,{});
  assert.ok(view.controller);
  assert.equal(view.getState().source,path);
  assert.equal(view.getState().blockSource,null);
  view.onClose();
});

test('Check status only filters the queue by nested review tags and tracks tag-only edits',async()=>{
  const h=fixture();
  const arch=h.files.get(h.paths.arch),bastion=h.files.get(h.paths.bastion);
  arch.cache.frontmatter.tags.push('status/check/metadata');
  bastion.cache.tags=[{tag:'#status/check/lint/names'}];
  h.files.get(h.paths.cairn).cache.frontmatter.tags.push('status/check','status/checklist/name','status/cleanup/metadata');
  const view=await h.launch();
  assert.equal(field(view,'Check status only').checked,false);
  change(h,view,'Show','all');
  change(h,view,'Check status only',true);
  assert.deepEqual(queue(view),['Arch','Bastion']);
  assert.equal(view.getState().checkOnly,true);
  change(h,view,'Place type','structure');
  assert.deepEqual(queue(view),['Bastion']);
  const dock=h.files.get(h.paths.dock);
  dock.cache.frontmatter.tags.push('status/check/ai');
  bastion.cache.tags=[];
  for(const source of [bastion,dock]){
    for(const event of h.subscribers.filter(row=>row.active && row.name==='changed'))event.fn(source.file,source.text,source.cache);
  }
  await settle();
  assert.deepEqual(queue(view),['Dock']);
  change(h,view,'Check status only',false);
  assert.deepEqual(queue(view),['Bastion','Cairn','Dock']);
});

test('the placement queue scopes recursively, filters aliases and type, and separates location and label status',async()=>{
  const h=fixture();
  const oldRiver='Gazetteer/Greater Dunmar/Old River.md';
  h.addPlace(oldRiver,'waterway',markdown('waterway',mapRecord(1,
    '  - {map: world, role: source, locator: "12.11.C24"}\n  - {map: world, role: outlet}')));
  h.addPlace('Gazetteer/Greater Dunmar/New River.md','waterway',markdown('waterway',mapRecord(2,
    '  - {map: world, endpoints: [{role: source, locator: "179.128"}, {role: outlet}]}')));
  h.addPlace('Gazetteer/Greater Dunmar/Regional Site.md','structure',markdown('structure',mapRecord(2,
    '  - {map: regional, locator: {x: 50, y: 60}}')));
  const view=await h.launch();
  assert.ok(view.leaf.containerEl.contains(view.contentEl),'Obsidian mounts placement controls and the canvas inside the visible tab');
  assert.equal(h.scans,1);
  assert.equal(field(view,'Show').value,'v2-block');assert.deepEqual(queue(view),['Arch','Falls','Old River']);
  change(h,view,'Folder','Gazetteer/Greater Dunmar');
  assert.deepEqual(queue(view),['Arch','Old River']);
  assert.ok(![...field(view,'Place type').options].some(option=>option.value==='waterfall'));
  assert.ok([...view.contentEl.querySelectorAll('datalist option')].some(option=>option.value==='Gazetteer/Greater Dunmar'));
  change(h,view,'Name or alias','stone bow','input');assert.deepEqual(queue(view),['Arch']);
  const [placeholder,arch]=field(view,'Place').options;
  change(h,view,'Name or alias','stone','input');
  assert.equal(field(view,'Place').options[0],placeholder);assert.equal(field(view,'Place').options[1],arch);
  change(h,view,'Name or alias','','input');change(h,view,'Show','all');change(h,view,'Place type','structure');
  assert.deepEqual(queue(view),['Bastion','Cairn','Dock','Regional Site']);
  change(h,view,'Location status','missing');assert.deepEqual(queue(view),['Bastion','Regional Site']);
  change(h,view,'Location status','approximate');assert.deepEqual(queue(view),['Cairn']);
  change(h,view,'Location status','exact');assert.deepEqual(queue(view),['Dock']);
  change(h,view,'Place type','');change(h,view,'Location status','endpoints');assert.deepEqual(queue(view),['New River','Old River']);
  assert.match(view.contentEl.querySelector('.map-placement-filters').textContent,/2 places/);
  change(h,view,'Place',oldRiver);await settle();assert.equal(selected(view),'Old River');
  assert.match(view.contentEl.querySelector('.map-placement-edit').textContent,/Route endpoints · v1 record/);
  change(h,view,'Location status','');change(h,view,'Show','label');
  assert.deepEqual(queue(view),['Arch','Cairn','New River','Old River','Regional Site']);
  assert.equal(h.writes,0);assert.equal(h.scans,1);
});

test('a valid quoted v1 square remains approximate, can be previewed, and survives a label-only save',async()=>{
  const h=fixture();
  h.edit(h.paths.arch,text=>text.replace('"12.11.C24"','"179.128"'));
  const view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  assert.match(view.contentEl.querySelector('.map-placement-edit').textContent,/Saved geographic position · Square 179\.128/);
  assert.deepEqual(map.draftRectangles.at(-1),[[640,80],[680,120]]);
  change(h,view,'Show','all');change(h,view,'Location status','approximate');assert.deepEqual(queue(view),['Arch','Cairn']);
  change(h,view,'Show','v2-location');assert.deepEqual(queue(view),['Arch']);
  change(h,view,'Edit target','label');
  assert.equal(button(view,'Go to position').hidden,false);
  button(view,'Go to position').click();assert.deepEqual(plain(map.cameraChanges.at(-1)),[[660,100],0]);
  map.pick(150,260);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.arch),{map:'world',locator:'179.128',label:{at:{x:5150,y:7260}},importance:'local'});
  assert.deepEqual(queue(view),[]);
});

test('reading embeds update place availability from the viewing date without rereading the index',async()=>{
  const h=fixture(),{feature,paths}=h;
  h.files.get(paths.dock).cache.frontmatter.created=1750;
  h.files.get(paths.bastion).cache.frontmatter.activeYear=1749;
  const source=h.files.get(paths.cairn);
  let notifyDate,at={year:1748,month:11,day:31};
  feature.plugin={dates:{
    getDate:metadata=>metadata?.pageTargetDate??at,
    subscribe(listener){notifyDate=listener;return ()=>{notifyDate=null;};},
  }};
  await feature.placeNotes.ready();
  const reads=h.reads;
  const viewed=[];
  const stop=h.api.watchReadingPlaces(feature,paths.cairn,places=>viewed.push(plain(places.map(place=>place.name))));
  await settle();assert.deepEqual(viewed.at(-1),[]);
  at='1749-01-01';await notifyDate();
  assert.deepEqual(viewed.at(-1),['Bastion']);
  source.cache.frontmatter.pageTargetDate='1750-01-01';
  for(const event of h.subscribers.filter(row=>row.active && row.name==='changed'))event.fn(source.file,source.text,source.cache);
  await settle();assert.deepEqual(viewed.at(-1),['Bastion','Dock']);
  delete source.cache.frontmatter.pageTargetDate;at=undefined;await notifyDate();
  assert.deepEqual(viewed.at(-1),['Bastion','Dock']);
  assert.deepEqual(plain(feature.placeNotes.features().map(place=>place.name)),['Bastion','Dock']);
  assert.equal(h.reads,reads);assert.equal(h.scans,1);
  stop();assert.equal(notifyDate,null);
});

test('reading embeds share a cold snapshot date and reuse it after source edits',async()=>{
  const h=fixture(),{feature,paths}=h;
  h.files.get(paths.dock).cache.frontmatter.created=1750;
  const source=h.files.get(paths.cairn);
  let resolveSnapshot,snapshotReads=0;
  const pending=new Promise(resolve=>{resolveSnapshot=resolve;});
  feature.plugin={
    dates:{getDate:(metadata,fallback)=>metadata?.pageTargetDate??fallback,subscribe:()=>()=>{}},
    snapshots:{getSnapshot(){snapshotReads++;return pending;}},
  };
  await feature.placeNotes.ready();
  const reads=h.reads,first=[],second=[];
  const watch=(path,output)=>h.api.watchReadingPlaces(feature,path,places=>output.push(plain(places.map(place=>place.name))));
  const stopFirst=watch(paths.cairn,first),stopSecond=watch(paths.falls,second);
  const editSource=()=>{for(const event of h.subscribers.filter(row=>row.active && row.name==='changed'))event.fn(source.file,source.text,source.cache);};
  await settle();assert.equal(snapshotReads,1);assert.deepEqual([first,second],[[],[]]);
  source.cache.frontmatter.pageTargetDate='1750-07-02';editSource();await settle();
  assert.deepEqual(first,[['Bastion','Dock']]);
  resolveSnapshot({fallback:'1749-07-02'});await settle();
  assert.deepEqual(first,[['Bastion','Dock']]);assert.deepEqual(second,[['Bastion']]);
  delete source.cache.frontmatter.pageTargetDate;editSource();await settle();
  assert.deepEqual(first.at(-1),['Bastion']);assert.equal(snapshotReads,1);
  assert.equal(h.reads,reads);assert.equal(h.scans,1);
  stopFirst();stopSecond();
});

test('a failed shared snapshot request can recover on the next source refresh',async()=>{
  const h=fixture(),{feature,paths}=h;
  h.files.get(paths.dock).cache.frontmatter.created=1750;
  const pending=[];
  feature.plugin={snapshots:{getSnapshot(){return new Promise((resolve,reject)=>pending.push({resolve,reject}));}}};
  await feature.placeNotes.ready();
  const source=h.files.get(paths.cairn),first=[],second=[],reads=h.reads;
  const watch=output=>h.api.watchReadingPlaces(feature,paths.cairn,places=>output.push(plain(places.map(place=>place.name))));
  const stopFirst=watch(first),stopSecond=watch(second);
  const editSource=()=>{for(const event of h.subscribers.filter(row=>row.active && row.name==='changed'))event.fn(source.file,source.text,source.cache);};
  await settle();assert.equal(pending.length,1);
  pending[0].reject(new Error('Snapshot temporarily unavailable'));await settle();
  assert.deepEqual(first,[['Bastion','Dock']]);assert.deepEqual(second,first);
  editSource();await settle();assert.equal(pending.length,2);
  pending[1].resolve({fallback:'1749-07-02'});await settle();
  assert.deepEqual(first.at(-1),['Bastion']);assert.deepEqual(second,first);
  editSource();await settle();assert.equal(pending.length,2);
  assert.equal(h.reads,reads);assert.equal(h.scans,1);
  stopFirst();stopSecond();
});

test('the global command reveals an offscreen saved place and keeps the camera when it is in view',async()=>{
  const h=fixture();h.active=h.paths.dock;h.inViewport=false;
  h.commands.get('place-poi-or-label').callback();await settle();
  assert.deepEqual(h.notices,[]);
  const [leaf]=h.leaves,[map]=h.renders;
  const view=leaf.view;
  assert.equal(selected(view),'Dock');
  assert.deepEqual(plain(map.cameraChanges),[[[649.25,100.25],-2]]);
  h.commands.get('place-poi-or-label').callback();await settle();
  assert.equal(map.cameraChanges.length,1);
  const go=button(view,'Go to position');assert.equal(go.hidden,false);
  go.click();assert.deepEqual(plain(map.cameraChanges.at(-1)),[[649.25,100.25],0]);
  map.pick(300,300);h.inViewport=false;
  h.commands.get('place-poi-or-label').callback();await settle();
  assert.deepEqual(plain(map.cameraChanges.at(-1)),[[649.25,100.25],0]);
  assert.equal(button(view,'Save').disabled,false);
  h.active=h.paths.bastion;h.inViewport=false;
  h.commands.get('place-poi-or-label').callback();await settle();
  assert.equal(selected(view),'Dock');
  assert.match(view.contentEl.querySelector('.map-placement-status').textContent,/Save or discard/);
  button(view,'Discard draft').click();h.commands.get('place-poi-or-label').callback();await settle();
  assert.equal(selected(view),'Bastion');assert.equal(go.hidden,false);
  assert.deepEqual(plain(map.cameraChanges.at(-1)),[[650,100],0]);
  assert.equal(h.renders.length,1);
  assert.equal(h.writes,0);
});

test('the global command mounts the map while an unrelated note is still loading into the place index',async()=>{
  const h=fixture();h.active=h.paths.arch;
  h.feature.placementState={folder:'Gazetteer/Greater Dunmar',type:'structure'};
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const vault=h.feature.app.vault;
  vault.cachedRead=async file=>{
    if(file.path!==h.paths.arch)await pending;
    return vault.read(file);
  };
  h.commands.get('place-poi-or-label').callback();await settle();
  assert.equal(h.renders.length,1);
  const view=h.leaves[0].view;
  assert.match(view.contentEl.querySelector('.map-placement-filters').textContent,/Loading places/);
  assert.equal(selected(view),'Arch');assert.equal(field(view,'Place type').value,'structure');
  h.renders[0].pick(150,250);
  assert.equal(button(view,'Save').disabled,false);
  release();await settle();
  assert.equal(h.renders.length,1);assert.equal(selected(view),'Arch');
  assert.equal(field(view,'Place').value,h.paths.arch);assert.equal(field(view,'Place type').value,'structure');
  assert.equal(button(view,'Save').disabled,false);
  assert.doesNotMatch(view.contentEl.querySelector('.map-placement-filters').textContent,/Loading places/);
});

test('an active nonsettlement gets an auto POI, Save & Next advances with the same map, and Back returns through the filters',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  assert.equal(selected(view),'Arch');assert.equal(field(view,'Map pin').value,'auto');
  assert.equal(view.contentEl.querySelector('.map-placement-symbol').alt,'Triangle');
  change(h,view,'Show','all');change(h,view,'Folder','Gazetteer/Greater Dunmar');change(h,view,'Location status','missing');
  assert.deepEqual(queue(view),['Arch','Bastion']);
  h.inViewport=false;
  map.pick(150.9,250.75);assert.equal(button(view,'Save & Next').disabled,false);
  const shortcut=new h.window.Event('keydown',{bubbles:true,cancelable:true});
  Object.assign(shortcut,{key:'Enter',metaKey:true});
  map.figure.querySelector('.map-canvas').dispatchEvent(shortcut);await settle();
  assert.equal(selected(view),'Bastion');assert.equal(h.writes,1);
  assert.deepEqual(h.entry(h.paths.arch),{map:'world',locator:{x:5150,y:7250},importance:'local',symbol:'auto',label:true});
  const text=h.files.get(h.paths.arch).text;
  assert.match(text,/mapLocation: \{x: 6, y: 10\}/);assert.match(text,/# .*12\.11\.C24/);
  assert.deepEqual(queue(view),['Bastion']);
  button(view,'Back').click();await settle();assert.equal(selected(view),'Arch');
  assert.equal(h.renders.length,1);assert.equal(h.scans,1);assert.equal(map.cameraChanges.length,0);
  assert.equal(map.updates.at(-1).find(row=>row.id===h.paths.arch).symbol,'triangle');
});

test('the native dropdown distinguishes duplicate names and Next advances after Save removes the current match',async()=>{
  const h=fixture();
  const duplicate='Gazetteer/Greater Sembara/Falls/Arch.md';
  h.addPlace(duplicate,'structure',markdown('structure'));
  const view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  assert.deepEqual(queue(view),[`Arch · ${h.paths.arch}`,`Arch · ${duplicate}`,'Falls']);
  map.pick(120,240);button(view,'Save').click();await settle();
  assert.deepEqual(queue(view),['Arch','Falls']);
  assert.equal(field(view,'Place').value,h.paths.arch);
  assert.match([...field(view,'Place').options].find(option=>option.selected).textContent,/Selected outside filters/);
  button(view,'Next').click();await settle();
  assert.equal(field(view,'Place').value,duplicate);
  assert.equal(h.scans,1);assert.equal(h.renders.length,1);
});

test('Next starts at the first match for an outside selection but stops at the end after saving the last match',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.falls}),[map]=h.renders;
  change(h,view,'Folder','Gazetteer/Greater Dunmar');
  assert.equal(selected(view),'Falls');assert.deepEqual(queue(view),['Arch']);
  button(view,'Next').click();await settle();assert.equal(selected(view),'Arch');
  change(h,view,'Folder','Gazetteer');await h.launch({path:h.paths.falls});
  assert.deepEqual(queue(view),['Arch','Falls']);
  map.pick(150,250);button(view,'Save').click();await settle();
  assert.deepEqual(queue(view),['Arch']);
  assert.equal(button(view,'Next').disabled,true);assert.equal(selected(view),'Falls');
  // Earlier matches are available after a deliberate filter change.
  change(h,view,'Show','all');change(h,view,'Name or alias','bastion','input');
  assert.equal(selected(view),'Falls');assert.deepEqual(queue(view),['Bastion']);
  button(view,'Next').click();await settle();assert.equal(selected(view),'Bastion');
});

test('deliberate draft changes require Save or Discard before any selection change',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  button(view,'Next').click();await settle();assert.equal(selected(view),'Falls');
  map.pick(150,250);
  for(const action of ['Next','Skip','Back'])assert.equal(button(view,action).disabled,true);
  assert.equal(field(view,'Place').disabled,true);
  map.options.openPlace(h.paths.dock);await settle();
  assert.equal(selected(view),'Falls');assert.match(view.contentEl.querySelector('.map-placement-status').textContent,/Save or discard/);
  await h.launch({selection:{source:mapSource,sourcePath:'Another map.md',blockSource:JSON.stringify({version:2,source:mapSource})}});
  assert.equal(h.renders.length,1);assert.equal(selected(view),'Falls');
  change(h,view,'Folder','Gazetteer/Greater Dunmar');
  assert.equal(selected(view),'Falls');assert.equal(button(view,'Save').disabled,false);
  assert.match(view.contentEl.querySelector('.map-placement-edit').textContent,/Pending geographic position · X 5150, Y 7250/);
  button(view,'Discard draft').click();
  assert.equal(button(view,'Save').disabled,true);assert.equal(field(view,'Place').disabled,false);
  button(view,'Back').click();await settle();assert.equal(selected(view),'Arch');assert.equal(h.writes,0);
});

test('implicit appearance defaults do not block navigation from a freshly selected v1 square',async()=>{
  const h=fixture();h.edit(h.paths.arch,text=>text.replace('"12.11.C24"','"179.128"'));
  const view=await h.launch({path:h.paths.arch});
  assert.equal(button(view,'Discard draft').hidden,true);assert.equal(button(view,'Next').disabled,false);
  button(view,'Next').click();await settle();assert.equal(selected(view),'Falls');assert.equal(h.writes,0);
});

test('older filter preferences become the v2 workflow unless they contained an active detailed choice',async()=>{
  const first=fixture();first.feature.placementState={missingLabel:false,hideLocated:false,location:'',mode:'poi'};
  const firstView=await first.launch();assert.equal(field(firstView,'Show').value,'v2-block');
  const second=fixture();second.feature.placementState={missingLabel:false,hideLocated:false,location:'exact',mode:'label'};
  const secondView=await second.launch();assert.equal(field(secondView,'Show').value,'all');
  assert.deepEqual(queue(secondView),['Dock']);assert.equal(field(secondView,'Edit target').value,'label');
  const third=fixture();third.feature.placementState={missingLabel:true,hideLocated:true,mode:'location'};
  const thirdView=await third.launch({path:third.paths.arch});
  assert.equal(field(thirdView,'Show').value,'v2-location-and-label');assert.equal(field(thirdView,'Map pin').value,'');
  assert.equal(field(thirdView,'Map name').value,'');assert.deepEqual(queue(thirdView),['Arch','Falls']);
});

test('switching the edit target preserves both draft coordinates until one explicit save',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.dock}),[map]=h.renders;
  map.pick(130,150);
  change(h,view,'Edit target','label');
  assert.match(view.contentEl.querySelector('.map-placement-edit').textContent,/Saved name position · X 5225, Y 7325/);
  assert.match(view.contentEl.querySelector('.map-placement-edit').textContent,/Pending geographic position · X 5130, Y 7150/);
  map.pick(150,250);change(h,view,'Edit target','position');
  assert.match(view.contentEl.querySelector('.map-placement-edit').textContent,/Pending name position · X 5150, Y 7250/);
  assert.equal(h.writes,0);assert.equal(map.cameraChanges.length,0);
  button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock),{map:'world',locator:{x:5130,y:7150},symbol:'gate',label:{at:{x:5150,y:7250}},importance:'world'});
});

test('clicking an existing feature selects its note and label-only editing preserves the icon and pin',async()=>{
  const h=fixture(),view=await h.launch(),[map]=h.renders;
  map.options.openPlace(h.paths.dock);await settle();assert.equal(selected(view),'Dock');
  change(h,view,'Edit target','label');change(h,view,'Position precision','fine');map.pick(220,160);
  button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock),{map:'world',locator:{x:5100.25,y:7150.75},symbol:'gate',label:{at:'180.131/02'},importance:'world'});
  change(h,view,'Edit target','position');change(h,view,'Position precision','exact');map.pick(230,170);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock),{map:'world',locator:{x:5230,y:7170},symbol:'gate',label:{at:'180.131/02'},importance:'world'});
  change(h,view,'Edit target','label');change(h,view,'Importance','regional');button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock),{map:'world',locator:{x:5230,y:7170},symbol:'gate',label:{at:'180.131/02'},importance:'regional'});
});

test('a separate name angle previews, discards and saves independently of its geographic point',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.dock}),[map]=h.renders;
  const original=h.entry(h.paths.dock);
  change(h,view,'Edit target','label');change(h,view,'Name angle','-25','input');
  assert.equal(view.contentEl.querySelector('output').textContent,'-25°');
  assert.deepEqual(h.entry(h.paths.dock),original);
  button(view,'Discard draft').click();assert.equal(field(view,'Name angle').value,'0');
  change(h,view,'Name angle','32','input');button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock),{...original,label:{...original.label,angle:32}});
  map.pick(220,160);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock).label,{at:{x:5220,y:7160},angle:32});
  change(h,view,'Name angle','0','input');button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.dock).label,{at:{x:5220,y:7160}});
  assert.deepEqual(h.entry(h.paths.dock).locator,original.locator);
});

test('a standalone label saves its chosen importance and can change tiers without moving',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  change(h,view,'Edit target','label');
  assert.equal(field(view,'Importance').closest('.map-placement-appearance').hidden,false);
  assert.match(view.contentEl.querySelector('.map-placement-status').textContent,/next map click sets the separate name position/);
  assert.equal(button(view,'Go to position').hidden,true);
  button(view,'Go to position').click();
  assert.equal(map.cameraChanges.length,0);
  change(h,view,'Importance','world');assert.equal(button(view,'Save').disabled,true);
  map.pick(150,250);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.arch),{map:'world',label:{at:{x:5150,y:7250}},importance:'world'});
  assert.deepEqual(map.updates.at(-1).find(place=>place.id===h.paths.arch),{
    id:h.paths.arch,name:'Arch',labelPoint:[5150,7250],labelAtPin:false,importance:'world',
  });
  change(h,view,'Importance','regional');assert.equal(button(view,'Save').disabled,false);
  button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.arch),{map:'world',label:{at:{x:5150,y:7250}},importance:'regional'});
});

test('adding a geographic position respects visibility omissions on all existing v2 records',async()=>{
  const h=fixture();
  const road='Gazetteer/Greater Dunmar/Road.md',otherMap='Gazetteer/Greater Dunmar/Ruins.md';
  h.addPlace(road,'road',markdown('road',mapRecord(2,
    '  - {map: world, endpoints: [{feature: East, locator: "179.128"}, {feature: West}]}')));
  h.addPlace(otherMap,'structure',markdown('structure',mapRecord(2,'  - {map: regional, locator: {x: 50, y: 60}}')));
  const view=await h.launch({path:h.paths.bastion}),[map]=h.renders;
  for(const [path,mapName] of [[h.paths.bastion,'separate'],[road,''],[otherMap,'']]){
    await h.launch({path});
    assert.equal(field(view,'Map pin').value,'');assert.equal(field(view,'Map name').value,mapName);
    map.pick(125,250);button(view,'Save').click();await settle();
    const entry=h.entry(path);
    if(path===road){
      assert.deepEqual(entry.endpoints,[{feature:'East',locator:'179.128'},{feature:'West',locator:{x:5125,y:7250}}]);
      assert.equal(entry.locator,undefined);
    }else assert.deepEqual(entry.locator,{x:5125,y:7250});
    assert.equal(entry.symbol,undefined);
    if(path===h.paths.bastion)assert.deepEqual(entry.label,{at:{x:5100,y:7150}});
    else assert.equal(entry.label,undefined);
  }
  assert.equal(h.entry(road).endpoints.length,2);assert.match(h.files.get(otherMap).text,/map: regional/);
});

test('route placement highlights both ends, selects by role and preserves label and feature text',async()=>{
  const h=fixture(),path='Gazetteer/River.md';
  h.addPlace(path,'waterway',markdown('waterway',mapRecord(2,
    '  - {map: world, label: {at: "002.002", angle: 10}, endpoints: [{role: outlet, feature: Lake, locator: {x: 5200, y: 7300}}, {role: source, locator: "179.128"}]}')));
  h.feature.placementState={target:'label'};
  const view=await h.launch({path,revealPosition:true}),[map]=h.renders;
  assert.deepEqual([...field(view,'Edit target').options].map(o=>o.textContent),['Source','Outlet · Lake','Separate name position']);
  assert.deepEqual(map.draftMarkers.map(([,name])=>name).sort(),['Outlet','Source']);
  assert.equal(field(view,'Edit target').value,'end1');
  const before=h.entry(path);
  change(h,view,'Edit target','end0');change(h,view,'Position precision','fine');map.pick(152,252);
  assert.match(view.contentEl.querySelector('.map-placement-endpoints').textContent,/Outlet · Lake.*Pending Square/);
  button(view,'Discard draft').click();assert.deepEqual(h.entry(path),before);
  change(h,view,'Position precision','exact');map.pick(160,220);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(path),{...before,endpoints:[{...before.endpoints[0],locator:{x:5160,y:7220}},before.endpoints[1]]});
  change(h,view,'Edit target','label');map.pick(120,225);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(path).label,{at:{x:5120,y:7225},angle:10});
  assert.equal(h.entry(path).locator,undefined);
});

test('the endpoint queue tracks partial saves across road, river and legacy records',async()=>{
  const h=fixture(),road='Gazetteer/A Road.md',river='Gazetteer/B River.md',legacy='Gazetteer/C Road.md';
  h.addPlace(road,'road',markdown('road'));
  h.addPlace(river,'waterway',markdown('waterway'));
  h.addPlace(legacy,'road',markdown('road',mapRecord(1,
    '  - {map: world, feature: Town, locator: "179.128"}\n  - {map: world, feature: Fort, locator: "12.11.C24"}')));
  const view=await h.launch({path:road}),[map]=h.renders;
  change(h,view,'Show','missing-endpoints');assert.deepEqual(queue(view),['A Road','B River','C Road']);
  map.pick(100,200);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(road).endpoints,[{locator:{x:5100,y:7200}},{}]);
  assert.deepEqual(queue(view),['A Road','B River','C Road']);
  change(h,view,'Edit target','end1');change(h,view,'Position precision','grid');map.pick(152,252);
  button(view,'Save & Next').click();await settle();
  assert.equal(selected(view),'B River');assert.deepEqual(queue(view),['B River','C Road']);
  assert.equal(typeof h.entry(road).endpoints[1].locator,'string');
  change(h,view,'Edit target','end1');map.pick(152,252);button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(river).endpoints,[{role:'source'},{role:'outlet',locator:h.entry(road).endpoints[1].locator}]);
  change(h,view,'Place',legacy);await settle();
  assert.equal(field(view,'Edit target').value,'end1');
  assert.match(view.contentEl.querySelector('.map-placement-endpoints').textContent,/End 1 · Town · Square 179\.128/);
  map.pick(200,300);button(view,'Save').click();await settle();
  assert.deepEqual(queue(view),['B River']);assert.ok(h.files.get(legacy).text.includes('12.11.C24'));
  change(h,view,'Show','all');change(h,view,'Place',h.paths.dock);await settle();
  assert.equal(field(view,'Edit target').value,'position');
});

test('square POIs default to a centered label and a location-only save stays invisible',async()=>{
  const h=fixture(),view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  change(h,view,'Position precision','grid');map.pick(152,252);
  assert.equal(field(view,'Map pin').disabled,true);
  assert.match(view.contentEl.querySelector('.map-placement-appearance').textContent,/center/);
  button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.arch),{map:'world',locator:'182.129',importance:'local',label:true});
  await h.launch({path:h.paths.falls});change(h,view,'Position precision','exact');change(h,view,'Map pin','');change(h,view,'Map name','');map.pick(175,390);
  button(view,'Save').click();await settle();
  assert.deepEqual(h.entry(h.paths.falls),{map:'world',locator:{x:5175,y:7390},importance:'local'});
  assert.equal(map.updates.at(-1).some(place=>place.id===h.paths.falls),false);
});

test('session skips, source, filters, mode, camera, and resume position follow their intended lifetimes',async()=>{
  const h=fixture(),selection={source:mapSource,sourcePath:'Map.md',blockSource:JSON.stringify({version:2,source:mapSource,crop:{x:5100,y:7100,width:100,height:100}})};
  h.inViewport=false;
  const first=await h.launch({selection,path:h.paths.arch}),[map]=h.renders;
  assert.deepEqual(map.config.crop,{x:0,y:0,width:1000,height:800});
  assert.deepEqual(plain(map.cameraChanges[0]),[[600,100],[700,200]]);
  change(h,first,'Show','all');change(h,first,'Folder','Gazetteer/Greater Dunmar');change(h,first,'Edit target','label');
  const filters=first.contentEl.querySelector('.map-placement-advanced');assert.equal(Boolean(filters.open),false);
  filters.open=true;filters.dispatchEvent(new h.window.Event('toggle'));
  map.pan([350,200],1);const reads=h.reads;
  map.pan([370,200],2);assert.equal(h.reads,reads);
  button(first,'Skip').click();await settle();assert.equal(selected(first),'Bastion');
  assert.deepEqual(queue(first),['Bastion','Cairn','Dock']);
  assert.equal(await h.launch(),first);assert.equal(h.renders.length,1);assert.equal(h.leaves.length,1);
  first.onClose();
  const second=await h.launch(),restored=h.renders.at(-1);
  assert.equal(selected(second),'Bastion');assert.equal(field(second,'Edit target').value,'label');
  assert.equal(field(second,'Folder').value,'Gazetteer/Greater Dunmar');
  assert.equal(field(second,'Show').value,'all');assert.equal(second.contentEl.querySelector('.map-placement-advanced').open,true);
  assert.deepEqual(queue(second),['Arch','Bastion','Cairn','Dock']);
  assert.deepEqual(plain(restored.cameraChanges[0]),[[370,200],2]);
  assert.equal(h.scans,1);assert.equal(h.writes,0);
});

test('open editors preserve unsaved prose and closed notes reject a concurrent map record change',async()=>{
  const h=fixture();let text=h.files.get(h.paths.arch).text;let transactions=0;
  const editor={getValue:()=>text,offsetToPos:offset=>offset,transaction({changes:[change]}){
    transactions++;text=text.slice(0,change.from)+change.text+text.slice(change.to);
  }};
  h.editor={view:{file:{path:h.paths.arch},editor,getMode:()=> 'source'}};
  const view=await h.launch({path:h.paths.arch}),[map]=h.renders;
  text+='Unsaved prose.\n';map.pick(300,300);button(view,'Save').click();await settle();
  assert.equal(transactions,1);assert.equal(h.writes,0);assert.match(text,/Unsaved prose\./);
  assert.deepEqual(captureMapRecord(text).location.locator,{x:5300,y:7300});
  h.editor=null;await h.launch({path:h.paths.dock});map.pick(301,300);
  h.edit(h.paths.dock,text=>patchWorldLocation(text,captureMapRecord(text),{importance:'regional'}).text);
  button(view,'Save').click();await settle();
  assert.match(view.contentEl.querySelector('.map-placement-status').textContent,/changed/);
  assert.equal(button(view,'Reload place note').hidden,false);assert.equal(h.writes,0);
  assert.equal(button(view,'Reload place note').disabled,true);
  button(view,'Discard draft').click();assert.equal(button(view,'Reload place note').disabled,false);
  assert.equal(h.entry(h.paths.dock).importance,'regional');
});

test('marker and path importance retains the established visibility thresholds, and all symbols have artwork',()=>{
  assert.equal(importanceVisible('world',.001),true);
  for(const [index,tier] of MAP_IMPORTANCE.slice(1).entries()){
    const scale=18/[120,40,40/7**.25,40/Math.sqrt(7),40/7][index];
    assert.equal(importanceVisible(tier.value,scale-.0001),false);
    assert.equal(importanceVisible(tier.value,scale),true);
    assert.equal(importanceVisible(tier.value,64),true);
  }
  assert.deepEqual(MAP_SYMBOLS.map(symbol=>symbol.value).sort(),Object.keys(symbols).sort());
});
