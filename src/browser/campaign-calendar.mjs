import {eventProjectionStatus,formatEventTime,isDefinitelyOngoing} from '../event-time.mjs';
import {lunarPhaseNames} from '../lunar.mjs';
import {describeMoonNight} from './calendar-moon.mjs';

let nextDetailsId=0;

function isLongEvent(event) {
  return event.end-event.start+1>7;
}

export function campaignColor(id) {
  let hash=0;for(const letter of id)hash=(Math.imul(hash,31)+letter.charCodeAt(0))>>>0;
  return 'hsl('+hash%360+' 58% 50%)';
}

function civilDateLabel(civil,day,{withWeekday=false,short=false}={}) {
  const date=civil.dateAtDay(day);
  const label=civil.dayLabel(day)??(date.month===undefined?'Day '+date.dayOfYear:date.day+' '+civil.monthNames[date.month-1]);
  const weekday=withWeekday?civil.weekdays[civil.weekday(day)]:null;
  return (weekday?weekday+', ':'')+label+(short?' ':' '+date.year+' ')+civil.id;
}

// Browsing is local view state. Only the normal plugin setting selects the
// campaign used by date queries; this view never changes a campaign's date.
export function mountCampaignCalendar(root,{loadCalendar,initialDate,saveCalendar,openEvent}) {
  const doc=root.ownerDocument;
  let state,data,disposed=false,sequence=0;
  let selectedDay,tooltipTarget,alternateCalendar='';
  const selectedSessions=new Set(),selectedLayers=new Set();
  const visibleDays=new Map();
  const el=(tag,cls,text,parent)=>{const node=doc.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;parent?.append(node);return node;};
  const button=(text,action,parent)=>{const node=el('button','',text,parent);node.type='button';node.dataset.calendarAction=action;return node;};
  const dot=(campaign,parent)=>{const node=el('span','tc-campaign-dot',null,parent);node.style.setProperty('--tc-dot',campaignColor(campaign.id));return node;};
  root.replaceChildren();root.classList.add('taelgar-calendar');
  const navigation=el('nav','tc-navigation',null,root);navigation.setAttribute('aria-label','Browse calendar months');
  const previousMonth=button('←','previous',navigation);previousMonth.setAttribute('aria-label','Previous month');
  const month=el('select','',null,navigation);month.setAttribute('aria-label','Month');month.dataset.calendarField='month';
  const year=el('input','tc-year',null,navigation);year.type='number';year.min='1';year.max='9999';year.dataset.calendarField='year';
  const era=el('span','','',navigation),nextMonth=button('→','next',navigation);nextMonth.setAttribute('aria-label','Next month');
  const today=button('Active date','today',navigation);
  const dateLabelPicker=el('label','tc-date-label-picker',null,navigation);dateLabelPicker.hidden=true;
  el('span','','Campaign calendar',dateLabelPicker);
  const dateLabelSelect=el('select','',null,dateLabelPicker);dateLabelSelect.dataset.calendarField='date-labels';
  const filter=el('label','tc-campaign-filter',null,navigation),showAll=el('input','',null,filter);
  showAll.type='checkbox';showAll.checked=false;showAll.dataset.calendarField='show-all-campaigns';
  el('span','','Show all campaigns',filter);
  const campaignBar=el('div','tc-campaign-bar',null,root);
  const current=el('p','tc-current','',campaignBar);
  const legend=el('div','tc-campaigns',null,campaignBar);legend.setAttribute('aria-label','Jump to a campaign date');
  const sessionFilter=el('details','tc-session-filter',null,root);
  sessionFilter.hidden=true;
  el('summary','','Sessions',sessionFilter);
  const sessionOptions=el('div','tc-session-options',null,sessionFilter);
  const layers=el('details','tc-session-filter',null,root);
  el('summary','','Additional events',layers);
  const layerOptions=el('div','tc-session-options',null,layers);
  for(const [key,title] of [['born','Births'],['died','Deaths'],['created','Creations and foundings'],['destroyed','Destructions'],['inline','Dated list entries']]){
    const label=el('label','tc-campaign-filter',null,layerOptions);
    const checkbox=el('input','',null,label);
    checkbox.type='checkbox';checkbox.dataset.calendarField='event-layer';checkbox.value=key;
    el('span','',title,label);
  }
  const status=el('p','tc-status','Loading campaign dates…',root);status.setAttribute('aria-live','polite');
  const eventIssues=el('details','tc-event-issues',null,root);eventIssues.hidden=true;
  const eventIssuesTitle=el('summary','',null,eventIssues);
  const eventIssuesList=el('ul','',null,eventIssues);
  const layout=el('div','tc-layout',null,root);
  const monthPane=el('div','tc-month',null,layout);
  const grid=el('table','tc-grid',null,monthPane);
  const moonLegend=el('div','tc-moon-legend',null,monthPane);
  moonLegend.hidden=true;
  for(const [kind,label] of [['full','Full at moonrise'],['new','New-Moon night']]) {
    const item=el('span','tc-moon-key',null,moonLegend);
    el('span','tc-moon-marker',null,item).dataset.phase=kind;
    el('span','',label,item);
  }
  const periodSection=el('details','tc-period-events',null,monthPane);
  const periodSummary=el('summary','',null,periodSection);
  const periodList=el('ul','',null,periodSection);
  periodSection.hidden=true;
  const details=el('section','tc-day-panel',null,layout);
  details.id='tc-day-panel-'+ ++nextDetailsId;
  details.hidden=true;
  const detailsHeader=el('header','',null,details);
  detailsHeader.setAttribute('aria-live','polite');
  const detailsTitle=el('h3','',null,detailsHeader);
  detailsTitle.id=details.id+'-title';
  details.setAttribute('aria-labelledby',detailsTitle.id);
  const referenceDate=el('p','tc-reference-date',null,detailsHeader);
  const eventsSection=el('section','tc-day-section',null,details);
  el('h4','','Events',eventsSection);
  const events=el('div','tc-day-events',null,eventsSection);
  const datedEvents=el('div','tc-dated-events',null,events);
  const ongoing=el('details','tc-ongoing-events',null,events);
  const ongoingSummary=el('summary','',null,ongoing);
  const ongoingList=el('ul','',null,ongoing);
  const sky=el('section','tc-day-section tc-sky',null,details);
  el('h4','','Sky',sky);
  const skyEvents=el('ul','tc-solar-events',null,sky);
  skyEvents.hidden=true;
  const overview=el('p','tc-sky-overview',null,sky);
  const markerDetail=el('p','tc-moon-marker-detail',null,sky);
  const watchDetails=el('details','tc-watch-details',null,sky);
  const watchSummary=el('summary','','Moon watches',watchDetails);
  const watchList=el('dl','',null,watchDetails);
  // Obsidian workspace leaves establish a containing block and clip fixed
  // descendants. Keep the tooltip in this window's viewport instead.
  const tooltip=el('div','taelgar-calendar-tooltip',null,doc.body);
  tooltip.hidden=true;
  tooltip.setAttribute('aria-hidden','true');
  const controls=[previousMonth,month,year,nextMonth,today,dateLabelSelect];
  for(const control of controls)control.disabled=true;

  function moonIcon(name,parent) {
    const icon=el('span','tc-moon-icon',name?null:'—',parent);
    icon.setAttribute('aria-hidden','true');
    if(!name)return;
    const phase=lunarPhaseNames.indexOf(name)/lunarPhaseNames.length;
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');icon.append(svg);
    const shape=(tag,attributes)=>{const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));svg.append(node);};
    shape('circle',{cx:12,cy:12,r:9,class:'tc-moon-shadow'});
    const waxing=phase<0.5,outer=waxing?1:0,returning=waxing?(phase<0.25?0:1):(phase<0.75?0:1),radius=Math.abs(Math.cos(2*Math.PI*phase))*9;
    if(name!=='New moon')shape('path',{d:'M12 3 A9 9 0 0 '+outer+' 12 21 A'+Math.max(radius,0.00001).toFixed(5)+' 9 0 0 '+returning+' 12 3 Z',class:'tc-moon-light'});
    shape('circle',{cx:12,cy:12,r:9,class:'tc-moon-outline'});
  }
  function hideTooltip() {
    tooltipTarget=null;
    tooltip.hidden=true;
  }
  function showTooltip(control,anchor) {
    if(tooltipTarget===anchor)return;
    const {forecast}=visibleDays.get(control.dataset.nightDate);
    tooltipTarget=anchor;
    tooltip.textContent=[forecast.summary,...forecast.markers.map(({label})=>label)].join(' ');
    tooltip.hidden=false;
    const rect=anchor.getBoundingClientRect(),view=doc.defaultView;
    const width=tooltip.offsetWidth??0,height=tooltip.offsetHeight??0;
    const left=Math.max(8,Math.min(rect.left,(view?.innerWidth??800)-width-8));
    const below=rect.bottom+6;
    const top=below+height<=(view?.innerHeight??600)-8?below:Math.max(8,rect.top-height-6);
    tooltip.style.left=left+'px';
    tooltip.style.top=top+'px';
  }
  function appendEvent(list,event,label) {
    const item=el('li','',null,list);
    if(openEvent) {
      const link=el('a','internal-link',event.title,item);
      link.href=event.path;link.dataset.href=event.path;
      link.dataset.calendarAction='event';link.dataset.eventPath=event.path;
    }else el('span','',event.title,item);
    if(label)el('span','tc-event-span',label,item);
  }
  function showDay(date) {
    const previous=visibleDays.get(selectedDay);
    previous?.control.setAttribute('aria-pressed','false');
    if(date!==selectedDay)ongoing.removeAttribute('open');
    selectedDay=date;
    const selected=visibleDays.get(date);
    details.hidden=!selected;
    if(!selected)return;
    const {forecast,control,day,dayEvents,ongoingEvents,solarEvents,sessions}=selected;
    const {civil,dateLabels}=data;
    control.setAttribute('aria-pressed','true');
    const dr=civilDateLabel(civil,day,{withWeekday:true});
    const input=civil.id+' '+date;
    const campaignDate=alternateCalendar?dateLabels.formatRange(input,input,alternateCalendar):null;
    detailsTitle.textContent=campaignDate??dr;
    referenceDate.textContent=campaignDate?dr:alternateCalendar?'No certain '+alternateCalendar+' date':'';
    referenceDate.hidden=!referenceDate.textContent;
    datedEvents.replaceChildren();
    ongoingList.replaceChildren();
    ongoing.hidden=!ongoingEvents.length;
    ongoingSummary.textContent=ongoingEvents.length?'Ongoing ('+ongoingEvents.length+')':'';
    if(ongoing.hidden)ongoing.removeAttribute('open');
    for(const event of ongoingEvents)appendEvent(ongoingList,event);
    if(dayEvents.length || sessions.length) {
      const list=el('ul','',null,datedEvents);
      for(const session of sessions) {
        const campaign=data.campaigns.find(item=>item.id===session.campaign);
        const number=session.sessionNumber===null?'Session':'Session '+session.sessionNumber;
        appendEvent(list,session,campaign.label+' · '+number);
      }
      const {year}=civil.dateAtDay(day);
      for(const event of dayEvents) {
        let label;
        if(isLongEvent(event))label=day===event.start?'Begins':'Ends';
        else if(event.end>event.start) {
          const end=civilDateLabel(civil,event.end,{short:year===civil.dateAtDay(event.end).year});
          label=day===event.end?'Final day':'Through '+end;
        }
        const times=[];
        if(day===event.start && event.startAt)times.push('Begins '+event.startAt);
        if(day===event.end && event.endAt)times.push('Ends '+event.endAt);
        if(times.length){
          if(day===event.start && event.end>day && !isLongEvent(event))times.push(label);
          label=times.join(' · ');
        }
        appendEvent(list,event,label);
      }
    }else if(!ongoingEvents.length)el('p','tc-empty-events','No dated events',datedEvents);
    skyEvents.replaceChildren();
    skyEvents.hidden=!solarEvents.length;
    for(const event of solarEvents)appendEvent(skyEvents,event,[event.startAt,event.endAt].filter(Boolean).join(' · '));
    overview.textContent=forecast.overview;
    watchList.replaceChildren();
    for(const {watch,text} of forecast.watches) {
      el('dt','',watch,watchList);
      el('dd','',text,watchList);
    }
    watchDetails.hidden=!forecast.watches.length;
    markerDetail.textContent=forecast.markers.map(({label})=>label).join(' · ');
    markerDetail.hidden=!markerDetail.textContent;
  }
  function browseTo(civil,date) {
    const parsed=civil.parseDate(date);
    state={year:parsed.year,month:civil.monthForDay(parsed.start)};
    return civil.dateString(parsed.start);
  }
  function jump(date){render(browseTo(data.civil,date));}
  function render(dateToSelect=selectedDay) {
    if(!data || disposed)return;
    const {civil,lunar}=data,model=civil.month(state.year,state.month);
    const formatRise=rise=>{
      try{return lunar.dateTime(rise);}catch(error){
        if(!(error instanceof RangeError))throw error;
        return rise.time;
      }
    };
    const hasForecast=lunar.cycleDays>1;
    moonLegend.hidden=!hasForecast;
    hideTooltip();
    visibleDays.clear();
    const visible=data.campaigns.filter(campaign=>showAll.checked || campaign.mainCampaign && campaign.available);
    const campaigns=data.context?.kind==='custom'?[...visible,data.context]:visible;
    const calendarEvents=data.events?.forRange(model.displayStart,model.displayEnd,selectedSessions);
    const additional=data.layerEvents?.(model.displayStart,model.displayEnd)??[];
    const monthEvents=[...(calendarEvents?.events??(data.dayEvents??[]).filter(
      event=>event.start<model.displayEnd && event.end>=model.displayStart)),...additional.filter(row=>row.time.exactDays)];
    const periodEvents=[...(calendarEvents?.periodEvents??[]),...additional.filter(row=>!row.time.exactDays)];
    periodList.replaceChildren();
    periodSection.hidden=!periodEvents.length;
    periodSummary.textContent='Dates with limited precision ('+periodEvents.length+')';
    for(const event of periodEvents){
      const target=alternateCalendar || civil.id;
      const label=formatEventTime(event.time,target,data.timeContext);
      const status=eventProjectionStatus(event.time,target,data.timeContext);
      appendEvent(periodList,event,status==='ok'?label:label+' ('+target+' '+status+')');
    }
    const issues=calendarEvents?.issues??[];
    eventIssues.hidden=!issues.length;
    eventIssuesTitle.textContent=issues.length===1?'1 calendar event issue':issues.length+' calendar event issues';
    eventIssuesList.replaceChildren();
    for(const issue of issues)el('li','',issue,eventIssuesList);
    for(const option of month.options)option.selected=option.value===String(state.month);year.value=String(state.year);
    const selectedLabel=[...dateLabelSelect.options].find(option=>option.value===alternateCalendar);
    if(selectedLabel)selectedLabel.selected=true;
    current.textContent=data.context?'Active: '+data.context.label:'Choose an active campaign in settings';
    current.hidden=campaigns.some(campaign=>campaign.id===data.context?.id);
    today.disabled=!data.context;
    status.textContent=data.error??'';status.hidden=!data.error;
    legend.replaceChildren();
    for(const campaign of campaigns) {
      const active=data.context?.id===campaign.id;
      const control=button('','campaign',legend);control.className='tc-campaign'+(active?' is-active':'');control.dataset.calendarCampaign=campaign.id;control.disabled=!campaign.available;
      dot(campaign,control);el('span','tc-campaign-name',campaign.label,control);
      control.title=campaign.available?'Show '+campaign.label+' current date':campaign.unavailableReason;
      control.setAttribute('aria-label',campaign.available?'Show '+campaign.label+' current date, '+campaign.date+' '+civil.id:campaign.label+': '+campaign.unavailableReason);
    }
    grid.replaceChildren();
    el('caption','tc-grid-caption',civil.monthNames[state.month-1]+' '+state.year+' '+civil.id,grid);
    const headings=el('tr','tc-weekdays',null,el('thead','',null,grid));
    for(const name of civil.weekdays){const cell=el('th','',name.slice(0,3),headings);cell.scope='col';cell.title=name;}
    const body=el('tbody','',null,grid),columns=civil.weekdays.length;
    function renderDay(day,cell,caption) {
      const date=civil.dateString(day);cell.dataset.calendarDate=date;
      const forecast=describeMoonNight(hasForecast?lunar.nightVisibility(day):null,formatRise);
      const dayEvents=[],solarEvents=[],sessions=[];
      const ongoingEvents=periodEvents.filter(event=>isDefinitelyOngoing(event.time,civil.firstHour+day*24));
      for(const event of monthEvents) {
        if(day<event.start || day>event.end)continue;
        if(event.kind==='session')sessions.push(event);
        else if(event.kind==='solar')solarEvents.push(event);
        else if(isLongEvent(event) && day>event.start && day<event.end)ongoingEvents.push(event);
        else dayEvents.push(event);
      }
      const control=button('','night',cell);
      control.className='tc-night';
      control.dataset.nightDate=date;
      control.setAttribute('aria-controls',details.id);
      control.setAttribute('aria-pressed','false');
      const head=el('span','tc-day-head',null,control);
      el('span','tc-day-number',caption,head).setAttribute('aria-hidden','true');
      const lunarSymbol=el('span','tc-moon-symbol',null,head);
      lunarSymbol.setAttribute('aria-hidden','true');
      // Obsidian treats aria-label as a hover tooltip. Keep the accessible
      // button name in its content so the shared calendar tooltip shows once.
      const labels=[date+' '+civil.id,forecast.summary,...forecast.markers.map(({label})=>label)];
      if(dayEvents.length)labels.push(dayEvents.length===1?'1 event':dayEvents.length+' events');
      if(ongoingEvents.length)labels.push(ongoingEvents.length===1?'1 ongoing event':ongoingEvents.length+' ongoing events');
      for(const event of solarEvents)labels.push(event.title);
      el('span','tc-night-label',labels.join(' '),control);
      moonIcon(forecast.phase??(forecast.markers.some(({kind})=>kind==='new')?'New moon':undefined),lunarSymbol);
      for(const {kind} of forecast.markers) {
        el('span','tc-moon-marker',null,lunarSymbol).dataset.phase=kind;
      }
      visibleDays.set(date,{control,forecast,day,dayEvents,ongoingEvents,solarEvents,sessions});
      if(date===data.context?.date)cell.classList.add('is-active-date');
      const dayCampaigns=campaigns.filter(campaign=>campaign.available && campaign.date===date);
      if(dayCampaigns.length || dayEvents.length) {
        const markers=el('span','tc-date-dots',null,control);
        if(dayEvents.length)el('span','tc-event-mark',null,markers).setAttribute('aria-hidden','true');
        for(const campaign of dayCampaigns) {
          const marker=dot(campaign,markers);marker.dataset.calendarCampaign=campaign.id;marker.title=campaign.label+' · '+date+' '+civil.id;marker.setAttribute('role','img');marker.setAttribute('aria-label',marker.title);
        }
      }
      for(const session of sessions) {
        const label=el('span','tc-session-title',session.title,control);
        label.style.setProperty('--tc-dot',campaignColor(session.campaign));
      }
    }
    let row,column;
    const fillTo=limit=>{
      while(column<limit){el('td','tc-day tc-outside',null,row);column++;}
    };
    for(let day=model.displayStart;day<model.displayEnd;day++) {
      const weekday=civil.weekday(day),inMonth=day>=model.start && day<model.endExclusive;
      const number=inMonth?String(day-model.start+1):'Day '+civil.dateAtDay(day).dayOfYear;
      const label=civil.dayLabel(day);
      if(!inMonth || weekday===null) {
        if(row){fillTo(columns);row=null;}
        const special=el('tr','tc-special-day',null,body);
        const cell=el('td','tc-day',null,special);cell.colSpan=columns;
        const caption=[inMonth?number:label??number,inMonth?label:null,civil.weekdays[weekday]].filter(Boolean).join(' · ');
        renderDay(day,cell,caption);
        continue;
      }
      if(!row){row=el('tr','tc-week',null,body);column=0;fillTo(weekday);}
      renderDay(day,el('td','tc-day',null,row),number);
      if(++column===columns)row=null;
    }
    if(row)fillTo(columns);
    showDay(visibleDays.has(dateToSelect)?dateToSelect:visibleDays.keys().next().value);
  }
  async function refresh() {
    if(disposed)return;const ticket=++sequence;
    try{
      const next=await loadCalendar(new Set(selectedLayers));if(disposed || ticket!==sequence)return;
      const {civil}=next;
      if(!state)selectedDay=browseTo(civil,initialDate??next.context?.date??'1750-01-01');
      state.month=Math.min(state.month,civil.monthCount);
      if(data?.civil!==civil){
        month.replaceChildren();
        civil.monthNames.forEach((name,index)=>{const option=el('option','',name,month);option.value=String(index+1);});
        year.setAttribute('aria-label',civil.id+' year');era.textContent=civil.id;
      }
      const ids=(next.dateLabels?.ids??[]).filter(id=>id!==civil.id);
      alternateCalendar=next.displayCalendar??alternateCalendar;
      if(!ids.includes(alternateCalendar))alternateCalendar='';
      if(!data || data.dateLabels!==next.dateLabels || data.civil.id!==civil.id) {
        dateLabelPicker.hidden=!ids.length;
        dateLabelSelect.replaceChildren();
        el('option','','None',dateLabelSelect).value='';
        for(const id of ids)el('option','',id,dateLabelSelect).value=id;
      }
      const availableSessions=next.campaigns.filter(campaign=>next.events?.sessionCampaigns.has(campaign.id));
      sessionOptions.replaceChildren();
      for(const campaign of availableSessions) {
        const label=el('label','tc-campaign-filter',null,sessionOptions);
        const checkbox=el('input','',null,label);
        checkbox.type='checkbox';checkbox.value=campaign.id;checkbox.dataset.calendarField='sessions';
        checkbox.checked=selectedSessions.has(campaign.id);
        dot(campaign,label);el('span','',campaign.label,label);
      }
      sessionFilter.hidden=!availableSessions.length;
      data=next;for(const control of controls)control.disabled=false;
      render();
    }catch(error){
      if(disposed || ticket!==sequence)return;
      data=undefined;for(const control of controls)control.disabled=true;
      status.hidden=false;status.textContent='Campaign calendar unavailable. '+error.message;
      moonLegend.hidden=true;dateLabelPicker.hidden=true;sessionFilter.hidden=true;eventIssues.hidden=true;hideTooltip();showDay();visibleDays.clear();
      periodSection.hidden=true;periodList.replaceChildren();
      current.textContent='';legend.replaceChildren();grid.replaceChildren();
    }
  }
  const click=event=>{
    if(!data)return;
    const control=event.target.closest?.('[data-calendar-action]');if(!control || !root.contains(control))return;
    const action=control.dataset.calendarAction;
    if(action==='night'){
      hideTooltip();
      showDay(control.dataset.nightDate);
      return;
    }
    if(action==='event'){
      event.preventDefault();
      void openEvent(control.dataset.eventPath,event.ctrlKey || event.metaKey);
      return;
    }
    if(action==='today'){if(data.context)jump(data.context.date);return;}
    if(action==='campaign'){const id=control.dataset.calendarCampaign,campaign=id==='custom'?data.context:data.campaigns.find(c=>c.id===id);if(campaign?.available)jump(campaign.date);return;}
    if(action==='previous' || action==='next'){
      const count=data.civil.monthCount,step=action==='previous'?-1:1;
      const index=Math.max(0,Math.min(9999*count-1,(state.year-1)*count+state.month-1+step));
      state.year=Math.floor(index/count)+1;state.month=index%count+1;render();
    }
  };
  const change=event=>{
    const target=event.target;
    if(target.dataset.calendarField==='event-layer'){
      if(target.checked)selectedLayers.add(target.value);
      else selectedLayers.delete(target.value);
      void refresh();
      return;
    }
    if(!data)return;
    if(target.dataset.calendarField==='year'){const value=Number(target.value);if(!Number.isInteger(value) || value<1 || value>9999){target.value=String(state.year);return;}state.year=value;}
    if(target.dataset.calendarField==='month')state.month=Number(target.value);
    if(target.dataset.calendarField==='sessions') {
      if(target.checked)selectedSessions.add(target.value);
      else selectedSessions.delete(target.value);
    }
    if(target===dateLabelSelect){
      const value=target.value??'';
      if(value && !data.dateLabels.ids.includes(value))return;
      alternateCalendar=value;
      render();
      if(saveCalendar && data.campaignId)void saveCalendar(data.campaignId,value).catch(error=>{
        if(disposed)return;
        status.textContent='Could not save campaign calendar. '+error.message;status.hidden=false;
      });
      return;
    }
    if(target.dataset.calendarField)render();
  };
  const preview=event=>{
    const control=event.target.closest?.('.tc-night');
    if(!control || !root.contains(control) || !visibleDays.has(control.dataset.nightDate))return;
    const symbol=control.querySelector('.tc-moon-symbol');
    if(event.type==='focusin' || symbol.contains(event.target))showTooltip(control,symbol);
  };
  const stopPreview=event=>{
    if(tooltipTarget?.contains(event.target) && (!event.relatedTarget || !tooltipTarget.contains(event.relatedTarget)))hideTooltip();
  };
  const keydown=event=>{
    if(event.key!=='Escape')return;
    if(details.contains(event.target) && watchDetails.hasAttribute('open')){
      watchDetails.removeAttribute('open');watchSummary.focus();hideTooltip();
    }
    else if(!tooltip.hidden)hideTooltip();
    else return;
    event.stopPropagation();
  };
  root.addEventListener('click',click);root.addEventListener('change',change);
  // A pointer over a cell selects the day on click. Only the moon symbol opens
  // the forecast tooltip, and keyboard focus exposes the same forecast.
  root.addEventListener('mousemove',preview);root.addEventListener('focusin',preview);
  root.addEventListener('mouseout',stopPreview);root.addEventListener('focusout',stopPreview);
  root.addEventListener('keydown',keydown);
  doc.addEventListener('scroll',hideTooltip,true);
  doc.defaultView?.addEventListener('blur',hideTooltip);
  doc.defaultView?.addEventListener('resize',hideTooltip);
  return {ready:refresh(),refresh,get state(){return state?{...state}:null;},dispose(){
    disposed=true;sequence++;data=undefined;hideTooltip();tooltip.remove();showDay();visibleDays.clear();
    root.removeEventListener('click',click);root.removeEventListener('change',change);
    root.removeEventListener('mousemove',preview);root.removeEventListener('focusin',preview);
    root.removeEventListener('mouseout',stopPreview);root.removeEventListener('focusout',stopPreview);
    root.removeEventListener('keydown',keydown);
    doc.removeEventListener('scroll',hideTooltip,true);
    doc.defaultView?.removeEventListener('blur',hideTooltip);
    doc.defaultView?.removeEventListener('resize',hideTooltip);
  }};
}
