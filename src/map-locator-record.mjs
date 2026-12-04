import {Document,isMap,isScalar,isSeq,parseDocument,visit} from 'yaml';
import {codeRanges,filterComments} from './comments.mjs';
import {DEFAULT_MAP_IMPORTANCE,MAP_IMPORTANCE} from './map-importance.mjs';
import {MAP_SYMBOLS} from './map-symbols.mjs';
import {parseSquareLocator,SQUARE_GRID} from './map-square-grid.mjs';

const mapMarker=/^Metadata:map(?::.*)?$/i;
const v2Marker=/^Metadata:map:v2\b/i;
const frontmatter=/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;
const allowedFields=['locator','importance','symbol','label'];
const locatorYAML={lineWidth:0,flowCollectionPadding:false};
const MAX_INLINE_ENDPOINT_LENGTH=96;
const importanceNames=new Set(MAP_IMPORTANCE.map(({value})=>value));
const symbolNames=new Set(['auto',...MAP_SYMBOLS.map(({value})=>value)]);
const details=new WeakMap();

const mapping=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const hasOnly=(value,keys)=>mapping(value) && Object.keys(value).every(key=>keys.includes(key));
const nonblank=value=>typeof value==='string' && value.trim()!=='' && value.trim()===value;
const exactLocator=value=>hasOnly(value,['x','y']) && [value.x,value.y].every(axis=>Number.isFinite(axis) && axis>=0);
const blank=source=>source.replace(/[^\r\n]/g,' ');
export const endpointType=value=>value==='waterway'?'river':value==='road'?'road':null;

function checkedLocator(value,node,map) {
  if(exactLocator(value) && (map!=='world' || value.x<SQUARE_GRID.width && value.y<SQUARE_GRID.height)){
    return {x:value.x,y:value.y};
  }
  if(map==='world' && nonblank(value) && ['QUOTE_SINGLE','QUOTE_DOUBLE'].includes(node?.type)){
    try{parseSquareLocator(value);return value;}catch{/* Old addresses stay unresolved. */}
  }
  throw new Error('Use a finite on-map x/y point or a quoted world square.');
}

function checkedV2(data,document,type) {
  if(!hasOnly(data,['locations']) || !Array.isArray(data.locations) || !data.locations.length)
    throw new Error('Map metadata requires a nonempty locations list.');
  const maps=new Set(),locations=document.get('locations',true);
  return data.locations.map((entry,index)=>{
    const node=locations.items[index];
    if(!hasOnly(entry,['map',...allowedFields,'endpoints']) || !nonblank(entry.map) || maps.has(entry.map))
      throw new Error('Map metadata requires one entry per map, using only supported fields.');
    maps.add(entry.map);
    const location={map:entry.map,importance:DEFAULT_MAP_IMPORTANCE};
    if(entry.locator!=null)location.locator=checkedLocator(entry.locator,node.get('locator',true),entry.map);
    if(Object.hasOwn(entry,'importance')){
      if(!importanceNames.has(entry.importance))throw new Error('Invalid map importance.');
      location.importance=entry.importance;
    }
    if(Object.hasOwn(entry,'symbol')){
      if(!symbolNames.has(entry.symbol) || !exactLocator(location.locator))
        throw new Error('A map symbol needs a known symbol name or auto and an exact locator.');
      location.symbol=entry.symbol;
    }
    if(Object.hasOwn(entry,'label')){
      if(entry.label===true && location.locator!==undefined)location.label=true;
      else if(hasOnly(entry.label,['at','angle']) && Object.hasOwn(entry.label,'at')){
        location.label={at:checkedLocator(entry.label.at,node.get('label',true)?.get('at',true),entry.map)};
        if(Object.hasOwn(entry.label,'angle')){
          const angle=entry.label.angle;
          if(!Number.isFinite(angle) || Math.abs(angle)>90)throw new Error('Label angle must be a number between -90 and 90 degrees.');
          location.label.angle=angle;
        }
      }else throw new Error('A map label needs a locator or its own label.at position.');
    }
    if(Object.hasOwn(entry,'endpoints')){
      if(!Array.isArray(entry.endpoints) || entry.endpoints.length!==2 ||
        !entry.endpoints.every(endpoint=>hasOnly(endpoint,['role','feature','locator']))){
        throw new Error('Map endpoints require two endpoint dictionaries.');
      }
      const roles=entry.endpoints.map(endpoint=>endpoint.role);
      const river=roles.includes('source') && roles.includes('outlet');
      const road=entry.endpoints.every(endpoint=>!Object.hasOwn(endpoint,'role'));
      if(!river && !road || type==='road' && !road || type==='river' && !river)
        throw new Error('Use unordered road endpoints or one source and one outlet for a waterway.');
      const nodes=node.get('endpoints',true).items;
      location.endpoints=entry.endpoints.map((endpoint,endpointIndex)=>{
        const result={};
        if(river)result.role=endpoint.role;
        if(Object.hasOwn(endpoint,'feature')){
          if(typeof endpoint.feature!=='string' || !endpoint.feature.trim())
            throw new Error('An endpoint feature must name a place.');
          result.feature=endpoint.feature.trim();
        }
        if(endpoint.locator!=null)
          result.locator=checkedLocator(endpoint.locator,nodes[endpointIndex].get('locator',true),entry.map);
        return result;
      });
    }
    return location;
  });
}

