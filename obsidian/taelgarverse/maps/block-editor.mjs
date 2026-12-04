import {mountMap} from '../../../src/browser/map-view.mjs';
import {baselineViewConfig,inlineMapSizeClass} from '../../../src/map-block.mjs';
import {fullCrop,sourceExtent,validateMapDefinition,resolveCrop} from '../../../src/map-core.mjs';
import {validateMapNumberedMarkers} from '../../../src/map-presentation.mjs';
import {mountBlockGestures} from './block-editor-gestures.mjs';
import {localImageTiles} from './local-image-tiles.mjs';

const fields=['crop','focus','numberedMarkers','showKey'];
const cropFields=['x','y','width','height'];
const capture=block=>Object.fromEntries(fields.map(key=>[key,block[key]]));
const markers=block=>block.numberedMarkers??[];
const wholePercent=value=>Math.round(value??0);
const same=(a,b)=>a===b || Boolean(a && b && typeof a==='object' && typeof b==='object' &&
  Array.isArray(a)===Array.isArray(b) && Object.keys(a).length===Object.keys(b).length &&
  Object.keys(a).every(key=>Object.hasOwn(b,key) && same(a[key],b[key])));

function mapFigure(doc,className,label){
  const figure=doc.createElement('figure');
  figure.className='leaflet-map '+className;
  const canvas=doc.createElement('div');
  canvas.className='map-canvas';canvas.hidden=true;canvas.tabIndex=0;
  canvas.setAttribute('role','region');canvas.setAttribute('aria-label',label);
  const caption=doc.createElement('figcaption');
  const status=doc.createElement('span');
  status.className='map-status';status.setAttribute('role','status');
  caption.append(status);figure.append(canvas,caption);
  return {figure,canvas,caption};
}

