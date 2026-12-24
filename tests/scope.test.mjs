// Compare several models (node tests/scope.test.mjs): which models, which versions, IFC pairs, merging, counts per model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanUnits, versionsFor, pairFiles, labelOf, countByModel } from '../web-ifc-assets/compare-scope.js';
import { mergeForCompare, snapshotToParsed } from '../web-ifc-assets/snapshot.js';
import { compareModels } from '../web-ifc-assets/compare.js';

const v = (rel, takenAt, o = {}) => ({ rel, takenAt, links: [], ...o });
const P = { key: 'p', models: [
  { key: 'arc', label: 'ARC', isCurrent: true, versions: [v('a3', '2026-12-20T10:00', { links: ['CST.rvt : 1 : loc'] }), v('a2', '2026-12-12T10:00', { skippedHost: true, links: ['CST.rvt : 1 : loc', 'CST.rvt : 2 : loc'] }), v('a1', '2026-12-01T10:00')] },
  { key: 'mep', label: 'MEP', versions: [v('m1', '2026-12-02T10:00')] }
] };

test('models of a project: the model itself and each link, a links-only scan is not a version of the model', () => {
  const u = scanUnits(P);
  assert.deepEqual(u.map((x) => [x.label, x.versions.map((y) => y.rel).join()]), [['ARC', 'a3,a1'], ['CST', 'a3,a2'], ['MEP', 'm1']]);
});
test('a link that is also a model of the project is listed once', () => {
  const Q = { key: 'p', models: [...P.models, { key: 'cst', label: 'CST', versions: [v('c2', '2026-12-05T10:00'), v('c1', '2026-12-04T10:00')] }] };
  assert.equal(scanUnits(Q).filter((x) => x.label === 'CST').length, 1);
});
test('old version: previous, by day, by hand, none', () => {
  const [arc, , mep] = scanUnits(P);
  assert.equal(versionsFor(arc, '').a.rel, 'a1');
  assert.equal(versionsFor(arc, '2026-12-10').a.rel, 'a1');
  assert.equal(versionsFor(arc, '2026-11-01').a, null);
  assert.equal(versionsFor(arc, '', { a: 'a3', b: 'a1' }).b.rel, 'a3');
  assert.match(versionsFor(mep, '').why, /Only 1 version/);
});
test('IFC pairs by name, never ARC with MEP', () => {
  const p = pairFiles(['Tower_ARC_rev1.ifc', 'Tower_MEP_2026-12-01.ifc', 'Tower_STR.ifc'], ['Tower_MEP_2026-12-20.ifc', 'Tower_ARC_rev2.ifc', 'Site.ifc']);
  assert.deepEqual(p.map((x) => [x.a, x.b]), [[1, 0], [0, 1], [-1, 2], [2, -1]]);
  const u = new Set(); assert.deepEqual([labelOf('a.ifc', u), labelOf('a.ifc', u)], ['a', 'a (2)']);
});

const el = (uid, x, o = {}) => ({ id: 1, uid, guid: uid, cls: 'Walls', cat: 'Walls', name: 'W ' + uid, bbox: [x, 0, 0, x + 1000, 200, 3000], p: { Mark: o.mark || '1' }, ...o });
const raw = (title, takenAt, elements, shared) => ({ format: 'mcsnap', formatVersion: 2, addinVersion: '2.14.0', takenAt, units: 'mm', includesMesh: false, links: [], model: { title, modelKey: title }, elements, count: elements.length, shared });
const S = (x) => [x, 0, 0, 1, 0, 0, 1];
const run = (units) => {
  const m = mergeForCompare(units), A = snapshotToParsed(m.A), B = snapshotToParsed(m.B);
  const r = compareModels(A.elements, B.elements, {}), items = r.items || r;
  for (const it of items) it.model = (it.ib >= 0 ? B.elements[it.ib] : A.elements[it.ia]).tm;
  return { m, A, B, c: Object.fromEntries(countByModel(items, m.B.scope).map((x) => [x.name, [x.added, x.deleted, x.mod_geom, x.mod_param, x.unchanged].join()])) };
};
test('each model is compared with its own old version, also when both models hold the same GUIDs', () => {
  const { c } = run([
    { label: 'ARC', a: raw('ARC', '1', [el('u1', 0), el('u2', 5000)], S(0)), b: raw('ARC', '2', [el('u1', 0), el('u3', 9000)], S(0)) },
    { label: 'MEP', foreign: true, a: raw('MEP', '1', [el('u1', 0)], S(50000)), b: raw('MEP', '2', [el('u1', 700)], S(50000)) }
  ]);
  assert.deepEqual(c, { ARC: '1,1,0,0,1', MEP: '0,0,1,0,0' });
});
test('models are placed by shared coordinates, the same way for old and new', () => {
  const { A, B, c } = run([
    { label: 'ARC', a: raw('ARC', '1', [el('u1', 0)], S(0)), b: raw('ARC', '2', [el('u1', 0)], S(0)) },
    { label: 'MEP', a: raw('MEP', '1', [el('m', 0)]), b: raw('MEP', '2', [el('m', 0)], S(50000)) }
  ]);
  assert.equal(c.MEP, '0,0,0,0,1');
  const x = (Z) => Z.elements.find((e) => e.tm === 'MEP').bboxMm;
  assert.deepEqual([...x(A)], [...x(B)]);
});
test('a link taken from scans with different contents: only that link', () => {
  const link = (e) => ({ ...e, link: 'CST.rvt : 1 : loc' });
  const { c } = run([{ label: 'CST', onlyKey: scanUnits(P)[1].onlyKey, a: raw('ARC', '1', [el('h', 0), link(el('c1', 0))], S(0)), b: raw('ARC', '2', [link(el('c1', 0)), link(el('c2', 0))], S(0)) }]);
  assert.deepEqual(c, { CST: '1,0,0,0,1' });
});
