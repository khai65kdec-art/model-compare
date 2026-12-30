// Original shapes on the disk (raw-pager.js): nothing may be missing when they come back, also for elements of two snapshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
// the disk is played by a Map that answers a little later
const src = 'const m=new Map();let n=0;const w=()=>new Promise(r=>setTimeout(r,2));export async function newParkKey(){await w();return "k"+(++n)}export async function parkPut(k,b,v){await w();m.set(k+b,v)}export async function parkGet(k,b){await w();return m.get(k+b)}export async function dropParked(){}';
registerHooks({ resolve: (s, c, next) => (s.endsWith('park-store.js') ? { url: 'data:text/javascript,' + encodeURIComponent(src), shortCircuit: true } : next(s, c)) });
const { pageOut, pageIn, fetchMeshes } = await import('../web-ifc-assets/raw-pager.js');
const mk = (k) => ({ mv: Float32Array.of(k, k, k), mi: Uint32Array.of(0, 1, 2) });
const pair = () => { const shared = mk(7); return { shared, A: { elements: [shared, mk(1)] }, B: { elements: [shared, mk(2)] } }; };
const whole = (raw) => raw.elements.every((e) => e.mv?.length === 3 && e.mi?.length === 3);

test('out and in again', async () => { const { A } = pair(); await pageOut(A, []); assert.equal(A.elements[1].mv, null); await pageIn(A); assert.ok(whole(A)); });
test('shared element, one side asked for', async () => { const { A, B, shared } = pair(); await pageOut(A, []); await pageOut(B, []); await pageIn(B); assert.ok(whole(B)); assert.equal(shared.mv[0], 7); });
test('asked for while it is being written', async () => { const { A, B } = pair(); await pageOut(A, []); const p = pageOut(B, []); await pageIn(B); await p; assert.ok(whole(B)); });
test('the other snapshot goes out later', async () => { const { A, B } = pair(); await pageOut(B, []); await pageIn(B); await pageOut(A, []); await pageIn(B); assert.ok(whole(B)); });
test('one shape of a shared element', async () => { const { A, B, shared } = pair(); await pageOut(A, []); await pageOut(B, []); const got = await fetchMeshes(B, [shared, B.elements[1]]); assert.equal(got.get(shared)?.mv[0], 7); assert.equal(got.get(B.elements[1]).mv[0], 2); });
