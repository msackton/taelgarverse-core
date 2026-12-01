import {createCalendarBackend} from './calendar-engine.mjs';
import {createCalendarLabels,formatCalendarDate} from './calendar-labels.mjs';
import {createCivilDays} from './campaign-calendar.mjs';
import {hoursPerDay} from './calendar-date.mjs';
import {createLunarCalendar} from './lunar.mjs';

const fallbackMonths=['January','February','March','April','May','June','July','August','September','October','November','December'];
const drOnly={clock:'DR',defaultCalendar:'DR',calendars:{DR:{type:'fixed',
  monthLengths:[31,28,31,30,31,30,31,31,30,31,30,31],monthNames:fallbackMonths,
  weekdays:['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
  weekdayAnchor:{date:'1715-05-02',weekday:'Sunday'}}}};
const runtimes=new WeakMap();

// Old publications and vaults can render their original DR-only content without a definitions file.
export function eventCalendarRuntime(definitions=drOnly) {
  if(!runtimes.has(definitions)){
    const backend=createCalendarBackend(definitions);
    const civil=createCivilDays(backend,definitions.defaultCalendar);
    const labels=createCalendarLabels(backend,definitions);
    const lunar=definitions.moon?createLunarCalendar(backend,definitions,civil):undefined;
    runtimes.set(definitions,{backend,definitions,civil,labels,lunar});
  }
  return runtimes.get(definitions);
}

function resolveEndpoint(backend,value,calendar,uncertain) {
  if(typeof value!=='string' && !Number.isSafeInteger(value))throw new RangeError('Expected a calendar date');
  let expression=String(value).trim();
  // Legacy DR fields accept one-digit months and days. Keep their original spelling.
  expression=expression.replace(/^((?:DR )?\d{1,4})-(\d{1,2})(?:-(\d{1,2}))?(?=$|[ T])/,(_,year,month,day)=>
    year+'-'+month.padStart(2,'0')+(day?'-'+day.padStart(2,'0'):''));
  if(calendar && !expression.startsWith(calendar+' '))expression=calendar+' '+expression;
  const resolved=backend.resolveDate(expression);
  if(calendar && resolved.calendar!==calendar)throw new RangeError('Date must use '+calendar);
  const {startHour,endHourExclusive}=resolved;
  return {value,expression,calendar:resolved.calendar,precision:resolved.precision,
    uncertain:!!(uncertain || resolved.uncertain),ranges:resolved.ranges??[{startHour,endHourExclusive}]};
}

function mergedRanges(ranges) {
  const result=[];
  for(const range of ranges.sort((a,b)=>a.startHour-b.startHour)){
    const previous=result.at(-1);
    if(previous && range.startHour<=previous.endHourExclusive)
      previous.endHourExclusive=Math.max(previous.endHourExclusive,range.endHourExclusive);
    else result.push({...range});
  }
  return result;
}

export function resolveEventTime(backend,start,end,{calendar,uncertainStart=false,uncertainEnd=false}={}) {
  // This legacy spelling is accepted wherever an authored one-off accepts two bounds.
  if(typeof start==='string' && /\s+to\s+/i.test(start)){
    const parts=start.split(/\s+to\s+/i);
    if(parts.length!==2 || end!==undefined && end!==null && end!=='')throw new RangeError('Specify one event end');
    [start,end]=parts;
  }
  const first=resolveEndpoint(backend,start,calendar,uncertainStart);
  const unknown=end!==undefined && (end===null || typeof end==='string' && /^(?:unknown)?$/i.test(end.trim()));
  const last=end===undefined || unknown?undefined:resolveEndpoint(backend,end,calendar,uncertainEnd);
  let ranges=first.ranges;
  if(last){
    const spans=[];
    for(const from of first.ranges)for(const to of last.ranges)
      if(from.startHour<to.endHourExclusive)spans.push({startHour:from.startHour,endHourExclusive:to.endHourExclusive});
    if(!spans.length)throw new RangeError('Event end precedes its start');
    ranges=mergedRanges(spans);
  }
  const definiteDay=e=>['day','hour'].includes(e.precision) && e.ranges.length===1 && !e.uncertain;
  return {first,...(last?{last}:{}),endState:unknown?'unknown':last?'through':'point',
    ranges,startHour:ranges[0].startHour,endHourExclusive:ranges.at(-1).endHourExclusive,
    exactDays:!unknown && definiteDay(first) && (!last || definiteDay(last))};
}

export function eventTimeOverlaps(time,ranges) {
  return ranges.some(window=>time.ranges.some(range=>
    range.startHour<window.endHourExclusive && window.startHour<range.endHourExclusive));
}

function sameEndpoint(left,right) {
  return left.precision===right.precision && left.uncertain===right.uncertain &&
    left.ranges.length===right.ranges.length && left.ranges.every((range,i)=>
      range.startHour===right.ranges[i].startHour && range.endHourExclusive===right.ranges[i].endHourExclusive);
}

export function sameEventTime(a,b) {
  if((a.endState==='unknown')!==(b.endState==='unknown') || !sameEndpoint(a.first,b.first))return false;
  if(a.last && b.last)return sameEndpoint(a.last,b.last);
  if(!a.last && !b.last)return true;
  // An explicit same-day end is an alternative spelling of a day event. A span
  // with two month-precision endpoints is still a span within that month.
  return a.exactDays && b.exactDays && sameEndpoint(a.last??a.first,b.last??b.first);
}

export function isDefinitelyOngoing(time,dayStartHour) {
  if(!time.last)return false;
  const day=hour=>Math.floor(hour/hoursPerDay);
  return day(time.first.ranges.at(-1).endHourExclusive-1)<day(dayStartHour) &&
    day(dayStartHour)<day(time.last.ranges[0].startHour);
}

const ordinal=n=>n+((n%100>=11 && n%100<=13)?'th':({1:'st',2:'nd',3:'rd'}[n%10]??'th'));
const withUncertainty=(text,uncertain)=>uncertain?'('+text+')':text;

function targetDefinition(definitions,id,style) {
  const def=definitions.calendars[id];
  const display=def.civilCalendar?definitions.calendars[def.civilCalendar]:def;
  if(style!=='short' || !display.monthNames)return display;
  return {...display,monthNames:display.monthNames.map(name=>name.slice(0,3))};
}

function projectionStatus(endpoint,target,backend) {
  if(!target || target===endpoint.calendar)return 'ok';
  const statuses=endpoint.ranges.map(range=>backend.projectRange(range,target).status);
  if(statuses.every(status=>status==='unavailable'))return 'unavailable';
  if(statuses.some(status=>status==='unavailable' || status==='partial'))return 'partial';
  if(statuses.includes('ambiguous') || endpoint.ranges.length>1)return 'ambiguous';
  return 'ok';
}

export function eventProjectionStatus(time,target,{backend}) {
  const first=projectionStatus(time.first,target,backend);
  const last=time.last?projectionStatus(time.last,target,backend):first;
  if(first===last)return first;
  if([first,last].some(s=>s==='partial' || s==='unavailable'))return 'partial';
  return 'ambiguous';
}

function periodExpression(date,calendar,precision) {
  if(precision==='month' && date.month===undefined)return;
  const period=String(date.year)+(precision==='month'?'-'+String(date.month).padStart(2,'0'):'');
  return calendar+' '+(date.dynasty?date.dynasty+' ':'')+period+(date.monarch?' '+date.monarch:'');
}

function periodLabel(date,calendar,precision,display,style) {
  return calendar==='DR'?dateLabel(date,calendar,precision,display,style):periodExpression(date,calendar,precision);
}

// A source month/year can coincide exactly with a whole period in the target.
// Comparing its complete coverage also handles truncated and disjoint regnal periods.
function matchingPeriod(endpoint,date,target,context,display,style) {
  const expression=periodExpression(date,target,endpoint.precision);
  if(!expression)return;
  const resolved=context.backend.resolveDate(expression);
  const [range]=endpoint.ranges,parts=resolved.ranges??[resolved];
  if(parts.length===1 && parts[0].startHour===range.startHour && parts[0].endHourExclusive===range.endHourExclusive)
    return periodLabel(date,target,endpoint.precision,display,style);
}

function nativeLabel(endpoint,{backend,definitions},style) {
  const {calendar,precision,ranges,expression}=endpoint;
  const raw=expression.startsWith(calendar+' ')?expression.slice(calendar.length+1):expression;
  if(ranges.length>1)return calendar+' '+raw;
  const date=backend.dateAtHour(ranges[0].startHour,calendar);
  if(!date)return calendar+' '+raw;
  const display=targetDefinition(definitions,calendar,style);
  if(precision==='year' || precision==='month')return periodLabel(date,calendar,precision,display,style)??(calendar+' '+raw);
  return dateLabel(date,calendar,precision,display,style);
}

// Exact dates in a chosen reckoning use one format regardless of the source reckoning.
function dateLabel(date,calendar,precision,display,style) {
  if(calendar!=='DR')return formatCalendarDate(date,calendar,display,false)+hourLabel(date,precision);
  if(precision==='year')return 'DR '+date.year;
  const month=display.monthNames?.[date.month-1]??fallbackMonths[date.month-1];
  if(precision==='month')return month+' '+date.year;
  return month+' '+(style?date.day:ordinal(date.day))+', '+date.year+(style?' DR':'')+hourLabel(date,precision);
}

function hourLabel(date,precision) {
  return precision==='hour'?' '+String(date.hour).padStart(2,'0')+':00':'';
}

export function formatEventTime(time,target,context,{style,format}={}) {
  style??=format;
  const {backend,definitions}=context;
  if(target && !Object.hasOwn(definitions.calendars,target))throw new RangeError('Unknown calendar: '+target);
  function endpointLabel(endpoint) {
    let text=nativeLabel(endpoint,context,style);
    if(target && target!==endpoint.calendar && projectionStatus(endpoint,target,backend)==='ok'){
      const display=targetDefinition(definitions,target,style);
      const {first,last}=backend.projectRange(endpoint.ranges[0],target);
      if(endpoint.precision==='day' || endpoint.precision==='hour'){
        text=dateLabel(first,target,endpoint.precision,display,style);
      }else{
        const period=matchingPeriod(endpoint,first,target,context,display,style);
        if(period)text=period;
        else{
          const a=formatCalendarDate(first,target,display,false);
          const b=formatCalendarDate(last,target,display,false);
          text=a===b?a:'within '+a+' – '+b;
        }
      }
    }
    return withUncertainty(text,endpoint.uncertain);
  }
  // Preserve compact alternate-calendar labels for ordinary spans in timelines.
  const {first,last}=time;
  if(last && time.exactDays && !style && target && target!=='DR' &&
      first.precision==='day' && last.precision==='day'){
    const labels=context.labels??createCalendarLabels(backend,definitions);
    const label=labels.formatRange(first.expression,last.expression,target);
    if(label)return label;
  }
  const start=endpointLabel(first);
  if(time.endState==='unknown')return start+' (end unknown)';
  if(!last)return start;
  const end=endpointLabel(last);
  return start===end?start:start+' - '+end;
}
