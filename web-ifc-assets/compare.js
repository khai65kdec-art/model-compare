// Model Compare - comparison of two parsed IFC models (pure functions, no DOM; tested in Node).

import { shapeDistance } from './shape-diff.js';

export const STATUS_ORDER = ['mod_geom', 'replaced', 'added', 'deleted', 'mod_param', 'unchanged'];
const PRIORITY = Object.fromEntries(STATUS_ORDER.map((s, i) => [s, i]));
/** Has an old and a new shape that can differ. */
export const hasOldShape = (it) => it.status === 'mod_geom' || it.status === 'replaced';

// Geometry fingerprint tolerances (relative + absolute floor) for surface area and volume
const AREA_REL = 0.002;
const AREA_ABS = 0.005;   // m2
const VOL_REL = 0.002;
const VOL_ABS = 0.0005;   // m3

/** A measured number as a program writes it ("3069.9999999980523", "3070"), not a code that looks like one ("001", "1.10"). */
const plainNumber = (s) => { const n = Number(s); return s !== '' && Number.isFinite(n) && String(n) === s ? n : null; };

/**
 * Exact text, except that measured numbers may differ by rounding: 1e-6 relative (Revit writes 3069.9999999980523 for 3070).
 * Two whole numbers are never rounding: an ID or a Mark that went from 2345678 to 2345679 is a change.
 */
export function sameValue(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const ta = String(a).trim(), tb = String(b).trim();
  if (ta === tb) return true;
  const na = plainNumber(ta), nb = plainNumber(tb);
  if (na === null || nb === null || (Number.isInteger(na) && Number.isInteger(nb))) return false;
  return Math.abs(na - nb) <= Math.max(1e-6, 1e-6 * Math.max(Math.abs(na), Math.abs(nb)));
}

/** In a comparison of several models an element is known by its model and its GUID: a copied model has the same GUIDs. */
const idOf = (el) => (el.tm ? `${el.tm}\u0000${el.guid}` : el.guid);

function indexByGuid(elements) {
  const map = new Map();
  let duplicates = 0;
  elements.forEach((el, i) => {
    const id = idOf(el);
    if (map.has(id)) duplicates++;
    else map.set(id, i);
  });
  return { map, duplicates };
}

/**
 * The same link file can be placed several times in one model. Its elements then have the same GUID in every placement, and
 * the add-in gives the plain GUID to the first placement only (the others get "GUID|link name"). When the first placement is
 * removed, the next one inherits the plain GUID. So where both snapshots know the placement (`lk`, UniqueId of the link), an
 * element is paired inside its own placement first; the GUID alone pairs what is left (a link that was attached again).
 */
function pairByPlacement(elsA, elsB, mapA, mapB) {
  const ofB = new Map(), usedA = new Set();
  const keyed = (els, map) => {
    const m = new Map();
    for (const i of map.values()) {
      const e = els[i];
      if (!e.lk || !e.guid) continue;
      const k = `${e.tm || ''}\u0000${e.lk}\u0000${e.guid.split('|')[0]}`;
      m.set(k, m.has(k) ? -1 : i);
    }
    return m;
  };
  const ka = keyed(elsA, mapA);
  if (ka.size) for (const [k, b] of keyed(elsB, mapB)) {
    const a = ka.get(k) ?? -1;
    if (a >= 0 && b >= 0) { ofB.set(b, a); usedA.add(a); }
  }
  return { ofB, usedA };
}

/**
 * Snapshot elements left without a partner by GUID. The add-in adds the link name to a GUID that occurs in two models of
 * one snapshot (a model copied from another), so the same element can carry a longer GUID in one snapshot than in the
 * other. The same model + Revit UniqueId, once on each side, is the same element.
 */
function pairByUid(elsA, elsB, mapA, mapB) {
  const ofB = new Map(), usedA = new Set();
  const left = (els, map, other) => {
    const m = new Map();
    for (const [guid, i] of map) {
      const uid = els[i].uid;
      if (!uid || other.has(guid)) continue;
      const k = `${String(els[i]._src?.link || '').split(' : ')[0].trim().toLowerCase()}|${uid}`;
      m.set(k, m.has(k) ? -1 : i);
    }
    return m;
  };
  const la = left(elsA, mapA, mapB);
  if (la.size) for (const [k, b] of left(elsB, mapB, mapA)) {
    const a = la.get(k) ?? -1;
    if (a >= 0 && b >= 0) { ofB.set(b, a); usedA.add(a); }
  }
  return { ofB, usedA };
}

