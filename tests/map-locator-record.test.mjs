import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {captureMapRecord,parseMapRecord,parseMapRecordV2,readMapRecord,patchWorldLocation,selectWorldLocation} from '../src/map-locator-record.mjs';
import {routeConnections} from '../src/place-routes.mjs';

const fixtures=JSON.parse(readFileSync(new URL('./fixtures/map-locator-records.json',import.meta.url),'utf8'));
for(const fixture of fixtures){
  test(fixture.name,()=>{
    const record=readMapRecord(fixture.source);
    assert.equal(record?.version,fixture.version);
    assert.deepEqual(selectWorldLocation(record)?.locator,fixture.worldLocator);
    if(record?.version===2){
      const fromJson=JSON.parse(JSON.stringify(record));
      assert.deepEqual(selectWorldLocation(fromJson),selectWorldLocation(record));
    }
    if(fixture.targets)assert.deepEqual(routeConnections(fixture.source).map(({target})=>target),fixture.targets);
  });
}

test('fast reads keep marker case and surrounding whitespace permissive',()=>{
  const text='%%^ \t\u00a0mEtAdAtA:mAp:V2  %%\nlocations: [{map: world, locator: {x: 8, y: 12}}]\n%%^End%%';
  assert.deepEqual(readMapRecord(text),parseMapRecord(text));
  assert.deepEqual(selectWorldLocation(readMapRecord(text)).locator,{x:8,y:12});
  assert.equal(readMapRecord('Ordinary prose mentioning Metadata:map.'),null);
});

test('fast reads skip notes without map markers while strict operations still check note structure',()=>{
  const text='---\nname: Unclosed frontmatter\n';
  const guard=captureMapRecord('No saved map record.');
  assert.equal(readMapRecord(text),null);
  assert.throws(()=>parseMapRecord(text),/unclosed frontmatter/);
  assert.throws(()=>captureMapRecord(text),/unclosed frontmatter/);
  assert.throws(()=>patchWorldLocation(text,guard,{locator:{x:8,y:12}}),/unclosed frontmatter/);
});

test('strict v2 reads keep masked openings and skip malformed legacy-only records',()=>{
  const v2='%%^<!-- placed here -->Metadata:map:v2%%\nlocations: [{map: world, locator: {x: 8, y: 12}, symbol: dot}]\n%%^End%%';
  assert.deepEqual(parseMapRecordV2(v2),parseMapRecord(v2));
  for(const example of ['`<!--`','~~~markdown\n<!--\n~~~']){
    assert.deepEqual(parseMapRecordV2(example+'\n'+v2),parseMapRecordV2(v2));
    assert.deepEqual(parseMapRecord(example+'\n'+v2),parseMapRecord(v2));
    assert.throws(()=>parseMapRecordV2(example+'\n'+v2.replace('%%^End%%','')), /unterminated/);
  }
  assert.throws(()=>parseMapRecordV2(v2.replace('x: 8','x: 14400')), /finite on-map/);
  assert.throws(()=>parseMapRecordV2(v2.replace('%%^End%%','')), /unterminated/);
  const example='\n```markdown\n'+v2+'\n```';
  const legacy='%%^Metadata:map:v1%%\nlocations: [{map: world, locator: [broken';
  assert.equal(parseMapRecordV2(legacy+'\n%%^End%%'+example),null);
  assert.equal(parseMapRecordV2(legacy+example),null);
  assert.throws(()=>parseMapRecordV2(legacy+'\n'+v2), /nested structured block/);
});

test('new world metadata goes before Lint and leaves the note and line endings intact',()=>{
  const before='\uFEFF---\r\nname: Test\r\n---\r\n\r\nA note.\r\n\r\n';
  const lint='%%^Lint%%\r\n- [ ] Open item\r\n%%^End%%\r\n';
  const text=before+lint;
  const patch=patchWorldLocation(text,captureMapRecord(text),{locator:{x:8,y:12},symbol:'auto'});
  assert.equal(patch.from,before.length);
  assert.equal(patch.to,patch.from);
  assert.equal(patch.text,before+patch.replacement+lint);
  assert.ok(!/(?<!\r)\n/.test(patch.text));
  assert.ok(patch.text.includes('locations:\r\n  - map: world\r\n    locator: {x: 8, y: 12}\r\n    symbol: auto\r\n'));
  assert.deepEqual(patch.location,{map:'world',locator:{x:8,y:12},importance:'local',symbol:'auto'});
});

