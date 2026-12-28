// Model Compare - section tool (Dalux-style): any number of cut planes along X / Y / Z or parallel to a
// clicked face, moved / rotated with a gizmo or by typing a position, plus "select inside" and
// "send the cut region to Revit" (Revit only supports a box that rotates about Z).
import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { axisOnScreen, dragAlong, turnByDrag } from './drag-axis.js';

export function createSection(ctx0) {
  let ctx = ctx0;
  const { scene, camera, renderer, controls, clip, state, $, toast, fmtNum, esc } = ctx;

  const sec = {
    planes: [],        // { id, kind, plane: THREE.Plane, enabled, handle: Object3D }
    active: null,
    showPlanes: false,
    pickingFace: false,
    mode: 'translate',
    nextId: 1
  };
  clip.user = sec.planes;

  const tc = new TransformControls(camera, renderer.domElement);
  tc.setSpace('local');
  tc.setSize(1.3);
  tc.addEventListener('dragging-changed', (e) => { controls.enabled = !e.value; });
  tc.addEventListener('objectChange', () => {
    const p = sec.active;
    if (!p) return;
    planeFromHandle(p);
    ctx.updateClipping();
    renderList(true);
  });
  tc.addEventListener('change', ctx.redraw);
  const tcHelper = tc.getHelper();
  scene.add(tcHelper);

  const Z = new THREE.Vector3(0, 0, 1);
  const updateClippingRaw = ctx.updateClipping;
  ctx = { ...ctx, updateClipping: () => { updateClippingRaw(); scheduleCaps(); updateRemoveBtn(); } };

  // ------------------------------------------------------------------ IFC <-> scene helpers
  // scene: metres, Y up (x, y, z) = IFC (X, Z, -Y) relative to the origin
  const ifcNormal = (n) => ({ x: n.x, y: -n.z, z: n.y });
  const sceneNormal = (n) => new THREE.Vector3(n.x, n.z, -n.y).normalize();
  function sceneFromMm(p) {
    const [ox, oy, oz] = ctx.sceneOrigin();
    return new THREE.Vector3(p.x / 1000 - ox, p.z / 1000 - oy, -p.y / 1000 - oz);
  }

  function planeSize() {
    const b = ctx.sceneBounds();
    return Math.max(5, b.getSize(new THREE.Vector3()).length() * 0.4);
  }

  function makeHandle(p) {
    const h = new THREE.Object3D();
    const size = planeSize();
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false })
    );
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(quad.geometry),
      new THREE.LineBasicMaterial({ color: 0x2563eb, transparent: true, opacity: 0.6 })
    );
    quad.raycast = () => {};
    edge.raycast = () => {};
    h.add(quad, edge);
    h.userData.planeId = p.id;
    scene.add(h);
    p.handle = h;
    handleFromPlane(p);
  }

  function handleFromPlane(p) {
    const h = p.handle;
    // the kept side is where normal . x + constant >= 0; the handle's +Z points to the kept side
    h.position.copy(p.plane.coplanarPoint(new THREE.Vector3()));
    if (p.anchor) h.position.copy(p.plane.projectPoint(p.anchor, new THREE.Vector3()));
    h.quaternion.setFromUnitVectors(Z, p.plane.normal);
    h.updateMatrixWorld();
  }

  function planeFromHandle(p) {
    const n = Z.clone().applyQuaternion(p.handle.quaternion).normalize();
    p.plane.setFromNormalAndCoplanarPoint(n, p.handle.position);
    p.anchor = p.handle.position.clone();
  }

  function refreshVisibility() {
    for (const p of sec.planes) p.handle.visible = sec.showPlanes && p.enabled && (p === sec.active || sec.planes.length < 4);
    const gizmo = sec.active && sec.active.enabled && (sec.showPlanes || sec.mode === 'rotate');
    if (gizmo) tc.attach(sec.active.handle); else tc.detach();
    for (const p of sec.planes) if (p.caps) p.caps.visible = p.enabled;
    updateOverlay();
    updateHint();
    tc.setMode(sec.mode);
    tc.showX = sec.mode === 'rotate';
    tc.showY = sec.mode === 'rotate';
    tc.showZ = sec.mode === 'translate';
    ctx.redraw();
  }

  // ------------------------------------------------------------------ create / edit

  function addPlane(kind, normal, point) {
    const p = {
      id: sec.nextId++,
      kind,
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal.clone().normalize(), point),
      enabled: true,
      anchor: point.clone(),
      origin0: point.clone()
    };
    sec.planes.push(p);
    makeHandle(p);
    sec.active = p;
    ctx.updateClipping();
    refreshVisibility();
    renderList();
    return p;
  }

  function addAxisPlane(axis) {
    const target = controls.target.clone();
    let n;
    if (axis === 'Z') {
      n = new THREE.Vector3(0, -1, 0); // keep what is below: a plan cut
    } else {
      const a = axis === 'X' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1); // IFC Y = -scene z
      const toCam = camera.position.clone().sub(target);
      // remove the side facing the camera, so the cut face looks at the user
      n = a.dot(toCam) > 0 ? a.negate() : a;
    }
    addPlane(axis, n, target);
  }

  function startFacePick() {
    setPicking(!sec.pickingFace);
  }

  /** Called by the viewer on a click while face picking is on. Returns true when it consumed the click. */
  function onModelClick(hit) {
    if (!sec.pickingFace) return false;
    setPicking(false);
    cutAtHit(hit);
    return true;
  }

  /** New cut parallel to the clicked face, keeping what is behind it. */
  function cutAtHit(hit) {
    if (!hit || !hit.face) {
      toast('No face under the cursor.', 'warn');
      return true;
    }
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(hit.ray.direction) > 0) n.negate(); // face normal towards the camera
    const keep = n.clone().negate();              // keep what is behind the face
    const point = hit.point.clone().addScaledVector(n, 0.002);
    const kind = Math.abs(n.y) > 0.999 ? 'Z' : Math.abs(n.x) > 0.999 ? 'X' : Math.abs(n.z) > 0.999 ? 'Y' : 'Face';
    addPlane(kind, keep, point);
    return true;
  }

  // ------------------------------------------------------------------ ignore category / file (never cut)
  function ignoreClass(cls) { clip.ignoreClasses.add(cls); afterIgnore(); toast(`${cls.replace(/^IFC/, '')} is no longer cut.`, 'info', 3000); }
  function ignoreSide(side) { clip.ignoreSides.add(side); afterIgnore(); toast(`File ${side} (${side === 'A' ? 'old' : 'new'}) is no longer cut.`, 'info', 3000); }
  function afterIgnore() { ctx.onIgnoreChange(); renderIgnores(); updateRemoveBtn(); }
  function renderIgnores() {
    const chips = [...clip.ignoreSides].map((x) => ['side', x, `File ${x}`]).concat([...clip.ignoreClasses].map((x) => ['cls', x, x.replace(/^IFC/, '')]));
    $('secIgnore').innerHTML = chips.length
      ? '<span style="font-size:11px;color:var(--muted)">Not cut:</span> ' + chips.map(([k, v, l]) => `<button class="chip" data-ik="${k}" data-iv="${esc(v)}" title="Cut it again">${esc(l)} ✕</button>`).join(' ')
      : '';
  }
  function clearIgnores() { clip.ignoreClasses.clear(); clip.ignoreSides.clear(); afterIgnore(); }

  // "Remove cut": every cut plane, the Section Box and the ignore list
  function removeAllCuts() {
    clearAll();
    clip.boxOn = false;
    $('boxOn').checked = false;
    clip.box.makeEmpty();
    for (const id of ['bx0', 'by0', 'bz0']) $(id).value = 0;
    for (const id of ['bx1', 'by1', 'bz1']) $(id).value = 1000;
    clip.ignoreClasses.clear();
    clip.ignoreSides.clear();
    ctx.onIgnoreChange();
    renderIgnores();
    ctx.updateClipping();
    updateRemoveBtn();
  }
  function updateRemoveBtn() {
    const any = sec.planes.length || clip.boxOn || (!ctx.cutsParked?.() && (clip.ignoreClasses.size || clip.ignoreSides.size));
    $('btnRemoveCut').style.display = any ? 'inline-flex' : 'none';
    ctx.onRemoveBtn?.();
  }

  function removePlane(p) {
    const i = sec.planes.indexOf(p);
    if (i < 0) return;
    sec.planes.splice(i, 1);
    if (sec.active === p) { tc.detach(); sec.active = sec.planes[sec.planes.length - 1] || null; }
    scene.remove(p.handle);
    p.handle.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    if (p.caps) { scene.remove(p.caps); p.caps.geometry.dispose(); p.caps.material.dispose(); }
    p.btn?.remove();
    hideCutMenu();
    ctx.updateClipping();
    refreshVisibility();
    renderList();
  }

  function clearAll() {
    for (const p of [...sec.planes]) removePlane(p);
  }

  function flip(p) {
    p.plane.negate();
    handleFromPlane(p);
    ctx.updateClipping();
    refreshVisibility();
    renderList();
  }

  /** Position shown to the user: IFC coordinate (mm) along the dominant axis of the plane normal. */
  function positionOf(p) {
    const n = ifcNormal(p.plane.normal);
    const m = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));
    if (m < 0.9999) {
      // tilted plane: offset (mm) along its normal from where it was created
      const off = p.plane.normal.dot(p.handle.position.clone().sub(p.origin0)) * 1000;
      return { axis: '⊥', value: off, s: 1 };
    }
    const ax = Math.abs(n.x) >= Math.abs(n.y) && Math.abs(n.x) >= Math.abs(n.z) ? 'x' : Math.abs(n.y) >= Math.abs(n.z) ? 'y' : 'z';
    const s = Math.sign(n[ax]) || 1;
    const P = ctx.sceneToMm(p.handle.position);
    const d = s * (n.x * P.x + n.y * P.y + n.z * P.z);
    return { axis: ax.toUpperCase(), value: d, s };
  }

  function setPosition(p, value) {
    const { value: d, s } = positionOf(p);
    const tMm = (value - d) * s;
    p.handle.position.addScaledVector(p.plane.normal, tMm / 1000);
    planeFromHandle(p);
    ctx.updateClipping();
    ctx.redraw();
  }

  function describe(p) {
    const n = ifcNormal(p.plane.normal);
    const tilt = p.kind === 'Face' || !(Math.abs(n.x) > 0.9999 || Math.abs(n.y) > 0.9999 || Math.abs(n.z) > 0.9999);
    const label = p.kind === 'Z' ? 'Horizontal' : p.kind === 'X' ? 'Along X' : p.kind === 'Y' ? 'Along Y' : 'Face';
    return { label: tilt && p.kind !== 'Face' ? label + ' (rotated)' : label, tilt };
  }

  // ------------------------------------------------------------------ panel

  function renderList(valuesOnly = false) {
    const host = $('secList');
    if (valuesOnly) {
      for (const p of sec.planes) {
        const inp = host.querySelector(`[data-pid="${p.id}"] input[type=number]`);
        if (inp && document.activeElement !== inp) inp.value = Math.round(positionOf(p).value);
      }
      return;
    }
    if (!sec.planes.length) {
      host.innerHTML = '<div style="color:var(--muted);font-size:11.5px;padding:2px 0">No cut planes. Add one with X / Y / Z or By face.</div>';
    } else {
      host.innerHTML = sec.planes.map((p, i) => {
        const pos = positionOf(p);
        const { label } = describe(p);
        return `<div class="secRow${p === sec.active ? ' on' : ''}" data-pid="${p.id}">
          <input type="checkbox" data-a="enable" ${p.enabled ? 'checked' : ''} title="On / off" />
          <span class="secName" data-a="activate">${i + 1}. ${esc(label)}</span>
          <span class="mono" style="font-size:11px">${pos.axis}</span>
          <input type="number" step="10" value="${Math.round(pos.value)}" title="Position in mm (IFC coordinates)" />
          <button class="btn small" data-a="flip" title="Flip the side that is kept">⇄</button>
          <button class="btn small" data-a="del" title="Delete">✕</button>
        </div>`;
      }).join('');
    }
    $('secCount').textContent = sec.planes.length ? `(${sec.planes.length})` : '';
  }

  function bindPanel() {
    $('secX').addEventListener('click', () => addAxisPlane('X'));
    $('secY').addEventListener('click', () => addAxisPlane('Y'));
    $('secZ').addEventListener('click', () => addAxisPlane('Z'));
    $('secFace').addEventListener('click', startFacePick);
    $('secClear').addEventListener('click', clearAll);
    $('secMove').addEventListener('click', () => setMode('translate'));
    $('secRotate').addEventListener('click', () => setMode('rotate'));
    $('secShow').addEventListener('change', (e) => { sec.showPlanes = e.target.checked; refreshVisibility(); });
    const host = $('secList');
    host.addEventListener('click', (e) => {
      const row = e.target.closest('[data-pid]');
      if (!row) return;
      const p = sec.planes.find((x) => x.id === Number(row.dataset.pid));
      const a = e.target.dataset.a;
      if (a === 'del') removePlane(p);
      else if (a === 'flip') flip(p);
      else if (a !== 'enable' && e.target.tagName !== 'INPUT') { sec.active = p; refreshVisibility(); renderList(); }
    });
    host.addEventListener('change', (e) => {
      const row = e.target.closest('[data-pid]');
      if (!row) return;
      const p = sec.planes.find((x) => x.id === Number(row.dataset.pid));
      if (e.target.dataset.a === 'enable') {
        p.enabled = e.target.checked;
        ctx.updateClipping();
        refreshVisibility();
      } else if (e.target.type === 'number') {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) setPosition(p, v);
      }
    });
    host.addEventListener('keydown', (e) => e.stopPropagation());
  }

  function setMode(m) {
    sec.mode = m;
    $('secMove').classList.toggle('on', m === 'translate');
    $('secRotate').classList.toggle('on', m === 'rotate');
    refreshVisibility();
  }

  // ------------------------------------------------------------------ region queries

  /** Every active clipping plane (section box + enabled cut planes). */
  function activePlanes() { return clip.planes; }

  const corners = Array.from({ length: 8 }, () => new THREE.Vector3());
  /** True when part of the box lies on the kept side of every active plane. */
  function boxTouchesRegion(box) {
    const { min, max } = box;
    let k = 0;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners[k++].set(x, y, z);
    for (const pl of activePlanes()) {
      let any = false;
      for (const c of corners) if (pl.distanceToPoint(c) >= -1e-4) { any = true; break; }
      if (!any) return false;
    }
    return true;
  }

  function selectInside() {
    if (!activePlanes().length) {
      toast('Add a cut plane or turn on the Section Box first.', 'warn');
      return;
    }
    const tmp = new THREE.Box3();
    const out = [];
    for (let i = 0; i < state.items.length; i++) {
      if (!ctx.itemDrawn(i)) continue;
      if (boxTouchesRegion(ctx.bboxMmToScene(state.items[i].bboxMm, tmp))) out.push(i);
    }
    if (!out.length) { toast('No visible elements inside the cut region.', 'warn'); return; }
    ctx.selectItems(out, out[0], {});
    toast(`${fmtNum(out.length)} visible elements inside the cut region selected.` +
      (out.length > ctx.MAX_JUMP_ITEMS ? ` Jump sends only the first ${ctx.MAX_JUMP_ITEMS}.` : ''), 'success', 5000);
  }

  /**
   * Oriented box (IFC mm, rotation about Z only) that holds the cut region. Planes square to the box are
   * exact; tilted planes cannot be expressed in Revit, so the box only bounds them.
   */
  function regionBox() {
    const cons = activePlanes().map((pl) => ({ n: ifcNormal(pl.normal), p: ctx.sceneToMm(pl.coplanarPoint(new THREE.Vector3())) }));
    if (!cons.length) return null;
    let theta = clip.boxOn ? (clip.boxRot || 0) : 0;
    if (!clip.boxOn) {
      const v = cons.find((c) => Math.abs(c.n.z) < 0.02);
      if (v) theta = Math.atan2(v.n.y, v.n.x);
    }
    theta = ((theta % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    if (theta > Math.PI / 4) theta -= Math.PI / 2;
    const c = Math.cos(theta), s = Math.sin(theta);
    const toF = (q) => ({ x: c * q.x + s * q.y, y: -s * q.x + c * q.y, z: q.z });

    const b = ctx.sceneBounds();
    const lo = { x: Infinity, y: Infinity, z: Infinity }, hi = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const q = toF(ctx.sceneToMm(new THREE.Vector3(x, y, z)));
      for (const k of ['x', 'y', 'z']) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
    }
    let tilted = 0;
    for (const con of cons) {
      const n = toF(con.n), p = toF(con.p);
      const k = ['x', 'y', 'z'].find((a) => Math.abs(n[a]) > 0.9995);
      if (!k) { tilted++; continue; }
      if (n[k] > 0) lo[k] = Math.max(lo[k], p[k]); else hi[k] = Math.min(hi[k], p[k]);
    }
    if (lo.x >= hi.x || lo.y >= hi.y || lo.z >= hi.z) return { empty: true };
    const cf = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 };
    return {
      centerMm: { x: c * cf.x - s * cf.y, y: s * cf.x + c * cf.y, z: cf.z },
      halfMm: { x: (hi.x - lo.x) / 2, y: (hi.y - lo.y) / 2, z: (hi.z - lo.z) / 2 },
      axisXDeg: theta * 180 / Math.PI,
      tilted
    };
  }

  async function sendToRevit() {
    const r = regionBox();
    if (!r) { toast('Add a cut plane or turn on the Section Box first.', 'warn'); return; }
    if (r.empty) { toast('The cut region is empty.', 'warn'); return; }
    const v = state.bridge.version || '';
    if (state.bridge.online && !(v.startsWith('2.') && Number(v.split('.')[1]) >= 1)) {
      toast('Sending a cut to Revit needs the new add-in. Close Revit, run Install-ModelCompare.bat, then reopen Revit.', 'warn', 9000);
      return;
    }
    try {
      const res = await ctx.bridgeFetch('/section', {
        section: { centerMm: r.centerMm, halfMm: r.halfMm, axisXDeg: r.axisXDeg },
        anchors: state.anchors,
        coordinateBase: state.sides.B.coordinateBase || null,
        sourceFile: state.sides.B.file?.name || ''
      });
      const extra = r.tilted ? ` ${r.tilted} tilted plane(s) cannot be shown in Revit; the box bounds them.` : '';
      toast('Revit: ' + res.message + extra, res.ok ? 'success' : 'warn', 7000);
    } catch (_) {
      toast('Cannot connect to Revit (port 48591).', 'error');
    }
  }

  // ------------------------------------------------------------------ saved views

  function serialize() {
    return sec.planes.map((p) => ({
      kind: p.kind,
      enabled: p.enabled,
      n: ifcNormal(p.plane.normal),
      p: ctx.sceneToMm(p.handle.position),
      o: ctx.sceneToMm(p.origin0)
    }));
  }
  function restore(list) {
    clearAll();
    for (const d of list || []) {
      const p = addPlane(d.kind, sceneNormal(d.n), sceneFromMm(d.p));
      if (d.o) p.origin0 = sceneFromMm(d.o);
      p.enabled = d.enabled !== false;
    }
    sec.active = null;
    ctx.updateClipping();
    refreshVisibility();
    renderList();
  }

  /** The gizmo is under the pointer or being dragged: the viewer must not treat the click as a pick. */
  function busy() { return tc.dragging || tc.axis != null; }

  function onResultsChanged() {
    // plane quads are sized from the model
    for (const p of sec.planes) {
      const size = planeSize();
      const quad = p.handle.children[0];
      quad.geometry.dispose();
      quad.geometry = new THREE.PlaneGeometry(size, size);
      const edge = p.handle.children[1];
      edge.geometry.dispose();
      edge.geometry = new THREE.EdgesGeometry(quad.geometry);
    }
  }

  // ------------------------------------------------------------------ Dalux-style direct cutting

  function setPicking(on) {
    sec.pickingFace = on;
    $('secFace').classList.toggle('on', on);
    $('btnCut').classList.toggle('on', on);
    renderer.domElement.style.cursor = on ? 'crosshair' : '';
    updateHint();
  }
  function cancelPick() { if (sec.pickingFace) { setPicking(false); return true; } return false; }

  function updateHint() {
    const h = $('cutHint');
    if (sec.pickingFace) { h.textContent = 'Click a face of the model to cut there · Esc to cancel'; h.style.display = 'block'; return; }
    if (sec.active && sec.active.enabled) {
      h.textContent = 'Press Ctrl and scroll to move the cut · drag ✂ to move · click ✂ for options';
      h.style.display = 'block';
      return;
    }
    h.style.display = 'none';
  }

  // yellow outline of everything the plane cuts through
  let capsTimer = null;
  let capsPending = false;
  const boxCaps = [];
  function scheduleCaps() {
    if (!sec.planes.length && !clip.boxOn) {
      for (const o of boxCaps) if (o.caps) o.caps.visible = false;
      return;
    }
    capsPending = true;
    if (capsTimer) return;
    capsTimer = setTimeout(() => {
      capsTimer = null;
      if (!capsPending) return;
      capsPending = false;
      for (const p of sec.planes) if (p.enabled) buildCaps(p);
      (clip.boxOn ? clip.boxPlanes : []).forEach((pl, i) => {
        const o = boxCaps[i] || (boxCaps[i] = { enabled: true });
        o.plane = pl;
        buildCaps(o);
      });
      if (!clip.boxOn) for (const o of boxCaps) if (o.caps) o.caps.visible = false;
      ctx.redraw();
    }, 60);
  }

  const tmpBox = new THREE.Box3();
  function buildCaps(p) {
    const n = p.plane.normal, c0 = p.plane.constant;
    const nx = n.x, ny = n.y, nz = n.z;
    const out = [];
    for (const side of ['A', 'B']) {
      const parsed = state.sides[side].parsed;
      if (!parsed || !parsed.batch || !parsed.itemOfElement) continue;
      const batch = parsed.batch;
      const pos = batch.geometry.attributes.position.array;
      const idx = batch.geometry.index.array;
      for (let e = 0; e < parsed.elements.length; e++) {
        const el = parsed.elements[e];
        const item = parsed.itemOfElement[e];
        if (item == null) continue;
        if (side === 'A' && state.items[item].status !== 'deleted') continue; // old-position ghosts
        if (!ctx.itemDrawn(item)) continue;
        if (ctx.isIgnored(side, state.items[item])) continue;
        if (!p.plane.intersectsBox(ctx.bboxMmToScene(el.bboxMm, tmpBox))) continue;
        // snapshot meshes are instances: local geometry + the element's offset
        const r = batch.getGeometryRangeAt(batch.getGeometryIdAt(el.instanceId));
        const end = r.indexStart + r.indexCount;
        const [ox, oy, oz] = el.off || [0, 0, 0];
        const c = c0 + nx * ox + ny * oy + nz * oz;
        const push = (x, y, z) => out.push(x + ox - nx * 0.003, y + oy - ny * 0.003, z + oz - nz * 0.003);
        for (let t = r.indexStart; t < end; t += 3) {
          const a = idx[t] * 3, b = idx[t + 1] * 3, d = idx[t + 2] * 3;
          const da = nx * pos[a] + ny * pos[a + 1] + nz * pos[a + 2] + c;
          const db = nx * pos[b] + ny * pos[b + 1] + nz * pos[b + 2] + c;
          const dd = nx * pos[d] + ny * pos[d + 1] + nz * pos[d + 2] + c;
          if ((da > 0 && db > 0 && dd > 0) || (da < 0 && db < 0 && dd < 0)) continue;
          let k = 0;
          const edge = (i, j, di, dj) => {
            if ((di > 0) === (dj > 0) || di === dj) return;
            const s = di / (di - dj);
            push(pos[i] + (pos[j] - pos[i]) * s, pos[i + 1] + (pos[j + 1] - pos[i + 1]) * s, pos[i + 2] + (pos[j + 2] - pos[i + 2]) * s);
            k++;
          };
          edge(a, b, da, db); edge(b, d, db, dd); edge(d, a, dd, da);
          if (k === 1) out.length -= 3; // touching at a vertex only
          else if (k === 3) out.length -= 3;
        }
      }
    }
    if (!p.caps) {
      const mat = new LineMaterial({ color: 0xfacc15, linewidth: 2.2, worldUnits: false, depthTest: true });
      p.caps = new LineSegments2(new LineSegmentsGeometry(), mat);
      p.caps.renderOrder = 5;
      p.caps.raycast = () => {};
      p.caps.frustumCulled = false;
      scene.add(p.caps);
    } else {
      p.caps.geometry.dispose();
      p.caps.geometry = new LineSegmentsGeometry();
    }
    if (out.length >= 6) p.caps.geometry.setPositions(new Float32Array(out));
    const quiet = !!state.focusOn; // a clicked change is shown: thin grey cut lines, so its own colours stand out
    p.caps.material.color.setHex(quiet ? 0x94a3b8 : 0xfacc15);
    p.caps.material.linewidth = quiet ? 1 : 2.2;
    p.caps.material.opacity = quiet ? 0.45 : 1;
    p.caps.material.transparent = quiet;
    p.caps.material.clippingPlanes = clip.planes.filter((pl) => pl !== p.plane);
    p.caps.material.needsUpdate = true;
    p.caps.visible = p.enabled && out.length >= 6;
  }

  /** Build the yellow outlines now (PDF pictures cannot wait for the timer) at a given picture size. */
  function flushCaps(w, h) {
    clearTimeout(capsTimer);
    capsTimer = null;
    capsPending = true;
    if (sec.planes.length || clip.boxOn) {
      for (const p of sec.planes) if (p.enabled) buildCaps(p);
      (clip.boxOn ? clip.boxPlanes : []).forEach((pl, i) => {
        const o = boxCaps[i] || (boxCaps[i] = { enabled: true });
        o.plane = pl;
        buildCaps(o);
      });
    }
    capsPending = false;
    for (const o of [...sec.planes, ...boxCaps]) if (o.caps) o.caps.material.resolution.set(w, h);
  }

  // scissors button that floats on the cut
  const v3 = new THREE.Vector3();
  function ensureButton(p) {
    if (p.btn) return p.btn;
    const b = document.createElement('button');
    b.className = 'cutBtn';
    b.title = 'Drag to move the cut · click for options';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>';
    b.addEventListener('pointerdown', (e) => startDrag(e, p));
    $('center').appendChild(b);
    p.btn = b;
    return b;
  }

  // ------------------------------------------------------------------ Section Box handles (Dalux-style)
  const FACES = [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]];
  const CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 5 16 12 9 19"/></svg>';
  const boxUi = { faces: [], move: null, rot: null };
  function boxFrame() {
    const c = clip.box.getCenter(new THREE.Vector3());
    const half = clip.box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), clip.boxRot || 0);
    return { c, half, q };
  }
  function faceDir(ax, sg, q) { const d = new THREE.Vector3(); d[ax] = sg; return d.applyQuaternion(q); }
  function makeBoxUi() {
    if (boxUi.faces.length) return;
    FACES.forEach(([ax, sg], i) => {
      const b = document.createElement('button');
      b.className = 'boxHandle';
      b.title = 'Drag to push or pull this side of the box';
      b.innerHTML = CHEVRON;
      b.addEventListener('pointerdown', (e) => dragFace(e, i));
      $('center').appendChild(b);
      boxUi.faces.push(b);
    });
    boxUi.move = document.createElement('button');
    boxUi.move.className = 'boxTool';
    boxUi.move.title = 'Drag to move the box';
    boxUi.move.textContent = '✥';
    boxUi.move.addEventListener('pointerdown', dragMove);
    boxUi.rot = document.createElement('button');
    boxUi.rot.className = 'boxTool';
    boxUi.rot.title = 'Drag around the box to turn it';
    boxUi.rot.textContent = '↻';
    boxUi.rot.addEventListener('pointerdown', dragRotate);
    $('center').append(boxUi.move, boxUi.rot);
  }
  function placeBoxUi(w, h) {
    makeBoxUi();
    const on = clip.boxOn && !clip.box.isEmpty() && !ctx.isAutoBox?.(); // the box of a clicked change follows the clicks, it has no handles
    const all = [...boxUi.faces, boxUi.move, boxUi.rot];
    if (!on) { for (const b of all) b.style.display = 'none'; return; }
    const { c, half, q } = boxFrame();
    const toScreen = (p) => { v3.copy(p).project(camera); return v3.z > 1 ? null : [(v3.x + 1) / 2 * w, (1 - v3.y) / 2 * h]; };
    const cs = toScreen(c);
    FACES.forEach(([ax, sg], i) => {
      const d = faceDir(ax, sg, q);
      const p = c.clone().addScaledVector(d, half[ax]);
      const s = toScreen(p);
      const b = boxUi.faces[i];
      if (!s || s[0] < -20 || s[1] < -20 || s[0] > w + 20 || s[1] > h + 20) { b.style.display = 'none'; return; }
      const dir = axisOnScreen(camera, p, d, w, h);
      b.style.display = 'grid';
      b.style.left = `${s[0]}px`;
      b.style.top = `${s[1]}px`;
      b.firstChild.style.transform = `rotate(${Math.atan2(dir.y, dir.x)}rad)`;
    });
    // move / rotate tools above the top-left corner
    const corner = c.clone().add(new THREE.Vector3(-half.x, half.y, -half.z).applyQuaternion(q));
    const s = toScreen(corner) || cs;
    if (!s) { boxUi.move.style.display = boxUi.rot.style.display = 'none'; return; }
    boxUi.move.style.display = boxUi.rot.style.display = 'grid';
    boxUi.move.style.left = `${s[0] - 14}px`; boxUi.move.style.top = `${s[1] - 22}px`;
    boxUi.rot.style.left = `${s[0] + 14}px`; boxUi.rot.style.top = `${s[1] - 22}px`;
  }
  function trackDrag(e, onMove) {
    e.preventDefault();
    e.stopPropagation();
    hideCutMenu();
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev) => { onMove(ev.clientX - x0, ev.clientY - y0, ev); ctx.updateClipping(); ctx.onBoxEdited?.(); updateOverlay(); };
    const up = () => { window.removeEventListener('pointermove', move); for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up); };
    window.addEventListener('pointermove', move);
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up); // cancel: a touch gesture or the system took over
  }
  function worldPerPx(at) {
    return 2 * camera.position.distanceTo(at) * Math.tan(camera.fov * Math.PI / 360) / renderer.domElement.clientHeight;
  }
  function dragFace(e, i) {
    const [ax, sg] = FACES[i];
    const { c, half, q } = boxFrame();
    const d = faceDir(ax, sg, q);
    const p = c.clone().addScaledVector(d, half[ax]);
    const axis = axisOnScreen(camera, p, d, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
    const c0 = c.clone(), h0 = half[ax];
    trackDrag(e, (dx, dy) => {
      const t = Math.max(dragAlong(axis, dx, dy), 0.05 - 2 * h0); // keep at least 5 cm
      const hNew = h0 + t / 2;
      const cNew = c0.clone().addScaledVector(d, t / 2);
      const hv = half.clone(); hv[ax] = hNew;
      clip.box.set(cNew.clone().sub(hv), cNew.clone().add(hv));
    });
  }
  function dragMove(e) {
    const { c } = boxFrame();
    const c0 = c.clone();
    const half = clip.box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const wpp = worldPerPx(c0);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    trackDrag(e, (dx, dy) => {
      const cNew = c0.clone().addScaledVector(right, dx * wpp).addScaledVector(up, -dy * wpp);
      clip.box.set(cNew.clone().sub(half), cNew.clone().add(half));
    });
  }
  function dragRotate(e) {
    const r0 = clip.boxRot || 0;
    const { c, half, q } = boxFrame();
    const knob = c.clone().add(new THREE.Vector3(-half.x, half.y, -half.z).applyQuaternion(q));
    const turned = turnByDrag(camera, c, knob, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
    trackDrag(e, (dx, dy) => {
      let r = r0 + turned(dx, dy);
      const step = Math.PI / 2;
      const snap = Math.round(r / step) * step;
      if (Math.abs(r - snap) < 0.035) r = snap; // snap to 0 / 90 / 180 deg
      clip.boxRot = r;
    });
  }

  function updateOverlay() {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    placeBoxUi(w, h);
    for (const o of boxCaps) if (o.caps) o.caps.material.resolution.set(w, h);
    for (const p of sec.planes) {
      if (p.caps) p.caps.material.resolution.set(w, h);
      const b = ensureButton(p);
      if (!p.enabled) { b.style.display = 'none'; continue; }
      v3.copy(p.handle.position).project(camera);
      const off = v3.z > 1 || Math.abs(v3.x) > 1.05 || Math.abs(v3.y) > 1.05;
      b.style.display = off ? 'none' : 'grid';
      b.style.left = `${(v3.x + 1) / 2 * w}px`;
      b.style.top = `${(1 - v3.y) / 2 * h}px`;
      b.classList.toggle('active', p === sec.active);
    }
  }

  function startDrag(e, p) {
    e.preventDefault();
    e.stopPropagation();
    hideCutMenu();
    sec.active = p;
    refreshVisibility();
    renderList();
    const start = p.handle.position.clone();
    const n = p.plane.normal.clone();
    const axis = axisOnScreen(camera, start, n, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
    const x0 = e.clientX, y0 = e.clientY;
    let moved = false;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      p.handle.position.copy(start).addScaledVector(n, dragAlong(axis, dx, dy));
      planeFromHandle(p);
      ctx.updateClipping();
      renderList(true);
      updateOverlay();
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up);
      if (!moved && ev.type === 'pointerup') showCutMenu(p);
    };
    window.addEventListener('pointermove', move);
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up);
  }

  const cutMenu = document.createElement('div');
  cutMenu.id = 'cutMenu';
  document.body.appendChild(cutMenu);
  function hideCutMenu() { cutMenu.style.display = 'none'; }
  function showCutMenu(p) {
    const r = p.btn.getBoundingClientRect();
    const items = [
      ['flip', '⇄ Flip side'],
      ['rotate', sec.mode === 'rotate' && sec.active === p ? '✓ Rotate (drag the rings)' : '⟳ Rotate'],
      ['select', '☐ Select elements inside'],
      ['revit', '➜ Send cut to Revit'],
      ['panel', '☰ Cut list / Section Box'],
      ['off', '◌ Turn off'],
      ['del', '✕ Delete cut']
    ];
    cutMenu.innerHTML = items.map(([k, l]) => `<button data-c="${k}">${l}</button>`).join('');
    cutMenu.style.display = 'block';
    cutMenu.style.left = `${Math.min(r.right + 6, window.innerWidth - 220)}px`;
    cutMenu.style.top = `${Math.min(r.top, window.innerHeight - 260)}px`;
    cutMenu.onclick = (e) => {
      const k = e.target.dataset.c;
      if (!k) return;
      hideCutMenu();
      if (k === 'flip') flip(p);
      else if (k === 'rotate') setMode(sec.mode === 'rotate' ? 'translate' : 'rotate');
      else if (k === 'select') selectInside();
      else if (k === 'revit') sendToRevit();
      else if (k === 'panel') { $('hudSection').classList.add('open'); $('btnSection').classList.add('on'); }
      else if (k === 'off') { p.enabled = false; ctx.updateClipping(); refreshVisibility(); renderList(); }
      else if (k === 'del') removePlane(p);
    };
  }
  window.addEventListener('pointerdown', (e) => { if (!cutMenu.contains(e.target)) hideCutMenu(); });

  // Ctrl + wheel moves the active cut (captured before the orbit zoom)
  $('viewport').addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !sec.active || !sec.active.enabled) return;
    e.preventDefault();
    e.stopPropagation();
    const p = sec.active;
    const step = planeSize() / 120 * (e.shiftKey ? 0.2 : 1) * (e.deltaY < 0 ? 1 : -1);
    p.handle.position.addScaledVector(p.plane.normal, step);
    planeFromHandle(p);
    ctx.updateClipping();
    renderList(true);
    updateOverlay();
  }, { capture: true, passive: false });

  $('btnRemoveCut').addEventListener('click', removeAllCuts);
  $('secIgnore').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ik]');
    if (!b) return;
    if (b.dataset.ik === 'side') clip.ignoreSides.delete(b.dataset.iv); else clip.ignoreClasses.delete(b.dataset.iv);
    afterIgnore();
  });

  $('btnCut').addEventListener('click', () => {
    if (!state.items.length) { toast('Run a compare first.', 'warn'); return; }
    setPicking(!sec.pickingFace);
  });

  bindPanel();
  setMode('translate');
  renderList();
  return { flushCaps, cutAtHit, ignoreClass, ignoreSide, removeAllCuts, updateRemoveBtn, scheduleCaps, updateOverlay, cancelPick, onModelClick, selectInside, sendToRevit, serialize, restore, busy, boxTouchesRegion, onResultsChanged, sceneFromMm, get pickingFace() { return sec.pickingFace; } };
}
