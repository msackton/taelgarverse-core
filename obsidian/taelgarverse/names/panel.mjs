import {displayNameIndex, pronunciationReview} from './document.mjs';
import {reviewHunks} from './review.mjs';

const browseModes = [
  ['names','All names','Every indexed note, including candidates for a missing name block.'],
  ['review','Review queue','Notes with a reason to review a name, such as a proposal, a missing block, a lint finding, or a reviewer tag. Each result lists its reasons.'],
  ['components','Components','Whole names and separately recorded components from each note’s name block, with their languages and roles.'],
  ['corpus','Language corpus','Name-block examples for studying a specific language’s naming patterns. Omits Common, unknown, language-neutral, mixed, and unspecified trade forms.'],
];
const statusDescriptions = new Map([
  ['documented','Recorded in a source or accepted by a reviewer.'],
  ['inferred','Deduced from evidence.'],
  ['proposed','Suggested for adoption.'],
  ['disputed','Sources or interpretations disagree.'],
  ['unresolved','The naming question remains open.'],
]);
const reviewFilters = [
  ['','Any','Include notes with or without review work.'],
  ['lint','Open name finding','An outstanding naming or pronunciation task in the note’s lint report that can be selected here.'],
  ['missing','Missing block','An indexed note with no name block. Check whether its subject needs one.'],
  ['pronunciation','YAML pronunciation','The displayed name has a block pronunciation and the top-level YAML pronunciation is missing or differs. Other languages can have their own readings.'],
  ['invalid','Field or format issue','A name field needs a correction, or the name block or lint report cannot be read safely. Open the result for details.'],
  ['tag','Tagged for name review','The note has the status/check/name tag for human review.'],
];
const fields = [
  ['name','Name'],['language','Language'],['role','Role'],['status','Status'],
  ['pronunciation','Pronunciation'],['meaning','Meaning'],['derivedFrom','Derived from'],['notes','Notes'],
];
const pageSize = 60;
const fold = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase().trim();
const sorted = values => [...new Set(values.filter(v=>typeof v==='string' && v))].sort((a,b)=>a.localeCompare(b));
function el(parent, tag, text, className) {
  const node = parent.ownerDocument.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}
function button(parent,label,click) {
  const btn = el(parent,'button',label);
  btn.type = 'button';
  btn.addEventListener('click',click);
  return btn;
}
function select(parent,label,options,value,onChange) {
  const wrapper = el(parent,'label',label);
  const input = el(wrapper,'select');
  options.forEach(([key,text])=>{ const option=el(input,'option',text); option.value=key; });
  input.value = value;
  input.addEventListener('change',()=>onChange(input.value));
  return input;
}

