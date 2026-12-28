// Model Compare - Team view: which models of a project can be opened together, and which files that takes.
// Every model has one row: the models of the project themselves and every linked model inside their snapshots.
// Only what is ticked is read into the 3D view. Pure functions (no DOM), tested in Node.
import { linkKey } from './snapshot.js';

const nameKey = (s) => linkKey(s).replace(/\.rvt$/, '');
const cleanLink = (n) => String(n || '').replace(/\s*\(\d+\)\s*$/, '');
const linkTitle = (n) => cleanLink(n).split(' : ')[0].replace(/\.rvt$/i, '').trim() || cleanLink(n);
const at = (v) => Date.parse(v?.takenAt || '') || 0;

/**
 * The rows of the Team view. A linked model that is also a model of its own in the project, or a link of several models,
 * has one row with several `sources`; the first source is the one to use: the model open in Revit itself, then a snapshot
 * that places the link several times, then the newest one, then the model's own.
 * @param P project of groupSnapshots()
 * @returns [{ key, label, sub, v, sources: [{ model, v, link }], isCurrent, ofCurrent }] link = linkKey() or null = the model itself
 */
export function teamRows(P) {
  const own = [], links = new Map(); // name -> sources
  for (const m of P.models) {
    const host = m.versions.find((v) => !v.skippedHost);
    if (host) own.push({ key: m.key + '|host', label: m.label, model: m, sources: [{ model: m, v: host, link: null, placed: 1 }] });
    const mine = new Map();
    for (const v of m.versions) { // newest first: the newest snapshot that holds the link
      const here = new Map();
      for (const l of v.links || []) { const k = linkKey(l); if (!here.has(k)) here.set(k, new Set()); here.get(k).add(cleanLink(l)); }
      for (const [k, names] of here) if (!mine.has(k)) mine.set(k, { model: m, v, link: k, placed: names.size, title: linkTitle([...names][0]) });
    }
    for (const [k, s] of mine) { const n = nameKey(k); if (!links.has(n)) links.set(n, []); links.get(n).push(s); }
  }
  const rank = (a, b) => (!b.link && !!b.model.isCurrent) - (!a.link && !!a.model.isCurrent) || (b.placed > 1) - (a.placed > 1) || at(b.v) - at(a.v) || !b.link - !a.link;
  const rows = [...own];
  for (const [n, list] of links) {
    const same = own.filter((r) => [r.model.label, r.sources[0].v.model, r.model.versions[0].info?.modelName].some((x) => x && nameKey(x) === n));
    if (same.length === 1) same[0].sources.push(...list); // two models with this name: it cannot be told which one is linked
    else rows.push({ key: 'link:' + n, label: list[0].title, sources: list });
  }
  for (const r of rows) {
    r.sources.sort(rank);
    r.v = r.sources[0].v;
    r.isCurrent = !!r.model?.isCurrent;
    r.ofCurrent = !r.isCurrent && r.sources.some((s) => s.model.isCurrent);
    r.sub = r.sources[0].link ? 'link of ' + r.sources[0].model.label : '';
  }
  const first = (r) => (r.isCurrent ? 0 : r.ofCurrent ? 1 : 2);
  return rows.sort((a, b) => first(a) - first(b) || a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
}

/**
 * The snapshot files to read for the ticked rows, and what to leave out of each.
 * A row comes from its first source. Its other sources are added only when that file is read anyway: the elements then
 * tell whether both are the same model (dropRepeatedModels), as two different files can have the same name.
 * @returns [{ v, model, label, host, links: [{ key, label }], skip: { host, links: [keys] }, foreign }] the model open in Revit first
 */
export function teamPlan(rows) {
  const read = new Set(rows.map((r) => r.v.rel)), files = new Map();
  for (const r of rows) for (const [i, s] of r.sources.entries()) {
    if (i && !read.has(s.v.rel)) continue;
    let f = files.get(s.v.rel);
    if (!f) files.set(s.v.rel, f = { v: s.v, model: s.model, label: s.model.label, host: false, links: [], foreign: !s.model.isCurrent });
    if (s.link) f.links.push({ key: s.link, label: r.label }); else f.host = true;
  }
  const out = [...files.values()];
  for (const f of out) {
    const on = new Set(f.links.map((l) => l.key));
    f.skip = { host: !f.host && !f.v.skippedHost, links: [...new Set((f.v.links || []).map(linkKey))].filter((k) => !on.has(k)) };
  }
  return out.sort((a, b) => a.foreign - b.foreign || b.host - a.host);
}

/** null when nothing is left out, else a test for the elements to read. */
export function keepOf(skip) {
  if (!skip || (!skip.host && !skip.links.length)) return null;
  const off = new Set(skip.links);
  return (e) => (e.link ? !off.has(linkKey(e.link)) : !skip.host);
}

/**
 * One file of teamPlan() as parts for mergeSnapshots(): the model with its ticked links, or, without the model itself,
 * every ticked link on its own (one part per placement).
 */
export function teamParts(raw, f) {
  const names = new Set((raw.links || []).map(cleanLink)); // exact names, as the elements carry them
  const used = new Set();
  for (const e of raw.elements) if (e.link && !used.has(e.link)) { used.add(e.link); names.add(e.link); }
  if (f.host) {
    const off = new Set(f.skip.links);
    return [{ raw, label: f.label, dropLinks: new Set([...names].filter((n) => off.has(linkKey(n)))), foreign: f.foreign }];
  }
  return f.links.flatMap((l) => [...used].filter((n) => linkKey(n) === l.key).map((n) => ({ raw, label: l.label, onlyLink: n, dropLinks: null, foreign: f.foreign })));
}
