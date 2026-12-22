// Synthetic elements for lattice.js and ProxyMesh.cs. Each: parts (boxes given by 8 corners) + what must come out.
export const F = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
/** bar along a plan path position: s = metres along the path [[x,y],...], w = offset across, z range */
export function onPath(path) {
  const seg = path.slice(1).map((p, i) => ({ a: path[i], d: [p[0] - path[i][0], p[1] - path[i][1]] })).map((s) => ({ ...s, l: Math.hypot(...s.d) }));
  const total = seg.reduce((s, x) => s + x.l, 0);
  const at = (s, w) => { let k = 0; while (k < seg.length - 1 && s > seg[k].l + 1e-6) s -= seg[k++].l; const g = seg[k], u = [g.d[0] / g.l, g.d[1] / g.l]; return [g.a[0] + u[0] * s - u[1] * w, g.a[1] + u[1] * s + u[0] * w]; };
  return { seg, total, bar: (s0, s1, w0, w1, z0, z1, rise = 0) => { const v = []; for (const top of [0, 1]) for (const w of [w0, w1]) for (const s of [s0, s1]) { const [x, y] = at(s, w); v.push(Math.round(x), Math.round(y), Math.round((top ? z1 : z0) + s * rise)); } return v; } };
}
function fence(path, { skip = () => false, rise = 0, step = 50 } = {}) {
  const p = onPath(path), parts = []; let s = 0; const tag = [];
  const add = (t, v) => { parts.push(v); tag.push(t); };
  for (const g of p.seg) {
    add('kerb', p.bar(s + 1, s + g.l - 1, -150, 150, 0, 600, rise));
    for (let a = s + 40; a < s + g.l - 40; a += 2500) { add('post', p.bar(a, a + 80, 60, 140, 600, 3300, rise)); }
    for (const z of [700, 3200]) add('rail', p.bar(s + 1, s + g.l - 1, 60, 110, z, z + 50, rise));
    for (let a = s + 10; a < s + g.l - 10; a += step) if (!skip(a)) add('wire', p.bar(a, a + 5, 0, 5, 650, 3250, rise));
    for (let z = 650; z < 3250; z += step) for (let a = s + 10; a < s + g.l - 10; a += 2500) if (!skip(a) && !skip(a + 2400)) add('wire', p.bar(a, Math.min(a + 2500, s + g.l - 10), 5, 10, z, z + 5, rise));
    s += g.l;
  }
  return { parts, tag };
}
const R = (deg, pts) => pts.map(([x, y]) => [x * Math.cos(deg * Math.PI / 180) - y * Math.sin(deg * Math.PI / 180) + 90000, x * Math.sin(deg * Math.PI / 180) + y * Math.cos(deg * Math.PI / 180) - 40000]);
const arc = (r, n) => Array.from({ length: n + 1 }, (_, i) => [r * Math.cos(i / n * Math.PI / 2), r * Math.sin(i / n * Math.PI / 2)]);
const wall = onPath([[0, 0], [30000, 0]]);
export const cases = [
  { name: 'straight 40 m', ...fence(R(0, [[0, 0], [40000, 0]])), panels: [1, 2] },
  { name: 'straight 40 m at 33 deg', ...fence(R(33, [[0, 0], [40000, 0]])), panels: [1, 6] },
  { name: 'L corner', ...fence(R(12, [[0, 0], [20000, 0], [20000, 15000]])), panels: [2, 6] },
  { name: 'closed square', ...fence(R(20, [[0, 0], [20000, 0], [20000, 20000], [0, 20000], [0, 0]])), panels: [4, 14] },
  { name: 'gate opening 4 m', ...fence(R(0, [[0, 0], [30000, 0]]), { skip: (s) => s > 12500 && s < 16900 }), panels: [2, 4], open: [102500 + 1500, 102500 + 3000] },
  { name: 'curved r 20 m', ...fence(R(5, arc(20000, 45))), panels: [5, 40], tol: 150 },
  { name: 'sloping 10 percent', ...fence(R(15, [[0, 0], [40000, 0]]), { rise: 0.1 }), panels: [1, 12] },
  { name: 'horizontal grating', parts: Array.from({ length: 200 }, (_, i) => wall.bar(i * 30, i * 30 + 5, 0, 1000, 0, 40)).concat([wall.bar(0, 6000, -50, 0, 0, 60)]), panels: [1, 1] },
  { name: 'sparse posts and rails only', parts: Array.from({ length: 60 }, (_, i) => wall.bar(i * 2500, i * 2500 + 80, 0, 80, 0, 1100)).concat(Array.from({ length: 60 }, (_, i) => wall.bar(i * 2500 + 80, i * 2500 + 2500, 0, 50, 1000, 1050))), panels: [0, 0] },
  { name: 'scattered boxes (equipment)', parts: Array.from({ length: 80 }, (_, i) => wall.bar((i * 7919) % 9000, (i * 7919) % 9000 + 300, (i * 104729) % 4000, (i * 104729) % 4000 + 200, (i * 1299709) % 3000, (i * 1299709) % 3000 + 150)), panels: [0, 0] }
];
export function toMesh(parts) { const mv = [], mi = []; for (const v of parts) { const b = mv.length / 3; mv.push(...v); for (const i of F) mi.push(b + i); } return { mv: Int32Array.from(mv), mi: Uint32Array.from(mi) }; }
if (process.argv[2]) { const { writeFileSync } = await import('node:fs'); writeFileSync(process.argv[2], cases.map((c) => `${c.name}\n${c.parts.map((p) => p.join(' ')).join(';')}`).join('\n')); }
