import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {buildObsidian} from '../scripts/build-obsidian.mjs';
import {installObsidian} from '../scripts/install-obsidian.mjs';
import {ROOT} from '../src/config.mjs';
import {codeMirrorHost} from './helpers/codemirror-host.mjs';

const require=createRequire(import.meta.url);
await fs.mkdir(path.join(ROOT,'.cache'),{recursive:true});
const compiled=await build({absWorkingDir:ROOT,stdin:{contents:"export {default} from './obsidian/taelgarverse/main.mjs'; export {obsidianMapConfig} from './obsidian/taelgarverse/features/maps.mjs';",resolveDir:ROOT},write:false,bundle:true,
  plugins:[{name:'shared-tools-host',setup(builder){builder.onLoad({filter:/[\\/]browser[\\/]map-tools\.mjs$/},()=>({contents:`export function addMapTools(L,map,canvas,figure,config,bounds,options){globalThis.__mapTools.push(options);return ()=>{globalThis.__mapToolsDisposed++;};}`,loader:'js'}));}}],
  platform:'node',format:'cjs',external:['obsidian','leaflet','@codemirror/view','@codemirror/state','@codemirror/language'],logLevel:'silent'});

function host(){
  let maps=0,removed=0,disconnected=0;
  const notices=[],persistentNotices=new Set();
  class Notice {
    constructor(message,timeout){notices.push(message);if(timeout===0)persistentNotices.add(this);}
    hide(){persistentNotices.delete(this);}
  }
  class Element {
    constructor(doc){this.ownerDocument=doc;this.children=[];this.dataset={};this.style={setProperty(){}};this.classList={add(){},toggle(){}};this.listeners={};this.clientWidth=400;this.clientHeight=300;}
    append(...items){this.children.push(...items);}
    prepend(...items){this.children.unshift(...items);}
    replaceChildren(...items){this.children=items;}
    setAttribute(){}
    addEventListener(key,fn){this.listeners[key]=fn;}
    removeEventListener(key){delete this.listeners[key];}
    remove(){this.removed=true;}
    focus(){}
    querySelector(selector){return this.children.flatMap(item=>[item,...(item.children || [])]).find(item=>
      selector==='figcaption'?item.tag==='figcaption':selector==='.map-canvas'?item.className==='map-canvas':item.className==='map-status');}
  }
  const doc={createElement(tag){const element=new Element(doc);element.tag=tag;return element;}};
  class TFile {constructor(filePath){this.path=filePath;this.extension=filePath.split('.').at(-1);this.stat={mtime:1,size:4};}}
  class Component {
    constructor(){this.children=[];this.cleanups=[];}
    addChild(child){this.children.push(child);child.onload?.();return child;}
    register(callback){this.cleanups.push(callback);}
    registerEvent(){}
    unload(){this.onunload?.();for(const child of [...this.children])child.unload();for(const cleanup of this.cleanups)cleanup();}
  }
  class Plugin extends Component {
    async loadData(){return this.savedData || {};}
    async saveData(data){this.savedData=data;}
    addSettingTab(){}
    registerView(){}
    addRibbonIcon(){}
    addCommand(command){(this.commands??=[]).push(command);}
    registerEditorExtension(){}
    registerMarkdownPostProcessor(){}
    registerMarkdownCodeBlockProcessor(language,processor){(this.processors ??= new Map()).set(language,processor);if(language==='taelgar-map'){this.language=language;this.processor=processor;}}
  }
  class MarkdownRenderChild {constructor(container){this.containerEl=container;}unload(){this.onunload();}}
  const handler=()=>({enabled:()=>true,disable(){},enable(){}});
  const L={CRS:{Simple:{}},latLngBounds(points){return {pad(){return this;},getEast:()=>points[1][1],getWest:()=>points[0][1],getNorth:()=>points[1][0],getSouth:()=>points[0][0],getCenter:()=>({lat:50,lng:50})};},
    map(){maps++;return {invalidateSize(){},setMinZoom(){},setView(){},fitBounds(){},on(){},off(){},remove(){removed++;},doubleClickZoom:handler(),dragging:handler(),touchZoom:handler(),boxZoom:handler()};},
    imageOverlay(){return {on(){return this;},addTo(){return this;}};},layerGroup(){return {addTo(){return this;},clearLayers(){},remove(){this.clearLayers();}};}};
  const cm=codeMirrorHost();
  const module={exports:{}},context={__mapTools:[],__mapToolsDisposed:0,module,exports:module.exports,activeDocument:doc,Buffer,TextDecoder,TextEncoder,structuredClone,crypto:globalThis.crypto,console,setTimeout,clearTimeout,setInterval:()=>0,clearInterval(){},
    ResizeObserver:class{observe(){}disconnect(){disconnected++;}},
    require:name=>name==='obsidian'?{Plugin,Component,ItemView:class{},PluginSettingTab:class{},Setting:class{},Notice,MarkdownRenderChild,TFile}:name==='leaflet'?L:
      name==='@codemirror/view'?cm.view:name==='@codemirror/state'?cm.state:name==='@codemirror/language'?{}:require(name)};
  vm.runInNewContext(compiled.outputFiles[0].text,context);
  const file=new TFile('assets/local map.png');let reads=0,fail=false,resolve;
  const app={workspace:{on(){return {};},onLayoutReady(fn){fn();},iterateAllLeaves(){}},
    metadataCache:{getFirstLinkpathDest:(image,source)=>{assert.equal(image,'local map.png');assert.equal(source,'Places/Map.md');return file;}},
    vault:{readBinary:async()=>{reads++;if(fail)throw new Error('read failed');if(resolve)return await new Promise(r=>{resolve=r;});return Uint8Array.from([1,2,3,4]).buffer;},getResourcePath:()=> 'app://local/assets/local%20map.png'}};
  return {...module.exports,TFile,doc,app,file,notices,persistentNotices,get toolMounts(){return context.__mapTools;},get toolsDisposed(){return context.__mapToolsDisposed;},get reads(){return reads;},set fail(value){fail=value;},
    defer(){resolve=true;},release(){resolve(Uint8Array.from([1,2,3,4]).buffer);},get counts(){return {maps,removed,disconnected};}};
}
const source='image: [[local map.png]]\nbounds: [[0,0],[100,200]]\nunit: miles\nscale: 0.5\n';

