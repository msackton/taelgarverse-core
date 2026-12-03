import test from 'node:test';
import assert from 'node:assert/strict';
import {mapPlaceIdentity, parsePoiSymbols, placeForMap, placeInCrop, resolvePoiSymbol} from '../src/map-place.mjs';

const rules = 'default: {world: triangle, regional: triangle, local: triangle, detail: triangle}\nbyType:\n  settlement: {world: square, regional: square, local: dot, detail: dot}';
const defaults = parsePoiSymbols(rules);
const town = {id:'Town.md',name:'Town',typeOf:'settlement'};

test('automatic symbols use authored importance and partial byType overrides', () => {
  for (const [tier, symbol] of Object.entries(defaults.byType.settlement)) {
    assert.equal(resolvePoiSymbol('auto','settlement',tier,defaults),symbol);
    assert.equal(resolvePoiSymbol('auto','spring',tier,defaults),'triangle');
  }
  const partial = parsePoiSymbols(rules.replace('regional: square, local: dot, detail: dot','local: gate'));
  assert.equal(resolvePoiSymbol('auto','settlement','detail',partial),'triangle');
  assert.equal(resolvePoiSymbol('gate','settlement','detail',null),'gate');
  assert.equal(resolvePoiSymbol('auto','settlement','world',null),null);
  assert.equal(resolvePoiSymbol(undefined,'settlement','world',defaults),null);
  for (const bad of [rules.replace('local: triangle, ',''),rules.replace('dot','rectangle'),rules.replace('world: square','overview: square')])
    assert.throws(() => parsePoiSymbols(bad));
});

test('only visible components are emitted, with separate world anchors for labels and exact pins', () => {
  const crop = {sourceOffset:[100,200],crop:{x:10,y:20,width:30,height:40}};
  const locator = {x:110,y:220};
  assert.equal(placeForMap(town,{locator},defaults),null);
  const pin = placeForMap(town,{locator,symbol:'auto',label:true},defaults);
  assert.deepEqual(pin,{id:'Town.md',name:'Town',importance:'local',point:[110,220],symbol:'dot',labelPoint:[110,220],labelAtPin:true});
  assert.deepEqual(placeInCrop(pin,crop),pin);
  const farLabel = placeForMap(town,{locator,symbol:'gate',label:{at:{x:140,y:220}}},defaults);
  assert.equal(placeInCrop(farLabel,crop).labelPoint,undefined);
  const nearbyLabel = placeForMap(town,{locator:{x:110,y:260},symbol:'gate',label:{at:locator}},defaults);
  assert.equal(placeInCrop(nearbyLabel,crop).point,undefined);
  assert.deepEqual(placeInCrop(nearbyLabel,crop).labelPoint,[110,220]);
  const square = placeForMap(town,{label:{at:'01.01.11/03'}},defaults);
  assert.equal(square.point,undefined);
  assert.deepEqual(square.labelPoint,[75,45]);
  assert.equal(placeInCrop(square,crop),null);
  assert.deepEqual(mapPlaceIdentity('Other/Town.md',{tags:['#place'],typeOf:'settlement'}),{...town,id:'Other/Town.md'});
  assert.equal(mapPlaceIdentity('Town.md',{typeOf:'settlement'}),null);
});
