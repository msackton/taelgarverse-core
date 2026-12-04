import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {ROOT} from '../src/config.mjs';
import {createMapEditorDOM} from './helpers/map-editor-dom.mjs';
import {createMapFiles,mapPngInfo,mapFilePath,decodeMapPng} from '../obsidian/taelgarverse/maps/create-map-files.mjs';
import {activeMapNote,captureExistingMapDestination,writeMapDestination} from '../obsidian/taelgarverse/maps/map-destination.mjs';
import {mapFences,parseMapBlock,findMapManifest} from '../src/map-block.mjs';
const png=await sharp({create:{width:32,height:24,channels:4,background:'transparent'}}).png().toBuffer();
function setup(){
  const files=new Map(),writes=[],leaves=[];
  const put=(path,data)=>{const file={path,stat:{size:data.byteLength??data.length},data};files.set(path,file);return file;};
  const app={workspace:{getLeavesOfType:()=>leaves,getActiveFile:()=>app.workspace.activeLeaf?.view?.file},
    vault:{getAbstractFileByPath:path=>files.get(path),getMarkdownFiles:()=>[...files.values()].filter(file=>file.path.endsWith('.md')),readBinary:async file=>file.data,read:async file=>file.data,
    process:async(file,patch)=>{file.data=patch(file.data);writes.push(file.path);},
    createFolder:async path=>{if(files.has(path))throw new Error('exists');files.set(path,{path,children:[]});},
    create:async(path,data)=>{if(files.has(path))throw new Error('exists');writes.push(path);return put(path,data);},
    createBinary:async(path,data)=>{if(files.has(path))throw new Error('exists');writes.push(path);return put(path,data);}}};
  const options={imagePath:'assets/maps/world.png',manifestPath:'assets/maps/world.map.json',notePath:'Gazetteer/World.md',sourceOffset:[5000,7000]};
  const validation={validateImage:async bytes=>{await sharp(bytes).stats();},newId:()=> 'map-test'};
  const open=(file,text,cursor,selection=false)=>{
    const transactions=[];
    const editor={
      text,transactions,getValue(){return this.text;},
      getCursor:()=>cursor,posToOffset:position=>position,offsetToPos:offset=>offset,
      somethingSelected:()=>selection,
      transaction(transaction,kind){
        const {from,to,text}=transaction.changes[0];
        this.text=this.text.slice(0,from)+text+this.text.slice(to);
        transactions.push({from,to,kind,text});
      },
    };
    const leaf={view:{file,editor,getMode:()=> 'source',getViewType:()=> 'markdown'}};
    leaves.push(leaf);app.workspace.activeLeaf=leaf;
    return editor;
  };
  return {app,files,writes,put,options,validation,open};
}
test('create from a vault PNG keeps source bytes and creates a usable note and adjacent manifest',async()=>{
  const h=setup();h.files.set('assets',{path:'assets',children:[]});h.files.set('assets/maps',{path:'assets/maps',children:[]});h.put(h.options.imagePath,png);
  const result=await createMapFiles(h.app,h.options,h.validation);
  assert.equal(h.files.get(h.options.imagePath).data,png);assert.deepEqual(h.writes,[h.options.manifestPath,h.options.notePath]);
  assert.deepEqual(JSON.parse(h.files.get(h.options.manifestPath).data),{version:2,image:'world.png',sourceOffset:[5000,7000]});
  assert.deepEqual(parseMapBlock(result.source),{version:2,id:'map-test',source:'assets/maps/world.map.json'});
  assert.equal(h.files.get(h.options.notePath).data,'```taelgar-map\n'+result.source+'```\n');
});
test('import writes the exact PNG bytes before the manifest and note, creating parent folders',async()=>{
  const h=setup();await createMapFiles(h.app,{...h.options,imageBytes:png},h.validation);
  assert.deepEqual(Buffer.from(h.files.get(h.options.imagePath).data),png);
  assert.deepEqual(h.writes,[h.options.imagePath,h.options.manifestPath,h.options.notePath]);
  assert.ok(h.files.get('Gazetteer').children);assert.ok(h.files.get('assets/maps').children);
});
test('collisions, invalid offsets, unsafe paths and failed decoding cause no file writes',async()=>{
  for(const property of ['imagePath','manifestPath','notePath']){
    const h=setup();h.put(h.options[property],'Keep me');
    await assert.rejects(createMapFiles(h.app,{...h.options,imageBytes:png},h.validation),/Already exists/);assert.deepEqual(h.writes,[]);assert.equal(h.files.get(h.options[property]).data,'Keep me');
  }
  for(const patch of [{sourceOffset:[-1,0]},{sourceOffset:[99999,0]},{sourceOffset:[1.5,0]},{notePath:'../Escape.md'},{manifestPath:'elsewhere/world.map.json'}]){
    const h=setup();await assert.rejects(createMapFiles(h.app,{...h.options,...patch,imageBytes:png},h.validation));assert.deepEqual(h.writes,[]);
  }
  const h=setup();await assert.rejects(createMapFiles(h.app,{...h.options,imageBytes:png},{validateImage:async()=>{throw new Error('decode failed');}}),/decode failed/);assert.deepEqual(h.writes,[]);
});
test('cancel during validation does not create files; concurrent output creation is detected',async()=>{
  const h=setup();await assert.rejects(createMapFiles(h.app,{...h.options,imageBytes:png},{...h.validation,isOpen:()=>false}),/cancelled/);assert.deepEqual(h.writes,[]);
  await assert.rejects(createMapFiles(h.app,{...h.options,imageBytes:png},{...h.validation,validateImage:async()=>{h.put(h.options.notePath,'Other writer');}}),/Already exists/);
  assert.deepEqual(h.writes,[]);assert.equal(h.files.get(h.options.notePath).data,'Other writer');
});
test('failed note creation reports retained files without deleting or overwriting them',async()=>{
  const h=setup(),create=h.app.vault.create;
  h.app.vault.create=async(p,text)=>{if(p===h.options.notePath)throw new Error('disk full');return create(p,text);};
  await assert.rejects(createMapFiles(h.app,{...h.options,imageBytes:png},h.validation),/Files retained for recovery: assets\/maps\/world.png, assets\/maps\/world.map.json/);
  assert.deepEqual(Buffer.from(h.files.get(h.options.imagePath).data),png);assert.ok(h.files.has(h.options.manifestPath));assert.ok(!h.files.has(h.options.notePath));
});
test('PNG preflight rejects truncated, animated and oversized files before browser decoding',()=>{
  assert.deepEqual(mapPngInfo(png),{width:32,height:24});
  assert.throws(()=>mapPngInfo(png.subarray(0,33)),/end chunk/);assert.throws(()=>mapPngInfo(Buffer.from('JPEG')),/static PNG/);
  const large=Buffer.from(png);large.writeUInt32BE(50001,16);assert.throws(()=>mapPngInfo(large),/dimensions/);
  const animated=Buffer.from(png);animated.write('acTL',37,'ascii');assert.throws(()=>mapPngInfo(animated),/Animated/);
  for(const name of ['../x.png','/x.png','.obsidian/x.png','assets//x.png','assets/x?.png','assets\\x.png',' x.png'])assert.throws(()=>mapFilePath(name,'.png'));
});
test('browser decoder checks actual pixels and releases temporary URLs on success and failure',async()=>{
  const revoked=[];let fail=false;
  const doc={defaultView:{Blob,URL:{createObjectURL:()=> 'blob:map',revokeObjectURL:url=>revoked.push(url)},Image:class{naturalWidth=32;naturalHeight=24;async decode(){if(fail)throw new Error('bad pixels');}}}};
  assert.deepEqual(await decodeMapPng(png,doc),{width:32,height:24});fail=true;await assert.rejects(decodeMapPng(png,doc),/bad pixels/);assert.equal(revoked.length,2);
});