test('Obsidian v2 loader resolves the manifest image exactly and decodes PNG dimensions and translates Photoshop coordinates',async t=>{
  const h=host(),sharp=(await import('sharp')).default,bytes=await sharp({create:{width:600,height:400,channels:3,background:'white'}}).png().toBuffer();
  const manifest={version:2,image:'core.png',sourceOffset:[1000,2000]};
  const manifestFile=new h.TFile('assets/maps/core.map.json'),image=new h.TFile('assets/maps/core.png');
  h.app.metadataCache.getFirstLinkpathDest=(target,sourcePath)=>{assert.equal(target,'assets/maps/core.map.json');assert.equal(sourcePath,'Places/Map.md');return manifestFile;};
  h.app.vault.getAbstractFileByPath=target=>{assert.equal(target,'assets/maps/core.png');return image;};
  h.app.vault.read=async()=>JSON.stringify(manifest);h.app.vault.readBinary=async()=>bytes;
  const block='version: 2\nsource: "[[assets/maps/core.map.json]]"\ncrop: {x: 1100, y: 2100, width: 200, height: 200}\n';
  const config=await h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map());assert.equal(config.version,2);assert.equal(config.crop.x,100);assert.equal(config.measurement.xScale,.6);
  assert.deepEqual(JSON.parse(JSON.stringify(config.sourceOffset)),[1000,2000]);
  await assert.rejects(h.obsidianMapConfig(h.app,block+'coordinateFrame: old-frame\n','Places/Map.md',new Map()),/Old coordinateFrame/);
  manifest.sourceOffset=[-1,0];await assert.rejects(h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map()),/sourceOffset/);manifest.sourceOffset=[1000,2000];
  manifest.layers=['borders.map-layers.json'];
  const layerFile=new h.TFile('assets/maps/borders.map-layers.json');
  const layerData={version:1,layers:[{id:'realms',name:'Realms',regions:[{id:'one',name:'One',points:[[1000,2000],[1500,2000],[1200,2300]]}]}]};
  h.app.vault.getAbstractFileByPath=target=>target===image.path?image:target===layerFile.path?layerFile:null;
  h.app.vault.read=async file=>JSON.stringify(file===layerFile?layerData:manifest);
  const withLayers=await h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map());
  assert.deepEqual(JSON.parse(JSON.stringify(withLayers.regionLayers[0].regions)),layerData.layers[0].regions);
  assert.deepEqual(JSON.parse(JSON.stringify(withLayers.sourceOffset)),[1000,2000]);
  manifest.layers=['missing.map-layers.json'];await assert.rejects(h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map()),/layer file is missing/);delete manifest.layers;
  h.app.vault.readBinary=async()=>Buffer.from('changed');await assert.rejects(h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map()),/PNG/);
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','map-header-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const pngPath=path.join(directory,'core.png');
  h.app.vault.adapter={getFullPath:file=>{assert.equal(file,image.path);return pngPath;}};
  h.app.vault.readBinary=()=>assert.fail('The desktop PNG header path must not allocate the entire basemap');
  await fs.writeFile(pngPath,bytes);
  const desktop=await h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map());
  assert.deepEqual(JSON.parse(JSON.stringify(desktop.bounds)),[[0,0],[400,600]]);
  await fs.writeFile(pngPath,bytes.subarray(0,23));
  await assert.rejects(h.obsidianMapConfig(h.app,block,'Places/Map.md',new Map()),/PNG/);
});

