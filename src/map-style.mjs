import {MAP_IMPORTANCE} from './map-importance.mjs';
import {SQUARE_GRID} from './map-square-grid.mjs';

export const MAP_STYLE_PATH = '_tools/Config/map-style.yaml';
export const pinSides = ['right','left','topRight','bottomRight','topLeft','bottomLeft','top','bottom'];
const tierNames = MAP_IMPORTANCE.map(({value}) => value);
const tierMap = values => Object.fromEntries(tierNames.map((name,i) => [name,values[i]]));
const pinAt = [0,6,18,18*7**.25,18*Math.sqrt(7),126];
const sizes = [[22,30.5],[21.5,27],[19.5,23],[18.5,21],[17.5,18.5],[16.5,16.5]];
const lettering = [
  {smallCaps:true, trackingEm:.078, weight:600}, {smallCaps:true, trackingEm:.06, weight:600},
  {trackingEm:.025}, {}, {weight:600}, {weight:600},
];

export const defaultMapStyle = {
  version:1,
  labels:{fontFamily:['Radley','Georgia','serif'],color:'#262825',weight:400,italic:false,smallCaps:false,
    trackingEm:.012,lineHeight:1.2,halo:{color:'#fffdf8',outsetPx:2.5},byType:{}},
  tiers:tierMap(sizes.map(([overview,close],i) => ({
    pinFromSquarePx:pinAt[i],labelFromSquarePx:pinAt[i+1] ?? 160,
    labelSizePx:{overview,close},label:lettering[i],
  }))),
  labelZoom:{overviewSquarePx:6,closeSquarePx:160},
  pins:{minHeightPx:5,overviewHeightPx:9,maxHeightPx:18,overviewSquarePx:6,closeSquarePx:pinAt[4],bySymbol:{}},
  placement:{pinGapPx:{horizontal:5,vertical:4},clearancePx:0,preferredSides:pinSides},
  symbols:{default:tierMap(tierNames.map(()=>'triangle')),byType:{settlement:tierMap(['square','square','square','dot','dot','dot'])}},
};

export function labelAppearance(style,importance,typeOf) {
  const {byType,...global} = style.labels;
  const tier = style.tiers[importance];
  const type = Object.hasOwn(byType,typeOf) ? byType[typeOf] : {};
  return {...global,...tier.label,...type,halo:{...global.halo,...tier.label.halo,...type.halo},size:tier.labelSizePx};
}

export function screenSquarePixels(map,registration) {
  return SQUARE_GRID.cellPixels * map.getZoomScale(map.getZoom(),0) / (registration?.scale ?? 1);
}

export function pinHeight(pins,squarePx,symbol) {
  const height = squarePx < pins.overviewSquarePx
    ? Math.max(pins.minHeightPx,pins.overviewHeightPx*squarePx/pins.overviewSquarePx)
    : Math.max(pins.overviewHeightPx, Math.min(pins.maxHeightPx,pins.maxHeightPx*Math.sqrt(squarePx/pins.closeSquarePx)));
  return height * (pins.bySymbol[symbol] ?? 1);
}
