import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {setTimeout as delay} from 'node:timers/promises';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {buildObsidian} from '../scripts/build-obsidian.mjs';
import {installObsidian} from '../scripts/install-obsidian.mjs';
import {ROOT} from '../src/config.mjs';
import {codeMirrorHost} from './helpers/codemirror-host.mjs';

const require=createRequire(import.meta.url);
await fs.mkdir(path.join(ROOT,'.cache'),{recursive:true});
const compiled=await build({absWorkingDir:ROOT,stdin:{contents:"export {default} from './obsidian/taelgarverse/main.mjs'; export {loadObsidianBaseline} from './obsidian/taelgarverse/maps/manifest.mjs';",resolveDir:ROOT},write:false,bundle:true,
  plugins:[{name:'shared-tools-host',setup(builder){builder.onLoad({filter:/[\\/]browser[\\/]map-tools\.mjs$/},()=>({contents:`export function addMapTools(L,map,canvas,figure,config,bounds,options){globalThis.__mapTools.push(options);return ()=>{globalThis.__mapToolsDisposed++;};}`,loader:'js'}));}}],
  platform:'node',format:'cjs',external:['obsidian','leaflet','@codemirror/view','@codemirror/state','@codemirror/language'],logLevel:'silent'});

function host(){
  let maps=0,removed=0,disconnected=0;
  const notices=[],persistentNotices=new Set(),pickers=[],vaultEvents=new Map();
  class FuzzySuggestModal {
    setPlaceholder(value){this.placeholder=value;}
    open(){pickers.push(this);}
    close(){this.onClose();}
    onClose(){}
  }
  class Notice {
    constructor(message,timeout){notices.push(message);if(timeout===0)persistentNotices.add(this);}
    hide(){persistentNotices.delete(this);}
  }
  class Element {
    constructor(doc){this.ownerDocument=doc;this.children=[];this.dataset={};this.style={setProperty(){},removeProperty(){}};this.classList={add(){},toggle(){},contains(){return false;}};this.listeners={};this.clientWidth=400;this.clientHeight=300;}
    append(...items){this.children.push(...items);}
    prepend(...items){this.children.unshift(...items);}
    replaceChildren(...items){this.children=items;}
    setAttribute(){}
    addEventListener(key,fn){this.listeners[key]=fn;}
    removeEventListener(key){delete this.listeners[key];}
    remove(){this.removed=true;}
    focus(){}
    querySelector(selector){return this.children.flatMap(item=>[item,...(item.children || [])]).find(item=>
      selector==='figcaption'?item.tag==='figcaption':selector==='a'?item.tag==='a':selector==='.map-canvas'?item.className==='map-canvas':item.className==='map-status');}
  }
  const doc={createTextNode(text){return {textContent:text};},createElement(tag){const element=new Element(doc);element.tag=tag;return element;}};
  class TFile {constructor(filePath){this.path=filePath;this.extension=filePath.split('.').at(-1);this.stat={mtime:1,size:4};}}
  class Component {
    constructor(){this.children=[];this.cleanups=[];}
    addChild(child){this.children.push(child);child.onload?.();return child;}
    register(callback){this.cleanups.push(callback);}
    registerEvent(remove){if(typeof remove==='function')this.register(remove);}
    unload(){this.onunload?.();for(const child of [...this.children])child.unload();for(const cleanup of this.cleanups)cleanup();}
  }
  class Plugin extends Component {
    async loadData(){return this.savedData || {};}
    async saveData(data){this.savedData=data;}
    addSettingTab(){}
    registerView(type){(this.viewTypes??=[]).push(type);}
    addRibbonIcon(){}
    addCommand(command){(this.commands??=[]).push(command);}
    registerEditorExtension(){}
    registerMarkdownPostProcessor(){}
    registerMarkdownCodeBlockProcessor(language,processor){(this.processors ??= new Map()).set(language,processor);if(language==='taelgar-map'){this.language=language;this.processor=processor;}}
  }
  class MarkdownRenderChild {constructor(container){this.containerEl=container;}load(){return this.onload();}unload(){this.onunload();}}
  const handler=()=>({enabled:()=>true,disable(){},enable(){}});
  const layer=()=>({addTo(){return this;},remove(){}});
  const L={CRS:{Simple:{}},latLngBounds(points){return {pad(){return this;},getEast:()=>points[1][1],getWest:()=>points[0][1],getNorth:()=>points[1][0],getSouth:()=>points[0][0],getCenter:()=>({lat:50,lng:50})};},
    map(){maps++;return {invalidateSize(){},setMinZoom(){},setZoom(){},setView(){},fitBounds(){},on(){},off(){},remove(){removed++;},
      getPane(){},createPane:()=>doc.createElement('div'),getZoom:()=>0,getZoomScale:()=>1,
      doubleClickZoom:handler(),dragging:handler(),touchZoom:handler(),boxZoom:handler()};},
    imageOverlay(){
      const once=new Map(),image=doc.createElement('img');
      return {...layer(),on(){return this;},once(event,callback){once.set(event,callback);return this;},
        setOpacity(){return this;},addTo(){queueMicrotask(()=>once.get('load')?.());return this;},getElement:()=>image};
    },
    layerGroup:layer,canvas:layer,polyline:()=>({...layer(),setLatLngs(){},bringToFront(){}}),
    DomEvent:{disableClickPropagation(){}}};
  const cm=codeMirrorHost();
  const module={exports:{}},context={__mapTools:[],__mapToolsDisposed:0,module,exports:module.exports,activeDocument:doc,Buffer,URL,TextDecoder,TextEncoder,structuredClone,crypto:globalThis.crypto,console,setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},
    ResizeObserver:class{observe(){}disconnect(){disconnected++;}},
    require:name=>name==='obsidian'?{Plugin,Component,ItemView:class{},PluginSettingTab:class{},Setting:class{},Notice,MarkdownRenderChild,TFile,FuzzySuggestModal}:name==='leaflet'?L:
      name==='@codemirror/view'?cm.view:name==='@codemirror/state'?cm.state:name==='@codemirror/language'?{}:require(name)};
  vm.runInNewContext(compiled.outputFiles[0].text,context);
  const manifest=new TFile('assets/maps/core.map.json'),image=new TFile('assets/maps/core.png');
  const png=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,200,0,0,0,100,8,2,0,0,0,0,0,0,0]);
  let beginRead,completeRead;
  const app={workspace:{on(){return {};},onLayoutReady(fn){fn();},iterateAllLeaves(){}},
    metadataCache:{getFirstLinkpathDest:(target,source)=>{
      assert.equal(target,manifest.path);assert.equal(source,'Places/Map.md');return manifest;
    }},
    vault:{
      on(event,callback){
        if(!vaultEvents.has(event))vaultEvents.set(event,new Set());
        const callbacks=vaultEvents.get(event);
        callbacks.add(callback);
        return ()=>callbacks.delete(callback);
      },
      getAbstractFileByPath:target=>target===image.path?image:target===manifest.path?manifest:null,
      read:async()=>JSON.stringify({version:2,image:'core.png',sourceOffset:[0,0]}),
      readBinary:async()=>{
        if(!beginRead)return png.buffer;
        return new Promise(resolve=>{completeRead=resolve;beginRead();});
      },
      getResourcePath:file=>'app://local/'+file.path,
    }};
  return {...module.exports,TFile,doc,app,notices,persistentNotices,pickers,manifest,image,vaultEvents,
    fireVault(event,file,oldPath){for(const callback of vaultEvents.get(event)??[])callback(file,oldPath);},get toolMounts(){return context.__mapTools;},get toolsDisposed(){return context.__mapToolsDisposed;},
    defer(){return new Promise(resolve=>{beginRead=resolve;});},release(){completeRead(png.buffer);},get counts(){return {maps,removed,disconnected};}};
}
const source='version: 2\nsource: assets/maps/core.map.json\n';

