// Model Compare - Project window (Settings > Project): the models of a project with their newest snapshot, its people,
// and an activity log of who did what and when. The main screen does not change.
//
// It stores almost nothing itself: models come from the snapshot list (projects.js), issues from comments.js.
// Names typed by hand are kept in catalog.json next to the snapshots.
//
// Pure helpers (issuesByProject, activityOf, peopleOf) have no DOM and are tested in Node.
import { fmtTime } from './comments.js';
import { previousOf } from './snapshot.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const low = (v) => String(v ?? '').trim().toLowerCase();
const ms = (iso) => Date.parse(iso) || 0;

/**
 * Which project each issue belongs to: the model it was made on (recorded since this version), else the snapshot
 * file or the model name written in the issue. A model name that exists in two projects says nothing.
 * @returns {{ of: Map<string, object[]>, none: object[] }} project key -> issues, and the issues of no known project
 */
export function issuesByProject(threads, projects) {
  const byModel = new Map(), byFile = new Map(), byName = new Map();
  const put = (m, k, pk) => { if (k) m.set(k, m.has(k) && m.get(k) !== pk ? null : pk); };
  for (const P of projects) for (const M of P.models) {
    put(byModel, M.key, P.key);
    for (const v of M.versions) {
      put(byFile, low(v.name), P.key);
      put(byName, low(v.info?.title), P.key); put(byName, low(v.info?.modelName), P.key);
    }
    put(byName, low(M.label), P.key);
  }
  const keys = new Set(projects.map((p) => p.key));
  const of = new Map(), none = [];
  for (const c of threads) {
    const t = c.target || {};
    let pk = byModel.get(t.modelKey) || (keys.has(t.project) ? t.project : null);
    if (!pk) {
      // a clash names two models: "ARC · 19 Dec 2026 09:30 × MEP · ..."
      for (const part of String(t.model || '').split(' × ')) {
        const n = low(part);
        pk = byFile.get(n) || byName.get(n) || byName.get(n.replace(/ · [^·]*$/, ''));
        if (pk) break;
      }
    }
    if (pk) { if (!of.has(pk)) of.set(pk, []); of.get(pk).push(c); } else none.push(c);
  }
  return { of, none };
}

/** Everything that happened in a project, newest first: { ts, kind: 'snapshot'|'issue', who, what, where, note, rel|id, model }. */
export function activityOf(P, issues) {
  const out = [];
  for (const M of P.models) for (const v of M.versions) {
    out.push({ ts: v.takenAt || '', kind: 'snapshot', who: v.takenBy || '', what: `Snapshot #${v.no}`, where: M.label, note: [v.label, v.note].filter(Boolean).join(' - '), rel: v.rel, model: M.key });
  }
  for (const c of issues) for (const a of c.activity || []) {
    const what = a.kind === 'created' ? 'created' : a.kind === 'comment' ? 'comment' : a.text || 'changed who is notified';
    out.push({ ts: a.ts, kind: 'issue', who: a.who || '', what: `Issue #${c.no}: ${what}`, where: c.title, note: a.kind === 'comment' ? a.text : '', id: c.id });
  }
  return out.sort((a, b) => ms(b.ts) - ms(a.ts));
}

/** People of a project: who took snapshots, who is in its issues, and names added by hand. */
export function peopleOf(P, issues, extra = []) {
  const m = new Map();
  const get = (n) => {
    const k = low(n);
    if (!k) return null;
    if (!m.has(k)) m.set(k, { name: String(n).trim(), role: '', added: false, snaps: 0, fix: 0, last: '' });
    return m.get(k);
  };
  const seen = (p, ts) => { if (p && ms(ts) > ms(p.last)) p.last = ts; };
  for (const e of extra) { const p = get(e?.name); if (p) { p.added = true; p.role = e.role || ''; } }
  for (const M of P.models) for (const v of M.versions) { const p = get(v.takenBy); if (p) { p.snaps++; seen(p, v.takenAt); } }
  for (const c of issues) {
    for (const a of c.activity || []) seen(get(a.who), a.ts);
    const p = get(c.assignee);
    if (p && c.status === 'active') p.fix++;
  }
  return [...m.values()].sort((a, b) => b.fix - a.fix || a.name.localeCompare(b.name));
}

export { previousOf };

