// Model Compare - the counters above a list work as filters: a click shows only that kind, a second click shows all again,
// Ctrl + click switches one kind on or off (no DOM; tested in Node).
export const CHIP_HELP = 'Click: show only these. Click again: show all. Ctrl+Click: hide or show these.';
/** @param on Set of the kinds shown now  @param usual kinds shown when nothing is chosen  @returns the new Set */
export function chipClick(on, kind, e, usual) {
  if (e?.ctrlKey || e?.metaKey) { const s = new Set(on); if (s.has(kind)) s.delete(kind); else s.add(kind); return s; }
  return on.size === 1 && on.has(kind) ? new Set(usual) : new Set([kind]);
}
