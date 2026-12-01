import {Component,ItemView,Setting} from 'obsidian';
import {calendarContext} from '../../../src/campaign-calendar-context.mjs';
import {eventTimeOverlaps} from '../../../src/event-time.mjs';
import {calendarPlacement,createCalendarEvents} from '../../../src/calendar-events.mjs';
import {createCampaignCalendar} from '../../../src/campaign-calendar.mjs';
import {calendarDefinitionsPath,readVaultCalendar} from '../../../src/calendar-engine.mjs';
import {createCalendarLabels} from '../../../src/calendar-labels.mjs';
import {readCampaignRegistry, registryPath} from '../services/campaign-registry.mjs';
import {mountCampaignCalendar} from '../../../src/browser/campaign-calendar.mjs';
import {readFolderExclusions} from '../../../src/folder-exclusions.mjs';
import {createLunarCalendar} from '../../../src/lunar.mjs';

export const CALENDAR_VIEW='taelgar-campaign-calendar';

export class CalendarView extends ItemView {
  constructor(leaf,feature){super(leaf);this.feature=feature;}
  getViewType(){return CALENDAR_VIEW;}
  getDisplayText(){return 'Campaign calendar';}
  getIcon(){return 'calendar-days';}
  async onOpen(){
    if(!this.feature.enabled){this.leaf.detach();return;}
    this.feature.views.add(this);await this.feature.ready;
    if(!this.feature.views.has(this))return;
    this.calendar=mountCampaignCalendar(this.contentEl,{
      initialDate:this.feature.state?.context?.date??this.feature.state?.contexts?.resolve('modern').date,
      loadCalendar:layers=>this.feature.data(layers),
      saveCalendar:(campaign,calendar)=>this.feature.setCampaignCalendar(campaign,calendar,this),
      openEvent:(path,newTab)=>this.feature.app.workspace.openLinkText(path,path,newTab),
    });
    await this.calendar.ready;
  }
  onClose(){this.feature.views.delete(this);this.calendar?.dispose();this.calendar=null;}
}

