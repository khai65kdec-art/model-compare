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

/**
 * Everything a comparison looks at, as it is in the element's own file: the same change has the same key when its model is
 * compared alone and with the rest of the project (there it is moved to the place of its model and gets that model's name).
 * The settings (tolerance, ignored parameters) are left out: they do not change the model.
 */
const stateOf = (el) => (el ? [el.guid, el.name, el.ifcType, el._src?.at || el._src?.bbox || el.bboxMm, el.area, el.volume, propsOf(el, 'Linked model')] : 0);
const propsOf = (el, skip) => Object.entries(el.props).filter(([k]) => k !== skip).sort((x, y) => (x[0] < y[0] ? -1 : 1));

/** @param shapeMm how far the shapes differ when nothing else in the geometry does (a moved opening), else 0 */
export function reviewKey(a, b, shapeMm = 0) { return hash(JSON.stringify([stateOf(a), stateOf(b), Math.round(shapeMm)])); }

/** The key of versions before 2.14.6, for the ticks that were made with them. */
const stateOld = (el) => (el ? [el.tm || '', el.guid, el.name, el.ifcType, el.bboxMm, el.area, el.volume, propsOf(el)] : 0);
export function reviewKeyOld(a, b, shapeMm = 0) { return hash(JSON.stringify([stateOld(a), stateOld(b), Math.round(shapeMm)])); }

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
