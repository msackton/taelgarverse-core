import {noteCampaignResolver} from './campaign-ownership.mjs';
import {sessionNumber} from './session-bundles.mjs';
import {eventTimeOverlaps,resolveEventTime,sameEventTime} from './event-time.mjs';
import {daysPerYear,hoursPerDay,parseCalendarDate} from './calendar-date.mjs';
import {FixedYearCalendar} from './fixed-year-calendar.mjs';
import {referenceSunriseHour,referenceSunsetHour} from './lunar.mjs';

const watches=['Dawn','Morning','Midday','Afternoon','Dusk','Midnight'];
const points=['start','midpoint','end'];
const eventTypes=['once','annual','lunar'];
const positive=value=>Number.isSafeInteger(value) && value>0;
const validText=value=>typeof value==='string' && value.trim().length>0;
const startOfSunset=referenceSunsetHour/hoursPerDay;
const startOfSunrise=referenceSunriseHour/hoursPerDay;

function fields(value,allowed,label) {
  if(!value || typeof value!=='object' || Array.isArray(value))throw new Error(label+' must be an object');
  for(const key of Object.keys(value))if(!allowed.includes(key))throw new Error('Unknown '+label+' field '+key);
  return value;
}

// A sole unadorned one-off may represent the subject of a note or its session.
export function primaryOnce(rules) {
  if(!Array.isArray(rules) || rules.length!==1)return;
  const [entry]=rules;
  if(entry && (entry.kind===undefined || entry.kind==='event') &&
      Object.keys(entry).every(key=>key==='once' || key==='kind'))return entry.once;
}

export function resolveOnceTime(backend,once) {
  const {calendar,start,end}=fields(once,['calendar','start','end'],'once');
  if(!validText(calendar))throw new Error('Use a registered calendar ID for once');
  return resolveEventTime(backend,start,end,{calendar});
}

function time(value) {
  if(value===undefined)return null;
  if(!validText(value))throw new Error('Use sunrise, sunset, a watch name, or HH:MM for event times');
  const text=value.trim().toLowerCase();
  const watch=watches.find(name=>name.toLowerCase()===text);
  if(watch)return {label:'during '+watch+' watch'};
  if(text==='sunrise' || text==='sunset'){
    return {label:'at '+text,minute:60*(text==='sunrise'?referenceSunriseHour:referenceSunsetHour)};
  }
  if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text))throw new Error('Unknown event time '+value);
  return {label:'at '+text,minute:Number(text.slice(0,2))*60+Number(text.slice(3))};
}

function dateSelector(value) {
  const {point,sunset,after,night,visible,offsetDays=0}=fields(value,
    ['point','sunset','after','night','visible','offsetDays'],'lunar date selector');
  if([point,sunset,night].filter(item=>item!==undefined).length!==1 || !Number.isSafeInteger(offsetDays) ||
    (point!==undefined && !points.includes(point)) ||
    (sunset!==undefined && !positive(sunset)) ||
    (after!==undefined && (sunset===undefined || after!=='end')) ||
    (night!==undefined && (!(positive(night) || night==='last') || !['none','full'].includes(visible))) ||
    (visible!==undefined && night===undefined)){
    throw new Error('Use a phase point, a numbered sunset, or a numbered or last night with visible: none or full');
  }
  return {point,sunset,after,night,visible,offsetDays};
}

function phasePoint(span,point) {
  if(point==='midpoint')return span.crossing.instant;
  if(point==='end')return span.endExclusive.instant;
  return span.start.instant;
}

function lunarDate(span,selector,lunar) {
  const {point,sunset,after,night,visible,offsetDays}=selector;
  let day;
  if(point)day=Math.floor(phasePoint(span,point));
  else if(sunset){
    const start=span.start.instant-startOfSunset;
    const end=span.endExclusive.instant-startOfSunset;
    day=(after?Math.floor(end)+1:Math.ceil(start))+sunset-1;
  }else{
    let remaining=night;
    const starts=span.start.instant,ends=span.endExclusive.instant;
    for(let candidate=Math.floor(starts-startOfSunrise);candidate+startOfSunset<ends;candidate++){
      if(candidate+1+startOfSunrise<=starts)continue;
      const spans=lunar.nightVisibility(candidate).visible;
      const matches=visible==='none'?!spans.length:spans.some(item=>
        item.kind==='full' && item.start.instant<ends && starts<item.endExclusive.instant);
      if(!matches)continue;
      if(night==='last')day=candidate;
      else if(--remaining===0){day=candidate;break;}
    }
    if(day===undefined){
      const number=night==='last'?'':' '+night;
      throw new Error('The phase has no matching night'+number+' with visibility '+visible);
    }
  }
  return day+offsetDays;
}