export const mightHaveMapRecordV2=text=>/Metadata:map:v2\b/i.test(text);

export function mapNoteHeader(text){
  const header=frontmatter.exec(text);
  return header?.index===0?header:null;
}

function maskHtmlComments(text) {
  if(!text.includes('<!--'))return text;
  // A literal HTML opener in a Markdown example must not swallow a later
  // authored v2 record. Preserve source offsets for diagnostics and edits.
  if(!mightHaveMapRecordV2(text))return text.replace(/<!--[\s\S]*?(?:-->|$)/g,blank);
  const ranges=codeRanges(text);
  let result='',cursor=0,range=0;
  for(let start=text.indexOf('<!--');start!==-1;start=text.indexOf('<!--',cursor)){
    while(range<ranges.length && ranges[range][1]<=start)range++;
    result+=text.slice(cursor,start);
    if(range<ranges.length && ranges[range][0]<=start){
      cursor=ranges[range][1];
      result+=text.slice(start,cursor);
    }else{
      const close=text.indexOf('-->',start+4);
      cursor=close===-1?text.length:close+3;
      result+=blank(text.slice(start,cursor));
    }
  }
  return result+text.slice(cursor);
}

function mapContext(text,v2Only) {
  const header=mapNoteHeader(text);
  const masked=maskHtmlComments(header?blank(header[0])+text.slice(header[0].length):text);
  const spans=[];
  try{
    if(!header && /^\uFEFF?---[ \t]*\r?\n/.test(text))throw new Error('The note has unclosed frontmatter.');
    filterComments(masked,{spans,date:'9999-12-31'});
  }catch(error){
    if(!v2Only)throw error;
    // A structural error can prevent the comment reader from returning spans.
    // Check whether any v2 opener outside code might be affected by the error.
    const openings=[...masked.matchAll(/%%\^[^\S\r\n]*Metadata:map:v2\b/gi)];
    if(openings.length){
      const code=codeRanges(masked);
      if(openings.some(({index})=>!code.some(([start,end])=>start<=index && index<end)))throw error;
    }
    return {blocks:[]};
  }
  const blocks=spans.filter(span=>mapMarker.test(span.marker??''));
  if(v2Only && !blocks.some(span=>v2Marker.test(span.marker)))return {blocks:[]};
  if(blocks.length>1)throw new Error('Only one map metadata block is allowed.');
  const type=header?endpointType(parseDocument(header[1]).get('typeOf')):null;
  return {blocks,type,lint:spans.find(span=>span.marker?.toLowerCase()==='lint')};
}

