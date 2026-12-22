// node --test tests/panel.test.mjs : dense flat lattices (wire mesh) become flat panels when over budget; kerbs/walls keep real geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupMeshes, fitBudget, groupBuffers, geometryReady, packFit, applyFit } from '../web-ifc-assets/lod.js';
import { snapshotToParsed } from '../web-ifc-assets/snapshot.js';

// wire lattice: nx x ny cells, each bar a thin box (wire dia d), in the plane spanned by (ax, ay), thickness along n
function lattice(w, h, cells, d, rot) {
  const v = [], ix = [];
  const box = (x0, y0, x1, y1) => { // thin box in plane coords, depth d
    const b = v.length / 3;
    for (const z of [0, d]) for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) v.push(x, y, z);
    for (const f of [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0]]) ix.push(b + f[0], b + f[1], b + f[2]);
  };
  for (let i = 0; i <= cells; i++) { const x = (w * i) / cells; box(x, 0, x + d, h); }
  for (let j = 0; j <= cells; j++) { const y = (h * j) / cells; box(0, y, w, y + d); }
  const [c, s] = [Math.cos(rot), Math.sin(rot)];
  const out = [];
  for (let i = 0; i < v.length; i += 3) out.push(v[i] * c - v[i + 1] * s, v[i] * s + v[i + 1] * c, v[i + 2]);
  // offsets from min
  const mn = [Infinity, Infinity, Infinity];
  for (let i = 0; i < out.length; i += 3) for (let a = 0; a < 3; a++) mn[a] = Math.min(mn[a], out[i + a]);
  const mv = Int32Array.from(out, (x, i) => Math.round(x - mn[i % 3]));
  return { mv, mi: Int32Array.from(ix), tris: ix.length / 3 };
}
const boxMesh = (x, y, z) => ({ mv: Int32Array.from([0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z]), mi: Int32Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]) });
const el = (m, i, cat, extra = {}) => ({ id: i, uid: 'u' + i, guid: 'g' + i, cat, bbox: [i * 5000, 0, 0, i * 5000 + 2500, 3500, 3500], mv: m.mv, mi: m.mi, ...extra });

await geometryReady;

test('over budget: wire mesh becomes a flat panel, kerb wall and pipes keep geometry; under budget nothing changes', () => {
  const wire = lattice(2500, 3500, 80, 4, 0.4);
  assert.ok(wire.tris >= 1500);
  const mk = () => {
    const list = [];
    for (let i = 0; i < 30; i++) list.push({ e: el(wire, i, 'Railings'), rgb: [200, 200, 200] }); // same mesh -> one group of 30
    list.push({ e: el(boxMesh(100, 7000, 130), 40, 'Walls'), rgb: [180, 180, 180] });
    return list;
  };
  let r = groupMeshes(mk());
  assert.equal(r.groups.length, 2);
  const total = 30 * wire.tris + 12;
  let fit = fitBudget(r.groups, total + 10);
  assert.equal(fit.panels, 0, 'fits: untouched');
  assert.ok(r.groups.every((g) => !g.panel && !g.simplified));
  r = groupMeshes(mk());
  fit = fitBudget(r.groups, 1000);
  assert.equal(fit.panels, 1);
  const wg = r.groups.find((g) => g.n === 30), kg = r.groups.find((g) => g.n === 1);
  assert.ok(wg.panel && wg.simplified && wg.tris === 12);
  assert.ok(!kg.panel && !kg.simplified, 'kerb untouched');
  assert.ok(fit.after <= 1000 + 12);
  const b = groupBuffers(wg, false);
  assert.equal(b.indices.length, 36, 'one thin panel');
  const full = groupBuffers(wg, true);
  assert.equal(full.indices.length, wire.tris * 3, 'full detail still available for selected elements');
  const kb = groupBuffers(kg, false);
  assert.equal(kb.indices.length, 36);
});

test('snapshotToParsed: the kerb wall next to a dense fence keeps its mesh at a tiny budget (any rotation / project)', () => {
  for (const [rot, budget] of [[0, 2000], [0.7, 500], [1.2, 100]]) {
    const wire = lattice(2500, 3500, 80, 4, rot);
    const elements = [];
    for (let i = 0; i < 20; i++) elements.push(el(wire, i, 'Railings'));
    elements.push(el(boxMesh(100, 7000, 130), 99, 'Walls', { type: 'RC-KERB', family: 'Basic Wall' }));
    const raw = { format: 'mcsnap', formatVersion: 1, includesMesh: true, model: { title: 'T' }, links: [], elements };
    const p = snapshotToParsed(raw, null, null, { budget });
    const k = p.elements.find((x) => x.tag === '99');
    assert.ok(k.hasMesh && k.triCount === 12 && k.mesh.indices.length === 36 && k.mesh.positions.length === 24 * 3, 'kerb keeps its box mesh');
    const w = p.elements.find((x) => x.tag === '0');
    assert.ok(w.hasMesh && (w.lodGroup.panel || w.lodGroup.tris <= wire.tris));
    assert.ok(p.stats.lod.panelElements >= 0);
    if (budget <= 500) assert.equal(p.stats.lod.panelElements, 20);
  }
});

test('a kept simplification result gives the same shapes again, and is refused for another model', () => {
  const wire = lattice(2500, 3500, 80, 4, 0.4);
  const raw = { format: 'mcsnap', formatVersion: 1, includesMesh: true, model: { title: 'T' }, links: [], elements: Array.from({ length: 20 }, (_, i) => el(wire, i, 'Railings')) };
  const groups = () => groupMeshes(raw.elements.map((e) => ({ e, rgb: [1, 2, 3] }))).groups;
  const a = groups(), fa = fitBudget(a, 1000), kept = structuredClone(packFit(a, fa));
  const b = groups(), fb = applyFit(b, kept);
  assert.equal(fb.after, fa.after);
  assert.deepEqual(groupBuffers(b[0], false), groupBuffers(a[0], false));
  const other = groupMeshes([{ e: el(boxMesh(10, 20, 30), 1, 'Walls'), rgb: [1, 2, 3] }]).groups;
  assert.equal(applyFit(other, kept), null);
});
