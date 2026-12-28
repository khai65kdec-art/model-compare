// Model Compare - team comments, shared through a folder (OneDrive / SharePoint sync folder).
//
// Storage: the user picks the shared folder once (File System Access API, Chrome / Edge). The handle is kept in
// IndexedDB, so later visits only need one "Allow" click. Every comment, reply or change is written as its OWN
// small JSON file in <folder>/comments/, and no file is ever changed after it is written. Two people never
// write the same file, so OneDrive never makes conflict copies. The newest version of a comment (by time) wins.
//
// A root comment is an "issue" (like Dalux): number, title, status Active / Resolved / Closed, responsible person,
// deadline, people to notify, a screenshot (only in its first version) and the 3D view. Replies are comments
// with `parent` set. The activity log is worked out from the versions, so it needs no extra files.
//
// Without a folder (or in a browser without the API) comments are kept in this browser only, and are copied into
// the folder when one is connected. Export / Import of a .json file is the fallback for sharing by hand.

import { finder } from './text-find.js';
import { createRecordStore } from './record-store.js';

const SCHEMA = 'mc.comment/1';
const LOCAL_KEY = 'mc.comments.local.v1'; // until 2.14.0; the records are in the database mc-comments-local now
const TICK_KEY = 'mc.comments.tick'; // changed after every write, so the other open pages read again
const USER_KEY = 'mc.comments.user';
const DB_NAME = 'mc-comments';
const SUBDIR = 'comments';
const POLL_MS = 30000;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rid = () => Math.random().toString(36).slice(2, 10);
const slug = (s) => String(s || 'user').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'user';

