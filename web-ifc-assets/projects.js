// Model Compare - snapshot manager: Project > Model > Versions.
// One person works on many projects, so snapshots are grouped by project (Revit Project Information, ACC project,
// or the folder of the model file), then by model, then listed as versions newest first.
// A / B can only be two versions of the same model. Names and notes live in catalog.json next to the snapshots
// (written by the add-in), so the whole team sees them when the folder is shared.
//
// Pure helpers (groupSnapshots, readHeader, ...) have no DOM and are tested in Node.

import { finder } from './text-find.js';
import { previousOf, fmtTaken, linkKey } from './snapshot.js';
import { scanUnits, versionsFor } from './compare-scope.js';
import { teamRows, teamPlan } from './team-models.js';

// ------------------------------------------------------------------------------------------------ helpers
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const low = (v) => String(v ?? '').trim().toLowerCase();

/** "2026-12-19T09:30:00+08:00" -> "19 Dec 2026 09:30" on a computer in that time zone. */
export const fmtWhen = fmtTaken;
const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const fmtN = (n) => Number(n || 0).toLocaleString('en-US');
const TRIGGER = { manual: 'Manual', sync: 'After sync', save: 'After save' };

/** Same rules as Snapshot.Keys() in the add-in, for snapshot headers written before 2.7 (no project fields). */
export function keysOf(info, folder) {
  const m = info || {};
  if (m.projectKey && m.modelKey) {
    return { pk: m.projectKey, pl: m.projectLabel || 'Project', mk: m.modelKey, ml: m.modelName || m.title || folder || 'Model', exact: true };
  }
  const title = m.title || folder || 'Model';
  if (m.cloud && m.projectGuid) {
    return {
      pk: 'acc:' + low(m.projectGuid), pl: 'Cloud project ' + String(m.projectGuid).slice(0, 8),
      mk: m.modelGuid ? 'acc:' + low(m.modelGuid) : 'name:' + low(title), ml: title, exact: true, guessLabel: true
    };
  }
  return { pk: '', pl: '', mk: 'legacy:' + low(folder || title), ml: title, exact: false };
}

export const LEGACY_PK = 'legacy';
export const LEGACY_LABEL = 'Older snapshots (no project info)';

/**
 * Snapshot list items -> [{ key, label, note, models: [{ key, label, versions: [...] }] }].
 * @param items   list from the add-in (or read from a folder): { rel, model, name, size, takenAt, takenBy, trigger, note, count, info }
 * @param catalog { projects: { key: { label, note } }, models: { key: { label, note, project } }, snaps: { rel: { label, note } } }
 * @param current identity of the model open in Revit (or null)
 */
export function groupSnapshots(items, catalog, current) {
  const cat = { projects: {}, models: {}, snaps: {}, ...(catalog || {}) };
  const projects = new Map();
  const models = new Map();
  const rows = items.map((it) => {
    const folder = String(it.rel || '').split('/').slice(-2, -1)[0] || it.model || '';
    return { it, k: keysOf(it.info || (it.model ? { title: it.model } : null), folder) };
  });
  // older files without project: join the model of the same name when exactly one project has one
  const byName = new Map();
  for (const r of rows) if (r.k.pk) {
    const n = low(r.k.ml);
    if (!byName.has(n)) byName.set(n, new Map());
    byName.get(n).set(r.k.mk, r.k);
  }
  // a cloud project seen only in old files gets its name from a newer file of the same project
  const pLabels = new Map();
  for (const r of rows) if (r.k.pk && !r.k.guessLabel) pLabels.set(r.k.pk, r.k.pl);
  if (current?.projectKey) pLabels.set(current.projectKey, current.projectLabel || pLabels.get(current.projectKey));

  for (const r of rows) {
    let { pk, pl, mk, ml } = r.k;
    let matched = false;
    const assigned = cat.models[mk]?.project;
    if (!pk) {
      const cand = byName.get(low(ml));
      if (assigned) { pk = assigned; }
      else if (cand && cand.size === 1) { const k = [...cand.values()][0]; pk = k.pk; pl = k.pl; mk = k.mk; matched = true; }
      else { pk = LEGACY_PK; pl = LEGACY_LABEL; }
    } else if (assigned) pk = assigned;
    if (pLabels.has(pk)) pl = pLabels.get(pk) || pl;
    if (!projects.has(pk)) projects.set(pk, { key: pk, label: pl || pk, models: [], count: 0, last: '' });
    const P = projects.get(pk);
    if (!P.label || P.label === pk) P.label = pl || P.label;
    const mkey = pk + '\u0000' + mk;
    if (!models.has(mkey)) {
      const M = { key: mk, project: pk, label: ml, versions: [], last: '', cloud: !!r.it.info?.cloud, path: r.it.info?.path || '' };
      models.set(mkey, M);
      P.models.push(M);
    }
    const M = models.get(mkey);
    if (r.k.exact && r.k.ml) M.label = r.k.ml;
    const s = cat.snaps[r.it.rel] || {};
    const v = {
      ...r.it,
      label: s.label || '',
      note: s.note != null ? s.note : (r.it.note || ''),
      legacy: !r.k.exact,
      matched
    };
    M.versions.push(v);
  }
  const out = [...projects.values()];
  for (const P of out) {
    if (cat.projects[P.key]?.label) P.label = cat.projects[P.key].label;
    P.note = cat.projects[P.key]?.note || '';
    P.isCurrent = !!current && current.projectKey === P.key;
    for (const M of P.models) {
      if (cat.models[M.key]?.label) M.label = cat.models[M.key].label;
      M.note = cat.models[M.key]?.note || '';
      const at = (v) => Date.parse(v.takenAt || '') || 0; // the times can be of different time zones
      M.versions.sort((a, b) => at(b) - at(a) || String(b.takenAt || b.name).localeCompare(String(a.takenAt || a.name)));
      M.versions.forEach((v, i) => { v.no = M.versions.length - i; });
      M.last = M.versions[0]?.takenAt || '';
      M.isCurrent = !!current && current.modelKey === M.key;
    }
    P.count = P.models.reduce((s, m) => s + m.versions.length, 0);
    P.last = P.models.reduce((s, m) => (m.last > s ? m.last : s), '');
  }
  return out;
}

