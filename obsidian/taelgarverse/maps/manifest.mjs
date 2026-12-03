import path from 'node:path';
import {createReadStream} from 'node:fs';
import {buffer} from 'node:stream/consumers';
import {TFile} from 'obsidian';
import {parseMapBlock,baselineViewConfig,findMapManifest} from '../../../src/map-block.mjs';
import {validateManifest,resolveMapSource} from '../../../src/map-core.mjs';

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

export async function loadObsidianBaseline(app,source,sourcePath) {
  const block=parseMapBlock(source);
  const manifestFile=findMapManifest(block,sourcePath,
    id=>app.vault.getAbstractFileByPath(id),name=>app.metadataCache.getFirstLinkpathDest(name,sourcePath));
  if(!(manifestFile instanceof TFile) || !manifestFile.path.endsWith('.map.json'))throw new Error('Expected a .map.json manifest: '+manifestFile.path);
  const metadata=validateManifest(JSON.parse(await app.vault.read(manifestFile)));
  const imagePath=path.posix.join(path.posix.dirname(manifestFile.path),metadata.image);
  // Image paths are exact and relative to the manifest, never basename guesses.
  const image=app.vault.getAbstractFileByPath(imagePath);
  if(!(image instanceof TFile))throw new Error('Core image is missing: '+imagePath);
  const size=await pngDimensions(app.vault,image);
  const manifest=resolveMapSource(metadata,size);
  return {block,manifest,manifestPath:manifestFile.path,config:baselineViewConfig(block,manifest,app.vault.getResourcePath(image))};
}
