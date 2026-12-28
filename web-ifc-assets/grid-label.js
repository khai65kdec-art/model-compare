// Model Compare - "E-2": the two grid axes next to a point, as in a clash report.

/**
 * @param grids [{ tag, x0, y0, x1, y1, part }] in IFC mm. Without `part` the axis is a straight line, endless in both
 *   directions; pieces of one curved axis have the same `part` number and count only as far as they go.
 */
export function gridLabelAt(grids, x, y) {
  if (!grids || !grids.length) return '';
  const near = new Map(); // axis -> its nearest piece
  grids.forEach((g, i) => {
    const dx = g.x1 - g.x0, dy = g.y1 - g.y0, L = Math.hypot(dx, dy) || 1;
    let d = Math.abs((x - g.x0) * dy - (y - g.y0) * dx) / L;
    if (g.part != null) {
      const t = Math.max(0, Math.min(1, ((x - g.x0) * dx + (y - g.y0) * dy) / (L * L)));
      d = Math.hypot(x - g.x0 - t * dx, y - g.y0 - t * dy);
    }
    const k = g.part != null ? 'p' + g.part : i, was = near.get(k);
    if (!was || d < was.d) near.set(k, { tag: g.tag, ux: dx / L, uy: dy / L, d });
  });
  const info = [...near.values()].sort((a, b) => a.d - b.d);
  const a = info[0];
  const b = info.find((g) => Math.abs(a.ux * g.uy - a.uy * g.ux) > 0.34);
  if (!b) return a.tag;
  const t = [a.tag, b.tag].sort((p, q) => (isNaN(Number(p)) ? 0 : 1) - (isNaN(Number(q)) ? 0 : 1));
  return `${t[0]}-${t[1]}`;
}

/**
 * The grid axes of a snapshot (add-in 2.14.5+; older ones have none): those of its own model, or else of the linked model
 * with the most of them. Never a mix: the same axis in two models can lie a few millimetres apart or have two names.
 */
export function gridsOf(raw) {
  const by = new Map(); // link ('' = the model itself) -> its axes
  for (const g of Array.isArray(raw?.grids) ? raw.grids : []) {
    if (!g || ![g.x0, g.y0, g.x1, g.y1].every(Number.isFinite)) continue;
    const k = g.lk || '';
    if (!by.has(k)) by.set(k, []);
    by.get(k).push({ tag: String(g.tag ?? ''), x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1, ...(g.part != null ? { part: g.part } : null) });
  }
  return by.get('') || [...by.values()].sort((a, b) => b.length - a.length)[0] || [];
}

/** The axes at another place: turned by al.cs (cosine, sine) and shifted by al.shift (mm), as alignShift() in snapshot.js gives it. */
export function moveGrids(grids, al) {
  if (!al || (!al.rotDeg && !al.shift.some((v) => v))) return grids;
  const [c, s] = al.rotDeg && al.cs ? al.cs : [1, 0], [dx, dy] = al.shift;
  return grids.map((g) => ({ ...g, x0: c * g.x0 - s * g.y0 + dx, y0: s * g.x0 + c * g.y0 + dy, x1: c * g.x1 - s * g.y1 + dx, y1: s * g.x1 + c * g.y1 + dy }));
}