const CSS = `
#projWin { width: min(980px, 95vw); max-width: none; padding: 0; background: var(--panel); color: var(--text); font-size: 13px; --muted: #55647a; --new: #15803d; }
html[data-theme="dark"] #projWin { --muted: #a3b2c6; --new: #4ade80; }
#projWin[open] { height: min(640px, 88vh); display: flex; flex-direction: column; overflow: hidden; }
#projWin .bar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
#projWin #ppSel { font: 700 14px Inter, system-ui, sans-serif; max-width: min(420px, 60vw); padding: 5px 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); color: var(--text); text-overflow: ellipsis; }
#projWin .sp { flex: 1; } #projWin .btn { flex: none; }
#projWin .btn.on { background: var(--accent-soft); border-color: var(--accent); color: var(--text); }
#projWin .body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#projWin .grid { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); }
#projWin .c { display: flex; flex-direction: column; min-width: 0; min-height: 0; } #projWin .c + .c { border-left: 1px solid var(--line); }
#projWin .hd { display: flex; align-items: center; gap: 8px; padding: 6px 14px; min-height: 42px; border-bottom: 1px solid var(--line); font-weight: 700; }
#projWin .hd i { font-style: normal; font-weight: 600; font-size: 12px; color: var(--muted); }
#projWin .ls { flex: 1; overflow: auto; min-height: 0; }
#projWin .r { display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-bottom: 1px solid var(--line); }
#projWin .r .m { flex: 1; min-width: 0; border: 0; background: none; padding: 0; margin: 0; text-align: left; font: inherit; color: inherit; }
#projWin button.m { cursor: pointer; } #projWin button.m:hover b { color: var(--accent); }
#projWin .r b { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#projWin small { display: block; color: var(--muted); font-size: 12px; } #projWin .r small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#projWin .tag { font-size: 11px; font-weight: 700; color: var(--new); white-space: nowrap; } #projWin .tag.open { color: var(--accent); }
#projWin .empty { padding: 16px 14px; color: var(--muted); line-height: 1.5; } #projWin .empty .btn { margin-top: 10px; }
#projWin form { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .8fr) auto; gap: 6px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
#projWin form[hidden] { display: none; } #projWin form small { grid-column: 1 / -1; }
#projWin input { font: inherit; border: 1px solid var(--line); border-radius: 7px; padding: 6px 8px; background: var(--panel); color: var(--text); min-width: 0; }
#projWin .f { display: flex; gap: 6px; padding: 8px 14px; flex-wrap: wrap; align-items: center; border-bottom: 1px solid var(--line); } #projWin .f input { width: 230px; }
#projWin table { width: 100%; border-collapse: collapse; }
#projWin th { position: sticky; top: 0; background: var(--panel); text-align: left; color: var(--muted); font-size: 12px; padding: 7px 14px; box-shadow: inset 0 -1px var(--line); }
#projWin td { padding: 7px 14px; border-bottom: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; } #projWin td.t { white-space: nowrap; font-variant-numeric: tabular-nums; } #projWin td small { white-space: pre-wrap; }
#projWin .more { display: block; margin: 12px auto; }
@media (max-width: 720px) { #projWin .grid { grid-template-columns: minmax(0, 1fr); overflow: auto; } #projWin .c + .c { border-left: 0; } #projWin .ls { flex: none; overflow: visible; } #projWin .body > .ls { flex: 1; overflow: auto; } }
`;

const SEEN_KEY = 'mc.proj.seen.v1';
const jget = (k) => { try { return JSON.parse(localStorage.getItem(k) || '') || {}; } catch (_) { return {}; } };

/**
 * @param {object} o
 * @param {object} o.snaps    the snapshot manager (projects.js)
 * @param {object} o.comments the issue store (comments.js)
 * @param {(id:string)=>void} o.openIssue
 * @param {(sheets:object[])=>Blob} o.buildXlsx
 */
