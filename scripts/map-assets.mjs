import fs from 'node:fs/promises';

const root=new URL('../',import.meta.url);
const read=(filename,encoding)=>fs.readFile(new URL(filename,root),encoding);

// Standalone consumers and Obsidian BRAT load a single stylesheet.
export async function inlineMapStyles(){
  const css=await read('public/maps.css','utf8');
  const sources=await Promise.all([...css.matchAll(/url\((fonts\/map-labels\/[a-z-]+\.woff2)\)/g)].map(async ([match,file])=>
    [match,'url(data:font/woff2;base64,'+(await read('public/'+file)).toString('base64')+')']));
  const license=await read('public/fonts/map-labels/OFL.txt','utf8');
  return '/*!\n'+license.replace(/\r\n/g,'\n')+'*/\n'+sources.reduce((text,[url,data])=>text.replace(url,data),css);
}

export async function mapLibraryNotice(){
  const texts=await Promise.all(['rbush','quickselect'].map(name=>read('node_modules/'+name+'/LICENSE','utf8')));
  return '/*!\n'+texts.map(text=>text.trimEnd()).join('\n\n')+'\n*/';
}
