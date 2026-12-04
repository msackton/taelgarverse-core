import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveMapSource} from '../src/map-core.mjs';
import {baselineViewConfig} from '../src/map-block.mjs';
import {fitMapRegistration,imageToWorld,worldToImage} from '../src/map-registration.mjs';
import {placeInCrop} from '../src/map-place.mjs';
import {mapClickLocator} from '../obsidian/taelgarverse/maps/place-draft.mjs';

const anchors=[
  {image:[41,1943],world:[6114,5650]},
  {image:[568,97],world:[6132,5461]}
];
const source={version:2,image:'regional.png',registrationPoints:anchors};
const size={width:1280,height:2048};
const block={version:2,source:'regional.map.json'};
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,`${x} differs from ${y}`);

test('full-resolution Aveil clicks, exact pins and distances share one world registration',()=>{
  const manifest=resolveMapSource(source,size);
  const config=baselineViewConfig(block,manifest,'regional.png');
  assert.deepEqual(config.crop,{x:0,y:0,...size});
  for(const {image,world} of anchors){
    assert.deepEqual(imageToWorld(config,image),world);
    assert.deepEqual(worldToImage(config,world),image);
    assert.deepEqual(mapClickLocator({lat:size.height-image[1],lng:image[0]},config,'exact'),{x:world[0],y:world[1]});
    assert.deepEqual(placeInCrop({id:'p',point:world,symbol:'dot'},config).point,world);
  }
  const nativeLength=Math.hypot(18,189),imageLength=Math.hypot(527,1846);
  near(config.measurement.xScale*imageLength,.6*nativeLength);
  near(config.measurement.yScale,config.measurement.xScale);
  const w=imageToWorld(config,[951,1507]);
  near(Math.hypot(w[0]-6202,w[1]-5590)*.6,4.47689018674);
});

test('extra control points fit a single similarity transform independently of order',()=>{
  const points=[{image:[0,0],world:[21,10]},{image:[10,0],world:[20,30]},{image:[0,10],world:[0,10]}];
  const f=fitMapRegistration(points), backwards=fitMapRegistration([...points].reverse());
  for(const key of Object.keys(f))near(f[key],backwards[key]);
  // Independently derived least-squares coefficients for these three non-exact pairs.
  near(f.a,-.05/2); near(f.b,2.025);
  for(const point of points){
    const frame={registration:f};
    const inv=worldToImage(frame,imageToWorld(frame,point.image));
    near(inv[0],point.image[0]);near(inv[1],point.image[1]);
  }
});

test('rotated crop clips pins and clicks in world space and rejects empty intersections',()=>{
  const manifest=resolveMapSource(source,size);
  const crop={x:6150,y:5540,width:20,height:20};
  const config=baselineViewConfig({...block,crop},manifest,'regional.png');
  assert.equal(config.crop.polygon.length,4);
  assert.ok(placeInCrop({point:[6152,5542],symbol:'dot'},config));
  assert.equal(placeInCrop({point:[6149,5541],symbol:'dot'},config),null);
  const [x,y]=worldToImage(config,[6149,5541]);
  assert.throws(()=>mapClickLocator({lat:size.height-y,lng:x},config,'exact'),/visible/);
  assert.throws(()=>baselineViewConfig({...block,crop:{x:6080,y:5439,width:1,height:1}},manifest,'r.png'),/intersect/);
});

test('invalid or ambiguous point registrations cannot create a map source',()=>{
  for(const points of [[],[anchors[0]],[anchors[0],anchors[0]],[anchors[0],{image:[8,9],world:anchors[0].world}],
    [anchors[0],{image:[1300,100],world:[11,15]}],[anchors[0],{image:[8,9],world:[NaN,15]}]]){
    assert.throws(()=>resolveMapSource({...source,registrationPoints:points},size),/registration/i);
  }
  assert.throws(()=>resolveMapSource({...source,sourceOffset:[0,0]},size),/either/);
});
