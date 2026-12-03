import {detailSources,validateDetailManifest,resolveDetailManifest} from '../../../src/map-details.mjs';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {buffer} from 'node:stream/consumers';
import {TFile} from 'obsidian';
import {parseMapBlock,baselineViewConfig} from '../../../src/map-block.mjs';
import {validateManifest,resolveMapSource} from '../../../src/map-core.mjs';

import {validateMapLayers,resolvedMapLayers} from '../../../src/map-layers.mjs';

// A desktop map can be tens of MB. Its dimensions are in the first PNG chunk.
async function pngDimensions(vault,file,description){
  const bytes=vault.adapter?.getFullPath
    ?await buffer(createReadStream(vault.adapter.getFullPath(file.path),{start:0,end:32}))
    :new Uint8Array(await vault.readBinary(file));
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<33 || header.getUint32(0)!==0x89504e47 || header.getUint32(4)!==0x0d0a1a0a || header.getUint32(12)!==0x49484452)
    throw new Error(description+' must be a PNG.');
  return {width:header.getUint32(16),height:header.getUint32(20)};
}

export async function loadObsidianBaseline(app,source,sourcePath) {
  const block=parseMapBlock(source);
  if(typeof block.source!=='string')throw new Error('Use a local manifest path; enclose [[wikilinks]] in quotes.');
  const target=block.source.trim().replace(/^!?\[\[|\]\]$/g,'').split('|')[0].trim();
  if(!target || /[:?#\x00-\x1f\\]/.test(target) || target.startsWith('/'))throw new Error('Manifest source must be a local vault path.');
  // Newly created manifests can be opened before Obsidian indexes their links.
  const manifestFile=app.metadataCache.getFirstLinkpathDest(target,sourcePath)??app.vault.getAbstractFileByPath(target);
  if(!(manifestFile instanceof TFile) || !manifestFile.path.endsWith('.map.json'))throw new Error('Core .map.json manifest is missing: '+target);
  const metadata=validateManifest(JSON.parse(await app.vault.read(manifestFile)));
  delete metadata.regionLayers;
  const layerDocuments=[];
  for(const relative of metadata.layers??[]){
    const layerPath=path.posix.join(path.posix.dirname(manifestFile.path),relative),file=app.vault.getAbstractFileByPath(layerPath);
    if(!(file instanceof TFile))throw new Error('Map layer file is missing: '+layerPath);
    const text=await app.vault.read(file);
    layerDocuments.push({path:layerPath,text,data:validateMapLayers(JSON.parse(text))});
  }
  if(layerDocuments.length)metadata.regionLayers=resolvedMapLayers(layerDocuments);
  const imagePath=path.posix.join(path.posix.dirname(manifestFile.path),metadata.image);
  // Image paths are exact and relative to the manifest, never basename guesses.
  const image=app.vault.getAbstractFileByPath(imagePath);
  if(!(image instanceof TFile))throw new Error('Core image is missing: '+imagePath);
  const size=await pngDimensions(app.vault,image,'Map image');
  const detailLayers=[];
  for(const detailPath of detailSources(block.details))detailLayers.push(await loadObsidianDetail(app,detailPath));
  if(detailLayers.length)metadata.detailLayers=detailLayers;
  const manifest=resolveMapSource(metadata,size);
  return {block,manifest,layerDocuments,manifestPath:manifestFile.path,config:baselineViewConfig(block,manifest,app.vault.getResourcePath(image))};
}

export async function loadObsidianDetail(app,manifestPath){
  detailSources([manifestPath]);
  const file=app.vault.getAbstractFileByPath(manifestPath);
  if(!(file instanceof TFile))throw new Error('Regional manifest is missing: '+manifestPath);
  const detail=validateDetailManifest(JSON.parse(await app.vault.read(file)));
  const imagePath=path.posix.join(path.posix.dirname(file.path),detail.image),image=app.vault.getAbstractFileByPath(imagePath);
  if(!(image instanceof TFile))throw new Error('Regional PNG is missing: '+imagePath);
  const size=await pngDimensions(app.vault,image,'Regional image');
  return resolveDetailManifest(detail,size,app.vault.getResourcePath(image));
}
