import test from 'node:test';
import assert from 'node:assert/strict';
import {nameGovernance} from './helpers/name-governance.mjs';
import {getNameRecord,nameExplorerPath} from '../obsidian/taelgarverse/names/catalog.mjs';

function recordFor(path,source,options={}) {
  return getNameRecord(path,source,{governance:nameGovernance,...options});
}

function note(tags,block='',more='') {
  return '---\ntags: ['+tags+']\n'+more+'---\n# Example\n'+(block?'\n%%^Metadata:names:v1%%\n'+block+'\n%%^End%%\n':'');
}
const forms=[
  '- {name: Élan, role: historical, language: Elvish, status: documented}',
  '- {name: Eln, role: primary, language: unknown, status: proposed}',
  '- {name: El, role: name component, language: Elvish}',
].join('\n');
const path='Things/Harp.md';

test('content scope includes primary sources, objects, events and tentative notes; skips infrastructure',()=>{
  for(const file of ['Worldbuilding/Tentative/Example.md','Primary Sources/A Book.md',path,'Events/Treaty.md'])
    assert.equal(nameExplorerPath(file),true);
  for(const file of ['_vault/Name Metadata.md','_sessions/A.md','Worldbuilding/Agentic Review/Names.md',
    'Things/_generated/Summary.md','Things/AGENTS.md','.obsidian/file.md','Things/cover.png'])
    assert.equal(nameExplorerPath(file),false);
  const item=recordFor('Primary Sources/A Book.md',note('source'));
  assert.equal(item.noteType,'source');
  assert.equal(item.hasBlock,false);
  assert.deepEqual(item.entries,[]);
  assert.deepEqual(item.reviewReasons,['Missing name block']);
});

test('a stored block is indexed by actual forms and explicit primary even without a named tag',()=>{
  const found=recordFor('Worldbuilding/Tentative/Eln.md',note('background, status/check/name',forms));
  assert.equal(found.title,'Eln');
  assert.deepEqual(found.entries.map(n=>n.name),['Élan','Eln','El']);
  assert.equal(found.hasBlock,true);
  assert(found.reviewReasons.includes('status/check/name'));
  assert(found.reviewReasons.includes('proposed'));
  assert.equal(found.components.find(x=>x.name==='El').role,'name component');
  assert.deepEqual(found.components.filter(x=>x.corpus).map(x=>x.name),['Élan','El']);
});

test('meta or background title alone cannot assert a subject; active-note review can start from the note',()=>{
  const source=note('background','','name: History of Example\n');
  assert.equal(recordFor('Background/History.md',source),null);
  const active=recordFor('Background/History.md',source,{includeUnmarked:true});
  assert.deepEqual(active.entries,[]);
  assert.equal(active.title,'History of Example');
  const tagged=recordFor('Background/Note.md',note('background, status/check/name'));
  assert(tagged.reviewReasons.includes('status/check/name'));
  assert.equal(tagged.entries.length,0);
});

test('invalid scalar fields remain editable, with strings for sorting and a separate review reason',()=>{
  const record=recordFor(path,note('object','- {name: 15, language: 20, status: 12}'));
  assert.equal(record.problem,'');
  assert(record.validationProblem);
  assert(record.reviewReasons.includes(record.validationProblem));
  assert.equal(record.title,'Harp');
  assert.deepEqual(record.entries,[{name:15,language:20,status:12}]);
  assert.deepEqual(record.components,[]);
});

test('co-primary alternate first is separate from the displayed form and its pronunciation',()=>{
  const alternate='- {name: Tengravar, role: primary, language: Katonylev, pronunciation: TENG-rah-vahr}';
  const display='- {name: Reaver Coast, role: primary, language: Common}';
  for(const [path,front] of [['Gazetteer/Reaver Coast.md',''],['Gazetteer/Historical filename.md','name: Reaver Coast\n']]){
    const record=recordFor(path,note('place',[alternate,display].join('\n'),front));
    assert.equal(record.title,'Reaver Coast');
    assert.equal(record.validationProblem,'');
    assert.equal(record.pronunciationIssue,'');
    assert.deepEqual(record.reviewReasons,[]);
    assert.deepEqual(record.entries.map(e=>e.name),['Tengravar','Reaver Coast']);
    assert.equal(record.entries[1].pronunciation,undefined);
  }
});

test('the display-form pronunciation is reviewable for a conflict or a missing frontmatter value, with or without notes',()=>{
  for(const notes of ['',', notes: From recorded speech']) {
    for(const accepted of ['', 'pronunciation: other\n','pronunciation: ri-VAY\n']) {
      const record=recordFor('Gazetteer/Rivay.md',note('place','- {name: Rivay, language: Common, pronunciation: ri-VAY'+notes+'}',accepted));
      assert.equal(record.validationProblem,'');
      assert.equal(record.problem,'');
      if(accepted.includes('ri-VAY'))assert.deepEqual(record.reviewReasons,[]);
      else {
        assert.match(record.pronunciationIssue,/ri-VAY/);
        assert(record.pronunciationIssue.toLowerCase().includes(accepted?'other':'missing'));
        assert(record.reviewReasons.includes(record.pronunciationIssue));
      }
    }
  }
});

test('declared open statuses, vocabulary and named-subject hints follow the supplied vault governance',()=>{
  const governance={...nameGovernance,nameStatuses:[...nameGovernance.nameStatuses,'pending'],
    openNameStatuses:['pending'],commonNamedSubjectTags:['festival']};
  const pending=recordFor('Events/Rivay.md',note('festival','- {name: Rivay, language: Common, status: pending}'),{governance});
  assert.equal(pending.governance,governance);
  assert.equal(pending.noteType,'festival');
  assert.deepEqual(pending.reviewReasons,['pending']);
  const proposed=recordFor('Events/Rivay.md',note('festival','- {name: Rivay, language: Common, status: proposed}'),{governance});
  assert.deepEqual(proposed.reviewReasons,[]);
  assert.equal(recordFor('People/Ada.md',note('person'),{governance}),null);
});