export class CalendarFeature extends Component {
  constructor(plugin){super();this.plugin=plugin;this.app=plugin.app;this.views=new Set();this.sequence=0;this.disposed=false;}
  onload(){
    this.plugin.registerView(CALENDAR_VIEW,leaf=>new CalendarView(leaf,this));
    this.plugin.addCommand({id:'open-campaign-calendar',name:'Open campaign calendar',checkCallback:checking=>{
      if(!this.enabled)return false;
      if(!checking)void this.open();
      return true;
    }});
    const getCalendar=()=>{
      if(!this.enabled)throw new Error('Calendar disabled');
      if(!this.state?.backend)throw new Error(this.state?.error??'Campaign calendar is loading');
      return this.state;
    };
    this.api={
      getCurrentDate:()=>{
        if(!this.enabled)throw new Error('Calendar disabled');
        if(!this.state?.context)throw new Error(this.state?.error??'Campaign calendar is loading');
        return this.state.context.date;
      },
      getContext:()=>this.state?.context?{...this.state.context,campaigns:[...this.state.context.campaigns]}:null,
      getCampaignDates:()=>this.state?.contexts?.list().filter(context=>context.kind==='campaign')??[],
      resolveDate:value=>getCalendar().backend.resolveDate(value),
      convertDate:(value,target)=>getCalendar().backend.convertDate(value,target),
      nightVisibility:date=>{
        const {civil,lunar}=getCalendar();
        const {start,precision}=civil.parseDate(date);
        if(precision!=='day')throw new Error('Use a complete DR date for the night');
        return {date:civil.dateString(start),...lunar.nightVisibility(start)};
      },
    };
    this.activate(this.plugin.settings.calendarEnabled===true);
    this.app.workspace.onLayoutReady?.(()=>{if(this.enabled && !this.disposed)this.ready=this.refresh();});
  }
  async setEnabled(enabled){
    this.plugin.settings.calendarEnabled=enabled===true;await this.plugin.saveData(this.plugin.settings);
    this.activate(this.plugin.settings.calendarEnabled);await this.ready;
  }
  activate(enabled){
    if(this.enabled===enabled || this.disposed && enabled)return;
    this.enabled=enabled;this.sequence++;clearTimeout(this.timer);
    if(enabled){
      this.events=this.addChild(new Component());
      this.ribbon=this.plugin.addRibbonIcon('calendar-days','Open campaign calendar',()=>{void this.open();});
      const invalidate=()=>{if(!this.enabled)return;clearTimeout(this.timer);this.timer=setTimeout(()=>{this.ready=this.refresh();},180);};
      for(const [target,names] of [[this.app.metadataCache,['changed','resolved']],[this.app.vault,['rename','delete']]])if(target?.on)for(const name of names)this.events.registerEvent(target.on(name,invalidate));
      if(this.app.vault.on){
        const sourceChanged=file=>{if(file.path===registryPath || file.path===calendarDefinitionsPath)invalidate();};
        for(const event of ['create','modify'])this.events.registerEvent(this.app.vault.on(event,sourceChanged));
      }
      this.ready=this.refresh();
    }else{
      const hadContext=!!this.state;
      if(this.events){this.removeChild(this.events);this.events=null;}
      this.ribbon?.remove();this.ribbon=null;
      for(const view of this.views){view.calendar?.dispose();view.calendar=null;}this.views.clear();
      this.app.workspace.detachLeavesOfType?.(CALENDAR_VIEW);
      if(globalThis.TaelgarverseCalendar===this.api){if(this.previousAPI===undefined)delete globalThis.TaelgarverseCalendar;else globalThis.TaelgarverseCalendar=this.previousAPI;}
      this.previousAPI=undefined;this.state=null;this.ready=Promise.resolve();
      if(hadContext)this.notifyDate();
    }
  }
  async refresh(){
    if(!this.enabled || this.disposed)return;
    const sequence=++this.sequence;
    const {vault}=this.app;
    if(!vault.getMarkdownFiles || !vault.adapter?.read)return;
    let state;
    try{
      const [registry,{backend,data}]=await Promise.all([
        readCampaignRegistry(this.app),readVaultCalendar(path=>vault.adapter.read(path)),
      ]);
      // Campaign contexts still use DR fields in session frontmatter.
      const civil=createCampaignCalendar(backend,data,'DR');
      const lunar=createLunarCalendar(backend,data,civil);
      const excluded=readFolderExclusions(vault.adapter.getBasePath?.());
      const notes=vault.getMarkdownFiles().filter(file=>!excluded.some(folder=>!folder || file.path.startsWith(folder+'/')))
        .map(file=>({path:file.path,metadata:this.app.metadataCache.getFileCache(file)?.frontmatter??{}}));
      const context=calendarContext(notes,registry,this.plugin.settings.calendarCampaign??'modern',this.plugin.settings.calendarCustomDate,civil);
      state={...context,backend,civil,lunar,definitions:data,dateLabels:createCalendarLabels(backend,data),definitionSignature:JSON.stringify(data)};
    }catch(error){state={error:error.message};}
    if(this.disposed || !this.enabled || sequence!==this.sequence)return;
    const previous=this.state;this.state=state;
    if(state.contexts && globalThis.TaelgarverseCalendar!==this.api){this.previousAPI=globalThis.TaelgarverseCalendar;globalThis.TaelgarverseCalendar=this.api;}
    if(JSON.stringify(previous?.context)!==JSON.stringify(state.context))this.notifyDate();
    else if(previous?.definitionSignature!==state.definitionSignature)this.app.workspace.trigger?.('dataview:refresh-views');
    // A view awaits this.ready, so context readiness must not await the view.
    for(const view of this.views)void view.calendar?.refresh();
  }
  notifyDate(){
    this.app.workspace.trigger?.('taelgarverse:context-changed',this.api.getContext());
    this.app.workspace.trigger?.('dataview:refresh-views');
  }
  async selectCampaign(id){
    if(!this.state?.contexts?.byId.has(id))throw new Error('Unknown campaign setting');
    if(id==='custom' && !this.plugin.settings.calendarCustomDate)this.plugin.settings.calendarCustomDate=
      this.state.context?.date??this.state.contexts.resolve('modern').date;
    this.plugin.settings.calendarCampaign=id;await this.plugin.saveData(this.plugin.settings);
    this.ready=this.refresh();await this.ready;
  }
  async setCustomDate(value){
    await this.ready;
    if(!this.state?.civil)throw new Error(this.state?.error??'Campaign calendar is unavailable');
    const date=this.state.civil.validateFullDate(String(value).trim());
    this.plugin.settings.calendarCustomDate=date;await this.plugin.saveData(this.plugin.settings);
    this.ready=this.refresh();await this.ready;
  }
  async data(layers=new Set()){
    await this.ready;
    if(this.disposed)throw new Error('Calendar unloaded');
    if(!this.enabled)throw new Error('Calendar disabled');
    if(!this.state?.contexts)throw new Error(this.state?.error??'No campaign registry in this vault');
    const campaigns=this.api.getCampaignDates().map(context=>{
      const campaign=this.state.registry.campaigns[context.id];
      return {...context,mainCampaign:campaign?.campaignType==='full' && campaign.mainContinuity===true};
    });
    const {error,civil,lunar,dateLabels,notes,backend,definitions,registry}=this.state;
    const context=this.api.getContext();
    const campaignId=context?.id??this.plugin.settings.calendarCampaign??'modern';
    const displayCalendar=this.plugin.settings.campaignDisplayCalendars?.[campaignId]??'';
    const events=this.state.events??=createCalendarEvents(notes,{backend,definitions,civil,lunar,registry});
    let layerEvents;
    if(layers.size){
      // Reading note bodies is only necessary for the optional authored layers.
      const index=await this.plugin.events.getIndex();
      const pages=new Map(notes.map(note=>[note.path,note.metadata]));
      const rows=index.rows.filter(row=>pages.has(row.path) && layers.has(row.field??row.kind));
      const verbs={born:'was born',died:'died',created:'was created',destroyed:'was destroyed'};
      layerEvents=(from,to)=>{
        const window=[{startHour:civil.firstHour+from*24,endHourExclusive:civil.firstHour+to*24}];
        return rows.filter(row=>eventTimeOverlaps(row.time,window)).map(row=>{
          const subject=pages.get(row.path).name || row.path.split('/').at(-1).replace(/\.md$/,'');
          const title=row.kind==='inline' ? row.text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,(_m,target,alias)=>alias??target)
            : subject+' '+verbs[row.field];
          return calendarPlacement({...row,title},civil);
        });
      };
    }
    return {context,campaigns,error,civil,lunar,dateLabels,campaignId,displayCalendar,events,layerEvents,
      timeContext:{backend,definitions,labels:dateLabels}};
  }
  async setCampaignCalendar(campaign,calendar,sourceView){
    const settings=this.plugin.settings;
    settings.campaignDisplayCalendars={...settings.campaignDisplayCalendars,[campaign]:calendar};
    const save=(this.displayCalendarSave??Promise.resolve()).catch(()=>{}).then(()=>this.plugin.saveData(settings));
    this.displayCalendarSave=save;
    await save;
    if(!this.enabled || this.disposed)return;
    for(const view of this.views)if(view!==sourceView)void view.calendar?.refresh();
  }
  async open(){
    if(!this.enabled || this.disposed)return;
    let leaf=this.app.workspace.getLeavesOfType(CALENDAR_VIEW)[0];
    if(!leaf){leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:CALENDAR_VIEW,active:true});}
    await this.app.workspace.revealLeaf(leaf);
  }
  renderSettings(container,redisplay){
    new Setting(container).setName('Campaign calendar').setHeading();
    new Setting(container).setName('Enable campaign calendar')
      .setDesc('Show campaign dates and the visible Moon, and use the selected date for CustomJS queries, headers, and indexes. Applies immediately.')
      .addToggle(toggle=>toggle.setValue(this.enabled).onChange(async value=>{await this.setEnabled(value);redisplay();}));
    if(!this.enabled)return;
    const active=new Setting(container).setName('Active campaign')
      .setDesc('Uses this campaign’s latest session date for CustomJS queries, headers, and indexes. Choose Custom to set a date here. Browsing the calendar leaves dates unchanged.');
    if(!this.state?.contexts){active.setDesc(this.state?.error??'Loading the campaign calendar…');return;}
    active.addDropdown(dropdown=>{
      for(const context of this.state.contexts.list())dropdown.addOption(context.id,context.id==='modern'?'Latest campaign date':context.label+(context.available?'':' (date unavailable)'));
      dropdown.setValue(this.plugin.settings.calendarCampaign??'modern').onChange(async value=>{await this.selectCampaign(value);redisplay();});
    });
    if(this.plugin.settings.calendarCampaign==='custom'){
      const hint='Use a DR date in YYYY-MM-DD or year/day-of-year format.';
      const custom=new Setting(container).setName('Custom date').setDesc(hint);let input;
      custom.addText(text=>{input=text;text.setPlaceholder('YYYY-MM-DD or year/day-of-year')
        .setValue(this.plugin.settings.calendarCustomDate??this.state.context?.date??'')
        .onChange(()=>custom.setDesc(hint));});
      custom.addButton(button=>button.setButtonText('Set date').onClick(async()=>{
        try{await this.setCustomDate(input.getValue());redisplay();}
        catch(error){custom.setDesc('Cannot set date: '+error.message);}
      }));
    }
    if(this.state.error)new Setting(container).setName('Campaign date unavailable').setDesc(this.state.error);
    if(globalThis.customJS?.state?.overrideDate)new Setting(container).setName('Temporary CustomJS date override')
      .setDesc('A test/export override is active: '+(globalThis.customJS.state.overrideDate.display??globalThis.customJS.state.overrideDate)+'. It takes precedence over the campaign date in queries.')
      .addButton(button=>button.setButtonText('Clear test override').onClick(()=>{delete globalThis.customJS.state.overrideDate;this.notifyDate();redisplay();}));
  }
  onunload(){
    this.disposed=true;this.activate(false);
  }
}
