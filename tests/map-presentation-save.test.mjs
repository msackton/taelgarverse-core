import test from 'node:test';
import assert from 'node:assert/strict';
import {mapFences} from '../src/map-block.mjs';
import {capturePresentationBlock,patchMapPresentation} from '../src/map-presentation-edit.mjs';
import {openMapPresentation,saveMapPresentation} from '../obsidian/taelgarverse/maps/presentation-persistence.mjs';

const source="version: 2\nsource: 'maps/shared.map.json'";
const manifest={version:2,image:'shared.png',sourceOffset:[5451,5693],width:100,height:100};
const fence=body=>'~~~taelgar-map\n'+body+'\n~~~\n';
const selection=(text,index)=>{
  const block=mapFences(text)[index];
  return {source:block.body.trimEnd(),section:{text,lineStart:block.startLine-1,lineEnd:block.endLine-1}};
};
const addId=()=> 'map-test-id';
const crop={x:5460,y:5700,width:28,height:35};
const focus={outline:[[5455,5695],[5515,5705],[5490,5760]],featherPx:12,outsideFade:70};
const numberedMarkers=[
  {number:1,at:{x:5466,y:5702},text:'One'},
  {number:4,at:{x:5480,y:5708},text:'Four'},
  {number:9,at:{x:5540,y:5780}},
];

test('opening an identical rendered fence targets exactly the clicked block, including two in one section',()=>{
  const text=fence(source)+'\n'+fence(source);
  const [first,second]=mapFences(text);
  const target=selection(text,1);
  assert.equal(capturePresentationBlock(text,target).start,second.start);
  const sameSection={text,lineStart:0,lineEnd:second.endLine-1};
  const duplicate={source:target.source,section:sameSection};
  assert.throws(()=>capturePresentationBlock(text,duplicate),/Cannot identify/);
  assert.throws(()=>capturePresentationBlock(text,{...duplicate,sectionOrdinal:1,sectionCount:3}),/Cannot identify/);
  const guard=capturePresentationBlock(text,{...duplicate,sectionOrdinal:1,sectionCount:2});
  const result=patchMapPresentation(text,guard,{crop},manifest,{newId:addId});
  assert.deepEqual(mapFences(result.text).map(block=>block.data.id),[undefined,'map-test-id']);
  assert.ok(result.text.startsWith(first.raw));
  assert.deepEqual(result.block.crop,crop);
  assert.equal(capturePresentationBlock(result.text,{id:result.block.id}).start,second.start);
});

test('a stale section snapshot follows an unambiguous identical block through prose edits',()=>{
  const original='Before\n\n'+fence(source)+'\nMiddle\n\n'+fence(source)+'\nAfter\n';
  const before='New line\n\n'+original;
  const selected=capturePresentationBlock(before,selection(original,1));
  assert.equal(selected.start,mapFences(before)[1].start);
  const changed=before.replace('After','Revised ending');
  const result=patchMapPresentation(changed,selected,{showKey:true},manifest,{newId:addId});
  assert.equal(mapFences(result.text)[0].data.id,undefined);
  assert.equal(mapFences(result.text)[1].data.id,'map-test-id');
  assert.ok(result.text.startsWith('New line\n'));
  assert.ok(result.text.endsWith('Revised ending\n'));
  const surrounded='Added before\n'+original+'Added after\n';
  assert.equal(capturePresentationBlock(surrounded,selection(original,1)).start,mapFences(surrounded)[1].start);
  const windows=original.replaceAll('\n','\r\n');
  assert.equal(capturePresentationBlock(windows,selection(original,1)).start,mapFences(windows)[1].start);
});

test('an externally changed or deleted duplicate cannot silently redirect the draft to a sibling',()=>{
  const single=fence(source);
  const text=single+single;
  for(const index of [0,1]){
    const target=selection(text,index),guard=capturePresentationBlock(text,target);
    assert.throws(()=>patchMapPresentation(single,guard,{showKey:true},manifest,{newId:addId}),/changed or is ambiguous/);
    assert.throws(()=>capturePresentationBlock(single,target),/changed or is ambiguous/);
  }
  const guarded=capturePresentationBlock(text,selection(text,0));
  const modified=single.replace('source:', 'height: 130px\nsource:');
  assert.throws(()=>patchMapPresentation(modified+single,guarded,{showKey:true},manifest,{newId:addId}),/changed or is ambiguous/);
  const other=patchMapPresentation(single+modified,guarded,{showKey:true},manifest,{newId:addId});
  assert.ok(other.text.endsWith(modified));
});

