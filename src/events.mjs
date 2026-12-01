import {parse} from 'yaml';
import {noteCampaignResolver} from './campaign-ownership.mjs';
import {dateKey} from './common.mjs';
import {eventISO,eventSort} from './event-dates.mjs';
import {EVENT_SOURCE_VERSION,eligibleEventSource} from './event-sources.mjs';
import {createHeaderContext} from './header-core/index.mjs';
import {createCalendarEvents} from './calendar-events.mjs';
import {eventCalendarRuntime,eventProjectionStatus,eventTimeOverlaps,formatEventTime,resolveEventTime} from './event-time.mjs';

export const eventColumns=['Date','Event','File'];

export function usesAlternateEventCalendar(calendar) {
  return calendar!==undefined && calendar!=='DR';
}

export function eventDateDisplay(calendar,labels) {
  const alternate=usesAlternateEventCalendar(calendar);
  if(alternate && !labels)throw new Error('Calendar definitions are unavailable.');
  if(alternate && !labels.ids.includes(calendar))throw new Error('Unknown calendar: '+calendar);
  return {columns:alternate?['Date ('+calendar+')',...eventColumns.slice(1)]:eventColumns,
    label:event=>event.displayDate??event.label};
}

const types=new Set(['person','power','place','event','object','group','ancestry','creature','session-note','story','source','background','meta']);
const typeAliases={item:'object',organization:'group','primary-source':'source'};
const selectorFields=new Set(['folder','note','type','knownTo','campaign']);
const blockFields=new Set(['yearStart','yearEnd','from','through','includeRecurring','includeLifecycle','includeTravel','heading','show','sources','excludeSources','dateCalendar']);
const mapping=value=>value && typeof value==='object' && !Array.isArray(value);
const list=value=>Array.isArray(value)?value:value==null?[]:[value];
const normalize=value=>String(value).trim().toLowerCase();

