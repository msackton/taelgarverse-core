import path from 'node:path';

// Index source filenames only. Slugs, exported filenames and metadata aliases
// belong to the website and metadata lookup APIs, not authored vault links.
const key = text => text.normalize('NFC').toLowerCase();
const {basename,dirname} = path.posix;
const parent = name => dirname(name)==='.' ? '' : dirname(name);

export function indexFilenames(entries) {
  const files = new Map();
  for (const entry of entries) {
    const name = key(basename(entry.id));
    if (!files.has(name)) files.set(name, []);
    files.get(name).push(entry);
  }
  return files;
}

// Match Obsidian's first destination within the supplied (publishable) inventory.
// A longer path must still match the full requested suffix. Equal ranks retain
// inventory order. All comparisons are in memory and never traverse the disk.
export function authoredEntry(store, target, source) {
  let requested = key(target.trim());
  if (!requested) requested = key(source);
  const files = store.filenames;
  const name = basename(requested);
  if (!name.includes('.') || !files.has(name)) requested += '.md';
  const candidates = files.get(basename(requested));
  if (!candidates) return;
  const rooted = requested.startsWith('/');
  let folder = parent(key(source));
  if (requested.startsWith('./../')) requested = requested.slice(2);
  if (/^\.\.?\//.test(requested)) {
    if (requested.startsWith('./')) requested = requested.slice(2);
    else while (requested.startsWith('../')) {
      folder = parent(folder);
      requested = requested.slice(3);
    }
    if (folder) folder += '/';
    requested = folder + requested;
  }
  requested = requested.replace(/^\//, '');
  let best, local = false;
  for (const entry of candidates) {
    const id = key(entry.id);
    if (id === requested) return entry;
    if (rooted || !id.endsWith(requested)) continue;
    const nearby = id.startsWith(folder);
    if (!best || (nearby && !local) || (nearby === local && entry.id.length < best.id.length)) {
      best = entry;
      local = nearby;
    }
  }
  return best;
}