test('a changed anonymous selection cannot move to a sibling that acquired the old body',()=>{
  const first=fence(source+'\nheight: 400'),second=fence(source+'\nheight: 500');
  const before='# Original\n'+first+'\n# Sibling\n'+second;
  const after='# Original\n'+first.replace('400','600')+'\n# Sibling\n'+first;
  const guard=capturePresentationBlock(before,selection(before,0));
  assert.throws(()=>patchMapPresentation(after,guard,{showKey:true},manifest),/changed or is ambiguous/);
  assert.throws(()=>capturePresentationBlock(after,{source:guard.body,lineHint:guard.lineHint}),/changed or is ambiguous/);
});

test('new anonymous copies require an unambiguous location when the map count changes',()=>{
  const anonymous=fence(source+'\nheight: 400');
  const guard=capturePresentationBlock(anonymous,selection(anonymous,0));
  const replaced=anonymous.replace('400','600')+'\n# Inset\n'+anonymous;
  assert.throws(()=>patchMapPresentation(replaced,guard,{showKey:true},manifest),/changed or is ambiguous/);
  const original='# Original\n'+anonymous;
  const target=capturePresentationBlock(original,selection(original,0));
  const expanded=original+'\n# Inset\n'+anonymous;
  const saved=patchMapPresentation(expanded,target,{showKey:true},manifest,{newId:addId});
  assert.deepEqual(mapFences(saved.text).map(block=>block.data.id),['map-test-id',undefined]);
});

test('sparse writes retain exact crop notation, unrelated YAML, comments, and native offset geometry',()=>{
  const originalBody=source+'\n'+`id: original-map
height:  320px # exact spacing
crop: {topLeft: '143.137', bottomRight: "15.14.26"} # grid crop
# Another setting
custom: { spacing:  [1,  2], text: "untouched" } # keep
focus: # Preserve this focus note
  outline:
    - [5455, 5695] # Keep this vertex
    - [5515, 5705]
    - [5490, 5760]
  featherPx: 12
  outsideFade: 70
numberedMarkers:
  - {number: 1, at: {x: 5466, y: 5702}, text: 'One'} # First number note
  - {number: 4, at: {x: 5480, y: 5708}, text: 'Four'} # Removed number note
  - {number: 9, at: {x: 5540, y: 5780}} # Last number note
showKey: true # Toggle comment`;
  const normalized='# Note\n\n'+fence(originalBody)+'\nKeep this prose.\n';
  const original=normalized.replaceAll('\n','\r\n');
  const guard=capturePresentationBlock(original,{id:'original-map'});
  const withoutMiddle=[numberedMarkers[0],numberedMarkers[2]];
  const result=patchMapPresentation(original,guard,{numberedMarkers:withoutMiddle,showKey:false},manifest);
  assert.deepEqual(result.block.numberedMarkers,withoutMiddle);
  assert.deepEqual(result.block.focus,focus);
  assert.equal(result.block.id,'original-map');
  assert.equal(result.block.showKey,false);
  assert.equal(result.text.replaceAll('\r\n','').includes('\n'),false);
  for(const setting of [
    "source: 'maps/shared.map.json'",
    'height:  320px # exact spacing',
    'crop: {topLeft: \'143.137\', bottomRight: "15.14.26"} # grid crop',
    'custom: { spacing:  [1,  2], text: "untouched" } # keep',
    'focus: # Preserve this focus note',
    '[5455, 5695] # Keep this vertex',
    '# First number note', '# Removed number note', '# Last number note',
    'showKey: false # Toggle comment',
  ])assert.ok(result.text.includes(setting),setting);

  const smaller=patchMapPresentation(result.text,result.guard,{crop},manifest);
  assert.deepEqual(smaller.block.crop,crop);
  const widened=patchMapPresentation(smaller.text,smaller.guard,{crop:undefined},manifest);
  assert.equal(widened.block.crop,undefined);
  assert.deepEqual(widened.block.numberedMarkers,withoutMiddle);
  assert.deepEqual(widened.block.focus,focus);
  assert.ok(widened.text.includes('# grid crop'));
  assert.ok(widened.text.endsWith('Keep this prose.\r\n'));
});

