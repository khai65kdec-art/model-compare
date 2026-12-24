// Regression tests of the 2.14.1 fixes that need no browser.   node tests/fixes.test.mjs
import assert from 'node:assert';
import { runTest } from '../web-ifc-assets/clash-engine.js';
import { goneClashes } from '../web-ifc-assets/clash-models.js';
import { mergeForCompare, snapshotToParsed, fmtTaken, readSnapshotFile } from '../web-ifc-assets/snapshot.js';
import { compareModels } from '../web-ifc-assets/compare.js';
import { cleanRecord, readView } from '../web-ifc-assets/comments.js';
let n = 0; const test = (name, f) => { try { f(); n++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + ': ' + e.message); process.exitCode = 1; } };

// ---- clash depth of a building that is not parallel to the axes
const F = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
const model = (n, [x0, y0, z0, x1, y1, z1], deg) => {
  const p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  return { name: n, disc: n, pos: new Float32Array(p.flatMap(([x, y, z]) => [c * x - s * z, y, s * x + c * z])), idx: new Uint32Array(F), els: [{ ifcType: 'WALLS', idxStart: 0, idxCount: 36, id: n }] };
};
const T = { id: 't', name: 't', a: 'ARC', b: 'CST', type: 'hard', tolMm: 50, clearMm: 50, ignore: [] };
const clash = (over, deg, len = 6) => runTest([model('ARC', [0, 0, 0, 8, 3, .3], deg), model('CST', [1, 0, .3 - over, 1 + len, 3, .6 - over], deg)], T).clashes;
for (const deg of [0, 1, 5, 30, 45, 90, 137]) {
  test(`turned ${deg} deg: touching and 5 mm overlap are no clash at 50 mm`, () => { for (const o of [-.001, 0, .005]) assert.equal(clash(o, deg).length, 0); });
  test(`turned ${deg} deg: 200 mm overlap is a clash of 200 mm`, () => { const r = clash(.2, deg); assert.equal(r.length, 1); assert.ok(Math.abs(r[0].distMm + 200) < 2, r[0].distMm); });
}

// ---- which earlier clashes are really solved
const tests = [{ id: 't', a: 'ARC', b: 'MEP', type: 'hard', tolMm: 10, clearMm: 50, ignore: [] }];
const rec = (a, b, distMm = -100, over = {}) => ({ info: { test: 't', kind: 'Hard', distMm, a: { guid: a, ifcType: 'WALLS', model: 'ARC.ifc' }, b: { guid: b, ifcType: 'PIPES', model: 'MEP.ifc' }, ...over } });
const db = { k1: rec('A1', 'M1'), k2: rec('A2', 'M2') }, all = new Set(['A1', 'A2', 'M1', 'M2']), names = ['ARC.ifc', 'MEP.ifc'];
test('not found again with both models loaded: solved', () => assert.deepEqual(goneClashes(db, new Set(['k1']), tests, all, names), ['k2']));
test('its other model is not loaded: not solved', () => assert.deepEqual(goneClashes(db, new Set(), tests, new Set(['A1', 'A2']), ['ARC.ifc']), []));
test('element deleted from a loaded model: solved', () => assert.deepEqual(goneClashes(db, new Set(['k1']), tests, new Set(['A1', 'A2', 'M1']), names), ['k2']));
test('left out by a larger tolerance or the ignore list: not solved', () => {
  assert.deepEqual(goneClashes(db, new Set(), [{ ...tests[0], tolMm: 200 }], all, names), []);
  assert.deepEqual(goneClashes(db, new Set(), [{ ...tests[0], ignore: ['PIPES'] }], all, names), []);
});

