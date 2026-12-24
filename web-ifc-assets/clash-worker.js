// Model Compare - clash worker (module): keeps the geometry of every model and runs clash tests off the main thread.
import { runTest, clearCaches } from './clash-engine.js';
import { arrayTable, parkArrays, loadParked, dropParked } from './park-store.js';

const models = new Map(); // id -> model; an unloaded one has no elements and `away` (what is needed to bring it back)

/** Unload: the geometry goes to the disk. @returns bytes that became free */
async function park(id, key) {
  const m = models.get(id);
  if (!m || m.away) return 0;
  const table = arrayTable(), pos = table.add(m.pos), idx = table.add(m.idx);
  const mesh = m.els.map((el) => (el.mesh ? [table.add(el.mesh.mv), table.add(el.mesh.mi)] : null));
  await parkArrays(key, table.list);
  const others = new Set(); // shapes borrowed from or lent to another loaded model stay in memory
  for (const x of models.values()) if (x !== m) for (const el of x.els) if (el.mesh) others.add(el.mesh.mv).add(el.mesh.mi);
  let bytes = 0;
  for (const a of table.list) if (!others.has(a)) bytes += a.byteLength;
  for (const el of m.els) if (el.mesh) el.mesh = null;
  models.set(id, { name: m.name, disc: m.disc, pos: new Float32Array(0), idx: new Uint32Array(0), els: [], away: { key, count: table.list.length, pos, idx, mesh, els: m.els } }); // same id: keeps its place in the list
  return bytes;
}
async function unpark(id) {
  const m = models.get(id), w = m?.away;
  if (!w) return;
  const a = await loadParked(w.key, w.count), made = new Map();
  w.mesh.forEach((x, i) => {
    if (!x) return;
    const k = x.join();
    if (!made.has(k)) made.set(k, { mv: a[x[0]], mi: a[x[1]] });
    w.els[i].mesh = made.get(k);
  });
  models.set(id, { name: m.name, disc: m.disc, pos: a[w.pos], idx: a[w.idx], els: w.els });
  dropParked(w.key).catch(() => {});
}

async function handle(m) {
  try {
    if (m.type === 'add') {
      for (const el of m.model.els) { // a shape that this worker already has
        const from = el.like && models.get(el.like.id)?.els[el.like.e];
        if (from?.mesh) Object.assign(el, { mesh: from.mesh, off: from.off, idxStart: 0, idxCount: from.idxCount });
        delete el.like;
      }
      models.set(m.id, m.model);
      self.postMessage({ type: 'added', id: m.id });
    } else if (m.type === 'remove') {
      const w = models.get(m.id)?.away;
      models.delete(m.id);
      if (w) dropParked(w.key).catch(() => {});
    } else if (m.type === 'park' || m.type === 'unpark') {
      let bytes = 0, error = '';
      try { if (m.type === 'park') bytes = await park(m.id, m.key); else await unpark(m.id); } catch (err) { error = `${err?.name || ''} ${err?.message || err}`; }
      self.postMessage({ type: 'moved', id: m.id, bytes, error });
    } else if (m.type === 'disc') {
      const x = models.get(m.id);
      if (x) x.disc = m.disc;
    } else if (m.type === 'run') {
      const ids = [...models.keys()];
      const list = ids.map((id) => models.get(id));
      const results = [];
      m.tests.forEach((t, k) => {
        const r = runTest(list, t, (f, text) => self.postMessage({ type: 'progress', fraction: (k + f) / m.tests.length, text }));
        for (const c of r.clashes) {
          c.a = [ids[c.a[0]], c.a[1]];
          c.b = [ids[c.b[0]], c.b[1]];
        }
        results.push({ test: t.id, pairs: r.pairs, clashes: r.clashes, repeated: r.repeated.map((x) => ({ ...x, kept: ids[x.kept], dropped: ids[x.dropped] })) });
      });
      clearCaches(list);
      self.postMessage({ type: 'done', results });
    }
  } catch (err) {
    self.postMessage({ type: 'error', error: (err && err.message) || String(err) });
  }
}
// one after the other: reading from the disk takes a moment, and a run must not start before it is done
let queue = Promise.resolve();
self.onmessage = (e) => { queue = queue.then(() => handle(e.data)); };
