// Model Compare - dense lattices (wire mesh fences, gratings, balusters, louvre blades) as flat panels.
// An element made of hundreds or thousands of thin bars cannot be simplified: every bar is already a 12-triangle box.
// The bars are grouped by cross-section; where a group is DENSE and lies in one PLANE it becomes a thin panel with
// the same outline, one per straight run (a fence that turns a corner gets one panel per side). Everything else stays
// exactly as modelled: kerbs, walls, posts, rails, sparse bars, and any element that is not a lattice at all
// (a floor with openings, a road or a parapet cap is one connected part, so it is never touched).
// The add-in has the same method (ProxyMesh.cs). Keep both in step. Pure functions, no DOM: tested in Node.

const MIN_PARTS = 24; // fewer separate parts than this is not a lattice
const MIN_RUN = 8; // bars needed for one panel
const CELL = 300; // mm: a panel must have a bar in (nearly) every cell of this size, so gates and gaps stay open
const MIN_FILL = 0.9;
const MAX_FLAT = 150; // mm: most a run may leave its plane

/** Connected parts of a mesh: Int32Array of part id per triangle + count. byEdge: parts that only touch at a corner stay apart. */
export function splitParts(mv, mi, byEdge = false) {
  const nV = mv.length / 3, nT = mi.length / 3;
  const key = new Map(), weld = new Int32Array(nV), R = 131072; // offsets inside +-131 m pack into one exact number
  let far = false;
  for (let i = 0; i < mv.length && !far; i++) far = mv[i] >= R || mv[i] < -R;
  for (let i = 0; i < nV; i++) {
    const x = mv[i * 3], y = mv[i * 3 + 1], z = mv[i * 3 + 2];
    const k = far ? `${x},${y},${z}` : ((x + R) * 262144 + (y + R)) * 131072 + ((z + R) >> 1);
    if (!far && ((z + R) & 1)) { const o = -k - 1; let w = key.get(o); if (w === undefined) key.set(o, w = i); weld[i] = w; continue; }
    let w = key.get(k); if (w === undefined) key.set(k, w = i);
    weld[i] = w;
  }
  const n = byEdge ? nT : nV;
  const up = new Int32Array(n); for (let i = 0; i < n; i++) up[i] = i;
  const find = (a) => { while (up[a] !== a) { up[a] = up[up[a]]; a = up[a]; } return a; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) up[a > b ? a : b] = a > b ? b : a; };
  if (byEdge) {
    const edge = new Map();
    for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
      const a = weld[mi[t * 3 + k]], b = weld[mi[t * 3 + ((k + 1) % 3)]];
      const e = a < b ? a * nV + b : b * nV + a, o = edge.get(e);
      // an edge joins triangles two by two, in file order (solid after solid): bars laid end to end share an end face
      // (4 triangles per edge) and must stay separate, or a wire running round a corner would be one bent part
      if (o === undefined || o < 0) edge.set(e, t); else { join(o, t); edge.set(e, -1); }
    }
  } else for (let t = 0; t < nT; t++) { const a = weld[mi[t * 3]]; join(a, weld[mi[t * 3 + 1]]); join(a, weld[mi[t * 3 + 2]]); }
  const id = new Map(), part = new Int32Array(nT);
  for (let t = 0; t < nT; t++) { const r = find(byEdge ? t : weld[mi[t * 3]]); let p = id.get(r); if (p === undefined) id.set(r, p = id.size); part[t] = p; }
  return { part, count: id.size };
}

