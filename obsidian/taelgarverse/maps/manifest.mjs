import path from 'node:path';
import {createReadStream} from 'node:fs';
import {buffer} from 'node:stream/consumers';
import {TFile} from 'obsidian';
import {parseMapBlock,baselineViewConfig,findMapManifest} from '../../../src/map-block.mjs';
import {validateManifest,resolveMapSource} from '../../../src/map-core.mjs';

export const DEFAULT_WORLD_MAP='assets/maps/current-world-map.map.json';
export const worldMapPath=settings=>settings?.worldMapManifest?.trim() || DEFAULT_WORLD_MAP;

// Reading and authoring views share decode cache keys for the same image revision.
const loadedImages=new WeakMap();
let nextRevision=0;

export function reviseLoadedMapImage(vault,path){
  const images=loadedImages.get(vault);
  if(images?.has(path))images.set(path,Date.now().toString(36)+'-'+(++nextRevision).toString(36));
}

// A desktop map can be tens of MB. Its dimensions are in the first PNG chunk.
async function pngDimensions(vault,file){
  const bytes=vault.adapter?.getFullPath
    ?await buffer(createReadStream(vault.adapter.getFullPath(file.path),{start:0,end:32}))
    :new Uint8Array(await vault.readBinary(file));
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<33 || header.getUint32(0)!==0x89504e47 || header.getUint32(4)!==0x0d0a1a0a || header.getUint32(12)!==0x49484452)
    throw new Error('Map image must be a PNG.');
  return {width:header.getUint32(16),height:header.getUint32(20)};
}

export async function loadObsidianBaseline(app,source,sourcePath,{onDependency}={}) {
  const block=parseMapBlock(source);
  const candidates=new Set();
  let bareName,manifestFile;
  try{
    manifestFile=findMapManifest(block,sourcePath,id=>{
      candidates.add(id);
      return app.vault.getAbstractFileByPath(id);
    },name=>{
      bareName=name;
      return app.metadataCache.getFirstLinkpathDest(name,sourcePath);
    });
  }catch(error){
    for(const id of candidates)onDependency?.(id);
    if(bareName)onDependency?.(bareName,{basename:true});
    throw error;
  }
  onDependency?.(manifestFile.path);
  if(!(manifestFile instanceof TFile) || !manifestFile.path.endsWith('.map.json'))throw new Error('Expected a .map.json manifest: '+manifestFile.path);
  const metadata=validateManifest(JSON.parse(await app.vault.read(manifestFile)));
  const imagePath=path.posix.join(path.posix.dirname(manifestFile.path),metadata.image);
  onDependency?.(imagePath);
  // Image paths are exact and relative to the manifest, never basename guesses.
  const image=app.vault.getAbstractFileByPath(imagePath);
  if(!(image instanceof TFile))throw new Error('Core image is missing: '+imagePath);
  let images=loadedImages.get(app.vault);
  if(!images){images=new Map();loadedImages.set(app.vault,images);}
  if(!images.has(imagePath))images.set(imagePath,'0');
  const size=await pngDimensions(app.vault,image);
  const manifest=resolveMapSource(metadata,size);
  const url=new URL(app.vault.getResourcePath(image));
  url.searchParams.set('taelgar-map',[image.stat?.mtime??0,image.stat?.size??0,images.get(imagePath)].join('-'));
  return {block,manifest,manifestPath:manifestFile.path,config:baselineViewConfig(block,manifest,url.href)};
}
