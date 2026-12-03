import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MAP_SCALE,resolveMapSource,coreToLatLng,latLngToCore,cropBounds,latitudeAtY,yAtLatitude,formatMapLatitude,latitudeLines,
  validateManifest,validateMapDefinition,validateCrop} from '../src/map-core.mjs';
import {routeDistance,routeArea} from '../src/map-distance.mjs';
import {cropInset} from '../src/browser/map-baseline.mjs';
import {baselineViewConfig,parseMapBlock} from '../src/map-block.mjs';
import {SQUARE_GRID,pointToSquare} from '../src/map-square-grid.mjs';

const manifest={version:2,image:'test.png',sourceOffset:[0,0],width:12000,height:10000};
const block={version:2,id:'region',source:'test.map.json'};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('map crops require two square endpoints or a native pixel rectangle',()=>{
  const square={topLeft:'15.14.26/13',bottomRight:'143.138/30'};
  const bySquare=validateMapDefinition({...block,crop:square},manifest);
  const byPixel=validateMapDefinition({...block,crop:{x:5470,y:5690,width:20,height:30}},manifest);
  assert.deepEqual(bySquare,byPixel);
  for(const topLeft of ['15.14','16.10.C.07','16.10.C.07/0000'])
    assert.throws(()=>validateMapDefinition({...block,crop:{topLeft,bottomRight:topLeft}},manifest),/Square locator/);
  assert.throws(()=>validateMapDefinition({...block,crop:{topLeft:square.topLeft}},manifest),/quoted locator strings/);
  assert.throws(()=>validateMapDefinition({...block,crop:{...square,x:0}},manifest),/either topLeft/);
  assert.throws(()=>validateMapDefinition({...block,crop:{topLeft:'360.360',bottomRight:'360.360'}},manifest),/does not intersect/);
});

test('shared map config clips mixed square locators and localizes the native origin on offset images',()=>{
  const sourceOffset=[5451,5693],source={...manifest,sourceOffset,width:100,height:100};
  const config=baselineViewConfig(parseMapBlock(`version: 2
source: test.map.json
crop:
  topLeft: '143.137'
  bottomRight: '15.14.26'
grid:
  view: atlas
  visible: true
  showCoordinates: false
`),source,'test.png');
  assert.deepEqual(config.crop,{x:0,y:0,width:29,height:27});
  assert.deepEqual(config.sourceOffset,sourceOffset);
  assert.deepEqual(config.grid.squareOrigin,[-5451,-5693]);
  assert.equal(config.grid.view,'atlas');
  assert.equal(config.grid.visible,true);
  assert.equal(config.grid.showCoordinates,false);
  assert.equal(pointToSquare(config.grid.squareOrigin,[0,0]).atlas,'15.14.26');
  assert.equal(validateMapDefinition(block,source).grid.view,'grid');
  assert.equal(validateMapDefinition(block,source).grid.visible,false);
  assert.throws(()=>validateMapDefinition({...block,grid:{view:'off'}},source),/grid.view/);
  assert.throws(()=>validateMapDefinition({...block,crop:{topLeft:143.137,bottomRight:'143.137'}},source),/quoted locator strings/);
});

test('Photoshop crops and square addresses stay fixed when an export moves or shrinks',()=>{
  const original={...block,crop:{x:2200,y:3200,width:500,height:400}};
  const before=structuredClone(original);
  for(const sourceOffset of [[2000,3000],[2100,3100]]){
    const source=resolveMapSource({...manifest,sourceOffset},{width:1200,height:1000});
    const config=validateMapDefinition(original,source);
    assert.deepEqual([config.crop.x+sourceOffset[0],config.crop.y+sourceOffset[1]],[2200,3200]);
    const point=[2500,3400],local=point.map((value,index)=>value-sourceOffset[index]);
    assert.equal(pointToSquare(config.grid.squareOrigin,local).global,pointToSquare(SQUARE_GRID.origin,point).global);
    assert.deepEqual(config.sourceOffset,sourceOffset);
  }
  const smaller=resolveMapSource({...manifest,sourceOffset:[2300,3300]},{width:200,height:200});
  assert.deepEqual(validateMapDefinition(original,smaller).crop,{x:0,y:0,width:200,height:200});
  assert.deepEqual(original,before,'display clipping never rewrites the saved rectangle');
  assert.throws(()=>validateMapDefinition({...block,crop:{x:100,y:100,width:20,height:20}},smaller),/does not intersect/);
});

