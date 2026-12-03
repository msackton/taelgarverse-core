import {routeDistance,formatDistance,isClosedRoute,routeArea,formatArea} from '../map-distance.mjs';
import {repairClosedRoute,shapeLabelPoint,routeLabelPoint,traceBoundaryPoint} from '../map-path.mjs';

export function addMeasurement(L,map,canvas,figure,options,imageBounds,{onActiveChange,onHistoryChange,strokeMode='trace'}) {
  const doc=canvas.ownerDocument,win=doc.defaultView;
  const summary=doc.createElement('span');
  summary.className='map-measure-summary map-tool-readout';
  summary.setAttribute('role','status');
  summary.setAttribute('aria-atomic','true');
  canvas.append(summary);
  const layers=L.layerGroup().addTo(map),preview=L.layerGroup().addTo(map);
  const color='#126c9a';
  const lineStyle={className:'map-measure-line',color,weight:3,smoothFactor:0,interactive:false};
  const pointStyle={className:'map-measure-point',radius:5,color:'#fff',weight:2,fillColor:color,fillOpacity:1,interactive:false};
  const extent={x:imageBounds.getWest(),y:imageBounds.getSouth(),
    width:imageBounds.getEast()-imageBounds.getWest(),height:imageBounds.getNorth()-imageBounds.getSouth()};
  const past=[],future=[];
  let routes=[],active=false,stroke=null,pointer=null,lastScreen=null,panState;
  let frame,disposed=false,strokeLine,strokeEnd,strokeLength=0,baseLength=0,readings='';
  const straight=()=>strokeMode==='line';
  const prompt=()=>straight()?'Drag between two endpoints.':'Drag to trace. Return near the start to close.';
  const total=distance=>'Total: '+formatDistance(distance,options.unit)+readings;

  function cancelFrame(){
    if(frame!==undefined){win.cancelAnimationFrame(frame);frame=undefined;}
  }

  function clearPreview(){
    cancelFrame();
    preview.clearLayers();
    strokeLine=strokeEnd=null;
  }

  function drawStroke(){
    if(!stroke || disposed)return;
    if(!strokeLine){
      strokeLine=L.polyline(stroke,lineStyle).addTo(preview);
      L.circleMarker(stroke[0],pointStyle).addTo(preview);
      strokeEnd=L.circleMarker(stroke.at(-1),pointStyle).addTo(preview);
    }else{
      strokeLine.setLatLngs(stroke);
      strokeEnd.setLatLng(stroke.at(-1));
    }
    summary.textContent=baseLength+strokeLength>0?total(baseLength+strokeLength):prompt();
  }

  function scheduleStroke(){
    if(!win?.requestAnimationFrame){drawStroke();return;}
    if(frame===undefined)frame=win.requestAnimationFrame(()=>{frame=undefined;drawStroke();});
  }

  function draw(){
    if(disposed)return;
    clearPreview();
    layers.clearLayers();
    baseLength=0;
    readings=routes.map((route,index)=>{
      const number=index+1, closed=isClosedRoute(route);
      const distance=routeDistance(route,options),area=closed?routeArea(route,options):null;
      const title=(closed?'Shape ':'Line ')+number;
      baseLength+=distance;
      if(area!==null)L.polygon(route,{className:'map-measure-area',stroke:false,fillColor:color,fillOpacity:.15,smoothFactor:0,interactive:false}).addTo(layers);
      if(!closed || area!==null){
        const className=closed?'map-shape-label map-shape-label-measure':'map-shape-label map-line-label map-line-label-measure';
        const icon=L.divIcon({className,html:String(number),iconSize:[24,24],iconAnchor:[12,12]});
        const at=closed?shapeLabelPoint(route):routeLabelPoint(route,options);
        L.marker(at,{icon,interactive:false,keyboard:false,title}).addTo(layers);
      }
      L.polyline(route,lineStyle).addTo(layers);
      for(const point of [route[0],route.at(-1)])L.circleMarker(point,pointStyle).addTo(layers);
      const areaText=area===null?'unavailable (outline must not cross or retrace itself)':formatArea(area,options.unit);
      return ' · '+title+': '+(closed?'Perimeter: ':'')+formatDistance(distance,options.unit)+(closed?' · Area: '+areaText:'');
    }).join('');
    summary.textContent=routes.length?total(baseLength):active?prompt():'';
    onHistoryChange?.();
  }

  function remember(next){
    past.push(routes);
    if(past.length>50)past.shift();
    future.length=0;
    routes=next;
  }

  function restore(from,to){
    if(stroke){finishStroke(false);draw();return;}
    if(!from.length)return;
    to.push(routes);
    routes=from.pop();
    draw();
  }

  function setActive(value){
    finishStroke(false);
    active=value;
    canvas.classList.toggle('map-measuring',active);
    canvas.classList.toggle('map-tracing',active);
    if(active){
      panState=['dragging','touchZoom','boxZoom','doubleClickZoom'].map(key=>[key,Boolean(map[key]?.enabled())]);
      for(const [key] of panState)map[key]?.disable();
      canvas.focus({preventScroll:true});
    }else if(panState){
      for(const [key,enabled] of panState)if(enabled)map[key]?.enable();
      panState=null;
    }
    if(!disposed){draw();onActiveChange?.(active);}
  }

  function nearStart(point,route){
    const start=route[0];
    if(point.lat===start.lat && point.lng===start.lng)return true;
    if(!map.latLngToContainerPoint)return false;
    const a=map.latLngToContainerPoint(point),b=map.latLngToContainerPoint(start);
    return Math.hypot(a.x-b.x,a.y-b.y)<=10 && route.some(sample=>{
      const p=map.latLngToContainerPoint(sample);
      return Math.hypot(p.x-b.x,p.y-b.y)>20;
    });
  }

  function startStroke(event){
    if(!active || stroke || event.isPrimary===false || event.button!==0 || event.target.closest?.('.leaflet-control'))return;
    const point=map.mouseEventToLatLng(event);
    if(!imageBounds.contains(point))return;
    event.preventDefault();
    pointer=event.pointerId;
    lastScreen=[event.clientX,event.clientY];
    strokeLength=0;
    stroke=[{lat:point.lat,lng:point.lng}];
    canvas.setPointerCapture?.(pointer);
    drawStroke();
    onHistoryChange?.();
  }

  function sample(event,force=false){
    if(!stroke || event.pointerId!==pointer)return;
    const point=map.mouseEventToLatLng(event);
    if(!imageBounds.contains(point)){
      const last=straight()?stroke[0]:stroke.at(-1);
      const edge=traceBoundaryPoint({x:last.lng,y:last.lat},{x:point.lng,y:point.lat},extent);
      if(straight())stroke=[stroke[0]];
      if(last.lng!==edge.x||last.lat!==edge.y)stroke.push({lat:edge.y,lng:edge.x});
      finishStroke(true,false);
      return;
    }
    // Ignore subpixel pointer jitter without smoothing away real bends.
    if(!force && Math.hypot(event.clientX-lastScreen[0],event.clientY-lastScreen[1])<1)return;
    const last=stroke.at(-1);
    if(straight()){
      const first=stroke[0];
      stroke=first.lat===point.lat&&first.lng===point.lng?[first]:[first,{lat:point.lat,lng:point.lng}];
      strokeLength=routeDistance(stroke,options);
    }else if(last.lat!==point.lat || last.lng!==point.lng){
      strokeLength+=routeDistance([last,point],options);
      stroke.push({lat:point.lat,lng:point.lng});
    }
    lastScreen=[event.clientX,event.clientY];
  }

  function moveStroke(event){
    if(!stroke || event.pointerId!==pointer)return;
    event.preventDefault();
    const samples=event.getCoalescedEvents?.();
    for(const item of samples?.length?samples:[event])sample(item);
    if(stroke)scheduleStroke();else draw();
  }

  function finishStroke(commit,allowClose=true){
    clearPreview();
    if(!stroke)return;
    if(commit && stroke.length>1){
      if(allowClose && stroke.length>=3 && nearStart(stroke.at(-1),stroke)){
        const ring=isClosedRoute(stroke)?stroke:[...stroke,stroke[0]];
        const project=map.latLngToContainerPoint?point=>map.latLngToContainerPoint(point):null;
        const closed=repairClosedRoute(ring,project,{forgiving:true});
        // A straight trace remains a distance. Closing it would double it.
        if(routeArea(closed,options)!==null)stroke=closed;
      }
      remember([...routes,stroke]);
    }
    const oldPointer=pointer;
    stroke=null;pointer=null;lastScreen=null;
    if(canvas.hasPointerCapture?.(oldPointer))canvas.releasePointerCapture(oldPointer);
  }

  function endStroke(event){
    if(!stroke || event.pointerId!==pointer)return;
    sample(event,true);
    finishStroke(true);
    draw();
  }

  function cancelStroke(event){
    if(event.pointerId===pointer){finishStroke(false);draw();}
  }

  const viewChange=()=>{if(stroke){finishStroke(false);draw();}};
  const undo=()=>restore(past,future),redo=()=>restore(future,past);
  const keydown=event=>{
    if(!active)return;
    if(event.key==='Escape'){event.preventDefault();setActive(false);return;}
    if(event.target!==canvas)return;
    if(['Enter',' '].includes(event.key)){event.preventDefault();return;}
    if(event.key==='Backspace'){event.preventDefault();undo();return;}
    const key=event.key.toLowerCase();
    if((event.ctrlKey||event.metaKey)&&['z','y'].includes(key)){event.preventDefault();if(key==='y'||event.shiftKey)redo();else undo();}
  };

  map.on('movestart zoomstart',viewChange);
  figure.addEventListener('keydown',keydown);
  const pointerEvents={pointerdown:startStroke,pointermove:moveStroke,pointerup:endStroke,pointercancel:cancelStroke,lostpointercapture:cancelStroke};
  for(const [name,handler] of Object.entries(pointerEvents))canvas.addEventListener(name,handler);
  const dispose=()=>{
    disposed=true;
    if(active)setActive(false);
    map.off('movestart zoomstart',viewChange);
    figure.removeEventListener('keydown',keydown);
    for(const [name,handler] of Object.entries(pointerEvents))canvas.removeEventListener(name,handler);
    layers.remove();preview.remove();summary.remove();
  };
  dispose.summary=summary;
  dispose.activate=()=>{if(options && !active && !canvas.classList.contains('map-editing'))setActive(true);};
  dispose.stop=()=>{if(active)setActive(false);};
  dispose.clear=()=>{
    finishStroke(false);
    if(routes.length)remember([]);
    draw();
    canvas.focus({preventScroll:true});
  };
  dispose.setStrokeMode=value=>{if(!['line','trace'].includes(value))return;finishStroke(false);strokeMode=value;draw();};
  dispose.undo=undo;dispose.redo=redo;
  dispose.canUndo=()=>Boolean(stroke||past.length);dispose.canRedo=()=>Boolean(future.length);
  return dispose;
}
