import assert from 'node:assert/strict';
import test from 'node:test';
import {
  displayNameIndex, pronunciationReview, readNameDocument, structuredMarkerLines, writeNameDocument
} from '../obsidian/taelgarverse/names/document.mjs';

import {nameGovernance as governance} from './helpers/name-governance.mjs';

const block = body => '%%^Metadata:names:v1%%\n' + body + '\n%%^End%%\n';
const report = '%%^Lint%%\n### Open findings\n- [ ] review it\n%%^End%%\n';
const entry = {name:'Aistanë',language:'Elvish'};

test('reads quoted keys, multiline entries, unknown fields and explicit primary', () => {
  const source = block('- {"name": "Istaros", "language": "unknown", derivedFrom: Aistanë}\n- name: Aistanë\n  language: Elvish\n  role: primary\n  notes: |-\n    First line\n    second line\n  custom: {id: 1}');
  const doc = readNameDocument(source);
  assert.equal(doc.problem,'');
  assert.equal(doc.validationProblem,'');
  assert.deepEqual(doc.entries,[{name:'Istaros',language:'unknown',derivedFrom:'Aistanë'},
    {...entry,role:'primary',notes:'First line\nsecond line',custom:{id:1}}]);
  assert.equal(displayNameIndex(doc.entries,'Istaros'),0);
  assert.equal(displayNameIndex([entry]),0);
  assert.equal(displayNameIndex([]),-1);
  assert.equal(writeNameDocument(source,{governance,entries:doc.entries}),source);
});

test('ignores quoted examples, frontmatter values, comments and fenced examples in a report', () => {
  const source = '---\nnotes: |\n  %%^Lint%%\n---\n' +
    '~~~yaml\n'+block('- {}')+'~~~\n' +
    '> %%^Metadata:names:v1%%\n<!--\n'+block('- {}')+'-->\n' +
    '%% commented example\n'+block('- {}')+'%%\n' +
    '# Page\n'+report.replace('review it','review it\n```md\n'+block('- {}')+'```');
  assert.deepEqual(structuredMarkerLines(source).map(x=>x.marker),['Lint','End']);
  const result = readNameDocument(source);
  assert.equal(result.problem,'');
  assert.equal(result.hasBlock,false);
  const after = writeNameDocument(source,{governance,entries:[entry]});
  assert.equal(after.replace(block('- {name: Aistanë, language: Elvish}')+'\n','').replace('# Page\n\n','# Page\n'),source);
});

test('patches corrected pronunciation, source note and acceptance with precise source edits', () => {
  const source = ('---\ntags: [place]\nname: Istaros\naliases: [River Istaros]\nwhereabouts: Taelgar\n---\n# Istaros\n' +
    block('- {name: Test, role: alias, language: unknown} # retained\n' +
    '# Historic source\n- name: Istaros\n  role: primary\n  language: unknown\n  pronunciation: old # kept\n' +
    '  notes: spelling\n  status: proposed\n  x-custom: {language: test}\n')+report).replaceAll('\n','\r\n');
  const {entries} = readNameDocument(source);
  entries[1] = {...entries[1],pronunciation:'ISS-tah-rohs',notes:'Spelling in [[Record]].',status:'documented'};
  const after = writeNameDocument(source,{governance,entries,primaryPronunciation:entries[1].pronunciation});
  assert.equal(after,source.replace('whereabouts:','pronunciation: "ISS-tah-rohs"\r\nwhereabouts:')
    .replace('old # kept','"ISS-tah-rohs" # kept').replace('notes: spelling','notes: "Spelling in [[Record]]."')
    .replace('status: proposed','status: "documented"'));
  assert.deepEqual(readNameDocument(after).entries,entries);
  assert.throws(()=>writeNameDocument(source,{governance,entries:[entries[0],{name:'Istaros',language:'unknown'}]}),/custom name field/);
});

