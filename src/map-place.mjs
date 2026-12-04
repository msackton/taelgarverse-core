import {DEFAULT_MAP_IMPORTANCE} from './map-importance.mjs';
import {mapSymbol} from './map-symbols.mjs';
import {parseSquareLocator, squareCenter} from './map-square-grid.mjs';
import {worldPointInMap} from './map-core.mjs';

const strings = value => (Array.isArray(value) ? value : [value]).filter(item => typeof item === 'string' && item.trim());

export function mapPlaceIdentity(id, metadata) {
  if (!strings(metadata?.tags).some(tag => tag.replace(/^#/, '') === 'place')) return null;
  const basename = id.split('/').at(-1).replace(/\.md$/i, '');
  return {id, name: strings(metadata.name)[0] ?? basename, typeOf: strings(metadata.typeOf)[0] ?? ''};
}

export function resolvePoiSymbol(symbol, typeOf, importance = DEFAULT_MAP_IMPORTANCE, defaults) {
  if (!symbol) return null;
  if (symbol !== 'auto') return mapSymbol(symbol).value;
  const overrides = defaults?.byType;
  const rule = overrides && Object.hasOwn(overrides, typeOf) ? overrides[typeOf] : null;
  return rule?.[importance] ?? defaults?.default?.[importance] ?? null;
}

const anchor = locator => typeof locator === 'string' ? squareCenter(parseSquareLocator(locator)) : [locator.x, locator.y];

// This is display data only. A separately placed name is never a geographic locator.
export function placeForMap({id, name, typeOf}, entry, defaults) {
  if (!entry) return null;
  const importance = entry.importance ?? DEFAULT_MAP_IMPORTANCE;
  const exact = entry.locator && typeof entry.locator === 'object';
  const symbol = exact && resolvePoiSymbol(entry.symbol, typeOf, importance, defaults);
  const labelAt = entry.label === true ? entry.locator : entry.label?.at;
  if (!symbol && !labelAt) return null;
  return {id, name, typeOf, importance, ...(symbol ? {point: anchor(entry.locator), symbol} : {}),
    ...(labelAt ? {labelPoint: anchor(labelAt)} : {}), ...(entry.label?.angle ? {labelAngle:entry.label.angle} : {}),
    labelAtPin: Boolean(symbol && entry.label === true)};
}

export function placeInCrop(place, config) {
  const inside = point => point && worldPointInMap(config,point);
  const icon = inside(place.point), label = inside(place.labelPoint);
  if (!icon && !label) return null;
  const {point, symbol, labelPoint, labelAngle, ...identity} = place;
  return {...identity, ...(icon ? {point, symbol} : {}), ...(label ? {labelPoint,...(labelAngle?{labelAngle}:{})} : {})};
}
