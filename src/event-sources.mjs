import MarkdownIt from 'markdown-it';
import {dateKey} from './common.mjs';
import {codeRanges,filterComments} from './comments.mjs';
import {scanHeaderCallouts} from './header-callout.mjs';
import {eventQualifier} from './event-dates.mjs';
import {eventCalendarRuntime,formatEventTime,resolveEventTime} from './event-time.mjs';
import {inlineEventTime,repeatedStartMessage,scanInlineDates} from './inline-dates.mjs';

export const EVENT_SOURCE_VERSION=2;
const calendarMetadataKeys=['name','tags','type','campaign','sessionNumber','descTitle','DR','DR_end','calendarEvents'];
export const eventMetadataKeys=[...calendarMetadataKeys,'born','created','died','destroyed','whereabouts'];
const markdown=new MarkdownIt({html:true});
const blank=text=>text.replace(/[^\r\n]/g,' ');
const unknown=value=>value==null || typeof value==='string' && /^(?:\s*unknown\s*|\s*)$/i.test(value);
const legacySentinel=value=>/^(?:0*1|9999)$/.test(String(value).trim());

export function eligibleEventSource(path) {
  return !path.split('/').slice(0,-1).some(part=>part.startsWith('_') || part.startsWith('.') || part.toLowerCase()==='worldbuilding');
}

function conditionFor(marker) {
  const campaign=/^Campaign:\s*(.+)$/i.exec(marker);
  if(campaign)return {campaign:campaign[1].trim().toLowerCase()};
  const dated=/^Date:\s*([\d-]+)(b?)$/i.exec(marker);
  if(dated)return {[dated[2]?'before':'after']:dateKey(dated[1],true)};
  return null;
}

function replaceSpans(source,spans,mask=blank) {
  let text='',cursor=0;
  for(const [start,end] of spans.sort((a,b)=>a[0]-b[0])) {
    if(end<=cursor)continue;
    if(start>cursor)text+=source.slice(cursor,start);
    text+=mask(source.slice(Math.max(start,cursor),end));
    cursor=end;
  }
  return text+source.slice(cursor);
}

// An intervening code example separates dates even when the surrounding
// prose would otherwise join them as a range. Preserve its source offsets.
const maskCode=text=>replaceSpans(text,codeRanges(text),code=>code.replace(/[^\r\n]/g,'\uFFFC'));

// These legacy DR keys remain useful to callers inspecting a single extracted
// row. Occurrence selection and ordering always use the universal clock.
function legacyDRKey(context,hour) {
  if(!Object.hasOwn(context.definitions.calendars,'DR'))return undefined;
  const date=context.backend.dateAtHour(hour,'DR');
  if(date?.month && date.day)return date.year*10000+date.month*100+date.day;
}

function datedRow(time,context,qualifierText) {
  const {precision}=time.first;
  const qualifier=qualifierText && eventQualifier(qualifierText);
  const offset=precision==='year'?qualifier?.season:precision==='day'?qualifier?.time:0;
  const label=formatEventTime(time,undefined,context);
  const start=legacyDRKey(context,time.startHour),end=legacyDRKey(context,time.endHourExclusive-1);
  return {time,precision,sort:time.startHour+24*(offset??0),...(start===undefined?{}:{start}),...(end===undefined?{}:{end}),
    label:qualifierText?label+', '+qualifierText:label,
    ...(qualifierText?{qualifier:qualifierText}:{}),
    ...(time.first.uncertain?{uncertainStart:true}:{}),
    ...(time.last?.uncertain?{uncertainEnd:true}:{})};
}

