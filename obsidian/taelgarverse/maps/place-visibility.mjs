import {dateKey} from '../../../src/common.mjs';
import {DateManager} from '../../../src/header-core/dates.mjs';

function mapDateKey(date,backend){
  try{
    const dates=new DateManager({backend});
    if(date instanceof Date)date=date.toISOString().slice(0,10);
    const point=dates.normalizeDate(date);
    if(Number.isFinite(point?.sort))return dateKey(dates.toDRDateString(point));
  }catch{/* Without a valid context, keep the local map unfiltered. */}
}

const snapshotContext=snapshot=>({date:snapshot?.fallback,backend:snapshot?.runtime?.calendar?.backend});

export function watchReadingPlaces(feature,sourcePath,onPlaces){
  const {app,placeNotes,plugin:{dates,events,snapshots}}=feature;
  let disposed=false,sequence=0,context;
  const render=()=>{if(!disposed && context!==undefined)onPlaces(placeNotes.features(context),placeNotes.style);};
  async function refresh(){
    const request=++sequence;
    const source=app.vault.getAbstractFileByPath?.(sourcePath);
    const metadata=source?app.metadataCache.getFileCache?.(source)?.frontmatter:undefined;
    const snapshot=snapshots?.snapshot;
    const ready=snapshotContext(snapshot);
    if(snapshot)feature.placeReadingFallback=Promise.resolve(ready);
    let date;
    try{date=dates?.getDate(metadata,ready.date)??ready.date;}catch{date=ready.date;}
    let backend=ready.backend;
    if(date!==undefined && !backend){
      try{backend=(await events?.getCalendar())?.backend;}catch{/* Plain DR dates still work. */}
    }
    if(disposed || request!==sequence)return;
    let key=mapDateKey(date,backend)??mapDateKey(ready.date,backend);
    if(key===undefined && !snapshot && snapshots?.getSnapshot){
      // Source edits invalidate the shared header snapshot. Keep just its date
      // and calendar here so each note save does not rebuild that snapshot.
      const pending=feature.placeReadingFallback??=Promise.resolve()
        .then(()=>snapshots.getSnapshot()).then(snapshotContext).catch(()=>{
          if(feature.placeReadingFallback===pending)feature.placeReadingFallback=undefined;
          return snapshotContext();
        });
      const fallback=await pending;
      if(disposed || request!==sequence)return;
      backend=fallback.backend??backend;
      key=mapDateKey(date,backend)??mapDateKey(fallback.date,backend);
    }
    if(context!==undefined && key===context?.date && (!key || backend===context.backend))return;
    context=key===undefined?null:{date:key,backend};
    render();
  }
  const unsubscribe=placeNotes.subscribe(render),unsubscribeDate=dates?.subscribe(refresh);
  const metadataEvent=app.metadataCache.on?.('changed',file=>{if(file.path===sourcePath)void refresh();});
  const calendarEvent=app.workspace.on?.('taelgarverse:calendar-definitions-changed',()=>void refresh());
  void refresh();
  return ()=>{
    disposed=true;unsubscribe();unsubscribeDate?.();
    if(metadataEvent)app.metadataCache.offref?.(metadataEvent);
    if(calendarEvent)app.workspace.offref?.(calendarEvent);
  };
}
