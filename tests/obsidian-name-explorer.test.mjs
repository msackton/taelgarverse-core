import test from 'node:test';
import assert from 'node:assert/strict';
import {compileFunction} from 'node:vm';
import {createRequire} from 'node:module';
import {setImmediate as settle} from 'node:timers/promises';
import {build} from 'esbuild';
import {parseHTML} from 'linkedom';
import {nameGovernance, nameGovernanceSource} from './helpers/name-governance.mjs';
import {isPlaceholderPronunciation, nameGovernancePath, parseNameGovernance} from '../obsidian/taelgarverse/names/governance.mjs';
import {ROOT} from '../src/config.mjs';
import {readNameDocument} from '../obsidian/taelgarverse/names/document.mjs';
import {readNameLint} from '../obsidian/taelgarverse/names/lint.mjs';

const require=createRequire(import.meta.url);
const bundle=await build({absWorkingDir:ROOT,entryPoints:['obsidian/taelgarverse/features/name-explorer.mjs'],
  platform:'node',format:'cjs',bundle:true,write:false,external:['obsidian'],logLevel:'silent'});
const loadFeature=compileFunction(bundle.outputFiles[0].text,['module','exports','require']);
const nameFinding='- [ ] **Warning — metadata.names_unresolved_status:** Confirm this pronunciation.';
const mapFinding='- [ ] **Warning — metadata.map_location_missing:** Verify the endpoints.';

function note(name,{mixed=false,accepted=false}={}) {
  return ['---','lintVersion: "3.5"','lintedAt: "2026-02-01"','tags: [place, status/check/lint, status/check/name]',
    'typeOf: river','name: '+name,...(accepted?['pronunciation: mah-SAHNS']:[]),'---','# '+name,'> [!taelgar-header]','> (river)','',
    'Seasonal floods.','','%%^Metadata:names:v1%%','- {name: '+name+', language: unknown, pronunciation: mah-SAHNS, status: '+
    (accepted?'documented':'proposed')+', notes: Recorded reading.}','%%^End%%','','%%^Lint%%','## Taelgar note lint','',
    '### Applied changes','- None.','','### Validated judgments','- No additional validated judgments.','','### Open findings',
    nameFinding,...(mixed?[mapFinding]:[]),'%%^End%%',''].join('\n');
}

function host(t,sources) {
  const {document,window}=parseHTML('<html><body><main></main></body></html>');
  // LinkeDOM implements the select getter only. Reflect the browser setter.
  const proto=window.HTMLSelectElement.prototype,descriptor=Object.getOwnPropertyDescriptor(proto,'value');
  if(!descriptor.set)Object.defineProperty(proto,'value',{...descriptor,set(value){
    this.querySelectorAll('option').forEach(option=>option.removeAttribute('selected'));
    [...this.options].find(option=>option.value===value)?.setAttribute('selected','');
  }});
  const root=document.querySelector('main'),contents=new Map(Object.entries(sources));
  contents.set(nameGovernancePath,nameGovernanceSource);
  const files=new Map([...contents.keys()].map(path=>[path,{path,extension:'md'}]));
  const events=new Map(),commands=new Map(),views=new Map(),reads=[],writes=[],opened=[],markdown=[],adapterPaths=[];
  let explorer;
  class Component {
    constructor(){this.dispose=[];}
    registerEvent(dispose){this.dispose.push(dispose);}
    unload(){this.onunload();for(const dispose of this.dispose)dispose();}
  }
  class ItemView {constructor(leaf){this.leaf=leaf;this.contentEl=root;}}
  const module={exports:{}};
  loadFeature(module,module.exports,id=>id==='obsidian'?{Component,ItemView,Notice:class{}}:require(id));
  const vault={
    adapter:{exists:async path=>{adapterPaths.push(path);return false;}},getMarkdownFiles:()=>[...files.values()],getAbstractFileByPath:path=>files.get(path),
    read:async file=>contents.get(file.path),cachedRead:async file=>{reads.push(file.path);return contents.get(file.path);},
    process:async(file,update)=>{
      const next=update(contents.get(file.path));writes.push(file.path);contents.set(file.path,next);
      events.get('modify')?.(file);
    },
    on:(id,cb)=>{events.set(id,cb);return ()=>events.delete(id);}
  };
  const workspace={
    getActiveFile:()=>files.values().next().value,
    getLeavesOfType:type=>type==='markdown'?markdown:explorer?[explorer]:[],
    getLeaf:()=>({
      async setViewState({type}){this.view=views.get(type)(this);explorer=this;await this.view.onOpen();},
      async openFile(file){opened.push(file.path);}
    }),
    revealLeaf:async()=>{},
    detachLeavesOfType(){explorer?.view.onClose();explorer=null;}
  };
  const plugin={app:{vault,workspace},registerView:(type,factory)=>views.set(type,factory),
    addCommand:command=>commands.set(command.id,command),addRibbonIcon(){}};
  const feature=new module.exports.NameExplorerFeature(plugin);feature.onload();
  t.after(()=>{feature.unload();assert.equal(events.size,0);assert.equal(root.childElementCount,0);});
  function button(label,area=root){const result=[...area.querySelectorAll('button')].find(b=>b.textContent===label);assert.ok(result,label);return result;}
  function changeFilter(label,value){
    const wrap=[...root.querySelectorAll('.tv-name-toolbar label')].find(node=>node.firstChild.textContent===label);
    assert.ok(wrap,label);const select=wrap.querySelector('select');select.value=value;
    select.dispatchEvent(new window.Event('change'));
  }
  function markFinding(){const box=root.querySelector('.tv-name-finding input');assert.ok(box);box.checked=true;box.dispatchEvent(new window.Event('change'));}
  async function click(label,area){const element=button(label,area);assert.ok(!element.disabled,label+' is disabled');element.click();await settle();}
  return {feature,contents,files,events,commands,reads,writes,opened,markdown,root,window,button,click,markFinding,changeFilter,adapterPaths};
}

