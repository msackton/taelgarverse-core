import {MarkdownRenderChild} from 'obsidian';

const labels={
  'duplicate-start':'Repeated start field',
  'unknown-calendar':'Unsupported calendar',
  'invalid-inline-date':'Invalid inline date',
  'invalid-date':'Invalid date',
  'invalid-markup':'Invalid markup',
};

export class DateReviewChild extends MarkdownRenderChild {
  constructor(plugin,element) {
    super(element);
    element.classList.add('taelgar-date-review');
    this.plugin=plugin;
    this.filter='';
    this.version=0;
  }

  onload() {
    this.register(this.plugin.events.subscribe(()=>void this.render()));
    return this.render();
  }

  async render() {
    const version=++this.version, element=this.containerEl;
    try {
      const index=await this.plugin.events.getIndex();
      if(this.version!==version)return;
      const issues=[...index.diagnostics].sort((a,b)=>a.path.localeCompare(b.path) || (a.line??0)-(b.line??0));
      element.replaceChildren();
      const append=(parent,tag,text)=>{
        const node=element.ownerDocument.createElement(tag);
        if(text!==undefined)node.textContent=text;
        parent.append(node);
        return node;
      };
      if(!issues.length){append(element,'p','No date issues found.');return;}
      const codes=new Set(issues.map(issue=>issue.code));
      if(!codes.has(this.filter))this.filter='';
      const label=append(element,'label','Show ');
      const select=append(label,'select');
      for(const code of ['',...Array.from(codes).sort()]){
        const item=append(select,'option',code?labels[code]??code:'All date issues');
        item.value=code;item.selected=code===this.filter;
      }
      select.addEventListener('change',()=>{this.filter=select.value;void this.render();});
      const filtered=issues.filter(issue=>!this.filter||issue.code===this.filter);
      const table=append(element,'table');
      append(table,'caption',filtered.length===1?'1 date issue':filtered.length+' date issues');
      const header=append(append(table,'thead'),'tr');
      for(const title of ['Note and line','Issue','Source value'])
        append(header,'th',title).scope='col';
      const body=append(table,'tbody');
      for(const issue of filtered){
        const tr=append(body,'tr');
        const name=issue.path.split('/').at(-1).replace(/\.md$/,'');
        const link=append(append(tr,'td'),'a',issue.line?name+' · line '+issue.line:name);
        link.href=issue.path;link.className='internal-link';link.title=issue.path;
        link.addEventListener('click',event=>{
          event.preventDefault();
          const {vault,workspace}=this.plugin.app;
          const file=vault.getAbstractFileByPath(issue.path);
          if(file)void workspace.getLeaf(event.ctrlKey||event.metaKey?'tab':false)
            .openFile(file,issue.line?{state:{mode:'source'},eState:{line:issue.line-1}}:{});
        });
        append(tr,'td',issue.section?issue.section+' · '+issue.message:issue.message);
        append(tr,'td',issue.value??issue.field??'');
      }
    } catch(error) {
      if(this.version===version)element.textContent='Date review unavailable. '+error.message;
    }
  }

  onunload(){this.version++;this.containerEl.replaceChildren();}
}