export class NameExplorerPanel {
  constructor(root, feature) {
    this.root = root;
    this.feature = feature;
    this.filters = {mode:'names',query:'',language:'',type:'',status:'',work:''};
    this.rows = [];
    this.page = 0;
    this.selection = 0;
    this.revision = 0;
  }
  async open() {
    this.root.classList.add('tv-name-explorer');
    this.root.replaceChildren();
    this.toolbar = el(this.root,'div',undefined,'tv-name-toolbar');
    const guide = el(this.root,'details',undefined,'tv-name-filter-guide');
    el(guide,'summary','Filter guide');
    const instructions = el(guide,'div');
    el(instructions,'p','Browse chooses the results you start with. The other filters narrow that list together.');
    const definitions = el(instructions,'dl');
    function define(term, description, choices = []) {
      el(definitions,'dt',term);
      const descriptionEl = el(definitions,'dd',description);
      if (choices.length) {
        const list = el(descriptionEl,'ul');
        for (const [name,meaning] of choices) {
          const item = el(list,'li');
          el(item,'strong',name+'. ');
          el(item,'span',meaning);
        }
      }
      return descriptionEl;
    }
    define('Browse','Choose what each note shows.',browseModes.map(([,label,meaning])=>[label,meaning]));
    define('Search','Matches the note title or path, name form, recorded meaning, or the name a form derives from.');
    define('Language','Matches the language of a displayed form or component. Choose unknown for a form whose language is recorded as unknown.');
    define('Note type','Matches the kind of subject described by the note, such as a person, place, or group.');
    const statusDescription=define('Name status','Describes how well a name form is established. In Components and Language corpus, the note must contain a form with the chosen status.');
    this.statusGuide=el(statusDescription,'ul');
    define('Review filter','Choose a reason to inspect a note.',reviewFilters.map(([,label,meaning])=>[label,meaning]));
    this.status = el(this.root,'div','Indexing name blocks…','tv-name-status');
    this.status.setAttribute('role','status');
    const body = el(this.root,'div',undefined,'tv-name-body');
    this.list = el(body,'nav',undefined,'tv-name-list');
    this.list.setAttribute('aria-label','Matching notes');
    this.detail = el(body,'section',undefined,'tv-name-detail');
    this.detail.textContent = 'Select a note to review its names.';
    await this.refresh();
  }
  close() {
    this.closed = true;
    this.selection++;
    this.root.replaceChildren();
  }
  message(text) { if (!this.closed) this.status.textContent = text; }
  async refresh() {
    try {
      const [records,governance] = await Promise.all([this.feature.index(),this.feature.governance()]);
      if (this.closed) return;
      this.records = records;
      const newVocabulary=this.vocabulary!==governance;
      this.vocabulary=governance;
      if (newVocabulary) {
        this.statusGuide.replaceChildren();
        for (const status of governance.nameStatuses) {
          const item=el(this.statusGuide,'li');
          el(item,'strong',status);
          const meaning=statusDescriptions.get(status);
          if (meaning) el(item,'span',' — '+meaning);
        }
        if (!governance.nameStatuses.includes(this.filters.status)) this.filters.status='';
        const selected=this.note;
        if (selected && selected.record.governance!==governance) {
          const fresh=await this.feature.loadNote(selected.record.path);
          if (this.closed || this.vocabulary!==governance) return;
          if (this.note===selected && fresh.source===selected.source) this.note=fresh;
        }
        if (this.note) this.renderDetail();
      }
      if (!this.search) this.renderFilters();
      this.refreshOptions();
      this.renderList();
      const warnings = [...this.feature.readErrors].map(([path,error])=>path+' — '+error);
      if (warnings.length) this.message(warnings.join('\n'));
      else if (this.status.textContent==='Indexing name blocks…' ||
          this.status.textContent.startsWith('Name index unavailable.')) this.message('');
    } catch (error) { this.message('Name index unavailable. '+error.message); }
  }
  renderFilters() {
    const change = (key,value) => { this.filters[key]=value; this.page=0; this.renderList(); };
    select(this.toolbar,'Browse',browseModes,'names',v=>change('mode',v));
    const label=el(this.toolbar,'label','Search');
    this.search=el(label,'input');
    this.search.type='search';
    this.search.placeholder='Name, form, or note';
    this.search.addEventListener('input',()=>change('query',this.search.value));
    this.langSelect=select(this.toolbar,'Language',[['','All languages']],'',v=>change('language',v));
    this.typeSelect=select(this.toolbar,'Note type',[['','All types']],'',v=>change('type',v));
    this.statusSelect=select(this.toolbar,'Name status',[['','Any status']],'',v=>change('status',v));
    select(this.toolbar,'Review filter',reviewFilters,'',v=>change('work',v));
  }
  refreshOptions() {
    const records=[...this.records.values()];
    for (const [control,values,initial,current] of [
      [this.langSelect,records.flatMap(r=>r.entries.map(e=>typeof e.language==='string'?e.language:'')),'All languages',this.filters.language],
      [this.typeSelect,records.map(r=>r.noteType),'All types',this.filters.type],
      [this.statusSelect,this.vocabulary.nameStatuses,'Any status',this.filters.status],
    ]) {
      const choices=sorted([...values,current]);
      const signature=JSON.stringify(choices);
      if (control.dataset.options===signature) continue;
      control.replaceChildren();
      for(const value of ['',...choices]) { const option=el(control,'option',value||initial); option.value=value; }
      control.value=current;
      control.dataset.options=signature;
    }
  }
  matchingRow(record) {
    const {mode,language,type,status,work,query}=this.filters;
    if (type && type!==record.noteType) return;
    if (mode==='review' && !record.reviewReasons.length && !record.problem && !record.lint.findings.length) return;
    const tags=[record.frontmatter?.tags].flat().filter(Boolean);
    if ((work==='lint' && !record.lint.findings.length) || (work==='missing' && record.hasBlock) ||
        (work==='pronunciation' && !record.pronunciationIssue) ||
        (work==='invalid' && !(record.problem||record.validationProblem||record.lint.problem)) ||
        (work==='tag' && !tags.some(t=>String(t).replace(/^#/,'')==='status/check/name'))) return;
    const components=mode==='components'||mode==='corpus';
    if (components && status && !record.entries.some(e=>e.status===status)) return;
    const q=fold(query), noteMatch=fold(record.path+' '+record.title).includes(q);
    let forms=components?record.components:record.entries;
    if(components && mode==='corpus') forms=forms.filter(e=>e.corpus);
    const matches=forms.filter(form=>(!language||form.language===language) && (components||!status||form.status===status) &&
      (noteMatch || fold([form.name,form.meaning,form.derivedFrom,form.form].filter(Boolean).join(' ')).includes(q)));
    if (!matches.length && (forms.length || components || language || status || !noteMatch)) return;
    const summary = components
      ? matches.map(f=>[f.name,f.language,f.role,f.source].filter(Boolean).join(' · ')).join('\n')
      : matches.map(f=>[f.name,f.language,f.status].filter(Boolean).join(' · ')).join('\n');
    return {record,summary};
  }
  renderList() {
    if (!this.records || this.closed) return;
    this.rows=[...this.records.values()].map(record=>this.matchingRow(record)).filter(Boolean)
      .sort((a,b)=>a.record.title.localeCompare(b.record.title)||a.record.path.localeCompare(b.record.path));
    this.page=Math.max(0,Math.min(this.page,Math.ceil(this.rows.length/pageSize)-1));
    this.list.replaceChildren();
    const tools=el(this.list,'div',undefined,'tv-name-pager');
    const prev=button(tools,'Previous',()=>{this.page--;this.renderList();});
    prev.disabled=!this.page;
    el(tools,'span',this.rows.length ? (this.page*pageSize+1)+'–'+Math.min(this.rows.length,(this.page+1)*pageSize)+' of '+this.rows.length : '0 notes');
    const next=button(tools,'Next',()=>{this.page++;this.renderList();});
    next.disabled=(this.page+1)*pageSize>=this.rows.length;
    for(const {record,summary} of this.rows.slice(this.page*pageSize,(this.page+1)*pageSize)) {
      const row=button(this.list,'',()=>void this.select(record.path));
      row.className='tv-name-row';
      if(record.path===this.note?.record.path)row.setAttribute('aria-current','true');
      el(row,'strong',record.title);
      el(row,'small',record.path);
      if (summary) el(row,'span',summary);
      if(record.reviewReasons.length) el(row,'small',record.reviewReasons.join(' · '));
    }
  }
  async select(path,force=false) {
    if (this.saving || this.closed) return;
    if (this.dirty && !force) {
      this.message('You have unsaved edits. ');
      button(this.status,'Discard edits and continue',()=>void this.select(path,true));
      button(this.status,'Keep editing',()=>this.message(''));
      return;
    }
    const token=++this.selection;
    try {
      const note=await this.feature.loadNote(path);
      if (this.closed || token!==this.selection) return;
      this.note=note;
      this.entries=structuredClone(note.record.entries);
      this.findings=new Set();
      this.primaryPronunciation=undefined;
      this.dirty=false;
      this.preview=null;
      this.revision++;
      const index=this.rows.findIndex(row=>row.record.path===path);
      if(index>=0)this.page=Math.floor(index/pageSize);
      this.renderList();
      this.renderDetail();
      this.message('');
      this.detail.scrollTop=0;
    } catch(error) { if(token===this.selection)this.message(error.message); }
  }
  governanceChanged() {
    this.vocabulary=null;
    this.invalidatePreview();
  }
  changed() {
    this.dirty=true;
    if (this.primaryPronunciation!==undefined) {
      const displayForm=this.entries[displayNameIndex(this.entries,this.note.record.title)];
      if (!displayForm || (displayForm.pronunciation??'')!==this.primaryPronunciation) this.primaryPronunciation=undefined;
    }
    this.invalidatePreview();
    this.showPronunciationReview();
  }
  invalidatePreview() {
    this.revision++;
    this.preview=null;
    if (this.acceptedDisplay) this.acceptedDisplay.textContent=(this.primaryPronunciation??this.note.record.frontmatter?.pronunciation)||'None';
    this.previewBox?.replaceChildren();
    if(this.saveButton)this.saveButton.disabled=true;
    if(this.advanceButton)this.advanceButton.disabled=true;
  }
  advance(path) {
    if(path) return this.select(path,true);
    this.message('End of the filtered list.');
  }
  nextPath() {
    const i=this.rows.findIndex(({record})=>record.path===this.note.record.path);
    return this.rows[i+1]?.record.path;
  }
  renderDetail() {
    const {record}=this.note;
    const area=this.detail;
    area.replaceChildren();
    el(area,'h2',record.title);
    el(area,'small',record.path);
    const controls=el(area,'div',undefined,'tv-name-actions');
    button(controls,'Open note',()=>Promise.resolve().then(()=>this.feature.openNote(record.path)).catch(e=>this.message(e.message)));
    button(controls,'Reload note',()=>void this.select(record.path));
    button(controls,'Skip',()=>{const next=this.nextPath(); if(next) void this.select(next); else this.message('End of the filtered list.');});
    const metadata=record.frontmatter;
    const context=[
      ['Note type',record.noteType],['Display name',metadata.name],['Aliases',metadata.aliases],
      ['Species',metadata.species],['Ancestry',metadata.ancestry],
    ].filter(([,value])=>typeof value==='string' || Array.isArray(value) && value.length);
    const facts=el(area,'dl',undefined,'tv-name-context');
    for(const [label,value] of context) { el(facts,'dt',label); el(facts,'dd',[value].flat().join(', ')); }
    const otherReasons=record.reviewReasons.filter(reason=>reason!==record.validationProblem && reason!==record.pronunciationIssue);
    if(otherReasons.length)el(area,'p',otherReasons.join(' · '));
    if(record.problem)el(area,'p',record.problem,'tv-name-problem');
    if(record.validationProblem)el(area,'p',record.validationProblem,'tv-name-problem');
    this.pronunciationMessage=el(area,'p',undefined,'tv-name-problem');
    this.showPronunciationReview();
    if(record.lint.problem)el(area,'p',record.lint.problem,'tv-name-problem');
    if(record.components.length) {
      const details=el(area,'details');
      el(details,'summary','Name components ('+record.components.length+')');
      for(const item of record.components)el(details,'p',[item.name,item.language,item.role,item.source,item.notes].filter(Boolean).join(' · '));
    }
    if(record.problem) return;
    if(!record.hasBlock)el(area,'p','This note has no name block. Add a form if the note describes a named subject.');
    for (const [index,entry] of this.entries.entries()) this.entryForm(index,entry);
    button(area,this.entries.length?'Add another form':'Add name block',()=>{
      this.entries.push({name:this.entries.length?'':record.title,language:'unknown'});
      this.changed();this.renderDetail();
    });
    const accepted=el(area,'p');
    el(accepted,'strong','YAML pronunciation for '+record.title+': ');
    this.acceptedDisplay=el(accepted,'span',(this.primaryPronunciation??record.frontmatter?.pronunciation)||'None');
    if(this.primaryPronunciation!==undefined)button(accepted,'Restore saved pronunciation',()=>{this.primaryPronunciation=undefined;this.changed();this.renderDetail();});
    if(record.lint.findings.length) {
      el(area,'h3','Resolve name findings');
      for(const finding of record.lint.findings) {
        const label=el(area,'label',undefined,'tv-name-finding');
        const box=el(label,'input');box.type='checkbox';box.checked=this.findings.has(finding.id);
        const text=el(label,'span');
        el(text,'strong',finding.severity+' · '+finding.rule);
        el(text,'span',finding.text.replace(/^[ \t]*-[ \t]*\[ \][ \t]+\*\*[^\n]*?:\*\*[ \t]*/,''));
        box.addEventListener('change',()=>{if(box.checked)this.findings.add(finding.id);else this.findings.delete(finding.id);this.changed();});
      }
    }
    if(record.lint.otherOpenCount)el(area,'p',record.lint.otherOpenCount+' other open finding(s) in this report.');
    if(record.lint.reportText) {
      const full=el(area,'details');el(full,'summary','Full lint report');el(full,'pre',record.lint.reportText);
    }
    const actions=el(area,'div',undefined,'tv-name-actions');
    button(actions,'Preview changes',()=>void this.makePreview());
    this.saveButton=button(actions,'Save',()=>void this.commit(false));
    this.advanceButton=button(actions,'Save and next',()=>void this.commit(true));
    this.saveButton.disabled=this.advanceButton.disabled=true;
    this.previewBox=el(area,'div',undefined,'tv-name-preview');
  }
  showPronunciationReview() {
    if (!this.pronunciationMessage || !this.note) return;
    const {frontmatter,path}=this.note.record;
    const pronunciation=this.primaryPronunciation ?? frontmatter.pronunciation;
    const message=pronunciationReview(this.entries,{...frontmatter,pronunciation},path);
    this.pronunciationMessage.textContent=message;
    this.pronunciationMessage.hidden=!message;
  }
  isDisplayForm(index) {
    return displayNameIndex(this.entries,this.note.record.title)===index;
  }
  formTitle(index) {
    const entry=this.entries[index];
    const label=entry.role==='primary'?'Primary name':'Name form';
    return label+(this.isDisplayForm(index)?' (note header)':'')+' · '+(entry.name||'New form');
  }
  entryForm(index,entry) {
    const group=el(this.detail,'fieldset');
    el(group,'legend',this.formTitle(index));
    const inputs=el(group,'div',undefined,'tv-name-fields');
    for(const [key,label] of fields) {
      const update=value=>{
        if(value)entry[key]=value;else delete entry[key];
        this.changed();
      };
      if(key==='status') {
        const options=(this.vocabulary?.nameStatuses || []).map(status=>[status,status]);
        if(entry.status && !options.some(([value])=>value===entry.status))options.push([entry.status,entry.status+' (unrecognized)']);
        select(inputs,label,[['','Unspecified'],...options],entry.status||'',update);
      } else {
        const wrap=el(inputs,'label',label);
        const input=el(wrap,key==='notes'?'textarea':'input');
        input.value=entry[key]??'';
        input.addEventListener('input',()=>update(input.value));
        if(key==='role' || key==='name')input.addEventListener('input',()=>{
          this.detail.querySelectorAll('fieldset legend').forEach((legend,i)=>{
            legend.textContent=this.formTitle(i);
          });
        });
      }
    }
    const actions=el(group,'div',undefined,'tv-name-actions');
    const accept=button(actions,'Accept pronunciation',()=>{
      if(typeof entry.pronunciation!=='string' || !entry.pronunciation.trim()){this.message('Enter a pronunciation first.');return;}
      entry.status='documented';
      if(this.isDisplayForm(index))this.primaryPronunciation=entry.pronunciation;
      this.changed();this.renderDetail();
    });
    const omit=button(actions,'Accept form without pronunciation',()=>{
      entry.status='documented';
      delete entry.pronunciation;
      if(this.isDisplayForm(index))this.primaryPronunciation=this.note.record.frontmatter?.pronunciation?'':undefined;
      this.changed();this.renderDetail();
    });
    if(!this.vocabulary?.nameStatuses.includes('documented')) {
      accept.disabled=omit.disabled=true;
      accept.title=omit.title='Accepting a form requires the documented status in this vault’s Name Metadata declarations.';
    }
    if(this.entries.length>1)button(actions,'Remove form',()=>{
      this.entries.splice(index,1);
      this.changed();this.renderDetail();
    });
  }
  async makePreview() {
    const revision=this.revision;
    try {
      const draft={entries:structuredClone(this.entries),primaryPronunciation:this.primaryPronunciation,findingIds:[...this.findings]};
      const preview=await this.feature.preview(this.note,draft);
      if (this.revision!==revision || this.closed) return;
      this.previewBox.replaceChildren();
      const hunks=reviewHunks(this.note.source,preview.after);
      if (!hunks.length) {this.message('No changes to save.');return;}
      this.preview=preview;
      if(preview.headerMessage)el(this.previewBox,'p',preview.headerMessage);
      for(const hunk of hunks) {
        el(this.previewBox,'small','Line '+hunk.line);
        if(hunk.before)el(this.previewBox,'pre',hunk.before.split(/(?<=\n)/).map(line=>'− '+line).join(''),'tv-name-before');
        if(hunk.after)el(this.previewBox,'pre',hunk.after.split(/(?<=\n)/).map(line=>'+ '+line).join(''),'tv-name-after');
      }
      this.saveButton.disabled=this.advanceButton.disabled=false;
      this.message('Review the changes below, then save.');
    } catch(error){this.message(error.message);}
  }
  async commit(advance) {
    if(!this.preview || this.saving)return;
    const note=this.note, next=this.nextPath();
    this.saving=true;
    this.detail.inert=true;
    try {
      await this.feature.save(note,this.preview);
      this.saving=false;
      if(this.closed)return;
      await this.refresh();
      await this.select(advance && next?next:note.record.path,true);
      this.message('Saved '+note.record.title+'.'+(advance && !next?' End of the filtered list.':''));
    } catch(error) {this.message(error.message);}
    finally {this.saving=false;this.detail.inert=false;}
  }
}
