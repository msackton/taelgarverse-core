// Keep the folder grammar in sync with the vault's _tools/Scripts/session_bundles.py.
const numberedBundle = /^[a-z0-9]+(?:-[a-z0-9]+)*-([0-9]{3}|[1-9][0-9]{3,})(\.[0-9]+)?$/;

export function sessionNumber(value) {
  const match = /^([0-9]+)(\.[0-9]+)?$/.exec(String(value));
  return match ? match[1].replace(/^0+(?=[0-9])/, '') + (match[2] ?? '') : null;
}

// Compare the whole and point parts separately. Suffix width distinguishes 12.1 from 12.01.
export function compareCampaignSessionNumbers(a,b) {
  const left=sessionNumber(a)?.split('.'),right=sessionNumber(b)?.split('.');
  if(!left || !right) return Number(!left)-Number(!right);
  for(let i=0;i<Math.max(left.length,right.length);i++) {
    if(left[i]===undefined || right[i]===undefined) return left.length-right.length;
    const x=BigInt(left[i]),y=BigInt(right[i]);
    if(x!==y) return x<y ? -1 : 1;
    if(left[i]!==right[i]) return left[i].length-right[i].length;
  }
  return 0;
}

export function indexSessionBundles(registry, listFolders) {
  const byPath = new Map(), bySession = new Map();
  for (const [campaign, {sessionBundleDirectory: directory}] of Object.entries(registry.campaigns)) {
    if (!directory) continue;
    for (const name of listFolders(directory)) {
      const suffix = numberedBundle.exec(name);
      if (!suffix) continue;
      const number = sessionNumber(suffix[1] + (suffix[2] ?? ''));
      const path = directory + '/' + name, key = campaign + ':' + number;
      const other = bySession.get(key);
      if (other) throw new Error('Duplicate bundles for session ' + key + ': ' + other + ', ' + path);
      byPath.set(path, {campaign, number});
      bySession.set(key, path);
    }
  }
  return {
    entries: () => byPath.entries(),
    identify: path => byPath.get(path) ?? null,
  };
}

export function bundleArtifactIdentity(bundles, artifactPath) {
  const parts = artifactPath.split('/');
  return parts.at(-2) === 'cleaned' ? bundles.identify(parts.slice(0, -2).join('/')) : null;
}

export function sessionBundleManifest(files) {
  const manifests=files.filter(name=>name.endsWith('-session.yaml'));
  if(manifests.length>1) throw new Error('Multiple session manifests: '+manifests.join(', '));
  return manifests[0];
}