// ---------------------------------------------------------------------------------------------- the shapes themselves
const SHAPE_MAX_TRIS = 100000; // larger ones are fences and terrain drawn with panels or a coarser net: not exact enough
const SHAPE_BUDGET_MS = 10000; // for all elements together; measured shapes are remembered, so the next run goes on from here
const measured = new WeakMap(); // old element -> WeakMap(new element -> mm)

/** The shape as the snapshot has it: whole millimetres from the corner of its box. Null when it was scanned as a box. */
function snapshotShape(el) {
  const e = el._src;
  if (el.tbOnly) return null; // the mesh of a turned box is a stand-in
  return e?.mv?.length && e.mi?.length ? { v: e.mv, i: e.mi, off: [el.bboxMm[0], el.bboxMm[1], el.bboxMm[2]], k: 1 } : null;
}

/** mm between the shapes of two elements, null when one of them has no shape (or time is up). */
function shapeGap(ea, eb, ctx) {
  let m = measured.get(ea);
  const known = m?.get(eb);
  if (known !== undefined) return known;
  if (ctx.spent > SHAPE_BUDGET_MS) { ctx.skipped++; return null; }
  const a = snapshotShape(ea) || ctx.shapeOf?.('A', ea), b = a && (snapshotShape(eb) || ctx.shapeOf?.('B', eb));
  if (!a || !b) { if (ea.hasMesh !== eb.hasMesh || ea._src?.nm || eb._src?.nm) ctx.noShape++; return null; } // scanned with 3D on one side only
  if (a.i.length > SHAPE_MAX_TRIS * 3 || b.i.length > SHAPE_MAX_TRIS * 3) { ctx.tooBig.push(eb.name); return null; }
  const t = performance.now();
  const d = shapeDistance(a, b, 1);
  ctx.spent += performance.now() - t;
  if (!m) measured.set(ea, m = new WeakMap());
  m.set(eb, d);
  return d;
}

// ---------------------------------------------------------------------------------------------- redrawn elements
const partKey = (el) => `${el.tm || String(el._src?.link || '').split(' : ')[0].trim().toLowerCase()}|${el.ifcType}`;
const MAX_CORNER = 500; // mm

/** The two boxes to compare. Turned models, one of them scanned without 3D: in the element's own directions, see turner() in snapshot.js. */
const boxesOf = (ea, eb) => (ea.tb && eb.tb && (ea.tbOnly || eb.tbOnly) ? [ea.tb, eb.tb] : [ea.bboxMm, eb.bboxMm]);

/** How badly `eb` fits the place of the deleted `ea`; Infinity = it is another element. */
function misfit(ea, eb, tol) {
  const [p, q] = boxesOf(ea, eb);
  let far = 0, longest = 0, sum = 0;
  for (let a = 0; a < 3; a++) {
    const la = p[a + 3] - p[a], lb = q[a + 3] - q[a], d0 = Math.abs(p[a] - q[a]), d1 = Math.abs(p[a + 3] - q[a + 3]);
    longest = Math.max(longest, la, lb); far = Math.max(far, d0, d1); sum += d0 + d1;
    // side by side is not the same place: the layers of a wall finish are a few millimetres apart
    const both = Math.min(p[a + 3], q[a + 3]) - Math.max(p[a], q[a]);
    if (Math.max(la, lb) > 1 ? both < 0.5 * Math.max(la, lb) : d0 > Math.max(tol, 1)) return Infinity;
  }
  if (!(far <= Math.max(tol, Math.min(MAX_CORNER, Math.max(50, 0.05 * longest))))) return Infinity;
  if (ea.volume > 0 && eb.volume > 0 && Math.max(ea.volume, eb.volume) > 2 * Math.min(ea.volume, eb.volume)) return Infinity;
  return sum + (ea.name === eb.name ? 0 : 200);
}

/**
 * Elements that were deleted and drawn again in the same place get a new GUID, so they look like one deleted and one added
 * element. Pairs them: same model, same category, nearly the same box (and shape, when both have one).
 * @returns Map(index in B -> index in A)
 */
