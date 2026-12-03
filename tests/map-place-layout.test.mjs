import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutPlaceLabels} from '../src/browser/map-place-layout.mjs';

const bounds={minX:0,minY:0,maxX:300,maxY:180};
const centered=(id,x,y)=>({id,anchor:{x,y},width:60,height:20});

test('standalone names start centered and are suppressed when substantially blocked, in supplied importance order',()=>{
  const labels=[centered('world',150,70),centered('local',175,70),centered('outside',20,60)];
  assert.deepEqual(layoutPlaceLabels(labels,[],bounds).map(({id,left,top})=>[id,left,top]),[['world',-30,-10]]);
});

test('standalone names can move a few screen pixels to resolve a slight collision',()=>{
  const labels=[centered('world',150,70),centered('slight',212,70)];
  assert.deepEqual(layoutPlaceLabels(labels,[],bounds).map(({id,left,top})=>[id,left,top]),[
    ['world',-30,-10],['slight',-27,-10],
  ]);
});

test('pin names try another nearby position when their preferred position is occupied',()=>{
  const labels=[centered('square',150,70),{...centered('pin',100,70),atPin:true,pinWidth:18,pinHeight:18}];
  const pins=[{anchor:{x:100,y:70},width:18,height:18}];
  const placed=layoutPlaceLabels(labels,pins,bounds);
  assert.deepEqual(placed.map(({id,left,top})=>[id,left,top]),[['square',-30,-10],['pin',-76,-10]]);
});
