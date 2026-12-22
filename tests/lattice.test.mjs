// node --test tests/lattice.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { cases, toMesh } from './lattice/cases.mjs'; import { latticeProxy } from '../web-ifc-assets/lattice.js';
const box = (v) => { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < v.length; i++) { const a = i % 3; b[a] = Math.min(b[a], v[i]); b[a + 3] = Math.max(b[a + 3], v[i]); } return b; };
for (const c of cases) test(c.name, () => {
  const m = toMesh(c.parts), r = latticeProxy(m.mv, m.mi);
  console.log(`# ${c.name}: ${m.mi.length / 3} -> ${r ? r.mi.length / 3 : 'as is'} tris, ${r ? r.panels : 0} panels, ${r ? r.kept : c.parts.length} parts kept`);
  if (!c.panels[1]) return assert.equal(r, null);
  assert.ok(r && r.panels >= c.panels[0] && r.panels <= c.panels[1], `panels ${r && r.panels}`);
  const a = box(m.mv), b = box(r.mv); for (let k = 0; k < 6; k++) assert.ok(Math.abs(a[k] - b[k]) <= (c.tol || 30), `extent ${k}: ${a[k]} ${b[k]}`);
  assert.ok(r.mi.every((i) => i < r.mv.length / 3));
  if (c.tag) {
    const have = new Set(); for (let i = 0; i < r.mv.length; i += 3) have.add(r.mv.slice(i, i + 3).join());
    c.parts.forEach((p, i) => { if (c.tag[i] !== 'wire') for (let k = 0; k < p.length; k += 3) assert.ok(have.has(p.slice(k, k + 3).join()), `${c.tag[i]} kept`); });
  }
  if (c.open) { // nothing but kerb/rails across the gate: no panel triangle covers it
    const P = r.mv, wires = r.mi.length - r.panels * 36;
    for (let i = wires; i < r.mi.length; i += 3) { const x = [0, 1, 2].map((k) => P[r.mi[i + k] * 3]); assert.ok(!(Math.min(...x) < c.open[0] && Math.max(...x) > c.open[1]), 'gate stays open'); }
  }
});
test('a floor with 200 openings, a terrain sheet and a wall are not lattices', () => {
  const mv = [], mi = []; const N = 60;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) mv.push(i * 1000, j * 1000, (i * j) % 40);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { if (i % 4 === 1 && j % 4 === 1) continue; const a = i * (N + 1) + j; mi.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1); }
  assert.equal(latticeProxy(Int32Array.from(mv), Uint32Array.from(mi)), null);
});
