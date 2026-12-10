import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {isMap,isScalar,isSeq,parseDocument} from 'yaml';
import {applyReplacements,splitLinesWithPositions} from '../../../src/markdown-fences.mjs';
import {structuredMarkerLines} from './document.mjs';

const nameRule=/^(?:metadata\.names_[a-z0-9_]+|pronunciation\.[a-z0-9_]+)$/;
const lintTag='status/check/lint';
const reportTitle='## Taelgar note lint';
const applied='### Applied changes',judgments='### Validated judgments';
const editorial='### Editorial assessment',open='### Open findings',dm='### DM evidence';
const taskHeader=/^([ ]{0,3})- \[([ xX])\][ \t]+\*\*(Error|Warning|Suggestion) [—–-] ([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+):\*\*[ \t]+\S/;
const checkbox=/^\s*(?:[-+*]|\d+[.)])[ \t]+\[[^\]]?\]/;

function inspect(source) {
  const result={hasReport:false,findings:[],otherOpenCount:0,problem:'',reportText:''};
  if(!/^ {0,3}%%\^Lint%%[ \t]*\r?$/mi.test(source))return result;
  const markers=structuredMarkerLines(source);
  const starts=markers.filter(line=>line.marker.toLowerCase()==='lint');
  if(!starts.length)return result;
  result.hasReport=true;
  if(starts.length!==1)throw new Error('Multiple Lint reports require manual review.');
  const first=starts[0],index=markers.indexOf(first),previous=markers[index-1],last=markers[index+1];
  if((previous && previous.marker.toLowerCase()!=='end') || last?.marker.toLowerCase()!=='end' || source.slice(last.end).trim())
    throw new Error('The Lint report has ambiguous boundaries. Open the note to review it.');
  result.reportText=source.slice(first.start,last.end);
  const body=source.slice(first.end,last.start);
  const lines=splitLinesWithPositions(body);
  const headings=lines.filter(line=>/^\s*#{1,6}(?:\s|$)/.test(line.text)).map(line=>line.text.trim());
  const hasEditorial=headings.includes(editorial),hasDM=headings.includes(dm);
  const expected=[reportTitle,applied,judgments,...(hasEditorial?[editorial]:[]),open,...(hasDM?[dm]:[])];
  if(!isDeepStrictEqual(headings,expected))
    throw new Error('This Lint report has a legacy or ambiguous section layout. Review it in the note.');
  const signature=createHash('sha256').update(result.reportText).digest('hex');
  const tasks=[];
  let section='',current,indent;
  for(const line of lines) {
    const text=line.text.trim();
    if(!text)continue;
    if(expected.includes(text)) {section=text;current=null;continue;}
    if(section!==open) {
      if(!section || section===reportTitle || /^\s*(?:[-+*]|\d+[.)])\s+\[ \]/.test(line.text))
        throw new Error('Unexpected content or an open task outside the findings section requires manual review.');
      if(section===dm && !/^- \[\[[^\]]+\]\]$/.test(text))
        throw new Error('The DM evidence section contains additional material. Review the report in the note.');
      continue;
    }
    const header=taskHeader.exec(line.text);
    if(header) {
      if(indent===undefined)indent=header[1].length;
      if(header[1].length!==indent)throw new Error('Nested lint tasks require manual review.');
      current={id:signature+':'+tasks.length,rule:header[4],severity:header[3],checked:header[2]!==' ',
        start:first.end+line.start,end:first.end+line.end};
      tasks.push(current);
    } else if(current && !checkbox.test(line.text) && line.text.length-line.text.trimStart().length>=indent+2) {
      // Indented continuation paragraphs belong to the preceding task, including
      // any intervening blank lines. Separators after the task remain untouched.
      current.end=first.end+line.end;
    } else throw new Error('A finding or its continuation has ambiguous boundaries. Review the report in the note.');
  }
  if(!tasks.some(task=>!task.checked))throw new Error('The report has no recognizable open tasks. Review it in the note.');
  result.findings=tasks.filter(task=>!task.checked && nameRule.test(task.rule)).map(task=>({
    id:task.id,rule:task.rule,severity:task.severity,text:source.slice(task.start,task.end).trimEnd()
  }));
  result.otherOpenCount=tasks.filter(task=>!task.checked && !nameRule.test(task.rule)).length;
  return {...result,tasks,hasEditorial,start:first.start,end:last.end};
}

