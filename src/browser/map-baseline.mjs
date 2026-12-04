import {coreToLatLng,latLngToCore,inPixelCrop,mapSourceOffset,formatMapLatitude,latitudeLines} from '../map-core.mjs';
import {imageToWorld,worldToImage,rectCorners,pointBounds,clipSegment} from '../map-registration.mjs';
import {SQUARE_GRID,pointToSquare,squareGridLines,snapMapPoint,formatMapPoint} from '../map-square-grid.mjs';

export const SQUARE_DETAIL_MIN_PIXELS=18;
export function gridDetail(scale,view){
  if(SQUARE_GRID.finePixels*scale>=SQUARE_DETAIL_MIN_PIXELS-1e-9)return 'fine';
  if(SQUARE_GRID.cellPixels*scale>=SQUARE_DETAIL_MIN_PIXELS-1e-9)return 'grid';
  return view==='atlas'?'atlas':'hidden';
}

const units={atlas:'atlas box',grid:'24-mile square',fine:'6-mile square'};
let nextGridPane=0;

function cellOutline({x,y,width,height},crop){
  const left=Math.max(x,crop.x),top=Math.max(y,crop.y);
  const right=Math.min(x+width,crop.x+crop.width),bottom=Math.min(y+height,crop.y+crop.height);
  if(right<=left || bottom<=top)return [];
  // Keep only original square edges. A crop cutting through a cell does not
  // create a new edge where the cell met the crop.
  const lines=[];
  if(left===x)lines.push([[left,top],[left,bottom]]);
  if(right===x+width)lines.push([[right,top],[right,bottom]]);
  if(top===y)lines.push([[left,top],[right,top]]);
  if(bottom===y+height)lines.push([[left,bottom],[right,bottom]]);
  return lines;
}

