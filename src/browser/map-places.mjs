import {coreToLatLng,inPixelCrop} from '../map-core.mjs';
import {DEFAULT_MAP_IMPORTANCE,FEATURE_DETAIL_MIN_PIXELS,MAP_IMPORTANCE,importanceVisible,mapImportance} from '../map-importance.mjs';
import symbols from '../map-symbols.json' with {type:'json'};
import {layoutPlaceLabels} from './map-place-layout.mjs';

const priority=new Map(MAP_IMPORTANCE.map(({value},index)=>[value,index]));
const iconScale=FEATURE_DETAIL_MIN_PIXELS/mapImportance(DEFAULT_MAP_IMPORTANCE).referencePixels;
const comparePlaces=(a,b)=>priority.get(a.importance)-priority.get(b.importance) || (a.id<b.id?-1:a.id>b.id?1:0);
const pointIn=(point,bounds)=>point.x>=bounds.minX && point.y>=bounds.minY && point.x<=bounds.maxX && point.y<=bounds.maxY;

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
  let config,places=[],namePane,pinPane,frame;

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
      if(!existing){
        const node=create(item.place);
        existing={node,layer:marker(item,pane,node)};rendered.set(id,existing);
      }
      position(existing.node,item);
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
    if(!places.length || !canvas.clientWidth || !canvas.clientHeight)return;
    const {x,y,width,height}=config.crop,imageHeight=config.bounds[1][0];
    const topLeft=map.latLngToContainerPoint(coreToLatLng([x,y],imageHeight));
    const bottomRight=map.latLngToContainerPoint(coreToLatLng([x+width,y+height],imageHeight));
    const bounds={minX:Math.max(0,topLeft.x),minY:Math.max(0,topLeft.y),
      maxX:Math.min(canvas.clientWidth,bottomRight.x),maxY:Math.min(canvas.clientHeight,bottomRight.y)};
    const scale=map.getZoomScale(map.getZoom(),0);
    // Keep symbols small in the overview and at a steady reading size once zoomed in.
    const iconHeight=Math.max(6,Math.min(18,18*Math.sqrt(scale/iconScale)));
    const visiblePins=[],visibleNames=[];
    for(const place of places){
      if(!importanceVisible(place.importance,scale))continue;
      const pinWidth=place.art?iconHeight*place.art.width/place.art.height:0;
      if(showPins.checked && place.pin){
        const anchor=map.latLngToContainerPoint(place.pin);
        if(pointIn(anchor,bounds))visiblePins.push({place,anchor,latLng:place.pin,width:pinWidth,height:iconHeight});
      }
      if(showNames.checked && place.label){
        const anchor=map.latLngToContainerPoint(place.label);
        if(pointIn(anchor,bounds))visibleNames.push({place,anchor,latLng:place.label,atPin:place.labelAtPin===true,
          pinWidth:showPins.checked?pinWidth:0,pinHeight:showPins.checked && pinWidth?iconHeight:0});
      }
    }
    measureNames(visibleNames);
    const placed=layoutPlaceLabels(visibleNames.map(item=>({...item,...sizes.get(item.place.id)})),visiblePins,bounds);
    syncMarkers(pins,visiblePins,'taelgar-place-pins',pinNode,(node,{width,height})=>{
      node.style.setProperty('--map-pin-width',`${width}px`);node.style.setProperty('--map-pin-height',`${height}px`);
    });
    syncMarkers(names,placed,'taelgar-place-names',nameNode,(node,{left,top})=>{
      node.style.left=`${left}px`;node.style.top=`${top}px`;
    });
  }

  function schedule(){
    if(!places.length || frame!==undefined)return;
    frame=win.requestAnimationFrame(()=>{frame=undefined;draw();});
  }
  function fontChanged(){sizes.clear();schedule();}
  function update(next){
    config=next;
    for(const rendered of [pins,names]){
      for(const {layer} of rendered.values())layer.remove();
      rendered.clear();
    }
    sizes.clear();
    const {crop,bounds,sourceOffset}=config;
    const project=point=>{
      if(!Array.isArray(point) || point.length!==2 || !point.every(Number.isFinite))return null;
      const local=point.map((value,index)=>value-sourceOffset[index]);
      return inPixelCrop(local,crop)?coreToLatLng(local,bounds[1][0]):null;
    };
    const entries=Array.isArray(config.places)?config.places:[];
    places=entries.flatMap(place=>{
      if(!place || typeof place.id!=='string' || typeof place.name!=='string' || !place.name.trim())return [];
      const art=Object.hasOwn(symbols,place.symbol)?symbols[place.symbol]:null;
      const pin=art?project(place.point):null,label=project(place.labelPoint);
      if(!pin && !label)return [];
      return [{...place,pin,label,art,importance:priority.has(place.importance)?place.importance:DEFAULT_MAP_IMPORTANCE}];
    }).sort(comparePlaces);
    if(places.length && !namePane){
      namePane=map.createPane('taelgar-place-names');namePane.style.zIndex='610';namePane.style.pointerEvents='none';
      pinPane=map.createPane('taelgar-place-pins');pinPane.style.zIndex='620';pinPane.style.pointerEvents='none';
    }
    draw();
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
    for(const rendered of [pins,names])for(const {layer} of rendered.values())layer.remove();
    controls.remove();measure.remove();namePane?.remove();pinPane?.remove();
  };
  dispose.update=update;
  return dispose;
}
