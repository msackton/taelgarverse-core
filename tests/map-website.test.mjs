import {writeCampaignIndex} from './helpers/write-campaign-index.mjs';
import {testSettings} from './helpers/test-settings.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {load} from 'cheerio';
import {ROOT,isInside} from '../src/config.mjs';
import {Store} from '../src/store.mjs';
import {parseMap,mapImages,renderMap} from '../src/maps.mjs';
import {resolveMapSource} from '../src/map-core.mjs';
import {baselineViewConfig} from '../src/map-block.mjs';
import {prepareMaps} from '../scripts/build-maps.mjs';
import {prepareContent} from '../scripts/prepare-cloudflare.mjs';
import {createWorker} from '../src/worker-handler.mjs';
import {Engine} from '../src/engine.mjs';
import {createServer} from '../src/server.mjs';
import {copyWorkingVault} from '../scripts/website-working-vault.mjs';
import {buildFingerprint} from '../scripts/publish-content.mjs';
import {headerFixture} from './helpers/header-fixture.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const fence=block=>'```taelgar-map\n'+JSON.stringify(block,null,2)+'\n```';
const configs=html=>{const $=load(html);return $('.leaflet-map').toArray().map(el=>JSON.parse($(el).attr('data-map')));};
async function fixture(t,{width=2308,height=96,sourceOffset=[0,0]}={}){
  const directory=await fs.mkdtemp(path.join(ROOT,'.cache','map-website-'));
  t.after(async()=>{const root=await fs.realpath(directory);assert.ok(isInside(ROOT,root));assert.match(path.basename(root),/^map-website-/);await fs.rm(root,{recursive:true,force:true});});
  for(const folder of ['assets/maps','Other','_tools/Config','_website'])await fs.mkdir(path.join(directory,folder),{recursive:true});
  const image=await sharp({create:{width,height,channels:3,background:'#e0efdd'}}).png().toBuffer();
  const imageFile=path.join(directory,'assets/maps/core.png'),manifestFile=path.join(directory,'assets/maps/core.map.json');
  const manifest={version:2,image:'core.png',sourceOffset};
  const block={version:2,source:'[[assets/maps/core.map.json]]',
    crop:{x:20,y:10,width:120,height:70},grid:{visible:true,showCoordinates:true},
    overlays:[{id:'fog',side:'inside',style:'dim',opacity:.5,geometry:{type:'Polygon',coordinates:[[[30,20],[50,20],[50,40],[30,20]]]}}]};
  block.crop.x+=sourceOffset[0];block.crop.y+=sourceOffset[1];
  for(const mask of block.overlays)mask.geometry.coordinates=mask.geometry.coordinates.map(r=>r.map(p=>p.map((v,i)=>v+sourceOffset[i])));
  await fs.writeFile(imageFile,image);await fs.writeFile(manifestFile,JSON.stringify(manifest));
  await fs.writeFile(path.join(directory,'Map.md'),fence(block)+'\n\n'+fence({...block,id:'second',crop:{x:sourceOffset[0]+150,y:sourceOffset[1]+10,width:50,height:70}}));
  await fs.writeFile(path.join(directory,'assets/maps/recipe.json'),'{}');
  const {input}=headerFixture();
  await fs.writeFile(path.join(directory,'_tools/Config/metadata.json'),JSON.stringify(input.coreMeta));
  writeCampaignIndex(directory,input.registry);
  const settings={...testSettings(),vault_dir:directory,source_dir:directory,home_source:null,nav_source:null};
  return {directory,image,imageFile,manifestFile,manifest,block,settings,store:()=>new Store(settings)};
}

test('website preparation clips native pixel crops on offset exports and drops retired masks',async t=>{
  const f=await fixture(t,{width:640,height:520,sourceOffset:[5600,7180]});
  const crop={x:5575,y:7430,width:200,height:400},block={...f.block,crop};
  await fs.writeFile(path.join(f.directory,'Map.md'),fence(block));
  const store=f.store();await prepareMaps(store,path.join(f.directory,'tiles'));
  const entry=store.lookup('Map').entry;
  const config=parseMap(JSON.stringify(block),store,entry).config;
  assert.deepEqual(config.crop,{x:0,y:250,width:175,height:270});
  assert.deepEqual(config.sourceOffset,[5600,7180]);
  for(const locator of ['16.10','16.10.I.24'])
    assert.throws(()=>parseMap(JSON.stringify({...block,crop:{topLeft:locator,bottomRight:locator}}),store,entry),/Square locator/);
  assert.equal(config.overlays,undefined);
  assert.deepEqual(JSON.parse((await fs.readFile(path.join(f.directory,'Map.md'),'utf8')).split('\n').slice(1,-1).join('\n')).crop,crop);
});

