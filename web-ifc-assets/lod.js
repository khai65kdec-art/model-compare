// Model Compare - level of detail for snapshot meshes.
// A browser draws a few million triangles smoothly; a big project with all its links can have tens of millions.
// Instead of drawing heavy elements as boxes, every mesh is simplified a little more, step by step, until the
// model fits the budget. Simplification is error-bounded (a share of each element's own size), so pipes, fittings
// and equipment keep their shape. Identical meshes (same family type, same orientation) are simplified once and
// drawn as instances of one geometry.
// Pure functions, no DOM: tested in Node.

import { MeshoptSimplifier as M } from './vendor/meshopt_simplifier.js';
import { latticeProxy } from './lattice.js';

let simplifierOk = false;
/** Resolves once the mesh simplifier (WebAssembly) can be used. Await it before snapshotToParsed. */
export const geometryReady = M.ready.then(() => { simplifierOk = true; return true; }, () => false);

const MIN_TRIS = 24; // meshes this small are left as they are
// The allowed error follows how THICK a mesh really is (volume / surface), not its box: the box of a stair or of a sloping
// pipe is metres wide while its steps are 150 mm high and its finish 30 mm thick, and an error measured by the box turned
// steps into ramps. Most triangles of a heavy model sit in a few very dense meshes (bolts, perforated panels), so those
// give way first, and simple shapes (stairs, walls, slabs, beams, doors) only give up what nobody can see.
const HEAVY_TRIS = 1000;
const DENSE_PER_M2 = 500; // triangles per square metre of surface: finer than anyone can see from where the whole model shows
const HEAVY_STEPS = [0.03, 0.06, 0.12, 0.25]; // shares of the thickness
const DENSE_STEPS = [0.04, 0.08, 0.15, 0.25]; // last resort for dense meshes: shares of the smallest size of the box
const LIGHT_STEPS = [0.03, 0.1]; // shares of the thickness
const PLAIN_MAX_MM = 10; // meshes that are not dense: never more than this
// Dense lattices (wire mesh fences, gratings, louvres) are drawn as flat panels, see lattice.js: over budget from
// PANEL_MIN_TRIS on, and always when a single element is so dense that its bars only show as noise.
const PANEL_MIN_TRIS = 1500; // lighter railings keep their real bars
const PANEL_ALWAYS_TRIS = 20000;

