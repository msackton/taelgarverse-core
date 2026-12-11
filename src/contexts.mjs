import {RenderError, validateDate} from './common.mjs';
import {compareCampaignSessionNumbers,sessionNumber} from './session-bundles.mjs';
import {noteCampaignResolver} from './campaign-ownership.mjs';
import {primaryOnce,resolveOnceTime} from './calendar-events.mjs';
import {eventCalendarRuntime,resolveEventTime} from './event-time.mjs';

const normalize = value => String(value ?? '').trim().toLowerCase();
const asList = value => Array.isArray(value) ? value : value ? [value] : [];
function fullDate(value, validateCalendarDate) {
  const date = String(value ?? '');
  try { return validateCalendarDate(date); } catch { return null; }
}
function sessionDate(metadata, backend, validate) {
  const {DR,DR_end}=metadata;
  const once=primaryOnce(metadata.calendarEvents);
  try{
    let time;
    if(DR!=null && !/^(?:unknown)?$/i.test(String(DR).trim())){
      time=resolveEventTime(backend,DR,DR_end,{calendar:'DR'});
    }else if(once){
      time=resolveOnceTime(backend,once);
    }
    for(const endpoint of [time?.last,time?.first]){
      if(!endpoint || endpoint.uncertain || endpoint.ranges.length!==1 ||
          !['day','hour'].includes(endpoint.precision))continue;
      const day=backend.dateAtHour(endpoint.ranges[0].startHour,'DR');
      if(day){
        const date=String(day.year).padStart(4,'0')+'-'+String(day.month).padStart(2,'0')+'-'+String(day.day).padStart(2,'0');
        const valid=fullDate(date,validate);
        if(valid)return valid;
      }
    }
  }catch{
    // An independent valid legacy endpoint still supplies its original context.
  }
  return fullDate(DR_end,validate) || fullDate(DR,validate);
}
function compareRanks(left,right,compareCalendarDates) {
  for (let i = 0; i < left.length; i++) {
    if (i === 1) {
      const order = compareCampaignSessionNumbers(left[i],right[i]);
      if (order) return order;
      continue;
    }
    if (i === 2 && left[i] && right[i]) {
      const order = compareCalendarDates(left[i],right[i]);
      if (order) return order;
      continue;
    }
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}
export class Contexts {
  static forWebsite(store, registry, settings, calendarBackend=store.calendar?.backend) {
    return new Contexts(store,registry,settings,{website:true,calendarBackend});
  }

  constructor(store, registry, settings, {website=false,validateCalendarDate=validateDate,
    compareCalendarDates=(a,b)=>a.localeCompare(b),calendarBackend=store.calendar?.backend??eventCalendarRuntime().backend} = {}) {
    this.settings = settings;
    this.validateCalendarDate = validateCalendarDate;
    this.warnings = [];
    this.byId = new Map();
    const resolver = noteCampaignResolver(registry), campaigns = new Map();
    for (const [slug, campaign] of Object.entries(registry.campaigns || {})) {
      // Snapshots published before the index supplied eligibility keep their saved choices.
      if (website && campaign.websiteSelectable === false) continue;
      const code = normalize(campaign.code || slug);
      campaigns.set(code,{...campaign,code,slug});
    }
    this.campaignIdentities = new Map([...resolver.identities].filter(([,code])=>campaigns.has(code)));
    this.campaignCodes = [...campaigns.keys()].sort();
    const sessions = new Map();
    for (const entry of store.entries) {
      if (!entry.note) continue;
      const {type,campaign:code} = resolver.resolve(entry.id,entry.note.metadata);
      if (type !== 'session-note' || !campaigns.has(code)) continue;
      const metadata=entry.note.metadata,date=sessionDate(metadata,calendarBackend,validateCalendarDate);
      const rank=[String(metadata.realWorldDate ?? ''),sessionNumber(metadata.sessionNumber) ?? '0',date || '',entry.id];
      const previous=sessions.get(code);
      if(!previous || compareRanks(previous.rank,rank,compareCalendarDates)<=0)sessions.set(code,{date,source:entry.id,rank});
    }
    for (const campaign of campaigns.values()) {
      const {date=null,source=null}=sessions.get(campaign.code)??{};
      const state={date,source};
      this.byId.set(campaign.slug,{
        id:campaign.slug,label:campaign.name,kind:'campaign',campaigns:[campaign.code],...state,
        dateSource:'latest-session',available:!!state.date,
        unavailableReason:state.date ? undefined : state.source ? 'Latest published session has no full DR date' : 'No published session date',
      });
    }
    const dated = [...this.byId.values()].filter(context => context.available);
    dated.sort((a,b) => compareCalendarDates(a.date,b.date));
    const latestContext = dated.at(-1);
    const modern = {id:'modern',label:'Modern',kind:'modern',date:latestContext?.date || settings.default_date,
      campaigns:[],available:true,dateSource:latestContext ? 'latest-campaign' : 'configured-fallback',
      source:latestContext?.source || null};
    const custom = {id:'custom',label:'Custom',kind:'custom',date:null,campaigns:[],available:true};
    this.byId = new Map([['modern',modern],...[...this.byId.entries()].sort((a,b)=>a[1].label.localeCompare(b[1].label)),['custom',custom]]);
  }

  list() { return [...this.byId.values()].map(context => ({...context,campaigns:[...context.campaigns]})); }

  compile() { return {contexts:this.list(),identities:[...this.campaignIdentities],codes:this.campaignCodes,warnings:this.warnings}; }

  static hydrate(compiled,settings) {
    return Object.assign(Object.create(Contexts.prototype),{settings,validateCalendarDate:validateDate,warnings:compiled.warnings,
      byId:new Map(compiled.contexts.map(context=>[context.id,context])),campaignIdentities:new Map(compiled.identities),campaignCodes:compiled.codes});
  }

  resolve(id, date, selectedCampaigns) {
    const context = this.byId.get(id ?? (date === undefined && selectedCampaigns === undefined ? 'modern' : 'custom'));
    if (!context) throw new RenderError(400,'Unknown context');
    if (!context.available) throw new RenderError(400,context.label + ': ' + context.unavailableReason);
    if (context.kind === 'custom') {
      const selected = asList(selectedCampaigns).flatMap(value=>String(value).split(',')).map(normalize).filter(Boolean);
      const allCampaigns = selected.includes('all');
      const campaigns = new Set();
      for (const name of selected) {
        if (name === 'all') continue;
        const code = this.campaignIdentities.get(name);
        if (!code) throw new RenderError(400,'Unknown campaign selection');
        campaigns.add(code);
      }
      return {...context,date:this.validateCalendarDate(date ?? this.byId.get('modern').date),
        campaigns:allCampaigns ? [...this.campaignCodes] : [...campaigns].sort(),...(allCampaigns ? {allCampaigns:true} : {})};
    }
    if (selectedCampaigns !== undefined) throw new RenderError(400,'Use Custom to select campaigns');
    if (date !== undefined && date !== context.date) throw new RenderError(400,'Use Custom to override a context date');
    return {...context,campaigns:[...context.campaigns]};
  }
}