test('source changes during decoding require a fresh selection and manifest suffixes stay loadable',async()=>{
  const h=setup();h.put(h.options.imagePath,png);
  await assert.rejects(createMapFiles(h.app,h.options,{...h.validation,validateImage:async()=>{h.files.get(h.options.imagePath).stat.mtime=2;}}),/source PNG changed/);
  assert.deepEqual(h.writes,[]);assert.throws(()=>mapFilePath('assets/world.MAP.JSON','.map.json'));
});

test('adding an existing manifest uses an open buffer and a standalone cursor insertion',async()=>{
  const h=setup();
  const manifest=h.put(h.options.manifestPath,'Existing manifest bytes');
  const note=h.put('Gazetteer/Destination.md','# Saved copy');
  const original='---\r\ntags: [place]\r\n---\r\n# Destination\r\n\r\nUnsaved first paragraph.\r\n\r\nUnsaved second paragraph.\r\n';
  const cursor=original.indexOf('\r\nUnsaved second paragraph.',original.indexOf('first paragraph.'));
  const editor=h.open(note,original,cursor);
  assert.deepEqual(activeMapNote(h.app),{file:note,editor});
  const target=await captureExistingMapDestination(h.app,note,editor);
  const result=await writeMapDestination(h.app,target,manifest.path,{manifestFile:manifest,newId:()=> 'map-cursor'});
  assert.equal(note.data,'# Saved copy');
  assert.deepEqual(h.writes,[]);
  assert.equal(editor.transactions.length,1);
  const [{from,to,text:added,kind}]=editor.transactions;
  assert.equal(from,cursor);assert.equal(to,cursor);assert.equal(kind,'taelgar-map');
  assert.equal(editor.text,original.slice(0,cursor)+added+original.slice(cursor));
  assert.equal(mapFences(editor.text).length,1);
  assert.deepEqual(result.created,[]);
  assert.equal(result.note,note);
  assert.equal(manifest.data,'Existing manifest bytes');
});