function inspectMapRecord(text,v2Only) {
  const {blocks,type,lint}=mapContext(text,v2Only);
  if(!blocks.length)return {record:null,raw:null,type,lint};
  const [span]=blocks;
  const version=Number(/^Metadata:map:v([12])$/i.exec(span.marker)?.[1]);
  if(!version)throw new Error('Unsupported map metadata version.');
  const body=text.slice(span.bodyStart,span.bodyEnd);
  if(body.length>262144)throw new Error('Map metadata block is too large.');
  if(version===2 && /^%(?:YAML|TAG)\b/m.test(body))
    throw new Error('YAML directives are unsupported in map metadata v2.');
  const document=parseDocument(body,{keepSourceTokens:true,uniqueKeys:true});
  if(document.errors.length || document.warnings.length)
    throw new Error('Invalid map metadata: '+(document.errors[0]??document.warnings[0]).message);
  if(version===2){
    visit(document,(_key,node)=>{
      if(node.tag)throw new Error('Explicit YAML tags are unsupported in map metadata v2.');
    });
  }
  const data=document.toJS({maxAliasCount:0});
  if(version===1 && !mapping(data))throw new Error('Map metadata requires a dictionary.');
  const locations=version===2?checkedV2(data,document,type):data.locations??[];
  if(!Array.isArray(locations))throw new Error('Map metadata locations must be a list.');
  if(!locations.every(mapping))throw new Error('Map metadata locations must be dictionaries.');

  const record={version,locations};
  const state={record,raw:text.slice(span.start,span.end),span,body,document,type,line:text.slice(0,span.start).split('\n').length-1};
  details.set(record,state);
  return state;
}

export function parseMapRecord(text) {
  return inspectMapRecord(String(text)).record;
}

export function parseMapRecordV2(text) {
  const source=String(text);
  return mightHaveMapRecordV2(source)?inspectMapRecord(source,true).record:null;
}

export function readMapRecord(text) {
  try{
    const source=String(text);
    // Marker parsing trims surrounding whitespace and can see through masked
    // text. Use only the stable literal here to avoid missing valid records.
    if(!/Metadata:map/i.test(source))return null;
    return parseMapRecord(source);
  }catch{return null;}
}

export function mapRecordLine(record) {
  return details.get(record)?.line;
}

export function selectWorldLocation(record) {
  if(record?.version===2)return record.locations.find(location=>location.map==='world')??null;
  if(record?.version!==1 || record.locations.length!==1)return null;
  const state=details.get(record),[entry]=record.locations;
  if(!state || state.type || entry.map!=='world' || entry.role || entry.feature || typeof entry.locator!=='string')return null;
  try{
    const locator=checkedLocator(entry.locator,state.document.get('locations',true).items[0].get('locator',true),'world');
    return {map:'world',locator,importance:DEFAULT_MAP_IMPORTANCE};
  }catch{return null;}
}

export function captureMapRecord(text) {
  const state=inspectMapRecord(text);
  return {record:state.record,raw:state.raw,location:selectWorldLocation(state.record),type:state.type};
}

