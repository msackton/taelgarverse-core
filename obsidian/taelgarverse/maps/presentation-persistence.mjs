import {capturePresentationBlock,patchMapPresentation} from '../../../src/map-presentation-edit.mjs';
import {readMapNote,writeMapNote} from './persistence.mjs';

export async function openMapPresentation(app,path,selection){
  const observed=selection.editor?.getValue();
  const text=await readMapNote(app,path);
  if(observed!==undefined && observed!==text)
    throw new Error('The originating editor changed. Click the map or run the command again.');
  return {path,guard:capturePresentationBlock(text,selection)};
}

export async function saveMapPresentation(app,session,changes,manifest){
  const result=await writeMapNote(app,session.path,text=>patchMapPresentation(text,session.guard,changes,manifest));
  return {session:{path:session.path,guard:result.guard},block:result.block,source:result.guard.body};
}