// ---------------- IndexedDB (stores the folder handle) -----------------
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      let tx, r;
      try {
        tx = req.result.transaction('kv', mode);
        r = fn(tx.objectStore('kv'));
      } catch (e) { req.result.close(); reject(e); return; }
      tx.oncomplete = () => { req.result.close(); resolve(r && 'result' in r ? r.result : undefined); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
const idbGet = (k) => idb('readonly', (s) => s.get(k)).catch(() => undefined);
const idbSet = (k, v) => idb('readwrite', (s) => s.put(v, k)).catch(() => undefined);
const idbDel = (k) => idb('readwrite', (s) => s.delete(k)).catch(() => undefined);

/** Dates are always day/month/year, whatever the language of Windows or the browser. */
const dmy = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
export function fmtTime(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return `${dmy(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const FIELDS = ['title', 'text', 'status', 'assignee', 'deadline', 'notify', 'target', 'view', 'deleted', 'number', 'parent', 'shot'];
/** Only a picture made by this page: anything else in this field could run as code when it is shown. */
export const cleanShot = (s) => (typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '');
/**
 * A record as it comes from a file (shared folder, import, storage): null when it cannot be used, else with every field of
 * the right kind. One damaged file must not take all issues down, and a file from someone else is not trusted.
 */
export function cleanRecord(r) {
  if (!r || typeof r !== 'object' || r.schema !== SCHEMA || !r.id || !r.rev || typeof r.ts !== 'string' || isNaN(new Date(r.ts))) return null;
  const text = (v) => (v == null ? '' : typeof v === 'object' ? '' : String(v)), obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  const o = { ...r, id: String(r.id), rev: String(r.rev), author: text(r.author) };
  for (const k of ['title', 'text', 'assignee', 'deadline']) if (k in r) o[k] = text(r[k]);
  if ('notify' in r) o.notify = (Array.isArray(r.notify) ? r.notify : []).map(text).filter(Boolean);
  if ('parent' in r) o.parent = r.parent ? String(r.parent) : null;
  if ('shot' in r) o.shot = cleanShot(r.shot);
  if ('changed' in r) { if (Array.isArray(r.changed)) o.changed = r.changed.filter((k) => FIELDS.includes(k)); else delete o.changed; }
  if ('target' in r) { o.target = obj(r.target); if (o.target?.clashKeys && !Array.isArray(o.target.clashKeys)) o.target = { ...o.target, clashKeys: [] }; }
  if ('view' in r) o.view = obj(r.view);
  return o;
}

/**
 * The 3D view of an issue, whichever page made it: Compare / View write a point as { x, y, z }, Clash as [x, y, z].
 * Points come back as { x, y, z } in mm. Null when there is no usable view: a camera at NaN shows nothing and never stops drawing.
 */
export function readView(v) {
  const point = (p) => {
    const [x, y, z] = Array.isArray(p) ? p : [p?.x, p?.y, p?.z];
    return [x, y, z].every((n) => typeof n === 'number' && Number.isFinite(n)) ? { x, y, z } : null;
  };
  const camera = point(v?.camera), target = point(v?.target);
  if (!camera || !target || Math.hypot(camera.x - target.x, camera.y - target.y, camera.z - target.z) < 1e-6) return null;
  const min = point(v.box?.min), max = point(v.box?.max);
  const planes = (Array.isArray(v.planes) ? v.planes : []).filter((d) => d && point(d.n) && point(d.p));
  return { ...v, camera, target, planes, box: min && max ? { min, max, rot: Number(v.box.rot) || 0 } : null };
}

/**
 * @param {{ onChange?: () => void, toast?: (msg: string, tone?: string, ms?: number) => void }} opt
 */
export function createComments(opt = {}) {
  const listeners = new Set();
  const onChange = () => { opt.onChange?.(); for (const f of listeners) { try { f(); } catch (e) { console.error(e); } } };
  const toast = opt.toast || ((m) => console.log(m));
  const supported = typeof window.showDirectoryPicker === 'function';

  const st = {
    dir: null,             // FileSystemDirectoryHandle of the chosen folder
    folderName: '',
    needsPermission: false,
    files: new Map(),      // file name -> record (files never change, so each is read once)
    local: loadLegacy(),   // records not written to a folder yet
    lastRefresh: 0,
    error: ''
  };
  let pollTimer = null;
  let refreshing = null;

  // ---------------- records of this browser -----------------
  const store = createRecordStore('mc-comments-local', LOCAL_KEY, { toEntries: (l) => (Array.isArray(l) ? l : []).filter((r) => r && r.rev).map((r) => [r.rev, r]), fromEntries: (l) => l.map((x) => x[1]) });
  const unsaved = new Map(); // rev -> record that is not stored yet, or could not be: only in memory
  function loadLegacy() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]').map(cleanRecord).filter(Boolean); } catch (_) { return []; } }
  async function readLocal() {
    try {
      const l = (await store.all()).map((x) => cleanRecord(x[1])).filter(Boolean), have = new Set(l.map((r) => r.rev));
      st.local = [...l, ...[...unsaved.values()].filter((r) => !have.has(r.rev))];
    } catch (e) { console.error(e); toast('The issues stored in this browser could not be read: ' + (e?.message || e), 'error', 10000); }
    st.lastWrite = (st.lastWrite || 0) + 1;
    onChange();
  }
  /** Stores new records (and drops those that are in the shared folder now). @returns false when there was no room; the person is told. */
  async function writeLocal(add, gone = []) {
    for (const k of gone) unsaved.delete(k);
    const put = [...unsaved.values(), ...add]; // what failed before is tried again
    for (const r of put) unsaved.set(r.rev, r);
    try {
      await store.write(put.map((r) => [r.rev, r]), gone);
      for (const r of put) unsaved.delete(r.rev);
      try { localStorage.setItem(TICK_KEY, `${Date.now()}-${rid()}`); } catch (_) { /* the other pages see it after a refresh */ }
      return true;
    } catch (e) {
      console.error(e);
      toast(`${put.length} issue change(s) could NOT be saved in this browser: there is no room on the disk. They are lost when the page is closed. Use Export, or connect a shared folder.`, 'error', 20000);
      return false;
    }
  }
  /** Compare and Clash are two pages with one browser storage: show the other page's changes. */
  window.addEventListener('storage', (e) => { if (e.key === TICK_KEY) readLocal(); });

  // ---------------- user name -----------------
  function user() { return localStorage.getItem(USER_KEY) || ''; }
  function setUser(name) {
    name = String(name || '').trim().slice(0, 60);
    if (name) localStorage.setItem(USER_KEY, name);
    onChange();
    return name;
  }
  function ensureUser() {
    if (user()) return user();
    const n = prompt('Your name, shown on your comments (asked once):', '');
    return n ? setUser(n) : '';
  }

  // ---------------- folder -----------------
  async function subdir(create) {
    return st.dir.getDirectoryHandle(SUBDIR, { create });
  }
  async function useDir(handle, remember = true) {
    st.dir = handle;
    st.folderName = handle.name;
    st.needsPermission = false;
    st.files.clear();
    st.lastWrite = (st.lastWrite || 0) + 1;
    st.error = '';
    if (remember) await idbSet('dir', handle);
    onChange(); // the panel says at once that the folder is connected; reading it can take a while
    await subdir(true);
    await flushLocal();
    await refresh();
    startPolling();
  }
  async function connect() {
    if (!supported) { toast('This browser cannot open folders. Use Chrome or Edge.', 'warn', 7000); return false; }
    try {
      const h = await window.showDirectoryPicker({ id: 'mc-comments', mode: 'readwrite' });
      await useDir(h);
      toast(`Comments folder: ${h.name}`, 'success', 3000);
      return true;
    } catch (e) {
      if (e && e.name !== 'AbortError') { st.error = e.message; toast('Cannot open the folder: ' + e.message, 'error', 7000); }
      onChange();
      return false;
    }
  }
  /** Must run from a click (the browser asks "Allow" again after a restart). */
  async function reconnect() {
    const h = st.dir || await idbGet('dir');
    if (!h) return connect();
    try {
      const p = await h.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') { st.needsPermission = true; onChange(); return false; }
      await useDir(h, false);
      return true;
    } catch (e) {
      st.error = e.message;
      onChange();
      return connect();
    }
  }
  async function disconnect() {
    clearInterval(pollTimer);
    st.dir = null; st.folderName = ''; st.needsPermission = false; st.files.clear();
    await idbDel('dir');
    onChange();
  }
  async function restore() {
    await null; // let the caller finish creating its UI first
    await readLocal();
    if (!supported) { onChange(); return; }
    const h = await idbGet('dir');
    if (!h) { onChange(); return; }
    st.folderName = h.name;
    st.dir = h;
    try {
      const p = await h.queryPermission({ mode: 'readwrite' });
      if (p === 'granted') { await useDir(h, false); return; }
    } catch (_) { /* ignore */ }
    st.needsPermission = true;
    onChange();
  }

  function startPolling() {
    clearInterval(pollTimer);
    pollTimer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, POLL_MS);
  }

  async function writeRecord(rec) {
    const dir = await subdir(true);
    const name = `${rec.ts.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}_${slug(rec.author)}_${rec.rev}.json`;
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(rec, null, 1));
    await w.close();
    st.files.set(name, rec);
  }
  async function flushLocal() {
    if (!st.dir || st.needsPermission || !st.local.length) return;
    const done = new Set();
    for (const r of [...st.local]) {
      try { await writeRecord(r); done.add(r.rev); } catch (_) { /* stays for the next time */ }
    }
    const moved = done.size;
    st.local = st.local.filter((r) => !done.has(r.rev));
    if (moved) await writeLocal([], [...done]);
    if (moved) toast(`${moved} comment change(s) saved in this browser were copied to the shared folder.`, 'success', 4000);
  }

  async function refresh() {
    if (!st.dir || st.needsPermission) return;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const dir = await subdir(true);
        let added = 0;
        for await (const [name, h] of dir.entries()) {
          if (h.kind !== 'file' || !name.toLowerCase().endsWith('.json') || st.files.has(name)) continue;
          try {
            const rec = JSON.parse(await (await h.getFile()).text());
            const ok = cleanRecord(rec);
            st.files.set(name, ok);
            if (ok) added++;
          } catch (_) {
            // a file that OneDrive is still downloading can be empty or cut: try again on the next refresh
          }
        }
        st.lastRefresh = Date.now();
        st.error = '';
        if (added) onChange();
      } catch (e) {
        st.error = e.message;
        if (e.name === 'NotAllowedError' || e.name === 'SecurityError') st.needsPermission = true;
        onChange();
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }


  // ---------------- data -----------------
  function allRecords() {
    const out = [];
    for (const r of st.files.values()) if (r) out.push(r);
    out.push(...st.local);
    return out;
  }
  let cache = null, cacheKey = '';
  /** Latest version of every issue (deleted ones left out), replies + activity, newest activity first. */
  function threads() {
    const key = `${st.files.size}|${st.local.length}|${st.lastWrite}`;
    if (cache && key === cacheKey) return cache;
    const versions = new Map(), seen = new Set();
    for (const r of allRecords()) {
      if (seen.has(r.rev)) continue;
      seen.add(r.rev);
      if (!versions.has(r.id)) versions.set(r.id, []);
      versions.get(r.id).push(r);
    }
    const roots = [], replies = new Map();
    for (const [id, vs] of versions) {
      vs.sort((a, b) => a.ts.localeCompare(b.ts) || a.rev.localeCompare(b.rev));
      // Merge field by field: a change stores only what it changed (`changed`), so two people who edit
      // different fields of the same issue at the same time keep both edits. Older files without
      // `changed` replace everything except the screenshot.
      const merged = [];
      let cur = null;
      for (const v of vs) {
        if (!cur) cur = { ...v };
        else if (Array.isArray(v.changed)) { for (const k of v.changed) cur[k] = v[k]; Object.assign(cur, { ts: v.ts, rev: v.rev, author: v.author }); }
        else { const { shot, ...rest } = v; cur = { ...cur, ...rest }; }
        merged.push({ ...cur });
      }
      const last = merged[merged.length - 1], first = vs[0];
      if (last.deleted) continue;
      const c = { ...last, status: normStatus(last.status), created: first.ts, createdBy: first.author, versions: vs.length, edited: merged.some((v, i) => i && v.text !== merged[i - 1].text) };
      c.shot = (vs.find((v) => v.shot) || {}).shot || '';
      c.title = last.title || firstLine(last.text);
      c.history = merged;
      if (c.parent) { if (!replies.has(c.parent)) replies.set(c.parent, []); replies.get(c.parent).push(c); }
      else roots.push(c);
    }
    // numbers: stored at creation (max + 1). Two people offline can pick the same one: the later gets a letter.
    roots.sort((a, b) => a.created.localeCompare(b.created));
    let max = roots.reduce((m, c) => Math.max(m, Number(c.number) || 0), 0);
    const used = new Map();
    for (const c of roots) {
      let n = Number(c.number) || 0;
      if (!n) n = ++max;
      const k = used.get(n) || 0;
      used.set(n, k + 1);
      c.num = n;
      c.no = k ? `${n}${String.fromCharCode(97 + k)}` : String(n);
    }
    for (const c of roots) {
      c.replies = (replies.get(c.id) || []).sort((a, b) => a.created.localeCompare(b.created));
      c.activity = activityOf(c);
      c.lastActivity = c.activity.length ? c.activity[c.activity.length - 1].ts : c.ts;
    }
    roots.sort((a, b) => b.num - a.num);
    cache = roots;
    cacheKey = key;
    return roots;
  }
  function firstLine(t) { const s = String(t || '').split('\n')[0].trim(); return s.length > 80 ? s.slice(0, 77) + '...' : s; }
  function activityOf(c) {
    const out = [];
    const vs = c.history;
    out.push({ ts: vs[0].ts, who: vs[0].author, kind: 'created', notify: vs[0].notify || [] });
    for (let i = 1; i < vs.length; i++) {
      const a = vs[i - 1], b = vs[i], ch = [];
      if (normStatus(a.status) !== normStatus(b.status)) ch.push(STATUS_TEXT[`${normStatus(a.status)}>${normStatus(b.status)}`]);
      if ((a.assignee || '') !== (b.assignee || '')) ch.push(b.assignee ? `assigned it to ${b.assignee}` : 'removed the responsible person');
      if ((a.deadline || '') !== (b.deadline || '')) ch.push(b.deadline ? `set the deadline to ${fmtDate(b.deadline)}` : 'removed the deadline');
      if ((a.title || '') !== (b.title || '')) ch.push('renamed it');
      if (a.text !== b.text) ch.push('edited the description');
      const na = (a.notify || []).join(','), nb = (b.notify || []).join(',');
      if (b.deleted && !a.deleted) ch.push('deleted it');
      if (!ch.length && na === nb) continue;
      out.push({ ts: b.ts, who: b.author, kind: 'change', text: ch.join(', '), notify: na !== nb ? (b.notify || []) : [] });
    }
    for (const r of c.replies) out.push({ ts: r.created, who: r.createdBy, kind: 'comment', text: r.text, id: r.id, edited: r.edited });
    out.sort((x, y) => x.ts.localeCompare(y.ts));
    return out;
  }

  function forGuid(guid) { return guid ? threads().filter((c) => c.target && (c.target.guid === guid || c.target.guid2 === guid)) : []; }
  function forClash(keys, guids = []) {
    const k = new Set(keys);
    return threads().filter((c) => c.target && ((c.target.clashKeys || []).some((x) => k.has(x)) ||
      (guids.length === 2 && c.target.kind === 'clash' && guids.includes(c.target.guid) && guids.includes(c.target.guid2))));
  }
  /** guid -> { open, total } for list markers (open = not closed: a fix that waits for approval is not done) */
  function guidIndex() {
    const m = new Map();
    for (const c of threads()) {
      for (const g of [c.target?.guid, c.target?.guid2]) {
        if (!g) continue;
        const x = m.get(g) || { open: 0, total: 0 };
        x.total++;
        if (c.status !== 'closed') x.open++;
        m.set(g, x);
      }
    }
    return m;
  }
  /** Everyone seen in the comments (authors, responsible, notified) + you. */
  function people() {
    const s = new Set();
    if (user()) s.add(user());
    try { for (const n of JSON.parse(localStorage.getItem('mc.people.extra') || '[]')) s.add(n); } catch (_) { /* ignore */ } // names added in the Project window
    for (const r of allRecords()) {
      if (r.author) s.add(r.author);
      if (r.assignee) s.add(r.assignee);
      for (const n of r.notify || []) s.add(n);
    }
    return [...s].sort((a, b) => a.localeCompare(b));
  }

  async function save(rec) {
    st.lastWrite = (st.lastWrite || 0) + 1;
    if (st.dir && !st.needsPermission) {
      try { await writeRecord(rec); onChange(); return rec; } catch (e) {
        st.error = e.message;
        if (e.name === 'NotAllowedError' || e.name === 'SecurityError') st.needsPermission = true;
        toast('Cannot write to the comments folder, so the change is kept in this browser for now:\n' + e.message, 'warn', 8000);
      }
    }
    st.local.push(rec);
    onChange();
    await writeLocal([rec]);
    return rec;
  }
  function stamp() { return { schema: SCHEMA, rev: `${Date.now().toString(36)}-${rid()}`, ts: new Date().toISOString(), author: user() }; }

  /**
   * New issue: { title, text, target, view, shot, assignee, deadline, notify }. Reply: { text, parent }.
   * target: { kind: 'element'|'clash'|'view', guid, guid2, name, ifcType, tag, storey, model, clashKeys, testName, mode }
   */
  async function add({ title, text, target, view, parent, shot, assignee, deadline, notify }) {
    text = String(text || '').trim();
    title = String(title || '').trim();
    if (!text && !title) return null;
    if (!ensureUser()) { toast('A name is needed to add a comment.', 'warn'); return null; }
    const s = stamp();
    if (parent) {
      const root = threads().find((c) => c.id === parent);
      return save({ ...s, id: `c-${s.rev}`, parent, text, status: 'active', deleted: false, target: root?.target || null, view: null });
    }
    const number = threads().reduce((m, c) => Math.max(m, c.num || 0), 0) + 1;
    return save({ ...s, id: `c-${s.rev}`, parent: null, number, title: title || firstLine(text), text, status: 'active', deleted: false,
      assignee: assignee || '', deadline: deadline || '', notify: notify || [], target: target || { kind: 'view' }, view: view || null, shot: shot || '' });
  }
  /** Change fields (status, assignee, deadline, notify, title, text, deleted): a new version of the same record. */
  async function update(id, patch) {
    const all = threads();
    let cur = all.find((c) => c.id === id);
    if (!cur) for (const c of all) { cur = c.replies.find((r) => r.id === id); if (cur) break; }
    if (!cur) return null;
    if (!ensureUser()) return null;
    const last = cur.history[cur.history.length - 1];
    const { shot, changed, ...base } = last; // the screenshot stays in the first version only
    return save({ ...base, ...stamp(), ...patch, changed: Object.keys(patch) });
  }

  // ---------------- export / import -----------------
  function exportJson() {
    const recs = [];
    const seen = new Set();
    for (const r of allRecords()) if (!seen.has(r.rev)) { seen.add(r.rev); recs.push(r); }
    const blob = new Blob([JSON.stringify({ schema: 'mc.comments.export/1', exported: new Date().toISOString(), records: recs }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ModelCompare_comments_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function importFile(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch (_) { toast('This is not a comments file.', 'error'); return 0; }
    const recs = Array.isArray(data) ? data : Array.isArray(data?.records) ? data.records : [];
    const have = new Set(allRecords().map((r) => r.rev));
    let n = 0;
    const keep = [];
    let bad = 0;
    for (const x of recs) {
      const r = cleanRecord(x);
      if (!r) { bad++; continue; }
      if (have.has(r.rev)) continue;
      have.add(r.rev);
      if (st.dir && !st.needsPermission) { try { await writeRecord(r); n++; continue; } catch (_) { /* keep local */ } }
      keep.push(r); n++;
    }
    st.local.push(...keep);
    st.lastWrite = (st.lastWrite || 0) + 1;
    onChange();
    const saved = !keep.length || await writeLocal(keep);
    // issues of this file that were deleted here on purpose: they stay deleted, and that must be said
    const alive = new Set(threads().map((c) => c.id)), roots = new Set(recs.filter((r) => r && !r.parent && r.id).map((r) => String(r.id)));
    const gone = [...roots].filter((id) => !alive.has(id) && allRecords().some((r) => r.id === id && r.deleted)).length;
    const skipped = (gone ? ` ${gone} issue(s) of this file were deleted here and stay deleted.` : '') + (bad ? ` ${bad} record(s) in this file are damaged and were left out.` : '');
    if (saved) toast((n ? `${n} comment change(s) imported.` : 'Nothing new in this file.') + skipped, bad || gone ? 'warn' : n ? 'success' : 'info', bad || gone ? 8000 : undefined);
    return n;
  }

  function status() {
    return {
      supported,
      connected: !!st.dir && !st.needsPermission,
      needsPermission: st.needsPermission,
      folderName: st.folderName,
      pendingLocal: st.local.length,
      lastRefresh: st.lastRefresh,
      error: st.error,
      user: user()
    };
  }
  const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };

  const ready = restore();
  return { ready, status, connect, reconnect, disconnect, refresh, threads, forGuid, forClash, guidIndex, people, add, update, user, setUser, ensureUser, exportJson, importFile, useDir, subscribe };
}

// =====================================================================================
// helpers shared by the pages
// =====================================================================================
export const STATUSES = ['active', 'resolved', 'closed'];
export const STATUS_LABEL = { active: 'Active', resolved: 'Resolved', closed: 'Closed' };
const STATUS_TEXT = {
  'active>resolved': 'marked it resolved', 'active>closed': 'closed it', 'resolved>closed': 'approved the fix and closed it',
  'resolved>active': 'rejected the fix, active again', 'closed>active': 'reopened it', 'closed>resolved': 'changed status to Resolved'
};
export function normStatus(s) { return s === 'resolved' || s === 'closed' ? s : 'active'; }
export function fmtDate(d) {
  if (!d) return '';
  const x = new Date(d.length === 10 ? d + 'T00:00:00' : d);
  return isNaN(x) ? d : dmy(x);
}
/** Typed date (day first: 2/5/2026, 02.05.26, 02052026) or yyyy-mm-dd -> yyyy-mm-dd, '' when empty, null when not a date. */
export function parseDate(v) {
  v = String(v || '').trim();
  if (!v) return '';
  let y, m, d, x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (x) [, y, m, d] = x;
  else if ((x = /^(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{4}|\d{2})$/.exec(v) || /^(\d{2})(\d{2})(\d{4})$/.exec(v))) [, d, m, y] = x;
  else return null;
  y = Number(y) < 100 ? 2000 + Number(y) : Number(y); m = Number(m); d = Number(d);
  const t = new Date(y, m - 1, d);
  if (y < 2000 || t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function isOverdue(c) { return c.status === 'active' && c.deadline && c.deadline < today(); }
function targetLabel(t) {
  if (!t || t.kind === 'view') return '3D view';
  if (t.kind === 'clash') return `${t.group ? t.group + ' · ' : ''}${t.name || ''}`;
  return `${t.name || ''}${t.tag ? ' · ID ' + t.tag : ''}`;
}
/** Text for Excel / PDF cells. */
export function threadsText(list) {
  return list.map((c) => `#${c.no} [${STATUS_LABEL[c.status]}] ${c.title}` +
    (c.assignee ? ` · responsible ${c.assignee}` : '') + (c.deadline ? ` · due ${fmtDate(c.deadline)}` : '') +
    (c.text && c.text !== c.title ? `\n${c.text}` : '') +
    c.replies.map((r) => `\n  ↳ ${r.createdBy} (${fmtTime(r.created)}): ${r.text}`).join('')).join('\n');
}
/** Rows for an Excel "Issues" sheet. */
export function issueRows(list) {
  const rows = [['No.', 'Title', 'Status', 'Responsible', 'Deadline', 'Created', 'Created by', 'Description', 'Location', 'IFC class', 'ElementId', 'GlobalId', 'Storey', 'Model', 'Comments']];
  for (const c of list) {
    const t = c.target || {};
    rows.push([c.no, c.title, STATUS_LABEL[c.status], c.assignee || '', fmtDate(c.deadline), fmtTime(c.created), c.createdBy, c.text || '',
      targetLabel(t), t.ifcType || '', t.tag || '', [t.guid, t.guid2].filter(Boolean).join(' / '), t.storey || '', t.model || '',
      c.replies.map((r) => `${r.createdBy} (${fmtTime(r.created)}): ${r.text}`).join('\n')]);
  }
  return rows;
}

