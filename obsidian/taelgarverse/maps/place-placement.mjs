import {mountMap} from '../../../src/browser/map-view.mjs';
import {captureMapRecord,patchWorldLocation} from '../../../src/map-locator-record.mjs';
import {resolvePoiSymbol} from '../../../src/map-place.mjs';
import {coreToLatLng,cropBounds,inPixelCrop,mapSourceOffset} from '../../../src/map-core.mjs';
import {MAP_IMPORTANCE} from '../../../src/map-importance.mjs';
import {MAP_SYMBOLS,mapSymbol} from '../../../src/map-symbols.mjs';
import symbols from '../../../src/map-symbols.json' with {type:'json'};
import {comparePlaceNotes} from './place-note-index.mjs';
import {readMapNote,writeMapNote} from './persistence.mjs';
import {mapClickLocator,newPlaceDraft,placeDraftChanges,placeDraftTarget,placeTargetGeometry,placeTargetText} from './place-draft.mjs';

const defaults={folder:'Gazetteer',search:'',type:'',location:'',missingLabel:false,hideLocated:false,mode:'poi',precision:'exact',path:null};
const statuses={missing:'No confirmed location',approximate:'Approximate location',exact:'Exact location'};
const modes=[['poi','POI'],['label','Label only'],['location','Location only']];
const precisions=[['exact','Exact point'],['grid','24-mile square'],['fine','6-mile square']];
const symbolOptions=[['','No symbol'],['auto','Auto'],...MAP_SYMBOLS.map(item=>[item.value,item.label])];

function controls(doc){
  const create=(tag,className)=>{const el=doc.createElement(tag);if(className)el.className=className;return el;};
  const label=(parent,text,field)=>{const wrapper=create('label');wrapper.append(doc.createTextNode(text),field);parent.append(wrapper);return wrapper;};
  const option=([value,text])=>{const el=create('option');el.value=value;el.textContent=text;return el;};
  const options=(field,values,value)=>{field.replaceChildren(...values.map(option));field.value=value;};
  const select=(parent,text,values,value)=>{const field=create('select');options(field,values,value);label(parent,text,field);return field;};
  const input=(parent,text,type,value)=>{const field=create('input');field.type=type;if(type==='checkbox')field.checked=value;else field.value=value;label(parent,text,field);return field;};
  const button=(parent,text,click)=>{const el=create('button');el.type='button';el.textContent=text;el.addEventListener('click',click);parent.append(el);return el;};
  return {create,option,options,select,input,button};
}