export function addMapBaseline(L,map,canvas,figure,config,{latitude=false}={}){
  const height=config.bounds[1][0],crop=config.crop,grid=config.grid??{},doc=canvas.ownerDocument;
  const nativeOrigin=SQUARE_GRID.origin;
  const frameConfig={...config,sourceOffset:mapSourceOffset(config)};
  const nativeRect=rect=>pointBounds(rectCorners(rect).map(p=>imageToWorld(frameConfig,p)));
  const worldExtent=config.worldCrop??nativeRect(crop);
  const inWorldCrop=p=>!config.worldCrop || inPixelCrop(p,config.worldCrop);
  const latLngs=lines=>lines.flatMap(line=>{
    const withinWorld=clipSegment(line,worldExtent);
    if(!withinWorld)return [];
    const segment=clipSegment(withinWorld.map(p=>worldToImage(frameConfig,p)),crop);
    return segment?[segment.map(p=>coreToLatLng(p,height))]:[];
  });
  const group=L.layerGroup().addTo(map);
  const gridPaneName='taelgar-grid-lines-'+nextGridPane++;
  const gridPane=map.createPane(gridPaneName,map.getPane('overlayPane'));
  gridPane.style.zIndex='40';gridPane.style.pointerEvents='none';
  const renderer=L.canvas({padding:0.5,pane:gridPaneName}).addTo(map);
  const line=(options)=>L.polyline([],{renderer,smoothFactor:0,interactive:false,...options}).addTo(group);
  const fineLines=line({weight:1,color:'#5e625c',opacity:0.45});
  const gridLines=line({weight:1,color:'#5e625c',opacity:0.65});
  const atlasLines=line({weight:1.8,color:'#426453',opacity:0.85});
  const parentHighlight=line({color:'#126c9a',weight:2,dashArray:'5 4'});
  const selection=line({color:'#126c9a',weight:2,fill:false});

  const controls=doc.createElement('span');controls.className='map-grid-controls';
  const label=doc.createElement('label'),layer=doc.createElement('select');
  for(const [value,text] of [['off','Off'],['grid','Grid'],['atlas','Grid atlas']]){
    const option=doc.createElement('option');option.value=value;option.textContent=text;layer.append(option);
  }
  layer.value=grid.visible?(grid.view==='atlas'?'atlas':'grid'):'off';
  label.append(doc.createTextNode('Coordinate grid'),layer);
  controls.append(label);
  let latitudeLayer,majorLatitude,minorLatitude;
  if(latitude){
    const latitudeLabel=doc.createElement('label');
    latitudeLayer=doc.createElement('select');
    for(const [value,text] of [['off','Off'],['major','Major'],['all','Major + 5°']]){
      const option=doc.createElement('option');option.value=value;option.textContent=text;latitudeLayer.append(option);
    }
    latitudeLayer.value='off';
    latitudeLabel.append(doc.createTextNode('Latitude'),latitudeLayer);
    controls.append(latitudeLabel);
    minorLatitude=line({weight:1.35,color:'#96395b',opacity:0.80,dashArray:'5 5'});
    majorLatitude=line({weight:2.1,color:'#96395b',opacity:0.92});
    parentHighlight.bringToFront();selection.bringToFront();
  }
  figure.querySelector('figcaption').append(controls);

  const readout=doc.createElement('div');readout.className='leaflet-control map-grid-readout';
  readout.setAttribute('role','group');readout.setAttribute('aria-label','Map coordinates');
  const state=doc.createElement('span');state.className='map-grid-state';state.textContent='Selected';
  const output=doc.createElement('span');output.className='map-grid-coordinate';
  const nativeOutput=doc.createElement('span');nativeOutput.className='map-grid-coordinate';
  const latitudeOutput=latitude?doc.createElement('span'):null;
  const hint=doc.createElement('span');hint.className='map-grid-hint';
  const keyboardHint=doc.createElement('span');keyboardHint.className='map-grid-keyboard-hint';
  keyboardHint.textContent='Press Enter to select the center';
  const status=doc.createElement('span');status.className='map-grid-status';status.setAttribute('role','status');
  const button=text=>{const el=doc.createElement('button');el.type='button';el.textContent=text;return el;};
  const copy=button('Copy grid reference'),copyNative=button('Copy X,Y'),clear=button('Clear selection');
  readout.append(state,output,nativeOutput);
  if(latitudeOutput){latitudeOutput.className='map-grid-coordinate';readout.append(latitudeOutput);}
  readout.append(hint,keyboardHint,copy,copyNative,clear,status);
  L.DomEvent.disableClickPropagation(readout);
  canvas.append(readout);

  let point=null,selected=false,pointPrecise=false,address='',nativeAddress='',selectionKey=null,lastView,level;
  let disposed=false,frame,lastLayer,pixelsReadable,moving=false;
  const busy=()=>canvas.classList.contains('map-measuring') || canvas.classList.contains('map-editing');
  const coordinatesVisible=()=>grid.showCoordinates!==false && Boolean(units[level]);
  const latitudeOn=()=>latitude && latitudeLayer.value!=='off';
  const latitudeReadable=()=>latitude && grid.showCoordinates!==false && (latitudeOn() || layer.value!=='off');
  const canSelectPoint=()=>coordinatesVisible() || latitudeReadable();
  const pixelScale=()=>map.getZoomScale(map.getZoom(),0)/(config.registration?.scale??1);

  function showSelection(cell=point && coordinatesVisible()?pointToSquare(nativeOrigin,point,level):null){
    const canSelect=coordinatesVisible();
    const nextAddress=cell?(layer.value==='atlas'?cell.atlas:cell.global):'';
    const pixel=cell && pixelsReadable && pointPrecise?snapMapPoint(point):null;
    const nextNative=pixel && inWorldCrop(pixel) && inPixelCrop(worldToImage(frameConfig,pixel),crop)?formatMapPoint(pixel):'';
    const nextLatitude=point && latitudeReadable()?formatMapLatitude(point[1]):'';

    readout.hidden=grid.showCoordinates===false || (level==='off' && !latitudeReadable());
    state.hidden=clear.hidden=!selected;
    copy.hidden=!selected || !cell || level==='atlas';
    copyNative.hidden=!selected || !nextNative;
    keyboardHint.hidden=!canSelectPoint() || selected;
    output.hidden=!nextAddress;
    nativeOutput.hidden=!nextNative;
    if(nextAddress!==address){address=nextAddress;output.textContent=address?address+' · '+units[level]:'';}
    if(nextNative!==nativeAddress){
      nativeAddress=nextNative;
      nativeOutput.textContent=nextNative?`X ${pixel[0]}, Y ${pixel[1]}`:'';
    }
    if(latitudeOutput){
      latitudeOutput.hidden=!nextLatitude;
      if(latitudeOutput.textContent!==nextLatitude)latitudeOutput.textContent=nextLatitude;
    }
    let prompt='';
    if(level==='hidden')prompt='Zoom in for 24-mile squares';
    else if(canSelect && !selected)prompt=level==='atlas'?'Click a box to select':'Click a square to select';
    else if(latitudeReadable() && !selected)prompt='Click a point to select';
    else if(canSelect && selected && level!=='atlas' && !pixelsReadable)prompt='Zoom in for X/Y';
    else if(canSelect && selected && pixelsReadable && !pointPrecise)prompt='Click the map again for X/Y';
    if(hint.textContent!==prompt)hint.textContent=prompt;
    hint.hidden=!prompt;

    const key=cell?level+':'+cell.x+','+cell.y:null;
    if(selectionKey===key)return;
    selectionKey=key;
    selection.setLatLngs(cell?latLngs(cellOutline(cell,worldExtent)):[]);
    const parent=cell && level==='fine'?pointToSquare(nativeOrigin,point,'grid'):null;
    parentHighlight.setLatLngs(parent?latLngs(cellOutline(parent,worldExtent)):[]);
  }

  function resetSelection(){
    point=null;selected=pointPrecise=false;
    status.textContent='';
    showSelection();
  }

  function redraw(){
    const view=layer.value,scale=pixelScale(),nextReadable=scale>=1;
    const nextLevel=view==='off'?'off':gridDetail(scale,view);
    if(nextLevel!==level || view!==lastLayer || nextReadable!==pixelsReadable){
      level=nextLevel;lastLayer=view;pixelsReadable=nextReadable;
      status.textContent='';
      showSelection();
    }
    if(level==='off' || level==='hidden'){
      if(lastView!==level){
        fineLines.setLatLngs([]);gridLines.setLatLngs([]);atlasLines.setLatLngs([]);
        lastView=level;
      }
      return;
    }
    const bounds=map.getBounds();
    const x=Math.max(crop.x,bounds.getWest()),y=Math.max(crop.y,height-bounds.getNorth());
    const right=Math.min(crop.x+crop.width,bounds.getEast()),bottom=Math.min(crop.y+crop.height,height-bounds.getSouth());
    const viewKey=[view,level,x,y,right,bottom].join(',');
    if(viewKey===lastView)return;
    lastView=viewKey;
    const rect={x,y,width:right-x,height:bottom-y};
    const visible=nativeRect(rect);
    const lines=detail=>latLngs(squareGridLines(nativeOrigin,visible,detail));
    fineLines.setLatLngs(level==='fine'?lines('fine'):[]);
    gridLines.setLatLngs(level==='fine' || level==='grid'?lines('grid'):[]);
    atlasLines.setLatLngs(view==='atlas'?lines('atlas'):[]);
  }

  function select(latlng,commit=false){
    if(!canSelectPoint() || busy() || moving || (selected && !commit))return;
    const local=latLngToCore([latlng.lat,latlng.lng],height);
    const position=imageToWorld(frameConfig,local);
    const inside=inPixelCrop(local,crop) && inWorldCrop(position);
    const cell=inside && coordinatesVisible()?pointToSquare(nativeOrigin,position,level):null;
    if(!inside || (!cell && !latitudeReadable())){if(!selected)resetSelection();return;}
    point=position;selected=commit;pointPrecise=pixelScale()>=1;
    if(commit)status.textContent='';
    showSelection(cell);
  }

  const clearHover=()=>{if(point && !selected)resetSelection();};
  const excluded=event=>event.originalEvent?.target?.closest?.(
    'a,button,input,select,.leaflet-control,.leaflet-marker-icon');
  const move=event=>{if(excluded(event))clearHover();else select(event.latlng);};
  const click=event=>{if(!excluded(event))select(event.latlng,true);};
  const viewStart=()=>{moving=true;clearHover();};
  const scheduleRedraw=()=>{
    if(frame!==undefined)return;
    frame=doc.defaultView.requestAnimationFrame(()=>{frame=undefined;moving=false;if(!disposed)redraw();});
  };
  const keydown=event=>{
    if(event.target!==canvas || event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || busy())return;
    if(event.key==='Enter' && canSelectPoint()){event.preventDefault();select(map.getCenter(),true);}
    else if(event.key==='Escape' && selected){event.preventDefault();resetSelection();}
  };
  const changed=()=>{
    if(layer.value==='off' && !latitudeOn()){point=null;selected=pointPrecise=false;}
    redraw();
  };
  const latitudeChanged=()=>{
    majorLatitude.setLatLngs(latitudeOn()?latLngs(latitudeLines(worldExtent,0,'major')):[]);
    minorLatitude.setLatLngs(latitudeLayer.value==='all'?latLngs(latitudeLines(worldExtent,0,'minor')):[]);
    if(!canSelectPoint())resetSelection();else showSelection();
  };
  async function copyValue(value,readValue,label){
    if(!value || !selected || busy())return;
    const selectedPoint=point;
    let message;
    try{await doc.defaultView.navigator.clipboard.writeText(value);message=label+' copied';}
    catch{message='Copy '+value+' manually';}
    if(!disposed && point===selectedPoint && value===readValue())status.textContent=message;
  }
  layer.addEventListener('change',changed);
  latitudeLayer?.addEventListener('change',latitudeChanged);
  copy.addEventListener('click',()=>{if(!copy.hidden)return copyValue(address,()=>address,'Grid reference');});
  copyNative.addEventListener('click',()=>copyValue(nativeAddress,()=>nativeAddress,'X,Y'));
  clear.addEventListener('click',()=>{resetSelection();canvas.focus({preventScroll:true});});
  canvas.addEventListener('keydown',keydown);canvas.addEventListener('mouseleave',clearHover);
  // Leaflet transforms the existing pixels during gestures. Rebuild the visible
  // line segments once the view settles.
  map.on('movestart zoomstart',viewStart);map.on('moveend zoomend resize',scheduleRedraw);
  map.on('mousemove',move);map.on('click',click);redraw();
  return ()=>{
    disposed=true;if(frame!==undefined)doc.defaultView.cancelAnimationFrame(frame);
    map.off('movestart zoomstart',viewStart);map.off('moveend zoomend resize',scheduleRedraw);
    map.off('mousemove',move);map.off('click',click);
    canvas.removeEventListener('keydown',keydown);canvas.removeEventListener('mouseleave',clearHover);
    readout.remove();controls.remove();group.remove();renderer.remove();gridPane.remove();
  };
}

// Clip in the element's own source-aligned frame, so animated transforms cannot
// briefly reveal the full source outside an authored crop.
export function cropInset(crop,rect) {
  if(crop.polygon){
    const vertices=crop.polygon.map(([x,y])=>((x-rect.x)/rect.width*100)+'% '+((y-rect.y)/rect.height*100)+'%');
    return 'polygon('+vertices.join(',')+')';
  }
  const left=Math.max(0,crop.x-rect.x),top=Math.max(0,crop.y-rect.y);
  const right=Math.max(0,rect.x+rect.width-crop.x-crop.width),bottom=Math.max(0,rect.y+rect.height-crop.y-crop.height);
  return `inset(${Math.min(100,top/rect.height*100)}% ${Math.min(100,right/rect.width*100)}% ${Math.min(100,bottom/rect.height*100)}% ${Math.min(100,left/rect.width*100)}%)`;
}
