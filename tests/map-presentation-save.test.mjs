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
  return {id:block.data?.id,source:block.body.trimEnd()};
};
const crop={x:5460,y:5700,width:28,height:35};
const focus={outline:[[5455,5695],[5515,5705],[5490,5760]],featherPx:12,outsideFade:70};
const numberedMarkers=[
  {number:1,at:{x:5466,y:5702},text:'One'},
  {number:4,at:{x:5480,y:5708},text:'Four'},
  {number:9,at:{x:5540,y:5780}},
];

test('each edited block requires a unique stable ID',()=>{
  const anonymous=fence(source),first=fence(source+'\nid: first'),second=fence(source+'\nid: second');
  assert.throws(()=>capturePresentationBlock(anonymous,selection(anonymous,0)),/unique id/);
  assert.throws(()=>capturePresentationBlock(first+first,{id:'first'}),/Duplicate map block id/);
  const note=first+anonymous+second;
  const guard=capturePresentationBlock(note,selection(note,2));
  const result=patchMapPresentation(note,guard,{crop},manifest);
  assert.ok(result.text.startsWith(first+anonymous));
  assert.equal(result.block.id,'second');
  assert.deepEqual(result.block.crop,crop);
});

test('guarded saves locate an unchanged ID through unrelated prose and fence movement',()=>{
  const first=fence(source+'\nid: first'),second=fence(source+'\nid: second');
  const original='Before\n\n'+first+'\nMiddle\n\n'+second+'\nAfter\n';
  const guard=capturePresentationBlock(original,selection(original,1));
  const moved='New text\n\n'+second+'\n'+first;
  const result=patchMapPresentation(moved,guard,{showKey:true},manifest);
  assert.deepEqual(mapFences(result.text).map(block=>block.data.id),['second','first']);
  assert.ok(result.text.endsWith(first));
  const windows=moved.replaceAll('\n','\r\n');
  assert.ok(patchMapPresentation(windows,guard,{crop},manifest).text.includes('\r\n'));
});

test('changed, deleted, and duplicated fences conflict, including changes after rendering',()=>{
  const first=fence(source+'\nid: first'),second=fence(source+'\nid: second');
  const original=first+second;
  const observed=selection(original,0),guard=capturePresentationBlock(original,observed);
  const changed=first.replace('source:', 'height: 130px\nsource:')+second;
  for(const note of [changed,second,first+original])
    assert.throws(()=>patchMapPresentation(note,guard,{showKey:true},manifest),/changed or is ambiguous/);
  assert.throws(()=>capturePresentationBlock(changed,observed),/rendered map block changed/);
  assert.throws(()=>capturePresentationBlock(second,observed),/rendered map block changed/);
  assert.throws(()=>capturePresentationBlock(first+original,observed),/Duplicate map block id/);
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
>   {version: 2, id: flow-map, showKey: true # this stays
>   , source : 'maps/shared.map.json', custom : [1,  2], # extra
>   }
>   ~~~

> - Keep the sibling.
`;
  const selected=capturePresentationBlock(raw,{id:'flow-map'});
  const result=patchMapPresentation(raw,selected,{showKey:undefined,focus,numberedMarkers},manifest);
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
  const text=fence(source+'\nid: example'),guard=capturePresentationBlock(text,{id:'example'});
  assert.throws(()=>patchMapPresentation(text,guard,{source:'other'},manifest),/Unexpected map presentation field/);
  assert.throws(()=>patchMapPresentation(text,guard,{focus:{...focus,outline:[[0,0],[50,50],[0,50],[50,0]]}},manifest),/cross or touch/);
  assert.throws(()=>patchMapPresentation(text,guard,{numberedMarkers:[numberedMarkers[0],numberedMarkers[0]]},manifest),/Duplicate numbered marker/);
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
  return {app,editor,editors,file,writes,get disk(){return disk;},set disk(value){disk=value;}};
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


test('divergent split editors and editors opened during atomic save fail without overwriting',async()=>{
  const text=fence(source+'\nid: example'),h=host(text,{live:true});
  const session=await openMapPresentation(h.app,h.file.path,{id:'example'});
  const split={...h.editor,text:text+'Unsaved prose',transactions:[]};
  h.editors.push(split);
  await assert.rejects(saveMapPresentation(h.app,session,{crop},manifest),/disagree/);
  assert.ok(h.editors.every(editor=>editor.transactions.length===0));
  assert.equal(h.disk,text);

  h.editors.length=0;
  h.app.vault.process=async(_file,patch)=>{h.editors.push(split);patch(h.disk);};
  await assert.rejects(saveMapPresentation(h.app,session,{crop},manifest),/opened in an editor/);
  assert.equal(h.disk,text);
  assert.equal(split.transactions.length,0);
});
