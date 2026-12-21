// Model Compare - snapshot manager: Project > Model > Versions.
// One person works on many projects, so snapshots are grouped by project (Revit Project Information, ACC project,
// or the folder of the model file), then by model, then listed as versions newest first.
// A / B can only be two versions of the same model. Names and notes live in catalog.json next to the snapshots
// (written by the add-in), so the whole team sees them when the folder is shared.
//
// Pure helpers (groupSnapshots, readHeader, ...) have no DOM and are tested in Node.

// ------------------------------------------------------------------------------------------------ helpers
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const low = (v) => String(v ?? '').trim().toLowerCase();

/** "2026-12-19T09:30:00+08:00" -> "19 Dec 2026 09:30" (as written, no time-zone conversion). */
export function fmtWhen(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso || '');
  if (!m) return iso || '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return `${Number(m[3])} ${mon} ${m[1]} ${m[4]}:${m[5]}`;
}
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
      M.versions.sort((a, b) => String(b.takenAt || b.name).localeCompare(String(a.takenAt || a.name)));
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
  const words = low(q).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const hit = (txt) => words.every((w) => txt.includes(w));
  const out = [];
  for (const P of list) {
    const pt = low(P.label + ' ' + P.note);
    const models = [];
    for (const M of P.models) {
      const mt = pt + ' ' + low(M.label + ' ' + M.note + ' ' + M.path);
      if (hit(mt)) { models.push(M); continue; }
      const vs = M.versions.filter((v) => hit(mt + ' ' + low([v.label, v.note, v.takenBy, fmtWhen(v.takenAt), v.trigger, v.name].join(' '))));
      if (vs.length) models.push({ ...M, versions: vs });
    }
    if (models.length) out.push({ ...P, models });
  }
  return out;
}

/** Reads the header (everything before "elements") of a snapshot File without unpacking the whole file. */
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
      const i = text.indexOf('"elements":[');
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
  border: 1px solid var(--sm-line); border-radius: 12px; box-shadow: 0 18px 60px rgba(0,0,0,.35); overflow: hidden; font-size: 13px; }
