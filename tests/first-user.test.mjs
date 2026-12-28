// The points found by a first-time user of 2.14.5 that can be tested without a browser.   node --test tests/first-user.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { runTest } from '../web-ifc-assets/clash-engine.js';
import { finder, fold } from '../web-ifc-assets/text-find.js';
import { chipClick } from '../web-ifc-assets/chips.js';
import { reviewKey, reviewKeyOld } from '../web-ifc-assets/reviewed.js';
import { mergeForCompare, snapshotToParsed, geometryReady } from '../web-ifc-assets/snapshot.js';

await geometryReady;

// ---- shapes in metres: { p: points, t: triangles } ----
const turn = (s, deg, [ox, oy] = [0, 0]) => { const c = Math.cos(deg * Math.PI / 180), n = Math.sin(deg * Math.PI / 180); return { t: s.t, p: s.p.map(([x, y, z]) => [ox + (x - ox) * c - (y - oy) * n, oy + (x - ox) * n + (y - oy) * c, z]) }; };
const box = (x, y, z, X, Y, Z) => ({ p: [[x, y, z], [X, y, z], [X, Y, z], [x, Y, z], [x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], t: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] });
/** A round pipe along X, closed at its ends. */
const pipe = (x, X, y, z, r, n = 24) => {
  const p = [[x, y, z], [X, y, z]], t = [];
  for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI; for (const e of [x, X]) p.push([e, y + r * Math.cos(a), z + r * Math.sin(a)]); const i = 2 + k * 2, j = 2 + ((k + 1) % n) * 2; t.push(i, i + 1, j + 1, i, j + 1, j, 0, i, j, 1, j + 1, i + 1); }
  return { p, t };
};
const join = (...l) => { const r = { p: [], t: [] }; for (const s of l) { const o = r.p.length; r.p.push(...s.p); r.t.push(...s.t.map((i) => i + o)); } return r; };
const model = (disc, ifcType, s) => ({ name: disc, disc, pos: Float32Array.from(s.p.flat()), idx: Uint32Array.from(s.t), els: [{ ifcType, idxStart: 0, idxCount: s.t.length }] });
const clash = (a, b) => runTest([model('MEP', 'IFCPIPESEGMENT', a), model('CST', 'IFCWALL', b)], { id: 't', name: 't', a: 'MEP', b: 'CST', type: 'hard', tolMm: 1, clearMm: 0, ignore: [] }).clashes;
const near = (c, want, mm = 30) => { assert.equal(c.length, 1); const d = Math.hypot(...want.map((v, k) => v - c[0].point[k])) * 1000; assert.ok(d <= mm, `${c[0].point.map((v) => v.toFixed(3))}, wanted ${want}: ${Math.round(d)} mm away`); };

test('clash point: a long pipe that ends in a wall is marked at the wall, not at half its length', () => {
  near(clash(pipe(-40, 0.1, 1, 3, 0.1), box(0, -5, 0, 0.2, 5, 4)), [0.05, 1, 3], 60);
});
test('clash point: a pipe through a wall is marked in the middle of the hole', () => {
  near(clash(pipe(-30, 2, 1, 3, 0.1), box(0, -5, 0, 0.2, 5, 4)), [0.1, 1, 3]);
  near(clash(box(-30, 0.8, 2.8, 2, 1.2, 3.2), box(0, -5, 0, 0.2, 5, 4)), [0.1, 1, 3]);
});
test('clash point: the same in a turned building far from the origin', () => {
  for (const deg of [17, 45, 133]) {
    const at = [300, 200], put = (s) => turn({ t: s.t, p: s.p.map(([x, y, z]) => [x + 300, y + 200, z]) }, deg, at), want = turn({ t: [], p: [[300.1, 201, 3]] }, deg, at).p[0];
    near(clash(put(pipe(-30, 2, 1, 3, 0.1)), put(box(0, -5, 0, 0.2, 5, 4))), want);
  }
});
test('clash point: always on both elements, also when they meet in two places', () => {
  const u = join(box(0, 0, 0, 0.2, 5, 3), box(4, 0, 0, 4.2, 5, 3), box(0, 4.8, 0, 4.2, 5, 3)); // a U of walls; the pipe goes through both legs
  const c = clash(pipe(-3, 7, 2, 1.5, 0.05), u); assert.equal(c.length, 1);
  const [x, y, z] = c[0].point;
  assert.ok((x > -0.01 && x < 0.21) || (x > 3.99 && x < 4.21), `x ${x} is between the walls`);
  assert.ok(Math.hypot(y - 2, z - 1.5) < 0.06);
});