test('unsafe cursor positions preserve selections, note body and trailing metadata',async()=>{
  const original='---\nname: Destination\n\n---\n# Destination\n\nParagraph with selection.\n\n```text\nExample\n\n```\n\n%%^Metadata:map:v2%%\nlocations: []\n%%^End%%\n\n%%^Lint%%\nFindings.\n%%^End%%\n';
  const tail=original.indexOf('%%^Metadata:map:v2%%');
  for(const [cursor,selected] of [[original.indexOf('\n---',4),false],[original.indexOf('with selection'),true],
    [original.indexOf('\n```\n'),false],[original.indexOf('Findings.'),false]]){
    const h=setup(),note=h.put('Gazetteer/Destination.md',original);
    h.put(h.options.manifestPath,'Existing manifest');
    const editor=h.open(note,original,cursor,selected);
    const target=await captureExistingMapDestination(h.app,note,editor);
    await writeMapDestination(h.app,target,h.options.manifestPath,{newId:()=> 'map-tail'});
    const [{from,to,text:added}]=editor.transactions;
    assert.equal(from,tail);assert.equal(to,tail);
    assert.equal(editor.text,original.slice(0,tail)+added+original.slice(tail));
  }
});

test('creating files for a closed note adds one block and cannot be shadowed by a note-relative manifest',async()=>{
  const h=setup(),note=h.put('Gazetteer/Destination.md','# Destination\n\nOriginal text');
  const original=note.data;
  const wrong=h.put('Gazetteer/'+h.options.manifestPath,'Wrong file');
  const destination=await captureExistingMapDestination(h.app,note);
  const result=await createMapFiles(h.app,{...h.options,imageBytes:png,destination},h.validation);
  assert.deepEqual(result.created,[h.options.imagePath,h.options.manifestPath]);
  assert.deepEqual(h.writes,[...result.created,note.path]);
  assert.ok(note.data.startsWith(original+'\n\n'));
  assert.equal(mapFences(note.data).length,1);
  assert.equal(result.block.source,'../'+h.options.manifestPath);
  assert.equal(findMapManifest(result.block,note.path,h.app.vault.getAbstractFileByPath,()=>null),h.files.get(h.options.manifestPath));
  assert.equal(wrong.data,'Wrong file');
});

