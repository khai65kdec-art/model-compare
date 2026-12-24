// Model Compare - Unload / Reload one model of an open file (View, Team view, Compare).
// Unloading takes the shapes of the model out of memory and off the graphics card and puts them on the disk (park-store.js).
// Everything else stays: the elements with their parameters, the changes found by Compare, the list, the issues.
// An unloaded element has `parked` set and draws one empty triangle, so every element keeps its place in the batch.
import { partOf, cleanName } from './clash-models.js';
import { arrayTable, newParkKey, parkArrays, loadParked, dropParked } from './park-store.js';

const EMPTY = { positions: new Float32Array(9), normals: new Int8Array(9), colors: new Uint8Array(9), indices: new Uint32Array(3) };
const handedOut = new Set(); // keys of records that may still be on the disk
const rawRecords = new WeakMap(); // snapshot -> Map(model -> record): its meshes are on the disk too
const partOfRaw = (e) => cleanName(e.link || e.tm || '');

export const isParked = (parsed, part) => !!parsed?.parked?.has(part);

/** Bytes of a batch: the page's arrays and the copy on the graphics card. */
export function batchBytes(batch) {
  const g = batch.geometry;
  return 2 * (g.index.array.byteLength + Object.values(g.attributes).reduce((n, a) => n + a.array.byteLength, 0));
}

/** The drawn (Fine) shape of a geometry. The arrays look into the batch, except the indices, which start at 0. */
function shapeOf(batch, id) {
  const r = batch.getGeometryRangeAt(id), at = batch.geometry.attributes, a = r.vertexStart * 3, b = a + r.vertexCount * 3;
  const indices = Uint32Array.from(batch.geometry.index.array.subarray(r.indexStart, r.indexStart + r.indexCount));
  for (let i = 0; i < indices.length; i++) indices[i] -= r.vertexStart;
  return { positions: at.position.array.subarray(a, b), normals: at.normal.array.subarray(a, b), colors: at.color.array.subarray(a, b), indices };
}
const fineId = (el) => (el.lodGroup ? el.lodGroup.simpleId : el.geometryId);

/**
 * Makes the batch again from the loaded elements only. Elements that come back bring their own shape
 * (el.mesh shared by identical ones, or el.positions...); the others are copied from the old batch.
 */
function rebuild(parsed, o) {
  const old = parsed.batch, shapes = new Map();
  for (const el of parsed.elements) {
    if (el.parked) { el.lodGroup = null; el.off = [0, 0, 0]; el.mesh = EMPTY; continue; }
    if (el.mesh || el.positions) continue;
    const id = fineId(el);
    let m = shapes.get(id);
    if (!m) shapes.set(id, m = shapeOf(old, id));
    if (el.off) el.mesh = m; else Object.assign(el, m);
  }
  const batch = o.buildBatch(parsed); // copies everything; if it fails for lack of memory the old one is still there
  o.swap(old, batch);
  parsed.batch = batch;
}

