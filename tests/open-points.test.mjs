// The points that were open after the team round: grids and levels of links in snapshots, structural walls, turned buildings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gridLabelAt, gridsOf, moveGrids } from '../web-ifc-assets/grid-label.js';
import { hostLevelOf, levelAt } from '../web-ifc-assets/link-levels.js';
import { markStructure } from '../web-ifc-assets/structure-walls.js';
import { buildingAngles, turnedRect } from '../web-ifc-assets/building-angle.js';
import { snapshotToParsed, mergeSnapshots, mergeForCompare, geometryReady } from '../web-ifc-assets/snapshot.js';
import { compareModels } from '../web-ifc-assets/compare.js';
import { splitModels } from '../web-ifc-assets/clash-models.js';
import { classify } from '../web-ifc-assets/discipline-colors.js';
import { buildIndex } from '../web-ifc-assets/vistree.js';

await geometryReady;
const el = (id, o = {}) => ({ guid: `g${id}`, uid: `u${id}`, id, cat: 'Walls', family: 'Basic Wall', type: 'W200', level: 'L1', bbox: [0, 0, 0, 1000, 200, 3000], vol: 0.6, area: 6, p: {}, ...o });
const snap = (o = {}) => ({ format: 'mcsnap', formatVersion: 2, addinVersion: '2.14.5', takenAt: '2026-12-26T10:00:00+07:00', model: { title: 'M', modelKey: 'm' }, includesMesh: false, links: [], elements: [el(1)], ...o });
const GRIDS = [{ tag: 'A', x0: 0, y0: 0, x1: 0, y1: 9000 }, { tag: 'B', x0: 6000, y0: 0, x1: 6000, y1: 9000 }, { tag: '1', x0: 0, y0: 0, x1: 9000, y1: 0 }, { tag: '2', x0: 0, y0: 7000, x1: 9000, y1: 7000 }];
const turnBy = (deg, [x, y], [dx, dy] = [0, 0]) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c * x - s * y + dx, s * x + c * y + dy]; };

test('grids: a snapshot carries them, an old one opens without', () => {
  assert.deepEqual(snapshotToParsed(snap(), null).grids, []);
  const p = snapshotToParsed(snap({ grids: GRIDS }), null);
  assert.equal(gridLabelAt(p.grids, 5900, 6900), 'B-2');
});
test('grids: the own axes win over those of links; without own ones the link with the most', () => {
  const link = GRIDS.map((g) => ({ ...g, lk: 'x', tag: 'L' + g.tag })), few = [{ ...GRIDS[0], lk: 'y', tag: 'Z' }];
  assert.deepEqual(gridsOf({ grids: [...few, ...link, GRIDS[0]] }).map((g) => g.tag), ['A']);
  assert.deepEqual(gridsOf({ grids: [...few, ...link] }).map((g) => g.tag), ['LA', 'LB', 'L1', 'L2']);
  assert.deepEqual(gridsOf({ grids: [null, { tag: 'bad', x0: NaN }] }), []);
});
test('grids: pieces of a curved axis count only as far as they go', () => {
  const arc = [];
  for (let i = 0; i < 10; i++) { const p = (k) => [10000 * Math.cos(k * Math.PI / 20), 10000 * Math.sin(k * Math.PI / 20)], a = p(i), b = p(i + 1); arc.push({ tag: 'R', part: 1, x0: a[0], y0: a[1], x1: b[0], y1: b[1] }); }
  const g = gridsOf({ grids: [...arc, { tag: '7', x0: 0, y0: 0, x1: 20000, y1: 0 }] });
  assert.equal(gridLabelAt(g, 9990, 300), 'R-7');
});
test('grids: they move and turn with the model (Team view, comparison of several models, Clash)', () => {
  const shared = (deg, x, y) => { const a = deg * Math.PI / 180; return [x, y, 0, Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)]; };
  const first = snap({ shared: shared(0, 0, 0), elements: [el(1)] });
  const second = snap({ model: { title: 'N', modelKey: 'n' }, shared: shared(30, 50000, 2000), grids: GRIDS, elements: [el(2)] });
  const at = turnBy(30, [6000, 7000], [50000, 2000]);
  for (const r of [mergeSnapshots([{ raw: first }, { raw: second }]).raw, mergeForCompare([{ label: 'M', a: first, b: first }, { label: 'N', a: second, b: second }]).B]) {
    const g = snapshotToParsed(r, null).grids;
    assert.equal(g.length, 4);
    assert.equal(gridLabelAt(g, at[0], at[1]), 'B-2');
  }
  assert.equal(moveGrids(GRIDS, { shift: [0, 0, 0], rotDeg: 0 }), GRIDS);
  assert.equal(moveGrids(GRIDS, { shift: [10, 5, 0], rotDeg: 0 })[1].x0, 6010);
});