test('published square crops resolve both address styles and register atlas lines to the world',async t=>{
  const sourceOffset=[5427,5671];
  const f=await fixture(t,{width:240,height:160,sourceOffset});
  const definition=`version: 2
source: "[[assets/maps/core.map.json]]"
crop:
  topLeft: "143.137"
  bottomRight: "15.14.49"
grid: {visible: true, view: atlas}`;
  await fs.writeFile(path.join(f.directory,'Map.md'),'```taelgar-map\n'+definition+'\n```');
  const store=f.store();
  await prepareMaps(store,path.join(f.directory,'tiles'));
  const entry=store.lookup('Map').entry,warnings=[];
  const [config]=configs(renderMap(definition,{store,entry,warnings}));
  assert.deepEqual(warnings,[]);
  assert.deepEqual(config.crop,{x:13,y:9,width:160,height:120});
  assert.deepEqual(config.sourceOffset,sourceOffset);
  assert.equal(config.grid.view,'atlas');
  assert.deepEqual(config.grid.squareOrigin,sourceOffset.map(value=>-value));
  assert.equal(config.measurement.xScale,0.6);
});

test('website manifests use exact image paths, preserve geometry, and share one tile pyramid across crops',async t=>{
  const f=await fixture(t);
  await fs.writeFile(path.join(f.directory,'Other/core.png'),f.image);
  const store=f.store(),author=store.lookup('Map').entry;
  assert.equal(store.lookup('recipe.json').entry,undefined,'ordinary JSON is not made public');
  assert.throws(()=>parseMap(JSON.stringify(f.block),store,author),/not been prepared/);
  assert.equal(mapImages(store).length,2);
  const entry=store.lookup('assets/maps/core.png').entry;
  assert.equal(entry.mapImage,true);
  const files=await prepareMaps(store,path.join(f.directory,'tiles'));
  assert.ok(files.length>0);assert.equal(entry.mapTiles.length,1);
  const parsed=parseMap(JSON.stringify(f.block),store,author);
  assert.deepEqual(parsed.config,baselineViewConfig(f.block,resolveMapSource(f.manifest,entry.mapImageInfo),'/assets/assets/maps/core.png'));
  const html=renderMap(JSON.stringify(f.block),{store,entry:author,warnings:[]});
  assert.equal(configs(html)[0].tile.baseUrl,entry.mapTiles[0].baseUrl);
  assert.match(html,/Open full source image/);
  assert.deepEqual(await fs.readFile(f.imageFile),f.image);
  const modified=(await fs.stat(files[0].filename)).mtimeMs;
  assert.deepEqual(await prepareMaps(store,path.join(f.directory,'tiles')),[]);
  assert.equal((await fs.stat(files[0].filename)).mtimeMs,modified);
  // A missing qualified path must never fall back to another file's basename.
  assert.throws(()=>parseMap(JSON.stringify({...f.block,source:'[[Missing/core.map.json]]'}),store,author),/missing or ambiguous/);
  await fs.rm(f.imageFile);const missing=f.store();
  assert.throws(()=>mapImages(missing,{strict:true}),/Core image is missing/);
});

