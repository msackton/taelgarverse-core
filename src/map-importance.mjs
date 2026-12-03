// Native spans preserve the established feature visibility and icon sizing
// independently of the grid layer, crop and device pixel ratio.
export const FEATURE_DETAIL_MIN_PIXELS=18;
export const DEFAULT_MAP_IMPORTANCE='local';
export const MAP_IMPORTANCE=Object.freeze([
  Object.freeze({value:'world',label:'World',detail:'Overview',referencePixels:null}),
  Object.freeze({value:'continent',label:'Continent',detail:'72-mile view',referencePixels:120}),
  Object.freeze({value:'regional',label:'Regional',detail:'24-mile view',referencePixels:40}),
  Object.freeze({value:'realm',label:'Realm',detail:'15-mile view',referencePixels:40/7**.25}),
  Object.freeze({value:'local',label:'Local',detail:'9-mile view',referencePixels:40/Math.sqrt(7)}),
  Object.freeze({value:'detail',label:'Detail',detail:'3-mile view',referencePixels:40/7}),
]);
export function mapImportance(value=DEFAULT_MAP_IMPORTANCE){
  const tier=MAP_IMPORTANCE.find(tier=>tier.value===value);
  if(!tier)throw new Error('Unknown map importance: '+value);
  return tier;
}
export function importanceVisible(value,scale){
  const tier=mapImportance(value);
  return tier.referencePixels===null || tier.referencePixels*scale>=FEATURE_DETAIL_MIN_PIXELS-1e-9;
}

// Labels enter with the next tier's pins. Detail has one more step at
// Leaflet zoom 2, after its pins first appear at 1.75 in the shared viewer.
export function importanceLabelScale(value){
  const next=MAP_IMPORTANCE[MAP_IMPORTANCE.indexOf(mapImportance(value))+1];
  return next?FEATURE_DETAIL_MIN_PIXELS/next.referencePixels:4;
}
