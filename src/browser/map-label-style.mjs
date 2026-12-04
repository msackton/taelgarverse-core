// Keep generic family names unquoted. The parser restricts names to letters, numbers, spaces, dashes and underscores.
const generic=new Set(['serif','sans-serif','monospace','cursive','fantasy','system-ui','ui-serif','ui-sans-serif','ui-monospace','math','emoji','fangsong']);

export function styleMapLabel(node,appearance) {
  const {fontFamily,size,color,italic,weight,smallCaps,trackingEm,lineHeight,halo}=appearance;
  const family=fontFamily.map(name=>generic.has(name)?name:'"'+name+'"').join(', ');
  const rules={'--map-name-family':family,'--map-name-size':size.overview+'px','--map-name-growth':(size.close-size.overview)+'px',
    '--map-name-color':color,'--map-name-weight':weight,'--map-name-style':italic?'italic':'normal',
    '--map-name-caps':smallCaps?'small-caps':'normal','--map-name-tracking':trackingEm+'em','--map-name-leading':lineHeight,
    '--map-name-stroke':2*halo.outsetPx+'px','--map-name-halo':halo.color};
  for(const [key,value] of Object.entries(rules))node.style.setProperty(key,String(value));
}
