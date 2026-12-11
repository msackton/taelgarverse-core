import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignRegistry,parseCampaignIndex} from '../src/campaign-registry.mjs';
import {readCampaignRegistry} from '../obsidian/taelgarverse/services/campaign-registry.mjs';

test('duplicate and unsafe registry entries are rejected before looking up notes',async()=>{
  for (const raw of ['{"x":"A.md","x":"B.md"}','{"x":"A.md","\\u0078":"B.md"}',
    '{"x":"A.md","y":"a.md"}','{"bad-id":"A.md"}','{"x":null}','{}',
    ...['A//B.md','C:/B.md','A/../B.md','./B.md','A/ B.md','A\\B.md'].map(x=>JSON.stringify({x}))]) {
    let reads=0;
    const vault={adapter:{read:async()=>raw},getAbstractFileByPath(){reads++;}};
    await assert.rejects(readCampaignRegistry({vault}),Error,raw);
    assert.equal(reads,0,raw);
  }
});

test('campaign folders can nest while session bundle trees have distinct owners',()=>{
  const index=parseCampaignIndex('{"x":"A.md","y2":"B.md"}');
  const load=directory=>campaignRegistry(index,path=>path==='A.md'
    ? {name:'Outer',campaignDirectory:'Games',sessionBundleDirectory:'_sessions/first'}
    : {name:'Inner',campaignDirectory:'Games/Inner',sessionBundleDirectory:directory});
  assert.equal(load('_sessions/first-two').campaigns.y2.name,'Inner');
  assert.equal(load(undefined).campaigns.x.name,'Outer');
  for (const dir of ['_sessions/FIRST','_sessions/first/sub','_sessions','../tmp','a//b','a/','a\\b',false,{}])
    assert.throws(()=>load(dir),/sessionBundleDirectory|Overlapping/);
  assert.throws(()=>campaignRegistry(index,()=>({name:'A',campaignDirectory:'Games/../Other'})),/campaignDirectory/);
});
