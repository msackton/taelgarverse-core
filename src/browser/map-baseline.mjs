import {coreToLatLng,latLngToCore,inPixelCrop} from '../map-core.mjs';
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

export function addMapBaseline(L,map,canvas,figure,config){
  const height=config.bounds[1][0],crop=config.crop,grid=config.grid??{},doc=canvas.ownerDocument;
  // Older catalogue configs may only have the translated [0,0] legacy block origin.
  const origin=grid.squareOrigin??config.sourceOffset?.map(value=>-value)??grid.blockOrigin??SQUARE_GRID.origin;
  const latLngs=lines=>lines.map(line=>line.map(point=>coreToLatLng(point,height)));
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
  figure.querySelector('figcaption').append(controls);

  const readout=doc.createElement('div');readout.className='leaflet-control map-grid-readout';
  readout.setAttribute('role','group');readout.setAttribute('aria-label','Map coordinates');
  const state=doc.createElement('span');state.className='map-grid-state';state.textContent='Selected';
  const output=doc.createElement('span');output.className='map-grid-coordinate';
  const nativeOutput=doc.createElement('span');nativeOutput.className='map-grid-coordinate';
  const hint=doc.createElement('span');hint.className='map-grid-hint';
  const keyboardHint=doc.createElement('span');keyboardHint.className='map-grid-keyboard-hint';
  keyboardHint.textContent='Press Enter to select the center';
  const status=doc.createElement('span');status.className='map-grid-status';status.setAttribute('role','status');
  const button=text=>{const el=doc.createElement('button');el.type='button';el.textContent=text;return el;};
  const copy=button('Copy grid reference'),copyNative=button('Copy X,Y'),clear=button('Clear selection');
  readout.append(state,output,nativeOutput,hint,keyboardHint,copy,copyNative,clear,status);
  L.DomEvent.disableClickPropagation(readout);
  canvas.append(readout);

  let point=null,selected=false,pointPrecise=false,address='',nativeAddress='',selectionKey=null,lastView,level;
  let disposed=false,frame,lastLayer,pixelsReadable,moving=false;
  const busy=()=>canvas.classList.contains('map-measuring') || canvas.classList.contains('map-editing');
  const coordinatesVisible=()=>grid.showCoordinates!==false && Boolean(units[level]);
  const pixelScale=()=>map.getZoomScale(map.getZoom(),0);

  function showSelection(cell=point && coordinatesVisible()?pointToSquare(origin,point,level):null){
    const canSelect=coordinatesVisible();
    const nextAddress=cell?(layer.value==='atlas'?cell.atlas:cell.global):'';
    const pixel=cell && pixelsReadable && pointPrecise?snapMapPoint(point.map((value,index)=>value-origin[index])):null;
    const nextNative=pixel && inPixelCrop(pixel.map((value,index)=>value+origin[index]),crop)?formatMapPoint(pixel):'';

    readout.hidden=grid.showCoordinates===false || level==='off';
    state.hidden=clear.hidden=!selected;
    copy.hidden=!selected || !cell || level==='atlas';
    copyNative.hidden=!selected || !nextNative;
    keyboardHint.hidden=!canSelect || selected;
    output.hidden=!nextAddress;
    nativeOutput.hidden=!nextNative;
    if(nextAddress!==address){address=nextAddress;output.textContent=address?address+' · '+units[level]:'';}
    if(nextNative!==nativeAddress){
      nativeAddress=nextNative;
      nativeOutput.textContent=nextNative?`X ${pixel[0]}, Y ${pixel[1]}`:'';
    }
    let prompt='';
    if(level==='hidden')prompt='Zoom in for 24-mile squares';
    else if(canSelect && !selected)prompt=level==='atlas'?'Click a box to select':'Click a square to select';
    else if(selected && level!=='atlas' && !pixelsReadable)prompt='Zoom in for X/Y';
    else if(selected && pixelsReadable && !pointPrecise)prompt='Click the map again for X/Y';
    if(hint.textContent!==prompt)hint.textContent=prompt;
    hint.hidden=!prompt;

    const key=cell?level+':'+cell.x+','+cell.y:null;
    if(selectionKey===key)return;
    selectionKey=key;
    selection.setLatLngs(cell?latLngs(cellOutline(cell,crop)):[]);
    const parent=cell && level==='fine'?pointToSquare(origin,point,'grid'):null;
    parentHighlight.setLatLngs(parent?latLngs(cellOutline(parent,crop)):[]);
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
    const lines=detail=>latLngs(squareGridLines(origin,rect,detail));
    fineLines.setLatLngs(level==='fine'?lines('fine'):[]);
    gridLines.setLatLngs(level==='fine' || level==='grid'?lines('grid'):[]);
    atlasLines.setLatLngs(view==='atlas'?lines('atlas'):[]);
  }

  function select(latlng,commit=false){
    if(!coordinatesVisible() || busy() || moving || (selected && !commit))return;
    const position=latLngToCore([latlng.lat,latlng.lng],height);
    const cell=inPixelCrop(position,crop)?pointToSquare(origin,position,level):null;
    if(!cell){if(!selected)resetSelection();return;}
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
    if(event.key==='Enter' && coordinatesVisible()){event.preventDefault();select(map.getCenter(),true);}
    else if(event.key==='Escape' && selected){event.preventDefault();resetSelection();}
  };
  const changed=()=>{
    if(layer.value==='off'){point=null;selected=pointPrecise=false;}
    redraw();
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
  const left=Math.max(0,crop.x-rect.x),top=Math.max(0,crop.y-rect.y);
  const right=Math.max(0,rect.x+rect.width-crop.x-crop.width),bottom=Math.max(0,rect.y+rect.height-crop.y-crop.height);
  return `inset(${Math.min(100,top/rect.height*100)}% ${Math.min(100,right/rect.width*100)}% ${Math.min(100,bottom/rect.height*100)}% ${Math.min(100,left/rect.width*100)}%)`;
}
