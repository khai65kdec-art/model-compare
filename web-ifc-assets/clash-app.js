// Model Compare - Clash page: load the IFC of each discipline (ARC, MEP, CST), run clash tests in a worker,
// review the clashes grouped like "smart issues", keep status / comments between runs, jump to Revit, report.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { anchorsOfModels } from './compare.js';
import { parseIgnore } from './clash-engine.js';
import { modelKey, shortNames, goneClashes } from './clash-models.js';
import { placementIn, placeElements, sameModel } from './snapshot.js';
import { createRecordStore } from './record-store.js';
import { newParkKey, parkArrays, loadParked, dropParked } from './park-store.js';
import { BRIDGE, bridgeHeaders, askBridgeCode } from './bridge.js';
import { initLayout } from './layout.js';
import { buildXlsx, fileStamp } from './xlsx.js';
import { withFont } from './pdf-font.js';
import { gridLabelAt, moveGrids } from './grid-label.js';
import { createComments, createIssueUi, injectCommentCss, barHtml, bindBar, itemHtml, threadsText, issueRows, readView } from './comments.js';
import { initMenus } from './menus.js';
import { axisOnScreen, dragAlong } from './drag-axis.js';
import { finder } from './text-find.js';
import { openHelp } from './help.js';
import { chipClick, CHIP_HELP } from './chips.js';
import { DETAIL_LEVELS } from './detail-level.js';
import { addLevel } from './level-batch.js';

const DISCS = ['ARC', 'CST', 'MEP', 'Other'];
const STATUSES = ['New', 'Active', 'Approved', 'Resolved'];
const KINDS = ['Hard', 'Penetration', 'Clearance'];
const KIND_HELP = {
  Hard: 'Elements cut into each other',
  Penetration: 'Duct / pipe / tray passes through a wall or slab: needs an opening or sleeve',
  Clearance: 'Closer than the required clearance'
};
const TESTS_KEY = 'mc.clash.tests.v1';
const DB_KEY = 'mc.clash.db.v1';
const LEVEL_KEY = 'mc.detaillevel'; // the same choice as in Compare / View
const DISC_KEY = 'mc.clash.disc.v1'; // discipline the user chose for a model, by model name
const COL_A = 0xef4444, COL_B = 0x22c55e;

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });

let toastTimer = null;
function toast(msg, tone = 'info', ms = 5000) {
  const t = $('toast');
  t.textContent = msg;
  t.className = tone;
  t.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = 'none'; }, ms);
}
function busy(on, title, text, frac) {
  $('busy').style.display = on ? 'grid' : 'none';
  if (title != null) $('busyT').textContent = title;
  if (text != null) $('busyA').textContent = text;
  $('busyP').style.width = frac != null ? `${Math.round(frac * 100)}%` : '0%';
}

// =====================================================================================
// state
// =====================================================================================
const state = {
  places: [],          // { model, shared } of the snapshots here; the coordinates of this page are those of the first
  models: [],          // { id, file, name, disc, parsed, batch, coordinateBase }
  origin: null,
  nextId: 1,
  tests: loadTests(),
  tested: '',          // models and disciplines of the last run (modelsNow)
  multi: new Set(),    // keys of the groups chosen together (Ctrl / Shift + click)
  clashes: [],         // current run
  groups: [],
  view: [],            // filtered groups
  sel: { g: -1, c: 0 },
  filters: { status: new Set(['New', 'Active']), kind: new Set(KINDS), pair: '', type: '' }, // the storey is in #fStorey
  ovTab: '',           // overview table: pair | level | type
  bridge: { online: false, version: '' },
  lastJump: null,
  ran: false
};

function defaultTests() {
  return [
    { id: 'mep-cst', on: true, a: 'MEP', b: 'CST', type: 'hard', tolMm: 10, clearMm: 50, ignore: '' },
    { id: 'mep-arc', on: true, a: 'MEP', b: 'ARC', type: 'hard', tolMm: 25, clearMm: 50, ignore: 'IFCCOVERING' },
    { id: 'arc-cst', on: false, a: 'ARC', b: 'CST', type: 'hard', tolMm: 50, clearMm: 50, ignore: '' },
    { id: 'mep-mep', on: false, a: 'MEP', b: 'MEP', type: 'hard', tolMm: 10, clearMm: 50, ignore: '' },
    { id: 'mep-cst-clr', on: false, a: 'MEP', b: 'CST', type: 'clearance', tolMm: 10, clearMm: 50, ignore: '' }
  ];
}
/** Statuses are kept per test id: two tests of the same pair (another tolerance or ignore list) must not share one. */
function freeTestId(t, others) {
  const taken = new Set(others.map((x) => x.id)), base = `${t.a}-${t.b}${t.type === 'clearance' ? '-clr' : ''}`.toLowerCase();
  if (t.id && !taken.has(t.id)) return t.id;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
function loadTests() {
  try {
    const t = JSON.parse(localStorage.getItem(TESTS_KEY) || 'null');
    if (Array.isArray(t) && t.length) {
      for (const x of t) {
        x.id = freeTestId(x, t.slice(0, t.indexOf(x)));
        if (!(x.tolMm >= 0)) x.tolMm = 10; // a negative one could be typed before
        if (!(x.clearMm >= 1)) x.clearMm = 50;
      }
      return t;
    }
  } catch (_) { /* ignore */ }
  return defaultTests();
}
function saveTests() { try { localStorage.setItem(TESTS_KEY, JSON.stringify(state.tests)); } catch (_) { /* ignore */ } }
const testName = (t) => `${t.a} × ${t.b}${t.type === 'clearance' ? ` clearance ${t.clearMm} mm` : ''}`;

/** key -> { status, comment, assignee, first, last, resolvedAt, info } of every clash found in this browser. */
const dbStore = createRecordStore('mc-clash', DB_KEY, { toEntries: (o) => Object.entries(o), fromEntries: (l) => Object.fromEntries(l) });
let db = {};
let dbSaved = true; // false after a failed save: then the records in memory are the only complete ones
async function loadDb() {
  try {
    const stored = Object.fromEntries(await dbStore.all());
    db = dbSaved ? stored : { ...stored, ...db };
  } catch (err) { console.error(err); toast('The clash statuses stored in this browser could not be read: ' + (err?.message || err), 'warn', 10000); }
}
const dbReady = loadDb();
async function saveDb(keys, gone = []) {
  try { await dbStore.write(keys.filter((k) => db[k]).map((k) => [k, db[k]]), gone); dbSaved = true; return true; } catch (err) {
    console.error(err);
    dbSaved = false;
    toast('The clash statuses could NOT be saved: there is no room for this page on the disk. They are lost when the page is closed. Export the report, or free disk space and change a status again.', 'error', 20000);
    return false;
  }
}

// =====================================================================================
// 3D viewer (same look as View mode)
// =====================================================================================
const viewport = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
const clearColor = () => (document.documentElement.dataset.theme === 'dark' ? 0x1c2a3d : 0xb7cff0);
renderer.setClearColor(clearColor(), 1);
viewport.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 5000);
camera.position.set(40, 30, 40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.15;
controls.zoomToCursor = true;
controls.screenSpacePanning = true;
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7280, 1.15));
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(0.6, 1, 0.4);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.35);
fill.position.set(-0.5, 0.3, -0.8);
scene.add(fill);
const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false, transparent: true, opacity: 0.9 }));
marker.renderOrder = 10;
marker.visible = false;
scene.add(marker);
const boxHelper = new THREE.Box3Helper(new THREE.Box3(), 0x334155);
boxHelper.visible = false;
scene.add(boxHelper);

let needsRender = true;
let afterRender = null; // set once the Section Box handles exist
const redraw = () => { needsRender = true; };
controls.addEventListener('change', redraw);
function onResize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  redraw();
}
new ResizeObserver(onResize).observe(viewport);
const goodCamera = { at: new THREE.Vector3(1, 1, 1), to: new THREE.Vector3() };
(function loop() {
  requestAnimationFrame(loop);
  controls.update();
  const p = camera.position, t = controls.target;
  if (Number.isFinite(p.x + p.y + p.z + t.x + t.y + t.z)) { goodCamera.at.copy(p); goodCamera.to.copy(t); }
  else { p.copy(goodCamera.at); t.copy(goodCamera.to); camera.quaternion.identity(); camera.lookAt(t); controls.update(); needsRender = true; } // see app.js keepCamera
  if (marker.visible) {
    const d = camera.position.distanceTo(marker.position);
    marker.scale.setScalar(Math.max(0.03, d * 0.006));
  }
  if (needsRender) { needsRender = false; renderer.render(scene, camera); afterRender?.(); }
})();

const GHOST_A = '0.125'; // dimmed elements have at most this alpha (applyVisuals)
// per instance RGBA: red > 1.5 = flat colour, otherwise multiplies the IFC colours
function makeBatchMaterial(part = '') {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  if (part === 'ghost') m.depthWrite = false;
  m.onBeforeCompile = (shader) => {
    if (part) shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  if ( vColor.a ${part === 'ghost' ? '>' : '<='} ${GHOST_A} ) discard;`);
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR ) || defined( USE_BATCHING_COLOR )
  vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR
  vColor.rgb *= color.rgb;
#endif
#ifdef USE_BATCHING_COLOR
  vec4 sgBatch = getBatchingColor( getIndirectIndex( gl_DrawID ) );
  if ( sgBatch.r > 1.5 ) { vColor = vec4( sgBatch.rgb - 2.0, sgBatch.a ); } else { vColor *= sgBatch; }
#endif
`);
  };
  m.customProgramCacheKey = () => 'mc-clash-batch-v1' + part;
  return m;
}
/**
 * "Dim others": the dimmed elements are drawn by a second material that leaves no depth behind. With one material a dimmed
 * ceiling, drawn first, covered the duct under it completely.
 */
function setDimmed(b, dim) {
  if (dim === Array.isArray(b.material)) return;
  if (!dim) { const [solid, ghost, whole] = b.material; b.material = whole; b.geometry.clearGroups(); solid.dispose(); ghost.dispose(); return; }
  const whole = b.material;
  b.material = [makeBatchMaterial('solid'), makeBatchMaterial('ghost'), whole];
  b.geometry.addGroup(0, Infinity, 0);
  b.geometry.addGroup(0, Infinity, 1);
  b.raycast = (ray, hits) => { const m = b.material; if (Array.isArray(m)) b.material = m[2]; THREE.BatchedMesh.prototype.raycast.call(b, ray, hits); b.material = m; };
}
const tmpColor = new THREE.Color();
const v4 = new THREE.Vector4();
const flat = (hex, a) => { tmpColor.setHex(hex); return v4.set(tmpColor.r + 2, tmpColor.g + 2, tmpColor.b + 2, a); };
const natural = (a) => v4.set(1, 1, 1, a);

function buildBatch(parsed) {
  let nV = 0, nI = 0;
  for (const el of parsed.elements) { nV += el.positions.length / 3; nI += el.indices.length; }
  const batch = new THREE.BatchedMesh(Math.max(1, parsed.elements.length), Math.max(3, nV), Math.max(3, nI), makeBatchMaterial());
  batch.perObjectFrustumCulled = true;
  batch.sortObjects = true;
  parsed.byInstance = [];
  for (let i = 0; i < parsed.elements.length; i++) {
    const el = parsed.elements[i];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(el.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(el.normals, 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(el.colors, 3, true));
    g.setIndex(new THREE.BufferAttribute(el.indices, 1));
    el.geometryId = batch.addGeometry(g);
    el.instanceId = batch.addInstance(el.geometryId);
    parsed.byInstance[el.instanceId] = i;
    el.positions = el.normals = el.colors = el.indices = null;
  }
  batch.setColorAt(0, natural(1));
  return batch;
}

// ---- Detail level (Coarse / Medium / Fine), as in Compare / View. Only the drawing: the clash worker has its own exact
// shapes, and el.geometryId stays the Fine shape. The two items of the chosen clash are always drawn at Fine: with
// simplified shapes a real clash could look like a gap.
const savedLevel = () => { try { const l = localStorage.getItem(LEVEL_KEY); return DETAIL_LEVELS.includes(l) ? l : 'fine'; } catch (_) { return 'fine'; } };
let detailLevel = savedLevel();
let levelJob = 0;
function rememberLevel(level) {
  detailLevel = level;
  $('detailLevel').value = level;
  try { localStorage.setItem(LEVEL_KEY, level); } catch (_) { /* ignore */ }
}
/** Makes the lighter shapes where they are missing. applyVisuals() draws them. False when another choice came in between. */
async function prepareLevel() {
  const job = ++levelJob, level = detailLevel;
  if (level === 'fine') return true;
  try {
    for (const m of [...state.models]) {
      const b = m.batch;
      if (!b || b.levelIds?.[level]) continue;
      const title = `Preparing the detail level: ${m.model || m.name}`;
      busy(true, title, '', 0);
      await new Promise((r) => setTimeout(r, 20));
      const ids = await addLevel(b, m.parsed.elements, level, () => job === levelJob && m.batch === b, {
        fromDrawn: true,
        progress: (p) => busy(true, title, '', p),
        beforeGrow: () => setDimmed(b, false) // its draw groups belong to the old geometry; applyVisuals() dims again
      });
      if (ids) (b.levelIds ||= {})[level] = ids;
      else if (job !== levelJob) return false;
    }
  } catch (err) {
    console.error(err);
    if (job !== levelJob) return false;
    rememberLevel('fine');
    toast('This detail level could not be prepared (not enough memory). The models are shown at Fine.', 'warn', 8000);
  }
  return true;
}
async function setDetailLevel(level) {
  rememberLevel(DETAIL_LEVELS.includes(level) ? level : 'fine');
  if (!(await prepareLevel())) return; // the newer choice finishes the work
  busy(false);
  applyVisuals();
}

/** Who the element is, so the engine sees when two files hold the same one (a snapshot also holds the linked models). */
const clashId = (e) => ({ id: e.guid && !e.guid.startsWith('NO_GUID') ? e.guid : e.uid || '', src: e.props?.['Linked model'] || '', bb: e.bboxMm });

/** Geometry for the clash worker (one copy, made before the batch frees the per element arrays). */
function clashGeometry(parsed, disc, name) {
  let nv = 0, ni = 0;
  for (const e of parsed.elements) if (!e.exact && !e.like) { nv += e.positions.length; ni += e.indices.length; }
  const pos = new Float32Array(nv), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  const meshes = new Map(); // one { mv, mi } per different mesh, shared by all elements that use it
  const els = parsed.elements.map((e) => {
    if (e.like) { // the worker already has this shape (borrowed from another file, see shareShapes)
      const like = e.like;
      e.like = null;
      return { ifcType: e.ifcType, idxStart: 0, idxCount: 0, like, ...clashId(e) };
    }
    if (e.exact) {
      const { mv, mi, off } = e.exact;
      let m = meshes.get(mv);
      if (!m || m.mi !== mi) meshes.set(mv, m = { mv, mi });
      e.exact = null;
      e.compact = true;
      return { ifcType: e.ifcType, idxStart: 0, idxCount: mi.length, mesh: m, off, ...clashId(e) };
    }
    pos.set(e.positions, ov);
    const base = ov / 3, s = oi;
    for (let k = 0; k < e.indices.length; k++) idx[oi++] = e.indices[k] + base;
    ov += e.positions.length;
    return { ifcType: e.ifcType, idxStart: s, idxCount: e.indices.length, ...clashId(e) };
  });
  return { name, disc, pos, idx, els };
}

/** The drawn shape of an element, copied back out of its model's batch. */
function drawnShape(model, e) {
  const g = model.batch.geometry, r = model.batch.getGeometryRangeAt(e.geometryId);
  const cut = (name) => g.attributes[name].array.slice(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3);
  const indices = new Uint32Array(r.indexCount);
  for (let i = 0; i < r.indexCount; i++) indices[i] = g.index.array[r.indexStart + i] - r.vertexStart;
  return { positions: cut('position'), normals: cut('normal'), colors: cut('color'), indices };
}

/** Drawn as its bounding box because the snapshot was taken without 3D shapes. Without any shape in Revit it is a single point, that is not a box. */
const isBoxOnly = (m, e) => m.parsed.schema === 'Revit snapshot' && !e.hasMesh && e.bboxMm.some((v, i) => i > 2 && Math.abs(v - e.bboxMm[i - 3]) > 1e-3);

/**
 * A snapshot without 3D shapes takes them from another loaded snapshot that holds the same elements at the same place (the
 * same linked model scanned with 3D shapes), so it is drawn and tested with real shapes, whichever was added first.
 * @returns number of elements that got a shape
 */
function shareShapes() {
  let total = 0;
  for (const m of state.models) {
    if (m.away) continue;
    const need = m.parsed.elements.filter((e) => isBoxOnly(m, e));
    if (!need.length) continue;
    const want = new Map(need.map((e) => [clashId(e).id, null]));
    for (const d of state.models) if (d !== m && !d.away) d.parsed.elements.forEach((e, k) => {
      const id = clashId(e).id;
      if (!e.hasMesh || !id || !want.has(id)) return;
      if (!want.get(id)) want.set(id, []);
      want.get(id).push({ d, e, k });
    });
    let n = 0;
    const from = new Map();
    for (const e of need) {
      // both turned into this page's coordinates: their turned boxes tell, the box around a turned shape is smaller
      const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 5);
      const hit = want.get(clashId(e).id)?.find((x) => (e.tb && x.e.tb ? near(x.e.tb, e.tb) : near(x.e.bboxMm, e.bboxMm)));
      if (hit) { from.set(e, hit); n++; }
    }
    if (!n) continue;
    for (const e of m.parsed.elements) {
      const hit = from.get(e);
      Object.assign(e, hit ? drawnShape(hit.d, hit.e) : drawnShape(m, e));
      if (hit) { e.hasMesh = true; if (hit.e.compact) { e.like = { id: hit.d.id, e: hit.k }; e.compact = true; } }
      else if (e.compact) e.like = { id: m.id, e: m.parsed.elements.indexOf(e) };
    }
    const geo = clashGeometry(m.parsed, m.disc, m.name);
    clashWorker.postMessage({ type: 'add', id: m.id, model: geo }, [geo.pos.buffer, geo.idx.buffer]); // same id: replaces it
    scene.remove(m.batch);
    setDimmed(m.batch, false);
    m.batch.dispose();
    m.batch.material.dispose();
    m.batch = buildBatch(m.parsed);
    scene.add(m.batch);
    total += n;
  }
  return total;
}

