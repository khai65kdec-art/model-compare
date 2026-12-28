// Regression tests of the 2.14.3 and 2.14.4 fixes that need no browser.   node tests/team-round.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareModels, sameValue, boxChange, suggestNoise, pickAnchors, anchorsOfModels } from '../web-ifc-assets/compare.js';
import { runTest } from '../web-ifc-assets/clash-engine.js';
import { storeyLevels } from '../web-ifc-assets/storey-levels.js';
import { placementIn, placeElements } from '../web-ifc-assets/snapshot.js';
import { disciplineOf } from '../web-ifc-assets/vistree.js';
import { measure } from '../web-ifc-assets/filters.js';
import { pairFiles } from '../web-ifc-assets/compare-scope.js';
import { gridLabelAt } from '../web-ifc-assets/grid-label.js';
import { pdfText } from '../web-ifc-assets/pdf-font.js';

// ---------------------------------------------------------------- Compare: values
test('codes that look like numbers are compared as text', () => {
  for (const [a, b] of [['2345678', '2345679'], ['001', '1'], ['1.10', '1.1'], ['1e3', '1000'], ['12345678901234567890', '12345678901234567891'], ['', '0']]) assert.equal(sameValue(a, b), false, `${a} / ${b}`);
});
test('rounding of a measured number is no change', () => {
  for (const [a, b] of [['3069.9999999980523', '3070'], ['0.30000000000000004', '0.3'], [' A ', 'A'], ['-12.5', '-12.500000001']]) assert.equal(sameValue(a, b), true, `${a} / ${b}`);
  assert.equal(sameValue('3070.1', '3070'), false);
});

// ---------------------------------------------------------------- Compare: elements
const el = (guid, o = {}) => ({ guid, tag: guid, name: 'Fam: T', ifcType: 'WALLS', storey: 'L1', props: {}, bboxMm: [0, 0, 0, 5000, 200, 3000], area: 1, volume: 1, _src: {}, ...o });
const run = (a, b, o) => compareModels(a, b, { toleranceMm: 5, ...o });
const states = (r) => r.items.map((i) => `${i.guid}:${i.status}`).sort().join(' ');

test('what happened to a box: moved, longer, turned, both', () => {
  const B = [0, 0, 0, 5000, 200, 3000], c = (q) => boxChange(B, q, 5).change;
  assert.equal(c([1000, 0, 0, 6000, 200, 3000]), 'moved');
  assert.equal(c([0, 0, 0, 6000, 200, 3000]), 'size', 'one end stays');
  assert.equal(c([-500, 0, 0, 5500, 200, 3000]), 'size', 'grew evenly');
  assert.equal(c([0, 0, 0, 5000, 200, 3500]), 'size', 'higher');
  assert.equal(c([2400, -2400, 0, 2600, 2600, 3000]), 'turned');
  assert.equal(c([1000, 700, 0, 7000, 900, 3000]), 'both');
  assert.equal(boxChange(B, [0, 0, 0, 6000, 200, 3000], 5).sizeMm, 1000);
});

test('one of several placements of a link removed: only its elements are deleted', () => {
  const link = (p, first) => ['a', 'b'].map((g, k) => el(first ? g : `${g}|${p}`, { lk: p, bboxMm: [p === 'P1' ? 0 : 50000, k * 1000, 0, (p === 'P1' ? 0 : 50000) + 500, k * 1000 + 200, 3000] }));
  const r = run([...link('P1', true), ...link('P2', false)], link('P2', true));
  assert.deepEqual([r.items.filter((i) => i.status === 'deleted').length, r.items.filter((i) => i.status === 'unchanged').length, r.items.length], [2, 2, 4]);
  const same = r.items.find((i) => i.status === 'unchanged');
  assert.ok(same.guidA.endsWith('|P2'), 'the item knows the GUID it had before');
});
test('a placement added before the others, or listed in another order: nothing else changes', () => {
  const at = (p, g) => el(g, { lk: p, bboxMm: [p * 10000, 0, 0, p * 10000 + 500, 200, 3000] });
  assert.equal(run([at(2, 'a')], [at(1, 'a'), at(2, 'a|x')]).items.map((i) => i.status).sort().join(), 'added,unchanged');
  assert.equal(run([at(1, 'a'), at(2, 'a|x')], [at(2, 'a'), at(1, 'a|y')]).items.map((i) => i.status).join(), 'unchanged,unchanged');
});
test('a link that was removed and attached again has a new id: its elements still find each other', () => {
  assert.equal(states(run([el('a', { lk: 'old' }), el('b', { lk: 'old' })], [el('a', { lk: 'new' }), el('b', { lk: 'new' })])), 'a:unchanged b:unchanged');
});

