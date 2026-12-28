// Model Compare - display detail level (Coarse / Medium / Fine) of a model that is already open.
// Fine is the model as it is drawn today. Medium and Coarse are lighter versions of those same shapes, made here in the
// browser, so they work for every snapshot and IFC file. They are NOT Revit's own Coarse / Medium geometry.
// Only the drawing changes: Compare, Clash and Jump to Revit keep using the original data.
// A shape is simplified, never replaced by a box and never dropped.
// Pure functions, no DOM: tested in Node.

import { MeshoptSimplifier as M } from './vendor/meshopt_simplifier.js';
import { latticeProxy } from './lattice.js';
import { groupBuffers } from './lod.js';

export const DETAIL_LEVELS = ['coarse', 'medium', 'fine'];
// share = allowed error as a share of the part's thickness (see thickness()); max = never more than this (metres)
const RULES = { medium: { share: 0.1, max: 0.03 }, coarse: { share: 0.25, max: 0.15 } };
const MIN_TRIS = 12; // a box: nothing to gain
const PANEL_MIN_TRIS = 1500; // dense lattices (wire mesh, gratings): flat panels at Coarse, see lattice.js
const MIN_AREA = 0.6; // a version that lost more of its surface than this lost parts of the shape

function bounds(pos, idx) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i] * 3;
    for (let a = 0; a < 3; a++) { const x = pos[v + a]; if (x < b[a]) b[a] = x; if (x > b[a + 3]) b[a + 3] = x; }
  }
  return b;
}

/** Surface area and enclosed volume (measured from the middle of the box, so far-away coordinates do not matter). */
function areaVolume(pos, idx, b) {
  const cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2, cz = (b[2] + b[5]) / 2;
  let area = 0, vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const i = idx[t] * 3, j = idx[t + 1] * 3, k = idx[t + 2] * 3;
    const ax = pos[i] - cx, ay = pos[i + 1] - cy, az = pos[i + 2] - cz;
    const ux = pos[j] - pos[i], uy = pos[j + 1] - pos[i + 1], uz = pos[j + 2] - pos[i + 2];
    const vx = pos[k] - pos[i], vy = pos[k + 1] - pos[i + 1], vz = pos[k + 2] - pos[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    area += Math.hypot(nx, ny, nz) / 2;
    vol += (ax * nx + ay * ny + az * nz) / 6;
  }
  return { area, vol: Math.abs(vol) };
}

/**
 * How thick a part is. The smallest side of its box is right for parts along the axes only: a sloping 100 mm pipe has a
 * box metres wide. Volume / surface does not depend on the direction (round bar: 3V/A = 0.75 x diameter).
 */
function thickness(b, m) {
  const small = Math.max(1e-3, Math.min(b[3] - b[0], b[4] - b[1], b[5] - b[2]));
  const t = m.area > 0 ? (3 * m.vol) / m.area : 0;
  return t > 1e-4 ? Math.min(small, t) : small;
}

/** One part (one colour) -> lighter triangle list on the same vertices, or null when it cannot be made lighter safely. */
function simplifyPart(pos, idx, rule) {
  if (idx.length / 3 <= MIN_TRIS) return null;
  const b = bounds(pos, idx), m = areaVolume(pos, idx, b);
  if (!(m.area > 0)) return null;
  let err = Math.min(rule.max, rule.share * thickness(b, m));
  for (let attempt = 0; attempt < 4; attempt++, err /= 2) {
    const [out] = M.simplify(idx, pos, 3, 12, err, ['ErrorAbsolute']);
    if (out.length < 12) continue;
    if (out.length >= idx.length) return null;
    const b2 = bounds(pos, out);
    let moved = 0;
    for (let a = 0; a < 6; a++) moved = Math.max(moved, Math.abs(b[a] - b2[a]));
    if (moved > err * 1.5 + 0.001) continue;
    if (areaVolume(pos, out, b).area < MIN_AREA * m.area) continue;
    return out;
  }
  return null;
}

