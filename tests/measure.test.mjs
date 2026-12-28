// Measure: edges that a person sees, corners and edges that catch the mouse, points on a cut.
//   node tests/measure.test.mjs
import fs from 'node:fs';
import { registerHooks } from 'node:module';
const base = new URL('../web-ifc-assets/three/', import.meta.url).href;
registerHooks({ resolve: (s, c, next) => (s === 'three' ? { url: base + 'three.module.js', format: 'module', shortCircuit: true } : s.startsWith('three/addons/') ? { url: base + 'addons/' + s.slice(13), format: 'module', shortCircuit: true } : next(s, c)) });
const { featureEdges, cutEdges, snapPoint, cutOpen, labelPlace } = await import('../web-ifc-assets/measure.js');
let bad = 0;
const check = (c, m) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); };

// a box 4 x 0.2 x 3 m, welded, and the same with own corners for every face (as snapshots and IFC files store them)
const P = [0, 0, 0, 4, 0, 0, 4, 0.2, 0, 0, 0.2, 0, 0, 0, 3, 4, 0, 3, 4, 0.2, 3, 0, 0.2, 3];
const I = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
const loose = { P: I.flatMap((i) => P.slice(i * 3, i * 3 + 3)), I: I.map((_, k) => k) };
check(featureEdges(P, I, 0, I.length).length / 6 === 12, 'a box has 12 edges, no diagonals');
check(featureEdges(loose.P, loose.I, 0, I.length).length / 6 === 12, 'also when every triangle has its own corners');
check(featureEdges(P, I.map((v, k) => (Math.floor(k / 3) % 2 && k % 3 ? I[k % 3 === 1 ? k + 1 : k - 1] : v)), 0, I.length).length / 6 === 12, 'also when the triangles do not agree on the outside');

// a round pipe: only the two end rings
const N = 32, tp = [], ti = [];
for (const x of [0, 5]) for (let k = 0; k < N; k++) tp.push(x, 0.1 * Math.cos(2 * Math.PI * k / N), 0.1 * Math.sin(2 * Math.PI * k / N));
for (let k = 0; k < N; k++) { const j = (k + 1) % N; ti.push(k, j, j + N, k, j + N, k + N); }
for (let k = 2; k < N; k++) ti.push(0, k, k - 1, N, N + k - 1, N + k);
const te = featureEdges(tp, ti, 0, ti.length);
check(te.length / 6 === 2 * N && te.every((v, i) => i % 3 || v === 0 || v === 5), 'a pipe has its end rings, no lines along it');

// a cut through the wall: a rectangle with 4 sides although every side is made of two triangles
const c = cutEdges(P, I, 0, I.length, [0, 0, -1], 1.37);
check(c.length / 6 === 4, `the cut of a wall has 4 sides (${c.length / 6})`);
check(c.every((v, i) => i % 3 !== 2 || Math.abs(v - 1.37) < 1e-9), 'they lie on the cut');

// snapping: looking straight at the big face, 100 px per metre
const scr = (x, y, z) => [x * 100, 300 - z * 100], E = featureEdges(P, I, 0, I.length), at = (x, z) => snapPoint(E, [x, 0, z], [0, -1, 0], scr, scr(x, 0, z));
check(at(3.93, 2.95).kind === 'corner' && at(3.93, 2.95).point.join() === '4,0,3', 'near a corner: the corner');
check(at(2, 2.95).kind === 'edge' && at(2, 2.95).point.join() === '2,0,3', 'near an edge: the edge');
check(at(2, 1.5).kind === '' && at(2, 1.5).point.join() === '2,0,1.5', 'in the middle: the surface');
check(at(2, 1.5).point && snapPoint(E, [3.95, 0, 2.95], [0, -1, 0], scr, scr(3.95, 0, 2.95), () => false).kind === '', 'what is cut away does not catch');
check(snapPoint(E, [3.95, 0.1, 2.95], [0, -1, 0], scr, scr(3.95, 0, 2.95)).kind === '', 'edges of another surface do not catch');

check(cutOpen([2, 4], 3) && !cutOpen([2, 4], 1) && !cutOpen([2, 4], 5), 'inside a closed shape at the cut');
check(!cutOpen([2], 3), 'terrain is no closed shape: never filled');
check(cutOpen([2, 2.0000001, 4], 3), 'a ray through the diagonal of a face counts once');

check(labelPlace([100, 100], [300, 100], 800, 600).join() === '200,100', 'label in the middle');
check(labelPlace([400, 300], [5000, 300], 800, 600)[0] < 800, 'end outside the screen: label on the visible part');
check(labelPlace([-50, -50], [-90, 700], 800, 600) === null, 'nothing visible: no label');
if (bad) { console.log(bad + ' FAILED'); process.exit(1); }
console.log('all good');
