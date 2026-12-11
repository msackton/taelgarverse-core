import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {isInside,targetPath,titleCase} from './config.mjs';
import {loadCalendarDefinitions} from './calendar-backend.mjs';
import {isCalendarExpression} from './header-calendar.mjs';
import {ContentStore,ASSET_TYPES,compileAvailability} from './content-store.mjs';
import {inspectWebsiteNote} from './website-secrets.mjs';
import {isPublicationEntry,NO_PUBLISH_MARKER,readFolderExclusions} from './folder-exclusions.mjs';
import {validateManifest} from './map-core.mjs';
import {mapPlaceIdentity, placeForMap} from './map-place.mjs';
import {mightHaveMapRecordV2, parseMapRecordV2, selectWorldLocation} from './map-locator-record.mjs';
import {defaultMapStyle,MAP_STYLE_PATH} from './map-style.mjs';
import {parseMapStyle} from './map-style-parser.mjs';
export * from './content-store.mjs';

export function readVaultMapStyle(vault) {
  try {
    return parseMapStyle(fs.readFileSync(path.join(vault, MAP_STYLE_PATH), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return defaultMapStyle;
    throw new Error(MAP_STYLE_PATH + ': ' + error.message, {cause:error});
  }
}

export class Store extends ContentStore {
  constructor(settings) {
    const entries = [], warnings = [];
    const mapStyle = readVaultMapStyle(settings.vault_dir);
    const excludedFolders = new Set(readFolderExclusions(settings.vault_dir));
    const walk = directory => {
      const folder = path.relative(settings.source_dir,directory).split(path.sep).join('/');
      if (excludedFolders.has(folder) || fs.existsSync(path.join(directory,NO_PUBLISH_MARKER))) return;
      for (const file of fs.readdirSync(directory, {withFileTypes: true}).sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
        const relative = folder ? folder+'/'+file.name : file.name;
        if (!isPublicationEntry(file,relative)) continue;
        const filename = path.join(directory, file.name);
        if (!isInside(settings.source_dir, fs.realpathSync(filename))) continue;
        if (file.isDirectory()) {
          walk(filename);
          continue;
        }
        const extension = path.extname(file.name).toLowerCase();
        const mapManifest = file.name.endsWith('.map.json');
        if (extension !== '.md' && !ASSET_TYPES.has(extension) && !mapManifest) continue;
        const entry = {id: relative, filename, target: targetPath(relative), extension, note: null};
        if (mapManifest) {
          try {
            const bytes=fs.readFileSync(filename);
            entry.mapManifest=validateManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
            entry.sha256=createHash('sha256').update(bytes).digest('hex');
          }
          catch (error) { entry.mapManifestError=error.message; }
        }
        if (extension === '.md') {
          let source;
          try { source = new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(filename)); }
          catch { warnings.push(relative + ': invalid YAML or UTF-8'); continue; }
          const inspected=inspectWebsiteNote(source,relative);
          if(inspected.omitted)continue;
          if(!inspected.note){warnings.push(relative+': invalid YAML or UTF-8');continue;}
          entry.note=inspected.note;
          entry.name = path.basename(file.name, '.md');
          entry.title = [entry.note.metadata.title ? titleCase(entry.note.metadata.title) : '',
            titleCase(entry.note.metadata.name || entry.name.replace(/-/g, ' '))].filter(Boolean).join(' ');
          entry.slug = entry.target.slice(0, -3);
        }
        entries.push(entry);
      }
    };
    walk(settings.source_dir);
    const calendar=loadCalendarDefinitions(settings.vault_dir,{optional:true});
    for(const entry of entries) {
      const metadata=entry.note?.metadata;
      if (metadata && mightHaveMapRecordV2(entry.note.body)) {
        const identity = mapPlaceIdentity(entry.id, metadata);
        if (identity) {
          try {
            const location = selectWorldLocation(parseMapRecordV2(entry.note.source));
            const place = placeForMap(identity, location, mapStyle.symbols);
            if (place) entry.mapPlace = place;
          } catch (error) {
            warnings.push(entry.id + ': invalid map metadata v2: ' + error.message);
          }
        }
      }
      if(metadata && isCalendarExpression(metadata.born || metadata.created))
        entry.availability=compileAvailability(entry,calendar?.backend);
    }
    super(entries,warnings,{...settings,mapStyle});
    this.calendar=calendar;
  }
}
