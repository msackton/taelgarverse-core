import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import sharp from 'sharp';
import {load} from 'cheerio';
import {ContentStore,parseNote} from '../src/content-store.mjs';
import {parseMap,mapImages} from '../src/maps.mjs';
import {createMarkdown,renderMarkdown} from '../src/markdown.mjs';
import {prepareMaps} from '../scripts/build-maps.mjs';
import {ROOT} from '../src/config.mjs';

await fs.mkdir(path.join(ROOT,'.cache'),{recursive:true});

const definition = 'version: 2\nid: repeated\nsource: "[[map with spaces.map.json]]"\nheight: 700px\nwidth: 900px\nminZoom: -3\nmaxZoom: 2\n';
function fixture(filename,{width=4100,height=64}={}) {
  const entry = {id:'assets/map with spaces.png',target:'assets/map-with-spaces.png',extension:'.png',filename,
    ...(!filename ? {mapImageInfo:{format:'png',width,height}} : {})};
  const manifest = {id:'assets/map with spaces.map.json',target:'assets/map-with-spaces.map.json',extension:'.json',
    mapManifest:{version:2,image:'map with spaces.png',sourceOffset:[100,200]}};
  const author = {id:'Places/Maps.md',name:'Maps',target:'places/maps.md',slug:'places/maps',note:parseNote('```taelgar-map \n'+definition+'```')};
  return {entry,author,store:new ContentStore([entry,manifest,author])};
}
function render(source,store,entry) {
  const env = {store,entry,date:'1750-01-01',context:{date:'1750-01-01',campaigns:[]},warnings:[]};
  return {...renderMarkdown(createMarkdown(),source,env),warnings:env.warnings};
}

test('v2 maps resolve vault and relative sources, preserve viewport dimensions, and recover safely',()=>{
  const {store,author} = fixture();
  for (const manifest of ['[[map with spaces.map.json]]','[[assets/map with spaces.map.json]]','[[../assets/map with spaces.map.json|Map]]']) {
    const source = '```taelgar-map \n'+definition.replace('[[map with spaces.map.json]]',manifest)+'```';
    const result = render(source,store,author), $ = load(result.html), config = JSON.parse($('.leaflet-map').attr('data-map'));
    assert.deepEqual(config.bounds,[[0,0],[64,4100]]);
    assert.deepEqual(config.sourceOffset,[100,200]);
    assert.equal(config.defaultZoom,-3);assert.equal(config.minZoom,-3);assert.equal(config.maxZoom,2);
    assert.equal(config.height,'700px');assert.equal(config.width,'900px');
    assert.deepEqual(config.measurement,{xScale:0.6,yScale:0.6,unit:'miles'});
    assert.equal($('.map-canvas[hidden][role="region"]').length,1);
    assert.equal($('.leaflet-map').hasClass('map-auto-size'),false);
    assert.equal($('.map-canvas').attr('style'),'--map-height:700px;--map-width:900px');
    assert.equal($('figcaption a').attr('href'),'/assets/assets/map-with-spaces.png');
    assert.deepEqual(result.warnings,[]);
  }
  const repeated = load(render(author.note.body+'\n'+author.note.body,store,author).html);
  assert.equal(repeated('.leaflet-map').length,2);assert.equal(repeated('[id="repeated"]').length,0);
  for (const invalid of ['bounds: [bad]','image: [[missing.png]]\nbounds: [[0,0],[1,1]]',
    definition.replace('700px','700px; background:url(evil)'),definition.replace('minZoom: -3','minZoom: 7'),
    definition+'bad: &a [*a]']) {
    const result = render('```taelgar-map\n'+invalid+'\n```',store,author), $ = load(result.html);
    assert.equal($('.leaflet-map').length,0);assert.equal($('.warning').length,1);assert.equal(result.warnings.length,1);
    assert.equal($('script,img').length,0);
  }
  assert.throws(()=>parseMap(definition.replace('[[map with spaces.map.json]]','javascript:alert(1)'),store,author));
});

test('inline sizing follows the pane unless the map block supplies a height',()=>{
  const {store,author}=fixture();
  const responsive=(fields='')=>load(render('```taelgar-map\nversion: 2\nsource: "assets/map with spaces.map.json"\n'+fields+'```',store,author).html);
  assert.equal(responsive()('.leaflet-map').hasClass('map-auto-size'),true);
  const fixedWidth=responsive('width: 720px\n');
  assert.equal(fixedWidth('.leaflet-map').hasClass('map-auto-height'),true);
  assert.match(fixedWidth('.map-canvas').attr('style'),/--map-width:720px$/);
  assert.equal(responsive('height: 500px\n')('.leaflet-map').attr('class'),'leaflet-map');
});

test('a prepared map source does not make an unclosed map fence render',()=>{
  const {store,author}=fixture();
  for(const prefix of ['', '> ']){
    const source=author.note.body+'\n\n'+prefix+'~~~taelgar-map\n'+definition.trimEnd().split('\n').map(line=>prefix+line).join('\n');
    const result=render(source,store,author),$=load(result.html);
    assert.equal($('.leaflet-map').length,1);
    assert.match($('.warning').text(),/Unclosed taelgar-map fence/);
    assert.equal(result.warnings.length,1);
  }
});