test('world placement never reads or overwrites a proposed map inside Lint',()=>{
  const lint='%%^Lint%%\n%%^Metadata:map:v2%%\nlocations: [{map: world, locator: {x: 1, y: 2}}]\n%%^End%%\n%%^End%%\n';
  const source='Article.\n\n'+lint;
  assert.equal(parseMapRecordV2(source),null);
  const first=patchWorldLocation(source,captureMapRecord(source),{locator:{x:8,y:12}});
  const second=patchWorldLocation(first.text,first.guard,{locator:{x:10,y:14}});
  assert.ok(first.text.endsWith(lint) && second.text.endsWith(lint));
  assert.deepEqual(selectWorldLocation(parseMapRecordV2(second.text)).locator,{x:10,y:14});
  assert.throws(()=>captureMapRecord(source.slice(0,-10)),/unterminated/);
});

test('existing body patches preserve endpoints, other entries, and comments byte for byte',()=>{
  const text='%%^Metadata:map:v2%%\nlocations:\n'+
    '  - map: world\n    locator:\n      x: 5.25 # coordinate\n      y: 6.5\n'+
    '    label: {at: "002.002"} # offset\n    endpoints: [{feature: North, locator: {x: 30,y: 5}}, {feature: South}]\n'+
    '  # other map\n  - {map: local, locator: {x: 0,y: 1}} # overview\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{locator:{x:9,y:6.5}});
  assert.equal(patch.text,text.replace('x: 5.25 #','x: 9 #'));
  assert.deepEqual(patch.location.endpoints,[{feature:'North',locator:{x:30,y:5}},{feature:'South'}]);
  assert.deepEqual(patch.location.label,{at:'002.002'});
  assert.deepEqual(patchWorldLocation(patch.text,patch.guard,{importance:'world'}).location.locator,{x:9,y:6.5});
});

test('flow entries support additions and simultaneous removals',()=>{
  const first='%%^Metadata:map:v2%%\nlocations: [{symbol: auto, label: true, map: world, locator: {x: 5, y: 6},}, {map: local},]\n%%^End%%';
  const patch=patchWorldLocation(first,captureMapRecord(first),{symbol:null,label:null,importance:'world'});
  assert.deepEqual(patch.location,{map:'world',importance:'world',locator:{x:5,y:6}});
  assert.ok(patch.text.includes('{map: local},]'));
  const second='%%^Metadata:map:v2%%\nlocations: [{map: local},]\n%%^End%%';
  const added=patchWorldLocation(second,captureMapRecord(second),{label:{at:'002.002'}});
  assert.deepEqual(added.location,{map:'world',importance:'local',label:{at:'002.002'}});
});

test('an explicit move compacts a plain multiline locator and label while preserving other entries',()=>{
  const text='%%^Metadata:map:v2%%\nlocations:\n'+
    '  - map: world\n    locator:\n      x: 5360\n      y: 6890\n'+
    '    label:\n      at:\n        x: 5400\n        y: 6900\n'+
    '    symbol: "auto"\n  - {map: local, locator: {x: 0,y: 1}}\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{locator:{x:5370,y:6890},label:{at:'01.01.11'}});
  assert.equal(patch.text,text.replace('locator:\n      x: 5360\n      y: 6890','locator: {x: 5370, y: 6890}')
    .replace('label:\n      at:\n        x: 5400\n        y: 6900','label: {at: "01.01.11"}'));
  assert.deepEqual(patch.location.label,{at:'01.01.11'});
});

test('an existing flow entry keeps its surrounding layout and formats edited coordinates as YAML',()=>{
  const text='%%^Metadata:map:v2%%\nlocations: [{map: world, locator: {"x":5360,"y":6890}}, {map: local}]\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{locator:{x:5370,y:6890}});
  assert.equal(patch.text,text.replace('{"x":5360,"y":6890}','{x: 5370, y: 6890}'));
});

test('adding a new world entry to a block list keeps its main fields on separate lines',()=>{
  const text='%%^Metadata:map:v2%%\nlocations:\n  - {map: local, locator: {x: 0,y: 1}}\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{label:{at:{x:5370,y:6890}}});
  assert.equal(patch.text,text.replace('%%^End%%','  - map: world\n    label: {at: {x: 5370, y: 6890}}\n%%^End%%'));
});

test('an empty or semantically unchanged patch leaves old formatting byte for byte',()=>{
  const text='%%^Metadata:map:v2%%\nlocations:\n  - map: world\n    locator:\n      y: 6890\n      x: 5370\n%%^End%%';
  const guard=captureMapRecord(text);
  assert.equal(patchWorldLocation(text,guard,{}).text,text);
  assert.equal(patchWorldLocation(text,guard,{locator:{x:5370,y:6890}}).text,text);
});

