import fs from 'node:fs';
import path from 'node:path';
import {parseNote} from './content-store.mjs';
import {readWebsiteMarkdown} from './website-secrets.mjs';
import {campaignRegistry, parseCampaignIndex, registryPath} from './campaign-registry.mjs';

export function readVaultCampaignRegistry(vault) {
  const root = fs.realpathSync(vault);
  const index = parseCampaignIndex(fs.readFileSync(path.join(root, registryPath), 'utf8'));
  const files = new Set();
  const registry=campaignRegistry(index, target => {
    const file = fs.realpathSync(path.join(root, target));
    if (path.relative(root, file).split(path.sep)[0] === '..') throw new Error('External campaign index note: ' + target);
    if (files.has(file)) throw new Error('Duplicate campaign index file: ' + target);
    files.add(file);
    return parseNote(readWebsiteMarkdown(file)).metadata;
  });
  return {indexes:index,registry};
}

export function readVaultCampaigns(vault) {
  return readVaultCampaignRegistry(vault).registry;
}
