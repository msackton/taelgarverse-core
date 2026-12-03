import {mountDetailEditor} from './detail-editor.mjs';
import {mountMap} from '../../../src/browser/map-view.mjs';
import {localImageTiles} from './local-image-tiles.mjs';
import {baselineViewConfig} from '../../../src/map-block.mjs';
import {mountTracingImage} from './tracing-image.mjs';
import {mountRegionEditor} from './regions.mjs';
import {mountNotePaths} from './paths.mjs';

// Authoring uses the full exported source. A note's crop is only a viewport,
// and opening its editor never changes that note or its map definition.
export function mountMapEditor(root,{block,manifest,image,app,sourcePath,placeIndex,onPlace,onPathSaved,manifestPath,layerDocuments,onLayersSaved,session,onDetailSaved}) {
  const doc=root.ownerDocument;
  root.classList.add('taelgar-map-editor');
  const heading=doc.createElement('h2');heading.textContent='Map editor';
  const help=doc.createElement('p');help.className='map-editor-help';
  help.textContent='Draw rivers and roads, outline named regions, or prepare regional artwork. Save each change explicitly.';
  const figure=doc.createElement('figure');figure.className='leaflet-map map-editor-map';
  const config=baselineViewConfig({version:2,source:block.source,grid:block.grid,details:block.details,height:'100%',width:'100%'},manifest,image);
  if(config.regionLayers)config.regionLayers=config.regionLayers.map(layer=>({...layer,toggleable:true}));
  if(placeIndex){void placeIndex.ready();config.places=placeIndex.features();}
  figure.dataset.map=JSON.stringify(config);
  const canvas=doc.createElement('div');canvas.className='map-canvas';
  canvas.setAttribute('role','region');canvas.setAttribute('aria-label','Taelgar map editor');
  const caption=doc.createElement('figcaption'),status=doc.createElement('span');
  status.className='map-status';status.setAttribute('role','status');caption.append(status);
  if(onPlace){
    const place=doc.createElement('button');place.type='button';place.textContent='Place POI or label';
    place.addEventListener('click',onPlace);caption.append(place);
  }
  figure.append(canvas,caption);root.replaceChildren(heading,help,figure);
  let regions,tracing,paths,details;
  const openNote=note=>app.workspace.openLinkText(note,manifestPath,false);
  const dispose=mountMap(figure,{baseImagePane:'tilePane',latitude:true,imageTiles:localImageTiles,openRegionNote:openNote,openPlace:openNote,decorate:app?context=>{
    details=mountDetailEditor({...context,figure,manifest,manifestPath,app,block,session,onSaved:onDetailSaved,onPreview:layers=>dispose.updateDetails(layers)});
    tracing=mountTracingImage({...context,figure,manifest});
    paths=mountNotePaths({...context,figure,manifest,app,sourcePath,onSaved:onPathSaved,editable:true});
    regions=mountRegionEditor({...context,figure,manifest,manifestPath,layerDocuments,app,onSaved:layers=>{dispose.updateRegions(layers.map(layer=>({...layer,toggleable:true})));onLayersSaved?.();}});
    const cleanup=()=>{details();regions();paths();tracing();};cleanup.update=next=>paths.update(next);return cleanup;
  }:undefined});
  const unsubscribe=placeIndex?.subscribe(()=>dispose.updatePlaces?.(placeIndex.features()));
  return {paths,dispose(){unsubscribe?.();dispose();root.replaceChildren();root.classList.remove('taelgar-map-editor');}};
}
