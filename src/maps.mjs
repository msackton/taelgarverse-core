import path from 'node:path';
import {parseNote,availableInContext} from './content-store.mjs';
import {escapeHtml,pageUrl} from './common.mjs';
import {validateManifest,resolveMapSource} from './map-core.mjs';
import {baselineViewConfig,findMapManifest,inlineMapSizeClass,parseMapBlock} from './map-block.mjs';
import {scanFencedCodeBlocks} from './markdown-fences.mjs';
import {publicationFences} from './publication-markdown.mjs';
import {placeInCrop} from './map-place.mjs';

const exactEntry=(store,id)=>[...(store.canonical.get(id) || [])].find(entry=>entry.id===id);

export function mapBlocks(body,scan=scanFencedCodeBlocks) {
  return /taelgar-map/i.test(body) ? scan(body).filter(block=>block.language==='taelgar-map') : [];
}

function mapSource(data,store,author,verifyImage) {
  const source=findMapManifest(data,author.id,id=>exactEntry(store,id),name=>store.lookup(name).entry);
  if(source.note || !source.id.endsWith('.map.json'))throw new Error('Expected a .map.json manifest: '+source.id);
  if(source.mapManifestError)throw new Error('Invalid map manifest: '+source.mapManifestError);
  const manifest=validateManifest(source.mapManifest);
  const imagePath=path.posix.join(path.posix.dirname(source.id),manifest.image),entry=exactEntry(store,imagePath);
  if(!entry || entry.note || entry.extension!=='.png')throw new Error('Core image is missing: '+imagePath);
  if(!verifyImage)return {entry,manifest,manifestEntry:source,block:data};
  if(source.mapValidationError)throw new Error(source.mapValidationError);
  if(entry.mapImageInfo?.format!=='png')throw new Error('Map image has not been prepared');
  const image='/assets/'+entry.target.split('/').map(encodeURIComponent).join('/');
  const config=baselineViewConfig(data,resolveMapSource(manifest,entry.mapImageInfo),image);
  return {entry,manifest,config};
}

export function parseMap(source,store,author,{verifyImage=true}={}) {
  return mapSource(parseMapBlock(source),store,author,verifyImage);
}

export function resolveMap(data,env) {
  const {entry,config,manifest}=mapSource(data,env.store,env.entry,true);
  if(env.store.settings?.mapStyle)config.mapStyle=env.store.settings.mapStyle;
  const places=[];
  for(const target of env.store.mapPlaces ?? []){
    if(!availableInContext(target,env.context ?? {date:env.date,campaigns:[]}))continue;
    const place=placeInCrop(target.mapPlace,config);
    if(place)places.push({...place,href:pageUrl(target.slug,env.date,env.context)});
  }
  if(places.length)config.places=places;
  const tile=entry.mapTiles?.find(tile=>JSON.stringify(tile.bounds)===JSON.stringify(config.bounds));
  if(tile)config.tile=tile;
  return {entry,config,manifest};
}

export function renderMap(source,env,{closed=true}={}) {
  try {
    if(!closed)throw new Error('Unclosed taelgar-map fence');
    const block=parseMapBlock(source);
    const {entry,config}=resolveMap(block,env);
    const label='Map: '+path.posix.basename(entry.id,path.posix.extname(entry.id)).replace(/[-_]/g,' ');
    return '<figure class="leaflet-map'+inlineMapSizeClass(block)+'" data-map="'+escapeHtml(JSON.stringify(config))+'">'+
      '<div class="map-canvas" hidden role="region" aria-label="'+escapeHtml(label)+'" style="--map-height:'+config.height+';--map-width:'+config.width+'"></div>'+
      '<figcaption><span class="map-status" role="status">Interactive map requires JavaScript. </span>'+
      '<a href="'+escapeHtml(config.image)+'" target="_blank" rel="noopener">Open full source image</a></figcaption></figure>\n';
  } catch(error) {
    env.warnings.push('Leaflet map: '+error.message);
    return '<div class="admonition warning"><p class="admonition-title">Map unavailable</p><p>'+escapeHtml(error.message)+'</p></div>\n';
  }
}

export function mapImages(store,{homeSource=null,campaignHomes={},strict=false}={}) {
  const result=[],seen=new Set();
  const authors=store.entries.filter(entry=>entry.note);
  if(homeSource!==null)authors.push({id:'_website/home.md',note:typeof homeSource==='string'?parseNote(homeSource):homeSource});
  for(const [host,source] of Object.entries(campaignHomes))authors.push({id:'_website/'+host+'.md',note:typeof source==='string'?parseNote(source):source});
  for(const author of authors){
    const {body,source=body}=author.note;
    if(!/taelgar-map/i.test(body))continue;
    const header=source.slice(0,source.length-body.length);
    const headerLines=header.split('\n').length-1;
    // Validate definitions in every conditional branch. Publication's source
    // view masks editorial comments and preserves authored line numbers.
    for(const block of mapBlocks(body,publicationFences)){
      const location=author.id+':'+(headerLines+block.startLine);
      try {
        if(!block.closed)throw new Error('Unclosed taelgar-map fence');
        const map=parseMap(block.body,store,author,{verifyImage:false});
        map.entry.mapImage=true;
        const key=JSON.stringify([map.manifestEntry.id,map.block]);
        if(!seen.has(key)){seen.add(key);result.push({...map,location});}
      } catch(error) {
        const message=location+': '+error.message;
        if(strict)throw new Error(message,{cause:error});
        if(!store.warnings.includes(message))store.warnings.push(message);
      }
    }
  }
  return result;
}