test('browses and edits an authored component without a separate data store',async t=>{
  const path='Places/East Pass.md';
  const source=note('East Pass',{accepted:true}).replace('%%^End%%',
    '- {name: Naru, role: name component, language: Elvish}\n%%^End%%');
  const h=host(t,{[path]:source});
  await h.commands.get('open-name-explorer').callback();
  for (const mode of ['components','corpus']) {
    h.changeFilter('Browse',mode);
    h.changeFilter('Language','Elvish');
    const row=h.root.querySelector('.tv-name-row');
    assert.ok(row);
    assert.match(row.textContent,/Naru · Elvish · name component/);
  }
  h.root.querySelector('.tv-name-row').click();await settle();
  const form=h.root.querySelectorAll('fieldset')[1];
  const label=[...form.querySelectorAll('label')].find(label=>label.firstChild.textContent==='Meaning');
  const input=label.querySelector('input');
  input.value='East';input.dispatchEvent(new h.window.Event('input'));
  await h.click('Preview changes');await h.click('Save');
  assert.equal(readNameDocument(h.contents.get(path)).entries[1].meaning,'East');
  assert.deepEqual(h.adapterPaths,[]);
});

test('command opens a name, previews one finding and pronunciation, and advances in the filtered queue',async t=>{
  const a='Gazetteer/Masance.md',b='Gazetteer/Vale.md';
  const h=host(t,{[a]:note('Masance',{mixed:true}),[b]:note('Vale',{accepted:true})});
  assert.equal(h.reads.length,0);
  assert.equal(h.commands.get('review-active-name-block').checkCallback(true),true);
  await h.commands.get('open-name-explorer').callback();
  h.changeFilter('Browse','review');
  h.changeFilter('Review filter','lint');
  h.commands.get('review-active-name-block').checkCallback(false);await settle();
  assert.equal(h.root.querySelector('h2').textContent,'Masance');
  assert.equal(h.root.querySelectorAll('.tv-name-finding').length,1);
  assert.match(h.root.textContent,/1 other open finding/);
  await h.click('Accept pronunciation');
  h.markFinding();await h.click('Preview changes');
  assert.equal(h.writes.length,0);
  const preview=h.root.querySelector('.tv-name-preview');
  assert.match(preview.textContent,/mah-SAHNS/);
  assert.match(preview.textContent,/metadata\.names_unresolved_status/);
  assert.ok(!h.button('Save and next').disabled);
  await h.click('Save and next');
  assert.deepEqual(h.writes,[a]);
  const updated=h.contents.get(a),document=readNameDocument(updated,nameGovernance);
  assert.equal(document.entries[0].status,'documented');
  assert.equal(document.frontmatter.pronunciation,'mah-SAHNS');
  assert.match(updated,/\*\(mah-SAHNS\)\*\n> \[!taelgar-header\]/);
  assert.ok(updated.includes(mapFinding));assert.ok(!updated.includes(nameFinding));
  assert.deepEqual(readNameLint(updated).findings,[]);
  assert.equal(h.root.querySelector('h2').textContent,'Vale');
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,1);
  assert.deepEqual(h.reads.filter(path=>path===b),[b]);
  const before=h.contents.get(b);h.markFinding();await h.click('Preview changes');await h.click('Save');
  assert.deepEqual(h.writes,[a,b]);
  assert.equal(h.contents.get(b),before.split('%%^Lint%%')[0].replace('status/check/lint, ',''));
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,0);
  await h.click('Open note');
  assert.deepEqual(h.opened,[b]);
});

