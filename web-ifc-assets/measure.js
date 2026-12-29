// Model Compare - Measure, point to point, in the way of Dalux: a ring with a small arrow lies on the surface at both
// points (blue = start, red = end), a green line with its length between them. A preview follows the mouse, corners and
// edges catch it, and any number of measurements stay until they are removed.
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

export const START_COLOR = 0x2563eb, END_COLOR = 0xdc2626, LINE_COLOR = 0x1b7f45, SNAP_COLOR = 0xfde047;
const SNAP_CORNER_PX = 12, SNAP_EDGE_PX = 8;

// ------------------------------------------------------------------ geometry (no 3D view needed, see tests/measure.test.mjs)

/**
 * The edges a person sees: open borders and folds of more than 20 degrees, not the diagonals of the triangles and not the
 * facets of a round pipe. Flat array of x1 y1 z1 x2 y2 z2.
 */
export function featureEdges(pos, idx, start, count) {
  const ids = new Map(), P = [], edges = new Map();
  const vert = (i) => {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const key = `${Math.round(x * 5000)},${Math.round(y * 5000)},${Math.round(z * 5000)}`; // the same corner is stored once per face
    let id = ids.get(key);
    if (id === undefined) { ids.set(key, id = P.length / 3); P.push(x, y, z); }
    return id;
  };
  for (let t = start; t + 2 < start + count; t += 3) {
    const v = [vert(idx[t]), vert(idx[t + 1]), vert(idx[t + 2])];
    if (v[0] === v[1] || v[1] === v[2] || v[2] === v[0]) continue;
    const [a, b, c] = v.map((i) => i * 3);
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz);
    if (!(l > 1e-12)) continue;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) {
      const p = v[k], q = v[(k + 1) % 3], key = p < q ? `${p}_${q}` : `${q}_${p}`, e = edges.get(key);
      if (!e) edges.set(key, { p, q, nx, ny, nz, n: 1, fold: false });
      else { e.n++; if (Math.abs(e.nx * nx + e.ny * ny + e.nz * nz) < 0.94) e.fold = true; } // Math.abs: files do not agree on which side is out
    }
  }
  const out = [];
  for (const e of edges.values()) if (e.n === 1 || e.fold) out.push(P[e.p * 3], P[e.p * 3 + 1], P[e.p * 3 + 2], P[e.q * 3], P[e.q * 3 + 1], P[e.q * 3 + 2]);
  return out;
}

/** Where a plane (n . x + c = 0) cuts the triangles: the outline that is seen on a cut. Pieces in one line are joined. */
export function cutEdges(pos, idx, start, count, n, c) {
  const segs = [];
  for (let t = start; t + 2 < start + count; t += 3) {
    const v = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3], d = v.map((i) => n[0] * pos[i] + n[1] * pos[i + 1] + n[2] * pos[i + 2] + c), pts = [];
    for (let k = 0; k < 3; k++) {
      const j = (k + 1) % 3;
      if ((d[k] > 0) === (d[j] > 0)) continue;
      const s = d[k] / (d[k] - d[j]);
      pts.push([0, 1, 2].map((q) => pos[v[k] + q] + (pos[v[j] + q] - pos[v[k] + q]) * s));
    }
    if (pts.length === 2 && Math.hypot(...pts[0].map((x, q) => x - pts[1][q])) > 1e-6) segs.push(pts);
  }
  // a flat side is made of several triangles: where they meet is no corner
  const keyOf = (p) => p.map((x) => Math.round(x * 5000)).join();
  const at = new Map();
  segs.forEach((s) => s.forEach((p) => { const k = keyOf(p); if (!at.has(k)) at.set(k, new Set()); at.get(k).add(s); }));
  const other = (s, k) => (keyOf(s[0]) === k ? 1 : 0);
  for (const [k, set] of at) {
    if (set.size !== 2) continue;
    const [s1, s2] = set, a = s1[other(s1, k)], b = s2[other(s2, k)], m = s1[1 - other(s1, k)];
    const u = a.map((x, q) => x - m[q]), w = b.map((x, q) => x - m[q]), dot = u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
    if (dot > -0.9999 * Math.hypot(...u) * Math.hypot(...w)) continue;
    const kb = keyOf(b);
    s1[0] = a; s1[1] = b; s2.dead = true;
    at.get(kb)?.delete(s2); at.get(kb)?.add(s1);
    set.clear();
  }
  return segs.filter((s) => !s.dead).flatMap((s) => [...s[0], ...s[1]]);
}

