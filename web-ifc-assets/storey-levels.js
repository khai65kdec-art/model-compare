// Model Compare - how high each storey is, worked out from its elements (no DOM; tested in Node). Neither a snapshot nor the
// element list of an IFC file says it.

const FLOOR = /^(FLOORS|IFCSLAB.*)$/;
/** Go down into the ground from their level, so their bottom says nothing about it. */
const BURIED = /^(STRUCTURAL FOUNDATIONS?|FOUNDATIONS?|PILES|IFCPILE|IFCFOOTING|IFCDEEPFOUNDATION|IFCCAISSONFOUNDATION|TOPOGRAPHY|TOPOSOLID|SITE|IFCSITE|IFCGEOGRAPHICELEMENT)$/;
const TALL = 8; // m: more than a storey, such as a pile modelled as a column, a shaft or a facade

const middle = (list, weight) => { // weighted median
  const l = [...list].sort((a, b) => a[0] - b[0]), half = l.reduce((s, x) => s + weight(x), 0) / 2;
  let sum = 0;
  for (const x of l) { sum += weight(x); if (sum >= half) return x[0]; }
  return l[l.length - 1][0];
};

/**
 * @param els [{ storey, cat, y0, y1, area }] heights in metres, area of the box seen from above
 * @returns Map(storey -> { base, top, cut }), lowest first. base: the floor of the storey (top of its slab); top: the base of
 *   the next storey; cut: just under the slab of the next storey, so a cut there shows the rooms and not the inside of the slab
 */
export function storeyLevels(els) {
  const by = new Map();
  for (const e of els) {
    if (!e.storey || e.storey === '(No storey)' || !Number.isFinite(e.y0) || !Number.isFinite(e.y1)) continue;
    if (!by.has(e.storey)) by.set(e.storey, []);
    by.get(e.storey).push(e);
  }
  const levels = [];
  for (const [name, all] of by) {
    const max = all.reduce((m, e) => Math.max(m, e.y1), -Infinity);
    // sloping floors (ramps) and small ones (a pit, a step) do not decide
    const flat = all.filter((e) => FLOOR.test(e.cat) && e.y1 - e.y0 < 1.5), big = flat.reduce((m, e) => Math.max(m, e.area), 0);
    const floors = flat.filter((e) => e.area >= Math.max(4, 0.1 * big));
    let base, under;
    if (floors.length) {
      base = middle(floors.map((e) => [e.y1, e.area]), (x) => x[1]);
      under = floors.filter((e) => Math.abs(e.y1 - base) < 0.35).reduce((m, e) => Math.min(m, e.y0), base);
    } else {
      const some = [all.filter((e) => !BURIED.test(e.cat) && e.y1 - e.y0 <= TALL), all.filter((e) => !BURIED.test(e.cat)), all].find((l) => l.length);
      const low = some.map((e) => e.y0).sort((a, b) => a - b);
      base = under = low[Math.floor(low.length * 0.1)]; // robust against a few elements that hang below
    }
    levels.push({ name, base, under, max });
  }
  levels.sort((a, b) => a.base - b.base);
  const out = new Map();
  levels.forEach((l, i) => {
    const next = levels.slice(i + 1).find((n) => n.base > l.base + 0.5);
    out.set(l.name, { base: l.base, top: next ? next.base : l.max, cut: next ? Math.max(l.base + 0.3, Math.min(next.base - 0.05, next.under - 0.01)) : l.max + 0.05 });
  });
  return out;
}