test('Obsidian v2 loader resolves the manifest image exactly and decodes PNG dimensions and translates Photoshop coordinates',async t=>{
  const h=host(),sharp=(await import('sharp')).default,bytes=await sharp({create:{width:600,height:400,channels:3,background:'white'}}).png().toBuffer();
  const manifest={version:2,image:'core.png',sourceOffset:[1000,2000]};
  const manifestFile=new h.TFile('assets/maps/core.map.json'),image=new h.TFile('assets/maps/core.png');
  h.app.metadataCache.getFirstLinkpathDest=()=>assert.fail('A qualified manifest must use its exact path');
  h.app.vault.getAbstractFileByPath=id=>id===image.path?image:id===manifestFile.path?manifestFile:null;
  h.app.vault.read=async()=>JSON.stringify(manifest);h.app.vault.readBinary=async()=>bytes;
  const block='version: 2\nsource: "[[assets/maps/core.map.json]]"\ncrop: {x: 1100, y: 2100, width: 200, height: 200}\n';
  const {config}=await h.loadObsidianBaseline(h.app,block,'Places/Map.md');assert.equal(config.version,2);assert.equal(config.crop.x,100);assert.equal(config.measurement.xScale,.6);
  const relativeBlock=block.replace('[[assets/maps/core.map.json]]','[[../assets/maps/core.map.json|World]]');
  assert.equal((await h.loadObsidianBaseline(h.app,relativeBlock,'Places/Map.md')).manifestPath,manifestFile.path);
  for(const bad of ['[[assets/maps/core.map.json','assets/maps/core.map.json|wrong','[[assets/maps/core.map.json]]extra'])
    await assert.rejects(h.loadObsidianBaseline(h.app,block.replace('[[assets/maps/core.map.json]]',bad),'Places/Map.md'),/local vault path/);
  await assert.rejects(h.loadObsidianBaseline(h.app,block.replace('assets/maps','wrong/folder'),'Places/Map.md'),/Map manifest is missing/);
  assert.deepEqual(JSON.parse(JSON.stringify(config.sourceOffset)),[1000,2000]);
  await assert.rejects(h.loadObsidianBaseline(h.app,block+'coordinateFrame: old-frame\n','Places/Map.md'),/Old coordinateFrame/);
  manifest.sourceOffset=[-1,0];await assert.rejects(h.loadObsidianBaseline(h.app,block,'Places/Map.md'),/sourceOffset/);manifest.sourceOffset=[1000,2000];
  h.app.vault.readBinary=async()=>Buffer.from('changed');await assert.rejects(h.loadObsidianBaseline(h.app,block,'Places/Map.md'),/PNG/);
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','map-header-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const pngPath=path.join(directory,'core.png');
  h.app.vault.adapter={getFullPath:file=>{assert.equal(file,image.path);return pngPath;}};
  h.app.vault.readBinary=()=>assert.fail('The desktop PNG header path must not allocate the entire basemap');
  await fs.writeFile(pngPath,bytes);
  const {config:desktop}=await h.loadObsidianBaseline(h.app,block,'Places/Map.md');
  assert.deepEqual(JSON.parse(JSON.stringify(desktop.bounds)),[[0,0],[400,600]]);
  await fs.writeFile(pngPath,bytes.subarray(0,23));
  await assert.rejects(h.loadObsidianBaseline(h.app,block,'Places/Map.md'),/PNG/);
});