test('canonical coordinates and measurements do not change for nonzero crops',()=>{
  const options=validateMapDefinition(block,manifest).measurement;
  assert.deepEqual(options,{unit:'miles',xScale:0.6,yScale:0.6});
  for(const crop of [{x:0,y:0,width:12000,height:10000},{x:2500,y:3000,width:1000,height:1500},{x:8000,y:1500,width:3000,height:2500}]){
    const p=[crop.x+50,crop.y+50],toPoint=p=>{const [lat,lng]=coreToLatLng(p,10000);return {lat,lng};};
    assert.deepEqual(latLngToCore(coreToLatLng(p,10000),10000),p);
    assert.deepEqual(cropBounds(crop,10000),[[10000-crop.y-crop.height,crop.x],[10000-crop.y,crop.x+crop.width]]);
    near(routeDistance([toPoint(p),toPoint([p[0]+100,p[1]])],options),60);
    near(routeDistance([toPoint(p),toPoint([p[0],p[1]+100])],options),60);
    near(routeDistance([toPoint(p),toPoint([p[0]+30,p[1]+40])],options),30);
    near(routeArea([p,[p[0]+100,p[1]],[p[0]+100,p[1]+100],[p[0],p[1]+100],p].map(toPoint),options),3600);
  }
});

test('signed latitude and native Photoshop Y round-trip at full precision',()=>{
  for(const [degrees,y,label] of [[0,11199.5,'0°'],[23.5,7909.5,'23.5° N'],[66.5,1889.5,'66.5° N'],[-5,11899.5,'5.0° S']]){
    assert.equal(yAtLatitude(degrees),y);
    assert.equal(latitudeAtY(y),degrees);
    assert.equal(formatMapLatitude(y),label);
  }
  for(const y of [0,5427.1234,14399.75])near(yAtLatitude(latitudeAtY(y)),y);
  assert.equal(formatMapLatitude(11200),'0°');
  const crop={x:20,y:100,width:40,height:700},sourceY=7199.5;
  assert.deepEqual(latitudeLines(crop,sourceY,'major'),[[[20,710],[60,710]]]);
  assert.deepEqual(latitudeLines(crop,sourceY,'minor'),[[[20,500],[60,500]]]);
});

test('manifest/frame and calibration errors fail instead of using saved geometry',()=>{
  assert.equal(validateManifest(manifest),manifest);
  for(const mutate of [m=>m.version=1,m=>m.image='https://example.com/map.png',m=>m.image='../map.png',
    m=>m.sourceOffset=[NaN,10],m=>m.sourceOffset=[1e30,0],m=>m.sourceOffset=[-1,0],m=>m.sourceOffset=[.5,0]]){
    const value=structuredClone(manifest);mutate(value);assert.throws(()=>validateManifest(value));
  }
  for(const size of [{width:Infinity,height:10},{width:0,height:10},{width:50000,height:50000}])assert.throws(()=>resolveMapSource(manifest,size),/dimensions/);
  assert.throws(()=>validateMapDefinition({...block,coordinateFrame:'old-frame'},manifest),/Old coordinateFrame/);
  for(const key of ['image','bounds','calibration','unit','scale','lat','long'])assert.throws(()=>validateMapDefinition({...block,[key]:1},manifest),/inherit/);
  assert.throws(()=>validateMapDefinition({...block,grid:{visible:'yes'}},manifest),/boolean/);
  assert.throws(()=>validateMapDefinition({...block,crop:null},manifest),/Crop/);
  assert.equal(validateMapDefinition({...block,overlays:[{old:'mask'}]},manifest).overlays,undefined);
  const first=validateMapDefinition(block,manifest),second=validateMapDefinition(block,manifest);
  first.grid.squareOrigin[0]=-1;
  first.sourceOffset[0]=1;
  assert.equal(second.grid.squareOrigin[0],0);
  assert.equal(second.sourceOffset[0],0);
  assert.equal(manifest.sourceOffset[0],0);
});

test('crop validation rejects accidental exposure or stretching beyond the core',()=>{
  for(const value of [{x:-1,y:0,width:50,height:50},{x:0,y:0,width:0,height:50},
    {x:11000,y:0,width:2000,height:50},{x:0,y:9900,width:50,height:101},{x:0,y:0,width:Infinity,height:50}]){
    assert.throws(()=>validateCrop(value,manifest));
  }
  assert.deepEqual(validateMapDefinition(block,manifest).crop,{x:0,y:0,width:12000,height:10000});
  assert.equal(cropInset({x:25,y:20,width:50,height:60},{x:0,y:0,width:100,height:100}),'inset(20% 25% 20% 25%)');
});

test('recipe defaults are explicit layer decisions; geometry lives in shared code',()=>{
  const recipe=JSON.parse(readFileSync(new URL('../scripts/map-export/taelgar-core.recipe.json',import.meta.url)));
  assert.deepEqual(Object.keys(recipe),['layers']);
  assert.deepEqual(MAP_SCALE,{milesPerPixel:.6});
  assert.equal(recipe.layers['/hex-grid/hex-grid'],false);assert.equal(recipe.layers['/hex-labels/text-3x3'],false);
  for(const [path,included] of Object.entries(recipe.layers))if(path==='/latitude' || path.startsWith('/latitude/'))assert.equal(included,false,path);
  for(const key of ['/points-of-interest/roads','/points-of-interest/locations','/points-of-interest/volcanos'])assert.equal(recipe.layers[key],false);
  for(const key of ['/rivers/rivers','/forest'])assert.equal(recipe.layers[key],true);
});