function sourceType(tags) {
  for(const value of list(tags).filter(value=>typeof value==='string').flatMap(value=>value.split(/[\s,]+/))) {
    const tag=normalize(value).replace(/^#/,'').split('/')[0];
    const type=Object.hasOwn(typeAliases,tag)?typeAliases[tag]:tag;
    if(types.has(type))return type;
  }
}

function sourceSelectors(value,key) {
  if(value===undefined)return undefined;
  if(!Array.isArray(value))throw new Error(key+' must be a list of selectors.');
  return value.map(rule=>{
    if(!mapping(rule) || !Object.keys(rule).length)throw new Error(key+' entries must be nonempty YAML mappings.');
    const result={};
    for(const [field,input] of Object.entries(rule)) {
      if(!selectorFields.has(field))throw new Error('Unknown event source option: '+field);
      if(typeof input!=='string' || !input.trim())throw new Error(field+' must be a nonempty string.');
      const value=input.trim();
      if(field==='folder') {
        const folder=value.replace(/\/$/,'');
        if(folder.split('/').some(part=>!part || part==='.' || part==='..') || folder.includes('\\'))
          throw new Error('folder must be a vault-relative path.');
        result.folder=folder;
      } else if(field==='type') {
        if(!types.has(value))throw new Error('Unknown event source type: '+value);
        result.type=value;
      } else result[field]=value;
    }
    return result;
  });
}

export function parseEvents(source) {
  const value=parse(source,{maxAliasCount:20});
  if(!mapping(value))throw new Error('Use YAML with a yearStart or from date.');
  for(const key of Object.keys(value))if(!blockFields.has(key))throw new Error('Unknown events option: '+key);
  for(const key of ['includeTravel','heading'])
    if(value[key]!==undefined && typeof value[key]!=='boolean')throw new Error(key+' must be true or false.');
  if(value.show!==undefined && !['obsidian','website','both'].includes(value.show))throw new Error('show must be obsidian, website, or both.');
  if(value.dateCalendar!==undefined && (typeof value.dateCalendar!=='string' || !/^[A-Z]+$/.test(value.dateCalendar)))
    throw new Error('dateCalendar must be an uppercase calendar ID.');
  if(('yearStart' in value || 'yearEnd' in value) && ('from' in value || 'through' in value))
    throw new Error('Choose yearStart/yearEnd or from/through for the timeline window.');
  const from=value.from??value.yearStart,through=value.through??value.yearEnd;
  const isDate=input=>Number.isSafeInteger(input) || typeof input==='string' && !!input.trim();
  if(!isDate(from) || through!==undefined && !isDate(through))throw new Error('Use a year or date for the timeline window.');
  function selection(key,allowed) {
    const option=value[key];
    if(option===undefined)return false;
    if(typeof option==='boolean')return option;
    if(!Array.isArray(option) || option.some(kind=>!allowed.includes(kind)))
      throw new Error(key+' must be true, false, or a list drawn from '+allowed.join(', ')+'.');
    return [...new Set(option)];
  }
  return {from,through,includeRecurring:selection('includeRecurring',['annual','lunar']),
    includeLifecycle:selection('includeLifecycle',['born','created','died','destroyed']),
    includeTravel:value.includeTravel ?? false,heading:value.heading ?? false,show:value.show ?? 'both',
    sources:sourceSelectors(value.sources,'sources'),excludeSources:sourceSelectors(value.excludeSources,'excludeSources') ?? [],
    ...(value.dateCalendar===undefined?{}:{dateCalendar:value.dateCalendar})};
}

// Old published snapshots store inclusive DR keys. Retain their authored labels
// and within-date ordering, and use the preserved precision bounds for queries.
function readPublishedRow(row,calendar) {
  const start=eventISO(row.dateStart??row.start),end=eventISO(row.dateEnd??row.end);
  const time=resolveEventTime(calendar.backend,start,start===end?undefined:end,
    {uncertainStart:row.uncertainStart,uncertainEnd:row.uncertainEnd});
  const sort=time.startHour+24*(row.sort-eventSort(row.start,row.precision));
  return {...row,time,sort,legacy:true};
}

export function createEventIndex(data,calendar=eventCalendarRuntime(data?.calendarDefinitions??undefined)) {
  if(![1,EVENT_SOURCE_VERSION].includes(data?.version) || !Array.isArray(data.notes))throw new Error('Event data format is unavailable.');
  // Shortcut dates and explicit one-offs share the calendar engine's
  // identity and refinement rules, including session classification.
  const shortcutPaths=new Set((data.calendarNotes??[]).filter(note=>
    note.metadata.DR!=null).map(note=>note.path));
  const rows=data.notes.flatMap(([path,events])=>events.filter(event=>
    event.kind!=='note' || !shortcutPaths.has(path)).map((event,order)=>({
    ...(data.version===1?readPublishedRow(event,calendar):event),path,order,
  }))).sort((a,b)=>a.time.startHour-b.time.startHour);
  const latestEnd=[];let end=-Infinity;
  for(const row of rows){end=Math.max(end,row.time.endHourExclusive);latestEnd.push(end);}
  const rules=data.calendarNotes?.length?createCalendarEvents(data.calendarNotes,calendar):null;
  const diagnostics=[...(data.diagnostics??[])];
  for(const issue of rules?.diagnostics??[]) {
    if(!diagnostics.some(prior=>prior.path===issue.path && prior.field===issue.field && prior.message===issue.message))diagnostics.push(issue);
  }
  return {rows,latestEnd,rules,calendar,warnings:data.warnings??[],diagnostics,
    dateLabels:data.calendarDefinitions?calendar.labels:undefined};
}

function lowerBound(values,target) {
  let start=0,end=values.length;
  while(start<end) {
    const mid=Math.floor((start+end)/2);
    if(values[mid]<=target)start=mid+1;
    else end=mid;
  }
  return start;
}

function eventSourceFilter(snapshot,options,{sourcePath,resolve,visible}) {
  const identities=noteCampaignResolver(snapshot.registry || {}).identities;
  const campaign=value=>identities.get(normalize(value));
  const compile=rule=>{
    const {folder,note,type,knownTo}=rule;
    const target=note && resolve(note.replace(/^\[\[|\]\]$/g,'').split(/[|#]/,1)[0].trim(),sourcePath);
    // A selectable note can be absent from a publication. That selector then
    // matches no sources, including when mixed with other explicit selectors.
    const known=knownTo && campaign(knownTo),owner=rule.campaign && campaign(rule.campaign);
    if(knownTo && !known)throw new Error('Unknown campaign for knownTo: '+knownTo);
    if(rule.campaign && !owner)throw new Error('Unknown campaign: '+rule.campaign);
    return (path,metadata)=>(!folder || path.startsWith(folder+'/')) && (!note || path===target) &&
      (!type || sourceType(metadata.tags)===type) &&
      (!known || list(metadata.knownTo).some(value=>campaign(value)===known)) &&
      (!owner || campaign(metadata.campaign)===owner);
  };
  const include=options.sources?.map(compile),exclude=options.excludeSources.map(compile);
  return (path,metadata)=>path!==sourcePath && eligibleEventSource(path) && visible(path) &&
    (!include || include.some(matches=>matches(path,metadata))) && !exclude.some(matches=>matches(path,metadata));
}

const snapshotPages=new WeakMap();
function pageIndex(snapshot) {
  if(!snapshotPages.has(snapshot))snapshotPages.set(snapshot,new Map(snapshot.pages.map(page=>[page.path,page])));
  return snapshotPages.get(snapshot);
}

// The whereabouts result can change when a residence starts or just after its
// last day. Check those boundaries in every possible interval, including days
// between the endpoints where someone could have moved away and returned.
function lifecycleLocation(row,metadata,locations,calendar) {
  const normalized=locations.getWhereaboutsList(metadata);
  if(!normalized.length)return;
  const headerDay=hour=>{
    const dr=calendar.backend.dateAtHour(hour,'DR');
    return dr && locations.dates.normalizeDate(eventISO(dr.year*10000+dr.month*100+dr.day));
  };
  let location;
  for(const range of row.time.ranges) {
    const first=headerDay(range.startHour),last=headerDay(range.endHourExclusive-1);
    if(!first || !last)return;
    const days=new Set([first.sort,last.sort]);
    for(const place of normalized) {
      for(const day of [place.logicalStart.sort,place.logicalEnd.sort+1]) {
        if(day>first.sort && day<last.sort)days.add(day);
      }
    }
    for(const day of days) {
      const target={...first,sort:day,days:day};
      const found=row.kind==='start'?locations.getOrigin({...metadata,born:target},normalized):
        locations.getWhereabouts(metadata,target,normalized).lastKnown;
      if(!found?.location || location && found.location!==location)return;
      location=found.location;
    }
  }
  return location;
}

function rowText(row,page,{names,locations},calendar) {
  const {metadata,path}=page;
  if(row.kind==='inline') {
    const descriptor=metadata.timelineDescriptor ?? (metadata.type==='SessionNote'?metadata.campaign:metadata.name);
    return descriptor ? '*('+descriptor+')*: '+row.text : row.text;
  }
  const linked=(path,label)=>'[['+path+'|'+label+']]';
  let subject;
  try{subject=names.formatName({...names.getNameObject(path),linkTarget:path},'yt');}
  catch{subject=linked(path,metadata.name || page.name);}
  if(row.kind==='note' || row.kind==='calendar') {
    if(row.title && row.title!==(metadata.name || page.name))return linked(path,row.title);
    return metadata.summary?'*('+subject+')*: '+metadata.summary:subject;
  }
  const locationName=target=>{
    try{return names.getName(target,'');}catch{return target;}
  };
  if(row.kind==='travel')return subject+' '+row.verb+' '+locationName(row.location);
  const display=names.getDisplayData(metadata),creation=row.kind==='start';
  const statusKey=creation?'startStatus':'endStatus';
  const personal=names.getPageType(metadata)==='person';
  const normalField=creation?(personal?'born':'created'):(personal?'died':'destroyed');
  const field=row.field??(creation?(metadata.born?'born':'created'):(metadata.died?'died':'destroyed'));
  const defaultVerb={born:'was born',created:'was created',died:'died',destroyed:'was destroyed'}[field];
  // A note-level override belongs to its sole lifecycle field or its usual
  // field on a mixed note. Its alternate assertion keeps its own meaning.
  const custom=field===normalField || !Object.hasOwn(metadata,normalField)?metadata.displayDefaults?.[statusKey]:null;
  const status=custom || (field===normalField && display[statusKey]) || defaultVerb;
  let place;
  try {
    place=lifecycleLocation(row,metadata,locations,calendar);
  } catch {
    // A malformed whereabouts entry does not prevent a lifecycle date.
  }
  return subject+' '+status+(place?' in '+locationName(place):'');
}

function includeStatic(row,options) {
  if(row.kind==='travel')return options.includeTravel;
  if(row.kind!=='start' && row.kind!=='end')return true;
  const lifecycle=options.includeLifecycle;
  return lifecycle===true || Array.isArray(lifecycle) && lifecycle.includes(row.field);
}

function rowDisplay(row,target='DR',calendar) {
  const useLegacy=row.legacy && target==='DR';
  const label=useLegacy?row.label:formatEventTime(row.time,target,calendar);
  const details=[!useLegacy && row.qualifier,row.startAt,row.endAt && 'ends '+row.endAt].filter(Boolean);
  const displayDate=[label,...details].join(', ');
  const status=target && eventProjectionStatus(row.time,target,calendar);
  const dateNotice=status && status!=='ok'?'No certain '+target+' date; showing the authored date.':undefined;
  return {displayDate,dateNotice};
}

export function queryEvents(index,snapshot,options,{sourcePath,date,context=null,resolve,visible=()=>true}) {
  const pages=pageIndex(snapshot);
  const defaults=target=>pages.has(target)?target:pages.has(target+'.md')?target+'.md':snapshot.resolve?.(target)?.path;
  const matches=eventSourceFilter(snapshot,options,{sourcePath,resolve:resolve ?? defaults,visible});
  const {calendar}=index;
  const window=resolveEventTime(calendar.backend,options.from,options.through);
  const endExclusive=context?resolveEventTime(calendar.backend,context.date).endHourExclusive:Infinity;
  const ranges=window.ranges.filter(range=>range.startHour<endExclusive).map(range=>({
    startHour:range.startHour,endHourExclusive:Math.min(range.endHourExclusive,endExclusive),
  }));
  if(!ranges.length)return [];
  const ceiling=context?dateKey(context.date):Infinity;
  const campaigns=new Set(context?.campaigns ?? []);
  const condition=rule=>rule.campaign ? (rule.campaign==='none'?context.dm:campaigns.has(rule.campaign)) :
    rule.before ? ceiling<rule.before : ceiling>=rule.after;
  const accepted=new Map();
  const acceptsPath=path=>{
    if(!accepted.has(path)){
      const page=pages.get(path);
      accepted.set(path,!!page && matches(path,page.metadata));
    }
    return accepted.get(path);
  };
  const rows=[];
  const occurrences=index.rules?.queryHours(ranges,{includeRecurring:options.includeRecurring,includeSessions:true,
    acceptSource:acceptsPath,visibleSource:visible}).events??[];
  for(const occurrence of occurrences){
    if(occurrence.time.endHourExclusive>endExclusive || !acceptsPath(occurrence.path))continue;
    const session=occurrence.kind==='session';
    rows.push({...occurrence,kind:session || occurrence.source==='shortcut'?'note':'calendar',
      title:session?undefined:occurrence.title,
      sort:occurrence.time.startHour,order:rows.length});
  }
  for(let i=lowerBound(index.latestEnd,ranges[0].startHour);i<index.rows.length;i++) {
    const row=index.rows[i];
    if(row.time.startHour>=ranges.at(-1).endHourExclusive)break;
    if(row.time.endHourExclusive>endExclusive || !eventTimeOverlaps(row.time,ranges) ||
        context && row.when && !row.when.every(condition) || !includeStatic(row,options) || !acceptsPath(row.path))continue;
    rows.push(row);
  }
  rows.sort((a,b)=>a.sort-b.sort || a.path.localeCompare(b.path) || (a.line ?? 0)-(b.line ?? 0) || a.order-b.order);
  const services=createHeaderContext(snapshot,{date});
  return rows.map(row=>{
    const page=pages.get(row.path);
    return {...row,...rowDisplay(row,options.dateCalendar,calendar),
      text:rowText(row,page,services,calendar).replace(/\s*\n\s*/g,' '),file:page.name};
  });
}
