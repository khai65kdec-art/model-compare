// node --test tests/linkalign.test.mjs : snapshots taken with different linked models compare only the links both have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkKey, linksOf, alignLinks, snapshotToParsed } from '../web-ifc-assets/snapshot.js';

const el = (id, link) => ({ id, uid: 'u' + id, guid: 'g' + id + (link ? link[0] : ''), cat: 'Walls', bbox: [0, 0, 0, 1000, 1000, 3000], ...(link ? { link } : {}) });
const snap = (links, els) => ({ links, elements: els, model: { title: 'M' } });

test('linkKey ignores placement and count suffixes and case', () => {
  assert.equal(linkKey('Arch.rvt : 37 : location <Not Shared>'), 'arch.rvt');
  assert.equal(linkKey('Arch.rvt : 37 : location <Not Shared> (1234)'), 'arch.rvt');
  assert.equal(linkKey('ARCH.RVT'), 'arch.rvt');
});

test('links present in only one snapshot are left out on that side', () => {
  const A = snap(['Arch.rvt : 1 : location (2)', 'MEP.rvt : 2 : location (1)'], [el(1), el(2, 'Arch.rvt : 1 : location'), el(3, 'Arch.rvt : 1 : location'), el(4, 'MEP.rvt : 2 : location')]);
  const B = snap(['Arch.rvt : 1 : location (2)', 'Str.rvt : 9 : location (1)'], [el(1), el(2, 'Arch.rvt : 1 : location'), el(3, 'Arch.rvt : 1 : location'), el(5, 'Str.rvt : 9 : location')]);
  const al = alignLinks(A, B);
  assert.deepEqual([...al.skipA], ['mep.rvt']);
  assert.deepEqual([...al.skipB], ['str.rvt']);
  assert.deepEqual(al.names.sort(), ['MEP.rvt', 'Str.rvt']);
  const pa = snapshotToParsed(A, null, al.skipA), pb = snapshotToParsed(B, pa.origin, al.skipB);
  assert.equal(pa.elements.length, 3);
  assert.equal(pb.elements.length, 3);
});

test('same links on both sides: nothing left out; older files without a links header use element link names', () => {
  const A = snap(undefined, [el(1), el(2, 'Arch.rvt : 1 : location')]);
  const B = snap(['Arch.rvt : 1 : location (1)'], [el(1), el(2, 'Arch.rvt : 1 : location')]);
  assert.equal(linksOf(A).size, 1);
  const al = alignLinks(A, B);
  assert.equal(al.skipA.size + al.skipB.size, 0);
  assert.equal(snapshotToParsed(A, null, al.skipA).elements.length, 2);
});

test('the same link placed twice is one model', () => {
  const A = snap(['HVAC.rvt : 5 : location (3)', 'HVAC.rvt : 6 : location (3)'], [el(1, 'HVAC.rvt : 5 : location'), el(2, 'HVAC.rvt : 6 : location')]);
  const B = snap(['HVAC.rvt : 5 : location (3)'], [el(1, 'HVAC.rvt : 5 : location')]);
  const al = alignLinks(A, B);
  assert.equal(al.skipA.size + al.skipB.size, 0);
});
