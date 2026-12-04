import {parse} from 'yaml';
import {defaultMapStyle,pinSides} from './map-style.mjs';
import {MAP_SYMBOLS} from './map-symbols.mjs';

const fail = (path,expected) => {throw new Error(path+' must be '+expected);};
const number = (low,high) => (value,path) => {
  if(!Number.isFinite(value) || value<low || value>high)fail(path,`between ${low} and ${high}`);
  return value;
};
const bool = (value,path) => typeof value==='boolean' ? value : fail(path,'true or false');
const color = (value,path) => typeof value==='string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)
  ? value : fail(path,'a quoted hexadecimal color');
const choice = choices => (value,path) => choices.includes(value) ? value : fail(path,'one of '+choices.join(', '));
const list = item => (value,path) => {
  if(!Array.isArray(value) || !value.length || new Set(value).size!==value.length)fail(path,'a nonempty list of distinct values');
  return value.map((v,i)=>item(v,path+'['+i+']'));
};
const mapping = (value,path) => {
  if(!value || typeof value!=='object' || Array.isArray(value))fail(path,'a mapping');
  for(const key of Object.keys(value))if(!key.trim() || Object.hasOwn(Object.prototype,key) || key==='prototype')fail(path,'a mapping with valid keys');
};
const object = fields => (value,path,base={}) => {
  mapping(value,path);
  const result={...base};
  for(const [key,input] of Object.entries(value)){
    if(!Object.hasOwn(fields,key))throw new Error('Unknown map style field '+path+'.'+key);
    result[key]=fields[key](input,path+'.'+key,base[key]);
  }
  return result;
};
const table = (item,keys) => (value,path,base={}) => {
  mapping(value,path);
  return Object.fromEntries(Object.entries(value).map(([key,input])=>{
    if(keys)choice(keys)(key,path+'.'+key);
    return [key,item(input,path+'.'+key,base[key])];
  }));
};
const font = (value,path) => typeof value==='string' && /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(value)
  ? value : fail(path,'a font family name');
const textFields = {fontFamily:list(font),color,weight:number(1,1000),italic:bool,smallCaps:bool,trackingEm:number(-.2,2),
  lineHeight:number(.5,5),halo:object({outsetPx:number(0,32),color})};
const pixel=number(0,100000),positive=number(.01,100000);
const size=object({overview:number(1,256),close:number(1,256)});
const tier=object({label:object(textFields),labelSizePx:size,pinFromSquarePx:pixel,labelFromSquarePx:pixel});
const tiers=Object.keys(defaultMapStyle.tiers),symbols=MAP_SYMBOLS.map(({value})=>value);
const symbolRules=object(Object.fromEntries(tiers.map(key=>[key,choice(symbols)])));
const read=object({
  version:choice([1]),labels:object({...textFields,byType:table(object(textFields))}),
  labelZoom:object({overviewSquarePx:positive,closeSquarePx:positive}),
  tiers:object(Object.fromEntries(tiers.map(key=>[key,tier]))),
  pins:object({minHeightPx:number(.1,256),overviewHeightPx:number(.1,256),maxHeightPx:number(.1,256),
    overviewSquarePx:positive,closeSquarePx:positive,bySymbol:table(number(.01,16),symbols)}),
  placement:object({pinGapPx:object({horizontal:pixel,vertical:pixel}),clearancePx:pixel,preferredSides:list(choice(pinSides))}),
  symbols:object({default:symbolRules,byType:table((v,path)=>symbolRules(v,path))}),
});

export function parseMapStyle(source) {
  const value=parse(source,{maxAliasCount:0});
  if(value?.version!==1)fail('version','1');
  const style=read(value,'map-style',defaultMapStyle);
  for(const key of ['pins','labelZoom'])if(style[key].closeSquarePx<=style[key].overviewSquarePx)
    fail(key+'.closeSquarePx','greater than '+key+'.overviewSquarePx');
  const {minHeightPx,overviewHeightPx,maxHeightPx}=style.pins;
  if(minHeightPx>overviewHeightPx || overviewHeightPx>maxHeightPx)fail('pins heights','in ascending order from minHeightPx through maxHeightPx');
  return style;
}