/** Principal axes (unit vectors, largest spread first), mean, and spread of the points in `pts` (x y z ...). */
export function principal(pts) {
  const n = pts.length / 3, m = [0, 0, 0], c = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let i = 0; i < pts.length; i++) m[i % 3] += pts[i] / n;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i] - m[0], y = pts[i + 1] - m[1], z = pts[i + 2] - m[2];
    c[0][0] += x * x; c[0][1] += x * y; c[0][2] += x * z; c[1][1] += y * y; c[1][2] += y * z; c[2][2] += z * z;
  }
  c[1][0] = c[0][1]; c[2][0] = c[0][2]; c[2][1] = c[1][2];
  for (let sweep = 0; sweep < 32; sweep++) {
    if (Math.abs(c[0][1]) + Math.abs(c[0][2]) + Math.abs(c[1][2]) < 1e-10 * (c[0][0] + c[1][1] + c[2][2]) + 1e-30) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(c[p][q]) < 1e-30) continue;
      const th = (c[q][q] - c[p][p]) / (2 * c[p][q]), t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const co = 1 / Math.sqrt(t * t + 1), s = t * co;
      for (let k = 0; k < 3; k++) { const a = c[k][p], b = c[k][q]; c[k][p] = co * a - s * b; c[k][q] = s * a + co * b; }
      for (let k = 0; k < 3; k++) { const a = c[p][k], b = c[q][k]; c[p][k] = co * a - s * b; c[q][k] = s * a + co * b; }
      for (let k = 0; k < 3; k++) { const a = v[k][p], b = v[k][q]; v[k][p] = co * a - s * b; v[k][q] = s * a + co * b; }
    }
  }
  const o = [0, 1, 2].sort((a, b) => c[b][b] - c[a][a]);
  return { mean: m, axes: o.map((k) => [v[0][k], v[1][k], v[2][k]]), rms: o.map((k) => Math.sqrt(Math.max(0, c[k][k]) / n)) };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function extent(pts, ax) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pts.length; i += 3) { const d = pts[i] * ax[0] + pts[i + 1] * ax[1] + pts[i + 2] * ax[2]; if (d < lo) lo = d; if (d > hi) hi = d; }
  return [lo, hi];
}
/** The 6 end points of a part's own three axes: enough to describe a bar for the plane fit. */
function outline(p) {
  const out = [];
  for (let a = 0; a < 3; a++) for (const s of [-0.5, 0.5]) for (let k = 0; k < 3; k++) out.push(p.c[k] + p.ax[a][k] * p.size[a] * s);
  return out;
}
const pointsOf = (list, max) => {
  const step = max ? Math.max(1, Math.floor(list.length / max)) : 1, out = [];
  for (let i = 0; i < list.length; i += step) for (const v of list[i].out) out.push(v);
  return out;
};

/** Plane, in-plane rectangle (smallest area) and which cells of it hold a bar. */
function fitRun(list) {
  const pts = pointsOf(list), n = principal(pts).axes[2], [n0, n1] = extent(pts, n);
  let u0 = Math.abs(n[2]) < 0.9 ? [n[1], -n[0], 0] : [1, 0, 0];
  const d = dot(u0, n); u0 = u0.map((x, k) => x - n[k] * d); const l = Math.hypot(...u0); u0 = u0.map((x) => x / l);
  const w0 = [n[1] * u0[2] - n[2] * u0[1], n[2] * u0[0] - n[0] * u0[2], n[0] * u0[1] - n[1] * u0[0]];
  const some = list.length > 1500 ? pointsOf(list, 1500) : pts;
  const frame = (deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return [u0.map((x, k) => x * c + w0[k] * s), w0.map((x, k) => x * c - u0[k] * s)]; };
  const area = (deg) => { const [u, w] = frame(deg), a = extent(some, u), b = extent(some, w); return (a[1] - a[0]) * (b[1] - b[0]); };
  let best = 0, bestA = area(0); // 0 = level / upright, the usual case: another angle must be clearly better
  const tryDeg = (deg, f) => { const A = area(deg); if (A < bestA * f) { bestA = A; best = deg; } };
  for (let g = 5; g < 90; g += 5) tryDeg(g, 0.97);
  if (best) for (const st of [2, 1, 0.5, 0.2]) { const b = best; tryDeg(b - st, 0.999); tryDeg(b + st, 0.999); }
  let [u, w] = frame(best), [a0, a1] = extent(pts, u), [b0, b1] = extent(pts, w);
  if (b1 - b0 > a1 - a0) { [u, w] = [w, u]; [a0, a1, b0, b1] = [b0, b1, a0, a1]; }
  // a fence on a slope (upright bars, sloping rails) is a parallelogram: lean the rectangle when that fits better
  const lean = (k) => { const x = [0, 1, 2].map((i) => u[i] - k * w[i]), e = extent(some, x); return e[1] - e[0]; };
  let k = 0, kL = lean(0) - 20;
  for (let i = -20; i <= 20; i++) { const L = lean(i * 0.05); if (L < kL) { kL = L; k = i * 0.05; } }
  if (k) for (let st = 0.025; st > 0.0005; st /= 2) for (const q of [k - st, k + st]) { const L = lean(q); if (L < kL) { kL = L; k = q; } }
  // u: position along the panel is measured with `m` (leaning), corners are placed with `u` and `w`
  const m = [0, 1, 2].map((i) => u[i] - k * w[i]);
  if (k) [a0, a1] = extent(pts, m);
  return { n, n0, n1, u, w, m, k, a0, a1, b0, b1 };
}
function coverage(list, r) {
  const nu = Math.max(1, Math.round((r.a1 - r.a0) / CELL)), nw = Math.max(1, Math.round((r.b1 - r.b0) / CELL));
  if (nu * nw > 4e6) return null;
  const hit = new Uint8Array(nu * nw), su = (r.a1 - r.a0) / nu || 1, sw = (r.b1 - r.b0) / nw || 1;
  for (const p of list) {
    const na = Math.ceil(p.size[0] / (CELL / 2)), nb = Math.ceil(p.size[1] / (CELL / 2));
    const cu = dot(p.c, r.m), cw = dot(p.c, r.w), lu = dot(p.ax[0], r.m) * p.size[0], lw = dot(p.ax[0], r.w) * p.size[0], mu = dot(p.ax[1], r.m) * p.size[1], mw = dot(p.ax[1], r.w) * p.size[1];
    for (let i = 0; i <= na; i++) for (let j = 0; j <= nb; j++) {
      const f = i / na - 0.5, g = nb ? j / nb - 0.5 : 0;
      const x = Math.min(nu - 1, Math.max(0, Math.floor((cu + lu * f + mu * g - r.a0) / su))), y = Math.min(nw - 1, Math.max(0, Math.floor((cw + lw * f + mw * g - r.b0) / sw)));
      hit[x * nw + y] = 1;
    }
  }
  let full = 0; for (const h of hit) full += h;
  // widest stretch without any bar (a gate, a missing bay): the run is cut there
  const gap = (n, m, at) => { let g = null, run = 0; for (let i = 0; i < n; i++) { let any = false; for (let j = 0; j < m && !any; j++) any = !!hit[at(i, j)]; if (any) run = 0; else if (++run >= 2 && (!g || run > g.run)) g = { run, end: i }; } return g; };
  const gu = gap(nu, nw, (i, j) => i * nw + j), gw = gap(nw, nu, (i, j) => j * nw + i);
  return { fill: full / hit.length, cut: gu ? { ax: r.m, at: r.a0 + (gu.end + 1 - gu.run / 2) * su } : gw ? { ax: r.w, at: r.b0 + (gw.end + 1 - gw.run / 2) * sw } : null };
}

