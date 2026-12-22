// Shared-coordinate alignment of snapshots from different Revit files (snapshot.js alignShift, snapshotToParsed shiftMm).
import test from 'node:test';
import assert from 'node:assert/strict';
import { alignShift, snapshotToParsed } from '../web-ifc-assets/snapshot.js';

// a Revit file whose internal origin sits at `o` (shared mm) and whose axes are turned by `deg`
const place = (o, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [o[0], o[1], o[2], c, s, -s, c]; };
const toShared = (p, [ox, oy, oz, xx, xy, yx, yy]) => [ox + p[0] * xx + p[1] * yx, oy + p[0] * xy + p[1] * yy, oz + p[2]];
const fromShared = (q, [ox, oy, oz, xx, xy, yx, yy]) => { const dx = q[0] - ox, dy = q[1] - oy; return [dx * xx + dy * xy, dx * yx + dy * yy, q[2] - oz]; };

test('same project north: shift puts the point where the reference sees it, for many placements', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 200; i++) {
    const deg = rnd() * 360 - 180;
    const ref = { shared: place([rnd() * 5e7, rnd() * 5e7, rnd() * 1e5], deg) };
    const raw = { shared: place([rnd() * 5e7, rnd() * 5e7, rnd() * 1e5], deg) };
    const al = alignShift(raw, ref);
    assert.ok(Math.abs(al.rotDeg) < 1e-3, 'same rotation');
    const p = [rnd() * 1e5, rnd() * 1e5, rnd() * 3e4]; // a point in raw's internal coordinates
    const want = fromShared(toShared(p, raw.shared), ref.shared);
    const got = [p[0] + al.shift[0], p[1] + al.shift[1], p[2] + al.shift[2]];
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(got[k] - want[k]) < 1, `axis ${k}: ${got[k]} vs ${want[k]}`);
  }
});

test('different project north is reported, not hidden', () => {
  const al = alignShift({ shared: place([0, 0, 0], 35.8) }, { shared: place([0, 0, 0], 10) });
  assert.ok(Math.abs(al.rotDeg - 25.8) < 0.01, String(al.rotDeg));
});

test('older snapshots without a placement give null', () => {
  assert.equal(alignShift({}, { shared: place([0, 0, 0], 0) }), null);
  assert.equal(alignShift({ shared: place([0, 0, 0], 0) }, {}), null);
});

test('shiftMm moves bbox and drawing offset', () => {
  const snap = () => ({ format: 'mcsnap', formatVersion: 2, includesMesh: false, elements: [{ guid: 'g', id: 1, cat: 'Walls', family: 'f', type: 't', level: 'L1', bbox: [0, 0, 0, 1000, 200, 3000], p: {} }] });
  const a = snapshotToParsed(snap(), [0, 0, 0], null, {});
  const b = snapshotToParsed(snap(), [0, 0, 0], null, { shiftMm: [5000, -2000, 100] });
  assert.deepEqual(b.elements[0].bboxMm, [5000, -2000, 100, 6000, -1800, 3100]);
  assert.deepEqual(a.elements[0].bboxMm, [0, 0, 0, 1000, 200, 3000]);
});

test('parameters are built on request and behave like a plain object', () => {
  const tp = { TypeP: 'tv', 'Edited by': 'x' };
  const raw = { format: 'mcsnap', formatVersion: 2, includesMesh: false, elements: [
    { guid: 'a', id: 1, cat: 'Walls', family: 'F', type: 'T', level: 'L1', workset: 'W', link: 'LK', phase: 'New', bbox: [0, 0, 0, 1, 1, 1], p: { A: '1', 'Edited by': 'me' }, tp },
    { guid: 'b', id: 2, cat: 'Walls', family: 'F', type: 'T', level: 'L1', bbox: [0, 0, 0, 1, 1, 1], p: { A: '2' }, tp }] };
  const el = snapshotToParsed(raw, [0, 0, 0], null, {}).elements;
  assert.deepEqual(Object.keys(el[0].props), ['A', 'TypeP', 'Type', 'Family', 'Phase', 'Workset', 'Linked model']);
  assert.equal(el[0].props.A, '1'); assert.equal(el[1].props.A, '2'); assert.equal(el[0].props.A, '1');
  assert.equal(el[0].props['Edited by'], undefined);
  assert.equal(el[1].props.Type, 'T');
  el[1].props = { X: 1 }; assert.deepEqual(el[1].props, { X: 1 });
  let n = 0; for (const k in el[0].props) n++; assert.equal(n, 7);
});