test('Taelgarverse keeps Images opt-in within the existing plugin and preserves existing settings',async()=>{
  for(const enabled of [undefined,true]){
    const h=host(),plugin=new h.default();plugin.app=h.app;plugin.savedData={legacyLeafletBlocks:true,sessionReviewEnabled:true,photoshopExporter:'D:/old-checkout/export_core.py',...(enabled===undefined?{}:{imageViewer:enabled})};
    await plugin.onload();assert.equal(plugin.settings.imageViewer,enabled===true);
    assert.ok(!plugin.commands.some(c=>c.id==='materialize-dataview'));
    assert.ok(plugin.commands.some(c=>c.id==='create-map-from-image' && typeof c.callback==='function'));
    assert.ok(plugin.commands.some(c=>c.id==='create-map-from-photoshop' && typeof c.callback==='function'));
    assert.ok(plugin.commands.some(c=>c.id==='place-poi-or-label' && c.name==='Place POI or label' && typeof c.callback==='function'));
    assert.ok(!plugin.commands.some(c=>c.id==='edit-current-map'));
    assert.ok(plugin.viewTypes.includes('taelgar-map-block-editor'));
    assert.ok(!plugin.viewTypes.includes('taelgar-map-editor'));
    assert.equal(plugin.images.enabled,enabled===true);assert.equal(Object.hasOwn(plugin.settings,'legacyLeafletBlocks'),false);
    assert.equal(plugin.settings.calendarEnabled,false);assert.equal(plugin.calendar.enabled,false);
    assert.equal(plugin.settings.sessionReviewEnabled,true);assert.equal(Object.hasOwn(plugin.settings,'photoshopExporter'),false);
    assert.deepEqual([...plugin.processors.keys()],['taelgar-map','taelgar-index','taelgar-date-review','taelgar-events','taelgar-interactions','taelgar-relationship','taelgar-roster','taelgar-session']);plugin.unload();
  }
});