test('scans with 3D on one side only are counted, not passed over in silence', () => {
  assert.equal(run([el('a', { hasMesh: true })], [el('a', { hasMesh: false })]).shapesMissing, 1);
  assert.equal(run([el('a')], [el('a')]).shapesMissing, 0);
});

test('values that only the newer add-in writes are no change; a real flip is', () => {
  const p = (v) => (v ? { 'Hand Flipped': v } : {});
  assert.equal(run([el('a', { props: p() })], [el('a', { props: p('Yes') })]).items[0].status, 'unchanged');
  const r = run([el('a', { props: p('No') })], [el('a', { props: p('Yes') })]).items[0];
  assert.equal(r.status, 'mod_param'); assert.deepEqual(r.changedKeys, ['Hand Flipped']);
});

test('IFC element on another storey is a change; a snapshot tells it by its level parameter', () => {
  const ifc = (s) => el('a', { _src: undefined, storey: s });
  assert.deepEqual(run([ifc('L1')], [ifc('L2')]).items[0].changedKeys, ['Storey']);
  assert.equal(run([el('a')], [el('a', { storey: 'L2' })]).items[0].status, 'unchanged');
});
test('a renamed room gives one Name line', () => {
  const room = (n) => el('a', { ifcType: 'ROOMS', name: n + ' 101', props: { Name: n } });
  assert.deepEqual(run([room('Meeting')], [room('Living')]).items[0].changedKeys, ['Name']);
  assert.deepEqual(run([el('a')], [el('a', { name: 'Fam: Other' })]).items[0].changedKeys, ['Name']);
});
test('suggested noise reads Name and Storey where they are kept', () => {
  const m = (s) => Array.from({ length: 30 }, (_, i) => el('e' + i, { _src: undefined, storey: s, name: 'n' + i }));
  const a = m('L1'), b = m('Level 1'); assert.doesNotThrow(() => suggestNoise(run(a, b), a, b));
});

// ---------------------------------------------------------------- Clash
const F = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
const box = (n, [x0, y0, z0, x1, y1, z1]) => solid(n, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], F);
function solid(n, pts, idx) { return { name: n, disc: n, pos: new Float32Array(pts.flat()), idx: new Uint32Array(idx), els: [{ ifcType: 'WALLS', idxStart: 0, idxCount: idx.length, id: n }] }; }
const T = (o) => ({ id: 't', name: 't', a: 'A', b: 'B', type: 'hard', tolMm: 10, clearMm: 100, ignore: [], ...o });
const clash = (a, b, o) => runTest([a, b], T(o)).clashes;

test('clearance: near, touching and slightly overlapping pairs are all reported', () => {
  const wall = box('A', [0, 0, 0, 5, .2, 3]), at = (gap) => box('B', [1, .2 + gap, 1, 2, .4 + gap, 2]);
  const one = (gap, o) => { const r = clash(wall, at(gap), { type: 'clearance', ...o }); return r.length ? `${r[0].kind} ${r[0].distMm}` : 'none'; };
  assert.equal(one(.05), 'Clearance 50'); assert.equal(one(.2), 'none');
  assert.match(one(0), /^Clearance 0$/); assert.match(one(-.005), /^Clearance -[4-6]$/); assert.match(one(-.05), /^Hard -50$/);
  assert.equal(clash(wall, at(-.005), {}).length, 0, 'a hard test still leaves it out');
});

