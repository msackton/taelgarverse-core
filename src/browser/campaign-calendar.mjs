import {lunarPhaseNames} from '../lunar.mjs';
import {describeMoonNight} from './calendar-moon.mjs';

let nextDetailsId=0;

export function campaignColor(id) {
  let hash=0;for(const letter of id)hash=(Math.imul(hash,31)+letter.charCodeAt(0))>>>0;
  return 'hsl('+hash%360+' 58% 50%)';
}

function nightTitle(civil,day) {
  const evening=civil.dateAtDay(day);
  const label=date=>civil.monthNames[date.month-1]+' '+date.day;
  const dated=date=>label(date)+', '+date.year+' '+civil.id;
  let morning;
  try{morning=civil.dateAtDay(day+1);}catch(error){
    if(!(error instanceof RangeError))throw error;
    return 'Night of '+dated(evening);
  }
  if(evening.year!==morning.year)return 'Night of '+dated(evening)+' to '+dated(morning);
  const range=label(evening)+'–'+(evening.month===morning.month?morning.day:label(morning));
  return 'Night of '+range+', '+evening.year+' '+civil.id;
}

// Browsing is local view state. Only the normal plugin setting selects the
// campaign used by date queries; this view never changes a campaign's date.
export function mountCampaignCalendar(root,{loadCalendar,initialDate}) {
  const doc=root.ownerDocument;
  let state,data,disposed=false,sequence=0;
  let selectedNight,tooltipTarget;
  const moonNights=new Map();
  const el=(tag,cls,text,parent)=>{const node=doc.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;parent?.append(node);return node;};
  const button=(text,action,parent)=>{const node=el('button','',text,parent);node.type='button';node.dataset.calendarAction=action;return node;};
  const dot=(campaign,parent)=>{const node=el('span','tc-campaign-dot',null,parent);node.style.setProperty('--tc-dot',campaignColor(campaign.id));return node;};
  root.replaceChildren();root.classList.add('taelgar-calendar');
  const header=el('header','tc-header',null,root),title=el('div','',null,header);
  el('h2','','Campaign calendar',title);const current=el('p','tc-current','',title);
  const navigation=el('nav','tc-navigation',null,root);navigation.setAttribute('aria-label','Browse calendar months');
  const previousMonth=button('←','previous',navigation);previousMonth.setAttribute('aria-label','Previous month');
  const month=el('select','',null,navigation);month.setAttribute('aria-label','Month');month.dataset.calendarField='month';
  const year=el('input','tc-year',null,navigation);year.type='number';year.min='1';year.max='9999';year.dataset.calendarField='year';
  const era=el('span','','',navigation),nextMonth=button('→','next',navigation);nextMonth.setAttribute('aria-label','Next month');
  const today=button('Active campaign date','today',navigation);
  const filter=el('label','tc-campaign-filter',null,root),showAll=el('input','',null,filter);
  showAll.type='checkbox';showAll.checked=false;showAll.dataset.calendarField='show-all-campaigns';
  el('span','','Show all campaigns',filter);
  const legend=el('div','tc-campaigns',null,root);legend.setAttribute('aria-label','Campaign current dates');
  const status=el('p','tc-status','Loading campaign dates…',root);status.setAttribute('aria-live','polite');
  const moonLegend=el('div','tc-moon-legend',null,root);
  moonLegend.hidden=true;
  for(const [kind,label] of [['full','Full at moonrise'],['new','New-Moon night']]) {
    const item=el('span','tc-moon-key',null,moonLegend);
    el('span','tc-moon-marker',null,item).dataset.phase=kind;
    el('span','',label,item);
  }
  const details=el('section','tc-moon-details',null,root);
  details.id='tc-moon-details-'+ ++nextDetailsId;
  details.hidden=true;
  const detailsHeader=el('header','',null,details);
  const detailsTitle=el('h3','',null,detailsHeader);
  detailsTitle.id=details.id+'-title';
  detailsTitle.tabIndex=-1;
  details.setAttribute('aria-labelledby',detailsTitle.id);
  button('Close','close-night',detailsHeader);
  const watchList=el('dl','',null,details);
  const markerDetail=el('p','tc-moon-marker-detail',null,details);
  const grid=el('table','tc-grid',null,root);
  // Obsidian workspace leaves establish a containing block and clip fixed
  // descendants. Keep the tooltip in this window's viewport instead.
  const tooltip=el('div','taelgar-calendar-tooltip',null,doc.body);
  tooltip.hidden=true;
  tooltip.setAttribute('aria-hidden','true');
  const controls=[previousMonth,month,year,nextMonth,today];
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
    shape('path',{d:'M12 3 A9 9 0 0 '+outer+' 12 21 A'+Math.max(radius,0.00001).toFixed(5)+' 9 0 0 '+returning+' 12 3 Z',class:'tc-moon-light'});
    shape('circle',{cx:12,cy:12,r:9,class:'tc-moon-outline'});
  }
  function hideTooltip() {
    tooltipTarget=null;
    tooltip.hidden=true;
  }
  function showTooltip(control) {
    if(tooltipTarget===control)return;
    const {forecast}=moonNights.get(control.dataset.nightDate);
    tooltipTarget=control;
    tooltip.textContent=[forecast.summary,...forecast.markers.map(({label})=>label)].join(' ');
    tooltip.hidden=false;
    const rect=control.getBoundingClientRect(),view=doc.defaultView;
    const width=tooltip.offsetWidth??0,height=tooltip.offsetHeight??0;
    const left=Math.max(8,Math.min(rect.left,(view?.innerWidth??800)-width-8));
    const below=rect.bottom+6;
    const top=below+height<=(view?.innerHeight??600)-8?below:Math.max(8,rect.top-height-6);
    tooltip.style.left=left+'px';
    tooltip.style.top=top+'px';
  }
  function showNight(date,focus=false) {
    moonNights.get(selectedNight)?.control.setAttribute('aria-expanded','false');
    selectedNight=date;
    const night=moonNights.get(date);
    details.hidden=!night;
    if(!night)return;
    const {forecast,control,day}=night;
    control.setAttribute('aria-expanded','true');
    detailsTitle.textContent=nightTitle(data.civil,day);
    watchList.replaceChildren();
    for(const {watch,text} of forecast.watches) {
      el('dt','',watch,watchList);
      el('dd','',text,watchList);
    }
    markerDetail.textContent=forecast.watches.length?forecast.markers.map(({label})=>label).join(' · '):forecast.summary;
    markerDetail.hidden=!markerDetail.textContent;
    if(focus)detailsTitle.focus();
  }
  function jump(date){const parsed=data.civil.parseDate(date);state.year=parsed.year;state.month=parsed.month;render();}
  function render() {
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
    moonNights.clear();
    const visible=data.campaigns.filter(campaign=>showAll.checked || campaign.mainCampaign && campaign.available);
    const campaigns=data.context?.kind==='custom'?[...visible,data.context]:visible;
    for(const option of month.options)option.selected=option.value===String(state.month);year.value=String(state.year);
    current.textContent=data.context?'Active: '+data.context.label+' · '+data.context.date+' '+civil.id:'Choose an active campaign in settings';today.disabled=!data.context;
    status.textContent=data.error??'';status.hidden=!data.error;
    legend.replaceChildren();
    for(const campaign of campaigns) {
      const control=button('','campaign',legend);control.className='tc-campaign'+(data.context?.id===campaign.id?' is-active':'');control.dataset.calendarCampaign=campaign.id;control.disabled=!campaign.available;
      dot(campaign,control);const text=el('span','',null,control);el('span','tc-campaign-name',campaign.label,text);el('span','tc-campaign-date',campaign.date?campaign.date+' '+civil.id:'Date unavailable',text);
      control.title=campaign.available?'Show '+campaign.label+' current date · '+(campaign.kind==='custom'?'set in plugin settings':campaign.source):campaign.unavailableReason;
      control.setAttribute('aria-label',campaign.available?'Show '+campaign.label+' current date, '+campaign.date:campaign.label+': '+campaign.unavailableReason);
    }
    grid.replaceChildren();
    el('caption','tc-grid-caption',civil.monthNames[state.month-1]+' '+state.year+' '+civil.id,grid);
    const headings=el('tr','tc-weekdays',null,el('thead','',null,grid));
    for(const name of civil.weekdays){const cell=el('th','',name.slice(0,3),headings);cell.scope='col';cell.title=name;}
    const body=el('tbody','',null,grid),first=model.start-model.offset,columns=civil.weekdays.length;
    for(let week=0;week<model.weeks;week++) {
      const row=el('tr','tc-week',null,body);
      for(let column=0;column<columns;column++) {
        const day=first+week*columns+column,cell=el('td','tc-day',null,row);
        if(day<model.start || day>=model.endExclusive){cell.classList.add('tc-outside');continue;}
        const date=civil.dateString(day),head=el('div','tc-day-head',null,cell);cell.dataset.calendarDate=date;
        el('span','tc-day-number',String(day-model.start+1),head);
        const forecast=describeMoonNight(hasForecast?lunar.nightVisibility(day):null,formatRise);
        const control=button('','night',head);
        control.className='tc-night';
        control.dataset.nightDate=date;
        control.setAttribute('aria-controls',details.id);
        control.setAttribute('aria-expanded','false');
        // Obsidian treats aria-label as a hover tooltip. Keep the accessible
        // button name in its content so the shared calendar tooltip shows once.
        el('span','tc-night-label',[date,forecast.summary,...forecast.markers.map(({label})=>label)].join(' '),control);
        moonIcon(forecast.phase,control);
        for(const {kind} of forecast.markers) {
          el('span','tc-moon-marker',null,control).dataset.phase=kind;
        }
        if(forecast.cue)el('div','tc-moon-cue',forecast.cue,cell);
        moonNights.set(date,{control,forecast,day});
        if(date===data.context?.date)cell.classList.add('is-active-date');
        const markers=el('div','tc-date-dots',null,cell);
        for(const campaign of campaigns.filter(campaign=>campaign.available && campaign.date===date)) {
          const marker=dot(campaign,markers);marker.dataset.calendarCampaign=campaign.id;marker.title=campaign.label+' · '+date+' '+civil.id;marker.setAttribute('role','img');marker.setAttribute('aria-label',marker.title);
        }
      }
    }
    showNight(moonNights.has(selectedNight)?selectedNight:undefined);
  }
  async function refresh() {
    if(disposed)return;const ticket=++sequence;
    try{
      const next=await loadCalendar();if(disposed || ticket!==sequence)return;
      const {civil}=next;
      if(!state){const {year,month}=civil.parseDate(initialDate??next.context?.date??'1750-01-01');state={year,month};}
      state.month=Math.min(state.month,civil.monthCount);
      if(data?.civil!==civil){
        month.replaceChildren();
        civil.monthNames.forEach((name,index)=>{const option=el('option','',name,month);option.value=String(index+1);});
        year.setAttribute('aria-label',civil.id+' year');era.textContent=civil.id;
      }
      data=next;for(const control of controls)control.disabled=false;
      render();
    }catch(error){
      if(disposed || ticket!==sequence)return;
      data=undefined;for(const control of controls)control.disabled=true;
      status.hidden=false;status.textContent='Campaign calendar unavailable. '+error.message;
      moonLegend.hidden=true;hideTooltip();showNight();moonNights.clear();
      current.textContent='';legend.replaceChildren();grid.replaceChildren();
    }
  }
  const click=event=>{
    if(!data)return;
    const control=event.target.closest?.('[data-calendar-action]');if(!control || !root.contains(control))return;
    const action=control.dataset.calendarAction;
    if(action==='night'){
      hideTooltip();
      if(selectedNight===control.dataset.nightDate)closeNight();
      else showNight(control.dataset.nightDate,true);
      return;
    }
    if(action==='close-night'){closeNight();return;}
    if(action==='today'){if(data.context)jump(data.context.date);return;}
    if(action==='campaign'){const id=control.dataset.calendarCampaign,campaign=id==='custom'?data.context:data.campaigns.find(c=>c.id===id);if(campaign?.available)jump(campaign.date);return;}
    if(action==='previous' || action==='next'){
      const count=data.civil.monthCount,step=action==='previous'?-1:1;
      const index=Math.max(0,Math.min(9999*count-1,(state.year-1)*count+state.month-1+step));
      state.year=Math.floor(index/count)+1;state.month=index%count+1;render();
    }
  };
  const change=event=>{
    if(!data)return;
    const target=event.target;
    if(target.dataset.calendarField==='year'){const value=Number(target.value);if(!Number.isInteger(value) || value<1 || value>9999){target.value=String(state.year);return;}state.year=value;}
    if(target.dataset.calendarField==='month')state.month=Number(target.value);
    if(target.dataset.calendarField)render();
  };
  function closeNight() {
    const control=moonNights.get(selectedNight)?.control;
    showNight();
    control?.focus();
    hideTooltip();
  }
  const preview=event=>{
    const control=event.target.closest?.('.tc-night');
    if(control && root.contains(control) && moonNights.has(control.dataset.nightDate))showTooltip(control);
  };
  const stopPreview=event=>{
    if(tooltipTarget?.contains(event.target) && (!event.relatedTarget || !tooltipTarget.contains(event.relatedTarget)))hideTooltip();
  };
  const keydown=event=>{
    if(event.key!=='Escape')return;
    if(details.contains(event.target) && !details.hidden)closeNight();
    else if(!tooltip.hidden)hideTooltip();
    else return;
    event.stopPropagation();
  };
  root.addEventListener('click',click);root.addEventListener('change',change);
  // Showing the details shifts the grid under a stationary pointer. Only
  // actual pointer movement should open a different night's hover preview.
  root.addEventListener('mousemove',preview);root.addEventListener('focusin',preview);
  root.addEventListener('mouseout',stopPreview);root.addEventListener('focusout',stopPreview);
  root.addEventListener('keydown',keydown);
  doc.addEventListener('scroll',hideTooltip,true);
  doc.defaultView?.addEventListener('blur',hideTooltip);
  doc.defaultView?.addEventListener('resize',hideTooltip);
  return {ready:refresh(),refresh,get state(){return state?{...state}:null;},dispose(){
    disposed=true;sequence++;data=undefined;hideTooltip();tooltip.remove();showNight();moonNights.clear();
    root.removeEventListener('click',click);root.removeEventListener('change',change);
    root.removeEventListener('mousemove',preview);root.removeEventListener('focusin',preview);
    root.removeEventListener('mouseout',stopPreview);root.removeEventListener('focusout',stopPreview);
    root.removeEventListener('keydown',keydown);
    doc.removeEventListener('scroll',hideTooltip,true);
    doc.defaultView?.removeEventListener('blur',hideTooltip);
    doc.defaultView?.removeEventListener('resize',hideTooltip);
  }};
}