// =====================================================================================
// UI (Dalux-like): folder bar, compact issue list, issue detail, "New issue" dialog, full-screen table
// =====================================================================================
let cssDone = false;
export function injectCommentCss() {
  if (cssDone) return;
  cssDone = true;
  const s = document.createElement('style');
  s.textContent = `
  .mcc-bar { display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:8px 10px; border-bottom:1px solid #e2e8f0; font-size:12px; }
  .mcc-folder { display:flex; align-items:center; gap:6px; min-width:0; flex:1 1 100%; }
  .mcc-folder .nm { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .mcc-dot { width:8px; height:8px; border-radius:50%; flex:none; background:#94a3b8; }
  .mcc-dot.ok { background:#10b981; } .mcc-dot.warn { background:#f59e0b; }
  .mcc-note { font-size:11px; color:#64748b; padding:6px 10px; }
  .mcc-list { overflow:auto; flex:1; }
  .mcc-item { padding:7px 10px; border-bottom:1px solid #eef2f7; cursor:pointer; font-size:12px; }
  .mcc-item:hover { background:#f1f5f9; } .mcc-item.sel { background:#e0f2fe; }
  .mcc-item .top { display:flex; gap:6px; align-items:center; }
  .mcc-item .ttl { font-weight:600; flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .mcc-item .sub { color:#64748b; font-size:11px; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .mcc-no { font-weight:700; color:#334155; font-variant-numeric:tabular-nums; }
  .mcc-st { font-size:10px; font-weight:700; padding:1px 6px; border-radius:8px; color:#fff; background:#f59e0b; text-transform:uppercase; white-space:nowrap; }
  .mcc-st.resolved { background:#10b981; } .mcc-st.closed { background:#64748b; }
  .mcc-late { color:#dc2626; font-weight:700; }
  .mcc-link { font-size:11px; border:1px solid #cbd5e1; background:#fff; border-radius:5px; padding:2px 7px; cursor:pointer; color:#0f172a; }
  .mcc-link:hover { background:#f1f5f9; } .mcc-link.pri { background:#2563eb; border-color:#2563eb; color:#fff; font-weight:600; }
  .mcc-link.pri:hover { background:#1d4ed8; }
  .mcc-badge { display:inline-block; min-width:16px; padding:0 4px; border-radius:8px; background:#f59e0b; color:#fff; font-size:10px; font-weight:700; text-align:center; line-height:16px; }
  .mcc-badge.done { background:#94a3b8; }
  .mcc-d { font-size:12px; color:#0f172a; }
  .mcc-d-head { display:flex; gap:8px; align-items:center; margin-bottom:6px; }
  .mcc-d-head .mcc-no { font-size:15px; }
  .mcc-d-title { flex:1; font:inherit; font-size:14px; font-weight:700; border:1px solid transparent; border-radius:5px; padding:3px 5px; min-width:0; background:transparent; }
  .mcc-d-title:hover, .mcc-d-title:focus { border-color:#cbd5e1; background:#fff; }
  .mcc-tabs { display:flex; border-bottom:1px solid #e2e8f0; margin-bottom:6px; }
  .mcc-tabs button { border:0; background:none; padding:5px 12px; font:inherit; font-size:12px; cursor:pointer; color:#64748b; border-bottom:2px solid transparent; }
  .mcc-tabs button.on { color:#2563eb; border-bottom-color:#2563eb; font-weight:600; }
  .mcc-shot { width:100%; border-radius:6px; border:1px solid #e2e8f0; display:block; cursor:zoom-in; background:#f1f5f9; }
  .mcc-noshot { padding:18px; text-align:center; color:#94a3b8; border:1px dashed #cbd5e1; border-radius:6px; }
  .mcc-3d { padding:10px; border:1px solid #e2e8f0; border-radius:6px; background:#f8fafc; display:grid; gap:6px; }
  .mcc-f { display:grid; grid-template-columns:92px 1fr; gap:5px 8px; align-items:center; margin:8px 0; }
  .mcc-f label { color:#64748b; font-size:11px; }
  .mcc-f select, .mcc-f input { font:inherit; font-size:12px; border:1px solid #cbd5e1; border-radius:5px; padding:3px 5px; min-width:0; width:100%; box-sizing:border-box; background:#fff; }
  .mcc-f .who { display:flex; align-items:center; gap:6px; min-width:0; }
  .mcc-flow { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:8px 0; padding:6px 8px; border:1px solid #bfdbfe; border-radius:6px; background:#eff6ff; }
  .mcc-flow .tx { flex:1 1 130px; min-width:0; overflow-wrap:anywhere; }
  .mcc-none, .mcc-flow .none, .mcc-item .none { color:#b45309; }
  .mcc-item .ppl b { color:#0f172a; }
  #mccOv td .mcc-av { display:inline-grid; vertical-align:middle; margin-right:3px; }
  .mcc-date { position:relative; display:block; min-width:0; }
  .mcc-date input[type=text] { padding-right:32px !important; }
  .mcc-date .cal { position:absolute; right:0; bottom:0; width:28px !important; height:100%; padding:0 !important; border:0 !important; opacity:0; pointer-events:none; }
  .mcc-date button { position:absolute; right:1px; top:1px; bottom:1px; width:28px; border:0; background:none; cursor:pointer; padding:0; font-size:13px; }
  .mcc-f input.bad { border-color:#dc2626 !important; box-shadow:0 0 0 1px #dc2626; }
  .mcc-f input.late { border-color:#dc2626 !important; color:#dc2626 !important; }
  .mcc-desc { white-space:pre-wrap; word-break:break-word; background:#f8fafc; border-radius:6px; padding:6px 8px; margin:4px 0 8px; min-height:18px; }
  .mcc-h { font-size:11px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.04em; margin:10px 0 4px; display:flex; align-items:center; gap:6px; }
  .mcc-act { display:flex; gap:8px; padding:5px 0; border-bottom:1px solid #f1f5f9; }
  .mcc-av { width:22px; height:22px; border-radius:50%; flex:none; color:#fff; font-size:10px; font-weight:700; display:grid; place-items:center; }
  .mcc-act .m { min-width:0; flex:1; }
  .mcc-act .w { color:#64748b; font-size:11px; }
  .mcc-act .w b { color:#0f172a; }
  .mcc-act .tx { white-space:pre-wrap; word-break:break-word; margin-top:2px; }
  .mcc-act.cm .tx { background:#f1f5f9; border-radius:6px; padding:5px 7px; }
  .mcc-act .ed { font-size:10px; color:#94a3b8; cursor:pointer; margin-left:4px; }
  .mcc-comp textarea, .mcc-dlg textarea { width:100%; box-sizing:border-box; min-height:50px; font:inherit; font-size:12px; border:1px solid #cbd5e1; border-radius:6px; padding:6px; resize:vertical; }
  .mcc-row { display:flex; gap:6px; align-items:center; flex-wrap:wrap; margin-top:5px; }
  .mcc-dlg { border:0; border-radius:10px; padding:0; width:min(560px, 94vw); box-shadow:0 20px 60px rgba(0,0,0,.3); font-family:inherit; }
  .mcc-dlg::backdrop { background:rgba(15,23,42,.45); }
  .mcc-dlg .hd { padding:12px 16px; font-weight:700; border-bottom:1px solid #e2e8f0; display:flex; align-items:center; }
  .mcc-dlg .bd { padding:12px 16px; max-height:70vh; overflow:auto; font-size:12px; }
  .mcc-dlg .bd input[type=text], .mcc-dlg .bd input[type=date], .mcc-dlg .bd select { font:inherit; font-size:12px; border:1px solid #cbd5e1; border-radius:5px; padding:5px 6px; width:100%; box-sizing:border-box; }
  .mcc-dlg .ft { padding:10px 16px; border-top:1px solid #e2e8f0; display:flex; gap:8px; justify-content:flex-end; }
  .mcc-dlg .ft button { font:inherit; font-size:13px; padding:6px 14px; }
  #mccOv { position:fixed; inset:0; z-index:9000; background:rgba(15,23,42,.45); display:none; }
  #mccOv.open { display:flex; }
  #mccOv .win { margin:24px; flex:1; background:#fff; border-radius:10px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 20px 60px rgba(0,0,0,.3); font-size:12px; color:#0f172a; }
  #mccOv .top { display:flex; gap:8px; align-items:center; padding:10px 14px; border-bottom:1px solid #e2e8f0; flex-wrap:wrap; }
  #mccOv .top h3 { margin:0 8px 0 0; font-size:16px; }
  #mccOv .top select, #mccOv .top input { font:inherit; font-size:12px; border:1px solid #cbd5e1; border-radius:5px; padding:4px 6px; }
  #mccOv .chip { border:1px solid #cbd5e1; border-radius:12px; padding:2px 9px; cursor:pointer; user-select:none; background:#fff; }
  #mccOv .chip.on { background:#e0f2fe; border-color:#38bdf8; font-weight:600; }
  #mccOv .main { flex:1; display:flex; min-height:0; }
  #mccOv .tbl { flex:1; overflow:auto; }
  #mccOv table { width:100%; border-collapse:collapse; }
  #mccOv th { position:sticky; top:0; background:#f8fafc; text-align:left; font-size:11px; color:#475569; padding:6px 8px; border-bottom:1px solid #e2e8f0; cursor:pointer; white-space:nowrap; user-select:none; }
  #mccOv td { padding:6px 8px; border-bottom:1px solid #f1f5f9; vertical-align:middle; white-space:nowrap; }
  #mccOv tbody tr { cursor:pointer; } #mccOv tbody tr:hover { background:#f8fafc; } #mccOv tbody tr.sel { background:#e0f2fe; }
  #mccOv td.t { max-width:340px; } #mccOv td.t div { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #mccOv td.t small { color:#64748b; }
  #mccOv .det { width:430px; border-left:1px solid #e2e8f0; overflow:auto; padding:12px 14px; flex:none; }
  #mccOv .empty { padding:30px; text-align:center; color:#94a3b8; }
  .mcc-zoom { position:fixed; inset:0; z-index:9500; background:rgba(0,0,0,.8); display:grid; place-items:center; cursor:zoom-out; }
  .mcc-zoom img { max-width:94vw; max-height:94vh; border-radius:6px; }
  `;
  document.head.appendChild(s);
  const dl = document.createElement('datalist');
  dl.id = 'mccPeople';
  document.body.appendChild(dl);
}
function fillPeople(cm) {
  const dl = document.getElementById('mccPeople');
  if (dl) dl.innerHTML = cm.people().map((p) => `<option value="${esc(p)}">`).join('');
}
const COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4d7c0f'];
function avatar(name) {
  const n = String(name || '?');
  let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const ini = n.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return `<span class="mcc-av" style="background:${COLORS[Math.abs(h) % COLORS.length]}" title="${esc(n)}">${esc(ini)}</span>`;
}
/** Date box that always reads dd/mm/yyyy (the browser's own date box follows the Windows language). The button opens the calendar. */
function dateHtml(attr, iso, late) {
  return `<span class="mcc-date"><input type="text" ${attr} inputmode="numeric" autocomplete="off" placeholder="dd/mm/yyyy" value="${esc(fmtDate(iso))}"${late ? ' class="late" title="Overdue"' : ''} />
    <input type="date" class="cal" tabindex="-1" aria-hidden="true" value="${esc(iso || '')}" /><button type="button" title="Calendar" aria-label="Open the calendar">📅</button></span>`;
}
function bindDate(root) {
  root.querySelectorAll('.mcc-date').forEach((w) => {
    const [tx, cal] = w.querySelectorAll('input');
    w.querySelector('button').onclick = () => {
      cal.value = parseDate(tx.value) || '';
      try { cal.showPicker(); } catch (_) { tx.focus(); }
    };
    cal.addEventListener('change', (e) => { e.stopPropagation(); tx.value = fmtDate(cal.value); tx.dispatchEvent(new Event('change', { bubbles: true })); });
    tx.addEventListener('change', () => {
      const v = parseDate(tx.value);
      tx.classList.toggle('bad', v === null);
      if (v) tx.value = fmtDate(v);
    });
  });
}

