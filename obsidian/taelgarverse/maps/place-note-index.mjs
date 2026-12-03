import {readMapRecord,selectWorldLocation} from '../../../src/map-locator-record.mjs';
import {mapPlaceIdentity,placeForMap,parsePoiSymbols,POI_SYMBOLS_PATH} from '../../../src/map-place.mjs';
import {availableFrom} from '../../../src/content-store.mjs';

const strings=value=>(Array.isArray(value)?value:[value]).filter(item=>typeof item==='string' && item.trim());
function noteIdentity(file,cache){
  const metadata=cache?.frontmatter;
  const identity=file?.path?.toLowerCase().endsWith('.md')?mapPlaceIdentity(file.path,metadata):null;
  if(!identity)return null;
  const basename=file.basename??file.path.split('/').at(-1).slice(0,-3);
  const search=[identity.name,basename,...strings(metadata.aliases),...strings(metadata.alias)].join('\n').toLocaleLowerCase();
  const {born,created,activeYear}=metadata;
  return {file,...identity,search,dates:{born,created,activeYear}};
}

export const comparePlaceNotes=(a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id);

export function placementLocation(record){
  const entry=selectWorldLocation(record);
  return {entry,status:!entry?.locator?'missing':typeof entry.locator==='string'?'approximate':'exact',
    hasLabel:entry?.label===true || Boolean(entry?.label?.at),hasV2Location:record?.version===2 && Boolean(entry?.locator)};
}

export class PlaceNoteIndex {
  constructor(app){
    this.app=app;this.notes=new Map();this.subscribers=new Set();this.refs=[];this.pending=new Map();this.active=true;
  }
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
      if([oldPath,file.path].some(path=>POI_SYMBOLS_PATH===path || POI_SYMBOLS_PATH.startsWith(path+'/')))void this.refreshDefaults();
    });
    listen(vault,'delete',file=>{
      if(Array.isArray(file.children))this.removeFolder(file.path);else this.remove(file.path);
      if(file.path===POI_SYMBOLS_PATH || POI_SYMBOLS_PATH.startsWith(file.path+'/'))void this.refreshDefaults();
    });
    for(const event of ['create','modify'])listen(vault,event,file=>{
      if(file.path===POI_SYMBOLS_PATH)void this.refreshDefaults();
    });

    // Obsidian already knows frontmatter. Read only place bodies, with bounded
    // concurrency, to index the persistent map record outside frontmatter.
    const files=(vault.getMarkdownFiles?.()??[]).filter(file=>noteIdentity(file,metadataCache.getFileCache?.(file)));
    let current=0;
    const worker=async()=>{
      while(this.active && current<files.length)await this.refreshNote(files[current++]);
    };
    try{await Promise.all([this.refreshDefaults(),...Array.from({length:Math.min(files.length,12)},worker)]);}
    finally{this.initializing=false;this.notify();}
  }
  get(path){return this.notes.get(path);}
  list(){return this.sorted??=[...this.notes.values()].sort(comparePlaceNotes);}
  features(context){
    const features=this.rendered??=this.list().flatMap(note=>{
      const feature=placeForMap(note,note.entry,this.defaults);
      return feature?[feature]:[];
    });
    if(!context)return features;
    return features.filter(place=>{
      const metadata=this.notes.get(place.id).dates;
      try{return availableFrom({note:{metadata}},context.backend)<=context.date;}catch{return true;}
    });
  }
  subscribe(callback){this.subscribers.add(callback);return ()=>this.subscribers.delete(callback);}
  notify(){
    this.sorted=this.rendered=undefined;
    if(this.initializing || this.notificationPending)return;
    this.notificationPending=true;
    void Promise.resolve().then(()=>{
      this.notificationPending=false;
      if(this.active)for(const callback of this.subscribers)callback();
    });
  }
  remove(path){
    this.pending.delete(path);
    if(this.notes.delete(path))this.notify();
  }
  removeFolder(path){
    for(const id of this.pending.keys())if(id.startsWith(path+'/'))this.pending.delete(id);
    for(const id of this.notes.keys())if(id.startsWith(path+'/'))this.remove(id);
  }
  setRecord(identity,record,error){
    const location=placementLocation(record);
    const signature=JSON.stringify([identity.name,identity.typeOf,identity.search,identity.dates,record?.version,location.entry,error]);
    const previous=this.notes.get(identity.id);
    if(previous?.signature===signature && previous.file===identity.file)return;
    this.notes.set(identity.id,{...identity,record,...location,error,signature});
    this.notify();
  }
  async refreshNote(file,text,cache){
    if(!this.active || !file.path.toLowerCase().endsWith('.md'))return;
    const identity=noteIdentity(file,cache??this.app.metadataCache.getFileCache?.(file));
    const path=file.path;
    if(!identity){this.remove(path);return;}
    const token={};this.pending.set(path,token);
    try{
      if(typeof text!=='string')text=await (this.app.vault.cachedRead?.(file)??this.app.vault.read(file));
      if(!this.active || this.pending.get(path)!==token)return;
      this.setRecord(identity,readMapRecord(text));
    }catch(error){
      if(!this.active || this.pending.get(path)!==token)return;
      this.setRecord(identity,null,error.message);
    }finally{
      if(this.pending.get(path)===token)this.pending.delete(path);
    }
  }
  async refreshDefaults(){
    const token={};this.pendingDefaults=token;
    let defaults,issue;
    try{
      const file=this.app.vault.getAbstractFileByPath?.(POI_SYMBOLS_PATH);
      if(!file)throw new Error(`Missing ${POI_SYMBOLS_PATH}`);
      defaults=parsePoiSymbols(await this.app.vault.read(file));
    }catch(error){issue=error.message;}
    if(!this.active || this.pendingDefaults!==token)return;
    this.defaults=defaults;this.defaultsIssue=issue;this.notify();
  }
  dispose(){
    this.active=false;
    for(const [owner,ref] of this.refs)owner.offref?.(ref);
    this.pending.clear();this.subscribers.clear();
  }
}