test('creating assets refuses a destination changed during validation, including renames and replacements',async()=>{
  for(const drift of ['edit','rename','replacement']){
    const h=setup(),note=h.put('Gazetteer/Destination.md','# Destination');
    const editor=h.open(note,note.data,note.data.length);
    const destination=await captureExistingMapDestination(h.app,note,editor);
    await assert.rejects(createMapFiles(h.app,{...h.options,imageBytes:png,destination},{...h.validation,validateImage:async()=>{
      if(drift==='edit')editor.text+='\nAn edit';
      if(drift==='rename')note.path='Gazetteer/Renamed.md';
      if(drift==='replacement')h.put(note.path,'Replacement note');
    }}),/destination note (?:changed|is missing)/i);
    assert.deepEqual(h.writes,[]);assert.equal(editor.transactions.length,0);
  }
});

test('an atomic note write checks for changes and cancellation at commit time',async()=>{
  for(const reason of ['edit','replacement','cancelled','manifest collision']){
    const h=setup(),note=h.put('Gazetteer/Destination.md','# Destination');
    h.put(h.options.manifestPath,'Existing manifest');
    const destination=await captureExistingMapDestination(h.app,note);
    let open=true;
    const process=h.app.vault.process;
    h.app.vault.process=(file,patch)=>{
      if(reason==='edit')file.data+='\nChanged on disk';
      if(reason==='replacement')h.put(file.path,'Replacement note');
      if(reason==='cancelled')open=false;
      if(reason==='manifest collision')h.put('Gazetteer/'+h.options.manifestPath,'Conflicting manifest');
      return process(file,patch);
    };
    await assert.rejects(writeMapDestination(h.app,destination,h.options.manifestPath,{isOpen:()=>open}),/changed|replaced|cancelled|no longer resolves/);
    assert.ok(!note.data.includes('taelgar-map'));assert.deepEqual(h.writes,[]);
  }
});

const dialogBundle=await build({
  absWorkingDir:ROOT,
  stdin:{contents:[
    "export {openCreateMap} from './obsidian/taelgarverse/maps/create-map.mjs';",
    "export {openCreatePhotoshopMap} from './obsidian/taelgarverse/maps/create-photoshop-map.mjs';",
  ].join('\n'),resolveDir:ROOT},
  bundle:true,write:false,format:'cjs',platform:'node',packages:'external',
  plugins:[{name:'photoshop-job-fixture',setup(builder){
    builder.onResolve({filter:/\/photoshop-runner\.mjs$/},()=>({path:'photoshop-job',external:true}));
  }}],
});

function dialogs(h,{photoshopSource='/local/Source.psb',exportMap=async()=>({imageBytes:png,sourceOffset:[0,0]})}={}){
  const {document,window}=createMapEditorDOM(),notices=[],calls=[],edits=[],pickers=[];
  const imagePrototype=Object.getPrototypeOf(new window.Image());
  imagePrototype.decode=async function(){this.naturalWidth=32;this.naturalHeight=24;};
  const obsidian={
    Modal:class{
      constructor(app){this.app=app;this.contentEl=document.createElement('main');}
      open(){this.onOpen();}
      close(){this.onClose();}
    },
    FuzzySuggestModal:class{
      setPlaceholder(value){this.placeholder=value;}
      open(){pickers.push(this);}
      close(){this.closed=true;this.onClose();}
      onClose(){}
    },
    Notice:class{constructor(message){notices.push(message);}},
  };
  const job={inspect:async options=>{
    calls.push(options);
    return {width:32,height:24,layers:[{path:'/Terrain',visible:true,supported:true}]};
  },export:exportMap,dispose:async()=>{}};
  const require=createRequire(import.meta.url),module={exports:{}};
  vm.runInNewContext(dialogBundle.outputFiles[0].text,{module,exports:module.exports,Uint8Array,crypto,URL,
    require:name=>name==='obsidian'?obsidian:name==='photoshop-job'?{PhotoshopJob:{create:async()=>job}}:require(name)});
  const feature={active:true,app:h.app,plugin:{settings:{photoshopSource}},creators:new Set(),
    editBlock:async(...args)=>{edits.push(args);}};
  return {...module.exports,feature,notices,calls,edits,pickers};
}

