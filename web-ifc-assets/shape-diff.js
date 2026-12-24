// Model Compare - how far apart are two shapes? (pure functions, no DOM; tested in Node)
// A box, an area and a volume stay the same when an opening is moved inside a wall. This measures the shapes themselves:
// the largest distance from a point on one surface to the other surface. It does not depend on how the surfaces are cut
// into triangles, so the same wall triangulated in another way gives 0.

const DIRS = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];

/** Same arrays (or the same numbers in them). */
function sameInts(a, b) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Triangles in millimetres, 9 numbers each. shape = { v: vertices, i: indices, off: [x, y, z] mm, k: mm per unit } */
function triangles(s) {
  const n = Math.floor(s.i.length / 3), out = new Float64Array(n * 9), k = s.k || 1, [ox, oy, oz] = s.off;
  for (let t = 0; t < n * 3; t++) {
    const p = s.i[t] * 3, o = t * 3;
    out[o] = s.v[p] * k + ox; out[o + 1] = s.v[p + 1] * k + oy; out[o + 2] = s.v[p + 2] * k + oz;
  }
  return out;
}

/** One text per triangle, the same whatever corner it starts from. Rounded to 1 mm: only used to leave out equal triangles. */
function keysOf(T) {
  const out = new Array(T.length / 9);
  for (let t = 0; t < out.length; t++) {
    const c = [0, 3, 6].map((d) => `${Math.round(T[t * 9 + d])},${Math.round(T[t * 9 + d + 1])},${Math.round(T[t * 9 + d + 2])}`).sort();
    out[t] = c.join(';');
  }
  return out;
}

/** Squared distance from a point to triangle t of T (Ericson, Real-Time Collision Detection 5.1.5). */
function dist2(px, py, pz, T, o) {
  const ax = T[o], ay = T[o + 1], az = T[o + 2];
  const abx = T[o + 3] - ax, aby = T[o + 4] - ay, abz = T[o + 5] - az, acx = T[o + 6] - ax, acy = T[o + 7] - ay, acz = T[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let v = 0, w = 0;
  if (!(d1 <= 0 && d2 <= 0)) {
    const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) v = 1;
    else if (d6 >= 0 && d5 <= d6) w = 1;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6);
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { w = (d4 - d3) / (d4 - d3 + d5 - d6); v = 1 - w; }
    else { const s = va + vb + vc; if (s > 0) { v = vb / s; w = vc / s; } }
  }
  const x = apx - v * abx - w * acx, y = apy - v * aby - w * acy, z = apz - v * abz - w * acz;
  return x * x + y * y + z * z;
}

/** Boxes of triangles sorted into a tree: the nearest triangle is found without looking at all of them. */
function makeTree(T) {
  const n = T.length / 9, order = Uint32Array.from({ length: n }, (_, i) => i), nodes = [];
  const lo = (t, a) => Math.min(T[t * 9 + a], T[t * 9 + a + 3], T[t * 9 + a + 6]), hi = (t, a) => Math.max(T[t * 9 + a], T[t * 9 + a + 3], T[t * 9 + a + 6]);
  const build = (s, e) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = s; k < e; k++) for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], lo(order[k], a)); b[a + 3] = Math.max(b[a + 3], hi(order[k], a)); }
    const id = nodes.push({ b, s, e, l: -1, r: -1 }) - 1;
    if (e - s > 6) {
      const d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], a = DIRS.map((x) => x[0]).sort((x, y) => d[y] - d[x])[0];
      const part = order.subarray(s, e).sort((x, y) => lo(x, a) + hi(x, a) - lo(y, a) - hi(y, a));
      const m = s + (part.length >> 1);
      nodes[id].l = build(s, m); nodes[id].r = build(m, e);
    }
    return id;
  };
  build(0, n);
  return { T, order, nodes };
}
const boxDist2 = (b, x, y, z) => {
  const dx = Math.max(b[0] - x, 0, x - b[3]), dy = Math.max(b[1] - y, 0, y - b[4]), dz = Math.max(b[2] - z, 0, z - b[5]);
  return dx * dx + dy * dy + dz * dz;
};
/** Squared distance to the nearest triangle, or any smaller-or-equal value than `enough` as soon as one is found. */
function nearest2(tree, x, y, z, enough) {
  const { T, order, nodes } = tree, stack = [0];
  let best = Infinity;
  while (stack.length) {
    const nd = nodes[stack.pop()];
    if (boxDist2(nd.b, x, y, z) >= best) continue;
    if (nd.l < 0) {
      for (let k = nd.s; k < nd.e; k++) { const d = dist2(x, y, z, T, order[k] * 9); if (d < best) { best = d; if (best <= enough) return best; } }
      continue;
    }
    const dl = boxDist2(nodes[nd.l].b, x, y, z), dr = boxDist2(nodes[nd.r].b, x, y, z);
    if (dl < dr) stack.push(nd.r, nd.l); else stack.push(nd.l, nd.r);
  }
  return best;
}

const MAX_SAMPLES = 6000; // per side; a shape with more changed triangles is looked at in even steps
/** Corners, middles of the sides and the centre: the middle of a reveal is what tells a moved opening from a flat wall. */
function farthest(T, only, tree, best) {
  const step = Math.max(1, Math.ceil((only.length * 7) / MAX_SAMPLES));
  for (let q = 0; q < only.length; q += step) {
    const o = only[q] * 9;
    for (let s = 0; s < 7; s++) {
      const [a, b, c] = s < 3 ? [s === 0, s === 1, s === 2] : s < 6 ? [s !== 3 && 0.5, s !== 4 && 0.5, s !== 5 && 0.5] : [1 / 3, 1 / 3, 1 / 3];
      const d = nearest2(tree, T[o] * a + T[o + 3] * b + T[o + 6] * c, T[o + 1] * a + T[o + 4] * b + T[o + 7] * c, T[o + 2] * a + T[o + 5] * b + T[o + 8] * c, best);
      if (d > best) best = d;
    }
  }
  return best;
}

/**
 * Largest distance (mm) between two shapes in the same coordinates; anything under `ignoreMm` is reported as 0.
 * shape = { v, i, off: [x, y, z] mm, k: mm per unit of v }
 */
export function shapeDistance(a, b, ignoreMm = 1) {
  const near = Math.max(Math.abs(a.off[0] - b.off[0]), Math.abs(a.off[1] - b.off[1]), Math.abs(a.off[2] - b.off[2])) <= ignoreMm;
  if (near && (a.k || 1) === (b.k || 1) && sameInts(a.v, b.v) && sameInts(a.i, b.i)) return 0;
  const TA = triangles(a), TB = triangles(b);
  if (!TA.length || !TB.length) return 0;
  const ka = keysOf(TA), kb = keysOf(TB), inA = new Set(ka), inB = new Set(kb), onlyA = [], onlyB = [];
  ka.forEach((k, t) => { if (!inB.has(k)) onlyA.push(t); });
  kb.forEach((k, t) => { if (!inA.has(k)) onlyB.push(t); });
  let best = ignoreMm * ignoreMm;
  if (onlyA.length) best = farthest(TA, onlyA, makeTree(TB), best);
  if (onlyB.length) best = farthest(TB, onlyB, makeTree(TA), best);
  return best > ignoreMm * ignoreMm ? Math.sqrt(best) : 0;
}