/** Square tube bent by 90 degrees about the Y axis: radius r of its middle, half width h. */
function bend(n, r, h, steps = 24) {
  const pts = [], idx = [];
  for (let i = 0; i <= steps; i++) { const a = (Math.PI / 2) * i / steps, c = Math.cos(a), s = Math.sin(a); for (const [u, v] of [[-h, -h], [h, -h], [h, h], [-h, h]]) pts.push([(r + u) * c, v, (r + u) * s]); }
  for (let i = 0; i < steps; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; idx.push(a, b, b + 4, a, b + 4, a + 4); }
  const e = steps * 4; idx.push(0, 2, 1, 0, 3, 2, e, e + 1, e + 2, e, e + 2, e + 3);
  return solid(n, pts, idx);
}
test('a bend that only grazes a column is no deep clash; one that goes through it is', () => {
  const outer = 1.2, d = outer * Math.SQRT1_2; // the outermost point of the bend at 45 degrees
  const col = (into) => box('B', [d - into, -1.013, d - into, d - into + .4, 1.017, d - into + .4]);
  const graze = clash(bend('A', 1, .2), col(.007), { tolMm: 0 });
  assert.equal(graze.length, 1); assert.ok(-graze[0].distMm <= 20, 'grazes: ' + graze[0].distMm);
  const deep = clash(bend('A', 1, .2), col(.25), { tolMm: 0 });
  assert.equal(deep.length, 1); assert.ok(-deep[0].distMm >= 200, 'through: ' + deep[0].distMm);
});

// ---------------------------------------------------------------- level cut
const E = (storey, cat, y0, y1, area = 1) => ({ storey, cat, y0, y1, area });
test('level cut sits under the slab of the next storey', () => {
  const l = storeyLevels([E('L1', 'FLOORS', -.2, 0, 300), E('L1', 'WALLS', 0, 3.3), E('L2', 'FLOORS', 3.3, 3.5, 300), E('L2', 'WALLS', 3.5, 6.8)]);
  assert.equal(l.get('L1').base, 0); assert.equal(l.get('L1').top, 3.5); assert.ok(l.get('L1').cut < 3.3 && l.get('L1').cut > 3.2); assert.ok(l.get('L2').cut > 6.8);
});
test('piles, pits, ramps and terrain do not pull a level down', () => {
  const l = storeyLevels([...Array.from({ length: 40 }, () => E('L1', 'STRUCTURAL FOUNDATIONS', -18, -1)), ...Array.from({ length: 40 }, () => E('L1', 'STRUCTURAL COLUMNS', -20, -1)), E('L1', 'TOPOGRAPHY', -9, 2, 9000),
    E('L1', 'FLOORS', -.2, 0, 300), E('L1', 'FLOORS', -2.2, -2, 6), E('L1', 'FLOORS', -3, 0, 90), E('L2', 'FLOORS', 3.8, 4, 300)]);
  assert.equal(l.get('L1').base, 0); assert.ok(l.get('L1').cut > 3.7 && l.get('L1').cut < 3.8);
});
test('no slabs (MEP): the lowest parts tell the level; elements without a storey are left out', () => {
  const l = storeyLevels([...Array.from({ length: 20 }, (_, i) => E('L1', 'PIPES', 2.8 + i * .01, 3)), E('L1', 'PIPES', -4, 3), ...Array.from({ length: 20 }, () => E('L2', 'DUCTS', 6.8, 7)), E('(No storey)', 'WALLS', 0, 99), E('', 'WALLS', 0, 99), E('L1', 'WALLS', NaN, 1)]);
  assert.deepEqual([...l.keys()], ['L1', 'L2']); assert.ok(l.get('L1').base > 2.7 && l.get('L1').cut < 6.8);
});