test('Add map to current note reuses a chosen manifest and preserves the destination on cancellation or conflict',async()=>{
  const h=host(),{app}=h,plugin=new h.default();plugin.app=app;
  const note=new h.TFile('Gazetteer/Example.md'),world=new h.TFile('assets/maps/current-world-map.map.json');
  const other=new h.TFile('assets/maps/alternate.map.json'),image=new h.TFile('assets/maps/core.png');
  const files=new Map([other,note,image,world].map(file=>[file.path,file]));
  const original='# Example\n\nSome text.\n';
  let noteText=original,active=null,manifestText=JSON.stringify({version:2,image:'core.png',sourceOffset:[0,0]});
  app.vault.getFiles=()=>[...files.values()];
  app.vault.getAbstractFileByPath=id=>files.get(id);
  app.vault.read=async file=>file===note?noteText:manifestText;
  app.vault.process=async(file,transform)=>{assert.equal(file,note);noteText=transform(noteText);};
  app.workspace.getActiveFile=()=>active;
  await plugin.onload();
  const command=plugin.commands.find(command=>command.id==='add-map-to-current-note');
  const maps=plugin.children.find(child=>child.maps),opened=[];
  maps.editBlock=async(path,selection)=>opened.push({path,...selection});
  assert.equal(command.checkCallback(true),false);
  active=note;
  app.workspace.activeLeaf={view:{getViewType:()=>'markdown',file:note}};
  async function choose(){
    assert.equal(command.checkCallback(false),true);
    await new Promise(resolve=>setImmediate(resolve));
    const picker=h.pickers.at(-1);
    assert.match(picker.placeholder,/Gazetteer\/Example\.md/);
    return picker;
  }
  const first=await choose();
  assert.deepEqual([...first.getItems()],[world,other]);
  assert.match(first.getItemText(world),/Current world map/);
  first.close();
  assert.equal(noteText,original);
  plugin.settings.worldMapManifest=other.path;
  const second=await choose();
  assert.deepEqual([...second.getItems()],[other,world]);
  await second.onChooseItem(other);second.close();
  assert.equal(opened.length,1,h.notices.at(-1));
  assert.equal(opened[0].path,note.path);
  assert.match(opened[0].id,/^map-/);
  assert.ok(noteText.includes(opened[0].source));
  assert.ok(noteText.startsWith(original));
  assert.match(noteText,/source: "assets\/maps\/alternate\.map\.json"/);
  const third=await choose();
  noteText+='Concurrent edit.\n';
  const edited=noteText;
  await third.onChooseItem(world);third.close();
  assert.match(h.notices.at(-1),/destination note changed/i);
  assert.equal(noteText,edited);
  manifestText='{}';
  const fourth=await choose();
  await fourth.onChooseItem(world);fourth.close();
  assert.equal(noteText,edited);
  manifestText=JSON.stringify({version:2,image:'core.png',sourceOffset:[0,0]});
  const fifth=await choose();
  files.set(world.path,new h.TFile(world.path));
  await fifth.onChooseItem(world);fifth.close();
  assert.match(h.notices.at(-1),/manifest is missing or was replaced/i);
  assert.equal(noteText,edited);
  assert.equal(files.size,4);
  assert.equal(opened.length,1);
  plugin.settings.worldMapManifest='missing.map.json';
  const fallback=await choose();
  assert.match(fallback.placeholder,/current world map unavailable/);
  assert.equal(fallback.getItems()[0],other);
  fallback.close();
  plugin.unload();
});

