// Clash rules for Revit snapshots (Revit categories) next to IFC files (IFC classes), and the noise suggestion of Compare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runTest, isPenetration, neverTested, parseIgnore, ignoreSet } from '../web-ifc-assets/clash-engine.js';
import { compareModels, suggestNoise } from '../web-ifc-assets/compare.js';

const box = (x0, y0, z0, x1, y1, z1) => {
  const p = [x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1];
  return { p, i: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7] };
};
const model = (disc, list) => {
  const pos = [], idx = [], els = [];
  for (const [ifcType, b, extra] of list) { const g = box(...b), v = pos.length / 3, s = idx.length; pos.push(...g.p); for (const k of g.i) idx.push(k + v); els.push({ ifcType, idxStart: s, idxCount: g.i.length, ...extra }); }
  return { name: disc, disc, pos: new Float64Array(pos), idx: Uint32Array.from(idx), els };
};
const T = (o) => ({ id: 't', name: 't', a: 'MEP', b: 'ARC', type: 'hard', tolMm: 10, clearMm: 50, ignore: [], ...o });
const PIPE = [-2, 0.4, 0.4, 2, 0.6, 0.6], WALL = [0, -3, -3, 0.2, 3, 3];

test('the same building gives the same clashes from an IFC file and from a snapshot', () => {
  const names = { ifc: ['IFCPIPESEGMENT', 'IFCWALL', 'IFCSPACE', 'IFCCOVERING', 'IFCOPENINGELEMENT'], snap: ['PIPES', 'WALLS', 'ROOMS', 'CEILINGS', 'SHAFT OPENINGS'] };
  const got = Object.values(names).map(([pipe, wall, room, ceil, open]) => {
    const r = runTest([model('MEP', [[pipe, PIPE]]), model('ARC', [[wall, WALL], [room, [-3, -3, -3, 3, 3, 3]], [ceil, [1, -3, 0, 1.1, 3, 3]], [open, [-1, -1, -1, 1, 1, 1]]])], T({ ignore: ['IFCCOVERING'] }));
    return r.clashes.map((c) => [c.kind, c.b[1]]);
  });
  assert.deepEqual(got[1], got[0]);
  assert.equal(got[0].length, 1);
  assert.match(got[0][0][0], /penetration/i);
});

test('runs through walls, floors and roofs are penetrations; equipment and beams are not', () => {
  for (const run of ['PIPES', 'DUCTS', 'FLEX DUCTS', 'CABLE TRAYS', 'CONDUITS', 'PIPE FITTINGS', 'DUCT INSULATIONS', 'IFCDUCTSEGMENT'])
    for (const host of ['WALLS', 'FLOORS', 'ROOFS', 'IFCSLAB']) { assert.ok(isPenetration(run, host), run + ' ' + host); assert.ok(isPenetration(host, run)); }
  for (const [a, b] of [['MECHANICAL EQUIPMENT', 'WALLS'], ['PIPES', 'STRUCTURAL FRAMING'], ['DUCTS', 'STRUCTURAL COLUMNS'], ['PIPES', 'DUCTS'], ['WALLS', 'FLOORS']]) assert.ok(!isPenetration(a, b), a + ' ' + b);
});

test('helpers are never tested, real elements always are', () => {
  for (const t of ['ROOMS', 'SPACES', 'AREAS', 'MASS', 'TOPOGRAPHY', 'TOPOSOLID', 'SHAFT OPENINGS', 'CENTER LINES', 'GRIDS', 'LEVELS', 'IFCSPACE']) assert.ok(neverTested(t), t);
  for (const t of ['WALLS', 'FLOORS', 'PIPES', 'GENERIC MODELS', 'RAILINGS', 'TOP RAILS', 'PIPE ACCESSORIES', 'STRUCTURAL FOUNDATIONS', 'PARKING', 'SITE', 'IFCWALL']) assert.ok(!neverTested(t), t);
});

test('ignore list: IFC classes, Revit categories with spaces, or both', () => {
  assert.deepEqual(parseIgnore('IfcCovering IfcDoor'), ['IFCCOVERING', 'IFCDOOR']);
  assert.deepEqual(parseIgnore('Cable Trays, ifcdoor; Pipe Fittings\n Walls '), ['CABLE TRAYS', 'IFCDOOR', 'PIPE FITTINGS', 'WALLS']);
  assert.deepEqual(parseIgnore(''), []);
  assert.ok(ignoreSet(['IFCCOVERING']).has('CEILINGS') && ignoreSet(['ceilings']).has('CEILINGS') && !ignoreSet(['CEILINGS']).has('IFCCOVERING'));
});