function pairRedrawn(elsA, elsB, goneA, newB, tol, gap) {
  const byPart = new Map(), found = [];
  for (const a of goneA) { if (!elsA[a].bboxMm.every(Number.isFinite)) continue; const k = partKey(elsA[a]); if (!byPart.has(k)) byPart.set(k, []); byPart.get(k).push(a); }
  for (const l of byPart.values()) l.sort((x, y) => elsA[x].bboxMm[0] - elsA[y].bboxMm[0]);
  const reach = Math.max(tol, MAX_CORNER);
  for (const b of newB) {
    const l = byPart.get(partKey(elsB[b])), x = elsB[b].bboxMm[0];
    if (!l) continue;
    let lo = 0, hi = l.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (elsA[l[m]].bboxMm[0] < x - reach) lo = m + 1; else hi = m; }
    for (; lo < l.length && elsA[l[lo]].bboxMm[0] <= x + reach; lo++) {
      const cost = misfit(elsA[l[lo]], elsB[b], tol);
      if (cost < Infinity) found.push([cost, b, l[lo]]);
    }
  }
  found.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
  const ofB = new Map(), used = new Set();
  for (const [, b, a] of found) {
    if (ofB.has(b) || used.has(a)) continue;
    // two crossing diagonal walls have the same box: only the shapes tell them apart
    const d = gap(elsA[a], elsB[b]), p = elsA[a].bboxMm;
    if (d != null && d > Math.max(tol, 100, 0.1 * Math.max(p[3] - p[0], p[4] - p[1], p[5] - p[2]))) continue;
    ofB.set(b, a); used.add(a);
  }
  return ofB;
}

const collator = new Intl.Collator('en', { numeric: true }); // one collator: many times faster than localeCompare per pair
const byText = (a, b) => (a === b ? 0 : collator.compare(a, b));

/**
 * @param {Array} elsA elements of the old model (from ifc-core.js)
 * @param {Array} elsB elements of the new model
 * @param {{toleranceMm:number, exclude:RegExp[], shapeOf?:Function, shapeFloorMm?:number}} opts
 *   shapeOf(side, element) gives the shape of an element that is not from a snapshot (see shape-diff.js)
 *   shapeFloorMm: shapes closer than this are the same, whatever the tolerance (how exact the shapes are)
 */