/**
 * The corner or edge near the mouse. `edges` flat array, `hit` the point on the surface, `normal` of that surface: only
 * edges of the surface under the mouse count. `toScreen(x, y, z)` gives [px, py] or null, `mouse` is [px, py].
 * Returns { point, kind: 'corner' | 'edge' | '', edge }.
 */
export function snapPoint(edges, hit, normal, toScreen, mouse, allowed = () => true) {
  let corner = null, edge = null, dc = SNAP_CORNER_PX, de = SNAP_EDGE_PX;
  const off = (i) => Math.abs((edges[i] - hit[0]) * normal[0] + (edges[i + 1] - hit[1]) * normal[1] + (edges[i + 2] - hit[2]) * normal[2]);
  for (let i = 0; i + 5 < edges.length; i += 6) {
    if (off(i) > 0.002 || off(i + 3) > 0.002) continue;
    const a = [edges[i], edges[i + 1], edges[i + 2]], b = [edges[i + 3], edges[i + 4], edges[i + 5]];
    for (const p of [a, b]) {
      const s = toScreen(...p), d = s ? Math.hypot(s[0] - mouse[0], s[1] - mouse[1]) : Infinity;
      if (d < dc && allowed(p)) { dc = d; corner = { point: p, kind: 'corner', edge: [...a, ...b] }; }
    }
    if (corner) continue;
    // the point of the edge nearest to the point under the mouse, then again in pixels
    const u = b.map((x, q) => x - a[q]), l2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
    if (!(l2 > 0)) continue;
    const t = Math.max(0, Math.min(1, ((hit[0] - a[0]) * u[0] + (hit[1] - a[1]) * u[1] + (hit[2] - a[2]) * u[2]) / l2));
    const p = a.map((x, q) => x + u[q] * t), s = toScreen(...p), d = s ? Math.hypot(s[0] - mouse[0], s[1] - mouse[1]) : Infinity;
    if (d < de && allowed(p)) { de = d; edge = { point: p, kind: 'edge', edge: [...a, ...b] }; }
  }
  return corner || edge || { point: hit, kind: '', edge: null };
}

/**
 * Is the material of an element cut open where the ray enters the visible part? `at` = distances of all hits of the ray with
 * that element, `enter` = distance to the cut. A closed shape is hit an even number of times; an odd number before the cut
 * means that the ray is inside it there, so the cut surface is what is seen.
 */
export function cutOpen(at, enter) {
  const d = [...at].sort((a, b) => a - b).filter((x, i, l) => i === 0 || x - l[i - 1] > 1e-6);
  return d.length % 2 === 0 && d.filter((x) => x < enter).length % 2 === 1;
}

/** The middle of what is visible of a line on the screen (w x h pixels), or null. */
export function labelPlace(a, b, w, h, pad = 24) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - pad], [dx, w - pad - a[0]], [-dy, a[1] - pad], [dy, h - pad - a[1]]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r);
  }
  if (t0 > t1) return null;
  const t = (t0 + t1) / 2;
  return [a[0] + dx * t, a[1] + dy * t];
}

// ------------------------------------------------------------------ 3D view

const v = new THREE.Vector3(), v2 = new THREE.Vector3(), scl = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
// `transparent` puts them in the group that is drawn after the model: without it the model is painted over them
const flat = (color) => new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide });

/**
 * @param {{ scene, camera, renderer, container: HTMLElement, redraw: () => void, fmtNum, toMm, fromMm,
 *   pick: (e: PointerEvent) => null | { point, normal, kind, edge }, busy: () => boolean, onChange: () => void }} ctx
 */
