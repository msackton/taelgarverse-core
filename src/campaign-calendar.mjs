import {daysPerYear,hoursPerDay,parseCalendarDate} from './calendar-date.mjs';

const modulo=(value,base)=>(value%base+base)%base;
const pad=(value,width=2)=>String(value).padStart(width,'0');

// Day 0 is the first day of the selected civil calendar. The backend owns the
// mapping between that calendar and the shared clock.
export function createCivilDays(backend,id) {
  const {startHour:firstHour}=backend.resolveDate(id+' 1/1 00:00');

  function parseDate(value) {
    const date=(typeof value==='string' || typeof value==='number') &&
      String(value).trim().replace(/-(\d)(?=-|$)/g,'-0$1');
    const parsed=date && parseCalendarDate(date);
    if(!parsed || parsed.year>9999 || (parsed.calendar && parsed.calendar!==id) || parsed.monarch || parsed.precision==='hour') {
      throw new Error('Use a '+id+' year, YYYY-MM, YYYY-MM-DD, or year/day-of-year date');
    }
    let range;
    try{range=backend.resolveDate(parsed.calendar?date:id+' '+date);}
    catch(error){throw new Error(date+' is not a valid '+id+' date (no leap days)',{cause:error});}
    const start=(range.startHour-firstHour)/hoursPerDay;
    return {...dateAtDay(start),precision:range.precision,original:value,start,
      endExclusive:(range.endHourExclusive-firstHour)/hoursPerDay};
  }

  function validateFullDate(value) {
    const parsed=typeof value==='string' && parseCalendarDate(value.trim());
    if(parsed?.precision!=='day')throw new Error('Use a complete '+id+' date in YYYY-MM-DD or year/day-of-year format');
    return dateString(parseDate(value).start);
  }

  function dateAtDay(day) {
    const date=backend.dateAtHour(firstHour+Math.floor(day)*hoursPerDay,id);
    if(!date)throw new RangeError('Day falls outside the '+id+' calendar');
    const {hour,...label}=date;
    return label;
  }

  function dateString(day) {
    const date=dateAtDay(day);
    return date.month===undefined ? pad(date.year,4)+'/'+date.dayOfYear :
      [pad(date.year,4),pad(date.month),pad(date.day)].join('-');
  }

  return {backend,id,firstHour,parseDate,validateFullDate,dateAtDay,dateString};
}

export function createCampaignCalendar(backend,data,id=data.defaultCalendar) {
  const definition=data.calendars[id];
  if(definition?.type!=='fixed')throw new Error('Month browsing requires a fixed calendar');
  const {weekdayAnchor,weekdays,daysOutsideMonths=[],daysOutsideWeek=[],dayLabels={}}=definition;
  if(!weekdays || !weekdayAnchor) {
    throw new Error('The '+id+' calendar needs weekdays and a weekday anchor');
  }
  const monthCount=definition.monthLengths.length;
  const {monthNames=definition.monthLengths.map((_,index)=>String(index+1))}=definition;
  const dayOfYear=day=>modulo(Math.floor(day),daysPerYear)+1;
  const weekless=new Set(daysOutsideWeek);
  const standalone=new Set(daysOutsideMonths);
  // Count participating days before each position, then repeat for every year.
  const weekSteps=[0];
  for(let day=1;day<=daysPerYear;day++)weekSteps.push(weekSteps.at(-1)+(weekless.has(day)?0:1));

  const civil=createCivilDays(backend,id);
  const {parseDate,dateAtDay}=civil;
  const anchor=parseDate(weekdayAnchor.date);
  const weekStep=day=>Math.floor(day/daysPerYear)*weekSteps.at(-1)+weekSteps[dayOfYear(day)-1];
  const weekdayOffset=weekdays.indexOf(weekdayAnchor.weekday)-weekStep(anchor.start);
  const weekday=day=>weekless.has(dayOfYear(day))?null:modulo(weekStep(day)+weekdayOffset,weekdays.length);
  const dayLabel=day=>dayLabels[dayOfYear(day)];

  // Display a standalone day with its preceding month, or with the first
  // month when it falls before that month begins.
  function monthForDay(day) {
    while(dayOfYear(day)>1 && standalone.has(dayOfYear(day)))day--;
    return dateAtDay(day).month??1;
  }

  function month(year,monthNumber) {
    const period=parseDate(year+'-'+pad(monthNumber));
    const yearStart=(year-1)*daysPerYear;
    const displayStart=monthNumber===1?yearStart:period.start;
    const yearEnd=parseDate(year).endExclusive;
    let displayEnd=period.endExclusive;
    while(displayEnd<yearEnd && standalone.has(dayOfYear(displayEnd)))displayEnd=Math.min(displayEnd+1,yearEnd);
    const days=Math.ceil(period.endExclusive-period.start);
    const daysWithWeekdays=weekStep(Math.ceil(period.endExclusive))-weekStep(period.start);
    const offset=modulo(weekStep(period.start)+weekdayOffset,weekdays.length);
    return {year,month:monthNumber,start:period.start,endExclusive:period.endExclusive,days,offset,
      displayStart,displayEnd,weeks:Math.ceil((offset+daysWithWeekdays)/weekdays.length)};
  }

  return {...civil,monthNames,monthCount,weekdays,dayLabel,weekday,month,monthForDay};
}

export function calendarSourcePath(source) {
  const normalized=source.replaceAll('\\','/'),parts=normalized.split('/'),folders=parts.slice(0,-1);
  return !parts.some(part=>part.startsWith('.')) && !folders.some(part=>part.startsWith('_') || part.toLowerCase()==='worldbuilding') && parts.at(-1)!=='AGENTS.md' && !/^assets?\/dm(?:\/|$)/i.test(normalized);
}