/** "ARC_B: 20,603, ARC_A: 5,944" for the tooltip: two snapshots of one Revit file can hold different linked models. */
function contents(parsed) {
  const n = new Map();
  for (const e of parsed.elements) { const k = (e.props?.['Linked model'] || 'open model').split(' : ')[0]; n.set(k, (n.get(k) || 0) + 1); }
  return n.size > 1 || !n.has('open model') ? '\nContains: ' + [...n].map(([k, v]) => `${k} (${fmt(v)})`).join(', ') : '';
}

function sceneBounds() {
  const box = new THREE.Box3();
  for (const m of state.models) {
    if (!m.batch) continue;
    m.batch.computeBoundingBox();
    box.union(m.batch.boundingBox);
  }
  return box;
}
function fitBox(box, keepDir = true) {
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const r = Math.max(0.5, box.getSize(new THREE.Vector3()).length() / 2);
  const dir = keepDir ? camera.position.clone().sub(controls.target).normalize() : new THREE.Vector3(1, 0.8, 1).normalize();
  if (!isFinite(dir.x) || dir.lengthSq() < 0.5) dir.set(1, 0.8, 1).normalize();
  const dist = r / Math.sin((camera.fov * Math.PI) / 360) * 1.05;
  controls.target.copy(c);
  camera.position.copy(c).addScaledVector(dir, dist);
  camera.near = Math.max(0.02, dist / 2000);
  camera.far = dist * 50 + 2000;
  camera.updateProjectionMatrix();
  redraw();
}

// IFC world mm (Z up) <-> scene m
function toMm(p) {
  const [ox, oy, oz] = state.origin || [0, 0, 0];
  return [(p[0] + ox) * 1000, -(p[2] + oz) * 1000, (p[1] + oy) * 1000];
}
function boxMmToScene(b) {
  const [ox, oy, oz] = state.origin || [0, 0, 0];
  return new THREE.Box3(new THREE.Vector3(b[0] / 1000 - ox, b[2] / 1000 - oy, -b[4] / 1000 - oz), new THREE.Vector3(b[3] / 1000 - ox, b[5] / 1000 - oy, -b[1] / 1000 - oz));
}

// =====================================================================================
// grid label ("E-2") from the IfcGrid of any loaded model
// =====================================================================================
function gridLabel(x, y) {
  const m = state.models.find((q) => q.disc === 'ARC' && q.parsed?.grids?.length) || state.models.find((q) => q.parsed?.grids?.length);
  return gridLabelAt(m?.parsed.grids, x, y);
}

// =====================================================================================
// loading models
// =====================================================================================
const clashWorker = new Worker(new URL('./clash-worker.js', import.meta.url), { type: 'module' });
let workerJob = null;
const moving = new Map(); // model id -> waiting for the worker to unload / reload its copy
const workerMove = (msg) => new Promise((resolve, reject) => { moving.set(msg.id, { resolve, reject }); clashWorker.postMessage(msg); });
clashWorker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'progress') busy(true, 'Running clash tests...', m.text, m.fraction);
  else if (m.type === 'moved') { const w = moving.get(m.id); moving.delete(m.id); if (m.error) w?.reject(new Error(m.error)); else w?.resolve(m.bytes); }
  else if (m.type === 'done') { workerJob?.resolve(m.results); workerJob = null; }
  else if (m.type === 'error') { workerJob?.reject(new Error(m.error)); workerJob = null; }
};

/** The worker itself broke down (out of memory): nothing that waits for it would ever get an answer. */
clashWorker.onerror = clashWorker.onmessageerror = (e) => {
  e.preventDefault?.();
  const err = new Error(`the clash engine stopped${e.message ? ` (${e.message})` : ''}. Reload the page and load fewer or smaller models`);
  workerJob?.reject(err); workerJob = null;
  for (const w of moving.values()) w.reject(err);
  moving.clear();
};