#snapMgr .smHd { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--sm-line); flex-wrap: wrap; }
#snapMgr .smHd b { font-size: 15px; margin-right: 6px; }
#snapMgr input[type=search], #snapMgr input[type=text], #snapMgr select, #snapMgr textarea { background: var(--sm-alt); color: var(--text); border: 1px solid var(--sm-line); border-radius: 6px; padding: 5px 8px; font: inherit; }
#snapMgr .smHd input[type=search] { width: 260px; }
#snapMgr .sp { flex: 1; }
#snapMgr .smBody { flex: 1; display: grid; grid-template-columns: 250px 270px 1fr; min-height: 0; }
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
#snapMgr tr.pA td { background: color-mix(in srgb, #ef4444 14%, transparent); }
#snapMgr tr.pB td { background: color-mix(in srgb, #22c55e 16%, transparent); }
#snapMgr td .n { color: var(--muted); font-size: 11px; }
#snapMgr td .lb { font-weight: 600; }
#snapMgr td .nt { color: var(--muted); white-space: pre-wrap; word-break: break-word; }
#snapMgr .ab { min-width: 30px; padding: 2px 0; border-radius: 6px; border: 1px solid var(--sm-line); background: var(--sm-panel); color: var(--text); font-weight: 700; cursor: pointer; }
#snapMgr .ab.a.on { background: #dc2626; border-color: #dc2626; color: #fff; }
#snapMgr .ab.b.on { background: #16a34a; border-color: #16a34a; color: #fff; }
#snapMgr .ab:disabled { opacity: .35; cursor: default; }
#snapMgr .smFt { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--sm-line); background: var(--sm-alt); flex-wrap: wrap; }
#snapMgr .chip { display: inline-flex; gap: 6px; align-items: center; border: 1px solid var(--sm-line); border-radius: 16px; padding: 3px 10px; background: var(--sm-panel); max-width: 380px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#snapMgr .chip i { font-style: normal; font-weight: 700; }
#snapMgr .chip.a i { color: #dc2626; } #snapMgr .chip.b i { color: #16a34a; }
#snapMgr .empty { padding: 18px 14px; color: var(--muted); }
#snapMgr .edit { display: grid; gap: 6px; padding: 8px 12px; background: var(--sm-alt); border-bottom: 1px solid var(--sm-line); }
#snapMgr .edit .row { display: flex; gap: 6px; justify-content: flex-end; }
#snapMgr .warn { color: #b45309; }
#snapMgr .smNote { padding: 6px 14px; font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--sm-line); background: var(--sm-alt); }
@media (max-width: 900px) { #snapMgr .smBody { grid-template-columns: 1fr; grid-auto-rows: minmax(140px, auto); overflow: auto; } #snapMgr .col { border-right: 0; border-bottom: 1px solid var(--sm-line); } }
`;

/**
 * @param {object} o
 * @param {(path:string, body?:object)=>Promise<any>} o.bridgeFetch
 * @param {string} o.bridge base URL of the add-in
 * @param {()=>boolean} o.isView
 * @param {(side:'A'|'B', file:File)=>Promise<void>} o.chooseFile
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
    loading: false
  };
  try { Object.assign(S, JSON.parse(localStorage.getItem(SEL_KEY) || '{}')); } catch (_) { /* ignore */ }
  const saveSel = () => { try { localStorage.setItem(SEL_KEY, JSON.stringify({ pk: S.pk, mk: S.mk })); } catch (_) { /* ignore */ } };

  let projects = [];
  const visibleProjects = () => filterProjects(sortProjects(projects, S.sort), S.q);
  const findModel = (list, pk, mk) => list.find((p) => p.key === pk)?.models.find((m) => m.key === mk) || null;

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
        S.catalog = data.catalog || {};
        S.current = data.current || (data.document ? { title: data.document } : null);
        S.dir = data.dir || '';
        S.document = data.document || '';
        // add-in older than 2.8: no rel, the file is found by model + name
        for (const it of S.items) if (!it.rel) it.rel = (it.model || '') + '/' + it.name;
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
    let fresh = S.catalog;
    try { const d = await o.bridgeFetch('/snapshots'); if (d && d.ok !== false && d.catalog) fresh = d.catalog; } catch (_) { /* ignore */ }
    const c = { version: 1, projects: {}, models: {}, snaps: {}, ...fresh };
    mut(c);
    const r = await o.bridgeFetch('/snapshots/catalog', c).catch(() => null);
    if (!r || r.ok === false) { o.toast('Could not save: ' + (r?.message || 'Revit is not connected (add-in 2.8 or newer is needed).'), 'error', 8000); return false; }
    S.catalog = c;
    projects = groupSnapshots(S.items, S.catalog, S.current);
    return true;
  }
  const setEntry = (c, kind, key, patch) => {
    const t = c[kind] || (c[kind] = {});
    const e = { ...(t[key] || {}), ...patch };
    for (const k of Object.keys(e)) if (e[k] === '' || e[k] == null) delete e[k];
    if (Object.keys(e).length) t[key] = e; else delete t[key];
  };

  async function fetchFile(v) {
    if (S.source === 'folder') return S.folderFiles.get(v.rel);
    const url = S.relOk
      ? `${o.bridge}/snapshots/file?rel=${encodeURIComponent(v.rel)}`
      : `${o.bridge}/snapshots/file?model=${encodeURIComponent(v.model)}&name=${encodeURIComponent(v.name)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return new File([await res.blob()], v.name);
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
    for (const side of sides) {
      const p = S.pick[side];
      if (!p) continue;
      try {
        root.querySelector('#smGo').textContent = `Loading ${side}...`;
        const f = await fetchFile(p.v);
        await o.chooseFile(side, f);
      } catch (err) {
        o.toast('Could not load the snapshot: ' + String(err && err.message || err), 'error', 8000);
        render();
        return;
      }
    }
    close();
    if (!o.isView()) o.runCompare();
  }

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

    let verHtml = '<div class="empty">Choose a model.</div>';
    if (M) {
      const latestPrev = M.versions.length >= 2;
      verHtml = `<div class="vhd">
          <div class="t">${M.cloud ? '☁ ' : ''}${esc(M.label)}</div>
          <div class="s">${esc(P.label)}${M.path ? ' · ' + esc(M.path) : ''}</div>
          ${M.note ? `<div class="s" style="white-space:pre-wrap">${esc(M.note)}</div>` : ''}
          <div class="row">
            ${view ? '' : `<button class="btn" id="smLatest" ${latestPrev ? '' : 'disabled'} title="A = the version before the latest, B = the latest">Latest vs previous</button>`}
            ${M.versions.some((v) => v.matched) ? '<span class="n warn" title="These files were made by an older add-in without project information; they were put here because the model name matches.">Includes older snapshots matched by name</span>' : ''}
          </div>
        </div>
        <table><thead><tr>${view ? '<th></th>' : '<th title="Old version">A</th><th title="New version">B</th>'}<th>#</th><th>Taken</th><th>Name / note</th><th>By</th><th>Elements</th><th></th></tr></thead><tbody>
        ${M.versions.map((v) => {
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
            <td style="white-space:nowrap">${S.source === 'bridge' ? (del
              ? `<span class="warn">Delete?</span> <button class="btn" data-act="delyes" style="color:#dc2626">Delete</button> <button class="btn" data-act="delno">Keep</button>`
              : `<button class="ib" data-act="edit" title="Name / note">✎</button><button class="ib" data-act="del" title="Delete (moved to the _deleted folder)">🗑</button>`) : ''}</td>
          </tr>`;
        }).join('')}
        </tbody></table>`;
    }

    const empty = !S.loading && !nAll;
    const pA = S.pick.A, pB = S.pick.B;
    const canGo = view ? !!pB : !!(pA && pB);
    root.innerHTML = `<div class="sm" role="dialog" aria-label="Snapshots">
      <div class="smHd">
        <b>Snapshots</b>${status}
        <input type="search" id="smQ" placeholder="Search project, model, note, person, date..." value="${esc(S.q)}">
        <select id="smSort" title="Sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="name">Name A-Z</option></select>
        <span class="sp"></span>
        ${S.source === 'bridge' && !S.offline ? `<input type="text" id="smNote" placeholder="Note for a new snapshot" style="width:190px"><button class="btn primary" id="smTake" title="Snapshot of the model open in Revit">Take snapshot now</button>` : ''}
        <button class="btn" id="smFolder" title="Read snapshots from a folder (e.g. a shared OneDrive folder), no Revit needed">Open folder...</button>
        ${S.source === 'folder' ? '<button class="btn" id="smBridge" title="List the snapshots from Revit again">From Revit</button>' : ''}
        <button class="btn" id="smClose" title="Close (Esc)">✕</button>
      </div>
      ${S.source === 'bridge' && S.offline ? '<div class="smNote">Revit is not connected. Open Revit with the Model Compare add-in, or click <b>Open folder...</b> and choose the snapshot folder (Documents\\Model Compare\\Snapshots, or your shared folder).</div>' : ''}
      ${S.loading ? '<div class="empty">Loading snapshots...</div>' : empty
        ? `<div class="empty">No snapshots yet. ${S.source === 'bridge' && !S.offline ? 'Click <b>Take snapshot now</b>, or use the Snapshot button in the Revit ribbon. A snapshot is also saved after every Sync with Central.' : ''}</div>`
        : `<div class="smBody">
          <div class="col" id="smProj"><div class="colHd">Projects <span style="font-weight:400">${list.length}</span></div>${projHtml || '<div class="empty">Nothing matches the search.</div>'}</div>
          <div class="col" id="smModels"><div class="colHd">Models <span style="font-weight:400">${P ? P.models.length : ''}</span></div>${modelHtml}</div>
          <div class="col" id="smVers">${verHtml}</div>
        </div>`}
      <div class="smFt">
        ${view ? `<span class="chip b"><i>Open</i> ${pB ? esc(pB.label) : 'choose a version'}</span>`
          : `<span class="chip a"><i>A</i> ${pA ? esc(pA.label) : 'old version'}</span><span class="chip b"><i>B</i> ${pB ? esc(pB.label) : 'new version'}</span>`}
        <span class="sp"></span>
        ${pA || pB ? '<button class="btn" id="smClear">Clear</button>' : ''}
        <button class="btn primary" id="smGo" ${canGo ? '' : 'disabled'}>${view ? 'Open' : 'Compare'}</button>
      </div>
    </div>`;
    bind(list, P, M);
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
    if ($('smClear')) $('smClear').onclick = () => { S.pick = { A: null, B: null }; render(); };
    $('smGo').onclick = loadPicked;
    if ($('smTake')) $('smTake').onclick = async () => {
      const b = $('smTake'); b.disabled = true; b.textContent = 'Taking snapshot...';
      const r = await o.bridgeFetch('/snapshot', { note: $('smNote').value.trim() }).catch(() => null);
      if (r && r.ok) { o.toast(r.message || 'Snapshot saved.', 'success', 6000); S.pk = null; S.mk = null; S.q = ''; }
      else o.toast('Snapshot failed: ' + (r?.message || 'Revit is not connected.'), 'error', 9000);
      await load();
      if (r && r.ok) choose(true), render();
    };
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
    if ($('smLatest') && M) $('smLatest').onclick = () => {
      S.pick.A = null; S.pick.B = null;
      pick('B', M, M.versions[0]); pick('A', M, M.versions[1]);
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
    S.folderFiles = new Map();
    for (const f of files) {
      const parts = String(f.webkitRelativePath || f.name).split('/');
      const rel = parts.slice(1).join('/');
      if (parts.includes('_deleted')) continue;
      if (rel === 'catalog.json') { try { catalog = JSON.parse(await f.text()); } catch (_) { /* ignore */ } continue; }
      if (!/\.mcsnap\.json\.gz$/i.test(f.name)) continue;
      try {
        const h = await readHeader(f);
        items.push({ rel, model: h.model?.title || parts[parts.length - 2], name: f.name, size: f.size, takenAt: h.takenAt, takenBy: h.takenBy, trigger: h.trigger, note: h.note, count: h.count, revitVersion: h.revitVersion, info: h.model });
        S.folderFiles.set(rel, f);
      } catch (_) { /* not a snapshot */ }
    }
    S.items = items; S.catalog = catalog; S.offline = false;
    if (!items.length) o.toast('No snapshot files (.mcsnap.json.gz) in that folder.', 'warn', 6000);
    await load();
  });

  // ---------------------------------------------------------------- open / close
  function onKey(e) {
    if (e.key === 'Escape' && root.classList.contains('open')) {
      if (S.edit || S.del) { S.edit = null; S.del = null; render(); } else close();
    }
  }
  root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
  function open() {
    root.classList.add('open');
    S.edit = null; S.del = null;
    document.addEventListener('keydown', onKey);
    if (S.source === 'bridge' || !S.items.length) load(); else { projects = groupSnapshots(S.items, S.catalog, S.current); choose(); render(); }
  }
  function close() {
    root.classList.remove('open');
    document.removeEventListener('keydown', onKey);
  }
  return { open, close, state: S, reload: load };
}