test('image creation defaults to the active note and offers a Gazetteer note when switched',async()=>{
  const h=setup(),note=h.put('Gazetteer/Current.md','# Current\n');
  const editor=h.open(note,note.data,note.data.length);
  h.put(h.options.imagePath,png);
  const ui=dialogs(h),modal=ui.openCreateMap(ui.feature);
  modal.choose({path:h.options.imagePath,name:'world.png'});
  const [mode,existing,newNote]=modal.destination.fields;
  assert.equal(mode.value,'existing');assert.equal(existing.value,note.path);
  assert.equal(newNote.value,'Gazetteer/world.md');
  mode.value='new';mode.dispatchEvent(new mode.ownerDocument.defaultView.Event('change'));
  assert.equal(existing.parentElement.hidden,true);assert.equal(newNote.parentElement.hidden,false);
  mode.value='existing';mode.dispatchEvent(new mode.ownerDocument.defaultView.Event('change'));
  await modal.save();
  assert.deepEqual(h.writes,[h.options.manifestPath],modal.status.textContent);
  const [fence]=mapFences(editor.text);
  assert.equal(fence.data.source,h.options.manifestPath);
  assert.equal(ui.edits[0][0],note.path);assert.equal(ui.edits[0][1].id,fence.data.id);
  assert.match(ui.notices[0],/Added map/);
});

test('Photoshop creation offers the local preference and starts loading only when requested',async()=>{
  const h=setup(),ui=dialogs(h),modal=ui.openCreatePhotoshopMap(ui.feature);
  const [mode,,newNote]=modal.destination.fields;
  assert.equal(modal.source.value,'/local/Source.psb');
  assert.equal(modal.mode.value,'local');assert.deepEqual(ui.calls,[]);
  assert.equal(mode.value,'new');assert.equal(newNote.value,'Gazetteer/New map.md');
  await modal.inspect();
  assert.deepEqual([...ui.calls.map(call=>[call.source,call.dropbox])],[['/local/Source.psb',false]]);
  assert.equal(newNote.value,'Gazetteer/Source.md');
  await modal.save();
  assert.deepEqual(h.writes,['assets/maps/Source.png','assets/maps/Source.map.json','Gazetteer/Source.md'],modal.status.textContent);
  assert.equal(ui.edits[0][0],'Gazetteer/Source.md');
});

test('Photoshop export leaves a changed existing note or a later active note untouched',async()=>{
  const h=setup(),note=h.put('Gazetteer/Current.md','# Current');
  const editor=h.open(note,note.data,note.data.length);
  let start;
  const exporting=new Promise(resolve=>{start=resolve;});
  let finish;
  const exported=new Promise(resolve=>{finish=resolve;});
  const ui=dialogs(h,{exportMap:()=>{start();return exported;}});
  const modal=ui.openCreatePhotoshopMap(ui.feature);
  assert.equal(modal.destination.fields[0].value,'existing');
  await modal.inspect();
  const save=modal.save();
  await exporting;
  editor.text+='\nChanged during export.';
  const other=h.put('Gazetteer/Other.md','# Other');
  const otherEditor=h.open(other,other.data,other.data.length);
  finish({imageBytes:png,sourceOffset:[0,0]});
  await save;
  assert.match(modal.status.textContent,/destination note changed/i);
  assert.deepEqual(h.writes,[]);
  assert.equal(editor.text,'# Current\nChanged during export.');
  assert.equal(otherEditor.text,'# Other');
  assert.deepEqual(ui.edits,[]);
});

test('a non-Markdown tab cannot redirect map creation to the previously active note',()=>{
  const h=setup(),stale=h.put('Gazetteer/Stale.md','# Stale');
  h.app.workspace.getActiveFile=()=>stale;
  h.app.workspace.activeLeaf={view:{getViewType:()=> 'graph'}};
  assert.equal(activeMapNote(h.app),null);
  const ui=dialogs(h),modal=ui.openCreateMap(ui.feature);
  assert.equal(modal.destination.fields[0].value,'new');
  modal.close();
  h.app.workspace.activeLeaf={view:{getViewType:()=> 'markdown',getMode:()=> 'preview',file:stale}};
  assert.deepEqual(activeMapNote(h.app),{file:stale,editor:undefined});
});