function listEvent(item,context,report) {
  const text=item.chunks.map(chunk=>chunk.text).join('\n');
  const fields=scanInlineDates(maskCode(text),context);
  if(!fields.length)return;
  const when=[...item.conditions];
  const error=(field,message,code='invalid-inline-date')=>{
    const before=text.slice(0,field.start);
    const position=item.chunks.findLast(chunk=>chunk.offset<=field.start);
    const line=position.line+before.slice(position.offset).split('\n').length-1;
    report(message,{line,code,field:'inline',value:text.slice(field.start,field.end),...(when.length?{when}:{})});
  };
  const invalid=fields.filter(field=>field.error);
  if(invalid.length) {
    for(const field of invalid)error(field,field.error,field.errorCode);
    return;
  }
  const starts=fields.filter(field=>field.role==='start'),ends=fields.filter(field=>field.role==='end');
  if(starts.length!==1 || ends.length>1 || ends[0] && ends[0].start<starts[0].start) {
    error(starts[1]??ends[1]??fields[0],starts.length>1
      ? repeatedStartMessage
      : 'An inline event needs one start followed by at most one _end field.',starts.length>1?'duplicate-start':'invalid-inline-date');
    return;
  }
  let time;
  try{time=inlineEventTime(starts[0],ends[0],context);}
  catch(issue){error(starts[0],issue.message);return;}
  let prose=text;
  for(const field of fields.reverse()) {
    const before=prose.slice(0,field.start).trimEnd(),after=prose.slice(field.end).trimStart();
    prose=before+(before && after && !/^[.,;:!?)]+/.test(after)?' ':'')+after;
  }
  prose=prose.replace(/\n\s*/g,' ').replace(/^\s*(?:[-–]\s*)?[,;:]?\s*/,'').trim();
  if(ends.length)prose=prose.replace(/^to\s*[:;,]?\s+/i,'');
  const prefix=/^([^:]{1,40}):\s*(.+)$/.exec(prose);
  const qualifier=prefix && eventQualifier(prefix[1])?prefix[1].trim():undefined;
  if(qualifier)prose=prefix[2];
  if(prose)return {...datedRow(time,context,qualifier),kind:'inline',text:prose,line:item.line,...(when.length?{when}:{})};
}

function extractInlineRows(body,path,rows,report,lineOffset,context) {
  if(!body.includes('::'))return;
  const spans=[];
  try{filterComments(body,{date:'9999-12-31',source:path,lineOffset,spans});}
  catch(error){report(error.reason??error.message,{code:'invalid-markup',line:Number(/:(\d+):/.exec(error.message)?.[1])||lineOffset+1});return;}
  const mask=scanHeaderCallouts(body).map(({start,end})=>[start,end]);
  // A legacy session dateline lives in the Markdown itself. Review its
  // source separately from the session's frontmatter timeline occurrence.
  const sessionDatelines=new Set();
  for(const block of body.matchAll(/^ {0,3}>[ \t]*\[!info\][^\n]*(?:\n {0,3}>[^\n]*)*/gim)) {
    if(!/^ {0,3}>[ \t]*[*_](?:Featuring|On Earth):/im.test(block[0]))continue;
    for(const line of block[0].matchAll(/^ {0,3}>[ \t]*[*_]In Taelgar:[^\n]+[*_][ \t]*\r?$/gim)) {
      sessionDatelines.add(block.index+line.index);
    }
  }
  const conditions=[];
  for(const {start,end,bodyStart,bodyEnd,marker} of spans) {
    const condition=marker && conditionFor(marker);
    if(condition) {
      conditions.push({start:bodyStart,end:bodyEnd,condition});
      mask.push([start,bodyStart],[bodyEnd,end]);
    } else mask.push([start,end]);
  }
  const source=replaceSpans(body,mask),offsets=[0];
  for(const match of source.matchAll(/\n/g))offsets.push(match.index+1);
  offsets.push(source.length);
  const stack=[];
  for(const token of markdown.parse(source,{})) {
    if(token.type==='list_item_open')stack.push({level:token.level,chunks:[],length:0,conditions:new Set(),line:lineOffset+token.map[0]+1});
    const item=stack.at(-1);
    if(!item) {
      // Inline dates in prose can be translated, but paragraphs never create
      // timeline rows. Report a bad expression at its source line for review.
      if(token.type==='inline' && token.map && token.content.includes('::')) {
        const text=token.content;
        for(const field of scanInlineDates(maskCode(text),context)) {
          try{inlineEventTime(field,undefined,context);}
          catch(issue) {
            const sourceLine=token.map[0]+text.slice(0,field.start).split('\n').length-1;
            const when=conditions.filter(span=>span.start<offsets[sourceLine+1] && span.end>offsets[sourceLine]).map(span=>span.condition);
            report(issue.message,{line:lineOffset+sourceLine+1,code:field.errorCode??'invalid-inline-date',field:'inline',
              value:text.slice(field.start,field.end),...(sessionDatelines.has(offsets[sourceLine])?{section:'Session header'}:{}),
              ...(when.length?{when}:{})});
          }
        }
      }
      continue;
    }
    if(token.type==='inline' && token.level===item.level+2) {
      const [start,end]=token.map;
      item.chunks.push({text:token.content,line:lineOffset+start+1,offset:item.length});
      item.length+=token.content.length+1;
      for(const span of conditions)if(span.start<offsets[end] && span.end>offsets[start])item.conditions.add(span.condition);
    } else if(token.type==='list_item_close') {
      stack.pop();
      const row=listEvent(item,context,report);
      if(row)rows.push(row);
    }
  }
}

