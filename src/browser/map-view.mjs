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
  const sourceLink=figure.querySelector('figcaption')?.querySelector('a');
  let map,observer,disposeTools,disposeBaseline,disposeDecoration,disposePlaces,disposeFocus,disposeNumbers,cancelImageSwap;
  try {
    const parsed = JSON.parse(figure.dataset.map);
    if(parsed?.version!==2)throw new Error('The viewer requires a version 2 map.');
    let config = withSourceOffset(parsed);
    const bounds = L.latLngBounds(config.bounds);
    const cameraBounds=value=>L.latLngBounds(cropBounds(value.crop,value.bounds[1][0]));
    let viewBounds=cameraBounds(config);
    const autoSize=figure.classList.contains('map-auto-size') || figure.classList.contains('map-auto-height');
    const setCropAspect=()=>{
      if(autoSize)canvas.style.setProperty('--map-crop-aspect',`${config.crop.width} / ${config.crop.height}`);
    };
    setCropAspect();
    canvas.hidden = false;
    // ResizeObserver below owns sizing. Leaflet's window resize listener also
    // schedules a delayed pan, which can interrupt drawing after fullscreen.
    map = L.map(canvas,{crs:L.CRS.Simple,trackResize:false,attributionControl:false,minZoom:config.minZoom,maxZoom:config.maxZoom,
      zoomSnap:autoSize?0:.25,zoomDelta:.5,zoomControl:false,
      scrollWheelZoom:false,maxBounds:viewBounds,maxBoundsViscosity:1});
    const sizeMap = () => {
      map.invalidateSize({pan:autoSize});
      const step=.25;
      const availableZoom = Math.log2(Math.min(canvas.clientWidth / (viewBounds.getEast()-viewBounds.getWest()),
        canvas.clientHeight / (viewBounds.getNorth()-viewBounds.getSouth())));
      const fitZoom = autoSize?availableZoom:Math.floor(availableZoom/step)*step;
      if (!Number.isFinite(fitZoom)) return;
      const minZoom=Math.min(config.maxZoom,Math.max(-10,fitZoom));
      // Leaflet animates a clamp from setMinZoom. Apply it immediately so a
      // pending zoom cannot override the fit after a fullscreen resize.
      if(map.getZoom()<minZoom) map.setZoom(minZoom,{animate:false});
      map.setMinZoom(minZoom);
    };
    sizeMap();
    const imageryError='Map imagery could not load. ';
    const fail = () => {status.textContent = imageryError;};
    let imageLayer,tileLayer;
    const localTiles=value=>imageTiles?.({L,canvas,config:value,bounds,getCrop:()=>config.crop});
    if(!config.tile)tileLayer=localTiles(config);
    const clipImage=(layer=imageLayer)=>{
      if(layer)layer.getElement().style.clipPath=cropInset(config.crop,{x:0,y:0,width:config.bounds[1][1],height:config.bounds[1][0]});
    };
    const originalImage=url=>L.imageOverlay(url,bounds,{pane:'tilePane'});
    const addImage=()=>{
      imageLayer=originalImage(config.image).on('error',fail).addTo(map);
    };
    const fallbackFromLocalTiles=layer=>layer.once('tileerror',()=>{
      if(layer!==tileLayer)return;
      tileLayer=null;
      layer.remove();
      addImage();clipImage();
    });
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
      fallbackFromLocalTiles(tileLayer).addTo(map);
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
      // Keep an overview fitted when the pane changes. A zoomed-in view keeps
      // its scale and center while there is enough room to show it.
      const keepFit=autoSize && config.fitBounds && Math.abs(map.getZoom()-map.getMinZoom())<1e-8;
      sizeMap();
      if (!visible || keepFit) {reset();visible=true;}
      // Revealing the same size need not emit any Leaflet resize or move event.
      disposePlaces?.resize();
    });
    observer.observe(canvas);
    figure.dataset.mapReady = 'true';
    let disposed=false;
    const dispose=()=>{
      if(disposed)return;
      disposed=true;observer.disconnect();cancelImageSwap?.();
      disposeDecoration?.();disposeTools?.();disposeBaseline?.();disposePlaces?.();disposeFocus?.();disposeNumbers?.();
      // Leaflet 1.9's pan animator can retain callbacks after a source swap.
      // Stop dragging and detach those callbacks before removing its pane.
      map.dragging?.disable();map._panAnim?.off();map.off();map.stop?.();map.remove();delete figure.dataset.mapReady;
    };
    dispose.stopTools=()=>disposeTools?.stop?.();
    dispose.showPing=point=>{if(!disposed)disposeTools?.showPing?.(point);};
    dispose.updateTools=value=>{tools={...tools,...value};disposeTools?.update?.(value);};
    // A local resource can change without changing the source frame. Keep the
    // displayed layer in place until its replacement can actually draw.
    dispose.replaceImage=url=>{
      if(disposed || config.tile)return Promise.resolve(false);
      cancelImageSwap?.();
      if(url===config.image)return Promise.resolve(true);
      return new Promise((resolve,reject)=>{
        let staged;
        const removeStaged=()=>{
          const layer=staged;
          staged=null;
          layer?.remove();
        };
        const abort=error=>{
          cancelImageSwap=null;
          removeStaged();
          if(error)reject(error);else resolve(false);
        };
        cancelImageSwap=()=>abort();
        function load(useTiles){
          try{
            const tiled=useTiles?localTiles({...config,image:url}):null;
            const layer=tiled??originalImage(url);
            staged=layer;
            layer.once('load',()=>{
              if(staged!==layer)return;
              staged=null;cancelImageSwap=null;
              imageLayer?.remove();tileLayer?.remove();
              imageLayer=tiled?null:layer;tileLayer=tiled?layer:null;
              layer.setOpacity(1);
              config={...config,image:url};
              if(tiled)fallbackFromLocalTiles(tiled);
              if(sourceLink)sourceLink.href=url;
              if(status.textContent===imageryError)status.textContent='';
              figure.dataset.map=JSON.stringify(config);
              resolve(true);
            });
            layer.once(tiled?'tileerror':'error',()=>{
              if(staged!==layer)return;
              if(tiled){removeStaged();load(false);}
              else abort(new Error(imageryError.trim()));
            });
            layer.setOpacity(0).addTo(map);
            if(!tiled)clipImage(layer);
          }catch(error){abort(error);}
        }
        load(true);
      });
    };
    // Keep the source and Leaflet map alive when applying a new presentation.
    // Rebuild controls around the crop and retain the current room drawings.
    dispose.update=next=>{
      if(disposed)return;
      if(next.version!==2 || next.image!==config.image ||
        JSON.stringify(next.bounds)!==JSON.stringify(config.bounds) || JSON.stringify(next.tile)!==JSON.stringify(config.tile))
        throw new Error('An in-place map update must keep the same source.');
      cancelImageSwap?.();
      const oldCrop=JSON.stringify(config.crop);
      tools={...tools,...disposeTools?.getState?.()};
      disposeBaseline?.();disposeTools?.();config=withSourceOffset(next);viewBounds=cameraBounds(config);
      setCropAspect();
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
    dispose.updatePlaces=(places,mapStyle=config.mapStyle)=>{
      if(disposed)return;
      config={...config,places,mapStyle};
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
    return Object.assign(inactive,{replaceImage:async()=>false,stopTools:inactive,updateTools:inactive,showPing:inactive,
      update:inactive,updatePlaces:inactive,updatePresentation:inactive,setPreviewLabel:inactive});
  }
}