test('Photoshop POI export downloads a complete fresh snapshot from a disposable vault',async t=>{
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','obsidian-world-pois-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  await fs.mkdir(path.join(directory,'Places'));
  await fs.mkdir(path.join(directory,'assets/maps'),{recursive:true});
  await fs.mkdir(path.join(directory,'_tools/Config'),{recursive:true});
  const defaultsPath='_tools/Config/map-style.yaml';
  const rules=`version: 1
symbols:
  default: {world: square, continent: square, regional: square, realm: triangle, local: dot, detail: diagonal-square}
  byType:
    settlement: {continent: crossed-square, regional: open-square}
`;
  const note=(fields,{map='world',tags='[place]',type='settlement',version=2}={})=>`---
tags: ${tags}
typeOf: ${type}
created: 9999
---
%%^Metadata:map:v${version}%%
locations:
  - map: ${map}
${fields.map(field=>'    '+field).join('\n')}
%%^End%%
`;
  const write=(file,source)=>fs.writeFile(path.join(directory,file),source);
  const point='locator: {x: 7123, y: 10321}';
  const world=['locator: {x: 0, y: 14399.75}','importance: world','symbol: open-square','label: {at: {x: 999, y: 333}}'];
  const worldNote=fields=>'\uFEFF'+note(fields).replace('\n---\n%%^Metadata','\n...\n%%^<!-- Author note -->Metadata').replaceAll('\n','\r\n');
  await Promise.all([
    write(defaultsPath,rules),
    write('Places/a World.md',worldNote(world)),
    write('Places/b Continent.md',note([point,'importance: continent','symbol: auto'])),
    write('Places/c Regional.md',note([point,'importance: regional','symbol: gate'])),
    write('Places/d Realm.md',note([point,'importance: realm','symbol: auto'])),
    write('Places/e Local.md',note([point,'symbol: auto'])),
    write('Places/f Détail.md',note([point,'importance: detail','symbol: auto'],{type:'ruin'})),
    write('Places/Approximate.md',note(['locator: "192.144"','label: true'])),
    write('Places/Hidden.md',note([point])),
    write('Places/Label only.md',note(['label: {at: {x: 5900, y: 2000}}'])),
    write('Places/Label at exact locator.md',note([point,'label: true'])),
    write('Places/Other map.md',note([point,'symbol: triangle'],{map:'region'})),
    write('Places/Untagged.md',note([point,'symbol: square'],{tags:'[person]'})),
    write('Places/Legacy.md',note([point,'symbol: square'],{version:1})),
    write('Places/Malformed legacy.md',note(['locator: {broken'],{version:1})),
    write('Places/Example.md',`---\ntags: [place]\n---\n\`\`\`markdown\n${note([point,'symbol: square'])}\`\`\`\n`),
  ]);

  const h=host(),plugin=new h.default();plugin.app=h.app;
  const blobs=new Map();
  const downloads=[];
  h.doc.defaultView={Blob,URL:{
    createObjectURL(blob){const url=`blob:${blobs.size}`;blobs.set(url,blob);return url;},
    revokeObjectURL(url){blobs.delete(url);},
  },setTimeout:fn=>fn()};
  h.doc.body={append(link){link.click=()=>downloads.push({filename:link.download,blob:blobs.get(link.href)});}};
  // Refresh the file listing the same way Obsidian does after saved changes.
  let filePaths=[];
  const refreshFiles=async()=>{
    filePaths=(await fs.readdir(path.join(directory,'Places'))).map(file=>`Places/${file}`).reverse();
  };
  await refreshFiles();
  h.app.vault.getMarkdownFiles=()=>filePaths.map(file=>new h.TFile(file));
  let haveDefaults=true;
  h.app.vault.getAbstractFileByPath=file=>file===defaultsPath && haveDefaults?new h.TFile(file):null;
  h.app.vault.read=file=>{
    assert.equal(h.persistentNotices.size,1,'a notice remains visible while the vault is scanned');
    return fs.readFile(path.join(directory,file.path),'utf8');
  };
  h.app.metadataCache.getFileCache=()=>assert.fail('Export must read saved metadata');
  await plugin.onload();t.after(()=>plugin.unload());
  const command=plugin.commands.find(item=>item.id==='export-world-pois-for-photoshop');
  assert.equal(command.name,'Export world POIs for Photoshop');
  const runExport=async()=>{
    const previous=downloads.length;
    await command.callback();
    assert.equal(h.persistentNotices.size,0,'the scan notice is dismissed');
    assert.equal(downloads.length,previous+1,h.notices.at(-1));
    const {filename,blob}=downloads.at(-1);
    assert.equal(filename,'taelgar-world-pois.json');
    assert.equal(blob.type,'application/json');
    return JSON.parse(await blob.text());
  };
  const first=await runExport();
  assert.deepEqual(first,{
    version:1,map:'world',coordinateSpace:'photoshop-canvas-pixels',canvas:{width:14400,height:14400},
    pins:[
      {id:'Places/a World.md',x:0,y:14399.75,symbol:'open-square',importance:'world'},
      {id:'Places/b Continent.md',x:7123,y:10321,symbol:'crossed-square',importance:'continent'},
      {id:'Places/c Regional.md',x:7123,y:10321,symbol:'gate',importance:'regional'},
      {id:'Places/d Realm.md',x:7123,y:10321,symbol:'triangle',importance:'realm'},
      {id:'Places/e Local.md',x:7123,y:10321,symbol:'dot',importance:'local'},
      {id:'Places/f Détail.md',x:7123,y:10321,symbol:'diagonal-square',importance:'detail'},
    ],
  });
  assert.match(h.notices.at(-1),/Exported 6 world pins/);
  assert.deepEqual(await runExport(),first);

  await Promise.all([
    write('Places/a World.md',worldNote(world.toSpliced(0,1,'locator: {x: 7732.5, y: 27}'))),
    fs.unlink(path.join(directory,'Places/b Continent.md')),
    write('Places/d Realm.md',note([point,'importance: realm'])),
    write(defaultsPath,rules.replace('local: dot','local: gate')),
  ]);
  await refreshFiles();
  const second=await runExport();
  assert.deepEqual(second.pins,[
    {...first.pins[0],x:7732.5,y:27},first.pins[2],{...first.pins[4],symbol:'gate'},first.pins[5],
  ]);

  haveDefaults=false;
  const builtin=await runExport();
  assert.equal(builtin.pins.find(pin=>pin.id==='Places/e Local.md').symbol,'dot');
  haveDefaults=true;
  await write(defaultsPath,'version: 1\npins: {maxHeightPx: wrong}');
  await command.callback();
  assert.match(h.notices.at(-1),/map-style\.yaml.*maxHeightPx/i);
  await write('Places/a World.md',note(['locator: {x: 14400, y: 1}','symbol: dot']));
  await command.callback();
  assert.match(h.notices.at(-1),/a World\.md.*finite on-map/i);
  await write('Places/a World.md',note(world).replace('created: 9999\n---','created: 9999'));
  await command.callback();
  assert.match(h.notices.at(-1),/a World\.md.*frontmatter/i);
  await fs.unlink(path.join(directory,'Places/a World.md'));
  await command.callback();
  assert.match(h.notices.at(-1),/a World\.md.*ENOENT/i);
  assert.equal(h.persistentNotices.size,0,'failures also dismiss the scan notice');
  assert.equal(downloads.length,4);

  filePaths=['Places/c Regional.md'];
  assert.deepEqual((await runExport()).pins,[first.pins[2]],'explicit pins do not need defaults');
  filePaths=[];
  assert.deepEqual((await runExport()).pins,[],'an empty snapshot clears prior marks');
});