function legacyLocations(state) {
  const {document,record,type}=state, maps=new Map();
  for(const [index,entry] of record.locations.entries()){
    if(!nonblank(entry.map))throw new Error('Identify the map for each legacy location before placing this note.');
    const entryNode=document.get('locations',true).items[index];
    const legacyLocator=entryNode.get('locator',true);
    let locator;
    // v1 only defines square locators. Its archived body retains every field.
    if(typeof entry.locator==='string'){
      try{locator=checkedLocator(entry.locator,legacyLocator,entry.map);}catch{/* Do not interpret historical grid strings. */}
    }
    const group=maps.get(entry.map)??[];
    group.push({locator,entry});
    maps.set(entry.map,group);
  }
  return [...maps].map(([map,group])=>{
    if(!type){
      if(group.length!==1 || group[0].entry.feature || group[0].entry.role)
        throw new Error('Reconcile the legacy map entries before placing this note.');
      const [{locator}]=group;
      return locator===undefined?{map}:{map,locator};
    }
    if(group.length!==2)throw new Error('Reconcile the legacy endpoints for each map before placing this note.');
    const endpoints=group.map(({entry,locator})=>({
      ...(typeof entry.role==='string' && entry.role.trim()?{role:entry.role.trim()}:{}),
      ...(typeof entry.feature==='string' && entry.feature.trim()?{feature:entry.feature.trim()}:{}),
      ...(locator!==undefined?{locator}:{}),
    }));
    return {map,endpoints};
  });
}

export function worldRouteEndpoints(record,type){
  if(!type)return null;
  const locations=record?.version===1?legacyLocations(details.get(record)):record?.locations;
  const endpoints=locations?.find(entry=>entry.map==='world')?.endpoints;
  if(!endpoints)return type==='river'?[{role:'source'},{role:'outlet'}]:[{},{}];
  if(type==='river' && !['source','outlet'].every(role=>endpoints.some(end=>end.role===role)) ||
     type==='road' && endpoints.some(end=>end.role))
    throw new Error('Reconcile the legacy endpoint roles before placing this note.');
  return endpoints;
}

function locatorDocument(value,field) {
  const document=new Document(value);
  const quoteSquare=(node,key)=>{
    if((key==='locator'||key==='at') && isScalar(node) && typeof node.value==='string')node.type='QUOTE_DOUBLE';
  };
  quoteSquare(document.contents,field);
  visit(document,{Pair(_key,pair){quoteSquare(pair.value,pair.key.value);}});
  return document;
}

function flowValue(value,field) {
  const document=locatorDocument(value,field);
  if(isMap(document.contents) || isSeq(document.contents))document.contents.flow=true;
  return document.toString(locatorYAML).trimEnd();
}

function blockLocations(value) {
  const document=locatorDocument(value);
  visit(document,{Pair(_key,{key,value:node}){
    if((key.value==='locator'||key.value==='label') && isMap(node))node.flow=true;
    if(key.value==='endpoints' && isSeq(node)){
      for(const endpoint of node.items)endpoint.flow=flowValue(endpoint.toJSON()).length<=MAX_INLINE_ENDPOINT_LENGTH;
    }
  }});
  return document.toString(locatorYAML);
}

function hasTrailingComma(node) {
  return node.srcToken.items.length>node.items.length &&
    node.srcToken.items.at(-1).start.some(token=>token.type==='comma');
}

function applyEdits(body,edits) {
  return edits.sort((a,b)=>b.from-a.from).reduce((text,{from,to,value})=>text.slice(0,from)+value+text.slice(to),body);
}

function containsAnnotation(token,from,to) {
  if(!token || typeof token!=='object')return false;
  if(['comment','anchor','tag'].includes(token.type) && token.offset>=from && token.offset<to)return true;
  return Object.values(token).some(part=>containsAnnotation(part,from,to));
}

function preserveAnnotations(pair,from,to,field) {
  if(containsAnnotation(pair.srcToken,from,to))
    throw new Error(`Moving or removing ${field} would overwrite a YAML comment or annotation. Move it outside the field in the note and reopen placement.`);
}

function matchingMapKeys(node,value) {
  return isMap(node) && mapping(value) && node.items.length===Object.keys(value).length &&
    node.items.every(child=>Object.hasOwn(value,child.key.value));
}

function matchingValue(node,value) {
  if(isScalar(node))return node.value===value;
  return matchingMapKeys(node,value) && node.items.every(child=>matchingValue(child.value,value[child.key.value]));
}