// ---------------------------------------------------------------- shared coordinates of the open model in Clash
test('the open model is put where its shared coordinates say, turned and moved', () => {
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6), ref = { model: { modelGuid: 'R' }, shared: [0, 0, 0, 1, 0, 0, 1] }, raw = { model: { modelGuid: 'M' }, shared: [10000, 20000, 500, c, s, -s, c] };
  const e = () => ({ positions: Float32Array.from([1, 2, -3]), normals: Int8Array.from([127, 0, 0]), bboxMm: [1000, 3000, 2000, 1000, 3000, 2000] }), a = e(), from = [100, 0, -50], to = [7, 1, -9];
  a.positions = Float32Array.from([1 - from[0], 2 - from[1], -3 - from[2]]);
  placeElements([a], placementIn(raw, ref), from, to);
  const x = 10 + c * 1 - s * 3, y = 20 + s * 1 + c * 3, got = [a.positions[0] + to[0], -(a.positions[2] + to[2]), a.positions[1] + to[1]];
  [x, y, 2.5].forEach((v, k) => assert.ok(Math.abs(got[k] - v) < 1e-4, `${got} / ${[x, y, 2.5]}`));
  assert.ok(Math.abs(a.normals[0] - 127 * c) <= 1 && Math.abs(a.normals[2] + 127 * s) <= 1); assert.ok(Math.abs(a.bboxMm[0] - x * 1000) < 1);
});
test('one Revit file is never moved against itself; without shared coordinates the place is unknown', () => {
  const m = { modelGuid: 'M' };
  assert.deepEqual(placementIn({ model: m, shared: [1, 2, 3, 1, 0, 0, 1] }, { model: m }).shift, [0, 0, 0]);
  assert.equal(placementIn({ model: m }, { model: { modelGuid: 'N' }, shared: [0, 0, 0, 1, 0, 0, 1] }), null);
});

// ---------------------------------------------------------------- anchors sent to Revit
const many = (p, n, w = 1000, at = 0) => Array.from({ length: n }, (_, i) => ({ guid: p + i, uid: 'u' + p + i, tag: String(i), bboxMm: [at + (i % 20) * 2000, Math.floor(i / 20) * 2000, 0, at + (i % 20) * 2000 + w, Math.floor(i / 20) * 2000 + 200, 300] }));
const share = (l) => l.reduce((o, a) => { const k = a.globalId[0]; o[k] = (o[k] || 0) + 1; return o; }, {});
test('every model gets anchors of its own, however small and in whatever order', () => {
  const C = many('C', 504), M = many('M', 9);
  for (const l of [[C, M], [M, C]]) assert.deepEqual(share(anchorsOfModels(l)), { C: 20, M: 9 });
  assert.deepEqual(share(anchorsOfModels([C])), { C: 40 });
  const six = [...'ABCDEF'].map((p) => many(p, 300)); assert.deepEqual(Object.values(share(anchorsOfModels(six))), Array(6).fill(10));
});
test('a model of long pipes has anchors too; the elements sent to Revit are always among them, elements of another file never', () => {
  const L = many('L', 30, 9000); assert.equal(pickAnchors(L.map((e) => ({ ...e, status: 'unchanged' })), 40).length, 10);
  const own = many('X', 2, 25000), l = anchorsOfModels([many('C', 504), L], [own[0], { ...own[1], tf: true }, { guid: 'NO_GUID_1', bboxMm: own[0].bboxMm }]);
  assert.deepEqual([share(l).X, share(l).L, l[0].globalId, l.some((a) => a.globalId.startsWith('NO_'))], [1, 10, 'X0', false]);
});
test('the anchor of a turned L-shape is the turned middle of its box, also when it is moved or turned again', () => {
  const T = (d, t) => { const a = d * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return { al: { shift: t, rotDeg: d, cs: [c, s] }, f: ([x, y, z]) => [c * x - s * y + t[0], s * x + c * y + t[1], z + t[2]] }; };
  const L = Int16Array.from([0, 0, 0, 4000, 0, 0, 0, 3000, 0, 0, 0, 500]), e = { guid: 'L', positions: new Float32Array(12), normals: new Int8Array(12), exact: { mv: L, mi: [0, 1, 2, 0, 1, 3], off: [0, 0, 0] }, bboxMm: [0, 0, 0, 4000, 3000, 500] };
  let mid = [2000, 1500, 250];
  for (const t of [T(30, [7000, -3000, 500]), T(0, [100, 200, 300]), T(-50, [0, 900, 0])]) {
    placeElements([e], t.al, [0, 0, 0], [0, 0, 0]); mid = t.f(mid);
    const c = anchorsOfModels([[e]])[0].centerMm; assert.ok(Math.hypot(c.x - mid[0], c.y - mid[1], c.z - mid[2]) < 1, `${JSON.stringify(c)} / ${mid}`);
  }
});

