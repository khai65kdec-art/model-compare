// Tests for snapshot files: reading, conversion to elements and comparison.
//   node --test tests/
// No Revit needed: snapshots are built here from plain objects, plus one file written by the real C# writer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readSnapshotFile, snapshotToParsed, fmtTaken } from '../web-ifc-assets/snapshot.js';
import { compareModels } from '../web-ifc-assets/compare.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const blob = (obj, gz = true) => new Blob([gz ? zlib.gzipSync(JSON.stringify(obj)) : JSON.stringify(obj)]);
const header = (extra = {}) => ({ format: 'mcsnap', formatVersion: 1, addinVersion: '2.6.0', revitVersion: '2026', model: { title: 'T' }, takenAt: '2026-12-19T09:00:00+08:00', takenBy: 't', trigger: 'manual', note: '', units: 'mm', space: 'revit-internal', ...extra });
const wall = (i, over = {}) => ({ guid: `W${String(i).padStart(21, '0')}`, uid: `uid-w-${i}`, id: 1000 + i, cat: 'Walls', family: 'Basic Wall', type: 'Ext 200', level: 'L01', bbox: [i * 1000, 0, 0, i * 1000 + 200, 5000, 3000], vol: 3, area: 15, p: { Mark: `W-${i}` }, ...over });
const load = async (els, extra) => snapshotToParsed(await readSnapshotFile(blob({ ...header(extra), elements: els })), null);
const pair = async (a, b) => {
  const pa = await load(a);
  const rawB = await readSnapshotFile(blob({ ...header(), elements: b }));
  return { pa, pb: snapshotToParsed(rawB, pa.origin) };
};
const cmp = async (a, b, opts = {}) => {
  const { pa, pb } = await pair(a, b);
  return compareModels(pa.elements, pb.elements, { toleranceMm: 5, exclude: [], ...opts });
};
const statusOf = (res, guid) => res.items.find((i) => i.guid === guid)?.status;

test('reads gzip and plain JSON, rejects other files', async () => {
  const els = [wall(1)];
  assert.equal((await readSnapshotFile(blob({ ...header(), elements: els }, true))).elements.length, 1);
  assert.equal((await readSnapshotFile(blob({ ...header(), elements: els }, false))).elements.length, 1);
  await assert.rejects(readSnapshotFile(blob({ hello: 1 })), /Not a Model Compare snapshot/);
  await assert.rejects(readSnapshotFile(blob({ ...header({ formatVersion: 9 }), elements: [] })), /newer add-in/);
  await assert.rejects(readSnapshotFile(new Blob(['not json at all'])), /not a valid snapshot/);
});

test('file written by the C# writer is read (escapes, mesh, link element)', async () => {
  const raw = await readSnapshotFile(new Blob([fs.readFileSync(path.join(here, 'fixtures/csharp-writer.mcsnap.json.gz'))]));
  assert.equal(raw.model.title, 'A/B "Model" 01');
  assert.match(raw.note, /caf\u00e9 \\ "quoted"\nline2\ttab/);
  assert.equal(raw.elements.length, 3);
  assert.equal(raw.elements[0].p.Mark, 'A "1"');
  assert.equal(raw.elements[0].p.Comments, 'line1\nline2');
  assert.equal(raw.elements[2].link, 'Link A');
  const p = snapshotToParsed(raw, null);
  assert.equal(p.elements[0].hasMesh, true);
  assert.equal(p.elements[1].hasMesh, false);
  assert.equal(p.elements[2].props['Linked model'], 'Link A');
  assert.equal(p.elements[2].lk, 'lk-1');
  assert.equal(p.stats.meshes, 1);
});

test('finds moved, parameter-changed, deleted and added elements and nothing else', async () => {
  const a = [wall(1), wall(2), wall(3), wall(4)];
  const b = [wall(1), wall(2, { bbox: [2000 + 500, 0, 0, 2700, 5000, 3000] }), wall(3, { p: { Mark: 'W-3x' } }), wall(5)];
  const res = await cmp(a, b);
  assert.equal(statusOf(res, wall(1).guid), 'unchanged');
  assert.equal(statusOf(res, wall(2).guid), 'mod_geom');
  assert.equal(statusOf(res, wall(3).guid), 'mod_param');
  assert.equal(statusOf(res, wall(4).guid), 'deleted');
  assert.equal(statusOf(res, wall(5).guid), 'added');
  assert.deepEqual(res.items.find((i) => i.guid === wall(3).guid).changedKeys, ['Mark']);
  assert.equal(res.items.find((i) => i.guid === wall(2).guid).deltaMm.dist, 500);
});