function patchPlacementPair(body,pair,value,edits,newline,field) {
  const old=pair.value;
  if(value!==null && matchingValue(old,value))return;
  const [start,end]=old.range, inline=isScalar(old)||old.flow;
  const layoutAnnotation=!inline && pair.srcToken.sep.some(token=>['anchor','tag'].includes(token.type));
  if(matchingMapKeys(old,value) && (layoutAnnotation || containsAnnotation(pair.srcToken,start,end))){
    for(const child of old.items)patchPlacementPair(body,child,value[child.key.value],edits,newline,field+'.'+child.key.value);
    return;
  }

  if(value===null){
    const from=pair.key.range[0];
    preserveAnnotations(pair,from,end,field);
    edits.push({from,to:end,value:inline?'':newline});
    return;
  }
  const rendered=flowValue(value,pair.key.value);
  if(start===end){
    // An implicit null has no token to replace. Include the colon so a
    // simultaneous insertion at the end of the entry comes after its value.
    const colon=pair.srcToken.sep.find(token=>token.type==='map-value-ind').offset;
    edits.push({from:colon,to:colon+1,value:': '+rendered});
    return;
  }
  preserveAnnotations(pair,start,end,field);
  if(inline){
    edits.push({from:start,to:end,value:rendered});
    return;
  }

  // Keep the key's separator comments and whitespace. The old child keys
  // occupy following lines and can only be replaced as one block.
  const colon=pair.srcToken.sep.find(token=>token.type==='map-value-ind');
  const from=colon.offset+1,childLine=body.lastIndexOf('\n',start-1)+1;
  if(layoutAnnotation)
    throw new Error(`Edit the annotated ${field} field in the note before changing its layout in placement.`);
  edits.push({from,to:end,value:' '+rendered+body.slice(from,childLine)});
}

function collectEntryEdits(body,node,changes,newline,edits) {
  const additions=[];
  const removed=new Set(Object.keys(changes).filter(key=>changes[key]===null));
  if(node.flow){
    const firstKept=node.items.findIndex(pair=>!removed.has(pair.key.value));
    for(const [index,pair] of node.items.entries()){
      if(index && (index<=firstKept || removed.has(pair.key.value))){
        const comma=pair.srcToken.start.find(token=>token.type==='comma');
        edits.push({from:comma.offset,to:comma.offset+1,value:''});
      }
    }
  }
  for(const [key,value] of Object.entries(changes)){
    const index=node.items.findIndex(pair=>pair.key?.value===key);
    if(index<0){
      if(value!==null)additions.push(`${key}: ${flowValue(value,key)}`);
      continue;
    }
    patchPlacementPair(body,node.items[index],value,edits,newline,key);
  }
  if(additions.length){
    if(node.flow){
      const closer=node.range[1]-1;
      const separator=!node.items.length?'':hasTrailingComma(node)?' ':', ';
      edits.push({from:closer,to:closer,value:separator+additions.join(', ')});
    }else{
      const from=node.range[2],indent=' '.repeat(node.srcToken.indent);
      const leading=body[from-1]==='\n'?'':newline;
      edits.push({from,to:from,value:leading+additions.map(field=>indent+field+newline).join('')});
    }
  }
}

function patchV2(state,changes,newline,endpointLocators) {
  const {record,document,body}=state,locations=document.get('locations',true);
  const index=record.locations.findIndex(({map})=>map==='world');
  if(index!==-1){
    const edits=[],node=locations.items[index];
    collectEntryEdits(body,node,changes,newline,edits);
    for(const [i,locator] of Object.entries(endpointLocators)){
      const endpoint=node.get('endpoints',true).items[i];
      collectEntryEdits(body,endpoint,{locator},newline,edits);
    }
    return applyEdits(body,edits);
  }
  const entry={map:'world'};
  for(const [key,value] of Object.entries(changes))if(value!==null)entry[key]=value;
  if(locations.flow){
    const from=locations.range[1]-1;
    return applyEdits(body,[{from,to:from,value:(hasTrailingComma(locations)?' ':', ')+flowValue(entry)}]);
  }
  const from=locations.range[2],leading=body[from-1]==='\n'?'':newline;
  const indent=' '.repeat(locations.srcToken.indent);
  const lines=blockLocations([entry]).trimEnd().split('\n').map(line=>indent+line);
  return applyEdits(body,[{from,to:from,value:leading+lines.join(newline)+newline}]);
}