test('Obsidian renders version 2 maps and offers editing only for blocks with IDs',async()=>{
  const h=host(),plugin=new h.default();plugin.app=h.app;await plugin.onload();assert.equal(plugin.language,'taelgar-map');
  async function render(body){
    let child;
    const element=h.doc.createElement('div');
    plugin.processor(body,element,{sourcePath:'Places/Map.md',addChild(value){child=value;}});
    await child.load();
    return element;
  }
  const identified=await render(source+'id: existing-map\n');
  const anonymous=await render(source);
  const legacy=await render('image: "[[local map.png]]"\nbounds: [[0,0],[100,200]]\n');
  assert.match(legacy.children[0].textContent,/Map unavailable: Expected a version 2 map block/);
  assert.equal(h.counts.maps,2);
  assert.equal(h.toolMounts.length,2);
  assert.equal(h.toolMounts[0].scope,undefined,'notes use private temporary tools');
  const captionButtons=element=>element.children[0].children[1].children.filter(item=>item.tag==='button');
  assert.deepEqual(captionButtons(identified).map(button=>button.textContent),['Edit this map','Place POI or label']);
  assert.deepEqual(captionButtons(anonymous).map(button=>button.textContent),['Place POI or label']);
  const maps=plugin.children.find(child=>child.maps);
  plugin.unload();assert.equal(h.toolsDisposed,2);
  assert.deepEqual(h.counts,{maps:2,removed:2,disconnected:2});
  assert.equal(maps.maps.size,0);
});

