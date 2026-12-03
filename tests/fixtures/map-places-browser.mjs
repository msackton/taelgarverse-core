import {mountMap} from '../../src/browser/map-view.mjs';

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