export function compareModels(elsA, elsB, opts = {}) {
  const tol = opts.toleranceMm ?? 5;
  const exclude = opts.exclude || [];
  const excluded = (k) => exclude.some((r) => r.test(k));
  const ctx = { shapeOf: opts.shapeOf, spent: 0, skipped: 0, noShape: 0, tooBig: [] };
  const gap = (ea, eb) => shapeGap(ea, eb, ctx);
  const shapeTol = Math.max(tol, opts.shapeFloorMm ?? 5);

  const ia = indexByGuid(elsA);
  const ib = indexByGuid(elsB);
  const items = [];
  const having = new Map(); // parameter -> compared elements that have it
  const params = new Map(); // the same with the ignored ones, for Settings: parameter -> { having, changed }
  const count = (k, changed) => {
    let c = params.get(k);
    if (!c) params.set(k, c = { having: 0, changed: 0 });
    c.having++;
    if (changed) c.changed++;
  };

  const push = (guid, status, a, b, extra = {}) => {
    const ea = a >= 0 ? elsA[a] : null;
    const eb = b >= 0 ? elsB[b] : null;
    const main = status === 'deleted' ? ea : eb;
    items.push({
      guid,
      status,
      ia: a,
      ib: b,
      name: main.name,
      ifcType: main.ifcType,
      storey: main.storey,
      tag: main.tag || (ea && ea.tag) || '',
      bboxMm: main.bboxMm,
      deltaMm: null,
      changedKeys: [],
      geomReasons: [],
      ...extra,
      searchText: `${main.name} ${guid} ${main.tag} ${main.ifcType} ${main.storey} ${main.props.Type || ''}${extra.oldTag ? ` ${extra.oldTag} ${extra.oldGuid}` : ''}`.toLowerCase()
    });
  };

  const placed = pairByPlacement(elsA, elsB, ia.map, ib.map);
  const left = (map, used) => (used.size ? new Map([...map].filter(([, i]) => !used.has(i))) : map);
  const restA = left(ia.map, placed.usedA), restB = left(ib.map, placed.ofB);
  const again = pairByUid(elsA, elsB, restA, restB);
  const pairs = [], newB = [];
  for (const [id, b] of ib.map) {
    const a = placed.ofB.get(b) ?? restA.get(id) ?? again.ofB.get(b) ?? -1;
    if (a < 0) newB.push(b); else pairs.push([a, b, false]);
  }
  const goneA = [];
  for (const [id, a] of restA) if (!restB.has(id) && !again.usedA.has(a)) goneA.push(a);
  // the coordinates of a snapshot and an IFC file differ, so nothing can be said about places
  const redrawn = opts.skipGeometry || !newB.length || !goneA.length ? new Map() : pairRedrawn(elsA, elsB, goneA, newB, tol, gap);
  for (const b of newB) if (redrawn.has(b)) pairs.push([redrawn.get(b), b, true]); else push(elsB[b].guid, 'added', -1, b);
  const redrawnA = new Set(redrawn.values());
  for (const a of goneA) if (!redrawnA.has(a)) push(elsA[a].guid, 'deleted', a, -1);

  for (const [a, b, isRedrawn] of pairs) {
    const guid = elsB[b].guid;
    const ea = elsA[a];
    const eb = elsB[b];
    if (ea === eb) { push(guid, 'unchanged', a, b, { deltaMm: { x: 0, y: 0, z: 0, dist: 0, bboxDiff: 0 } }); continue; } // View mode: one model

    // ---- geometry
    const reasons = [];
    let bboxDiff = 0;
    const [boxA, boxB] = boxesOf(ea, eb);
    for (let k = 0; k < 6; k++) bboxDiff = Math.max(bboxDiff, Math.abs(boxA[k] - boxB[k]));
    // skipGeometry: one side is a Revit snapshot and the other an IFC file (different coordinates)
    if (!opts.skipGeometry) {
      if (bboxDiff > tol) reasons.push('bbox');
      const dA = Math.abs(ea.area - eb.area);
      if (dA > AREA_ABS && dA > AREA_REL * Math.max(ea.area, eb.area)) reasons.push('area');
      const dV = Math.abs(ea.volume - eb.volume);
      if (dV > VOL_ABS && dV > VOL_REL * Math.max(ea.volume, eb.volume)) reasons.push('volume');
    }
    // same box, area and volume: an opening can still have moved inside it
    let shapeMm = 0;
    const change = reasons.includes('bbox') || isRedrawn ? boxChange(boxA, boxB, tol) : null;
    if (!opts.skipGeometry && (!reasons.length || isRedrawn)) {
      shapeMm = gap(ea, eb) || 0;
      if (shapeMm > shapeTol) reasons.push('shape'); else shapeMm = 0;
    }

    const ca = center(boxA);
    const cb = center(boxB);
    const dx = cb[0] - ca[0], dy = cb[1] - ca[1], dz = cb[2] - ca[2];
    const deltaMm = { x: dx, y: dy, z: dz, dist: Math.hypot(dx, dy, dz), bboxDiff };

    // ---- data
    const changedKeys = [];
    const pa = ea.props, pb = eb.props; // once per element: a snapshot element puts its parameters together on every request
    const keys = new Set([...Object.keys(pa), ...Object.keys(pb)]);
    for (const k of keys) {
      if (NEW_KEYS.has(k) && (pa[k] === undefined || pb[k] === undefined)) continue;
      const changed = !sameValue(pa[k], pb[k]);
      count(k, changed);
      if (excluded(k)) continue;
      having.set(k, (having.get(k) || 0) + 1);
      if (changed) changedKeys.push(k);
    }
    count('IfcClass', ea.ifcType !== eb.ifcType);
    if (ea.ifcType !== eb.ifcType && !excluded('IfcClass')) changedKeys.unshift('IfcClass');
    // a room has a parameter Name of its own: that one is compared above
    if (pa.Name === undefined && pb.Name === undefined) count('Name', ea.name !== eb.name);
    if (ea.name !== eb.name && !excluded('Name') && pa.Name === undefined && pb.Name === undefined) changedKeys.unshift('Name');
    if (!ea._src && !eb._src && pa.Storey === undefined && pb.Storey === undefined) count('Storey', ea.storey !== eb.storey);
    if (ea.storey !== eb.storey && !ea._src && !eb._src && !excluded('Storey') && !changedKeys.includes('Storey')) { // a snapshot has the level as a parameter
      having.set('Storey', (having.get('Storey') || 0) + 1);
      changedKeys.push('Storey');
    }
    changedKeys.sort((x, y) => (x === 'Name' ? -1 : y === 'Name' ? 1 : x.localeCompare(y)));

    const status = isRedrawn ? 'replaced' : reasons.length ? 'mod_geom' : changedKeys.length ? 'mod_param' : 'unchanged';
    push(guid, status, a, b, { deltaMm, changedKeys, geomReasons: reasons, shapeMm, ...(change || null), ...(isRedrawn ? { oldGuid: ea.guid, oldTag: ea.tag } : ea.guid !== guid ? { guidA: ea.guid } : null) });
  }

  items.sort((x, y) =>
    PRIORITY[x.status] - PRIORITY[y.status] ||
    byText(x.storey, y.storey) ||
    byText(x.name, y.name));

  return { items, having, params, shapesSkipped: ctx.skipped, shapesMissing: ctx.noShape, shapesTooBig: ctx.tooBig, duplicates: { A: ia.duplicates, B: ib.duplicates } };
}