test('reopening an authoring map gets a fresh resource URL even with no reading embeds',async t=>{
  const h=host(),plugin=new h.default();plugin.app=h.app;await plugin.onload();t.after(()=>plugin.unload());
  const load=async()=>(await h.loadObsidianBaseline(h.app,source,'Places/Map.md')).config.image;
  const initial=await load();
  assert.equal(await load(),initial,'unchanged host loads share a cached decode key');
  h.fireVault('modify',h.image);
  const changed=await load();
  assert.notEqual(changed,initial,'an observed replacement revises the URL even when file stats match');
  assert.equal(await load(),changed);
  h.image.stat.mtime++;
  assert.notEqual(await load(),changed,'file stats also distinguish unobserved revisions');
  assert.equal(h.counts.maps,0);
});

test('open reading maps refresh only their source assets and preserve same-frame views',async t=>{
  const h=host(),plugin=new h.default();plugin.app=h.app;await plugin.onload();t.after(()=>plugin.unload());
  const manifest={version:2,image:'core.png',sourceOffset:[0,0]};
  let manifestAvailable=true,newImage;
  let reads=0;
  const read=h.app.vault.read;
  const lookup=h.app.vault.getAbstractFileByPath;
  h.app.vault.read=async file=>{if(file!==h.manifest)return read(file);reads++;return JSON.stringify(manifest);};
  h.app.vault.getAbstractFileByPath=path=>path===h.manifest.path&&!manifestAvailable?null:path===newImage?.path?newImage:lookup(path);
  async function render(body=source){
    const element=h.doc.createElement('div');
    let child;plugin.processor(body,element,{sourcePath:'Places/Map.md',addChild(value){child=value;}});
    await child.onload();
    return {element,child};
  }
  const views=[await render(),await render(source+'id: second-map\n')];
  const initialFigures=views.map(view=>view.element.children[0]);
  const refreshed=()=>views.map(view=>new URL(JSON.parse(view.element.children[0].dataset.map).image));
  const captionStatus=view=>view.element.children[0].querySelector('.map-status').textContent;
  async function waitFor(predicate){
    for(let attempt=0;attempt<40;attempt++){
      if(predicate())return;
      await delay(20);
    }
    assert.fail('Reading map did not settle after asset change');
  }

  h.fireVault('modify',new h.TFile('Places/Unrelated.md'));
  await delay(160);
  assert.equal(reads,2);
  const initialUrls=refreshed().map(url=>url.href);
  h.fireVault('delete',h.image);
  h.fireVault('create',h.image);
  await waitFor(()=>refreshed().every((url,index)=>url.href!==initialUrls[index]));
  assert.equal(reads,4,'each view processes one settled replacement');
  assert.equal(refreshed()[0].href,refreshed()[1].href,'open views share one versioned resource');
  for(const [index,view] of views.entries()){
    assert.equal(view.element.children[0],initialFigures[index]);
    assert.equal(view.element.children[0].querySelector('figcaption').querySelector('a').href,refreshed()[index].href);
  }
  assert.deepEqual(h.counts,{maps:2,removed:0,disconnected:0});
  assert.equal(h.toolsDisposed,0);

  manifest.image='new.png';
  h.fireVault('modify',h.manifest);
  await waitFor(()=>views.every(view=>captionStatus(view)?.includes('Core image is missing')));
  assert.deepEqual(views.map(view=>view.element.children[0]),initialFigures);
  newImage=new h.TFile('assets/maps/new.png');
  h.fireVault('create',newImage);
  await waitFor(()=>refreshed().every(url=>url.pathname.endsWith('/new.png')));
  assert.deepEqual(views.map(view=>captionStatus(view)),['','']);
  assert.deepEqual(views.map(view=>view.element.children[0]),initialFigures);
  assert.equal(h.toolsDisposed,0);

  manifest.sourceOffset=[10,0];
  h.fireVault('modify',h.manifest);
  await waitFor(()=>h.counts.maps===4);
  assert.deepEqual(h.counts,{maps:4,removed:2,disconnected:2},'a changed registration creates new map views');

  manifestAvailable=false;
  const missing=await render();
  assert.match(missing.element.children[0].textContent,/Map manifest is missing/);
  manifestAvailable=true;
  h.fireVault('create',h.manifest);
  await waitFor(()=>missing.element.children[0].dataset.mapReady==='true');
  assert.equal(h.counts.maps,5);
  for(const {child} of [...views,missing])child.onunload();
  const readCount=reads;
  h.fireVault('modify',newImage);
  await delay(160);
  assert.equal(reads,readCount,'closed views are removed from the asset watcher');
});