/** Best place to cut a run that is not one plane: where the two halves are flattest. */
function bestCut(list, flat) {
  const pr = principal(pointsOf(list, 3000)), ax = pr.axes[0];
  const s = list.map((p) => ({ p, d: dot(p.c, ax) })).sort((a, b) => a.d - b.d).map((x) => x.p), n = s.length;
  if (flat) return [s.slice(0, n >> 1), s.slice(n >> 1)];
  const cost = (k) => { const A = s.slice(0, k), B = s.slice(k); return principal(pointsOf(A, 300)).rms[2] * A.length + principal(pointsOf(B, 300)).rms[2] * B.length; };
  let at = n >> 1, c = Infinity;
  const test = (k) => { k = Math.max(1, Math.min(n - 1, Math.round(k))); const v = cost(k); if (v < c - 1e-9) { c = v; at = k; } };
  for (let i = 1; i < 16; i++) test((n * i) / 16);
  for (let st = n / 32; st >= 1; st /= 2) { const b = at; test(b - st); test(b + st); }
  return [s.slice(0, at), s.slice(at)];
}

/** Splits bars of one cross-section into flat, dense runs (-> panels) and the rest (-> kept). */
function runs(list, thick, panels, keep, depth = 0) {
  if (list.length < MIN_RUN || depth > 22) { for (const p of list) keep.push(p); return; }
  const r = fitRun(list), flat = r.n1 - r.n0 <= Math.max(1.5 * thick, Math.min(MAX_FLAT, 0.05 * (r.b1 - r.b0)));
  let cut = null;
  if (flat) {
    const cov = coverage(list, r);
    if (cov && !cov.cut && cov.fill >= MIN_FILL && r.b1 - r.b0 >= 3 * thick) {
      // a thin sheet in the middle of the bars, so posts and rails in front of the mesh stay visible
      r.mid = list.reduce((s, p) => s + dot(p.c, r.n), 0) / list.length;
      r.half = Math.min(25, Math.max(5, list.map((p) => p.size[1]).sort((a, b) => a - b)[list.length >> 1] / 2));
      panels.push(r);
      return;
    }
    cut = cov && cov.cut;
  }
  let A, B;
  if (cut) { A = list.filter((p) => dot(p.c, cut.ax) < cut.at); B = list.filter((p) => dot(p.c, cut.ax) >= cut.at); }
  if (!cut || !A.length || !B.length) [A, B] = bestCut(list, flat);
  // sparse bars (posts, rails) never become dense by cutting: stop early when even the average spacing is too wide
  if (flat && !cut) { let len = 0; for (const p of list) len += p.size[0] + CELL; if (len * CELL < 0.35 * (r.a1 - r.a0) * (r.b1 - r.b0)) { for (const p of list) keep.push(p); return; } }
  runs(A, thick, panels, keep, depth + 1);
  runs(B, thick, panels, keep, depth + 1);
}