/**
 * Who has to act now, and the buttons for it (as in Dalux): the responsible person fixes the issue and marks it resolved,
 * then the person who created it approves (closed) or rejects it with a reason (active again).
 */
function flowHtml(c, me) {
  const who = (n) => `<b>${esc(n)}</b>${n === me ? ' (you)' : ''}`;
  const btn = (to, label, pri, tip) => `<button type="button" class="mcc-link${pri ? ' pri' : ''}" data-flow="${to}" title="${tip}">${label}</button>`;
  if (c.status === 'closed') return `<span class="tx">Closed, nothing to do</span>${btn('reopen', 'Reopen', false, 'Make the issue active again')}`;
  if (c.status === 'resolved') return `<span class="tx">Waiting for ${who(c.createdBy)} to approve the fix</span>${btn('approve', '✓ Approve', true, 'The fix is good: close the issue')}${btn('reject', '✗ Reject', false, 'Not fixed yet: send it back with a reason')}`;
  return `<span class="tx">${c.assignee ? `Waiting for ${who(c.assignee)} to fix it` : '<span class="none">No responsible person yet</span>'}</span>${btn('resolve', '✓ Mark resolved', true, 'It is fixed: ask the person who created the issue to approve')}`;
}
export function statusPill(s) { return `<span class="mcc-st ${s}">${STATUS_LABEL[s]}</span>`; }

