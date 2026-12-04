// Orientation-preserving similarity fit in top-left-origin pixel coordinates.
// More than two anchors share the residual equally (least squares).
export function fitMapRegistration(points) {
  if (!Array.isArray(points) || points.length < 2) throw new Error('Map registration needs at least two point pairs');
  const seenImage = new Set(), seenWorld = new Set();
  let ix = 0, iy = 0, wx = 0, wy = 0;
  for (const point of points) {
    for (const [key, seen] of [['image', seenImage], ['world', seenWorld]]) {
      const xy = point?.[key];
      if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(v => Number.isFinite(v) && v >= 0 && v <= 100000))
        throw new Error('Registration points need finite, nonnegative image and world pixel pairs');
      if (seen.has(String(xy))) throw new Error('Registration points must be distinct in each frame');
      seen.add(String(xy));
    }
    ix += point.image[0]; iy += point.image[1]; wx += point.world[0]; wy += point.world[1];
  }
  ix /= points.length; iy /= points.length; wx /= points.length; wy /= points.length;
  let dot = 0, cross = 0, spread = 0;
  for (const {image, world} of points) {
    const u = image[0] - ix, v = image[1] - iy, x = world[0] - wx, y = world[1] - wy;
    dot += u*x + v*y; cross += u*y - v*x; spread += u*u + v*v;
  }
  const a = dot/spread, b = cross/spread, scale = Math.hypot(a,b);
  if (!Number.isFinite(scale) || scale < 1e-10) throw new Error('Registration points do not determine a usable scale and rotation');
  return {a, b, x: wx-a*ix+b*iy, y: wy-b*ix-a*iy, scale};
}

// Suppress only arithmetic noise at an integer boundary before the picker floors a world pixel.
const cleanPixel = value => Math.abs(value-Math.round(value)) < 1e-10 ? Math.round(value) : value;

export function imageToWorld(frame, [u,v]) {
  const r = frame.registration;
  if (!r) return [u + frame.sourceOffset[0], v + frame.sourceOffset[1]];
  return [cleanPixel(r.x + r.a*u - r.b*v), cleanPixel(r.y + r.b*u + r.a*v)];
}

export function worldToImage(frame, [x,y]) {
  const r = frame.registration;
  if (!r) return [x - frame.sourceOffset[0], y - frame.sourceOffset[1]];
  const dx = x-r.x, dy = y-r.y, d = r.a*r.a + r.b*r.b;
  return [cleanPixel((r.a*dx+r.b*dy)/d), cleanPixel((r.a*dy-r.b*dx)/d)];
}

export const rectCorners = ({x,y,width,height}) =>
  [[x,y],[x+width,y],[x+width,y+height],[x,y+height]];

export function pointBounds(points) {
  const xs = points.map(p=>p[0]), ys = points.map(p=>p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return {x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y};
}

// Clip a convex polygon to a rectangle, retaining its vertex order.
export function clipPolygon(points, {x,y,width,height}) {
  for (const [axis,edge,sign] of [[0,x,1],[0,x+width,-1],[1,y,1],[1,y+height,-1]]) {
    const result = [];
    for (let i=0;i<points.length;i++) {
      const p=points[(i+points.length-1)%points.length], q=points[i];
      const inside=sign*(q[axis]-edge)>=0;
      if (inside !== (sign*(p[axis]-edge)>=0)) {
        const t=(edge-p[axis])/(q[axis]-p[axis]);
        result.push([p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]);
      }
      if (inside) result.push(q);
    }
    points=result;
  }
  return points;
}

export function clipSegment([p,q], {x,y,width,height}) {
  const dx=q[0]-p[0], dy=q[1]-p[1];
  let lo=0, hi=1;
  for (const [step,available] of [[-dx,p[0]-x],[dx,x+width-p[0]],[-dy,p[1]-y],[dy,y+height-p[1]]]) {
    if (step===0) { if (available<0) return null; continue; }
    const t=available/step;
    if (step<0) lo=Math.max(lo,t); else hi=Math.min(hi,t);
    if (lo>hi) return null;
  }
  return [[p[0]+lo*dx,p[1]+lo*dy],[p[0]+hi*dx,p[1]+hi*dy]];
}
