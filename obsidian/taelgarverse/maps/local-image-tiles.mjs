import {cropInset} from '../../../src/browser/map-baseline.mjs';

// A large PNG drawn as one image overlay can be decoded and rasterized again
// when its displayed size changes or another Obsidian tab comes to the front.
const largeImagePixels=4096**2;
const tileSize=256;
const overviewFactor=8;
const sources=new Map();

function acquireSource(win,url){
  let entry=sources.get(url);
  if(!entry){
    const abort=new AbortController();
    const bitmap=win.fetch(url,{signal:abort.signal}).then(response=>{
      if(!response.ok)throw new Error('Map image request failed');
      return response.blob();
    }).then(blob=>win.createImageBitmap(blob));
    entry={bitmap,abort,users:0};
    sources.set(url,entry);
  }
  entry.users++;
  return {image(coarse){
    if(!coarse)return entry.bitmap;
    entry.overview??=entry.bitmap.then(bitmap=>{
      const width=Math.ceil(bitmap.width/overviewFactor),height=Math.ceil(bitmap.height/overviewFactor);
      // Pad above and to the right. The southwest corner is the Leaflet grid
      // origin, including when either PNG dimension is odd.
      return win.createImageBitmap(bitmap,0,bitmap.height-height*overviewFactor,width*overviewFactor,height*overviewFactor,
        {resizeWidth:width,resizeHeight:height,resizeQuality:'medium'});
    });
    return entry.overview;
  },release(){
    if(--entry.users)return;
    sources.delete(url);
    entry.abort.abort();
    entry.bitmap.then(bitmap=>bitmap.close(),()=>{});
    entry.overview?.then(bitmap=>bitmap.close(),()=>{});
  }};
}

export function localImageTiles({L,canvas,config,bounds,getCrop}){
  const [height,width]=config.bounds[1],doc=canvas.ownerDocument,win=doc.defaultView;
  if(width*height<largeImagePixels || !win.createImageBitmap || !win.ImageBitmapRenderingContext)return null;
  const scale=Math.min(2,Math.max(1,win.devicePixelRatio||1));
  const minNativeZoom=Math.min(0,Math.ceil(Math.log2(tileSize/Math.max(width,height))));
  const removed=new WeakSet();
  let source,closed=false;
  const layer=new L.GridLayer({tileSize,bounds,noWrap:true,minZoom:-10,maxZoom:Math.ceil(config.maxZoom),
    minNativeZoom,maxNativeZoom:0,keepBuffer:1});
  layer.createTile=function({x,y,z},done){
    const tile=doc.createElement('canvas'),edge=tileSize/2**z;
    const left=x*edge,top=height+y*edge;
    tile.width=tile.height=Math.min(edge,Math.round(tileSize*scale));
    tile.style.clipPath=cropInset(getCrop(),{x:left,y:top,width:edge,height:edge});
    source??=acquireSource(win,config.image);
    const active=()=>!closed && !removed.has(tile);
    const factor=edge>=tile.width*overviewFactor?overviewFactor:1;
    source.image(factor!==1).then(async bitmap=>{
      if(!active())return;
      // Out-of-image pixels of an edge tile are transparent. Leaflet positions
      // and scales the same tile through fractional and over-native zooms.
      const part=await win.createImageBitmap(bitmap,left/factor,bitmap.height+y*edge/factor,edge/factor,edge/factor,
        {resizeWidth:tile.width,resizeHeight:tile.height,resizeQuality:'medium'});
      try{
        if(!active())return;
        tile.getContext('bitmaprenderer').transferFromImageBitmap(part);
        done(null,tile);
      }finally{part.close();}
    }).catch(error=>{if(active())done(error,tile);});
    return tile;
  };
  layer.on('tileunload',({tile})=>removed.add(tile));
  layer.once('remove',()=>{closed=true;source?.release();});
  return layer;
}