/** Bar with folder state + buttons. Bind with bindBar(). */
export function barHtml(cm) {
  const s = cm.status();
  let folder;
  if (s.connected) folder = `<span class="mcc-dot ok"></span><span class="nm" title="Shared folder">📁 ${esc(s.folderName || 'shared folder')}</span><button class="mcc-link" data-cc="refresh" title="Read new comments now (also every 30 s)">⟳</button><button class="mcc-link" data-cc="change" title="Pick another folder">Change</button>`;
  else if (s.needsPermission) folder = `<span class="mcc-dot warn"></span><span class="nm">📁 ${esc(s.folderName)}</span><button class="mcc-link warn" data-cc="reconnect">Allow access</button><button class="mcc-link" data-cc="change">Change</button>`;
  else folder = `<span class="mcc-dot"></span><span class="nm" style="font-weight:400;color:#64748b">Not shared: issues stay in this browser</span>${s.supported ? '<button class="mcc-link info" data-cc="change">Choose shared folder</button>' : ''}`;
  return `<div class="mcc-bar">
    <div class="mcc-folder">${folder}</div>
    <span>You: <a href="#" data-cc="user">${esc(s.user || 'set name')}</a></span>
    <span style="margin-left:auto;display:flex;gap:4px"><button class="mcc-link" data-cc="export" title="Save all issues to one .json file">Export</button><button class="mcc-link" data-cc="import" title="Load issues from an exported .json file">Import</button></span>
  </div>${s.pendingLocal && !s.connected ? `<div class="mcc-note">${s.pendingLocal} change(s) kept in this browser only. They are copied to the shared folder when you choose it.</div>` : ''}${s.error ? `<div class="mcc-note" style="color:#b91c1c">${esc(s.error)}</div>` : ''}`;
}
export function bindBar(root, cm) {
  root.querySelectorAll('[data-cc]').forEach((b) => b.addEventListener('click', async (e) => {
    e.preventDefault();
    const k = b.dataset.cc;
    if (k === 'refresh') await cm.refresh();
    else if (k === 'change') await cm.connect();
    else if (k === 'reconnect') await cm.reconnect();
    else if (k === 'user') { const n = prompt('Your name, shown on your issues and comments:', cm.user()); if (n) cm.setUser(n); }
    else if (k === 'export') cm.exportJson();
    else if (k === 'import') {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json,application/json';
      inp.onchange = () => { if (inp.files[0]) cm.importFile(inp.files[0]); };
      inp.click();
    }
  }));
}

