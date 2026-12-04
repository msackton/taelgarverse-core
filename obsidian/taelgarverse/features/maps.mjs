import {addMapToCurrentNote} from '../maps/add-map.mjs';
import {activeMapNote} from '../maps/map-destination.mjs';
import {openCreatePhotoshopMap} from '../maps/create-photoshop-map.mjs';
import {openCreateMap} from '../maps/create-map.mjs';
import {Component,MarkdownRenderChild,Notice} from 'obsidian';
import {mountMap} from '../../../src/browser/map-view.mjs';
import {parseMapBlock,inlineMapSizeClass} from '../../../src/map-block.mjs';
import {loadObsidianBaseline,reviseLoadedMapImage} from '../maps/manifest.mjs';
import {localImageTiles} from '../maps/local-image-tiles.mjs';
import {MAP_BLOCK_VIEW,MapBlockView,openMapBlockEditor} from '../maps/block-view.mjs';
import {PLACE_PLACEMENT_VIEW,PlacePlacementView,openPlacePlacement} from '../maps/place-view.mjs';
import {PlaceNoteIndex} from '../maps/place-note-index.mjs';
import {mapPlaceIdentity} from '../../../src/map-place.mjs';
import {watchReadingPlaces} from '../maps/place-visibility.mjs';
import {collectWorldPois,downloadWorldPois,WORLD_POI_FILENAME} from '../maps/photoshop-pois.mjs';

class MapChild extends MarkdownRenderChild {
  constructor(plugin,source,container,context){
    super(container);
    this.plugin=plugin;this.source=source;this.context=context;
    this.disposed=false;this.sequence=0;this.dependencies=new Set();
    plugin.maps.add(this);
  }

  onload(){
    clearTimeout(this.refreshTimer);
    this.containerEl.classList.add('taelgar-map-tools');
    this.dependencies.clear();this.unresolvedManifest=null;
    return this.renderMap(++this.sequence,false);
  }

  watchesAsset(path){
    return this.dependencies.has(path) || this.unresolvedManifest===path.split('/').at(-1);
  }

  scheduleAssetRefresh(){
    const sequence=++this.sequence;
    clearTimeout(this.refreshTimer);
    this.refreshTimer=setTimeout(()=>void this.renderMap(sequence,true),120);
  }

  async renderMap(sequence,assetRefresh){
    const current=()=>!this.disposed && this.sequence===sequence;
    const dependencies=new Set();
    try{
      const baseline=await loadObsidianBaseline(this.plugin.app,this.source,this.context.sourcePath,{
        onDependency:(path,{basename=false}={})=>{
          if(!current())return;
          if(basename){this.unresolvedManifest=path;return;}
          dependencies.add(path);
          // Watch a newly referenced PNG even if it has yet to be written.
          this.dependencies.add(path);
        },
      });
      if(!current())return;
      this.dependencies=dependencies;this.unresolvedManifest=null;
      const {config,manifestPath}=baseline;
      const registration=JSON.stringify([config.bounds,config.crop,config.sourceOffset,config.registration]);
      if(assetRefresh && this.figure?.dataset.mapReady==='true' && this.registration===registration){
        const replaced=await this.dispose.replaceImage(config.image);
        if(!current() || !replaced)return;
        this.manifestPath=manifestPath;
        if(this.status.textContent?.startsWith('Map refresh failed: '))this.status.textContent='';
      }else{
        this.mount(baseline,registration);
      }
    }catch(error){
      if(!current())return;
      if(assetRefresh && this.figure?.dataset.mapReady==='true'){
        this.status.textContent='Map refresh failed: '+error.message;
        return;
      }
      this.unmount();
      const {containerEl:element}=this;
      const message=element.ownerDocument.createElement('p');
      message.className='map-error';message.textContent='Map unavailable: '+error.message;element.replaceChildren(message);
    }
  }

