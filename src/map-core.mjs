import {detailSources} from './map-details.mjs';
// Shared, host-independent coordinates and validation for manifest-based maps.
// Saved geometry uses Photoshop canvas pixels. Only view configs use PNG-local pixels.
import {mapLayerPath} from './map-layers.mjs';
import {validateMapFocus,validateMapNumberedMarkers} from './map-presentation.mjs';
import geometry from './map-geometry.json' with {type:'json'};
import {SQUARE_GRID,squareRangeBounds} from './map-square-grid.mjs';

const {milesPerPixel,latitude}=geometry;
const {equatorY,pixelsPerDegree}=latitude;
export const MAP_SCALE=Object.freeze({milesPerPixel});
const finite=Number.isFinite;
const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const pair=value=>Array.isArray(value) && value.length===2 && value.every(finite);
const id=value=>typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
function require(value,message){if(!value)throw new Error(message);}
const localPath=value=>typeof value==='string' && value.length<=1024 && value.length>0 &&
  !/^[\\/]|[:?#\x00-\x1f\x7f\\]/.test(value) && !value.split('/').includes('..');

export const coreToLatLng=([x,y],height)=>[height-y,x];
export const latLngToCore=([lat,lng],height)=>[lng,height-lat];
export const cropBounds=({x,y,width,height},imageHeight)=>[[imageHeight-y-height,x],[imageHeight-y,x+width]];
export const fullCrop=({width,height})=>({x:0,y:0,width,height});
// Older serialized v2 views expressed the export origin through their local grid.
export function mapSourceOffset(config) {
  if (config.sourceOffset) return config.sourceOffset;
  const nativeOrigin = SQUARE_GRID.origin;
  const localOrigin = config.grid?.squareOrigin ?? nativeOrigin;
  return nativeOrigin.map((coordinate, axis) => coordinate - localOrigin[axis]);
}

export const sourceExtent=({sourceOffset:[x,y],width,height})=>({x,y,width,height});
export const inCrop=([x,y],crop)=>x>=crop.x && y>=crop.y && x<=crop.x+crop.width && y<=crop.y+crop.height;
export const inPixelCrop=([x,y],crop)=>x>=crop.x && y>=crop.y && x<crop.x+crop.width && y<crop.y+crop.height;

// Presentation geometry stays native until a viewer projects it.
export function mapMarkersInCrop(config) {
  const [offsetX,offsetY]=mapSourceOffset(config);
  return (config.numberedMarkers??[]).filter(({at})=>inPixelCrop([at.x-offsetX,at.y-offsetY],config.crop));
}

// The Photoshop graticule is linear in native Y, increasing to the north.
export const latitudeAtY=y=>(equatorY-y)/pixelsPerDegree;
export const yAtLatitude=degrees=>equatorY-degrees*pixelsPerDegree;

export function formatMapLatitude(y){
  const degrees=latitudeAtY(y);
  const magnitude=Math.abs(degrees).toFixed(1);
  return magnitude==='0.0'?'0°':`${magnitude}° ${degrees>0?'N':'S'}`;
}

export function latitudeLines(crop,sourceY,detail){
  return latitude[detail].flatMap(degrees=>{
    const y=yAtLatitude(degrees)-sourceY;
    if(y<crop.y || y>crop.y+crop.height)return [];
    return [[[crop.x,y],[crop.x+crop.width,y]]];
  });
}

export function validateManifest(value) {
  require(record(value) && value.version===2,'Expected a version 2 map manifest; re-export older drafts');
  require(localPath(value.image) && /\.png$/i.test(value.image),'Manifest image must be a local relative PNG path');
  require(pair(value.sourceOffset) && value.sourceOffset.every(v=>Number.isSafeInteger(v) && v>=0 && v<=100000),
    'sourceOffset must contain two nonnegative integer Photoshop pixel coordinates');
  require(value.layers===undefined || (Array.isArray(value.layers) && value.layers.length<=20 && value.layers.every(mapLayerPath) && new Set(value.layers).size===value.layers.length),'Manifest layers must be unique relative .map-layers.json paths');
  return value;
}

// Dimensions are decoded by the host, never configured in map.json.
export function resolveMapSource(manifest,{width,height}={}) {
  validateManifest(manifest);
  require([width,height].every(v=>Number.isInteger(v) && v>0 && v<=50000) && width*height<=250_000_000,
    'Invalid or missing decoded PNG dimensions');
  require(manifest.sourceOffset[0]+width<=100000 && manifest.sourceOffset[1]+height<=100000,'Image exceeds supported Photoshop coordinates');
  return {...manifest,width,height};
}

export function validateCrop(value,image={width:100000,height:100000}) {
  require(record(value) && ['x','y','width','height'].every(key=>typeof value[key]==='number' && finite(value[key])) &&
    value.x>=0 && value.y>=0 && value.width>0 && value.height>0 &&
    value.x+value.width<=image.width && value.y+value.height<=image.height,'Crop must be a positive rectangle inside the coordinate bounds');
  return {x:value.x,y:value.y,width:value.width,height:value.height};
}

// Square endpoints are inclusive. Intersect the native bounds with the PNG later.
export function resolveCrop(value) {
  if(record(value) && ('topLeft' in value || 'bottomRight' in value)){
    require(Object.keys(value).every(key=>['topLeft','bottomRight'].includes(key)),
      'Crop must use either topLeft/bottomRight square locators or x/y/width/height pixels');
    require(typeof value.topLeft==='string' && typeof value.bottomRight==='string',
      'Crop topLeft and bottomRight must be quoted locator strings');
    return squareRangeBounds(value.topLeft,value.bottomRight);
  }
  return validateCrop(value);
}

export function validateMapDefinition(data,manifest) {
  resolveMapSource(manifest,manifest);
  require(record(data) && data.version===2,'Expected a version 2 map block');
  require(typeof data.source==='string' && data.source.length<=1024 && data.source.trim().length>0 && !/[\x00-\x1f\x7f]/.test(data.source),
    'A local manifest source is required');
  require(data.coordinateFrame===undefined,'Old coordinateFrame uses export-local pixels: add the old export offset to crop coordinates and remove coordinateFrame');
  require(data.id===undefined || id(data.id),'Invalid map block ID');
  for(const key of ['image','bounds','calibration','scale','unit','lat','long','defaultZoom'])require(data[key]===undefined,'Version 2 maps inherit '+key+' from the manifest or crop');
  require(data.grid===undefined || record(data.grid),'grid must be an object');
  for(const key of ['visible','showCoordinates'])require(data.grid?.[key]===undefined || typeof data.grid[key]==='boolean','grid.'+key+' must be boolean');
  require(data.grid?.view===undefined || ['grid','atlas'].includes(data.grid.view),'grid.view must be grid or atlas');
  const focus=validateMapFocus(data.focus), numberedMarkers=validateMapNumberedMarkers(data.numberedMarkers);
  require(data.showKey===undefined || typeof data.showKey==='boolean','showKey must be boolean');
  detailSources(data.details);
  const toggles=data.toggleableLayers??[];
  require(Array.isArray(toggles) && toggles.length<=2000 && toggles.every(v=>typeof v==='string' && v.length>0 && v.length<=1200) && new Set(toggles).size===toggles.length,'toggleableLayers must be an array of unique layer IDs or qualified keys');
  const availableLayers=manifest.regionLayers??[],toggleKeys=new Set();
  for(const selector of toggles){
    const matches=availableLayers.filter(layer=>layer.id===selector || layer.key===selector);
    require(matches.length===1,'Toggleable layer is missing or ambiguous: '+selector+'; use its vault/path.map-layers.json#layer-id key if needed');
    toggleKeys.add(matches[0].key);
  }
  const regionLayers=availableLayers.map(layer=>({...layer,toggleable:toggleKeys.has(layer.key)}));
  const extent=sourceExtent(manifest),requested=data.crop===undefined?extent:resolveCrop(data.crop);
  const left=Math.max(requested.x,extent.x),top=Math.max(requested.y,extent.y);
  const right=Math.min(requested.x+requested.width,extent.x+extent.width),bottom=Math.min(requested.y+requested.height,extent.y+extent.height);
  require(right>left && bottom>top,'Crop does not intersect the exported image');
  const sourceOffset=[...manifest.sourceOffset];
  return {sourceOffset,...(data.details?.length?{detailLayers:manifest.detailLayers??[]}:{}),...(regionLayers.length?{regionLayers}:{}),
    ...(focus===undefined?{}:{focus}),...(numberedMarkers===undefined?{}:{numberedMarkers}),
    ...(data.showKey===undefined?{}:{showKey:data.showKey}),
    crop:{x:left-extent.x,y:top-extent.y,width:right-left,height:bottom-top},
    grid:{squareOrigin:SQUARE_GRID.origin.map((value,index)=>value-sourceOffset[index]),view:data.grid?.view??'grid',
      visible:data.grid?.visible??false,showCoordinates:data.grid?.showCoordinates??true},
    bounds:[[0,0],[manifest.height,manifest.width]],
    measurement:{unit:'miles',xScale:milesPerPixel,yScale:milesPerPixel}};
}