test('a configured Dropbox shared-file link uses Dropbox mode without auto-loading or storing edits',async()=>{
  const h=setup(),preference='https://www.dropbox.com/scl/fi/example/Source.psd?rlkey=example';
  const ui=dialogs(h,{photoshopSource:preference}),modal=ui.openCreatePhotoshopMap(ui.feature);
  assert.equal(modal.source.value,preference);assert.equal(modal.mode.value,'dropbox');
  assert.deepEqual(ui.calls,[]);
  await modal.inspect();
  assert.deepEqual([...ui.calls.map(call=>[call.source,call.dropbox])],[[preference,true]]);
  modal.source.value='https://www.dropbox.com/s/other/Another.psb';
  modal.close();
  assert.equal(ui.feature.plugin.settings.photoshopSource,preference);
});

test('closing a dialog during asset creation reports the recovery files and skips inserting into the note',async()=>{
  const h=setup(),note=h.put('Gazetteer/Current.md','# Current');
  h.open(note,note.data,note.data.length);
  h.put(h.options.imagePath,png);
  const ui=dialogs(h),modal=ui.openCreateMap(ui.feature);
  modal.choose({path:h.options.imagePath,name:'world.png'});
  const create=h.app.vault.create;
  h.app.vault.create=async(...args)=>{
    const file=await create(...args);
    modal.close();
    return file;
  };
  await modal.save();
  assert.deepEqual(h.writes,[h.options.manifestPath]);
  assert.match(ui.notices[0],/Files retained for recovery: assets\/maps\/world\.map\.json/);
  assert.deepEqual(ui.edits,[]);
});

test('the note picker identifies duplicate titles by full path and preserves manual input on cancel',async()=>{
  const h=setup(),active=h.put('Gazetteer/Current.md','# Current');
  const eastern=h.put('Gazetteer/East/Town.md','# Eastern Town');
  const western=h.put('Gazetteer/West/Town.md','# Western Town');
  h.open(active,active.data,active.data.length);
  h.put(h.options.imagePath,png);
  const ui=dialogs(h),modal=ui.openCreateMap(ui.feature);
  modal.choose({path:h.options.imagePath,name:'world.png'});
  const [mode,existing,,choose]=modal.destination.fields;
  assert.equal(mode.value,'existing');assert.equal(existing.value,active.path);
  existing.value=eastern.path;
  choose.click();
  const [first]=ui.pickers;
  assert.deepEqual(first.getItems().map(file=>first.getItemText(file)),[active.path,eastern.path,western.path]);
  first.close();
  assert.equal(existing.value,eastern.path);
  choose.click();
  const second=ui.pickers[1];
  second.onChooseItem(western);
  assert.equal(existing.value,western.path);
  await modal.save();
  assert.equal(second.closed,true);
  second.onChooseItem(eastern);
  assert.equal(existing.value,western.path);
  assert.deepEqual(h.writes,[h.options.manifestPath,western.path]);
  assert.equal(eastern.data,'# Eastern Town');
  assert.deepEqual(mapFences(western.data).map(fence=>fence.data.source),[h.options.manifestPath]);
});

test('image creation saves landmark pairs and validates them before writing',async()=>{
  const h=setup();
  h.put(h.options.imagePath,png);
  const ui=dialogs(h),modal=ui.openCreateMap(ui.feature);
  modal.choose({path:h.options.imagePath,name:'world.png'});
  modal.usePoints.checked=true;
  modal.usePoints.dispatchEvent(new modal.contentEl.ownerDocument.defaultView.Event('change'));
  assert.equal(modal.pointFields.hidden,false);
  await modal.save();
  assert.deepEqual(h.writes,[]);
  const points=[{image:[1,2],world:[6000,5000]},{image:[12,18],world:[6010,5020]}];
  points.forEach(({image,world},i)=>{
    modal.points[i].image.value=image.join(', ');
    modal.points[i].world.value=world.join(', ');
  });
  await modal.save();
  assert.deepEqual(JSON.parse(h.files.get(h.options.manifestPath).data),{version:2,image:'world.png',registrationPoints:points});
});