// ---------------------------------------------------------------- lists, filters, file names, grids, PDF text
test('MEP fabrication parts and placeholders belong to a discipline', () => {
  const known = disciplineOf('DUCTS'); assert.equal(disciplineOf('MEP FABRICATION DUCTWORK'), known); assert.equal(disciplineOf('DUCT PLACEHOLDERS'), known);
  assert.equal(disciplineOf('PIPE PLACEHOLDERS'), disciplineOf('PIPES')); assert.equal(disciplineOf('MEP FABRICATION PIPEWORK'), disciplineOf('PIPES'));
});
test('a filter value is a measure only when the whole text is one', () => {
  assert.deepEqual(measure('200 mm'), { n: 200, unit: 'mm' }); assert.deepEqual(measure('12,5 m²'), { n: 12.5, unit: 'm²' }); assert.equal(measure('200').unit, '');
  for (const t of ['200 mm Brick', '200x300', 'Brick 200', '']) assert.equal(measure(t), null, t);
});
test('IFC files are paired by name: revision and date may differ, a number of the model may not', () => {
  const p = (a, b) => pairFiles(a, b).map((x) => `${x.a}-${x.b}`).sort().join(' ');
  assert.equal(p(['Tower_1.ifc'], ['Tower_2.ifc']), '-1-0 0--1');
  assert.equal(p(['Tower_1_rev1.ifc', 'Tower_2_rev1.ifc'], ['Tower_2_rev2.ifc', 'Tower_1_rev2.ifc']), '0-1 1-0');
  assert.equal(p(['ARC_2026-12-01.ifc'], ['ARC_2026-12-20 (1).ifc']), '0-0');
});
test('grid name: a curved axis counts only as far as it goes', () => {
  const line = (tag, x0, y0, x1, y1, part) => ({ tag, x0, y0, x1, y1, ...(part ? { part } : null) });
  assert.equal(gridLabelAt([line('1', 0, 0, 0, 9000), line('2', 8000, 0, 8000, 9000), line('A', 0, 0, 9000, 0), line('B', 0, 6000, 9000, 6000)], 7500, 5800), 'B-2');
  assert.equal(gridLabelAt([line('1', 0, 0, 0, 9000), line('A', 0, 0, 9000, 0), line('C', 50000, 100, 60000, 100, 1)], 200, 100), 'A-1');
  assert.equal(gridLabelAt([], 1, 1), '');
});
test('PDF text: letters with accents as one character, signs the font lacks spelled out', () => assert.deepEqual(pdfText(['Tầng trệt'.normalize('NFD'), 'a → b ≥ 2']), ['Tầng trệt'.normalize('NFC'), 'a -> b >= 2']));