test('Obsidian adapter resolves authored image links, hashes original bytes, caches per revision, and uses local resource URLs',async()=>{
  const h=host(),cache=new Map();
  const result=await h.obsidianMapConfig(h.app,source,'Places/Map.md',cache);
  assert.equal(result.image,'app://local/assets/local%20map.png');assert.equal(result.measurement.xScale,0.5);
  assert.equal(result.measurement.unit,'miles');
  assert.equal(await [...cache.values()][0],createHash('sha256').update(Buffer.from([1,2,3,4])).digest('hex'));
  await h.obsidianMapConfig(h.app,source,'Places/Map.md',cache);assert.equal(h.reads,1);
  h.file.stat.mtime++;await h.obsidianMapConfig(h.app,source,'Places/Map.md',cache);assert.equal(h.reads,2);
  h.file.stat.mtime++;h.fail=true;await assert.rejects(h.obsidianMapConfig(h.app,source,'Places/Map.md',cache),/read failed/);
  h.fail=false;await h.obsidianMapConfig(h.app,source,'Places/Map.md',cache);assert.equal(h.reads,4);
});

test('Taelgarverse keeps Images opt-in within the existing plugin and preserves existing settings',async()=>{
  for(const enabled of [undefined,true]){
    const h=host(),plugin=new h.default();plugin.app=h.app;plugin.savedData={legacyLeafletBlocks:true,sessionReviewEnabled:true,photoshopExporter:'D:/old-checkout/export_core.py',...(enabled===undefined?{}:{imageViewer:enabled})};
    await plugin.onload();assert.equal(plugin.settings.imageViewer,enabled===true);
    assert.ok(!plugin.commands.some(c=>c.id==='materialize-dataview'));
    assert.ok(plugin.commands.some(c=>c.id==='create-map-from-image' && typeof c.callback==='function'));
    assert.ok(plugin.commands.some(c=>c.id==='create-map-from-photoshop' && typeof c.callback==='function'));
    assert.ok(plugin.commands.some(c=>c.id==='place-poi-or-label' && c.name==='Place POI or label' && typeof c.callback==='function'));
    assert.equal(plugin.images.enabled,enabled===true);assert.equal(Object.hasOwn(plugin.settings,'legacyLeafletBlocks'),false);
    assert.equal(plugin.settings.calendarEnabled,false);assert.equal(plugin.calendar.enabled,false);
    assert.equal(plugin.settings.sessionReviewEnabled,true);assert.equal(Object.hasOwn(plugin.settings,'photoshopExporter'),false);
    assert.deepEqual([...plugin.processors.keys()],['taelgar-map','taelgar-index','taelgar-date-review','taelgar-events','taelgar-interactions','taelgar-relationship','taelgar-roster','taelgar-session']);plugin.unload();
  }
});

