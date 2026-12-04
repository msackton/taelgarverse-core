import {defaultMapStyle,labelAppearance,pinHeight,screenSquarePixels} from '../../../src/map-style.mjs';
import {styleMapLabel} from '../../../src/browser/map-label-style.mjs';
import {pinLabelOffset} from '../../../src/browser/map-place-layout.mjs';
import {localImageTiles} from './local-image-tiles.mjs';
import {mountMap} from '../../../src/browser/map-view.mjs';
import {captureMapRecord,patchWorldLocation} from '../../../src/map-locator-record.mjs';
import {resolvePoiSymbol} from '../../../src/map-place.mjs';
import {worldToImage,rectCorners} from '../../../src/map-registration.mjs';
import {coreToLatLng,cropBounds,worldPointInMap} from '../../../src/map-core.mjs';
import {MAP_IMPORTANCE} from '../../../src/map-importance.mjs';
import {MAP_SYMBOLS,mapSymbol} from '../../../src/map-symbols.mjs';
import symbols from '../../../src/map-symbols.json' with {type:'json'};
import {readMapNote,writeMapNote} from './persistence.mjs';
import {endName,endTargets,incompletePlaceDraft,mapClickLocator,newPlaceDraft,placeDraftChanges,placeDraftTarget,placeTargetGeometry,placeTargetText} from './place-draft.mjs';

const defaults={folder:'Gazetteer',search:'',type:'',show:'v2-block',checkOnly:false,location:'',advanced:false,target:'position',precision:'exact',path:null};
const statuses={missing:'No confirmed location',approximate:'Approximate location',exact:'Exact location',endpoints:'Route endpoints'};
const targets=[['position','Geographic position'],['label','Separate name position']];
const precisions=[['exact','Exact point'],['grid','24-mile square'],['fine','6-mile square']];
const symbolOptions=[['','Hidden'],['auto','Auto'],...MAP_SYMBOLS.map(item=>[item.value,item.label])];
const names=[['','Hidden'],['pin','At geographic position'],['separate','At separate position']];
const showChoices=[['v2-block','Needs a v2 block'],['all','All places'],['location','Without a geographic position'],
  ['missing-endpoints','Missing endpoint positions'],
  ['pin','Without a map pin'],['label','Without a map name'],['v2-location','Without a v2 geographic position']];

function placementPreferences(settings={}){
  const {mode,missingLabel,hideLocated,...saved}=settings;
  const legacyShow=hideLocated?(missingLabel?'v2-location-and-label':'v2-location'):
    missingLabel?'label':saved.location?'all':undefined;
  return {...defaults,...(legacyShow?{show:legacyShow}:{}),...(mode==='label'?{target:'label'}:{}),...saved};
}

function locationStatus(note){
  const legacyEndpoints=note.record?.version===1 && ['road','waterway'].includes(note.typeOf) &&
    note.record.locations.some(entry=>entry.map==='world');
  if(!note.entry?.locator && (note.entry?.endpoints?.length || legacyEndpoints))return 'endpoints';
  return note.status;
}

function matchesShow(note,show,index){
  const located=note.entry?.locator || note.endpoints?.some(end=>end.locator);
  switch(show){
    case 'v2-block':return note.record?.version!==2;
    case 'missing-endpoints':return note.endpoints?.some(end=>!end.locator);
    case 'location':return !located;
    case 'v2-location':return note.record?.version!==2 || !located;
    case 'v2-location-and-label':return (note.record?.version!==2 || !located) && !note.hasLabel;
    case 'label':return !note.hasLabel;
    case 'pin':return !resolvePoiSymbol(note.entry?.symbol,note.typeOf,note.entry?.importance,index.defaults);
    default:return true;
  }
}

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

