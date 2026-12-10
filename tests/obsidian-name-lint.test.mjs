import test from 'node:test';
import {nameGovernance} from './helpers/name-governance.mjs';
import assert from 'node:assert/strict';
import {readNameLint,resolveNameLint} from '../obsidian/taelgarverse/names/lint.mjs';

const name='- [ ] **Warning — metadata.names_unresolved_status:** Confirm the proposed pronunciation.';
const alias='- [ ] **Warning — metadata.names_unresolved_status:** Confirm the older form.';
const mapping='- [ ] **Warning — metadata.map_location_missing:** Verify the location.';
const prose='- [ ] **Suggestion — editorial.public_material_candidate:** Publish the naming comment.';
const fixed='- [x] **Warning — metadata.map_location_missing:** Map coordinates confirmed.';
const pronunciation='- [ ] **Warning — pronunciation.missing_or_exception:** Is a reading needed?';
const header='---\nlintedAt: "2026-03-04"\nlintVersion: "3.5"\ntags: [place, status/check/lint, status/check/name]\n---\n';
const article='# Example\n\nA river.\n\n%%^Metadata:names:v1%%\n- {name: Example, language: unknown}\n%%^End%%\n\n';
function report(tasks,{editorial='',after=''}={}) {
  return ['%%^Lint%%','## Taelgar note lint','','### Applied changes','- None.','','### Validated judgments',
    '- No additional validated judgments.','',...(editorial?['### Editorial assessment',editorial,'']:[]),
    '### Open findings','',...tasks,...(after?['',after]:[]),'%%^End%%',''].join('\n');
}

test('a mixed report removes a chosen naming item and its continuations only',()=>{
  const issue=name+'\n  The language is unknown.\n\n  Check the older records.\n';
  const source=header+article+report([issue,mapping,'',prose],{
    editorial:'**Underdeveloped**: The seasonal floods are missing.',
    after:'### DM evidence\n- [[Old river notes]]'
  });
  const result=readNameLint(source);
  assert.equal(result.otherOpenCount,2);
  assert.equal(result.problem,'');
  assert.deepEqual(result.findings.map(({rule,severity,text})=>({rule,severity,text})),[
    {rule:'metadata.names_unresolved_status',severity:'Warning',text:issue.trimEnd()}
  ]);
  assert.equal(resolveNameLint(source,[result.findings[0].id]),source.replace(issue,''));
});

test('task identity is per occurrence and survives an edit above an identical report',()=>{
  const source=header+article+report([name,alias,name,pronunciation,mapping]);
  const result=readNameLint(source);
  assert.equal(new Set(result.findings.map(x=>x.id)).size,4);
  const edited=source.replace('language: unknown','language: Common');
  const after=resolveNameLint(edited,[result.findings[2].id,result.findings[3].id]);
  assert.equal(after,edited.replace(name+'\n'+pronunciation+'\n',''));
  assert.throws(()=>resolveNameLint(edited.replace('older form','documented form'),[result.findings[1].id]),/changed/);
  assert.throws(()=>resolveNameLint(edited,[result.findings[0].id,'foreign']),/changed/);
});

test('resolving the last unchecked task removes the report and only the lint tag',()=>{
  const part=report([fixed,name],{after:'### DM evidence\n- [[Maps]]'});
  const source=(header+article+part).replaceAll('\n','\r\n');
  const result=readNameLint(source);
  assert.equal(result.otherOpenCount,0);
  assert.equal(result.reportText,part.replaceAll('\n','\r\n'));
  const updated=resolveNameLint(source,[result.findings[0].id]);
  assert.equal(updated,(header.replace('status/check/lint, ','')+article).replaceAll('\n','\r\n'));
  assert.deepEqual(readNameLint(updated),{hasReport:false,findings:[],otherOpenCount:0,problem:'',reportText:''});
  assert.equal(resolveNameLint(updated,[]),updated);
  assert.throws(()=>resolveNameLint(updated,[result.findings[0].id]),/changed/);
});

