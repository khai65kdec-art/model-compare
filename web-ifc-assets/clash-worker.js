// Model Compare - clash worker (module): keeps the geometry of every model and runs clash tests off the main thread.
import { runTest, clearCaches } from './clash-engine.js';

const models = new Map(); // id -> model

self.onmessage = (e) => {
  const m = e.data;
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
      models.delete(m.id);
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
};
