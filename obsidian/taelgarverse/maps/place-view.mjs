import {ItemView} from 'obsidian';
import {baselineViewConfig} from '../../../src/map-block.mjs';
import {loadObsidianBaseline,worldMapPath} from './manifest.mjs';
import {mountPlacePlacement} from './place-placement.mjs';

export const PLACE_PLACEMENT_VIEW='taelgar-place-placement';

function restoreMapSource(feature,state){
  if(state.source && feature.app.vault.getAbstractFileByPath(state.source))return state;
  return {...state,source:worldMapPath(feature.plugin.settings),sourcePath:'',blockSource:null,camera:null};
}

export class PlacePlacementView extends ItemView {
  constructor(leaf,feature){
    super(leaf);this.feature=feature;this.state={};this.sequence=0;this.skip=new Set();this.history=[];
  }
  getViewType(){return PLACE_PLACEMENT_VIEW;}
  getDisplayText(){return 'Place POI or label';}
  getIcon(){return 'map-pin';}
  getState(){return {...this.state};}
  onOpen(){this.closed=false;this.feature.placement=this;}
  async setState({revealPosition,...state}={},result){
    this.state=restoreMapSource(this.feature,{...this.feature.placementState,...state});
    await this.render(revealPosition);
    await super.setState(state,result);
  }
  async selectPlacement(selection,path,revealPosition){
    const sourceChanged=selection && (selection.source!==this.state.source || selection.blockSource!==this.state.blockSource || selection.sourcePath!==this.state.sourcePath);
    if(sourceChanged){
      if(this.controller && !this.controller.canLeaveDraft())return;
      this.state={...this.state,...selection,camera:null,...(path?{path}:{})};
      await this.render(revealPosition);
    }else if(!this.controller){
      if(path)this.state.path=path;
      await this.render(revealPosition);
    }else if(path){await this.controller.selectNote(path,{reveal:revealPosition});}
  }
  async render(revealPosition){
    const request=++this.sequence;
    this.controller?.dispose();this.controller=null;
    this.contentEl.textContent='Loading place placement…';
    try{
      const {source=worldMapPath(this.feature.plugin.settings),sourcePath='',blockSource}=this.state;
      const baseline=await loadObsidianBaseline(this.app,blockSource??JSON.stringify({version:2,source}),sourcePath);
      if(this.closed || request!==this.sequence || !this.feature.active)return;
      const {block,manifest}=baseline;
      const config=baselineViewConfig({version:2,source:block.source,grid:block.grid,
        maxZoom:block.maxZoom,height:'100%',width:'100%'},manifest,baseline.config.image);
      this.state.source=baseline.manifestPath;
      this.controller=mountPlacePlacement(this.contentEl,{app:this.app,index:this.feature.placeNotes,config,
        initialCrop:block.crop?baseline.config.crop:undefined,settings:this.state,skip:this.skip,history:this.history,revealPosition,
        onState:state=>{this.state=state;this.feature.recordPlacementState(state);}});
    }catch(error){
      if(!this.closed && request===this.sequence)this.contentEl.textContent='Place placement unavailable: '+error.message;
    }
  }
  onClose(){
    this.closed=true;this.sequence++;this.controller?.dispose();this.controller=null;
    if(this.feature.placement===this)this.feature.placement=null;
  }
}

export async function openPlacePlacement(feature,{selection,path,revealPosition=false}={}){
  if(!feature.active)return;
  const workspace=feature.app.workspace;
  let view=feature.placementOpening?await feature.placementOpening:feature.placement;
  if(!view){
    const saved=restoreMapSource(feature,feature.placementState);
    const state={...saved,
      ...(selection?{...selection,...(selection.source===saved.source&&selection.blockSource===saved.blockSource?{}:{camera:null})}:{}),...(path?{path}:{})};
    const leaf=workspace.getLeaf('tab');
    const pending=feature.placementOpening=(async()=>{
      await leaf.setViewState({type:PLACE_PLACEMENT_VIEW,active:true,state:{...state,revealPosition}});
      return leaf.view;
    })();
    try{view=await pending;}finally{if(feature.placementOpening===pending)feature.placementOpening=null;}
  }else{
    await view.selectPlacement(selection,path,revealPosition);
  }
  if(feature.active)await workspace.revealLeaf(view.leaf);
  return view;
}