/** Values that the add-in writes since 2.14.3. A snapshot of an older add-in does not have them: that is not a change. */
const NEW_KEYS = new Set(['Hand Flipped', 'Facing Flipped']);

/**
 * What happened to the box of an element: { change: 'moved' | 'size' | 'turned' | 'both', sizeMm }.
 * 'size': longer, shorter, thicker... in the same place (one end stays, or it grew evenly); 'turned': length and width swapped.
 */
export function boxChange(p, q, tol) {
  const len = (b) => [0, 1, 2].map((a) => b[a + 3] - b[a]);
  const la = len(p), lb = len(q), d = la.map((v, a) => Math.abs(v - lb[a])), sizeMm = Math.max(...d);
  if (sizeMm <= tol) return { change: 'moved', sizeMm: 0 };
  const shift = la.map((_, a) => Math.abs((q[a] + q[a + 3] - p[a] - p[a + 3]) / 2));
  if (Math.abs(la[0] - lb[1]) <= tol && Math.abs(la[1] - lb[0]) <= tol && d[2] <= tol && Math.max(...shift) <= tol) return { change: 'turned', sizeMm };
  const stays = [0, 1, 2].every((a) => shift[a] <= tol || (d[a] > tol && Math.min(Math.abs(p[a] - q[a]), Math.abs(p[a + 3] - q[a + 3])) <= tol));
  return { change: stays ? 'size' : 'both', sizeMm };
}

/** The value of a parameter as it is compared: some of them belong to the element itself, not to its parameters. */
export function paramOf(el, k) {
  if (!el) return undefined;
  if (k === 'Name') return el.props.Name ?? el.name;
  if (k === 'IfcClass') return el.ifcType;
  return el.props[k] ?? (k === 'Storey' ? el.storey : undefined);
}

// Parameters that say who saved or exported a file and when, not what the element is
const BOOKKEEPING = /(^|[.\] ])(edited by|(last )?(saved|modified|changed|updated) (by|on|at|date|time)|(export|creation|save) ?(date|time)|time ?stamp|ifc ?guid)$/i;

/**
 * Parameters that changed on many elements at once (a renamed workset, a value filled in for the whole project, a save date).
 * They bury the few real changes under thousands of rows, so the user is offered to ignore them. This only counts and shows
 * examples: whether such a change matters is for the user to say.
 * Returns [{ key, changed, having, share, alone, values, from, to, bookkeeping }], most effect first.
 */
export function suggestNoise(res, elsA, elsB, { minCount = 10, minShare = 0.2 } = {}) {
  const by = new Map();
  let nParam = 0;
  for (const it of res.items) {
    if (it.status === 'mod_param') nParam++;
    for (const k of it.changedKeys) {
      if (k === 'Name' || k === 'IfcClass') continue; // what the element is
      let s = by.get(k);
      if (!s) by.set(k, s = { key: k, changed: 0, param: 0, alone: 0, items: [] });
      s.changed++;
      if (it.status !== 'mod_param') continue; // with a geometry change the element stays in the list anyway
      s.param++;
      if (it.changedKeys.length === 1) s.alone++;
      if (s.items.length < 200) s.items.push(it);
    }
  }
  const out = [];
  for (const s of by.values()) {
    const having = res.having?.get(s.key) || s.changed, share = s.changed / having;
    const bookkeeping = BOOKKEEPING.test(s.key);
    if (!s.param || !(bookkeeping || (s.param >= Math.max(minCount, 0.1 * nParam) && share >= minShare))) continue;
    const seen = new Map();
    for (const it of s.items) {
      const a = paramOf(elsA[it.ia], s.key), b = paramOf(elsB[it.ib], s.key);
      const id = JSON.stringify([a ?? null, b ?? null]);
      seen.set(id, (seen.get(id) || 0) + 1);
    }
    const [from, to] = JSON.parse([...seen].sort((x, y) => y[1] - x[1])[0][0]);
    const cut = (v) => { const t = String(v ?? ''); return t.length > 60 ? t.slice(0, 57) + '...' : t; };
    out.push({ key: s.key, changed: s.changed, having, share, alone: s.alone, values: seen.size, from: cut(from), to: cut(to), bookkeeping });
  }
  return out.sort((x, y) => y.alone - x.alone || y.changed - x.changed).slice(0, 30);
}

