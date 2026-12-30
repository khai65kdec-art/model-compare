// Model Compare - the original meshes of a snapshot wait on the disk, not in memory.
// A drawn model keeps its drawn (maybe simplified) shapes on the graphics card. The original meshes are only needed now
// and then: full detail of a selected element, comparing shapes, Clash, reading the model again, Unload. They take
// memory that Revit needs; how much depends on the model.
// pageOut() writes them to this computer's disk (park-store.js, IndexedDB) and lets go of them; pageIn() brings all of
// them back, fetchMeshes() only those of a few elements. Nothing is changed or simplified: the same numbers come back.
import { newParkKey, parkPut, parkGet, dropParked } from './park-store.js';

const BLOCK = 4 * 1048576; // bytes per record on the disk
const recs = new WeakMap(); // snapshot -> record
const owner = new WeakMap(); // holder -> the snapshot that put its mesh on the disk
// the disk copy goes when nothing uses the snapshot any more (also not undo): the browser tells us
const gone = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry((key) => { dropParked(key).catch(() => {}); }) : null;
let queue = Promise.resolve();
const inTurn = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

export const pagerStats = { out: 0, in: 0, fetched: 0, bytesOut: 0 }; // for tests

/** Every object that holds a mesh of this snapshot: its elements, and the drawn models' elements and shape groups. */
function holdersOf(raw, parsedList) {
  const seen = new Set(), list = [];
  const add = (o) => { if (o && !seen.has(o)) { seen.add(o); list.push(o); } };
  for (const e of raw.elements) add(e);
  for (const p of parsedList) if (p) for (const el of p.elements) { add(el._src); add(el.lodGroup); }
  return list;
}
const whole = (a) => (a.byteLength === a.buffer.byteLength ? a : a.slice()); // a view would store everything it looks into

/** True while the meshes of this snapshot are on the disk only. */
export const isPagedOut = (raw) => !!recs.get(raw)?.out;

/**
 * Writes the meshes to the disk and frees them. Safe to call again and again: what is already there is not written twice.
 * @returns bytes freed (0 when there was nothing to do). Throws when the disk is full; the meshes stay in memory then.
 */
export function pageOut(raw, parsedList) {
  return inTurn(async () => {
    if (!raw || !Array.isArray(raw.elements)) return 0;
    let rec = recs.get(raw);
    if (rec?.out) return 0;
    const isNew = !rec;
    if (!rec) rec = { key: await newParkKey(), at: new Map(), where: [], blocks: 0, places: null, out: false, deps: new Set() };
    // at: array (as it is in memory now) -> its number; where[number] = [block, place in the block]
    const holders = holdersOf(raw, parsedList);
    const fresh = [];
    for (const o of holders) for (const f of ['mv', 'mi']) { const a = o[f]; if (a && a.buffer && !rec.at.has(a)) { rec.at.set(a, rec.where.length); rec.where.push(null); fresh.push(a); } }
    let block = [], ids = [], bytes = 0;
    const flush = async () => {
      if (!block.length) return;
      const n = rec.blocks++, b = block, i = ids;
      block = []; ids = []; bytes = 0;
      await parkPut(rec.key, 'b' + String(n).padStart(6, '0'), b);
      i.forEach((id, k) => { rec.where[id] = [n, k]; });
    };
    try {
      for (const a of fresh) {
        block.push(whole(a)); ids.push(rec.at.get(a)); bytes += a.byteLength;
        if (bytes >= BLOCK) await flush();
      }
      await flush();
    } catch (err) {
      // nothing was let go of yet: the meshes stay in memory, the half-written copy goes
      recs.delete(raw);
      if (!isNew) gone?.unregister(rec);
      dropParked(rec.key).catch(() => {});
      throw err;
    }
    // let go: every holder remembers the number of its arrays
    const places = new Map();
    let freed = 0;
    const counted = new Set();
    for (const o of holders) {
      const mv = o.mv && rec.at.get(o.mv), mi = o.mi && rec.at.get(o.mi);
      if (mv == null && mi == null) {
        const other = owner.get(o); // the same element is part of another snapshot that is on the disk already
        if (other && other !== raw && !o.mv) rec.deps.add(other);
        continue;
      }
      owner.set(o, raw);
      places.set(o, [mv ?? -1, mi ?? -1]);
      for (const f of ['mv', 'mi']) { const a = o[f]; if (a && rec.at.has(a)) { if (!counted.has(a)) { counted.add(a); freed += a.byteLength; } o[f] = null; } }
    }
    rec.places = places;
    rec.at = new Map();
    rec.out = true;
    recs.set(raw, rec);
    if (isNew) gone?.register(raw, rec.key, rec);
    pagerStats.out++; pagerStats.bytesOut += freed;
    return freed;
  });
}

