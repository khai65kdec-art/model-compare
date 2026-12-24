// Model Compare - which changes the user has ticked as reviewed (no DOM; tested in Node).
// A tick belongs to one change of one element: its old values and its new values. Open the same comparison again and it is
// still ticked; when the element changes once more it is a new change, and the tick is gone. Kept in this browser only.

const MAX = 60000; // ticks kept; the oldest go first (about 0.8 MB)

/** 53-bit hash of a text (cyrb53), as a short text. */
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Everything a comparison looks at. The settings (tolerance, ignored parameters) are left out: they do not change the model. */
const stateOf = (el) => (el ? [el.tm || '', el.guid, el.name, el.ifcType, el.bboxMm, el.area, el.volume, Object.entries(el.props).sort((x, y) => (x[0] < y[0] ? -1 : 1))] : 0);

/** @param shapeMm how far the shapes differ when nothing else in the geometry does (a moved opening), else 0 */
export function reviewKey(a, b, shapeMm = 0) { return hash(JSON.stringify([stateOf(a), stateOf(b), Math.round(shapeMm)])); }

export function createReviewed(storage, storageKey = 'mc.reviewed.v1') {
  let keys = new Set(), unsaved = false;
  const reload = () => { try { keys = new Set(String(storage.getItem(storageKey) || '').split(' ').filter(Boolean)); } catch (_) { /* kept in memory only */ } };
  reload();
  return {
    storageKey, reload,
    has: (k) => keys.has(k),
    get size() { return keys.size; },
    /** Returns false when the browser could not store it. */
    set(list, on) {
      if (!unsaved) reload(); // another tab may have ticked something
      for (const k of list) { keys.delete(k); if (on) keys.add(k); }
      if (keys.size > MAX) keys = new Set([...keys].slice(-MAX));
      try { storage.setItem(storageKey, [...keys].join(' ')); unsaved = false; } catch (_) { unsaved = true; }
      return !unsaved;
    }
  };
}
