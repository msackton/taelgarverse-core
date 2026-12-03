import {isDeepStrictEqual} from 'node:util';
import {CST,Document,Parser,isMap,isScalar,isSeq} from 'yaml';
import {mapFences,mapDocument,baselineViewConfig} from './map-block.mjs';
import {applyReplacements,prefixMarkdownLines,splitLinesWithPositions} from './markdown-fences.mjs';

const presentationFields=new Set(['crop','focus','numberedMarkers','showKey']);
const normalizedFence=text=>text.replaceAll('\r\n','\n').replace(/\n+$/,'');
const conflict=()=>new Error('The selected map block changed or is ambiguous. Your draft is retained. Review the map in its source note. To start from that version, cancel this draft and open the map again.');

function blocksById(text,id){
  return mapFences(text).filter(block=>block.data?.id===id);
}

export function capturePresentationBlock(text,{id,source}={}){
  if(typeof id!=='string' || !id.trim())throw new Error('Give this map block a unique id to edit it.');
  const matches=blocksById(text,id);
  if(matches.length>1)throw new Error('Duplicate map block id; assign unique ids before editing.');
  const block=matches[0];
  if(!block || source!==undefined && normalizedFence(block.body)!==normalizedFence(source))
    throw new Error('The rendered map block changed. Refresh the source note and open the map again.');
  if(block.data.version!==2)throw new Error('The map editor requires a version 2 map.');
  return {id,raw:block.raw,body:block.body,lineHint:block.startLine-1};
}

function resolvePresentationBlock(text,guard){
  if(!guard.id)throw conflict();
  const matches=blocksById(text,guard.id);
  if(matches.length!==1 || normalizedFence(matches[0].raw)!==normalizedFence(guard.raw))throw conflict();
  return matches[0];
}

function updateValue(doc,node,value){
  if(isMap(node) && value && typeof value==='object' && !Array.isArray(value)){
    const updated=node.clone(doc.schema);
    for(const pair of updated.items.slice())if(!Object.hasOwn(value,pair.key.value))updated.delete(pair.key);
    for(const [key,item] of Object.entries(value))updated.set(key,updateValue(doc,node.get(key,true),item));
    return updated;
  }
  if(isSeq(node) && Array.isArray(value)){
    const updated=node.clone(doc.schema);
    const numbered=new Map(node.items.filter(isMap).map(item=>[item.get('number'),item]));
    updated.items=value.map((item,index)=>updateValue(doc,item?.number===undefined?node.items[index]:numbered.get(item.number),item));
    return updated;
  }
  if(isScalar(node) && typeof node.value===typeof value && typeof value!=='object'){
    const updated=node.clone();
    updated.value=value;
    return updated;
  }

  const updated=doc.createNode(value);
  for(const property of ['comment','commentBefore','spaceBefore'])
    if(node?.[property]!==undefined)updated[property]=node[property];
  return updated;
}

const cstText=token=>token?CST.stringify(token):'';
const tokenText=tokens=>tokens?.map(cstText).join('')??'';
const pairText=pair=>cstText(pair.key)+tokenText(pair.sep)+cstText(pair.value);
const pairEnd=pair=>pair.key.offset+pairText(pair).length;
const pairStart=pair=>pair.start.find(token=>token.type==='explicit-key-ind')?.offset??pair.key.offset;
const lineStart=(text,offset)=>offset===0?0:text.lastIndexOf('\n',offset-1)+1;
const syntax=source=>[...new Parser().parse(source)].find(token=>token.type==='document').value;

function commentsIn(token,comments=[]){
  if(token && typeof token==='object'){
    if(token.type==='comment')comments.push(token.source);
    else for(const value of Object.values(token))commentsIn(value,comments);
  }
  return comments;
}

function pairComments(pair){
  return commentsIn([pair.key,pair.sep,pair.value]);
}

function fieldText(key,node,value,flow,indent){
  const doc=new Document();
  const updated=updateValue(doc,node,value);
  // A localized document serializes one edited field. The original source
  // continues to supply every other field, with its formatting untouched.
  doc.set(key,updated);
  doc.contents.flow=flow;
  const source=doc.toString({lineWidth:0});
  if(flow)return pairText(syntax(source).items[0]);
  return prefixMarkdownLines(source,' '.repeat(indent));
}

function preservedComments(pair,generated,flow,indent){
  const present=commentsIn(syntax(flow?'{'+generated+'\n}\n':generated||'field: null\n'));
  const remaining=pairComments(pair).filter(comment=>{
    const index=present.indexOf(comment);
    if(index<0)return true;
    present.splice(index,1);
    return false;
  });
  if(!remaining.length)return '';
  return (flow?'\n':'')+remaining.map(comment=>' '.repeat(indent+(flow?2:0))+comment+'\n').join('');
}

