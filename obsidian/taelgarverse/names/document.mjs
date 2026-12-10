import {isDeepStrictEqual} from 'node:util';
import {Document, isMap, isScalar, isSeq, parseDocument} from 'yaml';
import {codeRanges} from '../../../src/comments.mjs';
import {applyReplacements, splitLinesWithPositions} from '../../../src/markdown-fences.mjs';
import {mapNoteHeader} from '../../../src/map-locator-record.mjs';
import {isPlaceholderPronunciation} from './governance.mjs';

const nameMarker = 'Metadata:names:v1';
const fields = new Set(['name', 'language', 'role', 'pronunciation', 'meaning', 'derivedFrom', 'notes', 'status']);
const yamlStyle = {lineWidth: 0, flowCollectionPadding: false};

function parseYaml(source, label) {
  const doc = parseDocument(source, {keepSourceTokens: true});
  if (doc.errors.length) throw new Error(label + ': ' + doc.errors[0].message);
  return doc;
}

// Markers belong on their own lines. Code and comments may contain identical examples.
export function structuredMarkerLines(source) {
  if (!source.includes('%%^')) return [];
  const start = mapNoteHeader(source)?.[0].length ?? 0;
  const body = source.slice(start);
  const protectedRanges = codeRanges(body);
  const result = [];
  let range = 0, comment = '', metadataIndent = null;
  for (const line of splitLinesWithPositions(body)) {
    for (const match of line.text.matchAll(/<!--|-->|%%\^([^%\r\n]+)%%|%%/g)) {
      const token = match[0], pos = line.start + match.index;
      while (range < protectedRanges.length && protectedRanges[range][1] <= pos) range++;
      if (protectedRanges[range]?.[0] <= pos) continue;
      const standalone = match[1] && line.text.trim() === token && match.index <= 3;
      // YAML payloads can quote comment delimiters or contain them in indented
      // scalar text. Only Markdown markers at the block's indent delimit it.
      if (metadataIndent !== null && (!standalone || match.index > metadataIndent)) continue;
      if (comment) {
        if (token === comment) comment = '';
      } else if (token === '<!--') comment = '-->';
      else if (token === '%%') comment = '%%';
      else if (standalone) {
        const marker = match[1].trim();
        result.push({marker, start: start + line.start, end: start + line.end});
        if (/^Metadata:/i.test(marker)) metadataIndent = match.index;
        if (/^End$/i.test(marker)) metadataIndent = null;
      }
    }
  }
  return result;
}

function normalized(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g,' ') : '';
}

export function displayNameIndex(entries,displayName) {
  const name = normalized(displayName);
  if (!name) return entries.length === 1 ? 0 : -1;
  const match = entries.findIndex(entry => normalized(entry.name) === name);
  if (match >= 0 && entries.slice(match+1).some(entry => normalized(entry.name) === name)) return -1;
  return match;
}

export function pronunciationReview(entries,frontmatter,filename) {
  const basename = (filename ?? '').split(/[\\/]/).at(-1).replace(/\.md$/i,'');
  const title = normalized(frontmatter.name) ? frontmatter.name : basename;
  const index = displayNameIndex(entries,title);
  const entry = entries[index];
  if (!normalized(entry?.pronunciation) || normalized(entry.pronunciation) === normalized(frontmatter.pronunciation)) return '';
  if (!normalized(frontmatter.pronunciation))
    return 'Missing YAML pronunciation for '+entry.name+'. The name block gives “'+entry.pronunciation+'”.';
  return 'Pronunciation conflict for '+entry.name+'. YAML gives “'+frontmatter.pronunciation+'” and the name block gives “'+entry.pronunciation+'”.';
}

function validGovernance(governance) {
  return ['nameStatuses','openNameStatuses','pronunciationPlaceholders','pronunciationPlaceholderPrefixes']
    .every(key => Array.isArray(governance?.[key]));
}

