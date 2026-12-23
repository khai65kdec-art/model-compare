// Detail level: lighter shapes that stay recognisable, whatever the direction, position or colours.   node tests/detail.test.mjs
import assert from 'node:assert';
import { levelMesh } from '../web-ifc-assets/detail-level.js';
import { geometryReady, groupMeshes, fitBudget, groupBuffers } from '../web-ifc-assets/lod.js';
await geometryReady;

const tube = (path, r, n) => { // round pipe along a list of points
  const mv = [], mi = [], cap = [];
  path.forEach((p, k) => {
    const a = path[Math.max(0, k - 1)], b = path[Math.min(path.length - 1, k + 1)];
    let d = b.map((v, i) => v - a[i]); const l = Math.hypot(...d); d = d.map((v) => v / l);
    const h = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const cr = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    let u = cr(d, h); const ul = Math.hypot(...u); u = u.map((v) => v / ul); const w = cr(d, u);
    for (let i = 0; i < n; i++) { const t = 2 * Math.PI * i / n; for (let q = 0; q < 3; q++) mv.push(p[q] + r * (Math.cos(t) * u[q] + Math.sin(t) * w[q])); }
  });
  for (let s = 0; s < path.length - 1; s++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = s * n + i, b = s * n + j; mi.push(a, b, b + n, a, b + n, a + n); }
  const e = (path.length - 1) * n;
  for (let i = 2; i < n; i++) mi.push(0, i, i - 1, e, e + i - 1, e + i);
  const lo = [0, 1, 2].map((q) => Math.min(...mv.filter((_, i) => i % 3 === q)));
  return { mv: Int32Array.from(mv.map((v, i) => Math.round(v - lo[i % 3]))), mi: Int32Array.from(mi) };
};
const box = (x, y, z) => ({ mv: Int32Array.from([0,0,0, x,0,0, x,y,0, 0,y,0, 0,0,z, x,0,z, x,y,z, 0,y,z]), mi: Int32Array.from([0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7]) });
const arc = (R, k) => Array.from({ length: k + 1 }, (_, i) => { const t = Math.PI / 2 * i / k; return [R * Math.cos(t), R * Math.sin(t), 0]; });
const hills = (n) => { const mv = [], mi = []; for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) mv.push(x * 2000, y * 2000, Math.round(2500 + 2500 * Math.sin(x / 6) * Math.cos(y / 7))); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * (n + 1) + x; mi.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); } return { mv: Int32Array.from(mv), mi: Int32Array.from(mi) }; };
const fence = (n) => { const mv = [], mi = []; const b = box(8, 8, 1500); for (let i = 0; i < n; i++) { const o = mv.length / 3; for (let v = 0; v < 24; v += 3) mv.push(b.mv[v] + i * 60, b.mv[v + 1], b.mv[v + 2]); for (const t of b.mi) mi.push(t + o); } return { mv: Int32Array.from(mv), mi: Int32Array.from(mi) }; };

const area = (m) => { let s = 0; const p = m.positions, x = m.indices; for (let t = 0; t < x.length; t += 3) { const [a, b, c] = [x[t] * 3, x[t + 1] * 3, x[t + 2] * 3]; const u = [0, 1, 2].map((i) => p[b + i] - p[a + i]), v = [0, 1, 2].map((i) => p[c + i] - p[a + i]); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return s; };
const bb = (m) => { const o = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const i of m.indices) for (let a = 0; a < 3; a++) { o[a] = Math.min(o[a], m.positions[i * 3 + a]); o[a + 3] = Math.max(o[a + 3], m.positions[i * 3 + a]); } return o; };
const run = (mesh) => { const { groups } = groupMeshes([{ e: mesh, rgb: [100, 120, 140] }]); fitBudget(groups, 1e9); const fine = groupBuffers(groups[0], false); return { fine, g: groups[0], medium: levelMesh(fine, 'medium', groups[0]), coarse: levelMesh(fine, 'coarse', groups[0]) }; };

