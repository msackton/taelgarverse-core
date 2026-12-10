import {displayNameIndex,pronunciationReview,readNameDocument} from './document.mjs';
import {readNameLint} from './lint.mjs';

const nonCorpusLanguages=new Set(['','unknown','common','language-neutral','mixed','trade (unspecified)']);

export function nameExplorerPath(path) {
  if(typeof path!=='string' || !/\.md$/i.test(path))return false;
  const parts=path.split('/');
  return !parts.some(part=>part.startsWith('.') || part.startsWith('_')) &&
    !['assets','node_modules'].includes(parts[0]) && !['AGENTS.md','SKILLS.md'].includes(parts.at(-1)) &&
    !path.startsWith('Worldbuilding/Agentic Review/');
}

function text(value) { return typeof value==='string'?value:''; }

function strings(value) {
  return (Array.isArray(value)?value:[value]).filter(item=>typeof item==='string' && item.trim());
}

export function getNameRecord(path,source,{includeUnmarked=false,governance}={}) {
  if(!nameExplorerPath(path))return null;
  const {entries,frontmatter,hasBlock,problem,validationProblem}=readNameDocument(source,governance);
  const lint=readNameLint(source);
  const tags=strings(frontmatter.tags).map(tag=>tag.replace(/^#/,'').toLowerCase());
  const namedTag=tags.find(tag=>governance?.commonNamedSubjectTags.includes(tag)) || (tags.includes('source')?'source':'');
  const flagged=tags.includes('status/check/name');
  if(!hasBlock && !namedTag && !lint.findings.length && !flagged && !includeUnmarked)return null;
  const title=text(frontmatter.name).trim() || path.split('/').at(-1).replace(/\.md$/i,'');
  const displayed=entries[displayNameIndex(entries,title)];
  const pronunciationIssue=pronunciationReview(entries,frontmatter,path);
  const noteType=namedTag || ['background','story','session-note','meta','religion'].find(tag=>tags.includes(tag) || tags.some(t=>t.startsWith(tag+'/'))) || 'other';
  const reviewReasons=[];
  if(problem)reviewReasons.push('Invalid name data');
  else if(validationProblem)reviewReasons.push(validationProblem);
  else if(!hasBlock)reviewReasons.push('Missing name block');
  if(pronunciationIssue)reviewReasons.push(pronunciationIssue);
  if(lint.findings.length)reviewReasons.push('Name lint');
  if(lint.problem)reviewReasons.push('Inspect lint report');
  if(flagged)reviewReasons.push('status/check/name');
  if(/^~.+~$/u.test(title))reviewReasons.push('Provisional name');
  for(const entry of entries)if(governance?.openNameStatuses.includes(entry.status) && !reviewReasons.includes(entry.status))reviewReasons.push(entry.status);
  const components=entries.filter(entry=>text(entry.name)).map(entry=>({
    name:entry.name,language:text(entry.language),role:text(entry.role) || (entry===displayed?'primary':'name form'),
    source:'Name block'+(text(entry.status)?' · '+entry.status:''),form:entry.name,
    corpus:!nonCorpusLanguages.has(text(entry.language).toLowerCase()),notes:text(entry.notes),
  }));
  return {path,title,noteType,entries,frontmatter,governance,hasBlock,problem,validationProblem,pronunciationIssue,lint,reviewReasons,components};
}