async function readCoordinateBase(file) {
  try {
    const head = await file.slice(0, 16384).text();
    const m = /CoordinateBase:\s*([^\]',]+)/i.exec(head);
    return m ? m[1].trim() : null;
  } catch (_) { return null; }
}

function parseInWorker(file, origin, label) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./ifc-worker.js', import.meta.url));
    const t0 = performance.now();
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'progress') busy(true, `Reading ${label}`, `${m.message} (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
      else if (m.type === 'done') { w.terminate(); resolve(m.result); }
      else if (m.type === 'error') { w.terminate(); reject(new Error(m.error)); }
    };
    w.onerror = (err) => { w.terminate(); reject(new Error(err.message || 'Web worker error')); };
    w.postMessage({ side: 'C', file, origin });
  });
}

async function addFiles(files, disc) {
  const list = [...files].filter((f) => /\.ifc$/i.test(f.name));
  if (!list.length) { toast('Only .ifc files are supported.', 'warn'); return; }
  if (location.protocol === 'file:') { toast('Open this page from Revit (Add-Ins > Model Compare) or open ModelCompare.html, which needs no Revit.', 'error', 9000); return; }
  const again = [];
  for (let k = 0; k < list.length; k++) {
    const file = list[k];
    const same = state.models.find((m) => m.file.name === file.name && m.file.size === file.size);
    if (same) { again.push(`${file.name} (in ${same.disc})`); continue; }
    try {
      busy(true, `Reading ${file.name} (${k + 1} / ${list.length})`, 'Starting...');
      const parsed = await parseInWorker(file, state.origin, `${file.name} (${k + 1} / ${list.length})`);
      if (!state.origin) state.origin = parsed.origin;
      const id = state.nextId++;
      const model = { id, file, name: file.name, disc, parsed, batch: null, coordinateBase: await readCoordinateBase(file) };
      const geo = clashGeometry(parsed, disc, file.name);
      clashWorker.postMessage({ type: 'add', id, model: geo }, [geo.pos.buffer, geo.idx.buffer]);
      model.batch = buildBatch(parsed);
      scene.add(model.batch);
      state.models.push(model);
    } catch (err) {
      console.error(err);
      const msg = String(err && err.message || err);
      toast(/memory|allocation|Array buffer/i.test(msg)
        ? `The browser ran out of memory reading ${file.name}. Close other tabs or use smaller IFC exports.`
        : `Could not read ${file.name}: ${msg}`, 'error', 12000);
    }
  }
  await prepareLevel();
  busy(false);
  renderModels();
  applyVisuals();
  fitBox(sceneBounds(), false);
  if (again.length) toast(`Already loaded, not added again: ${again.join(', ')}.`, 'warn', 6000);
  else if (state.models.length) toast('Add the files of the other disciplines, then click "Run clash tests".', 'info', 5000);
}

// ---- models already open in Compare / View (same window, see shell.js) ----------------------------------
const shell = (() => { try { return window.parent !== window && window.parent.__mcShell ? window.parent.__mcShell : null; } catch (_) { return null; } })();
function openModels() {
  if (!shell) return [];
  const have = new Set(state.models.map((m) => m.srcKey).filter(Boolean)), mine = chosenDiscs();
  return shell.loadedFiles().filter((o) => !have.has(o.key)).map((o) => ({ ...o, disc: mine[o.modelKey] || o.disc }));
}
function chosenDiscs() { try { return JSON.parse(localStorage.getItem(DISC_KEY) || '{}') || {}; } catch (_) { return {}; } }
function rememberDisc(key, disc) {
  if (!key) return;
  try { localStorage.setItem(DISC_KEY, JSON.stringify({ ...chosenDiscs(), [key]: disc })); } catch (_) { /* ignore */ }
}

/**
 * Adds models that are already open in Compare / View.
 * @param list [{ o, disc }]
 */
async function useOpenModels(list) {
  const notes = [];
  for (const [i, { o, disc }] of list.entries()) await useOpenModel(o, disc, notes, list.length > 1 ? ` (${i + 1} of ${list.length})` : '');
  const shared = shareShapes();
  if (shared) notes.push({ text: `${fmt(shared)} elements of a snapshot without 3D shapes are now shown with the shapes of the other snapshot.`, tone: 'info' });
  const flat = [];
  for (const { o } of list) {
    const m = state.models.find((x) => x.srcKey === o.key), n = m ? m.parsed.elements.filter((e) => isBoxOnly(m, e)).length : 0;
    if (n) flat.push(`${o.model} (${n === m.parsed.elements.length ? 'all' : fmt(n)} elements)`);
  }
  if (flat.length) notes.push({ text: `Taken without 3D shapes: ${flat.join(', ')}. Clashes there are calculated from bounding boxes, so many of them will not be real. Take a snapshot with 3D shapes ticked for a reliable result.`, tone: 'warn' });
  const kinds = new Set(state.models.map((m) => (m.coordinateBase === 'Revit internal coordinates' ? 'snap' : 'ifc')));
  if (kinds.size > 1) notes.push({ text: 'A Revit snapshot and IFC files are mixed. Their coordinates differ, so they may not line up. Use IFC files for all disciplines, or snapshots for all.', tone: 'warn' });
  const tone = ['error', 'warn', 'info'].find((t) => notes.some((n) => n.tone === t));
  await prepareLevel();
  if (tone) toast(notes.map((n) => n.text).join('\n'), tone, 12000);
  busy(false);
  renderModels();
  applyVisuals();
  fitBox(sceneBounds(), false);
}

/** Adds a model that is already open in Compare / View: no second IFC read, the geometry is copied. */
async function useOpenModel(o, disc, notes, step) {
  let rawDone = null;
  try {
    busy(true, `Adding ${o.name}${step}`, 'Copying the model from View / Compare...');
    await new Promise((r) => setTimeout(r, 30));
    // exportParsed builds fresh geometry arrays, so they stay valid whatever the other page does. They come from the other
    // page's JavaScript realm (three.js here checks instanceof), so the small data is cloned and each array is re-wrapped
    // over the same memory: no second copy of the geometry.
    if (o.parked && !(await o.reload()).ok) throw new Error('it is unloaded in Compare / View and could not be reloaded');
    rawDone = await o.ready?.(); // the other page brings the original meshes back from its disk store
    const src = o.get();
    const rawGeo = src.elements.map((e) => { const g = [e.positions, e.normals, e.colors, e.indices, e.exact]; e.positions = e.normals = e.colors = e.indices = e.exact = null; return g; });
    const parsed = structuredClone(src);
    parsed.elements.forEach((e, i) => {
      const [p, n, c, ix, exact] = rawGeo[i];
      e.positions = new Float32Array(p.buffer, p.byteOffset, p.length);
      e.normals = new Int8Array(n.buffer, n.byteOffset, n.length);
      e.colors = new Uint8Array(c.buffer, c.byteOffset, c.length);
      e.indices = new Uint32Array(ix.buffer, ix.byteOffset, ix.length);
      e.exact = exact; // only for the clash worker, dropped once it is sent
    });
    // The coordinates of a snapshot are those of its own Revit file. Everything goes into those of the first one that was
    // added, through the shared coordinates (as Team view does), or the disciplines would lie next to each other.
    let al = { shift: [0, 0, 0], rotDeg: 0 };
    if (o.place) {
      const place = structuredClone(o.place);
      state.places.push(place);
      const known = (p) => (p.shared ? p : state.places.find((x) => x.shared && sameModel(x, p)) || p);
      const at = placementIn(known(place), known(state.places[0]));
      if (at) al = at;
      else notes.push({ text: `${o.model}: no shared-coordinate information in ${place.shared ? 'the first snapshot' : 'its snapshot'} (made before add-in 2.11), so it may not line up with the other models and the clashes may be wrong. Take a new snapshot of ${place.shared ? 'the first model' : 'it'}.`, tone: 'warn' });
    }
    const from = parsed.origin || [0, 0, 0];
    if (!state.origin) state.origin = from.slice();
    if (al.rotDeg || al.shift.some((v) => v) || from.some((v, k) => v !== state.origin[k])) placeElements(parsed.elements, al, from, state.origin);
    parsed.grids = moveGrids(parsed.grids || [], al);
    parsed.origin = state.origin.slice();
    const id = state.nextId++;
    const model = { id, file: o.file, srcKey: o.key, name: o.name, model: o.model, taken: o.taken, modelKey: o.modelKey, disc, parsed, batch: null, coordinateBase: o.coordinateBase || null };
    const geo = clashGeometry(parsed, disc, o.name);
    clashWorker.postMessage({ type: 'add', id, model: geo }, [geo.pos.buffer, geo.idx.buffer]);
    rawDone?.(); // the worker has its own copy now
    model.batch = buildBatch(parsed);
    scene.add(model.batch);
    state.models.push(model);
    model.contents = contents(parsed);
  } catch (err) {
    rawDone?.();
    console.error(err);
    notes.push({ text: `Could not use ${o.name}: ${String(err && err.message || err)}`, tone: 'error' });
  }
}

let openMenuEl = null;
function closeOpenMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
function showOpenMenu(btn, disc) {
  closeOpenMenu();
  // models of this discipline first, then the others, then old versions
  const rank = (o) => (o.old ? 2 : o.disc === disc ? 0 : 1);
  const list = openModels().map((o, i) => ({ o, i })).sort((x, y) => rank(x.o) - rank(y.o) || x.i - y.i).map((x) => x.o);
  const heads = [`${DISC_INFO[disc].label} models open in Compare / View`, 'Other models open there', 'Old versions (A)'];
  const m = document.createElement('div');
  m.className = 'mc-openmenu';
  m.innerHTML = `<button data-add="${disc}"><span>Add IFC file(s)...</span></button>` + (list.length
    ? list.map((o, i) => `${i === 0 || rank(list[i - 1]) !== rank(o) ? `<div class="t">${heads[rank(o)]}</div>` : ''}<button data-i="${i}" title="${esc(o.name)}"><span class="nm">${esc(o.model)}</span><b>${esc([o.disc, o.taken, `${fmt(o.count)} elements`, o.parked && 'unloaded'].filter(Boolean).join(' · '))}</b></button>`).join('')
    : '<div class="t">No other model is open in Compare / View.</div>');
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.top = Math.round(r.bottom + 4) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - 330, r.left))) + 'px';
  m.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => { closeOpenMenu(); const o = list[Number(b.dataset.i)]; if (o.disc !== disc) rememberDisc(o.modelKey, disc); useOpenModels([{ o, disc }]); }));
  m.querySelector('[data-add]').addEventListener('click', () => { closeOpenMenu(); addDisc = disc; $('files').click(); });
  openMenuEl = m;
}
document.addEventListener('click', (e) => { if (openMenuEl && !openMenuEl.contains(e.target) && !e.target.closest('[data-use]')) closeOpenMenu(); });
window.addEventListener('mc-shown', () => {
  renderModels();
  if (savedLevel() !== detailLevel) setDetailLevel(savedLevel()); // changed in Compare / View
});

function removeModel(id) {
  const k = state.models.findIndex((m) => m.id === id);
  if (k < 0) return;
  const m = state.models[k];
  const n = state.clashes.filter((c) => c.a.m === id || c.b.m === id).length;
  if (n && !confirm(`Remove ${m.name} from Clash?\n\nIts ${fmt(n)} clash${n > 1 ? 'es leave' : ' leaves'} the list. Their status and numbers are kept and come back when you add the model and run the tests again.`)) return;
  if (m.batch) dropBatch(m);
  if (m.away) dropParked(m.away.key).catch(() => {});
  state.models.splice(k, 1);
  clashWorker.postMessage({ type: 'remove', id });
  if (!state.models.length) { state.origin = null; state.places = []; }
  dropClashesOf(id);
}
function dropBatch(m) {
  scene.remove(m.batch);
  m.batch.geometry.dispose();
  setDimmed(m.batch, false);
  m.batch.material.dispose();
  m.batch.dispose();
  m.batch = null;
}

// ---- Unload / Reload: the shapes of a model wait on the disk (park-store.js); the model, its clashes and their statuses stay
const mbText = (bytes) => (bytes < 1048576 ? 'less than 1 MB' : `about ${fmt(Math.round(bytes / 1048576))} MB`);
/** @returns bytes that became free on this page */
async function unloadHere(m) {
  if (m.away || !m.batch) return 0;
  const workerKey = await newParkKey(), key = await newParkKey();
  const g = m.batch.geometry, arrays = [g.attributes.position.array, g.attributes.normal.array, g.attributes.color.array, g.index.array];
  const ranges = m.parsed.elements.map((e) => m.batch.getGeometryRangeAt(e.geometryId)).map((r) => [r.vertexStart, r.vertexCount, r.indexStart, r.indexCount]);
  // the Fine shapes come first in the batch; the lighter ones of a detail level are made again after Reload
  const nv = ranges.reduce((n, r) => Math.max(n, r[0] + r[1]), 0), ni = ranges.reduce((n, r) => Math.max(n, r[2] + r[3]), 0);
  await parkArrays(key, arrays.map((a, i) => a.subarray(0, i < 3 ? nv * 3 : ni)));
  let freed;
  try { freed = await workerMove({ type: 'park', id: m.id, key: workerKey }); } catch (err) { dropParked(key).catch(() => {}); throw err; }
  for (const a of arrays) freed += 2 * a.byteLength; // the page's copy and the graphics card's
  dropBatch(m);
  m.away = { key, ranges };
  return freed;
}
async function reloadHere(m) {
  if (!m.away) return;
  const [P, N, C, I] = await loadParked(m.away.key, 4);
  await workerMove({ type: 'unpark', id: m.id });
  m.parsed.elements.forEach((e, i) => {
    const [vs, vc, is, ic] = m.away.ranges[i], cut = (a) => a.subarray(vs * 3, (vs + vc) * 3);
    const indices = Uint32Array.from(I.subarray(is, is + ic));
    for (let k = 0; k < ic; k++) indices[k] -= vs;
    Object.assign(e, { positions: cut(P), normals: cut(N), colors: cut(C), indices });
  });
  m.batch = buildBatch(m.parsed);
  scene.add(m.batch);
  dropParked(m.away.key).catch(() => {});
  m.away = null;
  shareShapes(); // a file without 3D shapes that was added meanwhile can use them
}
let parkBusy = false;
async function setUnloaded(list, off) {
  if (parkBusy || workerJob) return false;
  parkBusy = true;
  let freed = 0, ok = true;
  const names = list.map((m) => m.model || m.name).join(', ');
  try {
    for (const m of list) {
      busy(true, `${off ? 'Unloading' : 'Reloading'} ${m.model || m.name}...`, '');
      await new Promise((r) => setTimeout(r, 20));
      if (!off) { await reloadHere(m); continue; }
      freed += await unloadHere(m);
      // the same model in Compare / View shares its shapes with this one: only together they free the memory
      const o = m.srcKey && shell?.loadedFiles().find((x) => x.key === m.srcKey && !x.parked);
      if (o) freed += (await shell.unload(o.part))?.freed || 0;
    }
  } catch (err) {
    console.error(err);
    ok = false;
    const why = String(err?.message || err || '');
    toast(off ? `${names} could not be unloaded${/quota|room|disk/i.test(why + err?.name) ? ': there is no room on the disk for its shapes' : ''}. It is still loaded.`
      : `${names} could not be reloaded: ${/memory|allocation|Array buffer/i.test(why) ? 'the browser ran out of memory. Unload another model first' : why}.${/stored/.test(why) ? ' Remove it and add it again.' : ''}`, 'error', 12000);
  }
  await prepareLevel(); // a reloaded model has only its Fine shapes
  busy(false);
  parkBusy = false;
  renderModels();
  applyVisuals();
  renderDetails();
  if (ok) toast(off ? `${names} is unloaded, ${mbText(freed)} freed. Its clashes stay in the list. Click Reload to see it again.` : `${names} is loaded again.`, 'success', off ? 8000 : 3000);
  return ok;
}
if (shell) shell.clash = {
  /** The model was unloaded in Compare / View. */
  unload: async (keys) => {
    let freed = 0;
    if (workerJob || parkBusy) return freed;
    for (const m of state.models) if (keys.includes(m.srcKey)) freed += await unloadHere(m);
    renderModels();
    applyVisuals();
    renderDetails();
    return freed;
  }
};

/** The models here with their discipline: other than at the last run, its result says nothing about them. */
const modelsNow = () => state.models.map((m) => `${m.id}:${m.disc}`).sort().join('|');
function dropClashesOf(id) {
  state.clashes = state.clashes.filter((c) => c.a.m !== id && c.b.m !== id);
  rebuildGroups();
  renderModels();
  applyVisuals();
}

/** Moves a model to another discipline; its clashes belonged to the old one. */
function moveModel(id, disc) {
  const m = state.models.find((x) => x.id === id);
  if (!m || m.disc === disc) return;
  m.disc = disc;
  rememberDisc(m.modelKey || modelKey(m.name), disc);
  clashWorker.postMessage({ type: 'disc', id, disc });
  dropClashesOf(id);
  if (state.ran) toast(`${m.name} is now ${disc}. Click "Run clash tests" again.`, 'info', 6000);
}

const DISC_INFO = {
  ARC: { label: 'Architecture', col: '#2563eb' },
  CST: { label: 'Structure / Civil', col: '#64748b' },
  MEP: { label: 'MEP services', col: '#d97706' },
  Other: { label: 'Other', col: '#7c3aed' }
};
let addDisc = 'ARC';
function renderModels() {
  const fresh = openModels().filter((o) => !o.old && !o.parked);
  $('modelsSum').textContent = DISCS.map((d) => [d, state.models.filter((m) => m.disc === d).length]).filter((x) => x[1]).map((x) => x.join(' ')).join(' · ');
  $('models').innerHTML = DISCS.map((d) => {
    const ms = state.models.filter((m) => m.disc === d);
    if (d === 'Other' && !ms.length) return '';
    return `<div class="slot" data-slot="${d}">
      <b style="background:${DISC_INFO[d].col}" title="${DISC_INFO[d].label}">${d}</b>
      <div class="ms">${ms.length ? ms.map((m) => `
        <div class="m${m.away ? ' away' : ''}" data-id="${m.id}">
          <div class="n" title="${esc(m.name)} · ${fmt(m.parsed.elements.length)} elements · ${esc(m.parsed.schema || 'IFC')}${esc(m.contents || '')}">${esc(m.model || m.name)}</div>
          <button data-rm="${m.id}" title="Remove this file">✕</button>
          <div class="d">${m.away ? 'Unloaded' : esc(m.taken || `${fmt(m.parsed.elements.length)} elements`)} <button class="ul" data-ul="${m.id}" title="${m.away ? 'Bring the shapes of this model back' : 'Free the memory this model uses. It stays here with its clashes, and Reload brings it back.'}">${m.away ? 'Reload' : 'Unload'}</button></div>
          <select data-mv="${m.id}" title="Discipline of this model" aria-label="Discipline of ${esc(m.name)}">${DISCS.map((x) => `<option${x === d ? ' selected' : ''}>${x}</option>`).join('')}</select>
        </div>`).join('') : `<div class="none">${DISC_INFO[d].label}: no file (drop one here)</div>`}</div>
      <button class="btn small" data-use="${d}" title="Add a model of ${DISC_INFO[d].label}: one already open in Compare / View, or IFC files" aria-label="Add a model of ${DISC_INFO[d].label}">＋</button>
    </div>`;
  }).join('') + (fresh.length ? `<button class="btn small" id="btnUseAll" title="${esc(fresh.map((o) => `${o.disc}: ${o.name}`).join('\n'))}">Add the ${fresh.length === 1 ? 'open model' : `${fresh.length} open models`}, each to its discipline</button>` : '');
  if (fresh.length) $('btnUseAll').addEventListener('click', () => useOpenModels(openModels().filter((o) => !o.old && !o.parked).map((o) => ({ o, disc: o.disc }))));
  $('models').querySelectorAll('select[data-mv]').forEach((x) => x.addEventListener('change', () => moveModel(Number(x.dataset.mv), x.value)));
  $('models').querySelectorAll('[data-use]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); showOpenMenu(b, b.dataset.use); }));
  $('models').querySelectorAll('button[data-ul]').forEach((b) => b.addEventListener('click', () => { const m = state.models.find((x) => x.id === Number(b.dataset.ul)); if (m) setUnloaded([m], !m.away); }));
  $('models').querySelectorAll('button[data-rm]').forEach((b) => b.addEventListener('click', () => removeModel(Number(b.dataset.rm))));
  $('models').querySelectorAll('.slot').forEach((el) => {
    el.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('drag'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag'));
    el.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.remove('drag'); addFiles(e.dataTransfer.files, el.dataset.slot); });
  });
}

// =====================================================================================
// tests
// =====================================================================================
function renderTests() {
  const opt = (v, list) => list.map((d) => `<option${d === v ? ' selected' : ''}>${d}</option>`).join('');
  $('testTable').innerHTML = state.tests.map((t, k) => `
    <tr>
      <td><input type="checkbox" data-k="${k}" data-f="on"${t.on ? ' checked' : ''} /></td>
      <td><select data-k="${k}" data-f="a">${opt(t.a, DISCS)}</select> × <select data-k="${k}" data-f="b">${opt(t.b, DISCS)}</select></td>
      <td><select data-k="${k}" data-f="type"><option value="hard"${t.type === 'hard' ? ' selected' : ''}>Hard</option><option value="clearance"${t.type === 'clearance' ? ' selected' : ''}>Clearance</option></select></td>
      <td title="${t.type === 'clearance' ? 'Clearance: report elements closer than this' : 'Tolerance: ignore overlaps smaller than this'}">${t.type === 'clearance'
        ? `<input type="number" min="1" step="5" data-k="${k}" data-f="clearMm" value="${t.clearMm}" /> mm`
        : `<input type="number" min="0" step="5" data-k="${k}" data-f="tolMm" value="${t.tolMm}" /> mm`}</td>
      <td><button class="btn small" data-del="${k}" title="Delete this test">✕</button></td>
    </tr>
    <tr><td></td><td colspan="4"><input class="ign" type="text" data-k="${k}" data-f="ignore" value="${esc(t.ignore)}" placeholder="Ignore, e.g. Ceilings, Furniture or IFCCOVERING" title="Element types left out of this test, separated by commas. Revit categories (snapshots) and IFC classes both work; an IFC class also leaves out the matching Revit categories." /></td></tr>`).join('') +
    `<tr><td colspan="5"><button class="btn small" id="btnAddTest">+ Add test</button> <button class="btn small" id="btnResetTests" title="Back to the recommended tests">Reset</button></td></tr>`;
  $('testTable').querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => {
    const t = state.tests[Number(el.dataset.k)];
    const f = el.dataset.f;
    if (el.type === 'number') { // the min of the field stops the arrows, not the keyboard
      const v = Number(el.value), low = f === 'clearMm' ? 1 : 0;
      if (el.value === '' || !Number.isFinite(v) || v < low) { el.value = t[f]; toast(f === 'clearMm' ? 'The clearance must be 1 mm or more.' : 'The tolerance must be 0 mm or more.', 'warn'); return; }
      t[f] = v;
    } else t[f] = el.type === 'checkbox' ? el.checked : el.value;
    if (f === 'a' || f === 'b' || f === 'type') { t.id = ''; t.id = freeTestId(t, state.tests.filter((x) => x !== t)); }
    saveTests();
    if (f === 'type') renderTests();
  }));
  $('testTable').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { state.tests.splice(Number(b.dataset.del), 1); saveTests(); renderTests(); }));
  $('btnAddTest').onclick = () => { const t = { id: '', on: true, a: 'ARC', b: 'ARC', type: 'hard', tolMm: 10, clearMm: 50, ignore: '' }; t.id = freeTestId(t, state.tests); state.tests.push(t); saveTests(); renderTests(); };
  $('btnResetTests').onclick = () => { state.tests = defaultTests(); saveTests(); renderTests(); };
}

async function runTests() {
  if (!state.models.length) { toast('Add the models first: open them in Compare / View (Snapshots), or click ＋ for IFC files.', 'warn', 7000); return; }
  const discs = new Set(state.models.map((m) => m.disc));
  const tests = state.tests.filter((t) => t.on).map((t) => ({
    id: t.id, name: testName(t), a: t.a, b: t.b, type: t.type, tolMm: t.tolMm, clearMm: t.clearMm,
    ignore: parseIgnore(t.ignore)
  }));
  const usable = tests.filter((t) => discs.has(t.a) && discs.has(t.b));
  for (const t of usable) { // two tests with one name: say which is which
    const same = usable.filter((x) => (x.base || x.name) === (t.base || t.name));
    if (same.length < 2) continue;
    const byTol = t.type === 'hard' && new Set(same.map((x) => x.tolMm)).size === same.length;
    t.base = t.name;
    t.name += byTol ? ` (${t.tolMm} mm)` : ` (${same.indexOf(t) + 1})`;
  }
  if (!usable.length) { toast(`No ticked test has files for both disciplines. Loaded: ${[...discs].join(', ')}.`, 'warn', 8000); return; }
  const skipped = tests.filter((t) => !usable.includes(t)).map((t) => t.name);
  // an unloaded model that takes part must be here, or its clashes would be missing
  const away = state.models.filter((m) => m.away && usable.some((t) => t.a === m.disc || t.b === m.disc));
  if (away.length && !(await setUnloaded(away, false))) return;
  busy(true, 'Running clash tests...', 'Starting...', 0);
  const t0 = performance.now();
  let results;
  try {
    results = await new Promise((resolve, reject) => {
      workerJob = { resolve, reject };
      clashWorker.postMessage({ type: 'run', tests: usable });
    });
  } catch (err) {
    busy(false);
    toast('Clash test error: ' + err.message, 'error', 10000);
    return;
  }
  busy(false);
  const byId = new Map(usable.map((t) => [t.id, t]));
  const clashes = [];
  for (const r of results) {
    for (const c of r.clashes) {
      const ma = state.models.find((m) => m.id === c.a[0]), mb = state.models.find((m) => m.id === c.b[0]);
      if (!ma || !mb) continue;
      const ea = ma.parsed.elements[c.a[1]], eb = mb.parsed.elements[c.b[1]];
      const pMm = toMm(c.point);
      clashes.push({
        key: `${r.test}|${ea.guid}|${eb.guid}`,
        test: r.test, testName: byId.get(r.test).name, kind: c.kind, distMm: c.distMm, point: c.point, pointMm: pMm,
        a: { m: ma.id, e: c.a[1] }, b: { m: mb.id, e: c.b[1] },
        storey: ea.storey.startsWith('(') ? eb.storey : ea.storey,
        grid: gridLabel(pMm[0], pMm[1])
      });
    }
  }
  await loadDb(); // another page may have changed statuses
  const saving = updateDb(clashes, usable);
  // the same model in two files: say so, or the user looks for clashes that are not there
  const twice = new Map();
  for (const r of results) for (const x of r.repeated) twice.set(x.name + '|' + x.dropped, x);
  const disc = (id) => state.models.find((m) => m.id === id)?.disc;
  const repeated = [...twice.values()].map((x) => `${x.name} is in the ${disc(x.kept)} and the ${disc(x.dropped)} file: counted once, as ${disc(x.kept)}.`);
  $('tests').open = $('modelsBox').open = false; // more room for the overview and the list; click a title to open it again
  state.clashes = clashes;
  state.multi.clear();
  state.tested = modelsNow();
  state.ran = true;
  rebuildGroups();
  const nNew = clashes.filter((c) => c.status === 'New').length;
  const nRes = state.resolved.length;
  toast(`${fmt(clashes.length)} clashes in ${fmt(state.groups.filter((g) => !g.resolved).length)} groups (${fmt(nNew)} new${nRes ? `, ${fmt(nRes)} resolved since last run` : ''}) · ${((performance.now() - t0) / 1000).toFixed(1)} s` +
    (skipped.length ? `\nSkipped (no file for a discipline): ${skipped.join(', ')}` : '') + (repeated.length ? '\n' + repeated.slice(0, 4).join('\n') : ''), 'success', repeated.length ? 14000 : 9000);
  // first the overview, like Compare: every clash in 3D and the counts; a click in the list goes to one clash
  showOverview();
  await saving; // says so when it fails, after the message above
}

/** Keep status / comments by clash key; find clashes that disappeared since the last run (= Resolved). */
function updateDb(clashes, tests) {
  const now = Date.now();
  const seen = new Set(), touched = new Set();
  const el = (r) => state.models.find((m) => m.id === r.m).parsed.elements[r.e];
  for (const c of clashes) {
    seen.add(c.key);
    const ea = el(c.a), eb = el(c.b);
    let rec = db[c.key];
    if (!rec) rec = db[c.key] = { status: 'New', comment: '', assignee: '', first: now };
    else if (rec.status === 'Resolved') { rec.status = 'Active'; rec.resolvedAt = null; }
    else if (rec.status === 'New') rec.status = 'Active'; // found again in a later run
    rec.last = now;
    rec.info = {
      test: c.test, testName: c.testName, kind: c.kind, distMm: c.distMm, storey: c.storey, grid: c.grid, pointMm: c.pointMm.map(Math.round),
      a: { guid: ea.guid, tag: ea.tag, name: ea.name, ifcType: ea.ifcType, model: state.models.find((m) => m.id === c.a.m).name },
      b: { guid: eb.guid, tag: eb.tag, name: eb.name, ifcType: eb.ifcType, model: state.models.find((m) => m.id === c.b.m).name }
    };
    c.status = rec.status;
    c.rec = rec;
    touched.add(c.key);
  }
  const gone = goneClashes(db, seen, tests, new Set(state.models.flatMap((m) => m.parsed.elements.map((e) => e.guid))), state.models.map((m) => m.name));
  state.resolved = [];
  for (const k of gone) {
    const rec = db[k];
    if (rec.status !== 'Resolved') { rec.status = 'Resolved'; rec.resolvedAt = now; touched.add(k); }
    state.resolved.push({ key: k, rec });
  }
  const old = Object.entries(db).filter(([k, r]) => !seen.has(k) && r.status === 'Resolved' && now - (r.resolvedAt || r.last || now) > 90 * 864e5).map(([k]) => k);
  for (const k of old) delete db[k];
  return saveDb([...touched], old);
}

// =====================================================================================
// groups ("smart issues"): all clashes of one element (item 1) in one test
// =====================================================================================
const STATUS_RANK = { New: 0, Active: 1, Approved: 2, Resolved: 3 };
function storeyRank() {
  // order storeys by the median height of their elements
  const h = new Map();
  for (const m of state.models) for (const e of m.parsed.elements) {
    if (!h.has(e.storey)) h.set(e.storey, []);
    const l = h.get(e.storey);
    if (l.length < 200) l.push(e.bboxMm[2]);
  }
  const r = new Map();
  for (const [s, l] of h) { l.sort((a, b) => a - b); r.set(s, l[Math.floor(l.length / 2)] ?? 0); }
  return r;
}

/**
 * A group and a clash keep their number: "G007" of last week's report is still G007 after the next run or after a model was
 * taken out. The numbers are stored with the statuses; a new clash gets the next free one among the clashes of these models.
 */
function numberGroups(groups) {
  const base = (name) => String(name || '').split(' \u00b7 ')[0], here = new Set(state.models.map((m) => base(m.name)));
  let maxG = 0, maxC = 0;
  for (const r of Object.values(db)) {
    if (!r.gno || !r.info || !(here.has(base(r.info.a.model)) || here.has(base(r.info.b.model)))) continue;
    maxG = Math.max(maxG, r.gno); maxC = Math.max(maxC, r.cno || 0);
  }
  const usedG = new Set(), usedC = new Set(), changed = [];
  const recsOf = (g) => (g.resolved ? [[g.resolvedRec.key, g.resolvedRec.rec]] : g.clashes.map((c) => [c.key, c.rec]));
  for (const g of [...groups].sort((a, b) => a.resolved - b.resolved)) { // the numbers that are there first (a solved clash gives way to the rest of its group), then the new ones
    const had = recsOf(g).map(([, r]) => r.gno).filter((n) => n && !usedG.has(n));
    g.no = had.length ? Math.min(...had) : 0;
    if (g.no) usedG.add(g.no);
  }
  for (const g of groups) {
    if (!g.no) usedG.add(g.no = ++maxG);
    g.id = `G${String(g.no).padStart(3, '0')}`;
    for (const [key, r] of recsOf(g)) {
      const was = [r.gno, r.cno].join();
      r.gno = g.no;
      if (!r.cno || usedC.has(r.cno)) r.cno = ++maxC;
      usedC.add(r.cno);
      if (was !== [r.gno, r.cno].join()) changed.push(key);
    }
    for (const c of g.clashes) c.id = `C${String(c.rec.cno).padStart(4, '0')}`;
  }
  if (changed.length) saveDb(changed);
}

function rebuildGroups() {
  const map = new Map();
  for (const c of state.clashes) {
    const ea = elOf(c.a);
    const gk = `${c.test}|${ea.guid}`;
    if (!map.has(gk)) map.set(gk, []);
    map.get(gk).push(c);
  }
  const sr = storeyRank();
  const groups = [...map.values()].map((cl) => {
    cl.sort((p, q) => p.pointMm[0] - q.pointMm[0]);
    return { clashes: cl, test: cl[0].test, testName: cl[0].testName, storey: cl[0].storey, grid: cl[0].grid, a: cl[0].a, resolved: false };
  });
  for (const r of state.resolved || []) {
    const i = r.rec.info;
    groups.push({ clashes: [], resolvedRec: r, test: i.test, testName: i.testName, storey: i.storey, grid: i.grid, resolved: true });
  }
  groups.sort((p, q) => ((sr.get(p.storey) ?? 0) - (sr.get(q.storey) ?? 0)) || String(p.grid).localeCompare(String(q.grid), 'en', { numeric: true }) || p.test.localeCompare(q.test));
  numberGroups(groups);
  groups.forEach((g) => {
    g.status = g.resolved ? 'Resolved' : g.clashes.reduce((s, c) => (STATUS_RANK[c.rec.status] < STATUS_RANK[s] ? c.rec.status : s), 'Resolved');
    g.kinds = g.resolved ? [g.resolvedRec.rec.info.kind] : [...new Set(g.clashes.map((c) => c.kind))];
    g.facts = g.resolved ? [factOf(g.resolvedRec.rec.info)] : g.clashes.map((c) => c.rec.info).map(factOf);
  });
  state.groups = groups;
  fillFilters();
  applyFilters();
}

const elOf = (r) => state.models.find((m) => m.id === r.m)?.parsed.elements[r.e];
const modelOf = (r) => state.models.find((m) => m.id === r.m);

function fillFilters() {
  const cnt = (f) => state.groups.filter(f).length;
  $('fStatus').innerHTML = STATUSES.map((s) => `<span class="chip${state.filters.status.has(s) ? '' : ' off'}" data-s="${s}" title="${CHIP_HELP}"><span class="badge st-${s}">${s}</span><b>${fmt(cnt((g) => g.status === s))}</b></span>`).join('');
  $('fKind').innerHTML = KINDS.map((k) => `<span class="chip${state.filters.kind.has(k) ? '' : ' off'}" data-k="${k}" title="${esc(KIND_HELP[k])}\n${CHIP_HELP}"><span class="badge k-${k}">${k}</span><b>${fmt(cnt((g) => g.kinds.includes(k)))}</b></span>`).join('');
  $('fStatus').querySelectorAll('.chip').forEach((c) => c.onclick = (e) => { state.filters.status = chipClick(state.filters.status, c.dataset.s, e, ['New', 'Active']); fillFilters(); applyFilters(); });
  $('fKind').querySelectorAll('.chip').forEach((c) => c.onclick = (e) => { state.filters.kind = chipClick(state.filters.kind, c.dataset.k, e, KINDS); fillFilters(); applyFilters(); });
  const keep = (sel, values, label) => {
    const cur = sel.value;
    sel.innerHTML = `<option value="">${label}</option>` + values.map((v) => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
  };
  keep($('fTest'), [...new Set(state.groups.map((g) => g.testName))], 'All tests');
  const sr = storeyRank();
  keep($('fStorey'), [...new Set(state.groups.map((g) => g.storey))].sort((a, b) => (sr.get(a) ?? 0) - (sr.get(b) ?? 0)), 'All storeys');
}

function groupText(g) {
  if (g.resolved) { const i = g.resolvedRec.rec.info; return `${i.a.name} ${i.a.tag} ${i.b.name} ${i.b.tag} ${g.id}`.toLowerCase(); }
  return g.clashes.map((c) => { const a = elOf(c.a), b = elOf(c.b); return `${a.name} ${a.tag} ${b.name} ${b.tag} ${c.id}`; }).join(' ').toLowerCase() + ' ' + g.id.toLowerCase();
}

// ---- overview: counts by models, level and element types; a click on a row filters (like the table per model in Compare)
const SEP = ' \u00d7 ';
/** What the overview counts of one clash. In a test of a discipline with itself, A x B and B x A are the same pair. */
function factOf(i) {
  const join = (x, y) => { const [a, b] = i.testName.split(SEP); return (a === (b || '').split(' ')[0] ? [x, y].sort() : [x, y]).join(SEP); };
  const cat = (t) => (/^IFC/.test(t) ? t : String(t || 'Element').toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()));
  return { kind: i.kind, pair: join(i.a.model.split(' \u00b7 ')[0], i.b.model.split(' \u00b7 ')[0]), type: join(cat(i.a.ifcType), cat(i.b.ifcType)) };
}
const OV = { pair: { tab: 'Models', head: 'Models', all: 'All models' }, level: { tab: 'Level', head: 'Level', all: 'All levels' }, type: { tab: 'Type', head: 'Element types', all: 'All types' } };
const pickOf = (dim) => (dim === 'level' ? $('fStorey').value : state.filters[dim]);

/** Clashes of a group that pass the kind, model and type filters. skip: the overview column that is being counted. */
function shownFacts(g, skip) {
  const F = state.filters;
  return g.facts.filter((f) => F.kind.has(f.kind) && (skip === 'pair' || !F.pair || f.pair === F.pair) && (skip === 'type' || !F.type || f.type === F.type));
}
function groupPasses(g, q, skip) {
  const ft = $('fTest').value, fs = $('fStorey').value;
  return state.filters.status.has(g.status) && (!ft || g.testName === ft) && (skip === 'level' || !fs || g.storey === fs) && q(g.text ??= groupText(g));
}
/** @returns { all: [groups, clashes], rows: [[name, groups, clashes]] } of the clashes that pass every other filter */
function overviewOf(dim) {
  const q = finder($('search').value), rows = new Map(), all = [0, 0];
  const add = (k, n) => { const r = rows.get(k) || rows.set(k, [k, 0, 0]).get(k); r[1]++; r[2] += n; };
  for (const g of state.groups) {
    if (!groupPasses(g, q, dim)) continue;
    const facts = shownFacts(g, dim);
    if (!facts.length) continue;
    all[0]++; all[1] += facts.length;
    if (dim === 'level') { add(g.storey, facts.length); continue; }
    const n = new Map();
    for (const f of facts) n.set(f[dim], (n.get(f[dim]) || 0) + 1);
    for (const [k, c] of n) add(k, c);
  }
  const pick = pickOf(dim);
  if (pick && !rows.has(pick)) rows.set(pick, [pick, 0, 0]); // chosen, but the other filters leave nothing of it
  const out = [...rows.values()];
  if (dim === 'level') { const at = new Map([...$('fStorey').options].map((o, i) => [o.value, i])); out.sort((a, b) => at.get(a[0]) - at.get(b[0])); }
  else out.sort((a, b) => b[2] - a[2] || a[0].localeCompare(b[0]));
  return { all, rows: out };
}
function renderOverview() {
  $('overview').hidden = !state.ran || !state.groups.length;
  if ($('overview').hidden) return;
  state.ovTab ||= new Set(state.groups.flatMap((g) => g.facts.map((f) => f.pair))).size > 1 ? 'pair' : 'level';
  const dim = state.ovTab, { all, rows } = overviewOf(dim), pick = pickOf(dim);
  $('ovTabs').innerHTML = Object.entries(OV).map(([k, v]) => `<button data-ov="${k}" class="${k === dim ? 'on' : ''}${pickOf(k) ? ' set' : ''}" aria-pressed="${k === dim}"${pickOf(k) ? ` title="${esc(pickOf(k))}"` : ''}>${v.tab}</button>`).join('') +
    (Object.keys(OV).some(pickOf) ? '<button class="clr" data-ov="" title="Show all models, levels and types">Clear</button>' : '');
  const short = dim === 'pair' ? shortNames(rows.flatMap((r) => r[0].split(SEP))) : null;
  $('ovHead').textContent = OV[dim].head;
  const row = ([name, g, c], label) => `<tr data-model="${esc(name)}" class="${pick === name ? 'on' : ''}" tabindex="0" title="${esc(name || OV[dim].all)}"><td class="nm">${label}</td><td${g ? '' : ' class="c-0"'}>${fmt(g)}</td><td${c ? '' : ' class="c-0"'}>${fmt(c)}</td></tr>`;
  $('ovRows').innerHTML = row(['', ...all], OV[dim].all) + rows.map((r) => row(r, dim === 'pair' ? r[0].split(SEP).map((n) => esc(short.get(n) || n)).join('<br>\u00d7&nbsp;') : esc(r[0]))).join('');
}
function pickOverview(name) {
  const dim = state.ovTab;
  if (pickOf(dim) === name) name = ''; // a second click on the row takes the filter off
  if (dim === 'level') $('fStorey').value = name; else state.filters[dim] = name;
  showOverview();
}
/** Back from one clash to all clashes that the filters show. */
function showOverview() {
  state.sel = { g: -1, c: 0 };
  applyFilters();
  fitShown();
}
$('ovTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.ov) { state.ovTab = b.dataset.ov; renderOverview(); $('overview').scrollTop = 0; return; }
  state.filters.pair = state.filters.type = $('fStorey').value = '';
  showOverview();
});
$('ovRows').addEventListener('click', (e) => { const r = e.target.closest('tr'); if (r) pickOverview(r.dataset.model); });
$('ovRows').addEventListener('keydown', (e) => {
  const r = e.key === 'Enter' || e.key === ' ' ? e.target.closest('tr') : null;
  if (!r) return;
  e.preventDefault(); e.stopPropagation();
  const name = r.dataset.model;
  pickOverview(name);
  [...$('ovRows').children].find((x) => x.dataset.model === name)?.focus();
});

/** The single clashes that the filters show. */
function shownClashes(g) {
  const on = new Set(shownFacts(g));
  return g.clashes.filter((_, i) => on.has(g.facts[i]));
}
/** Zoom to all clashes that the filters show. */
function fitShown() {
  const box = new THREE.Box3(), p = new THREE.Vector3();
  for (const g of state.view) if (!g.resolved) for (const c of shownClashes(g)) box.expandByPoint(p.set(...c.point));
  fitBox(box.isEmpty() ? sceneBounds() : box.expandByScalar(3));
}

function applyFilters() {
  const q = finder($('search').value);
  const cur = state.view[state.sel.g];
  state.view = state.groups.filter((g) => groupPasses(g, q) && shownFacts(g).length);
  state.sel.g = cur ? state.view.indexOf(cur) : -1;
  renderOverview();
  renderList();
  if (state.sel.g < 0) { showSelection(false); renderDetails(); } // nothing chosen: 3D shows every clash of the list
}

const NOT_TESTED = 'The models changed after the last run, so they are not tested yet.<br><br>Click <b>Run clash tests</b>.';
function renderList() {
  const box = $('list');
  if (!state.ran) return;
  if (!state.view.length) { box.innerHTML = `<div class="empty">${state.groups.length ? state.clashes.length || state.tested === modelsNow() ? 'No clash group matches the filters.' : NOT_TESTED : state.tested === modelsNow() ? 'No clashes found. 🎉' : NOT_TESTED}</div>`; return; }
  const MAX = 1500;
  box.innerHTML = state.view.slice(0, MAX).map((g, k) => {
    let title, sub;
    if (g.resolved) {
      const i = g.resolvedRec.rec.info;
      title = `${i.a.name}`;
      sub = `${g.testName} · ${i.kind} · ${g.storey}${g.grid ? ' · ' + g.grid : ''} · resolved`;
    } else {
      const a = elOf(g.a), shown = shownFacts(g).length;
      title = a.name;
      sub = `${g.testName} · ${g.kinds.join(', ')} · ${shown < g.clashes.length ? `${shown} of ` : ''}${g.clashes.length} clash${g.clashes.length > 1 ? 'es' : ''} · ${g.storey}${g.grid ? ' · ' + g.grid : ''}`;
    }
    const col = { New: '#ef4444', Active: '#f59e0b', Approved: '#10b981', Resolved: '#64748b' }[g.status];
    return `<div class="g${k === state.sel.g || state.multi.has(groupKey(g)) ? ' sel' : ''}" data-k="${k}"><span class="bar" style="background:${col}"></span>
      <div class="t"><div class="n">${g.id} · ${esc(title)}</div><div class="s">${esc(sub)}</div></div>
      <span style="display:flex;gap:4px;align-items:flex-start">${cmtBadge(g)}<span class="badge st-${g.status}">${g.status}</span></span></div>`;
  }).join('') + (state.view.length > MAX ? `<div class="empty">${fmt(state.view.length - MAX)} more groups: narrow the filters.</div>` : '');
  box.querySelectorAll('.g').forEach((r) => r.addEventListener('click', (e) => clickGroup(Number(r.dataset.k), e)));
}
// ---- several groups together: Ctrl + click one by one, Shift + click a range, Ctrl + A all that the filters show
const groupKey = (g) => (g.resolved ? g.resolvedRec.key : `${g.test}|${elOf(g.a).guid}`);
const multiGroups = () => state.view.filter((g) => state.multi.has(groupKey(g)));
let lastRow = -1; // where a range starts
function clickGroup(k, e) {
  if (!e.ctrlKey && !e.metaKey && !e.shiftKey) { state.multi.clear(); lastRow = k; selectGroup(k); return; }
  const cur = state.sel.g;
  if (!state.multi.size && cur >= 0) state.multi.add(groupKey(state.view[cur]));
  if (e.shiftKey) {
    const from = lastRow >= 0 ? lastRow : cur >= 0 ? cur : k;
    for (let i = Math.min(from, k); i <= Math.max(from, k); i++) if (state.view[i]) state.multi.add(groupKey(state.view[i]));
    window.getSelection()?.removeAllRanges();
  } else {
    const key = groupKey(state.view[k]);
    if (state.multi.has(key)) state.multi.delete(key); else state.multi.add(key);
    lastRow = k;
  }
  showMulti();
}
function selectAllGroups() { if (state.view.length) { state.multi = new Set(state.view.map(groupKey)); showMulti(); } }
function showMulti() {
  const list = multiGroups();
  if (list.length === 1) { state.multi.clear(); selectGroup(state.view.indexOf(list[0])); return; }
  state.sel = { g: -1, c: 0 };
  renderList();
  showSelection(false);
  renderDetails();
}
/** Details of several groups: one status or one discipline for all of them. */
function renderMulti(box, list) {
  const n = {};
  for (const g of list) n[g.status] = (n[g.status] || 0) + 1;
  box.innerHTML = `<div class="card" id="multiCard"><b style="font-size:14px">${fmt(list.length)} groups selected</b>
    <div style="color:var(--muted);font-size:12px;margin:2px 0 8px">${STATUSES.filter((s) => n[s]).map((s) => `${s} ${fmt(n[s])}`).join(' · ')}</div>
    <div class="row"><select id="mStatus" aria-label="Status of all selected groups"><option value="">Set status...</option>${STATUSES.map((s) => `<option>${s}</option>`).join('')}</select>
    <select id="mAssign" aria-label="Assign all selected groups"><option value="">Assign to...</option>${['ARC', 'CST', 'MEP'].map((d) => `<option>${d}</option>`).join('')}</select>
    <button class="btn small" id="mClear">Clear selection</button></div>
    <p style="color:var(--muted);font-size:12px;margin:8px 0 0">Ctrl+Click adds or removes a group, Shift+Click takes a range, Ctrl+A all groups in the list.</p></div>`;
  const all = () => list.flatMap((g) => (g.resolved ? [g.resolvedRec.rec] : g.clashes.map((x) => x.rec)));
  $('mClear').onclick = () => { state.multi.clear(); showMulti(); };
  $('mStatus').onchange = () => {
    const s = $('mStatus').value, before = state.view.length;
    if (!s) return;
    for (const r of all()) r.status = s;
    for (const g of list) { for (const x of g.clashes) x.status = s; g.status = s; }
    saveDb(list.flatMap(groupKeys));
    fillFilters();
    applyFilters();
    toast(`${fmt(list.length)} groups are now ${s}.${state.view.length < before ? ` The list does not show ${s}: click ${s} above it to see them.` : ''}`, 'success', 6000);
  };
  $('mAssign').onchange = () => { const d = $('mAssign').value; if (!d) return; for (const r of all()) r.assignee = d; saveDb(list.flatMap(groupKeys)); toast(`${fmt(list.length)} groups are assigned to ${d}.`, 'success'); };
}

// =====================================================================================
// selection, 3D highlight, section box
// =====================================================================================
function currentGroup() { return state.view[state.sel.g] || null; }
function currentClash() { const g = currentGroup(); return g && !g.resolved ? g.clashes[state.sel.c] || g.clashes[0] : null; }

function selectGroup(k, c = -1, opt = {}) {
  if (k < 0 || k >= state.view.length) return;
  state.multi.clear();
  if (c < 0) c = Math.max(0, state.view[k].clashes.indexOf(shownClashes(state.view[k])[0])); // the first one that the filters show
  state.sel = { g: k, c };
  renderList();
  const row = $('list').querySelector(`.g[data-k="${k}"]`);
  if (row && !opt.noScroll) row.scrollIntoView({ block: 'nearest' });
  showSelection(true);
  renderDetails();
}

function clashBox(c) {
  const p = new THREE.Vector3(...c.point);
  const a = boxMmToScene(elOf(c.a).bboxMm), b = boxMmToScene(elOf(c.b).bboxMm);
  const ov = a.clone().intersect(b);
  const box = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(3, 3, 3));
  if (!ov.isEmpty()) box.union(ov.expandByScalar(0.6));
  // keep it reasonable when two long elements overlap over a large length
  const s = box.getSize(new THREE.Vector3());
  if (Math.max(s.x, s.y, s.z) > 12) box.setFromCenterAndSize(p, new THREE.Vector3(Math.min(s.x, 8), Math.min(s.y, 8), Math.min(s.z, 8)));
  return box;
}

function resolvedPair(g) {
  // a resolved clash: show its elements if they still exist
  const i = g.resolvedRec.rec.info;
  const find = (guid) => { for (const m of state.models) { const e = m.parsed.elements.findIndex((x) => x.guid === guid); if (e >= 0) return { m: m.id, e }; } return null; };
  return { a: find(i.a.guid), b: find(i.b.guid), pointMm: i.pointMm };
}

function showSelection(fit, keepPlace = false) {
  if (!keepPlace) state.place = null;
  const g = currentGroup();
  const c = currentClash();
  let box = null;
  if (c) {
    marker.position.set(...c.point);
    marker.visible = true;
    box = clashBox(c);
  } else if (g && g.resolved) {
    const r = resolvedPair(g);
    const [ox, oy, oz] = state.origin || [0, 0, 0];
    const p = new THREE.Vector3(r.pointMm[0] / 1000 - ox, r.pointMm[2] / 1000 - oy, -r.pointMm[1] / 1000 - oz);
    marker.position.copy(p);
    marker.visible = true;
    box = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(4, 4, 4));
  } else {
    marker.visible = false;
  }
  secBox.orig = box ? box.clone() : null;
  secBox.cur = box ? box.clone() : null;
  setSectionBox($('optBox').checked ? secBox.cur : null);
  applyVisuals();
  if (fit && box) fitBox(box.clone().expandByScalar(0.5));
}

function setSectionBox(box) {
  if (!box) {
    renderer.clippingPlanes = [];
    boxHelper.visible = false;
  } else {
    renderer.clippingPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), -box.min.x), new THREE.Plane(new THREE.Vector3(-1, 0, 0), box.max.x),
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -box.min.y), new THREE.Plane(new THREE.Vector3(0, -1, 0), box.max.y),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), -box.min.z), new THREE.Plane(new THREE.Vector3(0, 0, -1), box.max.z)
    ];
    boxHelper.box.copy(box);
    boxHelper.visible = true;
  }
  redraw();
}

// ---- Section Box handles: push / pull each side, move, reset (same handles as the Compare / View page)
const secBox = { cur: null, orig: null };
const BOX_FACES = [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]];
const CHEVRON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 5 16 12 9 19"/></svg>';
const boxUi = { faces: [], move: null, reset: null };
const pv = new THREE.Vector3();
function makeBoxUi() {
  if (boxUi.faces.length) return;
  const host = $('viewer');
  BOX_FACES.forEach((_, i) => {
    const b = document.createElement('button');
    b.className = 'boxHandle';
    b.title = 'Drag to push or pull this side of the box';
    b.innerHTML = CHEVRON;
    b.addEventListener('pointerdown', (e) => dragFace(e, i));
    host.appendChild(b);
    boxUi.faces.push(b);
  });
  boxUi.move = document.createElement('button');
  boxUi.move.className = 'boxTool';
  boxUi.move.title = 'Drag to move the box';
  boxUi.move.textContent = '✥';
  boxUi.move.addEventListener('pointerdown', dragMove);
  boxUi.reset = document.createElement('button');
  boxUi.reset.className = 'boxTool';
  boxUi.reset.title = 'Reset the box to the original clash box';
  boxUi.reset.textContent = '⟲';
  boxUi.reset.addEventListener('click', resetSectionBox);
  host.append(boxUi.move, boxUi.reset);
}
function boxEdited() {
  if (!secBox.cur || !secBox.orig) return false;
  return !secBox.cur.equals(secBox.orig);
}
function placeBoxUi() {
  makeBoxUi();
  const on = $('optBox').checked && secBox.cur && !secBox.cur.isEmpty();
  const all = [...boxUi.faces, boxUi.move, boxUi.reset];
  if (!on) { for (const b of all) b.style.display = 'none'; $('btnBoxReset').disabled = true; return; }
  $('btnBoxReset').disabled = !boxEdited();
  const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
  const toScreen = (p) => { pv.copy(p).project(camera); return pv.z > 1 ? null : [(pv.x + 1) / 2 * w, (1 - pv.y) / 2 * h]; };
  const c = secBox.cur.getCenter(new THREE.Vector3());
  const half = secBox.cur.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  BOX_FACES.forEach(([ax, sg], i) => {
    const d = new THREE.Vector3(); d[ax] = sg;
    const p = c.clone().addScaledVector(d, half[ax]);
    const sc = toScreen(p);
    const b = boxUi.faces[i];
    if (!sc || sc[0] < -20 || sc[1] < -20 || sc[0] > w + 20 || sc[1] > h + 20) { b.style.display = 'none'; return; }
    const dir = axisOnScreen(camera, p, d, w, h);
    b.style.display = 'grid';
    b.style.left = `${sc[0]}px`;
    b.style.top = `${sc[1]}px`;
    b.firstChild.style.transform = `rotate(${Math.atan2(dir.y, dir.x)}rad)`;
  });
  const sc = toScreen(c.clone().add(new THREE.Vector3(-half.x, half.y, -half.z))) || toScreen(c);
  if (!sc) { boxUi.move.style.display = boxUi.reset.style.display = 'none'; return; }
  boxUi.move.style.display = boxUi.reset.style.display = 'grid';
  boxUi.move.style.left = `${sc[0] - 14}px`; boxUi.move.style.top = `${sc[1] - 22}px`;
  boxUi.reset.style.left = `${sc[0] + 14}px`; boxUi.reset.style.top = `${sc[1] - 22}px`;
}
function trackBoxDrag(e, onMove) {
  e.preventDefault();
  e.stopPropagation();
  const x0 = e.clientX, y0 = e.clientY;
  const move = (ev) => { onMove(ev.clientX - x0, ev.clientY - y0); setSectionBox(secBox.cur); };
  const up = () => { window.removeEventListener('pointermove', move); for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up); };
  window.addEventListener('pointermove', move);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up);
}
function worldPerPx(at) {
  return 2 * camera.position.distanceTo(at) * Math.tan(camera.fov * Math.PI / 360) / renderer.domElement.clientHeight;
}
function dragFace(e, i) {
  const [ax, sg] = BOX_FACES[i];
  const c0 = secBox.cur.getCenter(new THREE.Vector3());
  const half = secBox.cur.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const d = new THREE.Vector3(); d[ax] = sg;
  const p = c0.clone().addScaledVector(d, half[ax]);
  const axis = axisOnScreen(camera, p, d, renderer.domElement.clientWidth, renderer.domElement.clientHeight);
  const h0 = half[ax];
  trackBoxDrag(e, (dx, dy) => {
    const t = Math.max(dragAlong(axis, dx, dy), 0.05 - 2 * h0); // keep at least 5 cm
    const cNew = c0.clone().addScaledVector(d, t / 2);
    const hv = half.clone(); hv[ax] = h0 + t / 2;
    secBox.cur.set(cNew.clone().sub(hv), cNew.clone().add(hv));
  });
}
function dragMove(e) {
  const c0 = secBox.cur.getCenter(new THREE.Vector3());
  const half = secBox.cur.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const wpp = worldPerPx(c0);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  trackBoxDrag(e, (dx, dy) => {
    const cNew = c0.clone().addScaledVector(right, dx * wpp).addScaledVector(up, -dy * wpp);
    secBox.cur.set(cNew.clone().sub(half), cNew.clone().add(half));
  });
}
afterRender = placeBoxUi;
function resetSectionBox() {
  if (!secBox.orig) return;
  secBox.cur = secBox.orig.clone();
  if (!$('optBox').checked) $('optBox').checked = true;
  setSectionBox(secBox.cur);
}

const outlines = new THREE.Group(); // where the elements of the chosen clash are, when their model is unloaded
scene.add(outlines);
function drawOutlines(c) {
  for (const l of [...outlines.children]) { outlines.remove(l); l.geometry.dispose(); l.material.dispose(); }
  if (!c) return;
  for (const [r, col] of [[c.a, COL_A], [c.b, COL_B]]) if (modelOf(r)?.away) outlines.add(new THREE.Box3Helper(boxMmToScene(elOf(r).bboxMm), col));
}
function applyVisuals() {
  const g = currentGroup();
  const c = currentClash();
  drawOutlines(c);
  const hiA = new Map(), hiB = new Map(); // model id -> Set(element index)
  const add = (map, r) => { if (!r) return; if (!map.has(r.m)) map.set(r.m, new Set()); map.get(r.m).add(r.e); };
  const several = g || state.place ? [] : multiGroups();
  if (g && !g.resolved) for (const x of g.clashes) { add(hiA, x.a); add(hiB, x.b); }
  else if (several.length) for (const x of several) for (const y of x.clashes) { add(hiA, y.a); add(hiB, y.b); }
  if (several.length) { /* done above */ } else if (!g && state.place) state.place.forEach((r, i) => add(i ? hiB : hiA, r));
  else if (!g && state.ran) for (const x of state.view) if (!x.resolved) for (const y of shownClashes(x)) { add(hiA, y.a); add(hiB, y.b); }
  if (g && g.resolved) { const r = resolvedPair(g); add(hiA, r.a); add(hiB, r.b); }
  const any = hiA.size + hiB.size > 0;
  const dim = $('optDim').checked && any;
  const only = $('optOnly').checked && any;
  for (const m of state.models) {
    const b = m.batch;
    if (!b) continue;
    setDimmed(b, dim && !only);
    const sa = hiA.get(m.id), sb = hiB.get(m.id), light = b.levelIds?.[detailLevel];
    m.parsed.elements.forEach((el, i) => {
      const isA = sa?.has(i), isB = sb?.has(i);
      const shape = g && (isA || isB) ? el.geometryId : light?.get(el.geometryId) ?? el.geometryId;
      if (b.getGeometryIdAt(el.instanceId) !== shape) b.setGeometryIdAt(el.instanceId, shape);
      if (isA || isB) {
        const cur = c && ((isA && c.a.m === m.id && c.a.e === i) || (isB && c.b.m === m.id && c.b.e === i));
        b.setVisibleAt(el.instanceId, true);
        // item 2 is see-through so item 1 inside it (pipe in wall, sign in wall) stays visible
        b.setColorAt(el.instanceId, flat(isA ? COL_A : COL_B, isA ? (cur || !c ? 1 : 0.55) : (cur || !c ? 0.5 : 0.3)));
      } else if (only) {
        b.setVisibleAt(el.instanceId, false);
      } else {
        const a = dim ? Math.min(0.12, el.color[3]) : el.color[3];
        b.setVisibleAt(el.instanceId, a > 0.01);
        if (a > 0.01) b.setColorAt(el.instanceId, natural(a));
      }
    });
  }
  redraw();
}

// picking: click an element that takes part in a clash to open its group
const raycaster = new THREE.Raycaster();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { if (e.button === 0) downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || e.button !== 0) return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved > 5) return;
  const r = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const hits = raycaster.intersectObjects(state.models.map((m) => m.batch).filter(Boolean), false);
  const planes = renderer.clippingPlanes;
  for (const h of hits) {
    if (planes.some((p) => p.distanceToPoint(h.point) < 0)) continue;
    const m = state.models.find((x) => x.batch === h.object);
    const ei = m.parsed.byInstance[h.batchId];
    const el = m.parsed.elements[ei];
    if (el.color[3] < 0.05) continue;
    const k = state.view.findIndex((g) => !g.resolved && g.clashes.some((x) => (x.a.m === m.id && x.a.e === ei) || (x.b.m === m.id && x.b.e === ei)));
    if (k >= 0) {
      const ci = state.view[k].clashes.findIndex((x) => (x.a.m === m.id && x.a.e === ei) || (x.b.m === m.id && x.b.e === ei));
      selectGroup(k, Math.max(0, ci));
    } else {
      toast(`${el.name}\nID ${el.tag || '-'} · ${el.ifcType} · ${m.disc} · no clash in the current list`, 'info', 4000);
    }
    return;
  }
});

// =====================================================================================
// details panel
// =====================================================================================
function elCard(cls, label, el, model) {
  return `<div class="el ${cls}"><small>${label} · ${esc(model?.disc || '')}</small><b>${esc(el.name)}</b>
    ${model?.away ? '<small><i>Model unloaded: only an outline is shown. Click Reload under Models.</i></small>' : ''}<small>ID ${esc(el.tag || '-')} · ${esc(el.ifcType)}</small><small>${esc(el.props?.Type || '')}</small><small>${esc(el.storey)} · ${esc(model?.name || '')}</small></div>`;
}

function renderDetails() {
  const box = $('rightBody');
  const g = currentGroup();
  const several = g ? [] : multiGroups();
  if (several.length > 1) { renderMulti(box, several); return; }
  if (!g) { box.innerHTML = `<div class="empty">Select a clash group in the list.${state.ran && state.view.length > 1 ? '<br><br>Ctrl+Click or Shift+Click: several groups, to change their status together.' : ''}</div>`; return; }
  const statusSel = `<select id="dStatus">${STATUSES.map((s) => `<option${s === g.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`;
  const rec0 = g.resolved ? g.resolvedRec.rec : g.clashes[0].rec;
  const assignee = `<select id="dAssign"><option value="">Assign to...</option>${['ARC', 'CST', 'MEP'].map((d) => `<option${rec0.assignee === d ? ' selected' : ''}>${d}</option>`).join('')}</select>`;
  let body;
  if (g.resolved) {
    const i = g.resolvedRec.rec.info;
    body = `<div class="card"><h4>Resolved since last run</h4>
      <div class="pair"><div class="el a"><small>Item 1 · ${esc(i.a.model)}</small><b>${esc(i.a.name)}</b><small>ID ${esc(i.a.tag)} · ${esc(i.a.ifcType)}</small></div>
      <div class="el b"><small>Item 2 · ${esc(i.b.model)}</small><b>${esc(i.b.name)}</b><small>ID ${esc(i.b.tag)} · ${esc(i.b.ifcType)}</small></div></div>
      <div class="kv" style="margin-top:8px"><div>Type</div><div>${esc(i.kind)}</div><div>Was</div><div>${fmt(i.distMm)} mm</div><div>Location</div><div>${esc(g.grid || '-')} : ${esc(g.storey)}</div></div></div>`;
  } else {
    const c = currentClash();
    const ea = elOf(c.a), eb = elOf(c.b);
    const j = state.lastJump && state.lastJump.key === c.key ? state.lastJump.result : null;
    body = `
      <div class="card">
        <div class="row" style="justify-content:space-between;margin-bottom:8px"><b>${c.id} · <span class="badge k-${c.kind}" title="${esc(KIND_HELP[c.kind])}">${c.kind}</span></b>
          <button class="btn revit small" id="dJump">Jump to Revit ➜</button></div>
        <div class="pair">${elCard('a', 'Item 1', ea, modelOf(c.a))}${elCard('b', 'Item 2', eb, modelOf(c.b))}</div>
        <div class="kv" style="margin-top:8px">
          <div>${c.kind === 'Clearance' ? 'Distance' : 'Overlap'}</div><div>${c.kind === 'Clearance' ? (c.distMm > 0 ? fmt(c.distMm) + ' mm apart' : c.distMm ? `touching, ${fmt(-c.distMm)} mm into each other` : 'touching') : fmt(-c.distMm) + ' mm'}</div>
          <div>Location</div><div>${esc(c.grid || '-')} : ${esc(c.storey)}</div>
          <div>Test</div><div>${esc(c.testName)}</div>
          <div>Found</div><div>${new Date(c.rec.first).toLocaleString('en-GB')}</div>
        </div>
        ${j ? `<div style="margin-top:8px;font-size:12px;padding:6px 8px;border-radius:6px;background:${j.ok ? '#ecfdf5' : '#fef2f2'}"><b>Revit:</b> ${esc(j.message)}</div>` : ''}
      </div>
      <div class="card"><h4>Clashes in this group (${g.clashes.length})</h4>
        ${g.clashes.map((x, k) => { const b = elOf(x.b); return `<div class="cl${x === c ? ' sel' : ''}" data-c="${k}"><b>${x.id}</b><div style="min-width:0"><div class="s">${esc(b.name)}</div><div class="s">ID ${esc(b.tag || '-')} · ${x.kind}</div></div><span class="mono" style="font-size:11px">${fmt(x.distMm)}</span></div>`; }).join('')}
      </div>`;
  }
  box.innerHTML = `
    <div class="card">
      <div class="row" style="justify-content:space-between"><b style="font-size:14px">${g.id}</b><span class="badge st-${g.status}">${g.status}</span></div>
      <div style="color:var(--muted);font-size:12px;margin:2px 0 8px">${esc(g.testName)} · ${esc(g.grid || '-')} : ${esc(g.storey)}</div>
      <div class="row">${statusSel}${assignee}</div>
    </div>${commentsCardHtml(g, rec0)}${body}`;
  const recs = () => (g.resolved ? [g.resolvedRec.rec] : g.clashes.map((x) => x.rec));
  $('dStatus').onchange = () => {
    for (const r of recs()) r.status = $('dStatus').value;
    for (const x of g.clashes) x.status = x.rec.status;
    g.status = $('dStatus').value;
    saveDb(groupKeys(g));
    fillFilters();
    renderList();
    renderDetails();
  };
  $('dAssign').onchange = () => { for (const r of recs()) r.assignee = $('dAssign').value; saveDb(groupKeys(g)); };
  bindCommentsCard(g, recs);
  if (!g.resolved) {
    $('dJump').onclick = jumpToRevit;
    box.querySelectorAll('.cl').forEach((r) => r.addEventListener('click', () => { state.sel.c = Number(r.dataset.c); showSelection(true); renderDetails(); }));
  }
}

// =====================================================================================
// team comments (shared folder, see comments.js). A comment belongs to a clash group: it keeps the keys of the
// group's clashes (test + both GlobalIds), so it is found again in later runs.
// =====================================================================================
injectCommentCss();
const comments = createComments({ toast, onChange: () => onCommentsChange() });
window.__mcComments = comments;
function groupKeys(g) { return g.resolved ? [g.resolvedRec.key] : g.clashes.map((c) => c.key); }
function groupGuids(g) {
  if (g.resolved) { const i = g.resolvedRec.rec.info; return [i.a.guid, i.b.guid]; }
  const c = g.clashes[0];
  return [elOf(c.a).guid, elOf(c.b).guid];
}
function groupComments(g) { return comments.forClash(groupKeys(g), groupGuids(g)); }
function groupCommentText(g, old) {
  const t = threadsText(groupComments(g));
  return [t, old ? `(old note) ${old}` : ''].filter(Boolean).join('\n');
}
function cmtBadge(g) {
  const list = groupComments(g);
  if (!list.length) return '';
  const open = list.filter((c) => c.status === 'active').length;
  return `<span class="mcc-badge${open ? '' : ' done'}" title="${list.length} comment(s), ${open} open">💬${open || list.length}</span>`;
}
function mmFromScene(v) {
  const [ox, oy, oz] = state.origin || [0, 0, 0];
  return [(v.x + ox) * 1000, -(v.z + oz) * 1000, (v.y + oy) * 1000];
}
function sceneFromMm(a) {
  const [ox, oy, oz] = state.origin || [0, 0, 0];
  const [x, y, z] = Array.isArray(a) ? a : [a.x, a.y, a.z]; // an issue made in Compare / View: { x, y, z }
  return new THREE.Vector3(x / 1000 - ox, z / 1000 - oy, -y / 1000 - oz);
}
function captureView() {
  const b = secBox.cur && $('optBox').checked ? secBox.cur : null;
  return { camera: mmFromScene(camera.position), target: mmFromScene(controls.target), box: b ? { min: mmFromScene(b.min), max: mmFromScene(b.max) } : null };
}
function clashTarget(g) {
  const [guid, guid2] = groupGuids(g);
  let name, model;
  if (g.resolved) { const i = g.resolvedRec.rec.info; name = `${i.a.name} × ${i.b.name}`; model = `${i.a.model} × ${i.b.model}`; }
  else { const c = g.clashes[0]; name = `${elOf(c.a).name} × ${elOf(c.b).name}`; model = `${modelOf(c.a).name} × ${modelOf(c.b).name}`; }
  return { kind: 'clash', mode: 'clash', clashKeys: groupKeys(g), clashKey: currentGroup() === g ? currentClash()?.key : undefined, guid, guid2, name, group: g.id, testName: g.testName, storey: g.storey, grid: g.grid || '', model };
}
function commentsCardHtml(g, rec0) {
  const list = groupComments(g);
  const open = list.find((c) => c.id === state.cmtOpen);
  const old = rec0.comment ? `<div class="oldNote" style="border-radius:8px;padding:8px;margin:6px 0;font-size:12px"><b>Old note</b> <small style="color:#64748b">this browser only</small>
    <div style="white-space:pre-wrap;margin:3px 0">${esc(rec0.comment)}</div><button class="mcc-link" id="dOldShare">Make it an issue for the team</button> <button class="mcc-link" id="dOldDel">Delete</button></div>` : '';
  return `<div class="card" id="cmtCard"><h4 style="display:flex;align-items:center">Issues ${list.length ? `(${list.length})` : ''}
      <span style="margin-left:auto;display:flex;gap:4px"><button class="btn small" id="cmtTable" title="All issues in a table, with filters">☰ Table</button><button class="btn small primary" id="cmtCardNew" title="New issue on this clash group, with a screenshot">+ New issue</button></span></h4>
    <div style="margin:0 -4px 8px;border:1px solid #e2e8f0;border-radius:6px">${barHtml(comments)}</div>
    ${old}${g.status === 'Resolved' && list.some((c) => c.status === 'active') ? '<div class="fxHint" style="margin:6px 0">This clash is Resolved, but its issue is still active. Open the issue and close it too.</div>' : ''}${list.length ? list.map((c) => c === open ? `<div style="border:1px solid #bae6fd;border-radius:8px;padding:8px;margin:6px 0"><div class="mcc-link" data-close="1" style="float:right">▲</div>${issues.detailHtml(c, { tab: state.cmtTab })}</div>` : itemHtml(c, false)).join('')
      : '<div style="color:var(--muted);font-size:12px">No issues on this clash group.</div>'}</div>`;
}
function bindCommentsCard(g, recs) {
  const card = $('cmtCard');
  if (!card) return;
  bindBar(card, comments);
  $('cmtCardNew').onclick = () => issues.openNew();
  $('cmtTable').onclick = () => issues.openTable();
  card.querySelectorAll('.mcc-item').forEach((el) => el.addEventListener('click', () => { state.cmtOpen = el.dataset.id; state.cmtTab = 'shot'; renderDetails(); }));
  card.querySelector('[data-close]')?.addEventListener('click', () => { state.cmtOpen = null; renderDetails(); });
  const c = groupComments(g).find((x) => x.id === state.cmtOpen);
  if (c) issues.bindDetail(card, c, { rerender: (tab) => { state.cmtTab = tab; renderDetails(); }, onDeleted: () => { state.cmtOpen = null; } });
  const clearOld = () => { for (const r of recs()) r.comment = ''; saveDb(groupKeys(g)); renderDetails(); };
  if ($('dOldShare')) $('dOldShare').onclick = async () => { const r = await issues.openNew({ title: recs()[0].comment.split('\n')[0].slice(0, 80), text: recs()[0].comment }); if (r) clearOld(); };
  if ($('dOldDel')) $('dOldDel').onclick = () => { if (confirm('Delete this old note?')) clearOld(); };
}
/** The clash of a group that an issue is about. Older issues do not say which: the one nearest to the middle of their view. */
function clashOfIssue(g, c) {
  const i = g.clashes.findIndex((x) => x.key === c.target?.clashKey);
  const view = readView(c.view);
  if (i >= 0 || !view || g.clashes.length < 2) return Math.max(0, i);
  const b = view.box, mid = ['x', 'y', 'z'].map((k) => (b ? (b.min[k] + b.max[k]) / 2 : view.target[k]));
  const far = (x) => Math.hypot(...x.pointMm.map((v, k) => v - mid[k]));
  return g.clashes.reduce((best, x, k) => (far(x) < far(g.clashes[best]) ? k : best), 0);
}
/** Jump of an issue whose clash is not in the list any more (solved, filtered out, tests not run yet): its elements and its own view. */
function jumpToIssue(c) {
  if (!state.models.length) { toast('Add the models of this issue first, so its place in Revit can be found.', 'warn', 6000); return; }
  const v = readView(c.view), items = [], els = [];
  for (const guid of [c.target?.guid, c.target?.guid2]) {
    const e = guid && state.models.map((m) => m.parsed.elements.find((x) => x.guid === guid)).find(Boolean);
    if (e) { items.push(payload(e)); els.push(e); }
  }
  if (v?.box) {
    const a = sceneFromMm(v.box.min), b = sceneFromMm(v.box.max);
    secBox.cur = new THREE.Box3(a.clone().min(b), a.clone().max(b));
    secBox.orig = secBox.cur.clone();
    $('optBox').checked = true;
    setSectionBox(secBox.cur);
    const { min, max } = v.box;
    if (!items.length) items.push({ name: c.target?.name || 'Issue', foreign: true, status: null, bboxMm: { minX: min.x, minY: min.y, minZ: min.z, maxX: max.x, maxY: max.y, maxZ: max.z } });
  }
  if (!items.length) { toast('The elements of this issue are not in the loaded models.', 'warn', 6000); return; }
  if (v) lookAsIssue(v);
  focusRevit(items, els, v?.box ? secBox.cur : null, state.models[0]);
}
/** Ends the after-swing of a mouse drag; it would turn the restored view a few degrees further. */
function stopSwing(c) { const d = c.enableDamping; c.enableDamping = false; c.update(); c.enableDamping = d; }
function lookAsIssue(v) {
  stopSwing(controls);
  camera.position.copy(sceneFromMm(v.camera));
  controls.target.copy(sceneFromMm(v.target));
  controls.update();
  redraw();
}
/** @returns true when its clash is in the list and selected */
function applyCommentView(c) {
  const keys = new Set(c.target?.clashKeys || []), view = readView(c.view);
  const k = state.view.findIndex((g) => groupKeys(g).some((x) => keys.has(x)));
  if (k < 0) return false;
  state.cmtOpen = c.id;
  const one = clashOfIssue(state.view[k], c);
  if (k !== state.sel.g || one !== state.sel.c || state.place) selectGroup(k, one, {});
  if (view) useIssueView(view);
  return true;
}
function useIssueView(view) {
  if (view.box) {
    $('optBox').checked = true;
    const a = sceneFromMm(view.box.min), b = sceneFromMm(view.box.max);
    secBox.cur = new THREE.Box3(a.clone().min(b), a.clone().max(b));
    if (!secBox.orig) secBox.orig = secBox.cur.clone();
    setSectionBox(secBox.cur);
  }
  lookAsIssue(view);
}
/** An issue without a clash in the list (made in Compare / View, solved, filtered out, tests not run yet): its elements and its place. */
function showIssuePlace(c) {
  const t = c.target || {}, view = readView(c.view), els = [];
  if (!state.models.length) { toast(`Add the models of this issue first${t.model ? `: ${t.model}` : ''}.`, 'warn', 7000); return false; }
  for (const guid of [t.guid, t.guid2]) {
    if (guid == null) continue;
    for (const m of state.models) { const e = m.parsed.elements.findIndex((x) => x.guid === guid); if (e >= 0) { els.push({ m: m.id, e }); break; } }
  }
  const all = new THREE.Box3();
  for (const x of els) all.union(boxMmToScene(elOf(x).bboxMm));
  // its own view, unless that shows nothing of the loaded models
  const place = view && (view.box ? new THREE.Box3().setFromPoints([sceneFromMm(view.box.min), sceneFromMm(view.box.max)]) : new THREE.Box3().setFromCenterAndSize(sceneFromMm(view.target), new THREE.Vector3(2, 2, 2)));
  const useView = !!place && place.intersectsBox(els.length ? all : sceneBounds());
  if (!els.length && !useView) { toast(`${t.guid != null ? `"${t.name || t.guid}"` : 'This issue'} is not in the models loaded here. Add ${t.model || 'its model'} to see it in 3D.`, 'warn', 7000); return false; }
  state.sel = { g: -1, c: 0 };
  state.place = els;
  renderList();
  showSelection(false, true);
  renderDetails();
  if (useView) useIssueView(view);
  else fitBox(all.clone().expandByScalar(0.5));
  toast(t.kind === 'clash' ? 'This clash is not in the current list (run the tests or check the filters). Showing its place.' : els.length ? 'This issue was not made in Clash. Showing its element.' : 'This issue was not made in Clash. Showing its place.', 'info', 6000);
  return true;
}
function onCommentsChange() {
  if (!state.ran) return;
  renderList();
  const a = document.activeElement;
  if (!(a && a.closest?.('#cmtCard') && a.matches('input,textarea,select'))) renderDetails();
}
function jumpFromIssue(c) { if (applyCommentView(c) && currentClash()) jumpToRevit(); else jumpToIssue(c); }
const issues = createIssueUi({
  cm: comments, toast,
  newContext: () => { const g = currentGroup(); if (!g) { toast('Select a clash group first.', 'warn'); return null; } return { target: clashTarget(g), view: captureView() }; },
  snapshot: () => snapshot(960, Math.round(960 * renderer.domElement.height / renderer.domElement.width)),
  onView: (c) => applyCommentView(c) || showIssuePlace(c),
  onJump: jumpFromIssue,
  onCreated: (r) => { state.cmtOpen = r.id; state.cmtTab = 'shot'; renderDetails(); }
});
window.__mcIssues = issues;
window.__mcIssueTest = { capture: captureView, jump: jumpFromIssue }; // for tests
$('btnIssues').addEventListener('click', () => issues.openTable());
function updateIssueCount() {
  const n = comments.threads().filter((c) => c.status === 'active').length;
  $('issueCount').innerHTML = n ? `<span class="mcc-badge">${n}</span>` : '';
}
comments.subscribe(updateIssueCount);

// =====================================================================================
// Revit bridge
// =====================================================================================
async function bridgeFetch(path, body) {
  const res = await fetch(BRIDGE + path, { method: body ? 'POST' : 'GET', headers: bridgeHeaders(body ? { 'Content-Type': 'application/json' } : undefined), body: body ? JSON.stringify(body) : undefined });
  return res.json();
}
async function pollBridge() {
  try {
    const h = await bridgeFetch('/health');
    state.bridge = { online: true, version: h.bridgeVersion || '', revit: h.revit || '', document: h.document || '', needCode: !!h.needCode };
  } catch (_) {
    state.bridge = { online: false, version: '' };
  }
  const b = state.bridge;
  $('bridgeDot').className = 'dot ' + (b.online ? 'ok' : 'bad');
  $('bridgeText').textContent = b.online ? `Revit ${String(b.revit).split(' ')[0]}${b.document ? ' · ' + b.document : ''}` : 'Revit: not connected';
  const pill = $('bridgeText').parentElement;
  if (b.needCode) { $('bridgeDot').className = 'dot bad'; $('bridgeText').textContent = 'Revit: enter code'; }
  pill.style.cursor = b.needCode ? 'pointer' : '';
  pill.onclick = b.needCode ? () => { if (askBridgeCode()) pollBridge(); } : null;
}
function payload(el) {
  const bb = el.bboxMm;
  return { globalId: el.guid, tag: el.tag, uniqueId: el.uid || undefined, linkUid: el.lk || undefined, foreign: el.tf ? true : undefined /* an element of another model: never look it up by id in the open one */, name: el.name, category: el.ifcType, status: null, bboxMm: { minX: bb[0], minY: bb[1], minZ: bb[2], maxX: bb[3], maxY: bb[4], maxZ: bb[5] } };
}
/** Scene box (metres, Y up) -> IFC mm box for the add-in, so Revit uses the same Section Box as this page. */
function boxToSection(box) {
  const [ox, oy, oz] = state.origin || [0, 0, 0];
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  return {
    centerMm: { x: (c.x + ox) * 1000, y: -(c.z + oz) * 1000, z: (c.y + oy) * 1000 },
    halfMm: { x: s.x * 500, y: s.z * 500, z: s.y * 500 },
    axisXDeg: 0
  };
}
/** The way this page looks at the clash (IFC axes), so Revit shows it from the same side. */
function viewDirection() {
  camera.updateMatrixWorld(); // the camera may have been moved since the last frame (issue view)
  const e = camera.matrixWorld.elements, v = (x, y, z) => ({ x, y: -z, z: y });
  return { forward: v(-e[8], -e[9], -e[10]), up: v(e[4], e[5], e[6]) };
}
async function jumpToRevit() {
  const c = currentClash(), g = currentGroup();
  const box = $('optBox').checked ? secBox.cur : null;
  if (c) return focusRevit([payload(elOf(c.a)), payload(elOf(c.b))], [elOf(c.a), elOf(c.b)], box, modelOf(c.a), c.key);
  // a resolved clash: its elements, as far as they still exist
  const r = g?.resolved ? resolvedPair(g) : null, left = r ? [r.a, r.b].filter(Boolean) : [];
  if (left.length) return focusRevit(left.map((x) => payload(elOf(x))), left.map(elOf), box, modelOf(left[0]));
  toast(g ? 'The elements of this resolved clash are not in the loaded models.' : 'Select a clash first.', 'warn');
}
/** Sends elements (`items` = payload of `els`, or the place of an issue) to Revit with the section box and the direction of this page. */
async function focusRevit(items, els, box, from, key = null) {
  $('btnJump').disabled = true;
  try {
    const r = await bridgeFetch('/focus', {
      items,
      anchors: anchorsOfModels(state.models.map((m) => m.parsed.elements), els),
      padMm: 500,
      section: box ? boxToSection(box) : null,
      view: viewDirection(),
      colorize: false,
      coordinateBase: from.coordinateBase || null,
      sourceFile: from.name
    });
    state.lastJump = { key, result: r };
    renderDetails();
    toast('Revit: ' + r.message, r.ok ? 'success' : 'warn', r.ok ? 4000 : 7000);
  } catch (_) {
    toast('Cannot connect to Revit (port 48591).\nOpen Revit with the Model Compare add-in and try again.', 'error', 8000);
  } finally {
    $('btnJump').disabled = false;
  }
}

// =====================================================================================
// reports
// =====================================================================================
function reportRows() {
  const rows = [];
  for (const g of state.view) {
    if (g.resolved) {
      const i = g.resolvedRec.rec.info, r = g.resolvedRec.rec;
      rows.push({ g, id: '', kind: i.kind, status: 'Resolved', dist: i.distMm, grid: g.grid, storey: g.storey, a: i.a, b: i.b, comment: groupCommentText(g, r.comment), assignee: r.assignee, point: i.pointMm, test: i.testName });
      continue;
    }
    for (const c of shownClashes(g)) {
      const ea = elOf(c.a), eb = elOf(c.b);
      rows.push({
        g, id: c.id, kind: c.kind, status: c.rec.status, dist: c.distMm, grid: c.grid, storey: c.storey, test: c.testName,
        a: { tag: ea.tag, name: ea.name, ifcType: ea.ifcType, guid: ea.guid, model: modelOf(c.a).name, disc: modelOf(c.a).disc, type: ea.props?.Type || '' },
        b: { tag: eb.tag, name: eb.name, ifcType: eb.ifcType, guid: eb.guid, model: modelOf(c.b).name, disc: modelOf(c.b).disc, type: eb.props?.Type || '' },
        comment: groupCommentText(g, c.rec.comment), assignee: c.rec.assignee, point: c.pointMm.map(Math.round)
      });
    }
  }
  return rows;
}
const stamp = () => fileStamp();
/** What the filters leave out of a report, or ''. */
function filterNote() {
  const F = state.filters, rows = reportRows().length, all = state.clashes.length + (state.resolved?.length || 0), on = [];
  if (rows >= all) return '';
  if (F.status.size < STATUSES.length) on.push(`status ${[...F.status].join(' + ') || 'none'}`);
  if (F.kind.size < KINDS.length) on.push(`type ${[...F.kind].join(' + ') || 'none'}`);
  if ($('fTest').value) on.push(`test ${$('fTest').value}`);
  if ($('fStorey').value) on.push(`storey ${$('fStorey').value}`);
  for (const k of ['pair', 'type']) if (F[k]) on.push(F[k]);
  if ($('search').value.trim()) on.push(`search "${$('search').value.trim()}"`);
  return `${fmt(rows)} of ${fmt(all)} clashes, filtered by ${on.join(', ') || 'the list'}`;
}

function exportExcel() {
  if (!state.view.length) { toast('No clashes to export (run the tests, check the filters).', 'warn'); return; }
  const rows = reportRows();
  const head = ['Group', 'Clash', 'Test', 'Type', 'Status', 'Distance (mm)', 'Grid', 'Storey', 'Assigned to', 'Comment',
    'Item 1 discipline', 'Item 1 Element ID', 'Item 1 name', 'Item 1 IFC class', 'Item 1 file',
    'Item 2 discipline', 'Item 2 Element ID', 'Item 2 name', 'Item 2 IFC class', 'Item 2 file',
    'X (mm)', 'Y (mm)', 'Z (mm)', 'Item 1 GlobalId', 'Item 2 GlobalId'];
  const data = [head, ...rows.map((r) => [r.g.id, r.id, r.test, r.kind, r.status, r.dist, r.grid, r.storey, r.assignee || '', r.comment || '',
    r.a.disc || '', r.a.tag || '', r.a.name, r.a.ifcType, r.a.model, r.b.disc || '', r.b.tag || '', r.b.name, r.b.ifcType, r.b.model,
    r.point?.[0] ?? '', r.point?.[1] ?? '', r.point?.[2] ?? '', r.a.guid, r.b.guid])];
  const sum = [['Clash report - Model Compare'], ['Date', new Date().toLocaleString('en-GB')],
    ...state.models.map((m) => [`File (${m.disc})`, m.name]),
    ...(filterNote() ? [['Only a part', filterNote()]] : []),
    ['Groups', state.view.length], ['Clashes', rows.length],
    ...STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]),
    ...KINDS.map((k) => [k, rows.filter((r) => r.kind === k).length]),
    ...Object.keys(OV).flatMap((dim) => [[], [OV[dim].head, 'Groups', 'Clashes'], ...overviewOf(dim).rows.filter((r) => !pickOf(dim) || r[0] === pickOf(dim))])];
  const blob = buildXlsx([
    { name: 'Summary', rows: sum, widths: [60, 60, 12] },
    { name: 'Issues', rows: issueRows(comments.threads().filter((c) => c.target?.kind === 'clash')), widths: [6, 40, 10, 18, 11, 18, 16, 50, 40, 22, 11, 26, 16, 24, 60], freeze: true, filter: true },
    { name: 'Clashes', rows: data, widths: [8, 8, 22, 12, 10, 12, 10, 16, 12, 60, 9, 12, 45, 22, 30, 9, 12, 45, 22, 30, 12, 12, 12, 24, 24], freeze: true, filter: true }
  ]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Model_Compare_Clash_${stamp()}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Excel saved to your Downloads folder: ${fmt(rows.length)} clashes.${filterNote() ? `\nOnly a part: ${filterNote()}.` : ''}`, 'success');
}

let pdfLib = null;
function loadScript(src) {
  return new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('cannot load ' + src)); document.head.appendChild(s); });
}
async function loadPdf() {
  if (pdfLib) return pdfLib;
  const base = new URL('./vendor/', import.meta.url).href;
  await loadScript(base + 'jspdf.umd.min.js');
  await loadScript(base + 'jspdf.plugin.autotable.min.js');
  const { jsPDF } = window.jspdf;
  const auto = window.autoTable?.default || window.autoTable || ((doc, o) => doc.autoTable(o));
  pdfLib = await withFont({ jsPDF, autoTable: auto }, { normal: base + 'NotoSans-Regular.ttf', bold: base + 'NotoSans-Bold.ttf' });
  return pdfLib;
}
function snapshot(w, h) {
  const old = renderer.getSize(new THREE.Vector2());
  const oldAspect = camera.aspect;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/jpeg', 0.82);
  renderer.setSize(old.x, old.y, false);
  camera.aspect = oldAspect;
  camera.updateProjectionMatrix();
  redraw();
  return url;
}

async function exportPdf() {
  const groups = state.view.filter((g) => !g.resolved);
  if (!groups.length) { toast('No clash groups to report (run the tests, check the filters).', 'warn'); return; }
  const MAXG = 300;
  if (groups.length > MAXG) toast(`${fmt(groups.length)} groups shown: the PDF takes the first ${MAXG}. Narrow the filters for the rest.`, 'warn', 8000);
  let lib;
  try { lib = await loadPdf(); } catch (e) { toast('Could not load the PDF library: ' + e.message, 'error'); return; }
  const { newDoc, autoTable } = lib;
  const list = groups.slice(0, MAXG);
  const saved = { sel: { ...state.sel }, place: state.place, near: camera.near, boxes: [secBox.cur?.clone() || null, secBox.orig?.clone() || null], cam: camera.position.clone(), target: controls.target.clone(), box: $('optBox').checked, dim: $('optDim').checked };
  const doc = newDoc({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = 297, H = 210, M = 12;
  doc.setFontSize(18); doc.setTextColor(20, 32, 51); doc.text('Clash Report', M, 18);
  doc.setFontSize(9); doc.setTextColor(90);
  doc.text(`${new Date().toLocaleString('en-GB')}   ·   ${state.models.map((m) => `${m.disc}: ${m.name}`).join('   ')}`, M, 24, { maxWidth: W - 2 * M });
  if (filterNote()) { doc.setTextColor(180, 83, 9); doc.text(`Only a part: ${filterNote()}`, M, 28.5, { maxWidth: W - 2 * M }); }
  const allRows = list.flatMap((g) => g.clashes);
  autoTable(doc, {
    startY: 32, margin: { left: M }, tableWidth: 200, theme: 'grid',
    head: [['Groups', 'Clashes', ...STATUSES.slice(0, 3), ...KINDS]],
    body: [[list.length, allRows.length, ...STATUSES.slice(0, 3).map((s) => allRows.filter((c) => c.rec.status === s).length), ...KINDS.map((k) => allRows.filter((c) => c.kind === k).length)]],
    styles: { fontSize: 9, halign: 'center' }, headStyles: { fillColor: [51, 65, 85] }
  });
  busy(true, 'Creating the PDF report...', '', 0);
  $('optBox').checked = true;
  $('optDim').checked = true;
  const shotW = 640, shotH = 480, IMG_W = 46, IMG_H = IMG_W * shotH / shotW;
  let y = doc.lastAutoTable.finalY + 6;
  try {
    for (let n = 0; n < list.length; n++) {
      const g = list[n];
      busy(true, 'Creating the PDF report...', `Group ${n + 1} of ${list.length}`, n / list.length);
      await new Promise((r) => setTimeout(r, 0));
      state.sel = { g: state.view.indexOf(g), c: 0 };
      showSelection(false);
      const c = g.clashes[0];
      const bx = clashBox(c);
      const ctr = bx.getCenter(new THREE.Vector3());
      const r = bx.getSize(new THREE.Vector3()).length() / 2 + 0.5;
      const dist = r / Math.sin((camera.fov * Math.PI) / 360);
      controls.target.copy(ctr);
      camera.position.copy(ctr).addScaledVector(new THREE.Vector3(1, 0.8, 1).normalize(), dist);
      camera.lookAt(ctr); // the controls turn it only with the next frame: the first picture looked past the clash
      camera.near = Math.max(0.02, dist / 2000);
      camera.updateProjectionMatrix();
      const img = snapshot(shotW, shotH);
      if (y + IMG_H + 20 > H - 12) { doc.addPage(); y = M; }
      const body = g.clashes.map((x) => {
        const ea = elOf(x.a), eb = elOf(x.b);
        return [x.id, { content: x.kind, kind: x.kind }, x.rec.status, x.kind === 'Clearance' ? `${fmt(x.distMm)}` : `${fmt(x.distMm)}`,
          `Element ID:\n${ea.tag || '-'}`, `${ea.name}\n${ea.ifcType.replace(/^IFC/, '')}`, `Element ID:\n${eb.tag || '-'}`, `${eb.name}\n${eb.ifcType.replace(/^IFC/, '')}`, groupCommentText(g, x.rec.comment)];
      });
      autoTable(doc, {
        startY: y, margin: { left: M, right: M, bottom: 12, top: M }, theme: 'grid',
        head: [
          [{ content: `${g.id}    ${g.testName}    ${g.grid ? g.grid + ' : ' : ''}${g.storey}\n${g.clashes.length} clash${g.clashes.length > 1 ? 'es' : ''} · status ${g.status}${g.clashes[0].rec.assignee ? ' · assigned to ' + g.clashes[0].rec.assignee : ''}`,
            colSpan: 9, img, styles: { minCellHeight: IMG_H + 3, fillColor: [241, 245, 249], fontSize: 9, textColor: [20, 32, 51], valign: 'middle', halign: 'left', cellPadding: { left: IMG_W + 5, top: 2, bottom: 2, right: 2 } } }],
          ['Clash', 'Type', 'Status', 'Dist. (mm)', 'Item 1 ID', 'Item 1', 'Item 2 ID', 'Item 2', 'Comments']
        ],
        body,
        showHead: 'everyPage',
        rowPageBreak: 'avoid',
        styles: { fontSize: 7.5, cellPadding: 1.3, overflow: 'linebreak', valign: 'middle', lineColor: [203, 213, 225] },
        headStyles: { fillColor: [37, 99, 235], valign: 'middle' },
        columnStyles: { 0: { cellWidth: 14, fontStyle: 'bold' }, 1: { cellWidth: 20 }, 2: { cellWidth: 16 }, 3: { cellWidth: 15 }, 4: { cellWidth: 22 }, 5: { cellWidth: 70 }, 6: { cellWidth: 22 }, 7: { cellWidth: 70 } },
        didParseCell: (d) => {
          if (d.section === 'body' && d.cell.raw && d.cell.raw.kind) {
            d.cell.styles.textColor = { Hard: [220, 38, 38], Penetration: [37, 99, 235], Clearance: [147, 51, 234] }[d.cell.raw.kind];
            d.cell.styles.fontStyle = 'bold';
          }
        },
        didDrawCell: (d) => {
          if (d.section === 'head' && d.cell.raw && d.cell.raw.img) {
            const h = Math.min(IMG_H, d.cell.height - 2);
            doc.addImage(d.cell.raw.img, 'JPEG', d.cell.x + 1.5, d.cell.y + (d.cell.height - h) / 2, h * shotW / shotH, h);
          }
        }
      });
      y = doc.lastAutoTable.finalY + 5;
    }
    const n = doc.getNumberOfPages();
    for (let p = 1; p <= n; p++) {
      doc.setPage(p); doc.setFontSize(8); doc.setTextColor(120);
      doc.text('Model Compare · Clash report', M, H - 6);
      doc.text(`Page ${p} / ${n}`, W - M, H - 6, { align: 'right' });
    }
    doc.save(`Model_Compare_Clash_${stamp()}.pdf`);
    toast(`PDF report with ${list.length} groups saved to your Downloads folder.${filterNote() ? `\nOnly a part: ${filterNote()}.` : ''}`, 'success', 6000);
  } catch (e) {
    toast('PDF error: ' + e.message, 'error', 10000);
  } finally {
    busy(false);
    $('optBox').checked = saved.box;
    $('optDim').checked = saved.dim;
    state.sel = saved.sel;
    state.place = saved.place;
    showSelection(false, true);
    [secBox.cur, secBox.orig] = saved.boxes; // a box the user dragged stays
    setSectionBox($('optBox').checked ? secBox.cur : null);
    camera.near = saved.near;
    camera.updateProjectionMatrix();
    camera.position.copy(saved.cam);
    controls.target.copy(saved.target);
    controls.update();
    redraw();
  }
}

// =====================================================================================
// wiring
// =====================================================================================
$('files').addEventListener('change', (e) => { addFiles(e.target.files, addDisc); e.target.value = ''; });
// dockable / resizable / floating side panels, shared with the Compare page (same saved layout)
window.addEventListener('themechange', () => { renderer.setClearColor(clearColor(), 1); needsRender = true; });
initLayout({ main: $('main'), center: $('viewer'), panels: [{ el: $('left'), title: 'Clashes' }, { el: $('right'), title: 'Details' }] });
if (shell) {
  // inside the one-window app: Compare / View go back to the main page instead of loading it again
  document.querySelectorAll('#modeSw a[data-mode]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    try { localStorage.setItem('sgv.mode', a.dataset.mode); } catch (_) { /* ignore */ }
    shell.show(a.dataset.mode);
  }));
  requestAnimationFrame(() => requestAnimationFrame(() => shell.ready()));
}
for (const el of [viewport, $('left')]) {
  el.addEventListener('dragover', (e) => e.preventDefault());
  el.addEventListener('drop', (e) => { e.preventDefault(); toast('Drop the file on the ARC, MEP or CST box on the left, so the discipline is clear.', 'warn', 6000); });
}
$('btnRun').onclick = runTests;
$('btnHelp').onclick = () => openHelp('clash');
$('btnJump').onclick = jumpToRevit;
$('btnExcel').onclick = exportExcel;
$('btnPdf').onclick = exportPdf;
$('btnFit').onclick = () => fitBox(sceneBounds());
$('btnFitClash').onclick = () => showSelection(true);
$('optBox').onchange = () => setSectionBox($('optBox').checked ? secBox.cur : null);
$('btnBoxReset').onclick = resetSectionBox;
$('optDim').onchange = applyVisuals;
$('optOnly').onchange = applyVisuals;
$('detailLevel').value = detailLevel;
$('detailLevel').onchange = (e) => setDetailLevel(e.target.value);
$('search').addEventListener('input', applyFilters);
$('fTest').onchange = applyFilters;
$('fStorey').onchange = applyFilters;
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select')) return;
  if (document.querySelector('#mccOv.open, dialog.mcc-dlg[open], #helpDlg[open]')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); selectAllGroups(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '?') { openHelp('clash'); return; }
  if (e.key === 'Escape' && state.multi.size) { state.multi.clear(); showMulti(); return; }
  if (k === 'n' || k === 'arrowdown') { e.preventDefault(); selectGroup(Math.min(state.view.length - 1, state.sel.g + 1)); }
  else if (k === 'p' || k === 'arrowup') { e.preventDefault(); selectGroup(Math.max(0, state.sel.g - 1)); }
  else if (k === 'j') jumpToRevit();
  else if (k === 'f') showSelection(true);
});

renderTests();
renderModels();
pollBridge();
setInterval(pollBridge, 5000);
window.__mcClash = state; // diagnostics in the browser console
window.__mcClashView = { camera, controls, secBox, redraw }; // for tests

initMenus();
