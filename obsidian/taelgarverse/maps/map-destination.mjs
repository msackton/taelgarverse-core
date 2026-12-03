import path from 'node:path';
import MarkdownIt from 'markdown-it';
import {mapBlockId,mapFences,findMapManifest} from '../../../src/map-block.mjs';
import {mapNoteHeader} from '../../../src/map-locator-record.mjs';
import {filterComments} from '../../../src/comments.mjs';
import {mapEditors,readMapNote,writeMapNote} from './persistence.mjs';

const markdown=new MarkdownIt({html:true});
const markdownPath=value=>typeof value==='string' && /\.md$/i.test(value);
const editorialTail=/^(?:Metadata|povNotes)(?::[^%\r\n]+)?$|^Lint$/i;

export function mapFilePath(value,suffix){
  const matches=typeof value==='string' && (suffix==='.map.json'?value.endsWith(suffix):value.toLowerCase().endsWith(suffix));
  if(!matches || value.length>1024 || /[:*?"<>|#\\\x00-\x1f\x7f]/.test(value) ||
    !value.split('/').every(part=>part && part===part.trim() && !part.startsWith('.') && !part.endsWith('.')) ||
    suffix==='.map.json' && /\[\[|\]\]/.test(value))
    throw new Error('Use a vault-relative '+suffix+' path without hidden folders, dot segments, or special filename characters.');
  return value;
}

export async function ensureParent(vault,filePath){
  const parts=filePath.split('/').slice(0,-1);
  for(let count=1;count<=parts.length;count++){
    const folder=parts.slice(0,count).join('/');let item=vault.getAbstractFileByPath(folder);
    if(!item){
      try{await vault.createFolder(folder);}catch(error){if(!vault.getAbstractFileByPath(folder))throw error;}
      item=vault.getAbstractFileByPath(folder);
    }
    if(!Array.isArray(item?.children))throw new Error('A file occupies the folder path: '+folder);
  }
}

export function requireNew(vault,filePath){
  if(vault.getAbstractFileByPath(filePath))throw new Error('Already exists: '+filePath+'. Choose a different output path.');
}

export function activeMapNote(app){
  const view=app.workspace.activeLeaf?.view;
  if(view?.getViewType?.()!=='markdown')return null;
  const {file,editor}=view;
  if(!markdownPath(file?.path) || Array.isArray(file.children) || app.vault.getAbstractFileByPath(file.path)!==file)return null;
  return {file,editor};
}

function existingNote(app,notePath,file){
  if(!markdownPath(notePath) || Array.isArray(file?.children) || file?.path!==notePath || app.vault.getAbstractFileByPath(notePath)!==file)
    throw new Error('The destination note is missing, moved or replaced: '+notePath+'. Choose it again.');
}

function cursorOffset(editor,text){
  const selections=editor?.listSelections?.();
  if(!editor?.getCursor || !editor?.posToOffset || editor.getValue()!==text || editor.somethingSelected?.() ||
    selections && (selections.length!==1 || selections[0].anchor.line!==selections[0].head.line || selections[0].anchor.ch!==selections[0].head.ch))
    return null;
  return editor.posToOffset(editor.getCursor());
}

function trailingEditorialStart(body,spans){
  let limit=body.length,offset=limit;
  for(const span of [...spans].sort((a,b)=>b.end-a.end)){
    if(span.end>limit)continue;
    if(body.slice(span.end,limit).trim() || span.marker && !editorialTail.test(span.marker))break;
    limit=span.start;
    if(span.marker)offset=span.start;
  }
  return offset;
}

function insertionOffset(text,cursor,notePath){
  const header=mapNoteHeader(text)?.[0]??'';
  if(!header && /^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(text))throw new Error('Close the frontmatter before adding a map to '+notePath+'.');
  const body=text.slice(header.length),spans=[];
  if(body.includes('%%'))filterComments(body,{date:'9999-12-31',source:notePath,spans});
  const tail=trailingEditorialStart(body,spans);
  if(Number.isInteger(cursor) && cursor>=header.length && cursor<=text.length){
    const offset=cursor-header.length,start=body.slice(0,offset).lastIndexOf('\n')+1;
    const next=body.indexOf('\n',offset),end=next<0?body.length:next;
    if(start<tail && !body.slice(start,end).trim() && !spans.some(span=>span.start<=start && start<span.end)){
      const line=body.slice(0,start).split('\n').length-1;
      if(!markdown.parse(body,{}).some(token=>token.map && token.map[0]<=line && line<token.map[1]))
        return header.length+start;
    }
  }
  return header.length+tail;
}

export async function captureExistingMapDestination(app,file,editor){
  const notePath=file?.path;
  existingNote(app,notePath,file);
  const editors=mapEditors(app,notePath);
  const current=editors.includes(editor)?editor:undefined;
  const buffer=current?.getValue();
  const cursor=cursorOffset(current,buffer);
  const text=await readMapNote(app,notePath);
  existingNote(app,notePath,file);
  return {kind:'existing',notePath,file,text,offset:insertionOffset(text,buffer===text?cursor:null,notePath)};
}

export async function verifyMapDestination(app,destination){
  const {kind,notePath,file,text}=destination;
  if(kind==='existing'){
    existingNote(app,notePath,file);
    if(await readMapNote(app,notePath)!==text)throw new Error('The destination note changed. Review it and try again: '+notePath+'.');
    existingNote(app,notePath,file);
  }else{
    mapFilePath(notePath,'.md');
    requireNew(app.vault,notePath);
  }
}

function mapBlockForNote(vault,manifestFile,notePath,newId){
  const manifestPath=manifestFile.path;
  const parent=path.posix.dirname(notePath);
  const shadow=vault.getAbstractFileByPath(path.posix.join(parent,manifestPath));
  const sourcePath=shadow && shadow!==manifestFile?path.posix.relative(parent,manifestPath):manifestPath;
  const block={version:2,id:newId(),source:sourcePath};
  const source='version: 2\nid: '+JSON.stringify(block.id)+'\nsource: '+JSON.stringify(sourcePath)+'\n';
  return {block,source};
}

function insertMapBlock(text,offset,source,id){
  const newline=text.includes('\r\n')?'\r\n':'\n';
  const before=text.slice(0,offset),after=text.slice(offset);
  let prefix='';
  if(before && !before.endsWith(newline+newline))prefix=before.endsWith(newline)?newline:newline+newline;
  const suffix=after && !after.startsWith(newline)?newline:'';
  const replacement=prefix+('```taelgar-map\n'+source+'```\n').replaceAll('\n',newline)+suffix;
  const next=before+replacement+after;
  const header=mapNoteHeader(next)?.[0].length??0;
  const matches=mapFences(next.slice(header)).filter(fence=>fence.data?.id===id);
  if(matches.length!==1 || matches[0].openingPrefix || matches[0].start+header!==offset+prefix.length)
    throw new Error('Could not add a standalone map block. Check for unclosed Markdown fences or duplicate block IDs.');
  return {text:next,from:offset,to:offset,replacement};
}

export async function writeMapDestination(app,destination,manifestPath,{isOpen=()=>true,newId=mapBlockId,manifestFile}={}){
  const {vault}=app,{kind,notePath,file}=destination;
  const manifest=vault.getAbstractFileByPath(mapFilePath(manifestPath,'.map.json'));
  if(!manifest || Array.isArray(manifest.children) || manifestFile && manifest!==manifestFile)
    throw new Error('The selected map manifest is missing or was replaced: '+manifestPath+'.');
  const {block,source}=mapBlockForNote(vault,manifest,notePath,newId);
  const ensureWritable=()=>{
    if(!isOpen())throw new Error('Map creation cancelled before writing the note.');
    if(manifest.path!==manifestPath || vault.getAbstractFileByPath(manifestPath)!==manifest ||
      findMapManifest(block,notePath,id=>vault.getAbstractFileByPath(id),()=>null)!==manifest)
      throw new Error('The selected map manifest no longer resolves from the destination note: '+manifestPath+'.');
  };
  ensureWritable();
  if(kind==='existing'){
    await writeMapNote(app,notePath,text=>{
      ensureWritable();
      existingNote(app,notePath,file);
      if(text!==destination.text)throw new Error('The destination note changed. Review it and try again: '+notePath+'.');
      return insertMapBlock(text,destination.offset,source,block.id);
    });
    return {note:file,notePath,block,source,created:[]};
  }
  mapFilePath(notePath,'.md');
  await ensureParent(vault,notePath);
  ensureWritable();
  requireNew(vault,notePath);
  const {text}=insertMapBlock('',0,source,block.id);
  const note=await vault.create(notePath,text);
  return {note,notePath,block,source,created:[notePath]};
}
