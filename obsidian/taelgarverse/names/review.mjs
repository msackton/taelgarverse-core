import {rewriteHeader} from '../../../src/header-rewrite.mjs';
import {isDeepStrictEqual} from 'node:util';
import {readNameDocument, writeNameDocument} from './document.mjs';
import {nameGovernancePath} from './governance.mjs';
import {readNameLint, resolveNameLint} from './lint.mjs';

function checkUnresolvedFinding(task, before, after, governance) {
  const unresolved = entry => governance.openNameStatuses.includes(entry.status);
  if (task.rule !== 'metadata.names_unresolved_status' || !after.some(unresolved)) return;
  // Multiple findings can share a rule. A status change on one form cannot
  // resolve a task about a different form or a task with ambiguous wording.
  const words = text => String(text).toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ') || '';
  const message = ' '+words(task.text)+' ';
  const matches = before.filter(entry => [entry.name,entry.pronunciation].some(value =>
    value && message.includes(' '+words(value)+' ')));
  if (!matches.length || matches.some(old => after.some(entry => entry.name === old.name && unresolved(entry)))) {
    throw new Error('A name form still has an open review status. Check which form this finding concerns before clearing it.');
  }
}

export function prepareNameReview(source, path, {entries, primaryPronunciation, findingIds = [], governance}, coreMeta) {
  if (!governance) throw new Error('Load the name vocabulary from '+nameGovernancePath+' before reviewing a note.');
  const previous = readNameDocument(source, governance);
  if (previous.problem) throw new Error(previous.problem);
  const editNames = primaryPronunciation !== undefined || !isDeepStrictEqual(previous.entries, entries);
  const displayName = previous.frontmatter?.name?.trim?.() || path.split('/').at(-1).replace(/\.md$/i,'');
  let after = editNames ? writeNameDocument(source, {entries, primaryPronunciation, governance, displayName}) : source;
  if (findingIds.length) {
    const selected = readNameLint(source).findings.filter(task => findingIds.includes(task.id));
    for (const task of selected) checkUnresolvedFinding(task,previous.entries,entries,governance);
    after = resolveNameLint(after, findingIds);
  }
  let headerMessage = '';
  if (primaryPronunciation !== undefined) {
    const result = rewriteHeader(after, {filename:path, coreMeta});
    if (result.problem) throw new Error(result.reason);
    if (result.status === 'changed') after = result.source;
    if (result.status === 'skipped') headerMessage = result.reason;
  }
  return {after, headerMessage};
}

// Keep distant edits readable without hiding any changed lines. Unique matching
// lines provide anchors; the common prefix and suffix also work for repeated lines.
export function reviewHunks(before, after) {
  const left = before.split(/(?<=\n)/), right = after.split(/(?<=\n)/);
  const positions = new Map();
  right.forEach((line, index) => positions.set(line, positions.has(line) ? -1 : index));
  const changes = [];
  let a = 0, b = 0, endA = left.length, endB = right.length;
  while (endA > a && endB > b && left[endA-1] === right[endB-1]) { endA--; endB--; }
  while (a < endA || b < endB) {
    if (a < endA && b < endB && left[a] === right[b]) { a++; b++; continue; }
    let nextA = a, nextB = endB;
    for (; nextA < endA; nextA++) {
      const index = positions.get(left[nextA]);
      if (index >= b && index < endB) { nextB = index; break; }
    }
    changes.push({line:a+1, before:left.slice(a,nextA).join(''), after:right.slice(b,nextB).join('')});
    a = nextA;
    b = nextB;
  }
  return changes;
}
