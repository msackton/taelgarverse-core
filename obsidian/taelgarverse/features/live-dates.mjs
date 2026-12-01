import {Component,editorLivePreviewField} from 'obsidian';
import {Prec,StateEffect} from '@codemirror/state';
import {Decoration,ViewPlugin,WidgetType} from '@codemirror/view';
import {syntaxTree,tokenClassNodeProp} from '@codemirror/language';
import {formatInlineDate,inlineFieldCandidates,scanInlineDates} from '../../../src/inline-dates.mjs';

const calendarReady=StateEffect.define();
const protectedSyntax=/(?:frontmatter|codeblock|inline-code|comment)/i;
const overlaps=(ranges,from,to)=>ranges.some(range=>range.from<=to && range.to>=from);

class DateWidget extends WidgetType {
  constructor(text,error='',code=false){super();this.text=text;this.error=error;this.code=code;}
  eq(other){return this.text===other.text && this.error===other.error && this.code===other.code;}
  toDOM(view){
    const span=view.dom.ownerDocument.createElement('span');
    span.className=this.code?'cm-inline-code taelgar-inline-date-literal':'taelgar-inline-date-live';
    if(this.error)span.classList.add('taelgar-inline-date-invalid');
    span.textContent=this.text;
    if(this.error)span.title=this.error;
    return span;
  }
  ignoreEvent(){return false;}
}

function lineDates(line,tree,context) {
  if(!line.text.includes('::'))return [];
  const fields=[];
  function scan(from,to,code=false){
    if(from>=to)return;
    const text=line.text.slice(from-line.from,to-line.from);
    for(const token of scanInlineDates(text,context)){
      const raw=text.slice(token.start,token.end);
      let label=raw,error=code?'':token.error;
      if(!code && !error)try{label=formatInlineDate(token,context);}catch(issue){error=issue.message;}
      fields.push({from:from+token.start,to:from+token.end,raw,widget:new DateWidget(label,error,code)});
    }
  }
  let cursor=line.from;
  tree.iterate({from:line.from,to:line.to,enter(node){
    const syntax=node.name+' '+(node.type.prop(tokenClassNodeProp)??'');
    if(!protectedSyntax.test(syntax))return;
    scan(cursor,Math.min(line.to,node.from));
    // Dataview recognizes parentheses inside inline code. Shield just date
    // fields there so examples retain their authored spelling and code style.
    if(/inline-code/.test(syntax))scan(Math.max(cursor,node.from),Math.min(line.to,node.to),true);
    cursor=Math.max(cursor,node.to);
    return false;
  }});
  scan(cursor,line.to);
  return fields;
}

function visibleDates(view,tree,context){
  const fields=[];
  let lastLine=0;
  for(const {from,to} of view.visibleRanges){
    const first=view.state.doc.lineAt(from).number,last=view.state.doc.lineAt(to).number;
    for(let number=Math.max(first,lastLine+1);number<=last;number++){
      const line=view.state.doc.line(number);
      if(line.to<=tree.length)fields.push(...lineDates(line,tree,context));
    }
    lastLine=last;
  }
  return fields;
}

function decorationsFor(fields,selection) {
  const decorations=[];
  const add=(from,to,widget)=>decorations.push(Decoration.replace({widget}).range(from,to));
  for(const {from,to,raw,widget} of fields){
    if(!overlaps(selection.ranges,from,to)){
      add(from,to,widget);
      continue;
    }
    // Dataview exposes only the field under the caret. When editing a modifier
    // or the other half of a malformed range, preserve neighboring fields as
    // literal text until the caret moves into them.
    for(const candidate of inlineFieldCandidates(raw)){
      const at=candidate.start+(raw.startsWith('((',candidate.start)?1:0);
      if(!['(','['].includes(raw[at]))continue;
      const close=raw.indexOf(raw[at]==='('?')':']',at+1);
      if(close<0 || close>=candidate.end)continue;
      if(!overlaps(selection.ranges,from+at,from+close+1))
        add(from+at,from+close+1,new DateWidget(raw.slice(at,close+1),widget.error,widget.code));
    }
  }
  return Decoration.set(decorations,true);
}

export class LiveDatesFeature extends Component {
  constructor(plugin){super();this.plugin=plugin;}
  onload(){
    const service=this.plugin.events;
    this.plugin.registerEditorExtension(Prec.highest(ViewPlugin.fromClass(class {
      constructor(view){
        this.view=view;
        this.fields=[];
        this.decorations=Decoration.none;
        this.unsubscribe=service.subscribe(()=>this.readCalendar());
        this.readCalendar();
      }
      readCalendar(){
        if(!this.view.state.field(editorLivePreviewField,false))return;
        const pending=service.getCalendar();
        if(this.pending===pending)return;
        this.pending=pending;
        pending.then(context=>{
          if(this.pending===pending)this.view.dispatch({effects:calendarReady.of(context)});
        },error=>{
          if(this.pending!==pending)return;
          console.warn('Taelgar inline dates: '+error.message);
          this.view.dispatch({effects:calendarReady.of(null)});
        });
      }
      update(update){
        let changed=false;
        for(const tr of update.transactions)for(const effect of tr.effects)if(effect.is(calendarReady)){
          this.context=effect.value;changed=true;
        }
        if(!update.state.field(editorLivePreviewField,false)){this.fields=[];this.decorations=Decoration.none;return;}
        const activated=!update.startState.field(editorLivePreviewField,false);
        if(activated)this.readCalendar();
        if(!this.context){this.fields=[];this.decorations=Decoration.none;return;}
        const tree=syntaxTree(update.state);
        if(changed || activated || update.docChanged || update.viewportChanged || this.tree!==tree){
          this.tree=tree;
          this.fields=visibleDates(update.view,tree,this.context);
          changed=true;
        }
        if(changed || update.selectionSet)this.decorations=decorationsFor(this.fields,update.state.selection);
      }
      destroy(){this.pending=null;this.unsubscribe();}
    },{decorations:instance=>instance.decorations})));
  }
}