const CASES = {
  'pipe along X, 100 mm': [tube([[0, 0, 0], [3000, 0, 0]], 50, 24), 0.03],
  'sloping pipe, 100 mm, 6 m': [tube([[0, 0, 0], [4000, 3500, 2500]], 50, 24), 0.03],
  'pipe bend, 100 mm': [tube(arc(150, 12), 50, 24), 0.03],
  'large round duct, 1 m': [tube([[0, 0, 0], [0, 0, 5000]], 500, 48), 0.16],
  'thin conduit, 20 mm': [tube([[0, 0, 0], [0, 9000, 300]], 10, 16), 0.02],
  'long curved pipe': [tube(arc(20000, 90), 150, 24), 0.08],
  'terrain 120 x 120 m': [hills(60), 0.25, 0.95],
};
for (const [name, [mesh, off, share = 0.75]] of Object.entries(CASES)) {
  const r = run(mesh), n = (m) => (m || r.fine).indices.length / 3;
  assert(n(r.medium) < n(r.fine) * share, `${name}: Medium is lighter (${n(r.fine)} -> ${n(r.medium)})`);
  assert(n(r.coarse) < n(r.medium), `${name}: Coarse is lighter than Medium (${n(r.medium)} -> ${n(r.coarse)})`);
  for (const m of [r.medium, r.coarse]) {
    const a = bb(r.fine), b = bb(m);
    for (let i = 0; i < 6; i++) assert(Math.abs(a[i] - b[i]) <= off, `${name}: same place and size (${Math.round(Math.abs(a[i] - b[i]) * 1000)} mm)`);
    assert(area(m) > 0.6 * area(r.fine), `${name}: surface kept`);
    assert(m.positions.length / 3 === m.colors.length / 3 && m.normals.length === m.positions.length && Math.max(...m.indices) < m.positions.length / 3, `${name}: valid buffers`);
    assert(m.colors[0] === 100 && m.colors[1] === 120 && m.colors[2] === 140, `${name}: colour kept`);
  }
  console.log('ok  ', name.padEnd(28), n(r.fine), '->', n(r.medium), '->', n(r.coarse));
}
{ // a box stays as it is
  const r = run(box(200, 5000, 3000));
  assert(r.medium === null && r.coarse === null); console.log('ok   plain wall is unchanged');
}
{ // dense bars: a panel at Coarse, never nothing
  const r = run(fence(400));
  assert(r.medium === null, 'bars kept at Medium');
  assert(r.coarse && r.coarse.indices.length / 3 < 200); const a = bb(r.fine), b = bb(r.coarse);
  for (let i = 0; i < 6; i++) assert(Math.abs(a[i] - b[i]) < 0.1);
  console.log('ok   wire fence', r.fine.indices.length / 3, '->', r.coarse.indices.length / 3);
}
{ // IFC element with two colours, far from the origin: both colours stay
  const p = groupBuffers({ ...run(tube([[0, 0, 0], [3000, 0, 0]], 50, 24)).g }, true), q = groupBuffers({ ...run(tube([[0, 0, 0], [3000, 0, 0]], 40, 24)).g }, true);
  const nv = p.positions.length / 3;
  const m = { positions: Float32Array.from([...p.positions, ...q.positions]).map((v) => v + 400), colors: Uint8Array.from([...p.colors, ...q.colors.map((v, i) => [9, 8, 7][i % 3])]), indices: Uint32Array.from([...p.indices, ...[...q.indices].map((v) => v + nv)]) };
  const c = levelMesh(m, 'coarse'); assert(c && c.indices.length < m.indices.length / 2);
  const cols = new Set(); for (let i = 0; i < c.colors.length; i += 3) cols.add(c.colors.slice(i, i + 3).join()); assert.deepEqual([...cols].sort(), ['100,120,140', '9,8,7']);
  console.log('ok   two colours');
}
console.log('ALL PASSED');
