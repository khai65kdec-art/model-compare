// Moved openings, redrawn elements, reviewed ticks: node tests/shape-diff.test.mjs
import { shapeDistance } from '../web-ifc-assets/shape-diff.js';
import { compareModels } from '../web-ifc-assets/compare.js';
import { reviewKey, createReviewed } from '../web-ifc-assets/reviewed.js';
let bad = 0;
const check = (c, m) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); };

/** Outline on a grid of cells, extruded: any wall / slab with rectangular openings, closed, with reveals. grid lines xs, zs; solid(i, j). */
function plate(xs, zs, t, solid, flip = false) {
  const v = [], idx = [], at = new Map();
  const p = (x, y, z) => { const k = `${x},${y},${z}`; if (!at.has(k)) { at.set(k, v.length / 3); v.push(x, y, z); } return at.get(k); };
  const quad = (a, b, c, d) => (flip ? idx.push(a, b, d, b, c, d) : idx.push(a, b, c, a, c, d));
  const S = (i, j) => i >= 0 && j >= 0 && i < xs.length - 1 && j < zs.length - 1 && solid(i, j);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    if (!S(i, j)) continue;
    const [x0, x1, z0, z1] = [xs[i], xs[i + 1], zs[j], zs[j + 1]];
    for (const y of [0, t]) quad(p(x0, y, z0), p(x1, y, z0), p(x1, y, z1), p(x0, y, z1));
    if (!S(i - 1, j)) quad(p(x0, 0, z0), p(x0, t, z0), p(x0, t, z1), p(x0, 0, z1));
    if (!S(i + 1, j)) quad(p(x1, 0, z0), p(x1, t, z0), p(x1, t, z1), p(x1, 0, z1));
    if (!S(i, j - 1)) quad(p(x0, 0, z0), p(x1, 0, z0), p(x1, t, z0), p(x0, t, z0));
    if (!S(i, j + 1)) quad(p(x0, 0, z1), p(x1, 0, z1), p(x1, t, z1), p(x0, t, z1));
  }
  return { v, i: idx };
}
const wall = (at, w = 900, t = 200, flip = false, extra = []) => plate([...new Set([0, at, at + w, 5000, ...extra])].sort((a, b) => a - b), [0, 1000, 2100, 3000], t, (i, j) => { const xs = [...new Set([0, at, at + w, 5000, ...extra])].sort((a, b) => a - b); return !(j === 1 && xs[i] >= at && xs[i] < at + w); }, flip);
const tube = (r, len, n, turn = 0) => { const v = [], i = []; for (let k = 0; k < n; k++) { const a = turn + (2 * Math.PI * k) / n; for (const z of [0, len]) v.push(Math.round(r + r * Math.cos(a)), Math.round(r + r * Math.sin(a)), z); } for (let k = 0; k < n; k++) { const a = k * 2, b = ((k + 1) % n) * 2; i.push(a, b, b + 1, a, b + 1, a + 1); } return { v, i }; };
const S = (m, off = [0, 0, 0]) => ({ ...m, off, k: 1 });
const gap = (a, b) => shapeDistance(S(a), S(b), 1);

check(gap(wall(500), wall(500)) === 0, 'same wall: 0');
check(gap(wall(500), wall(500, 900, 200, true, [2500])) === 0, 'same wall cut into other triangles: 0');
for (const [d, t] of [[20, 200], [60, 200], [2000, 200], [2000, 100], [1500, 60]]) { const g = gap(wall(500, 900, t), wall(500 + d, 900, t)); check(g > 5 && g <= Math.max(d, t) + 1, `opening moved ${d} mm in a ${t} mm wall: ${g.toFixed(0)} mm`); }
check(gap(wall(500, 100), wall(3000, 100)) > 5, 'small hole moved');
check(gap(tube(100, 3000, 32), tube(100, 3000, 32, 0.05)) < 5, 'pipe with turned facets: under the tolerance');
check(gap(tube(100, 3000, 64), tube(100, 3000, 32)) < 5, 'pipe with fewer facets: under the tolerance');
{ // 3 km from the origin, turned wall, float metres like an IFC
  const T = (m) => ({ v: Float32Array.from(m.v.map((_, k) => { const b = k - (k % 3), [x, y, z] = m.v.slice(b, b + 3); return ([x * 0.8 - y * 0.6, x * 0.6 + y * 0.8, z][k % 3]) / 1000 + (k % 3 === 0 ? 3000 : 0); })), i: m.i, off: [0, 0, 0], k: 1000 });
  check(shapeDistance(T(wall(500)), T(wall(500, 900, 200, true, [2500])), 1) === 0, 'IFC wall turned and far away, other triangles: 0');
  check(shapeDistance(T(wall(500)), T(wall(900)), 1) > 50, 'IFC wall turned: moved opening found');
}
{ const N = 150, hill = (dz) => { const v = [], i = []; for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) v.push(x * 500, y * 500, Math.round(800 * Math.sin(x / 9) * Math.cos(y / 7)) + (x === 70 && y === 70 ? dz : 0)); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = y * (N + 1) + x; i.push(a, a + 1, a + N + 2, a, a + N + 2, a + N + 1); } return { v, i }; };
  const t = performance.now(), g = gap(hill(0), hill(300)); check(g > 100 && g < 301, `terrain of ${N * N * 2} triangles, one point raised: ${g.toFixed(0)} mm in ${(performance.now() - t).toFixed(0)} ms`); }

