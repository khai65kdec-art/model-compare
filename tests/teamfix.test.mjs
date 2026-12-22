// Team view: shapes for scans made without 3D, turned models, repeated models, mixed add-in versions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { borrowShapes, mergeSnapshots, dropRepeatedModels, sameModel, snapshotToParsed } from '../web-ifc-assets/snapshot.js';

const place = (o, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [o[0], o[1], o[2], c, s, -s, c]; };
const world = (p, [ox, oy, oz, xx, xy, yx, yy]) => [ox + p[0] * xx + p[1] * yx, oy + p[0] * xy + p[1] * yy, oz + p[2]];
const TRI = Int32Array.from([0, 1, 2, 0, 2, 3]);
const plate = (w, h) => Int32Array.from([0, 0, 0, w, 0, 0, w, h, 0, 0, h, 100]);
const el = (uid, bbox, x = {}) => ({ guid: uid, uid, id: 1, cat: 'Floors', family: 'F', type: 'T', level: 'L1', bbox, vol: 1, area: 2, p: {}, ...x });
const file = (name, elements, x = {}) => ({ format: 'mcsnap', formatVersion: 2, addinVersion: '2.12.0', includesMesh: false, links: [], model: { title: name + '.rvt', modelName: name, modelKey: 'name:' + name.toLowerCase() }, elements, ...x });

test('shapes come from the 3D scan only for unchanged elements', () => {
  const mv = plate(1000, 500), b = [0, 0, 0, 1000, 500, 100];
  const donor = file('A', [el('same', b, { mv, mi: TRI }), el('moved', b, { mv, mi: TRI }), el('grown', b, { mv, mi: TRI }), el('cut', b, { mv, mi: TRI }), el('container', b)], { includesMesh: true });
  const raw = file('A', [el('same', b), el('moved', [5000, 0, 0, 6000, 500, 100]), el('grown', [0, 0, 0, 1200, 500, 100]), el('cut', b, { area: 1.5 }), el('container', b), el('new', b)]);
  const r = borrowShapes(raw, donor);
  const by = Object.fromEntries(r.raw.elements.map((e) => [e.uid, e]));
  assert.equal(r.borrowed, 2); assert.equal(r.boxes, 3);
  assert.ok(by.same.mv === mv && by.moved.mv === mv, 'shared mesh array, not a copy');
  assert.deepEqual(by.moved.bbox, [5000, 0, 0, 6000, 500, 100]);
  for (const k of ['grown', 'cut', 'new']) assert.ok(!by[k].mv && by[k].nm, k + ' keeps its box');
  assert.ok(!by.container.mv && !by.container.nm, 'no shape in the 3D scan: not drawn');
  assert.ok(!raw.elements[0].mv && raw.includesMesh === false, 'the snapshot itself is not changed');
  assert.equal(borrowShapes(raw, { ...donor, model: { modelKey: 'name:b' } }).borrowed, 0, 'never from another model');
});

test('the same element id in two links is told apart', () => {
  const b = [0, 0, 0, 1000, 500, 100], m1 = plate(1000, 500), m2 = Int32Array.from([...m1].map((v, i) => (i === 11 ? 50 : v)));
  const donor = file('A', [el('u', b, { mv: m1, mi: TRI, link: 'L.rvt : 1 : x', lk: 'one' }), el('u', b, { mv: m2, mi: TRI, link: 'L.rvt : 2 : x', lk: 'two' })], { includesMesh: true });
  const r = borrowShapes(file('A', [el('u', b, { link: 'L.rvt : 2 : x', lk: 'two' })]), donor);
  assert.ok(r.raw.elements[0].mv === m2);
});

test('a model with another project north is turned into place, meshes and boxes, for many angles', () => {
  let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let n = 0; n < 60; n++) {
    const A = place([rnd() * 5e7, rnd() * 5e7, rnd() * 1e4], rnd() * 360 - 180), B = place([A[0] + rnd() * 1e5, A[1] + rnd() * 1e5, 300], rnd() * 360 - 180);
    const mesh = n % 2 === 0, mv = plate(8000, 3000), bb = [1000, 2000, 0, 9000, 5000, 100];
    const ref = file('A', [el('r', [0, 0, 0, 1000, 1000, 100])], { shared: A });
    const raw = file('B', [el('x', bb, mesh ? { mv, mi: TRI } : {}), el('y', bb.map((v, i) => v + (i % 3 ? 0 : 20000)), mesh ? { mv, mi: TRI } : {})], { shared: B, includesMesh: mesh });
    const m = mergeSnapshots([{ raw: ref }, { raw }]).raw.elements;
    assert.ok(m[1].mv === m[2].mv, 'still one shared mesh');
    for (let i = 0; i < m[1].mv.length; i += 3) {
      const src = mesh ? [mv[i], mv[i + 1], mv[i + 2]] : [[0, 0], [8000, 0], [8000, 3000], [0, 3000]][(i / 3) % 4].concat(i < 12 ? 0 : 100);
      const want = world([bb[0] + src[0], bb[1] + src[1], bb[2] + src[2]], B);
      const got = world([0, 1, 2].map((a) => m[1].bbox[a] + m[1].mv[i + a]), A);
      for (let a = 0; a < 3; a++) assert.ok(Math.abs(want[a] - got[a]) < 3, `angle case ${n}: ${want} vs ${got}`);
    }
    const hi = [0, 1, 2].map((a) => Math.max(...[...m[1].mv].filter((_, i) => i % 3 === a)));
    for (let a = 0; a < 3; a++) assert.ok(Math.abs(m[1].bbox[a + 3] - m[1].bbox[a] - hi[a]) <= 1, 'box fits the shape');
    assert.ok(snapshotToParsed(mergeSnapshots([{ raw: ref }, { raw }]).raw, null, null, {}).elements.every((e) => e.positions || e.mesh));
  }
});

