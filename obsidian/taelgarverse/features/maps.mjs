import {openCreatePhotoshopMap} from '../maps/create-photoshop-map.mjs';
import {openCreateMap} from '../maps/create-map.mjs';
import {Component,MarkdownRenderChild,TFile,Notice} from 'obsidian';
import {createHash} from 'node:crypto';
import {parseMap} from '../../../src/maps.mjs';
import {mountMap} from '../../../src/browser/map-view.mjs';
import {parseMapBlock,mapFences} from '../../../src/map-block.mjs';
import {capturePresentationBlock} from '../../../src/map-presentation-edit.mjs';
import {loadObsidianBaseline} from '../maps/manifest.mjs';
import {localImageTiles} from '../maps/local-image-tiles.mjs';
import {MAP_EDITOR_VIEW,MapEditorView,openMapEditor} from '../maps/view.mjs';
import {MAP_BLOCK_VIEW,MapBlockView,openMapBlockEditor} from '../maps/block-view.mjs';
import {PLACE_PLACEMENT_VIEW,PlacePlacementView,openPlacePlacement} from '../maps/place-view.mjs';
import {PlaceNoteIndex} from '../maps/place-note-index.mjs';
import {mapPlaceIdentity} from '../../../src/map-place.mjs';
import {watchReadingPlaces} from '../maps/place-visibility.mjs';
import {mountNotePaths} from '../maps/paths.mjs';
import {collectWorldPois,downloadWorldPois,WORLD_POI_FILENAME} from '../maps/photoshop-pois.mjs';

// Rendering never writes notes. The separate placement view owns explicit Saves.
export async function obsidianMapConfig(app,source,sourcePath,hashes) {
  if(parseMapBlock(source).version===2)return (await loadObsidianBaseline(app,source,sourcePath)).config;
  let file,entry;
  const store={canonical:new Map(),lookup(image){
    file=app.metadataCache.getFirstLinkpathDest(image,sourcePath);
    if(!(file instanceof TFile))return {};
    entry={id:file.path,target:file.path,extension:'.'+file.extension.toLowerCase(),note:null};
    return {entry};
  }};
  parseMap(source,store,{id:sourcePath});
  const key=JSON.stringify([file.path,file.stat.mtime,file.stat.size]);
  let pending=hashes.get(key);
  if(!pending){
    pending=app.vault.readBinary(file).then(bytes=>createHash('sha256').update(new Uint8Array(bytes)).digest('hex'));
    hashes.set(key,pending);
    pending.catch(()=>hashes.delete(key));
    // Keep only recent images; a changed file gets a fresh content hash.
    while(hashes.size>32)hashes.delete(hashes.keys().next().value);
  }
  const sha256=await pending;
  store.lookup=()=>({entry:{...entry,sha256}});
  const {config}=parseMap(source,store,{id:sourcePath});
  config.image=app.vault.getResourcePath(file);
  return config;
}

// Obsidian supplies a Markdown section for ordinary embeds. Live Preview
// delegates the contents of callout widgets to a nested Markdown renderer,
// where getSectionInfo returns null. CodeMirror still owns the whole widget.
function clickedBlock(element,context,source,app,previousSection){
  let section=context.getSectionInfo?.(element)??previousSection;
  const scope=element.closest?.('.markdown-embed-content, .markdown-preview-view, .markdown-source-view');
  if(!scope)return {source,section};
  let peers;
  if(!section && scope.matches('.markdown-source-view')){
    const view=app.workspace.getLeavesOfType('markdown').map(leaf=>leaf.view)
      .find(view=>view.file?.path===context.sourcePath && view.containerEl.contains(element));
    const cm=view?.editor?.cm;
    const widget=element.closest('.cm-content > .cm-embed-block');
    if(cm && widget && cm.contentDOM.contains(widget)){
      const parent=widget.parentNode,index=Array.from(parent.childNodes).indexOf(widget);
      const doc=cm.state.doc;
      const start=cm.posAtDOM(parent,index),end=cm.posAtDOM(parent,index+1);
      section={text:doc.toString(),lineStart:doc.lineAt(start).number-1,lineEnd:doc.lineAt(Math.max(start,end-1)).number-1};
      peers=[...widget.querySelectorAll('.block-language-taelgar-map')].filter(candidate=>candidate.closest('.markdown-embed-content, .markdown-source-view')===scope);
    }
  }
  if(!section)return {source};
  peers??=[...scope.querySelectorAll('.block-language-taelgar-map')].filter(candidate=>{
    if(candidate.closest('.markdown-embed-content, .markdown-preview-view, .markdown-source-view')!==scope)return false;
    const info=context.getSectionInfo?.(candidate);
    return info && info.lineStart===section.lineStart && info.lineEnd===section.lineEnd && info.text===section.text;
  });
  return {source,section,sectionOrdinal:peers.indexOf(element),sectionCount:peers.length};
}