// ---- Compare: the same element, one scan with 3D shapes and one without, in a turned link
const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
const mv = [0, 0, 0, 200, 0, 0, 0, 200, 0, 5000, 5000, 0, 0, 0, 3000, 200, 0, 3000, 0, 200, 3000, 5000, 5000, 3000], mi = [0, 1, 3, 0, 3, 2, 4, 7, 5, 4, 6, 7, 0, 4, 5, 0, 5, 1, 1, 5, 7, 1, 7, 3, 3, 7, 6, 3, 6, 2, 2, 6, 4, 2, 4, 0];
const el = (mesh, dx = 0) => ({ guid: 'E1', uid: 'E1', id: 1, cat: 'Walls', family: 'F', type: 'T', level: 'L', phase: '', workset: '', bbox: [1000 + dx, 1000, 0, 6000 + dx, 6000, 3000], vol: 1, area: 1, p: {}, ...(mesh ? { mv: Int32Array.from(mv), mi: Uint32Array.from(mi) } : {}) });
const raw = (k, mesh, at, sh, dx) => ({ format: 'mcsnap', formatVersion: 2, addinVersion: '2.14.0', includesMesh: mesh, links: [], model: { title: k, modelKey: k, modelGuid: k }, takenAt: at, shared: sh, elements: [el(mesh, dx)], count: 1 });
const ref = [0, 0, 0, 1, 0, 0, 1], turned = [0, 0, 0, c, s, -s, c];
const statuses = (ma, mb, sh, dx) => {
  const r = mergeForCompare([{ label: 'R', a: raw('R', true, '1', ref), b: raw('R', true, '2', ref) }, { label: 'T', a: raw('T', ma, '1', sh), b: raw('T', mb, '2', sh, dx) }]);
  return compareModels(snapshotToParsed(r.A, [0, 0, 0]).elements, snapshotToParsed(r.B, [0, 0, 0]).elements, { tolerance: 5 }).items.map((i) => i.status).join();
};
test('turned link, old scan without 3D: nothing changed', () => { for (const [a, b] of [[true, true], [false, true], [true, false], [false, false]]) assert.equal(statuses(a, b, turned, 0), 'unchanged,unchanged'); });
test('turned link, moved 300 mm: found with and without 3D', () => { for (const [a, b] of [[true, true], [false, true], [false, false]]) assert.match(statuses(a, b, turned, 300), /mod_geom/); });

// ---- issues: files from someone else, and the 3D view of every page
const R = { schema: 'mc.comment/1', id: 'x', rev: 'r', ts: '2026-01-01T00:00:00Z', author: 'a', title: 't' };
test('a record that cannot be used is left out', () => { for (const bad of [null, 5, {}, { ...R, ts: undefined }, { ...R, ts: 'x' }, { ...R, id: '' }]) assert.equal(cleanRecord(bad), null); assert.ok(cleanRecord(R)); });
test('a picture can only be a picture', () => { assert.equal(cleanRecord({ ...R, shot: 'x" onerror="alert(1)' }).shot, ''); assert.equal(cleanRecord({ ...R, shot: 'https://example.com/a.png' }).shot, ''); assert.equal(cleanRecord({ ...R, shot: 'data:image/jpeg;base64,AAAA' }).shot, 'data:image/jpeg;base64,AAAA'); });
test('view of an issue: Clash and Compare write it differently, both are read', () => {
  const want = { camera: { x: 1, y: 2, z: 3 }, target: { x: 4, y: 5, z: 6 }, planes: [], box: { min: { x: 0, y: 0, z: 0 }, max: { x: 9, y: 9, z: 9 }, rot: 0 } };
  assert.deepEqual(readView({ camera: [1, 2, 3], target: [4, 5, 6], box: { min: [0, 0, 0], max: [9, 9, 9] } }), want);
  assert.deepEqual(readView({ camera: want.camera, target: want.target, box: want.box }), want);
  for (const bad of [null, {}, { camera: [1, 2], target: [1, 2, 3] }, { camera: { x: null, y: 1, z: 1 }, target: want.target }, { camera: [NaN, 0, 0], target: [1, 1, 1] }, { camera: [1, 1, 1], target: [1, 1, 1] }]) assert.equal(readView(bad), null);
});
test('scan time on the clock of this computer', () => { process.env.TZ = 'Asia/Singapore'; assert.equal(fmtTaken('2026-12-19T06:30:00Z'), '19 Dec 2026 14:30'); assert.equal(fmtTaken('2026-12-19T14:30:00+08:00'), '19 Dec 2026 14:30'); assert.equal(fmtTaken('abc'), 'abc'); });
// ---- a snapshot that was cut off, wherever the cut is
{
  const head = '{"format":"mcsnap","formatVersion":2,"model":{"title":"M"},"count":3', els = [1, 2, 3].map((i) => JSON.stringify({ guid: 'E' + i, bbox: [0, 0, 0, 1, 1, 1] })), read = (t) => readSnapshotFile(new File([t], 'a.mcsnap.json')).then((r) => r.elements.length, (e) => (/incomplete|valid/.test(e.message) ? 'refused' : 'ERROR ' + e.message));
  const full = `${head},"elements":[${els.join(',\n')}]}`, cuts = [head + '}', head + ',"elements":[', `${head},"elements":[${els[0]}`, `${head},"elements":[${els[0]},`, full.slice(0, -30), full.slice(0, -2)], got = [];
  for (const t of cuts) got.push(await read(t));
  const okFull = await read(full), empty = await read('{"format":"mcsnap","formatVersion":2,"count":0,"elements":[]}'), spaced = await read(JSON.stringify(JSON.parse(full), null, 1));
  test('cut off snapshot refused at every place', () => assert.deepEqual(got, cuts.map(() => 'refused')));
  test('whole snapshot, empty model, file saved with spaces: read', () => assert.deepEqual([okFull, empty, spaced], [3, 0, 3]));
}
console.log(n + ' passed');
