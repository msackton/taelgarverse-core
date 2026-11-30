import {hoursPerYear} from './fixed-year-calendar.mjs';

export const lunarPhaseNames=['New moon','Waxing crescent','First quarter','Waxing gibbous','Full moon','Waning gibbous','Last quarter','Waning crescent'];
const modulo=(value,base)=>(value%base+base)%base;
const hoursPerDay=24,ticksPerHour=4,ticksPerDay=hoursPerDay*ticksPerHour;
const phaseIds=['new','waxing-crescent','first-quarter','waxing-gibbous','full','waning-gibbous','last-quarter','waning-crescent'];
const newIndex=0,fullIndex=4;

function timeString(minutes) {
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}

function pointAtTick(tick) {
  const instant=tick/ticksPerDay;
  const seconds=modulo(tick,ticksPerDay)*3600/ticksPerHour;
  const minutes=Math.floor(seconds/60);
  const remainder=seconds%60;
  const time=timeString(minutes)+(remainder ? ':'+String(remainder).padStart(2,'0') : '');
  return {instant,day:Math.floor(instant),time};
}

function validateInstant(instant) {
  if(!Number.isFinite(instant) || Math.abs(instant)*ticksPerDay>=Number.MAX_SAFE_INTEGER) {
    throw new RangeError('Lunar time must be a finite day within the supported range');
  }
}

function validateInterval(from,to) {
  validateInstant(from);
  validateInstant(to);
  if(to<from)throw new Error('Lunar interval end precedes its start');
}

