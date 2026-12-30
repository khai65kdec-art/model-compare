// Model Compare - where the shapes of an unloaded model wait: a database on this computer's disk (IndexedDB), so they use
// no memory and Reload does not need the file, Revit or a second simplification. Kept only while the page is open.
// Used by the page, the Clash page and the clash worker (no imports: the single-file build pastes it into the worker).
const PARK_DB = 'mc-park';
const PARK_BLOCK = 16 * 1048576; // bytes per record; a longer array is cut into pieces

let parkDbP = null;
function parkDb() {
  if (parkDbP) return parkDbP;
  parkDbP = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('this browser does not allow storage')); return; }
    const rq = indexedDB.open(PARK_DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
  parkDbP.catch(() => { parkDbP = null; });
  return parkDbP;
}
async function parkTx(mode, work) {
  const tx = (await parkDb()).transaction('kv', mode);
  const out = work(tx.objectStore('kv'));
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('no room on the disk')); });
  return out && out.result;
}
const parkRange = (key) => IDBKeyRange.bound(key + '#', key + '#\uffff');

let parkPage = null; // id of this page; its lock tells other pages that its records are still in use
function parkPageId() {
  return (parkPage ||= new Promise((resolve) => {
    const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    if (typeof navigator === 'undefined' || !navigator.locks) { resolve(id); return; }
    navigator.locks.request('mc-park:' + id, () => { resolve(id); return new Promise(() => {}); }).catch(() => resolve(id)); // held until the page closes
  }));
}
let parkCount = 0;
export async function newParkKey() { return `${await parkPageId()}:${++parkCount}`; }

/** Writes a list of typed arrays. Rejects when the disk is full; nothing is left behind then. */
export async function parkArrays(key, arrays) {
  try {
    let block = [], bytes = 0, n = 0;
    const flush = async () => { const b = block, k = `${key}#${String(n++).padStart(6, '0')}`; block = []; bytes = 0; await parkTx('readwrite', (st) => st.put(b, k)); };
    for (let i = 0; i < arrays.length; i++) {
      const a = arrays[i], step = Math.max(1, Math.floor(PARK_BLOCK / a.BYTES_PER_ELEMENT));
      for (let o = 0; o === 0 || o < a.length; o += step) {
        const whole = a.length <= step && a.byteLength === a.buffer.byteLength;
        const part = whole ? a : a.slice(o, o + step); // a view would store everything it looks into
        block.push([i, o, a.length, part]);
        bytes += part.byteLength;
        if (bytes >= PARK_BLOCK) await flush();
      }
    }
    if (block.length || !n) await flush();
  } catch (err) {
    await dropParked(key).catch(() => {});
    throw err;
  }
}

/** Reads the list back, in the same order. Throws when it is gone (the browser's data was cleared). */
export async function loadParked(key, count) {
  const keys = (await parkTx('readonly', (st) => st.getAllKeys(parkRange(key)))) || [];
  const out = new Array(count);
  let have = 0;
  for (const k of keys) {
    for (const [i, o, len, part] of (await parkTx('readonly', (st) => st.get(k))) || []) {
      if (o === 0 && part.length === len) out[i] = part;
      else (out[i] ||= new part.constructor(len)).set(part, o);
      have += part.length === 0 ? 0 : part.length;
    }
  }
  for (let i = 0; i < count; i++) if (!out[i]) throw new Error('its shapes are no longer stored (the browser data was cleared)');
  let want = 0;
  for (const a of out) want += a.length;
  if (want !== have) throw new Error('its stored shapes are not complete');
  return out;
}
export function dropParked(key) { return parkTx('readwrite', (st) => { st.delete(parkRange(key)); }); }

/** Deletes what closed pages left behind. */
export async function cleanParked() {
  try {
    if (typeof navigator === 'undefined' || !navigator.locks) return;
    const keys = (await parkTx('readonly', (st) => st.getAllKeys())) || [];
    if (!keys.length) return;
    const { held = [], pending = [] } = await navigator.locks.query();
    const open = new Set([...held, ...pending].map((l) => l.name));
    const gone = new Set(keys.map((k) => String(k).split(':')[0]).filter((id) => !open.has('mc-park:' + id)));
    for (const id of gone) await parkTx('readwrite', (st) => { st.delete(IDBKeyRange.bound(id + ':', id + ':\uffff')); });
  } catch (_) { /* tried again the next time the page opens */ }
}

/** A list of arrays in which every array is kept once: add(array) gives its place. */
export function arrayTable() {
  const at = new Map(), list = [];
  return { list, add(a) { if (!a) return -1; let i = at.get(a); if (i === undefined) { i = list.length; list.push(a); at.set(a, i); } return i; } };
}

/** One value under `key#name` (raw-pager.js keeps its blocks here, so dropParked(key) and cleanParked() cover them). */
export function parkPut(key, name, value) { return parkTx('readwrite', (st) => { st.put(value, `${key}#${name}`); }); }
export function parkGet(key, name) { return parkTx('readonly', (st) => st.get(`${key}#${name}`)); }