/**
 * @returns null when the mesh is not a lattice (or panels would not help), otherwise
 *   { mv, mi, kept, panels }: kept parts as modelled + one thin panel (12 triangles) per run
 */
export function latticeProxy(mv, mi) {
  const nT = mi.length / 3;
  if (nT < 12 * MIN_PARTS) return null;
  let sp = splitParts(mv, mi);
  if (sp.count < MIN_PARTS && nT < 5000) return null;
  sp = splitParts(mv, mi, true); // bars that only touch at a corner are separate bars
  if (sp.count < MIN_PARTS) return null;
  const parts = Array.from({ length: sp.count }, () => ({ t: [] }));
  for (let t = 0; t < nT; t++) parts[sp.part[t]].t.push(t);
  const classes = new Map(), keep = [], panels = [];
  for (const p of parts) {
    const seen = new Set(), pts = [];
    for (const t of p.t) for (let k = 0; k < 3; k++) { const v = mi[t * 3 + k]; if (!seen.has(v)) { seen.add(v); pts.push(mv[v * 3], mv[v * 3 + 1], mv[v * 3 + 2]); } }
    const pr = principal(pts), e = pr.axes.map((a) => extent(pts, a));
    const o = [0, 1, 2].sort((a, b) => (e[b][1] - e[b][0]) - (e[a][1] - e[a][0]));
    p.ax = o.map((k) => pr.axes[k]); p.size = o.map((k) => e[k][1] - e[k][0]);
    p.c = [0, 1, 2].map((k) => o.reduce((s, q) => s + pr.axes[q][k] * (e[q][0] + e[q][1]) / 2, 0));
    p.out = outline(p);
    // cross-section class: bars of about the same width, whatever their length
    const ck = Math.round(Math.log(Math.max(2, p.size[1])) / Math.log(1.6));
    if (!classes.has(ck)) classes.set(ck, []);
    classes.get(ck).push(p);
  }
  for (const l of classes.values()) {
    if (l.length < MIN_PARTS) { for (const p of l) keep.push(p); continue; }
    runs(l, l.reduce((s, p) => Math.max(s, p.size[1]), 0), panels, keep);
  }
  if (!panels.length) return null;
  const tris = keep.reduce((s, p) => s + p.t.length, 0) + panels.length * 12;
  if (tris > nT * 0.6) return null;
  const V = [], I = [], map = new Map();
  for (const p of keep) for (const t of p.t) for (let k = 0; k < 3; k++) {
    const v = mi[t * 3 + k]; let q = map.get(v);
    if (q === undefined) { map.set(v, q = V.length / 3); V.push(mv[v * 3], mv[v * 3 + 1], mv[v * 3 + 2]); }
    I.push(q);
  }
  for (const r of panels) {
    const b = V.length / 3;
    for (const c of [r.mid - r.half, r.mid + r.half]) for (const [x, y] of [[r.a0, r.b0], [r.a1, r.b0], [r.a1, r.b1], [r.a0, r.b1]]) V.push(...[0, 1, 2].map((k) => Math.round(r.u[k] * (x + r.k * y) + r.w[k] * y + r.n[k] * c)));
    // outward faces whatever the handedness of (u, w, n)
    const cr = [r.u[1] * r.w[2] - r.u[2] * r.w[1], r.u[2] * r.w[0] - r.u[0] * r.w[2], r.u[0] * r.w[1] - r.u[1] * r.w[0]], ok = dot(cr, r.n) > 0;
    for (const f of [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]) I.push(b + f[0], b + f[ok ? 1 : 2], b + f[ok ? 2 : 1]);
  }
  return { mv: Int32Array.from(V), mi: Uint32Array.from(I), kept: keep.length, panels: panels.length };
}