test('placement can fill a blank locator and add a symbol without displacing comments',()=>{
  for(const text of [
    '%%^Metadata:map:v2%%\nlocations:\n  - map: world\n    locator: # awaiting placement\n%%^End%%',
    '%%^Metadata:map:v2%%\nlocations: [{map: world, locator:}]\n%%^End%%',
    '%%^Metadata:map:v2%%\nlocations: [{map: world, locator: null}]\n%%^End%%',
  ]){
    const guard=captureMapRecord(text);
    assert.equal(guard.location.locator,undefined);
    const patch=patchWorldLocation(text,guard,{locator:{x:8,y:12},symbol:'auto'});
    assert.deepEqual(patch.location,{map:'world',importance:'local',locator:{x:8,y:12},symbol:'auto'});
    if(text.includes('#'))assert.ok(patch.text.includes('locator: {x: 8, y: 12} # awaiting placement'));
  }
});

test('moving nested flow coordinates preserves their comments and other fields byte for byte',()=>{
  const text='%%^Metadata:map:v2%%\nlocations: [{map: world,\n'+
    '  label: {at: {x: 20, # surveyed from the bridge\n    y: 25}},\n'+
    '  locator: {x: 10, # original authority\n    y: 15}, # location note\n'+
    '  importance: local}, {map: regional}]\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{
    label:{at:{x:22,y:25}},locator:{x:10,y:18},importance:'world',
  });
  assert.equal(patch.text,text.replace('x: 20','x: 22').replace('y: 15','y: 18').replace('importance: local','importance: world'));
  assert.deepEqual(patch.location,{map:'world',importance:'world',locator:{x:10,y:18},label:{at:{x:22,y:25}}});
});

test('block rewrites preserve key separator comments, trailing comments, and neighboring fields',()=>{
  const text='%%^Metadata:map:v2%%\r\nlocations:\r\n'+
    '  - map: world\r\n'+
    '    locator: # approximate after survey\r\n      # method note\r\n      x: 10\r\n      y: 15\r\n'+
    '    label: {at: "002.002"} # name placement\r\n'+
    '    importance: regional # display tier\r\n'+
    '  - {map: local}\r\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{locator:'001.001',label:true,importance:'detail'});
  assert.equal(patch.text,text.replace('locator: #','locator: "001.001" #')
    .replace('      x: 10\r\n      y: 15\r\n','')
    .replace('{at: "002.002"} #','true #').replace('regional #','detail #'));
  assert.deepEqual(patch.location,{map:'world',locator:'001.001',label:true,importance:'detail'});
});

test('destructive edits with enclosed comments give manual guidance before a multi-field patch is returned',()=>{
  for(const value of [
    '    label: {at: {x: 20, # surveyed from the bridge\n      y: 25}}\n',
    '    label:\n      at:\n        x: 20\n        y: 25 # surveyed from the bridge\n',
  ]){
    const text='%%^Metadata:map:v2%%\nlocations:\n  - map: world\n    locator: {x: 10, y: 15}\n'+value+'%%^End%%';
    const guard=captureMapRecord(text);
    assert.throws(()=>patchWorldLocation(text,guard,{importance:'world',label:null}),/label.*YAML comment.*outside the field/);
    assert.throws(()=>patchWorldLocation(text,guard,{importance:'world',label:{at:'002.002'}}),/label\.at.*YAML comment.*outside the field/);
    const patch=patchWorldLocation(text,guard,{label:{at:{x:21,y:25}}});
    assert.equal(patch.text,text.replace('x: 20','x: 21'));
  }
  const text='%%^Metadata:map:v2%%\nlocations: [{map: world, locator: {x: 10, # original authority\n y: 15}}]\n%%^End%%';
  assert.throws(()=>patchWorldLocation(text,captureMapRecord(text),{locator:'001.001'}),/locator.*YAML comment.*outside the field/);
});

test('legacy upgrade preserves unresolved strings without creating a false location',()=>{
  const historic="  - {map: world, locator: '13.06.B.82'} # map of record";
  const other="  - {map: regional, locator: 'Old source'}";
  const text=['%%^Metadata:map:v1%%','locations:',historic,other,'%%^End%%'].join('\n');
  const patch=patchWorldLocation(text,captureMapRecord(text),{label:{at:{x:8,y:12}}});
  assert.deepEqual(patch.location,{map:'world',importance:'local',label:{at:{x:8,y:12}}});
  assert.ok(patch.text.includes('  - map: world\n    label: {at: {x: 8, y: 12}}\n'));
  assert.ok(patch.text.includes('# '+historic));
  assert.ok(patch.text.includes('# '+other));
  assert.deepEqual(patch.guard.record.locations[1],{map:'regional',importance:'local'});
});

