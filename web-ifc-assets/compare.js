// Model Compare - comparison of two parsed IFC models (pure functions, no DOM; tested in Node).

export const STATUS_ORDER = ['mod_geom', 'added', 'deleted', 'mod_param', 'unchanged'];
const PRIORITY = { mod_geom: 0, added: 1, deleted: 2, mod_param: 3, unchanged: 4 };

// Geometry fingerprint tolerances (relative + absolute floor) for surface area and volume
const AREA_REL = 0.002;
const AREA_ABS = 0.005;   // m2
const VOL_REL = 0.002;
const VOL_ABS = 0.0005;   // m3

/** Numbers equal within 1e-6 relative (Revit writes 3069.9999999980523 for 3070), else exact text. */
export function sameValue(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const na = Number(a);
  const nb = Number(b);
  if (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
    return Math.abs(na - nb) <= Math.max(1e-6, 1e-6 * Math.max(Math.abs(na), Math.abs(nb)));
  }
  return String(a).trim() === String(b).trim();
}

function indexByGuid(elements) {
  const map = new Map();
  let duplicates = 0;
  elements.forEach((el, i) => {
    if (map.has(el.guid)) duplicates++;
    else map.set(el.guid, i);
  });
  return { map, duplicates };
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

const collator = new Intl.Collator('en', { numeric: true }); // one collator: many times faster than localeCompare per pair
const byText = (a, b) => (a === b ? 0 : collator.compare(a, b));

/**
 * @param {Array} elsA elements of the old model (from ifc-core.js)
 * @param {Array} elsB elements of the new model
 * @param {{toleranceMm:number, exclude:RegExp[]}} opts
 */
export function compareModels(elsA, elsB, opts = {}) {
  const tol = opts.toleranceMm ?? 5;
  const exclude = opts.exclude || [];
  const excluded = (k) => exclude.some((r) => r.test(k));

  const ia = indexByGuid(elsA);
  const ib = indexByGuid(elsB);
  const items = [];
  const having = new Map(); // parameter -> compared elements that have it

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
      searchText: `${main.name} ${guid} ${main.tag} ${main.ifcType} ${main.storey} ${main.props.Type || ''}`.toLowerCase()
    });
  };

  const again = pairByUid(elsA, elsB, ia.map, ib.map);
  for (const [guid, b] of ib.map) {
    const a = ia.map.has(guid) ? ia.map.get(guid) : again.ofB.get(b) ?? -1;
    if (a < 0) {
      push(guid, 'added', -1, b);
      continue;
    }
    const ea = elsA[a];
    const eb = elsB[b];
    if (ea === eb) { push(guid, 'unchanged', a, b, { deltaMm: { x: 0, y: 0, z: 0, dist: 0, bboxDiff: 0 } }); continue; } // View mode: one model

    // ---- geometry
    const reasons = [];
    let bboxDiff = 0;
    for (let k = 0; k < 6; k++) bboxDiff = Math.max(bboxDiff, Math.abs(ea.bboxMm[k] - eb.bboxMm[k]));
    // skipGeometry: one side is a Revit snapshot and the other an IFC file (different coordinates)
    if (!opts.skipGeometry) {
      if (bboxDiff > tol) reasons.push('bbox');
      const dA = Math.abs(ea.area - eb.area);
      if (dA > AREA_ABS && dA > AREA_REL * Math.max(ea.area, eb.area)) reasons.push('area');
      const dV = Math.abs(ea.volume - eb.volume);
      if (dV > VOL_ABS && dV > VOL_REL * Math.max(ea.volume, eb.volume)) reasons.push('volume');
    }

    const ca = center(ea.bboxMm);
    const cb = center(eb.bboxMm);
    const dx = cb[0] - ca[0], dy = cb[1] - ca[1], dz = cb[2] - ca[2];
    const deltaMm = { x: dx, y: dy, z: dz, dist: Math.hypot(dx, dy, dz), bboxDiff };

    // ---- data
    const changedKeys = [];
    const pa = ea.props, pb = eb.props; // once per element: a snapshot element puts its parameters together on every request
    const keys = new Set([...Object.keys(pa), ...Object.keys(pb)]);
    for (const k of keys) {
      if (excluded(k)) continue;
      having.set(k, (having.get(k) || 0) + 1);
      if (!sameValue(pa[k], pb[k])) changedKeys.push(k);
    }
    if (ea.ifcType !== eb.ifcType && !excluded('IfcClass')) changedKeys.unshift('IfcClass');
    if (ea.name !== eb.name && !excluded('Name')) changedKeys.unshift('Name');
    changedKeys.sort((x, y) => (x === 'Name' ? -1 : y === 'Name' ? 1 : x.localeCompare(y)));

    const status = reasons.length ? 'mod_geom' : changedKeys.length ? 'mod_param' : 'unchanged';
    push(guid, status, a, b, { deltaMm, changedKeys, geomReasons: reasons });
  }
  for (const [guid, a] of ia.map) {
    if (!ib.map.has(guid) && !again.usedA.has(a)) push(guid, 'deleted', a, -1);
  }

  items.sort((x, y) =>
    PRIORITY[x.status] - PRIORITY[y.status] ||
    byText(x.storey, y.storey) ||
    byText(x.name, y.name));

  return { items, having, duplicates: { A: ia.duplicates, B: ib.duplicates } };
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
      const a = elsA[it.ia].props[s.key], b = elsB[it.ib].props[s.key];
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
  const pool = items.filter((it) => {
    if (it.status !== 'unchanged' || !it.guid || it.guid.startsWith('NO_GUID')) return false;
    const b = it.bboxMm;
    const diag = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
    return diag > 50 && diag < 6000;
  });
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
  return chosen.filter((it) => !seen.has(it.guid) && seen.add(it.guid)).map((it) => {
    const c = center(it.bboxMm);
    // tag (ElementId) and uniqueId let the add-in find the element directly instead of reading the whole model first
    return { globalId: it.guid, tag: it.tag || undefined, uniqueId: it.uid || undefined, linkUid: it.lk || undefined, centerMm: { x: c[0], y: c[1], z: c[2] } };
  });
}