function validateEntries(entries, governance) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('A name block needs at least one form.');
  const names = new Set();
  for (const [i, entry] of entries.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Each name form must be a mapping.');
    for (const field of fields) {
      if (!['name', 'language'].includes(field) && !Object.hasOwn(entry, field)) continue;
      if (typeof entry[field] !== 'string' || !entry[field].trim())
        throw new Error('Form ' + (i + 1) + ' needs a nonempty ' + field + ' value.');
    }
    if (names.has(entry.name)) throw new Error('Each displayed name must have only one entry: ' + entry.name);
    names.add(entry.name);
    if (governance) {
      if (entry.status && !governance.nameStatuses.includes(entry.status))
        throw new Error('Unknown name status on ' + entry.name + '.');
      if (entry.pronunciation && isPlaceholderPronunciation(entry.pronunciation,governance))
        throw new Error('Use a pronounceable value for ' + entry.name + ', or omit it.');
    }
  }
}

function inspect(source,governance) {
  const result = {entries: [], problem: '', validationProblem: '', frontmatter: {}, hasBlock: false};
  const state = {result, lintStart: source.length};
  try {
    const header = mapNoteHeader(source);
    if (!header && /^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(source)) throw new Error('Unclosed YAML frontmatter.');
    if (header) {
      state.fmStart = header[0].indexOf('\n') + 1;
      state.fmSource = header[1];
      state.fmDoc = parseYaml(header[1], 'Frontmatter');
      if (state.fmDoc.contents && !isMap(state.fmDoc.contents)) throw new Error('Frontmatter must be a mapping.');
      result.frontmatter = state.fmDoc.toJS() || {};
    }
    const markers = structuredMarkerLines(source);
    const lintIndex = markers.findIndex(line => line.marker.toLowerCase() === 'lint');
    if (lintIndex >= 0) {
      state.lintStart = markers[lintIndex].start;
      let depth = 1;
      for (const {marker} of markers.slice(lintIndex+1)) {
        if (!depth && /^metadata:names(?:$|:)/i.test(marker)) {
          result.hasBlock = true;
          throw new Error('Move the name block before the lint report in the note.');
        }
        if (marker === 'End') depth = Math.max(0,depth-1);
        else depth++;
      }
    }
    const article = lintIndex >= 0 ? markers.slice(0, lintIndex) : markers;
    const names = article.filter(line => /^metadata:names(?:$|:)/i.test(line.marker));
    if (!names.length) return state;
    result.hasBlock = true;
    if (names.length > 1) throw new Error('Multiple name blocks. Reconcile them in the note.');
    const opener = names[0], index = article.indexOf(opener), closer = article[index+1];
    if (index && article[index-1].marker !== 'End') throw new Error('The name block is nested inside another block.');
    if (opener.marker !== nameMarker) throw new Error('Unsupported name block marker: ' + opener.marker);
    if (closer?.marker !== 'End') throw new Error('Name block has no unambiguous end marker.');
    state.start = opener.end;
    state.end = closer.start;
    state.body = source.slice(state.start, state.end);
    state.doc = parseYaml(state.body, 'Name block');
    if (!isSeq(state.doc.contents) || !state.doc.contents.items.every(isMap))
      throw new Error('A name block must contain a YAML list of name mappings.');
    result.entries = state.doc.toJS();
    try { validateEntries(result.entries,governance); }
    catch (error) { result.validationProblem = error.message; }
  } catch (error) { result.problem = error.message; }
  return state;
}

export function readNameDocument(source,governance) {
  return inspect(source,governance).result;
}

function checkCustomFields(before, after) {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!fields.has(key) && (!Object.hasOwn(after,key) || !Object.hasOwn(before,key) || !isDeepStrictEqual(before[key],after[key])))
      throw new Error('Preserve the custom name field "' + key + '" when editing this form.');
  }
}

function renderRow(node, newline) {
  const document = new Document(undefined,undefined,{compat:'yaml-1.1'});
  document.contents = document.createNode([node]);
  return document.toString(yamlStyle).replace(/\n/g, newline);
}

