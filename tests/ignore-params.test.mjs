// node --test tests/ignore-params.test.mjs : rules of "Not counted as a change" (Settings) and the counts shown next to them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ruleLines, ruleRegex, ruleLabel, exactRule, exactName, ruleState, groupParams, paramsByKind, kindLabel } from '../web-ifc-assets/ignore-params.js';
import { eachParamName, SnapElement } from '../web-ifc-assets/snapshot.js';
import { compareModels } from '../web-ifc-assets/compare.js';

const NAMES = ['Mark', 'Type Mark', '[Type] Cost', 'Cost', 'Cost (USD)', 'Tầng^2 $x', 'Comments', 'a.b', 'axb'];

test('a picked parameter is exactly that one, whatever its name', () => {
  for (const n of NAMES) {
    assert.equal(exactName(exactRule(n)), n);
    assert.deepEqual(NAMES.filter((x) => ruleRegex(exactRule(n)).test(x)), [n]);
  }
});
test('saved rules mean the same as before', () => {
  const hit = (l) => NAMES.filter((x) => ruleRegex(l).test(x));
  assert.deepEqual(hit('mark'), ['Mark', 'Type Mark']);
  assert.deepEqual(hit('[Type]'), ['[Type] Cost']);
  assert.deepEqual(hit('[Type] Cost'), ['[Type] Cost']);
  assert.deepEqual(hit('Cost (USD)'), ['Cost', '[Type] Cost', 'Cost (USD)'].filter((x) => x === 'Cost (USD)'));
  assert.deepEqual(hit('(['), []);
  assert.deepEqual(ruleLines(' a \r\n\n b'), ['a', 'b']);
});
test('tags are readable', () => {
  assert.deepEqual(ruleLabel('^\\[Type\\] Cost$'), { text: 'Cost', note: 'type' });
  assert.deepEqual(ruleLabel('Mark'), { text: 'Mark', note: 'and similar names' });
  assert.equal(ruleLabel('[Type]').text, 'All type parameters');
  assert.equal(ruleLabel('^(Mark|Cost)$').note, 'own rule');
});
test('a rule that covers several parameters cannot be undone by unticking one', () => {
  const s = ruleState(['Mark', '^Cost$', 'Comments'], NAMES);
  assert.equal(s.get('Mark').locked, 'Mark'); assert.equal(s.get('Type Mark').locked, 'Mark');
  assert.deepEqual(s.get('Cost'), { on: true, rules: [1], locked: null });
  assert.deepEqual(s.get('Comments'), { on: true, rules: [2], locked: null });
  assert.equal(s.get('a.b').on, false);
});
test('ignored parameters keep their counts, but are no change', () => {
  const el = (i, props) => ({ guid: 'G' + i, name: 'N', ifcType: 'IfcWall', storey: 'L', tag: '', bboxMm: [i, 0, 0, i + 1, 1, 1], area: 1, volume: 1, props });
  const a = [], b = []; for (let i = 0; i < 40; i++) { a.push(el(i, { Phase: 'x', Mark: 'm' })); b.push(el(i, { Phase: 'y', Mark: i ? 'm' : 'n' })); }
  const run = (l) => compareModels(a, b, { exclude: l.map(ruleRegex) });
  const r = run([exactRule('Phase')]);
  assert.deepEqual(r.params, run([]).params);
  assert.deepEqual(r.params.get('Phase'), { having: 40, changed: 40 });
  assert.equal(r.items.filter((i) => i.status === 'mod_param').length, 1);
  assert.equal(r.having.has('Phase'), false);
  const g = groupParams(r.params).groups;
  assert.deepEqual(g.map((x) => [x.key, x.params.map((p) => p.name)]), [['!many', ['Phase']], ['!common', ['Phase', 'Mark', 'IfcClass', 'Name', 'Storey']]]);
});
test('groups by kind of element: shared ones once, formulas last, changed first', () => {
  const tp = { '[Type] Width': 1, '[Type] Edited by': 'me' };
  const el = (ifcType, p, t) => Object.assign(new SnapElement({ p, tp: t, workset: 'W' }), { ifcType });
  const els = [el('PIPE FITTINGS', { '-C/2': 1, Angle: 2, Mark: 1 }, tp), el('PIPE FITTINGS', { Radius: 1, Mark: 1 }, tp), el('DUCT FITTINGS', { Angle: 1, Mark: 1 }, tp), el('WALLS', { Mark: 1 }), el('FLOORS', { Mark: 1 }), { ifcType: 'IFCFLOWTERMINAL', props: { ObjectType: 1 } }];
  const kinds = paramsByKind(els, eachParamName), params = new Map();
  for (const l of kinds.values()) for (const n of l) params.set(n, n === 'Radius' ? { having: 90, changed: 2 } : null);
  const g = Object.fromEntries(groupParams(params, kinds).groups.map((x) => [x.key, x.params.map((p) => p.name)]));
  assert.deepEqual(g, { '!common': ['Mark', 'Workset'], 'Duct Fittings': ['Angle', '[Type] Width'], 'Flow Terminal': ['ObjectType'], 'Pipe Fittings': ['Radius', 'Angle', '[Type] Width', '-C/2'] });
  for (const e of els) { const n = []; eachParamName(e, new Set(), (k) => n.push(k)); assert.deepEqual(n, Object.keys(e.props)); }
  assert.deepEqual(['IFCWALLSTANDARDCASE', 'IFCWALL', 'IFCBUILDINGELEMENTPROXY', 'AIR TERMINALS'].map(kindLabel), ['Wall', 'Wall', 'Building Element Proxy', 'Air Terminals']);
});