export function mountPlacePlacement(root,{app,index,config,initialCrop,sourcePath,settings,onState,skip=new Set(),history=[],revealPosition=false}){
  const doc=root.ownerDocument,{create,option,options,select,input,button}=controls(doc);
  const prefs={...defaults,...settings};
  const frame=create('div','map-placement'),panel=create('div','map-placement-sidebar');
  const filters=create('details','map-placement-filters'),filterTitle=create('summary');
  filterTitle.textContent='Find places';filters.open=true;filters.append(filterTitle);panel.append(filters);
  const folder=input(filters,'Folder','text',prefs.folder);
  folder.placeholder='Entire vault';folder.setAttribute('list','taelgar-place-folders');
  const folders=create('datalist');folders.id='taelgar-place-folders';filters.append(folders);
  const search=input(filters,'Name or alias','search',prefs.search);
  const type=select(filters,'Place type',[],prefs.type);
  const location=select(filters,'Location status',[['','Any status'],...Object.entries(statuses)],prefs.location);
  const missingLabel=input(filters,'Missing label','checkbox',prefs.missingLabel);
  const hideLocated=input(filters,'Hide places with a v2 location','checkbox',prefs.hideLocated);
  const queue=create('div','map-placement-queue'),resultCount=create('small');panel.append(resultCount,queue);
  const edit=create('section','map-placement-edit'),selectedName=create('strong'),selectedPath=create('small');edit.append(selectedName,selectedPath);
  const mode=select(edit,'Placement',modes,prefs.mode);
  const precision=select(edit,'Position precision',precisions,prefs.precision);
  const appearance=create('div','map-placement-appearance');edit.append(appearance);
  const symbol=select(appearance,'Symbol',symbolOptions,'auto');
  const preview=create('img','map-placement-symbol');preview.alt='';preview.hidden=true;symbol.parentElement.append(preview);
  const labelAppearance=select(appearance,'Label',[],'');
  const importance=select(appearance,'Importance',MAP_IMPORTANCE.map(item=>[item.value,item.label]),'local');
  const symbolStatus=create('small');appearance.append(symbolStatus);
  const status=create('div','map-placement-status');status.setAttribute('role','status');edit.append(status);
  const actions=create('div','map-placement-actions');edit.append(actions);panel.append(edit);
  const back=button(actions,'Back',()=>void goBack());
  const skipButton=button(actions,'Skip',()=>void advance(true));
  const goTo=button(actions,'Go to position',()=>{
    const target=placeTargetGeometry(previewTarget());
    if(!target || !map)return;
    if(localPoint(target.point))map.setView(toLatLng(target.point),Math.max(0,map.getZoom()),{animate:false});
    else showStatus('This position lies outside the loaded map.');
  });
  const reload=button(actions,'Reload place note',()=>void selectNote(prefs.path,{remember:false,reload:true}));
  const save=button(actions,'Save',()=>void commit(false));
  const saveNext=button(actions,'Save & Next',()=>void commit(true));
  saveNext.title='Save & Next (Ctrl or Command + Enter)';
  saveNext.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');

  const figure=create('figure','leaflet-map map-placement-figure');
  const canvas=create('div','map-canvas'),caption=create('figcaption'),mapStatus=create('span','map-status');
  canvas.setAttribute('role','region');canvas.setAttribute('aria-label','Taelgar placement map');canvas.tabIndex=0;
  mapStatus.setAttribute('role','status');caption.append(mapStatus);figure.append(canvas,caption);frame.append(panel,figure);
  root.classList.add('taelgar-placement-view');
  root.replaceChildren(frame);
  figure.dataset.map=JSON.stringify({...config,places:index.features()});

  let disposed=false,busy=false,loading=false,conflicted=false,sequence=0,guard,draft,map,L,draftLayer;
  let matches=[],queueLimit=60;
  const offset=mapSourceOffset(config),height=config.bounds[1][0];
  const toLocal=point=>point.map((part,axis)=>part-offset[axis]);
  const localPoint=point=>inPixelCrop(toLocal(point),config.crop);
  const toLatLng=point=>coreToLatLng(toLocal(point),height);
  const showStatus=message=>{status.textContent=message;};
  const persist=()=>onState({...prefs});
  const current=()=>index.get(prefs.path);
  const placementTarget=()=>draft && placeDraftTarget(draft,prefs.mode);
  const previewTarget=(candidate=draft)=>candidate && (placeDraftTarget(candidate,prefs.mode)??candidate.entry?.locator??candidate.entry?.label?.at);
  const resolvedSymbol=()=>draft?.symbol && resolvePoiSymbol(draft.symbol,current()?.typeOf,draft.importance,index.defaults);
  const noteState=note=>`${note.typeOf || 'Place'} · ${statuses[note.status]}${note.record?.version===1?' · v1 record':''}`;

  function draw(){
    if(!draftLayer)return;
    draftLayer.clearLayers();
    const target=placeTargetGeometry(previewTarget());
    if(!target)return;
    if(target.cell){
      const {x,y,width,height}=target.cell;
      L.rectangle([toLatLng([x,y+height]),toLatLng([x+width,y])],{color:'#087aa6',dashArray:'4 3',weight:2,fillOpacity:.13,interactive:false}).addTo(draftLayer);
    }
    if(!localPoint(target.point))return;
    const marker=create('div','map-placement-preview');
    marker.classList.toggle('is-label',prefs.mode==='label');
    const position=placementTarget();
    const artwork=prefs.mode==='poi' && position && !target.cell?symbols[resolvedSymbol()]:null;
    if(artwork){const img=create('img');img.src=artwork.image;img.alt='';marker.append(img);}
    const showName=(prefs.mode==='label' && position) || (prefs.mode==='poi' &&
      (position?draft.label==='pin':!draft.entry?.locator && draft.entry?.label?.at));
    if(showName && current()){
      const name=create('span','map-place-name');name.dataset.importance=draft.importance;name.textContent=current().name;
      marker.append(name);marker.classList.toggle('has-artwork',Boolean(artwork));
    }
    const pane=map.getPane?.('taelgar-placement-draft')?'taelgar-placement-draft':undefined;
    L.marker(toLatLng(target.point),{keyboard:false,interactive:false,...(pane?{pane}:{}),
      icon:L.divIcon({className:'map-placement-preview-icon',html:marker,iconSize:[24,24],iconAnchor:[12,12]})}).addTo(draftLayer);
  }

  function paintQueue(){
    resultCount.textContent=`${matches.length} ${matches.length===1?'place':'places'}${skip.size?` · ${skip.size} skipped`:''}`;
    queue.replaceChildren();
    for(const note of matches.slice(0,queueLimit)){
      const row=button(queue,note.name,()=>void selectNote(note.id));
      row.title=note.id+' · '+noteState(note);
      row.setAttribute('aria-pressed',String(note.id===prefs.path));
      const path=create('small');path.textContent=note.id.split('/').slice(0,-1).join('/');row.append(path);
    }
    if(matches.length>queueLimit)button(queue,'Show more places',()=>{queueLimit+=60;paintQueue();});
  }

  function updateQueue(){
    const query=prefs.search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    matches=index.list().filter(note=>!skip.has(note.id) && (!prefs.folder || note.id.startsWith(prefs.folder+'/')) &&
      (!prefs.type || note.typeOf===prefs.type) && (!prefs.location || note.status===prefs.location) &&
      (!prefs.hideLocated || !note.hasV2Location) && (!prefs.missingLabel || !note.hasLabel) &&
      query.every(word=>note.search.includes(word)));
    paintQueue();
  }

  function refreshFilters(){
    const all=index.list();
    const paths=new Set();
    for(const note of all){
      const parts=note.id.split('/');parts.pop();
      for(let depth=1;depth<=parts.length;depth++)paths.add(parts.slice(0,depth).join('/'));
    }
    folders.replaceChildren(...[...paths].sort((a,b)=>a.localeCompare(b)).map(path=>option([path,path])));
    const types=[...new Set(all.map(note=>note.typeOf).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    if(prefs.type && !types.includes(prefs.type))types.push(prefs.type);
    options(type,[['','All place types'],...types.map(value=>[value,value])],prefs.type);
  }

  function redraw(){
    const note=current(),canEdit=Boolean(note && draft && guard && !loading && !busy),poi=prefs.mode==='poi';
    const target=placementTarget();
    const square=typeof target==='string' || (!target && prefs.precision!=='exact');
    selectedName.textContent=note?.name??'Choose a place';
    selectedPath.textContent=note?`${note.id} · ${noteState(note)}`:'';
    mode.disabled=precision.disabled=!canEdit;
    appearance.hidden=prefs.mode==='location' || !draft;
    symbol.parentElement.hidden=labelAppearance.parentElement.hidden=symbolStatus.hidden=!poi;
    labelAppearance.disabled=importance.disabled=!canEdit;
    symbol.disabled=!canEdit || square;
    if(draft){
      symbol.value=square?'':draft.symbol;
      const labels=[['','No label'],['pin','At the POI']];
      if(draft.entry?.label?.at)labels.push(['separate','Keep separate label position']);
      options(labelAppearance,labels,draft.label);importance.value=draft.importance;
    }
    const resolved=!square && resolvedSymbol();
    preview.hidden=!resolved;
    if(resolved){preview.src=symbols[resolved].image;preview.alt=mapSymbol(resolved).label;}
    symbolStatus.textContent=!poi?'':square?'Square labels use the square center. Pick an exact point to use a symbol.':
      draft?.symbol==='auto'?(index.defaultsIssue??(resolved?`Auto uses ${mapSymbol(resolved).label}`:'No automatic symbol for this place type')):'';
    const changed=draft && Object.keys(placeDraftChanges(draft,prefs.mode)).length>0;
    save.disabled=saveNext.disabled=!canEdit || !changed || conflicted || !map;
    skipButton.disabled=busy || loading || (!note && !matches.length);
    skipButton.textContent=note?'Skip':'Next';
    back.disabled=busy || !history.some(path=>index.get(path));
    goTo.hidden=!map || !previewTarget();
    goTo.disabled=busy;
    reload.hidden=!note || !conflicted;
    reload.disabled=busy || loading;
    canvas.classList.toggle('map-placing-feature',canEdit);
    draw();
  }

  function prompt(){
    const target=placeDraftTarget(draft,prefs.mode);
    showStatus(target?`${placeTargetText(target)} · Click the map to move${prefs.mode==='label'?' the label':' the position'}.`:
      `Click the map to place ${prefs.mode==='label'?'the label':prefs.mode==='location'?'the location':'the POI'}.`);
  }

  function revealSavedPosition(){
    const target=placeTargetGeometry(previewTarget({...draft,target:null}));
    if(!map || !target || !localPoint(target.point))return;
    const latlng=toLatLng(target.point);
    if(!map.getBounds().contains(latlng))map.panTo(latlng,{animate:false});
  }

  async function selectNote(path,{remember=true,reload:force=false,reveal=false}={}){
    if(disposed || busy)return;
    if(!force && path===prefs.path && guard){if(reveal)revealSavedPosition();return;}
    if(remember && prefs.path && prefs.path!==path)history.push(prefs.path);
    const request=++sequence;
    prefs.path=path;guard=draft=null;conflicted=false;loading=Boolean(path);paintQueue();redraw();persist();
    if(!path){showStatus('Choose a place from the list or map.');return;}
    showStatus('Reading place note…');
    try{
      const text=await readMapNote(app,path);
      if(disposed || request!==sequence)return;
      guard=captureMapRecord(text);draft=newPlaceDraft(guard);prompt();
      if(reveal)revealSavedPosition();
    }catch(error){if(!disposed && request===sequence){conflicted=true;showStatus(error.message);}}
    finally{if(!disposed && request===sequence){loading=false;redraw();}}
  }

  function nextNote(){
    const selected=current();
    if(!selected)return matches[0];
    const position=matches.findIndex(note=>note.id===selected.id);
    return position>=0?matches[position+1]:matches.find(note=>comparePlaceNotes(note,selected)>0);
  }

  async function advance(skipping){
    const next=nextNote();
    if(skipping && prefs.path){skip.add(prefs.path);updateQueue();}
    if(!next){showStatus('End of the matching places. Use Back or choose another place.');redraw();return;}
    await selectNote(next.id);
  }

  async function goBack(){
    let path;
    while(history.length && !index.get(path=history.pop()))path=null;
    if(path)await selectNote(path,{remember:false});
  }

  async function commit(advanceAfter){
    if(save.disabled)return;
    const note=current(),pendingGuard=guard,changes=placeDraftChanges(draft,prefs.mode);
    const next=advanceAfter?nextNote():null;
    busy=true;redraw();showStatus('Saving '+note.name+'…');
    try{
      const result=await writeMapNote(app,note.id,text=>{
        if(disposed)throw new Error('The placement view closed before Save.');
        return patchWorldLocation(text,pendingGuard,changes);
      });
      await index.refreshNote(note.file,result.text);
      if(disposed)return;
      busy=false;guard=result.guard;draft=newPlaceDraft(guard);redraw();
      if(next)await selectNote(next.id);
      else showStatus(`Saved ${note.name}.${advanceAfter?' End of the matching places.':''}`);
    }catch(error){
      if(!disposed){conflicted=/changed|disagree|moved|deleted/i.test(error.message);showStatus(error.message);}
    }finally{busy=false;if(!disposed)redraw();}
  }

  function pick(event){
    if(!draft || busy || loading || !current() || canvas.classList.contains('map-measuring') || canvas.classList.contains('map-tool-drawing'))return;
    try{
      const target=mapClickLocator(event.latlng,config,prefs.precision);
      if(prefs.mode==='location' && typeof target==='string' && draft.entry?.symbol)
        throw new Error('This place has a symbol at its exact pin. Use POI mode to move it to a square and remove the symbol.');
      draft.target=target;
      showStatus(`${placeTargetText(draft.target)} · Unsaved`);redraw();
    }catch(error){showStatus(error.message);}
  }

  function rememberCamera(){
    const {lat,lng}=map.getCenter(),zoom=map.getZoom();prefs.camera={center:[lat,lng],zoom};persist();
  }

  const unmount=mountMap(figure,{allowSketch:false,latitude:true,tools:{editable:false},
    openPlace:path=>void selectNote(path),openRegionNote:note=>void app.workspace.openLinkText(note,sourcePath,false),
    decorate:context=>{
      ({L,map}=context);
      const pane=map.createPane?.('taelgar-placement-draft');
      if(pane){pane.style.zIndex='630';pane.style.pointerEvents='none';}
      draftLayer=L.layerGroup().addTo(map);map.on('click',pick);
      return ()=>{map.off('click',pick);map.off('moveend zoomend',rememberCamera);draftLayer.remove();};
    }});
  if(map){
    const saved=prefs.camera;
    if(saved?.center?.length===2 && saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom))map.setView(saved.center,saved.zoom,{animate:false});
    else if(initialCrop)map.fitBounds(cropBounds(initialCrop,height),{animate:false});
    map.on('moveend zoomend',rememberCamera);
  }

  const unsubscribe=index.subscribe(()=>{
    unmount.updatePlaces?.(index.features());refreshFilters();updateQueue();redraw();
  });
  for(const [field,key,event] of [[folder,'folder','change'],[search,'search','input'],[type,'type','change'],[location,'location','change'],[missingLabel,'missingLabel','change'],[hideLocated,'hideLocated','change']]){
    field.addEventListener(event,()=>{
      prefs[key]=field.type==='checkbox'?field.checked:field===folder?field.value.trim().replace(/^\/+|\/+$/g,''):field.value;
      queueLimit=60;updateQueue();redraw();persist();
    });
  }
  mode.addEventListener('change',()=>{prefs.mode=mode.value;draft=newPlaceDraft(guard);prompt();redraw();persist();});
  precision.addEventListener('change',()=>{prefs.precision=precision.value;redraw();persist();});
  for(const [field,key] of [[symbol,'symbol'],[labelAppearance,'label'],[importance,'importance']]){
    field.addEventListener('change',()=>{draft[key]=field.value;showStatus('Appearance changes · Unsaved');redraw();});
  }
  frame.addEventListener('keydown',event=>{
    if(event.key==='Enter' && (event.ctrlKey || event.metaKey) && !saveNext.disabled){event.preventDefault();event.stopPropagation();void commit(true);}
  });
  refreshFilters();updateQueue();redraw();void selectNote(index.get(prefs.path)?prefs.path:null,{remember:false,reveal:revealPosition});

  return {selectNote,dispose(){disposed=true;sequence++;unsubscribe();unmount();frame.remove();root.classList.remove('taelgar-placement-view');}};
}
