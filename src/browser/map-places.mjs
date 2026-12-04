import {worldToImage} from '../map-registration.mjs';
import RBush from 'rbush';
import {coreToLatLng,worldPointInMap,mapMarkersInCrop} from '../map-core.mjs';
import {DEFAULT_MAP_IMPORTANCE,MAP_IMPORTANCE} from '../map-importance.mjs';
import {defaultMapStyle,labelAppearance,pinHeight,screenSquarePixels} from '../map-style.mjs';
import {styleMapLabel} from './map-label-style.mjs';
import symbols from '../map-symbols.json' with {type:'json'};
import {layoutPlaceLabels} from './map-place-layout.mjs';
import {mapNumberDiameter} from './map-number-markers.mjs';

const priority=new Map(MAP_IMPORTANCE.map(({value},index)=>[value,index]));
const comparePlaces=({place:a},{place:b})=>priority.get(a.importance)-priority.get(b.importance) || (a.id<b.id?-1:a.id>b.id?1:0);
const samePoint=(a,b)=>a?.[0]===b?.[0] && a?.[1]===b?.[1];
const validPoint=point=>Array.isArray(point) && point.length===2 && point.every(Number.isFinite)?point:null;
const cropFields=['x','y','width','height'];

function pageHref(href){
  if(typeof href!=='string' || !/^(?:\/page\/|https?:\/\/)/.test(href))return null;
  try{return /^\/page\/[^/]/.test(new URL(href,'https://taelgar.org').pathname)?href:null;}
  catch{return null;}
}