// one typical-floor file on three floors, one other link
const LV = [{ name: 'L01', z: 0 }, { name: 'L02', z: 4000 }, { name: 'L03', z: 8000 }, { name: 'Roof', z: 12000 },
  { lk: 'a', name: 'Typical', z: 0 }, { lk: 'b', name: 'Typical', z: 4050 }, { lk: 'c', name: 'Typical', z: 7950 }, { lk: 'd', name: 'Level 5', z: 8000 }];
const typ = (id, lk, z) => el(id, { link: `Typ.rvt : ${lk} : location`, lk, level: 'Typical', bbox: [0, 0, z, 1000, 200, z + 3000] });
const TOWER = [el(1, { level: 'L01' }), typ(2, 'a', 0), typ(3, 'b', 4050), typ(4, 'c', 7950), el(5, { link: 'Other.rvt : 9 : x', lk: 'd', level: 'Level 5' })];
test('levels: a file placed several times follows the levels of the open model, a file placed once keeps its own', () => {
  assert.deepEqual(snapshotToParsed(snap({ levels: LV, elements: TOWER }), null).elements.map((e) => e.storey), ['L01', 'L01', 'L02', 'L03', 'Level 5']);
  assert.deepEqual(snapshotToParsed(snap({ elements: TOWER }), null).elements.map((e) => e.storey), ['L01', 'Typical', 'Typical', 'Typical', 'Level 5']);
});
test('levels: nearest within 500 mm, else the one below, none under the lowest', () => {
  const host = [{ name: 'SSL', z: 3950 }, { name: 'FFL', z: 4000 }, { name: 'Ceiling', z: 4400 }];
  assert.equal(levelAt(host, 4000), 'FFL'); assert.equal(levelAt(host, 3950), 'SSL'); assert.equal(levelAt(host, 6000), 'Ceiling'); assert.equal(levelAt(host, 3000), '');
  assert.equal(hostLevelOf({ elements: TOWER, levels: LV.filter((l) => l.lk) })(TOWER[2]), ''); // no level of the open model known
});
test('levels: an old snapshot against a new one shows no change, in Compare of one and of several models', () => {
  const old = snap({ elements: TOWER.map((e) => ({ ...e })) }), now = snap({ levels: LV, grids: GRIDS, elements: TOWER.map((e) => ({ ...e })) });
  const A = snapshotToParsed(old, null, null, { other: now }), B = snapshotToParsed(now, A.origin, null, { other: old });
  assert.deepEqual(A.elements.map((e) => e.storey), B.elements.map((e) => e.storey)); // deleted elements are listed under the same level
  assert.deepEqual([...new Set(compareModels(A.elements, B.elements, { toleranceMm: 5 }).items.map((i) => i.status))], ['unchanged']);
  const m = mergeForCompare([{ label: 'Typ', a: old, b: now, onlyKey: 'typ.rvt' }, { label: 'M', a: old, b: now }]);
  const P = snapshotToParsed(m.A, null), Q = snapshotToParsed(m.B, P.origin);
  assert.deepEqual(Q.elements.map((e) => e.storey), ['L01', 'L02', 'L03', 'L01']);
  assert.deepEqual([...new Set(compareModels(P.elements, Q.elements, { toleranceMm: 5 }).items.map((i) => i.status))], ['unchanged']);
});

const mk = (cat, n, o = {}) => Array.from({ length: n }, () => ({ ifcType: cat, props: {}, ...o }));
const marked = (list) => list.filter((e) => e.st).length;
test('structure: only walls and floors of a structural model, by its name or by what is in it', () => {
  const yes = { _src: { p: { Structural: 'Yes' } } }, no = { _src: { tp: { Structural: 'No' } } };
  assert.equal(marked(markStructure([...mk('WALLS', 5), ...mk('FLOORS', 2), ...mk('WALLS', 3, no), ...mk('DOORS', 1)], 'PRJ_CST_01')), 7);
  assert.equal(marked(markStructure([...mk('WALLS', 120, yes), ...mk('FLOORS', 20, yes), ...mk('STRUCTURAL COLUMNS', 40)], 'Tower')), 140);
  // an architecture model stays as it is, whatever is in it
  assert.equal(marked(markStructure([...mk('WALLS', 120, yes), ...mk('STRUCTURAL COLUMNS', 40)], 'PRJ_ARC_01')), 0);
  assert.equal(marked(markStructure([...mk('WALLS', 50, yes), ...mk('WALLS', 60), ...mk('DOORS', 40), ...mk('STRUCTURAL COLUMNS', 20)], 'Tower')), 0);
  assert.equal(marked(markStructure([...mk('WALLS', 120), ...mk('STRUCTURAL COLUMNS', 10)], 'Tower')), 0); // no sign at all
  assert.equal(marked(markStructure(mk('WALLS', 10, yes), 'Tower')), 0);
  assert.equal(marked(markStructure([...mk('IFCWALL', 9, { props: { 'Pset_WallCommon.LoadBearing': 'True' } }), ...mk('IFCCOLUMN', 9)], 'x.ifc')), 9);
});
test('structure: tree, colours and Clash agree; a discipline the user chose stays', () => {
  const list = markStructure([...mk('WALLS', 6, { _src: { p: { Structural: 'Yes' } } }), ...mk('STRUCTURAL COLUMNS', 2)], 'Tower');
  assert.equal(splitModels(list, 'Tower')[0].disc, 'CST');
  assert.equal('st' in splitModels(list, 'Tower')[0], false);
  assert.equal(splitModels(list, 'Tower', { tower: 'ARC' })[0].disc, 'ARC');
  assert.equal(classify('WALLS', 'Basic Wall: 200', {}, true), 'struct');
  assert.equal(classify('WALLS', 'Basic Wall: 200', {}), 'arch');
  assert.deepEqual(buildIndex(list, (i) => ({ source: 'S', type: 'T', st: list[i].st })).leaves.map((l) => l.disc), ['Structure', 'Structure']);
});

