import {Component} from 'obsidian';
import {parseNote} from '../../../src/content-store.mjs';
import {createEventIndex,queryEvents} from '../../../src/events.mjs';
import {eligibleEventSource,EVENT_SOURCE_VERSION,extractEventSource} from '../../../src/event-sources.mjs';
import {calendarDefinitionsPath} from '../../../src/calendar-engine.mjs';
import {eventCalendarRuntime} from '../../../src/event-time.mjs';

export class ObsidianEventService extends Component {
  constructor(app) {
    super();
    this.app=app;
    this.records=new Map();
    this.listeners=new Set();
  }

  onload() {
    const vault=this.app.vault;
    if(!vault.on)return;
    for(const name of ['create','modify','delete','rename'])this.registerEvent(vault.on(name,(file,oldPath)=>{
      if(file?.path)this.invalidate(file.path,oldPath);
    }));
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return ()=>this.listeners.delete(listener);
  }

  invalidate(path,oldPath) {
    const paths=[path,oldPath].filter(Boolean);
    const calendarChanged=paths.includes(calendarDefinitionsPath);
    if(calendarChanged)this.calendar=null;
    const inScope=value=>paths.some(path=>value===path || value.startsWith(path+'/'));
    let changed=paths.some(path=>/\.md$/i.test(path) && eligibleEventSource(path));
    for(const cached of this.records.keys())if(inScope(cached)) {
      this.records.delete(cached);
      changed=true;
    }
    if(!changed && !calendarChanged)return;
    this.pending=null;
    if(calendarChanged)this.app.workspace.trigger?.('taelgarverse:calendar-definitions-changed');
    clearTimeout(this.timer);
    if(this.listeners.size)this.timer=setTimeout(()=>{for(const listener of this.listeners)listener();},80);
  }

  getCalendar() {
    const {adapter}=this.app.vault;
    return this.calendar ??= (async()=>{
      if(adapter.exists && !await adapter.exists(calendarDefinitionsPath))return eventCalendarRuntime();
      const data=JSON.parse(await adapter.read(calendarDefinitionsPath));
      return eventCalendarRuntime(data);
    })();
  }

  async getCalendarLabels() {
    return (await this.getCalendar()).labels;
  }

  read(file,runtime) {
    let entry=this.records.get(file.path);
    if(!entry){
      entry={note:this.app.vault.cachedRead(file).then(parseNote)};
      this.records.set(file.path,entry);
    }
    if(entry.runtime!==runtime){
      entry.runtime=runtime;
      entry.record=entry.note.then(note=>extractEventSource(file.path,note,runtime)).catch(error=>{
        const message=error.message;
        return {rows:[],warnings:[file.path+': '+message],diagnostics:[{path:file.path,code:'invalid-markup',message}]};
      });
    }
    return entry.record;
  }

  async build() {
    const files=this.app.vault.getMarkdownFiles().filter(file=>eligibleEventSource(file.path));
    const runtime=await this.getCalendar();
    const notes=[],warnings=[],calendarNotes=[],diagnostics=[];
    for(let start=0;start<files.length && !this.disposed;start+=32) {
      const records=await Promise.all(files.slice(start,start+32).map(async file=>[file.path,await this.read(file,runtime)]));
      for(const [path,record] of records) {
        if(record.rows.length)notes.push([path,record.rows]);
        if(record.calendarNote)calendarNotes.push(record.calendarNote);
        warnings.push(...record.warnings);
        diagnostics.push(...record.diagnostics);
      }
    }
    return createEventIndex({version:EVENT_SOURCE_VERSION,notes,calendarNotes,diagnostics,warnings,
      calendarDefinitions:runtime.definitions},runtime);
  }

  async getIndex() {
    while(!this.disposed) {
      const pending=this.pending ??= this.build();
      try {
        const index=await pending;
        if(!this.disposed && this.pending===pending)return index;
      } catch(error) {
        if(this.pending!==pending)continue;
        this.pending=null;
        throw error;
      }
    }
    throw new Error('The Obsidian event service has unloaded.');
  }

  onunload() {
    this.disposed=true;
    clearTimeout(this.timer);
    this.records.clear();
    this.listeners.clear();
    this.pending=null;
    this.calendar=null;
  }
}

export function obsidianEvents(app,index,snapshot,options,sourcePath,{date=snapshot.fallback,context,visible}={}) {
  return queryEvents(index,snapshot.runtime,options,{sourcePath,date,context,visible,
    resolve:(target,source)=>app.metadataCache.getFirstLinkpathDest(target,source)?.path});
}
