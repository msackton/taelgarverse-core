import {defaultMapStyle,labelAppearance} from '../../src/map-style.mjs';
import {styleMapLabel} from '../../src/browser/map-label-style.mjs';
window.styleDraftLabel=(node,importance)=>styleMapLabel(node,labelAppearance(defaultMapStyle,importance));
import {mountMap} from '../../src/browser/map-view.mjs';
import {checkLocalImageTiles} from './local-image-tiles-browser.mjs';

window.checkLocalImageTiles=checkLocalImageTiles;
window.mapViews={};
window.openedPlaces=[];
for(const figure of document.querySelectorAll('figure')){
  const id=figure.id,view={};
  view.dispose=mountMap(figure,{
    decorate({map}){view.map=map;},
    ...(id==='editor'?{openPlace:place=>window.openedPlaces.push(place)}:{}),
  });
  window.mapViews[id]=view;
}