test('a stale note or unsaved Markdown editor leaves the reviewed draft and external text intact',async t=>{
  const path='Gazetteer/River.md',original=note('River'),h=host(t,{[path]:original});
  h.commands.get('review-active-name-block').checkCallback(false);await settle();
  await h.click('Accept pronunciation');await h.click('Preview changes');
  const external=original.replace('Seasonal floods.','Frozen in winter.');
  h.contents.set(path,external);h.events.get('modify')(h.files.get(path));
  await h.click('Save');
  assert.match(h.root.querySelector('[role=status]').textContent,/changed/);
  assert.deepEqual(h.writes,[]);
  assert.equal(h.contents.get(path),external);
  await h.click('Reload note');assert.match(h.root.textContent,/unsaved edits/);
  await h.click('Keep editing');assert.ok(!h.button('Save').disabled);
  await h.click('Reload note');await h.click('Discard edits and continue');
  h.markFinding();await h.click('Preview changes');
  assert.match(h.root.querySelector('[role=status]').textContent,/still has an open review status/);
  assert.ok(h.button('Save').disabled);assert.ok(h.button('Save and next').disabled);
  assert.deepEqual(h.writes,[]);
  await h.click('Accept pronunciation');await h.click('Preview changes');
  let editorText=external+'\nDraft in the active editor.\n';
  h.markdown.push({view:{file:h.files.get(path),getMode:()=>'source',editor:{getValue:()=>editorText}}});
  await h.click('Save');
  assert.match(h.root.querySelector('[role=status]').textContent,/changed/);
  assert.deepEqual(h.writes,[]);assert.equal(h.contents.get(path),external);
  editorText=external;await h.click('Save');
  assert.deepEqual(h.writes,[path]);assert.match(h.contents.get(path),/Frozen in winter/);
});

test('paging, search, and incremental indexing follow edits, creations, renames and deletions',async t=>{
  const records={};
  for(let i=0;i<62;i++){const title='Place '+String(i).padStart(2,'0');records['Places/'+title+'.md']=note(title);}
  const h=host(t,records);
  await h.commands.get('open-name-explorer').callback();
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,60);
  await h.click('Next');assert.equal(h.root.querySelectorAll('.tv-name-row').length,2);
  assert.match(h.root.querySelector('.tv-name-pager').textContent,/61–62 of 62/);
  h.reads.length=0;
  const input=h.root.querySelector('input[type=search]');
  input.value='lookout';input.dispatchEvent(new h.window.Event('input'));
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,0);
  const old='Places/Place 50.md',path='Places/West.md',file=h.files.get(old);
  h.contents.set(old,h.contents.get(old).replace('name: Place 50,','name: Old Lookout,'));
  h.events.get('modify')(file);await h.feature.index();
  assert.deepEqual(h.reads,[old]);
  h.files.delete(old);h.files.set(path,file);file.path=path;
  h.contents.set(path,h.contents.get(old));h.contents.delete(old);h.events.get('rename')(file,old);
  const added={path:'Places/New.md',extension:'md'};
  h.files.set(added.path,added);h.contents.set(added.path,note('New Lookout'));h.events.get('create')(added);
  await h.feature.index();
  assert.ok(!h.feature.records.has(old));assert.deepEqual([...h.reads].sort(),[old,path,added.path].sort());
  await [...h.feature.views][0].refresh();
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,2);
  h.files.delete(path);h.contents.delete(path);h.events.get('delete')(file);
  await [...h.feature.views][0].refresh();
  assert.equal(input.value,'lookout');
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,1);
  assert.match(h.root.querySelector('.tv-name-row').textContent,/New Lookout/);
});