export function createProjectWindow(o) {
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  const win = document.createElement('dialog');
  win.id = 'projWin';
  win.setAttribute('aria-label', 'Project');
  win.innerHTML = `<div class="bar"><select id="ppSel" title="Project" aria-label="Project"></select><button class="btn small" data-tab="models">Models and people</button><button class="btn small" data-tab="log">Activity</button>
    <span class="sp"></span><button class="btn small" data-a="close" title="Close (Esc)" aria-label="Close">✕</button></div><div class="body"></div>`;
  document.body.appendChild(win);
  const sel = win.querySelector('#ppSel'), body = win.querySelector('.body');

  let pk = null, tab = 'models', painted = '', visited = null, base = null; // base: newest version of each model at the last visit
  const F = { kind: '', q: '', max: 200 };

  function model() {
    const list = o.snaps.projects();
    const P = list.find((p) => p.key === pk) || list.find((p) => p.isCurrent) || list[0] || null;
    const issues = P ? issuesByProject(o.comments.threads(), list).of.get(P.key) || [] : [];
    return { list, P, issues };
  }
  const online = () => o.snaps.state.source === 'bridge' && !o.snaps.state.offline;

  // ---------------------------------------------------------------- models and people
  function modelsHtml(P, issues) {
    const people = peopleOf(P, issues, o.snaps.people(P.key));
    const modelRow = (m) => {
      const v = m.versions[0], prev = previousOf(m);
      const isNew = base && base[m.key] && base[m.key] !== v.rel;
      return `<div class="r" data-mk="${esc(m.key)}"><button class="m" data-a="versions" title="${esc(m.label)}&#10;Show all ${m.versions.length} versions"><b>${esc(m.label)}</b>
        <small>#${v.no} · ${esc(fmtTime(v.takenAt) || v.name)}${v.takenBy ? ' · ' + esc(v.takenBy) : ''}${v.label ? ' · ' + esc(v.label) : ''}</small></button>
        ${isNew ? '<span class="tag" title="Newer than when you last looked here">New</span>' : ''}${m.isCurrent ? '<span class="tag open" title="Open in Revit now">Open</span>' : ''}
        <button class="btn small" data-a="view" title="Open the newest version in View">View</button>
        <button class="btn small" data-a="compare" ${prev ? `title="Compare #${prev.no} with #${v.no}"` : 'disabled title="Needs two versions"'}>Compare</button></div>`;
    };
    const personRow = (p) => `<div class="r" data-name="${esc(p.name)}"><div class="m"><b>${esc(p.name)}</b>
      <small>${[p.role && esc(p.role), p.fix ? `${p.fix} issue${p.fix === 1 ? '' : 's'} to fix` : '', p.snaps ? `${p.snaps} snapshot${p.snaps === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || (p.added ? 'Added by hand' : 'Took part in issues')}</small></div>
      ${p.added && online() ? '<button class="btn small" data-a="unname" title="Remove this name from the list" aria-label="Remove">✕</button>' : ''}</div>`;
    return `<div class="grid"><div class="c"><div class="hd">Models <i>${P.models.length}</i></div><div class="ls" data-s="m">${P.models.map(modelRow).join('')}</div></div>
      <div class="c"><div class="hd">People <i>${people.length}</i><span class="sp"></span>${online() ? '<button class="btn small" data-a="name">+ Name</button>' : ''}</div>
        <form hidden><input name="n" required maxlength="60" placeholder="Name" aria-label="Name"><input name="r" maxlength="40" placeholder="ARC, C&amp;S, MEP" aria-label="Discipline"><button class="btn small primary">Add</button><small>Offered as Responsible in issues. No e-mail, no sign-in.</small></form>
        <div class="ls" data-s="p">${people.length ? people.map(personRow).join('') : '<div class="empty">No names yet.</div>'}</div></div></div>`;
  }

  // ---------------------------------------------------------------- activity
  const logRows = ({ P, issues }) => {
    const q = low(F.q).split(/\s+/).filter(Boolean);
    return activityOf(P, issues).filter((a) => (!F.kind || a.kind === F.kind) &&
      q.every((w) => low([fmtTime(a.ts), a.who, a.what, a.where, a.note].join(' ')).includes(w)));
  };
  function rowsHtml(rows) {
    if (!rows.length) return '<div class="empty">Nothing found.</div>';
    return `<table><thead><tr><th>Time</th><th>Who</th><th>What</th><th>Model / issue</th><th></th></tr></thead><tbody>${rows.slice(0, F.max).map((a) =>
      `<tr><td class="t">${esc(fmtTime(a.ts))}</td><td>${esc(a.who)}</td><td>${esc(a.what)}${a.note ? `<small>${esc(a.note)}</small>` : ''}</td><td>${esc(a.where)}</td>
       <td><button class="btn small" ${a.id ? `data-a="issue" data-id="${esc(a.id)}">Open` : `data-a="versions" data-mk="${esc(a.model)}">Versions`}</button></td></tr>`).join('')}</tbody></table>
      ${rows.length > F.max ? `<button class="btn more" data-a="more">Show more (${rows.length - F.max} older)</button>` : ''}`;
  }
  const kinds = [['', 'All'], ['snapshot', 'Snapshots'], ['issue', 'Issues']];
  const logHtml = () => `<div class="f">${kinds.map(([k, l]) => `<button class="btn small${F.kind === k ? ' on' : ''}" data-a="kind" data-k="${k}" aria-pressed="${F.kind === k}">${l}</button>`).join('')}
    <input type="search" placeholder="Person, model, date..." aria-label="Search the activity"><span class="sp"></span><button class="btn small" data-a="xlsx">Export Excel</button></div><div class="ls" data-s="l"></div>`;
  function exportLog(M) {
    const rows = [['Time', 'Who', 'What', 'Model / issue', 'Note'], ...logRows(M).map((a) => [fmtTime(a.ts), a.who, a.what, a.where, a.note])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(o.buildXlsx([{ name: 'Activity', rows, widths: [17, 22, 44, 44, 60], freeze: true, filter: true }]));
    a.download = `Activity_${M.P.label.replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------------------------------------------------------------- drawing
  function put(el, html) { // keeps the lists where they were scrolled to
    const pos = {};
    el.querySelectorAll('[data-s]').forEach((e) => { pos[e.dataset.s] = e.scrollTop; });
    el.innerHTML = html;
    el.querySelectorAll('[data-s]').forEach((e) => { e.scrollTop = pos[e.dataset.s] || 0; });
  }
  function render() {
    if (!win.open) return;
    const M = model(), S = o.snaps.state;
    const opts = M.list.map((p) => `<option value="${esc(p.key)}">${esc(p.label)}${p.isCurrent ? ' (open in Revit)' : ''}</option>`).join('');
    if (sel.innerHTML !== opts && sel.dataset.h !== opts) { sel.innerHTML = opts; sel.dataset.h = opts; }
    sel.hidden = !M.P;
    if (M.P) sel.value = M.P.key;
    win.querySelectorAll('[data-tab]').forEach((b) => { b.hidden = !M.P; b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-pressed', b.dataset.tab === tab); });
    const h = !M.P ? `<div class="empty">${S.loading ? 'Loading projects...' : S.source === 'bridge' && S.offline
      ? 'Revit is not connected. Open Revit with the Model Compare add-in, or choose the folder with the snapshots.<br><button class="btn" data-a="folder">Open folder...</button>'
      : 'No snapshots yet. A project appears here after the first snapshot of one of its models.'}</div>`
      : tab === 'log' ? logHtml() : modelsHtml(M.P, M.issues);
    if (h !== painted) {
      const typing = body.querySelector('form:not([hidden])');
      if (typing && tab === 'models' && M.P) return; // a name is being typed: draw again when that is done
      put(body, painted = h);
      const s = body.querySelector('.f input');
      if (s) { s.value = F.q; s.oninput = () => { F.q = s.value; F.max = 200; render(); }; }
    }
    if (tab === 'log' && M.P) { const l = body.querySelector('[data-s=l]'), y = l.scrollTop; l.innerHTML = rowsHtml(logRows(M)); l.scrollTop = y; }
  }

  // ---------------------------------------------------------------- actions
  function savePeople(P, fn) { painted = ''; o.snaps.savePeople(P.key, fn).then(() => { painted = ''; render(); }); }
  sel.addEventListener('change', () => { remember(); pk = sel.value; F.max = 200; visit(); render(); });
  body.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target, name = f.elements.n.value.trim(), role = f.elements.r.value.trim();
    if (!name) return;
    f.hidden = true;
    savePeople(model().P, (l) => [...l.filter((x) => low(x.name) !== low(name)), { name, role }]);
  });
  win.addEventListener('click', (e) => {
    if (e.target === win) { const r = win.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) win.close(); return; }
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; render(); return; }
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const M = model(), a = b.dataset.a;
    const m = M.P?.models.find((x) => x.key === b.closest('[data-mk]')?.dataset.mk);
    if (a === 'kind') { F.kind = b.dataset.k; F.max = 200; render(); }
    else if (a === 'more') { F.max += 500; render(); }
    else if (a === 'xlsx') exportLog(M);
    else if (a === 'name') { const f = body.querySelector('form'); f.hidden = !f.hidden; if (f.hidden) render(); else f.elements.n.focus(); }
    else if (a === 'unname') { const n = low(b.closest('[data-name]').dataset.name); savePeople(M.P, (l) => l.filter((x) => low(x.name) !== n)); }
    else {
      // the rest leads to another window or loads a model
      win.close();
      if (a === 'folder') o.snaps.openFolder();
      else if (a === 'versions') o.snaps.openAt(M.P.key, m.key);
      else if (a === 'view') o.snaps.show(M.P.key, m.key, [m.versions[0]]);
      else if (a === 'compare') o.snaps.show(M.P.key, m.key, [previousOf(m), m.versions[0]]);
      else if (a === 'issue') o.openIssue(b.dataset.id);
    }
  });
  // keys such as J (Jump to Revit) and Ctrl+Z belong to the model behind the window
  win.addEventListener('keydown', (e) => e.stopPropagation());

  // ---------------------------------------------------------------- open / close
  /** "New" marks compare with what was newest at the end of the last visit to the project. */
  function visit() {
    visited = model().P?.key || null;
    base = visited ? jget(SEEN_KEY)[visited] || null : null;
  }
  function remember() {
    const P = o.snaps.projects().find((p) => p.key === visited);
    if (!P) return;
    const all = jget(SEEN_KEY);
    all[P.key] = Object.fromEntries(P.models.map((m) => [m.key, m.versions[0].rel]));
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(all)); } catch (_) { /* ignore */ }
  }
  win.addEventListener('close', () => { remember(); visited = null; });
  function open() {
    painted = ''; body.innerHTML = '';
    win.showModal();
    visit(); render();
    o.snaps.reload();
  }
  o.snaps.onData(() => { if (!win.open) return; if (!visited) visit(); render(); });
  o.comments.subscribe(render);
  return { open, close: () => win.close() };
}