test('tolerance: a 3 mm move is ignored at 5 mm, found at 1 mm', async () => {
  const a = [wall(1)];
  const b = [wall(1, { bbox: [1003, 0, 0, 1203, 5000, 3000] })];
  assert.equal(statusOf(await cmp(a, b, { toleranceMm: 5 }), wall(1).guid), 'unchanged');
  assert.equal(statusOf(await cmp(a, b, { toleranceMm: 1 }), wall(1).guid), 'mod_geom');
});

test('volume or area change alone is a geometry change', async () => {
  const res = await cmp([wall(1)], [wall(1, { vol: 3.5 })]);
  assert.equal(statusOf(res, wall(1).guid), 'mod_geom');
  assert.ok(res.items[0].geomReasons.includes('volume'));
});

test('"Edited by" bookkeeping is ignored, real parameters are not', async () => {
  const a = [wall(1, { p: { Mark: 'x', 'Edited by': 'anna' } })];
  assert.equal(statusOf(await cmp(a, [wall(1, { p: { Mark: 'x', 'Edited by': 'bob' } })]), wall(1).guid), 'unchanged');
  assert.equal(statusOf(await cmp(a, [wall(1, { p: { Mark: 'y', 'Edited by': 'bob' } })]), wall(1).guid), 'mod_param');
});

test('numbers written differently are equal, units text compared as text', async () => {
  const a = [wall(1, { p: { Length: '3070', Width: '200 mm' } })];
  assert.equal(statusOf(await cmp(a, [wall(1, { p: { Length: '3070.0000001', Width: '200 mm' } })]), wall(1).guid), 'unchanged');
  assert.equal(statusOf(await cmp(a, [wall(1, { p: { Length: '3070', Width: '250 mm' } })]), wall(1).guid), 'mod_param');
});

test('same UniqueId on two different elements does not break anything', async () => {
  const a = [wall(1, { uid: 'dup' }), wall(2, { uid: 'dup' })];
  const b = [wall(1, { uid: 'dup' }), wall(2, { uid: 'dup', p: { Mark: 'new' } })];
  const res = await cmp(a, b);
  assert.equal(res.items.length, 2);
  assert.equal(statusOf(res, wall(2).guid), 'mod_param');
});

test('duplicate GlobalId inside one snapshot: first wins, duplicates are counted', async () => {
  const a = [wall(1), wall(1, { uid: 'other', id: 9 })];
  const res = await cmp(a, [wall(1)]);
  assert.equal(res.items.length, 1);
  assert.equal(res.duplicates.A, 1);
  assert.equal(res.duplicates.B, 0);
});

test('elements without GlobalId get a stable key from UniqueId', async () => {
  const noGuid = (i) => wall(i, { guid: '' });
  const res = await cmp([noGuid(1)], [noGuid(1)]);
  assert.equal(res.items[0].status, 'unchanged');
  assert.match(res.items[0].guid, /^NO_GUID_uid-w-1$/);
});

test('same link placed twice (guid|link suffix) compares per instance', async () => {
  const mk = (n) => [wall(1, { guid: 'LNK', link: 'L1', lk: 'a' }), wall(1, { guid: 'LNK|L2', link: 'L2', lk: 'b', bbox: [0, 0, 0, 200, 5000, n] })];
  const res = await cmp(mk(3000), mk(3600));
  assert.equal(statusOf(res, 'LNK'), 'unchanged');
  assert.equal(statusOf(res, 'LNK|L2'), 'mod_geom');
});

test('mesh: scene coordinates, flat normals, winding and index range', async () => {
  // triangle in the XZ plane (world mm), box min at (1000, 2000, 3000)
  const el = wall(1, { bbox: [1000, 2000, 3000, 2000, 2000, 4000], mv: [0, 0, 0, 1000, 0, 0, 1000, 0, 1000], mi: [0, 1, 2] });
  const p = await load([el]);
  const e = p.elements[0];
  assert.equal(e.hasMesh, true);
  assert.equal(e.positions.length, 9);
  assert.equal(e.indices.length, 3);
  // origin comes from the element (rounded to 100 m): scene = (X, Z, -Y) / 1000 - origin
  const [ox, oy, oz] = p.origin;
  const exp = [[1, 3, -2], [2, 3, -2], [2, 4, -2]].map(([x, y, z]) => [x - ox, y - oy, z - oz]);
  for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) assert.ok(Math.abs(e.positions[k * 3 + a] - exp[k][a]) < 1e-3, `vertex ${k} axis ${a}`);
  // world normal of (1,0,0)x(1,0,1) path is -Y -> scene +Z: (u=(1,0,0), v=(1,1,0) in scene) -> n = (0,0,1)
  assert.deepEqual([e.normals[0], e.normals[1], e.normals[2]], [0, 0, 127]);
  assert.ok(Array.from(e.indices).every((i) => i < e.positions.length / 3));
});