test('sparse flow-map writes preserve the surrounding container and untouched values',()=>{
  const raw=`> - ~~~taelgar-map
>   {version: 2, showKey: true # this stays
>   , source : 'maps/shared.map.json', custom : [1,  2], # extra
>   }
>   ~~~

> - Keep the sibling.
`;
  const selected=capturePresentationBlock(raw,{lineHint:0});
  const result=patchMapPresentation(raw,selected,{showKey:undefined,focus,numberedMarkers},manifest,{newId:addId});
  assert.equal(result.block.showKey,undefined);
  assert.deepEqual(result.block.focus,focus);
  assert.deepEqual(result.block.numberedMarkers,numberedMarkers);
  assert.match(result.text,/source : 'maps\/shared.map.json', custom : \[1,  2\]/);
  assert.ok(result.text.includes('# this stays'));
  assert.ok(result.text.includes('# extra'));
  assert.ok(result.text.startsWith('> - ~~~taelgar-map\n'));
  assert.ok(result.text.endsWith('\n> - Keep the sibling.\n'));
});

test('unknown fields and invalid draft geometry fail before publishing an edit',()=>{
  const text=fence(source),guard=capturePresentationBlock(text,{lineHint:0});
  assert.throws(()=>patchMapPresentation(text,guard,{source:'other'},manifest,{newId:addId}),/Unexpected map presentation field/);
  assert.throws(()=>patchMapPresentation(text,guard,{focus:{...focus,outline:[[0,0],[50,50],[0,50],[50,0]]}},manifest,{newId:addId}),/cross or touch/);
  assert.throws(()=>patchMapPresentation(text,guard,{numberedMarkers:[numberedMarkers[0],numberedMarkers[0]]},manifest,{newId:addId}),/Duplicate numbered marker/);
});

function host(initial,{live=false}={}){
  const file={path:'Presentations.md'};
  let disk=initial;
  const editor={
    text:initial,
    transactions:[],
    getValue(){return this.text;},
    offsetToPos:offset=>offset,
    transaction(change){
      this.transactions.push(change);
      const {from,to,text}=change.changes[0];
      this.text=this.text.slice(0,from)+text+this.text.slice(to);
    },
  };
  const editors=live?[editor]:[],writes=[];
  const app={workspace:{getLeavesOfType:()=>editors.map(editor=>({view:{file,editor,getMode:()=> 'source'}}))},
    vault:{getAbstractFileByPath:()=>file,read:async()=>disk,process:async(file,fn)=>{disk=fn(disk);writes.push(disk);}}};
  return {app,editor,file,writes,get disk(){return disk;},set disk(value){disk=value;}};
}

test('saved edits preserve live unsaved buffers and an external block conflict leaves both copies alone',async()=>{
  const text='# Maps\n\n'+fence(source+'\nid: region-one')+fence(source+'\nid: region-two');
  const h=host(text,{live:true});
  const session=await openMapPresentation(h.app,h.file.path,selection(text,1));
  h.editor.text='Unsaved beginning\n\n'+h.editor.text+'\nUnsaved ending\n';
  const result=await saveMapPresentation(h.app,session,{focus,showKey:true},manifest);
  assert.equal(h.disk,text);
  assert.equal(h.writes.length,0);
  assert.equal(h.editor.transactions.length,1);
  assert.ok(h.editor.text.startsWith('Unsaved beginning\n'));
  assert.ok(h.editor.text.endsWith('Unsaved ending\n'));
  assert.equal(mapFences(h.editor.text)[0].raw,mapFences(text)[0].raw);
  h.editor.text=h.editor.text.replace('showKey: true','showKey: false');
  const external=h.editor.text;
  await assert.rejects(saveMapPresentation(h.app,result.session,{crop},manifest),/draft is retained/);
  assert.equal(h.editor.text,external);
  assert.equal(h.editor.transactions.length,1);
});

test('closed notes save from latest text inside the atomic write',async()=>{
  const text=fence(source+'\nid: closed-note');
  const h=host(text);
  const session=await openMapPresentation(h.app,h.file.path,selection(text,0));
  h.disk+='\nExternal prose\n';
  const result=await saveMapPresentation(h.app,session,{numberedMarkers},manifest);
  assert.deepEqual(result.block.numberedMarkers,numberedMarkers);
  assert.ok(h.disk.endsWith('External prose\n'));
  assert.equal(h.writes.length,1);
  h.disk=h.disk.replace('number: 4','number: 5');
  const changed=h.disk;
  await assert.rejects(saveMapPresentation(h.app,result.session,{showKey:true},manifest),/draft is retained/);
  assert.equal(h.disk,changed);
  assert.equal(h.writes.length,1);
});