test('an Obsidian note closed while its image loads never mounts a stale map',async()=>{
  const h=host(),plugin=new h.default();plugin.app=h.app;await plugin.onload();
  const reading=h.defer();
  let child;plugin.processor(source,h.doc.createElement('div'),{sourcePath:'Places/Map.md',addChild(value){child=value;}});
  const pending=child.onload();
  await reading;
  child.onunload();h.release();await pending;assert.equal(h.counts.maps,0);
});

test('Obsidian release bundle is self-contained except for the host API and has inline Leaflet icons',async()=>{
  const output=await buildObsidian(),main=await fs.readFile(path.join(output,'main.js'),'utf8');
  assert.doesNotThrow(()=>new vm.Script(main));assert.match(main,/require\("obsidian"\)/);assert.match(main,/Trace path/);assert.match(main,/def download_link/);assert.match(main,/def pixel_bounds/);assert.match(main,/psd-tools==1\.26\.0/);
  const styles=await fs.readFile(path.join(output,'styles.css'),'utf8');assert.doesNotMatch(styles,/url\(images\//);assert.match(styles,/data:image\/png;base64/);
  const manifest=JSON.parse(await fs.readFile(path.join(output,'manifest.json'),'utf8'));
  assert.equal(manifest.id,'taelgarverse');
  const provenance=JSON.parse(await fs.readFile(path.join(output,'release.json'),'utf8'));
  assert.equal(provenance.version,manifest.version);assert.equal(typeof provenance.sourceDirty,'boolean');
});

test('installer operates only on its plugin in a disposable fixture and preserves notes and other enabled plugins',async t=>{
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','obsidian-install-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  await fs.mkdir(path.join(directory,'.obsidian'));await fs.writeFile(path.join(directory,'Note.md'),'Original note');
  const list=path.join(directory,'.obsidian/community-plugins.json');await fs.writeFile(list,JSON.stringify(['dataview','customjs']));
  const installed=await installObsidian(directory,{enable:true});assert.equal(path.dirname(installed),path.join(directory,'.obsidian/plugins'));
  assert.deepEqual(JSON.parse(await fs.readFile(list,'utf8')),['dataview','customjs','taelgarverse']);
  assert.equal(await fs.readFile(path.join(directory,'Note.md'),'utf8'),'Original note');
  for(const file of ['main.js','styles.css','manifest.json'])assert.ok((await fs.stat(path.join(installed,file))).size>0);
});

test('local upgrade retires Map Tools, coexists with Leaflet, and preserves plugin settings and old files',async t=>{
  await fs.mkdir(path.join(ROOT,'.cache'),{recursive:true});
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','obsidian-migration-test-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const config=path.join(directory,'.obsidian'),target=path.join(config,'plugins/taelgarverse');
  await fs.mkdir(target,{recursive:true});
  const old=path.join(config,'plugins/taelgar-map-tools');await fs.mkdir(old);
  await fs.writeFile(path.join(old,'main.js'),'old plugin');
  await fs.writeFile(path.join(target,'data.json'),'{"legacyLeafletBlocks":true}');
  const list=path.join(config,'community-plugins.json');
  await fs.writeFile(list,JSON.stringify(['dataview','taelgar-map-tools','obsidian-leaflet-plugin']));
  await installObsidian(directory,{enable:true});
  assert.deepEqual(JSON.parse(await fs.readFile(list,'utf8')),['dataview','obsidian-leaflet-plugin','taelgarverse']);
  assert.equal(await fs.readFile(path.join(target,'data.json'),'utf8'),'{"legacyLeafletBlocks":true}');
  assert.equal(await fs.readFile(path.join(old,'main.js'),'utf8'),'old plugin');
});
