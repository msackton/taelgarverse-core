import {Contexts} from './contexts.mjs';
import {calendarSourcePath} from './campaign-calendar.mjs';
import {noteCampaignResolver} from './campaign-ownership.mjs';
import {eventDateBounds} from './event-dates.mjs';
import {getPageType} from './header-core/metadata.mjs';
import {sessionNumber} from './session-bundles.mjs';

export function calendarEvents(notes,civil,registry={}) {
  const events=[];
  const resolver=noteCampaignResolver(registry);
  for(const {path,metadata} of notes) {
    if(metadata.DR==null)continue;
    const {type,campaign}=resolver.resolve(path,metadata);
    const session=type==='session-note' && !!campaign;
    if(!session && getPageType(metadata)!=='event')continue;
    const bounds=eventDateBounds(metadata.DR,metadata.DR_end);
    if(!bounds)continue;
    try {
      const start=civil.parseDate(bounds[0]);
      const end=bounds[0]===bounds[1]?start:civil.parseDate(bounds[1]);
      if(start.precision!=='day' || end.precision!=='day' || start.start>end.start)continue;
      const name=typeof metadata.name==='string' && metadata.name.trim() || path.split('/').at(-1).replace(/\.md$/i,'');
      const event={path,title:name,start:start.start,end:end.start};
      if(session) {
        event.kind='session';
        event.campaign=campaign;
        event.sessionNumber=sessionNumber(metadata.sessionNumber);
        if(typeof metadata.descTitle==='string' && metadata.descTitle.trim())event.title=metadata.descTitle.trim();
      }
      events.push(event);
    }catch {
      // Incomplete or invalid dates have no known day to mark.
    }
  }
  return events.sort((a,b)=>a.start-b.start || a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
}

// Both adapters use Contexts, including its latest-session ranking.
export function calendarContext(notes,registry,selected='modern',customDate,civil) {
  notes=notes.filter(note=>calendarSourcePath(note.path));
  const entries=notes.map(note=>({id:note.path,slug:note.path,note:{metadata:note.metadata}}));
  const store={entries,bySlug:new Map(entries.map(entry=>[entry.slug,entry]))};
  const contexts=new Contexts(store,registry,{default_date:'1750-01-01'},{
    validateCalendarDate:civil?.validateFullDate,
    compareCalendarDates:civil?(a,b)=>civil.parseDate(a).start-civil.parseDate(b).start:undefined,
  });
  if(selected!=='modern' && !contexts.byId.has(selected)) {
    const code=contexts.campaignIdentities.get(String(selected).trim().toLowerCase());
    selected=contexts.list().find(context=>context.kind==='campaign' && context.campaigns[0]===code)?.id??selected;
  }
  let context,error;
  try{
    context=contexts.resolve(selected,selected==='custom'?customDate:undefined);
    if(context.kind==='custom')context.dateSource='custom-setting';
  }catch(cause){error=cause.message;}
  return {notes,registry,contexts,context,error};
}