test('filter guide explains the available choices and rows identify the field that needs attention',async t=>{
  const path='Places/Masance.md', source=note('Masance').replace(', notes: Recorded reading.','');
  const h=host(t,{[path]:source});
  await h.commands.get('open-name-explorer').callback();
  const guide=h.root.querySelector('.tv-name-filter-guide');
  assert.equal(guide.querySelector('summary').textContent,'Filter guide');
  assert.equal(guide.hasAttribute('open'),false);
  for(const select of h.root.querySelectorAll('.tv-name-toolbar select')){
    assert.ok(guide.textContent.includes(select.parentElement.firstChild.textContent));
    for(const option of select.querySelectorAll('option')){
      if(['Browse','Name status','Review filter'].includes(select.parentElement.firstChild.textContent) && option.value)
        assert.ok(guide.textContent.includes(option.textContent),option.textContent);
    }
  }
  h.changeFilter('Review filter','pronunciation');
  const reason=h.feature.records.get(path).pronunciationIssue;
  assert.match(reason,/pronunciation/i);
  assert.ok(h.root.querySelector('.tv-name-row').textContent.includes(reason));
  h.commands.get('review-active-name-block').checkCallback(false);await settle();
  assert.equal(h.root.querySelector('.tv-name-detail').textContent.split(reason).length-1,1);
});

test('name vocabulary follows the Ruby list declarations and matches exact and prefix placeholders',()=>{
  const governance=parseNameGovernance(nameGovernanceSource);
  assert.deepEqual(governance,nameGovernance);
  const custom=parseNameGovernance(nameGovernanceSource.replace('"obvious", "title", "meta"','"other"')
    .replace('"inherited from"','"from:"'));
  assert.ok(isPlaceholderPronunciation(' OTHER ',custom));
  assert.ok(!isPlaceholderPronunciation('others',custom));
  assert.ok(!isPlaceholderPronunciation('obvious',custom));
  assert.ok(isPlaceholderPronunciation(' From:other',custom));
  assert.ok(!isPlaceholderPronunciation('inherited from A',custom));
  for(const broken of [nameGovernanceSource+'linterNameStatuses:: "extra"\n',
    nameGovernanceSource.replace('"obvious", "title", "meta"','"double", "double"'),
    nameGovernanceSource.replace('"inherited from"','yes'),
    nameGovernanceSource.replace('"inherited from"',''),
    nameGovernanceSource.replace('linterOpenNameStatuses:: "proposed"','linterOpenNameStatuses:: "unknown-state"')]) {
    assert.throws(()=>parseNameGovernance(broken),/_vault\/Name Metadata\.md/);
  }
});

test('changing the live name vocabulary invalidates open previews, selectors and the review queue',async t=>{
  const path='Places/Delta.md',source=note('Delta');
  const h=host(t,{[path]:source});
  h.commands.get('review-active-name-block').checkCallback(false);await settle();
  await h.click('Accept pronunciation');await h.click('Preview changes');
  const view=[...h.feature.views][0],previous=view.note,preview=view.preview;
  assert.ok(preview);
  const changed=nameGovernanceSource.replaceAll('"proposed"','"tentative"')
    .replace('"obvious", "title", "meta"','"mah-sahns"');
  h.contents.set(nameGovernancePath,changed);
  // The vault's change notification may arrive after the reviewer's save click.
  await assert.rejects(h.feature.save(previous,preview),/vocabulary changed/);
  h.events.get('modify')(h.files.get(nameGovernancePath));
  assert.ok(h.button('Save').disabled);
  await assert.rejects(h.feature.save(previous,preview),/vocabulary changed/);
  await view.refresh();
  const vocab=await h.feature.governance();
  assert.equal(h.feature.records.get(path).governance,vocab);
  assert.ok(vocab.openNameStatuses.includes('tentative'));
  function statusChoices() {
    const wrap=[...h.root.querySelectorAll('.tv-name-toolbar label')].find(label=>label.firstChild.textContent==='Name status');
    return [...wrap.querySelectorAll('option')].map(option=>option.value);
  }
  assert.ok(statusChoices().includes('tentative'));assert.ok(!statusChoices().includes('proposed'));
  assert.deepEqual(h.writes,[]);
  assert.equal(view.entries[0].status,'documented');
  await h.click('Preview changes');
  assert.match(h.root.querySelector('[role=status]').textContent,/pronounceable/);
  assert.ok(h.button('Save').disabled);
  h.contents.set(path,source.replace('status: proposed','status: tentative'));
  h.events.get('modify')(h.files.get(path));await view.refresh();
  h.changeFilter('Name status','tentative');
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,1);
  assert.ok(h.feature.records.get(path).reviewReasons.includes('tentative'));
  assert.match(h.feature.records.get(path).validationProblem,/pronounceable/);
});