class MapChild extends MarkdownRenderChild {
  constructor(plugin,source,container,context){super(container);this.plugin=plugin;this.source=source;this.context=context;this.disposed=false;plugin.maps.add(this);}
  async onload(){
    const sequence=this.sequence=(this.sequence??0)+1;
    this.stopPlaces?.();this.stopPlaces=null;this.dispose?.();this.dispose=null;this.paths=null;
    const element=this.containerEl,doc=element.ownerDocument;
    const section=this.context.getSectionInfo?.(element);
    this.renderedSection=section;
    element.classList.add('taelgar-map-tools');
    try{
      const baseline=parseMapBlock(this.source).version===2?await loadObsidianBaseline(this.plugin.app,this.source,this.context.sourcePath):null;
      const config=baseline?.config??await obsidianMapConfig(this.plugin.app,this.source,this.context.sourcePath,this.plugin.hashes);
      if(this.disposed || this.sequence!==sequence)return;
      const figure=doc.createElement('figure');figure.className='leaflet-map';figure.dataset.map=JSON.stringify(config);
      const canvas=doc.createElement('div');canvas.className='map-canvas';canvas.hidden=true;
      canvas.tabIndex=0;canvas.setAttribute('role','region');canvas.setAttribute('aria-label','Interactive Taelgar map');
      canvas.style.setProperty('--map-height',config.height);canvas.style.setProperty('--map-width',config.width);
      const caption=doc.createElement('figcaption'),status=doc.createElement('span');status.className='map-status';status.setAttribute('role','status');
      const original=doc.createElement('a');original.href=config.image;original.textContent=config.version===2?'Open full source image':'Open map image';original.target='_blank';original.rel='noopener';
      caption.append(status,original);figure.append(canvas,caption);element.replaceChildren(figure);
      const openNote=note=>this.plugin.app.workspace.openLinkText(note,this.context.sourcePath,false);
      this.dispose=mountMap(figure,{tools:{},latitude:true,imageTiles:localImageTiles,openRegionNote:openNote,openPlace:openNote,decorate:baseline?context=>{
        this.paths=mountNotePaths({...context,figure,manifest:baseline.manifest,app:this.plugin.app,sourcePath:this.context.sourcePath});
        const cleanup=()=>this.paths();cleanup.update=next=>this.paths.update(next);return cleanup;
      }:undefined});
      if(config.version===2){
        void this.plugin.placeNotes.ready();
        this.stopPlaces=watchReadingPlaces(this.plugin,this.context.sourcePath,places=>this.dispose?.updatePlaces?.(places));
        this.lineHint=this.context.getSectionInfo?.(element)?.lineStart;
        const presentation=doc.createElement('button');presentation.type='button';presentation.textContent='Edit this map';caption.append(presentation);
        presentation.addEventListener('click',()=>void this.plugin.editBlock(this.context.sourcePath,clickedBlock(element,this.context,this.source,this.plugin.app,section)));
        const edit=doc.createElement('button');edit.type='button';edit.textContent='Open map editor';caption.append(edit);
        edit.addEventListener('click',()=>void this.plugin.edit(this.context.sourcePath,{source:this.source,lineHint:this.context.getSectionInfo?.(element)?.lineStart}));
        const place=doc.createElement('button');place.type='button';place.textContent='Place POI or label';caption.append(place);
        place.addEventListener('click',()=>void this.plugin.place({selection:{source:baseline.manifestPath,sourcePath:this.context.sourcePath,blockSource:this.source}}));
      }
    }catch(error){
      if(this.disposed || this.sequence!==sequence)return;
      const message=doc.createElement('p');message.className='map-error';message.textContent='Map unavailable: '+error.message;element.replaceChildren(message);
    }
  }
  onunload(){this.disposed=true;this.stopPlaces?.();this.dispose?.();this.plugin.maps.delete(this);}
}

