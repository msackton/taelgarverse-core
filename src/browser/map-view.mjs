import {addMapDetails} from './map-details.mjs';
import {addMapRegions} from './map-regions.mjs';
import {addMapFeaturePaths} from './map-feature-paths.mjs';
import {addMapPlaces} from './map-places.mjs';
import {addMapFocus} from './map-focus.mjs';
import {addMapNumberMarkers} from './map-number-markers.mjs';
import L from 'leaflet';
import {addMeasurement} from './map-measurement.mjs';
import {addMapTools} from './map-tools.mjs';
import {addMapBaseline,cropInset} from './map-baseline.mjs';
import {cropBounds,mapSourceOffset} from '../map-core.mjs';

const blank = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

function withSourceOffset(config) {
  if (config.version === 2 && !config.sourceOffset) {
    return {...config, sourceOffset: mapSourceOffset(config)};
  }
  return config;
}

export function mountMap(figure,{decorate,openRegionNote,openPlace,baseImagePane,imageTiles,allowSketch=true,tools,latitude=false}={}) {
  const canvas = figure.querySelector('.map-canvas'), status = figure.querySelector('.map-status');
  let map,observer,disposeMeasurement,disposeBaseline,disposeDecoration,disposeRegions,disposePaths,disposeDetails,disposePlaces,disposeFocus,disposeNumbers,fit;
  try {
    let config = withSourceOffset(JSON.parse(figure.dataset.map));
    const bounds = L.latLngBounds(config.bounds);
    const cameraBounds=value=>value.version===2?L.latLngBounds(cropBounds(value.crop,value.bounds[1][0])):bounds;
    let viewBounds=cameraBounds(config);
    canvas.hidden = false;
    // ResizeObserver below owns sizing. Leaflet's window resize listener also
    // schedules a delayed pan, which can interrupt drawing after fullscreen.
    map = L.map(canvas,{crs:L.CRS.Simple,trackResize:false,attributionControl:false,minZoom:config.minZoom,maxZoom:config.maxZoom,
      zoomSnap:config.version===2?.25:1,zoomDelta:config.version===2?.5:1,
      scrollWheelZoom:false,maxBounds:config.version===2?viewBounds:viewBounds.pad(0.1),maxBoundsViscosity:config.version===2?1:0.8});
    const sizeMap = () => {
      map.invalidateSize({pan:false});
      // Baselines stay focused on the crop; legacy maps continue to
      // allow their authored minimum zoom, widening it for small viewports.
      const step=config.version===2?.25:1;
      const fitZoom = Math.floor(Math.log2(Math.min(canvas.clientWidth / (viewBounds.getEast()-viewBounds.getWest()),
        canvas.clientHeight / (viewBounds.getNorth()-viewBounds.getSouth())))/step)*step;
      if (Number.isFinite(fitZoom)) map.setMinZoom(Math.min(config.maxZoom,Math.max(-10,
        config.version===2?fitZoom:Math.min(config.minZoom,fitZoom))));
    };
    sizeMap();
    const fail = () => {status.textContent = 'Map imagery could not load. ';};
    let imageLayer,tileLayer;
    if(config.version===2 && !config.tile)tileLayer=imageTiles?.({L,canvas,config,bounds,getCrop:()=>config.crop});
    const clipImage=()=>{
      if(config.version===2 && imageLayer)imageLayer.getElement().style.clipPath=cropInset(config.crop,{x:0,y:0,width:config.bounds[1][1],height:config.bounds[1][0]});
    };
    const addImage=()=>{
      imageLayer=L.imageOverlay(config.image,bounds,{pane:baseImagePane??(config.version===2?'tilePane':'overlayPane')}).on('error',fail).addTo(map);
    };
    if (config.tile) {
      const tile = config.tile;
      const Layer = L.TileLayer.extend({createTile(coords,done){
        const element=L.TileLayer.prototype.createTile.call(this,coords,done);
        if(config.version===2){
          const edge=tile.tileSize/2**coords.z;
          element.style.clipPath=cropInset(config.crop,{x:coords.x*edge,y:tile.height+coords.y*edge,width:edge,height:edge});
        }
        return element;
      },getTileUrl(coords) {
        const scale = 2 ** coords.z, rows = Math.ceil(Math.round(tile.height * scale) / tile.tileSize);
        const cols = Math.ceil(Math.round(tile.width * scale) / tile.tileSize), row = coords.y + rows;
        return coords.x < 0 || coords.x >= cols || row < 0 || row >= rows ? blank :
          tile.baseUrl + '/' + coords.z + '/' + coords.x + '/' + row + '.webp';
      }});
      tileLayer=new Layer('',{tileSize:tile.tileSize,minZoom:-10,maxZoom:config.maxZoom,
        minNativeZoom:tile.minNativeZoom,maxNativeZoom:tile.maxNativeZoom,noWrap:true,bounds})
        .on('tileerror',fail).addTo(map);
    } else if(tileLayer){
      tileLayer.once('tileerror',()=>{tileLayer.remove();tileLayer=null;addImage();clipImage();});
      tileLayer.addTo(map);
    } else addImage();
    // Placement can restore a saved camera immediately after mounting. A
    // pending animated initial fit would reset it when the transition ends.
    const reset = () => config.fitBounds && canvas.clientWidth && canvas.clientHeight ? map.fitBounds(viewBounds,{animate:false}) :
      map.setView(config.center || viewBounds.getCenter(),config.defaultZoom,{animate:false});
    reset();
    clipImage();
    fit = canvas.ownerDocument.createElement('button');
    fit.type = 'button';fit.textContent = 'Fit map';fit.addEventListener('click',() => map.fitBounds(viewBounds));
    figure.querySelector('figcaption').prepend(fit);
    if(config.version===2 && config.detailLayers?.length)disposeDetails=addMapDetails(L,map,canvas,figure,config);
    if(config.version===2)disposeBaseline=addMapBaseline(L,map,canvas,figure,config,{latitude});
    if(config.version===2)disposeRegions=addMapRegions(L,map,canvas,figure,config,openRegionNote);
    if(config.version===2)disposePaths=addMapFeaturePaths(L,map,canvas,config);
    if(config.version===2){
      disposeFocus=addMapFocus(L,map,canvas);
      disposeNumbers=addMapNumberMarkers(L,map,canvas,figure);
      disposePlaces=addMapPlaces(L,map,canvas,figure,config,openPlace);
      disposeFocus.update(config);
      disposeNumbers.update(config);
    }
    if(tools)fit.remove();
    disposeMeasurement=tools?addMapTools(L,map,canvas,figure,config,viewBounds,tools):addMeasurement(L,map,canvas,figure,config.measurement,viewBounds,{allowSketch});
    // Host-only authoring controls stay outside serialized map definitions and
    // website bundles. Their lifetime follows the mounted map.
    disposeDecoration=decorate?.({L,map,canvas,config});
    status.textContent = tools?'':'Drag to pan; use +/− or pinch to zoom. ';
    if(config.measurement===null)status.textContent+='Distance measurement unavailable for this map. ';
    // Host controls can change the height of a flex-based editor canvas. Fit
    // after they mount so the initial view includes the complete rectangle.
    sizeMap();reset();
    // Maps inside closed callouts or note previews need their first visible size.
    let visible = canvas.clientWidth > 0 && canvas.clientHeight > 0;
    observer = new ResizeObserver(() => {
      if (!canvas.clientWidth || !canvas.clientHeight) return;
      sizeMap();
      if (!visible) {reset();visible=true;}
      // Revealing the same size need not emit any Leaflet resize or move event.
      disposePlaces?.resize();
    });
    observer.observe(canvas);
    figure.dataset.mapReady = 'true';
    let disposed=false;
    const dispose=()=>{
      disposed=true;observer.disconnect();
      disposeDecoration?.();disposeDetails?.();disposePaths?.();disposeRegions?.();disposeMeasurement?.();disposeBaseline?.();disposePlaces?.();disposeFocus?.();disposeNumbers?.();
      // Leaflet 1.9's pan animator can retain callbacks after a source swap.
      // Stop dragging and detach those callbacks before removing its pane.
      map.dragging?.disable();map._panAnim?.off();map.off();map.stop?.();map.remove();fit.remove();delete figure.dataset.mapReady;
    };
    dispose.stopTools=()=>disposeMeasurement?.stop?.();
    dispose.showPing=point=>{if(!disposed)disposeMeasurement?.showPing?.(point);};
    dispose.updateTools=value=>{tools={...tools,...value};disposeMeasurement?.update?.(value);};
    // Editor changes keep the image and Leaflet map alive. Only committed
    // crop/grid changes need new controls.
    dispose.update=next=>{
      if(disposed)return;
      if(next.version!==2 || config.version!==2 || next.image!==config.image ||
        JSON.stringify(next.bounds)!==JSON.stringify(config.bounds) || JSON.stringify(next.tile)!==JSON.stringify(config.tile))
        throw new Error('An in-place map update must keep the same source.');
      const oldCrop=JSON.stringify(config.crop);
      if(tools)tools={...tools,...disposeMeasurement?.getState?.()};
      disposeBaseline?.();disposeMeasurement?.();config=withSourceOffset(next);viewBounds=cameraBounds(config);
      figure.dataset.map=JSON.stringify(config);map.setMaxBounds(viewBounds);sizeMap();
      clipImage();
      tileLayer?.redraw();
      disposeBaseline=addMapBaseline(L,map,canvas,figure,config,{latitude});
      disposeMeasurement=tools?addMapTools(L,map,canvas,figure,config,viewBounds,tools):addMeasurement(L,map,canvas,figure,config.measurement,viewBounds,{allowSketch});
      disposeRegions?.update(config);
      disposePaths?.update(config);
      disposePlaces?.update(config);
      disposeFocus?.update(config);
      disposeNumbers?.update(config);
      if(disposeDetails)disposeDetails.update(config);else if(config.detailLayers?.length)disposeDetails=addMapDetails(L,map,canvas,figure,config);
      disposeDecoration?.update?.(config);
      if(oldCrop!==JSON.stringify(config.crop))map.fitBounds(viewBounds);
    };
    dispose.updateDetails=detailLayers=>{if(disposed)return;config={...config,detailLayers};figure.dataset.map=JSON.stringify(config);if(disposeDetails)disposeDetails.update(config);else if(detailLayers.length)disposeDetails=addMapDetails(L,map,canvas,figure,config);};
    dispose.updateRegions=regionLayers=>{if(disposed)return;config={...config,regionLayers};figure.dataset.map=JSON.stringify(config);disposeRegions?.update(config);};
    dispose.updatePlaces=places=>{
      if(disposed)return;
      config={...config,places};
      if(disposePlaces?.update(config)!==false)figure.dataset.map=JSON.stringify(config);
    };
    dispose.setPreviewLabel=id=>disposePlaces?.setPreviewLabel(id);
    dispose.updatePresentation=({focus,numberedMarkers,showKey})=>{
      if(disposed || config.version!==2)return;
      const markersChanged=numberedMarkers!==config.numberedMarkers, keyChanged=showKey!==config.showKey;
      config={...config,focus,numberedMarkers,showKey};
      figure.dataset.map=JSON.stringify(config);
      if(markersChanged)disposePlaces.update(config);
      disposeFocus.update(config);
      if(markersChanged || keyChanged)disposeNumbers.update(config);
    };
    return dispose;
  } catch (error) {
    observer?.disconnect();disposeDecoration?.();disposeDetails?.();disposePaths?.();disposeRegions?.();disposeMeasurement?.();disposeBaseline?.();disposePlaces?.();disposeFocus?.();disposeNumbers?.();map?.remove();fit?.remove();canvas.hidden = true;
    status.textContent = 'Interactive map could not load. ';
    console.error('Unable to initialize map',error);
    return ()=>{};
  }
}