/** A box of l x w x h mm, its corner at x, y, turned by deg about 0,0: as a snapshot row with a mesh. */
const block = (id, x, y, l, w, h, deg) => {
  const pts = [[x, y], [x + l, y], [x + l, y + w], [x, y + w]].map((p) => turnBy(deg, p)), x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
  const mv = Int32Array.from([0, h].flatMap((z) => pts.flatMap((p) => [Math.round(p[0] - x0), Math.round(p[1] - y0), z])));
  const mi = Uint16Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return el(id, { mv, mi, bbox: [x0, y0, 0, Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1])), h] });
};
const house = (deg, link) => Array.from({ length: 12 }, (_, i) => ({ ...block(i + 1, (i % 4) * 5000, Math.floor(i / 4) * 6000, i % 2 ? 200 : 4800, i % 2 ? 5800 : 200, 3000, deg), ...(link ? { link, lk: link } : null) }));
const angles = (elements) => [...buildingAngles(snapshotToParsed(snap({ includesMesh: true, elements }), null).elements)].map(([k, r]) => [k, r * 180 / Math.PI]);
test('turned building: its direction is found, a straight one has none', () => {
  assert.deepEqual(angles(house(0)), []);
  assert.deepEqual(angles([...house(0), block(90, 0, 0, 9000, 200, 3000, 45)]), []); // one slanting wall changes nothing
  for (const deg of [17, 30, -20, 44, 0.5]) { const a = angles(house(deg)); assert.equal(a.length, 1); assert.ok(Math.abs(a[0][1] - deg) < 0.03, `${deg}: ${a[0][1]}`); }
  assert.ok(Math.abs(angles(house(100))[0][1] - 10) < 0.03);
  // round piles have no direction, however many there are
  const pile = (id) => { const mv = [], mi = []; for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12 + 0.1; for (const z of [0, 20000]) mv.push(Math.round(500 + 500 * Math.cos(a)), Math.round(500 + 500 * Math.sin(a)), z); const p = k * 2, q = ((k + 1) % 24) * 2; mi.push(p, q, q + 1, p, q + 1, p + 1); } return el(id, { cat: 'Structural Foundations', mv: Int32Array.from(mv), mi: Uint16Array.from(mi), bbox: [0, 0, 0, 1000, 1000, 20000] }); };
  assert.ok(Math.abs(angles([...house(17), ...Array.from({ length: 60 }, (_, i) => pile(200 + i))])[0][1] - 17) < 0.03);
  assert.deepEqual(angles([...house(0), ...house(30)]), []); // two wings: neither is the direction of the building
  assert.deepEqual(angles([...house(0), ...house(30, 'Wing.rvt : 2 : x')]).map(([k]) => k), ['Wing']); // but a link has its own
});
test('turned building: an element measured along it has its real size, about the right centre', () => {
  const rot = Math.PI / 6, r = turnedRect(rot), e = block(1, 5000, 6000, 8000, 200, 3000, 30);
  for (let i = 0; i < e.mv.length; i += 3) r.add(e.mv[i] + e.bbox[0], e.mv[i + 1] + e.bbox[1]);
  const q = r.get(), c = turnBy(30, [9000, 6100]);
  assert.ok(Math.abs(q.dx - 8000) < 1.5 && Math.abs(q.dy - 200) < 1.5, JSON.stringify(q));
  assert.ok(Math.hypot(q.cx - c[0], q.cy - c[1]) < 1.5);
});