test('a wall that is in the ARC file and again in the MEP file counts once, also when its copy is an older version', () => {
  const moved = (d) => WALL.map((v, i) => (i % 3 === 0 ? v + d : v));
  const run = (shift, src) => runTest([model('MEP', [['PIPES', PIPE, { id: 'p' }], ['WALLS', moved(shift), { id: 'w', src }]]), model('ARC', [['WALLS', WALL, { id: 'w' }]])], T()).clashes;
  for (const src of ['ARC.rvt : 3 : location Site', '']) { // as a link in a snapshot, and exported with the pipes in one IFC file
    assert.deepEqual(run(0, src).map((c) => [c.kind, c.a, c.b]), [['Penetration', [0, 0], [1, 0]]]);
    assert.equal(run(0.1, src).length, 1, 'only the pipe: a wall does not clash with an older copy of itself');
  }
});

test('one linked model in two snapshots, one of them without 3D shapes: no clash with itself, and the page can say so', () => {
  const SLAB = [-1, -3, 0, 1.1, 3, 0.3], link = 'Tower_ARC.rvt : 43 : location <Not Shared>', bb = (b) => b.map((v) => v * 1000);
  // the drawn shape of the second copy is smaller than its box in Revit (a tree, a simplified mesh)
  const a = [['WALLS', WALL, { id: 'w', src: link, bb: bb(WALL) }], ['FLOORS', SLAB, { id: 's', src: link, bb: bb(SLAB) }]];
  const shrunk = (b) => b.map((v, i) => (i < 3 ? v + 0.02 : v - 0.02));
  const b = a.map(([t, x, o]) => [t, shrunk(x), { ...o, src: 'Tower_ARC.rvt : 7 : location Site' }]);
  const own = [['COLUMNS', [0, 2, -3, 0.4, 2.4, 3], { id: 'c', bb: bb([0, 2, -3, 0.4, 2.4, 3]) }], ['FURNITURE', [8, 8, 8, 9, 9, 9], { id: 'f', bb: bb([8, 8, 8, 9, 9, 9]) }]];
  const r = runTest([model('ARC', a), model('CST', [...own, ...b])], T({ a: 'ARC', b: 'CST' }));
  assert.deepEqual(r.clashes.map((c) => c.b), [[1, 0], [1, 0]], 'only with the column');
  assert.deepEqual(r.repeated, [{ name: 'Tower_ARC.rvt', kept: 0, dropped: 1, count: 2 }]);
  // the same link placed somewhere else is another building
  const far = b.map(([t, x, o]) => [t, x.map((v, i) => (i % 3 === 0 ? v + 0.15 : v)), { ...o, bb: o.bb.map((v, i) => (i % 3 === 0 ? v + 150 : v)) }]);
  assert.equal(runTest([model('ARC', a), model('CST', [...own, ...far])], T({ a: 'ARC', b: 'CST' })).repeated.length, 0);
});

test('an element without a shape (a point) is not tested', () => {
  assert.equal(runTest([model('MEP', [['MECHANICAL EQUIPMENT', [0.1, 0, 0, 0.1, 0, 0]]]), model('ARC', [['WALLS', WALL]])], T()).clashes.length, 0);
});

const el = (i, props) => ({ guid: 'G' + i, name: 'e' + i, ifcType: 'WALLS', storey: 'L1', bboxMm: [i * 1000, 0, 0, i * 1000 + 900, 200, 3000], props, volume: 1, area: 1 });
const noise = (n, change) => { const a = [], b = []; for (let i = 0; i < n; i++) { const p = { Mark: 'M' + i, Comments: 'c', 'IFC Export Date': 'mon' }; a.push(el(i, p)); b.push(el(i, change({ ...p }, i))); } const r = compareModels(a, b, {}); return { r, s: suggestNoise(r, a, b) }; };

test('noise: a value changed all over the project is offered, with counts and an example', () => {
  const { s, r } = noise(100, (p, i) => ({ ...p, Comments: 'new', ...(i < 3 ? { Mark: 'X' } : {}) }));
  assert.deepEqual(s.map((x) => x.key), ['Comments']);
  assert.deepEqual([s[0].changed, s[0].having, s[0].alone, s[0].values, s[0].from, s[0].to], [100, 100, 97, 1, 'c', 'new']);
  assert.equal(r.items.filter((x) => x.status === 'mod_param').length, 100, 'nothing is hidden before the user agrees');
});

test('noise: a few real changes are not offered; an export date is, even on a few elements', () => {
  assert.deepEqual(noise(100, (p, i) => (i < 6 ? { ...p, Mark: 'X' } : p)).s, []);
  const { s } = noise(100, (p, i) => (i < 6 ? { ...p, 'IFC Export Date': 'tue' } : p));
  assert.deepEqual(s.map((x) => [x.key, x.bookkeeping]), [['IFC Export Date', true]]);
});