test('Photoshop POI export downloads a complete fresh snapshot from a disposable vault',async t=>{
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','obsidian-world-pois-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  await fs.mkdir(path.join(directory,'Places'));
  await fs.mkdir(path.join(directory,'assets/maps'),{recursive:true});
  const defaultsPath='assets/maps/poi-symbols.yaml';
  const rules=`default: {world: square, continent: square, regional: square, realm: triangle, local: dot, detail: diagonal-square}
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
  await command.callback();
  assert.match(h.notices.at(-1),/poi-symbols\.yaml.*missing/i);
  haveDefaults=true;
  await write(defaultsPath,'default: {local: square}');
  await command.callback();
  assert.match(h.notices.at(-1),/poi-symbols\.yaml.*missing an importance tier/i);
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
  assert.equal(downloads.length,3);

  filePaths=['Places/c Regional.md'];
  assert.deepEqual((await runExport()).pins,[first.pins[2]],'explicit pins do not need defaults');
  filePaths=[];
  assert.deepEqual((await runExport()).pins,[],'an empty snapshot clears prior marks');
});

test('Obsidian reads calibration from the note block, applies edits without rebuilding, and checks the image fingerprint',async()=>{
  const h=host(),cache=new Map();
  const fingerprint=createHash('sha256').update(Buffer.from([1,2,3,4])).digest('hex');
  const block=source+'calibration:\n  milesPerPixel: 0.6\n  imageSize: [400, 100]\n  imageSha256: '+fingerprint+'\n';
  const initial=await h.obsidianMapConfig(h.app,block,'Places/Map.md',cache);
  assert.equal(initial.measurement.xScale,1.2);assert.equal(initial.measurement.yScale,0.6);
  const edited=await h.obsidianMapConfig(h.app,block.replace('milesPerPixel: 0.6','milesPerPixel: 0.3'),'Places/Map.md',cache);
  assert.equal(edited.measurement.xScale,0.6);assert.equal(edited.measurement.yScale,0.3);assert.equal(h.reads,1);
  const changed=await h.obsidianMapConfig(h.app,block.replace(fingerprint,'a'.repeat(64)),'Places/Map.md',cache);
  assert.equal(changed.measurement,null);
});

test('Obsidian map components mount the shared controller and dispose observers and Leaflet state when notes unload',async()=>{
  const h=host(),plugin=new h.default();plugin.app=h.app;await plugin.onload();assert.equal(plugin.language,'taelgar-map');
  let child;
  plugin.processor(source,h.doc.createElement('div'),{sourcePath:'Places/Map.md',addChild(value){child=value;}});
  await child.onload();assert.equal(h.counts.maps,1);assert.equal(h.toolMounts.length,1);assert.equal(h.toolMounts[0].scope,undefined,'notes use private temporary tools');
  const maps=plugin.children.find(child=>child.hashes);
  plugin.unload();assert.equal(h.toolsDisposed,1);assert.deepEqual(h.counts,{maps:1,removed:1,disconnected:1});assert.equal(maps.hashes.size,0);assert.equal(maps.maps.size,0);
});

test('an Obsidian note closed during image hashing never mounts a stale map',async()=>{
  const h=host(),plugin=new h.default();plugin.app=h.app;await plugin.onload();h.defer();
  let child;plugin.processor(source,h.doc.createElement('div'),{sourcePath:'Places/Map.md',addChild(value){child=value;}});
  const pending=child.onload();child.onunload();h.release();await pending;assert.equal(h.counts.maps,0);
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
