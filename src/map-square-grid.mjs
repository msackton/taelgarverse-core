import geometry from './map-geometry.json' with {type:'json'};

const {origin,width,height,cellPixels,atlasCells,fineDivisions}=geometry.squareGrid;
export const SQUARE_GRID=Object.freeze({origin:Object.freeze([...origin]),width,height,cellPixels,
  atlasPixels:cellPixels*atlasCells,finePixels:cellPixels/fineDivisions,milesPerPixel:geometry.hexMiles/geometry.hexPixels});
const sizes={atlas:SQUARE_GRID.atlasPixels,grid:cellPixels,fine:SQUARE_GRID.finePixels};
const pad=(value,digits)=>String(value).padStart(digits,'0');
const atlasAddress=(row,column)=>`${pad(row+1,2)}.${pad(column+1,2)}`;
const inside=(x,y)=>x>=0 && y>=0 && x<width && y<height;

function squareSize(level) {
  if(!Object.hasOwn(sizes,level))throw new Error('Square level must be atlas, grid or fine');
  return sizes[level];
}

// Point keys identify the integer pixel containing a position. Both the pixel
// and the enclosing cells own their top and left edges, up to the canvas edge.
export function snapMapPoint(point) {
  if(!Array.isArray(point) || point.length!==2 || !point.every(Number.isFinite) || !inside(...point))return null;
  return point.map(Math.floor);
}

export function parseMapPoint(value) {
  const match=typeof value==='string' && /^(\d+),(\d+)$/.exec(value.trim());
  if(!match)throw new Error('Map point must use integer x,y coordinates');
  return normalizeMapPoint([Number(match[1]),Number(match[2])]);
}

export function normalizeMapPoint(value) {
  if(typeof value==='string')return parseMapPoint(value);
  const point=Array.isArray(value)?value:[value?.x,value?.y];
  if(point.length!==2 || !point.every(Number.isSafeInteger) || !inside(...point))
    throw new Error(`Map point must use integer x,y coordinates inside the ${width} × ${height} canvas`);
  return point.map(v=>v===0?0:v);
}

export const formatMapPoint=value=>normalizeMapPoint(value).join(',');

// The anchor is expressed in the same frame as the point. PNG-local callers
// subtract the image's source offset, while saved locators use the native origin.
export function pointToSquare([originX,originY],[x,y],level='grid') {
  const dx=x-originX,dy=y-originY;
  if(!inside(dx,dy))return null;
  const size=squareSize(level),row=Math.floor(dy/size),column=Math.floor(dx/size);
  const box=atlasAddress(Math.floor(dy/SQUARE_GRID.atlasPixels),Math.floor(dx/SQUARE_GRID.atlasPixels));
  const cell={x:originX+column*size,y:originY+row*size,width:size,height:size,row:row+1,column:column+1};
  if(level==='atlas')return {...cell,global:null,atlas:box};
  const baseRow=Math.floor(dy/cellPixels),baseColumn=Math.floor(dx/cellPixels);
  const suffix=level==='fine'?`/${row%fineDivisions}${column%fineDivisions}`:'';
  return {...cell,global:`${pad(baseRow+1,3)}.${pad(baseColumn+1,3)}${suffix}`,
    atlas:`${box}.${baseRow%atlasCells}${baseColumn%atlasCells}${suffix}`};
}

export function squareGridLines([originX,originY],rect,level='grid') {
  const size=squareSize(level),lines=[];
  const left=Math.max(rect.x,originX),top=Math.max(rect.y,originY);
  const right=Math.min(rect.x+rect.width,originX+width),bottom=Math.min(rect.y+rect.height,originY+height);
  if(right<=left || bottom<=top)return lines;
  for(let x=originX+Math.ceil((left-originX)/size)*size;x<=right;x+=size)lines.push([[x,top],[x,bottom]]);
  for(let y=originY+Math.ceil((top-originY)/size)*size;y<=bottom;y+=size)lines.push([[left,y],[right,y]]);
  return lines;
}

// Three-digit global and numeric Atlas shapes belong to the square parser
// even when invalid. Short pairs and lettered locators retain their hex meaning.
export const isSquareLocator=value=>typeof value==='string' && /^(?:\d{3}\.\d{3}(?:\s*\/|$)|\d{2}\.\d{2}\.\d)/.test(value.trim());

export function parseSquareLocator(value) {
  const literal=typeof value==='string'?value.trim():'';
  const global=/^(\d{3})\.(\d{3})(?:\/([0-3])([0-3]))?$/.exec(literal);
  const atlas=/^(\d{2})\.(\d{2})\.(\d)(\d)(?:\/([0-3])([0-3]))?$/.exec(literal);
  if(!global && !atlas)throw new Error('Square locator must use RRR.CCC or RR.CC.rc, optionally followed by /rc with digits 0–3');
  const row=global?+global[1]-1:(+atlas[1]-1)*atlasCells+Number(atlas[3]);
  const column=global?+global[2]-1:(+atlas[2]-1)*atlasCells+Number(atlas[4]);
  const fineRow=(global??atlas).at(-2),fineColumn=(global??atlas).at(-1);
  const point=[column*cellPixels+Number(fineColumn??0)*SQUARE_GRID.finePixels,
    row*cellPixels+Number(fineRow??0)*SQUARE_GRID.finePixels];
  const cell=pointToSquare(origin,point.map((v,i)=>v+origin[i]),fineRow===undefined?'grid':'fine');
  if(!cell)throw new Error('Square locator is outside the map canvas');
  return cell;
}

export function squareRangeBounds(topLeft,bottomRight) {
  const first=parseSquareLocator(topLeft),last=parseSquareLocator(bottomRight);
  if(first.width!==last.width)throw new Error('Use two square locators at the same subdivision level for a crop');
  if(last.x<first.x || last.y<first.y)throw new Error('Bottom-right square must be below and right of the top-left square');
  return {x:first.x,y:first.y,width:last.x+last.width-first.x,height:last.y+last.height-first.y};
}
