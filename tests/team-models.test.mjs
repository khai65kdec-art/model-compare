// Team view: one row per model (also the links inside one snapshot), and only the ticked ones are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { teamRows, teamPlan, teamParts, keepOf } from '../web-ifc-assets/team-models.js';
import { readSnapshotFile, mergeSnapshots, dropRepeatedModels, borrowShapes } from '../web-ifc-assets/snapshot.js';

const v = (rel, day, x = {}) => ({ rel, model: x.model || 'HOST', takenAt: `2026-12-${day}T09:00:00+08:00`, links: [], skippedHost: false, ...x });
const model = (label, versions, x = {}) => ({ key: 'k:' + label, label, versions, isCurrent: false, ...x });
const LINKS = ['ARC_A.rvt : 3 : location <Not Shared> (120)', 'ARC_B.rvt : 4 : location Site', 'CST.rvt : 5 : x', 'ME.rvt : 6 : x'];
const labels = (rows) => rows.map((r) => r.label);
const pick = (rows, ...names) => rows.filter((r) => names.includes(r.label));

const el = (uid, link, x = {}) => ({ guid: 'g' + uid, uid, id: 1, cat: 'Walls', family: 'F', type: 'T', level: 'L1', bbox: [0, 0, 0, 1000, 200, 3000], vol: 1, area: 2, p: {}, ...(link ? { link, lk: 'lk-' + link } : null), ...x });
const raw = (name, elements, x = {}) => ({ format: 'mcsnap', formatVersion: 2, addinVersion: '2.14.7', includesMesh: false, links: [], model: { title: name, modelName: name, modelKey: 'k:' + name }, elements, ...x });
const show = (specs) => mergeSnapshots(dropRepeatedModels(specs).parts).raw;
const seen = (r) => [...new Set(r.elements.map((e) => e.link))].sort();

test('one snapshot with links has a row for the model and for every link', () => {
  const P = { models: [model('HOST', [v('h1', 20, { links: LINKS })], { isCurrent: true })] };
  const rows = teamRows(P);
  assert.deepEqual(labels(rows), ['HOST', 'ARC_A', 'ARC_B', 'CST', 'ME']);
  assert.equal(rows[1].sub, 'link of HOST');
  const plan = teamPlan(pick(rows, 'ARC_B', 'ME'));
  assert.equal(plan.length, 1);
  assert.deepEqual(plan[0].skip, { host: true, links: ['arc_a.rvt', 'cst.rvt'] });
  assert.equal(plan[0].foreign, false, 'links of the open model: Jump can select them');
  assert.equal(keepOf(teamPlan(rows)[0].skip), null, 'everything ticked: the file is read as it is');
});

test('only the ticked models are in the picture, with or without the model itself', () => {
  const links = ['ARC_A.rvt : 3 : a', 'ARC_A.rvt : 9 : b', 'CST.rvt : 5 : x'];
  const P = { models: [model('HOST', [v('h1', 20, { links })])] }, rows = teamRows(P);
  const all = raw('HOST', [el('h'), el('a', links[0]), el('a', links[1]), el('c', links[2])], { links });
  const go = (...names) => { const [f] = teamPlan(pick(rows, ...names)), k = keepOf(f.skip); return show(teamParts({ ...all, elements: k ? all.elements.filter(k) : all.elements }, f)); };
  assert.deepEqual(seen(go('HOST', 'ARC_A', 'CST')), ['HOST', `HOST \u203a ${links[0]}`, `HOST \u203a ${links[1]}`, `HOST \u203a ${links[2]}`]);
  assert.deepEqual(seen(go('HOST', 'CST')), ['HOST', `HOST \u203a ${links[2]}`]);
  assert.deepEqual(go('HOST', 'CST').links, ['HOST', `HOST \u203a ${links[2]}`]);
  assert.deepEqual(seen(go('ARC_A')), ['ARC_A', 'ARC_A (2)'], 'both placements');
  assert.deepEqual(seen(go('HOST')), ['HOST']);
});

test('a link comes from the newest snapshot that holds it', () => {
  const P = { models: [model('HOST', [v('new', 22, { links: ['CST.rvt : 8 : y'], skippedHost: true }), v('full', 20, { links: LINKS })])] };
  const rows = teamRows(P), by = Object.fromEntries(rows.map((r) => [r.label, r.v.rel]));
  assert.deepEqual(by, { HOST: 'full', ARC_A: 'full', ARC_B: 'full', CST: 'new', ME: 'full' });
  const plan = teamPlan(rows);
  assert.deepEqual(plan.find((f) => f.v.rel === 'full').skip, { host: false, links: ['cst.rvt'] });
  assert.deepEqual(teamPlan(pick(rows, 'CST')).map((f) => f.v.rel), ['new'], 'the other file is not read');
});

