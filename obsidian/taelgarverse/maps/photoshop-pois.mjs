import {parseNoteProperties} from '../../../src/content-store.mjs';
import {mapNoteHeader,mightHaveMapRecordV2,parseMapRecordV2,selectWorldLocation} from '../../../src/map-locator-record.mjs';
import {mapPlaceIdentity,resolvePoiSymbol} from '../../../src/map-place.mjs';
import {defaultMapStyle,MAP_STYLE_PATH} from '../../../src/map-style.mjs';
import {parseMapStyle} from '../../../src/map-style-parser.mjs';
import {SQUARE_GRID} from '../../../src/map-square-grid.mjs';

export const WORLD_POI_FILENAME='taelgar-world-pois.json';

export async function collectWorldPois(vault){
  // Read the saved notes directly. The rendering index may be behind a
  // placement save, a move or deletion, or the current frontmatter.
  const files=vault.getMarkdownFiles(), entries=[];
  let next=0, issue;
  const worker=async()=>{
    while(!issue && next<files.length){
      const file=files[next++], path=file.path;
      try{
        const source=await vault.read(file);
        if(!mightHaveMapRecordV2(source))continue;
        const header=mapNoteHeader(source);
        const place=header?mapPlaceIdentity(path,parseNoteProperties(header[1])):null;
        // An unclosed header leaves the place identity unknown. Let the map
        // reader report it when the note has an active v2 block.
        if(header && !place)continue;
        const location=selectWorldLocation(parseMapRecordV2(source));
        // The v2 parser only accepts a symbol on an exact point.
        if(place && location?.symbol)entries.push({place,location});
      }catch(error){
        issue??=new Error(`${path}: ${error.message}`,{cause:error});
      }
    }
  };
  await Promise.all(Array.from({length:Math.min(files.length,12)},worker));
  if(issue)throw issue;

  let defaults;
  if(entries.some(({location})=>location.symbol==='auto')){
    try{
      const file=vault.getAbstractFileByPath(MAP_STYLE_PATH);
      defaults=(file?parseMapStyle(await vault.read(file)):defaultMapStyle).symbols;
    }catch(error){
      throw new Error(`${MAP_STYLE_PATH}: ${error.message}`,{cause:error});
    }
  }
  entries.sort((a,b)=>a.place.id<b.place.id?-1:a.place.id>b.place.id?1:0);
  const pins=entries.map(({place,location})=>({
    id:place.id, x:location.locator.x, y:location.locator.y,
    symbol:resolvePoiSymbol(location.symbol,place.typeOf,location.importance,defaults), importance:location.importance,
  }));
  const {width,height}=SQUARE_GRID;
  return {version:1,map:'world',coordinateSpace:'photoshop-canvas-pixels',canvas:{width,height},pins};
}

export function downloadWorldPois(doc,data){
  const host=doc.defaultView;
  const link=doc.createElement('a');
  const blob=new host.Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
  const url=host.URL.createObjectURL(blob);
  try{
    link.href=url;
    link.download=WORLD_POI_FILENAME;
    doc.body.append(link);
    link.click();
  }finally{
    link.remove();
    host.setTimeout(()=>host.URL.revokeObjectURL(url),1000);
  }
}