test('retired leaflet fences are omitted from website rendering and map image preparation',()=>{
  const {store,author,entry}=fixture();
  const source='```leaflet\n'+definition+'```';
  const result=render(source,store,author),$=load(result.html);
  assert.equal($('pre').length,0);
  assert.equal($('.leaflet-map').length,0);assert.deepEqual(result.warnings,[]);
  const native=author.note.body;
  author.note.body=source;
  assert.deepEqual(mapImages(store),[]);assert.equal(entry.mapImage,undefined);
  author.note.body=native;
  assert.deepEqual(mapImages(store).map(map=>map.entry.id),['assets/map with spaces.png']);
});

test('map images retain full resolution and tiled maps include aligned edge tiles, native zooms and a reusable cache',async t=>{
  await fs.mkdir(path.join(ROOT,'.cache'),{recursive:true});
  const directory = await fs.mkdtemp(path.join(ROOT,'.cache','maps-test-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const filename = path.join(directory,'map.png');
  await sharp({create:{width:4100,height:64,channels:3,background:'#ef2020'}}).png().toFile(filename);
  const {entry,author,store} = fixture(filename);
  assert.equal(mapImages(store).length,1);assert.equal(entry.mapImage,true);
  const files = await prepareMaps(store,path.join(directory,'tiles'));
  assert.equal((await sharp(filename).metadata()).width,4100);
  assert.ok(files.length > 10);assert.equal(entry.mapTiles.length,1);
  const tile = entry.mapTiles[0];assert.equal(tile.maxNativeZoom,0);assert.ok(tile.minNativeZoom<0);
  const $ = load(render(author.note.body,store,author).html);
  assert.equal(JSON.parse($('.leaflet-map').attr('data-map')).tile.baseUrl,tile.baseUrl);
  const edge = files.find(file=>file.target.endsWith('/0/8/0.webp'));
  assert.ok(edge);const edgeBytes = await fs.readFile(edge.filename);
  assert.equal((await sharp(edgeBytes).metadata()).width,512);
  const {data,info} = await sharp(edgeBytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const bottom = (500*info.width)*info.channels;
  assert.ok(data[bottom] > 180 && data[bottom+1] < 70,'southern edge aligns with pixel Y zero');
  assert.ok(data[0] > 180 && data[1] > 180,'partial tiles are padded on the northern edge');
  const modified = (await fs.stat(edge.filename)).mtimeMs;
  assert.equal((await prepareMaps(store,path.join(directory,'tiles'))).length,0);
  assert.equal((await fs.stat(edge.filename)).mtimeMs,modified);
  await fs.unlink(edge.filename);
  await prepareMaps(store,path.join(directory,'tiles'));
  assert.ok((await fs.stat(edge.filename)).size>0,'incomplete cache is repaired');
});

test('tiling follows source pixels and bytes independently of the selected crop',async t=>{
  const directory = await fs.mkdtemp(path.join(ROOT,'.cache','map-selection-test-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  for (const [name,width,height,tiled,noisy] of [
    ['regional',2308,2468,true,false],
    ['large-download',1024,512,true,true],
    ['small',200,100,false,false],
  ]) {
    const filename = path.join(directory,name+'.png');
    const image = noisy ? sharp(randomBytes(width*height*3),{raw:{width,height,channels:3}}) :
      sharp({create:{width,height,channels:3,background:'#ef2020'}});
    await image.png().toFile(filename);
    const original = await fs.readFile(filename), fingerprint = createHash('sha256').update(original).digest('hex');
    if (noisy) assert.ok(original.length >= 1024*1024,'fixture exercises the file-size threshold');
    const {entry,author,store} = fixture(filename);
    author.note.body='```taelgar-map\n'+definition+'crop: {x: 110, y: 210, width: 50, height: 30}\n```';
    const files = await prepareMaps(store,path.join(directory,'tiles'));
    const config = JSON.parse(load(render(author.note.body,store,author).html)('.leaflet-map').attr('data-map'));
    assert.equal(!!config.tile,tiled,name);assert.equal(files.length>0,tiled,name);
    assert.deepEqual(config.bounds,[[0,0],[height,width]]);
    assert.deepEqual(config.crop,{x:10,y:10,width:50,height:30});
    assert.deepEqual(config.measurement,{unit:'miles',xScale:0.6,yScale:0.6});
    assert.equal(entry.sha256,fingerprint);
    assert.deepEqual(await fs.readFile(filename),original);
    if (name==='regional') {
      const oldTile = files[0], oldBytes = await fs.readFile(oldTile.filename);
      await sharp({create:{width,height,channels:3,background:'#2020ef'}}).png().toFile(filename);
      const next = fixture(filename);next.author.note.body=author.note.body;
      await prepareMaps(next.store,path.join(directory,'tiles'));
      assert.notEqual(next.entry.mapTiles[0].baseUrl,config.tile.baseUrl,'changed source gets a new immutable URL');
      assert.deepEqual(await fs.readFile(oldTile.filename),oldBytes,'old immutable tiles are untouched');
    }
  }
});
