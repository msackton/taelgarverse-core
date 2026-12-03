import L from 'leaflet';
import {localImageTiles} from '../../obsidian/taelgarverse/maps/local-image-tiles.mjs';
import {mountMap} from '../../src/browser/map-view.mjs';

export async function checkLocalImageTiles(){
  const width=4101,height=4099;
  const png=document.createElement('canvas');
  png.width=width;png.height=height;
  const ctx=png.getContext('2d');
  ctx.fillStyle='#224466';ctx.fillRect(0,0,width,height);
  ctx.fillStyle='#993322';ctx.fillRect(0,0,width,512);
  const url=URL.createObjectURL(await new Promise(resolve=>png.toBlob(resolve)));
  png.width=png.height=0;
  const crop={x:64,y:3,width:width-64,height:height-3};
  const config={version:2,image:url,crop,sourceOffset:[0,0],bounds:[[0,0],[height,width]],maxZoom:2.75,minZoom:-6,defaultZoom:-6,fitBounds:true};
  const canvas=document.createElement('div');
  const options={L,canvas,config,bounds:L.latLngBounds(config.bounds),getCrop:()=>crop};
  const original=window.createImageBitmap,decoded=[];
  window.createImageBitmap=async function(source,...rest){
    const bitmap=await original.call(this,source,...rest);
    if(source instanceof Blob)decoded.push(bitmap);
    return bitmap;
  };
  const tile=(layer,x,y,z)=>new Promise((resolve,reject)=>{
    layer.createTile({x,y,z},(error,element)=>error?reject(error):resolve(element));
  });
  const pixel=(tile,x,y)=>{
    const sample=document.createElement('canvas').getContext('2d');
    sample.drawImage(tile,x,y,1,1,0,0,1,1);
    return [...sample.getImageData(0,0,1,1).data];
  };
  const first=localImageTiles(options),second=localImageTiles(options);
  const figure=document.createElement('figure');
  let dispose;
  try{
    const [edge,overview]=await Promise.all([tile(first,16,-1,0),tile(second,0,-1,-4)]);
    first.fire('remove');
    const top=await tile(second,0,-17,0);
    const samples=[pixel(edge,2,10),pixel(edge,8,10),pixel(top,90,254),pixel(top,90,245),
      pixel(overview,14,10),pixel(overview,14,140)];
    const remaining=decoded[0].width;
    second.fire('remove');await Promise.resolve();
    const released=decoded[0].width===0;

    // A bitmap failure still leaves an aligned, cropped, ordinary image.
    window.createImageBitmap=()=>Promise.reject(new Error('Decoder unavailable'));
    figure.className='leaflet-map';figure.dataset.map=JSON.stringify(config);
    figure.innerHTML='<div class="map-canvas"></div><figcaption><span class="map-status"></span></figcaption>';
    document.body.append(figure);
    dispose=mountMap(figure,{imageTiles:localImageTiles});
    const overlay=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{observer.disconnect();reject(new Error('Missing PNG fallback'));},4000);
      const observer=new MutationObserver(()=>{
        const image=figure.querySelector('.leaflet-image-layer');
        if(image){clearTimeout(timer);observer.disconnect();resolve(image);}
      });
      observer.observe(figure,{childList:true,subtree:true});
    });
    await overlay.decode();
    return {samples,decodes:decoded.length,remaining,released,clip:overview.style.clipPath,
      fallback:overlay.naturalWidth===width && !!overlay.style.clipPath};
  }finally{
    window.createImageBitmap=original;
    first.fire('remove');second.fire('remove');dispose?.();figure.remove();URL.revokeObjectURL(url);
  }
}
