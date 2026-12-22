// node --test tests/snapshot-v2.test.mjs : format 2 written by the add-in's C# writer, and streaming of huge files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readSnapshotFile, snapshotToParsed, unpackInts, geometryReady } from '../web-ifc-assets/snapshot.js';
import { groupBuffers } from '../web-ifc-assets/lod.js';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const blobOf = (path) => new Blob([fs.readFileSync(path)]);

test('format 2 from the C# writer: types merged, shared meshes, packed meshes, header fields', async () => {
  const raw = await readSnapshotFile(blobOf(here('./fixtures/csharp-writer-v2.mcsnap.json.gz')));
  assert.equal(raw.formatVersion, 2);
  assert.equal(raw.elements.length, 6);
  assert.deepEqual(raw.skippedLinks, ['MEP.rvt : 1 : location']);
  const [e0, e1, , , e4, e5] = raw.elements;
  assert.ok(ArrayBuffer.isView(e0.mv) && e0.mv.length === 24 && e0.mi.length === 36);
  assert.equal(e1.mv, e0.mv, 'identical mesh is shared, not copied');
  assert.equal(e4.mi, e0.mi);
  assert.deepEqual([...e5.mv], [-5, 70000, 2000000, 0, 0, 0, 1, 1, 1]);
  assert.deepEqual([...e5.mi], [2, 1, 0]);
  const p = snapshotToParsed(raw, null);
  const props = (i) => p.elements[i].props || p.elements[i].psets || p.elements[i];
  const s0 = JSON.stringify(props(0)), s4 = JSON.stringify(props(4));
  assert.match(s0, /\[Type\] Width/); assert.match(s0, /100 mm/);
  assert.match(JSON.stringify(props(1)), /150 mm/);
  assert.match(s4, /Fire Rating/);
  assert.match(s0, /a\\nb \\"q\\" \\\\ é/);
});

test('unpackInts decodes negative, large and int32 extremes', () => {
  // bytes made by the C# PackInts for [-5, 70000, 2000000, 0,0,0, MaxValue, MinValue, 1] with stride 3 are checked in the C# tests;
  // here: encode in JS the same way and decode
  const vals = [-5, 70000, 2000000, 0, 0, 0, 2147483647, -2147483648, 1];
  const bytes = [];
  vals.forEach((v, i) => { let d = BigInt(v) - BigInt(i >= 3 ? vals[i - 3] : 0); let z = (d << 1n) ^ (d >> 63n); if (z < 0n) z += 1n << 64n; while (z >= 0x80n) { bytes.push(Number((z & 0x7fn) | 0x80n)); z >>= 7n; } bytes.push(Number(z)); });
  assert.deepEqual([...unpackInts(Buffer.from(bytes).toString('base64'), 3)], vals);
});

test('a snapshot larger than a JS string (old format, one line) is read element by element', { timeout: 600000 }, async () => {
  const path = '/tmp/mc-huge-v1.mcsnap.json.gz';
  const N = 34000, pad = 'x'.repeat(17000); // ~600 MB of JSON text, more than V8's ~512 MB string limit
  if (!fs.existsSync(path)) {
    const gz = zlib.createGzip({ level: 1 });
    const out = fs.createWriteStream(path);
    gz.pipe(out);
    gz.write('{"format":"mcsnap","formatVersion":1,"model":{"title":"Huge"},"links":[],"count":' + N + ',"elements":[');
    for (let i = 0; i < N; i++) {
      const e = { guid: 'g' + i, uid: 'u' + i, id: i, cat: 'Walls', bbox: [i, 0, 0, i + 1000, 1000, 3000], mv: [0, 0, 0, 1000, 0, 0, 0, 1000, 0], mi: [0, 1, 2], p: { Comments: pad, Brace: '{"]}' } };
      if (!gz.write((i ? ',' : '') + JSON.stringify(e))) await new Promise((r) => gz.once('drain', r));
    }
    gz.end(']}');
    await new Promise((r) => out.on('finish', r));
  }
  let last = 0;
  const raw = await readSnapshotFile(blobOf(path), (f) => { last = f; });
  assert.equal(raw.elements.length, N);
  assert.equal(raw.elements[N - 1].id, N - 1);
  assert.equal(raw.elements[7].p.Brace, '{"]}');
  assert.ok(ArrayBuffer.isView(raw.elements[3].mv));
  assert.equal(last, 1);
});

