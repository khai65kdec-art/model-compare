// Model Compare - the storey of an element in a linked file that is placed more than once.
// A typical-floor file linked on 12 floors has one level, so all 12 copies carried the same level name. The snapshot
// (add-in 2.14.5+) tells how high every level is, so such an element gets the level of the open model at that height.
// Pure functions, tested in Node.

const NEAR_MM = 500; // levels of two models that mean the same floor: finished against structural level

/**
 * @param raw   snapshot: levels [{ name, z, lk? }] (mm, no lk = the open model), elements [{ level, link, lk }]
 * @param other the snapshot it is compared with: its levels are used when raw has none (an older add-in)
 * @returns (element) => name of the level in the open model, or '' = keep the element's own level name
 */
export function hostLevelOf(raw, other = null) {
  const levels = [raw, other].map((r) => (Array.isArray(r?.levels) ? r.levels : []).filter((l) => l && l.name && Number.isFinite(l.z))).find((l) => l.length);
  const host = (levels || []).filter((l) => !l.lk).sort((a, b) => a.z - b.z);
  if (!host.length) return () => '';
  const placed = new Map(); // file name -> its placements
  for (const e of raw.elements || []) {
    if (!e.link || !e.lk) continue;
    const f = fileOf(e.link), s = placed.get(f);
    if (s) s.add(e.lk); else placed.set(f, new Set([e.lk]));
  }
  const many = new Set();
  for (const s of placed.values()) if (s.size > 1) for (const lk of s) many.add(lk);
  if (!many.size) return () => '';
  const name = new Map(); // placement and level -> level of the open model
  for (const l of levels) if (l.lk && many.has(l.lk)) name.set(l.lk + '\u0001' + l.name, levelAt(host, l.z));
  return (e) => (e.link && e.lk && e.level && name.get(e.lk + '\u0001' + e.level)) || '';
}

const fileOf = (link) => String(link).split(' : ')[0].trim().toLowerCase();

/** The level at this height, or else the one below it; '' under the lowest level. @param host levels sorted by z */
export function levelAt(host, z) {
  let near = null, below = null;
  for (const l of host) {
    if (Math.abs(l.z - z) <= NEAR_MM && (!near || Math.abs(l.z - z) < Math.abs(near.z - z))) near = l;
    if (l.z <= z) below = l;
  }
  return (near || below)?.name || '';
}
