// The eye of a model row does not switch on Rooms and other helpers; their own rows do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, nodeState, toggleLeaves, leavesToShow } from '../web-ifc-assets/vistree.js';

const make = (rows) => { // [source, category]
  const ix = buildIndex(rows.map(([, c]) => ({ ifcType: c, storey: 'L1' })), (i) => ({ source: rows[i][0], type: 'T' + i }));
  const on = new Uint8Array(ix.leaves.length).fill(1);
  ix.leaves.forEach((L, li) => { if (L.disc === 'Helpers') on[li] = 0; }); // the default view
  const cats = () => ix.leaves.filter((L, li) => on[li]).map((L) => L.src + ':' + L.cat).sort().join(' ');
  const st = (n) => nodeState(ix.leaves, on, n), click = (n) => toggleLeaves(ix.leaves, on, n);
  return { ix, on, cats, st, click, src: (s) => ix.root.kids.get(s) };
};

for (const [name, helper, solid] of [['Revit', 'ROOMS', 'ROOFS'], ['Revit MEP', 'SPACES', 'DUCTS'], ['IFC', 'IFCSPACE', 'IFCSLAB']]) {
  test(`${name}: model eye off and on again never brings up ${helper}`, () => {
    const t = make([['A', solid], ['A', 'WALLS'], ['A', helper], ['B', solid], ['B', helper]]);
    const A = t.src('A'), H = A.kids.get('Helpers'), before = t.cats();
    assert.equal(t.st(A), 'on', 'the default view counts as on');
    t.click(A); assert.equal(t.st(A), 'off'); assert.ok(!t.cats().includes('A:'));
    t.click(A); assert.equal(t.cats(), before);
    t.click(H); assert.equal(t.st(H), 'on'); assert.equal(t.st(A), 'on'); assert.notEqual(t.cats(), before, 'helpers can still be switched on');
    t.click(A); assert.equal(t.st(H), 'off', 'hiding a model hides its helpers too'); assert.ok(!t.cats().includes('A:'));
    t.click(H); assert.equal(t.st(A), 'mixed', 'only the rooms of a model');
    t.click(H.kids.values().next().value); assert.equal(t.st(H), 'off', 'the category row works like the group row');
  });
}
test('partly shown model: the eye completes it, without helpers; other models are untouched', () => {
  const t = make([['A', 'ROOFS'], ['A', 'WALLS'], ['A', 'ROOMS'], ['B', 'ROOFS'], ['B', 'ROOMS']]);
  t.on[0] = 0; assert.equal(t.st(t.src('A')), 'mixed');
  t.click(t.src('A')); assert.equal(t.st(t.src('A')), 'on'); assert.ok(!t.cats().includes('Rooms'));
});
test('a model with nothing but helpers can still be switched on and off', () => {
  const t = make([['R', 'ROOMS'], ['R', 'GRIDS']]);
  assert.equal(t.st(t.src('R')), 'off'); assert.equal(leavesToShow(t.ix.leaves, t.src('R')).length, 2);
  t.click(t.src('R')); assert.equal(t.st(t.src('R')), 'on'); t.click(t.src('R')); assert.equal(t.st(t.src('R')), 'off');
});
