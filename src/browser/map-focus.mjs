import {cropBounds,latLngToCore} from '../map-core.mjs';
import {worldToImage} from '../map-registration.mjs';
import {outlineArea} from '../map-presentation.mjs';

// Exterior gray sampled from the Sembara and northern Green Sea regional maps.
const neutralRgb = [141, 140, 132];
const neutral = 'rgb(' + neutralRgb.join(', ') + ')';
const intersects = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const contains = (outer, inner) => outer.x <= inner.x && outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;

function intersection(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? {x, y, width, height} : null;
}

function contourGeometry(outline, config) {
  const points = outline.map(point => worldToImage(config,point));
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  return {points, sign: Math.sign(outlineArea(points)), rect: {x: left, y: top, width: right - left, height: bottom - top}};
}

// Keep the darkest contribution from each edge and corner. This gives a
// linear outward fade by distance to the nearest point of the outline.
function drawFeather(ctx, {points, sign}, feather, view) {
  let painted = false;
  for (const [index, [x, y]] of points.entries()) {
    const [endX, endY] = points[(index + 1) % points.length];
    const dx = endX - x, dy = endY - y, len = Math.hypot(dx, dy);
    const nx = sign * dy / len * feather, ny = -sign * dx / len * feather;
    const x0 = Math.min(x, endX) + Math.min(0, nx), y0 = Math.min(y, endY) + Math.min(0, ny);
    const strip = {x: x0, y: y0, width: Math.abs(dx) + Math.abs(nx), height: Math.abs(dy) + Math.abs(ny)};
    if (intersects(view, strip)) {
      painted = true;
      const gradient = ctx.createLinearGradient(x, y, x + nx, y + ny);
      gradient.addColorStop(0, '#000');
      gradient.addColorStop(1, '#fff');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(endX, endY);
      ctx.lineTo(endX + nx, endY + ny);
      ctx.lineTo(x + nx, y + ny);
      ctx.closePath();
      ctx.fill();
    }
    if (intersects(view, {x: x - feather, y: y - feather, width: 2 * feather, height: 2 * feather})) {
      painted = true;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, feather);
      gradient.addColorStop(0, '#000');
      gradient.addColorStop(1, '#fff');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, feather, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  return painted;
}

function drawFrame(ctx, frame, geometry, feather) {
  const {width, height} = ctx.canvas;
  const sx = width / frame.width, sy = height / frame.height;
  const left = Math.max(0, Math.floor((geometry.rect.x - feather - frame.x) * sx));
  const right = Math.min(width, Math.ceil((geometry.rect.x + geometry.rect.width + feather - frame.x) * sx));
  const top = Math.max(0, Math.floor((geometry.rect.y - feather - frame.y) * sy));
  const bottom = Math.min(height, Math.ceil((geometry.rect.y + geometry.rect.height + feather - frame.y) * sy));
  const project = () => ctx.setTransform(sx, 0, 0, sy, -frame.x * sx, -frame.y * sy);
  ctx.resetTransform();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = neutral;
  ctx.fillRect(0, 0, width, height);

  if (feather > 0 && right > left && bottom > top) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    ctx.fillStyle = '#fff';
    ctx.fillRect(left, top, right - left, bottom - top);
    ctx.globalCompositeOperation = 'darken';
    project();
    const painted = drawFeather(ctx, geometry, feather, frame);
    ctx.restore();
    if (painted) {
      const image = ctx.getImageData(left, top, right - left, bottom - top);
      const pixels = image.data;
      const [r, g, b] = neutralRgb;
      for (let channel = 0; channel < pixels.length; channel += 4) {
        pixels[channel + 3] = pixels[channel];
        pixels[channel] = r;
        pixels[channel + 1] = g;
        pixels[channel + 2] = b;
      }
      ctx.putImageData(image, left, top);
    } else {
      ctx.fillStyle = neutral;
      ctx.fillRect(left, top, right - left, bottom - top);
    }
  }
  if (!intersects(frame, geometry.rect)) return;
  ctx.save();
  project();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  ctx.beginPath();
  for (const [index, [x, y]] of geometry.points.entries()) {
    if (index) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function addMapFocus(L, map, canvas) {
  const doc = canvas.ownerDocument, win = doc.defaultView;
  const originalBackground = canvas.style.backgroundColor;
  canvas.style.backgroundColor = neutral;
  let config, geometry, outline, rendered, request, layer, pane, raster, ctx;

  function release() {
    layer?.remove();
    pane?.remove();
    layer = pane = raster = ctx = rendered = undefined;
  }

  function redraw() {
    const {crop, bounds, focus} = config;
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    const height = bounds[1][0], zoom = map.getZoom(), scale = map.getZoomScale(zoom, 0);
    const viewport = map.getBounds();
    const [x, y] = latLngToCore([viewport.getNorth(), viewport.getWest()], height);
    const [right, bottom] = latLngToCore([viewport.getSouth(), viewport.getEast()], height);
    const visible = intersection(crop, {x, y, width: right - x, height: bottom - y});
    if (!visible || (rendered && rendered.zoom === zoom && contains(rendered.frame, visible))) return;

    // Leaflet moves the existing layer during a pan. Reuse the raster until
    // the viewport leaves its padded bounds, and never allocate a map-size mask.
    const pad = 192 / scale;
    // Image overlays round screen position to whole pixels while tile clipping
    // follows fractional crop bounds. Cover that edge with the map's neutral color.
    const edge = 1 / scale;
    const extent = {x: crop.x - edge, y: crop.y - edge, width: crop.width + 2 * edge, height: crop.height + 2 * edge};
    const frame = intersection(extent, {x: x - pad, y: y - pad, width: right - x + 2 * pad, height: bottom - y + 2 * pad});
    const targetWidth = Math.max(1, frame.width * scale), targetHeight = Math.max(1, frame.height * scale);
    const density = Math.min(win.devicePixelRatio || 1, 2, Math.sqrt(2_500_000 / (targetWidth * targetHeight)));
    if (!raster) {
      raster = doc.createElement('canvas');
      raster.setAttribute('aria-hidden', 'true');
      ctx = raster.getContext('2d', {willReadFrequently: true});
      if (!ctx) { raster = undefined; return; }
      pane = map.createPane('taelgar-map-focus');
      pane.style.zIndex = '275';
      pane.style.pointerEvents = 'none';
      // SVGOverlay positions an existing element using Leaflet's image
      // transforms. A canvas supplies a bounded viewport raster to that layer.
      layer = L.svgOverlay(raster, cropBounds(frame, height), {pane: 'taelgar-map-focus', className: 'map-focus-layer', interactive: false,
        opacity: focus.outsideFade / 100}).addTo(map);
    }
    raster.width = Math.max(1, Math.ceil(targetWidth * density));
    raster.height = Math.max(1, Math.ceil(targetHeight * density));
    drawFrame(ctx, frame, geometry, focus.featherPx / (config.registration?.scale??1));
    layer.setBounds(cropBounds(frame, height));
    rendered = {frame, zoom};
  }

  const schedule = () => {
    if (!config?.focus?.outsideFade || request !== undefined) return;
    request = win.requestAnimationFrame(() => {
      request = undefined;
      if (config.focus?.outsideFade) redraw();
    });
  };
  map.on('move moveend zoomend resize', schedule);
  const dispose = () => {
    map.off('move moveend zoomend resize', schedule);
    if (request !== undefined) win.cancelAnimationFrame(request);
    release();
    canvas.style.backgroundColor = originalBackground;
  };
  dispose.update = next => {
    const previous = config;
    config = next;
    const focus = config.focus;
    if (!focus?.outsideFade) { release(); return; }
    const oldOffset = previous?.sourceOffset;
    if (outline !== focus.outline || previous?.registration!==next.registration || oldOffset?.[0] !== next.sourceOffset[0] || oldOffset?.[1] !== next.sourceOffset[1]) {
      outline = focus.outline;
      geometry = contourGeometry(outline, next);
      rendered = undefined;
    }
    if (focus.featherPx !== previous?.focus?.featherPx ||
        ['x', 'y', 'width', 'height'].some(key => previous?.crop[key] !== next.crop[key])) rendered = undefined;
    layer?.setOpacity(focus.outsideFade / 100);
    schedule();
  };
  return dispose;
}
