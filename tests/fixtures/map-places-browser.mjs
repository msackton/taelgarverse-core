import {mountMap} from '../../src/browser/map-view.mjs';
import {checkLocalImageTiles} from './local-image-tiles-browser.mjs';

window.checkLocalImageTiles=checkLocalImageTiles;
window.mapViews={};
window.openedPlaces=[];
for(const figure of document.querySelectorAll('figure')){
  const id=figure.id,view={};
  view.dispose=mountMap(figure,{
    tools:{},
    decorate({map}){view.map=map;},
    ...(id==='editor'?{openPlace:place=>window.openedPlaces.push(place)}:{}),
  });
  window.mapViews[id]=view;
}
