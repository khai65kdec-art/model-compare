// Model Compare - small records kept in this browser (IndexedDB): clash statuses, and issues that are not in a shared folder.
// They were one JSON text in localStorage before, which holds about 5 million characters for everything together: a run with
// 13,000 clashes or 30 issues with a picture did not fit, and what did not fit was lost at the next refresh.
// Every record is written on its own, so two pages that are open at the same time do not overwrite each other's records.

/**
 * @param name database name
 * @param legacyKey the localStorage key used before; its records are moved here once. Also used when IndexedDB is not allowed.
 * @param legacy { toEntries(value) -> [[key, record]], fromEntries(entries) -> value }
 */
export function createRecordStore(name, legacyKey, legacy) {
  let dbp = null, plain = false; // plain: this browser does not allow IndexedDB
  let queue = Promise.resolve(); // one after the other, in the order of the calls
  const open = () => {
    dbp ||= new Promise((resolve, reject) => {
      const rq = indexedDB.open(name, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  };
  async function tx(mode, work) {
    const t = (await open()).transaction('kv', mode);
    const out = work(t.objectStore('kv'));
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('no room on the disk')); });
    return out;
  }
  const oldEntries = () => { try { const v = JSON.parse(localStorage.getItem(legacyKey) || 'null'); return v ? legacy.toEntries(v) : []; } catch (_) { return []; } };
  const inTurn = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
  const writePlain = (change) => { const m = new Map(oldEntries()); change(m); localStorage.setItem(legacyKey, JSON.stringify(legacy.fromEntries([...m]))); };

  return {
    /** @returns [[key, record]] */
    all: () => inTurn(async () => {
      try { await open(); } catch (_) { plain = true; }
      const old = oldEntries();
      if (plain) return old;
      if (old.length) {
        try {
          await tx('readwrite', (s) => { for (const [k, v] of old) { const g = s.get(k); g.onsuccess = () => { if (g.result === undefined) s.put(v, k); }; } });
          localStorage.removeItem(legacyKey); // only once they are really stored
        } catch (_) { /* no room: they stay where they are and are tried again next time */ }
      }
      const r = await tx('readonly', (s) => [s.getAllKeys(), s.getAll()]);
      const keys = r[0].result, vals = r[1].result, have = new Set(keys);
      return [...keys.map((k, i) => [k, vals[i]]), ...old.filter(([k]) => !have.has(k))];
    }),
    /** Adds, replaces and deletes. Rejects when it could not be stored (nothing is changed then). */
    write: (put, del = []) => inTurn(async () => {
      if (plain) { writePlain((m) => { for (const [k, v] of put) m.set(k, v); for (const k of del) m.delete(k); }); return; }
      await tx('readwrite', (s) => { for (const [k, v] of put) s.put(v, k); for (const k of del) s.delete(k); });
    })
  };
}