test('a link that is also a model of its own has one row; unticked it does not come back from the other file', () => {
  const P = { models: [model('HOST', [v('h', 20, { links: LINKS })], { isCurrent: true }), model('ARC_A', [v('a', 24, { model: 'ARC_A' })])] };
  const rows = teamRows(P);
  assert.equal(rows.filter((r) => r.label === 'ARC_A').length, 1);
  const alone = teamPlan(pick(rows, 'ARC_A', 'ME'));
  assert.ok(teamPlan(pick(rows, 'ARC_A')).length === 1 && teamPlan(pick(rows, 'ARC_A'))[0].v.rel === 'a', 'light: only its own file');
  assert.deepEqual(alone.map((f) => f.v.rel), ['h', 'a']);
  assert.deepEqual(alone[0].links.map((l) => l.key).sort(), ['arc_a.rvt', 'me.rvt'], 'the file is read anyway: its copy is compared with the own snapshot');
  assert.ok(teamPlan(pick(rows, 'HOST', 'ME'))[0].skip.links.includes('arc_a.rvt'));
  // both files are read: the same model is drawn once, a different one of the same name stays
  const files = { h: raw('HOST', [el('h'), el('a1', LINKS[0].replace(' (120)', '')), el('a2', LINKS[0].replace(' (120)', ''))], { links: LINKS, shared: [0, 0, 0, 1, 0, 0, 1] }), a: raw('ARC_A', [el('a1'), el('a2')], { shared: [0, 0, 0, 1, 0, 0, 1], takenAt: '2026-12-24T01:00:00Z' }) };
  const both = (x) => show(teamPlan(pick(rows, 'HOST', 'ARC_A')).flatMap((f) => teamParts(f.v.rel === 'a' && x ? x : files[f.v.rel], f)));
  assert.equal(both().elements.length, 3);
  assert.equal(both(raw('ARC_A', [el('z1'), el('z2')], { shared: [0, 0, 0, 1, 0, 0, 1] })).elements.length, 5);
});

test('two models of one name in a project keep their own rows', () => {
  const P = { models: [{ ...model('Site', [v('s1', 20, { model: 'Site' })]), key: 'x' }, { ...model('Site', [v('s2', 21, { model: 'Site' })]), key: 'y' }, model('HOST', [v('h', 22, { links: ['Site.rvt : 1 : x'] })])] };
  assert.deepEqual(labels(teamRows(P)), ['HOST', 'Site', 'Site', 'Site']);
  assert.equal(new Set(teamRows(P).map((r) => r.key)).size, 4);
});

test('reading a part of a file: left out elements still lend their shape', async () => {
  const mv = [0, 0, 0, 1000, 0, 0, 1000, 200, 0], mi = [0, 1, 2], L = LINKS[2];
  const f = new File([JSON.stringify({ ...raw('HOST', [], { includesMesh: true }), elements: [el('h', null, { mv, mi }), el('c', L, { mref: 0 }), el('m', LINKS[3], { mref: 0 })] })], 'x.mcsnap.json');
  const r = await readSnapshotFile(f, undefined, keepOf({ host: true, links: ['me.rvt'] }));
  assert.deepEqual(r.elements.map((e) => e.uid), ['c']);
  assert.deepEqual([...r.elements[0].mv], mv);
  assert.equal((await readSnapshotFile(f)).elements.length, 3);
});

test('shapes can come from several 3D scans, the first that knows the element', () => {
  const mv = Int32Array.from([0, 0, 0, 1000, 0, 0, 1000, 200, 0]), mv2 = Int32Array.from(mv), mi = Int32Array.from([0, 1, 2]), L = LINKS[2];
  const d1 = raw('HOST', [el('h', null, { mv, mi })], { includesMesh: true }), d2 = raw('HOST', [el('h', null, { mv: mv2, mi }), el('c', L, { mv: mv2, mi })], { includesMesh: true });
  const r = borrowShapes(raw('HOST', [el('h'), el('c', L)]), [d1, d2]);
  assert.equal(r.borrowed, 2);
  assert.ok(r.raw.elements[0].mv === mv && r.raw.elements[1].mv === mv2);
});