test('scans of one Revit file need no placement; one scan that knows it is enough', () => {
  const a = file('A', [el('a', [0, 0, 0, 1, 1, 1])], { shared: place([0, 0, 0], 0) });
  const old = file('A', [el('b', [7, 7, 7, 8, 8, 8], { link: 'T.ifc : 1 : x' })]);
  const other = file('B', [el('c', [0, 0, 0, 100, 100, 100])], { shared: place([500, 0, 0], 0) });
  assert.ok(sameModel(a, old) && !sameModel(a, other));
  const r = mergeSnapshots([{ raw: a }, { raw: old, onlyLink: 'T.ifc : 1 : x' }]);
  assert.ok(r.notes[1].aligned); assert.deepEqual(r.raw.elements[1].bbox, [7, 7, 7, 8, 8, 8]);
  const q = mergeSnapshots([{ raw: old }, { raw: { ...a } }, { raw: other }]);
  assert.ok(q.notes[2].aligned, 'the first file has no placement, but another scan of it does');
  assert.equal(q.raw.elements[2].bbox[0], 500);
});

test('a model that is both a link and a snapshot of its own is shown once', () => {
  const S = place([0, 0, 0], 0), box = [0, 0, 0, 1, 1, 1];
  const arc = file('ARC', [el('a', box), el('c', box, { link: 'CST.rvt : 4 : x' }), el('p', box, { link: 'PILE.rvt : 5 : x' }), el('p', box, { link: 'PILE.rvt : 6 : x' })], { shared: S });
  const cst = file('CST', [el('c', box), el('p', box, { link: 'PILE.rvt : 9 : x' })], { shared: S });
  const r = dropRepeatedModels([{ raw: arc }, { raw: cst }]);
  assert.deepEqual(r.dropped, ['CST', 'PILE']);
  const m = mergeSnapshots(r.parts).raw.elements;
  assert.deepEqual(m.map((e) => e.uid + '@' + e.tm), ['a@ARC', 'p@ARC', 'p@ARC', 'c@CST'], 'CST from its own file, both pile copies from the first model');
  const lost = dropRepeatedModels([{ raw: arc }, { raw: { ...cst, shared: undefined } }]);
  assert.deepEqual(mergeSnapshots(lost.parts).raw.elements.map((e) => e.uid), ['a', 'c', 'p', 'p'], 'an own snapshot that cannot be lined up gives way to the link copy');
});

test('the repair for old add-ins runs per file, not by the version of the first file', () => {
  const mv = Int32Array.from([0, 0, 0, 100000, 0, 0, 100000, 50000, 0, 0, 0, 50]), mi = Int32Array.from([0, 1, 3, 0, 1, 2]);
  const bad = file('OLD', [el('w', [0, 0, 0, 100000, 50000, 50], { mv, mi, area: 3 })], { includesMesh: true, addinVersion: '2.10.0', shared: place([0, 0, 0], 0) });
  const r = mergeSnapshots([{ raw: file('A', [el('a', [0, 0, 0, 1, 1, 1])], { shared: place([0, 0, 0], 0) }) }, { raw: bad }]).raw;
  assert.equal(r.elements[1].mi.length, 3, 'the giant triangle is gone');
  assert.equal(r.addinVersion, '2.12.0');
  assert.ok(r.model.modelKey.startsWith('team:'), 'own visibility memory');
});

test('of two copies the newer scan stays; the model open in Revit keeps its own; another file with the same name stays', () => {
  const S = place([0, 0, 0], 0), b1 = [0, 0, 0, 1, 1, 1], b2 = [0, 0, 0, 9, 9, 9];
  const at = (h) => `2026-12-22T${h}:00:00+08:00`;
  const arc = (h) => file('ARC', [el('a', b1), el('c', b2, { link: 'CST.rvt : 4 : x' })], { shared: S, takenAt: at(h) });
  const cst = (h) => file('CST', [el('c', b1), el('d', b1, { link: 'MEP.rvt : 1 : x' })], { shared: S, takenAt: at(h), model: { modelName: 'CST', modelKey: 'k:cst' } });
  const show = (parts) => mergeSnapshots(dropRepeatedModels(parts).parts).raw.elements.map((e) => e.uid + e.bbox[3]).sort().join(' ');
  assert.equal(show([{ raw: arc('15') }, { raw: cst('09') }]), 'a1 c9 d1', 'link copy is newer; the other links of CST stay');
  assert.equal(show([{ raw: arc('09') }, { raw: cst('15') }]), 'a1 c1 d1', 'own scan is newer');
  assert.equal(show([{ raw: arc('09') }, { raw: cst('09') }]), 'a1 c1 d1', 'tie: own scan');
  assert.equal(show([{ raw: { ...arc('08'), takenAt: '2026-12-22T08:30:00Z' } }, { raw: cst('09') }]), 'a1 c9 d1', 'time zones are compared as times');
  assert.equal(show([{ raw: cst('09'), foreign: false }, { raw: arc('15') }]), 'a1 c1 d1', 'open in Revit: own elements stay');
  assert.equal(show([{ raw: cst('09') }, { raw: arc('15') }]), 'a1 c9 d1', 'the reference file may lose its own elements');
  const other = file('CST', [el('zz', b1)], { shared: S, takenAt: at('09'), model: { modelName: 'CST', modelKey: 'k:other' } });
  assert.equal(show([{ raw: arc('15') }, { raw: other }]), 'a1 c9 zz1', 'same name, other content');
});