test('updates form structure, reorders rows and keeps comments with the existing form', () => {
  const s = block('# note header\n- {name: A, language: unknown}\n\n# note on B\n' +
    '- {name: B, language: "Common", notes: "old", role: alias} # B source\n- name: C\n  language: unknown\n# end comment');
  const {entries} = readNameDocument(s);
  const edited = [{...entries[1],notes:'corrected'},entry,{...entries[0],meaning:'A, B: C'}];
  const out = writeNameDocument(s,{governance,entries:edited});
  assert.deepEqual(readNameDocument(out).entries,edited);
  assert.match(out,/# note on B\n- \{name: B, language: "Common", notes: "corrected", role: alias\} # B source/);
  assert.match(out,/# note header/);
  assert.match(out,/# end comment\n%%\^End%%/);
  assert.doesNotMatch(out,/name: C/);
});

test('handles alternate pronunciation without updating frontmatter and can explicitly remove a primary pronunciation', () => {
  const source = '---\nname: Name\npronunciation: "naym"  # author note\nPOV: modern\n---\n' +
    block('- {name: Name, language: Common, pronunciation: naym}\n- {name: Form, language: unknown, pronunciation: form, notes: Spelling.}');
  const {entries} = readNameDocument(source);
  entries[1].pronunciation = 'fawrm';
  let out = writeNameDocument(source,{governance,entries});
  assert.equal(readNameDocument(out).frontmatter.pronunciation,'naym');
  delete entries[0].pronunciation;
  out = writeNameDocument(out,{governance,entries,primaryPronunciation:''});
  assert.equal(readNameDocument(out).frontmatter.pronunciation,undefined);
  assert.match(out,/name: Name\n# author note\nPOV: modern/);
  assert.equal(readNameDocument(out).entries[1].pronunciation,'fawrm');
});

test('supports new notes, legacy quoted keys, compact JSON flow and YAML 1.1 ambiguous strings', () => {
  const form = {name:'yes',language:'null',pronunciation:'yehs'};
  const created = writeNameDocument('',{governance,entries:[form],primaryPronunciation:'yehs'});
  assert.match(created,/^---\npronunciation: "yehs"\n---/);
  assert.match(created,/- \{name: "yes", language: "null"/);
  const flow = block('[{"name":"Form","language":"unknown"}]');
  const updated = writeNameDocument(flow,{governance,entries:[entry]});
  assert.deepEqual(readNameDocument(updated).entries,[entry]);
});

test('refuses ambiguous blocks and lets the editor correct field-level schema problems', () => {
  for (const source of [block('- {}')+block('- {}'),'%%^Metadata:names:v1%%\n- x\n',
    block('- {name: X, name: Y}'),block('- not a mapping'),block('- {}').replace(':v1',':v99')]) {
    assert.ok(readNameDocument(source).problem);
    assert.throws(()=>writeNameDocument(source,{governance,entries:[entry]}));
  }
  const incomplete = block('- {name: Test}');
  assert.match(readNameDocument(incomplete).validationProblem,/language/);
  assert.deepEqual(readNameDocument(writeNameDocument(incomplete,{governance,entries:[{name:'Test',language:'unknown'}]})).entries,[{name:'Test',language:'unknown'}]);
  for (const invalid of [[],[entry,entry],[{...entry,status:'unknown'}],[{...entry,pronunciation:'obvious'}],
    [{...entry,pronunciation:'InHERITED FROM another'}]]) {
    assert.throws(()=>writeNameDocument(incomplete,{governance,entries:invalid}));
  }
});

test('preserves literal Markdown markers inside YAML strings and fills an empty pronunciation field', () => {
  const source = '---\nname: T\npronunciation: # intentionally blank\n---\n' +
    block('- name: T\n  language: unknown\n  pronunciation: tee\n  notes: |\n    %%^End%%\n    100%% done <!--');
  const {entries,problem} = readNameDocument(source);
  assert.equal(problem,'');
  const after = writeNameDocument(source,{governance,entries,primaryPronunciation:'tee'});
  assert.equal(after,source.replace('pronunciation: #','pronunciation: "tee" #'));
  const withoutComment = source.replace(' # intentionally blank','');
  assert.equal(writeNameDocument(withoutComment,{governance,entries,primaryPronunciation:'tee'}),withoutComment.replace('pronunciation:\n','pronunciation: "tee"\n'));
});

test('co-primary forms retain their roles and only the displayed form supplies the YAML pronunciation', () => {
  const body = block('- {name: Tengravar, role: primary, pronunciation: TENG-rah-vahr, language: Katonylev, status: documented}\n' +
    '- {name: Reaver Coast, role: primary, language: Common, status: documented}');
  const source = '---\nname: Reaver Coast\n---\n' + body;
  const {entries,frontmatter,validationProblem} = readNameDocument(source,governance);
  assert.equal(validationProblem,'');
  assert.deepEqual(entries.map(form=>form.role),['primary','primary']);
  assert.equal(displayNameIndex(entries,'reAvEr   CoAsT'),1);
  assert.equal(displayNameIndex(entries,'Different coast'),-1);
  assert.equal(displayNameIndex([entries[0]],'Reaver Coast'),-1);
  assert.equal(displayNameIndex(entries),-1);
  assert.equal(displayNameIndex([...entries,{...entries[1],name:'REAVER coast'}],'Reaver Coast'),-1);
  assert.equal(pronunciationReview(entries,frontmatter,'Tengravar.md'),'');
  assert.equal(writeNameDocument(source,{governance,entries}),source);
  assert.throws(()=>writeNameDocument(source,{governance,entries,primaryPronunciation:'TENG-rah-vahr'}),/displayed name/);

  entries[1].pronunciation='REE-ver kohst';
  assert.match(pronunciationReview(entries,frontmatter,'irrelevant.md'),/Missing YAML pronunciation for Reaver Coast.*REE-ver kohst/);
  const accepted = writeNameDocument(source,{governance,entries,primaryPronunciation:'REE-ver kohst'});
  assert.equal(readNameDocument(accepted).frontmatter.pronunciation,'REE-ver kohst');
  assert.equal(pronunciationReview(entries,{pronunciation:'  ree-ver   KOHST  '},'Gazetteer/Reaver Coast.md'),'');
  assert.match(pronunciationReview(entries,{pronunciation:'old'},'Gazetteer\\Reaver Coast.md'),/Pronunciation conflict for Reaver Coast.*old.*REE-ver kohst/);
  for (const status of [undefined,'disputed','unresolved','documented','invented']) {
    assert.match(pronunciationReview([{...entries[1],status}],{name:'Reaver Coast'}),/Missing YAML pronunciation/);
  }
});

test('clearing an alternate form preserves the displayed pronunciation, including when missing from its block entry', () => {
  const source = '---\npronunciation: EST-uh-ree\n---\n' + block('- {name: Alternate, role: primary, language: Common, pronunciation: aaa}\n' +
    '- {name: Estuary, language: Common}');
  const {entries} = readNameDocument(source);
  delete entries[0].pronunciation;
  const out = writeNameDocument(source,{governance,entries,displayName:'Estuary'});
  assert.equal(readNameDocument(out).frontmatter.pronunciation,'EST-uh-ree');
  const clearBoth = writeNameDocument(source,{governance,entries,displayName:'Estuary',primaryPronunciation:''});
  assert.equal(readNameDocument(clearBoth).frontmatter.pronunciation,undefined);
  assert.throws(()=>writeNameDocument(source,{governance,entries:[entries[0]],displayName:'Estuary',primaryPronunciation:''}),/displayed name/);
});

test('reads structurally without governance and uses the vault vocabulary for every validated edit', () => {
  const custom = {...governance,nameStatuses:['researching'],openNameStatuses:['researching'],
    pronunciationPlaceholders:['pending'],pronunciationPlaceholderPrefixes:['same as']};
  const input = block('- {name: Aistanë, language: Elvish, status: researching, pronunciation: obvious}');
  const result = readNameDocument(input);
  assert.equal(result.validationProblem,'');
  assert.equal(readNameDocument(input,custom).validationProblem,'');
  assert.match(readNameDocument(input,governance).validationProblem,/Unknown name status/);
  assert.equal(writeNameDocument(input,{governance:custom,entries:result.entries}),input);
  assert.throws(()=>writeNameDocument(input,{entries:result.entries}),/governance/);
  for (const pronunciation of ['Pending','Same as the original']) {
    assert.throws(()=>writeNameDocument(input,{governance:custom,entries:[{...entry,pronunciation}]}),/pronounceable/);
  }
  assert.throws(()=>writeNameDocument(input,{governance:custom,entries:[{...entry,status:'documented'}]}),/Unknown name status/);
});