function rowRanges(sequence) {
  if (sequence.srcToken?.type !== 'block-seq' || sequence.srcToken.indent !== 0) return null;
  return sequence.items.map((row, index) => {
    const dash = sequence.srcToken.items[index].start.find(token => token.type === 'seq-item-ind');
    return {start: dash.offset, end: row.range[2]};
  });
}

function updatedBody(state, entries, newline) {
  const sequence = state.doc.contents, old = state.result.entries;
  if (isDeepStrictEqual(old, entries)) return state.body;
  // Match the same named form across reordering. A renamed row ordinarily keeps
  // its index; explicitly removed forms are the only ones dropped.
  const byName = new Map(old.map((entry,i) => [entry.name,i]));
  const matches = entries.map(entry => byName.get(entry.name));
  const used = new Set(matches.filter(i => i !== undefined));
  for (let i = 0; i < matches.length; i++) {
    if (matches[i] === undefined && i < old.length && !used.has(i)) {matches[i] = i; used.add(i);}
  }
  const ranges = rowRanges(sequence);
  const rows = entries.map((entry,i) => {
    const index = matches[i];
    if (index === undefined) {
      checkCustomFields({},entry);
      const node = state.doc.createNode(entry, {flow: true});
      return {node, text: renderRow(node,newline)};
    }
    const before = old[index], node = sequence.items[index];
    checkCustomFields(before,entry);
    const span = ranges?.[index];
    let text = span ? state.body.slice(span.start,span.end) : '';
    if (isDeepStrictEqual(before,entry)) return {node,text};
    const edits = [];
    let patchScalars = Boolean(span);
    for (const field of fields) {
      if (before[field] === entry[field]) continue;
      const oldValue = node.get(field,true);
      if (Object.hasOwn(entry,field) && isScalar(oldValue) && oldValue.range &&
          ['PLAIN','QUOTE_SINGLE','QUOTE_DOUBLE'].includes(oldValue.type)) {
        edits.push({start: oldValue.range[0] - (span?.start ?? 0), end: oldValue.range[1] - (span?.start ?? 0),
          text: JSON.stringify(entry[field])});
      } else patchScalars = false;
      if (!Object.hasOwn(entry,field)) node.delete(field);
      else node.set(field,entry[field]);
    }
    if (patchScalars) text = applyReplacements(text,edits);
    else if (span) {
      // Comments above the "-" live in the gap between rows.
      node.commentBefore = undefined;
      node.spaceBefore = false;
      text = renderRow(node,newline);
    }
    return {node,text};
  });
  if (!ranges?.length) {
    sequence.items = rows.map(row => row.node);
    return state.doc.toString(yamlStyle).replace(/\n/g,newline);
  }
  // Gaps can contain comments about the following form. Move them with that
  // form when reordering, retaining even the comments on a removed form.
  const leading = new Map();
  let pending = '';
  for (let i = 1; i < ranges.length; i++) {
    pending += state.body.slice(ranges[i-1].end,ranges[i].start);
    if (used.has(i)) { leading.set(i,pending); pending = ''; }
  }
  return state.body.slice(0,ranges[0].start) +
    rows.map((row,i) => (leading.get(matches[i]) ?? '') + row.text).join('') +
    pending + state.body.slice(ranges.at(-1).end);
}

