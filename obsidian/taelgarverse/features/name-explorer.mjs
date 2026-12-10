import {displayMetadataPath} from '../../../src/vault-paths.mjs';
import {isDeepStrictEqual} from 'node:util';
import {Component, ItemView, Notice} from 'obsidian';
import {getNameRecord, nameExplorerPath} from '../names/catalog.mjs';
import {nameGovernancePath, parseNameGovernance} from '../names/governance.mjs';
import {prepareNameReview} from '../names/review.mjs';
import {NameExplorerPanel} from '../names/panel.mjs';

const viewType = 'taelgarverse-name-explorer';

class NameExplorerView extends ItemView {
  constructor(leaf, feature) { super(leaf); this.feature = feature; }
  getViewType() { return viewType; }
  getDisplayText() { return 'Name Explorer'; }
  getIcon() { return 'languages'; }
  async onOpen() {
    this.panel = new NameExplorerPanel(this.contentEl, this.feature);
    this.feature.views.add(this.panel);
    await this.panel.open();
  }
  onClose() {
    this.feature.views.delete(this.panel);
    this.panel?.close();
  }
}

export class NameExplorerFeature extends Component {
  constructor(plugin) {
    super();
    this.plugin = plugin;
    this.app = plugin.app;
    this.views = new Set();
    this.records = new Map();
    this.pending = new Map();
    this.readErrors = new Map();
    this.indexed = false;
    this.dirty = new Set();
    this.generation = 0;
  }
  onload() {
    this.plugin.registerView(viewType, leaf => new NameExplorerView(leaf, this));
    const show = path => this.show(path).catch(error => new Notice(error.message));
    this.plugin.addCommand({id:'open-name-explorer', name:'Open Name Explorer', callback:() => show()});
    this.plugin.addCommand({id:'review-active-name-block', name:'Review names in active note',
      checkCallback:checking => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !nameExplorerPath(file.path)) return false;
        if (!checking) void show(file.path);
        return true;
      }});
    this.plugin.addRibbonIcon('languages','Open Name Explorer',() => show());
    for (const event of ['create','modify','delete','rename']) {
      this.registerEvent(this.app.vault.on(event, (file, oldPath) => this.changed(file, oldPath)));
    }
  }
  async show(path) {
    const workspace = this.app.workspace;
    let leaf = workspace.getLeavesOfType(viewType)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({type:viewType,active:true});
    }
    await workspace.revealLeaf(leaf);
    if (path) await leaf.view.panel.select(path);
  }
  changed(file, oldPath) {
    if (this.closed) return;
    // Obsidian can report a directory rename/delete as one event.
    if (file.children) {
      for (const child of file.children) {
        const previous = oldPath && oldPath + child.path.slice(file.path.length);
        this.changed(child,previous);
      }
      return;
    }
    const paths = [file.path,oldPath];
    const governanceChanged = paths.includes(nameGovernancePath);
    if (!governanceChanged && !paths.some(nameExplorerPath)) return;
    if (governanceChanged) {
      this.governanceRequest = null;
      this.currentGovernance = null;
      for (const view of this.views) view.governanceChanged();
      this.indexed = false;
      this.generation++;
      this.pending.clear();
      this.records.clear();
      this.readErrors.clear();
    } else {
      for (const path of [oldPath, file.path]) {
        if (!path || !nameExplorerPath(path)) continue;
        this.pending.delete(path);
        this.records.delete(path);
        this.readErrors.delete(path);
        if (this.indexed || this.indexRequest) this.dirty.add(path);
      }
    }
    if (this.views.size) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        for (const view of this.views) void view.refresh();
      },180);
    }
  }
  async readOptional(path) {
    const adapter = this.app.vault.adapter;
    return await adapter.exists(path) ? adapter.read(path) : '';
  }
  async readGovernance() {
    const file = this.app.vault.getAbstractFileByPath(nameGovernancePath);
    if (file?.extension !== 'md') throw new Error('Restore '+nameGovernancePath+' so Name Explorer can read its linter declarations.');
    let source;
    try { source = await this.app.vault.read(file); }
    catch (error) { throw new Error('Unable to read '+nameGovernancePath+'. '+error.message); }
    return parseNameGovernance(source);
  }
  async governance() {
    if (!this.governanceRequest) this.governanceRequest = this.readGovernance();
    const request = this.governanceRequest;
    let values;
    try {
      values = await request;
    } catch (error) {
      if (request !== this.governanceRequest) return this.governance();
      this.governanceRequest = null;
      throw error;
    }
    if (request !== this.governanceRequest) return this.governance();
    this.currentGovernance = values;
    return values;
  }
  async indexFile(path, governance) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || file.extension !== 'md') return;
    const token = {};
    this.pending.set(path,token);
    try {
      const record = getNameRecord(path, await this.app.vault.cachedRead(file), {governance});
      if (this.pending.get(path) !== token) return;
      if (record) this.records.set(path,record);
      else this.records.delete(path);
      this.readErrors.delete(path);
    } catch (error) {
      if (this.pending.get(path) === token) this.readErrors.set(path, error.message);
    } finally {
      if (this.pending.get(path) === token) this.pending.delete(path);
    }
  }
  async index() {
    if (this.closed) return this.records;
    if (!this.indexRequest) {
      this.indexRequest = this.updateIndex().finally(() => { this.indexRequest = null; });
    }
    await this.indexRequest;
    if (!this.indexed || this.dirty.size) return this.index();
    return this.records;
  }
  async updateIndex() {
    const generation = this.generation;
    const governance = await this.governance();
    if (this.closed || generation !== this.generation) return;
    const paths = this.indexed ? [...this.dirty] : this.app.vault.getMarkdownFiles().map(f=>f.path).filter(nameExplorerPath);
    this.dirty.clear();
    for (let n=0; n<paths.length; n+=32) {
      if (this.closed || generation !== this.generation) return;
      await Promise.all(paths.slice(n,n+32).map(path=>this.indexFile(path,governance)));
      if (n+32 < paths.length) await new Promise(resolve=>setTimeout(resolve,0));
    }
    if (generation === this.generation) this.indexed = true;
  }
  async loadNote(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file || file.extension !== 'md') throw new Error('This note has moved or was deleted.');
    const [source,governance] = await Promise.all([this.app.vault.read(file),this.governance()]);
    const record = getNameRecord(path,source,{governance,includeUnmarked:true});
    if (!record) throw new Error('This file is outside the Name Explorer content directories.');
    return {source,record,file};
  }
  async preview(note, change) {
    let coreMeta;
    if (change.primaryPronunciation !== undefined) {
      const metadata = await this.readOptional(displayMetadataPath);
      if (metadata) coreMeta = JSON.parse(metadata);
    }
    const governance = await this.governance();
    if (note.record.governance !== governance)
      throw new Error('The name vocabulary changed. Reload the note before previewing your changes.');
    return {...prepareNameReview(note.source,note.record.path,{...change,governance},coreMeta),governance};
  }
  async save(note, preview) {
    const {file,record,source} = note;
    if (this.app.vault.getAbstractFileByPath(record.path) !== file || file.path !== record.path)
      throw new Error('The note moved. Open it again to review the current version.');
    // A file watcher notification can lag an external edit. Check the live
    // declarations once at save and recheck the cached identity inside process.
    const staleVocabulary = 'The name vocabulary changed. Reload the note and preview the changes again.';
    try {
      if (!isDeepStrictEqual(await this.readGovernance(),preview.governance)) throw new Error(staleVocabulary);
    } catch (error) {
      this.changed({path:nameGovernancePath});
      throw error;
    }
    const stale = 'The note changed since this review. Reload the note and compare your changes again.';
    await this.app.vault.process(file, current => {
      if (!this.currentGovernance || preview.governance !== this.currentGovernance || record.governance !== this.currentGovernance)
        throw new Error(staleVocabulary);
      if (current !== source) throw new Error(stale);
      for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
        const view = leaf.view;
        if (view.file === file && view.getMode?.() === 'source' && view.editor?.getValue() !== source)
          throw new Error(stale);
      }
      return preview.after;
    });
    this.changed(file);
    await this.index();
  }
  openNote(path) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file) throw new Error('This note has moved or was deleted.');
    return this.app.workspace.getLeaf('tab').openFile(file);
  }
  onunload() {
    this.closed = true;
    this.indexed = true;
    this.dirty.clear();
    this.pending.clear();
    this.records.clear();
    clearTimeout(this.timer);
    this.app.workspace.detachLeavesOfType?.(viewType);
  }
}
