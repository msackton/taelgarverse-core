import {coreToLatLng,mapMarkersInCrop} from '../map-core.mjs';

import {worldToImage} from '../map-registration.mjs';

export const mapNumberDiameter = number => Math.max(26, 10 + String(number).length * 8);

export function addMapNumberMarkers(L, map, canvas, figure) {
  const doc = canvas.ownerDocument, rendered = new Map();
  let pane, key, keyContent;

  function update(config) {
    const markers = mapMarkersInCrop(config);
    if (markers.length && !pane) {
      pane = map.createPane('taelgar-map-numbers');
      pane.style.zIndex = '630';
      pane.style.pointerEvents = 'none';
    }
    const height = config.bounds[1][0];
    const wanted = new Set();
    for (const {number, at} of markers) {
      wanted.add(number);
      const point = coreToLatLng(worldToImage(config,[at.x,at.y]), height);
      const existing = rendered.get(number);
      if (existing) {
        if (existing.point[0] !== point[0] || existing.point[1] !== point[1]) {
          existing.layer.setLatLng(point);
          existing.point = point;
        }
        continue;
      }
      const numberBadge = doc.createElement('span');
      numberBadge.className = 'map-number-marker';
      numberBadge.dataset.number = number;
      numberBadge.style.setProperty('--map-number-diameter', mapNumberDiameter(number) + 'px');
      numberBadge.textContent = number;
      const icon = L.divIcon({html: numberBadge, className: 'map-number-anchor', iconSize: [0, 0], iconAnchor: [0, 0]});
      const layer = L.marker(point, {pane: 'taelgar-map-numbers', icon, interactive: false, keyboard: false}).addTo(map);
      rendered.set(number, {layer, point});
    }
    for (const [number, {layer}] of rendered) {
      if (!wanted.has(number)) { layer.remove(); rendered.delete(number); }
    }

    const entries = config.showKey === true ? markers.filter(({text}) => text?.trim()).sort((a, b) => a.number - b.number) : [];
    if (!entries.length) { key?.remove(); key = keyContent = undefined; return; }
    const content = JSON.stringify(entries.map(({number, text}) => [number, text]));
    if (content === keyContent) return;
    if (!key) {
      key = doc.createElement('ul');
      key.className = 'map-number-key';
      key.setAttribute('aria-label', 'Map key');
      figure.append(key);
    }
    key.replaceChildren(...entries.map(({number, text}) => {
      const row = doc.createElement('li');
      const badge = doc.createElement('span'), label = doc.createElement('span');
      badge.className = 'map-number-key-number';
      badge.textContent = number;
      label.textContent = text;
      row.append(badge, label);
      return row;
    }));
    keyContent = content;
  }

  const dispose = () => {
    for (const {layer} of rendered.values()) layer.remove();
    rendered.clear();
    pane?.remove();
    key?.remove();
  };
  dispose.update = update;
  return dispose;
}