/** One line per issue (used in the side panels). */
export function itemHtml(c, sel) {
  const late = isOverdue(c);
  return `<div class="mcc-item${sel ? ' sel' : ''}" data-id="${esc(c.id)}">
    <div class="top"><span class="mcc-no">#${esc(c.no)}</span><span class="ttl">${esc(c.title)}</span>${statusPill(c.status)}</div>
    <div class="sub ppl" title="Created by ${esc(c.createdBy)}, responsible: ${esc(c.assignee || 'nobody yet')}">By ${esc(c.createdBy)} → ${c.assignee ? `<b>${esc(c.assignee)}</b>` : '<span class="none">not assigned</span>'}</div>
    <div class="sub">${c.deadline ? `<span class="${late ? 'mcc-late' : ''}">📅 ${esc(fmtDate(c.deadline))}</span> · ` : ''}${c.replies.length ? `💬 ${c.replies.length} · ` : ''}${esc(targetLabel(c.target))}</div>
  </div>`;
}

/**
 * Issue UI for one page.
 * ctx: { cm, toast, newContext(): { target, view, label } | null, snapshot(): dataURL|'' , onView(c), onJump?(c) }
 * onView returns false when the place cannot be shown (its model is not open): the table then stays open.
 */
const OPEN_ST = ['active', 'resolved'];
export function createIssueUi(ctx) {
  const { cm } = ctx;
  injectCommentCss();
  const ui = { sel: null, sort: { k: 'no', dir: -1 }, f: loadFilters() };
  function loadFilters() {
    try { return Object.assign({ st: OPEN_ST.slice(), who: '', by: '', due: '', q: '' }, JSON.parse(localStorage.getItem('mc.issues.filters') || '{}')); } catch (_) { return { st: OPEN_ST.slice(), who: '', by: '', due: '', q: '' }; }
  }
  const isMine = () => !!cm.user() && ui.f.who === cm.user();
  const saveFilters = () => { try { localStorage.setItem('mc.issues.filters', JSON.stringify(ui.f)); } catch (_) { /* ignore */ } };

  function filtered(list, f = ui.f) {
    const q = (f.q || '').trim(), found = finder(q);
    const t = today();
    const week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    return list.filter((c) => f.st.includes(c.status) &&
      (!f.who || (f.who === '(none)' ? !c.assignee : c.assignee === f.who)) &&
      (!f.by || c.createdBy === f.by) &&
      (!f.due || (f.due === 'late' ? isOverdue(c) : f.due === 'week' ? c.deadline && c.deadline >= t && c.deadline <= week : f.due === 'none' ? !c.deadline : true)) &&
      (!q || found([c.no, c.title, c.text, c.assignee, c.createdBy, targetLabel(c.target), c.target?.guid, c.target?.storey, ...c.replies.map((r) => r.text)].join(' '))));
  }

  // ---------------- detail -----------------
  function activityHtml(c) {
    return c.activity.map((a) => {
      if (a.kind === 'comment') {
        return `<div class="mcc-act cm">${avatar(a.who)}<div class="m"><div class="w"><b>${esc(a.who)}</b> · ${fmtTime(a.ts)}${a.edited ? ' (edited)' : ''}
          ${a.who === cm.user() ? `<span class="ed" data-ed="${esc(a.id)}">edit</span><span class="ed" data-del="${esc(a.id)}">delete</span>` : ''}</div><div class="tx">${esc(a.text)}</div></div></div>`;
      }
      const what = a.kind === 'created' ? 'created the issue' : esc(a.text || 'changed the notification list');
      return `<div class="mcc-act">${avatar(a.who)}<div class="m"><div class="w"><b>${esc(a.who)}</b> ${what} · ${fmtTime(a.ts)}</div>
        ${a.notify && a.notify.length ? `<div class="w">🔔 Notify: ${esc(a.notify.join(', '))}</div>` : ''}</div></div>`;
    }).join('');
  }
  function detailHtml(c, opt = {}) {
    const t = c.target || {};
    const tab = opt.tab || 'shot';
    const late = isOverdue(c);
    const act = activityHtml(c);
    return `<div class="mcc-d" data-id="${esc(c.id)}">
      <div class="mcc-d-head"><span class="mcc-no">#${esc(c.no)}</span><input class="mcc-d-title" data-fld="title" value="${esc(c.title)}" title="Click to rename" />${statusPill(c.status)}</div>
      <div class="mcc-tabs"><button data-tab="shot" class="${tab === 'shot' ? 'on' : ''}">Screenshot</button><button data-tab="3d" class="${tab === '3d' ? 'on' : ''}">3D</button></div>
      ${tab === 'shot'
        ? (c.shot ? `<img class="mcc-shot" src="${esc(c.shot)}" alt="Screenshot" title="Click to enlarge" />` : '<div class="mcc-noshot">No screenshot</div>')
        : `<div class="mcc-3d"><div><b>${esc(t.kind === 'clash' ? 'Clash' : t.kind === 'view' ? 'View' : 'Element')}:</b> ${esc(targetLabel(t))}</div>
            ${t.ifcType ? `<div style="color:#64748b">${esc(t.ifcType)}${t.storey ? ' · ' + esc(t.storey) : ''}</div>` : ''}
            ${t.guid ? `<div style="color:#64748b;font-family:monospace;font-size:11px">${esc(t.guid)}${t.guid2 ? '<br>' + esc(t.guid2) : ''}</div>` : ''}
            ${t.model ? `<div style="color:#64748b">${esc(t.model)}</div>` : ''}
            <div class="mcc-row"><button class="mcc-link pri" data-do="view">👁 Show in 3D</button>${ctx.onJump ? '<button class="mcc-link" data-do="jump">Jump to Revit ➜</button>' : ''}</div></div>`}
      <div class="mcc-flow">${flowHtml(c, cm.user())}</div>
      <div class="mcc-f">
        <label>Created by</label><div class="who">${avatar(c.createdBy)}<span><b>${esc(c.createdBy)}</b> · ${fmtTime(c.created)}</span></div>
        <label>Responsible</label><input data-fld="assignee" list="mccPeople" placeholder="Who has to fix it" value="${esc(c.assignee || '')}" />
        <label>Status</label><select data-fld="status">${STATUSES.map((s) => `<option value="${s}"${s === c.status ? ' selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select>
        <label>Deadline</label>${dateHtml('data-fld="deadline"', c.deadline, late)}
        <label>Notify</label><input data-fld="notify" list="mccPeople" placeholder="Names, separated by commas" value="${esc((c.notify || []).join(', '))}" />
      </div>
      <div class="mcc-h">Description <span class="mcc-link" data-do="editdesc" style="text-transform:none;font-weight:400">Edit</span></div>
      <div class="mcc-desc">${esc(c.text || '')}</div>
      <div class="mcc-h">Activity</div>
      <div class="mcc-acts">${act}</div>
      <div class="mcc-comp" style="margin-top:8px"><textarea placeholder="Write a comment... (Ctrl+Enter)"></textarea>
        <div class="mcc-row"><button class="mcc-link pri" data-do="comment">Comment</button>
          <span style="margin-left:auto;display:flex;gap:4px"><button class="mcc-link" data-do="mail" title="Open an e-mail about this issue in Outlook">✉ E-mail</button><button class="mcc-link" data-do="delete">Delete issue</button></span></div></div>
    </div>`;
  }
  function bindDetail(root, c, opt = {}) {
    const box = root.querySelector('.mcc-d');
    if (!box) return;
    const id = c.id;
    const rerender = opt.rerender || (() => {});
    box.querySelectorAll('.mcc-tabs button').forEach((b) => b.onclick = () => {
      rerender(b.dataset.tab, b.dataset.tab === '3d' ? ctx.onView(c) !== false : true);
    });
    const img = box.querySelector('.mcc-shot');
    if (img) img.onclick = () => { const z = document.createElement('div'); z.className = 'mcc-zoom'; z.innerHTML = `<img src="${esc(c.shot)}">`; z.onclick = () => z.remove(); document.body.appendChild(z); };
    bindDate(box);
    // The panel is not drawn again while a field has the focus, so what depends on the change is updated here.
    const repaint = () => {
      const cur = cm.threads().find((x) => x.id === id);
      if (!cur || !box.isConnected) return;
      box.querySelector('.mcc-flow').innerHTML = flowHtml(cur, cm.user());
      box.querySelector('.mcc-d-head .mcc-st').outerHTML = statusPill(cur.status);
      box.querySelector('[data-fld=status]').value = cur.status;
      box.querySelector('[data-fld=deadline]').classList.toggle('late', !!isOverdue(cur));
      box.querySelector('.mcc-acts').innerHTML = activityHtml(cur);
      bindActs();
    };
    const bindActs = () => {
      const replies = () => (cm.threads().find((x) => x.id === id) || c).replies;
      box.querySelectorAll('[data-ed]').forEach((b) => b.onclick = async () => {
        const r = replies().find((x) => x.id === b.dataset.ed);
        const v = r && prompt('Edit comment:', r.text);
        if (v != null && v.trim() && v.trim() !== r.text) { await cm.update(r.id, { text: v.trim() }); repaint(); }
      });
      box.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => { if (confirm('Delete this comment?')) { await cm.update(b.dataset.del, { deleted: true }); repaint(); } });
    };
    box.querySelector('.mcc-flow').addEventListener('click', async (e) => {
      const k = e.target.closest('[data-flow]')?.dataset.flow;
      if (!k) return;
      let why = '';
      if (k === 'reject') {
        why = prompt('Why is it not fixed? The responsible person sees this in Activity.', '');
        if (why == null) return;
        why = why.trim();
        if (!why) { ctx.toast?.('Give a reason to reject the fix.', 'warn'); return; }
      }
      const done = await cm.update(id, { status: { resolve: 'resolved', approve: 'closed', reject: 'active', reopen: 'active' }[k] });
      if (done && why) await cm.add({ text: `Rejected: ${why}`, parent: id });
      repaint();
    });
    box.querySelectorAll('[data-fld]').forEach((el) => el.addEventListener('change', async () => {
      const k = el.dataset.fld;
      let v = el.value.trim();
      if (k === 'notify') v = v.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
      if (k === 'deadline') { v = parseDate(v); if (v === null) { ctx.toast?.('Type the deadline as day/month/year, for example 02/05/2026.', 'warn'); return; } }
      const now = cm.threads().find((x) => x.id === id) || c; // c is from when the panel was drawn: a second change must be compared with the first
      if (k === 'title' && !v) { el.value = now.title; return; }
      if (JSON.stringify(v) === JSON.stringify(k === 'notify' ? (now.notify || []) : (now[k] || ''))) return;
      await cm.update(id, { [k]: v });
      repaint();
      if (k === 'status' || k === 'notify') { const cur = cm.threads().find((x) => x.id === id); if (cur && (cur.notify || []).length && k === 'status') ctx.toast?.(`Status changed. Notify ${cur.notify.join(', ')}: click ✉ E-mail to send them a note.`, 'info', 5000); }
    }));
    box.querySelector('.mcc-d-title')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    const ta = box.querySelector('.mcc-comp textarea');
    const send = async () => { const v = ta.value.trim(); if (!v) return; const r = await cm.add({ text: v, parent: id }); if (r) { ta.value = ''; repaint(); } };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); });
    box.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', async () => {
      const k = b.dataset.do;
      if (k === 'comment') send();
      else if (k === 'view') { if (ctx.onView(c) !== false) opt.onShown?.(); }
      else if (k === 'jump') ctx.onJump?.(c);
      else if (k === 'delete') { if (confirm(`Delete issue #${c.no} for everyone?`)) { await cm.update(id, { deleted: true }); opt.onDeleted?.(); } }
      else if (k === 'editdesc') {
        const v = prompt('Description:', c.text || '');
        if (v != null && v.trim() !== (c.text || '')) await cm.update(id, { text: v.trim() });
      } else if (k === 'mail') mailIssue(c);
    }));
    bindActs();
  }
  function mailIssue(c) {
    const t = c.target || {};
    const body = [`Issue #${c.no}: ${c.title}`, `Status: ${STATUS_LABEL[c.status]}`, `Created by: ${c.createdBy}`, c.assignee ? `Responsible: ${c.assignee}` : '', c.deadline ? `Deadline: ${fmtDate(c.deadline)}` : '',
      `Location: ${targetLabel(t)}${t.storey ? ' · ' + t.storey : ''}`, t.guid ? `GlobalId: ${t.guid}` : '', '', c.text || '', '',
      `Open Model Compare > Comments > #${c.no} to see it in 3D.`].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
    location.href = `mailto:?subject=${encodeURIComponent(`[Model Compare] #${c.no} ${c.title}`)}&body=${encodeURIComponent(body)}`;
  }

  // ---------------- new issue dialog -----------------
  async function openNew(preset = {}) {
    const nc = ctx.newContext();
    if (!nc) return;
    fillPeople(cm);
    let shot = '';
    try { shot = ctx.snapshot() || ''; } catch (_) { shot = ''; }
    const d = document.createElement('dialog');
    d.className = 'mcc-dlg';
    d.innerHTML = `<div class="hd">New issue<span style="margin-left:auto;font-weight:400;color:#64748b;font-size:12px">${esc(targetLabel(nc.target))}</span></div>
      <div class="bd">
        <div class="mcc-f" style="grid-template-columns:100px 1fr">
          <label>Title *</label><input type="text" data-n="title" value="${esc(preset.title || '')}" placeholder="Short title" />
          <label>Created by *</label><input type="text" data-n="by" list="mccPeople" maxlength="60" value="${esc(cm.user())}" placeholder="Your name (remembered)" />
          <label>Responsible</label><input type="text" data-n="assignee" list="mccPeople" placeholder="Who has to fix it" />
          <label>Deadline</label>${dateHtml('data-n="deadline"', '')}
          <label>Notify</label><input type="text" data-n="notify" list="mccPeople" placeholder="Names, separated by commas" />
        </div>
        <div style="color:#64748b;font-size:11px;margin:6px 0 3px">Description</div>
        <textarea data-n="text" placeholder="What is the problem? What should be done?">${esc(preset.text || '')}</textarea>
        ${shot ? `<label style="display:flex;gap:6px;align-items:center;margin:8px 0 4px"><input type="checkbox" data-n="useShot" checked /> Attach screenshot of the current view</label><img class="mcc-shot" src="${shot}" style="max-height:200px;object-fit:contain" />` : ''}
      </div>
      <div class="ft"><span class="fieldErr" role="alert" style="margin-right:auto"></span><button class="mcc-link" data-x="no">Cancel</button><button class="mcc-link pri" data-x="ok">Create issue</button></div>`;
    document.body.appendChild(d);
    d.showModal();
    const q = (n) => d.querySelector(`[data-n="${n}"]`);
    q('title').focus();
    bindDate(d);
    for (const ev of ['input', 'change']) d.addEventListener(ev, (e) => { if (e.target.classList.contains('bad')) { e.target.classList.remove('bad'); d.querySelector('.fieldErr').textContent = ''; } });
    return new Promise((resolve) => {
      const close = (r) => { d.close(); d.remove(); resolve(r); };
      d.querySelector('[data-x=no]').onclick = () => close(null);
      d.addEventListener('cancel', () => close(null));
      d.querySelector('[data-x=ok]').onclick = async () => {
        const title = q('title').value.trim(), by = q('by').value.trim(), deadline = parseDate(q('deadline').value);
        const bad = [['title', !title], ['by', !by], ['deadline', deadline === null]].filter(([n, no]) => { q(n).classList.toggle('bad', no); return no; });
        const say = { title: 'Type a title.', by: 'Type your name in Created by.', deadline: 'Deadline: type a date that exists, as day/month/year, for example 02/05/2026.' };
        d.querySelector('.fieldErr').textContent = bad.length ? say[bad[0][0]] : '';
        if (bad.length) { q(bad[0][0]).focus(); return; }
        if (by !== cm.user()) cm.setUser(by);
        const r = await cm.add({
          title, text: q('text').value, target: nc.target, view: nc.view,
          assignee: q('assignee').value.trim(), deadline, notify: q('notify').value.split(/[,;]/).map((x) => x.trim()).filter(Boolean),
          shot: shot && q('useShot')?.checked ? shot : ''
        });
        close(r);
        if (r) { ui.sel = r.id; ctx.toast?.(`Issue #${cm.threads().find((x) => x.id === r.id)?.no} created.`, 'success', 3000); ctx.onCreated?.(r); }
      };
    });
  }

  // ---------------- full-screen table -----------------
  let ov = null;
  const COLS = [['no', 'No.'], ['title', 'Title'], ['created', 'Created'], ['deadline', 'Deadline'], ['status', 'Status'], ['createdBy', 'Created by'], ['assignee', 'Responsible'], ['where', 'Location']];
  function sortVal(c, k) {
    if (k === 'no') return c.num;
    if (k === 'where') return targetLabel(c.target).toLowerCase();
    if (k === 'status') return STATUSES.indexOf(c.status);
    if (k === 'deadline') return c.deadline || '9999';
    return String(c[k] || '').toLowerCase();
  }
  function renderTable() {
    if (!ov || !ov.classList.contains('open')) return;
    fillPeople(cm);
    const all = cm.threads();
    const list = filtered(all).sort((a, b) => { const x = sortVal(a, ui.sort.k), y = sortVal(b, ui.sort.k); return (x < y ? -1 : x > y ? 1 : 0) * ui.sort.dir; });
    const people = cm.people();
    const f = ui.f;
    const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
    const active = document.activeElement;
    const typing = active && ov.contains(active) && active.matches('input,textarea,select');
    const topEl = ov.querySelector('.top');
    if (!typing || !topEl.contains(active)) {
      topEl.innerHTML = `<h3>Issues</h3>
        ${STATUSES.map((s) => `<span class="chip${f.st.includes(s) ? ' on' : ''}" data-st="${s}">${STATUS_LABEL[s]} <b>${all.filter((c) => c.status === s).length}</b></span>`).join('')}
        <select data-f="who" title="Responsible">${opt('', 'Responsible: anyone', f.who)}${opt('(none)', 'Responsible: nobody', f.who)}${people.map((p) => opt(p, 'Responsible: ' + p, f.who)).join('')}</select>
        <select data-f="by" title="Created by">${opt('', 'Created by: anyone', f.by)}${people.map((p) => opt(p, 'Created by: ' + p, f.by)).join('')}</select>
        <select data-f="due" title="Deadline">${opt('', 'Deadline: any', f.due)}${opt('late', 'Overdue', f.due)}${opt('week', 'Due in 7 days', f.due)}${opt('none', 'No deadline', f.due)}</select>
        <input type="search" data-f="q" placeholder="Search..." value="${esc(f.q)}" style="width:160px" />
        <span style="margin-left:auto;display:flex;gap:6px"><button class="mcc-link${isMine() ? ' on' : ''}" data-t="mine" aria-pressed="${isMine()}" title="Open issues where you are responsible. Click again: everyone's.">Mine</button><button class="mcc-link pri" data-t="new">+ New issue</button><button class="mcc-link" data-t="close" title="Close (Esc)">✕</button></span>`;
      bindTop();
    }
    ov.querySelector('.tbl').innerHTML = list.length ? `<table><thead><tr>${COLS.map(([k, l]) => `<th data-k="${k}">${l}${ui.sort.k === k ? (ui.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>
      ${list.map((c) => `<tr data-id="${esc(c.id)}" class="${c.id === ui.sel ? 'sel' : ''}"><td class="mcc-no">#${esc(c.no)}</td>
        <td class="t"><div>${esc(c.title)}</div>${c.replies.length ? `<small>💬 ${c.replies.length}</small>` : ''}</td>
        <td>${esc(fmtDate(c.created))}</td><td class="${isOverdue(c) ? 'mcc-late' : ''}">${esc(fmtDate(c.deadline))}</td><td>${statusPill(c.status)}</td>
        <td>${avatar(c.createdBy)} ${esc(c.createdBy)}</td><td>${c.assignee ? avatar(c.assignee) + ' ' + esc(c.assignee) : '<span class="mcc-none">Not assigned</span>'}</td><td class="t"><div>${esc(targetLabel(c.target))}</div></td></tr>`).join('')}
      </tbody></table>` : `<div class="empty">${all.length ? 'No issue matches the filters.' : 'No issues yet. Select an element (or a clash) and click + New issue.'}</div>`;
    ov.querySelectorAll('th[data-k]').forEach((th) => th.onclick = () => { ui.sort = { k: th.dataset.k, dir: ui.sort.k === th.dataset.k ? -ui.sort.dir : (th.dataset.k === 'no' ? -1 : 1) }; renderTable(); });
    ov.querySelectorAll('tbody tr').forEach((tr) => tr.onclick = () => { ui.sel = tr.dataset.id; ui.tab = 'shot'; renderTable(); });
    const det = ov.querySelector('.det');
    if (!(typing && det.contains(active))) renderDet(det, all.find((c) => c.id === ui.sel));
  }
  function renderDet(det, c) {
    if (!c) { det.innerHTML = '<div class="empty">Select an issue in the table.</div>'; return; }
    det.innerHTML = barHtml(cm).replace('mcc-bar', 'mcc-bar" style="margin:-12px -14px 10px') + detailHtml(c, { tab: ui.tab });
    bindBar(det, cm);
    bindDetail(det, c, {
      onShown: closeTable,
      rerender: (tab, shown) => { ui.tab = tab; if (tab === '3d' && shown) closeTable(); else renderDet(det, cm.threads().find((x) => x.id === c.id)); },
      onDeleted: () => { ui.sel = null; }
    });
  }
  function bindTop() {
    const top = ov.querySelector('.top');
    top.querySelectorAll('.chip').forEach((ch) => ch.onclick = () => {
      const s = ch.dataset.st;
      ui.f.st = ui.f.st.includes(s) ? ui.f.st.filter((x) => x !== s) : [...ui.f.st, s];
      saveFilters(); renderTable();
    });
    top.querySelectorAll('[data-f]').forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => {
      ui.f[el.dataset.f] = el.value; saveFilters();
      if (el.tagName === 'INPUT') { const v = el.value; renderTableBody(); el.value = v; } else renderTable();
    }));
    top.querySelector('[data-t=close]').onclick = closeTable;
    top.querySelector('[data-t=new]').onclick = async () => { closeTable(); await openNew(); openTable(); };
    top.querySelector('[data-t=mine]').onclick = () => {
      if (!cm.ensureUser()) return;
      ui.f = isMine() ? { ...ui.f, who: '' } : { ...ui.f, st: OPEN_ST.slice(), who: cm.user(), by: '', due: '' };
      saveFilters(); renderTable();
    };
  }
  function renderTableBody() { const a = document.activeElement; renderTable(); if (a && a.isConnected) a.focus(); }
  function openTable(id) {
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'mccOv';
      ov.innerHTML = '<div class="win"><div class="top"></div><div class="main"><div class="tbl"></div><div class="det"></div></div></div>';
      ov.addEventListener('mousedown', (e) => { if (e.target === ov) closeTable(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ov.classList.contains('open') && !document.querySelector('dialog[open]')) { e.stopPropagation(); closeTable(); } }, true);
      document.body.appendChild(ov);
    }
    if (id) { ui.sel = id; ui.tab = 'shot'; }
    ov.classList.add('open');
    renderTable();
  }
  function closeTable() { ov?.classList.remove('open'); }

  cm.subscribe(() => renderTable());
  return { openNew, openTable, closeTable, detailHtml, bindDetail, filtered, ui, fillPeople: () => fillPeople(cm) };
}
