// Model Compare - cache of snapshots that were read before (IndexedDB, on this computer only).
// Opening a big snapshot means unzipping and parsing gigabytes of text. After the first time the parsed data (element
// parameters + the meshes as plain binary arrays) is kept here, so reopening the same snapshot skips that work.
// A snapshot file never changes once it is written, so the key is the file's path in the snapshot folder + its size
// (or name + size + modified time for a file picked by hand).
// Everything is best effort: any failure (private window, quota, old browser) just means "not cached".

const DB = 'mc-cache';
const VERSION = 1; // bump when the stored layout changes
const MESH_CHUNK = 48 * 1048576; // bytes per stored block of meshes
const ELEM_CHUNK = 4000; // elements per stored block
export const cacheMaxBytes = () => (Number(localStorage.getItem('mc.cacheMaxMB')) || 1500) * 1048576; // 0 in localStorage = default; set mc.cacheMaxMB=1 to switch off

let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
    rq.onblocked = () => reject(new Error('blocked'));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function get(key) { const d = await db(); return req(d.transaction('kv').objectStore('kv').get(key)); }
async function put(key, val) {
  const d = await db();
  const tx = d.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(val, key);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });
}
async function del(keys) {
  if (!keys.length) return;
  const d = await db();
  const tx = d.transaction('kv', 'readwrite');
  for (const k of keys) tx.objectStore('kv').delete(k);
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
}
async function allKeys() { const d = await db(); return req(d.transaction('kv').objectStore('kv').getAllKeys()); }

/** Identity of a snapshot file. Snapshots opened from the snapshot list carry file.mcKey (their path). */
export function cacheKey(file) {
  if (!file) return null;
  const id = file.mcKey ? file.mcKey : `${file.name}|${file.lastModified || 0}`;
  return `s1|${id}|${file.size}`;
}

const metaKey = (k) => `m|${k}`;
const partKey = (k, kind, i) => `p|${k}|${kind}${i}`;

async function listMeta() {
  const keys = (await allKeys()).filter((k) => typeof k === 'string' && k.startsWith('m|'));
  const out = [];
  for (const k of keys) { const m = await get(k); if (m) out.push(m); }
  return out;
}

/** Entries kept, newest use first: [{key, name, bytes, savedAt, usedAt}] */
export async function cacheInfo() {
  try {
    const l = await listMeta();
    return l.map((m) => ({ key: m.key, name: m.name, bytes: m.bytes, savedAt: m.savedAt, usedAt: m.usedAt })).sort((a, b) => b.usedAt - a.usedAt);
  } catch (_) { return []; }
}

async function removeEntry(m) {
  const pre = `p|${m.key}|`;
  const keys = (await allKeys()).filter((k) => typeof k === 'string' && (k === metaKey(m.key) || k.startsWith(pre)));
  await del(keys);
}

export async function clearCache() {
  try { const l = await listMeta(); for (const m of l) await removeEntry(m); const rest = await allKeys(); await del(rest); } catch (_) { /* ignore */ }
}

/** Removes the oldest entries until `need` more bytes fit under the cap. */
async function makeRoom(need) {
  const cap = cacheMaxBytes();
  const l = (await listMeta()).sort((a, b) => a.usedAt - b.usedAt);
  let total = l.reduce((s, m) => s + m.bytes, 0);
  for (const m of l) {
    if (total + need <= cap) break;
    await removeEntry(m);
    total -= m.bytes;
  }
  return total + need <= cap;
}

const sizeOf = (a) => (a && a.byteLength) || 0;

