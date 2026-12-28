// A heavy model must not bend its simple shapes: stairs keep their steps, whatever the triangle budget.   node tests/stair-shape.test.mjs
import assert from 'node:assert';
import { geometryReady, groupMeshes, fitBudget } from '../web-ifc-assets/lod.js';
await geometryReady;

const prism = (prof, w) => { // closed profile (y, z) along x; caps are fans from strips, enough for area and volume
  const n = prof.length, mv = [], mi = [];
  for (const x of [0, w]) for (const [y, z] of prof) mv.push(x, y, z);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; mi.push(i, j, j + n, i, j + n, i + n); }
  return { mv, mi, n };
};
/** Stair finish: a 30 mm skin over `k` steps of 300 x 150, as Revit writes "Assembled Stair" finishes. */
function stair(k, w, skin, turn = 0) {
  const top = [], low = [];
  for (let i = 0; i < k; i++) { top.push([i * 300, (i + 1) * 150 + skin], [(i + 1) * 300, (i + 1) * 150 + skin]); low.push([i * 300 + skin, (i + 1) * 150], [(i + 1) * 300 + skin, (i + 1) * 150]); }
  const p = prism([...top, ...low.reverse()], w), m = 2 * k;
  for (let i = 0; i < m - 1; i++) { const a = i, b = i + 1, c = 2 * m - 1 - i, d = 2 * m - 2 - i; p.mi.push(a, d, b, a, c, d, a + p.n, b + p.n, d + p.n, a + p.n, d + p.n, c + p.n); }
  const c = Math.cos(turn), s = Math.sin(turn), v = p.mv.slice();
  for (let i = 0; i < v.length; i += 3) { v[i] = p.mv[i] * c - p.mv[i + 1] * s; v[i + 1] = p.mv[i] * s + p.mv[i + 1] * c; }
  const lo = [0, 1, 2].map((a) => Math.min(...v.filter((_, i) => i % 3 === a)));
  return { mv: Int32Array.from(v.map((x, i) => Math.round(x - lo[i % 3]))), mi: Int32Array.from(p.mi) };
}
/** Dense round thing (a bolt): many triangles on little surface. */
function bolt(i) {
  const n = 64, r = 20 + (i % 5), mv = [], mi = [], rings = 20;
  for (let k = 0; k <= rings; k++) for (let j = 0; j < n; j++) mv.push(Math.round(r + r * Math.cos(2 * Math.PI * j / n)), Math.round(r + r * Math.sin(2 * Math.PI * j / n)), k * 10 + i);
  for (let k = 0; k < rings; k++) for (let j = 0; j < n; j++) { const a = k * n + j, b = k * n + (j + 1) % n; mi.push(a, b, b + n, a, b + n, a + n); }
  return { mv: Int32Array.from(mv), mi: Int32Array.from(mi) };
}
/** Share of the surface that lies the way the original faces do: steps bent into ramps lose it. */
function straight(mv, mi, dirs) {
  let ok = 0, all = 0;
  for (let t = 0; t < mi.length; t += 3) {
    const [a, b, c] = [mi[t] * 3, mi[t + 1] * 3, mi[t + 2] * 3], u = [0, 1, 2].map((q) => mv[b + q] - mv[a + q]), w = [0, 1, 2].map((q) => mv[c + q] - mv[a + q]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
    if (!l) continue;
    all += l; if (dirs.some((d) => Math.abs(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / l > 0.995)) ok += l;
  }
  return ok / all;
}
const bolts = Array.from({ length: 60 }, (_, i) => bolt(i));
for (const [name, k, w, turn] of [['short flight', 10, 1150, 0], ['wide flight', 18, 2500, 0], ['turned flight', 12, 1200, 0.6]]) {
  for (const share of [0.3, 0.1, 0.01]) {
    const s = stair(k, w, 30, turn);
    const list = [s, ...bolts].map((e) => ({ e, rgb: [1, 1, 1] }));
    const { groups } = groupMeshes(list);
    const fit = fitBudget(groups, share * groups.reduce((n, g) => n + g.tris * g.n, 0));
    const g = groups[0], c = Math.cos(turn), q = Math.sin(turn);
    const v = straight(g.mv, g.simplified ? g.idx : g.mi, [[0, 0, 1], [c, q, 0], [-q, c, 0]]);
    assert(v > 0.98, `${name}, budget ${share}: steps stay steps (${Math.round(v * 100)}% of the surface still straight)`);
    assert(fit.after < fit.before * 0.4, `${name}: the dense parts gave way (${fit.before} -> ${fit.after})`);
  }
  console.log('ok  ', name);
}