/** Flat-shaded buffers: corners shared by faces with the same normal are stored once (as groupBuffers in lod.js). */
function flat(parts, pos) {
  let nTri = 0;
  for (const p of parts) nTri += p.idx.length / 3;
  let positions = new Float32Array(nTri * 9), normals = new Int8Array(nTri * 9), colors = new Uint8Array(nTri * 9);
  const indices = new Uint32Array(nTri * 3);
  let nv = 0, o = 0;
  for (const { idx, rgb } of parts) {
    const slot = new Map(); // (vertex, packed normal) -> output vertex
    for (let t = 0; t < idx.length; t += 3) {
      const i = idx[t] * 3, j = idx[t + 1] * 3, k = idx[t + 2] * 3;
      const ux = pos[j] - pos[i], uy = pos[j + 1] - pos[i + 1], uz = pos[j + 2] - pos[i + 2];
      const vx = pos[k] - pos[i], vy = pos[k + 1] - pos[i + 1], vz = pos[k + 2] - pos[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx = Math.round((nx / len) * 127); ny = Math.round((ny / len) * 127); nz = Math.round((nz / len) * 127);
      const pk = ((nx & 255) << 16) | ((ny & 255) << 8) | (nz & 255);
      for (let c = 0; c < 3; c++) {
        const v = idx[t + c], key = v * 16777216 + pk;
        let s = slot.get(key);
        if (s === undefined) {
          s = nv++;
          slot.set(key, s);
          for (let a = 0; a < 3; a++) positions[s * 3 + a] = pos[v * 3 + a];
          normals[s * 3] = nx; normals[s * 3 + 1] = ny; normals[s * 3 + 2] = nz;
          colors[s * 3] = rgb[0]; colors[s * 3 + 1] = rgb[1]; colors[s * 3 + 2] = rgb[2];
        }
        indices[o++] = s;
      }
    }
  }
  positions = positions.slice(0, nv * 3); normals = normals.slice(0, nv * 3); colors = colors.slice(0, nv * 3);
  return { positions, normals, colors, indices };
}

/**
 * A lighter version of one drawn mesh.
 * @param mesh { positions (metres), colors (0-255), indices } as drawn at Fine
 * @param level 'medium' | 'coarse'
 * @param group optional lod.js group of a snapshot mesh (its original shape, to recognise dense lattices)
 * @returns { positions, normals, colors, indices, panel? (made from the group, in its coordinates) } or null when the Fine shape should be used at this level too
 */
export function levelMesh(mesh, level, group) {
  const rule = RULES[level];
  const nTri = mesh.indices.length / 3;
  if (!rule || nTri <= MIN_TRIS) return null;
  if (level === 'coarse' && group && !group.panel && group.fullTris >= PANEL_MIN_TRIS) {
    const panel = latticeProxy(group.mv, group.mi);
    if (panel && panel.mi.length / 3 < nTri) return { ...groupBuffers({ rgb: group.rgb, panel }, false), panel: true };
  }
  // merge equal corners first, or every face of a flat-shaded mesh would be a loose piece
  // (compact list: left-over duplicate corners would make the simplifier treat every corner as a seam and keep it)
  const col = mesh.colors;
  const first = M.generatePositionRemap(mesh.positions, 3);
  const remap = new Uint32Array(first.length);
  let pos = new Float32Array(mesh.positions.length), n = 0;
  for (let i = 0; i < first.length; i++) {
    if (first[i] !== i) { remap[i] = remap[first[i]]; continue; } // the first of equal corners comes first
    remap[i] = n;
    for (let a = 0; a < 3; a++) pos[n * 3 + a] = mesh.positions[i * 3 + a];
    n++;
  }
  pos = pos.slice(0, n * 3);
  // an IFC element can have parts of different colours (frame and glass): each part is simplified on its own
  const byColour = new Map();
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const v = mesh.indices[t] * 3;
    const key = (col[v] << 16) | (col[v + 1] << 8) | col[v + 2];
    let p = byColour.get(key);
    if (!p) byColour.set(key, p = { rgb: [col[v], col[v + 1], col[v + 2]], idx: [] });
    p.idx.push(remap[mesh.indices[t]], remap[mesh.indices[t + 1]], remap[mesh.indices[t + 2]]);
  }
  let after = 0;
  const parts = [];
  for (const p of byColour.values()) {
    const idx = Uint32Array.from(p.idx);
    const out = simplifyPart(pos, idx, rule) || idx;
    after += out.length / 3;
    parts.push({ rgb: p.rgb, idx: out });
  }
  return after < nTri * 0.95 ? flat(parts, pos) : null;
}
