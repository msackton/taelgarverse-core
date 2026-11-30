const watches=['Dusk','Midnight','Dawn'];
const watchMinutes=4*60,nightMinutes=watches.length*watchMinutes;

function phaseName(name) {
  const label=name.toLowerCase().replace(' quarter','-quarter');
  return label.endsWith('moon')?label:label+' moon';
}

function relativeTime(minute) {
  if(minute===0)return 'at sunset';
  if(minute===nightMinutes)return 'at sunrise';
  const beforeSunrise=minute>=watchMinutes*2;
  const elapsed=beforeSunrise?nightMinutes-minute:minute;
  const anchor=beforeSunrise?'before sunrise':'after sunset';
  if(elapsed<5)return 'just '+anchor;
  const increment=elapsed<45?5:15;
  const rounded=Math.round(elapsed/increment)*increment;
  const hours=Math.floor(rounded/60),minutes=rounded%60;
  const duration=[];
  if(hours)duration.push(hours+' '+(hours===1?'hour':'hours'));
  if(minutes)duration.push(minutes+' minutes');
  return 'about '+duration.join(' ')+' '+anchor;
}

function skySpans({sunset,sunrise,visible}) {
  const spans=[];
  let start=sunset;
  for(const span of visible) {
    if(start.instant<span.start.instant)spans.push({start,endExclusive:span.start});
    spans.push({...span,phase:phaseName(span.name)});
    start=span.endExclusive;
  }
  if(start.instant<sunrise.instant)spans.push({start,endExclusive:sunrise});
  return spans;
}

function skyDescription(span,atSunset=false) {
  const when=atSunset?' at sunset':'';
  return span.phase?'A '+span.phase+' is up'+when+'.':'Moonless'+when+'.';
}

function isHorizonCrossing(night,edge,point) {
  return night.aboveHorizon.some(pass=>pass[edge].instant===point.instant);
}

function describeChange(previous,span,night) {
  const when=relativeTime(span.start.minutesAfterSunset);
  if(!span.phase) {
    return isHorizonCrossing(night,'set',span.start)
      ? 'The Moon sets '+when+'.'
      : 'The sky becomes moonless '+when+'.';
  }
  if(previous.phase) {
    const next=span.kind==='full'?'full':'a '+span.phase;
    return 'It becomes '+next+' '+when+'.';
  }
  const action=isHorizonCrossing(night,'rise',span.start)?' rises ':' becomes visible ';
  return 'A '+span.phase+action+when+'.';
}

function describeChanges(night,spans,formatRise) {
  const changes=spans.slice(1).map((span,index)=>({
    instant:span.start.instant,
    text:describeChange(spans[index],span,night),
  }));
  for(const {rise} of night.aboveHorizon) {
    if(rise.kind==='new' && rise.instant>=night.sunset.instant) {
      const when=relativeTime(rise.minutesAfterSunset);
      changes.push({instant:rise.instant,text:'The new Moon rises '+when+' ('+formatRise(rise)+'), while dark.'});
    }
  }
  return changes.sort((a,b)=>a.instant-b.instant);
}

function summarizeWatches(night,spans,changes) {
  const rows=[];
  for(let i=0;i<watches.length;i++) {
    const start=night.sunset.instant+i*watchMinutes/1440;
    const endExclusive=night.sunset.instant+(i+1)*watchMinutes/1440;
    const first=spans.find(span=>span.endExclusive.instant>start);
    const lines=first!==spans[0] && first.start.instant===start?[]:[skyDescription(first)];
    for(const change of changes)if(change.instant>=start && change.instant<endExclusive)lines.push(change.text);
    const text=lines.join(' ');
    const previous=rows.at(-1);
    if(previous?.text===text)previous.last=watches[i];
    else rows.push({first:watches[i],last:watches[i],text});
  }
  return rows.map(({first,last,text})=>({watch:first===last?first:first+' through '+last.toLowerCase(),text}));
}

function shortHours(quarters) {
  const hours=Math.floor(quarters/4),fraction=['','¼','½','¾'][quarters%4];
  return (hours?String(hours):'')+fraction+'h';
}

function moonlightCue(night) {
  const {visible,sunset,sunrise}=night;
  if(!visible.length)return 'Dark';
  if(visible.some((span,i)=>i>0 && span.start.instant>visible[i-1].endExclusive.instant))return 'On and off';
  const start=visible[0].start,end=visible.at(-1).endExclusive;
  const atSunset=start.instant===sunset.instant,atSunrise=end.instant===sunrise.instant;
  if(atSunset && atSunrise)return 'All night';
  if(atSunset || atSunrise) {
    const quarters=Math.round((end.instant-start.instant)*96);
    if(quarters===nightMinutes/15)return 'Nearly all';
    return (atSunset?'First ':'Last ')+(quarters?shortHours(quarters):'<¼h');
  }
  const firstQuarter=Math.round(start.minutesAfterSunset/15);
  const finalQuarter=Math.round(end.minutesAfterSunset/15);
  if(firstQuarter===finalQuarter)return 'Brief moonlight';
  return (firstQuarter===0?'0h':shortHours(firstQuarter))+'–'+shortHours(finalQuarter)+' in';
}

export function describeMoonNight(night,formatRise) {
  if(!night)return {summary:'Moon visibility unavailable.',watches:[],markers:[]};
  const markers=[];
  if(night.newMoonNight)markers.push({kind:'new',label:'New Moon · Night '+night.newMoonNight});
  for(const rise of night.rises) {
    if(rise.kind==='full') {
      markers.push({kind:'full',label:'Full Moon · Night '+rise.fullMoonriseNumber+' · Rises at '+rise.time});
    }
  }
  const spans=skySpans(night);
  const changes=describeChanges(night,spans,formatRise);
  const events=changes.map(change=>change.text);
  let summary;
  if(!night.visible.length)summary=['Moonless all night.',...events].join(' ');
  else if(spans.length===1)summary='A '+spans[0].phase+' is up from sunset through sunrise.';
  else summary=[skyDescription(spans[0],true),...events,
    spans.at(-1).phase?'Up through sunrise.':'Moonless thereafter.'].join(' ');
  return {
    phase:night.visible[0]?.name,
    cue:night.newMoonNight?'New Moon':moonlightCue(night),
    summary,
    watches:summarizeWatches(night,spans,changes),
    markers,
  };
}
