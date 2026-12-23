// node --test tests/linkalign.test.mjs : snapshots taken with different linked models compare only the links both have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkKey, linksOf, alignLinks, snapshotToParsed, previousOf, HOST } from '../web-ifc-assets/snapshot.js';
import { compareModels } from '../web-ifc-assets/compare.js';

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

test('a snapshot with only links against a whole one: the model itself is left out, not "all deleted"', () => {
  const whole = snap(['Arch.rvt : 1 : location (1)', 'Str.rvt : 2 : location (1)'], [el(1), el(2), el(3, 'Arch.rvt : 1 : location'), el(4, 'Str.rvt : 2 : location')]);
  for (const mark of [{ skippedHost: true }, {}]) { // {} = file without the mark
    const links = { ...snap(['Arch.rvt : 1 : location (1)'], [el(3, 'Arch.rvt : 1 : location')]), ...mark };
    const al = alignLinks(whole, links);
    assert.deepEqual([[...al.skipA].sort(), al.skipB.size, al.common], [[HOST, 'str.rvt'].sort(), 0, 1]);
    assert.deepEqual(al.names.sort(), ['M', 'Str.rvt']);
    assert.equal(snapshotToParsed(whole, null, al.skipA).elements.length, 1);
    assert.equal(alignLinks(links, whole).skipB.size, 2);
  }
});

test('nothing in common is reported; an emptied model is still compared', () => {
  const host = snap([], [el(1)]), link = { ...snap(['Arch.rvt : 1 : l (1)'], [el(3, 'Arch.rvt : 1 : l')]), skippedHost: true };
  assert.equal(alignLinks(host, link).common, 0);
  assert.equal(alignLinks(host, snap([], [])).common, 1);
});

test('latest vs previous takes the version that scanned the same part', () => {
  const v = (no, links, skippedHost) => ({ no, links, skippedHost });
  const A = ['Arch.rvt : 1 : l'], S = ['Str.rvt : 2 : l'];
  assert.equal(previousOf({ versions: [v(5, A, true), v(4, [], false), v(3, S, true), v(2, ['ARCH.rvt : 9 : x (7)'], true)] }).no, 2);
  assert.equal(previousOf({ versions: [v(3, [], false), v(2, A, true), v(1, A, false)] }).no, 1);
  assert.equal(previousOf({ versions: [v(1, A, true), v(0, S, true)] }), null);
  assert.equal(previousOf({ versions: [] }), null);
});

test('an element whose GUID carries the link name in only one snapshot is the same element', () => {
  const L = 'Arch.rvt : 1 : l', L2 = 'Str.rvt : 2 : l';
  const e = (guid, uid, link) => ({ ...el(uid, link), guid, uid });
  // Arch was copied from the model itself: same UniqueIds, so the add-in made the GUIDs different in the whole scan
  const whole = snap([L + ' (2)', L2 + ' (1)'], [e('g1', 'u1'), e('g1|' + L, 'u1', L), e('g2|' + L, 'u2', L), e('g1|' + L2, 'u1', L2)]);
  const links = { ...snap([L + ' (2)', L2 + ' (1)'], [e('g1', 'u1', L), e('g2', 'u2', L), e('g1x', 'u1', L2)]), skippedHost: true };
  const al = alignLinks(whole, links), a = snapshotToParsed(whole, null, al.skipA), b = snapshotToParsed(links, a.origin, al.skipB);
  const r = compareModels(a.elements, b.elements, {});
  assert.deepEqual(r.items.map((i) => i.status), ['unchanged', 'unchanged', 'unchanged']);
  for (const i of r.items) assert.equal(a.elements[i.ia].props['Linked model'], b.elements[i.ib].props['Linked model']);
});
