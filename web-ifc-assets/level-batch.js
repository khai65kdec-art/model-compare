// Model Compare - adds the lighter shapes of a detail level (detail-level.js) to a model that is already drawn.
// Used by View / Compare (app.js) and by Clash (clash-app.js), so Coarse and Medium look the same everywhere.
import * as THREE from 'three';
import { levelMesh } from './detail-level.js';
import { geometryReady } from './lod.js';

const PANEL_MIN_TRIS = 1500; // as in detail-level.js

/**
 * The original shape of a dense fence or grating, rebuilt from what is drawn, so levelMesh() can recognise it. Clash needs
 * this: its original meshes are only in the worker. Millimetres, Z up, as lod.js groups.
 */
function groupOfDrawn(positions, colors, indices) {
  const n = indices.length / 3;
  if (n < PANEL_MIN_TRIS) return null;
  for (let i = 3; i < colors.length; i++) if (colors[i] !== colors[i - 3]) return null; // parts of several colours
  const at = [positions[0], positions[1], positions[2]]; // near 0: millimetres need the precision
  const mv = new Int32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    mv[i] = Math.round((positions[i] - at[0]) * 1000);
    mv[i + 1] = -Math.round((positions[i + 2] - at[2]) * 1000);
    mv[i + 2] = Math.round((positions[i + 1] - at[1]) * 1000);
  }
  return { at, group: { mv, mi: indices, fullTris: n, rgb: [colors[0], colors[1], colors[2]] } };
}

/**
 * @param batch THREE.BatchedMesh with the Fine shapes; elements: [{ geometryId (Fine), lodGroup? }]
 * @param level 'medium' | 'coarse'
 * @param stillWanted () => false stops the work (another level was chosen, or the model is gone)
 * @param o.beforeGrow called right before the batch gets a new, larger geometry; o.progress(share done, 0 to 1);
 *   o.fromDrawn: elements without lodGroup can be dense fences too, look at the drawn shape
 * @returns Map(Fine geometry id -> lighter geometry id), or null when it was stopped. Throws when memory is short; the
 *   drawn model is still whole then.
 */
export async function addLevel(batch, elements, level, stillWanted, o = {}) {
  await geometryReady;
  const made = [];
  const seen = new Set();
  let nVert = 0, nIdx = 0, t0 = performance.now();
  for (let k = 0; k < elements.length; k++) {
    const el = elements[k];
    if (seen.has(el.geometryId)) continue;
    seen.add(el.geometryId);
    if (performance.now() - t0 > 60) {
      o.progress?.(k / elements.length);
      await new Promise((r) => setTimeout(r, 0));
      if (!stillWanted()) return null;
      t0 = performance.now();
    }
    // read the arrays again after every pause: full-detail shapes can be added or moved meanwhile
    const r = batch.getGeometryRangeAt(el.geometryId), at = batch.geometry.attributes;
    if (!r || r.indexCount <= 36) continue;
    const a = r.vertexStart * 3, b = (r.vertexStart + r.vertexCount) * 3;
    const indices = batch.geometry.index.array.slice(r.indexStart, r.indexStart + r.indexCount);
    for (let i = 0; i < indices.length; i++) indices[i] -= r.vertexStart;
    const mesh = { positions: at.position.array.slice(a, b), colors: at.color.array.slice(a, b), indices };
    const drawn = o.fromDrawn && level === 'coarse' && !el.lodGroup ? groupOfDrawn(mesh.positions, mesh.colors, indices) : null;
    const m = levelMesh(mesh, level, el.lodGroup || drawn?.group);
    if (!m) continue;
    // a panel is made from the group, so it lies around 0; a simplified shape is where it was
    if (drawn && m.panel) for (let i = 0; i < m.positions.length; i++) m.positions[i] += drawn.at[i % 3];
    made.push([el.geometryId, m]);
    nVert += m.positions.length / 3;
    nIdx += m.indices.length;
  }
  if (!stillWanted()) return null;
  const ids = new Map();
  if (made.length) {
    const nv = batch.geometry.attributes.position.count + nVert, ni = batch.geometry.index.count + nIdx;
    new ArrayBuffer(nv * 18 + ni * 4); // fails here, before the drawn model is touched, when memory is short
    o.beforeGrow?.();
    // grown by exactly what is added, so the room kept for full-detail shapes stays free
    batch.setGeometrySize(nv, ni);
    for (const [fineId, m] of made) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3, true));
      g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3, true));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      ids.set(fineId, batch.addGeometry(g));
    }
  }
  return ids;
}