function pronunciationEdit(source, state, value, newline) {
  if (typeof value !== 'string') throw new Error('The primary pronunciation must be text.');
  const old = state.result.frontmatter.pronunciation;
  if (value === old || (!value && old === undefined)) return [];
  const pairText = 'pronunciation: ' + JSON.stringify(value) + newline;
  if (!state.fmDoc) {
    const at = source.startsWith('\uFEFF') ? 1 : 0;
    return [{start: at, end: at, text: '---' + newline + pairText + '---' + newline}];
  }
  const {fmDoc, fmSource, fmStart} = state;
  if (fmDoc.contents?.flow) throw new Error('Edit flow-style frontmatter pronunciation in the note.');
  const items = fmDoc.contents?.items ?? [];
  const pair = items.find(p => p.key.value === 'pronunciation');
  if (!pair) {
    const next = items.find(p => ['affiliations','whereabouts','knownTo','excludePublish','audience','dm_owner','dm_notes','POV'].includes(p.key.value));
    const offset = next ? fmSource.lastIndexOf('\n', next.key.range[0]-1) + 1 : fmSource.length;
    return [{start: fmStart+offset, end: fmStart+offset, text: pairText}];
  }
  if (!isScalar(pair.value) || !['PLAIN','QUOTE_SINGLE','QUOTE_DOUBLE'].includes(pair.value.type) || !pair.value.range)
    throw new Error('Edit the non-scalar or multiline frontmatter pronunciation in the note.');
  const [start,end,after] = pair.value.range;
  if (value) {
    const before = fmSource[start-1] === ':' ? ' ' : '';
    const afterValue = fmSource[end] === '#' ? ' ' : '';
    return [{start: fmStart+start, end: fmStart+end, text: before+JSON.stringify(value)+afterValue}];
  }
  // Keep any inline pronunciation comment as an ordinary frontmatter comment.
  const trailingNewline = fmSource[after-1] === '\n' ? '' : fmSource.slice(after).match(/^[ \t]*\r?\n/)?.[0] ?? '';
  const lineEnd = after + trailingNewline.length;
  const tail = fmSource.slice(end,lineEnd);
  return [{start: fmStart+pair.key.range[0], end: fmStart+lineEnd, text: tail.includes('#') ? tail.trimStart() : ''}];
}

export function writeNameDocument(source, {entries,primaryPronunciation,displayName,governance}) {
  if (!validGovernance(governance)) throw new Error('Load the vault name governance before editing name blocks.');
  const state = inspect(source,governance), {result} = state;
  if (result.problem) throw new Error(result.problem);
  validateEntries(entries,governance);
  if (primaryPronunciation !== undefined) {
    const title = normalized(result.frontmatter.name) ? result.frontmatter.name : displayName;
    const index = displayNameIndex(entries,title);
    if (index < 0 || (entries[index].pronunciation ?? '') !== primaryPronunciation)
      throw new Error('A frontmatter pronunciation change must match the form for the displayed name.');
  }
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const edits = primaryPronunciation === undefined ? [] : pronunciationEdit(source,state,primaryPronunciation,newline);
  if (result.hasBlock) {
    edits.push({start: state.start, end: state.end, text: updatedBody(state,entries,newline)});
  } else {
    const doc = new Document(undefined,undefined,{compat:'yaml-1.1'});
    const body = entries.map(entry => {
      checkCustomFields({},entry);
      return renderRow(doc.createNode(entry,{flow:true}),newline);
    }).join('');
    const pos = state.lintStart, prefix = source.slice(0,pos);
    const before = !prefix || prefix.endsWith(newline+newline) ? '' : prefix.endsWith(newline) ? newline : newline+newline;
    const after = pos < source.length ? newline+newline : newline;
    edits.push({start: pos, end: pos, text: before+'%%^'+nameMarker+'%%'+newline+body+'%%^End%%'+after});
  }
  // At offset zero on an empty note, the frontmatter must precede the block.
  const text = applyReplacements(source,edits.reverse());
  const saved = readNameDocument(text,governance);
  const expectedFrontmatter = {...result.frontmatter};
  if (primaryPronunciation === '') delete expectedFrontmatter.pronunciation;
  else if (primaryPronunciation !== undefined) expectedFrontmatter.pronunciation = primaryPronunciation;
  if (saved.problem || !isDeepStrictEqual(saved.entries,entries) || !isDeepStrictEqual(saved.frontmatter,expectedFrontmatter))
    throw new Error(saved.problem || 'The edit did not round-trip. Review the note before saving.');
  return text;
}