test('baseline preparation rejects invalid offsets, obsolete formats, corrupt PNGs and incompatible geometry',async t=>{
  const f=await fixture(t,{width:300});
  for(const [name,manifest,block,image,pattern] of [
    ['offset',{...f.manifest,sourceOffset:[-1,0]},f.block,f.image,/sourceOffset/],
    ['version',{...f.manifest,version:1},f.block,f.image,/version 2/],
    ['frame',f.manifest,{...f.block,coordinateFrame:'wrong-frame'},f.image,/Old coordinateFrame/],
    ['crop',f.manifest,{...f.block,crop:{x:350,y:0,width:100,height:10}},f.image,/does not intersect/],
    ['path',{...f.manifest,image:'../core.png'},f.block,f.image,/relative PNG path/],
    ['source',f.manifest,{...f.block,source:'https://example.com/core.map.json'},f.image,/local vault path/],
  ]){
    await fs.writeFile(f.manifestFile,JSON.stringify(manifest));await fs.writeFile(f.imageFile,image);
    await fs.writeFile(path.join(f.directory,'Map.md'),fence(block));
    await assert.rejects(prepareMaps(f.store(),path.join(f.directory,'tiles')),pattern,name);
  }
  const truncated=f.image.subarray(0,50);
  await fs.writeFile(f.imageFile,truncated);
  await fs.writeFile(f.manifestFile,JSON.stringify(f.manifest));
  await fs.writeFile(path.join(f.directory,'Map.md'),fence(f.block));
  await assert.rejects(prepareMaps(f.store(),path.join(f.directory,'tiles')),'truncated PNG must be decoded, not trusted by header');
});

test('manifest lookup honors relative paths, ambiguity and excluded directories',async t=>{
  const f=await fixture(t,{width:300});
  await fs.writeFile(path.join(f.directory,'Other/core.map.json'),JSON.stringify(f.manifest));
  await fs.writeFile(path.join(f.directory,'Other/core.png'),f.image);
  await fs.writeFile(path.join(f.directory,'Other/Map.md'),fence({...f.block,source:'[[core.map.json]]'}));
  let store=f.store();
  const relative=store.lookup('Other/Map.md').entry;
  assert.equal(parseMap(JSON.stringify({...f.block,source:'[[core.map.json]]'}),store,relative,{verifyImage:false}).entry.id,'Other/core.png');
  assert.throws(()=>parseMap(JSON.stringify({...f.block,source:'[[core.map.json]]'}),store,store.entries.find(entry=>entry.id==='Map.md'),{verifyImage:false}),/missing or ambiguous/);
  await fs.writeFile(path.join(f.directory,'assets/maps/.nopublish'),'');store=f.store();
  assert.throws(()=>parseMap(JSON.stringify(f.block),store,store.entries.find(entry=>entry.id==='Map.md'),{verifyImage:false}),/missing or ambiguous/);
  assert.throws(()=>parseMap(JSON.stringify({...f.block,source:'../core.map.json'}),store,store.entries.find(entry=>entry.id==='Map.md'),{verifyImage:false}),/inside the vault/);
});

test('home and campaign-only maps participate in preparation',async t=>{
  const f=await fixture(t);
  await fs.writeFile(path.join(f.directory,'Map.md'),'# No map here');
  const store=f.store(),sources={homeSource:fence(f.block),campaignHomes:{frontier:fence({...f.block,id:'home'})}};
  assert.equal(mapImages(store).length,0);
  assert.equal(mapImages(store,sources).length,2);
  assert.ok((await prepareMaps(store,path.join(f.directory,'tiles'),undefined,sources)).length>0);
});

test('local preview isolates invalid maps and excludes unpublished note definitions',async t=>{
  const f=await fixture(t,{width:300});
  await fs.writeFile(f.imageFile,Buffer.from('not a PNG'));
  const store=f.store();
  assert.deepEqual(await prepareMaps(store,path.join(f.directory,'tiles'),undefined,{strict:false}),[]);
  const warnings=[],html=renderMap(JSON.stringify(f.block),{store,entry:store.lookup('Map').entry,warnings});
  assert.equal(configs(html).length,0);assert.match(html,/image format|PNG/);assert.equal(warnings.length,1);
  await fs.writeFile(path.join(f.directory,'Map.md'),'---\nnoPublish: true\n---\n'+fence({...f.block,source:'[[missing.map.json]]'}));
  assert.deepEqual(await prepareMaps(f.store(),path.join(f.directory,'tiles')),[]);
});

