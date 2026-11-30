import {calendarEvents} from './campaign-calendar-context.mjs';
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
    (night!==undefined && (!positive(night) || !['none','full'].includes(visible))) ||
    (visible!==undefined && night===undefined)){
    throw new Error('Use a phase point, a numbered sunset, or a numbered night with visible: none or full');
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
      if(matches && --remaining===0){day=candidate;break;}
    }
    if(day===undefined)throw new Error('The phase has no matching night '+night+' with visibility '+visible);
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

export function createCalendarEvents(notes,{backend,definitions,civil,lunar}) {
  const dated=calendarEvents(notes,civil);
  const issues=[];
  const entries=[];
  const years=new Map();
  const report=(label,error)=>issues.push(label+': '+error.message);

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

  function onceDate(calendar,date) {
    if(!validText(calendar) || !validText(date))throw new Error('Use a calendar ID and complete date');
    const value=backend.resolveDate(calendar+' '+date);
    if(value.calendar!==calendar || value.precision!=='day' || value.uncertain ||
      value.endHourExclusive-value.startHour!==hoursPerDay)throw new Error('Date must resolve to one complete day');
    return (value.startHour-civil.firstHour)/hoursPerDay;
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
      const {calendar,start,end=start}=fields(raw.once,['calendar','start','end'],'once');
      entry.start=onceDate(calendar,start);
      entry.end=onceDate(calendar,end);
    }else if(type==='annual'){
      const {calendar,start,end=start}=fields(raw.annual,['calendar','start','end'],'annual');
      entry.anchor=annualDate(calendar,start);
      const through=annualDate(calendar,end).offset;
      entry.length=(through-entry.anchor.offset+daysPerYear)%daysPerYear+1;
      if(kind==='solar' && entry.length!==1)throw new Error('Solar events use one annual date');
    }else{
      const {phase,from,compareAt='start',start,end,durationDays}=fields(raw.lunar,
        ['phase','from','compareAt','start','end','durationDays'],'lunar');
      if(!['full','new'].includes(phase) || !points.includes(compareAt))throw new Error('Use phase: full or new and compareAt: start, midpoint, or end');
      if(end!==undefined && durationDays!==undefined || durationDays!==undefined && !positive(durationDays)){
        throw new Error('Choose end or a positive durationDays');
      }
      Object.assign(entry,{phase,from,compareAt,first:dateSelector(start),
        last:end===undefined?null:dateSelector(end),length:durationDays??1});
      if(!validText(from)){
        const {calendar,date}=fields(from,['calendar','date'],'lunar anchor');
        entry.anchor=annualDate(calendar,date);
      }
    }
    return entry;
  }

  function occurrence(entry,start,end) {
    if(!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end<start ||
      start===end && entry.endAt?.minute<entry.startAt?.minute){
      throw new Error('Event end precedes its start or falls outside the supported range');
    }
    return {path:entry.path,title:entry.title,kind:entry.kind,start,end,
      startAt:entry.startAt?.label,endAt:entry.endAt?.label};
  }

  for(const {path,metadata} of notes){
    const raw=metadata.calendarEvents;
    if(raw===undefined)continue;
    if(!Array.isArray(raw)){report(path,new Error('calendarEvents must be a list'));continue;}
    const title=validText(metadata.name)?metadata.name:path.split('/').at(-1).replace(/\.md$/i,'');
    for(const [index,value] of raw.entries()){
      const label=path+' · calendarEvents['+(index+1)+']';
      try{
        const entry={...parseEntry(value,title,raw.length>1),path,label};
        if(entry.type==='once')occurrence(entry,entry.start,entry.end);
        else if(entry.type==='annual')occurrence(entry,0,entry.length-1);
        entries.push(entry);
      }catch(error){report(label,error);}
    }
  }

  const ids=new Map(),duplicates=new Set();
  for(const entry of entries){
    if(!entry.id)continue;
    if(ids.has(entry.id))duplicates.add(entry.id);
    else ids.set(entry.id,entry);
  }
  const explicit=[];
  for(const entry of entries){
    if(duplicates.has(entry.id)){report(entry.label,new Error('Duplicate event ID '+entry.id));continue;}
    if(entry.type==='lunar' && !entry.anchor){
      const anchor=ids.get(entry.from);
      if(anchor?.type!=='annual' || anchor.length!==1 || duplicates.has(entry.from)){
        report(entry.label,new Error('Missing one-day annual anchor '+entry.from));continue;
      }
      entry.anchor=anchor.anchor;
    }
    explicit.push(entry);
  }
  const explicitSpans=new Set(explicit.filter(entry=>entry.type==='once').map(({path,start,end})=>JSON.stringify([path,start,end])));
  const shortcuts=dated.filter(({path,start,end})=>!explicitSpans.has(JSON.stringify([path,start,end])));

  function forRange(from,to) {
    const events=shortcuts.filter(event=>event.start<to && event.end>=from);
    const diagnostics=[...issues];
    const cycle=lunar.cycleDays;
    for(const entry of explicit){
      const add=(start,end)=>{if(start<to && end>=from)events.push(occurrence(entry,start,end));};
      if(entry.type==='once'){add(entry.start,entry.end);continue;}
      if(entry.type==='annual'){
        for(const start of entry.anchor.between(from-entry.length+1,to)){
          const end=start+entry.length-1;
          if(entry.anchor.covered(end))add(start,end);
        }
        continue;
      }
      const [first,last]=selectorBounds(entry.first,cycle);
      const latestEnd=entry.last?selectorBounds(entry.last,cycle)[1]:last+entry.length-1;
      for(const anchor of entry.anchor.between(from-latestEnd-cycle,to-first+cycle)){
        try{
          // The tiny overlap also includes a phase ending exactly at the anchor.
          const span=lunar.windows(anchor-1/hoursPerDay,anchor+cycle+1)
            .find(window=>window.kind===entry.phase && phasePoint(window,entry.compareAt)>=anchor);
          if(!span)throw new Error('No qualifying '+entry.phase+' phase');
          const start=lunarDate(span,entry.first,lunar);
          const end=entry.last?lunarDate(span,entry.last,lunar):start+entry.length-1;
          if(end<start)throw new Error('Event end precedes its start');
          add(start,end);
          if(start<to && end>=from){
            for(const selector of [entry.first,entry.last]){
              if(!selector?.sunset || selector.after)continue;
              const sunset=lunarDate(span,selector,lunar)-selector.offsetDays+startOfSunset;
              if(sunset>=span.endExclusive.instant)diagnostics.push(entry.label+': numbered sunset falls after the phase');
            }
          }
        }catch(error){diagnostics.push(entry.label+': '+error.message);}
      }
    }
    events.sort((a,b)=>a.start-b.start || a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
    return {events,issues:[...new Set(diagnostics)]};
  }
  return {forRange};
}
