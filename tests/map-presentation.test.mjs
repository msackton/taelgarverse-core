import test from 'node:test';
import assert from 'node:assert/strict';
import {mapMarkersInCrop,validateMapDefinition} from '../src/map-core.mjs';
import {validateMapFocus,validateMapNumberedMarkers} from '../src/map-presentation.mjs';

const focus = {outline: [[110, 210], [310, 210], [310, 410], [110, 410]], featherPx: 24, outsideFade: 80};
const manifest = {version: 2, image: 'core.png', width: 300, height: 300, sourceOffset: [100, 200]};
const block = {version: 2, source: 'core.map.json'};

test('validates simple focus contours without requiring a particular winding or a minimum feather', () => {
  assert.deepEqual(validateMapFocus(focus), focus);
  const reversed = {outline: [...focus.outline].reverse(), featherPx: 0, outsideFade: 100};
  assert.deepEqual(validateMapFocus(reversed), reversed);
  assert.deepEqual(validateMapFocus({...focus, outsideFade: 0}), {...focus, outsideFade: 0});
  for (const outline of [
    [[100, 200], [200, 300], [100, 300], [200, 200]], // crossing
    [[100, 200], [200, 200], [200, 300], [150, 200], [100, 300]], // touching
    [[100, 200], [300, 200], [150, 200], [200, 300]], // retracing
    [[100, 200], [200, 200], [300, 200]],
    [...focus.outline, focus.outline[0]], // explicit closure
    [[100, 200], [200, 200], [200, Infinity]],
  ]) assert.throws(() => validateMapFocus({...focus, outline}), /Focus outline/);
  assert.throws(() => validateMapFocus({...focus, featherPx: -1}), /featherPx/);
  assert.throws(() => validateMapFocus({...focus, outsideFade: 101}), /outsideFade/);
});

test('keeps presentation in native Photoshop coordinates and filters markers only by the selected crop', () => {
  const numberedMarkers = [
    {number: 4, at: {x: 110, y: 220}, text: '<b>Cliffs</b>'},
    {number: 9, at: {x: 220, y: 220}},
    {number: 12, at: {x: 105, y: 220}, text: 'Marsh'},
  ];
  const definition = {...block, focus, numberedMarkers, showKey: true};
  const full = validateMapDefinition(definition, manifest);
  assert.deepEqual(full.focus, focus);
  assert.deepEqual(full.numberedMarkers, numberedMarkers);
  assert.deepEqual(mapMarkersInCrop(full), numberedMarkers);
  const inset = validateMapDefinition({...definition, crop: {x: 110, y: 220, width: 110, height: 100}}, manifest);
  assert.deepEqual(inset.crop, {x: 10, y: 20, width: 110, height: 100});
  assert.deepEqual(mapMarkersInCrop(inset), [numberedMarkers[0]], 'right edge is outside and top left is inside');
  assert.deepEqual(inset.focus, focus);
  assert.deepEqual(inset.numberedMarkers, numberedMarkers);
  assert.equal(inset.showKey, true);
  assert.throws(() => validateMapDefinition({...block, showKey: 'yes'}, manifest), /showKey/);
  assert.throws(() => validateMapNumberedMarkers([numberedMarkers[0], numberedMarkers[0]]), /Duplicate/);
  for (const number of [0, -1, 1.5, '1', 2 ** 53]) {
    assert.throws(() => validateMapNumberedMarkers([{...numberedMarkers[0], number}]), /positive whole number/);
  }
  assert.throws(() => validateMapNumberedMarkers([{...numberedMarkers[0], at: {x: -1, y: 2}}]), /Photoshop/);
  assert.throws(() => validateMapNumberedMarkers([{...numberedMarkers[0], text: ['no']}]), /plain text/);
});