function newMapBody(state,changes,newline) {
  const locations=state.record?legacyLocations(state):[];
  let world=locations.find(entry=>entry.map==='world');
  if(!world){world={map:'world'};locations.push(world);}
  for(const [key,value] of Object.entries(changes)){
    if(value===null)delete world[key];
    else world[key]=value;
  }
  const fields=['map',...allowedFields,'endpoints'];
  const ordered=locations.map(entry=>Object.fromEntries(fields.filter(field=>Object.hasOwn(entry,field))
    .map(field=>[field,entry[field]])));
  // Retain the original authored YAML verbatim under comment prefixes. A
  // historical address that cannot be decoded remains evidence for review.
  const archive=state.body?.replace(/^\r?\n/,'').replace(/\r?\n[ \t]*$/,'').split(/\r?\n/).map(line=>'# '+line);
  const notes=archive?.length?['# Previous Metadata:map:v1 YAML',...archive,''].join(newline):'';
  return newline+blockLocations({locations:ordered}).replaceAll('\n',newline)+notes;
}

export function patchWorldLocation(text,guard,changes) {
  const state=inspectMapRecord(text);
  if(state.raw!==guard.raw || state.type!==guard.type)
    throw new Error('The saved map metadata changed. Reopen the place before saving.');
  if(!hasOnly(changes,[...allowedFields,'endpointLocators']))throw new Error('Unsupported world location change.');
  const {endpointLocators={},...fields}=changes;
  const defined=Object.fromEntries(Object.entries(fields).filter(([,value])=>value!==undefined));
  if(!hasOnly(endpointLocators,['0','1']) || Object.values(endpointLocators).some(value=>value==null))
    throw new Error('Choose a position for a route endpoint.');
  let nestedChanges=endpointLocators;
  if(Object.keys(endpointLocators).length){
    const endpoints=worldRouteEndpoints(state.record,state.type);
    if(!endpoints)throw new Error('Endpoint placement requires a road or waterway.');
    if(state.record?.version!==2 || !guard.location?.endpoints){
      defined.endpoints=endpoints.map((end,i)=>Object.hasOwn(endpointLocators,i)?{...end,locator:endpointLocators[i]}:end);
      nestedChanges={};
    }
  }
  if(!Object.keys(defined).length && !Object.keys(nestedChanges).length)return {text,from:0,to:0,replacement:'',guard,location:guard.location};
  const newline=(state.raw??text).includes('\r\n')?'\r\n':'\n';
  const from=state.span?.start??state.lint?.start??text.length,to=state.span?.end??from;
  const leading=state.span||!from?'':text.slice(0,from).endsWith(newline+newline)?'':
    text.slice(0,from).endsWith(newline)?newline:newline+newline;
  const trailing=!state.span?(state.lint?newline+newline:newline):'';
  const body=state.record?.version===2?patchV2(state,defined,newline,nestedChanges):newMapBody(state,defined,newline);
  const opener=state.record?.version===2?text.slice(from,state.span.bodyStart):'%%^Metadata:map:v2%%';
  const closer=state.span?text.slice(state.span.bodyEnd,to):'%%^End%%';
  const replacement=leading+opener+body+closer+trailing;
  const result=text.slice(0,from)+replacement+text.slice(to);
  const updated=captureMapRecord(result);
  if(updated.record?.version!==2)throw new Error('Could not save a standalone map metadata block.');
  return {text:result,from,to,replacement,guard:updated,location:updated.location};
}