// a pipe: n segments around, rings along its length (Revit gives curved MEP this kind of dense mesh)
function pipe(seg, rings, r = 50, len = 3000) {
  const mv = [], mi = [];
  for (let j = 0; j <= rings; j++) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * 2 * Math.PI;
    mv.push(Math.round(len * j / rings), Math.round(r + r * Math.cos(a)), Math.round(r + r * Math.sin(a)));
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + (i + 1) % seg, c = a + seg, d = b + seg;
    mi.push(a, c, b, b, c, d);
  }
  return { mv: Int32Array.from(mv), mi: Int32Array.from(mi) };
}
const extent = (m, ax) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < m.positions.length; i += 3) { lo = Math.min(lo, m.positions[i + ax]); hi = Math.max(hi, m.positions[i + ax]); } return hi - lo; };

test('over the triangle budget meshes are simplified, never turned into boxes, and keep their shape', async () => {
  assert.equal(await geometryReady, true);
  const els = [];
  for (let k = 0; k < 40; k++) { const m = pipe(64, 120 + k); els.push({ id: k + 1, cat: 'Pipes', bbox: [k * 200, 0, 0, k * 200 + 3000, 100, 100], ...m }); }
  els.push({ id: 99, cat: 'Walls', bbox: [0, 0, 0, 1000, 1000, 1000], mv: new Int32Array([0, 0, 0, 1000, 0, 0, 0, 1000, 0]), mi: new Int32Array([0, 1, 2]) });
  const before = els.reduce((s, e) => s + e.mi.length / 3, 0);
  const budget = Math.round(before / 8);
  const p = snapshotToParsed({ model: { title: 'T' }, elements: els }, null, null, { budget });
  const lod = p.stats.lod;
  assert.equal(lod.box, 0, 'no element drawn as a box');
  assert.ok(p.elements.every((e) => e.hasMesh));
  assert.ok(lod.after <= budget, `fits the budget: ${lod.after} <= ${budget}`);
  assert.equal(lod.before, before);
  assert.ok(lod.simplified >= 30 && lod.full >= 1, JSON.stringify(lod));
  assert.deepEqual(lod.byCategory.Walls, [1, 0, 0]);
  // shape kept: same length and diameter, still many sides around (a pipe, not a flat strip)
  const e = p.elements.find((x) => x.lodGroup.simplified);
  console.log('     simplified pipe: ' + e.lodGroup.fullTris + ' -> ' + e.triCount + ' triangles; ' + JSON.stringify({ ...lod, byCategory: undefined }));
  assert.ok(Math.abs(extent(e.mesh, 0) - 3) < 0.01, 'length kept');
  assert.ok(Math.abs(extent(e.mesh, 1) - 0.1) < 0.01 && Math.abs(extent(e.mesh, 2) - 0.1) < 0.01, 'diameter kept');
  assert.ok(e.triCount >= 24 && e.triCount < e.lodGroup.fullTris);
  const around = new Set();
  for (let i = 0; i < e.mesh.positions.length; i += 3) around.add(Math.round(e.mesh.positions[i + 1] * 1000) + ',' + Math.round(e.mesh.positions[i + 2] * 1000));
  assert.ok(around.size >= 12, `still round: ${around.size} points around the pipe`);
  // full detail stays available for selected / isolated elements
  assert.equal(groupBuffers(e.lodGroup, true).indices.length, e.lodGroup.fullTris * 3);
});

test('identical meshes are stored once and drawn as instances; old files without shared arrays too', async () => {
  const m = pipe(16, 4);
  const els = [];
  for (let k = 0; k < 50; k++) els.push({ id: k + 1, cat: 'Pipes', bbox: [k * 500, 0, 0, k * 500 + 3000, 100, 100], mv: Int32Array.from(m.mv), mi: Int32Array.from(m.mi) });
  els.push({ id: 60, cat: 'Ducts', bbox: [0, 0, 0, 3000, 100, 100], mv: m.mv, mi: m.mi }); // other colour = other geometry
  const p = snapshotToParsed({ model: { title: 'T' }, elements: els }, null, null, { budget: 1e9 });
  assert.equal(p.stats.uniqueMeshes, 2);
  assert.equal(p.elements[0].mesh, p.elements[49].mesh);
  assert.notEqual(p.elements[0].mesh, p.elements[50].mesh);
  assert.ok(Math.abs(p.elements[1].off[0] - p.elements[0].off[0] - 0.5) < 1e-6, 'each instance has its own position');
});
