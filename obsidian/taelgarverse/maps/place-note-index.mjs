import {endpointType,readMapRecord,selectWorldLocation,worldRouteEndpoints} from '../../../src/map-locator-record.mjs';
import {mapPlaceIdentity,placeForMap} from '../../../src/map-place.mjs';
import {defaultMapStyle,MAP_STYLE_PATH} from '../../../src/map-style.mjs';
import {parseMapStyle} from '../../../src/map-style-parser.mjs';
import {availableFrom} from '../../../src/content-store.mjs';

const strings=value=>(Array.isArray(value)?value:[value]).filter(item=>typeof item==='string' && item.trim());
function noteIdentity(file,cache){
  const metadata=cache?.frontmatter;
  const identity=file?.path?.toLowerCase().endsWith('.md')?mapPlaceIdentity(file.path,metadata):null;
  if(!identity)return null;
  const basename=file.basename??file.path.split('/').at(-1).slice(0,-3);
  const search=[identity.name,basename,...strings(metadata.aliases),...strings(metadata.alias)].join('\n').toLocaleLowerCase();
  const tags=[...strings(metadata.tags),...(cache.tags??[]).map(entry=>entry.tag)];
  const needsCheck=tags.some(tag=>/^#?status\/check\/[^/\s]+/i.test(tag));
  const {born,created,activeYear}=metadata;
  return {file,...identity,search,needsCheck,dates:{born,created,activeYear}};
}

export const comparePlaceNotes=(a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id);

export function placementLocation(record){
  const entry=selectWorldLocation(record);
  return {entry,status:!entry?.locator?'missing':typeof entry.locator==='string'?'approximate':'exact',
    hasLabel:entry?.label===true || Boolean(entry?.label?.at)};
}

export class PlaceNoteIndex {
  constructor(app,reportStyleIssue){
    this.reportStyleIssue=reportStyleIssue;this.style=defaultMapStyle;
    this.app=app;this.notes=new Map();this.subscribers=new Set();this.refs=[];this.pending=new Map();this.active=true;
  }
  get defaults(){return this.style.symbols;}
  ready(){return this.initialized??=this.initialize();}
  async initialize(){
    this.initializing=true;
    const {metadataCache,vault}=this.app;
    const listen=(owner,event,handler)=>{
      const ref=owner.on?.(event,handler);
      if(ref)this.refs.push([owner,ref]);
    };
    listen(metadataCache,'changed',(file,text,cache)=>void this.refreshNote(file,text,cache));
    listen(vault,'rename',(file,oldPath)=>{
      if(Array.isArray(file.children)){
        this.removeFolder(oldPath);
        const refresh=child=>Array.isArray(child.children)?child.children.forEach(refresh):void this.refreshNote(child);
        file.children.forEach(refresh);
      }else{
        this.remove(oldPath);void this.refreshNote(file);
      }
      if([oldPath,file.path].some(path=>MAP_STYLE_PATH===path || MAP_STYLE_PATH.startsWith(path+'/')))void this.refreshDefaults();
    });
    listen(vault,'delete',file=>{
      if(Array.isArray(file.children))this.removeFolder(file.path);else this.remove(file.path);
      if(file.path===MAP_STYLE_PATH || MAP_STYLE_PATH.startsWith(file.path+'/'))void this.refreshDefaults();
    });
    for(const event of ['create','modify'])listen(vault,event,file=>{
      if(file.path===MAP_STYLE_PATH)void this.refreshDefaults();
    });

    // Obsidian already knows frontmatter. Read only place bodies, with bounded
    // concurrency, to index the persistent map record outside frontmatter.
    const files=(vault.getMarkdownFiles?.()??[]).filter(file=>noteIdentity(file,metadataCache.getFileCache?.(file)));
    let current=0;
    const worker=async()=>{
      while(this.active && current<files.length)await this.ensure(files[current++].path);
    };
    try{await Promise.all([this.refreshDefaults(),...Array.from({length:Math.min(files.length,12)},worker)]);}
    finally{this.initializing=false;this.notify();}
  }
  get(path){return this.notes.get(path);}
  async ensure(path){
    if(this.notes.has(path))return this.get(path);
    const file=this.app.vault.getAbstractFileByPath?.(path);
    if(file)await this.refreshNote(file);
    return this.get(path);
  }
  list(){return this.sorted??=[...this.notes.values()].sort(comparePlaceNotes);}
  features(context){
    const features=this.rendered??=this.list().map(note=>note.feature).filter(Boolean);
    if(!context)return features;
    return features.filter(place=>{
      const metadata=this.notes.get(place.id).dates;
      try{return availableFrom({note:{metadata}},context.backend)<=context.date;}catch{return true;}
    });
  }
  subscribe(callback){this.subscribers.add(callback);return ()=>this.subscribers.delete(callback);}
  notify(){
    if(this.initializing || this.notificationPending)return;
    this.notificationPending=true;
    void Promise.resolve().then(()=>{
      this.notificationPending=false;
      if(this.active)for(const callback of this.subscribers)callback();
    });
  }
  remove(path){
    this.pending.delete(path);
    const note=this.notes.get(path);
    if(!note)return;
    this.notes.delete(path);
    this.sorted=undefined;
    if(note.feature)this.rendered=undefined;
    this.notify();
  }
  removeFolder(path){
    for(const id of this.pending.keys())if(id.startsWith(path+'/'))this.pending.delete(id);
    for(const id of this.notes.keys())if(id.startsWith(path+'/'))this.remove(id);
  }
  setRecord(identity,record,error){
    const location=placementLocation(record);
    const endpoints=worldRouteEndpoints(record,endpointType(identity.typeOf));
    const signature=JSON.stringify([identity.name,identity.typeOf,identity.search,identity.needsCheck,identity.dates,record?.version,location.entry,endpoints,error]);
    const previous=this.notes.get(identity.id);
    if(previous?.signature===signature && previous.file===identity.file)return;
    if(!previous || previous.name!==identity.name)this.sorted=undefined;
    // Sorted rows keep their identities across coordinate-only edits.
    const note=Object.assign(previous??{},identity,location,{record,endpoints,error,signature});
    this.updateFeature(note);
    this.notes.set(identity.id,note);
    this.notify();
  }
  updateFeature(note){
    const feature=placeForMap(note,note.entry,this.defaults);
    if(JSON.stringify(note.feature??null)===JSON.stringify(feature))return;
    note.feature=feature;
    this.rendered=undefined;
  }
  refreshNote(file,text,cache){
    if(!this.active || !file.path.toLowerCase().endsWith('.md'))return;
    const identity=noteIdentity(file,cache??this.app.metadataCache.getFileCache?.(file));
    const path=file.path;
    if(!identity){this.remove(path);return;}
    if(typeof text!=='string' && this.pending.has(path))return this.pending.get(path);
    // The opened note and a background worker can request the same body.
    // An edit carrying newer text supersedes either read.
    const task=Promise.resolve().then(async()=>{
      try{
        const body=typeof text==='string'?text:await (this.app.vault.cachedRead?.(file)??this.app.vault.read(file));
        if(this.active && this.pending.get(path)===task)this.setRecord(identity,readMapRecord(body));
      }catch(error){
        if(this.active && this.pending.get(path)===task)this.setRecord(identity,null,error.message);
      }finally{
        if(this.pending.get(path)===task)this.pending.delete(path);
      }
    });
    this.pending.set(path,task);
    return task;
  }
  async refreshDefaults(){
    const token={};this.pendingDefaults=token;
    let style,issue;
    try{
      const file=this.app.vault.getAbstractFileByPath?.(MAP_STYLE_PATH);
      style=file?parseMapStyle(await this.app.vault.read(file)):defaultMapStyle;
    }catch(error){issue=error.message;}
    if(!this.active || this.pendingDefaults!==token)return;
    if(issue && issue!==this.defaultsIssue)this.reportStyleIssue?.(MAP_STYLE_PATH+': '+issue);
    this.defaultsIssue=issue;
    if(issue){this.notify();return;}
    this.style=style;
    for(const note of this.notes.values())if(note.entry?.symbol==='auto')this.updateFeature(note);
    this.notify();
  }
  dispose(){
    this.active=false;
    for(const [owner,ref] of this.refs)owner.offref?.(ref);
    this.pending.clear();this.subscribers.clear();
  }
}
