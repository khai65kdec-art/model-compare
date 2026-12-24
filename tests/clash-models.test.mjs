// Which models an open file holds and their discipline in Clash.   node --test tests/clash-models.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { splitModels, partOf, disciplineOfName, disciplineOfContents, modelKey, cleanName, shortNames } from '../web-ifc-assets/clash-models.js';
import { mergeForCompare, mergeSnapshots } from '../web-ifc-assets/snapshot.js';

test('discipline from the name', () => {
  const want = { PRJ_XYZ_CST_B_ZZ_ZZ_M3_W_0001: 'CST', 'PRJ_XYZ_ARC_B_ZZ_ZZ_M3_W_0001_Precast Staircase': 'ARC', PRX_XYZ_MEP_B: 'MEP', 'RVT-TWR_STR_Central': 'CST',
    'Snowdon Towers Sample HVAC': 'MEP', 'Snowdon Towers Sample Architectural': 'ARC', 'Block A C&S': 'CST', 'Tower M&E rev2': 'MEP', 'HF-2 ME L3': 'MEP', KT_ToaA: 'ARC', 'Tower ARC \u203a Tower STR': 'CST',
    result_2026: '', 'SAMPLE(02.10.2026).ifc': '', 'ARC and MEP combined': '', March_model: '', Structured_data_archive: '' };
  for (const [n, d] of Object.entries(want)) assert.equal(disciplineOfName(n), d, n);
});
test('discipline from the contents when the name says nothing', () => {
  const by = (o) => disciplineOfContents(new Map(Object.entries(o)));
  assert.equal(by({ 'STRUCTURAL FRAMING': 17946, 'SPECIALTY EQUIPMENT': 11237, COLUMNS: 1071 }), 'CST');
  assert.equal(by({ WALLS: 500, DOORS: 80, 'PLUMBING FIXTURES': 40, 'STRUCTURAL COLUMNS': 60 }), 'ARC');
  assert.equal(by({ PIPES: 300, 'PIPE FITTINGS': 200, 'GENERIC MODELS': 600 }), 'MEP');
  assert.equal(by({ IFCDUCTSEGMENT: 5, IFCFLOWFITTING: 5 }), 'MEP');
  assert.equal(by({ TOPOGRAPHY: 3, GRIDS: 9 }), 'CST');
  assert.equal(by({ GRIDS: 3 }), 'Other');
});
test('names of links', () => {
  assert.equal(cleanName('A_ARC.rvt : 43 : location <Not Shared> (5944)'), 'A_ARC');
  assert.equal(modelKey('Host \u203a A_ARC.rvt : 2 : location Site'), 'a_arc');
  assert.equal(modelKey('A_ARC'), 'a_arc');
});
test('a snapshot with links is split, a link placed twice stays one model', () => {
  const e = (link, ifcType) => ({ _src: { link }, ifcType });
  const l = splitModels([e(null, 'WALLS'), e(null, 'WALLS'), e(null, 'DOORS'), e('X_CST.rvt : 1 : location A', 'FLOORS'), e('X_CST.rvt : 2 : location B', 'FLOORS'), e('X_MEP.rvt : 3 : location A', 'PIPES')], 'X_ARC');
  assert.deepEqual(l.map((p) => [p.name, p.disc, p.count]), [['X_ARC', 'ARC', 3], ['X_CST', 'CST', 2], ['X_MEP', 'MEP', 1]]);
  assert.equal(splitModels([e(null, 'WALLS')], 'X_ARC', { x_arc: 'CST' })[0].disc, 'CST'); // chosen before
});
test('IFC files compared together are split by file', () => {
  assert.deepEqual(splitModels([{ tm: 'P_ARC', ifcType: 'IFCWALL' }, { tm: 'P_MEP', ifcType: 'IFCPIPESEGMENT' }], '2 IFC files').map((p) => [p.name, p.disc]), [['P_ARC', 'ARC'], ['P_MEP', 'MEP']]);
});
const snap = (title, at, els) => ({ model: { title, modelName: title }, takenAt: at, addinVersion: '2.13.0', links: [], elements: els });
const el = (id, link) => ({ uid: 'U' + id, guid: 'G' + id, id, cat: 'Walls', bbox: [0, 0, 0, 1, 1, 1], ...(link ? { link } : null) });
const kinds = (raw) => splitModels(raw.elements.map((e) => ({ _src: e, tm: e.tm, ifcType: 'WALLS' })), raw.model.title).map((p) => [p.name, p.disc]);
test('comparison of several models: every model is found again, with its own scan time', () => {
  const units = [['P_ARC', 1], ['P_CST', 2]].map(([label, k]) => ({ label, a: snap(label, `2026-01-0${k}T10:00:00`, [el(k)]), b: snap(label, `2026-02-0${k}T10:00:00`, [el(k)]) }));
  const { A, B } = mergeForCompare(units);
  assert.deepEqual(kinds(A), [['P_ARC', 'ARC'], ['P_CST', 'CST']]);
  assert.deepEqual(B.team.map((t) => t.takenAt.slice(0, 10)), ['2026-02-01', '2026-02-02']);
});
test('Team view: models and their links are separate', () => {
  const { raw } = mergeSnapshots([{ raw: snap('P_ARC', '2026-01-01T10:00:00', [el(1), el(2, 'P_CST.rvt : 4 : location S')]) }, { raw: snap('P_MEP', '2026-01-01T10:00:00', [el(3)]) }]);
  assert.deepEqual(kinds(raw), [['P_ARC', 'ARC'], ['P_ARC \u203a P_CST', 'CST'], ['P_MEP', 'MEP']]);
  assert.equal(partOf({ tm: 'P_ARC', _src: { link: 'P_ARC \u203a P_CST.rvt : 4 : location S' } }), 'P_ARC \u203a P_CST');
});
test('short names for the overview', () => {
  const s = (...l) => [...shortNames(l).values()];
  assert.deepEqual(s('PRJ_XYZ_ARC_B_ZZ_ZZ_M3_W_0001_Precast Staircase', 'PRJ_XYZ_CST_B_ZZ_ZZ_M3_W_0001'), ['PRJ_XYZ_ARC_\u2026_Precast Staircase', 'PRJ_XYZ_CST_\u2026']);
  assert.deepEqual(s('Tower_ARC', 'Tower_CST'), ['Tower_ARC', 'Tower_CST']);
  assert.deepEqual(s('A_B_C_D', 'A_B_C_D_E'), ['\u2026_D', '\u2026_D_E']);
});