test('frontmatter tag cleanup preserves surrounding fields, comments and list style',()=>{
  for(const [before,after] of [
    ["tags: [ 'status/check/lint', place] # keep","tags: [ place] # keep"],
    ['tags: [place, "status/check/lint"]','tags: [place]'],
    ['tags: [status/check/lint]','tags: []'],
    ['tags: [status/check/lint,]','tags: []'],
    ['tags: status/check/lint # keep','tags: [] # keep'],
    ['tags:\n  - place\n  - status/check/lint\n  - status/check/name','tags:\n  - place\n  - status/check/name'],
    ['tags:\n  - place\n  - status/check/lint # keep','tags:\n  - place\n   # keep'],
    ['tags:\n  - status/check/lint # keep','tags:\n  [] # keep'],
    ['tags: [place]','tags: [place]'],
    ['aliases: [Other]','aliases: [Other]'],
  ]) {
    const start='\ufeff---\nname: Example\n'+before+'\nlintVersion: "3.5"\n---\n'+article;
    const source=start+report([name]);
    assert.equal(resolveNameLint(source,[readNameLint(source).findings[0].id]),start.replace(before,after));
  }
  for(const scope of ['tags: &t [place, status/check/lint]\nother: *t','tags: [status/check/lint, status/check/lint]']) {
    const source='---\n'+scope+'\n---\n'+article+report([name]);
    assert.throws(()=>resolveNameLint(source,[readNameLint(source).findings[0].id]),/frontmatter|ambiguous/);
  }
});

test('unsupported reports cannot clear other open work',()=>{
  const src=header+article+report([name]);
  const odd=[
    src.replace('%%^Lint%%','%%^Campaign:none%%\n%%^Lint%%'),
    src.replace('### Applied changes','### Earlier report'),
    src.replace('### Validated judgments','### Applied changes'),
    src.replace('- None.','- [ ] Unfinished'),
    src.replace(name,name+'\n  - [ ] Nested work'),
    src.replace(name,name+'\n\nUnowned paragraph'),
    src.replace(name,name+'\n- [ ] Nonstandard finding'),
    src.replace(name,name+'\n### DM evidence\n- Text requiring a decision'),
    src.replace('### Open findings','### Open findings\n%%^Metadata:any:v1%%'),
    src+'Later note text',src+report([name]),src.slice(0,-'%%^End%%\n'.length)
  ];
  for(const source of odd) {
    const result=readNameLint(source);
    assert.equal(result.hasReport,true);
    assert.ok(result.problem);
    assert.deepEqual(result.findings,[]);
    assert.throws(()=>resolveNameLint(source,['bogus']));
  }
  const editorialSource=header+article+report([name],{editorial:'**Underdeveloped**: the central history is missing.'});
  const {findings}=readNameLint(editorialSource);
  assert.throws(()=>resolveNameLint(editorialSource,[findings[0].id]),/editorial assessment/);
});

test('only actual report markers count and consistent task indentation is supported',()=>{
  const example='\n```markdown\n'+report([name])+'```\n';
  assert.equal(readNameLint(header+example).hasReport,false);
  const source=header+example+article+report(['  '+name,'    With the source.','  '+mapping]);
  const result=readNameLint(source);
  assert.equal(result.problem,'');
  assert.equal(result.findings.length,1);
  assert.equal(resolveNameLint(source,[result.findings[0].id]),source.replace('  '+name+'\n    With the source.\n',''));
});

test('reviewing multiple forms ties each unresolved-status finding to the corrected form',async()=>{
  const {prepareNameReview}=await import('../obsidian/taelgarverse/names/review.mjs');
  const {readNameDocument}=await import('../obsidian/taelgarverse/names/document.mjs');
  const source=[
    '---','tags: [place, status/check/lint]','---','# River','',
    '%%^Metadata:names:v1%%','- {name: Alder, language: Common, status: proposed}',
    '- {name: Silve, language: Elvish, status: disputed}','%%^End%%','',
    '%%^Lint%%','## Taelgar note lint','### Applied changes','- None.',
    '### Validated judgments','- No additional validated judgments.','### Open findings',
    '- [ ] **Warning — metadata.names_unresolved_status:** Confirm the form Alder.',
    '- [ ] **Warning — metadata.names_unresolved_status:** Resolve the language of Silve.','%%^End%%','',
  ].join('\n');
  const doc=readNameDocument(source,nameGovernance);
  doc.entries[0].status='documented';
  const ids=readNameLint(source).findings.map(f=>f.id);
  const apply=findingIds=>prepareNameReview(source,'River.md',{entries:doc.entries,findingIds,governance:nameGovernance}).after;
  assert.throws(()=>apply(ids),/still has an open review status/);
  assert.throws(()=>apply([ids[1]]),/still has an open review status/);
  const partial=apply([ids[0]]);
  assert.equal(readNameLint(partial).findings.length,1);
  assert.match(readNameLint(partial).findings[0].text,/Silve/);
});
