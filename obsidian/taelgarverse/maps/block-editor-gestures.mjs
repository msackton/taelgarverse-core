import {imageToWorld,worldToImage,rectCorners} from '../../../src/map-registration.mjs';
import {coreToLatLng,inCrop,latLngToCore} from '../../../src/map-core.mjs';
import {MAX_FOCUS_POINTS,validateMapFocus} from '../../../src/map-presentation.mjs';
import {clampToExtent,cropHandles,cropHit,deleteFocusPoint,dragCrop,finishFocusStroke,
  nearestFocusEdge,nearestFocusPoint,prepareFocusPull,previewFocusStroke,pullFocusOutline} from './block-editor-geometry.mjs';

const defaultFocus={featherPx:80,outsideFade:70};
const cursorForEdge={nw:'nwse-resize',se:'nwse-resize',ne:'nesw-resize',sw:'nesw-resize',
  n:'ns-resize',s:'ns-resize',e:'ew-resize',w:'ew-resize',move:'move'};
const diff=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const close=([x,y],[a,b],radius)=>Math.hypot(x-a,y-b)<=radius;
const cropKeys=['x','y','width','height'];

export function mountBlockGestures({L,map,canvas,config,extent,state,onCrop,onFocus,onMove,onPlace,onSelect,onNotice,onGesture,onLive}){
  const win=canvas.ownerDocument.defaultView;
  const pane='mapBlockEditorGuides';
  map.createPane(pane).style.zIndex='690';
  const renderer=L.svg({pane});
  const guideStyle={renderer,interactive:false,weight:2,fill:false,smoothFactor:0};
  const registered=!!config?.registration;
  const frameConfig=config??{sourceOffset:[extent.x,extent.y]};
  const imageHeight=config?.bounds[1][0]??extent.height;
  const cropLine=registered?L.polyline([],{...guideStyle,className:'map-block-crop-frame'}):L.rectangle([[0,0],[0,0]],{...guideStyle,className:'map-block-crop-frame'});
  const handles=Array.from({length:8},()=>L.circleMarker([0,0],{...guideStyle,radius:4,fill:true,className:'map-block-crop-handle'}));
  const focusLine=L.polyline([],{...guideStyle,className:'map-block-focus-line'});
  const focusPoints=L.polyline([],{...guideStyle,weight:8,lineCap:'round',className:'map-block-focus-points'});
  const group=L.layerGroup().addTo(map);
  let active,frame,exceeded,pointOutline,suppressClick=false,wasDragging=false;

  const native=event=>{
    const {lat,lng}=map.containerPointToLatLng(map.mouseEventToContainerPoint(event));
    return imageToWorld(frameConfig,latLngToCore([lat,lng],imageHeight));
  };
  const latLng=p=>coreToLatLng(worldToImage(frameConfig,p),imageHeight);
  const units=()=>(config?.registration?.scale??1)*2**-map.getZoom();
  const screen=({clientX,clientY})=>[clientX,clientY];
  const isControl=event=>event.target.closest?.('.leaflet-control,.map-grid-readout');
  const renderLayer=(layer,enabled)=>{
    if(enabled && !group.hasLayer(layer))group.addLayer(layer);
    if(!enabled && group.hasLayer(layer))group.removeLayer(layer);
  };
  const bounds=rect=>registered?rectCorners(rect).map(latLng):[latLng([rect.x,rect.y]),latLng([rect.x+rect.width,rect.y+rect.height])];

  function redraw(){
    const {mode,crop,focus,drawCrop,drawFocus,deletingFocusPoint,placing}=state();
    const shownCrop=active?.crop??crop;
    const outline=active?.outline??focus?.outline??[];
    const closed=active?.kind!=='lasso';
    const frameVisible=mode==='crop' && shownCrop;
    const focusVisible=mode==='focus' && outline.length;
    if(frameVisible){
      const corners=bounds(shownCrop);
      if(registered)cropLine.setLatLngs([...corners,corners[0]]);else cropLine.setBounds(corners);
      cropHandles(shownCrop).forEach(([,point],i)=>handles[i].setLatLng(latLng(point)));
    }
    renderLayer(cropLine,frameVisible);
    for(const layer of handles)renderLayer(layer,frameVisible && !drawCrop);
    if(focusVisible){
      const points=outline.map(latLng);
      if(closed)points.push(points[0]);
      focusLine.setLatLngs(points);
    }
    renderLayer(focusLine,focusVisible);
    const pointsVisible=focusVisible && deletingFocusPoint;
    if(pointsVisible && outline!==pointOutline){
      // Round-capped, zero-length segments show each anchor in a single SVG path.
      focusPoints.setLatLngs(outline.map(anchor=>{
        const point=latLng(anchor);
        return [point,point];
      }));
      pointOutline=outline;
    }
    renderLayer(focusPoints,pointsVisible);
    canvas.classList.toggle('map-block-pointer-tool',drawCrop || drawFocus || placing || !!active);
  }

  function markerAt(markers,point){
    let nearest=null,shortest=Infinity;
    for(const row of markers){
      const distance=Math.hypot(row.at.x-point[0],row.at.y-point[1]);
      const radius=Math.max(14,String(row.number).length*4+5);
      if(distance<=radius*units() && distance<shortest){nearest=row;shortest=distance;}
    }
    return nearest;
  }

  function target(point,model){
    const {mode,crop,focus,drawCrop,drawFocus,deletingFocusPoint,placing,markers,panCrop}=model;
    if(mode==='crop' && !panCrop)return drawCrop?'draw':cropHit(crop,point,10*units());
    if(mode==='focus'){
      if(drawFocus)return 'lasso';
      if(!focus)return;
      return deletingFocusPoint?nearestFocusPoint(focus.outline,point,12*units())
        :nearestFocusEdge(focus.outline,point,11*units());
    }
    if(mode==='numbers')return placing?'place':markerAt(markers,point);
  }

  function down(event){
    const model=state();
    if(model.busy || active || event.button!==0 || event.isPrimary===false || isControl(event) ||
      canvas.classList.contains('map-measuring'))return;
    const point=native(event);
    const hit=target(point,model);
    if(!hit || (['draw','lasso','place'].includes(hit) && !inCrop(point,extent)))return;
    const scale=units(),focus=model.focus;
    active={pointerId:event.pointerId,start:point,screen:screen(event),scale};
    if(model.mode==='crop'){
      active.kind='crop';active.edge=hit;active.baseCrop=model.crop;
    }else if(hit==='lasso'){
      active.kind='lasso';active.outline=[clampToExtent(point,extent)];active.sample=active.screen;
      active.style=focus??defaultFocus;
    }else if(model.deletingFocusPoint){
      active.kind='deleteFocusPoint';active.style=focus;active.index=hit.index;
    }else if(model.mode==='focus'){
      active.kind='pull';active.style=focus;active.pull=prepareFocusPull(focus.outline,hit,96*scale);
    }else if(hit==='place'){
      active.kind='place';
    }else{
      active.kind='marker';active.marker=hit;
    }
    event.preventDefault();event.stopPropagation();
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture?.(event.pointerId);
    wasDragging=Boolean(map.dragging?.enabled());
    map.dragging?.disable();
    onGesture(true);redraw();
  }

  function sample(event,final=false){
    const point=native(event),pixel=screen(event);
    if(!active.moved && close(pixel,active.screen,active.kind==='deleteFocusPoint'?6:2))return;
    active.moved=true;
    if(active.kind==='crop'){
      active.crop=dragCrop(active.edge,active.baseCrop,active.start,point,extent);
    }else if(active.kind==='lasso'){
      if(!final && close(pixel,active.sample,3))return;
      active.sample=pixel;
      if(active.outline.length>MAX_FOCUS_POINTS){
        exceeded=true;
        return;
      }
      active.outline.push(clampToExtent(point,extent));
    }else if(active.kind==='pull'){
      active.delta=diff(point,active.start);
    }else if(active.kind==='marker'){
      const from=[active.marker.at.x,active.marker.at.y];
      const [dx,dy]=diff(point,active.start);
      active.markerPoint=clampToExtent([from[0]+dx,from[1]+dy],extent);
    }
  }

  function live(){
    frame=undefined;
    if(active?.kind==='pull' && active.delta){
      active.outline=pullFocusOutline(active.pull,active.delta);
      onLive({focus:{...active.style,outline:active.outline}});
    }
    if(active?.kind==='lasso')onLive({focus:previewFocusStroke(active.outline,active.style,1.5*active.scale)});
    if(active?.markerPoint)onLive({marker:active.marker.number,point:active.markerPoint});
    redraw();
  }

  function move(event){
    if(!active){
      if(event.pointerType==='touch' || isControl(event))return;
      const model=state(),hit=target(native(event),model);
      canvas.style.cursor=typeof hit==='string'?(cursorForEdge[hit]??'crosshair')
        :hit?(model.deletingFocusPoint?'pointer':'grab'):'';
      return;
    }
    if(event.pointerId!==active.pointerId)return;
    event.preventDefault();
    sample(event);
    if(active.kind!=='deleteFocusPoint')frame??=win.requestAnimationFrame(live);
  }

  function end(){
    const last=active;
    if(!last)return;
    active=undefined;
    if(frame!==undefined){win.cancelAnimationFrame(frame);frame=undefined;}
    if(canvas.hasPointerCapture?.(last.pointerId))canvas.releasePointerCapture(last.pointerId);
    if(wasDragging)map.dragging?.enable();
    onGesture(false);
    return last;
  }

  function up(event){
    if(!active || event.pointerId!==active.pointerId)return;
    event.preventDefault();event.stopPropagation();
    sample(event,true);
    const finished=end();
    suppressClick=true;
    const {kind,moved,outline,crop,marker,markerPoint,style,scale,baseCrop,delta,pull,index}=finished;
    try{
      if(kind==='crop' && moved){
        if(!crop?.width || !crop?.height)throw new Error('Draw a crop with both width and height.');
        if(!cropKeys.every(key=>crop[key]===baseCrop[key]))onCrop(crop);
      }
      if(kind==='lasso'){
        if(exceeded)throw new Error('This lasso has too many points. Redraw a shorter outline or zoom out.');
        onFocus(finishFocusStroke(outline,style,1.5*scale));
      }
      if(kind==='pull' && moved)onFocus(validateMapFocus({...style,outline:pullFocusOutline(pull,delta)}));
      if(kind==='deleteFocusPoint' && !moved)onFocus(deleteFocusPoint(style,index));
      if(kind==='place' && !moved && inCrop(native(event),extent))onPlace(native(event));
      if(kind==='marker'){
        if(moved && markerPoint)onMove(marker.number,markerPoint);
        else onSelect(marker.number);
      }
    }catch(error){onNotice(error.message);}
    finally{exceeded=false;onLive({});redraw();}
  }

  function cancel(event){
    if(!active || event?.pointerId!==undefined && event.pointerId!==active.pointerId)return false;
    end();exceeded=false;
    onLive({});redraw();
    return true;
  }
  function click(event){
    if(!suppressClick)return;
    suppressClick=false;
    if(isControl(event))return;
    event.preventDefault();event.stopImmediatePropagation();
  }
  function resetClick(){suppressClick=false;}
  function leave(){if(!active)canvas.style.cursor='';}

  const events={pointerdown:down,pointermove:move,pointerup:up,pointercancel:cancel,
    lostpointercapture:cancel,pointerleave:leave};
  for(const [name,handler] of Object.entries(events))canvas.addEventListener(name,handler,true);
  canvas.addEventListener('pointerdown',resetClick,true);
  canvas.addEventListener('click',click,true);
  return {
    redraw,cancel,
    fitCrop(){
      const crop=state().crop;
      if(crop)map.fitBounds(bounds(crop),{padding:[24,24],animate:false});
    },
    dispose(){
      cancel();
      for(const [name,handler] of Object.entries(events))canvas.removeEventListener(name,handler,true);
      canvas.removeEventListener('pointerdown',resetClick,true);
      canvas.removeEventListener('click',click,true);
      group.remove();
      renderer.remove();
    }
  };
}