test('strict preparation reports malformed authored map fences with path, line and cause',async t=>{
  const f=await fixture(t,{width:300}),tiles=path.join(f.directory,'tiles');
  const note=path.join(f.directory,'Map.md'),header='---\ntags: [place]\n---\n\n';
  for(const [body,reason] of [
    ['```taelgar-map\nversion: 2\nsource: [\n```',/Map YAML/],
    [fence({image:'core.png',bounds:[[0,0],[96,300]]}),/version 2 map block/],
    [fence({...f.block,version:3}),/version 2 map block/],
    [fence({...f.block,source:null}),/local .map.json source/],
    [fence(f.block).slice(0,-3),/Unclosed taelgar-map fence/],
  ]){
    await fs.writeFile(note,header+body);
    await assert.rejects(prepareMaps(f.store(),tiles),error=>error.message.startsWith('Map.md:5: ') && reason.test(error.message));
  }

  const bad='```taelgar-map\nversion: 2\nsource: [\n```';
  for(const comment of ['%%editorial%%','%%a comment\nacross two lines%%']){
    await fs.writeFile(note,header+comment+bad);
    const line=header.split('\n').length+comment.split('\n').length-1;
    await assert.rejects(prepareMaps(f.store(),tiles),error=>error.message.startsWith('Map.md:'+line+': Map YAML:'));
  }
  const examples=['````markdown',bad,'````','', '<!--',bad,'-->','','%%',bad,'%%','',
    '%%^Metadata:example%%',bad,'%%^End%%','','    '+bad.replaceAll('\n','\n    '),''].join('\n');
  await fs.writeFile(note,examples+'\n'+fence(f.block));
  let store=f.store();
  assert.deepEqual(await prepareMaps(store,tiles),[]);
  assert.deepEqual(store.warnings,[]);

  await fs.writeFile(note,fence(f.block)+'\n\n%%^Campaign:other%%\n'+bad+'\n%%^End%%');
  await assert.rejects(prepareMaps(f.store(),tiles),/Map\.md:.*Map YAML/);
  store=f.store();
  assert.deepEqual(await prepareMaps(store,tiles,undefined,{strict:false}),[]);
  assert.equal(store.warnings.length,1);
  assert.match(store.warnings[0],/Map\.md:.*Map YAML/);
  assert.match(renderMap(JSON.stringify(f.block),{store,entry:store.lookup('Map').entry,warnings:[]}),/leaflet-map/);

  await fs.writeFile(note,header+fence(f.block));
  for(const [sources,filename] of [[{homeSource:bad},'_website/home.md'],[{campaignHomes:{frontier:bad}},'_website/frontier.md']])
    await assert.rejects(prepareMaps(f.store(),tiles,undefined,sources),error=>error.message.startsWith(filename+':1: Map YAML:'));
});

test('the website warns for malformed v2 place records and skips absent records and examples',async t=>{
  const f=await fixture(t,{width:300}),metadata='---\ntags: [place]\ntypeOf: settlement\n---\n';
  const valid='%%^  Metadata:map:v2  %%\nlocations:\n  - map: world\n    locator: {x: 30, y: 30}\n    label: true\n%%^End%%';
  const invalid='%%^  Metadata:map:v2  %%\nlocations: [\n%%^End%%';
  for(const [name,body] of [['Padded',valid],['Broken',invalid],['Empty','# Empty'],['Example','```markdown\n'+invalid+'\n```'],
    ['Legacy','%%^Metadata:map:v1%%\nlocations: []\n%%^End%%']])
    await fs.writeFile(path.join(f.directory,name+'.md'),metadata+body);
  const store=f.store();
  assert.deepEqual(store.mapPlaces.map(e=>e.id),['Padded.md']);
  assert.equal(store.warnings.length,1);
  assert.match(store.warnings[0],/^Broken\.md: invalid map metadata v2:/);
  await prepareMaps(store,path.join(f.directory,'tiles'));
  const [map]=configs(renderMap(JSON.stringify(f.block),{store,entry:store.lookup('Map').entry,date:'1748-01-01',warnings:[]}));
  assert.deepEqual(map.places.map(place=>[place.id,place.labelPoint]),[['Padded.md',[30,30]]]);
});

test('publication rejects map assets changed after validation and before packaging',async t=>{
  const f=await fixture(t,{width:300});
  for(const [name,file] of [['image',f.imageFile],['manifest',f.manifestFile]]){
    const original=await fs.readFile(file);let changed=false;
    await assert.rejects(prepareContent(f.settings,path.join(f.directory,'.output-'+name),{commit:'a'.repeat(40),dirty:false},{},undefined,undefined,{
      log:message=>{if(message==='Packaging notes and assets…'){writeFileSync(file,Buffer.concat([original,Buffer.from('\n')]));changed=true;}},
    }),/Map asset changed after validation/);
    assert.equal(changed,true);await fs.writeFile(file,original);
  }
});