export class MapsFeature extends Component {
  constructor(plugin){super();this.plugin=plugin;this.app=plugin.app;}
  onload(){
    this.active=true;
    this.hashes=new Map();
    this.maps=new Set();
    this.editors=new Set();
    this.blockEditors=new Set();
    this.openingBlocks=new Map();
    this.creators=new Set();
    this.placeNotes=new PlaceNoteIndex(this.app);
    this.placementState=this.plugin.settings?.placePlacement??{};
    this.plugin.addCommand({id:'create-map-from-image',name:'Create map from image',callback:()=>{if(this.active)openCreateMap(this);}});
    this.plugin.addCommand({id:'create-map-from-photoshop',name:'Create map from Photoshop file',callback:()=>{if(this.active)openCreatePhotoshopMap(this);}});
    this.plugin.addCommand({id:'export-world-pois-for-photoshop',name:'Export world POIs for Photoshop',callback:()=>this.exportPhotoshopPois()});
    this.plugin.registerView(MAP_BLOCK_VIEW,leaf=>new MapBlockView(leaf,this));
    this.plugin.registerView(MAP_EDITOR_VIEW,leaf=>new MapEditorView(leaf,this));
    this.plugin.registerView(PLACE_PLACEMENT_VIEW,leaf=>new PlacePlacementView(leaf,this));
    this.plugin.addCommand({id:'place-poi-or-label',name:'Place POI or label',callback:()=>{
      const active=this.app.workspace.getActiveFile?.();
      void this.place({active});
    }});
    this.plugin.addCommand({id:'edit-current-map',name:'Open current map in editor',editorCheckCallback:(checking,editor,view)=>{
      const line=editor.getCursor().line,block=mapFences(editor.getValue()).find(b=>b.startLine-1<=line && b.endLine-1>=line && b.data?.version===2);
      if(!block || !view.file)return false;
      if(!checking)void this.edit(view.file.path,{source:block.body,lineHint:line});return true;
    }});
    this.plugin.registerMarkdownCodeBlockProcessor('taelgar-map',(source,element,context)=>{
      context.addChild(new MapChild(this,source,element,context));
    });
  }
  async editBlock(path,selection){try{await openMapBlockEditor(this,path,selection);}catch(error){new Notice('Edit this map: '+error.message);}}
  async edit(path,selection){try{await openMapEditor(this,path,selection);}catch(error){new Notice('Map editor: '+error.message);}}
  async exportPhotoshopPois(){
    if(!this.active || this.exportingPois)return;
    this.exportingPois=true;
    let progress;
    try{
      const doc=globalThis.activeDocument??document;
      progress=new Notice('Scanning saved notes for world POIs…',0);
      const data=await collectWorldPois(this.app.vault);
      if(!this.active)return;
      downloadWorldPois(doc,data);
      new Notice(`Exported ${data.pins.length} world pins to ${WORLD_POI_FILENAME}.`);
    }catch(error){
      if(this.active)new Notice('World POI export failed: '+error.message,10000);
    }finally{progress?.hide();this.exportingPois=false;}
  }
  async place({active,...options}={}){
    try{
      if(active?.path?.toLowerCase().endsWith('.md') && mapPlaceIdentity(active.path,this.app.metadataCache.getFileCache(active)?.frontmatter))
        Object.assign(options,{path:active.path,revealPosition:true});
      await openPlacePlacement(this,options);
    }catch(error){new Notice('Place POI or label: '+error.message);}
  }
  recordPlacementState(state){
    this.placementState=state;
    if(!this.plugin.settings)return;
    this.plugin.settings.placePlacement=state;
    clearTimeout(this.placementSave);
    this.placementSave=setTimeout(()=>this.flushPlacementState(),250);
  }
  flushPlacementState(){
    if(!this.placementSave)return;
    clearTimeout(this.placementSave);this.placementSave=null;
    void this.plugin.saveData(this.plugin.settings).catch(error=>console.warn('Could not save place placement preferences',error));
  }
  refreshMap(path,id,source,previous){
    const normalized=s=>s.replace(/\r\n/g,'\n').trim();
    const unique=mapFences(previous.note).filter(b=>normalized(b.body)===normalized(previous.body)).length===1;
    for(const child of this.maps){
      if(child.context.sourcePath!==path)continue;
      let data;try{data=parseMapBlock(child.source);}catch{continue;}
      let selected=data.id===id;
      if(!data.id && normalized(child.source)===normalized(previous.body)){
        if(unique)selected=true;
        else{
          try{
            const selection=clickedBlock(child.containerEl,child.context,child.source,this.app,child.renderedSection);
            selected=capturePresentationBlock(previous.note,selection).start===previous.start;
          }catch{/* A rerender from the note will refresh an unidentifiable old embed. */}
        }
      }
      if(selected){child.source=source;void child.onload();}
    }
  }
  onunload(){
    this.active=false;this.flushPlacementState();
    for(const creator of this.creators)creator.close();for(const child of this.maps)child.unload();for(const editor of this.editors)editor.onClose();
    for(const view of this.blockEditors)view.onClose();
    this.app.workspace.detachLeavesOfType?.(MAP_BLOCK_VIEW);
    this.placement?.onClose();this.placeNotes.dispose();
    this.app.workspace.detachLeavesOfType?.(MAP_EDITOR_VIEW);this.app.workspace.detachLeavesOfType?.(PLACE_PLACEMENT_VIEW);this.hashes.clear();
  }
}