// Bounds relative to the beginning of the phase. They let a month query find
// the right anchor years even when a rule crosses the month or year boundary.
function selectorBounds(selector,cycle) {
  const {sunset,after,offsetDays}=selector;
  if(sunset)return [sunset-1+offsetDays,sunset+(after?cycle:0)+offsetDays];
  return [offsetDays-1,cycle+offsetDays];
}

function selectPhase(lunar,anchor,{phase,compareAt,phaseNumber}) {
  // Include a phase ending exactly at the anchor.
  const first=lunar.windows(anchor-1/hoursPerDay,anchor+lunar.cycleDays+1)
    .find(window=>window.kind===phase && phasePoint(window,compareAt)>=anchor);
  if(!first || phaseNumber===1)return first;
  const midpoint=first.crossing.instant+(phaseNumber-1)*lunar.cycleDays;
  // Each phase repeats at this cadence. Read the target window without
  // enumerating all the intervening phases.
  return lunar.windows(midpoint,midpoint+1/hoursPerDay).find(window=>window.kind===phase);
}

// Calendar views use days relative to the browsed civil calendar; the index
// keeps all source dates in absolute hours, including dates before DR.
export function calendarPlacement(row,civil) {
  const day=hour=>Math.floor((hour-civil.firstHour)/hoursPerDay);
  return {...row,start:day(row.time.startHour),end:day(row.time.endHourExclusive-1)};
}

function recurringTime(start,end,{civil,backend,definitions}) {
  function endpoint(day) {
    const hour=civil.firstHour+day*hoursPerDay;
    // A recurrence in another calendar can predate the beginning of DR.
    const id=backend.dateAtHour(hour,civil.id)?civil.id:definitions.clock;
    const date=backend.dateAtHour(hour,id);
    if(!date)throw new RangeError('Occurrence falls outside the calendar clock');
    const pad=n=>String(n).padStart(2,'0');
    return id+' '+date.year+(date.dayOfYear!==undefined?'/'+date.dayOfYear:'-'+pad(date.month)+'-'+pad(date.day));
  }
  return resolveEventTime(backend,endpoint(start),end===start?undefined:endpoint(end));
}

