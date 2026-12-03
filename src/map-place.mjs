import {parse} from 'yaml';
import {DEFAULT_MAP_IMPORTANCE, MAP_IMPORTANCE} from './map-importance.mjs';
import {mapSymbol} from './map-symbols.mjs';
import {parseSquareLocator, squareCenter} from './map-square-grid.mjs';
import {inPixelCrop} from './map-core.mjs';

export const POI_SYMBOLS_PATH = 'assets/maps/poi-symbols.yaml';
const tiers = MAP_IMPORTANCE.map(tier => tier.value);
const dictionary = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = value => (Array.isArray(value) ? value : [value]).filter(item => typeof item === 'string' && item.trim());

export function mapPlaceIdentity(id, metadata) {
  if (!strings(metadata?.tags).some(tag => tag.replace(/^#/, '') === 'place')) return null;
  const basename = id.split('/').at(-1).replace(/\.md$/i, '');
  return {id, name: strings(metadata.name)[0] ?? basename, typeOf: strings(metadata.typeOf)[0] ?? ''};
}

export function parsePoiSymbols(text) {
  const config = parse(text, {maxAliasCount: 0});
  if (!dictionary(config) || Object.keys(config).some(key => !['default', 'byType'].includes(key)) ||
      !dictionary(config.default) || !tiers.every(tier => Object.hasOwn(config.default, tier)) ||
      (config.byType !== undefined && !dictionary(config.byType))) {
    throw new Error('POI defaults must define a symbol for every importance tier under default, with optional byType overrides.');
  }
  for (const rules of [config.default, ...Object.values(config.byType ?? {})]) {
    if (!dictionary(rules)) throw new Error('Each POI type needs a mapping of importance tiers to symbols.');
    for (const [tier, symbol] of Object.entries(rules)) {
      if (!tiers.includes(tier)) throw new Error('Unknown POI importance tier: ' + tier);
      mapSymbol(symbol);
    }
  }
  return config;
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
  return {id, name, importance, ...(symbol ? {point: anchor(entry.locator), symbol} : {}),
    ...(labelAt ? {labelPoint: anchor(labelAt)} : {}), labelAtPin: Boolean(symbol && entry.label === true)};
}

export function placeInCrop(place, {crop, sourceOffset}) {
  const inside = point => point && inPixelCrop([point[0] - sourceOffset[0], point[1] - sourceOffset[1]], crop);
  const icon = inside(place.point), label = inside(place.labelPoint);
  if (!icon && !label) return null;
  const {point, symbol, labelPoint, ...identity} = place;
  return {...identity, ...(icon ? {point, symbol} : {}), ...(label ? {labelPoint} : {})};
}