// ---- compareModels
const el = (guid, x, m, o = {}) => { const v = Int32Array.from(m.v), hi = [0, 1, 2].map((a) => { let h = 0; for (let k = a; k < v.length; k += 3) h = Math.max(h, v[k]); return h; });
  return { guid, name: 'Wall: W200', ifcType: 'WALLS', storey: 'L1', tag: guid, bboxMm: [x, 0, 0, x + hi[0], hi[1], hi[2]], area: 28, volume: 2.6, props: { Type: 'W200', Mark: guid }, _src: m.none ? {} : { mv: v, mi: Uint32Array.from(m.i) }, ...o }; };
const run = (a, b, o = {}) => compareModels(a, b, { toleranceMm: 5, ...o }).items;
const st = (a, b, o) => run(a, b, o).map((i) => i.status).sort().join();
check(st([el('A', 0, wall(500))], [el('A', 0, wall(1500))]) === 'mod_geom', 'moved opening: geometry changed');
check(st([el('A', 0, wall(500))], [el('A', 0, wall(500, 900, 200, true))]) === 'unchanged', 'other triangles: unchanged');
check(st([el('A', 0, wall(500))], [el('A', 0, wall(1500))], { toleranceMm: 5000 }) === 'unchanged', 'the tolerance is respected');
check(st([el('A', 0, wall(500))], [el('A', 0, wall(1500))], { skipGeometry: true }) === 'unchanged', 'snapshot against IFC: shapes are not compared');
check(st([el('A', 0, { ...wall(500), none: 1 })], [el('A', 0, wall(1500))]) === 'unchanged', 'scanned as a box: nothing can be said');
const rep = run([el('A', 0, wall(500))], [el('B', 0, wall(500))])[0];
check(rep.status === 'replaced' && rep.guid === 'B' && rep.oldGuid === 'A' && rep.changedKeys.join() === 'Mark' && !rep.geomReasons.length, 'redrawn wall: one Replaced, with what differs');
check(st([el('A', 0, wall(500))], [el('B', 0, wall(500), { ifcType: 'FLOORS' })]) === 'added,deleted', 'another category: not the same element');
check(st([el('A', 0, wall(500))], [el('B', 0, wall(500), { tm: 'other' })]) === 'added,deleted', 'another model: not the same element');
check(st([el('A', 0, wall(500))], [el('B', 900, wall(500))]) === 'added,deleted', 'drawn elsewhere: deleted + added');
check(st([el('A', 0, wall(500))], [el('B', 0, wall(500), { name: 'Wall: W250', bboxMm: [0, 0, 0, 5000, 250, 3000] })]) === 'replaced', 'redrawn with another type: replaced');
const lay = (g, y, n) => el(g, 0, { v: [], i: [], none: 1 }, { name: n, bboxMm: [0, y, 0, 5000, y + 12, 3000], volume: 0.18 });
check(st([lay('A', 0, 'Board')], [lay('B', 12, 'Board')]) === 'added,deleted', 'next layer of a wall finish: not the same place');
check(run([lay('A', 0, 'Board'), lay('C', 12, 'Paint')], [lay('D', 12, 'Paint'), lay('B', 0, 'Board')]).every((i) => i.status === 'replaced' && i.oldGuid === (i.guid === 'B' ? 'A' : 'C')), 'two layers redrawn: each with its own old one');
{ const bar = (d) => { const v = []; for (const [x, y] of d ? [[0, 0], [200, 0], [4000, 3800], [4000, 4000], [3800, 4000], [0, 200]] : [[4000, 0], [3800, 0], [0, 3800], [0, 4000], [200, 4000], [4000, 200]]) for (const z of [0, 3000]) v.push(x, y, z); const i = []; for (let k = 1; k < 5; k++) for (const z of [0, 1]) i.push(z, 2 * k + z, 2 * k + 2 + z); for (let k = 0; k < 6; k++) { const a = 2 * k, b = (2 * k + 2) % 12; i.push(a, b, b + 1, a, b + 1, a + 1); } return { v, i }; };
  check(st([el('A', 0, bar(1))], [el('B', 0, bar(0))]) === 'added,deleted', 'crossing diagonal walls share a box: not the same element');
  check(st([el('A', 0, bar(1))], [el('B', 0, bar(1))]) === 'replaced', 'the same diagonal wall redrawn: replaced'); }
{ const N = 20000, big = (p) => Array.from({ length: N }, (_, k) => el(p + k, (k % 200) * 6000, { v: [], i: [], none: 1 }, { bboxMm: [(k % 200) * 6000, Math.floor(k / 200) * 4000, 0, (k % 200) * 6000 + 5000, Math.floor(k / 200) * 4000 + 200, 3000] }));
  const t = performance.now(), r = run(big('A'), big('B')); check(r.length === N && r.every((i) => i.status === 'replaced'), `${N} elements with all new ids: all paired, ${(performance.now() - t).toFixed(0)} ms`); }

// ---- reviewed
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const v1 = el('A', 0, wall(500)), v2 = el('A', 0, wall(500), { props: { Mark: '2' } }), v3 = el('A', 0, wall(500), { props: { Mark: '3' } }), store = mem();
createReviewed(store).set([reviewKey(v1, v2)], true);
const again = createReviewed(store);
check(again.has(reviewKey(el('A', 0, wall(500)), el('A', 0, wall(500), { props: { Mark: '2' } }))), 'reviewed: still ticked when the comparison is opened again');
check(!again.has(reviewKey(v1, v3)) && !again.has(reviewKey(v2, v3)), 'reviewed: a further change is a new change');
again.set([reviewKey(v1, v2)], false); check(!createReviewed(store).size, 'reviewed: untick');
const full = createReviewed({ getItem: () => null, setItem: () => { throw new Error('quota'); } });
check(full.set(['a'], true) === false && full.set(['b'], true) === false && full.has('a') && full.has('b'), 'reviewed: full storage keeps the ticks in memory and says so');
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0);
