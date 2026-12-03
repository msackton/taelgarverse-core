import {FuzzySuggestModal,Notice} from 'obsidian';
import {activeMapNote,captureExistingMapDestination,writeMapDestination} from './map-destination.mjs';
import {loadObsidianBaseline,worldMapPath} from './manifest.mjs';

export async function addMapToCurrentNote(feature,active=activeMapNote(feature.app)){
  if(!active?.file)return;
  const {app}=feature;
  try{
    const destination=await captureExistingMapDestination(app,active.file,active.editor);
    if(!feature.active)return;
    const preferred=worldMapPath(feature.plugin.settings);
    const files=app.vault.getFiles().filter(file=>file.path.endsWith('.map.json'));
    files.sort((a,b)=>Number(b.path===preferred)-Number(a.path===preferred) || a.path.localeCompare(b.path));
    if(!files.length){
      new Notice('This vault has no map manifests. Use Create map from image or Create map from Photoshop file first.');
      return;
    }
    class MapPicker extends FuzzySuggestModal {
      getItems(){return files;}
      getItemText(file){return file.path===preferred?'Current world map · '+file.path:file.path;}
      async onChooseItem(file){
        try{
          if(!feature.active)return;
          // Check the source before inserting anything into the destination note.
          const manifestPath=file.path;
          const block={version:2,source:manifestPath};
          await loadObsidianBaseline(app,JSON.stringify(block),'');
          if(!feature.active)return;
          const result=await writeMapDestination(app,destination,manifestPath,{manifestFile:file,isOpen:()=>feature.active});
          if(feature.active)await feature.editBlock(result.notePath,{id:result.block.id,source:result.source});
        }catch(error){if(feature.active)new Notice('Add map: '+error.message);}
      }
      onClose(){super.onClose();feature.creators.delete(this);}
    }
    const picker=new MapPicker(app);
    picker.setPlaceholder('Choose a map for '+active.file.path+(files[0].path===preferred?'':' (current world map unavailable)'));
    feature.creators.add(picker);
    picker.open();
  }catch(error){if(feature.active)new Notice('Add map: '+error.message);}
}
