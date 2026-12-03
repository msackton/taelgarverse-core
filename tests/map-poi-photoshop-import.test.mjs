import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';
import {MAP_IMPORTANCE} from '../src/map-importance.mjs';
import {MAP_SYMBOLS} from '../src/map-symbols.mjs';

const scriptUrl = new URL('../scripts/map-export/refresh_pois.jsx', import.meta.url);
const script = await readFile(scriptUrl, 'utf8');
const canvas = {width: 14400, height: 14400};
const envelope = {version: 1, map: 'world', coordinateSpace: 'photoshop-canvas-pixels', canvas, pins: []};
const pin = {id: 'Places/City.md', x: 4321.5, y: 3210.25, symbol: 'square', importance: 'world'};
const serialized = (...pins) => JSON.stringify({...envelope, pins});
const tierNames = MAP_IMPORTANCE.map(({value}) => value[0].toUpperCase() + value.slice(1));

function importer(context = {}) {
  function File() { this.parent = {parent: {parent: {fsName: '/core'}}}; }
  const sandbox = {
    File,
    $: {fileName: scriptUrl.pathname},
    TaelgarPoiRefreshLibraryOnly: true,
    ...context,
  };
  vm.runInNewContext(script, sandbox);
  return sandbox.TaelgarPoiRefresh;
}

function file(contents) {
  return {
    open(mode) { assert.equal(mode, 'r'); return true; },
    read() { assert.equal(this.encoding, 'UTF-8'); return contents; },
    close() {},
  };
}

test('the Photoshop consumer uses ES3 syntax and parses real UTF-8 export records', () => {
  parse(script, {ecmaVersion: 3, allowReserved: false});
  const {parseExport} = importer();
  const authored = MAP_SYMBOLS.map(({value}, i) => ({
    ...pin,
    id: `Places/Taëlgar/“City” ${i} 漢字 \" \\ \t.md`,
    symbol: value,
    x: i === 0 ? 0 : 123.5,
    y: i === 0 ? 14399.875 : 456.125,
    importance: MAP_IMPORTANCE[i % MAP_IMPORTANCE.length].value,
  }));
  const text = serialized(...authored).replace('漢', '\\u6f22').replace('14399.875', '1.4399875e4');
  assert.equal(JSON.stringify(parseExport('\uFEFF' + text + '\r\n')), serialized(...authored));
  assert.equal(parseExport(serialized()).pins.length, 0);
});

test('the Photoshop consumer rejects the wrong frame, unsupported pins and malformed JSON', () => {
  const {parseExport} = importer();
  for (const metadata of [
    {version: '1'}, {map: 'region'}, {coordinateSpace: 'crop-pixels'},
    {canvas: {width: 14400, height: 7200}}, {pins: {}},
  ]) {
    assert.throws(() => parseExport(JSON.stringify({...envelope, ...metadata})), /version 1 POI export/);
  }
  for (const changes of [
    {x: 14400}, {x: -0.25}, {x: '50'}, {y: null}, {importance: 'World'},
    {symbol: 'auto'}, {symbol: '../square'}, {symbol: 'toString'}, {id: ' '},
  ]) {
    assert.throws(() => parseExport(serialized({...pin, ...changes})), /Invalid POI at entry 1/);
  }
  assert.throws(() => parseExport(serialized(pin).replace('4321.5', '1e400')), /Invalid POI at entry 1/);
  assert.throws(() => parseExport(serialized(pin, pin)), /Duplicate POI/);
  for (const text of [
    serialized() + ' false',
    serialized().replace('\"pins\":[]', '\"pins\":[{},]'),
    serialized().replace('\"version\":1', '\"version\":1,\"version\":0'),
    serialized().replace('\"version\":1', '\"__proto__\":{},\"version\":1'),
    serialized(pin).replace('4321.5', '1.'),
    serialized(pin).replace('4321.5', 'app.activeDocument.remove()'),
  ]) {
    assert.throws(() => parseExport(text), /Invalid POI export JSON/);
  }
});

