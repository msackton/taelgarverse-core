import {mapRecordLine,parseMapRecord} from './map-locator-record.mjs';
import {placeAppearance} from './place-appearance.mjs';

export const isRoutePlace=node=>node?.type==='place'&&['road','river'].includes(placeAppearance(node).kind);

// Only explicit endpoint names establish physical connections. Coordinates
// are optional, and an endpoint's own locator does not locate the named note.
export function routeConnections(source) {
  const record=parseMapRecord(source);
  if(!record)return [];
  const line=mapRecordLine(record);
  const entries=record.version===1?record.locations:record.locations.flatMap(location=>location.endpoints??[]);
  return entries.flatMap(entry=>{
    if(typeof entry.feature!=='string'||!entry.feature.trim())return [];
    const target=entry.feature.trim(),role=typeof entry.role==='string'?entry.role.trim():'endpoint';
    return [{target,role,line,excerpt:(role||'endpoint')+': '+target}];
  });
}