  mount({block,config,manifestPath},registration){
    this.unmount();
    const element=this.containerEl,doc=element.ownerDocument;
    const figure=doc.createElement('figure');figure.className='leaflet-map'+inlineMapSizeClass(block);figure.dataset.map=JSON.stringify(config);
    const canvas=doc.createElement('div');canvas.className='map-canvas';canvas.hidden=true;
    canvas.tabIndex=0;canvas.setAttribute('role','region');canvas.setAttribute('aria-label','Interactive Taelgar map');
    canvas.style.setProperty('--map-height',config.height);canvas.style.setProperty('--map-width',config.width);
    const caption=doc.createElement('figcaption'),status=doc.createElement('span');status.className='map-status';status.setAttribute('role','status');
    const original=doc.createElement('a');original.href=config.image;original.textContent='Open full source image';original.target='_blank';original.rel='noopener';
    caption.append(status,original);figure.append(canvas,caption);element.replaceChildren(figure);
    Object.assign(this,{figure,status,registration,manifestPath});
    const openNote=note=>this.plugin.app.workspace.openLinkText(note,this.context.sourcePath,false);
    this.dispose=mountMap(figure,{latitude:true,imageTiles:localImageTiles,openPlace:openNote});
    void this.plugin.placeNotes.ready();
    this.stopPlaces=watchReadingPlaces(this.plugin,this.context.sourcePath,(places,style)=>this.dispose?.updatePlaces?.(places,style));
    if(block.id){
      const presentation=doc.createElement('button');presentation.type='button';presentation.textContent='Edit this map';caption.append(presentation);
      presentation.addEventListener('click',()=>void this.plugin.editBlock(this.context.sourcePath,{id:block.id,source:this.source}));
    }
    const place=doc.createElement('button');place.type='button';place.textContent='Place POI or label';caption.append(place);
    place.addEventListener('click',()=>void this.plugin.place({selection:{source:this.manifestPath,sourcePath:this.context.sourcePath,blockSource:this.source}}));
  }

  unmount(){
    this.stopPlaces?.();this.stopPlaces=null;
    this.dispose?.();this.dispose=null;
    this.figure=null;
  }

  onunload(){
    this.disposed=true;
    clearTimeout(this.refreshTimer);
    this.unmount();
    this.plugin.maps.delete(this);
  }
}

export class MapsFeature extends Component {
  constructor(plugin){super();this.plugin=plugin;this.app=plugin.app;}
  onload(){
    this.active=true;
    this.maps=new Set();
    if(this.app.vault.on){
      const changed=(file,oldPath)=>this.refreshMapAssets(file.path,oldPath);
      for(const event of ['modify','create','delete','rename'])this.registerEvent(this.app.vault.on(event,changed));
    }
    this.blockEditors=new Set();
    this.openingBlocks=new Map();
    this.creators=new Set();
    this.placeNotes=new PlaceNoteIndex(this.app,message=>new Notice(message,8000));
    this.placementState=this.plugin.settings?.placePlacement??{};
    this.plugin.addCommand({id:'add-map-to-current-note',name:'Add map to current note',checkCallback:checking=>{
      const active=this.active && activeMapNote(this.app);
      if(!active?.file)return false;
      if(!checking)void addMapToCurrentNote(this,active);
      return true;
    }});
    this.plugin.addCommand({id:'create-map-from-image',name:'Create map from image',callback:()=>{if(this.active)openCreateMap(this);}});
    this.plugin.addCommand({id:'create-map-from-photoshop',name:'Create map from Photoshop file',callback:()=>{if(this.active)openCreatePhotoshopMap(this);}});
    this.plugin.addCommand({id:'export-world-pois-for-photoshop',name:'Export world POIs for Photoshop',callback:()=>this.exportPhotoshopPois()});
    this.plugin.registerView(MAP_BLOCK_VIEW,leaf=>new MapBlockView(leaf,this));
    this.plugin.registerView(PLACE_PLACEMENT_VIEW,leaf=>new PlacePlacementView(leaf,this));
    this.plugin.addCommand({id:'place-poi-or-label',name:'Place POI or label',callback:()=>{
      const active=this.app.workspace.getActiveFile?.();
      void this.place({active});
    }});
    this.plugin.registerMarkdownCodeBlockProcessor('taelgar-map',(source,element,context)=>{
      context.addChild(new MapChild(this,source,element,context));
    });
  }
  async editBlock(path,selection){try{await openMapBlockEditor(this,path,selection);}catch(error){new Notice('Edit this map: '+error.message);}}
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
  refreshMapAssets(path,oldPath){
    const paths=oldPath && oldPath!==path?[path,oldPath]:[path];
    for(const path of paths)reviseLoadedMapImage(this.app.vault,path);
    for(const child of this.maps)if(paths.some(path=>child.watchesAsset(path)))child.scheduleAssetRefresh();
  }
  refreshMap(path,id,source){
    for(const child of this.maps){
      if(child.context.sourcePath!==path)continue;
      let data;try{data=parseMapBlock(child.source);}catch{continue;}
      if(data.id===id){child.source=source;void child.onload();}
    }
  }
  onunload(){
    this.active=false;this.flushPlacementState();
    for(const creator of this.creators)creator.close();for(const child of this.maps)child.unload();
    for(const view of this.blockEditors)view.onClose();
    this.app.workspace.detachLeavesOfType?.(MAP_BLOCK_VIEW);
    this.placement?.onClose();this.placeNotes.dispose();
    this.app.workspace.detachLeavesOfType?.(PLACE_PLACEMENT_VIEW);
  }
}