test('search: without accents finds both, with accents only what was typed', () => {
  const plain = finder('cua'), exact = finder('cửa');
  assert.ok(plain('Cửa đi 1 cánh') && plain('CUA') && exact('Cửa đi 1 cánh') && !exact('Cua'));
  assert.ok(finder('dam')('Dầm bê tông') && finder('DAM')('Đầm'));
  assert.ok(finder('cửa'.normalize('NFD'))('Cửa') && finder('cửa')('Cửa'.normalize('NFD')));
  assert.ok(finder('  ')('anything') && finder('x')(null) === false);
  assert.equal(fold('Tầng Đỉnh Ø20'), 'tang dinh ø20');
});
test('counters: a click shows only that kind, a second click all of them, Ctrl+Click one more or less', () => {
  const usual = ['a', 'b', 'c'], l = (s) => [...s].sort().join('');
  assert.equal(l(chipClick(new Set(usual), 'b', {}, usual)), 'b');
  assert.equal(l(chipClick(new Set(['b']), 'b', {}, usual)), 'abc');
  assert.equal(l(chipClick(new Set(['b']), 'c', {}, usual)), 'c');
  assert.equal(l(chipClick(new Set(usual), 'b', { ctrlKey: true }, usual)), 'ac');
  assert.equal(l(chipClick(new Set(['b']), 'c', { metaKey: true }, usual)), 'bc');
});

const wall = (id, x) => ({ uid: 'U' + id, guid: 'G' + id, id, cat: 'Walls', name: 'W', type: 'T', level: 'L1', bbox: [x, 0, 0, x + 1000, 200, 3000], params: {} });
const snap = (title, els) => ({ format: 1, model: { title, modelName: title }, takenAt: '2026-01-01T10:00:00', addinVersion: '2.14.6', links: [], elements: els });
const ticks = (units) => { const { A, B } = mergeForCompare(units), a = snapshotToParsed(A, null).elements, b = snapshotToParsed(B, null).elements; return new Map(b.map((e) => [e.guid, reviewKey(a.find((x) => x.guid === e.guid), e)])); };
test('ticks: a change ticked in one model is ticked in the whole project too', () => {
  const arc = { label: 'ARC', a: snap('ARC', [wall(1, 0), wall(2, 0)]), b: snap('ARC', [wall(1, 500), wall(2, 0)]) }, cst = { label: 'CST', a: snap('CST', [wall(7, 0)]), b: snap('CST', [wall(7, 90)]) };
  const alone = ticks([arc]), all = ticks([arc, cst]);
  assert.equal(all.size, 3); assert.equal(all.get('G1'), alone.get('G1'));
  assert.notEqual(all.get('G1'), all.get('G2'));
  const later = ticks([{ ...arc, b: snap('ARC', [wall(1, 600), wall(2, 0)]) }]); assert.notEqual(later.get('G1'), alone.get('G1')); // moved again: a new change
});
test('ticks: those of older versions still count', () => {
  const e = (x) => ({ guid: 'g', name: 'n', ifcType: 'WALLS', bboxMm: [x, 0, 0, 1, 1, 1], area: 1, volume: 2, props: { b: 1, a: 2 } });
  assert.equal(reviewKeyOld(e(0), e(5), 0), 'hwy45ntw8f'); // made by 2.14.5
});
