import RBush from 'rbush';
import {coreToLatLng,inPixelCrop} from '../map-core.mjs';
import {DEFAULT_MAP_IMPORTANCE,FEATURE_DETAIL_MIN_PIXELS,MAP_IMPORTANCE,importanceVisible,mapImportance} from '../map-importance.mjs';
import symbols from '../map-symbols.json' with {type:'json'};
import {layoutPlaceLabels} from './map-place-layout.mjs';

const priority=new Map(MAP_IMPORTANCE.map(({value},index)=>[value,index]));
const iconScale=FEATURE_DETAIL_MIN_PIXELS/mapImportance(DEFAULT_MAP_IMPORTANCE).referencePixels;
const comparePlaces=({place:a},{place:b})=>priority.get(a.importance)-priority.get(b.importance) || (a.id<b.id?-1:a.id>b.id?1:0);
const pointIn=(point,bounds)=>point.x>=bounds.minX && point.y>=bounds.minY && point.x<=bounds.maxX && point.y<=bounds.maxY;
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
  const pins=new Map(),names=new Map(),sizes=new Map(),anchors=new RBush();
  const measure=doc.createElement('div');measure.className='map-place-measure';measure.setAttribute('aria-hidden','true');
  canvas.append(measure);
  let config,places=new Map(),namePane,pinPane,frame;

  function clearMarkers(){
    for(const rendered of [pins,names]){
      for(const {layer} of rendered.values())layer.remove();
      rendered.clear();
    }
  }

  function featureNode(place,className){
    const href=pageHref(place.href);
    const node=doc.createElement(openPlace?'button':href?'a':'span');
    node.className=className;node.dataset.placeId=place.id;
    if(openPlace)node.type='button';else if(href)node.href=href;
    if(openPlace || href){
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
      if(!existing || previous.name!==place.name || previous.href!==place.href || previous.importance!==place.importance ||
         (pane==='taelgar-place-pins' && previous.art!==place.art)){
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

  function nameNode(place){
    const node=featureNode(place,'map-place-name');
    node.dataset.importance=place.importance;node.textContent=place.name;
    return node;
  }

  function measureNames(items){
    const missing=new Map();
    for(const {place} of items){
      if(sizes.has(place.id))continue;
      const sample=doc.createElement('span');sample.className='map-place-name';
      sample.dataset.importance=place.importance;sample.textContent=place.name;
      missing.set(place.id,sample);measure.append(sample);
    }
    for(const [id,sample] of missing){
      const {width,height}=sample.getBoundingClientRect();sizes.set(id,{width,height});
    }
    if(missing.size)measure.replaceChildren();
  }

  function draw(){
    if(!namePane || !canvas.clientWidth || !canvas.clientHeight)return;
    if(!places.size){clearMarkers();return;}
    const {x,y,width,height}=config.crop,imageHeight=config.bounds[1][0];
    const topLeft=map.latLngToContainerPoint(coreToLatLng([x,y],imageHeight));
    const bottomRight=map.latLngToContainerPoint(coreToLatLng([x+width,y+height],imageHeight));
    const bounds={minX:Math.max(0,topLeft.x),minY:Math.max(0,topLeft.y),
      maxX:Math.min(canvas.clientWidth,bottomRight.x),maxY:Math.min(canvas.clientHeight,bottomRight.y)};
    const scale=map.getZoomScale(map.getZoom(),0);
    // Keep symbols small in the overview and at a steady reading size once zoomed in.
    const iconHeight=Math.max(6,Math.min(18,18*Math.sqrt(scale/iconScale)));
    const tiers=new Set(MAP_IMPORTANCE.filter(({value})=>importanceVisible(value,scale)).map(({value})=>value));
    const visiblePins=[],visibleNames=[];
    // Leaflet rounds projected anchors to whole pixels. Query one extra pixel
    // in the source frame, then test the exact projected point against the crop.
    const top=map.containerPointToLatLng([bounds.minX-1,bounds.minY-1]);
    const bottom=map.containerPointToLatLng([bounds.maxX+1,bounds.maxY+1]);
    const candidates=showPins.checked || showNames.checked?
      anchors.search({minX:top.lng,minY:bottom.lat,maxX:bottom.lng,maxY:top.lat}):[];
    for(const {place,kind,latLng} of candidates){
      if(!tiers.has(place.importance) || !(kind==='pin'?showPins.checked:showNames.checked))continue;
      const anchor=map.latLngToContainerPoint(latLng);
      if(!pointIn(anchor,bounds))continue;
      const pinWidth=place.art?iconHeight*place.art.width/place.art.height:0;
      if(kind==='pin')visiblePins.push({place,anchor,latLng,width:pinWidth,height:iconHeight});
      else visibleNames.push({place,anchor,latLng,atPin:place.labelAtPin,
        pinWidth:showPins.checked?pinWidth:0,pinHeight:showPins.checked && pinWidth?iconHeight:0});
    }
    visiblePins.sort(comparePlaces);visibleNames.sort(comparePlaces);
    measureNames(visibleNames);
    const placed=layoutPlaceLabels(visibleNames.map(item=>({...item,...sizes.get(item.place.id)})),visiblePins,bounds);
    syncMarkers(pins,visiblePins,'taelgar-place-pins',pinNode,({width,height})=>[width,height]);
    syncMarkers(names,placed,'taelgar-place-names',nameNode,({left,top})=>[left,top]);
  }

  function schedule(){
    if(!namePane || !places.size || frame!==undefined)return;
    frame=win.requestAnimationFrame(()=>{frame=undefined;draw();});
  }
  function fontChanged(){sizes.clear();schedule();}
  function update(next){
    const frameChanged=!config || !samePoint(config.sourceOffset,next.sourceOffset) || !samePoint(config.bounds[1],next.bounds[1]) ||
      cropFields.some(field=>config.crop[field]!==next.crop[field]);
    config=next;
    const {crop,bounds,sourceOffset}=config;
    const anchor=(place,point,kind)=>{
      if(!point)return;
      const local=[point[0]-sourceOffset[0],point[1]-sourceOffset[1]];
      if(!inPixelCrop(local,crop))return;
      const latLng=coreToLatLng(local,bounds[1][0]),[lat,lng]=latLng;
      const entry={minX:lng,minY:lat,maxX:lng,maxY:lat,place,kind,latLng};
      place.anchors.push(entry);added.push(entry);
    };
    const added=[],removed=[],updated=new Map();
    let changed=frameChanged;
    const entries=Array.isArray(config.places)?config.places:[];
    for(const entry of entries){
      if(!entry || typeof entry.id!=='string' || typeof entry.name!=='string' || !entry.name.trim() || updated.has(entry.id))continue;
      const {id,name,href,symbol}=entry,previous=places.get(id);
      const art=Object.hasOwn(symbols,symbol)?symbols[symbol]:null;
      const point=validPoint(entry.point),label=validPoint(entry.labelPoint),labelAtPin=entry.labelAtPin===true;
      const importance=priority.has(entry.importance)?entry.importance:DEFAULT_MAP_IMPORTANCE;
      if(!frameChanged && previous && previous.name===name && previous.href===href && previous.art===art &&
         previous.importance===importance && previous.labelAtPin===labelAtPin && samePoint(previous.point,point) && samePoint(previous.label,label)){
        updated.set(id,previous);continue;
      }
      const place={id,name,href,art,importance,labelAtPin,point:point?.slice(),label:label?.slice(),anchors:[]};
      updated.set(id,place);changed=true;
      if(previous){
        removed.push(...previous.anchors);
        if(previous.name!==name || previous.importance!==importance)sizes.delete(id);
      }
      if(art)anchor(place,point,'pin');
      anchor(place,label,'label');
    }
    for(const [id,place] of places)if(!updated.has(id)){
      removed.push(...place.anchors);sizes.delete(id);changed=true;
    }
    if(!changed)return false;
    places=updated;
    if(frameChanged)anchors.clear();else for(const entry of removed)anchors.remove(entry);
    anchors.load(added);
    if(added.length && !namePane){
      namePane=map.createPane('taelgar-place-names');namePane.style.zIndex='610';namePane.style.pointerEvents='none';
      pinPane=map.createPane('taelgar-place-pins');pinPane.style.zIndex='620';pinPane.style.pointerEvents='none';
    }
    if(frameChanged || removed.length || added.length){
      if(canvas.clientWidth && canvas.clientHeight)draw();
      else{clearMarkers();schedule();}
    }
    return true;
  }

  // Leaflet carries the positioned markers through pan and animated zoom.
  // Recalculate candidates once the new viewport has settled.
  map.on('moveend zoomend resize',schedule);
  doc.fonts?.addEventListener('loadingdone',fontChanged);
  update(initial);
  const dispose=()=>{
    if(frame!==undefined)win.cancelAnimationFrame(frame);
    map.off('moveend zoomend resize',schedule);
    doc.fonts?.removeEventListener('loadingdone',fontChanged);
    clearMarkers();
    controls.remove();measure.remove();namePane?.remove();pinPane?.remove();
  };
  dispose.update=update;
  dispose.resize=schedule;
  return dispose;
}
