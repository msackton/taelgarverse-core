const modulo=(value,base)=>(value%base+base)%base;
const pad=(value,width=2)=>String(value).padStart(width,'0');
const hoursPerDay=24;
const civilDatePattern=/^(\d{1,4})(?:-(\d{1,2}|[1-9]\d{2})(?:-(\d{1,2}|[1-9]\d{2}))?)?$/;
const validNames=names=>Array.isArray(names) && names.length>0 && names.every(name=>typeof name==='string' && name.trim());

// Day 0 is the first day of the selected civil calendar. The backend owns the
// mapping between that calendar and the shared clock.
export function createCampaignCalendar(backend,data,id=data.defaultCalendar) {
  const definition=data.calendars[id];
  if(definition?.type!=='fixed')throw new Error('Month browsing requires a fixed calendar');
  const {weekdayAnchor}=definition;
  const weekdays=definition.weekdays;
  if(!validNames(weekdays) || !Number.isInteger(weekdayAnchor?.weekday) || weekdayAnchor.weekday<0 || weekdayAnchor.weekday>=weekdays.length) {
    throw new Error('The '+id+' calendar needs weekdays and a weekday anchor');
  }
  const monthCount=definition.monthLengths.length;
  const {monthNames=definition.monthLengths.map((_,index)=>String(index+1))}=definition;
  if(!validNames(monthNames) || monthNames.length!==monthCount) {
    throw new Error('The '+id+' calendar needs one name per month');
  }
  const {startHour:firstHour}=backend.resolveDate(id+' 1-01-01');

  function parseDate(value) {
    const match=(typeof value==='string' || typeof value==='number') && civilDatePattern.exec(String(value).trim());
    if(!match)throw new Error('Use a '+id+' year, YYYY-MM, or YYYY-MM-DD date');
    const [,yearText,monthText,dayText]=match;
    const date=[yearText,...[monthText,dayText].filter(part=>part!==undefined).map(part=>pad(part))].join('-');
    let range;
    try{range=backend.resolveDate(id+' '+date);}
    catch(error){throw new Error(date+' is not a valid '+id+' date (no leap days)',{cause:error});}
    return {year:Number(yearText),month:Number(monthText??1),day:Number(dayText??1),precision:range.precision,original:value,
      start:(range.startHour-firstHour)/hoursPerDay,endExclusive:(range.endHourExclusive-firstHour)/hoursPerDay};
  }

  function validateFullDate(value) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new Error('Use YYYY-MM-DD for a '+id+' date');
    parseDate(value);
    return value;
  }

  function dateAtDay(day) {
    const date=backend.dateAtHour(firstHour+Math.floor(day)*hoursPerDay,id);
    if(!date)throw new RangeError('Day falls outside the '+id+' calendar');
    return {year:date.year,month:date.month,day:date.day};
  }

  function dateString(day) {
    const date=dateAtDay(day);
    return [pad(date.year,4),pad(date.month),pad(date.day)].join('-');
  }

  const anchor=parseDate(weekdayAnchor.date);
  if(anchor.precision!=='day')throw new Error('The '+id+' weekday anchor needs a complete date');
  const weekday=day=>modulo(day-anchor.start+weekdayAnchor.weekday,weekdays.length);

  function month(year,monthNumber) {
    const period=parseDate(year+'-'+pad(monthNumber));
    const days=Math.ceil(period.endExclusive-period.start),offset=weekday(period.start);
    return {year,month:monthNumber,start:period.start,endExclusive:period.endExclusive,days,offset,
      weeks:Math.ceil((offset+days)/weekdays.length)};
  }

  return {id,firstHour,monthNames,monthCount,weekdays,
    parseDate,validateFullDate,dateAtDay,dateString,weekday,month};
}

export function calendarSourcePath(source) {
  const normalized=source.replaceAll('\\','/'),parts=normalized.split('/'),folders=parts.slice(0,-1);
  return !parts.some(part=>part.startsWith('.')) && !folders.some(part=>part.startsWith('_') || part.toLowerCase()==='worldbuilding') && parts.at(-1)!=='AGENTS.md' && !/^assets?\/dm(?:\/|$)/i.test(normalized);
}
