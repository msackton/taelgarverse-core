// Build facade: the maintained implementation is also used by web and Obsidian.
export {MAP_SCALE,coreToLatLng,latLngToCore,cropBounds,fullCrop,sourceExtent,inCrop,
  latitudeAtY,yAtLatitude,formatMapLatitude} from '../../src/map-core.mjs';
export {SQUARE_GRID,pointToSquare,squareCenter,squareGridLines,parseSquareLocator,squareRangeBounds,
  parseMapPoint,normalizeMapPoint,formatMapPoint,snapMapPoint} from '../../src/map-square-grid.mjs';
export {routeDistance,routeArea,isClosedRoute,formatDistance,formatArea} from '../../src/map-distance.mjs';
export {imageToWorld,worldToImage,fitMapRegistration} from '../../src/map-registration.mjs';
