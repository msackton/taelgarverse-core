import {imageToWorld} from '../../../src/map-registration.mjs';
import {worldPointInMap,latLngToCore,mapSourceOffset} from '../../../src/map-core.mjs';
import {parseSquareLocator,pointToSquare,SQUARE_GRID,snapMapPoint,squareCenter} from '../../../src/map-square-grid.mjs';
import {DEFAULT_MAP_IMPORTANCE} from '../../../src/map-importance.mjs';
import {worldRouteEndpoints} from '../../../src/map-locator-record.mjs';

export const endTargets=['end0','end1'];
export const endName=(end,i)=>end.role==='source'?'Source':end.role==='outlet'?'Outlet':`End ${i+1}`;

export function newPlaceDraft(guard,{lookupOnly=false}={}){
  const entry=guard?.location??null;
  const hasV2Record=guard?.record?.version===2;
  const endpoints=worldRouteEndpoints(guard?.record,guard?.type);
  const newPin=!hasV2Record && !lookupOnly && !endpoints;
  return {entry,endpoints,endpointLocators:{},position:null,labelAt:null,angle:entry?.label?.angle??0,importance:entry?.importance??DEFAULT_MAP_IMPORTANCE,
    symbol:entry?.symbol??(newPin?'auto':''),
    label:entry?.label?.at?'separate':entry?.label===true || newPin?'pin':''};
}

export function placeDraftTarget(draft,target){
  const index=endTargets.indexOf(target);
  if(index>=0)return draft.endpointLocators[index]??draft.endpoints?.[index].locator;
  return target==='label'?draft.labelAt??draft.entry?.label?.at:draft.position??draft.entry?.locator;
}

const sameLocator=(a,b)=>a===b || (a?.x!==undefined && a.x===b?.x && a.y===b?.y);

export function incompletePlaceDraft(draft){
  return (draft.label==='separate' && !placeDraftTarget(draft,'label')) ||
    (draft.label==='pin' && draft.entry?.label?.at && !placeDraftTarget(draft,'position'));
}

export function placeDraftChanges(draft){
  const {entry,position}=draft;
  const geographic=placeDraftTarget(draft,'position'),labelAt=placeDraftTarget(draft,'label');
  const changes={};
  const moved=Object.entries(draft.endpointLocators).filter(([i,locator])=>!sameLocator(locator,draft.endpoints[i].locator));
  if(moved.length)changes.endpointLocators=Object.fromEntries(moved);
  if(position && !sameLocator(position,entry?.locator))changes.locator=position;
  const symbol=geographic && typeof geographic==='object'?draft.symbol||null:null;
  if(symbol!==(entry?.symbol??null))changes.symbol=symbol;
  if(draft.label==='separate' && labelAt && (!sameLocator(labelAt,entry?.label?.at) || draft.angle!==(entry?.label?.angle??0)))
    changes.label={at:labelAt,...(draft.angle?{angle:draft.angle}:{})};
  else if(draft.label==='pin' && geographic && entry?.label!==true)changes.label=true;
  else if(!draft.label && entry?.label)changes.label=null;
  if((geographic || draft.endpoints || (draft.label==='separate' && labelAt)) && draft.importance!==(entry?.importance??DEFAULT_MAP_IMPORTANCE))
    changes.importance=draft.importance;
  return changes;
}

export function mapClickLocator(latlng,config,precision){
  const frame={...config,sourceOffset:mapSourceOffset(config)};
  const local=latLngToCore([latlng.lat,latlng.lng],config.bounds[1][0]);
  const native=imageToWorld(frame,local);
  if(!worldPointInMap(frame,native))throw new Error('Choose a visible point inside this map.');
  if(precision!=='exact'){
    const square=pointToSquare(SQUARE_GRID.origin,native,precision);
    if(!square)throw new Error('Choose a square inside the Taelgar canvas.');
    return square.global;
  }
  const pixel=snapMapPoint(native);
  if(!pixel || !worldPointInMap(frame,pixel))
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