test('missing and invalid governance explain how to recover, and creating or repairing it rebuilds the index',async t=>{
  const path='Places/Hollow.md',h=host(t,{[path]:note('Hollow')});
  const declaration=h.files.get(nameGovernancePath);
  h.files.delete(nameGovernancePath);
  await h.commands.get('open-name-explorer').callback();
  assert.match(h.root.querySelector('[role=status]').textContent,/Restore _vault\/Name Metadata\.md/);
  const view=[...h.feature.views][0];
  h.files.set(nameGovernancePath,declaration);
  h.contents.set(nameGovernancePath,'# Empty\n');
  h.events.get('create')(declaration);await view.refresh();
  assert.match(h.root.querySelector('[role=status]').textContent,/linterNameStatuses:: declaration/);
  assert.equal(h.feature.records.size,0);
  h.contents.set(nameGovernancePath,nameGovernanceSource);h.events.get('modify')(declaration);
  await view.refresh();
  assert.doesNotMatch(h.root.querySelector('[role=status]').textContent,/unavailable|Restore|declaration/);
  assert.equal(h.root.querySelectorAll('.tv-name-row').length,1);
  assert.deepEqual(h.writes,[]);
});

test('alternate co-primary corrections and omissions preserve the displayed pronunciation through Save',async t=>{
  const path='Places/Reaver Coast.md';
  const prefix=['---','tags: [place]','typeOf: realm','name: Reaver Coast','pronunciation: REE-ver kohst','---',
    '# Reaver Coast','*(REE-ver kohst)*','> [!taelgar-header]','> (realm)','','The coast.','',''].join('\n');
  const original=prefix+'%%^Metadata:names:v1%%\n'+
    '- {name: Tengravar, role: primary, language: Katonylev, pronunciation: TENG-rah-vahr, status: proposed}\n'+
    '- {name: Reaver Coast, role: primary, language: Common, status: documented}\n%%^End%%\n';
  const h=host(t,{[path]:original});
  h.commands.get('review-active-name-block').checkCallback(false);await settle();
  const forms=()=>[...h.root.querySelectorAll('fieldset')];
  assert.deepEqual(forms().map(form=>form.querySelector('legend').textContent),[
    'Primary name · Tengravar','Primary name (note header) · Reaver Coast'
  ]);
  function typePronunciation(form,value) {
    const label=[...form.querySelectorAll('label')].find(el=>el.firstChild.textContent==='Pronunciation');
    const input=label.querySelector('input');input.value=value;input.dispatchEvent(new h.window.Event('input'));
  }
  async function save(){
    await h.click('Preview changes');await h.click('Save');
    return readNameDocument(h.contents.get(path),nameGovernance);
  }

  typePronunciation(forms()[0],'TEN-grah-vahr');
  await h.click('Accept pronunciation',forms()[0]);
  const corrected=await save();
  assert.equal(corrected.entries[0].pronunciation,'TEN-grah-vahr');
  assert.equal(corrected.entries[0].status,'documented');
  assert.equal(h.contents.get(path).split('%%^Metadata:names:v1%%')[0],prefix);

  await h.click('Accept form without pronunciation',forms()[0]);
  const omitted=await save();
  assert.equal(omitted.entries[0].pronunciation,undefined);
  assert.deepEqual(omitted.entries.map(entry=>entry.role),['primary','primary']);
  assert.equal(h.contents.get(path).split('%%^Metadata:names:v1%%')[0],prefix);

  typePronunciation(forms()[1],'REE-vur kohst');
  await h.click('Accept pronunciation',forms()[1]);
  await h.click('Remove form',forms()[0]);
  const displayed=await save();
  assert.equal(displayed.frontmatter.pronunciation,'REE-vur kohst');
  assert.deepEqual(displayed.entries.map(entry=>entry.name),['Reaver Coast']);
  assert.match(h.contents.get(path),/\*\(REE-vur kohst\)\*\n> \[!taelgar-header\]/);
  assert.deepEqual(h.writes,[path,path,path]);
});