test('prepared maps survive Node and compiled Worker rendering with fetchable assets',async t=>{
  const f=await fixture(t,{sourceOffset:[2100,3100]});
  const placeNote=(metadata,fields)=>'---\ntags: [place]\ntypeOf: settlement\n'+metadata+'\n---\n# Place\n\n%%^Metadata:map:v2%%\nlocations:\n  - map: world\n    '+fields+'\n%%^End%%\n';
  const pin='locator: {x: 2140, y: 3120}\n    importance: regional\n    symbol: auto\n    label: true';
  await fs.writeFile(path.join(f.directory,'_tools/Config/map-style.yaml'),'version: 1\nsymbols:\n  default: {world: triangle, regional: triangle, local: triangle, detail: triangle}\n  byType: {settlement: {regional: square}}\nlabels: {color: "#123456"}');
  await fs.writeFile(path.join(f.directory,'Market.md'),placeNote('name: Old Market',pin));
  await fs.writeFile(path.join(f.directory,'Wood.md'),placeNote('','importance: realm\n    label: {at: {x: 2260, y: 3120}, angle: -25}').replace('Metadata:map:v2','  metadata:map:v2  '));
  await fs.writeFile(path.join(f.directory,'Hidden.md'),placeNote('noPublish: true',pin));
  await fs.writeFile(path.join(f.directory,'Future.md'),placeNote('created: 9999',pin));
  await fs.writeFile(path.join(f.directory,'Unmarked.md'),placeNote('','locator: {x: 2140, y: 3120}'));
  f.block.focus={outline:[[2110,3110],[2200,3110],[2200,3160],[2110,3160]],featherPx:14,outsideFade:70};
  f.block.numberedMarkers=[{number:1,at:{x:2140,y:3120},text:'<Gate>'}];
  f.block.showKey=true;
  const second={...f.block,id:'second',focus:undefined,numberedMarkers:undefined,showKey:undefined,crop:{x:2250,y:3110,width:50,height:70}};
  await fs.writeFile(path.join(f.directory,'Map.md'),fence(f.block)+'\n\n'+fence(second));
  const report=await prepareContent(f.settings,path.join(f.directory,'output'),{commit:'a'.repeat(40),dirty:false});
  const uploads=JSON.parse(await fs.readFile(report.manifestFile,'utf8'));
  const objects=new Map(await Promise.all(uploads.map(async item=>[item.key,await fs.readFile(item.file)])));
  objects.set('published/current.json',await fs.readFile(report.pointerFile));
  const index=JSON.parse(objects.get('revisions/'+report.revision+'/runtime/render.json'));
  const imageEntry=index.entries.find(entry=>entry.id==='assets/maps/core.png');
  assert.deepEqual(imageEntry.mapImageInfo,{format:'png',width:2308,height:96});
  assert.deepEqual(index.entries.find(entry=>entry.id.endsWith('.map.json')).mapManifest,f.manifest);
  class Bucket {
    constructor(){this.objects=objects;}
    async get(key,{range}={}){const bytes=this.objects.get(key);if(!bytes)return null;return {size:bytes.length,text:async()=>bytes.toString(),json:async()=>JSON.parse(bytes),body:new Blob([range?bytes.subarray(range.offset,range.offset+range.length):bytes]).stream()};}
  }
  const worker=createWorker(),env={CONTENT:new Bucket(),ASSETS:{fetch:async()=>new Response('theme')}};
  const request=url=>worker.fetch(new Request('https://taelgar.org'+url),env);
  const response=await request('/api/page?page=Map');assert.equal(response.status,200);
  const page=await response.json(),maps=configs(page.html);assert.equal(maps.length,2);assert.equal(maps[0].version,2);
  const translated=baselineViewConfig(f.block,resolveMapSource(f.manifest,{width:2308,height:96}),'');
  assert.deepEqual(maps[0].crop,translated.crop);assert.deepEqual(maps[0].overlays,translated.overlays);
  assert.deepEqual(maps[0].sourceOffset,[2100,3100]);
  assert.deepEqual(maps[0].focus,f.block.focus);
  assert.deepEqual(maps[0].numberedMarkers,f.block.numberedMarkers);
  assert.equal(maps[0].showKey,true);
  assert.equal(maps[0].mapStyle.labels.color,'#123456');
  assert.equal(maps[0].places[0].typeOf,'settlement');
  assert.equal(maps[1].focus,undefined);
  assert.equal(maps[1].numberedMarkers,undefined);
  assert.equal(maps[1].showKey,undefined);
  assert.deepEqual(maps[0].places.map(p=>[p.id,p.name,p.point,p.labelPoint,p.symbol]),
    [['Market.md','Old Market',[2140,3120],[2140,3120],'square']]);
  assert.match(maps[0].places[0].href,/^\/page\/market/);
  assert.deepEqual(maps[1].places.map(p=>[p.id,p.point,p.labelPoint]),[['Wood.md',undefined,[2260,3120]]]);
  assert.deepEqual(maps[1].places.map(p=>[p.importance,p.labelAngle]),[['realm',-25]]);
  const catalogue=await (await request('/api/maps?page=Map')).json();
  const catalogueMap=await (await request('/api/maps?id='+catalogue.maps[0].id)).json();
  assert.match(catalogueMap.map.config.places[0].href,/^https:\/\/taelgar\.org\/page\//);
  assert.equal(maps[0].tile.baseUrl,maps[1].tile.baseUrl);assert.deepEqual(maps[0].measurement,{unit:'miles',xScale:.6,yScale:.6});
  assert.deepEqual(Buffer.from(await (await request(maps[0].image)).arrayBuffer()),f.image);
  const manifestResponse=await request('/assets/assets/maps/core.map.json');assert.match(manifestResponse.headers.get('content-type'),/application\/json/);
  assert.deepEqual(await manifestResponse.json(),f.manifest);
  const tile=await request(maps[0].tile.baseUrl+'/0/0/0.webp');assert.equal(tile.status,200);assert.match(tile.headers.get('content-type'),/image\/webp/);
  const server=createServer(new Engine(f.settings));server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const localPage=await fetch('http://127.0.0.1:'+server.address().port+'/api/page?page=Map');assert.equal(localPage.status,200);
  assert.deepEqual(configs((await localPage.json()).html),maps);
});


test('working-vault builds read map style from the source vault and include it in the publication fingerprint',async t=>{
  const f=await fixture(t,{width:210,height:96});
  const filename='_tools/Config/map-style.yaml';
  const rules='version: 1\nsymbols:\n  default: {world: triangle, regional: triangle, local: dot, detail: dot}';
  await fs.writeFile(path.join(f.directory,filename),rules);
  const working=await fs.mkdtemp(path.join(ROOT,'.cache','poi-working-'));await fs.rmdir(working);
  t.after(()=>fs.rm(working,{recursive:true,force:true}));
  await copyWorkingVault(f.directory,working);
  const snapshot=new Store({...f.settings,source_dir:working});
  assert.equal(snapshot.settings.mapStyle.symbols.default.world,'triangle');
  assert.equal(snapshot.lookup(filename).entry,undefined);
  const old=buildFingerprint(f.settings,{});
  await fs.writeFile(path.join(f.directory,filename),rules.replace('world: triangle','world: gate'));
  assert.notEqual(buildFingerprint(f.settings,{}),old);
  const symbolsFingerprint=buildFingerprint(f.settings,{});
  await fs.appendFile(path.join(f.directory,filename),'\nlabels: {halo: {outsetPx: 1}}');
  assert.notEqual(buildFingerprint(f.settings,{}),symbolsFingerprint);
  assert.equal(f.store().settings.mapStyle.symbols.default.world,'gate');
  assert.equal(snapshot.settings.mapStyle.symbols.default.world,'triangle');
});

test('map catalogue prepares local maps before the first article request',async t=>{
  const f=await fixture(t),server=createServer(new Engine(f.settings));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const response=await fetch(origin+'/api/maps');assert.equal(response.status,200);
  const list=await response.json();assert.equal(list.total,2);assert.deepEqual(list.warnings,[]);
  const detail=await (await fetch(origin+'/api/maps?id='+list.maps[0].id)).json();
  assert.match(detail.map.config.tile.baseUrl,new RegExp('^'+origin));
  assert.equal((await fetch(detail.map.preview)).status,200);
});