test('bad mesh data falls back to a box; thin elements are given thickness', async () => {
  const bad = [
    wall(1, { mv: [0, 0, 0], mi: [0, 1, 2] }),              // index out of range
    wall(2, { mv: [0, 0, 0, 1, 1, 1], mi: [0, 1] }),         // not a multiple of 3
    wall(3, { mv: 'nope', mi: [0, 1, 2] }),                  // wrong type
    wall(4, { bbox: [0, 0, 0, 0, 0, 0] })                    // zero-size box
  ];
  const p = await load(bad);
  assert.deepEqual(p.elements.map((e) => e.hasMesh), [false, false, false, false]);
  for (const e of p.elements) assert.equal(e.positions.length, 72);
  const z = p.elements[3];
  const xs = Array.from({ length: 24 }, (_, i) => z.positions[i * 3]);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 0.019, 'drawn at least 20 mm thick');
  assert.deepEqual(z.bboxMm, [0, 0, 0, 0, 0, 0], 'stored box stays exact');
});

test('elements without a usable box are skipped; empty snapshot is fine', async () => {
  const p = await load([wall(1), { ...wall(2), bbox: null }, { ...wall(3), bbox: [1, 2, 3] }]);
  assert.equal(p.elements.length, 1);
  const empty = await load([]);
  assert.equal(empty.elements.length, 0);
  assert.deepEqual(empty.origin, [0, 0, 0]);
  const res = compareModels(empty.elements, empty.elements, {});
  assert.equal(res.items.length, 0);
});

test('A and B share one scene origin even when the model is far from 0,0,0', async () => {
  const far = (n) => wall(1, { bbox: [13_000_000, 33_000_000, 0, 13_000_200, 33_005_000, n] });
  const { pa, pb } = await pair([far(3000)], [far(3000)]);
  assert.deepEqual(pa.origin, pb.origin);
  assert.ok(Math.abs(pa.origin[0]) >= 12900, 'origin moved near the model');
  assert.ok(Math.max(...pa.elements[0].positions.map(Math.abs)) < 100, 'vertices are small numbers');
  assert.equal(compareModels(pa.elements, pb.elements, {}).items[0].status, 'unchanged');
});

test('snapshot against IFC-style data: geometry comparison can be switched off', async () => {
  const a = [wall(1)];
  const b = [wall(1, { bbox: [900, 0, 0, 1100, 5000, 3000], vol: 9 })];
  const { pa, pb } = await pair(a, b);
  assert.equal(compareModels(pa.elements, pb.elements, { skipGeometry: true }).items[0].status, 'unchanged');
  assert.equal(compareModels(pa.elements, pb.elements, {}).items[0].status, 'mod_geom');
});

test('storeys, names, categories come through; dates are shown as written', async () => {
  const p = await load([wall(1, { level: 'L02' }), wall(2, { level: '' })]);
  assert.equal(p.elements[0].storey, 'L02');
  assert.equal(p.elements[1].storey, '(No storey)');
  assert.equal(p.elements[0].name, 'Basic Wall: Ext 200');
  assert.equal(p.elements[0].ifcType, 'WALLS');
  assert.equal(p.elements[0].tag, '1001');
  assert.equal(fmtTaken('2026-12-19T09:05:00+08:00'), '19 Dec 2026 09:05');
  assert.equal(fmtTaken(''), '');
});

test('large snapshot: 20 000 elements with meshes converts and compares quickly', async () => {
  const els = [];
  for (let i = 0; i < 20000; i++) {
    els.push(wall(i, { mv: [0, 0, 0, 200, 0, 0, 200, 0, 3000, 0, 0, 3000], mi: [0, 1, 2, 0, 2, 3], bbox: [(i % 200) * 1000, Math.floor(i / 200) * 6000, 0, (i % 200) * 1000 + 200, Math.floor(i / 200) * 6000 + 5000, 3000] }));
  }
  const t0 = performance.now();
  const { pa, pb } = await pair(els, els.map((e, i) => (i === 7 ? { ...e, p: { Mark: 'changed' } } : e)));
  const res = compareModels(pa.elements, pb.elements, { toleranceMm: 5, exclude: [] });
  const ms = performance.now() - t0;
  assert.equal(res.items.filter((i) => i.status !== 'unchanged').length, 1);
  assert.ok(ms < 20000, `took ${ms.toFixed(0)} ms`);
  console.log(`  20 000 elements: ${ms.toFixed(0)} ms`);
});

test('CAD import categories (*.dwg) are not drawn or compared', async () => {
  const p = await load([wall(1, { guid: 'W1' }), wall(2, { guid: 'CAD1', cat: 'plan.dwg', bbox: [0, 0, 0, 900000, 900000, 900000] })]);
  assert.equal(p.elements.length, 1);
});
