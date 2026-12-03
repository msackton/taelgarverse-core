import path from 'node:path';
import {parseDocument,isMap} from 'yaml';
import {scanFencedCodeBlocks} from './markdown-fences.mjs';
import {validateMapDefinition} from './map-core.mjs';

export function mapDocument(source) {
  const document=parseDocument(source,{keepSourceTokens:true,uniqueKeys:true});
  if(document.errors.length)throw new Error('Map YAML: '+document.errors[0].message);
  if(!isMap(document.contents))throw new Error('Expected a map definition');
  document.toJS({maxAliasCount:0});
  return document;
}
export const parseMapBlock=source=>mapDocument(source).toJS({maxAliasCount:0});

// Both hosts prefer a note-relative match, then an exact vault path. Only a
// bare name may use the host's link index.
export function findMapManifest(block,sourcePath,byPath,byName) {
  if(block.version!==2)throw new Error('Expected a version 2 map block with a local .map.json source');
  if(typeof block.source!=='string')throw new Error('Use a local .map.json source; enclose [[wikilinks]] in quotes');
  const raw=block.source.trim();
  const link=/^!?\[\[([^|]+?)(?:\|[^|]*)?\]\]$/.exec(raw);
  const target=(link?link[1]:raw).trim();
  if(!target || block.source.length>1024 || /[:?#\x00-\x1f\x7f\\|]/.test(target) ||
     target.includes('[[') || target.includes(']]') || target.startsWith('/'))
    throw new Error('Manifest source must be a local vault path or a quoted wikilink');
  const relative=path.posix.join(path.posix.dirname(sourcePath),target);
  if(relative==='..' || relative.startsWith('../'))throw new Error('Manifest source must stay inside the vault');
  const file=byPath(relative) ?? (relative!==target?byPath(target):null) ?? (!target.includes('/')?byName(target):null);
  if(!file)throw new Error('Map manifest is missing or ambiguous: '+target);
  return file;
}

export const mapBlockId=()=> 'map-'+crypto.randomUUID();
export function mapFences(text) {
  return scanFencedCodeBlocks(text).filter(b=>b.language==='taelgar-map' && b.closed).map(block=>{
    let data;try{data=parseMapBlock(block.body);}catch{/* Malformed other maps are never edited. */}
    return {...block,data,raw:text.slice(block.start,block.end)};
  });
}
// Layout for inline note maps. A room or authoring surface sizes its own map.
export function inlineMapSizeClass({height,width}) {
  if(height!=null)return '';
  return width==null?' map-auto-size':' map-auto-height';
}
export function baselineViewConfig(block,manifest,image) {
  const validated=validateMapDefinition(block,manifest);
  const size=(value,fallback)=>{const match=/^(\d+(?:\.\d+)?)(px|%)?$/.exec(String(value??fallback));if(!match || +match[1]<=0 || +match[1]>2000)throw new Error('Invalid map size');return match[1]+(match[2]||'px');};
  const minZoom=block.minZoom??-4,maxZoom=block.maxZoom??6;
  if(![minZoom,maxZoom].every(Number.isFinite) || minZoom < -10 || maxZoom>10 || minZoom>maxZoom)throw new Error('Invalid map zoom limits');
  if(block.fitBounds!==undefined && typeof block.fitBounds!=='boolean')throw new Error('fitBounds must be boolean');
  return {version:2,...validated,image,minZoom,maxZoom,defaultZoom:minZoom,fitBounds:block.fitBounds??true,height:size(block.height,'650px'),width:size(block.width,'100%')};
}
