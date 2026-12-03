import {validateDetailManifest} from './map-details.mjs';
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
import {validateMapLayers} from './map-layers.mjs';
import {validateMapPath} from './map-feature-path.mjs';
import {readMapPathFile} from './map-path-files.mjs';
import {mapPlaceIdentity, parsePoiSymbols, placeForMap, POI_SYMBOLS_PATH} from './map-place.mjs';
import {readMapRecord, selectWorldLocation} from './map-locator-record.mjs';
export * from './content-store.mjs';

export class Store extends ContentStore {
  constructor(settings) {
    const entries = [], warnings = [],pathFiles=new Map();
    let poiSymbols = null;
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
        if (relative === POI_SYMBOLS_PATH) {
          try { poiSymbols = parsePoiSymbols(fs.readFileSync(filename, 'utf8')); }
          catch (error) { throw new Error(relative + ': ' + error.message); }
          continue;
        }
        const extension = path.extname(file.name).toLowerCase();
        const mapManifest = file.name.endsWith('.map.json'),mapLayers=file.name.endsWith('.map-layers.json'),mapDetail=file.name.endsWith('.map-detail.json');
        if (extension !== '.md' && !ASSET_TYPES.has(extension) && !mapManifest && !mapLayers && !mapDetail) continue;
        const entry = {id: relative, filename, target: targetPath(relative), extension, note: null};
        if (mapManifest || mapLayers || mapDetail) {
          try {
            const bytes=fs.readFileSync(filename);
            entry[mapDetail?'mapDetail':mapLayers?'mapLayers':'mapManifest']=(mapDetail?validateDetailManifest:mapLayers?validateMapLayers:validateManifest)(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
            entry.sha256=createHash('sha256').update(bytes).digest('hex');
          }
          catch (error) { entry[mapDetail?'mapDetailError':mapLayers?'mapLayersError':'mapManifestError']=error.message; }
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
          if(entry.note.metadata.mapPath?.source!==undefined){
            try{
              const definition=validateMapPath(entry.note.metadata.mapPath),source=definition.source;
              const geometry=pathFiles.get(source)??readMapPathFile(settings.source_dir,source,{policyRoot:settings.vault_dir,excludedFolders:[...excludedFolders]});
              pathFiles.set(source,geometry);entry.mapPathGeometry=geometry.data;
            }catch(error){entry.mapPathError=error.message;}
          }
        }
        entries.push(entry);
      }
    };
    walk(settings.source_dir);
    const calendar=loadCalendarDefinitions(settings.vault_dir,{optional:true});
    for(const entry of entries) {
      const metadata=entry.note?.metadata;
      if (metadata && /%%\^Metadata:map:v2%%/i.test(entry.note.body)) {
        const identity = mapPlaceIdentity(entry.id, metadata);
        if (identity) {
          const location = selectWorldLocation(readMapRecord(entry.note.source));
          const place = placeForMap(identity, location, poiSymbols);
          if (place) entry.mapPlace = place;
          if (location?.symbol === 'auto' && !poiSymbols)
            warnings.push(entry.id + ': automatic map symbol needs ' + POI_SYMBOLS_PATH);
        }
      }
      if(metadata && isCalendarExpression(metadata.born || metadata.created))
        entry.availability=compileAvailability(entry,calendar?.backend);
    }
    super(entries,warnings,settings);
    this.calendar=calendar;
    this.mapPathFiles=pathFiles;
    this.poiSymbols=poiSymbols;
  }
}