function center(b) {
  return [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
}

/**
 * Unchanged, compact elements spread over the whole model. Revit matches them by GUID to measure the
 * exact IFC -> Revit transform (whatever coordinate option was used for the export).
 */
export function pickAnchors(items, count = 40) {
  const size = ({ bboxMm: b }) => Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  const all = items.filter((it) => {
    if (it.status !== 'unchanged' || it.tf || !it.guid || it.guid.startsWith('NO_GUID')) return false; // tf: an element of another Revit file (Team view)
    return size(it) > 50;
  });
  // small elements first: the box of a long one can differ between an IFC file and Revit. A model of long pipes has no others.
  const small = all.filter((it) => size(it) < 6000), few = Math.min(10, count);
  const pool = small.length >= few ? small : [...small, ...all.filter((it) => size(it) >= 6000).sort((a, b) => size(a) - size(b)).slice(0, few - small.length)];
  if (!pool.length) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const it of pool) {
    const [x, y] = center(it.bboxMm);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  // one per cell of a 7 x 7 grid first, so the anchors cover the whole footprint
  const N = 7;
  const cells = new Map();
  for (const it of pool) {
    const [x, y] = center(it.bboxMm);
    const cx = Math.min(N - 1, Math.floor(((x - minX) / ((maxX - minX) || 1)) * N));
    const cy = Math.min(N - 1, Math.floor(((y - minY) / ((maxY - minY) || 1)) * N));
    const key = cx * N + cy;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(it);
  }
  const chosen = [];
  const lists = [...cells.values()];
  for (let round = 0; chosen.length < count && round < 50; round++) {
    let added = false;
    for (const l of lists) {
      if (round < l.length && chosen.length < count) {
        chosen.push(l[Math.floor((round * 7919) % l.length)]);
        added = true;
      }
    }
    if (!added) break;
  }
  const seen = new Set();
  return chosen.filter((it) => !seen.has(it.guid) && seen.add(it.guid)).map(anchorOf);
}

/** tag (ElementId) and uniqueId let the add-in find the element directly instead of reading the whole model first. */
function anchorOf(it) {
  const c = center(it.bboxMm);
  return { globalId: it.guid, tag: it.tag || undefined, uniqueId: it.uid || undefined, linkUid: it.lk || undefined, centerMm: { x: c[0], y: c[1], z: c[2] } };
}

const anchorsKnown = new WeakMap(); // elements of a model -> { each, list }
/**
 * Anchors for several models that are shown together (Clash). Any one of them can be the file that is open in Revit, and
 * its own elements alone tell where it lies, so every model gets its share however small it is.
 * @param models [[element]]  @param own elements that are sent to Revit: always anchors, however large they are
 */
export function anchorsOfModels(models, own = [], count = 40) {
  // the middle of a turned box is the turned middle of the box in Revit; that of the box around the turned shape is not
  const item = (e) => ({ guid: e.guid, tag: e.tag, uid: e.uid, lk: e.lk, tf: e.tf, bboxMm: e.tb || e.bboxMm, status: 'unchanged' });
  const each = Math.max(10, Math.floor(count / (models.length || 1))), key = (a) => `${a.globalId}|${a.uniqueId || ''}|${a.centerMm.x},${a.centerMm.y},${a.centerMm.z}`;
  const out = new Map();
  for (const e of own) if (e.guid && !e.guid.startsWith('NO_GUID') && !e.tf) { const a = anchorOf(item(e)); out.set(key(a), a); }
  for (const els of models) {
    let known = anchorsKnown.get(els); // a model can have hundreds of thousands of elements
    if (known?.each !== each) anchorsKnown.set(els, known = { each, list: pickAnchors(els.map(item), each) });
    for (const a of known.list) out.set(key(a), a);
  }
  return [...out.values()];
}
