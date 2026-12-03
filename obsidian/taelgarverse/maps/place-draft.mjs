import {inPixelCrop,latLngToCore,mapSourceOffset} from '../../../src/map-core.mjs';
import {parseSquareLocator,pointToSquare,SQUARE_GRID,snapMapPoint,squareCenter} from '../../../src/map-square-grid.mjs';
import {DEFAULT_MAP_IMPORTANCE} from '../../../src/map-importance.mjs';

export function newPlaceDraft(guard){
  const entry=guard?.location??null;
  const hasV2Location=guard?.record?.version===2 && Boolean(entry?.locator);
  return {entry,target:null,importance:entry?.importance??DEFAULT_MAP_IMPORTANCE,
    symbol:entry?.symbol??(hasV2Location?'':'auto'),
    label:entry?.label?.at?'separate':entry?.label===true || !hasV2Location?'pin':''};
}

export function placeDraftTarget(draft,mode){
  if(mode==='label')return draft.target??draft.entry?.label?.at??(draft.entry?.label===true?draft.entry.locator:null);
  return draft.target??draft.entry?.locator;
}

const sameLocator=(a,b)=>a===b || (a?.x!==undefined && a.x===b?.x && a.y===b?.y);

export function placeDraftChanges(draft,mode){
  const {entry,target}=draft;
  const changes={};
  const importanceChanged=draft.importance!==(entry?.importance??DEFAULT_MAP_IMPORTANCE);
  if(mode==='label'){
    if(target && !sameLocator(target,entry?.label?.at))changes.label={at:target};
    if(importanceChanged && placeDraftTarget(draft,mode))changes.importance=draft.importance;
    return changes;
  }
  if(target && !sameLocator(target,entry?.locator))changes.locator=target;
  if(mode==='location' || (!target && !entry?.locator))return changes;
  if(importanceChanged)changes.importance=draft.importance;
  const symbol=typeof (target??entry?.locator)==='string'?'':draft.symbol;
  if(symbol!==(entry?.symbol??''))changes.symbol=symbol||null;
  if(draft.label==='pin' && entry?.label!==true)changes.label=true;
  if(!draft.label && entry?.label)changes.label=null;
  return changes;
}

export function mapClickLocator(latlng,config,precision){
  const offset=mapSourceOffset(config);
  const local=latLngToCore([latlng.lat,latlng.lng],config.bounds[1][0]);
  if(!inPixelCrop(local,config.crop))throw new Error('Choose a visible point inside this map.');
  const native=local.map((part,axis)=>part+offset[axis]);
  if(precision!=='exact'){
    const square=pointToSquare(SQUARE_GRID.origin,native,precision);
    if(!square)throw new Error('Choose a square inside the Taelgar canvas.');
    return square.global;
  }
  const pixel=snapMapPoint(native);
  if(!pixel || !inPixelCrop(pixel.map((part,axis)=>part-offset[axis]),config.crop))
    throw new Error('Choose a pixel inside the visible Taelgar canvas.');
  return {x:pixel[0],y:pixel[1]};
}

export function placeTargetGeometry(locator){
  if(!locator)return null;
  if(typeof locator!=='string')return {point:[locator.x,locator.y]};
  const cell=parseSquareLocator(locator);
  return {point:squareCenter(cell),cell};
}

export const placeTargetText=locator=>typeof locator==='string'?'Square '+locator:`X ${locator.x}, Y ${locator.y}`;
