import {eventCalendarRuntime,eventProjectionStatus,formatEventTime,resolveEventTime} from './event-time.mjs';

// Calendar IDs are uppercase in the vault registry. Ordinary Dataview fields
// such as recharge remain entirely outside the calendar syntax.
const fieldStart=/(?<![\\\w[(])(?:(\(\(|\(|\[)[ \t]*)?([a-zA-Z]+)(_end)?::[ \t]*/g;
const numericDate=String.raw`-?\d+(?:-\d+){0,2}(?:\/\d+)?(?:[ T]\d{2}:\d{2})?`;
const bareDate=new RegExp('^'+numericDate+'(?:[ \\t]+to[ \\t]+'+numericDate+')?(?![\\w/-])','i');
const modifier=/^\{((?:as|format)\s*=[^}\n]*)\}/;
export const repeatedStartMessage='Multiple inline start dates. Mark the end of a range with a calendar _end field.';

function displayOptions(text,context) {
  const options={};
  for(const part of text.trim().split(/\s+/)) {
    const pair=/^(as|format)=(\S+)$/.exec(part);
    if(!pair || Object.hasOwn(options,pair[1]))throw new Error('Invalid inline date modifier '+part+'.');
    options[pair[1]]=pair[2];
  }
  if(options.as && !Object.hasOwn(context.definitions.calendars,options.as))
    throw new Error('Unknown display calendar: '+options.as+'.');
  if(options.format && !['short','long'].includes(options.format))
    throw new Error('Unknown inline date format: '+options.format+'.');
  return options;
}

export function scanInlineDates(text,context=eventCalendarRuntime()) {
  const tokens=[];
  let uncertainEndAt=-1;
  for(const match of text.matchAll(fieldStart)) {
    const start=match.index,previous=tokens.at(-1);
    if(previous && previous.end>start)continue;
    const [,opening,calendar,closingField]=match;
    const ids=context.definitions.calendars,upper=calendar.toUpperCase();
    if(!Object.hasOwn(ids,calendar) && calendar!==upper && !Object.hasOwn(ids,upper))continue;
    const offset=start+match[0].length;
    let end,value,error,errorCode;
    const uncertain=opening==='((' || start===uncertainEndAt;
    if(opening) {
      // Some historical ranges put both fields inside one uncertainty pair:
      // ((DR:: 1209) - (DR_end:: 1211)).
      const grouped=opening==='((' && /^[^()\n]+\)\s*(?:to|[-–—])\s*(\(\s*[A-Z]+(?:_end)?::[^()\n]+\))\)/i.exec(text.slice(offset));
      if(grouped)uncertainEndAt=offset+grouped[0].indexOf(grouped[1]);
      const closer=opening==='['?']':!grouped && uncertain?'))':')';
      const close=text.indexOf(closer,offset);
      const newline=text.indexOf('\n',offset);
      if(close===-1 || newline!==-1 && newline<close) {
        end=newline===-1?text.length:newline;
        error='Unclosed inline date field '+calendar+(closingField??'')+'.';
        value=text.slice(offset,end).trim();
      } else {
        end=close+closer.length;
        value=text.slice(offset,close).trim();
      }
    } else {
      // Legacy bare fields have no closing delimiter. Consume a numeric
      // value only so surrounding prose cannot become a monarch name.
      const date=bareDate.exec(text.slice(offset));
      value=date?.[0]??'';
      end=offset+value.length;
      if(!value)error='Use parentheses or brackets around a named calendar date.';
    }
    const role=closingField?'end':'start';
    let displayCalendar,format;
    if(!Object.hasOwn(ids,calendar)) {
      error='Unknown calendar: '+calendar+'.'+(upper!==calendar && Object.hasOwn(ids,upper)?' Use '+upper+'.':'');
      errorCode='unknown-calendar';
    }
    const settings=modifier.exec(text.slice(end));
    if(settings) {
      end+=settings[0].length;
      try {
        const options=displayOptions(settings[1],context);
        displayCalendar=options.as;
        format=options.format;
      } catch(issue) {
        if(!error && issue.message.startsWith('Unknown display calendar:'))errorCode='unknown-calendar';
        error??=issue.message;
      }
    }
    // A pair joined as a range is one expression, including in narrative
    // prose. Preserve it verbatim for correction if both fields are starts.
    // Two dates in independent clauses still format individually.
    if(previous?.role==='start' && role==='start' && /^\s*(?:to|through|[-–—])\s*$/i.test(text.slice(previous.end,start))) {
      previous.end=end;
      previous.error=previous.error??error??repeatedStartMessage;
      previous.errorCode=previous.errorCode??errorCode??'duplicate-start';
    } else {
      tokens.push({start,end,calendar,role,value,uncertain,displayCalendar,format,error,errorCode});
    }
  }
  return tokens;
}

// Explicitly key-qualified endpoints keep mixed-calendar ranges unambiguous.
// A single start field may contain the older "date to date" spelling.
export function inlineEventTime(first,last,context) {
  if(first.error || last?.error)throw new Error(first.error || last.error);
  const bounds=first.value.split(/\s+to\s+/i);
  if(bounds.length>2 || bounds.length>1 && last || last?.value.match(/\s+to\s+/i))
    throw new Error('Use a single end date for the inline event.');
  const from=first.calendar+' '+bounds[0];
  const through=last?last.calendar+' '+last.value:bounds[1] && first.calendar+' '+bounds[1];
  return resolveEventTime(context.backend,from,through,{
    uncertainStart:first.uncertain,uncertainEnd:last?.uncertain??false,
  });
}

export function formatInlineDate(token,context) {
  const time=inlineEventTime(token,undefined,context);
  const target=token.displayCalendar??token.calendar;
  const label=formatEventTime(time,target,context,{style:token.format??'short'});
  const status=eventProjectionStatus(time,target,context);
  return status==='ok'?label:label+' ('+target+' '+status+')';
}

// For a Markdown renderer's plain text tokens. Its block/inline parser owns
// code, links, comments and other protected Markdown ranges.
export function renderInlineDates(text,context=eventCalendarRuntime(),{warn}={}) {
  let result='',cursor=0;
  for(const token of scanInlineDates(text,context)) {
    result+=text.slice(cursor,token.start);
    try{result+=formatInlineDate(token,context);}
    catch(error){warn?.(error.message);result+=text.slice(token.start,token.end);}
    cursor=token.end;
  }
  return result+text.slice(cursor);
}
