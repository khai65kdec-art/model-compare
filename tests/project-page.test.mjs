// Pure helpers of the Project page.   node tests/project-page.test.mjs
import assert from 'node:assert/strict';
import { groupSnapshots } from '../web-ifc-assets/projects.js';
import { issuesByProject, activityOf, peopleOf, previousOf } from '../web-ifc-assets/project-page.js';
const snap = (pk, mk, name, takenAt, by, extra = {}) => ({ rel: `${pk}/${mk}/${takenAt}`, name: `${takenAt.replace(/\W/g, '')}.mcsnap.json.gz`, takenAt, takenBy: by, info: { projectKey: pk, projectLabel: pk, modelKey: mk, modelName: name, title: name }, ...extra });
const P = groupSnapshots([
  snap('p1', 'm1', 'ARC', '2026-12-01T08:00:00+08:00', 'an'), snap('p1', 'm1', 'ARC', '2026-12-02T08:00:00+08:00', 'An', { skippedHost: true }), snap('p1', 'm1', 'ARC', '2026-12-03T08:00:00+08:00', 'binh'),
  snap('p1', 'm2', 'Site', '2026-12-01T09:00:00+08:00', 'an'), snap('p2', 'm3', 'Site', '2026-12-01T10:00:00+08:00', 'chi')
], { projects: { p1: { people: [{ name: 'Dung', role: 'MEP' }, { name: 'AN', role: 'ARC' }] } } }, null);
const [p1, p2] = ['p1', 'p2'].map((k) => P.find((p) => p.key === k));
const iss = (no, target, more = {}) => ({ id: 'c' + no, no: String(no), num: no, title: 'T' + no, status: 'active', assignee: '', target, activity: [{ ts: '2026-12-02T01:00:00.000Z', who: 'Chi', kind: 'created' }], ...more });
const list = [iss(1, { project: 'p2', modelKey: 'm3', model: 'x' }), iss(2, { model: p1.models.find((m) => m.key === 'm1').versions[0].name }), iss(3, { model: 'ARC · 3 Dec 2026 08:00 × MEP.ifc' }), iss(4, { model: 'Site' }), iss(5, { model: 'house.ifc' }), iss(6, null), iss(7, { project: 'gone', modelKey: 'm2' }, { assignee: 'binh' })];
const { of, none } = issuesByProject(list, P);
assert.deepEqual(of.get('p1').map((c) => c.no), ['2', '3', '7']);
assert.deepEqual(of.get('p2').map((c) => c.no), ['1']);
assert.deepEqual(none.map((c) => c.no), ['4', '5', '6'], 'a model name used in two projects is not guessed');
const a = activityOf(p1, of.get('p1'));
assert.equal(a.length, 7);
assert.deepEqual(a.map((x) => Date.parse(x.ts)), a.map((x) => Date.parse(x.ts)).sort((x, y) => y - x), 'newest first across time zones');
assert.equal(a[0].what, 'Snapshot #3');
const ppl = peopleOf(p1, of.get('p1'), [{ name: 'Dung', role: 'MEP' }, { name: 'AN', role: 'ARC' }]);
assert.deepEqual(ppl.map((p) => [p.name, p.snaps, p.fix]), [['binh', 1, 1], ['AN', 3, 0], ['Chi', 0, 0], ['Dung', 0, 0]]);
assert.equal(previousOf(p1.models.find((m) => m.key === 'm1')).no, 1, 'a links-only scan is not compared with a whole one');
assert.equal(previousOf(p2.models[0]), null);
console.log('ok   project page helpers');
