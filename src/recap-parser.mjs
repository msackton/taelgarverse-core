function section(text,heading) {
  const lines=text.split('\n'),start=lines.findIndex(line=>line.trim()===heading);
  if(start<0)return '';
  const next=lines.findIndex((line,i)=>i>start && /^## /.test(line));
  return lines.slice(start+1,next<0 ? undefined : next).join('\n');
}
function fields(text) {return Object.fromEntries([...text.matchAll(/^- ([^:\n]+):[ \t]*(.*)$/gm)].map(match=>[match[1],match[2].trim()]));}
function dates(value) {
  const match=/^(\d{4}-\d{2}-\d{2})(?:\s+(?:to|->|–)\s+(\d{4}-\d{2}-\d{2}))?\s*$/.exec(value || '');
  return {date:match?.[1] || null,end:match?.[2] || null};
}
export function sessionRecapHeader(text) {
  text=text.replace(/\r\n?/g,'\n');
  if (!/^## Session Header[ \t]*$/m.test(text)) throw new Error('Recap has no Session Header');
  return fields(section(text,'## Session Header'));
}
export function parseSessionRecap(text, key, identity) {
  text=text.replace(/\r\n?/g,'\n');
  const header=sessionRecapHeader(text);
  const cast=section(text,'## Cast').split(/^### NPCs\s*$/m)[1]?.split(/^### /m)[0] || '';
  const metPeople=[...cast.matchAll(/^-\s+(.+?)\s+\(([^)]+)\)\s*:/gm)]
    .filter(match=>match[2].split(',').some(status=>status.trim().toLowerCase()==='met')).map(match=>match[1].trim());
  return {key,...identity,title:header['Desc Title'] || header.Title || '',
    tagline:header.Tagline || '',...dates(header['DR Date']),metPeople};
}