function rewriteFields(body,doc,changes){
  const original=syntax(body),flow=original.type==='flow-collection',indent=original.indent;
  const fields=new Map(doc.contents.items.map(pair=>[pair.key.range[0],pair.key.value]));
  const edits=[],added=new Map(changes);
  const pairs=original.items.filter(pair=>pair.key);
  let hasRemainingPair=false;

  for(const pair of pairs){
    const key=fields.get(pair.key.offset);
    if(!changes.has(key)){
      if(flow && !hasRemainingPair){
        const comma=pair.start.find(token=>token.type==='comma');
        if(comma)edits.push({start:comma.offset,end:comma.offset+1,text:''});
      }
      hasRemainingPair=true;
      continue;
    }

    const value=changes.get(key);
    added.delete(key);
    const start=flow?pairStart(pair):lineStart(body,pairStart(pair));
    const generated=value===undefined?'':fieldText(key,doc.get(key,true),value,flow,indent);
    const retainedComments=preservedComments(pair,generated,flow,indent);
    edits.push({start,end:pairEnd(pair),text:generated+retainedComments});

    if(flow && (value===undefined || !hasRemainingPair)){
      const comma=pair.start.find(token=>token.type==='comma');
      if(comma)edits.push({start:comma.offset,end:comma.offset+1,text:''});
    }
    if(value!==undefined)hasRemainingPair=true;
  }

  const inserted=[...added].filter(([,value])=>value!==undefined).map(([key,value])=>fieldText(key,undefined,value,flow,indent));
  if(inserted.length){
    const trailingComma=flow && original.items.find(pair=>!pair.key)?.start.find(token=>token.type==='comma');
    const at=flow?(trailingComma??original.end[0]).offset:pairEnd(pairs.at(-1));
    const text=flow?', '+inserted.join(', '):(body[at-1]==='\n'?'':'\n')+inserted.join('');
    edits.push({start:at,end:at,text});
  }
  return edits;
}

function patchFence(text,block,edits){
  const rawLines=splitLinesWithPositions(block.raw),yamlLines=splitLinesWithPositions(block.body);
  const lines=rawLines.slice(1,-1);
  const newline=rawLines[0].raw.endsWith('\r\n')?'\r\n':'\n';
  const close=rawLines.at(-1).start;

  if(lines.length!==yamlLines.length || lines.some((line,index)=>!line.text.endsWith(yamlLines[index].text)))
    throw new Error('The selected fence uses unsupported Markdown indentation. Your draft is retained.');
  const rawOffset=(offset,completeLines)=>{
    if(offset===block.body.length)return close;
    const index=yamlLines.findIndex(line=>offset<line.end);
    const logical=yamlLines[index],raw=lines[index];
    return completeLines && offset===logical.start?raw.start:raw.start+raw.text.length-logical.text.length+offset-logical.start;
  };
  const rawEdits=edits.map(({start,end,text:body})=>{
    const boundary=offset=>offset===0 || block.body[offset-1]==='\n';
    const completeLines=boundary(start) && boundary(end) && (!body || body.endsWith('\n'));
    const prefix=completeLines?block.continuationPrefix:'';
    // A flow edit can split a line whose remaining characters had already
    // shared the original Markdown prefix.
    const resume=!completeLines && end<block.body.length && body.endsWith('\n')?block.continuationPrefix:'';
    const replacement=(prefixMarkdownLines(body,prefix,block.continuationPrefix)+resume).replaceAll('\n',newline);
    return {start:rawOffset(start,completeLines),end:rawOffset(end,completeLines),text:replacement};
  });
  const replacement=applyReplacements(block.raw,rawEdits);
  return {text:text.slice(0,block.start)+replacement+text.slice(block.end),from:block.start,to:block.end,replacement};
}

export function patchMapPresentation(text,guard,changes,manifest){
  const block=resolvePresentationBlock(text,guard);
  const doc=mapDocument(block.body),original=block.data;
  const fields=new Map(Object.entries(changes));
  if([...fields.keys()].some(key=>!presentationFields.has(key)))throw new Error('Unexpected map presentation field.');
  const updated={...original};
  for(const [key,value] of fields){
    if(value===undefined)delete updated[key];
    else updated[key]=value;
  }
  baselineViewConfig(updated,manifest,manifest.image);
  const result=patchFence(text,block,rewriteFields(block.body,doc,fields));
  const nextGuard=capturePresentationBlock(result.text,{id:guard.id});
  const written=mapDocument(nextGuard.body).toJS({maxAliasCount:0});
  // Re-parse the result before allowing either an Obsidian editor or Vault
  // transaction to publish it.
  if(!isDeepStrictEqual(written,updated))throw new Error('Could not preserve the original map YAML. Your draft is retained.');
  return {...result,block:written,guard:nextGuard};
}