export function mountMapBlockEditor(root,{block,manifest,config,app,sourcePath,placeIndex,watchPlaces,onSave,onCancel}){
  const doc=root.ownerDocument;
  const extent=sourceExtent(manifest),offset=config.sourceOffset,history=[];
  // The east and south image edges are outside the last painted pixels.
  const position=([x,y])=>({x:Math.min(extent.x+extent.width-.01,Math.round(x*100)/100),
    y:Math.min(extent.y+extent.height-.01,Math.round(y*100)/100)});
  const savedBlock=()=>({...block,...draft});
  let saved=capture(block),draft=saved;
  let mode='crop',drawCrop=false,panCrop=false,drawFocus=false,deletingFocusPoint=false,placing=false,selected;
  let busy=false,gesturing=false,disposed=false,previewing=false,preview,gestures,editMap;
  let liveFocus,liveMarker,shownFocus,shownMarkers;
  let loadedBounds,editedBounds;
  let mapStyle=placeIndex?.style;
  let places=watchPlaces?[]:placeIndex?.features()??[];

  const element=(tag,className,text)=>{
    const node=doc.createElement(tag);
    if(className)node.className=className;
    if(text)node.textContent=text;
    return node;
  };
  const button=(parent,label,fn)=>{
    const node=element('button','',label);
    node.type='button';node.addEventListener('click',fn);parent.append(node);
    return node;
  };
  const input=(parent,name,type,options={})=>{
    const label=element('label','',name),node=element('input');
    node.type=type;Object.assign(node,options);label.append(node);parent.append(label);
    return node;
  };
  const container=element('div','map-block-editor-layout');
  const workspace=element('div','map-block-editor-workspace');
  const header=element('header','map-block-editor-header');
  const modes=element('nav','map-block-editor-modes');
  modes.setAttribute('aria-label','Map editing tools');
  const actions=element('div','map-block-editor-actions');
  const sidebar=element('div','map-block-editor-sidebar');
  const status=element('p','map-block-editor-status');
  status.setAttribute('role','status');
  const dirty=element('span','map-block-editor-dirty');
  const toolControls=new Map(),panels=new Map();
  for(const [key,label] of [['crop','Crop'],['focus','Focus'],['numbers','Numbers']]){
    toolControls.set(key,button(modes,label,()=>setMode(key)));
    const panel=element('fieldset','map-block-editor-panel');
    sidebar.append(panel);panels.set(key,panel);
  }
  const previewButton=button(actions,'Preview',togglePreview);
  const undoButton=button(actions,'Undo',undo);
  const cancelButton=button(actions,'Cancel',()=>onCancel?.());
  const saveButton=button(actions,'Save',()=>void save());saveButton.className='mod-cta';
  header.append(modes,actions,dirty);
  container.append(sidebar,workspace);

  const crop=panels.get('crop');
  const cropHelp=element('p');crop.append(cropHelp);
  const cropButtons=element('div','map-block-editor-row');crop.append(cropButtons);
  const drawCropButton=button(cropButtons,'Draw crop',()=>{
    drawCrop=!drawCrop;panCrop=false;notice('');sync();
  });
  const panCropButton=button(cropButtons,'Pan source',()=>{
    panCrop=!panCrop;drawCrop=false;notice('');sync();
  });
  button(cropButtons,'Fit crop',()=>gestures?.fitCrop());
  button(cropButtons,'Use full source',()=>setCrop(undefined));
  const notationLabel=element('label','','Bounds');
  const notation=element('select');
  for(const [value,label] of [['pixels','Photoshop pixels'],['squares','Inclusive grid or atlas squares']]){
    const option=element('option','',label);option.value=value;notation.append(option);
  }
  notationLabel.append(notation);crop.append(notationLabel);
  const pixels=element('div','map-block-editor-bounds'),squares=element('div','map-block-editor-bounds');
  crop.append(pixels,squares);
  const pixelInputs=Object.fromEntries(cropFields.map(key=>[
    key,input(pixels,key==='x'||key==='y'?key.toUpperCase():key[0].toUpperCase()+key.slice(1),'number',{min:'0',step:'any'})
  ]));
  const topLeft=input(squares,'Top-left square','text',{placeholder:'095.156'});
  const bottomRight=input(squares,'Bottom-right square','text',{placeholder:'147.235'});
  topLeft.autocomplete=bottomRight.autocomplete='off';
  notation.addEventListener('change',()=>syncNotation());
  for(const [kind,inputs] of [['pixels',Object.values(pixelInputs)],['squares',[topLeft,bottomRight]]]){
    const changed=()=>{editedBounds=kind;syncActions();};
    for(const node of inputs){
      node.addEventListener('input',changed);
      node.addEventListener('change',changed);
    }
  }
  button(crop,'Apply bounds',()=>attempt(()=>setCrop(cropValue(notation.value))));
  const cropReadout=element('output','map-block-editor-crop-value');crop.append(cropReadout);

  const focus=panels.get('focus');
  const focusHelp=element('p');focus.append(focusHelp);
  const focusButtons=element('div','map-block-editor-row');focus.append(focusButtons);
  const focusDrawButton=button(focusButtons,'Draw focus',()=>{
    drawFocus=!drawFocus;deletingFocusPoint=false;notice('');sync();
  });
  const deleteFocusPoint=button(focusButtons,'Delete point',()=>{
    deletingFocusPoint=!deletingFocusPoint;drawFocus=false;notice('');sync();
  });
  const clearFocus=button(focusButtons,'Clear focus',()=>{
    drawFocus=deletingFocusPoint=false;change('focus',undefined);
  });
  const feather=input(focus,'Feather (px)','number',{min:'0',max:'100000',step:'any'});
  const fade=input(focus,'Outside fade','range',{min:'0',max:'100',step:'1'});
  const percent=element('output','map-block-editor-fade-value');fade.parentElement.append(percent);
  for(const [node,key,max] of [[feather,'featherPx',100000],[fade,'outsideFade',100]]){
    const value=()=>{
      const amount=Number(node.value);
      if(node.value==='' || !Number.isFinite(amount) || amount<0 || amount>max)return;
      return node===fade?wholePercent(amount):amount;
    };
    node.addEventListener('input',()=>{
      const amount=value();
      if(!draft.focus || amount===undefined)return;
      liveFocus={...draft.focus,[key]:amount};
      percent.textContent=wholePercent(liveFocus.outsideFade)+'%';
      showPresentation();
    });
    node.addEventListener('change',()=>{
      if(!draft.focus)return;
      liveFocus=undefined;
      const amount=value();
      if(amount!==undefined)change('focus',{...draft.focus,[key]:amount});
      else{notice('Enter a '+(key==='featherPx'?'feather width from 0 to 100,000 pixels.':'fade from 0 to 100%.'));sync();}
    });
  }

  const numbers=panels.get('numbers');
  const numbersHelp=element('p','','Add a numbered circle or drag an existing circle to move it.');numbers.append(numbersHelp);
  const selectButtons=element('div','map-block-editor-row');numbers.append(selectButtons);
  const addNumber=button(selectButtons,'Add number',()=>{
    if(placing){placing=false;selected=undefined;loadMarkerForm();}
    else{
      placing=true;selected=undefined;
      const next=markers(draft).reduce((high,row)=>Math.max(high,row.number),0)+1;
      number.value=Number.isSafeInteger(next)?String(next):'';label.value='';
    }
    notice('');sync();
  });
  const showKey=input(numbers,'Show key beneath map','checkbox');
  showKey.addEventListener('change',()=>change('showKey',showKey.checked));
  const markerList=element('div','map-block-editor-number-list');numbers.append(markerList);
  const markerForm=element('div','map-block-editor-marker-form');numbers.append(markerForm);
  const number=input(markerForm,'Number','number',{min:'1',step:'1'});
  const label=input(markerForm,'Key text','text',{placeholder:'Optional'});
  const markerActions=element('div','map-block-editor-row');markerForm.append(markerActions);
  for(const node of [number,label]){
    node.addEventListener('input',syncActions);
    node.addEventListener('change',syncActions);
  }
  button(markerActions,'Update marker',()=>attempt(()=>{
    const row=selectedMarker();
    if(!row)return;
    const {marker,rows}=markerChange(row);
    selected=marker.number;
    change('numberedMarkers',rows);
    loadMarkerForm();
    syncActions();
  }));
  const deleteMarker=button(markerActions,'Delete marker',()=>{
    const next=markers(draft).filter(row=>row.number!==selected);
    selected=undefined;change('numberedMarkers',next);loadMarkerForm();
  });

  const edit=mapFigure(doc,'map-block-editor-map','Map authoring canvas');
  workspace.append(edit.figure);
  root.classList.add('taelgar-map-block-editor');
  root.replaceChildren(header,status,container);

  function notice(message){status.textContent=message;}
  function attempt(fn){
    try{return fn();}catch(error){notice(error.message);}
  }
  function changedFields(next){
    return Object.fromEntries(fields.filter(key=>!same(next[key],saved[key])).map(key=>[key,next[key]]));
  }
  function isDirty(){
    return boundsChanged() || markerFormChanged(selectedMarker()) || fields.some(key=>!same(draft[key],saved[key]));
  }
  function effectiveCrop(){
    const {crop}=validateMapDefinition({version:2,source:block.source,crop:draft.crop},manifest);
    if(config.registration)return draft.crop?resolveCrop(draft.crop):extent;
    return {...crop,x:crop.x+offset[0],y:crop.y+offset[1]};
  }
  let frame=effectiveCrop();
  function commit(next){
    const cropChanged=!same(draft.crop,next.crop);
    const markersChanged=!same(draft.numberedMarkers,next.numberedMarkers);
    draft=next;
    if(cropChanged){frame=effectiveCrop();loadCropForm();}
    if(markersChanged){loadMarkerForm();renderMarkers();}
    sync();
  }
  function change(key,value){
    if(busy || gesturing)return;
    notice('');
    record({...draft,[key]:value});
  }
  function record(next){
    if(!same(draft,next)){
      history.push(draft);if(history.length>100)history.shift();
      commit(next);
    }else sync();
  }
  function undo(){
    if(!history.length || busy || gesturing)return;
    drawCrop=drawFocus=false;liveFocus=liveMarker=undefined;
    notice('');commit(history.pop());
  }
  function setMode(next){
    gestures?.cancel();
    if(previewing)togglePreview();
    mode=next;drawCrop=panCrop=drawFocus=deletingFocusPoint=false;
    if(placing){placing=false;loadMarkerForm();}
    notice('');sync();
  }
  function syncNotation(){
    squares.hidden=notation.value!=='squares';pixels.hidden=!squares.hidden;
  }
  function boundsValues(kind){
    return kind==='squares'?{topLeft:topLeft.value,bottomRight:bottomRight.value}
      :Object.fromEntries(cropFields.map(key=>[key,pixelInputs[key].value]));
  }
  function boundsChanged(){
    return editedBounds!==undefined && !same(boundsValues(editedBounds),loadedBounds[editedBounds]);
  }
  function cropValue(kind){
    return Object.fromEntries(Object.entries(boundsValues(kind)).map(([key,value])=>[
      key,kind==='squares'?value.trim():value===''?NaN:Number(value)
    ]));
  }
  function loadCropForm(){
    notation.value=draft.crop?.topLeft===undefined?'pixels':'squares';
    topLeft.value=draft.crop?.topLeft??'';bottomRight.value=draft.crop?.bottomRight??'';
    for(const key of cropFields)pixelInputs[key].value=String(draft.crop?.[key]??frame[key]);
    loadedBounds={pixels:boundsValues('pixels'),squares:boundsValues('squares')};
    editedBounds=undefined;
    syncNotation();
  }
  function validateBounds(value){
    validateMapDefinition({version:2,source:block.source,crop:value},manifest);
  }
  function setCrop(value){
    validateBounds(value);
    drawCrop=false;
    const unchanged=same(value,draft.crop);
    change('crop',value);
    if(unchanged){loadCropForm();syncActions();}
  }
  function selectedMarker(){return selected===undefined?undefined:markers(draft).find(row=>row.number===selected);}
  function markerFormChanged(row){
    return !!row && (number.value!==String(row.number) || label.value!==(row.text??''));
  }
  function loadMarkerForm(){
    if(placing)return;
    const row=selectedMarker();
    if(!row)selected=undefined;
    number.value=row?String(row.number):'';label.value=row?.text??'';
  }
  function selectMarker(value){
    selected=value;placing=false;loadMarkerForm();renderMarkers();notice('');sync();
  }
  function markerAt(at){
    const value=Number(number.value);
    if(!Number.isSafeInteger(value) || value<1)throw new Error('Enter a positive whole number.');
    return {number:value,at,...(label.value?{text:label.value}:{})};
  }
  function markerChange(row){
    const marker=markerAt(row.at);
    const rows=validateMapNumberedMarkers(markers(draft).map(item=>item===row?marker:item));
    return {marker,rows};
  }
  function placeMarker(point){
    const row=markerAt(position(point));
    const next=validateMapNumberedMarkers([...markers(draft),row]);
    placing=false;selected=row.number;change('numberedMarkers',next);
  }
  function moveMarker(value,point){
    selected=value;
    change('numberedMarkers',markers(draft).map(row=>row.number===value?{...row,at:position(point)}:row));
  }
  function renderMarkers(){
    markerList.replaceChildren();
    for(const row of [...markers(draft)].sort((a,b)=>a.number-b.number)){
      const item=button(markerList,String(row.number)+(row.text?' · '+row.text:''),()=>selectMarker(row.number));
      item.className='map-block-editor-number-row';
      item.dataset.number=String(row.number);
      item.setAttribute('aria-pressed',String(row.number===selected));
    }
  }

  function syncActions(){
    const clean=!isDirty();
    saveButton.disabled=busy || gesturing || clean;
    saveButton.textContent=busy?'Saving…':'Save';
    dirty.textContent=clean?'':'Unsaved changes';
  }
  function sync(){
    if(disposed)return;
    syncActions();
    cancelButton.disabled=busy;
    undoButton.disabled=busy || gesturing || !history.length;
    previewButton.disabled=busy || gesturing;
    previewButton.textContent=previewing?'Back to editing':'Preview';
    previewButton.setAttribute('aria-pressed',String(previewing));
    for(const [key,panel] of panels){
      panel.hidden=key!==mode;
      panel.disabled=busy || gesturing;
      toolControls.get(key).disabled=busy || gesturing;
      toolControls.get(key).setAttribute('aria-pressed',String(!previewing && key===mode));
    }
    drawCropButton.setAttribute('aria-pressed',String(drawCrop));
    drawCropButton.textContent=drawCrop?'Cancel drawing':'Draw crop';
    panCropButton.textContent=panCrop?'Resume framing':'Pan source';
    panCropButton.setAttribute('aria-pressed',String(panCrop));
    cropHelp.textContent=panCrop?'Drag anywhere to pan the source.':drawCrop?'Drag to draw a new frame.'
      :'Drag the frame or its handles to change the bounds.';
    cropReadout.textContent=draft.crop?.topLeft!==undefined
      ?draft.crop.topLeft+' to '+draft.crop.bottomRight+' · inclusive squares'
      :draft.crop?'Pixel crop · X '+draft.crop.x+', Y '+draft.crop.y+' · '+draft.crop.width+' × '+draft.crop.height
        :'Full source · '+extent.width+' × '+extent.height+' px';
    focusDrawButton.setAttribute('aria-pressed',String(drawFocus));
    focusDrawButton.textContent=drawFocus?'Cancel lasso':draft.focus?'Redraw':'Draw focus';
    if(!draft.focus)deletingFocusPoint=false;
    deleteFocusPoint.disabled=!draft.focus;
    deleteFocusPoint.setAttribute('aria-pressed',String(deletingFocusPoint));
    focusHelp.textContent=drawFocus?'Press and drag around the area to keep clear. Release to close the outline.'
      :deletingFocusPoint?'Click or tap a point to remove it.'
        :draft.focus?'Drag any stretch of the outline to bend it.':'Draw an outline around the area to keep clear.';
    clearFocus.disabled=!draft.focus;
    feather.parentElement.hidden=fade.parentElement.hidden=!draft.focus;
    if(!liveFocus){
      feather.value=String(draft.focus?.featherPx??0);
      fade.value=String(wholePercent(draft.focus?.outsideFade));
      percent.textContent=fade.value+'%';
    }
    addNumber.setAttribute('aria-pressed',String(placing));
    addNumber.textContent=placing?'Cancel placement':'Add number';
    numbersHelp.textContent=placing?'Set the number and optional key text, then click the map.'
      :'Add a numbered circle or drag an existing circle to move it.';
    markerForm.hidden=!placing && selected===undefined;
    markerActions.hidden=placing;
    showKey.checked=draft.showKey===true;
    for(const item of markerList.children)item.setAttribute('aria-pressed',String(Number(item.dataset.number)===selected));
    sidebar.hidden=previewing;
    container.classList.toggle('is-preview',previewing);
    gestures?.redraw();
    showPresentation();
    if(preview){
      const next=previewConfig();
      if(!same(next.crop,preview.config.crop))preview.mount.update?.(next);
      else preview.mount.updatePresentation?.({...capture(next),showKey:draft.showKey});
      preview.config=next;
    }
  }

  function showPresentation(){
    if(!editMap)return;
    const focus=mode==='crop'?undefined:liveFocus??draft.focus;
    const rows=liveMarker
      ?markers(draft).map(row=>row.number===liveMarker.marker?{...row,at:position(liveMarker.point)}:row)
      :draft.numberedMarkers;
    if(focus===shownFocus && rows===shownMarkers)return;
    editMap.updatePresentation?.({focus,numberedMarkers:rows});
    shownFocus=focus;shownMarkers=rows;
  }
  const openNote=note=>app?.workspace.openLinkText(note,sourcePath,true);
  const mapOptions={imageTiles:localImageTiles,latitude:true,openPlace:openNote};
  function previewConfig(){return {...baselineViewConfig(savedBlock(),manifest,config.image),places,mapStyle};}
  function pendingDraft(){
    const next={...draft};
    if(boundsChanged()){
      next.crop=cropValue(editedBounds);
      validateBounds(next.crop);
    }
    const row=selectedMarker();
    let nextSelected=selected;
    if(markerFormChanged(row)){
      const {marker,rows}=markerChange(row);
      next.numberedMarkers=rows;
      nextSelected=marker.number;
    }
    return {next,nextSelected};
  }
  function togglePreview(){
    if(previewing){
      previewing=false;preview.mount();preview.figure.remove();preview=undefined;edit.figure.hidden=false;
    }else{
      const pending=attempt(pendingDraft);
      if(!pending)return;
      selected=pending.nextSelected;
      record(pending.next);
      loadCropForm();loadMarkerForm();
      previewing=true;gestures?.cancel();editMap?.stopTools?.();edit.figure.hidden=true;
      liveFocus=liveMarker=undefined;
      const next=previewConfig(),reader=mapFigure(doc,'map-block-editor-reader'+inlineMapSizeClass(block),'Map reader preview');
      const original=element('a','','Open full source image');
      original.href=next.image;original.target='_blank';original.rel='noopener';reader.caption.append(original);
      reader.canvas.style.setProperty('--map-height',next.height);
      reader.canvas.style.setProperty('--map-width',next.width);
      reader.figure.dataset.map=JSON.stringify(next);
      workspace.append(reader.figure);
      const mount=mountMap(reader.figure,mapOptions);
      preview={figure:reader.figure,mount,config:next};
    }
    notice('');sync();
  }
  async function save(){
    if(busy || gesturing || !isDirty())return;
    notice('');
    try{
      // Validate the pending form values together before attempting a note write.
      // Leave the draft and forms intact until the guarded Save succeeds.
      const {next,nextSelected}=pendingDraft();
      const changes=changedFields(next);
      if(Object.keys(changes).length){
        busy=true;sync();
        const result=await onSave(changes);
        if(disposed)return;
        block=result.block;saved=capture(block);
        notice('Map saved.');
      }
      selected=nextSelected;
      commit(saved);history.length=0;
      loadCropForm();loadMarkerForm();
    }catch(error){
      if(!disposed)notice(error.message);
    }finally{
      busy=false;if(!disposed)sync();
    }
  }

  const author={...config,fitBounds:true,width:'100%',height:'100%',crop:fullCrop(manifest),worldCrop:undefined,places,mapStyle,focus:undefined,showKey:undefined};
  shownFocus=author.focus;shownMarkers=author.numberedMarkers;
  edit.figure.dataset.map=JSON.stringify(author);
  editMap=mountMap(edit.figure,{...mapOptions,tools:{editable:false},decorate:context=>{
    gestures=mountBlockGestures({...context,extent,state:()=>({mode,crop:frame,focus:draft.focus,
      markers:markers(draft),drawCrop,panCrop,drawFocus,deletingFocusPoint,placing,busy}),
      onCrop:setCrop,
      onFocus:value=>{drawFocus=false;change('focus',value);},
      onMove:moveMarker,onPlace:placeMarker,onSelect:selectMarker,onNotice:notice,
      onGesture:value=>{gesturing=value;sync();},
      onLive:live=>{
        liveFocus=live.focus;liveMarker=live.marker===undefined?undefined:live;showPresentation();
      }});
    return ()=>gestures.dispose();
  }});
  let initialFit;
  if(block.crop!==undefined && edit.figure.dataset.mapReady){
    if(edit.canvas.clientWidth && edit.canvas.clientHeight)gestures.fitCrop();
    else if(doc.defaultView.ResizeObserver){
      initialFit=new doc.defaultView.ResizeObserver(()=>{
        if(!edit.canvas.clientWidth || !edit.canvas.clientHeight)return;
        initialFit.disconnect();gestures.fitCrop();
      });
      initialFit.observe(edit.canvas);
    }
  }
  const updatePlaces=(next,style=placeIndex?.style)=>{
    if(disposed)return;
    places=next;mapStyle=style;editMap.updatePlaces?.(places,mapStyle);
    preview?.mount.updatePlaces?.(places,mapStyle);
  };
  void placeIndex?.ready();
  const unsubscribe=watchPlaces?watchPlaces(updatePlaces):placeIndex?.subscribe(()=>updatePlaces(placeIndex.features()));
  function hotkey(event){
    if(event.defaultPrevented || preview?.figure.contains(event.target) ||
      event.target.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    if((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase()==='z'){
      if(!history.length || busy || gesturing)return;
      event.preventDefault();event.stopPropagation();undo();
    }
    if(event.key==='Escape'){
      if(gestures?.cancel() || drawFocus || deletingFocusPoint || drawCrop || panCrop || placing){
        drawFocus=deletingFocusPoint=drawCrop=panCrop=placing=false;
        event.preventDefault();event.stopPropagation();sync();
      }
    }
  }
  root.addEventListener('keydown',hotkey);
  loadCropForm();loadMarkerForm();renderMarkers();sync();

  return {isDirty,dispose(){
    if(disposed)return;
    disposed=true;initialFit?.disconnect();unsubscribe?.();preview?.mount();editMap();
    root.removeEventListener('keydown',hotkey);
    root.replaceChildren();root.classList.remove('taelgar-map-block-editor');
  }};
}
