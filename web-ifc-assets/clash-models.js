// Model Compare - which models are inside an open file, and the discipline each one belongs to in Clash.
// One open file can hold several models: a snapshot with its links, a Team view, a comparison of several models, several
// IFC files. Clash must get them one by one, or a discipline would hold every other discipline too.
// Pure functions (no DOM), tested in Node.
import { disciplineOf } from './vistree.js';
import { ignoreSet } from './clash-engine.js';

/** "ARC_A.rvt : 43 : location Site (2)" -> "ARC_A"; the parts of "Project › ARC_A" are cleaned one by one. */
export function cleanName(s) {
  return String(s || '').split(' \u203a ').map((p) => p.split(' : ')[0].replace(/\s*\(\d+\)\s*$/, '').replace(/\.rvt$/i, '').trim()).filter(Boolean).join(' \u203a ');
}
/** The same model whatever file it was found in: a link of "Project" and the model scanned on its own have one key. */
export const modelKey = (s) => cleanName(s).split(' \u203a ').pop().toLowerCase();

const NAME = {
  ARC: /^(ARC|ARCH|ARCHI|ARCHITECT|ARCHITECTURE|ARCHITECTURAL)$/,
  CST: /^(CST|STR|STRU|STRUC|STRUCT|STRUCTURE|STRUCTURAL|CNS|CIV|CIVIL)$/,
  MEP: /^(MEP|MNE|MECH|MECHANICAL|ELEC|ELECT|ELECTRICAL|PLUMB|PLUMBING|PLB|ACMV|HVAC|MVAC|SANITARY|SPRINKLERS?)$/
};
// short codes that can also mean something else: only used when no clear word is in the name
const SHORT = { ARC: /^(AR|KT)$/, CST: /^(CS|KC)$/, MEP: /^(ME|ELE|ELV|FP|SAN)$/ };

/** Discipline said by a model name ("PRJ_XYZ_CST_B" -> CST), or '' when it says none or more than one. */
export function disciplineOfName(name) {
  const own = String(name || '').split(' \u203a ').pop().toUpperCase().replace(/\bC\s*&\s*S\b/g, ' CST ').replace(/\bM\s*&\s*E\b/g, ' MEP ');
  const words = own.split(/[^A-Z]+/).filter(Boolean);
  for (const set of [NAME, SHORT]) {
    const hit = Object.keys(set).filter((d) => words.some((w) => set[d].test(w)));
    if (hit.length) return hit.length === 1 ? hit[0] : '';
  }
  return '';
}

/** Discipline by what is in the model: cats = Map(category -> count). */
export function disciplineOfContents(cats) {
  let arc = 0, cst = 0, mep = 0, site = 0;
  for (const [c, n] of cats) {
    const d = disciplineOf(c);
    if (d === 'Structure') cst += n; else if (d === 'Site') site += n; else if (d === 'Architecture') arc += n; else if (d !== 'Helpers') mep += n;
  }
  const all = arc + cst + mep;
  if (!all) return site ? 'CST' : 'Other'; // terrain and roads only: civil
  if (mep >= 0.3 * all) return 'MEP'; // the rest is supports and generic models; ARC and CST models hold only a few fixtures
  return cst > arc ? 'CST' : 'ARC';
}

/**
 * The models inside one open file.
 * @param elements [{ tm?, _src?: { link? }, ifcType }]
 * @param host  name of the file's own model
 * @param known { modelKey: discipline } what the user chose before
 * @returns [{ id, key, name, disc, count }] biggest first. id: what partOf() gives for its elements
 */
export function splitModels(elements, host, known = {}) {
  const parts = new Map();
  for (const e of elements) {
    const id = partOf(e);
    let p = parts.get(id);
    if (!p) parts.set(id, p = { id, name: id || cleanName(host) || 'Model', count: 0, cats: new Map() });
    p.count++;
    if (e.st) p.st = true; // structure-walls.js found a structural model
    p.cats.set(e.ifcType, (p.cats.get(e.ifcType) || 0) + 1);
  }
  return [...parts.values()].sort((a, b) => b.count - a.count).map(({ cats, st, ...p }) => {
    const key = modelKey(p.name);
    return { ...p, key, disc: known[key] || disciplineOfName(p.name) || (st ? 'CST' : disciplineOfContents(cats)) };
  });
}
/** The model an element is from, '' = the file's own model. */
export function partOf(e) { return cleanName(e._src?.link || e.tm || ''); }

/**
 * Names for a narrow table: the longest run of words that every name has ("ZZ_ZZ_M3_W_0001") becomes "…".
 * @returns Map(name -> short name); the names stay as they are when that would not tell them apart
 */
export function shortNames(names) {
  const list = [...new Set(names)], same = new Map(list.map((n) => [n, n]));
  if (list.length < 2) return same;
  const words = list.map((n) => n.split('_')), first = words[0];
  for (let len = first.length - 1; len >= 3; len--) for (let i = 0; i + len <= first.length; i++) {
    const run = `_${first.slice(i, i + len).join('_')}_`;
    if (!words.every((w) => `_${w.join('_')}_`.includes(run))) continue;
    const out = list.map((n) => `_${n}_`.replace(run, '_\u2026_').slice(1, -1));
    if (new Set(out).size === list.length && out.every((n) => n !== '\u2026')) return new Map(list.map((n, k) => [n, out[k]]));
  }
  return same;
}

/**
 * Clashes of an earlier run that are really solved: keys of `db` that are not in `seen`.
 * A clash that is only not visible now keeps its status: one of its two models is not loaded, or the test now leaves it out
 * (a larger tolerance, a smaller clearance, a longer ignore list).
 * @param db { key: { info: { test, kind, distMm, a: { guid, ifcType, model }, b } } }  @param tests the tests that ran
 * @param guids Set of the element ids in the loaded models  @param names their names
 */
export function goneClashes(db, seen, tests, guids, names = []) {
  const byId = new Map(tests.map((t) => [t.id, { ...t, skip: ignoreSet(t.ignore) }]));
  // A file is known by its elements, whatever its name (MEP_rev2.ifc is the same model as MEP_rev1.ifc), or else by its name.
  const plain = (n) => modelKey(String(n).split(' \u00b7 ')[0]);
  const loaded = new Set(names.map(plain));
  const here = { ids: new Set(), has: (n) => here.ids.has(n) || loaded.has(plain(n)) };
  for (const r of Object.values(db)) for (const s of r.info ? [r.info.a, r.info.b] : []) if (guids.has(s.guid)) here.ids.add(s.model);
  const out = [];
  for (const [k, r] of Object.entries(db)) {
    const i = r.info, t = i && byId.get(i.test);
    if (!t || seen.has(k)) continue;
    const a = guids.has(i.a.guid), b = guids.has(i.b.guid);
    if (!a && !b) continue; // another project
    if (!(a || here.has(i.a.model)) || !(b || here.has(i.b.model))) continue;
    if (t.skip.has(i.a.ifcType) || t.skip.has(i.b.ifcType)) continue;
    if (i.kind === 'Clearance' ? i.distMm >= t.clearMm : -i.distMm < t.tolMm) continue;
    out.push(k);
  }
  return out;
}