/** Stores a snapshot read by readSnapshotFile. Returns { ok, bytes, ms } (never throws). */
export async function saveRaw(file, raw) {
  const t0 = performance.now();
  try {
    const key = cacheKey(file);
    if (!key || cacheMaxBytes() <= 1048576) return { ok: false, why: 'off' };
    // size first: meshes dominate
    const seen = new Set();
    let bytes = 0;
    for (const e of raw.elements) { for (const a of [e.mv, e.mi]) if (a && !seen.has(a)) { seen.add(a); bytes += sizeOf(a); } }
    bytes += raw.elements.length * 700; // parameters, rough
    if (bytes > cacheMaxBytes() * 0.8) return { ok: false, why: 'too big', bytes };
    if (!(await makeRoom(bytes))) return { ok: false, why: 'no room', bytes };
    await removeEntry({ key }).catch(() => {}); // an older or partial write of the same snapshot
    // meshes -> table; elements -> blocks
    const mesh = new Map(); // mv array -> [{mi, id}]
    const meshBlocks = [];
    let cur = [], curBytes = 0, nMesh = 0;
    const flush = async () => { if (cur.length) { await put(partKey(key, 'm', meshBlocks.length), cur); meshBlocks.push(cur.length); cur = []; curBytes = 0; } };
    const typeTab = [], typeIdx = new Map();
    const eBlocks = [];
    let block = [];
    const pushBlock = async () => { if (block.length) { await put(partKey(key, 'e', eBlocks.length), block); eBlocks.push(block.length); block = []; await new Promise((r) => setTimeout(r, 0)); } };
    for (const e of raw.elements) {
      const o = Object.assign({}, e);
      if (e.mv && e.mi) {
        let list = mesh.get(e.mv);
        let hit = list && list.find((x) => x.mi === e.mi);
        if (!hit) {
          hit = { mi: e.mi, id: nMesh++ };
          (list || (mesh.set(e.mv, list = []), list)).push(hit);
          cur.push([e.mv, e.mi]);
          curBytes += sizeOf(e.mv) + sizeOf(e.mi);
          if (curBytes >= MESH_CHUNK) await flush();
        }
        o.m = hit.id;
        delete o.mv; delete o.mi;
      }
      if (e.tp) {
        let t = typeIdx.get(e.tp);
        if (t === undefined) { t = typeTab.length; typeTab.push(e.tp); typeIdx.set(e.tp, t); }
        o.t = t;
        delete o.tp;
      }
      block.push(o);
      if (block.length >= ELEM_CHUNK) await pushBlock();
    }
    await flush();
    await pushBlock();
    await put(partKey(key, 'types', 0), typeTab);
    const head = Object.assign({}, raw);
    delete head.elements;
    const meta = { v: VERSION, key, name: file.name, bytes, savedAt: Date.now(), usedAt: Date.now(), head, nElem: eBlocks.length, eCounts: eBlocks, nMesh: meshBlocks.length, mCounts: meshBlocks, count: raw.elements.length };
    await put(metaKey(key), meta); // written last: a half-written entry has no meta and is never used
    return { ok: true, bytes, ms: Math.round(performance.now() - t0) };
  } catch (err) {
    return { ok: false, why: String(err && err.message || err) };
  }
}

const fitKey = (key, sig) => partKey(key, 'fit|', sig);
/** The simplified shapes made for this snapshot, for one triangle budget and set of links. */
export async function loadFit(file, sig) {
  try { return (await get(fitKey(cacheKey(file), sig))) || null; } catch (_) { return null; }
}
export async function saveFit(file, sig, fit) {
  try {
    const key = cacheKey(file), m = key && await get(metaKey(key));
    if (!m) return false; // the snapshot itself was not kept
    let bytes = 0;
    for (const x of fit.list) bytes += sizeOf(x.idx) + sizeOf(x.pv) + sizeOf(x.pi) + 60;
    if (m.bytes + bytes > cacheMaxBytes()) return false;
    await put(fitKey(key, sig), fit);
    m.bytes += bytes;
    await put(metaKey(key), m);
    return true;
  } catch (_) { return false; }
}

/** The snapshot as readSnapshotFile would return it, or null. Never throws. */
export async function loadRaw(file) {
  const t0 = performance.now();
  try {
    const key = cacheKey(file);
    if (!key) return null;
    const meta = await get(metaKey(key));
    if (!meta || meta.v !== VERSION) return null;
    const meshes = [];
    for (let i = 0; i < meta.nMesh; i++) {
      const blk = await get(partKey(key, 'm', i));
      if (!blk || blk.length !== meta.mCounts[i]) return null;
      for (const m of blk) meshes.push(m);
    }
    const types = (await get(partKey(key, 'types', 0))) || [];
    const elements = [];
    for (let i = 0; i < meta.nElem; i++) {
      const blk = await get(partKey(key, 'e', i));
      if (!blk || blk.length !== meta.eCounts[i]) return null;
      for (const o of blk) {
        if (o.m != null) { const m = meshes[o.m]; if (!m) return null; o.mv = m[0]; o.mi = m[1]; delete o.m; }
        if (o.t != null) { o.tp = types[o.t] || null; delete o.t; }
        elements.push(o);
      }
    }
    if (elements.length !== meta.count) return null;
    meta.usedAt = Date.now();
    put(metaKey(key), meta).catch(() => {});
    const raw = Object.assign({}, meta.head, { elements });
    raw.cacheMs = Math.round(performance.now() - t0);
    return raw;
  } catch (_) {
    return null;
  }
}
