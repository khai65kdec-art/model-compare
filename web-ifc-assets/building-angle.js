// Model Compare - the direction of a building that is not parallel to the axes of its file.
// Sizes and Section Boxes along the axes are too large there: a wall of 8000 x 200 mm at 30 degrees measured 7028 x 4173.
// Pure functions, tested in Node.
import { partOf } from './clash-models.js';
import { disciplineOf } from './vistree.js';

const BINS = 360, STEP = 90 / BINS, REACH = 2; // directions of vertical faces, 0 to 90 degrees in steps of 0.25
const MIN_DEG = 0.2, MIN_SHARE = 0.6, MIN_ELEMENTS = 5, MAX_TRIS = 3000;

/** Vertical faces of one shape: [bin, area, weight, weight * degrees]; none for a round one, it has no direction. get(i) -> x, y, z in mm. */
function facesOf(count, index, get) {
  const out = new Map(), tris = count / 3, step = Math.max(1, Math.ceil(tris / MAX_TRIS));
  for (let t = 0; t < tris; t += step) {
    const a = get(index[t * 3]), b = get(index[t * 3 + 1]), c = get(index[t * 3 + 2]);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, n = Math.hypot(nx, ny, nz);
    if (!(n > 0) || Math.abs(nz) > 0.02 * n) continue;
    const deg = ((Math.atan2(ny, nx) * 180 / Math.PI) % 90 + 90) % 90;
    // points are rounded to 1 mm, so the direction of a long face is known better than that of a short one
    const len = Math.max(Math.hypot(ux, uy), Math.hypot(wx, wy), Math.hypot(wx - ux, wy - uy)), area = n / 2, w = area * len * len;
    const bin = Math.min(BINS - 1, Math.floor(deg / STEP));
    const o = out.get(bin);
    if (o) { o[1] += area; o[2] += w; o[3] += w * deg; } else out.set(bin, [bin, area, w, w * deg]);
  }
  const list = [...out.values()], all = list.reduce((n, o) => n + o[1], 0);
  return list.some((p) => near(list, p[0]) >= MIN_SHARE * all) ? list : [];
}
/** Area of the faces within half a degree of a bin. */
function near(list, bin) { let s = 0; for (const o of list) { const d = Math.abs(o[0] - bin); if (Math.min(d, BINS - d) <= REACH) s += o[1]; } return s; }

/**
 * How far every model in a file is turned: at least 60% of its vertical faces must have that direction (round piles and pipes are not counted).
 * @param elements [{ ifcType, lodGroup?: { mv, mi }, positions?, indices? }] before the drawing buffers are dropped
 * @returns Map(partOf() of the model -> angle in radians, -45 to 45 degrees). Models along the axes are not in it.
 */
export function buildingAngles(elements) {
  const parts = new Map(), done = new Map();
  for (const e of elements) {
    const d = disciplineOf(e.ifcType);
    if (d === 'Helpers' || d === 'Site') continue;
    const g = e.lodGroup;
    let f;
    if (g?.mv && g.mi) {
      f = done.get(g);
      if (!f) { const v = g.mv; done.set(g, f = facesOf(g.mi.length, g.mi, (i) => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]])); }
    } else if (e.positions && e.indices && e.hasMesh !== false) {
      const v = e.positions; // metres, Y up
      f = facesOf(e.indices.length, e.indices, (i) => [v[i * 3] * 1000, -v[i * 3 + 2] * 1000, v[i * 3 + 1] * 1000]);
    } else continue;
    if (!f.length) continue;
    const id = partOf(e);
    let p = parts.get(id);
    if (!p) parts.set(id, p = { area: new Float64Array(BINS), w: new Float64Array(BINS), wd: new Float64Array(BINS), n: new Float64Array(BINS), all: 0 });
    for (const [bin, area, w, wd] of f) { p.area[bin] += area; p.w[bin] += w; p.wd[bin] += wd; p.n[bin]++; p.all += area; }
  }
  const out = new Map();
  for (const [id, p] of parts) {
    const around = (arr, at) => { let s = 0; for (let k = -REACH; k <= REACH; k++) s += arr[(at + k + BINS) % BINS]; return s; };
    let best = 0;
    for (let b = 0; b < BINS; b++) if (around(p.area, b) > around(p.area, best)) best = b;
    if (around(p.area, best) < MIN_SHARE * p.all || around(p.n, best) < MIN_ELEMENTS) continue;
    let w = 0, wd = 0;
    for (let k = -REACH; k <= REACH; k++) {
      const b = (best + k + BINS) % BINS, turn = best + k < 0 ? -90 : best + k >= BINS ? 90 : 0; // across the 90 degree mark
      w += p.w[b]; wd += p.wd[b] + turn * p.w[b];
    }
    let deg = wd / w;
    if (deg > 45) deg -= 90;
    if (Math.abs(deg) >= MIN_DEG) out.set(id, deg * Math.PI / 180);
  }
  return out;
}

/** Smallest box around points (x, y in mm or m) along a direction: { cx, cy, dx, dy }, centre in the usual axes. add(x, y) for every point. */
export function turnedRect(rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  return {
    add(x, y) { const u = c * x + s * y, v = -s * x + c * y; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; },
    get() { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; return u1 >= u0 ? { cx: c * u - s * v, cy: s * u + c * v, dx: u1 - u0, dy: v1 - v0 } : null; }
  };
}
