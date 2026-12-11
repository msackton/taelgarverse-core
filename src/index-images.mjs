import {authoredEntry} from './authored-links.mjs';
import {IMAGE_TYPES} from './content-store.mjs';

export function indexImageTarget(value) {
  // Unquoted [[image.png]] can arrive from YAML as nested single-item arrays.
  while (Array.isArray(value) && value.length===1) value=value[0];
  if (typeof value!=='string') return undefined;
  const target=value.trim().replace(/^!?\[\[|\]\]$/g,'').replace(/\\\|/g,'|').split('|')[0].split('#')[0].trim();
  if (!target || /^(?:[a-z][a-z\d+.-]*:|[\\/]{2})/i.test(target)) return undefined;
  return target;
}

export function indexImageEntry(store,value,sourcePath) {
  const target=indexImageTarget(value);
  if (!target) return undefined;
  const entry=authoredEntry(store,target,sourcePath);
  return entry && !entry.note && IMAGE_TYPES.has(entry.extension) ? entry : undefined;
}
