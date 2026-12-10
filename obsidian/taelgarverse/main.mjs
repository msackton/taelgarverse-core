import {Plugin,PluginSettingTab,Setting} from 'obsidian';
import {ObsidianSnapshotService} from './services/snapshots.mjs';
import {ObsidianEventService} from './services/events.mjs';
import {ObsidianDateService} from './services/dates.mjs';
import {installNoteQueryAPI} from './services/note-queries.mjs';
import {DEFAULT_WORLD_MAP} from './maps/manifest.mjs';
import {MapsFeature} from './features/maps.mjs';
import {ImagesFeature} from './features/images.mjs';
import {HeadersFeature} from './features/headers.mjs';
import {EventsFeature} from './features/events.mjs';
import {LiveDatesFeature} from './features/live-dates.mjs';
import {InteractionsFeature} from './features/interactions.mjs';
import {NameExplorerFeature} from './features/name-explorer.mjs';
import {RelationshipsFeature} from './features/relationships.mjs';
import {CalendarFeature} from './features/calendar.mjs';
import {SessionReviewFeature} from './features/session-review.mjs';
import {CampaignBlocksFeature} from './features/campaign-blocks.mjs';

class TaelgarverseSettings extends PluginSettingTab {
  constructor(plugin){super(plugin.app,plugin);this.plugin=plugin;}
  display(){
    this.containerEl.empty();
    this.plugin.relationships?.renderSettings(this.containerEl);
    this.plugin.calendar?.renderSettings(this.containerEl,()=>this.display());
    for(const [key,name,description,placeholder] of [
      ['worldMapManifest','Current world map','Vault path to the .map.json manifest offered first when adding a map to a note. Place POI or label also uses this map by default.',DEFAULT_WORLD_MAP],
      ['photoshopSource','Default Photoshop source','Optional local PSD/PSB path or public Dropbox file link to save in plugin settings and offer when creating a map from Photoshop.','/path/to/world.psb'],
      ['photoshopPython','Map exporter: Python executable','Python 3.11 environment with psd-tools, Pillow, numpy and attrs installed. Use an executable name or absolute path, without shell arguments. Windows resolves a native .exe before launching.','python3'],
    ])new Setting(this.containerEl).setName(name).setDesc(description).addText(text=>text.setPlaceholder(placeholder).setValue(this.plugin.settings[key] || '').onChange(async value=>{
      this.plugin.settings[key]=value.trim();await this.plugin.saveData(this.plugin.settings);
    }));
    this.plugin.sessionReview?.renderSettings(this.containerEl);
    new Setting(this.containerEl).setName('Automatic campaign interactions')
      .setDesc('Show campaign interactions at the bottom of notes with knownTo campaigns in Reading View and Live Preview. Explicit taelgar-interactions blocks always work.')
      .addToggle(toggle=>toggle.setValue(this.plugin.settings.automaticInteractions).onChange(async value=>{
        this.plugin.settings.automaticInteractions=value;
        this.plugin.interactions.setAutomatic(value);
        await this.plugin.saveData(this.plugin.settings);
      }));
    new Setting(this.containerEl).setName('Image viewer')
      .setDesc('Style image placement, sizes, and captions, and add enlargement and pan/zoom in Reading View and Live Preview. Applies immediately; leaves notes unchanged.')
      .addToggle(toggle=>toggle.setValue(this.plugin.settings.imageViewer).onChange(async value=>{
        this.plugin.settings.imageViewer=value;
        this.plugin.images.setEnabled(value);
        await this.plugin.saveData(this.plugin.settings);
      }));
  }
}

export default class Taelgarverse extends Plugin {
  async onload(){
    this.settings={imageViewer:false,automaticInteractions:true,calendarEnabled:false,relationshipsEnabled:false,calendarCampaign:'modern',...await this.loadData()};
    delete this.settings.legacyLeafletBlocks;
    delete this.settings.photoshopDropboxCredentials; // Removed account-path integration.
    delete this.settings.photoshopExporter; // Map creation always uses the bundled exporter.
    this.addSettingTab(new TaelgarverseSettings(this));
    // Features own their state and cleanup through Obsidian's Component lifecycle.
    this.snapshots=this.addChild(new ObsidianSnapshotService(this.app));
    this.events=this.addChild(new ObsidianEventService(this.app));
    this.dates=this.addChild(new ObsidianDateService(this.app));
    installNoteQueryAPI(this);
    this.addChild(new MapsFeature(this));
    this.images=this.addChild(new ImagesFeature(this));
    this.headers=this.addChild(new HeadersFeature(this));
    this.addChild(new EventsFeature(this));
    this.addChild(new LiveDatesFeature(this));
    this.interactions=this.addChild(new InteractionsFeature(this));
    this.calendar=this.addChild(new CalendarFeature(this));
    this.addChild(new NameExplorerFeature(this));
    this.relationships=this.addChild(new RelationshipsFeature(this));
    this.sessionReview=this.addChild(new SessionReviewFeature(this));
    this.campaignBlocks=this.addChild(new CampaignBlocksFeature(this));
  }
}