export function readNameLint(source) {
  try {
    const {hasReport,findings,otherOpenCount,problem,reportText}=inspect(source);
    return {hasReport,findings,otherOpenCount,problem,reportText};
  } catch(error) {
    return {hasReport:true,findings:[],otherOpenCount:0,problem:error.message,reportText:''};
  }
}

// Remove a single tag by source range so comments, quoting, order and unrelated
// frontmatter survive. Verify the resulting metadata, including YAML aliases.
function removeLintTag(source) {
  const front=/^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(source);
  if(!front || front.index!==0) {
    if(/^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(source))throw new Error('Unclosed frontmatter requires manual review.');
    return source;
  }
  const raw=front[2],options={keepSourceTokens:true,version:'1.1',merge:true};
  const doc=parseDocument(raw,options);
  if(doc.errors.length || !isMap(doc.contents))throw new Error('Invalid frontmatter. Review the lint tag in the note.');
  const original=doc.toJS(),tags=doc.get('tags',true);
  if(!Object.hasOwn(original,'tags'))return source;
  const originalTags=original.tags;
  if(!(Array.isArray(originalTags)?originalTags:[originalTags]).includes(lintTag))return source;
  const expected=Array.isArray(originalTags)?originalTags.filter(x=>x!==lintTag):[];
  let start,end,replacement='';
  if(isScalar(tags) && tags.value===lintTag) {
    [start,end]=tags.range;replacement='[]';
  } else if(isSeq(tags) && originalTags.length===expected.length+1) {
    const index=tags.items.findIndex(item=>isScalar(item) && item.value===lintTag);
    if(index<0)throw new Error('An indirect lint tag requires manual review.');
    [start,end]=tags.items[index].range;
    if(tags.flow) {
      // Prefer the preceding separator. For the first item, use the following
      // separator. In multiline lists keep comments and newlines in place.
      const separators=tags.srcToken.items;
      const adjacent=separators[index>0?index:index+1]?.start.find(token=>token.type==='comma');
      if(adjacent) {
        const before=index>0;
        const separatorStart=before?adjacent.offset:end;
        const separatorEnd=before?start:adjacent.offset+1;
        if(!/^[ \t]*,[ \t]*$/.test(raw.slice(separatorStart,separatorEnd)))
          throw new Error('A commented tag separator requires manual review.');
        if(before)start=adjacent.offset;
        else {end=adjacent.offset+1;end+=/^[ \t]*/.exec(raw.slice(end))[0].length;}
      }
    } else {
      const lineStart=raw.lastIndexOf('\n',start-1)+1;
      const prefix=raw.slice(lineStart,start);
      if(!/^[ \t]*-[ \t]+$/.test(prefix))throw new Error('A complex tag item requires manual review.');
      start=lineStart;
      const tail=/^([ \t]*)(#[^\r\n]*)?(\r?\n|$)/.exec(raw.slice(end));
      if(!tail)throw new Error('A multiline lint tag requires manual review.');
      if(!expected.length)replacement=prefix.slice(0,prefix.indexOf('-'))+'[]';
      else if(tail[2])replacement=prefix.slice(0,prefix.indexOf('-'));
      else end+=tail[0].length;
    }
  } else throw new Error('The lint tag has an ambiguous shape or appears more than once. Review it in the note.');
  const updated=raw.slice(0,start)+replacement+raw.slice(end);
  const checked=parseDocument(updated,options);
  if(checked.errors.length || !isDeepStrictEqual(checked.toJS(),{...original,tags:expected}))
    throw new Error('Removing the lint tag would change other frontmatter. Review the tag in the note.');
  return source.slice(0,front[1].length)+updated+source.slice(front[1].length+raw.length);
}

export function resolveNameLint(source,ids) {
  const selected=new Set(ids);
  if(!selected.size)return source;
  const report=inspect(source);
  if([...selected].some(id=>!report.findings.some(finding=>finding.id===id)))
    throw new Error('The selected finding has changed or is no longer an open name finding. Refresh the review.');
  const remaining=report.tasks.some(task=>!task.checked && !selected.has(task.id));
  if(!remaining) {
    if(report.hasEditorial)throw new Error('The editorial assessment records outstanding work. Review the report in the note before clearing it.');
    return removeLintTag(source.slice(0,report.start)+source.slice(report.end));
  }
  return applyReplacements(source,report.tasks.filter(task=>selected.has(task.id)).map(({start,end})=>({start,end,text:''})));
}
