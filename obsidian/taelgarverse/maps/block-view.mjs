import {ItemView} from 'obsidian';
import {createHash} from 'node:crypto';
import {resolvePresentationBlock} from '../../../src/map-presentation-edit.mjs';
import {loadObsidianBaseline} from './manifest.mjs';
import {mountMapBlockEditor} from './block-editor.mjs';
import {openMapPresentation,saveMapPresentation} from './presentation-persistence.mjs';
import {watchReadingPlaces} from './place-visibility.mjs';

export const MAP_BLOCK_VIEW='taelgar-map-block-editor';

const noteFingerprint=text=>createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('hex');

function locationState({path,guard}){
  return {path,id:guard.id,source:guard.body,lineHint:guard.lineHint,
    ...(!guard.id?{noteFingerprint:noteFingerprint(guard.note)}:{})};
}

function sameBlock(previous,current){
  if(!previous || previous.path!==current.path)return false;
  if(previous.guard.id)return previous.guard.id===current.guard.id;
  try{return resolvePresentationBlock(current.guard.note,previous.guard).start===current.guard.start;}
  catch{return false;}
}

export class MapBlockView extends ItemView {
  constructor(leaf,feature){
    super(leaf);
    this.feature=feature;
    this.state={};
    this.generation=0;
  }
  getViewType(){return MAP_BLOCK_VIEW;}
  getDisplayText(){
    if(!this.state.path)return 'Edit this map';
    const name=this.state.path.split('/').at(-1).replace(/\.md$/i,'');
    return 'Edit map · '+name+(Number.isInteger(this.state.lineHint)?' · line '+(this.state.lineHint+1):'');
  }
  getIcon(){return 'frame';}
  getState(){return this.state;}
  onOpen(){this.feature.blockEditors.add(this);}
  async setState(state,result){
    // Opening a block always allocates its own leaf. Workspace state updates on
    // that leaf must keep the mounted draft (including one with a save conflict).
    if(!this.controller){
      const generation=++this.generation;
      this.state=state??{};
      try{
        const session=this.feature.openingBlocks.get(this.leaf)?.session??
          await openMapPresentation(this.app,state.path,state);
        if(!session.guard.id && state.noteFingerprint!==noteFingerprint(session.guard.note))
          throw new Error('The note changed since this tab was last open. Open the current embed to select its map.');
        const baseline=await loadObsidianBaseline(this.app,session.guard.body,session.path);
        if(!this.feature.active || generation!==this.generation)return;
        this.session=session;
        this.state=locationState(session);
        const feature=this.feature;
        this.controller=mountMapBlockEditor(this.contentEl,{
          ...baseline,app:this.app,sourcePath:session.path,placeIndex:feature.placeNotes,
          watchPlaces:callback=>watchReadingPlaces(feature,session.path,callback),
          onSave:async changes=>{
            const previous=this.session.guard;
            const saved=await saveMapPresentation(this.app,this.session,changes,baseline.manifest);
            this.session=saved.session;
            this.state=locationState(saved.session);
            feature.refreshMap(session.path,saved.block.id,saved.source,previous);
            this.app.workspace.requestSaveLayout?.();
            return saved;
          },
          onCancel:()=>this.leaf.detach(),
        });
      }catch(error){
        if(generation===this.generation)this.contentEl.textContent='Map editor unavailable: '+error.message;
      }
    }
    await super.setState(state,result);
  }
  onClose(){
    this.generation++;
    this.controller?.dispose();
    this.controller=null;
    this.feature.blockEditors.delete(this);
  }
}

export async function openMapBlockEditor(feature,path,selection){
  const session=await openMapPresentation(feature.app,path,selection);
  if(!feature.active)return;
  const {workspace}=feature.app;
  const activate=async leaf=>{
    await workspace.revealLeaf(leaf);
    workspace.setActiveLeaf(leaf,{focus:true});
  };
  const existing=[...feature.blockEditors].find(view=>sameBlock(view.session,session));
  if(existing){
    await activate(existing.leaf);
    return existing;
  }
  for(const [leaf,opening] of feature.openingBlocks){
    if(sameBlock(opening.session,session)){
      await opening.ready;
      await activate(leaf);
      return leaf.view;
    }
  }
  const leaf=workspace.getLeaf('tab');
  const opening={session};
  feature.openingBlocks.set(leaf,opening);
  try{
    opening.ready=leaf.setViewState({type:MAP_BLOCK_VIEW,active:true,state:locationState(session)});
    await opening.ready;
    if(feature.active)await activate(leaf);
    return leaf.view;
  }finally{feature.openingBlocks.delete(leaf);}
}