function hashInts(a, h) {
  for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function sameInts(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function validMesh(mv, mi) {
  if (!mv || !mi || typeof mv.length !== 'number' || typeof mi.length !== 'number' || mi.length < 3 || mi.length % 3 || mv.length % 3) return false;
  const nV = mv.length / 3;
  for (let i = 0; i < mi.length; i++) { const v = mi[i]; if (!(v >= 0 && v < nV)) return false; }
  return true;
}

/**
 * Groups elements by identical mesh (shared arrays from format 2, or equal content in older files) and colour.
 * @param list array of { e (snapshot element), rgb }
 * @returns { groups, groupOf: Array (group or null per list entry) }
 */
export function groupMeshes(list) {
  const byArray = new Map(); // mv array -> groups (format 2 shares the array object)
  const byHash = new Map(); // content hash -> groups
  const groups = [];
  const groupOf = new Array(list.length).fill(null);
  for (let k = 0; k < list.length; k++) {
    const { e, rgb } = list[k];
    const mv = e.mv, mi = e.mi;
    if (!mv || !mi) continue;
    const ck = rgb.join(',');
    let g = (byArray.get(mv) || []).find((x) => x.mi === mi && x.ck === ck);
    if (!g) {
      const h = hashInts(mi, hashInts(mv, 2166136261 ^ mv.length));
      const cands = byHash.get(h) || [];
      g = cands.find((x) => x.ck === ck && sameInts(x.mv, mv) && sameInts(x.mi, mi));
      if (!g) {
        if (!validMesh(mv, mi)) continue;
        g = { mv, mi, rgb, ck, n: 0, tris: mi.length / 3, fullTris: mi.length / 3, idx: null, pos: null, err: 0, simplified: false };
        groups.push(g);
        cands.push(g);
        byHash.set(h, cands);
      }
      const arr = byArray.get(mv) || [];
      arr.push(g);
      byArray.set(mv, arr);
    }
    g.n++;
    groupOf[k] = g;
  }
  return { groups, groupOf };
}

/** Positions (mm, Float32) and indices with duplicate corner points merged, so the simplifier sees closed shapes. */
function welded(g) {
  if (g.pos) return;
  const mv = g.mv, hi = [0, 0, 0];
  for (let i = 0; i < mv.length; i += 3) for (let a = 0; a < 3; a++) if (mv[i + a] > hi[a]) hi[a] = mv[i + a];
  g.small = Math.max(1, Math.min(hi[0], hi[1], hi[2])); // mm (offsets start at the box minimum)
  g.pos = Float32Array.from(g.mv);
  const remap = M.generatePositionRemap(g.pos, 3);
  const idx = new Uint32Array(g.mi.length);
  for (let i = 0; i < idx.length; i++) idx[i] = remap[g.mi[i]];
  g.idx = idx;
  measure(g);
}

/** Thickness: 3 x volume / surface (round bar: 0.75 x diameter, plate: 1.5 x its thickness), at most the smallest side of the box. Dense: see above. */
function measure(g) {
  const p = g.pos, ix = g.idx;
  let area = 0, vol = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const i = ix[t] * 3, j = ix[t + 1] * 3, k = ix[t + 2] * 3;
    const ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2];
    const vx = p[k] - p[i], vy = p[k + 1] - p[i + 1], vz = p[k + 2] - p[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    area += Math.hypot(nx, ny, nz) / 2;
    vol += (p[i] * nx + p[i + 1] * ny + p[i + 2] * nz) / 6;
  }
  const t = area > 0 ? (3 * Math.abs(vol)) / area : 0;
  g.thick = t > 0.1 ? Math.min(g.small, t) : g.small; // open surfaces (terrain) have no volume of their own
  g.dense = ix.length / 3 > DENSE_PER_M2 * (area / 1e6);
}

/**
 * Lowers detail across the whole model, step by step, until the drawn triangles (instances counted) fit `budget`.
 * Heaviest meshes first in each step; each step allows a slightly larger shape error. Never replaces a mesh by a box.
 * @returns { before, after, steps, ms, ok } where ok = false when the simplifier is not available
 */
export function fitBudget(groups, budget) {
  const t0 = Date.now();
  let total = 0;
  for (const g of groups) total += g.tris * g.n;
  const before = total;
  // 1) dense lattices become flat panels (heaviest first): their bars do not survive simplification
  let panels = 0;
  for (const g of groups.filter((x) => x.tris >= PANEL_MIN_TRIS).sort((a, b) => b.tris * b.n - a.tris * a.n)) {
    if (total <= budget && g.tris < PANEL_ALWAYS_TRIS) continue;
    const p = latticeProxy(g.mv, g.mi);
    if (!p) continue;
    total -= (g.tris - p.mi.length / 3) * g.n;
    g.panel = p; g.tris = p.mi.length / 3; g.simplified = true; g.err = 0;
    panels++;
  }
  if (total <= budget || !simplifierOk) return { before, after: total, steps: 0, ms: Date.now() - t0, ok: simplifierOk || total <= budget, panels };
  let steps = 0;
  const pass = (from, to, errOf) => {
    if (total <= budget) return;
    steps++;
    const order = groups.filter((g) => g.fullTris > from && g.fullTris <= to && g.tris > MIN_TRIS && !g.panel).sort((a, b) => b.tris * b.n - a.tris * a.n);
    for (const g of order) {
      if (total <= budget) return;
      welded(g);
      const err = errOf(g);
      if (!(err > g.err)) continue;
      const [idx] = M.simplify(g.idx, g.pos, 3, MIN_TRIS * 3, err, ['ErrorAbsolute']);
      const t = idx.length / 3;
      if (t >= 3 && t < g.tris) {
        total -= (g.tris - t) * g.n;
        g.idx = idx;
        g.tris = t;
        g.err = err; // mm
        g.simplified = true;
      }
    }
  };
  for (const s of HEAVY_STEPS) pass(HEAVY_TRIS, Infinity, (g) => (g.dense ? s * g.thick : Math.min(PLAIN_MAX_MM, s * g.thick)));
  for (const s of DENSE_STEPS) pass(HEAVY_TRIS, Infinity, (g) => (g.dense ? s * g.small : 0));
  for (const s of LIGHT_STEPS) pass(MIN_TRIS, HEAVY_TRIS, (g) => Math.min(PLAIN_MAX_MM, s * g.thick));
  return { before, after: total, steps, ms: Date.now() - t0, ok: true, panels };
}

// What fitBudget decided, small enough to keep in the snapshot cache: only the meshes it changed.
export const LOD_VERSION = 3; // bump when fitBudget or lattice.js gives different shapes
const smallest = (a) => { let hi = 0; for (let i = 0; i < a.length; i++) if (a[i] > hi) hi = a[i]; return hi <= 65535 ? Uint16Array.from(a) : Uint32Array.from(a); };
export function packFit(groups, fit) {
  const list = [];
  groups.forEach((g, i) => {
    if (!g.simplified) return;
    list.push(g.panel ? { i, n: g.fullTris, pv: g.panel.mv, pi: smallest(g.panel.mi) } : { i, n: g.fullTris, idx: smallest(g.idx), err: g.err });
  });
  return { groups: groups.length, before: fit.before, after: fit.after, steps: fit.steps, panels: fit.panels, ok: fit.ok, list };
}
/** Applies a kept result to the same groups. Returns the fit, or null when it does not belong to them (then simplify again). */
export function applyFit(groups, saved) {
  if (!saved || saved.groups !== groups.length || !saved.ok) return null;
  let before = 0;
  for (const g of groups) before += g.tris * g.n;
  if (before !== saved.before || saved.list.some((x) => !groups[x.i] || groups[x.i].fullTris !== x.n)) return null;
  for (const x of saved.list) {
    const g = groups[x.i];
    if (x.pv) { g.panel = { mv: x.pv, mi: x.pi }; g.tris = x.pi.length / 3; g.err = 0; } else { g.idx = x.idx; g.tris = x.idx.length / 3; g.err = x.err; }
    g.simplified = true;
  }
  return { before, after: saved.after, steps: saved.steps, ms: 0, ok: true, panels: saved.panels, cached: true };
}

/**
 * Flat-shaded buffers of a group's mesh in local scene space (Y up, metres, relative to the element's box minimum).
 * @param full true = the original mesh, false = the current (maybe simplified) one
 */
export function groupBuffers(g, full) {
  const usePanel = !full && g.panel;
  const mv = usePanel ? g.panel.mv : g.mv;
  const ix = usePanel ? g.panel.mi : (full || !g.simplified ? g.mi : g.idx);
  const rgb = g.rgb;
  const nTri = ix.length / 3;
  // Flat shading needs one normal per face, but corners shared by faces with the SAME normal (every flat wall, slab,
  // box, panel) are stored once: about 40% fewer vertices than one set of corners per triangle, in memory and on the GPU.
  let positions = new Float32Array(nTri * 9);
  let normals = new Int8Array(nTri * 9);
  const indices = new Uint32Array(nTri * 3);
  const slot = new Map(); // (mesh vertex, packed normal) -> output vertex
  let nv = 0;
  for (let t = 0; t < nTri; t++) {
    const a = ix[t * 3], b = ix[t * 3 + 1], c = ix[t * 3 + 2];
    // mm offsets (X, Y, Z up) -> scene metres (X, Z, -Y)
    const ux = (mv[b * 3] - mv[a * 3]) / 1000, uy = (mv[b * 3 + 2] - mv[a * 3 + 2]) / 1000, uz = -(mv[b * 3 + 1] - mv[a * 3 + 1]) / 1000;
    const vx = (mv[c * 3] - mv[a * 3]) / 1000, vy = (mv[c * 3 + 2] - mv[a * 3 + 2]) / 1000, vz = -(mv[c * 3 + 1] - mv[a * 3 + 1]) / 1000;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx = Math.round((nx / len) * 127); ny = Math.round((ny / len) * 127); nz = Math.round((nz / len) * 127);
    const pk = ((nx & 255) << 16) | ((ny & 255) << 8) | (nz & 255);
    for (let k = 0; k < 3; k++) {
      const vi = k === 0 ? a : k === 1 ? b : c;
      const key = vi * 16777216 + pk;
      let o = slot.get(key);
      if (o === undefined) {
        o = nv++;
        slot.set(key, o);
        positions[o * 3] = mv[vi * 3] / 1000; positions[o * 3 + 1] = mv[vi * 3 + 2] / 1000; positions[o * 3 + 2] = -mv[vi * 3 + 1] / 1000;
        normals[o * 3] = nx; normals[o * 3 + 1] = ny; normals[o * 3 + 2] = nz;
      }
      indices[t * 3 + k] = o;
    }
  }
  positions = positions.slice(0, nv * 3);
  normals = normals.slice(0, nv * 3);
  const colors = new Uint8Array(nv * 3);
  for (let o = 0; o < nv; o++) { colors[o * 3] = rgb[0]; colors[o * 3 + 1] = rgb[1]; colors[o * 3 + 2] = rgb[2]; }
  return { positions, normals, colors, indices };
}