test('a same-named group with artist replacements is rejected before opening or changing artwork', () => {
  const group = {
    id: 4,
    name: 'Taelgar POIs (Obsidian)',
    typename: 'LayerSet',
    layers: tierNames.map((name, i) => ({id: i + 5, name, typename: 'ArtLayer', kind: 'normal'})),
  };
  const dimension = {as: units => units === 'px' ? 14400 : 0};
  const document = {
    width: dimension,
    height: dimension,
    mode: 'RGB',
    layers: [group],
    xmpMetadata: {rawData: 'document metadata'},
    suspendHistory() { assert.fail('The document was modified despite a layer ownership conflict'); },
  };
  const app = {
    documents: [document],
    activeDocument: document,
    displayDialogs: 'all',
    preferences: {rulerUnits: 'inches'},
    open() { assert.fail('Symbol artwork was opened despite a layer ownership conflict'); },
  };
  let signature = null;
  class XMPMeta {
    static registerNamespace() {}
    constructor(raw) { assert.equal(raw, 'document metadata'); }
    getProperty(namespace, property) {
      assert.equal(namespace, 'https://taelgar.org/ns/photoshop-poi/1.0/');
      assert.equal(property, 'generatedLayerIds');
      return signature === null ? undefined : {value: signature};
    }
  }
  const {run} = importer({
    app,
    DialogModes: {NO: 'none'},
    Units: {PIXELS: 'pixels'},
    DocumentMode: {RGB: 'RGB'},
    LayerKind: {NORMAL: 'normal'},
    ExternalObject: {AdobeXMPScript: {}},
    XMPMeta,
  });

  assert.throws(() => run(file(serialized(pin))), /conflicting or changed/);
  assert.equal(app.preferences.rulerUnits, 'inches');
  assert.equal(app.displayDialogs, 'all');

  signature = ['v1', group.id, ...group.layers.map(layer => layer.id)].join(':');
  group.layers[1].id = 100; // Same name and layer kind, different Photoshop identity.
  assert.throws(() => run(file(serialized(pin))), /conflicting or changed/);
  assert.equal(group.layers[1].id, 100);

  group.name = 'Renamed POI artwork';
  assert.throws(() => run(file(serialized(pin))), /Restore the top-level/);
});

test('empty refresh restores tier and group visibility after Photoshop moves and selects layers', () => {
  const dimension = {as: () => 14400};
  const group = {id: 4, name: 'Taelgar POIs (Obsidian)', typename: 'LayerSet', visible: false};
  group.layers = tierNames.map((name, i) => ({
    id: i + 5,
    name,
    typename: 'ArtLayer',
    kind: 'normal',
    visible: name !== 'World',
    remove() { group.layers.splice(group.layers.indexOf(this), 1); },
  }));
  const oldLayers = [...group.layers];
  const storedSignature = ['v1', group.id, ...oldLayers.map(layer => layer.id)].join(':');
  let signature = storedSignature, selected = oldLayers[0], nextId = 20, refresh;
  const staging = {
    artLayers: {
      add() {
        return {
          id: nextId++,
          typename: 'ArtLayer',
          kind: 'normal',
          visible: true,
          move(target, placement) {
            assert.equal(placement, 'before');
            group.layers.splice(group.layers.indexOf(target), 0, this);
            this.visible = group.visible = true;
          },
        };
      },
    },
    remove() {},
  };
  const document = {
    width: dimension,
    height: dimension,
    mode: 'RGB',
    layers: [group],
    layerSets: {add: () => staging},
    xmpMetadata: {rawData: signature},
    get activeLayer() { return selected; },
    set activeLayer(layer) { selected = layer; layer.visible = true; },
    suspendHistory() { refresh.refreshInHistory(); },
  };
  class XMPMeta {
    static registerNamespace() {}
    constructor(raw) { this.signature = raw; }
    getProperty() { return {value: this.signature}; }
    setProperty(_namespace, _property, value) { signature = this.signature = value; }
    serialize() { return signature; }
  }
  const app = {
    documents: [document],
    activeDocument: document,
    preferences: {rulerUnits: 'inches'},
  };
  refresh = importer({
    app,
    DialogModes: {NO: 'none'},
    Units: {PIXELS: 'pixels'},
    DocumentMode: {RGB: 'RGB'},
    LayerKind: {NORMAL: 'normal'},
    ElementPlacement: {PLACEBEFORE: 'before'},
    ExternalObject: {AdobeXMPScript: {}},
    XMPMeta,
  });

  assert.equal(refresh.run(file(serialized())), 0);
  assert.equal(selected, group.layers[0]);
  assert.equal(group.visible, false);
  assert.deepEqual(group.layers.map(layer => layer.name), tierNames);
  assert.deepEqual(group.layers.map(layer => layer.visible), [false, true, true, true, true, true]);
  assert.notEqual(signature, storedSignature);
  assert.equal(signature, ['v1', group.id, ...group.layers.map(layer => layer.id)].join(':'));
});
