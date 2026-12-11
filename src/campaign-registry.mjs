export const registryPath = '_tools/Config/campaign-registry.json';

const vaultPath = path => typeof path === 'string' && !/[\\\x00-\x1f]|^[A-Za-z]:/.test(path)
  && path.split('/').every(part => part && part !== '.' && part !== '..' && part.trim() === part);

export function parseCampaignIndex(raw) {
  const index = JSON.parse(raw);
  // Each member of this flat string map contributes one colon outside JSON
  // strings. Count before accepting keys that JSON.parse may have collapsed.
  checkIndex(index);
  if (raw.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length-1 !== Object.keys(index).length)
    throw new Error(registryPath + ': duplicate campaign ID');
  return index;
}

function checkIndex(index) {
  if (!index || Array.isArray(index) || typeof index !== 'object' || !Object.keys(index).length)
    throw new Error(registryPath + ': expected a nonempty map of campaign IDs to index notes');
  const paths = new Set();
  for (const [id, path] of Object.entries(index)) {
    if (!/^[a-z][a-z0-9]*$/.test(id) || !vaultPath(path) || !/[^/]\.md$/.test(path) || paths.has(path.toLowerCase()))
      throw new Error(id + ': invalid or duplicate index path ' + path);
    paths.add(path.toLowerCase());
  }
}

// Both Obsidian and the publication build project only the fields used for rendering.
export function campaignRegistry(index, frontmatter) {
  checkIndex(index);
  const campaigns = Object.create(null), bundleDirectories = new Map();
  for (const [id, path] of Object.entries(index)) {
    const fields = frontmatter(path);
    if (typeof fields?.name !== 'string' || !fields.name.trim())
      throw new Error(id + ': missing index note or name in ' + path);
    for (const field of ['campaignDirectory','sessionBundleDirectory']) {
      const value = fields[field];
      if (value != null && value !== '' && !vaultPath(value)) throw new Error(id + ': invalid ' + field);
    }
    if (fields.sessionBundleDirectory) {
      const directory = fields.sessionBundleDirectory.toLowerCase();
      for (const [other, owner] of bundleDirectories) {
        if (directory === other || directory.startsWith(other + '/') || other.startsWith(directory + '/')) {
          throw new Error('Overlapping session bundle directories for ' + id + ' and ' + owner);
        }
      }
      bundleDirectories.set(directory, id);
    }
    const continuities = Array.isArray(fields.continuity) ? fields.continuity : [fields.continuity];
    const mainContinuity = continuities.length > 0 && continuities.every(continuity => continuity === 'main');
    campaigns[id] = {
      name: fields.name, code: id, campaignRoot: fields.campaignDirectory,
      campaignType: fields.campaignType, mainContinuity,
      notePattern: fields.notePattern, partyPage: fields.partyPage?.replace(/\.md$/, ''),
      sessionBundleDirectory: fields.sessionBundleDirectory,
      websiteSelectable: fields.canon === 'canonical' && mainContinuity,
    };
  }
  return {campaigns};
}