export function createLunarCalendar(backend,data,calendar) {
  if(!data.moon)throw new Error('The vault calendar needs a moon definition');
  const {periodHours,fullMoon,fullWindowStart,fullWindowHours,newWindowHours,dailySampleHour}=data.moon;
  const {lunarObservances={},lunarRitualWindows={}}=data;
  const cycleTicks=periodHours*ticksPerHour;
  if(!Number.isSafeInteger(periodHours) || periodHours<1 || !Number.isSafeInteger(cycleTicks)) {
    throw new Error('The lunar period must be a positive whole number of hours within the supported range');
  }
  if(!Number.isInteger(dailySampleHour) || dailySampleHour<0 || dailySampleHour>=hoursPerDay) {
    throw new Error('The daily moon sample hour must be an integer from 0 through 23');
  }

  function windowHalfWidth(hours,name) {
    if(!Number.isSafeInteger(hours) || hours<1 || hours>=periodHours/2) {
      throw new Error('The '+name+' moon window must be a positive whole number of hours shorter than half the period');
    }
    return hours*ticksPerHour/2;
  }

  const fullHalfWidth=windowHalfWidth(fullWindowHours,'full');
  const newHalfWidth=windowHalfWidth(newWindowHours,'new');
  const startsWindow=fullWindowStart!==undefined;
  if(startsWindow===(fullMoon!==undefined)) {
    throw new Error('Specify exactly one of fullWindowStart and fullMoon');
  }
  const anchorValue=startsWindow ? fullWindowStart : fullMoon;
  const anchor=backend.resolveDate(anchorValue);
  const anchorTick=(anchor.startHour-calendar.firstHour)*ticksPerHour;
  if(anchor.precision!=='hour' || anchor.uncertain || anchor.endHourExclusive-anchor.startHour!==1 || !Number.isSafeInteger(anchorTick)) {
    throw new Error('The lunar anchor must resolve to a single hour');
  }
  const halfCycle=cycleTicks/2,quarterCycle=cycleTicks/4;
  const fullTick=anchorTick+(startsWindow ? fullHalfWidth : 0);
  const newTick=fullTick+halfCycle;
  validateInstant(fullTick/ticksPerDay);
  const anchorDate=backend.dateAtHour(anchor.startHour,calendar.id);
  const anchorLabel=anchorDate ? calendar.dateString(anchorTick/ticksPerDay)+' at '+timeString(anchorDate.hour*60) : anchorValue;

  function nearestTick(instant,origin) {
    const cycles=Math.round((instant*ticksPerDay-origin)/cycleTicks);
    return origin+cycles*cycleTicks;
  }

  function withinWindow(instant,origin,halfWidth) {
    const center=nearestTick(instant,origin);
    return instant>=(center-halfWidth)/ticksPerDay && instant<(center+halfWidth)/ticksPerDay;
  }

  function phaseIndex(instant,phase) {
    if(withinWindow(instant,newTick,newHalfWidth))return newIndex;
    if(withinWindow(instant,fullTick,fullHalfWidth))return fullIndex;
    // Keep the other six phase boundaries. Outside a shortened window, the
    // adjacent crescent or gibbous phase extends to its edge.
    const index=Math.round(phase*phaseIds.length)%phaseIds.length;
    if(index===newIndex)return phase<0.5 ? 1 : 7;
    if(index===fullIndex)return phase<0.5 ? 3 : 5;
    return index;
  }

  function phase(instant) {
    validateInstant(instant);
    // Phase 0 is new, 0.25 first quarter, 0.5 full, and 0.75 last quarter.
    const phase=modulo(instant*ticksPerDay-newTick,cycleTicks)/cycleTicks;
    const index=phaseIndex(instant,phase);
    const illumination=index===fullIndex ? 1
      : index===newIndex ? 0
      : (1-Math.cos(2*Math.PI*phase))/2;
    return {instant,phase,index,kind:phaseIds[index],name:lunarPhaseNames[index],illumination};
  }

  function crossingAtTick(tick,index) {
    const point=pointAtTick(tick);
    return {id:'moon:'+(point.instant*8),kind:phaseIds[index],...point,phase:index/8,name:lunarPhaseNames[index]};
  }

  function windowAtTick(center,index,halfWidth) {
    return {
      kind:phaseIds[index],
      start:pointAtTick(center-halfWidth),
      endExclusive:pointAtTick(center+halfWidth),
      crossing:crossingAtTick(center,index),
    };
  }

  function crossings(from,to) {
    validateInterval(from,to);
    const result=[];
    // Compare day values to the bounds so adjacent intervals share the same
    // crossing instant even when its fraction of a day cannot be exact.
    for(let n=Math.floor((from*ticksPerDay-fullTick)/quarterCycle);;n++) {
      const tick=fullTick+n*quarterCycle,instant=tick/ticksPerDay;
      if(instant>=to)break;
      if(instant<from)continue;
      result.push(crossingAtTick(tick,modulo(n+2,4)*2));
    }
    return result;
  }

  function windows(from,to) {
    validateInterval(from,to);
    const result=[];
    if(from===to)return result;
    for(let n=Math.floor((from*ticksPerDay-fullTick)/halfCycle);;n++) {
      const center=fullTick+n*halfCycle;
      const index=modulo(n+1,2)*4;
      const halfWidth=index===fullIndex ? fullHalfWidth : newHalfWidth;
      const start=center-halfWidth,end=center+halfWidth;
      if(start/ticksPerDay>=to)break;
      if(end/ticksPerDay<=from)continue;
      result.push(windowAtTick(center,index,halfWidth));
    }
    return result;
  }

  function ritualWindows(ruleName,from,to) {
    if(!Object.hasOwn(lunarRitualWindows,ruleName))throw new Error('Unknown lunar ritual window: '+ruleName);
    validateInterval(from,to);
    if(from===to)return [];
    const {phase,extensionHours}=lunarRitualWindows[ruleName];
    const index=phaseIds.indexOf(phase);
    const origin=index===fullIndex ? fullTick : newTick;
    const halfWidth=(index===fullIndex ? fullHalfWidth : newHalfWidth)+extensionHours*ticksPerHour;
    validateInstant(halfWidth/ticksPerDay);
    const result=[];
    for(let n=Math.floor((from*ticksPerDay-origin-halfWidth)/cycleTicks);;n++) {
      const center=origin+n*cycleTicks;
      if((center-halfWidth)/ticksPerDay>=to)break;
      if((center+halfWidth)/ticksPerDay<=from)continue;
      result.push(windowAtTick(center,index,halfWidth));
    }
    return result;
  }

  function firstMoonrise(window,localOffsetHours=0) {
    const index=phaseIds.indexOf(window?.kind);
    if(index!==newIndex && index!==fullIndex)throw new Error('Moonrise requires a full or new moon window');
    if(!Number.isFinite(localOffsetHours))throw new Error('The local clock offset must be a finite number of hours');
    if(periodHours<=hoursPerDay)return null;

    const halfWidth=index===fullIndex ? fullHalfWidth : newHalfWidth;
    const origin=index===fullIndex ? fullTick : newTick;
    const startTick=nearestTick(window.crossing.instant,origin)-halfWidth;
    const startClock=modulo(startTick,ticksPerDay)/ticksPerHour+localOffsetHours;
    // On the equinox clock, new rises at 06:00 and full rises at 18:00.
    // The rise hour advances continuously with elongation, including while
    // waiting for the local clock to reach the horizon crossing.
    const drift=hoursPerDay/periodHours;
    const riseClock=(0.25+index/8)*hoursPerDay-drift*halfWidth/ticksPerHour;
    const elapsed=modulo(riseClock-startClock,hoursPerDay)/(1-drift);
    const instant=(startTick+elapsed*ticksPerHour)/ticksPerDay;
    if(instant>=(startTick+2*halfWidth)/ticksPerDay)return null;

    const localHours=startClock+elapsed;
    const day=Math.floor(startTick/ticksPerDay)+Math.floor(localHours/hoursPerDay);
    const minutes=Math.min(1439,Math.round(modulo(localHours,hoursPerDay)*60));
    return {instant,day,time:timeString(minutes)};
  }

  function observanceRule(ruleName) {
    if(!Object.hasOwn(lunarObservances,ruleName))throw new Error('Unknown lunar observance: '+ruleName);
    return lunarObservances[ruleName];
  }

  // The bounds select a midpoint. The vigil and feast can fall outside them.
  function observanceAfter(ruleName,after,before,{localOffsetHours=0,sunsetHour=18}={}) {
    const rule=observanceRule(ruleName);
    validateInterval(after,before);
    if(!Number.isFinite(localOffsetHours))throw new Error('The local clock offset must be a finite number of hours');
    if(!Number.isFinite(sunsetHour) || sunsetHour<0 || sunsetHour>=hoursPerDay) {
      throw new RangeError('Sunset must be a local clock hour from 0 up to 24');
    }
    const index=phaseIds.indexOf(rule.phase);
    const origin=index===fullIndex ? fullTick : newTick;
    const nearest=nearestTick(after,origin);
    const center=nearest/ticksPerDay>after ? nearest : nearest+cycleTicks;
    if(center/ticksPerDay>=before)return null;
    const halfWidth=index===fullIndex ? fullHalfWidth : newHalfWidth;
    const window=windowAtTick(center,index,halfWidth);

    // Convert local sunset to reference time before comparing it with the window.
    const sunsetOffset=(sunsetHour-localOffsetHours)/hoursPerDay;
    const dayAtStart=Math.floor(window.start.instant-sunsetOffset);
    validateInstant(dayAtStart);
    const firstSunsetDay=dayAtStart+Number(dayAtStart+sunsetOffset<window.start.instant);
    const vigilDay=firstSunsetDay+rule.sunsetOrdinal-1;
    const instant=vigilDay+sunsetOffset;
    if(instant>=window.endExclusive.instant)return null;

    const minutes=Math.min(1439,Math.round(sunsetHour*60));
    const feastDay=vigilDay+rule.daysAfterSunset;
    validateInstant(feastDay);
    return {window,vigil:{instant,day:vigilDay,time:timeString(minutes)},feastDay};
  }

  function observanceInYear(ruleName,year,options) {
    const {afterAnnualDate}=observanceRule(ruleName);
    if(!afterAnnualDate)throw new Error('Lunar observance has no annual date: '+ruleName);
    if(!Number.isSafeInteger(year) || year<1)throw new RangeError('The observance year must be a positive integer');
    const {calendar:dateCalendar,month,day}=afterAnnualDate;
    const monthDay=[month,day].map(value=>String(value).padStart(2,'0')).join('-');
    const {startHour}=backend.resolveDate(dateCalendar+' '+year+'-'+monthDay+' 00:00');
    const relativeHour=startHour-calendar.firstHour;
    return observanceAfter(ruleName,relativeHour/hoursPerDay,(relativeHour+hoursPerYear)/hoursPerDay,options);
  }

  // Older definitions select by first moonrise. Both forms return a local civil day.
  function firstObservanceAfter(ruleName,after,before,localOffsetHours=0) {
    if(Object.hasOwn(lunarObservances,ruleName)) {
      return observanceAfter(ruleName,after,before,{localOffsetHours})?.feastDay??null;
    }
    const rules=data.moonriseObservances;
    if(!rules || !Object.hasOwn(rules,ruleName))throw new Error('Unknown moonrise observance: '+ruleName);
    const rule=rules[ruleName];
    for(const window of windows(after,before)) {
      if(window.kind!==rule.phase)continue;
      const rise=firstMoonrise(window,localOffsetHours);
      if(rise && rise.instant>after && rise.instant<before)return rise.day+rule.daysAfterMoonrise;
    }
    return null;
  }

  function day(day) {
    if(!Number.isInteger(day))throw new Error('A lunar day must be an integer day');
    return {...phase(day+dailySampleHour/hoursPerDay),day,crossings:crossings(day,day+1)};
  }

  const dateTime=point=>calendar.dateString(point.day)+' '+point.time;
  return {anchorLabel,cycleDays:periodHours/hoursPerDay,dailySampleTime:timeString(dailySampleHour*60),
    phase,crossings,windows,ritualWindows,firstMoonrise,firstObservanceAfter,observanceAfter,observanceInYear,day,dateTime};
}
