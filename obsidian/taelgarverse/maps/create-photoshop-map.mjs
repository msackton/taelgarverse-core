import {Modal,Notice} from 'obsidian';
import path from 'node:path';
import {PhotoshopJob} from './photoshop-runner.mjs';
import {createMapFiles,decodeMapPng,mapFilePath} from './create-map-files.mjs';
import {activeMapNote,requireNew,verifyMapDestination} from './map-destination.mjs';
import {availableMapPath,mapDestinationFields} from './map-destination-ui.mjs';

function preferredSource(value){
  const source=typeof value==='string'?value.trim():'';
  if(path.isAbsolute(source) && /\.ps[db]$/i.test(source))return {mode:'local',source};
  try{
    const url=new URL(source);
    if(!/[\x00-\x20]/.test(source) && url.protocol==='https:' && ['dropbox.com','www.dropbox.com'].includes(url.hostname) &&
      !url.port && !url.username && !url.password && /^\/(?:scl\/fi|s)\/[^/]+\/[^/]+$/.test(url.pathname) &&
      /\.ps[db]$/i.test(decodeURIComponent(url.pathname)))return {mode:'dropbox',source};
  }catch{/* An invalid preference leaves the source field blank. */}
  return {mode:'local',source:''};
}

export function openCreatePhotoshopMap(feature){
  const active=activeMapNote(feature.app);
  class PhotoshopModal extends Modal {
    constructor(){super(feature.app);this.closed=false;this.busy=false;this.job=null;this.layers=[];feature.creators.add(this);}
    onOpen(){
      const root=this.contentEl,doc=root.ownerDocument;root.classList.add('map-create-dialog','map-photoshop-dialog');
      const add=(tag,text)=>{const node=doc.createElement(tag);node.textContent=text;root.append(node);return node;};
      add('h2','Create map from Photoshop file');
      add('p','Uses the bundled exporter with your local Python environment. Choose a local PSD/PSB, or a public Dropbox link, then load its layers. Artwork must use the original Taelgar scale (0.6 miles per pixel).');
      const field=(name,type,value='')=>{const label=add('label',name),input=doc.createElement(type==='select'?'select':'input');if(type!=='select')input.type=type;if(type==='checkbox')label.classList.add('map-create-checkbox');input.value=value;input.setAttribute('aria-label',name);label.append(input);return input;};
      const button=(text,action)=>{const b=add('button',text);b.type='button';b.addEventListener('click',action);return b;};
      this.mode=field('Source','select');
      for(const [value,text] of [['local','Local Photoshop file'],['dropbox','Dropbox shared link']]){const option=doc.createElement('option');option.value=value;option.textContent=text;this.mode.append(option);}
      const preferred=preferredSource(feature.plugin.settings.photoshopSource);
      this.mode.value=preferred.mode;
      this.source=field('Photoshop file path','text',preferred.source);
      this.source.placeholder='/absolute/path/world.psb';
      this.dropboxHelp=add('p','Paste a public Dropbox shared-file link to a PSD/PSB. No token or Dropbox app setup is needed. The link must allow downloads without signing in or a password. Downloads are read only and cached locally.');
      const updateMode=()=>{
        const isDropbox=this.mode.value==='dropbox';
        this.dropboxHelp.hidden=!isDropbox;this.source.placeholder=isDropbox?'https://www.dropbox.com/scl/fi/…':'/absolute/path/world.psb';this.invalidate();
      };
      this.mode.addEventListener('change',updateMode);
      this.source.addEventListener('input',()=>{if(/^https?:/i.test(this.source.value.trim()))this.mode.value='dropbox';updateMode();});
      updateMode();
      this.load=button('Load Photoshop layers',()=>void this.inspect());
      this.canvas=add('p','No Photoshop source loaded.');
      const actions=add('div','');
      for(const [label,select] of [['Saved visibility',row=>row.visible],['Select all supported',()=>true],['Select none',()=>false]]){
        const b=doc.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',()=>{for(const row of this.layers)row.input.checked=row.supported && select(row);});actions.append(b);
      }
      this.excludePois=doc.createElement('button');this.excludePois.type='button';this.excludePois.textContent='Exclude Obsidian POIs';
      this.excludePois.hidden=true;actions.append(this.excludePois);
      this.excludePois.addEventListener('click',()=>{for(const row of this.layers)if(row.generatedPoi)row.input.checked=false;});
      this.layerList=add('div','');this.layerList.className='map-photoshop-layers';
      add('p','Select drawable layers individually. Unsupported compositing is explained below each disabled layer. The exporter keeps native canvas coordinates.');
      this.cropMode=field('Export area','select');
      for(const [value,text] of [['full','Full canvas'],['square','Square endpoints'],['rect','Pixel rectangle']]){
        const option=doc.createElement('option');option.value=value;option.textContent=text;this.cropMode.append(option);
      }
      this.topLeft=field('First square','text');this.bottomRight=field('Last square, inclusive (optional)','text');
      this.topLeft.placeholder='143.137, 15.14.26, or 15.14.26/13';this.bottomRight.placeholder='Blank for one square';
      this.rect=field('Pixel rectangle (x,y,width,height)','text');this.rect.placeholder='5000,7000,1200,900';
      const updateCrop=()=>{
        this.topLeft.parentElement.hidden=this.bottomRight.parentElement.hidden=this.cropMode.value!=='square';
        this.rect.parentElement.hidden=this.cropMode.value!=='rect';
      };
      this.cropMode.addEventListener('change',updateCrop);updateCrop();
      this.transparent=field('Transparent background','checkbox');
      this.image=field('New PNG path','text','assets/maps/New map.png');
      this.manifest=field('New manifest path','text','assets/maps/New map.map.json');
      this.destination=mapDestinationFields(this.app,root,active);
      this.status=add('pre','');this.status.className='map-photoshop-status';this.status.setAttribute('role','status');
      this.create=button('Export, create map and open editor',()=>void this.save());this.create.disabled=true;
      this.cancel=button('Cancel',()=>this.close());
    }
    invalidate(){
      if(this.busy)return;
      this.inventory=null;this.layers=[];this.layerList?.replaceChildren();
      if(this.excludePois)this.excludePois.hidden=true;
      if(this.create)this.create.disabled=true;
      if(this.canvas)this.canvas.textContent='Source changed. Load its layers before exporting.';
    }
    setBusy(value){
      this.busy=value;for(const input of this.contentEl.querySelectorAll('input,select,button'))if(input!==this.cancel)input.disabled=value;
      if(!value){this.create.disabled=!this.inventory;for(const row of this.layers)row.input.disabled=!row.supported;}
    }
    async inspect(){
      if(this.busy || this.closed)return;
      this.invalidate();this.setBusy(true);this.status.textContent='Loading Photoshop source…';
      try{
        await this.job?.dispose();this.job=null;
        const settings=feature.plugin.settings,isDropbox=this.mode.value==='dropbox';
        const job=await PhotoshopJob.create({python:settings.photoshopPython,
          onProgress:text=>{if(!this.closed)this.status.textContent=text;}});
        this.job=job;if(this.closed){await job.dispose();return;}
        const inventory=await job.inspect({source:this.source.value,dropbox:isDropbox});
        if(this.closed)return;
        this.inventory=inventory;this.canvas.textContent=`${inventory.width} × ${inventory.height} pixels · ${inventory.layers.length} drawable layers`;
        const doc=this.contentEl.ownerDocument;
        this.layers=inventory.layers.map(row=>{
          const generatedPoi=row.path.startsWith('/Taelgar POIs (Obsidian)/');
          const label=doc.createElement('label'),input=doc.createElement('input'),name=doc.createElement('span');input.type='checkbox';input.checked=row.supported && row.visible && !generatedPoi;input.disabled=!row.supported;name.textContent=row.path;label.append(input,name);
          if(!row.supported){const reason=doc.createElement('small');reason.textContent=row.reason || 'Unsupported compositing.';label.append(reason);}
          this.layerList.append(label);return {...row,input,generatedPoi};
        });
        this.excludePois.hidden=!this.layers.some(row=>row.generatedPoi);
        let sourceName=this.source.value.trim();
        if(isDropbox){try{sourceName=decodeURIComponent(new URL(sourceName).pathname);}catch{sourceName='New map';}}
        const stem=sourceName.split(/[\\/]/).pop().replace(/\.ps[db]$/i,'').replace(/[:*?"<>|#\x00-\x1f\x7f]/g,'-').replace(/^\.+|[. ]+$/g,'').trim() || 'New map';
        this.image.value=availableMapPath(this.app.vault,'assets/maps/'+stem,'.png');
        this.manifest.value=availableMapPath(this.app.vault,this.image.value.slice(0,-4),'.map.json');
        this.destination.setStem(stem);
        this.status.textContent='Layers loaded. Review selection and output paths, then export.';
      }catch(error){if(!this.closed)this.status.textContent=error.message;}
      finally{if(!this.closed)this.setBusy(false);}
    }
    async save(){
      if(this.busy || this.closed || !this.inventory)return;
      this.setBusy(true);this.status.textContent='Exporting selected layers…';
      try{
        const destination=await this.destination.capture();
        const imagePath=mapFilePath(this.image.value.trim(),'.png'),manifestPath=mapFilePath(this.manifest.value.trim(),'.map.json');
        await verifyMapDestination(this.app,destination);
        if(this.closed || !feature.active)return;
        requireNew(this.app.vault,imagePath);requireNew(this.app.vault,manifestPath);
        const crop={};
        if(this.cropMode.value==='square'){
          if(!this.topLeft.value.trim())throw new Error('Enter the first square for the crop.');
          crop.topLeft=this.topLeft.value;crop.bottomRight=this.bottomRight.value;
        }else if(this.cropMode.value==='rect'){
          if(!this.rect.value.trim())throw new Error('Enter the crop’s x, y, width and height in native pixels.');
          crop.rect=this.rect.value;
        }
        const exported=await this.job.export({layers:this.layers.filter(row=>row.input.checked).map(row=>row.path),...crop,transparent:this.transparent.checked});
        if(this.closed || !feature.active)return;
        this.status.textContent='Checking PNG and creating map files…';
        const result=await createMapFiles(this.app,{...exported,imagePath,manifestPath,destination},
          {validateImage:bytes=>decodeMapPng(bytes,this.contentEl.ownerDocument),isOpen:()=>!this.closed && feature.active});
        new Notice(destination.kind==='existing'?'Added map to '+result.notePath:'Created '+result.notePath);
        if(!this.closed && feature.active){this.close();await feature.editBlock(result.notePath,{source:result.source,id:result.block.id});}
      }catch(error){
        if(!this.closed)this.status.textContent=error.message;
        else if(error.retainedFiles?.length)new Notice(error.message,10000);
      }
      finally{if(!this.closed)this.setBusy(false);}
    }
    onClose(){
      this.closed=true;this.destination?.close();feature.creators.delete(this);
      void this.job?.dispose().catch(()=>new Notice('Could not remove the temporary Photoshop export folder. It can be removed from the system temp directory.'));
      this.layers=[];this.inventory=null;this.contentEl.replaceChildren();
    }
  }
  const modal=new PhotoshopModal();modal.open();return modal;
}
