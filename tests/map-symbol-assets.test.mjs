import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import symbols from '../src/map-symbols.json' with {type:'json'};
import source from '../public/images/map-symbols/source.json' with {type:'json'};

const asset=filename=>fs.readFile(new URL('../public/images/map-symbols/'+filename,import.meta.url));
const digest=buffer=>createHash('sha256').update(buffer).digest('hex');

test('every symbol uses the same image in the asset directory and shared runtime',async ()=>{
  assert.deepEqual(Object.keys(symbols),Object.keys(source.symbols));
  for(const [name,{image,size,sha256}] of Object.entries(source.symbols)){
    const bytes=await asset(image);
    assert.equal(digest(bytes),sha256,name);
    assert.deepEqual([symbols[name].width,symbols[name].height],size);
    assert.equal(symbols[name].image,'data:image/png;base64,'+bytes.toString('base64'));
  }
});

test('the filled triangle is burgundy and the previous Photoshop crop keeps its provenance',async ()=>{
  const {data,info:{width,channels}}=await sharp(await asset('triangle.png')).raw().toBuffer({resolveWithObject:true});
  const pixel=(x,y)=>[...data.subarray((y*width+x)*channels,(y*width+x+1)*channels)];
  const ink=y=>Array.from({length:width},(_,x)=>pixel(x,y)[3]).filter(alpha=>alpha>200).length;
  assert.ok(ink(5)>0 && ink(5)<ink(10) && ink(10)<ink(17),'filled width increases from the apex to the base');
  assert.deepEqual(pixel(11,11),[102,1,13,255]);
  assert.equal(pixel(0,0)[3],0);
  assert.deepEqual(source.symbols.triangle.drawn,{vertices:[[11,2],[21,19],[1,19]],fill:'#66010d'});
  const crop=source.referenceCrops['location-crop-4444-4304'];
  assert.deepEqual(crop.sourceRect,[4444,4304,4464,4325]);
  assert.equal(crop.sha256,'158e3dd394851414b6f0cbc23eedb7d03b5dfbcb1bd2722d814333ee88ac03be');
  assert.equal(digest(await asset(crop.image)),crop.sha256);
});