async function readBlocks(rec, numbers) {
  const got = new Map();
  for (const n of numbers) {
    const b = await parkGet(rec.key, 'b' + String(n).padStart(6, '0'));
    if (!b) throw new Error('its shapes are no longer stored (the browser data was cleared). Open the snapshot again.');
    got.set(n, b);
  }
  return got;
}

/** Brings every mesh of the snapshot back into memory (the copy on the disk stays, so the next pageOut is quick). */
export async function pageIn(raw) {
  const back = await inTurn(async () => {
    const rec = raw && recs.get(raw);
    if (!rec?.out) return false;
    const all = new Set();
    for (const w of rec.where) if (w) all.add(w[0]);
    const got = await readBlocks(rec, all);
    const arr = rec.where.map((w) => (w ? got.get(w[0])[w[1]] : null));
    for (const [o, [mv, mi]] of rec.places) {
      if (mv >= 0 && !o.mv) o.mv = arr[mv];
      if (mi >= 0 && !o.mi) o.mi = arr[mi];
    }
    arr.forEach((a, i) => { if (a) rec.at.set(a, i); });
    rec.places = null;
    rec.out = false;
    pagerStats.in++;
    return true;
  });
  // elements that are also part of another snapshot can have their mesh in that one's copy
  const others = new Set(back ? recs.get(raw)?.deps : null);
  recs.get(raw)?.deps.clear();
  for (const e of raw?.elements || []) if (!e.mv) { const o = owner.get(e); if (o && o !== raw && isPagedOut(o)) others.add(o); }
  for (const o of others) if (o !== raw && isPagedOut(o)) await pageIn(o);
  return back;
}

/**
 * The meshes of a few holders (elements or shape groups) while the rest stays on the disk.
 * @returns Map(holder -> { mv, mi }) for those that have a mesh
 */
export function fetchMeshes(raw, holders) {
  return inTurn(async () => {
    const out = new Map(), own = raw && recs.get(raw);
    const jobs = new Map(); // record -> { need, want }; an element of two snapshots can be in the other one's copy
    for (const o of holders) {
      if (o.mv && o.mi) { out.set(o, { mv: o.mv, mi: o.mi }); continue; }
      const rec = own?.out && own.places.has(o) ? own : recs.get(owner.get(o));
      const p = rec?.out && rec.places.get(o);
      if (!p || p[0] < 0 || p[1] < 0) continue;
      if (!jobs.has(rec)) jobs.set(rec, { need: new Set(), want: [] });
      const { need, want } = jobs.get(rec);
      want.push([o, p]);
      need.add(rec.where[p[0]][0]).add(rec.where[p[1]][0]);
    }
    for (const [rec, { need, want }] of jobs) {
      const got = await readBlocks(rec, need);
      const at = (i) => got.get(rec.where[i][0])[rec.where[i][1]];
      for (const [o, p] of want) out.set(o, { mv: at(p[0]), mi: at(p[1]) });
      pagerStats.fetched += want.length;
    }
    return out;
  });
}

/** Back into memory for good (before Unload / Reload, which keep their own records). */
export async function forgetPaged(raw) {
  await pageIn(raw);
  return inTurn(async () => {
    const rec = raw && recs.get(raw);
    if (!rec) return;
    recs.delete(raw);
    gone?.unregister(rec);
    await dropParked(rec.key).catch(() => {});
  });
}
