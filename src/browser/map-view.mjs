import {addMapPlaces} from './map-places.mjs';
import {addMapFocus} from './map-focus.mjs';
import {addMapNumberMarkers} from './map-number-markers.mjs';
import L from 'leaflet';
import {addMapTools} from './map-tools.mjs';
import {addMapBaseline,cropInset} from './map-baseline.mjs';
import {cropBounds,mapSourceOffset} from '../map-core.mjs';

const blank = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

function withSourceOffset(config) {
  if (!config.sourceOffset) {
    return {...config, sourceOffset: mapSourceOffset(config)};
  }
  return config;
}

export function mountMap(figure,{decorate,openPlace,imageTiles,tools={},latitude=false}={}) {
  const canvas = figure.querySelector('.map-canvas'), status = figure.querySelector('.map-status');
  let map,observer,disposeTools,disposeBaseline,disposeDecoration,disposePlaces,disposeFocus,disposeNumbers;
  try {
    const parsed = JSON.parse(figure.dataset.map);
    if(parsed?.version!==2)throw new Error('The viewer requires a version 2 map.');
    let config = withSourceOffset(parsed);
    const bounds = L.latLngBounds(config.bounds);
    const cameraBounds=value=>L.latLngBounds(cropBounds(value.crop,value.bounds[1][0]));
    let viewBounds=cameraBounds(config);
    canvas.hidden = false;
    // ResizeObserver below owns sizing. Leaflet's window resize listener also
    // schedules a delayed pan, which can interrupt drawing after fullscreen.
    map = L.map(canvas,{crs:L.CRS.Simple,trackResize:false,attributionControl:false,minZoom:config.minZoom,maxZoom:config.maxZoom,
      zoomSnap:.25,zoomDelta:.5,zoomControl:false,
      scrollWheelZoom:false,maxBounds:viewBounds,maxBoundsViscosity:1});
    const sizeMap = () => {
      map.invalidateSize({pan:false});
      const step=.25;
      const fitZoom = Math.floor(Math.log2(Math.min(canvas.clientWidth / (viewBounds.getEast()-viewBounds.getWest()),
        canvas.clientHeight / (viewBounds.getNorth()-viewBounds.getSouth())))/step)*step;
      if (!Number.isFinite(fitZoom)) return;
      const minZoom=Math.min(config.maxZoom,Math.max(-10,fitZoom));
      // Leaflet animates a clamp from setMinZoom. Apply it immediately so a
      // pending zoom cannot override the fit after a fullscreen resize.
      if(map.getZoom()<minZoom) map.setZoom(minZoom,{animate:false});
      map.setMinZoom(minZoom);
    };
    sizeMap();
    const fail = () => {status.textContent = 'Map imagery could not load. ';};
    let imageLayer,tileLayer;
    if(!config.tile)tileLayer=imageTiles?.({L,canvas,config,bounds,getCrop:()=>config.crop});
    const clipImage=()=>{
      if(imageLayer)imageLayer.getElement().style.clipPath=cropInset(config.crop,{x:0,y:0,width:config.bounds[1][1],height:config.bounds[1][0]});
    };
    const addImage=()=>{
      imageLayer=L.imageOverlay(config.image,bounds,{pane:'tilePane'}).on('error',fail).addTo(map);
    };
    if (config.tile) {
      const tile = config.tile;
      const Layer = L.TileLayer.extend({createTile(coords,done){
        const element=L.TileLayer.prototype.createTile.call(this,coords,done);
        const edge=tile.tileSize/2**coords.z;
        element.style.clipPath=cropInset(config.crop,{x:coords.x*edge,y:tile.height+coords.y*edge,width:edge,height:edge});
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
    disposeBaseline=addMapBaseline(L,map,canvas,figure,config,{latitude});
    disposeFocus=addMapFocus(L,map,canvas);
    disposeNumbers=addMapNumberMarkers(L,map,canvas,figure);
    disposePlaces=addMapPlaces(L,map,canvas,figure,config,openPlace);
    disposeFocus.update(config);
    disposeNumbers.update(config);
    disposeTools=addMapTools(L,map,canvas,figure,config,viewBounds,tools);
    // Host-only authoring controls stay outside serialized map definitions and
    // website bundles. Their lifetime follows the mounted map.
    disposeDecoration=decorate?.({L,map,canvas,config});
    status.textContent = config.measurement===null?'Distance measurement unavailable for this map. ':'';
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
      if(disposed)return;
      disposed=true;observer.disconnect();
      disposeDecoration?.();disposeTools?.();disposeBaseline?.();disposePlaces?.();disposeFocus?.();disposeNumbers?.();
      // Leaflet 1.9's pan animator can retain callbacks after a source swap.
      // Stop dragging and detach those callbacks before removing its pane.
      map.dragging?.disable();map._panAnim?.off();map.off();map.stop?.();map.remove();delete figure.dataset.mapReady;
    };
    dispose.stopTools=()=>disposeTools?.stop?.();
    dispose.showPing=point=>{if(!disposed)disposeTools?.showPing?.(point);};
    dispose.updateTools=value=>{tools={...tools,...value};disposeTools?.update?.(value);};
    // Keep the source and Leaflet map alive when applying a new presentation.
    // Rebuild controls around the crop and retain the current room drawings.
    dispose.update=next=>{
      if(disposed)return;
      if(next.version!==2 || next.image!==config.image ||
        JSON.stringify(next.bounds)!==JSON.stringify(config.bounds) || JSON.stringify(next.tile)!==JSON.stringify(config.tile))
        throw new Error('An in-place map update must keep the same source.');
      const oldCrop=JSON.stringify(config.crop);
      tools={...tools,...disposeTools?.getState?.()};
      disposeBaseline?.();disposeTools?.();config=withSourceOffset(next);viewBounds=cameraBounds(config);
      figure.dataset.map=JSON.stringify(config);map.setMaxBounds(viewBounds);sizeMap();
      clipImage();
      tileLayer?.redraw();
      disposeBaseline=addMapBaseline(L,map,canvas,figure,config,{latitude});
      disposeTools=addMapTools(L,map,canvas,figure,config,viewBounds,tools);
      disposePlaces?.update(config);
      disposeFocus?.update(config);
      disposeNumbers?.update(config);
      if(oldCrop!==JSON.stringify(config.crop))map.fitBounds(viewBounds);
    };
    dispose.updatePlaces=places=>{
      if(disposed)return;
      config={...config,places};
      if(disposePlaces?.update(config)!==false)figure.dataset.map=JSON.stringify(config);
    };
    dispose.setPreviewLabel=id=>disposePlaces?.setPreviewLabel(id);
    dispose.updatePresentation=({focus,numberedMarkers,showKey})=>{
      if(disposed)return;
      const markersChanged=numberedMarkers!==config.numberedMarkers, keyChanged=showKey!==config.showKey;
      config={...config,focus,numberedMarkers,showKey};
      figure.dataset.map=JSON.stringify(config);
      if(markersChanged)disposePlaces.update(config);
      disposeFocus.update(config);
      if(markersChanged || keyChanged)disposeNumbers.update(config);
    };
    return dispose;
  } catch (error) {
    observer?.disconnect();disposeDecoration?.();disposeTools?.();disposeBaseline?.();disposePlaces?.();disposeFocus?.();disposeNumbers?.();map?.remove();canvas.hidden = true;
    status.textContent = 'Interactive map could not load. ';
    console.error('Unable to initialize map',error);
    // Room subscriptions can still deliver updates before the host unmounts
    // a failed view. Keep the public handle usable throughout that lifetime.
    const inactive=()=>{};
    return Object.assign(inactive,{stopTools:inactive,updateTools:inactive,showPing:inactive,
      update:inactive,updatePlaces:inactive,updatePresentation:inactive,setPreviewLabel:inactive});
  }
}