export function extractEventSource(path,note,context=eventCalendarRuntime()) {
  const rows=[],warnings=[],diagnostics=[],metadata=note.metadata;
  function report(message,source) {
    diagnostics.push({path,code:'invalid-date',...source,message});
    warnings.push(path+(source.line?':'+source.line:'')+(source.field && !source.line?' · '+source.field:'')+': '+message);
  }
  function add(kind,value,end,details,options) {
    try{
      const time=resolveEventTime(context.backend,value,end,options);
      rows.push({...datedRow(time,context),kind,...details});
    }catch(issue){report(issue.message,{field:details.field,value});}
  }
  if(!unknown(metadata.DR)) {
    const end=metadata.DR_end;
    add('note',metadata.DR,end,{field:'DR'},{calendar:'DR'});
  } else if(!unknown(metadata.DR_end)) {
    report('DR_end requires a known DR start.',{field:'DR_end',value:metadata.DR_end});
  }
  for(const field of ['born','created','died','destroyed']) {
    const value=metadata[field];
    if(!unknown(value) && !legacySentinel(value))add(['born','created'].includes(field)?'start':'end',value,undefined,{field});
  }
  if(Array.isArray(metadata.whereabouts))for(const [index,item] of metadata.whereabouts.entries()) {
    if(!item || typeof item!=='object')continue;
    const location=[item.location || item.place,item.location ? null : item.region].filter(value=>typeof value==='string' && value.trim()).join(', ');
    if(!location || /^unknown$/i.test(location))continue;
    const startKey=item.start==null?'date':'start',start=item[startKey];
    const verb=['home','primary'].includes(item.type)?'moved to':!unknown(item.end)?'arrived at':'was at';
    const field='whereabouts['+(index+1)+'].';
    if(!unknown(item.end) && !legacySentinel(item.end))add('travel',item.end,undefined,{location,verb:'left',field:field+'end'});
    if(!unknown(start) && !legacySentinel(start))add('travel',start,undefined,{location,verb,field:field+startKey});
  }
  const lineOffset=note.source?.slice(0,note.source.length-note.body.length).split('\n').length-1 || 0;
  extractInlineRows(note.body,path,rows,report,lineOffset,context);
  const record={rows,warnings,diagnostics};
  if(Object.hasOwn(metadata,'calendarEvents') || Object.hasOwn(metadata,'DR'))record.calendarNote={path,metadata:Object.fromEntries(
    calendarMetadataKeys.filter(key=>Object.hasOwn(metadata,key)).map(key=>[key,metadata[key]]))};
  return record;
}

export function collectEventSources(entries,extract=extractEventSource,context=eventCalendarRuntime()) {
  const notes=[],warnings=[],diagnostics=[],calendarNotes=[];
  for(const entry of entries) {
    if(typeof entry.note?.body!=='string' || !eligibleEventSource(entry.id))continue;
    const record=extract(entry.id,entry.note,context);
    if(record.rows.length)notes.push([entry.id,record.rows]);
    if(record.calendarNote)calendarNotes.push(record.calendarNote);
    warnings.push(...record.warnings);
    diagnostics.push(...record.diagnostics??[]);
  }
  return {version:EVENT_SOURCE_VERSION,notes,warnings,diagnostics,calendarNotes};
}