/** Sort: open project first, the older-snapshots group last, then by the chosen order. */
export function sortProjects(list, by) {
  const cmp = by === 'name' ? (a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' })
    : by === 'oldest' ? (a, b) => String(a.last).localeCompare(String(b.last))
      : (a, b) => String(b.last).localeCompare(String(a.last));
  const rank = (p) => (p.isCurrent ? 0 : p.key === LEGACY_PK ? 2 : 1);
  const out = list.slice().sort((a, b) => rank(a) - rank(b) || cmp(a, b));
  for (const P of out) P.models.sort((a, b) => (b.isCurrent - a.isCurrent) || cmp(a, b));
  return out;
}

/** Text search over project, model, version label / note / author / date. Returns a filtered deep copy. */
export function filterProjects(list, q) {
  const words = low(q).split(/\s+/).filter(Boolean).map(finder);
  if (!words.length) return list;
  const hit = (txt) => words.every((has) => has(txt));
  const out = [];
  for (const P of list) {
    const pt = P.label + ' ' + P.note;
    const models = [];
    for (const M of P.models) {
      const mt = pt + ' ' + [M.label, M.note, M.path].join(' ');
      if (hit(mt)) { models.push(M); continue; }
      const vs = M.versions.filter((v) => hit(mt + ' ' + [v.label, v.note, v.takenBy, fmtWhen(v.takenAt), v.trigger, v.name].join(' ')));
      if (vs.length) models.push({ ...M, versions: vs });
    }
    if (models.length) out.push({ ...P, models });
  }
  return out;
}

/** Reads the header (everything before "elements") of a snapshot File without unpacking the whole file. */
/** 681 -> "11 min 21 s", 42.3 -> "42 s", 3725 -> "1 h 2 min". */
export function fmtDur(sec) {
  if (sec == null || !(sec >= 0)) return '';
  const t = Math.round(sec);
  if (t < 60) return `${t} s`;
  if (t < 3600) return `${Math.floor(t / 60)} min${t % 60 ? ` ${t % 60} s` : ''}`;
  return `${Math.floor(t / 3600)} h${Math.floor((t % 3600) / 60) ? ` ${Math.floor((t % 3600) / 60)} min` : ''}`;
}

/** Seconds a snapshot took, from its header start time and the file time (when times.json has no entry). */
export function secondsFrom(h, fileTimeMs) {
  const st = Date.parse(h?.startedAt || '');
  if (!st || !fileTimeMs) return null;
  const d = (fileTimeMs - st) / 1000;
  return d >= 0 && d < 172800 ? Math.round(d * 10) / 10 : null;
}

export async function readHeader(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  const stream = gz ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file.stream();
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  try {
    while (text.length < 262144) {
      const { value, done } = await reader.read();
      if (done) break;
      text += value;
      // the header ends where the type table (format 2, can be large) or the elements start
      const t = text.indexOf('"types":{'), e = text.indexOf('"elements":[');
      const i = t < 0 ? e : e < 0 ? t : Math.min(t, e);
      if (i >= 0) { text = text.slice(0, i).replace(/,\s*$/, '') + '}'; break; }
    }
  } finally { reader.cancel().catch(() => {}); }
  const h = JSON.parse(text);
  if (h.format !== 'mcsnap') throw new Error('not a snapshot');
  return h;
}

// ------------------------------------------------------------------------------------------------ dialog
const CSS = `
#snapMgr { position: fixed; inset: 0; z-index: 60; display: none; align-items: center; justify-content: center; background: rgba(15,23,42,.45); }
#snapMgr.open { display: flex; }
#snapMgr .sm { --sm-panel: var(--panel, #fff); --sm-alt: var(--panel2, #f6f8fb); --sm-hover: var(--hover, #eef3fb); --sm-line: var(--line, #dfe5ec);
  width: min(1180px, 95vw); height: min(740px, 90vh); display: flex; flex-direction: column; background: var(--sm-panel); color: var(--text);
  border: 1px solid var(--sm-line); border-radius: 12px; box-shadow: 0 18px 60px rgba(0,0,0,.35); overflow: hidden; font-size: 13px; position: relative; }
#snapMgr .smProg { position: absolute; left: 14px; right: 14px; bottom: 62px; z-index: 3; background: var(--sm-panel); border: 1px solid var(--sm-line); border-radius: 10px; box-shadow: 0 8px 28px rgba(0,0,0,.22); padding: 10px 12px; }
#snapMgr .smProg[hidden], #snapMgr .smPick[hidden] { display: none; }
#snapMgr .smPick { position: absolute; left: 50%; transform: translateX(-50%); width: min(640px, calc(100% - 28px)); bottom: 62px; max-height: calc(100% - 140px); z-index: 4; display: flex; flex-direction: column; background: var(--sm-panel); border: 1px solid var(--sm-line); border-radius: 10px; box-shadow: 0 10px 36px rgba(0,0,0,.28); }
#snapMgr .smPick .ph { padding: 10px 14px 6px; }
#snapMgr .smPick .ph b { font-size: 14px; }
#snapMgr .smPick .ph .s { color: var(--muted); font-size: 12px; margin-top: 2px; }
#snapMgr .smPick .pl { overflow: auto; border-top: 1px solid var(--sm-line); border-bottom: 1px solid var(--sm-line); min-height: 60px; }
#snapMgr .smPick label.pr { display: grid; grid-template-columns: 22px 1fr auto; gap: 8px; align-items: center; padding: 6px 14px; border-bottom: 1px solid var(--sm-line); cursor: pointer; }
#snapMgr .smPick label.pr:last-child { border-bottom: 0; }
#snapMgr .smPick label.pr:hover { background: var(--sm-hover); }
#snapMgr .smPick label.pr.off { cursor: default; color: var(--muted); }
#snapMgr .smPick .pg { padding: 6px 14px 4px; font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; background: var(--sm-hover); border-bottom: 1px solid var(--sm-line); }
#snapMgr .smPick .pn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#snapMgr .smPick .pn i { font-style: normal; color: var(--muted); font-size: 11px; margin-left: 6px; }
#snapMgr .smPick .pc2 { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
#snapMgr .smPick .po { padding: 8px 14px; display: grid; gap: 6px; }
#snapMgr .smPick .po label { display: flex; gap: 8px; align-items: flex-start; }
#snapMgr .smPick .pAgain { display: flex; gap: 10px; align-items: center; }
#snapMgr .smPick .pAgain .btn { flex: none; }
#snapMgr .smPick .po .s { color: var(--muted); font-size: 11px; }
#snapMgr .smPick .pf { display: flex; gap: 8px; align-items: center; padding: 8px 14px 10px; border-top: 1px solid var(--sm-line); }
#snapMgr .smPick .pf .sum { flex: 1; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
#snapMgr .smPick input[type=checkbox] { width: 15px; height: 15px; accent-color: var(--accent, #2563eb); margin: 0; }
#snapMgr .smProg .l1 { display: flex; gap: 10px; align-items: center; }
#snapMgr .smProg [hidden] { display: none !important; }
#snapMgr .smProg .pc { font-size: 18px; font-weight: 700; min-width: 64px; font-variant-numeric: tabular-nums; }
#snapMgr .smProg .st { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#snapMgr .smProg .eta { color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
#snapMgr .smProg .bar { height: 8px; border-radius: 4px; background: var(--sm-alt); border: 1px solid var(--sm-line); overflow: hidden; margin: 8px 0 6px; }
#snapMgr .smProg .bar i { display: block; height: 100%; width: 0; background: var(--accent, #2563eb); border-radius: 4px; transition: width .4s linear; }
#snapMgr .smProg.ind .bar i { width: 30% !important; animation: smInd 1.4s ease-in-out infinite; transition: none; }
@keyframes smInd { 0% { margin-left: -30%; } 100% { margin-left: 100%; } }
#snapMgr .smProg .l2 { color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
#snapMgr .smHd { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--sm-line); flex-wrap: wrap; }
#snapMgr .smHd b { font-size: 15px; margin-right: 6px; }
#snapMgr input[type=search], #snapMgr input[type=text], #snapMgr select, #snapMgr textarea { background: var(--sm-alt); color: var(--text); border: 1px solid var(--sm-line); border-radius: 6px; padding: 5px 8px; font: inherit; }
#snapMgr .smHd input[type=search] { width: 260px; }
#snapMgr .sp { flex: 1; }
#snapMgr .smBody { flex: 1; display: grid; grid-template-columns: 250px 270px 1fr; min-height: 0; }
#snapMgr .smBody.scoped { grid-template-columns: 250px 1fr; }
@media (max-width: 1180px), (max-height: 760px) { #snapMgr #smModels { display: flex; flex-direction: column; } #snapMgr #smModels > * { flex: none; } #snapMgr #smModels > .team { order: 2; } } /* the models first: the team box fills a small window */
@media (max-width: 1180px) { #snapMgr .smHd input[type=search] { width: 150px; } #snapMgr #smNote { width: 130px !important; } #snapMgr .smBody { grid-template-columns: 180px 190px 1fr; } #snapMgr .smBody.scoped { grid-template-columns: 180px 1fr; } }
#snapMgr tr[data-rel] > td:last-child { position: sticky; right: 0; background: var(--sm-panel); } /* Delete / Keep stay in sight when the table is wider than the window */
#snapMgr .scBar { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--sm-line); background: var(--sm-alt); flex-wrap: wrap; }
#snapMgr .n { color: var(--muted); font-size: 12px; }
#snapMgr .scSeg { display: inline-flex; border: 1px solid var(--sm-line); border-radius: 8px; overflow: hidden; background: var(--sm-panel); }
#snapMgr .scSeg button { border: 0; border-right: 1px solid var(--sm-line); background: transparent; color: var(--text); font: inherit; font-weight: 600; padding: 6px 14px; cursor: pointer; }
#snapMgr .scSeg button:last-child { border-right: 0; }
#snapMgr .scSeg button:hover { background: var(--sm-hover); }
#snapMgr .scSeg button.on { background: var(--accent-strong, #1d4ed8); color: #fff; }
#snapMgr .scSeg button:focus-visible { outline: 2px solid var(--accent); outline-offset: -3px; }
#snapMgr .scT { table-layout: fixed; }
#snapMgr .scT th:first-child { width: 36px; } #snapMgr .scT th:nth-child(n+3) { width: 30%; }
#snapMgr .scT td { vertical-align: middle; }
#snapMgr .scT .lb, #snapMgr .scT td div.n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#snapMgr .scT select { width: 100%; }
#snapMgr .scT input[type=checkbox] { width: 15px; height: 15px; accent-color: var(--accent, #2563eb); margin: 0; }
#snapMgr .scT tr.off .lb { color: var(--muted); }
#snapMgr .scT .warn { color: #b45309; } html[data-theme="dark"] #snapMgr .scT .warn { color: #fbbf24; }
#snapMgr input[type=date] { background: var(--sm-alt); color: var(--text); border: 1px solid var(--sm-line); border-radius: 6px; padding: 4px 8px; font: inherit; }
#snapMgr .col { min-height: 0; overflow: auto; border-right: 1px solid var(--sm-line); }
#snapMgr .col:last-child { border-right: 0; }
#snapMgr .colHd { position: sticky; top: 0; z-index: 1; background: var(--sm-panel); padding: 8px 12px 6px; font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); border-bottom: 1px solid var(--sm-line); display: flex; gap: 6px; align-items: center; }
#snapMgr .it { padding: 8px 12px; border-bottom: 1px solid var(--sm-line); cursor: pointer; position: relative; }
#snapMgr .it:hover { background: var(--sm-hover); }
#snapMgr .it.on { background: var(--accent-soft); box-shadow: inset 3px 0 0 var(--accent); }
#snapMgr .it .t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 22px; }
#snapMgr .it .s { color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#snapMgr .it .ed { position: absolute; right: 6px; top: 6px; visibility: hidden; }
#snapMgr .it:hover .ed, #snapMgr .it.on .ed { visibility: visible; }
#snapMgr .badge { display: inline-block; font-size: 10px; font-weight: 700; padding: 0 6px; border-radius: 9px; background: var(--accent); color: #fff; vertical-align: 1px; margin-left: 4px; }
#snapMgr .team { margin: 8px; padding: 8px 10px; border: 1px solid var(--sm-line); border-radius: 8px; background: var(--sm-alt); }
#snapMgr .team .th { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; font-weight: 600; }
#snapMgr .team .th .s { font-weight: 400; color: var(--muted); font-size: 11px; }
#snapMgr .team .ta { display: flex; align-items: center; gap: 8px; margin-top: 4px; color: var(--muted); font-size: 11px; }
#snapMgr .team .ta span { flex: 1; }
#snapMgr .team .lk { border: 0; background: none; padding: 2px 4px; font: inherit; font-weight: 600; color: var(--accent); cursor: pointer; border-radius: 4px; }
#snapMgr .team .lk:disabled { color: var(--muted); opacity: .6; cursor: default; }
#snapMgr .team .lk:focus-visible { outline: 2px solid var(--accent); }
#snapMgr .team .tl { max-height: min(340px, 34vh); overflow: auto; } /* many links: the button stays in sight */
#snapMgr .team label.tr.off .tn { color: var(--muted); }
#snapMgr .team label.tr { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 6px; align-items: start; padding: 4px 0; cursor: pointer; }
#snapMgr .team label.tr .tn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#snapMgr .team label.tr .ts { grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 11px; margin-top: -2px; }
#snapMgr .team input[type=checkbox] { width: 15px; height: 15px; accent-color: var(--accent, #2563eb); margin: 2px 0 0; }
#snapMgr .team .tb { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; margin-top: 6px; }
#snapMgr .badge.new { background: #16a34a; }
#snapMgr .badge.grey { background: var(--sm-alt); color: var(--muted); border: 1px solid var(--sm-line); }
#snapMgr .ib { border: 1px solid transparent; background: transparent; color: var(--muted); border-radius: 6px; padding: 1px 6px; cursor: pointer; font: inherit; }
#snapMgr .ib:hover { border-color: var(--sm-line); background: var(--sm-panel); color: var(--text); }
#snapMgr .vhd { padding: 10px 14px; border-bottom: 1px solid var(--sm-line); }
#snapMgr .vhd .t { font-size: 14px; font-weight: 700; }
#snapMgr .vhd .s { color: var(--muted); font-size: 11px; margin-top: 2px; word-break: break-all; }
#snapMgr .vhd .row { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; align-items: center; }
#snapMgr table { width: 100%; border-collapse: collapse; }
#snapMgr th { position: sticky; top: 0; background: var(--sm-panel); text-align: left; font-size: 11px; color: var(--muted); font-weight: 600; padding: 6px 8px; border-bottom: 1px solid var(--sm-line); white-space: nowrap; }
#snapMgr td { padding: 6px 8px; border-bottom: 1px solid var(--sm-line); vertical-align: top; }
#snapMgr tr.pA td { background: color-mix(in srgb, #ef4444 14%, transparent); } #snapMgr tr.pA[data-rel] > td:last-child { background: color-mix(in srgb, #ef4444 14%, var(--sm-panel)); }
#snapMgr tr.pB td { background: color-mix(in srgb, #22c55e 16%, transparent); } #snapMgr tr.pB[data-rel] > td:last-child { background: color-mix(in srgb, #22c55e 16%, var(--sm-panel)); }
#snapMgr td .n { color: var(--muted); font-size: 11px; }
#snapMgr td .lb { font-weight: 600; }
#snapMgr td .nt { color: var(--muted); white-space: pre-wrap; word-break: break-word; }
#snapMgr .ab { min-width: 30px; padding: 2px 0; border-radius: 6px; border: 1px solid var(--sm-line); background: var(--sm-panel); color: var(--text); font-weight: 700; cursor: pointer; }
#snapMgr .ab.a.on { background: #dc2626; border-color: #dc2626; color: #fff; }
#snapMgr .ab.b.on { background: #16a34a; border-color: #16a34a; color: #fff; }
#snapMgr .ab:disabled { opacity: .35; cursor: default; }
#snapMgr .smFt .btn { flex: none; white-space: nowrap; }
#snapMgr .smFt .chip { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#snapMgr .smFt { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--sm-line); background: var(--sm-alt); flex-wrap: wrap; }
#snapMgr .chip { display: inline-flex; gap: 6px; align-items: center; border: 1px solid var(--sm-line); border-radius: 16px; padding: 3px 10px; background: var(--sm-panel); max-width: 380px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#snapMgr .chip i { font-style: normal; font-weight: 700; }
#snapMgr .chip.a i { color: #dc2626; } #snapMgr .chip.b i { color: #16a34a; }
#snapMgr .empty { padding: 18px 14px; color: var(--muted); }
#snapMgr .edit { display: grid; gap: 6px; padding: 8px 12px; background: var(--sm-alt); border-bottom: 1px solid var(--sm-line); }
#snapMgr .edit .row { display: flex; gap: 6px; justify-content: flex-end; }
#snapMgr .warn { color: #b45309; }
#snapMgr .smNote { padding: 6px 14px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--sm-line); background: var(--sm-alt); }
@media (max-width: 900px) { #snapMgr .smBody, #snapMgr .smBody.scoped { grid-template-columns: 1fr; grid-auto-rows: minmax(140px, auto); overflow: auto; } #snapMgr .col { border-right: 0; border-bottom: 1px solid var(--sm-line); } }
`;

/**
 * @param {object} o
 * @param {(path:string, body?:object)=>Promise<any>} o.bridgeFetch
 * @param {string} o.bridge base URL of the add-in
 * @param {()=>boolean} o.isView
 * @param {(side:'A'|'B', file:File)=>Promise<boolean>} o.chooseFile
 * @param {()=>void} o.runCompare
 * @param {(msg:string, tone?:string, ms?:number)=>void} o.toast
 */
export function createSnapshotManager(o) {
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  const root = document.createElement('div');
  root.id = 'snapMgr';
  document.body.appendChild(root);

  const SEL_KEY = 'mc.snap.sel';
  const S = {
    source: 'bridge', // 'bridge' | 'folder'
    items: [], catalog: {}, current: null, dir: '', document: '',
    folderFiles: new Map(), // rel -> File (folder mode)
    q: '', sort: localStorage.getItem('mc.snap.sort') || 'newest',
    pk: null, mk: null, pick: { A: null, B: null }, // picks: { rel, model, version }
    edit: null, // { kind, key }
    del: null, // rel waiting for confirmation
    loading: false,
    taking: null, // { t0, seq0, last } while a snapshot started here is running
    picking: null, // { loading } or { info, skip: Set of link titles, mesh } while choosing what to include
    noteDraft: ''
  };
  try { Object.assign(S, JSON.parse(localStorage.getItem(SEL_KEY) || '{}')); } catch (_) { /* ignore */ }
  const saveSel = () => { try { localStorage.setItem(SEL_KEY, JSON.stringify({ pk: S.pk, mk: S.mk })); } catch (_) { /* ignore */ } };

  // ---------------------------------------------------------------- team view: latest version of every model of a project
  const TEAM_OFF = 'mc.team.off.v2', TEAM_SEEN = 'mc.team.seen.v1', TEAM_PIN = 'mc.team.pin.v1';
  const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch (_) { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* ignore */ } };
  S.teamOff = jget(TEAM_OFF, {}); // 'project|model' -> true when left out of the team view
  // ---------------------------------------------------------------- compare scope: one model, several models, whole project
  const SCOPE = 'mc.cmp.scope.v1', SCOPE_OFF = 'mc.cmp.off.v1';
  S.scope = ['several', 'all'].includes(localStorage.getItem(SCOPE)) ? localStorage.getItem(SCOPE) : 'one';
  S.scopeOff = jget(SCOPE_OFF, {}); // 'project|unit' -> true when left out of "Several models"
  S.scopeDate = ''; // '' = version before the newest, else YYYY-MM-DD
  S.scopeOwn = {}; // 'project|unit' -> { a, b } versions chosen by hand
  /** The whole project, whatever the search shows now. */
  const scopeProject = () => projects.find((p) => p.key === S.pk) || null;
  /** [{ ...unit, a, b, why, id, on }] what a compare of this project would do now. */
  function scopeRows(P) {
    return scanUnits(P).map((u) => {
      const id = P.key + '|' + u.key, r = versionsFor(u, S.scopeDate, S.scopeOwn[id]);
      return { ...u, ...r, id, on: !!r.a && (S.scope === 'all' || !S.scopeOff[id]) };
    });
  }
  function scopeHtml(P, rows) {
    if (!P) return '<div class="empty">Choose a project.</div>';
    const list = (r, side) => r.versions.map((v) => `<option value="${esc(v.rel)}"${v === r[side] ? ' selected' : ''}>#${v.no} · ${esc(fmtWhen(v.takenAt))}${v.label || v.note ? ' · ' + esc(String(v.label || v.note).slice(0, 40)) : ''}</option>`).join('');
    const n = rows.filter((r) => r.on).length, can = rows.filter((r) => r.a).length;
    return `<div class="vhd"><div class="t">${esc(P.label)}</div>
        <div class="s">${S.scope === 'all' ? 'All models of the project, before and after.' : 'Tick the models to compare.'} Each model is compared only with its own older version.</div>
        <div class="row"><label class="n">Before = <select id="scBase"><option value="prev"${S.scopeDate ? '' : ' selected'}>previous version of each model</option><option value="date"${S.scopeDate ? ' selected' : ''}>last version up to a day</option></select></label>
          ${S.scopeDate ? `<input type="date" id="scDate" value="${esc(S.scopeDate)}" aria-label="Before: last version up to this day">` : ''}<span class="n">${n} of ${rows.length} model${rows.length === 1 ? '' : 's'}${can < rows.length ? `, ${rows.length - can} without an older version to compare` : ''}</span></div></div>
      ${rows.length ? `<table class="scT"><thead><tr><th></th><th>Model</th><th>Before (old)</th><th>After (new)</th></tr></thead><tbody>${rows.map((r) => `<tr class="${r.on ? '' : 'off'}">
        <td><input type="checkbox" data-sc="${esc(r.id)}" aria-label="Compare ${esc(r.label)}"${r.on ? ' checked' : ''}${!r.a || S.scope === 'all' ? ' disabled' : ''}></td>
        <td><div class="lb" title="${esc(r.label)}">${esc(r.label)}${r.isCurrent ? '<span class="badge" title="Open in Revit now">Open</span>' : ''}</div>${r.sub ? `<div class="n" title="${esc(r.sub)}">${esc(r.sub)}</div>` : ''}</td>
        <td>${r.versions.length < 2 ? `<span class="n">${esc(r.why)}</span>` : `<select data-scv="${esc(r.id)}" data-s="a" aria-label="Old version of ${esc(r.label)}">${r.a ? '' : '<option value="" selected>(choose)</option>'}${list(r, 'a')}</select>${r.a ? '' : `<div class="n warn">${esc(r.why)}</div>`}`}</td>
        <td>${r.versions.length < 2 ? `<span class="n">${esc(fmtWhen(r.versions[0]?.takenAt))}</span>` : `<select data-scv="${esc(r.id)}" data-s="b" aria-label="New version of ${esc(r.label)}">${list(r, 'b')}</select>`}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No snapshots in this project.</div>'}`;
  }
  function bindScope() {
    root.querySelectorAll('[data-scope]').forEach((b) => b.addEventListener('click', () => {
      S.scope = b.dataset.scope;
      try { localStorage.setItem(SCOPE, S.scope); } catch (_) { /* ignore */ }
      render();
      root.querySelector(`[data-scope="${S.scope}"]`)?.focus();
    }));
    const base = root.querySelector('#scBase'), date = root.querySelector('#scDate');
    if (base) base.onchange = () => {
      const d = new Date(Date.now() - 7 * 864e5), two = (x) => String(x).padStart(2, '0');
      S.scopeDate = base.value === 'date' ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` : '';
      S.scopeOwn = {}; render();
    };
    if (date) date.onchange = () => { if (date.value) { S.scopeDate = date.value; S.scopeOwn = {}; render(); } };
    root.querySelectorAll('[data-sc]').forEach((c) => c.addEventListener('change', () => {
      if (c.checked) delete S.scopeOff[c.dataset.sc]; else S.scopeOff[c.dataset.sc] = true;
      jset(SCOPE_OFF, S.scopeOff); render();
    }));
    root.querySelectorAll('[data-scv]').forEach((c) => c.addEventListener('change', () => {
      const r = scopeRows(scopeProject()).find((x) => x.id === c.dataset.scv);
      S.scopeOwn[c.dataset.scv] = { a: r?.a?.rel, b: r?.b?.rel, [c.dataset.s]: c.value };
      render();
    }));
  }
  async function loadScope() {
    const P = scopeProject(), rows = P ? scopeRows(P).filter((r) => r.on) : [];
    if (!rows.length || S.loadProg) return;
    setLoad({ t0: Date.now(), pct: null, stage: 'Starting...', detail: '' });
    try {
      const files = new Map(); // one download per file, even when it holds several of the models
      const get = async (v, stage) => {
        if (!files.has(v.rel)) { setLoad({ pct: null, stage, detail: fmtWhen(v.takenAt) }); files.set(v.rel, await fetchFile(v)); }
        return files.get(v.rel);
      };
      const specs = [];
      for (const [k, r] of rows.entries()) {
        const of = `${r.label} (${k + 1} of ${rows.length})`;
        const a = await get(r.a, `Downloading the old version: ${of}`), b = await get(r.b, `Downloading the new version: ${of}`);
        let shapes = null;
        if (!(await is3d(r.b)) && !(await is3d(r.a))) for (const v of r.versions) if (v !== r.a && v !== r.b && !(v.size > SHAPES_MAX) && await is3d(v)) { shapes = await get(v, `Downloading the 3D shapes: ${of}`); break; }
        specs.push({ label: r.label, a, b, shapes, onlyKey: r.onlyKey, foreign: !(r.isCurrent || r.ofCurrent) });
      }
      const seen = new Map(); // two models can have the same name
      for (const s of specs) { const n = (seen.get(s.label) || 0) + 1; seen.set(s.label, n); if (n > 1) s.label += ` (${n})`; }
      setLoad({ pct: null, stage: 'Reading the snapshots', detail: '' });
      await o.chooseScope(specs, (stage, detail) => setLoad({ pct: null, stage, detail }));
      setLoad(null);
      close();
      keepLast({ k: 'scope', pk: P.key, scope: S.scope, date: S.scopeDate, own: Object.fromEntries(rows.map((r) => [r.id, { a: r.a.rel, b: r.b.rel }])), label: `${P.label}: compare of ${rows.length} model${rows.length === 1 ? '' : 's'}` });
    } catch (err) {
      setLoad(null);
      o.toast('Could not compare: ' + String(err && err.message || err), 'error', 9000);
      render();
    }
  }

  /** The rows that take part (not unticked). */
  const teamOn = (P) => teamRows(P).filter((e) => !S.teamOff[P.key + '|' + e.key]);
  /** Entries whose newest scan is not the one the team view showed last time (only after it was opened once). */
  function teamNews(P) {
    const seen = jget(TEAM_SEEN, {});
    return teamRows(P).filter((e) => seen[P.key + '|' + e.key] && seen[P.key + '|' + e.key] !== e.v.rel);
  }
  function teamBadge() {
    const pin = jget(TEAM_PIN, null);
    const P = pin && projects.find((p) => p.key === pin);
    const n = P ? teamNews(P).length : 0;
    S.teamNew = n;
    o.onTeamNew?.(n, P ? P.label : '');
  }

  let projects = [];
  const dataListeners = new Set();
  /** The list was read again: tell the Project window, and offer the names typed there in issues. */
  function listChanged() {
    const names = Object.values(S.catalog?.projects || {}).flatMap((p) => (Array.isArray(p.people) ? p.people : []).map((x) => x.name)).filter(Boolean);
    if (S.source === 'bridge' && !S.offline) jset('mc.people.extra', [...new Set(names)]);
    for (const f of dataListeners) f();
  }
  const visibleProjects = () => filterProjects(sortProjects(projects, S.sort), S.q);
  const findModel = (list, pk, mk) => list.find((p) => p.key === pk)?.models.find((m) => m.key === mk) || null;

  // ---------------------------------------------------------------- take snapshot + progress
  const fmtDur = (sec) => {
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return sec + ' s';
    const m = Math.floor(sec / 60), r = sec % 60;
    return m < 60 ? `${m} min${r && m < 10 ? ' ' + r + ' s' : ''}` : `${Math.floor(m / 60)} h ${m % 60} min`;
  };
  const $ = (id) => root.querySelector('#' + id);
  const fmtN = (n) => Number(n || 0).toLocaleString('en-US');
  const STAGE = { counting: 'Counting elements', collecting: 'Reading elements and geometry', writing: 'Writing the snapshot file', done: 'Saving', failed: 'Failed' };

  /** Text and bar of the progress card, from S.taking.last (the add-in's /snapshot/progress answer). */
  function paintProgress() {
    const box = $('smProg');
    if (!box) return;
    const T = S.taking;
    if (!T && S.loadProg) { paintLoad(box); return; }
    box.hidden = !T;
    if (!T) return;
    const p = T.last, el = (Date.now() - T.t0) / 1000;
    const live = p && p.ok !== false && p.seq > T.seq0;
    box.classList.toggle('ind', !live);
    const cb = $('smCancel');
    if (cb) { cb.hidden = !!T.noProgress; cb.disabled = !!T.cancelling; cb.textContent = T.cancelling ? 'Cancelling...' : 'Cancel'; }
    const q = (c) => box.querySelector(c);
    if (!live) {
      q('.pc').textContent = '';
      q('.st').textContent = T.noProgress ? 'Taking snapshot...' : 'Waiting for Revit...';
      q('.eta').textContent = fmtDur(el);
      q('.l2').textContent = T.noProgress ? 'This add-in version does not report progress. Install add-in 2.8.1 or later to see % and time left.' : 'Revit starts the snapshot when it is not busy. Finish or close any open command, edit mode or dialog in Revit.';
      return;
    }
    const pc = Math.min(100, Math.max(0, p.percent || 0));
    q('.pc').textContent = pc.toFixed(pc < 10 ? 1 : 0) + '%';
    q('.bar i').style.width = pc + '%';
    let st = STAGE[p.stage] || p.stage;
    if (p.stage === 'collecting' && p.document) st += ': ' + p.document;
    q('.st').textContent = st;
    q('.st').title = st;
    q('.eta').textContent = p.remaining != null ? `about ${fmtDur(p.remaining)} left (estimate)` : fmtDur(p.elapsed ?? el) + ' elapsed';
    const bits = [];
    if (p.docCount > 1) bits.push(`model ${p.docIndex || 1} of ${p.docCount} (host + loaded links)`);
    if (p.stage === 'collecting' || p.stage === 'counting') bits.push(`${fmtN(p.done)} of ${fmtN(p.total)} elements checked`, `${fmtN(p.elements)} kept`);
    if (p.stage === 'writing' && !p.rows) bits.push('finishing the 3D shapes');
    else if (p.stage === 'writing') bits.push(`${fmtN(p.written)} of ${fmtN(p.rows)} elements written`);
    bits.push(fmtDur(p.elapsed ?? el) + ' elapsed');
    // Revit has given the add-in no time for a while (add-in 2.14.12 or later says so): the % stands still, say why
    const reading = p.stage === 'counting' || p.stage === 'collecting', held = reading && (p.waiting || 0) >= 10;
    if (T.cancelling && reading) q('.l2').textContent = 'The snapshot stops as soon as Revit is free.';
    else if (held) {
      q('.eta').textContent = `waiting for Revit for ${fmtDur(p.waiting)}`;
      q('.l2').textContent = 'Revit is busy. Finish or close any open command, edit mode or dialog there. The snapshot then goes on by itself.';
    } else q('.l2').textContent = bits.join(' · ');
  }

  /** The "what to include" card: host (always), each linked model with a checkbox and its element count, 3D shapes. */
  function paintPicker() {
    const box = $('smPick');
    if (!box) return;
    const P = S.picking;
    box.hidden = !P;
    if (!P) return;
    if (P.loading) { box.innerHTML = '<div class="ph"><b>Take snapshot</b><div class="s">Reading the linked models from Revit...</div></div>'; return; }
    const I = P.info;
    const keepScroll = box.querySelector('.pl')?.scrollTop || P.scroll || 0; // a redraw of the dialog keeps the list where it was
    // loaded links first, then the ones Revit has not loaded; A-Z inside each group (like Manage Links)
    const byName = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    const links = [...(I.links || []).filter((l) => l.loaded).sort(byName), ...(I.links || []).filter((l) => !l.loaded).sort(byName)];
    const nOff = links.filter((l) => !l.loaded).length;
    const per = (l) => (l.count || 0) * Math.max(1, (l.instances || []).length);
    const why = (l) => l.status || 'not loaded';
    const rows = links.map((l, i) => {
      const n = (l.instances || []).length;
      const tip = l.loaded ? (l.instances || []).join('\n') : `Not loaded in Revit (${why(l)}). To include it, load it in Revit: Manage Links > Reload.`;
      return `<label class="pr${l.loaded ? '' : ' off'}" title="${esc(tip)}">
        <input type="checkbox" data-li="${i}" ${l.loaded && !P.skip.has(l.title) ? 'checked' : ''} ${l.loaded ? '' : 'disabled'}>
        <span class="pn">${esc(l.title)}${n > 1 ? `<i>${n} placements</i>` : ''}${l.loaded ? '' : `<i>${esc(why(l))}</i>`}</span>
        <span class="pc2">${l.loaded ? fmtN(per(l)) + ' elements' : '—'}</span></label>`;
    }).join('');
    box.innerHTML = `<div class="ph"><b>What to include</b><div class="s">Fewer models = faster snapshot. Your choice is remembered for this model, and also used by the Snapshot button in the Revit ribbon.</div></div>
      <div class="pl">
        <div class="pg">Open model (the file open in Revit, not a link)</div>
        <label class="pr" title="Elements of the model you have open in Revit. Untick to take the links only."><input type="checkbox" id="smPickHost" ${P.skipHost ? '' : 'checked'}><span class="pn">${esc(I.host)}</span><span class="pc2">${fmtN(I.hostCount)} elements</span></label>
        ${links.length ? `<div class="pg">Linked models: ${fmtN(links.length - nOff)} loaded${nOff ? `, ${fmtN(nOff)} not loaded in Revit (cannot be included)` : ''}</div>` : ''}
        ${rows}
      </div>
      <div class="po"><label><input type="checkbox" id="smPickMesh" ${P.mesh ? 'checked' : ''}><span>3D shapes<div class="s">Real shapes of pipes, ducts, terrain... Off = boxes only, much faster for large models.</div></span></label>
        ${I.onlyChanges ? '<div class="pAgain"><button class="btn" id="smPickFresh" title="Takes as long as the first snapshot">Read everything again</button><div class="s">Start snapshot reads only what changed since the last snapshot.</div></div>' : ''}</div>
      <div class="pf"><button class="btn" id="smPickAll" ${links.length ? '' : 'hidden'}>All links</button><button class="btn" id="smPickNone" ${links.length ? '' : 'hidden'}>No links</button>
        <span class="sum" id="smPickSum"></span>
        <button class="btn" id="smPickBack">Back</button><button class="btn primary" id="smPickGo">Start snapshot</button></div>`;
    // ticking a box changes only the boxes and the total: the list is not redrawn, so it never jumps
    const sum = () => {
      const chosen = (P.skipHost ? 0 : I.hostCount || 0) + links.filter((l) => l.loaded && !P.skip.has(l.title)).reduce((a, l) => a + per(l), 0);
      const all = (I.hostCount || 0) + links.filter((l) => l.loaded).reduce((a, l) => a + per(l), 0);
      $('smPickSum').textContent = `${fmtN(chosen)} of ${fmtN(all)} elements`;
      $('smPickGo').disabled = !chosen && P.skipHost && !links.some((l) => l.loaded && !P.skip.has(l.title));
      box.querySelectorAll('[data-li]').forEach((c) => { const l = links[+c.dataset.li]; c.checked = l.loaded && !P.skip.has(l.title); });
      $('smPickHost').checked = !P.skipHost;
    };
    sum();
    const pl = box.querySelector('.pl');
    pl.scrollTop = keepScroll;
    pl.onscroll = () => { P.scroll = pl.scrollTop; };
    box.querySelectorAll('[data-li]').forEach((c) => { c.onchange = () => { const l = links[+c.dataset.li]; if (c.checked) P.skip.delete(l.title); else P.skip.add(l.title); sum(); }; });
    $('smPickHost').onchange = (e) => { P.skipHost = !e.target.checked; sum(); };
    $('smPickMesh').onchange = (e) => { P.mesh = e.target.checked; };
    $('smPickAll').onclick = () => { P.skip.clear(); sum(); };
    $('smPickNone').onclick = () => { links.forEach((l) => P.skip.add(l.title)); sum(); };
    $('smPickBack').onclick = () => { S.picking = null; render(); };
    const go = async (readAll) => {
      const choice = { skipLinks: links.filter((l) => P.skip.has(l.title)).map((l) => l.title), mesh: P.mesh, skipHost: !!P.skipHost };
      if (readAll) choice.readAll = true; // this time only
      const before = await o.bridgeFetch('/snapshot/progress').catch(() => null);
      startSnapshot(before, choice);
    };
    $('smPickGo').onclick = () => go(false);
    if ($('smPickFresh')) $('smPickFresh').onclick = () => go(true);
  }

  async function pollProgress() {
    const T = S.taking;
    if (!T) return;
    const p = await o.bridgeFetch('/snapshot/progress').catch(() => null);
    if (S.taking !== T) return;
    if (!p) T.fails = (T.fails || 0) + 1;
    else if (p.ok === false && /404|not found/i.test(p.message || '')) T.noProgress = true;
    else { T.fails = 0; T.last = p; }
    paintProgress();
    // a snapshot that runs in the background (add-in 2.8.1+) ends when its progress says done / failed
    if (T.background && p && p.ok !== false && p.seq > T.seq0 && !p.running) {
      return endTake(p.stage === 'done', p.stage === 'done' ? p.message : (p.message === 'Cancelled' ? 'Snapshot cancelled.' : 'Snapshot failed: ' + (p.message || 'error')));
    }
    if (T.background && (T.fails || 0) > 40) return endTake(false, 'Lost the connection to Revit while the snapshot was running. Check Revit, then open Snapshots again.');
    T.timer = setTimeout(pollProgress, 500);
  }

  function startTaking(seq0, t0, background, noProgress = false) {
    clearTimeout(S.taking?.timer);
    S.taking = { t0, seq0, last: null, noProgress, background };
    render();
    S.taking.timer = setTimeout(pollProgress, 300);
  }

  async function endTake(ok, message) {
    if (!S.taking) return;
    clearTimeout(S.taking.timer);
    S.taking = null;
    if (ok) { o.toast(message || 'Snapshot saved.', 'success', 6000); S.pk = null; S.mk = null; S.q = ''; }
    else o.toast(message || 'Snapshot failed.', /cancel/i.test(message || '') ? 'info' : 'error', 9000);
    if (!root.classList.contains('open')) return;
    await load();
    if (ok) choose(true), render();
  }

  /** Take snapshot now: first ask which linked models to include (add-in 2.9.2+), then start. */
  async function takeSnapshot() {
    if (S.taking || S.picking) return;
    const before = await o.bridgeFetch('/snapshot/progress').catch(() => null);
    if (before && before.ok !== false && before.running) return startTaking(before.seq - 1, Date.now() - (before.elapsed || 0) * 1000, true);
    if (before && before.ok !== false) {
      S.picking = { loading: true };
      render();
      const r = await Promise.race([o.bridgeFetch('/snapshot-links', {}).catch(() => null), new Promise((res) => setTimeout(() => res(null), 30000))]);
      if (!S.picking) return; // closed meanwhile
      const info = r && r.ok && r.snapshotLinks;
      if (info && ((info.links || []).length || info.onlyChanges)) {
        S.picking = { info, skip: new Set(info.links.filter((l) => l.skip).map((l) => l.title)), mesh: info.mesh !== false, skipHost: !!info.skipHost };
        return render();
      }
      S.picking = null;
      if (r && r.ok === false && !/not found|404/i.test(r.message || '')) { render(); return o.toast('Snapshot: ' + (r.message || 'Revit did not answer.'), 'error', 9000); }
    }
    startSnapshot(before, null);
  }

  async function startSnapshot(before, choice) {
    const note = (S.noteDraft || '').trim();
    S.picking = null;
    startTaking(before && before.ok !== false ? (before.seq || 0) : 0, Date.now(), false, !before || before.ok === false);
    const r = await o.bridgeFetch('/snapshot', { note, ...(choice || {}) }).catch(() => null);
    if (r && r.ok) S.noteDraft = '';
    if (!S.taking) return;
    if (r && r.ok && (r.started || r.queued)) { S.taking.background = true; return; } // poll until done
    endTake(!!(r && r.ok), r && r.ok ? r.message : r?.message === 'Cancelled' ? 'Snapshot cancelled.' : 'Snapshot failed: ' + (r?.message || 'Revit is not connected.'));
  }

  /** A snapshot started in Revit (ribbon button) or before a reload: show its progress too. */
  async function attachRunning() {
    if (S.taking || S.source !== 'bridge') return;
    const p = await o.bridgeFetch('/snapshot/progress').catch(() => null);
    if (p && p.ok !== false && p.running && !S.taking) startTaking(p.seq - 1, Date.now() - (p.elapsed || 0) * 1000, true);
  }

  async function load() {
    S.loading = true;
    render();
    if (S.source === 'bridge') {
      let data;
      try { data = await o.bridgeFetch('/snapshots'); } catch (_) { data = null; }
      if (!data || data.ok === false) {
        S.items = []; S.catalog = {}; S.current = null; S.offline = true;
      } else {
        S.offline = false;
        S.items = data.snapshots || [];
        S.relOk = S.items.some((it) => it.rel);
        S.catalogError = data.catalogError || '';
        if (!S.catalogError) S.catalog = data.catalog || {}; // not readable now: keep the names that were read before
        S.current = data.current || (data.document ? { title: data.document } : null);
        S.dir = data.dir || '';
        S.settingsError = data.settingsError || '';
        S.document = data.document || '';
        // add-in older than 2.8: no rel, the file is found by model + name
        for (const it of S.items) if (!it.rel) it.rel = (it.model || '') + '/' + it.name;
        attachRunning();
      }
    }
    // the open model, written by an older add-in, has no keys: match it by title
    if (S.current && !S.current.modelKey && S.current.title) {
      const t = low(S.current.title);
      const it = S.items.find((x) => low(x.info?.title || x.model) === t);
      if (it) { const k = keysOf(it.info || { title: it.model }, it.model); S.current = { ...S.current, projectKey: k.pk || null, modelKey: k.mk }; }
    }
    projects = groupSnapshots(S.items, S.catalog, S.current);
    S.loading = false;
    choose();
    render();
    listChanged();
  }

  /** Keep the selection valid: open model first, else the last used, else the newest. */
  function choose(force) {
    const list = visibleProjects();
    if (force || !list.some((p) => p.key === S.pk)) {
      const cur = list.find((p) => p.isCurrent);
      S.pk = (cur || list[0])?.key || null;
      S.mk = null;
    }
    const P = list.find((p) => p.key === S.pk);
    if (P && !P.models.some((m) => m.key === S.mk)) S.mk = (P.models.find((m) => m.isCurrent) || P.models[0])?.key || null;
    saveSel();
  }

  async function saveCatalog(mut) {
    if (S.source !== 'bridge') { o.toast('Names and notes are saved by the Revit add-in. Open Revit to edit them.', 'warn', 6000); return false; }
    // read again just before writing, so a change made by someone else in the shared folder is kept
    const read = () => o.bridgeFetch('/snapshots').then((d) => (d && d.ok !== false && d.catalog && !d.catalogError ? d.catalog : null)).catch(() => null);
    const names = (c) => ['projects', 'models', 'snaps'].reduce((n, k) => n + Object.keys(c?.[k] || {}).length, 0);
    let fresh = await read();
    // An add-in before 2.14.1 answers "no names" when it cannot read the file (OneDrive holds it for a moment). Writing then would wipe every name.
    for (let i = 0; i < 2 && (!fresh || (!names(fresh) && names(S.catalog))); i++) { await new Promise((r) => setTimeout(r, 700)); fresh = await read(); }
    if (!fresh || (!names(fresh) && names(S.catalog))) { o.toast('Not saved: the file with the names and notes (catalog.json in the snapshot folder) cannot be read now. It may be open in another program or still syncing. Try again in a moment.', 'error', 10000); return false; }
    const c = { version: 1, projects: {}, models: {}, snaps: {}, ...fresh };
    mut(c);
    const r = await o.bridgeFetch('/snapshots/catalog', c).catch(() => null);
    if (!r || r.ok === false) { o.toast('Could not save: ' + (r?.message || 'Revit is not connected (add-in 2.8 or newer is needed).'), 'error', 8000); return false; }
    S.catalog = c;
    projects = groupSnapshots(S.items, S.catalog, S.current);
    listChanged();
    return true;
  }
  const setEntry = (c, kind, key, patch) => {
    const t = c[kind] || (c[kind] = {});
    const e = { ...(t[key] || {}), ...patch };
    for (const k of Object.keys(e)) if (e[k] === '' || e[k] == null) delete e[k];
    if (Object.keys(e).length) t[key] = e; else delete t[key];
  };

  /** Progress card while a picked version is downloaded and read (same card as taking a snapshot). */
  function paintLoad(box) {
    const L = S.loadProg;
    box.hidden = !L;
    if (!L) return;
    const known = L.pct != null;
    box.classList.toggle('ind', !known);
    const q = (c) => box.querySelector(c);
    const cb = q('#smCancel'); if (cb) cb.hidden = true;
    q('.pc').textContent = known ? L.pct.toFixed(L.pct < 10 ? 1 : 0) + '%' : '';
    if (known) q('.bar i').style.width = L.pct + '%';
    q('.st').textContent = L.stage;
    q('.st').title = L.stage;
    q('.eta').textContent = fmtDur((Date.now() - L.t0) / 1000) + ' elapsed';
    q('.l2').textContent = L.detail || '';
  }
  function setLoad(patch) {
    S.loadProg = patch ? Object.assign(S.loadProg || { t0: Date.now() }, patch) : null;
    paintLoad($('smProg') || document.createElement('div'));
    const go = root.querySelector('#smGo');
    if (go) { go.disabled = !!patch; if (patch) go.textContent = 'Loading…'; else render(); }
  }

  async function fetchFile(v) {
    if (S.source === 'folder') return S.folderFiles.get(v.rel);
    const url = S.relOk
      ? `${o.bridge}/snapshots/file?rel=${encodeURIComponent(v.rel)}`
      : `${o.bridge}/snapshots/file?model=${encodeURIComponent(v.model)}&name=${encodeURIComponent(v.name)}`;
    const res = await fetch(url, { headers: o.bridgeHeaders?.(undefined) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('Content-Length')) || 0;
    const keyed = (f) => { f.mcKey = v.rel || `${v.model}/${v.name}`; return f; }; // snapshots never change: this identifies it for the cache
    if (!res.body || !res.body.getReader) return keyed(new File([await res.blob()], v.name));
    const rd = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(value); got += value.length;
      setLoad({ pct: total ? Math.min(99, (got / total) * 100) : null, detail: `${(got / 1048576).toFixed(1)}${total ? ' of ' + (total / 1048576).toFixed(1) : ''} MB downloaded` });
    }
    return keyed(new File(parts, v.name));
  }

  async function pick(side, M, v) {
    // A and B are always two versions of the same model
    const other = S.pick[side === 'A' ? 'B' : 'A'];
    if (other && other.modelKey !== M.key) { S.pick[side === 'A' ? 'B' : 'A'] = null; }
    if (other && other.rel === v.rel) { o.toast('Choose two different versions.', 'warn'); return; }
    S.pick[side] = { rel: v.rel, modelKey: M.key, projectKey: M.project, label: `${M.label} · #${v.no} ${fmtWhen(v.takenAt)}`, v };
    render();
  }

  async function loadPicked() {
    const sides = o.isView() ? ['B'] : ['A', 'B'];
    const todo = sides.filter((sd) => S.pick[sd]);
    setLoad({ t0: Date.now(), pct: null, stage: 'Starting...', detail: '' });
    for (const [k, side] of todo.entries()) {
      const p = S.pick[side];
      const of = todo.length > 1 ? ` (version ${k + 1} of ${todo.length})` : '';
      try {
        setLoad({ pct: null, stage: `Downloading${of}`, detail: p.label });
        const f = await fetchFile(p.v);
        setLoad({ pct: null, stage: `Reading the snapshot${of}`, detail: `${(f.size / 1048576).toFixed(1)} MB · ${p.label}` });
        await new Promise((r) => setTimeout(r, 30)); // let the card paint before the heavy work
        if (await o.chooseFile(side, f) === false) { setLoad(null); render(); return; } // it said why; going on would compare with the file loaded before
      } catch (err) {
        setLoad(null);
        o.toast('Could not load the snapshot: ' + String(err && err.message || err), 'error', 8000);
        render();
        return;
      }
    }
    setLoad(null);
    close();
    const { A, B } = S.pick, view = o.isView();
    keepLast(view ? { k: 'view', pk: B?.projectKey, mk: B?.modelKey, rels: [B?.rel], label: B?.label } : { k: 'compare', pk: B?.projectKey, mk: B?.modelKey, rels: [A?.rel, B?.rel], label: `${A?.label || ''} → #${B?.v.no} ${fmtWhen(B?.v.takenAt)}` });
    if (!view) o.runCompare();
  }

  // ---------------------------------------------------------------- what was open last, to open it again after the page was closed or reloaded
  const LAST = 'mc.last.v1';
  function keepLast(x) {
    if (S.source === 'bridge' && x.pk) jset(LAST, x); else { try { localStorage.removeItem(LAST); } catch (_) { /* ignore */ } } // a folder cannot be read again without asking
    o.onLast?.();
  }
  const last = () => { const x = jget(LAST, null); return x && x.k && x.label ? x : null; };
  async function reopen() {
    const x = last();
    if (!x || S.loadProg) return;
    const gone = (why) => o.toast(`${why} "${x.label}" could not be opened again.`, 'warn', 8000);
    S.source = 'bridge'; S.q = ''; S.pk = x.pk; S.mk = x.mk || null;
    root.classList.add('open');
    S.edit = null; S.del = null;
    document.addEventListener('keydown', onKey);
    const wantView = x.k === 'view' || x.k === 'team';
    if (wantView !== o.isView()) o.setMode(wantView ? 'view' : 'compare');
    await load();
    if (S.offline) { gone('Revit is not connected.'); return; }
    const P = projects.find((p) => p.key === x.pk);
    if (!P) { gone('The project is not in the list any more.'); return; }
    S.pk = x.pk;
    if (x.k === 'team') { await openTeam(P, x.on); return; }
    if (x.k === 'scope') { S.scope = x.scope; S.scopeDate = x.date || ''; S.scopeOwn = x.own || {}; render(); await loadScope(); return; }
    const M = P.models.find((m) => m.key === x.mk), v = (x.rels || []).map((rel) => M?.versions.find((y) => y.rel === rel));
    if (!M || v.some((y) => !y)) { gone('A snapshot was deleted.'); return; }
    S.scope = 'one'; S.mk = x.mk;
    S.pick.A = S.pick.B = null;
    await pick('B', M, v[v.length - 1]);
    if (v.length === 2) await pick('A', M, v[0]);
    await loadPicked();
  }

  const has3d = new Map(); // rel -> was the snapshot taken with 3D on (snapshots never change)
  /** Reads only the start of a snapshot file: the list does not say whether it holds 3D shapes. */
  async function is3d(v) {
    if (has3d.has(v.rel)) return has3d.get(v.rel);
    let yes = false;
    const stop = new AbortController();
    try {
      const f = S.source === 'folder' ? S.folderFiles.get(v.rel) : null;
      const body = f ? f.stream() : (await fetch(`${o.bridge}/snapshots/file?rel=${encodeURIComponent(v.rel)}`, { signal: stop.signal, headers: o.bridgeHeaders?.(undefined) })).body;
      const rd = body.pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      while (text.length < 262144) {
        const { value, done } = await rd.read();
        if (done) break;
        text += value;
        const m = /"includesMesh":(true|false)/.exec(text);
        if (m) { yes = m[1] === 'true'; break; }
      }
      rd.cancel().catch(() => {});
    } catch (_) { return false; } finally { stop.abort(); }
    has3d.set(v.rel, yes);
    return yes;
  }

  const SHAPES_MAX = 150e6; // bytes; reading a larger file only for its shapes would take minutes
  /** For a file of the Team view scanned with 3D off: the newest 3D scans of the same Revit file that hold its ticked models. */
  async function shapesFor(f) {
    if (S.source === 'bridge' && !S.relOk) return [];
    if (await is3d(f.v)) return [];
    const holds = (v, link) => (link ? (v.links || []).some((l) => linkKey(l) === link) : !v.skippedHost);
    const out = [];
    for (const link of [...(f.host ? [null] : []), ...f.links.map((l) => l.key)]) {
      if (out.some((v) => holds(v, link))) continue;
      for (const v of f.model.versions) if (v !== f.v && !(v.size > SHAPES_MAX) && holds(v, link) && await is3d(v)) { out.push(v); break; }
    }
    return out;
  }

  /** @param only keys of the rows to open (the same view again); default: what is ticked */
  async function openTeam(P, only) {
    const rows = only ? teamRows(P).filter((e) => only.includes(e.key)) : teamOn(P);
    if (!rows.length || S.loadProg) return;
    setLoad({ t0: Date.now(), pct: null, stage: 'Starting...', detail: '' });
    try {
      const plan = teamPlan(rows), files = new Map(); // one download per file
      const get = async (v, stage, detail) => {
        if (!files.has(v.rel)) { setLoad({ pct: null, stage, detail }); files.set(v.rel, await fetchFile(v)); }
        return files.get(v.rel);
      };
      const specs = [];
      for (const [k, f] of plan.entries()) {
        const file = await get(f.v, `Downloading ${k + 1} of ${plan.length}`, f.label), shapes = [];
        for (const v of await shapesFor(f)) shapes.push(await get(v, 'Downloading the 3D shapes', f.label));
        specs.push({ ...f, file, shapes });
      }
      await o.chooseTeam(specs, rows.length, (stage, detail) => setLoad({ pct: null, stage, detail }));
      // remember what was shown: the next newer scan of a model shown here is marked "New"
      const seen = jget(TEAM_SEEN, {});
      for (const k of Object.keys(seen)) if (k.startsWith(P.key + '|')) delete seen[k];
      for (const e of rows) seen[P.key + '|' + e.key] = e.v.rel;
      jset(TEAM_SEEN, seen); jset(TEAM_PIN, P.key);
      teamBadge();
      setLoad(null);
      close();
      keepLast({ k: 'team', pk: P.key, on: rows.map((e) => e.key), label: `${P.label}: ${rows.length === 1 ? rows[0].label : rows.length + ' models together'}` });
    } catch (err) {
      setLoad(null);
      o.toast('Could not open the team view: ' + String(err && err.message || err), 'error', 9000);
      render();
    }
  }

  // The list is read again now and then, so a newer version made by a colleague shows up (as a mark on the Snapshots button).
  async function quietRefresh() {
    if (document.hidden || S.source !== 'bridge' || S.loading || S.taking || S.loadProg) return;
    let data;
    try { data = await o.bridgeFetch('/snapshots'); } catch (_) { return; }
    if (!data || data.ok === false) return;
    const items = data.snapshots || [];
    if (!items.length) return;
    for (const it of items) if (!it.rel) it.rel = (it.model || '') + '/' + it.name;
    const changed = items.length !== S.items.length || items[items.length - 1]?.rel !== S.items[S.items.length - 1]?.rel;
    S.items = items; if (!data.catalogError) S.catalog = data.catalog || S.catalog;
    projects = groupSnapshots(S.items, S.catalog, S.current);
    teamBadge();
    listChanged();
    if (changed && root.classList.contains('open') && !S.edit && !S.del && !S.picking && !root.querySelector('input:focus, textarea:focus')) { choose(); render(); }
  }
  setInterval(quietRefresh, 60000);
  setTimeout(() => { quietRefresh(); }, 4000);

  // ---------------------------------------------------------------- render
  function render() {
    if (!root.classList.contains('open')) return;
    const view = o.isView();
    const list = visibleProjects();
    const P = list.find((p) => p.key === S.pk) || null;
    const M = P ? P.models.find((m) => m.key === S.mk) || null : null;
    const nAll = S.items.length;
    const status = S.source === 'folder'
      ? `<span class="badge grey" title="Snapshots read from a folder (no Revit). Names, notes and delete need Revit.">Folder</span>`
      : S.offline ? '<span class="badge grey">Revit not connected</span>'
        : `<span class="badge grey" title="${esc(S.dir)}">${fmtN(nAll)} snapshot${nAll === 1 ? '' : 's'}</span>`;

    const projHtml = list.map((p) => `
      <div class="it${p.key === S.pk ? ' on' : ''}" data-pk="${esc(p.key)}">
        <div class="t" title="${esc(p.label)}">${esc(p.label)}${p.isCurrent ? '<span class="badge" title="The model open in Revit belongs to this project">Open</span>' : ''}</div>
        <div class="s">${p.models.length} model${p.models.length === 1 ? '' : 's'} · ${p.count} version${p.count === 1 ? '' : 's'}${p.last ? ' · ' + esc(fmtWhen(p.last)) : ''}</div>
        ${p.key !== LEGACY_PK && S.source === 'bridge' ? `<button class="ib ed" data-edit="projects" data-key="${esc(p.key)}" title="Rename / note">✎</button>` : ''}
      </div>${S.edit?.kind === 'projects' && S.edit.key === p.key ? editHtml(p.label, p.note, 'Project name shown here (the files are not changed)') : ''}`).join('');

    const modelHtml = P ? P.models.map((m) => `
      <div class="it${m.key === S.mk ? ' on' : ''}" data-mk="${esc(m.key)}">
        <div class="t" title="${esc(m.label)}${m.path ? '\n' + esc(m.path) : ''}">${m.cloud ? '☁ ' : ''}${esc(m.label)}${m.isCurrent ? '<span class="badge" title="Open in Revit now">Open</span>' : ''}</div>
        <div class="s">${m.versions.length} version${m.versions.length === 1 ? '' : 's'}${m.last ? ' · latest ' + esc(fmtWhen(m.last)) : ''}</div>
        ${S.source === 'bridge' ? `<button class="ib ed" data-edit="models" data-key="${esc(m.key)}" title="Rename, note, or move to another project">✎</button>` : ''}
      </div>${S.edit?.kind === 'models' && S.edit.key === m.key ? editHtml(m.label, m.note, 'Model name shown here', moveHtml(m)) : ''}`).join('')
      : '';

    const teamHtml = P && P.models.length && P.key !== LEGACY_PK && o.chooseTeam ? (() => {
      const all = teamRows(P);
      if (!all.length) return '';
      const news = new Set(teamNews(P).map((e) => e.key));
      const on = new Set(teamOn(P).map((e) => e.key)), n = on.size;
      const also = (e) => { const x = [...new Set(e.sources.slice(1).map((s) => s.model.label))]; return x.length ? '\nAlso in the snapshot of ' + x.join(', ') + ' (drawn once)' : ''; };
      const line = (e) => [fmtWhen(e.v.takenAt), e.sub, e.v.takenBy].filter(Boolean).join(' · ');
      return `<div class="team"><div class="th">Team view<span class="s">tick what to open</span></div>
        <div class="ta"><span>${n} of ${all.length} model${all.length === 1 ? '' : 's'}</span><button class="lk" data-teamall="1"${n === all.length ? ' disabled' : ''}>All</button><button class="lk" data-teamall="0"${n ? '' : ' disabled'}>None</button></div>
        <div class="tl">${all.map((e) => `<label class="tr${on.has(e.key) ? '' : ' off'}"><input type="checkbox" data-team="${esc(e.key)}"${on.has(e.key) ? ' checked' : ''}><span class="tn" title="${esc(e.label)}${e.sub ? ' (' + esc(e.sub) + ')' : ''}${esc(also(e))}">${esc(e.label)}${e.isCurrent ? '<span class="badge" title="Open in Revit now">Open</span>' : ''}${news.has(e.key) ? '<span class="badge new" title="A newer scan than the one you last looked at">New</span>' : ''}</span><span class="ts" title="${esc(line(e))}">${esc(line(e))}</span></label>`).join('')}</div>
        <div class="tb"><button class="btn primary" id="smTeam"${n && !S.loadProg ? '' : ' disabled'}>${n === 1 ? 'Open 1 model' : `Open ${n} together`}</button><span class="n" style="flex:1 1 90px;color:var(--muted);font-size:11px">${P.models.some((m) => m.isCurrent) ? 'Jump to Revit works from the open model' : 'Open a model in Revit to jump from it'}</span></div></div>`;
    })() : '';

    let verHtml = '<div class="empty">Choose a model.</div>';
    if (M) {
      const latestPrev = previousOf(M);
      verHtml = `<div class="vhd">
          <div class="t">${M.cloud ? '☁ ' : ''}${esc(M.label)}</div>
          <div class="s">${esc(P.label)}${M.path ? ' · ' + esc(M.path) : ''}</div>
          ${M.note ? `<div class="s" style="white-space:pre-wrap">${esc(M.note)}</div>` : ''}
          <div class="row">
            ${view ? '' : `<button class="btn" id="smLatest" ${latestPrev ? '' : 'disabled'} title="${latestPrev ? 'A = the version before the latest that scanned the same models, B = the latest' : 'No earlier version scanned the same models as the latest one'}">Latest vs previous</button>`}
            ${(() => { const t = M.versions.filter((v) => v.seconds != null); return t.length ? `<span class="n" title="Time from start to file saved, ${t.length} of ${M.versions.length} versions recorded">Snapshot time: last ${esc(fmtDur(t[0].seconds))} · average ${esc(fmtDur(t.reduce((a, v) => a + v.seconds, 0) / t.length))}</span>` : ''; })()}
            ${M.versions.some((v) => v.matched) ? '<span class="n warn" title="These files were made by an older add-in without project information; they were put here because the model name matches.">Includes older snapshots matched by name</span>' : ''}
          </div>
        </div>
        <table><thead><tr>${view ? '<th></th>' : '<th title="Old version">A</th><th title="New version">B</th>'}<th>#</th><th>Taken</th><th>Name / note</th><th>By</th><th>Elements</th><th title="How long the snapshot took in Revit, from start to file saved">Time</th><th></th></tr></thead><tbody>
        ${(S.sort === 'oldest' ? M.versions.slice().reverse() : M.versions).map((v) => {
          const isA = S.pick.A?.rel === v.rel, isB = S.pick.B?.rel === v.rel;
          const ed = S.edit?.kind === 'snaps' && S.edit.key === v.rel;
          const del = S.del === v.rel;
          return `<tr class="${isA ? 'pA' : isB ? 'pB' : ''}" data-rel="${esc(v.rel)}">
            ${view ? `<td><button class="ab b${isB ? ' on' : ''}" data-pick="B" title="Open this version">${isB ? '✓' : 'Open'}</button></td>`
              : `<td><button class="ab a${isA ? ' on' : ''}" data-pick="A" title="Use as old version (A)">A</button></td><td><button class="ab b${isB ? ' on' : ''}" data-pick="B" title="Use as new version (B)">B</button></td>`}
            <td class="n">${v.no}</td>
            <td style="white-space:nowrap">${esc(fmtWhen(v.takenAt) || v.name)}<div class="n">${esc(TRIGGER[v.trigger] || v.trigger || '')}${v.legacy ? ' · older format' : ''}</div></td>
            <td>${ed ? `<input type="text" id="smLbl" value="${esc(v.label)}" placeholder="Name, e.g. Issued for tender" style="width:100%"><textarea id="smNt" rows="2" placeholder="Note" style="width:100%;margin-top:4px">${esc(v.note)}</textarea>
                <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:4px"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="save">Save</button></div>`
              : `${v.label ? `<div class="lb">${esc(v.label)}</div>` : ''}${v.note ? `<div class="nt">${esc(v.note)}</div>` : (v.label ? '' : '<span class="n">—</span>')}`}</td>
            <td class="n">${esc(v.takenBy || '')}</td>
            <td class="n" style="white-space:nowrap">${fmtN(v.count)}<div>${v.size ? fmtSize(v.size) : ''}</div></td>
            <td class="n" style="white-space:nowrap" title="${v.seconds != null ? 'Snapshot took ' + esc(fmtDur(v.seconds)) : 'Not recorded (older add-in)'}">${v.seconds != null ? esc(fmtDur(v.seconds)) : '—'}${v.seconds > 0 && v.count / v.seconds >= 1 ? `<div title="Elements per second">${fmtN(Math.round(v.count / v.seconds))}/s</div>` : ''}</td>
            <td style="white-space:nowrap">${S.source === 'bridge' ? (del
              ? `<div class="warn">Delete?</div><div style="display:grid;gap:4px"><button class="btn" data-act="delyes" style="color:#dc2626">Delete</button><button class="btn" data-act="delno">Keep</button></div>`
              : `<button class="ib" data-act="edit" title="Name / note">✎</button><button class="ib" data-act="del" title="Delete (moved to the _deleted folder)">🗑</button>`) : ''}</td>
          </tr>`;
        }).join('')}
        </tbody></table>`;
    }

    const empty = !S.loading && !nAll;
    const pA = S.pick.A, pB = S.pick.B;
    const scoped = !view && S.scope !== 'one' && !!o.chooseScope;
    const scP = scoped ? scopeProject() : null, scRows = scP ? scopeRows(scP) : [], scOn = scRows.filter((r) => r.on);
    const scBytes = [...new Map(scOn.flatMap((r) => [r.a, r.b]).map((v) => [v.rel, v.size || 0])).values()].reduce((x, y) => x + y, 0);
    const canGo = view ? !!pB : scoped ? scOn.length > 0 : !!(pA && pB);
    const reversed = !view && !scoped && !!pA && !!pB && Date.parse(pA.v.takenAt || '') > Date.parse(pB.v.takenAt || '');
    const scopeBar = view || !o.chooseScope ? '' : `<div class="scBar"><span class="n">Compare</span><span class="scSeg" role="group" aria-label="What to compare">${[['one', 'One model', 'Two versions of one model'], ['several', 'Several models', 'Tick the models: one discipline or several'], ['all', 'All (whole project)', 'Every model of the project, before and after']].map(([k, t, tip]) => `<button data-scope="${k}" class="${S.scope === k ? 'on' : ''}" aria-pressed="${S.scope === k}" title="${tip}">${t}</button>`).join('')}</span></div>`;
    root.innerHTML = `<div class="sm" role="dialog" aria-label="Snapshots">
      <div class="smHd">
        <b>Snapshots</b>${status}
        <input type="search" id="smQ" placeholder="Search project, model, note, person, date..." value="${esc(S.q)}">
        <select id="smSort" title="Sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A-Z</option></select>
        <span class="sp"></span>
        ${S.source === 'bridge' && !S.offline ? `<input type="text" id="smNote" placeholder="Note for a new snapshot" style="width:190px" value="${esc(S.noteDraft)}"><button class="btn primary" id="smTake" title="Snapshot of the model open in Revit"${S.taking || S.picking ? ' disabled' : ''}>${S.taking ? 'Taking snapshot...' : 'Take snapshot now'}</button>` : ''}
        <button class="btn" id="smFolder" title="Read snapshots from a folder (e.g. a shared OneDrive folder), no Revit needed">Open folder...</button>
        ${S.source === 'folder' ? '<button class="btn" id="smBridge" title="List the snapshots from Revit again">From Revit</button>' : ''}
        <button class="btn" id="smClose" title="Close (Esc)">✕</button>
      </div>
      ${S.source === 'bridge' && S.offline ? '<div class="smNote">Revit is not connected. Open Revit with the Model Compare add-in, or click <b>Open folder...</b> and choose the snapshot folder (Documents\\Model Compare\\Snapshots, or your shared folder).</div>' : ''}
      ${S.source === 'bridge' && !S.offline && S.settingsError ? `<div class="smNote warn" style="white-space:pre-line">⚠ ${esc(S.settingsError)}</div>` : ''}
      ${S.loading ? '<div class="empty">Loading snapshots...</div>' : empty
        ? `<div class="empty">No snapshots yet. ${S.source === 'bridge' && !S.offline ? 'Click <b>Take snapshot now</b>, or use the Snapshot button in the Revit ribbon. Nothing is saved automatically.' : ''}</div>`
        : `${scopeBar}<div class="smBody${scoped ? ' scoped' : ''}">
          <div class="col" id="smProj"><div class="colHd">Projects <span style="font-weight:400">${list.length}</span></div>${projHtml || '<div class="empty">Nothing matches the search.</div>'}</div>
          ${scoped ? `<div class="col" id="smScope">${scopeHtml(scP, scRows)}</div>` : `<div class="col" id="smModels"><div class="colHd">Models <span style="font-weight:400">${P ? P.models.length : ''}</span></div>${teamHtml}${modelHtml}</div>
          <div class="col" id="smVers">${verHtml}</div>`}
        </div>`}
      <div class="smPick" id="smPick" hidden role="dialog" aria-label="What to include in the snapshot"></div>
      <div class="smProg" id="smProg" hidden role="status" aria-live="polite"><div class="l1"><span class="pc"></span><span class="st"></span><span class="eta"></span><button class="btn" id="smCancel" title="Stop this snapshot (nothing is saved)">Cancel</button></div><div class="bar"><i></i></div><div class="l2"></div></div>
      <div class="smFt">
        ${view ? `<span class="chip b"><i>Open</i> ${pB ? esc(pB.label) : 'choose a version'}</span>`
          : scoped ? `<span class="n">${scOn.length ? `${fmtSize(scBytes)} of snapshots to read` : 'Nothing to compare yet'}</span>`
          : `<span class="chip a"><i>A</i> ${pA ? esc(pA.label) : 'old version'}</span><span class="chip b"><i>B</i> ${pB ? esc(pB.label) : 'new version'}</span>`}
        ${reversed ? '<span class="n warn" role="status">A (old) was taken after B (new).</span><button class="btn" id="smSwap">Swap A and B</button>' : ''}
        <span class="sp"></span>
        ${!scoped && (pA || pB) ? '<button class="btn" id="smClear">Clear</button>' : ''}
        <button class="btn primary" id="smGo" ${canGo && !S.loadProg ? '' : 'disabled'}>${S.loadProg ? 'Loading…' : view ? 'Open' : scoped && scOn.length > 1 ? `Compare ${scOn.length} models` : 'Compare'}</button>
      </div>
    </div>`;
    bind(list, P, M);
    o.onPaint?.();
  }

  function editHtml(label, note, hint, extra = '') {
    return `<div class="edit" data-editbox="1"><input type="text" id="smLbl" value="${esc(label)}" title="${esc(hint)}"><textarea id="smNt" rows="2" placeholder="Note">${esc(note || '')}</textarea>${extra}
      <div class="row"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="save">Save</button></div></div>`;
  }
  function moveHtml(m) {
    const opts = projects.filter((p) => p.key !== LEGACY_PK).map((p) => `<option value="${esc(p.key)}"${p.key === m.project ? ' selected' : ''}>${esc(p.label)}</option>`).join('');
    return `<label class="n" style="color:var(--muted);font-size:11px">Project <select id="smMove" style="width:100%">${m.project === LEGACY_PK ? `<option value="${LEGACY_PK}" selected>${esc(LEGACY_LABEL)}</option>` : ''}${opts}</select></label>`;
  }

  function bind(list, P, M) {
    const $ = (id) => root.querySelector('#' + id);
    const q = $('smQ');
    if (q) {
      q.oninput = () => { S.q = q.value; choose(); render(); const n = $('smQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    }
    if ($('smSort')) { $('smSort').value = S.sort; $('smSort').onchange = (e) => { S.sort = e.target.value; try { localStorage.setItem('mc.snap.sort', S.sort); } catch (_) { /* ignore */ } render(); }; }
    $('smClose').onclick = close;
    $('smFolder').onclick = () => folderInput.click();
    if ($('smBridge')) $('smBridge').onclick = () => { S.source = 'bridge'; S.pick = { A: null, B: null }; load(); };
    if ($('smSwap')) $('smSwap').onclick = () => { S.pick = { A: S.pick.B, B: S.pick.A }; render(); };
    if ($('smClear')) $('smClear').onclick = () => { S.pick = { A: null, B: null }; render(); };
    $('smGo').onclick = () => (!o.isView() && S.scope !== 'one' && o.chooseScope ? loadScope() : loadPicked());
    bindScope();
    if ($('smTake')) $('smTake').onclick = takeSnapshot;
    if ($('smNote')) $('smNote').oninput = (e) => { S.noteDraft = e.target.value; };
    paintPicker();
    $('smCancel').onclick = async () => {
      const c = $('smCancel'); c.disabled = true; c.textContent = 'Cancelling...';
      if (S.taking) S.taking.cancelling = true;
      const T = S.taking, r = await o.bridgeFetch('/snapshot/cancel', {}).catch(() => null);
      if (!T || S.taking !== T) return;
      if (r && r.cancelled) return endTake(false, 'Snapshot cancelled.'); // Revit had not started it yet
      // not stopping (no answer, already being saved, or not started yet): the button can be used again
      if (!r || r.ok === false || r.cancelling === false) { T.cancelling = false; paintProgress(); }
    };
    paintProgress();
    root.querySelectorAll('[data-pk]').forEach((e) => e.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      S.pk = e.dataset.pk; S.mk = null; S.edit = null; choose(); render();
    }));
    root.querySelectorAll('[data-mk]').forEach((e) => e.addEventListener('click', (ev) => {
      if (ev.target.closest('button')) return;
      S.mk = e.dataset.mk; S.edit = null; saveSel(); render();
    }));
    root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      S.edit = S.edit?.key === b.dataset.key ? null : { kind: b.dataset.edit, key: b.dataset.key };
      render();
      root.querySelector('#smLbl')?.focus();
    }));
    const setTeam = (keys, on, focus) => {
      for (const k of keys) if (on) delete S.teamOff[P.key + '|' + k]; else S.teamOff[P.key + '|' + k] = true;
      jset(TEAM_OFF, S.teamOff);
      const at = ['.tl', '#smModels', '#smProj', '#smVers', '.smBody'].map((q) => [q, root.querySelector(q)?.scrollTop || 0]);
      render(); // a redraw keeps the lists where they were
      for (const [q, y] of at) { const e = root.querySelector(q); if (e && y) e.scrollTop = y; }
      [...root.querySelectorAll('[data-team], [data-teamall]')].find(focus)?.focus({ preventScroll: true });
    };
    root.querySelectorAll('[data-team]').forEach((c) => c.addEventListener('change', () => setTeam([c.dataset.team], c.checked, (e) => e.dataset.team === c.dataset.team)));
    root.querySelectorAll('[data-teamall]').forEach((b) => b.addEventListener('click', () => setTeam(teamRows(P).map((e) => e.key), b.dataset.teamall === '1', (e) => e.dataset.teamall && e.dataset.teamall !== b.dataset.teamall)));
    if ($('smTeam') && P) $('smTeam').onclick = () => openTeam(P);
    if ($('smLatest') && M) $('smLatest').onclick = () => {
      S.pick.A = null; S.pick.B = null;
      pick('B', M, M.versions[0]); pick('A', M, previousOf(M));
    };
    if (M) {
      root.querySelectorAll('tr[data-rel]').forEach((tr) => {
        const v = M.versions.find((x) => x.rel === tr.dataset.rel);
        tr.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => {
          const side = b.dataset.pick;
          if (S.pick[side]?.rel === v.rel) { S.pick[side] = null; render(); } else pick(side, M, v);
        }));
        tr.querySelector('[data-act=edit]')?.addEventListener('click', () => { S.edit = { kind: 'snaps', key: v.rel }; render(); root.querySelector('#smLbl')?.focus(); });
        tr.querySelector('[data-act=del]')?.addEventListener('click', () => { S.del = v.rel; render(); });
        tr.querySelector('[data-act=delno]')?.addEventListener('click', () => { S.del = null; render(); });
        tr.querySelector('[data-act=delyes]')?.addEventListener('click', async () => {
          const r = await o.bridgeFetch('/snapshots/delete', { rels: [v.rel] }).catch(() => null);
          S.del = null;
          if (!r || r.ok === false) { o.toast('Could not delete: ' + (r?.message || 'Revit is not connected (add-in 2.8 or newer is needed).'), 'error', 8000); render(); return; }
          for (const s of ['A', 'B']) if (S.pick[s]?.rel === v.rel) S.pick[s] = null;
          o.toast('Snapshot deleted (moved to the _deleted folder).', 'success', 4000);
          await saveCatalog((c) => { if (c.snaps) delete c.snaps[v.rel]; }).catch(() => {});
          load();
        });
      });
    }
    // edit box (project / model / version)
    root.querySelector('[data-act=cancel]')?.addEventListener('click', () => { S.edit = null; render(); });
    root.querySelector('[data-act=save]')?.addEventListener('click', async () => {
      const e = S.edit; if (!e) return;
      const label = root.querySelector('#smLbl').value.trim();
      const note = root.querySelector('#smNt').value.trim();
      const move = root.querySelector('#smMove')?.value;
      const ok = await saveCatalog((c) => {
        if (e.kind === 'snaps') setEntry(c, 'snaps', e.key, { label, note });
        else if (e.kind === 'projects') setEntry(c, 'projects', e.key, { label, note });
        else {
          const m = projects.flatMap((p) => p.models).find((x) => x.key === e.key);
          setEntry(c, 'models', e.key, { label: m && label === m.label && !c.models?.[e.key]?.label ? '' : label, note, project: move && move !== LEGACY_PK && move !== m?.project ? move : (c.models?.[e.key]?.project || '') });
        }
      });
      if (ok) {
        S.edit = null;
        if (move && move !== LEGACY_PK && e.kind === 'models') S.pk = move;
        choose(); render();
      }
    });
    root.querySelector('[data-editbox] input, td #smLbl')?.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') root.querySelector('[data-act=save]').click(); });
  }

  // ---------------------------------------------------------------- folder mode (no Revit)
  const folderInput = document.createElement('input');
  folderInput.type = 'file';
  folderInput.webkitdirectory = true;
  folderInput.multiple = true;
  folderInput.hidden = true;
  document.body.appendChild(folderInput);
  folderInput.addEventListener('change', async () => {
    const files = [...folderInput.files];
    folderInput.value = '';
    if (!files.length) return;
    S.source = 'folder'; S.loading = true; S.pick = { A: null, B: null }; render();
    const items = [];
    let catalog = {};
    const times = new Map(); // folder -> times.json
    S.folderFiles = new Map();
    for (const f of files) {
      const parts = String(f.webkitRelativePath || f.name).split('/');
      const rel = parts.slice(1).join('/');
      if (parts.includes('_deleted')) continue;
      if (rel === 'catalog.json') { try { catalog = JSON.parse(await f.text()); } catch (_) { /* ignore */ } continue; }
      if (f.name === 'times.json') { try { times.set(parts.slice(0, -1).join('/'), JSON.parse(await f.text())); } catch (_) { /* ignore */ } continue; }
      if (!/\.mcsnap\.json\.gz$/i.test(f.name)) continue;
      try {
        const h = await readHeader(f);
        items.push({ rel, model: h.model?.title || parts[parts.length - 2], name: f.name, size: f.size, takenAt: h.takenAt, takenBy: h.takenBy, trigger: h.trigger, note: h.note, count: h.count, revitVersion: h.revitVersion, skippedHost: !!h.skippedHost, links: h.links || [], info: h.model, seconds: secondsFrom(h, f.lastModified), dir: parts.slice(0, -1).join('/') });
        S.folderFiles.set(rel, f);
      } catch (_) { /* not a snapshot */ }
    }
    for (const it of items) { const t = times.get(it.dir)?.[it.name]; if (t && t.seconds > 0) it.seconds = t.seconds; delete it.dir; }
    S.items = items; S.catalog = catalog; S.offline = false;
    if (!items.length) o.toast('No snapshot files (.mcsnap.json.gz) in that folder.', 'warn', 6000);
    await load();
  });

  // ---------------------------------------------------------------- open / close
  function onKey(e) {
    if (e.key === 'Escape' && root.classList.contains('open')) {
      if (S.picking) { S.picking = null; render(); } else if (S.edit || S.del) { S.edit = null; S.del = null; render(); } else close();
    }
  }
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  function open() {
    root.classList.add('open');
    S.edit = null; S.del = null;
    document.addEventListener('keydown', onKey);
    if (S.source === 'bridge' || !S.items.length) load(); else { projects = groupSnapshots(S.items, S.catalog, S.current); choose(); render(); }
  }
  // ---------------------------------------------------------------- used by the Project window (project-page.js)
  /** Opens this window on a project / model without reading the list again (the caller just showed it). */
  function openAt(pk, mk) {
    if (pk) { S.pk = pk; S.mk = mk || null; S.q = ''; choose(); }
    root.classList.add('open');
    S.edit = null; S.del = null;
    document.addEventListener('keydown', onKey);
    render();
  }
  /** One version: open it in View. Two versions (old, new): compare them. */
  async function show(pk, mk, versions) {
    const M = findModel(projects, pk, mk);
    if (!M || S.loadProg) return;
    o.setMode(versions.length === 2 ? 'compare' : 'view');
    S.scope = 'one';
    openAt(pk, mk);
    S.pick.A = null; S.pick.B = null;
    await pick('B', M, versions[versions.length - 1]);
    if (versions.length === 2) await pick('A', M, versions[0]);
    await loadPicked();
  }
  const people = (pk) => { const l = S.catalog?.projects?.[pk]?.people; return Array.isArray(l) ? l : []; };
  const savePeople = (pk, fn) => saveCatalog((c) => {
    const l = c.projects?.[pk]?.people;
    const next = fn(Array.isArray(l) ? l : []);
    setEntry(c, 'projects', pk, { people: next.length ? next : null });
  });
  function close() {
    S.picking = null;
    root.classList.remove('open');
    document.removeEventListener('keydown', onKey);
  }
  return {
    open, close, last, reopen, state: S, reload: load, refresh: quietRefresh,
    projects: () => sortProjects(projects, 'newest'), onData: (f) => dataListeners.add(f),
    openAt, show, people, savePeople, openFolder: () => { openAt(); folderInput.click(); }
  };
}