export function addMapPlaces(L,map,canvas,figure,initial,openPlace){
  const doc=canvas.ownerDocument,win=doc.defaultView;
  const controls=doc.createElement('span');controls.className='map-place-controls';
  const toggle=text=>{
    const label=doc.createElement('label'),input=doc.createElement('input');
    input.type='checkbox';input.checked=true;
    label.append(input,doc.createTextNode(text));controls.append(label);
    input.addEventListener('change',draw);
    return input;
  };
  const showPins=toggle('Points of interest'),showNames=toggle('Place names (beta)');
  figure.querySelector('figcaption').append(controls);
  const pins=new Map(),names=new Map(),sizes=new Map();
  const measure=doc.createElement('div');measure.className='map-place-measure';measure.setAttribute('aria-hidden','true');
  canvas.append(measure);
  let config,places=new Map(),namePane,pinPane,frame,layout,previewLabel,zooming=false;
  let labelZoomProgress,style=defaultMapStyle;

  function clearMarkers(){
    for(const rendered of [pins,names]){
      for(const {layer} of rendered.values())layer.remove();
      rendered.clear();
    }
  }

  function featureNode(place,className,interactive=true){
    const href=place.link;
    const node=doc.createElement(openPlace?'button':href?'a':'span');
    node.className=className;node.dataset.placeId=place.id;
    if(openPlace)node.type='button';else if(href)node.href=href;
    if(interactive && (openPlace || href)){
      L.DomEvent.disableClickPropagation(node);
      node.addEventListener('click',event=>{
        if(canvas.classList.contains('map-editing') || canvas.classList.contains('map-measuring')){event.preventDefault();return;}
        if(openPlace){event.preventDefault();openPlace(place.id);}
      });
    }
    return node;
  }

  function marker(item,pane,node){
    const icon=L.divIcon({html:node,className:'map-place-anchor',iconSize:[0,0],iconAnchor:[0,0]});
    return L.marker(item.latLng,{pane,icon,interactive:false,keyboard:false,zIndexOffset:(priority.size-priority.get(item.place.importance))*100000}).addTo(map);
  }

  function syncMarkers(rendered,items,pane,create,position){
    const wanted=new Set();
    for(const item of items){
      const {id}=item.place;
      wanted.add(id);
      let existing=rendered.get(id);
      const place=item.place,previous=existing?.place;
      if(!existing || previous.name!==place.name || previous.typeOf!==place.typeOf || previous.href!==place.href || previous.importance!==place.importance ||
         (pane==='taelgar-place-pins'?previous.art!==place.art:previous.angle!==place.angle)){
        existing?.layer.remove();
        const node=create(item.place);
        existing={node,layer:marker(item,pane,node),place,latLng:item.latLng};rendered.set(id,existing);
      }else if(!samePoint(existing.latLng,item.latLng)){
        existing.layer.setLatLng(item.latLng);existing.latLng=item.latLng;
      }
      existing.place=place;
      const coordinates=position(item);
      if(!samePoint(existing.coordinates,coordinates)){
        const [x,y]=coordinates;
        if(pane==='taelgar-place-pins'){
          existing.node.style.setProperty('--map-pin-width',`${x}px`);existing.node.style.setProperty('--map-pin-height',`${y}px`);
        }else{
          existing.node.style.left=`${x}px`;existing.node.style.top=`${y}px`;
        }
        existing.coordinates=coordinates;
      }
    }
    for(const [id,{layer}] of rendered)if(!wanted.has(id)){layer.remove();rendered.delete(id);}
  }

  function pinNode(place){
    const node=featureNode(place,'map-place-pin');
    node.setAttribute('aria-label',place.name);node.title=place.name;
    const image=doc.createElement('img');image.src=place.art.image;
    image.alt='';image.draggable=false;node.append(image);
    return node;
  }

  function nameNode(place,measuring=false){
    const node=featureNode(place,'map-place-name',!measuring);
    node.dataset.importance=place.importance;node.textContent=place.name;
    styleMapLabel(node,place.lettering);
    if(measuring)return node;
    if(place.angle)node.style.transform=`rotate(${place.angle}deg)`;
    if(place.id===previewLabel)node.style.visibility='hidden';
    return node;
  }

  function measureNames(items){
    const missing=new Map();
    for(const {place} of items){
      if(sizes.has(place.id))continue;
      const sample=nameNode(place,true);
      missing.set(place.id,sample);measure.append(sample);
    }
    for(const [id,sample] of missing){
      const {width,height}=sample.getBoundingClientRect();sizes.set(id,{width,height});
    }
    if(missing.size)measure.replaceChildren();
  }

  function updateLabelSize(){
    const squarePx=screenSquarePixels(map,config.registration);
    const {overviewSquarePx,closeSquarePx}=style.labelZoom;
    const progress=Math.max(0,Math.min(1,Math.log2(squarePx/overviewSquarePx)/Math.log2(closeSquarePx/overviewSquarePx)));
    // Use small steps so nearby zooms can reuse the same measured text sizes.
    const steppedProgress=Math.round(16*progress)/16;
    if(steppedProgress===labelZoomProgress)return;
    labelZoomProgress=steppedProgress;
    canvas.style.setProperty('--map-name-zoom-progress',steppedProgress);
    sizes.clear();
  }

  // Pixel coordinates projected at one zoom have a fixed origin on the map.
  // Lay out the authored crop once, then use the viewport only to select DOM nodes.
  function buildLayout(zoom){
    const squarePx=screenSquarePixels(map,config.registration),{x,y,width,height}=config.crop,imageHeight=config.bounds[1][0];
    const project=latLng=>map.project(latLng,zoom).round();
    const nw=project(coreToLatLng([x,y],imageHeight)),se=project(coreToLatLng([x+width,y+height],imageHeight));
    const bounds={minX:nw.x,minY:nw.y,maxX:se.x,maxY:se.y};
    const symbols=[],labels=[];
    for(const place of places.values()){
      const tier=style.tiers[place.importance];
      const iconHeight=pinHeight(style.pins,squarePx,place.symbol);
      const pinWidth=showPins.checked && place.pinLatLng && squarePx+1e-9>=tier.pinFromSquarePx?iconHeight*place.art.width/place.art.height:0;
      if(pinWidth){
        const anchor=project(place.pinLatLng);
        symbols.push({place,latLng:place.pinLatLng,anchor,width:pinWidth,height:iconHeight,
          minX:anchor.x-pinWidth/2,minY:anchor.y-iconHeight/2,maxX:anchor.x+pinWidth/2,maxY:anchor.y+iconHeight/2});
      }
      if(showNames.checked && place.nameLatLng && squarePx+1e-9>=tier.labelFromSquarePx)labels.push({place,latLng:place.nameLatLng,anchor:project(place.nameLatLng),
        haloOutset:place.lettering.halo.outsetPx,angle:place.angle,atPin:place.labelAtPin,pinWidth,pinHeight:pinWidth?iconHeight:0});
    }
    labels.sort(comparePlaces);
    measureNames(labels);
    const numberObstacles=mapMarkersInCrop(config).map(({number,at})=>{
      const diameter=mapNumberDiameter(number);
      return {anchor:project(coreToLatLng(worldToImage(config,[at.x,at.y]),imageHeight)),width:diameter,height:diameter};
    });
    const placed=layoutPlaceLabels(labels.map(item=>({...item,...sizes.get(item.place.id)})),[...symbols,...numberObstacles],bounds,style.placement);
    return {zoom,pins:showPins.checked,names:showNames.checked,symbols:new RBush().load(symbols),labels:new RBush().load(placed)};
  }

  function draw(){
    if(!places.size){clearMarkers();return;}
    if(zooming || !namePane || !canvas.clientWidth || !canvas.clientHeight)return;
    const zoom=map.getZoom();
    if(!layout || layout.zoom!==zoom || layout.pins!==showPins.checked || layout.names!==showNames.checked)layout=buildLayout(zoom);
    const {min,max}=map.getPixelBounds();
    const viewport={minX:min.x,minY:min.y,maxX:max.x,maxY:max.y};
    syncMarkers(pins,layout.symbols.search(viewport),'taelgar-place-pins',pinNode,({width,height})=>[width,height]);
    syncMarkers(names,layout.labels.search(viewport),'taelgar-place-names',nameNode,({left,top})=>[left,top]);
  }

  function schedule(){
    if(zooming || !namePane || !places.size || frame!==undefined)return;
    frame=win.requestAnimationFrame(()=>{frame=undefined;draw();});
  }
  function fontChanged(){sizes.clear();layout=null;schedule();}
  function update(next){
    const frameChanged=!config || JSON.stringify(config.registration)!==JSON.stringify(next.registration) || !samePoint(config.sourceOffset,next.sourceOffset) || !samePoint(config.bounds[1],next.bounds[1]) ||
      cropFields.some(field=>config.crop[field]!==next.crop[field] || config.worldCrop?.[field]!==next.worldCrop?.[field]);
    const previousMarkers=config?.numberedMarkers??[], nextMarkers=next.numberedMarkers??[];
    const obstaclesChanged=previousMarkers.length!==nextMarkers.length || previousMarkers.some(({number,at},index)=>{
      const next=nextMarkers[index];
      return number!==next.number || at.x!==next.at.x || at.y!==next.at.y;
    });
    const nextStyle=next.mapStyle??defaultMapStyle;
    const styleChanged=style!==nextStyle;
    style=nextStyle;config=next;
    if(styleChanged || frameChanged){
      sizes.clear();labelZoomProgress=undefined;updateLabelSize();
      if(styleChanged)clearMarkers();
    }
    const {bounds}=config;
    const toLatLng=point=>{
      if(!point)return;
      if(worldPointInMap(config,point))return coreToLatLng(worldToImage(config,point),bounds[1][0]);
    };
    const updated=new Map();
    let changed=styleChanged || frameChanged || obstaclesChanged;
    const entries=Array.isArray(config.places)?config.places:[];
    for(const entry of entries){
      if(!entry || typeof entry.id!=='string' || typeof entry.name!=='string' || !entry.name.trim() || updated.has(entry.id))continue;
      const {id,name,href,symbol}=entry,previous=places.get(id);
      const art=Object.hasOwn(symbols,symbol)?symbols[symbol]:null;
      const point=validPoint(entry.point),label=validPoint(entry.labelPoint),labelAtPin=entry.labelAtPin===true;
      const angle=Number.isFinite(entry.labelAngle)?entry.labelAngle:0;
      const importance=priority.has(entry.importance)?entry.importance:DEFAULT_MAP_IMPORTANCE;
      if(!styleChanged && !frameChanged && previous && previous.typeOf===entry.typeOf && previous.name===name && previous.href===href && previous.art===art &&
         previous.importance===importance && previous.angle===angle && previous.labelAtPin===labelAtPin && samePoint(previous.point,point) && samePoint(previous.label,label)){
        updated.set(id,previous);continue;
      }
      const link=pageHref(href);
      const place={id,name,href,link,art,symbol,importance,typeOf:entry.typeOf,lettering:labelAppearance(style,importance,entry.typeOf),labelAtPin,angle,point:point?.slice(),label:label?.slice(),
        pinLatLng:art?toLatLng(point):undefined,nameLatLng:toLatLng(label)};
      updated.set(id,place);changed=true;
      if(previous && (previous.name!==name || previous.typeOf!==entry.typeOf || previous.importance!==importance || (!openPlace && Boolean(previous.link)!==Boolean(link))))sizes.delete(id);
    }
    for(const id of places.keys())if(!updated.has(id)){sizes.delete(id);changed=true;}
    if(!changed)return false;
    places=updated;layout=null;
    if(places.size && !namePane){
      namePane=map.createPane('taelgar-place-names');namePane.style.zIndex='610';namePane.style.pointerEvents='none';
      pinPane=map.createPane('taelgar-place-pins');pinPane.style.zIndex='620';pinPane.style.pointerEvents='none';
    }
    if(canvas.clientWidth && canvas.clientHeight)draw();
    else clearMarkers();
    return true;
  }

  const startZoom=()=>{zooming=true;};
  const endZoom=()=>{zooming=false;updateLabelSize();schedule();};
  map.on('zoomstart',startZoom);map.on('zoomend',endZoom);map.on('move moveend resize',schedule);
  doc.fonts?.addEventListener('loadingdone',fontChanged);
  update(initial);
  updateLabelSize();
  const dispose=()=>{
    if(frame!==undefined)win.cancelAnimationFrame(frame);
    map.off('zoomstart',startZoom);map.off('zoomend',endZoom);map.off('move moveend resize',schedule);
    doc.fonts?.removeEventListener('loadingdone',fontChanged);
    clearMarkers();
    canvas.style.removeProperty('--map-name-zoom-progress');
    controls.remove();measure.remove();namePane?.remove();pinPane?.remove();
  };
  dispose.setPreviewLabel=id=>{
    if(previewLabel===id)return;
    const old=names.get(previewLabel),next=names.get(id);
    if(old)old.node.style.visibility='';
    if(next)next.node.style.visibility='hidden';
    previewLabel=id;
  };
  dispose.update=update;
  dispose.resize=schedule;
  return dispose;
}