export function createCalendarEvents(notes,runtime) {
  const {backend,definitions,civil,lunar,registry={}}=runtime;
  const resolver=noteCampaignResolver(registry);
  const dated=[],sessionCampaigns=new Set();
  const diagnostics=[];
  const entries=[];
  const years=new Map();
  function report(path,field,error) {
    diagnostics.push({path,field,code:'invalid-calendar-event',message:error.message});
  }

  function annualDate(calendar,value) {
    if(!validText(value) || !/^YR[-/]/.test(value))throw new Error('Use YR-MM-DD or YR/day-of-year');
    const date=parseCalendarDate('1'+value.slice(2));
    if(date?.precision!=='day' || date.monarch)throw new Error('Invalid annual date '+value);
    if(!years.has(calendar)){
      const definition=definitions.calendars[calendar];
      if(!['fixed','dynastic'].includes(definition?.type))throw new Error('Use a fixed-year or dynastic calendar');
      const firstYear=definition.type==='dynastic'?definition.dynasties[0].name+' 1':'1';
      const epoch=(backend.resolveDate(calendar+' '+firstYear).startHour-civil.firstHour)/hoursPerDay;
      const model=new FixedYearCalendar({firstHour:0,monthLengths:definition.monthLengths,daysOutsideMonths:definition.daysOutsideMonths});
      years.set(calendar,{epoch,model});
    }
    const {epoch,model}=years.get(calendar);
    const offset=model.hourRange(date).startHour/hoursPerDay;
    const base=epoch+offset;
    const covered=day=>{
      const hour=civil.firstHour+day*hoursPerDay;
      return Number.isSafeInteger(hour) && hour>=0 && hour<Number.MAX_SAFE_INTEGER &&
        backend.dateAtHour(hour,calendar)!==null;
    };
    return {offset,between(from,to){
      const first=Math.max(0,Math.ceil((from-base)/daysPerYear));
      const matches=[];
      for(let day=base+first*daysPerYear;day<to;day+=daysPerYear){
        if(!covered(day))break;
        matches.push(day);
      }
      return matches;
    },covered};
  }

  function parseEntry(raw,noteName,multiple) {
    fields(raw,['id','name','kind','startAt','endAt',...eventTypes],'event');
    const {id,name=noteName,kind='event'}=raw;
    const types=eventTypes.filter(key=>Object.hasOwn(raw,key));
    if(types.length!==1)throw new Error('Use exactly one of once, annual, or lunar');
    const [type]=types;
    if(!['event','solar'].includes(kind))throw new Error('Use kind: event or solar');
    if((id!==undefined || multiple || kind==='solar') && !validText(id))throw new Error('A stable ID is required');
    if(!validText(name) || multiple && !validText(raw.name))throw new Error('Each entry needs a display name');
    const entry={id,title:name.trim(),kind,type,startAt:time(raw.startAt),endAt:time(raw.endAt)};
    if(kind==='solar' && type!=='annual')throw new Error('Solar events use one annual date');
    if(type==='once'){
      entry.time=resolveOnceTime(backend,raw.once);
    }else if(type==='annual'){
      const {calendar,start,end=start}=fields(raw.annual,['calendar','start','end'],'annual');
      entry.anchor=annualDate(calendar,start);
      const through=annualDate(calendar,end).offset;
      entry.length=(through-entry.anchor.offset+daysPerYear)%daysPerYear+1;
      if(kind==='solar' && entry.length!==1)throw new Error('Solar events use one annual date');
    }else{
      const {phase,from,compareAt='start',occurrence:phaseNumber=1,start,end,durationDays}=fields(raw.lunar,
        ['phase','from','compareAt','occurrence','start','end','durationDays'],'lunar');
      if(!lunar)throw new Error('The vault calendar needs a moon definition for lunar events');
      if(!['full','new'].includes(phase) || !points.includes(compareAt))throw new Error('Use phase: full or new and compareAt: start, midpoint, or end');
      if(!positive(phaseNumber))throw new Error('Lunar occurrence must be a positive integer');
      if(end!==undefined && durationDays!==undefined || durationDays!==undefined && !positive(durationDays)){
        throw new Error('Choose end or a positive durationDays');
      }
      Object.assign(entry,{phase,from,compareAt,phaseNumber,first:dateSelector(start),
        last:end===undefined?null:dateSelector(end),length:durationDays??1});
      if(!validText(from)){
        const {calendar,date,after}=fields(from,['calendar','date','after'],'lunar anchor');
        if(after===undefined)entry.anchor=annualDate(calendar,date);
        else{
          if(!validText(after) || calendar!==undefined || date!==undefined)throw new Error('Use a calendar and date or after: event-id');
          entry.after=after;
        }
      }
    }
    return entry;
  }

  function occurrence(entry,start,end,anchor=start) {
    if(!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end<start ||
        start===end && entry.endAt?.minute<entry.startAt?.minute)
      throw new Error('Event end precedes its start or falls outside the supported range');
    return {path:entry.path,title:entry.title,kind:entry.kind,type:entry.type,id:entry.id,source:'explicit',
      key:JSON.stringify([entry.path,entry.id??entry.type,entry.type==='once'?null:anchor]),
      start,end,startAt:entry.startAt?.label,endAt:entry.endAt?.label};
  }

  function noteDate(path,metadata,title,time) {
    const {type,campaign}=resolver.resolve(path,metadata);
    const isSession=type==='session-note';
    const event={path,title,time,kind:isSession?'session':'event',type:'once',source:'shortcut',field:'DR',
      key:JSON.stringify([path,isSession?'session':'once'])};
    if(isSession){
      event.campaign=campaign;
      event.sessionNumber=sessionNumber(metadata.sessionNumber);
      if(validText(metadata.descTitle))event.title=metadata.descTitle.trim();
      if(campaign)sessionCampaigns.add(campaign);
    }
    return calendarPlacement(event,civil);
  }

  function addShortcut(path,metadata,title) {
    if(metadata.DR==null || metadata.DR==='' || /^unknown$/i.test(metadata.DR))return;
    try{
      const time=resolveEventTime(backend,metadata.DR,metadata.DR_end,{calendar:'DR'});
      const shortcut=noteDate(path,metadata,title,time);
      dated.push(shortcut);
      return shortcut;
    }catch(error){report(path,'DR',error);}
  }

  for(const {path,metadata} of notes){
    const title=validText(metadata.name)?metadata.name:path.split('/').at(-1).replace(/\.md$/i,'');
    const shortcut=addShortcut(path,metadata,title);
    const raw=metadata.calendarEvents;
    if(raw===undefined)continue;
    if(!Array.isArray(raw)){report(path,'calendarEvents',new Error('calendarEvents must be a list'));continue;}
    for(const [index,value] of raw.entries()){
      const field='calendarEvents['+(index+1)+']', label=path+' · '+field;
      try{
        const entry={...parseEntry(value,title,raw.length>1),path,field,label};
        if(entry.type==='once'){
          const {start,end}=calendarPlacement(entry,civil);
          if(entry.time.exactDays)occurrence(entry,start,end);
          entry.start=start;entry.end=end;
          if(primaryOnce(raw)){
            const primary=noteDate(path,metadata,title,entry.time);
            if(!shortcut || sameEventTime(shortcut.time,entry.time)){
              entry.primaryKey=primary.key;
              if(primary.kind==='session'){
                Object.assign(primary,{source:'explicit',field});
                if(shortcut)Object.assign(shortcut,primary,{fields:['DR',field]});
                else dated.push(primary);
                continue;
              }
            }
            if(primary.kind==='session' && shortcut){
              report(path,field,new Error('Unnamed once differs from the session date; identify a separate event or reconcile the dates'));
            }
          }
        }
        else if(entry.type==='annual')occurrence(entry,0,entry.length-1);
        entries.push(entry);
      }catch(error){report(path,field,error);}
    }
  }

  const ids=new Map(),duplicates=new Set();
  for(const entry of entries){
    if(!entry.id)continue;
    if(ids.has(entry.id))duplicates.add(entry.id);
    else ids.set(entry.id,entry);
  }
  const checked=new Map();
  function anchorIssue(entry,ancestors=new Set()) {
    if(checked.has(entry))return checked.get(entry);
    if(ancestors.has(entry))return 'Circular calendar event reference to '+entry.id;
    let issue;
    if(entry.type==='lunar' && !entry.anchor){
      if(entry.after){
        const anchor=ids.get(entry.after);
        if(!anchor || duplicates.has(entry.after))issue='Missing calendar event anchor '+entry.after;
        else{
          ancestors.add(entry);
          issue=anchorIssue(anchor,ancestors);
          ancestors.delete(entry);
          if(!issue && anchor.type==='once'){
            const end=anchor.time.last??anchor.time.first;
            if(anchor.time.endState==='unknown' || !['day','hour'].includes(end.precision) ||
                end.uncertain || end.ranges.length!==1)
              issue='Calendar event anchor '+entry.after+' needs a determinate end date';
          }
          if(!issue)entry.afterEvent=anchor;
        }
      }else{
        const anchor=ids.get(entry.from);
        if(anchor?.type!=='annual' || anchor.length!==1 || duplicates.has(entry.from)){
          issue='Missing one-day annual anchor '+entry.from;
        }else{
          entry.anchor=anchor.anchor;
          entry.anchorEvent=anchor;
        }
      }
    }
    checked.set(entry,issue);
    return issue;
  }
  const explicit=entries.filter(entry=>{
    const issue=duplicates.has(entry.id)?'Duplicate event ID '+entry.id:anchorIssue(entry);
    if(issue)report(entry.path,entry.field,new Error(issue));
    return !issue;
  });
  const oneOffsByPath=new Map();
  for(const entry of explicit){
    if(entry.type!=='once')continue;
    const group=oneOffsByPath.get(entry.path)??[];
    group.push(entry);
    oneOffsByPath.set(entry.path,group);
  }
  const shortcuts=dated.filter(event=>event.kind==='session' ||
    !oneOffsByPath.get(event.path)?.some(entry=>sameEventTime(event.time,entry.time)));

  function entryEvents(entry,from,to,diagnostics) {
    const events=[];
    const add=(start,end,anchor=start)=>{if(start<to && end>=from)events.push(occurrence(entry,start,end,anchor));};
    if(entry.type==='once'){
      add(entry.start,entry.end);
      return events;
    }
    if(entry.type==='annual'){
      for(const start of entry.anchor.between(from-entry.length+1,to)){
        const end=start+entry.length-1;
        if(entry.anchor.covered(end))add(start,end);
      }
      return events;
    }
    const cycle=lunar.cycleDays;
    const [first,last]=selectorBounds(entry.first,cycle);
    const latestEnd=entry.last?selectorBounds(entry.last,cycle)[1]:last+entry.length-1;
    const phaseOffset=(entry.phaseNumber-1)*cycle;
    const anchorFrom=from-latestEnd-cycle-phaseOffset;
    const anchorTo=to-first+cycle-phaseOffset;
    const anchors=entry.afterEvent
      ? entryEvents(entry.afterEvent,anchorFrom-1,anchorTo-1,diagnostics)
        .map(event=>event.end+1).filter(day=>day>=anchorFrom && day<anchorTo)
      : entry.anchor.between(anchorFrom,anchorTo);
    for(const anchor of anchors){
      try{
        const span=selectPhase(lunar,anchor,entry);
        if(!span)throw new Error('No qualifying '+entry.phase+' phase');
        const start=lunarDate(span,entry.first,lunar);
        const end=entry.last?lunarDate(span,entry.last,lunar):start+entry.length-1;
        if(end<start)throw new Error('Event end precedes its start');
        add(start,end,anchor);
        if(start<to && end>=from){
          for(const selector of [entry.first,entry.last]){
            if(!selector?.sunset || selector.after)continue;
            const sunset=lunarDate(span,selector,lunar)-selector.offsetDays+startOfSunset;
            if(sunset>=span.endExclusive.instant)diagnostics.push(entry.label+': numbered sunset falls after the phase');
          }
        }
      }catch(error){diagnostics.push(entry.label+': '+error.message);}
    }
    return events;
  }

  // Source selectors limit results after dependency resolution. A private
  // dependency must still pass the reader visibility check to supply an anchor.
  function permitted(entry,visible) {
    if(!visible(entry.path))return false;
    const dependency=entry.afterEvent??entry.anchorEvent;
    return !dependency || permitted(dependency,visible);
  }

  function queryHours(ranges,{includeRecurring=false,includeShorthand=true,includeSessions=false,selectedSessions,
      acceptSource=()=>true,visibleSource=()=>true}={}) {
    const byKey=new Map();
    const issues=diagnostics.filter(issue=>visibleSource(issue.path) && acceptSource(issue.path))
      .map(issue=>issue.path+' · '+issue.field+': '+issue.message);
    for(const event of includeShorthand?shortcuts:[]){
      if(event.kind==='session' && !includeSessions && (!event.campaign || !selectedSessions?.has(event.campaign)))continue;
      if(acceptSource(event.path) && visibleSource(event.path) && eventTimeOverlaps(event.time,ranges))
        byKey.set(event.key,event);
    }
    for(const entry of explicit){
      if(!acceptSource(entry.path) || !permitted(entry,visibleSource))continue;
      if(entry.type==='once'){
        if(eventTimeOverlaps(entry.time,ranges)){
          const result={path:entry.path,title:entry.title,kind:entry.kind,type:'once',id:entry.id,
            key:entry.primaryKey??JSON.stringify([entry.path,entry.id??'once',null]),source:'explicit',
            field:entry.field,time:entry.time,
            startAt:entry.startAt?.label,endAt:entry.endAt?.label};
          byKey.set(result.key,calendarPlacement(result,civil));
        }
        continue;
      }
      if(includeRecurring!==true && !(Array.isArray(includeRecurring) && includeRecurring.includes(entry.type)))continue;
      for(const window of ranges){
        const from=Math.floor((window.startHour-civil.firstHour)/hoursPerDay);
        const to=Math.ceil((window.endHourExclusive-civil.firstHour)/hoursPerDay);
        for(const event of entryEvents(entry,from,to,issues)){
          if(byKey.has(event.key))continue;
          event.time=recurringTime(event.start,event.end,runtime);
          byKey.set(event.key,event);
        }
      }
    }
    const events=[...byKey.values()].sort((a,b)=>a.time.startHour-b.time.startHour ||
      a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
    return {events,issues:[...new Set(issues)]};
  }

  function forRange(from,to,selectedSessions) {
    const ranges=[{startHour:civil.firstHour+from*hoursPerDay,endHourExclusive:civil.firstHour+to*hoursPerDay}];
    const {events,issues}=queryHours(ranges,{includeRecurring:true,selectedSessions});
    return {events:events.filter(event=>event.time.exactDays),
      periodEvents:events.filter(event=>!event.time.exactDays),issues};
  }
  return {forRange,queryHours,sessionCampaigns,diagnostics};
}
