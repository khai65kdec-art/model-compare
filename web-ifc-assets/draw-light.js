// Model Compare - lighter drawing of a big model (one BatchedMesh).
// 1. A see-through, two-sided material is drawn in two passes (back faces, then front faces), so the whole model went
//    to the graphics card twice in every frame. Now the batch has two materials: solid elements are drawn once, without
//    sorting; only the see-through ones (ghost, glass, dimmed) keep the two passes and the back-to-front order.
// 2. While the camera moves, elements smaller than a few pixels are left out. The frame after the camera stops has them all.
import * as THREE from 'three';

const SMALL_PX = 3; // on-screen size (diameter of the bounding sphere) under which a moving camera skips an element
const SMALL_FROM = 20000; // only models with more drawn elements than this skip anything
// on: only while the camera moves; the frame after it stops draws everything (app.js loop). Off: localStorage 'mc.skipSmall' = '0'
export const motion = { moving: false, skipped: 0, on: true, smallPx: SMALL_PX, from: SMALL_FROM };

const sphere = new THREE.Sphere();
const byDepth = (a, b) => b.z - a.z; // far first

/** Runs fn for every material of a batch (one, or the solid + see-through pair). */
export function eachMaterial(batch, fn) {
  const m = batch.material;
  if (Array.isArray(m)) m.forEach(fn); else if (m) fn(m);
}
function ensureGroups(batch) {
  const g = batch.geometry;
  if (Array.isArray(batch.material) && g.groups.length !== batch.material.length) {
    g.clearGroups();
    for (let i = 0; i < batch.material.length; i++) g.addGroup(0, Infinity, i);
  }
}

/**
 * @param batch a BatchedMesh whose instance colours carry the alpha (alpha + 2 = never clipped, see app.js)
 * @param solid the same material as batch.material, but not transparent
 * @param view { height(): pixels of the viewport, fovTan(): tan of half the vertical field of view }
 */
export function drawLight(batch, solid, view) {
  const clear = batch.material;
  solid.transparent = false;
  batch.material = [solid, clear];
  ensureGroups(batch);
  batch.sortObjects = true; // the list below is made only then
  let pass = clear;
  const draw = batch.onBeforeRender;
  batch.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    pass = material;
    ensureGroups(this); // optimize() and setGeometrySize() make a new geometry without them
    draw.call(this, renderer, scene, camera, geometry, material, group);
  };
  // optimize() and setGeometrySize() make a new geometry without draw groups, and a mesh without them is not drawn at all
  for (const name of ['setGeometrySize', 'optimize']) {
    const own = batch[name];
    batch[name] = function (...args) { const r = own.apply(this, args); ensureGroups(this); return r; };
  }
  batch.setCustomSort(function (list) {
    const alpha = this._colorsTexture ? this._colorsTexture.image.data : null;
    const wantClear = pass !== solid;
    const skipSmall = motion.on && motion.moving && list.length > motion.from;
    const k = skipSmall ? view.height() / (2 * view.fovTan()) : 0; // pixels per metre at 1 m
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      let a = alpha ? alpha[it.index * 4 + 3] : 1;
      if (a > 1.5) a -= 2;
      if ((a < 0.999) !== wantClear) continue;
      if (skipSmall && it.z > 0) {
        this.getBoundingSphereAt(this.getGeometryIdAt(it.index), sphere);
        if (2 * sphere.radius * k < motion.smallPx * it.z) { motion.skipped++; continue; }
      }
      list[n++] = it;
    }
    list.length = n;
    if (wantClear && n > 1) list.sort(byDepth);
  });
  // picking: three looks for draw groups on a temporary mesh that has none
  batch.raycast = function (ray, hits) {
    const m = this.material;
    this.material = clear;
    try { THREE.BatchedMesh.prototype.raycast.call(this, ray, hits); } finally { this.material = m; }
  };
  return batch;
}