export function mountPlacePlacement(root,{app,index,config,initialCrop,settings,onState,skip=new Set(),history=[],revealPosition=false}){
  const doc=root.ownerDocument,{create,option,options,select,input,button}=controls(doc);
  const prefs=placementPreferences(settings);
  const readiness=index.ready();
  const frame=create('div','map-placement'),panel=create('div','map-placement-sidebar');
  const filters=create('section','map-placement-filters');panel.append(filters);
  const folder=input(filters,'Folder','text',prefs.folder);
  folder.placeholder='Entire vault';folder.setAttribute('list','taelgar-place-folders');
  const folders=create('datalist');folders.id='taelgar-place-folders';filters.append(folders);
  const type=select(filters,'Place type',[],prefs.type);
  const search=input(filters,'Name or alias','search',prefs.search);
  const shows=prefs.show==='v2-location-and-label'?[...showChoices,[prefs.show,'Without a v2 geographic position and map name']]:showChoices;
  const show=select(filters,'Show',shows,prefs.show);
  const checkOnly=input(filters,'Check status only','checkbox',prefs.checkOnly);
  const advanced=create('details','map-placement-advanced'),filterTitle=create('summary');
  filterTitle.textContent='Advanced filters';advanced.open=prefs.advanced;advanced.append(filterTitle);filters.append(advanced);
  const location=select(advanced,'Location status',[['','Any status'],...Object.entries(statuses)],prefs.location);
  const resultCount=create('small');filters.append(resultCount);
  const places=select(filters,'Place',[],'');
  const edit=create('section','map-placement-edit'),selectedName=create('strong'),selectedPath=create('small');edit.append(selectedName,selectedPath);
  const targetChoice=select(edit,'Edit target',targets,prefs.target);
  const precision=select(edit,'Position precision',precisions,prefs.precision);
  const savedPosition=create('small','map-placement-position'),pendingPosition=create('small','map-placement-position');
  const endSummary=create('div','map-placement-endpoints');
  edit.append(endSummary,savedPosition,pendingPosition);
  const appearance=create('div','map-placement-appearance');edit.append(appearance);
  const symbol=select(appearance,'Map pin',symbolOptions,'auto');
  const preview=create('img','map-placement-symbol');preview.alt='';preview.hidden=true;symbol.parentElement.append(preview);
  const labelSelect=select(appearance,'Map name',names,'');
  const angle=input(appearance,'Name angle','range','0'),angleValue=create('output');
  angle.min='-90';angle.max='90';angle.step='1';angle.setAttribute('aria-label','Name angle');
  angle.parentElement.append(angleValue);
  const importance=select(appearance,'Importance',MAP_IMPORTANCE.map(item=>[item.value,item.label]),'local');
  const symbolStatus=create('small');appearance.append(symbolStatus);
  const status=create('div','map-placement-status');status.setAttribute('role','status');edit.append(status);
  const actions=create('div','map-placement-actions');edit.append(actions);panel.append(edit);
  const back=button(actions,'Back',()=>void goBack());
  const next=button(actions,'Next',()=>void advance(false));
  const skipButton=button(actions,'Skip',()=>void advance(true));
  const goTo=button(actions,'Go to position',()=>{
    const target=placeTargetGeometry(visibleTarget());
    if(!target || !map)return;
    if(localPoint(target.point))map.setView(toLatLng(target.point),Math.max(0,map.getZoom()),{animate:false});
    else showStatus('This position lies outside the loaded map.');
  });
  const reload=button(actions,'Reload place note',()=>void selectNote(prefs.path,{remember:false,reload:true}));
  const save=button(actions,'Save',()=>void commit(false));
  const saveNext=button(actions,'Save & Next',()=>void commit(true));
  const discard=button(actions,'Discard draft',()=>{
    if(!hasDraftEdits() || busy)return;
    draft={...initialDraft};redraw();showStatus(conflicted?'Draft discarded. Reload the place note to continue.':'Draft discarded. '+nextClick());
  });
  saveNext.title='Save & Next (Ctrl or Command + Enter)';
  saveNext.setAttribute('aria-keyshortcuts','Control+Enter Meta+Enter');

  const figure=create('figure','leaflet-map map-placement-figure');
  const canvas=create('div','map-canvas'),caption=create('figcaption'),mapStatus=create('span','map-status');
  canvas.setAttribute('role','region');canvas.setAttribute('aria-label','Taelgar placement map');canvas.tabIndex=0;
  mapStatus.setAttribute('role','status');caption.append(mapStatus);figure.append(canvas,caption);frame.append(panel,figure);
  root.classList.add('taelgar-placement-view');
  root.replaceChildren(frame);
  let lastFeatures=index.features(),mapStyle=index.style??defaultMapStyle;
  figure.dataset.map=JSON.stringify({...config,mapStyle,places:lastFeatures});

  let disposed=false,busy=false,loading=false,conflicted=false,sequence=0,guard,draft,initialDraft,map,L,draftLayer;
  let savedOrder,filterRevision=0;
  let matches=[],queueKey,facetKey,folderKey,typeKey,draftKey;
  const height=config.bounds[1][0];
  const toLocal=point=>worldToImage(config,point);
  const localPoint=point=>worldPointInMap(config,point);
  const toLatLng=point=>coreToLatLng(toLocal(point),height);
  const showStatus=message=>{status.textContent=message;};
  const persist=()=>onState({...prefs});
  const current=()=>index.get(prefs.path);
  const placementTarget=()=>draft && placeDraftTarget(draft,prefs.target);
  const visibleTarget=()=>draft?.endpoints?placementTarget():placementTarget()??draft?.entry?.locator??draft?.entry?.label?.at;
  const resolvedSymbol=()=>draft?.symbol && resolvePoiSymbol(draft.symbol,current()?.typeOf,draft.importance,index.defaults);
  const noteState=note=>`${note.typeOf || 'Place'} · ${statuses[locationStatus(note)]}${note.record?.version===1?' · v1 record':''}`;

  function resetDraft({lookupOnly=false,newSelection=false}={}){
    initialDraft=newPlaceDraft(guard,{lookupOnly});draft={...initialDraft};
    const ends=draft.endpoints;
    let choices=targets;
    if(ends){
      const order=ends[0].role==='outlet'?[1,0]:[0,1];
      choices=order.map(i=>[endTargets[i],[endName(ends[i],i),ends[i].feature].filter(Boolean).join(' · ')]);
      choices.push(...targets.filter(([key])=>key==='label' || draft.entry?.locator));
      if(newSelection || !choices.some(([key])=>key===prefs.target)){
        const i=order.find(i=>!ends[i].locator)??order[0];
        prefs.target=endTargets[i];
      }
    }else if(!targets.some(([key])=>key===prefs.target))prefs.target='position';
    options(targetChoice,choices,prefs.target);
    options(labelSelect,ends && !draft.entry?.locator?names.filter(([key])=>key!=='pin'):names,draft.label);
    persist();
  }

  function hasDraftEdits(){
    return Boolean(draft && (draft.position || draft.labelAt || Object.keys(draft.endpointLocators).length || draft.symbol!==initialDraft.symbol ||
      draft.angle!==initialDraft.angle || draft.label!==initialDraft.label || draft.importance!==initialDraft.importance));
  }

  function canLeaveDraft(){
    if(busy)return false;
    if(!hasDraftEdits())return true;
    showStatus('Save or discard the draft before leaving this place.');
    return false;
  }

  function draw(){
    if(!draftLayer)return;
    const position=placementTarget();
    const target=placeTargetGeometry(position);
    const placingLabel=prefs.target==='label';
    const art=target && prefs.target==='position' && !target.cell?resolvedSymbol():null;
    const showName=target && (placingLabel?draft.label==='separate':prefs.target==='position' && draft.label==='pin');
    const noteName=showName?current()?.name:null;
    unmount?.setPreviewLabel?.(placingLabel && noteName?prefs.path:null);
    const ends=draft?.endpoints?.map((end,i)=>[endName(end,i),placeDraftTarget(draft,endTargets[i])]);
    const squarePx=screenSquarePixels(map,config.registration);
    const key=JSON.stringify([squarePx,current()?.typeOf,position,prefs.target,art,noteName,draft?.importance,draft?.angle,ends]);
    if(key===draftKey)return;
    draftKey=key;draftLayer.clearLayers();
    for(const [i,[name,locator]] of (ends??[]).entries()){
      if(locator)drawTarget(placeTargetGeometry(locator),{end:name,active:prefs.target===endTargets[i]});
    }
    if(target && !endTargets.includes(prefs.target))drawTarget(target,{placingLabel,art,noteName,squarePx});
  }

  function drawTarget(target,{end,active,placingLabel=false,art,noteName,squarePx}){
    const color=end && !active?'#795231':'#087aa6';
    if(target.cell){
      const {x,y,width,height}=target.cell;
      const style={color,dashArray:'4 3',weight:2,fillOpacity:.13,interactive:false};
      const layer=config.registration?L.polygon(rectCorners(target.cell).map(toLatLng),style):
        L.rectangle([toLatLng([x,y+height]),toLatLng([x+width,y])],style);
      layer.addTo(draftLayer);
    }
    if(!localPoint(target.point))return;
    const marker=create('div','map-placement-preview');
    marker.classList.toggle('is-label',placingLabel);
    if(end){
      marker.style.borderColor=color;
      const caption=create('span','map-placement-end-name');caption.textContent=end;
      marker.append(caption);
    }
    const artwork=art?symbols[art]:null;
    const height=artwork?pinHeight(mapStyle.pins,squarePx,art):0;
    const width=artwork?height*artwork.width/artwork.height:0;
    if(artwork){
      const img=create('img');img.src=artwork.image;img.alt='';
      img.style.width=width+'px';img.style.height=height+'px';marker.append(img);
    }
    if(noteName){
      const name=create('span','map-place-name');name.dataset.importance=draft.importance;name.textContent=noteName;
      if(placingLabel)name.style.setProperty('--map-label-angle',draft.angle+'deg');
      const lettering=labelAppearance(mapStyle,draft.importance,current()?.typeOf);
      styleMapLabel(name,lettering);
      if(artwork){
        const {pinGapPx,preferredSides,clearancePx}=mapStyle.placement;
        const {dx,dy,anchorX,anchorY}=pinLabelOffset(preferredSides[0],width,height,pinGapPx,lettering.halo.outsetPx+clearancePx);
        name.style.left=`calc(50% + ${dx}px)`;name.style.top=`calc(50% + ${dy}px)`;
        name.style.transform=`translate(${-100*anchorX}%, ${-100*anchorY}%)`;
      }
      marker.append(name);
    }
    const pane=map.getPane?.('taelgar-placement-draft')?'taelgar-placement-draft':undefined;
    L.marker(toLatLng(target.point),{keyboard:false,interactive:false,...(pane?{pane}:{}),
      icon:L.divIcon({className:'map-placement-preview-icon',html:marker,iconSize:[24,24],iconAnchor:[12,12]})}).addTo(draftLayer);
  }

  function paintQueue(){
    resultCount.textContent=index.initializing?'Loading places…':`${matches.length} ${matches.length===1?'place':'places'}${skip.size?` · ${skip.size} skipped`:''}`;
    const selected=current(),outside=selected && !matches.some(note=>note.id===selected.id)?selected:null;
    const key=JSON.stringify([index.initializing===true,outside?.id,outside?.name,matches.map(note=>[note.id,note.name])]);
    if(key!==queueKey){
      queueKey=key;
      const counts=new Map();
      for(const note of matches)counts.set(note.name,(counts.get(note.name)??0)+1);
      const matchesOptions=matches.map(note=>[note.id,counts.get(note.name)>1?`${note.name} · ${note.id}`:note.name]);
      const outsideOption=outside?[[outside.id,`${outside.name} · Selected outside filters`]]:[];
      options(places,[['',index.initializing?'Loading places…':'Choose a place'],...outsideOption,...matchesOptions],prefs.path??'');
    }
    if(places.value!==(prefs.path??''))places.value=prefs.path??'';
  }

  const inFolder=note=>!prefs.folder || note.id.startsWith(prefs.folder+'/');

  function updateQueue(){
    const query=prefs.search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    matches=index.list().filter(note=>!skip.has(note.id) && inFolder(note) &&
      (!prefs.type || note.typeOf===prefs.type) && (!prefs.location || locationStatus(note)===prefs.location) &&
      (!prefs.checkOnly || note.needsCheck) && matchesShow(note,prefs.show,index) &&
      query.every(word=>note.search.includes(word)));
    paintQueue();
  }

  function refreshFilters(){
    const all=index.list();
    const facets=JSON.stringify([index.initializing===true,all.map(note=>[note.id,note.typeOf])]);
    if(facets===facetKey)return;
    facetKey=facets;
    const paths=new Set();
    for(const note of all){
      const parts=note.id.split('/');parts.pop();
      for(let depth=1;depth<=parts.length;depth++)paths.add(parts.slice(0,depth).join('/'));
    }
    const folderValues=[...paths].sort((a,b)=>a.localeCompare(b)),foldersSignature=JSON.stringify(folderValues);
    if(foldersSignature!==folderKey){folderKey=foldersSignature;folders.replaceChildren(...folderValues.map(path=>option([path,path])));}
    if(refreshTypes())persist();
  }

  function refreshTypes(){
    const previous=prefs.type;
    const types=[...new Set(index.list().filter(inFolder).map(note=>note.typeOf).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    if(prefs.type && !types.includes(prefs.type)){
      if(index.initializing)types.push(prefs.type);else prefs.type='';
    }
    const signature=JSON.stringify(types);
    if(signature!==typeKey){typeKey=signature;options(type,[['','All place types'],...types.map(value=>[value,value])],prefs.type);}
    else if(type.value!==prefs.type)type.value=prefs.type;
    return prefs.type!==previous;
  }

  function redraw(){
    const note=current(),canEdit=Boolean(note && draft && guard && !loading && !busy);
    const editingEnd=endTargets.includes(prefs.target);
    const targetName=prefs.target==='label'?'name position':'geographic position';
    const saved=prefs.target==='label'?draft?.entry?.label?.at:draft?.entry?.locator;
    const pending=prefs.target==='label'?draft?.labelAt:draft?.position;
    const otherPending=prefs.target==='label'?draft?.position:draft?.labelAt;
    const geographic=draft && placeDraftTarget(draft,'position');
    const square=typeof geographic==='string' || (!geographic && prefs.target==='position' && prefs.precision!=='exact');
    const changes=draft?placeDraftChanges(draft):{};
    selectedName.textContent=note?.name??'Choose a place';
    selectedPath.textContent=note?`${note.id} · ${noteState(note)}`:'';
    targetChoice.disabled=precision.disabled=!canEdit;
    appearance.hidden=!draft;
    savedPosition.hidden=!draft || editingEnd;
    endSummary.hidden=!draft?.endpoints;
    if(draft?.endpoints){
      const rows=draft.endpoints.map((end,i)=>{
        const row=create('small','map-placement-position');
        const pending=draft.endpointLocators[i];
        row.textContent=[endName(end,i),end.feature,end.locator?placeTargetText(end.locator):'No saved position',
          pending?'Pending '+placeTargetText(pending):null].filter(Boolean).join(' · ');
        return row;
      });
      endSummary.replaceChildren(...rows);
    }
    savedPosition.textContent=`Saved ${targetName} · ${saved?placeTargetText(saved):'None'}`;
    pendingPosition.textContent=[!editingEnd && pending?`Pending ${targetName} · ${placeTargetText(pending)}`:'',
      otherPending?`Pending ${prefs.target==='label'?'geographic':'name'} position · ${placeTargetText(otherPending)}`:'',
      ('symbol' in changes || ('label' in changes && !draft.labelAt) || 'importance' in changes)?'Pending appearance changes':''].filter(Boolean).join(' · ');
    pendingPosition.hidden=!pendingPosition.textContent;
    labelSelect.disabled=importance.disabled=!canEdit;
    angle.parentElement.hidden=prefs.target!=='label' || !draft;
    angle.disabled=!canEdit;
    const hasPinControls=!draft?.endpoints || Boolean(geographic);
    symbol.parentElement.hidden=!hasPinControls;
    symbolStatus.hidden=!hasPinControls;
    symbol.disabled=!canEdit || square || !hasPinControls;
    if(draft){
      symbol.value=square?'':draft.symbol;
      labelSelect.value=draft.label;importance.value=draft.importance;
      angle.value=String(draft.angle);angleValue.textContent=draft.angle+'°';
      angle.setAttribute('aria-valuetext',angleValue.textContent);
    }
    const resolved=!square && resolvedSymbol();
    preview.hidden=!resolved;
    if(resolved){
      if(preview.src!==symbols[resolved].image)preview.src=symbols[resolved].image;
      preview.alt=mapSymbol(resolved).label;
    }
    symbolStatus.textContent=square?(draft?.entry?.symbol?'Saving this square will hide the map pin.':'Square positions can show a name at the center. Map pins require an exact point.'):
      draft?.symbol==='auto'?(index.defaultsIssue??(resolved?`Auto uses ${mapSymbol(resolved).label}${geographic?'':' once an exact geographic position is set'}`:'No automatic symbol for this place type')):'';
    const changed=Object.keys(changes).length>0;
    const incomplete=draft && incompletePlaceDraft(draft),dirty=hasDraftEdits();
    save.disabled=saveNext.disabled=!canEdit || !changed || incomplete || conflicted || !map;
    next.disabled=busy || loading || dirty || !nextNote();
    skipButton.disabled=busy || loading || dirty || (!note && !matches.length);
    back.disabled=busy || loading || dirty || !history.some(path=>index.get(path));
    places.disabled=busy || dirty;
    for(const field of [next,skipButton,back,places])field.title=dirty?'Save or discard the draft before leaving this place.':'';
    discard.hidden=!dirty;
    discard.disabled=busy;
    goTo.hidden=!map || !visibleTarget();
    goTo.disabled=busy;
    reload.hidden=!note || !conflicted;
    reload.disabled=busy || loading || dirty;
    canvas.classList.toggle('map-placing-feature',canEdit);
    draw();
  }

  function nextClick(){
    const i=endTargets.indexOf(prefs.target);
    if(i>=0 && draft?.endpoints)return 'The next map click places '+endName(draft.endpoints[i],i).toLowerCase()+'.';
    return prefs.target==='label'?'The next map click sets the separate name position and displays the name there.':
      'The next map click sets the geographic position.';
  }

  function prompt(){
    const lookupOnly=prefs.target==='position' && !draft.symbol && !draft.label;
    const parked=draft.labelAt && draft.label!=='separate';
    showStatus([nextClick(),lookupOnly?'The map pin and name are hidden.':null,
      parked?'The draft name position is kept here until you choose At separate position.':null].filter(Boolean).join(' '));
  }

  function revealSavedPosition(){
    if(draft?.endpoints && map){
      const points=draft.endpoints.map(end=>placeTargetGeometry(end.locator)?.point).filter(point=>point && localPoint(point)).map(toLatLng);
      if(points.length){
        if(points.every(point=>map.getBounds().contains(point)))return;
        if(points.length===2)map.fitBounds(points,{padding:[24,24],maxZoom:Math.max(0,map.getZoom()),animate:false});
        else map.panTo(points[0],{animate:false});
        return;
      }
    }
    const target=placeTargetGeometry(initialDraft && (placeDraftTarget(initialDraft,prefs.target)??initialDraft.entry?.locator??initialDraft.entry?.label?.at));
    if(!map || !target || !localPoint(target.point))return;
    const latlng=toLatLng(target.point);
    if(!map.getBounds().contains(latlng))map.panTo(latlng,{animate:false});
  }

  async function selectNote(path,{remember=true,reload:force=false,reveal=false,lookupOnly=false}={}){
    if(disposed || busy)return;
    if(!force && path===prefs.path && guard){if(reveal)revealSavedPosition();return;}
    if(!canLeaveDraft()){paintQueue();return;}
    const newSelection=path!==prefs.path;
    if(remember && prefs.path && newSelection)history.push(prefs.path);
    const request=++sequence;
    if(path!==prefs.path)savedOrder=null;
    prefs.path=path;guard=draft=initialDraft=null;conflicted=false;loading=Boolean(path);paintQueue();redraw();persist();
    if(!path){showStatus('Choose a place from the list or map.');return;}
    showStatus('Reading place note…');
    try{
      if(!index.get(path) && !await index.ensure(path))throw new Error('This place is no longer available.');
      const text=await readMapNote(app,path);
      if(disposed || request!==sequence)return;
      guard=captureMapRecord(text);resetDraft({lookupOnly,newSelection:newSelection || reveal});prompt();
      if(reveal || (newSelection && draft.endpoints))revealSavedPosition();
    }catch(error){if(!disposed && request===sequence){conflicted=true;showStatus(error.message);}}
    finally{if(!disposed && request===sequence){loading=false;redraw();}}
  }

  function nextNote(){
    const selected=current();
    if(!selected)return matches[0];
    const position=matches.findIndex(note=>note.id===selected.id);
    if(position>=0)return matches[position+1];
    if(savedOrder?.id===selected.id)return matches.find(note=>note.id===savedOrder.next);
    return matches[0];
  }

  async function advance(skipping){
    if(!canLeaveDraft())return;
    const next=nextNote();
    if(skipping && prefs.path){skip.add(prefs.path);updateQueue();}
    if(!next){showStatus('End of the matching places. Use Back or choose another place.');redraw();return;}
    await selectNote(next.id);
  }

  async function goBack(){
    if(!canLeaveDraft())return;
    let path;
    while(history.length && !index.get(path=history.pop()))path=null;
    if(path)await selectNote(path,{remember:false});
  }

  async function commit(advanceAfter){
    if(save.disabled)return;
    const note=current(),pendingGuard=guard,changes=placeDraftChanges(draft);
    const following=nextNote(),revision=filterRevision;
    busy=true;redraw();showStatus('Saving '+note.name+'…');
    try{
      const result=await writeMapNote(app,note.id,text=>{
        if(disposed)throw new Error('The placement view closed before Save.');
        return patchWorldLocation(text,pendingGuard,changes);
      });
      await index.refreshNote(note.file,result.text);
      if(disposed)return;
      if(revision===filterRevision)savedOrder={id:note.id,next:following?.id??null};
      busy=false;guard=result.guard;resetDraft();redraw();
      const followingMatch=advanceAfter?nextNote():null;
      if(followingMatch)await selectNote(followingMatch.id);
      else showStatus(`Saved ${note.name}.${advanceAfter?' End of the matching places.':''}`);
    }catch(error){
      if(!disposed){conflicted=/changed|disagree|moved|deleted/i.test(error.message);showStatus(error.message);}
    }finally{busy=false;if(!disposed)redraw();}
  }

  function pick(event){
    if(!draft || busy || loading || !current() || canvas.classList.contains('map-measuring') || canvas.classList.contains('map-tool-drawing'))return;
    try{
      const target=mapClickLocator(event.latlng,config,prefs.precision);
      const i=endTargets.indexOf(prefs.target);
      if(prefs.target==='label'){draft.labelAt=target;draft.label='separate';}
      else if(i>=0 && draft.endpoints)draft.endpointLocators={...draft.endpointLocators,[i]:target};
      else draft.position=target;
      prompt();redraw();
    }catch(error){showStatus(error.message);}
  }

  function rememberCamera(){
    const {lat,lng}=map.getCenter(),zoom=map.getZoom();prefs.camera={center:[lat,lng],zoom};persist();
  }

  const unmount=mountMap(figure,{latitude:true,imageTiles:localImageTiles,tools:{editable:false},
    openPlace:path=>void selectNote(path),
    decorate:context=>{
      ({L,map}=context);
      const pane=map.createPane?.('taelgar-placement-draft');
      if(pane){pane.style.zIndex='630';pane.style.pointerEvents='none';}
      draftLayer=L.layerGroup().addTo(map);map.on('click',pick);
      return ()=>{map.off('click',pick);map.off('zoomend',draw);map.off('moveend zoomend',rememberCamera);draftLayer.remove();};
    }});
  if(map){
    const saved=prefs.camera;
    if(saved?.center?.length===2 && saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom))map.setView(saved.center,saved.zoom,{animate:false});
    else if(initialCrop)map.fitBounds(cropBounds(initialCrop,height),{animate:false});
    map.on('moveend zoomend',rememberCamera);map.on('zoomend',draw);
  }

  const unsubscribe=index.subscribe(()=>{
    const features=index.features();
    const style=index.style??defaultMapStyle;
    if(style!==mapStyle || features!==lastFeatures){
      if(style!==mapStyle)draftKey=undefined;
      lastFeatures=features;mapStyle=style;unmount.updatePlaces?.(features,style);
    }
    refreshFilters();updateQueue();redraw();
  });
  for(const [field,key,event] of [[folder,'folder','change'],[search,'search','input'],[type,'type','change'],[location,'location','change'],[show,'show','change'],[checkOnly,'checkOnly','change']]){
    field.addEventListener(event,()=>{
      let value=field===checkOnly?field.checked:field.value;
      if(field===folder)value=value.trim().replace(/^\/+|\/+$/g,'');
      if(value!==prefs[key]){filterRevision++;savedOrder=null;}
      prefs[key]=value;
      if(field===folder)refreshTypes();
      updateQueue();redraw();persist();
    });
  }
  search.addEventListener('keydown',event=>{
    if(event.key!=='Enter' || event.ctrlKey || event.metaKey)return;
    event.preventDefault();
    if(matches.length===1)void selectNote(matches[0].id);else places.focus();
  });
  places.addEventListener('change',()=>void selectNote(places.value||null));
  advanced.addEventListener('toggle',()=>{prefs.advanced=advanced.open;persist();});
  targetChoice.addEventListener('change',()=>{prefs.target=targetChoice.value;prompt();redraw();persist();});
  precision.addEventListener('change',()=>{prefs.precision=precision.value;redraw();persist();});
  angle.addEventListener('input',()=>{
    draft.angle=Number(angle.value);draft.label='separate';prompt();redraw();
  });
  for(const [field,key] of [[symbol,'symbol'],[labelSelect,'label'],[importance,'importance']]){
    field.addEventListener('change',()=>{
      draft[key]=field.value;
      if(key==='label' && incompletePlaceDraft(draft)){
        prefs.target=draft.label==='separate'?'label':'position';targetChoice.value=prefs.target;persist();
      }
      prompt();redraw();
    });
  }
  frame.addEventListener('keydown',event=>{
    if(event.key==='Enter' && (event.ctrlKey || event.metaKey) && !saveNext.disabled){event.preventDefault();event.stopPropagation();void commit(true);}
  });
  refreshFilters();updateQueue();redraw();
  const selection={remember:false,reveal:revealPosition,lookupOnly:settings?.mode==='location'};
  if(index.initializing){
    const requested=prefs.path,request=sequence;
    const relevant=()=>!disposed && sequence===request && prefs.path===requested;
    showStatus('Loading places…');
    if(requested)void index.ensure(requested).then(note=>{
      if(note && relevant())void selectNote(requested,selection);
    },()=>{});
    void readiness.then(()=>{
      if(relevant())void selectNote(index.get(requested)?requested:null,selection);
    },error=>{if(relevant())showStatus(error.message);});
  }else void selectNote(index.get(prefs.path)?prefs.path:null,selection);

  return {selectNote,canLeaveDraft,dispose(){disposed=true;sequence++;unsubscribe();unmount();frame.remove();root.classList.remove('taelgar-placement-view');}};
}