test('legacy road endpoints stay endpoints when upgrading an explicit world locator',()=>{
  const legacy=fixtures.find(fixture=>fixture.name==='v1 named route endpoints stay relationships only').source;
  const patch=patchWorldLocation(legacy,captureMapRecord(legacy),{locator:{x:10,y:20}});
  assert.deepEqual(patch.location.locator,{x:10,y:20});
  assert.ok(patch.text.includes('    locator: {x: 10, y: 20}\n    endpoints:\n'+
    '      - {role: source, feature: Mountain, locator: "002.002"}\n'+
    '      - {role: outlet, feature: Lake, locator: "01.01.11/23"}\n'));
  assert.deepEqual(patch.location.endpoints,[{role:'source',feature:'Mountain',locator:'002.002'},
    {role:'outlet',feature:'Lake',locator:'01.01.11/23'}]);
});

test('endpoint patches preserve the other map, end, features, label and survey comments',()=>{
  const text=['---','typeOf: waterway','---','%%^Metadata:map:v2%%','locations:',
    '  - {map: other}', '  - map: world','    label: {at: "002.002", angle: -30}',
    '    endpoints:', '      - {role: outlet, feature: Lake, locator: "005.005"} # surveyed',
    '      - role: source','        feature: Mountain # first report','%%^End%%'].join('\r\n');
  const guard=captureMapRecord(text);
  const first=patchWorldLocation(text,guard,{endpointLocators:{1:{x:1,y:2}}});
  assert.equal(first.text,text.replace('first report\r\n','first report\r\n        locator: {x: 1, y: 2}\r\n'));
  const second=patchWorldLocation(first.text,first.guard,{endpointLocators:{0:'005.005/01',1:{x:3,y:4}},importance:'world'});
  assert.deepEqual(second.location,{...first.location,importance:'world',endpoints:[
    {role:'outlet',feature:'Lake',locator:'005.005/01'},{role:'source',feature:'Mountain',locator:{x:3,y:4}}]});
  assert.throws(()=>patchWorldLocation(second.text,guard,{endpointLocators:{0:'005.005'}}),/metadata changed/);
});

test('incomplete route saves work in new, existing, and legacy map records',()=>{
  const base='---\ntypeOf: road\n---\n';
  const record=body=>'%%^Metadata:map:v2%%\nlocations: '+body+'\n%%^End%%';
  const expected=[{},{locator:'001.001'}];
  for(const body of ['',record('[{map: other}]'),record('[{map: world}]'),record('[{map: world, endpoints: [{}, {}]}]')]){
    const text=base+body,patch=patchWorldLocation(text,captureMapRecord(text),{endpointLocators:{1:'001.001'}});
    assert.deepEqual(patch.location.endpoints,expected);
    assert.equal(patch.location.locator,undefined);
  }
  const text=base+'%%^Metadata:map:v1%%\nlocations: [{map: world, feature: East, locator: "12.11.C24"}, {map: world, feature: West, locator: "005.005"}]\n%%^End%%';
  const patch=patchWorldLocation(text,captureMapRecord(text),{endpointLocators:{0:'001.001'}});
  assert.deepEqual(patch.location.endpoints,[{feature:'East',locator:'001.001'},{feature:'West',locator:'005.005'}]);
  assert.ok(patch.text.includes('12.11.C24'));
});

test('guards reject concurrent map edits and malformed records while permitting a concurrent prose edit',()=>{
  const text=fixtures.find(fixture=>fixture.name==='exact world point and separate map and label').source,guard=captureMapRecord(text);
  const edited=text.replace('---\n\n%%','---\n\nCurrent prose.\n\n%%');
  const patch=patchWorldLocation(edited,guard,{locator:{x:10,y:20}});
  assert.ok(patch.text.includes('Current prose.'));
  assert.throws(()=>patchWorldLocation(text.replace('regional\n','world\n'),guard,{locator:{x:10,y:20}}),/changed/);
  assert.throws(()=>captureMapRecord(text+text),/map metadata block is allowed/);
  const without='Town.\n',withoutGuard=captureMapRecord(without);
  assert.throws(()=>patchWorldLocation(without+guard.raw,withoutGuard,{locator:{x:10,y:20}}),/changed/);
});
