// Model Compare - what a comparison covers: one model, several models, or the whole project.
// Every model is compared only with its own older version. Pure functions (no DOM), tested in Node.
import { linkKey } from './snapshot.js';

const nameKey = (s) => linkKey(s).replace(/\.rvt$/, '');
const cleanLink = (n) => String(n || '').replace(/\s*\(\d+\)\s*$/, '').split(' : ')[0].replace(/\.rvt$/i, '').trim();

/**
 * The models of a project that have scans: every model itself (scans with "this model" ticked) and every linked model.
 * A link that is also a model of its own in this project, or a link of two models, is listed once: where it has an older
 * version to compare with, else its own scans, else the newest scan.
 * @param P project of groupSnapshots()
 * @returns [{ key, label, sub, model, onlyKey, versions (newest first), isCurrent, ofCurrent }]
 */
export function scanUnits(P) {
  const own = [], links = new Map(); // link name -> units
  for (const m of P.models) {
    const host = m.versions.filter((v) => !v.skippedHost);
    if (host.length) own.push({ key: m.key + '|host', label: m.label, sub: '', model: m, onlyKey: null, versions: host, isCurrent: !!m.isCurrent, ofCurrent: false });
    const mine = new Map();
    for (const v of m.versions) for (const l of v.links || []) {
      const k = linkKey(l);
      if (!mine.has(k)) mine.set(k, { key: `${m.key}|link:${k}`, label: cleanLink(l), sub: 'link of ' + m.label, model: m, onlyKey: k, versions: [], isCurrent: false, ofCurrent: !!m.isCurrent });
      const u = mine.get(k);
      if (u.versions[u.versions.length - 1] !== v) u.versions.push(v); // placed twice: two entries in one scan
    }
    for (const [k, u] of mine) { const n = nameKey(k); if (!links.has(n)) links.set(n, []); links.get(n).push(u); }
  }
  const drop = new Set(), out = [];
  const more = (u) => u.versions.length > 1;
  const at = (u) => Date.parse(u.versions[0]?.takenAt || '') || 0;
  for (const [n, list] of links) {
    const best = [...list].sort((a, b) => more(b) - more(a) || at(b) - at(a))[0];
    const o = own.find((u) => nameKey(u.model.label) === n || nameKey(u.versions[0].model) === n);
    if (o && (more(o) || !more(best))) continue;
    if (o) drop.add(o);
    out.push(best);
  }
  const first = (u) => (u.isCurrent ? 0 : u.ofCurrent ? 1 : 2);
  return [...own.filter((u) => !drop.has(u)), ...out].sort((a, b) => first(a) - first(b) || a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
}

/** The day a version was taken, on the clock of this computer like every time on the page: YYYY-MM-DD. */
const day = (v) => {
  const d = new Date(v.takenAt || '');
  return isNaN(d) ? String(v.takenAt || '').slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Old and new version of a unit.
 * @param date '' = the version before the newest one; 'YYYY-MM-DD' = the last version taken on or before that day
 * @param own  { a, b } versions (rel) chosen by hand
 * @returns { a, b, why } a is null when there is nothing to compare, `why` says so
 */
export function versionsFor(unit, date, own) {
  const vs = unit.versions, find = (rel) => vs.find((v) => v.rel === rel) || null;
  let b = (own?.b && find(own.b)) || vs[0] || null;
  let a = own?.a ? find(own.a) : null;
  if (!a) {
    const older = vs.slice(vs.indexOf(b) + 1);
    a = (date ? older.find((v) => day(v) <= date) : older[0]) || null;
    if (!a) {
      const why = vs.length < 2 ? 'Only 1 version, nothing to compare yet'
        : date && day(b) <= date ? 'No newer version after this day' : date ? 'No version from this day or earlier' : 'No older version than this one';
      return { a: null, b, why };
    }
  }
  if (a === b) return { a: null, b, why: 'Choose two different versions' };
  if (vs.indexOf(a) < vs.indexOf(b)) [a, b] = [b, a]; // chosen the wrong way round
  return { a, b, why: '' };
}

// ------------------------------------------------------------------------------------------------ IFC files
const MARK_WORD = /^(?:rev|r|v|ver|version)\d*[a-z]?$|^(?:old|new|final|copy|before|after|latest|current|previous|prev)$/;
// numbers that say which version it is: a date with or without a time, "rev 2", "(1)"
const DATE = /(?<!\d)(?:(?:19|20)\d\d([-_. ]?)(?:0[1-9]|1[0-2])\1(?:0[1-9]|[12]\d|3[01])|(?:0[1-9]|[12]\d|3[01])([-_. ]?)(?:0[1-9]|1[0-2])\2(?:19|20)\d\d|\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?:[-_. t]*\d\d[-_.:h]?\d\d(?:[-_.:]?\d\d)?)?(?!\d)/g;
const NUMBERED = /(?<![\p{L}\p{N}])(?:rev|r|v|ver|version|copy)[-_. ]+\d+(?![\p{L}\p{N}])|\(\d+\)/gu;
/** "PRJ_ARC_B_rev2 (1).ifc" -> { all: every word but the version, must: [prj, arc, b] } */
function words(name) {
  const split = (s) => s.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !MARK_WORD.test(w));
  const low = String(name).replace(/\.ifc$/i, '').toLowerCase();
  return { all: split(low), must: split(low.replace(DATE, ' ').replace(NUMBERED, ' ')).map((w) => (/^\d+$/.test(w) ? String(Number(w)) : w)) };
}

/**
 * Pairs old and new IFC files of the same model by name. Words for a revision or a date may differ; any other word may not,
 * so ARC is never paired with MEP, nor Tower_1 with Tower_2. Files without a partner stay alone (the user can choose one).
 * @returns [{ a: index in olds or -1, b: index in news or -1 }] in the order of the new files
 */
export function pairFiles(olds, news) {
  const A = olds.map(words), B = news.map(words), cand = [];
  A.forEach((x, i) => B.forEach((y, j) => {
    if ([...new Set(x.must)].sort().join() !== [...new Set(y.must)].sort().join()) return;
    const same = x.all.filter((w) => y.all.includes(w)).length;
    cand.push({ i, j, score: (olds[i] === news[j] ? 10 : 0) + (2 * same + 1) / (x.all.length + y.all.length + 1) });
  }));
  cand.sort((p, q) => q.score - p.score || p.i - q.i || p.j - q.j);
  const usedA = new Set(), ofB = new Map();
  for (const c of cand) if (!usedA.has(c.i) && !ofB.has(c.j)) { usedA.add(c.i); ofB.set(c.j, c.i); }
  return [...news.map((_, j) => ({ a: ofB.has(j) ? ofB.get(j) : -1, b: j })), ...olds.map((_, i) => i).filter((i) => !usedA.has(i)).map((i) => ({ a: i, b: -1 }))];
}

/** Name of a model from its file, unique in `used`. */
export function labelOf(name, used) {
  const base = String(name || 'Model').replace(/\.ifc$/i, '');
  let s = base;
  for (let n = 2; used.has(s); n++) s = `${base} (${n})`;
  used.add(s);
  return s;
}

// ------------------------------------------------------------------------------------------------ results
/** Changes per model: [{ name, added, deleted, mod_geom, replaced, mod_param, unchanged, total }] in the given order, then by name. */
export function countByModel(items, order = []) {
  const m = new Map();
  for (const it of items) {
    let r = m.get(it.model);
    if (!r) m.set(it.model, r = { name: it.model, added: 0, deleted: 0, mod_geom: 0, replaced: 0, mod_param: 0, unchanged: 0, total: 0 });
    r[it.status]++; r.total++;
  }
  const pos = (n) => { const i = order.indexOf(n); return i < 0 ? order.length : i; };
  return [...m.values()].sort((a, b) => pos(a.name) - pos(b.name) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}
