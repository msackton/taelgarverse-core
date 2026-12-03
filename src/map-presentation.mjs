const coordinate = value => Number.isFinite(value) && value >= 0 && value <= 100000;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const fields = (value, allowed) => record(value) && Object.keys(value).every(key => allowed.includes(key));
const samePoint = ([ax, ay], [bx, by]) => ax === bx && ay === by;
const cross = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
export const MAX_FOCUS_POINTS = 2048;

export function outlineArea(outline) {
  const origin = outline[0];
  let area = 0;
  for (let index = 1; index < outline.length - 1; index++) area += cross(origin, outline[index], outline[index + 1]);
  return area / 2;
}

function segmentsIntersect(a, b, c, d) {
  for (const axis of [0, 1]) {
    if (Math.max(a[axis], b[axis]) < Math.min(c[axis], d[axis]) ||
        Math.max(c[axis], d[axis]) < Math.min(a[axis], b[axis])) return false;
  }
  return Math.sign(cross(a, b, c)) * Math.sign(cross(a, b, d)) <= 0 &&
    Math.sign(cross(c, d, a)) * Math.sign(cross(c, d, b)) <= 0;
}

export function validateMapFocus(focus) {
  if (focus === undefined) return undefined;
  if (!fields(focus, ['outline', 'featherPx', 'outsideFade'])) throw new Error('Focus must contain outline, featherPx, and outsideFade.');
  const {outline, featherPx, outsideFade} = focus;
  if (!Array.isArray(outline) || outline.length < 3 || outline.length > MAX_FOCUS_POINTS || !outline.every(point =>
    Array.isArray(point) && point.length === 2 && coordinate(point[0]) && coordinate(point[1]))) {
    throw new Error(`Focus outline must contain 3–${MAX_FOCUS_POINTS} points in Photoshop canvas pixels.`);
  }
  if (!coordinate(featherPx)) throw new Error('Focus featherPx must be a nonnegative width in Photoshop pixels, up to 100000.');
  if (!Number.isFinite(outsideFade) || outsideFade < 0 || outsideFade > 100) throw new Error('Focus outsideFade must be between 0 and 100.');

  const count = outline.length;
  for (let index = 0; index < count; index++) {
    const previous = outline[(index + count - 1) % count], point = outline[index], next = outline[(index + 1) % count];
    if (samePoint(point, next)) throw new Error('Focus outline must have distinct consecutive points and close implicitly.');
    if (cross(previous, point, next) === 0 &&
        (previous[0] - point[0]) * (next[0] - point[0]) + (previous[1] - point[1]) * (next[1] - point[1]) > 0) {
      throw new Error('Focus outline must not double back on itself.');
    }
    for (let other = index + 2; other < count; other++) {
      if (index === 0 && other === count - 1) continue;
      if (segmentsIntersect(point, next, outline[other], outline[(other + 1) % count])) {
        throw new Error('Focus outline must not cross or touch itself.');
      }
    }
  }
  if (outlineArea(outline) === 0) throw new Error('Focus outline must enclose an area.');
  return {outline, featherPx, outsideFade};
}

export function validateMapNumberedMarkers(markers) {
  if (markers === undefined) return undefined;
  if (!Array.isArray(markers)) throw new Error('numberedMarkers must be a list.');
  const numbers = new Set();
  return markers.map(marker => {
    if (!fields(marker, ['number', 'at', 'text']) || !Number.isSafeInteger(marker.number) || marker.number < 1) {
      throw new Error('Each numbered marker needs a positive whole number.');
    }
    const {number, at, text} = marker;
    if (numbers.has(number)) throw new Error('Duplicate numbered marker: ' + number);
    numbers.add(number);
    if (!fields(at, ['x', 'y']) || !coordinate(at.x) || !coordinate(at.y)) {
      throw new Error('Numbered marker ' + number + ' needs x and y in Photoshop canvas pixels.');
    }
    if (text !== undefined && typeof text !== 'string') throw new Error('Numbered marker ' + number + ' text must be plain text.');
    return {number, at, ...(text === undefined ? {} : {text})};
  });
}