export function createMeasure(ctx) {
  const { scene, camera, renderer, container, redraw, fmtNum } = ctx;
  const canvas = renderer.domElement;
  const group = new THREE.Group();
  group.name = 'measure';
  scene.add(group);
  let list = [];        // finished: { a: {p, n}, b: {p, n} } in millimetres of the file, so they fit after the origin changes
  let views = [];       // what is drawn for them
  let start = null;     // first point of the one that is being made (scene)
  let hover = null;     // where the next click would go (scene)
  let on = false;

  // px = world size of one pixel at that depth, so the rings keep their size when zooming
  const G = {
    ring: new THREE.RingGeometry(8, 10.5, 40), ringBack: new THREE.RingGeometry(6.8, 11.7, 40),
    dot: new THREE.SphereGeometry(3.2, 16, 12), dotBack: new THREE.SphereGeometry(4.5, 16, 12),
    cone: new THREE.ConeGeometry(4, 10, 16).rotateX(-Math.PI / 2).translate(0, 0, 13), coneBack: new THREE.ConeGeometry(5.6, 13, 16).rotateX(-Math.PI / 2).translate(0, 0, 13.2)
  };
  function marker(color) {
    const at = new THREE.Vector3(), turn = new THREE.Quaternion(), g = new THREE.Group();
    for (const [geo, c, order] of [['ringBack', 0xffffff, 40], ['coneBack', 0xffffff, 40], ['ring', color, 41], ['cone', color, 41], ['dotBack', 0xffffff, 42], ['dot', color, 43]]) {
      const m = new THREE.Mesh(G[geo], flat(c));
      m.renderOrder = order;
      m.frustumCulled = false;
      m.raycast = () => {};
      m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      m.onBeforeRender = (r, s, cam) => {
        const depth = v.copy(at).applyMatrix4(cam.matrixWorldInverse).z * -1;
        const px = 2 * Math.tan((cam.fov * Math.PI) / 360) * Math.max(depth, cam.near) / (canvas.clientHeight || 1);
        m.matrixWorld.compose(at, turn, scl.setScalar(px));
      };
      g.add(m);
    }
    g.place = (p, n) => { at.copy(p); turn.setFromUnitVectors(Z, n); };
    return g;
  }
  function line(color, width, order) {
    const l = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({ color, linewidth: width, worldUnits: false, depthTest: false, depthWrite: false, transparent: true }));
    l.renderOrder = order;
    l.frustumCulled = false;
    l.raycast = () => {};
    l.visible = false;
    l.set = (a, b) => { l.geometry.dispose(); l.geometry = new LineSegmentsGeometry(); l.geometry.setPositions([a.x, a.y, a.z, b.x, b.y, b.z]); l.visible = true; };
    return l;
  }
  function label(remove) {
    const d = document.createElement('div');
    d.className = 'msLabel';
    d.innerHTML = `<span></span>${remove ? '<button type="button" title="Remove this measurement" aria-label="Remove this measurement">✕</button>' : ''}`;
    if (remove) {
      d.querySelector('button').addEventListener('click', remove);
      d.addEventListener('pointerenter', () => { hover = null; showPreview(); });
      d.addEventListener('wheel', (e) => { e.preventDefault(); canvas.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false }); // zoom goes on under it
    } else d.classList.add('live');
    container.appendChild(d);
    return d;
  }
  /** One measurement on the screen. */
  function makeView(remove) {
    const w = { a: marker(START_COLOR), b: marker(END_COLOR), back: line(0xffffff, 5, 38), line: line(LINE_COLOR, 2.6, 39), el: label(remove), p: null, q: null };
    group.add(w.a, w.b, w.back, w.line);
    return w;
  }
  function setView(w, a, b) {
    w.a.place(a.point, a.normal); w.b.place(b.point, b.normal);
    w.back.set(a.point, b.point); w.line.set(a.point, b.point);
    w.p = a.point; w.q = b.point;
    w.el.firstChild.textContent = `${fmtNum(a.point.distanceTo(b.point) * 1000)} mm`;
    w.el.title = deltas(a.point, b.point);
  }
  function dropView(w) {
    group.remove(w.a, w.b, w.back, w.line);
    for (const m of [...w.a.children, ...w.b.children]) m.material.dispose(); // the shapes are shared
    for (const l of [w.back, w.line]) { l.geometry.dispose(); l.material.dispose(); }
    w.el.remove();
  }
  const deltas = (a, b) => `ΔX ${fmtNum(Math.abs(b.x - a.x) * 1000)} · ΔY ${fmtNum(Math.abs(b.z - a.z) * 1000)} · ΔZ ${fmtNum(Math.abs(b.y - a.y) * 1000)} mm`;

  // what follows the mouse
  const live = makeView(null);
  live.a.visible = live.b.visible = false; // nothing to show until Measure is on: else both rings stand at 0,0,0 of the empty page
  const snapLine = line(SNAP_COLOR, 4, 37);
  group.add(snapLine);
  function showPreview() {
    live.a.visible = !!(start || hover);
    live.b.visible = !!(start && hover);
    live.back.visible = live.line.visible = false;
    live.p = null;
    if (start && hover) setView(live, start, hover);
    else if (start || hover) live.a.place((start || hover).point, (start || hover).normal);
    snapLine.visible = false;
    if (hover?.edge) snapLine.set(new THREE.Vector3(...hover.edge.slice(0, 3)), new THREE.Vector3(...hover.edge.slice(3)));
    redraw();
  }

  // the search under the mouse can be slow in a very large model: then it waits until the mouse rests
  let move = null, timer = 0, cost = 0;
  function look() {
    timer = 0;
    if (!on || !move) return;
    const t = performance.now();
    hover = ctx.busy() ? null : ctx.pick(move);
    cost = performance.now() - t;
    move = null;
    canvas.style.cursor = 'crosshair';
    showPreview();
    ctx.onChange();
  }
  canvas.addEventListener('pointermove', (e) => {
    if (!on || e.buttons) return;
    move = e;
    if (cost > 60) { clearTimeout(timer); timer = setTimeout(look, 120); }
    else if (!timer) timer = setTimeout(look, 16 + cost * 2);
  });
  canvas.addEventListener('pointerleave', () => { move = null; if (on && hover) { hover = null; showPreview(); } });

  function rebuild() {
    views.forEach(dropView);
    const from = (e) => ({ point: ctx.fromMm(e.p), normal: new THREE.Vector3(...e.n) });
    views = list.map((m) => { const w = makeView(() => { list = list.filter((x) => x !== m); rebuild(); ctx.onChange(true); }); setView(w, from(m.a), from(m.b)); return w; });
    redraw();
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** Labels follow the camera; called after every frame. */
  function place() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const m of [...views, live]) {
      let at = null;
      if (m.p && group.visible) {
        const a = v.copy(m.p).applyMatrix4(camera.matrixWorldInverse), b = v2.copy(m.q).applyMatrix4(camera.matrixWorldInverse), near = -camera.near;
        if (a.z < near || b.z < near) { // the part behind the camera has no place on the screen
          if (a.z > near) a.lerp(b, (a.z - near) / (a.z - b.z)); else if (b.z > near) b.lerp(a, (b.z - near) / (b.z - a.z));
          const px = (p) => { p.applyMatrix4(camera.projectionMatrix); return [(p.x + 1) / 2 * w, (1 - p.y) / 2 * h]; };
          const s = px(a), t = px(b);
          at = labelPlace(s, t, w, h);
          if (at && Math.hypot(s[0] - t[0], s[1] - t[1]) < 110) at = [at[0], Math.min(s[1], t[1]) - 34]; // short: above it, not on top of the points
        }
      }
      m.at = at;
      m.el.style.display = at ? 'block' : 'none';
      if (at) m.el.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px) translate(-50%, -50%)`;
    }
  }

  return {
    group, place,
    get on() { return on; },
    get count() { return list.length; },
    get started() { return !!start; },
    get hoverKind() { return hover?.kind || ''; },
    setOn(yes) {
      on = yes;
      start = hover = move = null;
      clearTimeout(timer); timer = 0;
      canvas.style.cursor = on ? 'crosshair' : '';
      showPreview();
    },
    /** A click in the 3D view. Returns { text } when it finished a measurement. */
    click(e) {
      const p = ctx.pick(e);
      if (!p) return null;
      if (!start) { start = p; hover = null; showPreview(); return null; }
      const a = start, out = (x) => ({ p: ctx.toMm(x.point), n: x.normal.toArray() });
      start = hover = null;
      showPreview();
      list = [...list, { a: out(a), b: out(p) }];
      rebuild();
      return { text: `${fmtNum(a.point.distanceTo(p.point) * 1000)} mm  (${deltas(a.point, p.point)})` };
    },
    /** Drops the first point when the second is not there yet. */
    cancelStart() { if (!start) return false; start = hover = null; showPreview(); return true; },
    get: () => list,
    set(l) { if (!same(l, list)) { list = l || []; rebuild(); } },
    /** The same measurements after the model was drawn again (another origin). */
    refresh(l) { list = l || []; start = hover = null; showPreview(); rebuild(); },
    clear() { list = []; start = null; showPreview(); rebuild(); },
    /** The lengths on a picture of the 3D view (they are HTML on the page). k = picture pixels per page pixel. */
    paint(c, k) {
      place();
      c.save();
      c.font = `600 ${12 * k}px "Segoe UI", Arial, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const m of views) {
        if (!m.at) continue;
        const t = m.el.firstChild.textContent, w = c.measureText(t).width + 12 * k, h = 18 * k, [x, y] = m.at.map((q) => q * k);
        c.fillStyle = '#1b7f45'; c.fillRect(x - w / 2, y - h / 2, w, h);
        c.fillStyle = '#fff'; c.fillText(t, x, y);
      }
      c.restore();
    }
  };
}