/** Puts the shapes of model `part` on the disk. Returns the bytes that became free. */
export async function parkModel(parsed, raw, part, o) {
  if (isParked(parsed, part)) return 0;
  const mine = [];
  parsed.elements.forEach((el, i) => { if (partOf(el) === part) mine.push(i); });
  if (!mine.length) return 0;
  const table = arrayTable(), groups = new Map(), els = [], put = (m) => [m.positions, m.normals, m.colors, m.indices].map(table.add);
  for (const i of mine) {
    const el = parsed.elements[i], g = el.lodGroup;
    if (g) {
      if (!groups.has(g)) groups.set(g, { g, shape: put(shapeOf(parsed.batch, g.simpleId)), mv: table.add(g.mv), mi: table.add(g.mi) });
      els.push({ i, g, off: el.off });
    } else els.push({ i, g: null, off: el.off, shape: put(shapeOf(parsed.batch, el.geometryId)) });
  }
  // the meshes as they are in the snapshot: needed when it is read again for another comparison
  const sources = [], seen = new Set();
  const source = (e) => { if (e?.mv && e.mi && !seen.has(e)) { seen.add(e); sources.push({ e, mv: table.add(e.mv), mi: table.add(e.mi) }); } };
  if (raw && !rawRecords.get(raw)?.has(part)) for (const e of raw.elements) if (partOfRaw(e) === part) source(e);
  for (const i of mine) source(parsed.elements[i]._src);

  const rec = { key: await newParkKey(), count: table.list.length, els, groups: [...groups.values()], sources, freed: 0 };
  await parkArrays(rec.key, table.list); // nothing has changed yet: a full disk leaves the model as it was
  const before = batchBytes(parsed.batch);
  for (const i of mine) parsed.elements[i].parked = true;
  try { rebuild(parsed, o); } catch (err) {
    for (const x of els) { const el = parsed.elements[x.i]; delete el.parked; el.lodGroup = x.g; el.off = x.off; }
    for (const el of parsed.elements) { el.mesh = null; el.positions = el.normals = el.colors = el.indices = null; }
    dropParked(rec.key).catch(() => {});
    throw err;
  }
  // meshes that a loaded element still uses stay
  const used = new Set(), keep = new Set();
  for (const el of parsed.elements) if (el.lodGroup) { used.add(el.lodGroup); keep.add(el.lodGroup.mv).add(el.lodGroup.mi); }
  for (const { g } of rec.groups) if (!used.has(g)) g.mv = g.mi = null;
  for (const s of sources) s.e.mv = s.e.mi = null;
  if (raw) for (const e of raw.elements) if (e.mv) keep.add(e.mv).add(e.mi);
  let freed = before - batchBytes(parsed.batch);
  for (const s of new Set([...rec.groups, ...sources].flatMap((x) => [x.mv, x.mi]))) if (!keep.has(table.list[s])) freed += table.list[s].byteLength;
  rec.freed = Math.max(0, freed);
  (parsed.parked ||= new Map()).set(part, rec);
  handedOut.add(rec.key);
  if (raw && sources.length) { if (!rawRecords.has(raw)) rawRecords.set(raw, new Map()); rawRecords.get(raw).set(part, rec); }
  return rec.freed;
}

/** Brings model `part` back. */
export async function unparkModel(parsed, raw, part, o) {
  const rec = parsed.parked?.get(part);
  if (!rec) return;
  const a = await loadParked(rec.key, rec.count);
  // identical shapes of a model that stayed loaded are used, not kept twice
  const live = new Set();
  for (const el of parsed.elements) if (el.lodGroup) live.add(el.lodGroup);
  for (const { g, mv, mi } of rec.groups) if (live.has(g)) { a[mv] = g.mv; a[mi] = g.mi; }
  const mesh = ([p, n, c, i]) => ({ positions: a[p], normals: a[n], colors: a[c], indices: a[i] });
  const shapes = new Map(rec.groups.map((x) => [x.g, live.has(x.g) ? null : mesh(x.shape)]));
  for (const x of rec.els) {
    const el = parsed.elements[x.i];
    delete el.parked;
    el.lodGroup = x.g;
    el.off = x.off;
    if (x.g) el.mesh = shapes.get(x.g); // null: rebuild() copies it from the batch
    else if (x.off) el.mesh = mesh(x.shape); else Object.assign(el, mesh(x.shape));
  }
  try { rebuild(parsed, o); } catch (err) {
    for (const x of rec.els) { const el = parsed.elements[x.i]; el.parked = true; el.lodGroup = null; el.off = [0, 0, 0]; }
    for (const el of parsed.elements) { el.mesh = null; el.positions = el.normals = el.colors = el.indices = null; }
    throw err;
  }
  for (const { g, mv, mi } of rec.groups) { g.mv = a[mv]; g.mi = a[mi]; }
  for (const s of rec.sources) { s.e.mv = a[s.mv]; s.e.mi = a[s.mi]; }
  parsed.parked.delete(part);
  if (raw) rawRecords.get(raw)?.delete(part);
  dropParked(rec.key).catch(() => {});
}

/** Before a snapshot is turned into a drawn model again: the meshes of its unloaded models are needed. */
export async function restoreRaw(raw) {
  const recs = raw && rawRecords.get(raw);
  if (!recs?.size) return;
  for (const [part, rec] of [...recs]) {
    const a = await loadParked(rec.key, rec.count);
    for (const s of rec.sources) { s.e.mv = a[s.mv]; s.e.mi = a[s.mi]; }
    recs.delete(part);
  }
}

/** Deletes the records of models that are not open any more. open: [{ parsed, raw }] */
export function sweepParked(open) {
  const live = new Set();
  for (const { parsed, raw } of open) for (const m of [parsed?.parked, raw && rawRecords.get(raw)]) if (m) for (const r of m.values()) live.add(r.key);
  for (const k of [...handedOut]) if (!live.has(k)) { handedOut.delete(k); dropParked(k).catch(() => {}); }
}
