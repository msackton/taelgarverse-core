import {FuzzySuggestModal} from 'obsidian';
import {captureExistingMapDestination} from './map-destination.mjs';

export function availableMapPath(vault,prefix,suffix){
  let value=prefix+suffix;
  for(let i=2;vault.getAbstractFileByPath(value);i++)value=prefix+'-'+i+suffix;
  return value;
}

export function mapDestinationFields(app,root,active){
  const doc=root.ownerDocument;
  const field=(name,tag,value)=>{
    const label=doc.createElement('label'),input=doc.createElement(tag);
    if(tag==='input')input.type='text';
    label.textContent=name;
    input.setAttribute('aria-label',name);
    label.append(input);
    root.append(label);
    if(value)input.value=value;
    return input;
  };
  const originalPath=active?.file.path;
  const mode=field('Map note destination','select');
  for(const [value,name] of [['existing','Add to an existing note'],['new','Create a new note']]){
    const option=doc.createElement('option');
    option.value=value;option.textContent=name;mode.append(option);
  }
  mode.value=active?'existing':'new';
  const existing=field('Existing note path','input',originalPath);
  existing.placeholder='Gazetteer/Place.md';
  const choose=doc.createElement('button');
  choose.type='button';
  choose.textContent='Choose note';
  root.append(choose);
  let picker,chosen,closed=false;
  existing.addEventListener('input',()=>{chosen=undefined;});
  choose.addEventListener('click',()=>{
    if(closed || choose.disabled || picker)return;
    class NotePicker extends FuzzySuggestModal {
      getItems(){return app.vault.getMarkdownFiles();}
      getItemText(file){return file.path;}
      onChooseItem(file){
        if(closed || choose.disabled || app.vault.getAbstractFileByPath(file.path)!==file)return;
        chosen={path:file.path,file};
        existing.value=file.path;
      }
      onClose(){super.onClose();picker=undefined;}
    }
    picker=new NotePicker(app);
    picker.setPlaceholder('Choose the note to add this map to');
    picker.open();
  });
  const newNote=field('New map note path','input');
  const setStem=stem=>{newNote.value=availableMapPath(app.vault,'Gazetteer/'+stem,'.md');};
  const update=()=>{
    existing.parentElement.hidden=choose.hidden=mode.value!=='existing';
    newNote.parentElement.hidden=mode.value!=='new';
  };
  mode.addEventListener('change',update);
  setStem('New map');
  update();
  return {
    setStem,
    fields:[mode,existing,newNote,choose],
    close(){closed=true;picker?.close();},
    async capture(){
      if(mode.value==='new')return {kind:'new',notePath:newNote.value.trim()};
      const notePath=existing.value.trim();
      if(!notePath)throw new Error('Enter the vault path of an existing Markdown note.');
      const isOriginal=notePath===originalPath;
      const file=chosen?.path===notePath?chosen.file:isOriginal?active.file:app.vault.getAbstractFileByPath(notePath);
      if(file?.path!==notePath)throw new Error('The destination note is missing or moved: '+notePath+'.');
      return captureExistingMapDestination(app,file,isOriginal?active.editor:undefined);
    },
  };
}
