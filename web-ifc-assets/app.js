// Model Compare - Model Compare (web app)
// Compares two IFC versions exported from Revit and jumps a Section Box to the changes in Revit.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { compareModels, pickAnchors, suggestNoise, STATUS_ORDER } from './compare.js';
import { BRIDGE, bridgeHeaders, askBridgeCode } from './bridge.js';
import { buildXlsx } from './xlsx.js';
import { createSection } from './section.js';
import { createFilters } from './filters.js';
import { createVisTree } from './vistree.js';
import { classify, classColor, classAlpha, CLASSES, CLASS_ORDER } from './discipline-colors.js';
import { createLocations } from './locations.js';
import { initLayout } from './layout.js';
import { initShell, isClashOpen } from './shell.js';
import { createHistory } from './history.js';
import { DETAIL_LEVELS, levelMesh } from './detail-level.js';
import { initMenus } from './menus.js';
import { createSnapshotManager } from './projects.js';
import { createProjectWindow } from './project-page.js';
import { loadRaw, saveRaw, loadFit, saveFit, cacheInfo, clearCache } from './snapcache.js';
import { LOD_VERSION } from './lod.js';
import { SNAPSHOT_RE, readSnapshotFile, snapshotToParsed, fmtTaken, alignLinks, geometryReady, mergeSnapshots, borrowShapes, dropRepeatedModels } from './snapshot.js';
import { groupBuffers } from './lod.js';
import { createComments, createIssueUi, injectCommentCss, barHtml, bindBar, itemHtml, threadsText, issueRows } from './comments.js';

// =====================================================================================
// state
// =====================================================================================
const STATUS = {
  added: { label: 'Added', color: 0x10b981, css: 'var(--added)' },
  deleted: { label: 'Deleted', color: 0xef4444, css: 'var(--deleted)' },
  mod_geom: { label: 'Geometry changed', color: 0xf59e0b, css: 'var(--mod_geom)' },
  mod_param: { label: 'Parameters changed', color: 0x8b5cf6, css: 'var(--mod_param)' },
  unchanged: { label: 'Unchanged', color: 0x94a3b8, css: 'var(--unchanged)' }
};
const SELECT_COLOR = 0x0ea5e9;
const SETTINGS_KEY = 'sgv.settings.v2';
const MAX_JUMP_ITEMS = 300;

const state = {
  sides: {
    A: { file: null, parsed: null, coordinateBase: null },
    B: { file: null, parsed: null, coordinateBase: null }
  },
  items: [],             // compare result
  filters: new Set(['added', 'deleted', 'mod_geom', 'mod_param']),
  rows: [],              // visible list rows ({group} | {item})
  selected: new Set(),   // item indexes
  primary: -1,
  anchorRow: -1,
  anchors: [],
  noise: [],             // parameters that changed on many elements at once (suggestNoise)
  lastJump: null,        // { result, itemIndex }
  bridge: { online: false, revit: '', document: '' },
  settings: loadSettings(),
  opacity: 0.25,
  ghost: true,
  measuring: false,
  rightTab: 'detail',
  mode: localStorage.getItem('sgv.mode') === 'view' ? 'view' : 'compare',
  stashA: null,          // compare file A kept aside while in View mode
  detailLevel: DETAIL_LEVELS.includes(localStorage.getItem('mc.detaillevel')) ? localStorage.getItem('mc.detaillevel') : 'fine',
  colorMode: localStorage.getItem('sgv.colormode') === 'discipline' ? 'discipline' : 'original' // 3D colours: model's own / by discipline
};
const isView = () => state.mode === 'view';

const $ = (id) => document.getElementById(id);
const hooks = {}; // filled once the section tool exists: caps(), afterRender()

function loadSettings() {
  const def = { exclude: '', padMm: 1000, colorOnJump: false };
  try {
    return Object.assign(def, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
  } catch (_) {
    return def;
  }
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (_) { /* ignore */ }
}

// =====================================================================================
// toast / busy
// =====================================================================================
let toastTimer = null;
function toast(msg, tone = 'info', ms = 5000) {
  const t = $('toast');
  t.textContent = msg;
  t.className = tone;
  t.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = 'none'; }, ms);
}
$('toast').addEventListener('click', () => { $('toast').style.display = 'none'; });

function busy(on, title) {
  $('busy').style.display = on ? 'grid' : 'none';
  if (title) $('busyTitle').textContent = title;
  if (!on) { $('busyA').textContent = ''; $('busyB').textContent = ''; }
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtNum(n, d = 0) {
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
}

// =====================================================================================
// 3D scene
// =====================================================================================
const viewport = $('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.localClippingEnabled = true;
const clearColor = (viewMode) => (document.documentElement.dataset.theme === 'dark' ? (viewMode ? 0x1c2a3d : 0x151d29) : (viewMode ? 0xb7cff0 : 0xe4e9ef));
renderer.setClearColor(clearColor(false), 1);
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 5000);
camera.position.set(40, 30, 40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.zoomToCursor = true;
controls.zoomSpeed = 2.2;      // Dalux-like: a few wheel notches take you from the whole site to a room
controls.rotateSpeed = 0.9;
controls.screenSpacePanning = true;

const hemi = new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(0.6, 1, 0.4);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffffff, 0.6);
fill.position.set(-0.5, 0.3, -0.8);
scene.add(fill);

const overlayGroup = new THREE.Group();
scene.add(overlayGroup);
const measureGroup = new THREE.Group();
scene.add(measureGroup);

// Clipping (section box 6 planes + any number of cut planes), shared by every material
const clip = {
  boxOn: false,
  box: new THREE.Box3(),
  user: [],      // cut planes of the section tool ({ plane, enabled })
  ignoreClasses: new Set(), // IFC classes that are never cut
  ignoreSides: new Set(),   // 'A' / 'B' files that are never cut
  boxRot: 0,                // Section Box rotation about the vertical axis (radians)
  boxPlanes: [],
  planes: [],
  helper: null
};

// Batched material: per-instance RGBA. Red channel > 1.5 means "flat status colour"
// (ignore the IFC vertex colours); otherwise the instance colour multiplies the IFC colours.
// Alpha > 1.5 means the instance ignores the clipping planes.
function makeBatchMaterial() {
  const m = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `
#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR ) || defined( USE_BATCHING_COLOR )
  vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR
  vColor.rgb *= color.rgb;
#endif
#ifdef USE_BATCHING_COLOR
  vec4 sgBatch = getBatchingColor( getIndirectIndex( gl_DrawID ) );
  vSgNoClip = 0.0;
  if ( sgBatch.a > 1.5 ) { sgBatch.a -= 2.0; vSgNoClip = 1.0; }
  if ( sgBatch.r > 1.5 ) { vColor = vec4( sgBatch.rgb - 2.0, sgBatch.a ); } else { vColor *= sgBatch; }
#endif
`).replace('#include <common>', '#include <common>\nvarying float vSgNoClip;')
      .replace('void main() {', 'void main() {\n  vSgNoClip = 0.0;');
    // alpha > 1.5 also means "never clipped" (Cut > Ignore category / Ignore file)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSgNoClip;')
      .replace('#include <clipping_planes_fragment>', 'if ( vSgNoClip < 0.5 ) {\n#include <clipping_planes_fragment>\n}');
  };
  m.customProgramCacheKey = () => 'sg-batch-v2';
  return m;
}

const tmpColor = new THREE.Color();
const tmpV4 = new THREE.Vector4();
function flatColor(hex, alpha) {
  tmpColor.setHex(hex);
  return tmpV4.set(tmpColor.r + 2, tmpColor.g + 2, tmpColor.b + 2, alpha);
}
function ifcColor(alpha) {
  return tmpV4.set(1, 1, 1, alpha);
}

function onResize() {
  const w = viewport.clientWidth || 1;
  const h = viewport.clientHeight || 1;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(onResize).observe(viewport);
onResize();

let needsRender = true;
controls.addEventListener('change', () => { needsRender = true; });
let userMovedCamera = false;
controls.addEventListener('start', () => { userMovedCamera = true; });
/** Fit the camera again once the layout and the geometry have settled, unless the user already moved it. */
function refitSoon() {
  userMovedCamera = false;
  for (const ms of [120, 600]) {
    setTimeout(() => { if (!userMovedCamera && state.items.length) fitBox(sceneBounds(), 'iso'); }, ms);
  }
}
function loop() {
  requestAnimationFrame(loop);
  const moved = controls.update();
  if (needsRender || moved) {
    renderer.render(scene, camera);
    needsRender = false;
    hooks.afterRender?.();
  }
}
loop();
function redraw() { needsRender = true; }

/** Build one BatchedMesh holding every element of a parsed model (geometry never changes afterwards). */
function buildBatch(parsed) {
  // snapshot meshes are shared geometry (el.mesh, local space) drawn as instances at el.off; boxes and IFC elements
  // carry their own world-space buffers
  let nVert = 0;
  let nIdx = 0;
  const seen = new Set();
  let lod = 0;
  for (const el of parsed.elements) {
    const m = el.mesh || el;
    if (el.mesh) { if (el.lodGroup?.simplified) lod++; if (seen.has(m)) continue; seen.add(m); }
    nVert += m.positions.length / 3;
    nIdx += m.indices.length;
  }
  // room for full-detail versions of simplified meshes (selected / isolated elements)
  const spare = lod ? Math.min(3e6, Math.max(3e5, Math.round(nVert * 0.25))) : 0;
  const batch = new THREE.BatchedMesh(Math.max(1, parsed.elements.length), Math.max(3, nVert + spare), Math.max(3, nIdx + spare), makeBatchMaterial());
  batch.perObjectFrustumCulled = true;
  batch.sortObjects = true;

  const ids = new Map();
  const mat = new THREE.Matrix4();
  const addGeom = (m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3, true));
    g.setIndex(new THREE.BufferAttribute(m.indices, 1));
    return batch.addGeometry(g);
  };
  for (const el of parsed.elements) {
    if (el.mesh) {
      let id = ids.get(el.mesh);
      if (id == null) { id = addGeom(el.mesh); ids.set(el.mesh, id); }
      el.geometryId = id;
      if (el.lodGroup) el.lodGroup.simpleId = id;
      el.instanceId = batch.addInstance(id);
      batch.setMatrixAt(el.instanceId, mat.makeTranslation(el.off[0], el.off[1], el.off[2]));
      el.mesh = null;
    } else {
      el.geometryId = addGeom(el);
      el.instanceId = batch.addInstance(el.geometryId);
      el.off = null;
    }
    batch.setVisibleAt(el.instanceId, false);
    // free the per-element copy, the batch holds the data now
    el.positions = el.normals = el.colors = el.indices = null;
  }
  // the simplified buffers and the simplifier's working copies were copied into the batch: do not keep a second copy
  // (the original mesh, mv / mi, stays for full detail on selection)
  for (const el of parsed.elements) { const g = el.lodGroup; if (g) { g.out = null; g.pos = null; g.idx = null; } }
  if (parsed.elements.length) batch.setColorAt(0, ifcColor(1)); // creates the colour texture
  parsed.byInstance = [];
  parsed.elements.forEach((el, i) => { parsed.byInstance[el.instanceId] = i; });
  parsed.lodCount = lod;
  parsed.detail = new Map(); // lodGroup -> full-detail geometry id
  parsed.shownLevel = 'fine';
  parsed.levelIds = null; // detail level -> Map(Fine geometry id -> lighter geometry id)
  parsed.detailOn = new Set(); // element indices drawn in full detail now
  return batch;
}

/** Geometry id an element is drawn with now (simplified or full detail), and its offset (instances) or 0. */
function geomOf(parsed, el) {
  return parsed.batch.getGeometryIdAt(el.instanceId);
}
const ZERO3 = [0, 0, 0];
const offOf = (el) => el.off || ZERO3;

// Detail level (Coarse / Medium / Fine): the same instances with lighter shapes, kept in the same batch. Nothing is loaded
// again, and selection, colours, cuts and hidden elements stay as they are. The lighter shapes are made once per level.
function baseGeomId(parsed, el) {
  return parsed.levelIds?.[state.detailLevel]?.get(el.geometryId) ?? el.geometryId;
}
const levelReady = (parsed) => state.detailLevel === 'fine' || !!parsed.levelIds?.[state.detailLevel];
async function makeLevel(parsed, level, stillWanted) {
  await geometryReady;
  const batch = parsed.batch;
  const made = [];
  const seen = new Set();
  let nVert = 0, nIdx = 0, t0 = performance.now();
  for (const el of parsed.elements) {
    if (seen.has(el.geometryId)) continue;
    seen.add(el.geometryId);
    if (performance.now() - t0 > 60) {
      await new Promise((r) => setTimeout(r, 0));
      if (!stillWanted() || parsed.batch !== batch) return false;
      t0 = performance.now();
    }
    // read the arrays again after every pause: full-detail shapes can be added or moved meanwhile
    const r = batch.getGeometryRangeAt(el.geometryId), at = batch.geometry.attributes;
    if (!r || r.indexCount <= 36) continue;
    const a = r.vertexStart * 3, b = (r.vertexStart + r.vertexCount) * 3;
    const indices = batch.geometry.index.array.slice(r.indexStart, r.indexStart + r.indexCount);
    for (let i = 0; i < indices.length; i++) indices[i] -= r.vertexStart;
    const m = levelMesh({ positions: at.position.array.slice(a, b), colors: at.color.array.slice(a, b), indices }, level, el.lodGroup);
    if (!m) continue;
    made.push([el.geometryId, m]);
    nVert += m.positions.length / 3;
    nIdx += m.indices.length;
  }
  if (!stillWanted() || parsed.batch !== batch) return false;
  const ids = new Map();
  if (made.length) {
    new ArrayBuffer((batch.geometry.attributes.position.count + nVert) * 18 + (batch.geometry.index.count + nIdx) * 4); // fails here, before the drawn model is touched, when memory is short
    // grown by exactly what is added, so the room kept for full-detail shapes stays free
    batch.setGeometrySize(batch.geometry.attributes.position.count + nVert, batch.geometry.index.count + nIdx);
    for (const [fineId, m] of made) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3, true));
      g.setAttribute('color', new THREE.BufferAttribute(m.colors, 3, true));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      ids.set(fineId, batch.addGeometry(g));
    }
  }
  (parsed.levelIds ||= {})[level] = ids;
  return true;
}
const openModels = () => [...new Set([state.sides.A.parsed, state.sides.B.parsed])].filter((p) => p?.batch);
/** Draws every element of the open models at the chosen level. */
function showLevel() {
  for (const p of openModels()) {
    if (p.shownLevel === state.detailLevel || !levelReady(p)) continue;
    for (const el of p.elements) p.batch.setGeometryIdAt(el.instanceId, baseGeomId(p, el));
    p.detailOn.clear();
    p.shownLevel = state.detailLevel;
    if (p.edges || edgesFor === p) buildEdges(p); // also when they were still being built from the previous shapes
  }
}
let levelJob = 0;
let levelBusy = false;
/** Makes the lighter shapes of the chosen level where they are missing. False when another choice came in between. */
async function prepareLevel() {
  const job = ++levelJob;
  for (const p of openModels()) {
    if (!levelReady(p) && !(await makeLevel(p, state.detailLevel, () => job === levelJob))) return false;
  }
  if (job !== levelJob) return false;
  showLevel();
  return true;
}
function rememberLevel(level) {
  state.detailLevel = DETAIL_LEVELS.includes(level) ? level : 'fine';
  try { localStorage.setItem('mc.detaillevel', state.detailLevel); } catch (_) { /* ignore */ }
  $('detailLevel').value = state.detailLevel;
  if (state.measuring) $('measureInfo').textContent = measureStart();
}
async function setDetailLevel(level) {
  rememberLevel(level);
  const wait = openModels().some((p) => !levelReady(p));
  if (!wait) {
    levelJob++;
    showLevel();
    applyVisuals();
    if (levelBusy) { levelBusy = false; busy(false); } // it replaced a choice that was still being prepared
    return;
  }
  levelBusy = true;
  busy(true, 'Preparing the detail level...');
  await new Promise((r) => setTimeout(r, 20));
  try {
    if (!(await prepareLevel())) return; // the newer choice finishes the work
    applyVisuals();
  } catch (err) { levelFailed(err); applyVisuals(); }
  levelBusy = false;
  busy(false);
}
function levelFailed(err) {
  console.error(err);
  rememberLevel('fine');
  showLevel();
  toast('This detail level could not be prepared (not enough memory). The model is shown at Fine.', 'warn', 8000);
}
/** For a model that was just read: draw it at the chosen level from the start. */
async function levelForNewModel() {
  try { await prepareLevel(); } catch (err) { levelFailed(err); }
}

// Full detail for what the user is looking at: selected elements, and everything visible once few are left
// (isolate, filters, section box hiding the rest). The rest of a heavy model stays simplified.
const DETAIL_VISIBLE_MAX = 3000;
function updateDetail() {
  if (state.detailLevel !== 'fine') return; // the user asked for lighter shapes, also for few or selected elements
  // parsed model -> element indices to draw in full detail (in View mode A and B are the same model)
  const want = new Map();
  for (const k of ['A', 'B']) {
    const p = state.sides[k].parsed;
    if (p?.lodCount && p.batch && !want.has(p)) want.set(p, new Set());
  }
  if (!want.size) return;
  const add = (i) => {
    const it = state.items[i];
    if (!it) return;
    const pa = state.sides.A.parsed, pb = state.sides.B.parsed;
    if (it.ia >= 0 && want.has(pa)) want.get(pa).add(it.ia);
    if (it.ib >= 0 && want.has(pb)) want.get(pb).add(it.ib);
  };
  for (const i of state.selected) add(i);
  let vis = 0;
  for (let i = 0; i < state.items.length && vis <= DETAIL_VISIBLE_MAX; i++) if (itemDrawn(i)) vis++;
  if (vis <= DETAIL_VISIBLE_MAX) for (let i = 0; i < state.items.length; i++) if (itemDrawn(i)) add(i);
  for (const [parsed, wantK] of want) {
    const batch = parsed.batch;
    for (const e of [...parsed.detailOn]) {
      if (wantK.has(e)) continue;
      batch.setGeometryIdAt(parsed.elements[e].instanceId, parsed.elements[e].lodGroup.simpleId);
      parsed.detailOn.delete(e);
    }
    for (const e of wantK) {
      if (parsed.detailOn.has(e)) continue;
      const el = parsed.elements[e];
      const g = el?.lodGroup;
      if (!g || !g.simplified) continue;
      let id = parsed.detail.get(g);
      if (id == null) {
        id = addDetailGeometry(parsed, g);
        if (id == null) break; // no room: the rest stays simplified
      }
      batch.setGeometryIdAt(el.instanceId, id);
      parsed.detailOn.add(e);
    }
  }
}
function addDetailGeometry(parsed, g) {
  const batch = parsed.batch;
  const m = groupBuffers(g, true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3, true));
  geo.setAttribute('color', new THREE.BufferAttribute(m.colors, 3, true));
  geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
  const tryAdd = () => { try { return batch.addGeometry(geo); } catch (_) { return null; } };
  let id = tryAdd();
  if (id == null) {
    // free full-detail meshes nobody uses now, compact, and try once more
    const used = new Set([...parsed.detailOn].map((e) => parsed.elements[e].lodGroup));
    for (const [grp, gid] of parsed.detail) if (!used.has(grp)) { batch.deleteGeometry(gid); parsed.detail.delete(grp); }
    batch.optimize();
    id = tryAdd();
  }
  geo.dispose();
  if (id != null) parsed.detail.set(g, id);
  return id;
}

function disposeBatch(parsed) {
  disposeEdges(parsed);
  if (parsed && parsed.batch) {
    scene.remove(parsed.batch);
    parsed.batch.geometry.dispose();
    parsed.batch.material.dispose();
    parsed.batch.dispose();
    parsed.batch = null;
  }
}

/** Geometry of one element extracted from its batch (for highlight edges). */
function extractGeometry(parsed, el) {
  const batch = parsed.batch;
  const r = batch.getGeometryRangeAt(geomOf(parsed, el));
  const srcPos = batch.geometry.attributes.position.array;
  const srcIdx = batch.geometry.index.array;
  const pos = srcPos.slice(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3);
  const [dx, dy, dz] = offOf(el);
  if (dx || dy || dz) for (let i = 0; i < pos.length; i += 3) { pos[i] += dx; pos[i + 1] += dy; pos[i + 2] += dz; }
  const idx = new Uint32Array(r.indexCount);
  for (let i = 0; i < r.indexCount; i++) idx[i] = srcIdx[r.indexStart + i] - r.vertexStart;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// IFC world millimetres (Z up)  <->  scene metres (Y up, relative to the shared origin)
function sceneOrigin() {
  const p = state.sides.A.parsed || state.sides.B.parsed;
  return p ? p.origin : [0, 0, 0];
}
function bboxMmToScene(b, target = new THREE.Box3()) {
  const [ox, oy, oz] = sceneOrigin();
  target.min.set(b[0] / 1000 - ox, b[2] / 1000 - oy, -b[4] / 1000 - oz);
  target.max.set(b[3] / 1000 - ox, b[5] / 1000 - oy, -b[1] / 1000 - oz);
  return target;
}
function sceneToMm(v) {
  const [ox, oy, oz] = sceneOrigin();
  return { x: (v.x + ox) * 1000, y: -(v.z + oz) * 1000, z: (v.y + oy) * 1000 };
}

/** Apply status colours / visibility / selection to both batches. Cheap: no geometry rebuild. */
function isIgnored(side, it) {
  return clip.ignoreSides.has(side) || clip.ignoreClasses.has(it.ifcType);
}
function setCol(batch, id, it, v) {
  if (isIgnored(batch === state.sides.B.parsed.batch ? 'B' : 'A', it)) v.w += 2;
  batch.setColorAt(id, v);
}

// ---- discipline colours (Dalux-style): colour class per item, cached on the item ----------------------------
const isDarkTheme = () => document.documentElement.dataset.theme === 'dark';
function discKey(it) {
  if (it._dc) return it._dc;
  const side = it.status === 'deleted' ? state.sides.A.parsed : state.sides.B.parsed;
  const el = side?.elements?.[it.status === 'deleted' ? it.ia : it.ib];
  it._dc = classify(it.ifcType, it.name, el?.props);
  return it._dc;
}
/** Instance colour of an element: its discipline colour (flat) or the model's own colours. */
function baseCol(it, alpha) {
  if (state.colorMode !== 'discipline') return ifcColor(alpha);
  const k = discKey(it);
  return flatColor(classColor(k, isDarkTheme()), alpha * classAlpha(k));
}
let legendKey = '';
function updateLegend() {
  const box = $('discLegend');
  if (!box) return;
  const on = state.colorMode === 'discipline' && state.items.length > 0;
  const key = on ? `${state.items.length}|${isDarkTheme()}|${state.items[0]?.guid}` : 'off';
  if (key === legendKey) return;
  legendKey = key;
  box.classList.toggle('on', on);
  if (!on) { box.innerHTML = ''; return; }
  const n = {};
  for (const it of state.items) n[discKey(it)] = (n[discKey(it)] || 0) + 1;
  const dark = isDarkTheme();
  box.innerHTML = `<button type="button" class="lgH" title="Show or hide the colour list (the colours stay)"><span class="lgT">Colours</span><span class="lgC"></span></button><div class="lgB">`
    + CLASS_ORDER.filter((k) => n[k]).map((k) => {
      const hex = '#' + classColor(k, dark).toString(16).padStart(6, '0');
      return `<div><i style="background:${hex}"></i>${esc(CLASSES[k][0])} <span style="opacity:.6">${fmtNum(n[k])}</span></div>`;
    }).join('') + '</div>';
  paintLegendFold();
}
// the legend can be folded to its title; the choice is remembered
let legendFolded = false;
try { legendFolded = localStorage.getItem('sgv.legend.folded') === '1'; } catch (_) { /* ignore */ }
function paintLegendFold() {
  const box = $('discLegend');
  box.classList.toggle('folded', legendFolded);
  const h = box.querySelector('.lgH');
  if (h) h.setAttribute('aria-expanded', String(!legendFolded));
}
$('discLegend').addEventListener('click', (e) => {
  if (!e.target.closest('.lgH')) return;
  legendFolded = !legendFolded;
  try { localStorage.setItem('sgv.legend.folded', legendFolded ? '1' : '0'); } catch (_) { /* ignore */ }
  paintLegendFold();
});
function setColorMode(m, silent) {
  state.colorMode = m === 'discipline' ? 'discipline' : 'original';
  try { localStorage.setItem('sgv.colormode', state.colorMode); } catch (_) { /* ignore */ }
  $('colorMode').value = state.colorMode;
  legendKey = '';
  if (!silent) applyVisuals();
}

function applyVisuals() {
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  if (!A || !B || !A.batch || !B.batch) return;
  for (const el of A.elements) A.batch.setVisibleAt(el.instanceId, false);
  for (const el of B.elements) B.batch.setVisibleAt(el.instanceId, false);

  const op = state.opacity;
  const fx = state.fx;
  for (let i = 0; i < state.items.length; i++) {
    const it = state.items[i];
    if (fx.hide[i]) continue;
    const sel = state.selected.has(i);
    const show = state.filters.has(it.status) || sel;
    if (fx.ghost[i] && !sel) {
      if (!show && it.status !== 'unchanged') continue;
      const side = it.status === 'deleted' ? A : B;
      const el = side.elements[it.status === 'deleted' ? it.ia : it.ib];
      side.batch.setVisibleAt(el.instanceId, true);
      setCol(side.batch, el.instanceId, it, baseCol(it, state.visOff?.[i] ? 0.03 : 0.07)); // tree-ghosts lighter: often most of the model
      continue;
    }
    if (fx.color[i] >= 0 && (show || it.status === 'unchanged')) {
      const side = it.status === 'deleted' ? A : B;
      const el = side.elements[it.status === 'deleted' ? it.ia : it.ib];
      side.batch.setVisibleAt(el.instanceId, true);
      setCol(side.batch, el.instanceId, it, sel ? flatColor(SELECT_COLOR, 1) : flatColor(fx.color[i], 0.96));
      continue;
    }
    if (it.status === 'deleted') {
      const el = A.elements[it.ia];
      if (show) {
        A.batch.setVisibleAt(el.instanceId, true);
        setCol(A.batch, el.instanceId, it, sel ? flatColor(SELECT_COLOR, 1) : flatColor(STATUS.deleted.color, 0.6));
      }
      continue;
    }
    const el = B.elements[it.ib];
    if (it.status === 'unchanged') {
      const alpha = isView() ? el.color[3] : Math.min(op, el.color[3]);
      const vis = sel || alpha > 0.01;
      B.batch.setVisibleAt(el.instanceId, vis);
      if (vis) setCol(B.batch, el.instanceId, it, sel ? flatColor(SELECT_COLOR, 1) : baseCol(it, alpha));
      continue;
    }
    B.batch.setVisibleAt(el.instanceId, show);
    if (show) setCol(B.batch, el.instanceId, it, sel ? flatColor(SELECT_COLOR, 1) : flatColor(STATUS[it.status].color, 0.96));
    if (it.status === 'mod_geom' && state.ghost && show) {
      const ea = A.elements[it.ia];
      A.batch.setVisibleAt(ea.instanceId, true);
      setCol(A.batch, ea.instanceId, it, flatColor(STATUS.deleted.color, 0.22));
    }
  }
  updateLegend();
  updateSelectionOverlay();
  updateEdgeVisibility();
  hooks.caps?.();
  hooks.markers?.();
  redraw();
}


// ---------------- View mode: thin dark feature edges (like Dalux) -----------------
// One LineSegments for the whole model, built in small chunks after loading so the page stays
// responsive. Each vertex carries its element's instance id; a visibility texture (kept in step
// with the batch in applyVisuals) hides the edges of hidden / isolated-away elements.
const EDGE_ANGLE = 35;
const EDGE_MAX_VERTS = 12e6;
let edgeJob = 0;
let edgesFor = null; // the model whose edges are being built now
function disposeEdges(parsed) {
  const e = parsed?.edges;
  if (!e) return;
  scene.remove(e.lines);
  e.lines.geometry.dispose();
  e.lines.material.dispose();
  e.tex.dispose();
  parsed.edges = null;
}
async function buildEdges(parsed) {
  const job = ++edgeJob;
  edgesFor = parsed;
  disposeEdges(parsed);
  const batch = parsed.batch;
  const srcPos = batch.geometry.attributes.position.array;
  const srcIdx = batch.geometry.index.array;
  const pos = [];
  const ids = [];
  let total = 0;
  const g = new THREE.BufferGeometry();
  const edgeCache = new Map();
  for (let n = 0; n < parsed.elements.length; n++) {
    if (n % 200 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (job !== edgeJob || !parsed.batch) return;
    }
    const el = parsed.elements[n];
    const gid = geomOf(parsed, el);
    let local = edgeCache.get(gid); // instances of one mesh share their edges
    if (!local) {
      const r = batch.getGeometryRangeAt(gid);
      if (!r || r.indexCount < 3) continue;
      const p = srcPos.subarray(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3);
      const idx = new Uint32Array(r.indexCount);
      for (let i = 0; i < r.indexCount; i++) idx[i] = srcIdx[r.indexStart + i] - r.vertexStart;
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      const e = new THREE.EdgesGeometry(g, EDGE_ANGLE);
      local = e.attributes.position.array;
      e.dispose();
      if (el.off) edgeCache.set(gid, local);
    }
    let a = local;
    const [dx, dy, dz] = offOf(el);
    if (dx || dy || dz) { a = new Float32Array(local); for (let i = 0; i < a.length; i += 3) { a[i] += dx; a[i + 1] += dy; a[i + 2] += dz; } }
    if (total + a.length / 3 > EDGE_MAX_VERTS) break;
    pos.push(a);
    ids.push([el.instanceId, a.length / 3]);
    total += a.length / 3;
  }
  if (job !== edgeJob || !parsed.batch) return;
  edgesFor = null;
  const P = new Float32Array(total * 3);
  const I = new Float32Array(total);
  let o = 0;
  pos.forEach((a, k) => { P.set(a, o * 3); I.fill(ids[k][0], o, o + ids[k][1]); o += ids[k][1]; });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('aInst', new THREE.BufferAttribute(I, 1));
  const W = 2048;
  const H = Math.max(1, Math.ceil((batch.instanceCount || parsed.elements.length) / W));
  const vis = new Uint8Array(W * H);
  const tex = new THREE.DataTexture(vis, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  tex.needsUpdate = true;
  const mat = new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.22, depthWrite: false });
  mat.clippingPlanes = clip.planes;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uVis = { value: tex };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aInst;
uniform sampler2D uVis;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  { int i = int( aInst + 0.5 ); float v = texelFetch( uVis, ivec2( i % ${W}, i / ${W} ), 0 ).r;
    if ( v < 0.5 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); }`);
  };
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = 1;
  parsed.edges = { lines, tex, vis, W };
  scene.add(lines);
  updateEdgeVisibility();
  updateClipping();
}
function updateEdgeVisibility() {
  const B = state.sides.B.parsed;
  const e = B?.edges;
  if (!e) return;
  e.lines.visible = isView() && state.showEdges !== false;
  if (!e.lines.visible) { redraw(); return; }
  e.vis.fill(0);
  for (let i = 0; i < state.items.length; i++) {
    const it = state.items[i];
    if (it.ib < 0 || state.fx?.hide?.[i] || (state.fx?.ghost?.[i] && !state.selected.has(i))) continue;
    const id = B.elements[it.ib].instanceId;
    if (B.batch.getVisibleAt(id)) e.vis[id] = 255;
  }
  e.tex.needsUpdate = true;
  redraw();
}

/** Is the item drawn (and pickable) in the 3D view right now? Ghosted elements are not. */
function itemDrawn(i) {
  const it = state.items[i];
  if (state.fx.hide[i] || state.fx.ghost[i]) return false;
  if (state.selected.has(i)) return true;
  if (it.status === 'unchanged') {
    if (state.fx.color[i] >= 0) return true;
    const el = state.sides.B.parsed?.elements[it.ib];
    return !!el && (isView() ? el.color[3] : Math.min(state.opacity, el.color[3])) > 0.01;
  }
  return state.filters.has(it.status);
}

function updateSelectionOverlay() {
  updateDetail();
  for (const c of [...overlayGroup.children]) {
    overlayGroup.remove(c);
    c.geometry.dispose();
    c.material.dispose();
  }
  const list = [...state.selected].filter((i) => !state.fx.hide[i]).slice(0, 40);
  for (const i of list) {
    const it = state.items[i];
    const side = it.status === 'deleted' ? 'A' : 'B';
    const parsed = state.sides[side].parsed;
    const el = parsed.elements[side === 'A' ? it.ia : it.ib];
    const g = extractGeometry(parsed, el);
    const edges = new THREE.EdgesGeometry(g, 25);
    g.dispose();
    const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x0c4a6e, clippingPlanes: clip.planes }));
    line.renderOrder = 10;
    overlayGroup.add(line);
  }
}

// ---------------- clipping -----------------
function sceneBounds(onlyChanged = false) {
  const box = new THREE.Box3();
  const boxes = [];
  for (const it of state.items) {
    if (onlyChanged && it.status === 'unchanged') continue;
    boxes.push(bboxMmToScene(it.bboxMm, new THREE.Box3()).clone());
  }
  // Frame the building, not the site: with 20+ elements, find the core range of the element centres (2%-98%) and
  // ignore (a) elements whose centre lies far outside it (stray links, survey points) and (b) elements much bigger
  // than the core (terrain / toposolid / site slabs), which would otherwise make the model look tiny and far away.
  let use = boxes;
  if (boxes.length >= 20) {
    const lo = [0, 0, 0], hi = [0, 0, 0], span = [0, 0, 0];
    ['x', 'y', 'z'].forEach((ax, k) => {
      const c = boxes.map((b) => (b.min[ax] + b.max[ax]) / 2).sort((a, b) => a - b);
      const a = c[Math.floor(c.length * 0.02)], z = c[Math.min(c.length - 1, Math.ceil(c.length * 0.98) - 1)];
      const pad = Math.max(1, (z - a) * 0.25);
      lo[k] = a - pad; hi[k] = z + pad; span[k] = Math.max(z - a, 1);
    });
    const big = Math.max(...span) * 1.6;
    use = boxes.filter((b) => {
      const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
      if (cx < lo[0] || cx > hi[0] || cy < lo[1] || cy > hi[1] || cz < lo[2] || cz > hi[2]) return false;
      return Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) <= big;
    });
    if (!use.length) use = boxes;
  }
  for (const b of use) box.union(b);
  if (box.isEmpty()) box.set(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 10, 10));
  return box;
}

function updateClipping() {
  const planes = [];
  if (clip.boxOn && !clip.box.isEmpty()) {
    // box = centre +- half size, turned by clip.boxRot about the vertical axis through its centre
    const c = clip.box.getCenter(new THREE.Vector3());
    const half = clip.box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), clip.boxRot || 0);
    clip.boxPlanes = [];
    for (const [ax, sg] of [['x', 1], ['x', -1], ['y', 1], ['y', -1], ['z', 1], ['z', -1]]) {
      const out = new THREE.Vector3(); out[ax] = sg;
      out.applyQuaternion(q);
      const pt = c.clone().addScaledVector(out, half[ax]);
      const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(out.clone().negate(), pt);
      clip.boxPlanes.push(pl);
      planes.push(pl);
    }
  } else {
    clip.boxPlanes = [];
  }
  for (const u of clip.user) if (u.enabled) planes.push(u.plane);

  const countChanged = planes.length !== clip.planes.length;
  clip.planes.length = 0;
  clip.planes.push(...planes);
  for (const side of ['A', 'B']) {
    const p = state.sides[side].parsed;
    if (p && p.batch) {
      p.batch.material.clippingPlanes = clip.planes;
      if (countChanged) p.batch.material.needsUpdate = true;
    }
  }
  overlayGroup.children.forEach((c) => { c.material.clippingPlanes = clip.planes; c.material.needsUpdate = true; });
  const edg = state.sides.B.parsed?.edges;
  if (edg) { edg.lines.material.clippingPlanes = clip.planes; if (countChanged) edg.lines.material.needsUpdate = true; }

  if (clip.helper) { scene.remove(clip.helper); clip.helper.geometry.dispose(); clip.helper = null; }
  if (clip.boxOn && !clip.box.isEmpty()) {
    clip.helper = new THREE.Box3Helper(clip.box.clone(), 0x334155);
    clip.helper.rotation.y = clip.boxRot || 0;
    scene.add(clip.helper);
  }
  hooks.clipChanged?.();
  redraw();
}

function isClipped(p) {
  return clip.planes.some((pl) => pl.distanceToPoint(p) < -1e-4);
}

function boxFromSliders() {
  const b = sceneBounds();
  const f = (id) => Number($(id).value) / 1000;
  const lerp = (a, c, t) => a + (c - a) * t;
  const x0 = Math.min(f('bx0'), f('bx1')), x1 = Math.max(f('bx0'), f('bx1'));
  const y0 = Math.min(f('by0'), f('by1')), y1 = Math.max(f('by0'), f('by1'));
  const z0 = Math.min(f('bz0'), f('bz1')), z1 = Math.max(f('bz0'), f('bz1'));
  // sliders: X = scene x, Y = IFC Y = -scene z, Z = scene y
  clip.box.set(
    new THREE.Vector3(lerp(b.min.x, b.max.x, x0), lerp(b.min.y, b.max.y, z0), lerp(b.max.z, b.min.z, y1)),
    new THREE.Vector3(lerp(b.min.x, b.max.x, x1), lerp(b.min.y, b.max.y, z1), lerp(b.max.z, b.min.z, y0))
  );
}

function setSlidersFromBox() {
  const b = sceneBounds();
  const inv = (a, c, v) => Math.round(Math.max(0, Math.min(1, (v - a) / ((c - a) || 1))) * 1000);
  $('bx0').value = inv(b.min.x, b.max.x, clip.box.min.x);
  $('bx1').value = inv(b.min.x, b.max.x, clip.box.max.x);
  $('bz0').value = inv(b.min.y, b.max.y, clip.box.min.y);
  $('bz1').value = inv(b.min.y, b.max.y, clip.box.max.y);
  $('by0').value = inv(b.max.z, b.min.z, clip.box.max.z);
  $('by1').value = inv(b.max.z, b.min.z, clip.box.min.z);
}

// ---------------- camera -----------------
function fitBox(box, dirName) {
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 1);
  const fov = (camera.fov * Math.PI) / 180;
  const dist = radius / Math.sin(fov / 2) * 1.05;
  const dirs = {
    iso: new THREE.Vector3(1, 0.8, 1),
    top: new THREE.Vector3(0, 1, 0.0001),
    front: new THREE.Vector3(0, 0.15, 1),
    right: new THREE.Vector3(1, 0.15, 0)
  };
  let dir = dirs[dirName || 'keep'];
  if (!dir) dir = camera.position.clone().sub(controls.target);
  if (dir.lengthSq() < 1e-9) dir = dirs.iso.clone();
  dir.normalize();
  camera.near = Math.max(0.02, radius / 2000);
  camera.far = Math.max(1000, dist * 20);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(dir, dist);
  controls.update();
  redraw();
}

function selectionBox() {
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  for (const i of state.selected) box.union(bboxMmToScene(state.items[i].bboxMm, tmp));
  return box;
}

// ---------------- picking -----------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let downAt = null;
let rightDownAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button === 2) rightDownAt = [e.clientX, e.clientY];
  if (e.button !== 0) return;
  downAt = section.busy() ? null : [e.clientX, e.clientY];
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || e.button !== 0) return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved > 5 || section.busy()) return;
  if (section.pickingFace) {
    section.onModelClick(pick(e, { anyFace: true }));
    return;
  }
  const hit = pick(e);
  if (state.measuring) {
    if (hit) addMeasurePoint(hit.point);
    return;
  }
  if (!hit) {
    hidePickMenu();
    if (!e.ctrlKey) selectItems([], -1);
    return;
  }
  if (e.ctrlKey || e.metaKey) toggleSelect(hit.item);
  else {
    selectItems([hit.item], hit.item, { scrollList: true });
    if ($('autoJump').checked) jumpToRevit();
  }
  showPickMenu(hit);
});

function pick(e, opt = {}) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const objs = [];
  for (const side of ['A', 'B']) {
    const p = state.sides[side].parsed;
    if (p && p.batch && !objs.includes(p.batch)) objs.push(p.batch);
  }
  const hits = raycaster.intersectObjects(objs, false);
  for (const h of hits) {
    const side = h.object === state.sides.B.parsed?.batch ? 'B' : 'A';
    const parsed = state.sides[side].parsed;
    const elIndex = parsed.byInstance[h.batchId];
    const item = parsed.itemOfElement?.[elIndex];
    const ign = item != null && isIgnored(side, state.items[item]);
    if (!ign && isClipped(h.point)) continue;
    if (opt.anyFace) return { ...h, ray: raycaster.ray.clone(), item };
    if (item == null) continue;
    const it = state.items[item];
    // ghosts of moved elements are not pickable, the new position is
    if (side === 'A' && it.status !== 'deleted') continue;
    if (!itemDrawn(item)) continue;
    return { item, side, point: h.point, face: h.face, object: h.object, ray: raycaster.ray.clone() };
  }
  return null;
}

// ---------------- fast zoom -----------------
// Zoom steps are a fraction of the distance to the orbit target. When the target is far behind the surface under the
// cursor (typical after "fit"), every notch is tiny and zooming in feels stuck. At the start of a wheel gesture the
// target is therefore moved along the view axis to the depth of the surface under the cursor (orientation unchanged).
let lastWheel = 0;
const wheelRay = new THREE.Raycaster();
renderer.domElement.addEventListener('wheel', (e) => {
  const now = performance.now();
  const fresh = now - lastWheel > 300;
  lastWheel = now;
  if (!fresh || section.busy()) return;
  try {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    wheelRay.setFromCamera(pointer, camera);
    const objs = [];
    for (const side of ['A', 'B']) {
      const p = state.sides[side].parsed;
      if (p && p.batch && p.batch.visible && !objs.includes(p.batch)) objs.push(p.batch);
    }
    const hits = wheelRay.intersectObjects(objs, false);
    const h = hits.find((x) => !isClipped(x.point));
    if (!h) return;
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    const depth = h.point.clone().sub(camera.position).dot(fwd);
    if (depth > camera.near * 2) controls.target.copy(camera.position).addScaledVector(fwd, depth);
  } catch { /* zooming must never fail because of picking */ }
}, { capture: true, passive: true });

// ---------------- measure -----------------
const measureStart = () => 'Measure: click the 1st point on the model' + (state.detailLevel === 'fine' ? '' : ' (simplified shapes: set Detail to Fine for exact sizes)');
let measurePts = [];
function addMeasurePoint(p) {
  measurePts.push(p.clone());
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), new THREE.MeshBasicMaterial({ color: 0x0891b2, depthTest: false }));
  dot.position.copy(p);
  dot.renderOrder = 20;
  measureGroup.add(dot);
  if (measurePts.length === 2) {
    const [a, b] = measurePts;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0x0891b2, depthTest: false }));
    line.renderOrder = 20;
    measureGroup.add(line);
    const d = a.distanceTo(b) * 1000;
    const dx = Math.abs(b.x - a.x) * 1000, dy = Math.abs(b.z - a.z) * 1000, dz = Math.abs(b.y - a.y) * 1000;
    $('measureInfo').textContent = `Distance: ${fmtNum(d)} mm  (ΔX ${fmtNum(dx)} · ΔY ${fmtNum(dy)} · ΔZ ${fmtNum(dz)})  · click to measure again`;
    measurePts = [];
  } else {
    if (measureGroup.children.length > 1 && measurePts.length === 1) {
      // starting a new measurement: clear the previous one
      const keep = measureGroup.children[measureGroup.children.length - 1];
      for (const c of [...measureGroup.children]) if (c !== keep) { measureGroup.remove(c); c.geometry.dispose(); c.material.dispose(); }
    }
    $('measureInfo').textContent = 'Click the 2nd point...';
  }
  redraw();
}
function setMeasuring(on) {
  state.measuring = on;
  $('btnMeasure').classList.toggle('on', on);
  $('measureInfo').style.display = on ? 'block' : 'none';
  $('measureInfo').textContent = measureStart();
  if (!on) {
    for (const c of [...measureGroup.children]) { measureGroup.remove(c); c.geometry.dispose(); c.material.dispose(); }
    measurePts = [];
    redraw();
  }
}

// =====================================================================================
// file loading (web-ifc in a worker)
// =====================================================================================
function setSideMeta(side, text) {
  $(`meta${side}`).textContent = text;
}

async function readCoordinateBase(file) {
  try {
    const head = await file.slice(0, 16384).text();
    const m = /CoordinateBase:\s*([^\]',]+)/i.exec(head);
    return m ? m[1].trim() : null;
  } catch (_) {
    return null;
  }
}

async function chooseFile(side, file, preRaw) {
  if (!file) return;
  const isSnap = SNAPSHOT_RE.test(file.name);
  if (!isSnap && !/\.ifc$/i.test(file.name)) {
    toast('Choose an .ifc file or a Revit snapshot (.mcsnap.json.gz)', 'warn');
    return;
  }
  let snapRaw = null, cacheJob = null;
  if (isSnap && preRaw) {
    snapRaw = preRaw; // Team view: already read and merged, nothing to unzip or keep in the cache
  } else if (isSnap) {
    try {
      // gzip keeps the unpacked size (mod 4 GB) in its last 4 bytes
      let unpacked = 0;
      try { const t = new DataView(await file.slice(Math.max(0, file.size - 4)).arrayBuffer()); unpacked = t.getUint32(0, true); } catch (_) { /* ignore */ }
      const big = file.size > 20e6 || unpacked > 100e6;
      if (big) busy(true, `Reading snapshot (${(file.size / 1048576).toFixed(0)} MB)...`);
      const tRead = performance.now();
      // read before: the parsed data is kept in this browser (snapcache.js), which skips unzipping and parsing
      snapRaw = await loadRaw(file);
      (window.__mcTiming ||= {}).fromCache = !!snapRaw;
      if (!snapRaw) snapRaw = await readSnapshotFile(file, big ? (f, n) => { $('busyA').textContent = `${Math.round(f * 100)}% · ${fmtNum(n)} elements`; } : undefined);
      (window.__mcTiming ||= {}).readMs = Math.round(performance.now() - tRead);
      if (big) busy(false);
      // keep it for the next time, once the view is up (parseSide adds the simplified shapes after this)
      if (!window.__mcTiming.fromCache) cacheJob = new Promise((r) => setTimeout(r, 1500)).then(() => saveRaw(file, snapRaw)).then((r) => { window.__mcTiming.cacheSave = r; });
    } catch (err) {
      busy(false);
      const msg = String(err && err.message || err);
      toast('Snapshot read error: ' + (/memory|allocation|Array buffer|string longer/i.test(msg)
        ? 'the browser ran out of memory. Take the snapshot with fewer linked models or without 3D shapes (Take snapshot now > What to include), close other tabs, and use 64-bit Chrome or Edge.'
        : msg), 'error', 12000);
      return;
    }
  }
  if (isView()) side = 'B';
  const s = state.sides[side];
  const other = state.sides[side === 'A' ? 'B' : 'A'];
  if (other.parsed === s.parsed) { other.parsed = null; if (isView()) { other.file = null; other.snapRaw = null; } }
  else disposeBatch(s.parsed);
  s.parsed = null;
  s.file = file;
  s.snapRaw = snapRaw;
  s.cacheJob = cacheJob;
  if (snapRaw) s.coordinateBase = 'Revit internal coordinates';
  else readCoordinateBase(file).then((cb) => { s.coordinateBase = cb; });
  $(`name${side}`).textContent = snapRaw ? `${snapRaw.model?.title || file.name} · ${fmtTaken(snapRaw.takenAt)}` : file.name;
  setSideMeta(side, snapRaw
    ? `Snapshot · ${fmtNum(snapRaw.elements.length)} elements${snapRaw.includesMesh ? ' · 3D' : ' · boxes'}${snapRaw.note ? ' · ' + snapRaw.note : ''}`
    : `${(file.size / 1048576).toFixed(1)} MB · not read yet`);
  if (isView()) { openView(); return; }
  if (state.sides.A.file && state.sides.B.file) toast('Both files chosen. Click "Compare".', 'info', 3000);
}

/**
 * Team view: the latest snapshots of several models of one project, drawn together in View.
 * @param files snapshot Files, the one open in Revit first (Jump to Revit uses its coordinates)
 * @returns notes about models that could not be aligned
 */
async function chooseTeam(specs, onStep) {
  if (!specs.length) return [];
  if (!isView()) setMode('view');
  const parts = [], raws = new Map();
  let borrowed = 0, boxes = 0, noShapes = 0;
  const read = async (f) => { // a file can supply several entries (a scan of one link)
    let raw = raws.get(f);
    if (!raw) {
      raw = await loadRaw(f);
      if (!raw) { raw = await readSnapshotFile(f); if (f.size > 20e6) { const r0 = raw; Promise.resolve().then(() => saveRaw(f, r0)).catch(() => {}); } }
      raws.set(f, raw);
    }
    return raw;
  };
  for (let i = 0; i < specs.length; i++) {
    const f = specs[i].file;
    onStep?.(`Reading ${i + 1} of ${specs.length}`, specs[i].label || f.name);
    let raw = await read(f);
    if (!raw.includesMesh) {
      if (specs[i].shapes) { // scanned with 3D off: use the shapes of an earlier 3D scan
        const r = borrowShapes(raw, await read(specs[i].shapes));
        raw = r.raw; borrowed += r.borrowed; boxes += r.boxes;
      }
      if (!raw.includesMesh) noShapes++;
    }
    parts.push({ raw, label: specs[i].label, onlyLink: specs[i].onlyLink, dropLinks: specs[i].dropLinks, foreign: specs[i].foreign });
  }
  onStep?.('Putting the models together', '');
  await new Promise((r) => setTimeout(r, 30));
  const once = dropRepeatedModels(parts);
  const { raw, notes } = mergeSnapshots(once.parts);
  const total = [...raws.keys()].reduce((a, f) => a + (f.size || 0), 0);
  const pseudo = new File([], `Team view ${specs.length} models.mcsnap.json.gz`);
  Object.defineProperty(pseudo, 'size', { value: total });
  pseudo.mcKey = 'team|' + specs.map((x) => `${x.file.mcKey || x.file.name}#${x.onlyLink || ''}${x.shapes ? '@' + (x.shapes.mcKey || x.shapes.name) : ''}`).join('|');
  await chooseFile('B', pseudo, raw);
  state.teamNotes = notes;
  const bad = notes.filter((n) => !n.aligned);
  if (bad.length) toast(`${bad.map((n) => n.label).join(', ')}: no shared-coordinate information in the snapshot (made before add-in 2.11). It is drawn at its own origin and may not line up. Take a new snapshot of it.`, 'warn', 14000);
  const info = [];
  if (borrowed) info.push(`Scans made without 3D use the shapes of the last 3D scan: ${fmtNum(borrowed)} elements${boxes ? `, ${fmtNum(boxes)} new or changed ones are boxes` : ''}.`);
  if (noShapes) info.push(`${noShapes} model${noShapes > 1 ? 's have' : ' has'} no 3D scan and ${noShapes > 1 ? 'are' : 'is'} drawn as boxes. Take a snapshot with 3D on.`);
  if (once.dropped.length) info.push(`Shown once although it is in several scans: ${once.dropped.join(', ')}.`);
  if (info.length) toast(info.join(' '), noShapes ? 'warn' : 'info', 12000);
  return notes;
}

function parseInWorker(side, file, origin) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./ifc-worker.js', import.meta.url));
    const t0 = performance.now();
    worker.onmessage = (ev) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        const s = ((performance.now() - t0) / 1000).toFixed(0);
        $(`busy${side}`).textContent = `${side}: ${msg.message} (${s}s)`;
        setSideMeta(side, msg.message);
      } else if (msg.type === 'done') {
        worker.terminate();
        resolve(msg.result);
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.error));
      }
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'a file of the web app could not be loaded. It was moved or updated: click Reload in Revit (Model Compare), then refresh this page.'));
    };
    worker.postMessage({ side, file, origin });
  });
}

/** IFC files go through the web-ifc worker; snapshots are turned into box elements right here. */
async function parseSide(side, origin) {
  const s = state.sides[side];
  if (s.snapRaw) {
    // compare the same linked models on both sides (a link left out of one snapshot is not "all deleted")
    const other = state.sides[side === 'A' ? 'B' : 'A'];
    const al = other.snapRaw && other.snapRaw !== s.snapRaw && !isView() ? alignLinks(state.sides.A.snapRaw, state.sides.B.snapRaw) : null;
    state.linkNote = al && al.names.length ? al.names : null;
    const skip = al ? (side === 'A' ? al.skipA : al.skipB) : null;
    await geometryReady;
    const tParse = performance.now();
    const fitSig = `${LOD_VERSION}|${triBudget()}|${skipSig(skip)}`;
    const savedFit = await loadFit(s.file, fitSig);
    const r = snapshotToParsed(s.snapRaw, origin, skip, { budget: triBudget(), savedFit });
    if (r.fitToSave) { const fit = r.fitToSave, f = s.file; r.fitToSave = null; Promise.resolve(s.cacheJob).then(() => saveFit(f, fitSig, fit)).then((ok) => { window.__mcTiming.fitSaved = ok; }); }
    (window.__mcTiming ||= {}).parseMs = Math.round(performance.now() - tParse);
    r.skipSig = skipSig(skip);
    return r;
  }
  return parseInWorker(side, s.file, origin);
}

// Triangles drawn per model before meshes are simplified: what the graphics card can draw smoothly.
// Override for a test: localStorage 'mc.triBudget'.
let triBudgetCache = 0;
function triBudget() {
  const o = Number(localStorage.getItem('mc.triBudget'));
  if (o > 0) return o;
  if (triBudgetCache) return triBudgetCache;
  let gpu = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch (_) { /* unknown */ }
  triBudgetCache = /swiftshader|llvmpipe|software|basic render/i.test(gpu) ? 4e6
    : /nvidia|geforce|quadro|rtx|radeon (rx|pro)|arc\(tm\) a|arc a\d/i.test(gpu) ? 16e6 : 8e6;
  return triBudgetCache;
}

const skipSig = (set) => (set ? [...set].sort().join('|') : '');

function bothSnapshotsOrIfc() {
  return !!state.sides.A.snapRaw === !!state.sides.B.snapRaw;
}

/** True when the items' coordinates are Revit internal (both sides are snapshots). */
function snapshotSpace() {
  return !!(state.sides.B.snapRaw && (state.sides.A.snapRaw || state.sides.A.parsed === state.sides.B.parsed));
}

function noteBoxed(r) {
  const l = r?.stats?.lod;
  if (!l || !l.simplified) return;
  if (window.console) console.info('[Model Compare] level of detail', JSON.stringify(l));
  // kept until the "done" toast that follows, which would otherwise replace it at once
  state.boxedNote = `Large model: ${fmtNum(l.before)} triangles, drawn with ${fmtNum(l.after)}. ${fmtNum(l.simplified)} elements are shown slightly simplified (shape kept)${l.panelElements ? `, ${fmtNum(l.panelElements)} dense wire/mesh elements as flat panels` : ''}; selected or isolated elements are shown in full detail.`;
  toast(state.boxedNote, 'info', 12000);
}

/** The pending "shown as boxes" note, once, for the toast that ends a compare or view. */
function takeBoxedNote() {
  const n = state.boxedNote;
  state.boxedNote = null;
  return n ? '\n' + n : '';
}

async function ensureParsed() {
  const A = state.sides.A;
  const B = state.sides.B;
  if (A.parsed && A.parsed === B.parsed) A.parsed = null;
  // a side read for another partner may have left out other links: read it again when that changed
  if (A.snapRaw && B.snapRaw && A.snapRaw !== B.snapRaw && !isView()) {
    const al = alignLinks(A.snapRaw, B.snapRaw);
    if (!al.common) throw Object.assign(new Error(`These two snapshots have no model in common, so there is nothing to compare.\nA (old): ${al.namesA.join(', ')}\nB (new): ${al.namesB.join(', ')}\nChoose two snapshots that were taken with the same models ticked.`), { plain: true });
    if (A.parsed && A.parsed.skipSig !== skipSig(al.skipA)) { disposeBatch(A.parsed); A.parsed = null; }
    if (B.parsed && B.parsed.skipSig !== skipSig(al.skipB)) { disposeBatch(B.parsed); B.parsed = null; }
  }
  if (!A.parsed) {
    const r = await parseSide('A', null);
    const tB = performance.now();
    r.batch = buildBatch(r);
    (window.__mcTiming ||= {}).batchMs = Math.round(performance.now() - tB);
    scene.add(r.batch);
    A.parsed = r;
    noteBoxed(r);
    setSideMeta('A', `${fmtNum(r.stats.elements)} elements · ${r.schema || 'IFC'} · ${A.coordinateBase || ''}`);
  }
  const origin = A.parsed.origin;
  if (!B.parsed || B.parsed.origin.join() !== origin.join()) {
    disposeBatch(B.parsed);
    B.parsed = null;
    const r = await parseSide('B', origin);
    const tB = performance.now();
    r.batch = buildBatch(r);
    (window.__mcTiming ||= {}).batchMs = Math.round(performance.now() - tB);
    scene.add(r.batch);
    B.parsed = r;
    noteBoxed(r);
    setSideMeta('B', `${fmtNum(r.stats.elements)} elements · ${r.schema || 'IFC'} · ${B.coordinateBase || ''}`);
  }
}

async function runCompare() {
  if (!state.sides.A.file || !state.sides.B.file) {
    toast('Choose both IFC files: A (old) and B (new).', 'warn');
    return;
  }
  if (location.protocol === 'file:' && !(state.sides.A.snapRaw && state.sides.B.snapRaw)) {
    toast('This page was opened from disk. Open http://localhost:48591/app (with Revit running) or run Start-WebApp.bat.', 'error', 10000);
    return;
  }
  const needParse = !state.sides.A.parsed || !state.sides.B.parsed;
  if (!bothSnapshotsOrIfc()) toast('One side is a Revit snapshot and the other an IFC file. Their coordinates differ, so only data changes, added and deleted elements are compared (no geometry changes), and Jump to Revit is only reliable when both sides are snapshots.', 'warn', 12000);
  try {
    if (needParse) busy(true, 'Reading IFC files (large files can take 1-2 minutes)...');
    await ensureParsed();
    await levelForNewModel();
    busy(true, 'Comparing...');
    await new Promise((r) => setTimeout(r, 20));
    recompare(true);
    busy(false);
    const c = countByStatus();
    const boxedNote = takeBoxedNote();
    toast(`Compare done: ${fmtNum(c.added)} added, ${fmtNum(c.deleted)} deleted, ${fmtNum(c.mod_geom)} geometry changed, ${fmtNum(c.mod_param)} parameters changed.` +
      (bothSnapshotsOrIfc() ? '' : '\nOne side is a snapshot and the other an IFC file: geometry changes are not compared.') +
      (state.linkNote ? `\nNot compared, because only one of the two snapshots contains it: ${state.linkNote.join(', ')}.` : '') +
      (state.noise.length ? `\n${state.noise.length === 1 ? 'One parameter' : `${state.noise.length} parameters`} changed on many elements at once: click "Noise" above the list to see ${state.noise.length === 1 ? 'it' : 'them'}.` : '') + boxedNote, 'success', bothSnapshotsOrIfc() && !state.linkNote && !boxedNote && !state.noise.length ? 6000 : 12000);
  } catch (err) {
    console.error(err);
    busy(false);
    const msg = String(err && err.message || err);
    if (/memory|allocation|Array buffer/i.test(msg)) {
      toast('The browser ran out of memory reading the file. Close other tabs, use 64-bit Chrome/Edge, or export only the part of the IFC you need.', 'error', 12000);
    } else {
      toast(err?.plain ? msg : (bothSnapshotsOrIfc() && state.sides.A.snapRaw ? 'Compare error: ' : 'IFC read error: ') + msg, 'error', err?.plain ? 20000 : 12000);
    }
  }
}

// View mode: one model, no compare. A is an alias of B, so every element is "unchanged" and all
// the tools (cuts, filters, Jump to Revit) work exactly as in Compare mode.
async function openView() {
  const B = state.sides.B;
  if (!B.file) { $('fileB').click(); return; }
  if (location.protocol === 'file:' && !B.snapRaw) {
    toast('This page was opened from disk. Open http://localhost:48591/app (with Revit running) or run Start-WebApp.bat.', 'error', 10000);
    return;
  }
  try {
    if (!B.parsed) {
      busy(true, 'Reading the IFC file (large files can take 1-2 minutes)...');
      const r = await parseSide('B', null);
      const tB = performance.now();
      r.batch = buildBatch(r);
      (window.__mcTiming ||= {}).batchMs = Math.round(performance.now() - tB);
      scene.add(r.batch);
      B.parsed = r;
      noteBoxed(r);
      setSideMeta('B', `${fmtNum(r.stats.elements)} elements · ${r.schema || 'IFC'} · ${B.coordinateBase || ''}`);
    }
    if (!isView()) { busy(false); return; }
    await levelForNewModel();
    if (!isView()) { busy(false); return; }
    state.sides.A.parsed = B.parsed;
    state.sides.A.file = B.file;
    state.sides.A.coordinateBase = B.coordinateBase;
    state.sides.A.snapRaw = B.snapRaw;
    recompare(true);
    busy(false);
    if (!B.parsed.edges) buildEdges(B.parsed);
    else updateEdgeVisibility();
    const boxedNote = takeBoxedNote();
    toast(`${B.file.name}: ${fmtNum(state.items.length)} elements. Click an element to see its properties; J or Auto jump opens it in Revit.` + boxedNote, 'success', boxedNote ? 12000 : 6000);
  } catch (err) {
    console.error(err);
    busy(false);
    toast('IFC read error: ' + String(err && err.message || err), 'error', 12000);
  }
}

function hideAllModels() {
  for (const side of ['A', 'B']) {
    const p = state.sides[side].parsed;
    if (p?.batch) for (const el of p.elements) p.batch.setVisibleAt(el.instanceId, false);
  }
}

function clearResults() {
  hideAllModels();
  state.noise = [];
  showNoiseCount();
  state.items = [];
  state.anchors = [];
  state.selected.clear();
  state.primary = -1;
  vis.onNewResults();
  filters.onNewResults();
  section.onResultsChanged();
  hooks.undoReset?.();
  fillFilterOptions();
  updateCounts();
  rebuildRows();
  renderInspector();
  updateSelectionOverlay();
  updateEdgeVisibility();
  hooks.locations?.();
  redraw();
}

/** @param quiet the caller loads another model right after: do not open or compare the ones that are here */
function setMode(mode, init, quiet) {
  if (!init && mode === state.mode) return;
  state.mode = mode;
  try { localStorage.setItem('sgv.mode', mode); } catch (_) { /* ignore */ }
  document.body.classList.toggle('view-mode', mode === 'view');
  // View mode looks like Dalux: sky-blue background, real colours with clear light / shade contrast
  renderer.setClearColor(clearColor(mode === 'view'), 1);
  hemi.intensity = mode === 'view' ? 1.15 : 2.2;
  hemi.groundColor.setHex(mode === 'view' ? 0x6b7280 : 0x8899aa);
  sun.intensity = mode === 'view' ? 1.1 : 1.6;
  fill.intensity = mode === 'view' ? 0.35 : 0.6;
  updateEdgeVisibility();
  redraw();
  document.querySelectorAll('#modeSw button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('tabChangesBtn').textContent = mode === 'view' ? 'Model' : 'Changes';
  $('btnCompare').textContent = mode === 'view' ? 'Load model' : 'Compare';
  $('brandSub').textContent = mode === 'view' ? 'View one IFC model · jump to Revit' : 'Compare 2 IFC versions · jump Section Box to Revit';
  $('slotB').title = mode === 'view' ? 'IFC file to view' : 'New IFC file (version B)';
  const B = state.sides.B;
  if (!B.file) $('nameB').textContent = mode === 'view' ? 'Open IFC' : 'Choose new IFC';
  if (mode === 'view' && !$('groupBy').value) $('groupBy').value = 'storey';
  if (mode === 'compare' && $('groupBy').value === 'storey') $('groupBy').value = '';
  if (mode === 'view' && $('leftTabs').querySelector('.on')?.dataset.ltab === 'locations') $('leftTabs').querySelector('[data-ltab="changes"]').click();
  if (init) return;
  const A = state.sides.A;
  if (mode === 'view') {
    if (A.parsed && A.parsed !== B.parsed) { state.stashA = { file: A.file, parsed: A.parsed, coordinateBase: A.coordinateBase, snapRaw: A.snapRaw }; }
    clearResults();
    if (B.file && !quiet) openView();
  } else {
    if (A.parsed === B.parsed) { A.parsed = null; A.file = null; A.snapRaw = null; }
    if (state.stashA) { Object.assign(A, state.stashA); state.stashA = null; }
    $('nameA').textContent = A.file ? A.file.name : 'Choose old IFC';
    clearResults();
    if (quiet) return;
    if (A.parsed && B.parsed) {
      if (A.parsed.origin.join() === B.parsed.origin.join()) recompare(false);
      else runCompare();
    } else if (B.file) toast('Choose the old IFC (A) and click Compare.', 'info', 4000);
  }
}

function excludeLines() {
  return String(state.settings.exclude || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}
function excludeRegexes() {
  return excludeLines()
    .map((l) => { try { return new RegExp(l, 'i'); } catch (_) { return null; } })
    .filter(Boolean);
}

function showNoiseCount() {
  const n = state.noise.length, ign = excludeLines().length;
  $('btnNoise').textContent = n ? `Noise (${n})` : 'Noise';
  $('btnNoise').classList.toggle('primary', n > 0);
  $('btnNoise').title = (n ? `${n} parameter${n > 1 ? 's' : ''} changed on many elements at once. Click to see them and choose which to ignore.` : 'Parameters that changed on many elements at once would be listed here, so you can ignore them.') +
    (ign ? `\nIgnored now: ${ign} (Settings).` : '');
}

/** Parameters that hide the real changes: the user sees what changed and decides; nothing is ignored by itself. */
function openNoise() {
  const nParam = state.items.filter((it) => it.status === 'mod_param').length;
  const lines = excludeLines();
  const rows = state.noise.map((s, k) => {
    const same = s.values === 1 ? 'Same change everywhere: ' : 'Example: ';
    return `<label class="nzRow"><input type="checkbox" data-nz="${k}"${s.bookkeeping ? ' checked' : ''} />
      <span><b>${esc(s.key)}</b><small>${fmtNum(s.changed)} of ${fmtNum(s.having)} elements that have it (${Math.round(s.share * 100)}%) · ${s.alone ? `${fmtNum(s.alone)} elements changed only in this` : 'always together with other changes'}</small>
      <small>${same}<span class="mono">${esc(s.from || '(empty)')} → ${esc(s.to || '(empty)')}</span></small></span></label>`;
  }).join('');
  $('nzList').innerHTML = (rows || '<div class="empty">No parameter changed on many elements at once.</div>') +
    (lines.length ? `<div style="margin-top:10px"><b>Ignored now</b> <small>(untick to compare it again)</small></div>` + lines.map((l, k) => `<label class="nzRow"><input type="checkbox" data-ex="${k}" checked /><span class="mono">${esc(l)}</span></label>`).join('') : '');
  const info = () => {
    const keys = new Set([...$('nzList').querySelectorAll('[data-nz]:checked')].map((c) => state.noise[Number(c.dataset.nz)].key));
    const gone = keys.size ? state.items.filter((it) => it.status === 'mod_param' && it.changedKeys.every((k) => keys.has(k))).length : 0;
    $('nzInfo').textContent = keys.size ? `${fmtNum(gone)} of ${fmtNum(nParam)} "Parameters changed" elements will count as unchanged.` : 'Tick the parameters that do not matter to you.';
  };
  $('nzList').onchange = info;
  info();
  $('noiseDlg').showModal();
}
function applyNoise() {
  const lines = excludeLines().filter((_, k) => $('nzList').querySelector(`[data-ex="${k}"]`)?.checked);
  for (const c of $('nzList').querySelectorAll('[data-nz]:checked')) {
    const re = `^${state.noise[Number(c.dataset.nz)].key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    if (!lines.includes(re)) lines.push(re);
  }
  $('noiseDlg').close();
  if (lines.join('\n') === excludeLines().join('\n')) return;
  state.settings.exclude = lines.join('\n');
  saveSettings();
  recompare(false);
}

function recompare(fit) {
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  if (!A || !B) return;
  const prevGuid = state.primary >= 0 ? state.items[state.primary]?.guid : null;
  const tol = Number($('tolerance').value) || 5;
  const res = compareModels(A.elements, B.elements, { toleranceMm: tol, exclude: excludeRegexes(), skipGeometry: !bothSnapshotsOrIfc() });
  state.items = res.items;
  state.duplicates = res.duplicates;
  state.noise = isView() ? [] : suggestNoise(res, A.elements, B.elements);
  showNoiseCount();
  A.itemOfElement = new Array(A.elements.length);
  B.itemOfElement = new Array(B.elements.length);
  state.items.forEach((it, i) => {
    if (it.ia >= 0) A.itemOfElement[it.ia] = i;
    if (it.ib >= 0) B.itemOfElement[it.ib] = i;
  });
  state.anchors = pickAnchors(state.items, 40);
  state.selected.clear();
  vis.onNewResults();
  filters.onNewResults();
  section.onResultsChanged();
  state.primary = -1;
  hooks.undoReset?.();
  if (prevGuid) {
    const i = state.items.findIndex((x) => x.guid === prevGuid);
    if (i >= 0) { state.selected.add(i); state.primary = i; }
  }
  fillFilterOptions();
  updateCounts();
  rebuildRows();
  applyVisuals();
  renderInspector();
  if (fit) { fitBox(sceneBounds(), 'iso'); refitSoon(); }
  if (clip.boxOn) { boxFromSliders(); updateClipping(); }
  hooks.locations?.();
}

function countByStatus() {
  const c = { added: 0, deleted: 0, mod_geom: 0, mod_param: 0, unchanged: 0 };
  for (const it of state.items) c[it.status]++;
  return c;
}

function updateCounts() {
  const c = countByStatus();
  for (const k of Object.keys(c)) $(`cnt-${k}`).textContent = fmtNum(c[k]);
  document.querySelectorAll('.stat').forEach((b) => b.classList.toggle('off', !state.filters.has(b.dataset.status)));
}

/**
 * Bottom of each storey in scene metres: the 10th percentile of its elements' bottoms (robust against
 * a few elements hanging below). The top is the next storey's bottom.
 */
function computeStoreyLevels() {
  const byStorey = new Map();
  const tmp = new THREE.Box3();
  for (const it of state.items) {
    bboxMmToScene(it.bboxMm, tmp);
    if (!byStorey.has(it.storey)) byStorey.set(it.storey, { mins: [], max: -Infinity });
    const s = byStorey.get(it.storey);
    s.mins.push(tmp.min.y);
    s.max = Math.max(s.max, tmp.max.y);
  }
  const levels = [];
  for (const [name, s] of byStorey) {
    if (name === '(No storey)' || !s.mins.length) continue;
    s.mins.sort((a, b) => a - b);
    levels.push({ name, base: s.mins[Math.floor(s.mins.length * 0.1)], max: s.max });
  }
  levels.sort((a, b) => a.base - b.base);
  state.storeyLevels = new Map();
  levels.forEach((l, i) => {
    const next = levels.slice(i + 1).find((n) => n.base > l.base + 0.5);
    state.storeyLevels.set(l.name, { base: l.base, top: next ? next.base : l.max });
  });
}

/** Choosing a storey cuts the model to that storey (Section Box from its floor to the next floor). */
function cutToStorey(name) {
  const lv = name ? state.storeyLevels?.get(name) : null;
  if (!lv) {
    if (state.storeyCut) {
      state.storeyCut = false;
      clip.boxOn = false;
      $('boxOn').checked = false;
      clip.box.makeEmpty();
      updateClipping();
      fitBox(sceneBounds(), 'keep');
    }
    return;
  }
  const b = sceneBounds();
  clip.boxRot = 0;
  // Like a plan cut in Dalux: only the top is cut (just under the next level), everything below stays.
  clip.box.set(new THREE.Vector3(b.min.x - 1, b.min.y - 1, b.min.z - 1), new THREE.Vector3(b.max.x + 1, lv.top - 0.05, b.max.z + 1));
  clip.boxOn = true;
  $('boxOn').checked = true;
  state.storeyCut = true;
  setSlidersFromBox();
  updateClipping();
  fitBox(new THREE.Box3(new THREE.Vector3(b.min.x, lv.base, b.min.z), new THREE.Vector3(b.max.x, lv.top, b.max.z)), 'iso');
  toast(`Cut above ${name}. Choose "All storeys" to see the whole model again.`, 'info', 3500);
}

function fillFilterOptions() {
  const storeys = new Map();
  const classes = new Map();
  const add = (m, k, ch) => { const c = m.get(k) || [0, 0]; c[0]++; if (ch) c[1]++; m.set(k, c); };
  for (const it of state.items) {
    add(storeys, it.storey, it.status !== 'unchanged');
    add(classes, it.ifcType, it.status !== 'unchanged');
  }
  computeStoreyLevels();
  const order = (a, b) => {
    const la = state.storeyLevels.get(a[0]), lb = state.storeyLevels.get(b[0]);
    if (la && lb) return la.base - lb.base;
    return a[0].localeCompare(b[0], 'en', { numeric: true });
  };
  const fill = (sel, map, label, byLevel) => {
    const cur = sel.value;
    const entries = [...map.entries()].sort(byLevel ? order : (a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
    sel.innerHTML = `<option value="">${label}</option>` +
      entries.map(([k, [n, ch]]) => `<option value="${esc(k)}">${esc(k)} (${fmtNum(n)} elements${ch ? `, ${fmtNum(ch)} changed` : ''})</option>`).join('');
    sel.value = map.has(cur) ? cur : '';
  };
  fill($('filterStorey'), storeys, 'All storeys', true);
  fill($('filterClass'), classes, 'All IFC classes');
}

// =====================================================================================
// list (virtual scrolling)
// =====================================================================================
const ROW_H = 44;
const listEl = $('list');
const listInner = $('listInner');

function filteredItemIndexes() {
  const q = $('search').value.trim().toLowerCase();
  const storey = $('filterStorey').value;
  const cls = $('filterClass').value;
  const out = [];
  for (let i = 0; i < state.items.length; i++) {
    const it = state.items[i];
    if (!isView() && !state.filters.has(it.status)) continue;
    if (state.fx.hide[i]) continue;
    if (state.visOff && state.visOff[i]) continue; // switched off in the visibility tree
    if (storey && it.storey !== storey) continue;
    if (cls && it.ifcType !== cls) continue;
    if (q && !(it.searchText.includes(q))) continue;
    out.push(i);
  }
  return out;
}

function rebuildRows() {
  const idx = filteredItemIndexes();
  const by = $('groupBy').value;
  const rows = [];
  if (!by) {
    for (const i of idx) rows.push({ item: i });
  } else {
    const groups = new Map();
    for (const i of idx) {
      const it = state.items[i];
      const key = by === 'status' ? STATUS[it.status].label : it[by];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    }
    const keys = [...groups.keys()];
    const lv = state.storeyLevels;
    if (by === 'storey' && lv) keys.sort((a, b) => ((lv.get(a)?.base ?? -1e9) - (lv.get(b)?.base ?? -1e9)) || String(a).localeCompare(String(b), 'en', { numeric: true }));
    else if (by !== 'status') keys.sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
    for (const k of keys) {
      rows.push({ group: k, count: groups.get(k).length });
      for (const i of groups.get(k)) rows.push({ item: i });
    }
  }
  state.rows = rows;
  listInner.style.height = `${rows.length * ROW_H}px`;
  renderVisibleRows();
  updateNavPos();
}

function renderVisibleRows() {
  const top = listEl.scrollTop;
  const h = listEl.clientHeight;
  const first = Math.max(0, Math.floor(top / ROW_H) - 5);
  const last = Math.min(state.rows.length, Math.ceil((top + h) / ROW_H) + 5);
  if (!state.rows.length) {
    listInner.innerHTML = state.items.length
      ? '<div class="empty">No elements match the filters.</div>'
      : isView()
        ? '<div class="empty">Click <b>Open IFC</b> at the top (or drag & drop an .ifc file onto it) to view a model.</div>'
        : '<div class="empty">Choose the old (A) and new (B) IFC files, then click <b>Compare</b>.<br><br>You can drag & drop files onto A / B.</div>';
    return;
  }
  let html = '';
  for (let r = first; r < last; r++) {
    const row = state.rows[r];
    const y = r * ROW_H;
    if (row.group !== undefined) {
      html += `<div class="li group" style="top:${y}px"><span class="t">${esc(row.group)}</span><span class="mono">${row.count}</span></div>`;
      continue;
    }
    const it = state.items[row.item];
    const st = STATUS[it.status];
    const cls = (state.selected.has(row.item) ? ' sel' : '') + (state.primary === row.item ? ' primary' : '');
    const sub = [it.ifcType.replace(/^IFC/, ''), it.storey, it.status === 'mod_geom' && it.deltaMm ? `Δ ${fmtNum(it.deltaMm.dist)} mm` : '',
      it.status === 'mod_param' ? `${it.changedKeys.length} params` : ''].filter(Boolean).join(' · ');
    const cm = cmtBadge(it.guid);
    if (isView()) {
      html += `<div class="li${cls}" data-row="${r}" style="top:${y}px">
      <div class="t"><div class="n">${esc(it.name)}</div><div class="s">${esc([it.tag ? 'ID ' + it.tag : '', sub].filter(Boolean).join(' · '))}</div></div>${cm}</div>`;
      continue;
    }
    html += `<div class="li${cls}" data-row="${r}" style="top:${y}px">
      <span class="bar" style="background:${st.css}"></span>
      <div class="t"><div class="n">${esc(it.name)}</div><div class="s">${esc(sub)}</div></div>${cm}
      <span class="badge" style="background:${st.css}">${esc(st.label)}</span></div>`;
  }
  listInner.innerHTML = html;
}
listEl.addEventListener('scroll', () => requestAnimationFrame(renderVisibleRows));
new ResizeObserver(() => renderVisibleRows()).observe(listEl);

listInner.addEventListener('click', (e) => {
  const rowEl = e.target.closest('.li[data-row]');
  if (!rowEl) return;
  const r = Number(rowEl.dataset.row);
  const item = state.rows[r].item;
  if (e.shiftKey && state.anchorRow >= 0) {
    const [a, b] = [Math.min(state.anchorRow, r), Math.max(state.anchorRow, r)];
    const sel = [];
    for (let k = a; k <= b; k++) if (state.rows[k].item !== undefined) sel.push(state.rows[k].item);
    selectItems(sel, item, { focus: true, keepAnchor: true });
  } else if (e.ctrlKey || e.metaKey) {
    toggleSelect(item);
    state.anchorRow = r;
  } else {
    state.anchorRow = r;
    selectItems([item], item, { focus: true, keepAnchor: true });
    if ($('autoJump').checked) jumpToRevit();
  }
});
listInner.addEventListener('dblclick', (e) => {
  if (e.target.closest('.li[data-row]')) jumpToRevit();
});

function rowOfItem(item) {
  return state.rows.findIndex((r) => r.item === item);
}

function scrollRowIntoView(r) {
  if (r < 0) return;
  const y = r * ROW_H;
  if (y < listEl.scrollTop || y + ROW_H > listEl.scrollTop + listEl.clientHeight) {
    listEl.scrollTop = Math.max(0, y - listEl.clientHeight / 2);
  }
}

function updateNavPos() {
  const itemsOnly = state.rows.filter((r) => r.item !== undefined);
  const pos = itemsOnly.findIndex((r) => r.item === state.primary);
  $('navPos').textContent = `${pos >= 0 ? pos + 1 : 0} / ${fmtNum(itemsOnly.length)}` + (state.selected.size > 1 ? ` · ${state.selected.size} selected` : '');
}

// =====================================================================================
// selection
// =====================================================================================
function selectItems(list, primary, opt = {}) {
  state.selected = new Set(list);
  state.primary = list.length ? primary : -1;
  if (!opt.keepAnchor && primary >= 0) state.anchorRow = rowOfItem(primary);
  afterSelectionChange(opt);
}

function toggleSelect(item) {
  if (state.selected.has(item)) {
    state.selected.delete(item);
    if (state.primary === item) state.primary = state.selected.size ? [...state.selected][state.selected.size - 1] : -1;
  } else {
    state.selected.add(item);
    state.primary = item;
  }
  afterSelectionChange({});
}

function afterSelectionChange(opt) {
  hooks.undoSchedule?.();
  applyVisuals();
  renderVisibleRows();
  updateNavPos();
  if (state.rightTab === 'detail') renderInspector();
  if ($('commentsPanel').style.display !== 'none') renderCommentsPanel();
  if (opt.scrollList) scrollRowIntoView(rowOfItem(state.primary));
  if (opt.focus && state.selected.size) fitBox(selectionBox().expandByScalar(1.5));
}

function step(delta) {
  const itemsOnly = state.rows.filter((r) => r.item !== undefined).map((r) => r.item);
  if (!itemsOnly.length) return;
  let pos = itemsOnly.indexOf(state.primary);
  pos = pos < 0 ? (delta > 0 ? 0 : itemsOnly.length - 1) : Math.max(0, Math.min(itemsOnly.length - 1, pos + delta));
  const item = itemsOnly[pos];
  selectItems([item], item, { focus: true, scrollList: true });
  if ($('autoJump').checked) jumpToRevit();
}

// =====================================================================================
// inspector
// =====================================================================================
function renderInspector() {
  const box = $('inspector');
  if (state.rightTab === 'summary') {
    box.innerHTML = renderSummary();
    return;
  }
  if (state.primary < 0) {
    box.innerHTML = state.items.length
      ? '<div class="empty">Select an element in the list or in the 3D model.</div>'
      : (isView() ? '<div class="empty">No model open yet.</div>' : '<div class="empty">No compare results yet.</div>');
    return;
  }
  if (isView()) { renderViewInspector(); return; }
  const it = state.items[state.primary];
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  const ea = it.ia >= 0 ? A.elements[it.ia] : null;
  const eb = it.ib >= 0 ? B.elements[it.ib] : null;
  const st = STATUS[it.status];
  const multi = state.selected.size > 1 ? `<div class="jumpResult info">${state.selected.size} elements selected. Jump will create one Section Box around all of them.</div>` : '';

  const geomRows = (ea && eb) ? `
    <tr><th>Geometry</th><th>A (old)</th><th>B (new)</th></tr>
    <tr${Math.abs(ea.area - eb.area) > 1e-3 ? ' class="chg"' : ''}><td class="k">Surface area (m²)</td><td>${fmtNum(ea.area, 3)}</td><td>${fmtNum(eb.area, 3)}</td></tr>
    <tr${Math.abs(ea.volume - eb.volume) > 1e-4 ? ' class="chg"' : ''}><td class="k">Volume (m³)</td><td>${fmtNum(ea.volume, 4)}</td><td>${fmtNum(eb.volume, 4)}</td></tr>
    <tr><td class="k">Box size (mm)</td><td>${sizeText(ea.bboxMm)}</td><td>${sizeText(eb.bboxMm)}</td></tr>` : '';

  const delta = it.deltaMm ? `<div>Offset</div><div class="mono">ΔX ${fmtNum(it.deltaMm.x)} · ΔY ${fmtNum(it.deltaMm.y)} · ΔZ ${fmtNum(it.deltaMm.z)} (${fmtNum(it.deltaMm.dist)} mm)</div>` : '';
  const bb = it.bboxMm;

  box.innerHTML = `
    <div class="card">
      <div class="row-flex" style="justify-content:space-between; margin-bottom:6px">
        <span class="statusTag" style="background:${st.css}">${esc(st.label)}</span>
        <button class="btn revit small" id="inspJump">Jump to Revit ➜</button>
      </div>
      <div style="font-weight:700; margin-bottom:6px; word-break:break-word">${esc(it.name)}</div>
      <div class="kv">
        <div>GlobalId</div><div class="mono">${esc(it.guid)}</div>
        <div>ElementId</div><div class="mono">${esc(it.tag || '-')}</div>
        <div>IFC class</div><div>${esc(it.ifcType)}</div>
        <div>Type</div><div>${esc((eb || ea).props.Type || '-')}</div>
        <div>Storey</div><div>${esc(it.storey)}</div>
        ${delta}
        <div>Centre (mm)</div><div class="mono">${fmtNum((bb[0] + bb[3]) / 2)}, ${fmtNum((bb[1] + bb[4]) / 2)}, ${fmtNum((bb[2] + bb[5]) / 2)}</div>
      </div>
      ${multi}
      ${renderJumpResult()}
    </div>
    ${commentsCardHtml(it)}
    ${geomRows ? `<div class="card"><table class="params">${geomRows}</table></div>` : ''}
    <div class="card">
      <h4>Parameters ${it.changedKeys.length ? `(${it.changedKeys.length} changed)` : ''}</h4>
      ${renderParamTable(it, ea, eb)}
    </div>`;
  $('inspJump').onclick = () => jumpToRevit();
  bindCommentsCard(it);
  const showAll = $('showAllParams');
  if (showAll) showAll.onclick = () => { state.showAllParams = !state.showAllParams; renderInspector(); };
}

function renderViewInspector() {
  const box = $('inspector');
  const it = state.items[state.primary];
  const el = state.sides.B.parsed.elements[it.ib];
  const bb = it.bboxMm;
  const multi = state.selected.size > 1 ? `<div class="jumpResult info">${state.selected.size} elements selected. Jump will create one Section Box around all of them.</div>` : '';
  const groups = new Map();
  for (const [k, v] of Object.entries(el.props || {})) {
    let g = 'Element', name = k;
    const type = k.startsWith('[Type] ');
    const kk = type ? k.slice(7) : k;
    const dot = kk.indexOf('.');
    if (dot > 0) { g = kk.slice(0, dot); name = kk.slice(dot + 1); }
    else name = kk;
    if (type) g = `${g} (type)`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push([name, v]);
  }
  const keys = [...groups.keys()].sort((a, b) => (a === 'Element' ? -1 : b === 'Element' ? 1 : (a.endsWith('(type)') - b.endsWith('(type)')) || a.localeCompare(b)));
  const open = state.openPsets || (state.openPsets = new Set(['Element']));
  const psets = keys.map((g) => `
    <details class="pset" data-g="${esc(g)}"${open.has(g) ? ' open' : ''}><summary>${esc(g)} <small>${groups.get(g).length}</small></summary>
      <table class="params">${groups.get(g).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
    </details>`).join('');
  box.innerHTML = `
    <div class="card">
      <div class="row-flex" style="justify-content:space-between; margin-bottom:6px">
        <span class="statusTag" style="background:#475569">${esc(it.ifcType.replace(/^IFC/i, ''))}</span>
        <button class="btn revit small" id="inspJump">Jump to Revit ➜</button>
      </div>
      <div style="font-weight:700; margin-bottom:6px; word-break:break-word">${esc(it.name)}</div>
      <div class="kv">
        <div>ElementId</div><div class="mono">${esc(it.tag || '-')}</div>
        <div>GlobalId</div><div class="mono">${esc(it.guid)}</div>
        <div>IFC class</div><div>${esc(it.ifcType)}</div>
        <div>Type</div><div>${esc(el.props.Type || '-')}</div>
        <div>Storey</div><div>${esc(it.storey)}</div>
        <div>Size (mm)</div><div class="mono">${sizeText(bb)}</div>
        <div>Area / volume</div><div class="mono">${fmtNum(el.area, 2)} m² · ${fmtNum(el.volume, 3)} m³</div>
      </div>
      ${multi}
      ${renderJumpResult()}
    </div>
    ${commentsCardHtml(it)}
    <div class="card"><h4>Properties</h4>${psets || '<div style="color:var(--muted)">No properties.</div>'}</div>`;
  $('inspJump').onclick = () => jumpToRevit();
  bindCommentsCard(it);
  box.querySelectorAll('details.pset').forEach((d) => d.addEventListener('toggle', () => { if (d.open) open.add(d.dataset.g); else open.delete(d.dataset.g); }));
}

function renderViewSummary() {
  const B = state.sides.B;
  const byStorey = new Map(), byClass = new Map();
  for (const it of state.items) {
    byStorey.set(it.storey, (byStorey.get(it.storey) || 0) + 1);
    byClass.set(it.ifcType, (byClass.get(it.ifcType) || 0) + 1);
  }
  const lv = state.storeyLevels;
  const storeys = [...byStorey.entries()].sort((a, b) => ((lv?.get(a[0])?.base ?? 0) - (lv?.get(b[0])?.base ?? 0)) || a[0].localeCompare(b[0], 'en', { numeric: true }));
  return `
    <div class="card"><h4>Model</h4><div class="kv">
      <div>File</div><div>${esc(B.file?.name)}</div>
      <div>Schema</div><div>${esc(B.parsed?.schema || '?')}</div>
      <div>Coordinates</div><div>${esc(B.coordinateBase || '?')}</div>
      <div>Elements</div><div><b>${fmtNum(state.items.length)}</b></div>
    </div></div>
    <div class="card"><h4>Elements by storey</h4><table class="params">
      ${storeys.map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${fmtNum(v)}</td></tr>`).join('')}
    </table></div>
    <div class="card"><h4>Elements by IFC class</h4><table class="params">
      ${[...byClass.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${fmtNum(v)}</td></tr>`).join('')}
    </table></div>`;
}

function sizeText(b) {
  return `${fmtNum(b[3] - b[0])} × ${fmtNum(b[4] - b[1])} × ${fmtNum(b[5] - b[2])}`;
}

function paramValues(k, ea, eb) {
  if (k === 'Name') return [ea ? ea.name : '—', eb ? eb.name : '—'];
  if (k === 'IfcClass') return [ea ? ea.ifcType : '—', eb ? eb.ifcType : '—'];
  return [ea ? (ea.props[k] ?? '—') : '—', eb ? (eb.props[k] ?? '—') : '—'];
}

function renderParamTable(it, ea, eb) {
  const changed = new Set(it.changedKeys);
  const keys = new Set([...Object.keys(ea?.props || {}), ...Object.keys(eb?.props || {})]);
  const rows = [];
  for (const k of ['Name', 'IfcClass']) if (changed.has(k)) rows.push([k, ...paramValues(k, ea, eb), true]);
  const sorted = [...keys].sort((a, b) => (changed.has(b) - changed.has(a)) || a.localeCompare(b));
  for (const k of sorted) {
    const isChg = changed.has(k);
    if (!isChg && !state.showAllParams && it.status !== 'added' && it.status !== 'deleted') continue;
    rows.push([k, ...paramValues(k, ea, eb), isChg]);
  }
  const hiddenCount = keys.size - rows.filter((r) => r[0] !== 'Name' && r[0] !== 'IfcClass').length;
  const toggle = (it.status !== 'added' && it.status !== 'deleted')
    ? `<button class="btn small" id="showAllParams" style="margin-top:6px">${state.showAllParams ? 'Show changed parameters only' : `Also show ${hiddenCount} unchanged parameters`}</button>`
    : '';
  if (!rows.length) return '<div style="color:var(--muted)">No changed parameters.</div>' + toggle;
  return `<table class="params"><tr><th>Parameter</th><th>A (old)</th><th>B (new)</th></tr>${rows.map(([k, a, b, c]) =>
    `<tr${c ? ' class="chg"' : ''}><td class="k">${esc(k)}</td><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table>${toggle}`;
}

function renderJumpResult() {
  const j = state.lastJump;
  if (!j || state.primary < 0 || !j.guids.has(state.items[state.primary].guid)) return '';
  const r = j.result;
  const cls = r.ok ? 'ok' : 'bad';
  const tr = r.transformMethod ? `<br><small>Coordinates: ${esc(r.transformMethod)}${r.transformResidualMm != null ? `, residual ${fmtNum(r.transformResidualMm)} mm` : ''}, ${r.anchorsMatched ?? 0} anchors matched · ${fmtNum(r.elapsedMs || 0)} ms</small>` : '';
  return `<div class="jumpResult ${cls}"><b>Revit:</b> ${esc(r.message)}${tr}</div>`;
}

function renderSummary() {
  if (!state.items.length) return isView() ? '<div class="empty">No model open yet.</div>' : '<div class="empty">No compare results yet.</div>';
  if (isView()) return renderViewSummary();
  const c = countByStatus();
  const byStorey = new Map();
  for (const it of state.items) {
    if (it.status === 'unchanged') continue;
    if (!byStorey.has(it.storey)) byStorey.set(it.storey, { added: 0, deleted: 0, mod_geom: 0, mod_param: 0 });
    byStorey.get(it.storey)[it.status]++;
  }
  const byClass = new Map();
  for (const it of state.items) {
    if (it.status === 'unchanged') continue;
    byClass.set(it.ifcType, (byClass.get(it.ifcType) || 0) + 1);
  }
  const A = state.sides.A, B = state.sides.B;
  const dup = state.duplicates && (state.duplicates.A + state.duplicates.B) > 0
    ? `<div class="jumpResult bad">Duplicate GlobalIds: ${state.duplicates.A} in A, ${state.duplicates.B} in B (only the first element is compared).</div>` : '';
  const warnCoord = A.coordinateBase && B.coordinateBase && A.coordinateBase !== B.coordinateBase
    ? `<div class="jumpResult bad">The two files use different coordinate bases (${esc(A.coordinateBase)} and ${esc(B.coordinateBase)}). Geometry results will be wrong; re-export with the same settings.</div>` : '';
  return `
    <div class="card"><h4>Versions</h4><div class="kv">
      <div>A (old)</div><div>${esc(A.file?.name)}<br><small>${fmtNum(A.parsed?.stats.elements || 0)} elements · ${esc(A.coordinateBase || '?')}</small></div>
      <div>B (new)</div><div>${esc(B.file?.name)}<br><small>${fmtNum(B.parsed?.stats.elements || 0)} elements · ${esc(B.coordinateBase || '?')}</small></div>
      <div>Dung sai</div><div>${$('tolerance').value} mm</div>
    </div>${warnCoord}${dup}</div>
    <div class="card"><h4>By status</h4><div class="kv">
      ${STATUS_ORDER.map((s) => `<div>${STATUS[s].label}</div><div><b>${fmtNum(c[s])}</b></div>`).join('')}
    </div></div>
    <div class="card"><h4>Changes by storey</h4><table class="params">
      <tr><th>Storey</th><th>+</th><th>−</th><th>Geom</th><th>Param</th></tr>
      ${[...byStorey.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([k, v]) =>
        `<tr><td class="k">${esc(k)}</td><td>${v.added}</td><td>${v.deleted}</td><td>${v.mod_geom}</td><td>${v.mod_param}</td></tr>`).join('')}
    </table></div>
    <div class="card"><h4>Changes by IFC class</h4><table class="params">
      ${[...byClass.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`).join('')}
    </table></div>`;
}

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  state.rightTab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
  renderInspector();
}));

// =====================================================================================
// Revit bridge
// =====================================================================================
async function bridgeFetch(path, body) {
  // coordinates from snapshots are already in Revit space: tell the add-in not to apply an IFC transform
  if (body && snapshotSpace() && !body.space) body = { ...body, space: 'revit-internal' };
  const res = await fetch(BRIDGE + path, {
    method: body ? 'POST' : 'GET',
    headers: bridgeHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
    body: body ? JSON.stringify(body) : undefined
  });
  const json = await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }));
  if (!res.ok && json.ok !== false) json.ok = false;
  return json;
}

async function pollBridge() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch(BRIDGE + '/health', { signal: ctrl.signal, headers: bridgeHeaders(undefined) });
    clearTimeout(t);
    const h = await res.json();
    state.bridge = { online: true, revit: h.revit || '', document: h.document || '', version: h.bridgeVersion || '1.x', needCode: !!h.needCode };
  } catch (_) {
    state.bridge = { online: false };
  }
  const b = state.bridge;
  $('bridgeDot').className = 'dot ' + (b.online ? (b.version && b.version.startsWith('2') ? 'ok' : 'warn') : 'bad');
  $('bridgeText').textContent = b.online
    ? (b.version && b.version.startsWith('2') ? `Revit ${String(b.revit).split(' ')[0]}${b.document ? ' · ' + b.document : ''}` : 'Revit: old add-in, reinstall')
    : 'Revit: not connected';
  if (b.needCode) { $('bridgeDot').className = 'dot warn'; $('bridgeText').textContent = 'Revit: enter code'; }
  $('bridgePill').style.cursor = b.needCode ? 'pointer' : '';
  $('bridgePill').title = b.needCode ? 'This page was opened from disk. Click and type the code that Revit shows in Add-Ins > Model Compare > Bridge Status.' : b.online ? `Revit ${b.revit}\nModel: ${b.document || '(none open)'}\nAdd-in ${b.version}` : 'Model Compare add-in not found on port 48591. Open Revit (with the add-in installed).';
}

$('bridgePill').addEventListener('click', () => { if (state.bridge.needCode && askBridgeCode()) pollBridge(); });

function itemPayload(it) {
  const bb = it.bboxMm;
  const el = it.ib >= 0 ? state.sides.B.parsed?.elements[it.ib] : state.sides.A.parsed?.elements[it.ia];
  return {
    uniqueId: el?.uid || undefined,
    linkUid: el?.lk || undefined,
    foreign: el?.tf ? true : undefined, // an element of another model (Team view): never look it up by id in the open model
    globalId: it.guid,
    tag: it.tag,
    name: it.name,
    category: it.ifcType,
    status: it.status,
    bboxMm: { minX: bb[0], minY: bb[1], minZ: bb[2], maxX: bb[3], maxY: bb[4], maxZ: bb[5] }
  };
}

/** Section Box padding in scene metres (the "Section Box padding" setting; 0 is allowed). */
function padMetres() {
  return Math.max(0, Number(state.settings.padMm) || 0) / 1000;
}

/** Scene box (metres, Y up) turned by rot about the vertical axis -> oriented box in IFC mm for the add-in. */
function sceneBoxToSection(box, rot = 0) {
  const c = sceneToMm(box.getCenter(new THREE.Vector3()));
  const size = box.getSize(new THREE.Vector3());
  return {
    centerMm: c,
    halfMm: { x: size.x * 500, y: size.z * 500, z: size.y * 500 },
    axisXDeg: (rot || 0) * 180 / Math.PI
  };
}

/** Axis-aligned bounds of the web Section Box including its rotation. */
function webBoxBounds() {
  const r = clip.boxRot || 0;
  if (!r) return clip.box.clone();
  const c = clip.box.getCenter(new THREE.Vector3());
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r);
  const out = new THREE.Box3();
  for (const x of [clip.box.min.x, clip.box.max.x]) for (const y of [clip.box.min.y, clip.box.max.y]) for (const z of [clip.box.min.z, clip.box.max.z]) {
    out.expandByPoint(new THREE.Vector3(x, y, z).sub(c).applyQuaternion(q).add(c));
  }
  return out;
}

/**
 * The box Revit should use for a jump, so Revit cuts the model exactly where the web does:
 * the Section Box shown on the web when it is on and around the elements, otherwise the box
 * the "Section Box" button would make (elements + padding, IFC axes).
 */
function jumpSection(list) {
  const sel = new THREE.Box3(), tmp = new THREE.Box3();
  for (const it of list) sel.union(bboxMmToScene(it.bboxMm, tmp));
  if (clip.boxOn && !clip.box.isEmpty() && webBoxBounds().intersectsBox(sel)) return sceneBoxToSection(clip.box, clip.boxRot);
  if (sel.isEmpty()) return null;
  return sceneBoxToSection(sel.expandByScalar(padMetres()), 0);
}

/** The way the web looks at the model (IFC axes), so Revit shows it from the same side. */
function viewDirection() {
  camera.updateMatrixWorld(); // the camera may have been moved since the last frame (issue view)
  const e = camera.matrixWorld.elements, v = (x, y, z) => ({ x, y: -z, z: y });
  return { forward: v(-e[8], -e[9], -e[10]), up: v(e[4], e[5], e[6]) };
}
/** Jump of an issue without an element, or whose element is not in this model: the Section Box of the issue. */
function jumpToIssue(c) {
  if (!state.items.length) { toast('Open the model of this issue first, so its place in Revit can be found.', 'warn', 6000); return; }
  if (!c.view?.box) { toast('This issue has no element in the open model and no Section Box to jump to.', 'warn', 6000); return; }
  const b = webBoxBounds(), p = sceneToMm(b.min), q = sceneToMm(b.max);
  const bboxMm = { minX: Math.min(p.x, q.x), minY: Math.min(p.y, q.y), minZ: Math.min(p.z, q.z), maxX: Math.max(p.x, q.x), maxY: Math.max(p.y, q.y), maxZ: Math.max(p.z, q.z) };
  jumpToRevit({ items: [{ name: c.target?.name || 'Issue', foreign: true, status: null, bboxMm }], section: sceneBoxToSection(clip.box, clip.boxRot) });
}

async function jumpToRevit(place = null) {
  if (!place?.items) place = null; // also used as a click handler
  if (!place && !state.selected.size) {
    toast('Select an element before jumping.', 'warn');
    return;
  }
  if (state.bridge.online && !(state.bridge.version || '').startsWith('2')) {
    toast('Revit is running the old add-in. Close Revit, run Install-ModelCompare.bat, then reopen Revit.', 'warn', 9000);
    return;
  }
  const list = place ? [] : [...state.selected].slice(0, MAX_JUMP_ITEMS).map((i) => state.items[i]);
  const allDeleted = list.length > 0 && list.every((x) => x.status === 'deleted');
  const payload = {
    items: place ? place.items : list.map(itemPayload),
    anchors: state.anchors,
    padMm: Number(state.settings.padMm) || 0,
    section: place ? place.section : jumpSection(list),
    view: viewDirection(),
    colorize: !!state.settings.colorOnJump,
    coordinateBase: (allDeleted ? state.sides.A.coordinateBase : state.sides.B.coordinateBase) || null,
    sourceFile: state.sides.B.file?.name || ''
  };
  $('btnJump').disabled = true;
  try {
    const r = await bridgeFetch('/focus', payload);
    state.lastJump = { result: r, guids: new Set(list.map((x) => x.guid)) };
    renderInspector();
    if (r.ok) toast('Revit: ' + r.message, 'success', 4000);
    else toast('Revit: ' + r.message, 'warn', 7000);
  } catch (_) {
    toast('Cannot connect to Revit (port 48591).\nOpen Revit with the Model Compare add-in installed and try again.', 'error', 8000);
  } finally {
    $('btnJump').disabled = false;
  }
}

function oldBridge() {
  if (state.bridge.online && !(state.bridge.version || '').startsWith('2')) {
    toast('Revit is running the old add-in. Close Revit, run Install-ModelCompare.bat, then reopen Revit.', 'warn', 9000);
    return true;
  }
  return false;
}

async function colorizeInRevit() {
  if (oldBridge()) return;
  const changed = state.items.filter((x) => x.status === 'added' || x.status === 'mod_geom' || x.status === 'mod_param');
  if (!changed.length) {
    toast('No changed elements to colour.', 'warn');
    return;
  }
  busy(true, `Colouring ${fmtNum(changed.length)} elements in Revit...`);
  try {
    const r = await bridgeFetch('/colorize', {
      items: changed.map(itemPayload),
      anchors: state.anchors,
      coordinateBase: state.sides.B.coordinateBase,
      sourceFile: state.sides.B.file?.name || ''
    });
    toast('Revit: ' + r.message, r.ok ? 'success' : 'warn', 7000);
  } catch (_) {
    toast('Cannot connect to Revit (port 48591).', 'error');
  } finally {
    busy(false);
  }
}

async function clearColorsInRevit() {
  if (oldBridge()) return;
  try {
    const r = await bridgeFetch('/clear-colors', {});
    toast('Revit: ' + r.message, r.ok ? 'success' : 'warn');
  } catch (_) {
    toast('Cannot connect to Revit (port 48591).', 'error');
  }
}

// =====================================================================================
// Excel export
// =====================================================================================
function exportExcel() {
  if (!state.items.length) {
    toast('Nothing to export yet.', 'warn');
    return;
  }
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  const head = ['Status', 'Name', 'GlobalId', 'ElementId', 'IFC class', 'Type', 'Storey', 'Grid', 'ΔX (mm)', 'ΔY (mm)', 'ΔZ (mm)', 'Offset (mm)',
    'Volume A (m³)', 'Volume B (m³)', 'Changed params count', 'Changed params', 'Centre X (mm)', 'Centre Y (mm)', 'Centre Z (mm)', 'Issues'];
  const rows1 = [head];
  const rows2 = [['GlobalId', 'ElementId', 'Name', 'Status', 'Parameter', 'Value A (old)', 'Value B (new)']];
  const order = state.items.map((_, i) => i).filter((i) => state.items[i].status !== 'unchanged' && !state.fx.hide[i]);
  for (const i of order) {
    const it = state.items[i];
    const ea = it.ia >= 0 ? A.elements[it.ia] : null;
    const eb = it.ib >= 0 ? B.elements[it.ib] : null;
    const bb = it.bboxMm;
    rows1.push([
      STATUS[it.status].label, it.name, it.guid, it.tag ? Number(it.tag) || it.tag : '', it.ifcType, (eb || ea).props.Type || '', it.storey, locations.gridOfBox(it.bboxMm),
      it.deltaMm ? Math.round(it.deltaMm.x) : '', it.deltaMm ? Math.round(it.deltaMm.y) : '', it.deltaMm ? Math.round(it.deltaMm.z) : '',
      it.deltaMm ? Math.round(it.deltaMm.dist) : '',
      ea ? ea.volume : '', eb ? eb.volume : '', it.changedKeys.length, it.changedKeys.slice(0, 12).join('; '),
      Math.round((bb[0] + bb[3]) / 2), Math.round((bb[1] + bb[4]) / 2), Math.round((bb[2] + bb[5]) / 2),
      commentText(it.guid)
    ]);
    if (ea && eb) {
      for (const k of it.changedKeys) {
        const [va, vb] = paramValues(k, ea, eb);
        rows2.push([it.guid, it.tag, it.name, STATUS[it.status].label, k, va, vb]);
      }
    }
  }
  const c = countByStatus();
  const rows0 = [
    ['IFC model compare report - Model Compare'],
    ['Date', new Date().toLocaleString()],
    ['File A (old)', state.sides.A.file?.name || ''],
    ['File B (new)', state.sides.B.file?.name || ''],
    ['Dung sai (mm)', Number($('tolerance').value)],
    [],
    ['Status', 'Count'],
    ...STATUS_ORDER.map((s) => [STATUS[s].label, c[s]])
  ];
  const blob = buildXlsx([
    { name: 'Tong hop', rows: rows0, widths: [22, 40] },
    { name: 'Thay doi', rows: rows1, widths: [14, 50, 25, 11, 22, 40, 18, 9, 9, 9, 12, 12, 12, 10, 60, 13, 13, 11, 11, 60], freeze: true, filter: true },
    { name: 'Chi tiet thong so', rows: rows2, widths: [25, 11, 50, 14, 45, 35, 35], freeze: true, filter: true },
    { name: 'Issues', rows: issueRows(comments.threads()), widths: [6, 40, 10, 18, 11, 18, 16, 50, 40, 22, 11, 26, 16, 24, 60], freeze: true, filter: true }
  ]);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '');
  a.href = URL.createObjectURL(blob);
  a.download = `Model_Compare_${(state.sides.B.file?.name || 'model').replace(/\.ifc$/i, '')}_${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// =====================================================================================
// section tool, filters, context menu, box select, saved views
// =====================================================================================
const toolCtx = {
  scene, camera, renderer, controls, clip, state, $, toast, fmtNum, esc, MAX_JUMP_ITEMS,
  redraw, updateClipping, sceneBounds, isIgnored,
  onIgnoreChange: () => applyVisuals(),
  onBoxEdited: () => setSlidersFromBox(), sceneOrigin, sceneToMm, bboxMmToScene, itemDrawn, selectItems, bridgeFetch,
  onChange: () => { rebuildRows(); applyVisuals(); renderInspector(); hooks.locations?.(); hooks.undoSchedule?.(); }
};
const section = createSection(toolCtx);
toolCtx.afterEvaluate = (fx) => vis.applyTo(fx);
const filters = createFilters(toolCtx);
// visibility tree (Model tab): model > discipline > category > type, levels; eyes + Only, presets
const vis = createVisTree({
  state, $, esc, fmtNum, toast, cutToStorey,
  storeyOrder: (a, b) => {
    const lv = state.storeyLevels;
    const la = lv?.get(a), lb = lv?.get(b);
    if (la && lb) return la.base - lb.base;
    return String(a).localeCompare(String(b), 'en', { numeric: true });
  },
  onChange: (fit) => {
    filters.evaluate();
    toolCtx.onChange();
    if (fit) fitVisible();
  }
});
/** Fit the camera to the elements that are switched on (the whole model when everything is on). */
function fitVisible() {
  if (!state.visOff) { fitBox(sceneBounds(), 'keep'); return; }
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  for (const i of vis.visibleIndexes()) box.union(bboxMmToScene(state.items[i].bboxMm, tmp));
  if (!box.isEmpty()) fitBox(box.expandByScalar(1), 'keep');
}
const locations = createLocations({
  ...toolCtx, fitBox, setSlidersFromBox, jumpToRevit, padMetres, applyVisuals, busy, STATUS,
  typeOf: (i) => filters.typeOf(i),
  commentText: (guid) => commentText(guid),
  beforeSnapshot: (w, h) => section.flushCaps(w, h)
});
hooks.caps = section.scheduleCaps;
hooks.locations = () => locations.build();
$('btnPdf').addEventListener('click', () => locations.exportPdf());
hooks.clipChanged = () => { section.updateRemoveBtn(); section.scheduleCaps(); hooks.markers?.(); };
hooks.afterRender = () => { section.updateOverlay(); placePickMenu(); };

// ---------------- click popup (Dalux-style): Hide / Isolate / Cut -----------------
const pickMenu = $('pickMenu');
const pickDot = $('pickDot');
let pickInfo = null; // { item, hit }
function hidePickMenu() {
  pickInfo = null;
  pickMenu.style.display = 'none';
  pickDot.style.display = 'none';
  $('pickDrop').style.display = 'none';
}
function placePickMenu() {
  if (!pickInfo) return;
  const v = pickInfo.hit.point.clone().project(camera);
  if (v.z > 1) { pickMenu.style.display = pickDot.style.display = 'none'; return; }
  const w = viewport.clientWidth, h = viewport.clientHeight;
  const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
  pickDot.style.display = 'block';
  pickDot.style.left = `${x}px`;
  pickDot.style.top = `${y}px`;
  pickMenu.style.display = 'flex';
  const mw = pickMenu.offsetWidth, mh = pickMenu.offsetHeight;
  pickMenu.style.left = `${Math.max(4, Math.min(w - mw - 4, x - mw / 2))}px`;
  pickMenu.style.top = `${y - mh - 14 < 4 ? y + 14 : y - mh - 14}px`;
}
function showPickMenu(hit) {
  pickInfo = { item: hit.item, hit };
  $('pickDrop').style.display = 'none';
  placePickMenu();
}
const PICK_ACTIONS = {
  hide: [['this', 'This element'], ['type', 'Same type'], ['class', 'Same category'], ['storey', 'Same storey']],
  isolate: [['this', 'This element'], ['type', 'Same type'], ['class', 'Same category'], ['storey', 'Same storey']],
  cut: [['add', 'Add cut'], ['box', 'Box cut'], ['ignoreClass', 'Ignore category'], ['ignoreFile', 'Ignore file']]
};
function pickTargets(kind) {
  const i = pickInfo.item;
  const it = state.items[i];
  if (kind === 'this') return state.selected.has(i) && state.selected.size > 1 ? [...state.selected] : [i];
  if (kind === 'type') return filters.itemsWhere('type', filters.typeOf(i));
  if (kind === 'class') return filters.itemsWhere('ifcType', it.ifcType);
  return filters.itemsWhere('storey', it.storey);
}
function runPick(group, key) {
  if (!pickInfo) return;
  const info = pickInfo;
  const it = state.items[info.item];
  if (group === 'hide') { filters.hideItems(pickTargets(key)); hidePickMenu(); return; }
  if (group === 'isolate') { filters.isolateItems(pickTargets(key)); hidePickMenu(); return; }
  hidePickMenu();
  if (key === 'add') section.cutAtHit(info.hit);
  else if (key === 'box') {
    if (!state.selected.has(info.item)) selectItems([info.item], info.item, {});
    $('btnBoxSel').click();
    section.updateRemoveBtn();
  } else if (key === 'ignoreClass') section.ignoreClass(it.ifcType);
  else if (key === 'ignoreFile') section.ignoreSide(info.hit.side || (it.status === 'deleted' ? 'A' : 'B'));
}
pickMenu.addEventListener('pointerdown', (e) => e.stopPropagation());
pickMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pg]');
  if (e.target.closest('#pickClose')) { hidePickMenu(); return; }
  if (!b) return;
  const g = b.dataset.pg;
  if (b.classList.contains('drop')) {
    const d = $('pickDrop');
    const open = d.style.display === 'block' && d.dataset.g === g;
    if (open) { d.style.display = 'none'; return; }
    d.dataset.g = g;
    d.innerHTML = PICK_ACTIONS[g].map(([k, l]) => `<button data-pk="${k}">${l}</button>`).join('');
    d.style.display = 'block';
    const r = b.getBoundingClientRect(), pr = pickMenu.getBoundingClientRect();
    d.style.left = `${r.left - pr.left}px`;
    d.style.top = `${pr.height + 4}px`;
    return;
  }
  runPick(g, PICK_ACTIONS[g][0][0]);
});
$('pickDrop').addEventListener('click', (e) => {
  const k = e.target.dataset.pk;
  if (k) runPick($('pickDrop').dataset.g, k);
});

$('secSelect').addEventListener('click', () => section.selectInside());
$('secSend').addEventListener('click', () => section.sendToRevit());
$('btnSection').addEventListener('click', () => {
  const on = $('hudSection').classList.toggle('open');
  $('btnSection').classList.toggle('on', on);
});

// left panel tabs
document.querySelectorAll('#leftTabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#leftTabs button').forEach((x) => x.classList.toggle('on', x === b));
  $('tabChanges').style.display = b.dataset.ltab === 'changes' ? '' : 'none';
  $('filtersPanel').style.display = b.dataset.ltab === 'filters' ? '' : 'none';
  $('locPanel').style.display = b.dataset.ltab === 'locations' ? '' : 'none';
  $('commentsPanel').style.display = b.dataset.ltab === 'comments' ? '' : 'none';
  if (b.dataset.ltab === 'changes') renderVisibleRows();
  if (b.dataset.ltab === 'comments') renderCommentsPanel();
}));

// ---------------- right-click menu -----------------
const menu = $('ctxMenu');
function hideMenu() { menu.style.display = 'none'; }
function showMenu(x, y, item) {
  const has = item != null;
  const sel = has && state.selected.has(item) ? [...state.selected] : has ? [item] : [];
  const typeName = has ? filters.typeOf(item) : '';
  const cls = has ? state.items[item].ifcType : '';
  const entries = [
    has && ['hide', sel.length > 1 ? `Hide ${sel.length} selected` : 'Hide'],
    has && ['isolate', sel.length > 1 ? `Show only ${sel.length} selected` : 'Show only this'],
    has && ['hideType', `Hide type: ${typeName}`],
    has && ['hideClass', `Hide class: ${cls.replace(/^IFC/, '')}`],
    has && ['isoType', `Show only type: ${typeName}`],
    has && ['selType', `Select all of type: ${typeName}`],
    has && ['box', 'Section Box around this'],
    has && ['jump', 'Jump to Revit'],
    ['showAll', 'Show all (reset filters)'],
    state.selected.size && ['selInside', 'Select visible inside cut region']
  ].filter(Boolean);
  menu.innerHTML = (has ? `<div class="mh">${esc(state.items[item].name)}</div>` : '') +
    entries.map(([k, l]) => `<button data-m="${k}">${esc(l)}</button>`).join('');
  menu.style.display = 'block';
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, window.innerWidth - r.width - 6)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - r.height - 6)}px`;
  menu.onclick = (e) => {
    const k = e.target.dataset.m;
    if (!k) return;
    hideMenu();
    const visibleOf = (list) => list.filter((i) => !state.fx.hide[i]);
    if (k === 'hide') filters.hideItems(sel);
    else if (k === 'isolate') filters.isolateItems(sel);
    else if (k === 'hideType') filters.hideItems(filters.itemsWhere('type', typeName));
    else if (k === 'hideClass') filters.hideItems(filters.itemsWhere('ifcType', cls));
    else if (k === 'isoType') filters.isolateItems(filters.itemsWhere('type', typeName));
    else if (k === 'selType') {
      const list = visibleOf(filters.itemsWhere('type', typeName));
      selectItems(list, item, {});
      toast(`${fmtNum(list.length)} elements of type "${typeName}" selected.`, 'info', 3000);
    } else if (k === 'box') { if (!state.selected.has(item)) selectItems([item], item, {}); $('btnBoxSel').click(); }
    else if (k === 'jump') { if (!state.selected.has(item)) selectItems([item], item, {}); jumpToRevit(); }
    else if (k === 'showAll') filters.showAll();
    else if (k === 'selInside') section.selectInside();
  };
}
renderer.domElement.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (rightDownAt && Math.hypot(e.clientX - rightDownAt[0], e.clientY - rightDownAt[1]) > 5) return; // that was a pan
  const hit = pick(e);
  showMenu(e.clientX, e.clientY, hit ? hit.item : null);
});
listInner.addEventListener('contextmenu', (e) => {
  const rowEl = e.target.closest('.li[data-row]');
  if (!rowEl) return;
  e.preventDefault();
  showMenu(e.clientX, e.clientY, state.rows[Number(rowEl.dataset.row)].item);
});
window.addEventListener('pointerdown', (e) => { if (!menu.contains(e.target)) hideMenu(); });

// ---------------- Shift + drag: box select -----------------
const rubber = $('rubber');
let boxSel = null;
viewport.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !e.shiftKey || section.busy()) return;
  controls.enabled = false; // runs before OrbitControls (capture), so no pan starts
  const r = viewport.getBoundingClientRect();
  boxSel = { x0: e.clientX - r.left, y0: e.clientY - r.top, add: e.ctrlKey || e.metaKey };
  downAt = null;
}, true);
window.addEventListener('pointermove', (e) => {
  if (!boxSel) return;
  const r = viewport.getBoundingClientRect();
  boxSel.x1 = e.clientX - r.left;
  boxSel.y1 = e.clientY - r.top;
  Object.assign(rubber.style, {
    display: 'block',
    left: `${Math.min(boxSel.x0, boxSel.x1)}px`, top: `${Math.min(boxSel.y0, boxSel.y1)}px`,
    width: `${Math.abs(boxSel.x1 - boxSel.x0)}px`, height: `${Math.abs(boxSel.y1 - boxSel.y0)}px`
  });
});
window.addEventListener('pointerup', () => {
  if (!boxSel) return;
  const b = boxSel;
  boxSel = null;
  controls.enabled = true;
  rubber.style.display = 'none';
  if (b.x1 == null || Math.abs(b.x1 - b.x0) < 4 || Math.abs(b.y1 - b.y0) < 4) return;
  const w = viewport.clientWidth, h = viewport.clientHeight;
  const x0 = Math.min(b.x0, b.x1) / w * 2 - 1, x1 = Math.max(b.x0, b.x1) / w * 2 - 1;
  const y0 = 1 - Math.max(b.y0, b.y1) / h * 2, y1 = 1 - Math.min(b.y0, b.y1) / h * 2;
  const tmp = new THREE.Box3();
  const c = new THREE.Vector3();
  const out = [];
  for (let i = 0; i < state.items.length; i++) {
    if (!itemDrawn(i)) continue;
    bboxMmToScene(state.items[i].bboxMm, tmp);
    if (clip.planes.length && !section.boxTouchesRegion(tmp)) continue;
    tmp.getCenter(c).project(camera);
    if (c.z > 1 || c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) continue;
    out.push(i);
  }
  const list = b.add ? [...new Set([...state.selected, ...out])] : out;
  selectItems(list, list[0] ?? -1, {});
  toast(`${fmtNum(out.length)} elements in the rectangle.`, 'info', 2500);
});

// ---------------- saved views -----------------
const VIEWS_KEY = 'sgv.views.v1';
function loadViews() { try { return JSON.parse(localStorage.getItem(VIEWS_KEY) || '[]'); } catch (_) { return []; } }
function fillViews() {
  const views = loadViews();
  $('viewSel').innerHTML = '<option value="">Views...</option>' +
    views.map((v, i) => `<option value="${i}">${esc(v.name)}</option>`).join('');
  $('btnViewDel').disabled = !views.length;
}
$('btnViewSave').addEventListener('click', () => {
  const name = prompt('Name of the view:', `View ${loadViews().length + 1}`);
  if (!name) return;
  const views = loadViews().filter((v) => v.name !== name);
  views.push({ name, ...captureView() });
  try { localStorage.setItem(VIEWS_KEY, JSON.stringify(views)); } catch (_) { /* ignore */ }
  fillViews();
  $('viewSel').value = String(views.length - 1);
  toast(`View "${name}" saved in this browser.`, 'success', 3000);
});
function captureView() {
  return {
    camera: sceneToMm(camera.position),
    target: sceneToMm(controls.target),
    planes: section.serialize(),
    box: clip.boxOn && !clip.box.isEmpty() ? { min: sceneToMm(clip.box.min), max: sceneToMm(clip.box.max), rot: clip.boxRot || 0 } : null,
    statuses: [...state.filters],
    opacity: state.opacity,
    filters: filters.serialize()
  };
}
$('viewSel').addEventListener('change', () => {
  const v = loadViews()[Number($('viewSel').value)];
  if (v) applyView(v);
});
function applyView(v) {
  if (!v || !state.items.length) return;
  state.filters = new Set(v.statuses || [...state.filters]);
  state.opacity = v.opacity ?? state.opacity;
  $('opacity').value = String(Math.round(state.opacity * 100));
  updateCounts();
  filters.restore(v.filters);
  section.restore(v.planes);
  if (v.box) {
    const a = section.sceneFromMm(v.box.min), b = section.sceneFromMm(v.box.max);
    clip.box.set(a.clone().min(b), a.clone().max(b));
    clip.boxRot = v.box.rot || 0;
    clip.boxOn = true;
    setSlidersFromBox();
  } else {
    clip.boxOn = false;
  }
  $('boxOn').checked = clip.boxOn;
  updateClipping();
  // end the after-swing of a mouse drag; it would turn the restored view a few degrees further
  const swing = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = swing;
  camera.position.copy(section.sceneFromMm(v.camera));
  controls.target.copy(section.sceneFromMm(v.target));
  controls.update();
  rebuildRows();
  applyVisuals();
  redraw();
}
$('btnViewDel').addEventListener('click', () => {
  const i = Number($('viewSel').value);
  const views = loadViews();
  if (!views[i]) { toast('Choose a view in the list first.', 'warn'); return; }
  if (!confirm(`Delete view "${views[i].name}"?`)) return;
  views.splice(i, 1);
  try { localStorage.setItem(VIEWS_KEY, JSON.stringify(views)); } catch (_) { /* ignore */ }
  fillViews();
});
fillViews();

// =====================================================================================
// team issues / comments (shared folder on OneDrive / SharePoint, see comments.js)
// =====================================================================================
injectCommentCss();
let cmtIndex = new Map();      // guid -> { open, total }
let guidToItem = null;         // guid -> item index, rebuilt when the compare result changes
let guidToItemFor = null;
function itemOfGuid(guid) {
  if (guidToItemFor !== state.items) {
    guidToItem = new Map(state.items.map((it, i) => [it.guid, i]));
    guidToItemFor = state.items;
  }
  return guidToItem.get(guid);
}
function cmtBadge(guid) {
  const x = cmtIndex.get(guid);
  if (!x) return '';
  return `<span class="cm mcc-badge${x.open ? '' : ' done'}" title="${x.total} issue(s), ${x.open} active">💬${x.open || x.total}</span>`;
}
function commentText(guid) { return threadsText(comments.forGuid(guid)); }
function modelName() { return (isView() ? state.sides.B.file?.name : state.sides.B.file?.name || state.sides.A.file?.name) || ''; }
/** Project and model of the open snapshot, so the Project window knows where an issue belongs (nothing for an IFC). */
function projectOfOpen() {
  const m = (state.sides.B.snapRaw || state.sides.A.snapRaw)?.model;
  return m?.projectKey ? { project: m.projectKey, modelKey: String(m.modelKey || '').replace(/^team:/, '') } : {};
}
function targetOf(it) {
  return { kind: 'element', mode: state.mode, guid: it.guid, name: it.name, ifcType: it.ifcType, tag: it.tag || '', storey: it.storey, model: modelName(), ...projectOfOpen() };
}
/** Picture of the 3D view for an issue (JPEG, at most 960 px wide). */
function snapshotForIssue() {
  hidePickMenu();
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const w = Math.min(960, src.width), h = Math.round(src.height * w / src.width);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(src, 0, 0, w, h);
  return cv.toDataURL('image/jpeg', 0.72);
}
function issueContext() {
  if (!state.items.length) { toast('Open a model first.', 'warn'); return null; }
  const sel = state.primary >= 0 ? state.items[state.primary] : null;
  return { target: sel ? targetOf(sel) : { kind: 'view', mode: state.mode, model: modelName(), ...projectOfOpen() }, view: captureView() };
}
function goToComment(c, quiet = false) {
  const t = c.target || {};
  const i = t.guid != null ? itemOfGuid(t.guid) : undefined;
  if (c.view && state.items.length) applyView(c.view);
  if (i !== undefined) {
    state.cmtOpen = c.id;
    selectItems([i], i, { focus: !c.view });
    if (state.rightTab !== 'detail') document.querySelector('#right .tabs [data-tab="detail"]')?.click();
    return true;
  }
  if (t.guid && !quiet) toast(`"${t.name || t.guid}" is not in the model that is open now.`, 'warn', 5000);
  return false;
}
function commentsCardHtml(it) {
  const list = comments.forGuid(it.guid);
  const open = list.find((c) => c.id === state.cmtOpen);
  return `<div class="card" id="cmtCard"><h4 style="display:flex;align-items:center">Issues ${list.length ? `(${list.length})` : ''}
      <button class="btn small primary" id="cmtCardNew" style="margin-left:auto" title="New issue on this element, with a screenshot">+ New issue</button></h4>
    ${list.length ? list.map((c) => c === open ? `<div style="border:1px solid #bae6fd;border-radius:8px;padding:8px;margin:6px 0"><div class="mcc-link" data-close="1" style="float:right">▲</div>${issues.detailHtml(c, { tab: state.cmtTab })}</div>` : itemHtml(c, false)).join('')
      : '<div style="color:var(--muted);font-size:12px">No issues on this element.</div>'}</div>`;
}
function bindCommentsCard(it) {
  const card = $('cmtCard');
  if (!card) return;
  $('cmtCardNew').onclick = () => issues.openNew();
  card.querySelectorAll('.mcc-item').forEach((el) => el.addEventListener('click', () => { state.cmtOpen = el.dataset.id; state.cmtTab = 'shot'; renderInspector(); }));
  card.querySelector('[data-close]')?.addEventListener('click', () => { state.cmtOpen = null; renderInspector(); });
  const c = comments.forGuid(it.guid).find((x) => x.id === state.cmtOpen);
  if (c) issues.bindDetail(card, c, { rerender: (tab) => { state.cmtTab = tab; renderInspector(); }, onDeleted: () => { state.cmtOpen = null; } });
}
function renderCommentsPanel() {
  const all = comments.threads();
  const active = all.filter((c) => c.status === 'active').length;
  $('cmtCount').innerHTML = active ? `<span class="mcc-badge">${active}</span>` : '';
  if ($('commentsPanel').style.display === 'none') return;
  $('cmtBar').innerHTML = barHtml(comments);
  bindBar($('cmtBar'), comments);
  const f = $('cmtFilter').value, who = $('cmtWho').value;
  const list = issues.filtered(all, {
    st: f === 'all' ? ['active', 'resolved', 'closed'] : [f],
    who: who === 'me' ? comments.user() || '\u0000' : '', by: who === 'by' ? comments.user() || '\u0000' : '', due: who === 'late' ? 'late' : '', q: $('cmtSearch').value
  });
  const cur = state.primary >= 0 ? state.items[state.primary]?.guid : null;
  $('cmtList').innerHTML = list.length ? list.map((c) => itemHtml(c, c.id === state.cmtOpen || (cur && c.target?.guid === cur))).join('')
    : `<div class="empty">${all.length ? 'No issues match.' : 'No issues yet. Select an element and click <b>+ New issue</b>. Choose the shared folder to see the team\'s issues.'}</div>`;
  $('cmtList').querySelectorAll('.mcc-item').forEach((el) => el.addEventListener('click', () => {
    const c = comments.threads().find((x) => x.id === el.dataset.id);
    if (!c) return;
    state.cmtTab = 'shot';
    if (!goToComment(c)) issues.openTable(c.id);
  }));
}
// 3D markers: one dot above each element that has comments (orange = open, grey = all resolved)
const markerTex = (() => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  // speech bubble: dark outline, white body (tinted by the vertex colour), three dark dots
  g.fillStyle = '#1e293b';
  g.beginPath(); g.arc(32, 28, 26, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(18, 44); g.lineTo(14, 63); g.lineTo(38, 50); g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(32, 28, 21, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(21, 42); g.lineTo(19, 56); g.lineTo(34, 47); g.fill();
  g.fillStyle = '#1e293b';
  for (const x of [22, 32, 42]) { g.beginPath(); g.arc(x, 28, 3.5, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(cv);
  return t;
})();
const markerPoints = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
  size: 26, sizeAttenuation: false, map: markerTex, vertexColors: true, transparent: true, alphaTest: 0.3, depthTest: false
}));
markerPoints.renderOrder = 999;
markerPoints.frustumCulled = false;
scene.add(markerPoints);
function updateCommentMarkers() {
  const pos = [], col = [];
  const box = new THREE.Box3(), c = new THREE.Vector3();
  if (state.items.length) {
    for (const [guid, x] of cmtIndex) {
      const i = itemOfGuid(guid);
      if (i === undefined || !itemDrawn(i)) continue;
      bboxMmToScene(state.items[i].bboxMm, box);
      box.getCenter(c);
      if (isClipped(c)) continue;
      pos.push(c.x, box.max.y + 0.15, c.z);
      if (x.open) col.push(0.96, 0.62, 0.04); else col.push(0.58, 0.64, 0.72);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  markerPoints.geometry.dispose();
  markerPoints.geometry = g;
  redraw();
}
function onCommentsChange() {
  cmtIndex = comments.guidIndex();
  renderCommentsPanel();
  renderVisibleRows();
  const a = document.activeElement;
  if (state.primary >= 0 && state.rightTab === 'detail' && !(a && a.closest?.('#cmtCard') && a.matches('input,textarea,select'))) renderInspector();
  updateCommentMarkers();
}
const comments = createComments({ toast, onChange: () => onCommentsChange() });
hooks.markers = updateCommentMarkers;
function jumpFromIssue(c) { if (goToComment(c, true)) jumpToRevit(); else jumpToIssue(c); }
const issues = createIssueUi({
  cm: comments, toast,
  newContext: issueContext,
  snapshot: snapshotForIssue,
  onView: (c) => goToComment(c),
  onJump: jumpFromIssue,
  onCreated: (r) => { state.cmtOpen = r.id; state.cmtTab = 'shot'; renderInspector(); }
});
window.__mcComments = comments; // for diagnostics / tests
window.__mcIssues = issues;
window.__mcIssueTest = { capture: captureView, jump: jumpFromIssue }; // for tests
$('cmtFilter').addEventListener('change', renderCommentsPanel);
$('cmtWho').addEventListener('change', renderCommentsPanel);
$('cmtSearch').addEventListener('input', renderCommentsPanel);
$('cmtNew').addEventListener('click', () => issues.openNew());
$('cmtTable').addEventListener('click', () => issues.openTable());

// =====================================================================================
// UI wiring
// =====================================================================================
for (const side of ['A', 'B']) {
  const slot = $(`slot${side}`);
  $(`file${side}`).addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; chooseFile(side, f); });
  slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('drag'); });
  slot.addEventListener('dragleave', () => slot.classList.remove('drag'));
  slot.addEventListener('drop', (e) => {
    e.preventDefault();
    slot.classList.remove('drag');
    chooseFile(side, e.dataTransfer.files[0]);
  });
}

$('btnCompare').addEventListener('click', () => (isView() ? openView() : runCompare()));

// =====================================================================================
// Revit snapshots: Project > Model > Versions (projects.js)
const snapMgr = createSnapshotManager({
  bridgeFetch: (path, body) => fetch(BRIDGE + path, {
    method: body ? 'POST' : 'GET',
    headers: bridgeHeaders(body ? { 'Content-Type': 'application/json' } : undefined),
    body: body ? JSON.stringify(body) : undefined
  }).then((r) => r.json().catch(() => ({ ok: false, message: `HTTP ${r.status}` }))),
  bridge: BRIDGE,
  bridgeHeaders,
  isView,
  setMode: (m) => setMode(m, false, true),
  chooseFile,
  chooseTeam,
  onTeamNew: (n, label) => {
    const b = $('btnSnap');
    b.textContent = n ? `Snapshots (${n} new)` : 'Snapshots';
    b.title = n ? `${n} model${n === 1 ? ' has' : 's have'} a newer snapshot than your Team view of ${label}` : 'Revit snapshots: compare versions of a (cloud) model without exporting IFC';
  },
  runCompare: () => runCompare(),
  toast
});
$('btnSnap').addEventListener('click', () => snapMgr.open());
window.__mcSnap = snapMgr; // for tests
const projectWindow = createProjectWindow({ snaps: snapMgr, comments, openIssue: (id) => issues.openTable(id), buildXlsx });
$('setProject').addEventListener('click', () => { $('settings').close(); projectWindow.open(); });
document.querySelectorAll('#modeSw button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('tolerance').addEventListener('change', () => recompare(false));
$('btnJump').addEventListener('click', () => jumpToRevit());
$('btnColorize').addEventListener('click', colorizeInRevit);
$('btnClearColors').addEventListener('click', clearColorsInRevit);
$('btnExport').addEventListener('click', exportExcel);
$('btnPrev').addEventListener('click', () => step(-1));
$('btnNext').addEventListener('click', () => step(1));
$('btnSelectAll').addEventListener('click', () => {
  const items = state.rows.filter((r) => r.item !== undefined).map((r) => r.item);
  if (!items.length) return;
  selectItems(items, items[0], { focus: true });
  if (items.length > MAX_JUMP_ITEMS) toast(`${fmtNum(items.length)} elements selected. Jump sends only the first ${MAX_JUMP_ITEMS}.`, 'warn');
});
$('search').addEventListener('input', () => rebuildRows());
$('filterStorey').addEventListener('change', () => { rebuildRows(); cutToStorey($('filterStorey').value); });
$('filterClass').addEventListener('change', () => rebuildRows());
$('groupBy').addEventListener('change', () => rebuildRows());
document.querySelectorAll('.stat').forEach((b) => b.addEventListener('click', () => {
  const s = b.dataset.status;
  if (state.filters.has(s)) state.filters.delete(s); else state.filters.add(s);
  updateCounts();
  rebuildRows();
  applyVisuals();
}));

document.querySelectorAll('[data-cam]').forEach((b) => b.addEventListener('click', () => {
  fitBox(clip.boxOn ? clip.box.clone() : sceneBounds(), b.dataset.cam);
}));
$('btnFitAll').addEventListener('click', () => fitBox(sceneBounds(), 'keep'));
$('btnFitSel').addEventListener('click', () => { if (state.selected.size) fitBox(selectionBox().expandByScalar(1.5)); else fitVisible(); });
$('btnMeasure').addEventListener('click', () => setMeasuring(!state.measuring));
$('ghost').addEventListener('change', (e) => { state.ghost = e.target.checked; applyVisuals(); });
let opacityTimer = null;
$('detailLevel').value = state.detailLevel;
$('detailLevel').addEventListener('change', (e) => { setDetailLevel(e.target.value); hooks.undoSchedule?.(); });
$('colorMode').value = state.colorMode;
$('colorMode').addEventListener('change', (e) => { setColorMode(e.target.value); hooks.undoSchedule?.(); });
$('opacity').addEventListener('input', (e) => {
  state.opacity = Number(e.target.value) / 100;
  clearTimeout(opacityTimer);
  opacityTimer = setTimeout(applyVisuals, 30);
});
$('boxOn').addEventListener('change', (e) => {
  clip.boxOn = e.target.checked;
  if (clip.boxOn && clip.box.isEmpty()) boxFromSliders();
  updateClipping();
});
['bx0', 'bx1', 'by0', 'by1', 'bz0', 'bz1'].forEach((id) => $(id).addEventListener('input', () => {
  boxFromSliders();
  if (!clip.boxOn) { clip.boxOn = true; $('boxOn').checked = true; }
  updateClipping();
}));
$('btnBoxSel').addEventListener('click', () => {
  if (!state.selected.size) { toast('Select an element first.', 'warn'); return; }
  clip.box = selectionBox().expandByScalar(padMetres());
  clip.boxRot = 0;
  clip.boxOn = true;
  $('boxOn').checked = true;
  setSlidersFromBox();
  updateClipping();
  fitBox(clip.box.clone());
});
$('btnBoxReset').addEventListener('click', () => {
  for (const id of ['bx0', 'by0', 'bz0']) $(id).value = 0;
  for (const id of ['bx1', 'by1', 'bz1']) $(id).value = 1000;
  clip.boxOn = false;
  $('boxOn').checked = false;
  clip.box.makeEmpty();
  updateClipping();
});

// side panels: positions, sizes, dock modes, focus mode, drawers (layout.js)
const panelLayout = initLayout();
window.addEventListener('themechange', () => { renderer.setClearColor(clearColor(state.mode === 'view'), 1); if (state.colorMode === 'discipline') applyVisuals(); needsRender = true; });
renderer.setClearColor(clearColor(state.mode === 'view'), 1);
$('btnToggleLeft').addEventListener('click', () => panelLayout.toggle(1));

// Clash runs in this same window (shell.js): switching tabs never reloads, and Clash can use the models open here
/** A parsed model with per-element geometry again (the batch holds it), as plain data for the Clash page. */
function exportParsed(parsed) {
  const batch = parsed.batch;
  const P = batch.geometry.attributes.position.array, N = batch.geometry.attributes.normal.array;
  const C = batch.geometry.attributes.color.array, I = batch.geometry.index.array;
  const plain = (el) => {
    const out = {};
    for (const [k, v] of Object.entries(el)) {
      if (v == null || typeof v === 'function' || (typeof v === 'object' && (v.isObject3D || v.isMaterial || v.isBufferGeometry))) continue;
      if (k === 'geometryId' || k === 'instanceId' || k === 'lodGroup' || k === 'off' || k === 'mesh' || k === '_src' || k === '_props') continue;
      out[k] = v;
    }
    out.props = el.props; // snapshot elements build their parameters on request (snapshot.js SnapElement)
    return out;
  };
  const elements = parsed.elements.map((el) => {
    // Clash draws the same (maybe simplified) shape as View, but calculates with the exact one: `exact` is the original
    // mesh, shared by identical elements and compact, so a huge model is not expanded into a second full-detail copy.
    const r = batch.getGeometryRangeAt(el.lodGroup ? el.lodGroup.simpleId : el.geometryId);
    const idx = new Uint32Array(r.indexCount);
    for (let i = 0; i < r.indexCount; i++) idx[i] = I[r.indexStart + i] - r.vertexStart;
    const out = plain(el);
    out.positions = P.slice(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3);
    if (el.off) { const q = out.positions, [dx, dy, dz] = el.off; for (let i = 0; i < q.length; i += 3) { q[i] += dx; q[i + 1] += dy; q[i + 2] += dz; } }
    out.normals = N.slice(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3);
    out.colors = C.slice(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3);
    out.indices = idx;
    if (el.lodGroup) out.exact = { mv: el.lodGroup.mv, mi: el.lodGroup.mi, off: el.off.slice() };
    return out;
  });
  return { schema: parsed.schema, grids: parsed.grids || [], origin: parsed.origin, elements, stats: parsed.stats };
}
initShell({
  setMode: (m) => setMode(m),
  loadedFiles: () => {
    const out = [];
    const seen = new Set();
    for (const side of ['A', 'B']) {
      const s = state.sides[side];
      if (!s.parsed || !s.parsed.batch || !s.file || seen.has(s.parsed)) continue;
      seen.add(s.parsed);
      const nm = s.snapRaw ? `${s.snapRaw.model?.title || s.file.name} · ${fmtTaken(s.snapRaw.takenAt)}` : s.file.name;
      out.push({
        key: (s.file.name || '') + '|' + (s.file.size || 0) + '|' + (s.snapRaw?.takenAt || ''),
        name: nm,
        label: isView() ? 'Open in View' : side === 'A' ? 'Old (A)' : 'New (B)',
        kind: s.snapRaw ? 'snapshot' : 'ifc',
        coordinateBase: s.coordinateBase || null,
        file: s.file,
        get: () => exportParsed(s.parsed)
      });
    }
    return out;
  }
});
$('btnToggleRight').addEventListener('click', () => panelLayout.toggle(2));

// settings dialog
$('btnSettings').addEventListener('click', () => {
  $('setExclude').value = state.settings.exclude;
  $('setPad').value = state.settings.padMm;
  $('setColorOnJump').checked = !!state.settings.colorOnJump;
  showCacheInfo();
  $('settings').showModal();
});
async function showCacheInfo() {
  const l = await cacheInfo();
  const mb = l.reduce((t, x) => t + x.bytes, 0) / 1048576;
  $('cacheInfo').textContent = l.length ? `${l.length} snapshot${l.length > 1 ? 's' : ''}, ${fmtNum(Math.round(mb))} MB, in this browser on this computer only. The oldest are removed automatically.` : 'None yet. Stored in this browser, on this computer only.';
}
$('cacheClear').addEventListener('click', async () => { await clearCache(); showCacheInfo(); });
$('btnNoise').addEventListener('click', openNoise);
$('nzCancel').addEventListener('click', () => $('noiseDlg').close());
$('nzApply').addEventListener('click', applyNoise);
$('setCancel').addEventListener('click', () => $('settings').close());
$('setSave').addEventListener('click', () => {
  state.settings.exclude = $('setExclude').value;
  state.settings.padMm = Math.max(0, Number($('setPad').value) || 0);
  state.settings.colorOnJump = $('setColorOnJump').checked;
  saveSettings();
  $('settings').close();
  recompare(false);
});

// keyboard
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input:not([type=checkbox]):not([type=range]), textarea, select')) return;
  if ($('settings').open || $('noiseDlg').open || document.querySelector('#mccOv.open, dialog.mcc-dlg[open]')) return;
  const k = e.key.toLowerCase();
  if (k === 'arrowdown' || k === 'n') { e.preventDefault(); step(1); }
  else if (k === 'arrowup' || k === 'p') { e.preventDefault(); step(-1); }
  else if (k === 'j') jumpToRevit();
  else if (k === 'f') $('btnFitSel').click();
  else if (k === 'escape') { hideMenu(); hidePickMenu(); if (section.cancelPick()) return; if (state.measuring) setMeasuring(false); else selectItems([], -1); }
});

// =====================================================================================
// Revit -> web ("Show in Web" ribbon button): the add-in keeps the elements picked in Revit,
// this page fetches them twice a second and selects + zooms to the same elements.
// =====================================================================================
const showFromRevit = {
  seq: null,            // last selection number handled; null until the first answer
  pending: null,        // { seq, items, document } waiting for a model to be loaded
  warned: 0,
  fromHash: /(^|[#&])show\b/.test(location.hash)
};

function itemsForRevitSelection(list) {
  // UniqueId + link first: a model linked twice (or copied) has the same GUIDs and UniqueIds in every copy
  const exact = new Map(), byUid = new Map();
  if (list.some((e) => e.uniqueId)) {
    state.items.forEach((it, i) => {
      const el = it.ib >= 0 ? state.sides.B.parsed?.elements[it.ib] : state.sides.A.parsed?.elements[it.ia];
      if (!el?.uid) return;
      if (!byUid.has(el.uid)) byUid.set(el.uid, i);
      const k = `${el.uid}|${el.lk || ''}`;
      if (!el.tf && !exact.has(k)) exact.set(k, i); // tf = element of another Revit file (Team view)
    });
  }
  const find = (e) => {
    const i = e.uniqueId ? exact.get(`${e.uniqueId}|${e.linkUid || ''}`) : undefined;
    return i ?? (e.globalId ? itemOfGuid(e.globalId) : undefined) ?? (e.uniqueId ? byUid.get(e.uniqueId) : undefined);
  };
  const found = [], missing = [];
  for (const e of list) {
    const i = find(e);
    if (i === undefined) missing.push(e); else if (!found.includes(i)) found.push(i);
  }
  return { found, missing };
}

// ---- Show in Web: box the picked elements --------------------------------------------------------------------
// Revit's Section Box is used only when it was made for the picked elements. It often still sits around something else,
// or around a whole floor; then the web makes its own box around the picked elements (10% margin, at least 1 m) and
// offers Revit's box with a button.
let revitBoxSeq = 0;
/** Bounds of the picked elements along the axes of a box turned by rot about centre c. */
function boundsInBoxAxes(found, c, rot) {
  const out = new THREE.Box3();
  if (!rot) { const tmp = new THREE.Box3(); for (const i of found) out.union(bboxMmToScene(state.items[i].bboxMm, tmp)); return out; }
  // turned: the straight bounding box of a slanted wall is far too big, so measure the shape itself
  const m = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z)
    .multiply(new THREE.Matrix4().makeRotationY(-rot)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  for (const i of found) {
    const it = state.items[i], parsed = state.sides[it.ib >= 0 ? 'B' : 'A'].parsed;
    const g = extractGeometry(parsed, parsed.elements[it.ib >= 0 ? it.ib : it.ia]);
    g.applyMatrix4(m);
    g.computeBoundingBox();
    if (g.boundingBox) out.union(g.boundingBox);
    g.dispose();
  }
  return out;
}
/**
 * Was this Section Box made for these elements? In every direction they must lie inside it with little room to spare,
 * or run through it on both sides (a cut through a long wall). A box that is much larger, or that only touches them,
 * belongs to something else.
 */
function boxIsFor(box, rot, found) {
  const b = boundsInBoxAxes(found, box.getCenter(new THREE.Vector3()), rot), tol = 0.05;
  if (b.isEmpty()) return false;
  return ['x', 'y', 'z'].every((a) => {
    const lo = b.min[a] - box.min[a], hi = box.max[a] - b.max[a];
    if (lo <= tol && hi <= tol) return true;
    const room = Math.max(2, 1.5 * padMetres(), 0.5 * (b.max[a] - b.min[a]));
    return lo >= -tol && hi >= -tol && lo <= room && hi <= room;
  });
}
function boxAroundItems(found) {
  const box = new THREE.Box3(), tmp = new THREE.Box3();
  for (const i of found) box.union(bboxMmToScene(state.items[i].bboxMm, tmp));
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  return box.expandByScalar(Math.max(1, 0.1 * Math.max(size.x, size.y, size.z)));
}
function setWebBox(box, rot) {
  clip.box = box;
  clip.boxRot = rot || 0;
  clip.boxOn = true;
  $('boxOn').checked = true;
  state.storeyCut = false;
  setSlidersFromBox();
  updateClipping();
  fitBox(clip.box.clone());
  showWholeModelButton(true);
  hooks.undoSchedule?.();
}
async function applyRevitBox(sel, found, label, warn) {
  const mySeq = ++revitBoxSeq;
  let how = 'selection';
  let box = null, rot = 0, other = null, failed = '';
  // Revit can take seconds to convert its box (first time on a big model, or busy): do not leave the old box meanwhile
  let early = null;
  const wait = sel.box ? setTimeout(() => {
    if (mySeq !== revitBoxSeq) return;
    const b = boxAroundItems(found);
    if (b) { setWebBox(b, 0); early = b.clone(); } else dropRevitBox();
  }, 400) : 0;
  if (sel.box) {
    try {
      const r = await bridgeFetch('/to-ifc', {
        section: sel.box,
        anchors: state.anchors,
        coordinateBase: state.sides.B.coordinateBase || state.sides.A.coordinateBase || null,
        sourceFile: state.sides.B.file?.name || state.sides.A.file?.name || ''
      });
      if (r?.ok && r.trusted && r.section?.centerMm && r.section?.halfMm) {
        const c = section.sceneFromMm(r.section.centerMm), h = r.section.halfMm;
        const half = new THREE.Vector3(h.x / 1000, h.z / 1000, h.y / 1000);
        box = new THREE.Box3(c.clone().sub(half), c.clone().add(half));
        rot = (r.section.axisXDeg || 0) * Math.PI / 180;
        how = 'revit';
      } else {
        failed = "Revit's Section Box could not be matched to this model (coordinates differ).\nShowing a box around the selected elements instead.";
      }
    } catch (_) { /* bridge went away: fall through to the box around the elements */ }
  }
  clearTimeout(wait);
  if (mySeq !== revitBoxSeq) return;
  if (early && !(clip.boxOn && clip.box.equals(early))) return; // the user already changed the box
  if (box && !boxIsFor(box, rot, found)) { other = { box, rot }; box = null; rot = 0; how = 'selection'; }
  if (!box) box = boxAroundItems(found);
  if (!box) { dropRevitBox(); return; }
  if (!early || how === 'revit') setWebBox(box, rot);
  otherRevitBox = other;
  revitBoxBtn.style.display = other ? 'block' : 'none';
  // one message: a second toast would replace the first
  toast(label + (how === 'revit' ? '\nSection Box copied from Revit.' : failed ? `\n${failed}` : '\nBox around the selected elements.')
    + (found.some((i) => state.fx.hide[i]) ? '\nHidden by a filter or the visibility tree, so it is not drawn.' : '')
    + (clip.user.some((u) => u.enabled && hiddenByPlane(u.plane, box, rot)) ? '\nA section cut hides it: switch the cut off to see it.' : ''),
  warn || failed ? 'warn' : 'success', failed ? 7000 : 5000);
}
/** Does this cut plane remove the whole box? */
function hiddenByPlane(plane, box, rot) {
  const c = box.getCenter(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    if (plane.distanceToPoint(v.set(x, y, z).sub(c).applyAxisAngle(up, rot).add(c)) > 0) return false;
  }
  return true;
}
let otherRevitBox = null;
const revitBoxBtn = document.createElement('button');
revitBoxBtn.className = 'btn small';
revitBoxBtn.textContent = "Use Revit's Section Box";
revitBoxBtn.title = 'Show the Section Box of the open Revit view instead of the box around the selected elements';
revitBoxBtn.style.display = 'none';
revitBoxBtn.addEventListener('click', () => {
  if (otherRevitBox) setWebBox(otherRevitBox.box, otherRevitBox.rot);
  revitBoxBtn.style.display = 'none';
});
/** The box of an earlier Show in Web says nothing about the element picked now. */
function dropRevitBox() {
  if (wholeBtn.style.display === 'none') return;
  clip.boxOn = false;
  $('boxOn').checked = false;
  updateClipping();
  showWholeModelButton(false);
  hooks.undoSchedule?.();
}
const wholeBtn = document.createElement('button');
wholeBtn.className = 'btn small primary';
wholeBtn.textContent = 'Show whole model';
wholeBtn.title = 'Remove the Section Box that came from Revit (the selection stays highlighted)';
wholeBtn.style.display = 'none';
const boxBtns = document.createElement('div');
boxBtns.style.cssText = 'position:absolute;bottom:40px;left:50%;transform:translateX(-50%);z-index:20;display:flex;gap:8px;white-space:nowrap';
boxBtns.append(wholeBtn, revitBoxBtn);
$('viewport').appendChild(boxBtns);
function showWholeModelButton(on) { wholeBtn.style.display = on ? 'block' : 'none'; if (!on) revitBoxBtn.style.display = 'none'; }
wholeBtn.addEventListener('click', () => {
  clip.boxOn = false;
  $('boxOn').checked = false;
  updateClipping();
  showWholeModelButton(false);
  if (state.selected.size) fitBox(selectionBox().expandByScalar(2));
});
setInterval(() => { if (wholeBtn.style.display !== 'none' && !(clip.boxOn && !clip.box.isEmpty())) showWholeModelButton(false); }, 700);

function applyRevitSelection(sel) {
  if (!state.items.length) return false;
  const { found, missing } = itemsForRevitSelection(sel.items);
  if (found.length) {
    selectItems(found, found[0], { focus: true, scrollList: true });
    if (state.rightTab !== 'detail') document.querySelector('#right .tabs [data-tab="detail"]')?.click();
    const label = found.length === 1 ? `"${state.items[found[0]].name || state.items[found[0]].guid}"` : `${found.length} elements`;
    applyRevitBox(sel, found, `From Revit: ${label}` + (missing.length ? `\n${missing.length} more not found in this model (new since the file was made?).` : ''), missing.length > 0);
    try { window.focus(); } catch (_) { /* browsers may refuse */ }
  } else {
    const first = sel.items[0];
    revitBoxSeq++; // a box still being converted belongs to the selection before
    dropRevitBox();
    selectItems([], -1);
    toast(`From Revit: ${first?.name || 'the selected element'} was not found in the loaded model${sel.items.length > 1 ? ` (${sel.items.length} elements)` : ''}.\nIt may be newer than the IFC/snapshot, or in another model.`, 'warn', 8000);
  }
  return true;
}

async function pollRevitSelection() {
  if (!state.bridge.online || state.bridge.needCode) return;
  try {
    // first call without #show only learns the current number, so an old selection is not replayed
    const since = showFromRevit.seq === null ? (showFromRevit.fromHash ? 0 : 1e15) : showFromRevit.seq;
    const r = await bridgeFetch('/selection?since=' + since);
    if (!r || r.ok === false || typeof r.seq !== 'number') return;
    if (showFromRevit.seq === null) {
      showFromRevit.seq = showFromRevit.fromHash && r.items?.length ? r.seq - 1 : r.seq;
      if (!(showFromRevit.fromHash && r.items?.length)) return;
    }
    if (r.seq > showFromRevit.seq && r.items?.length) showFromRevit.pending = { seq: r.seq, items: r.items, document: r.document, box: r.box || null };
    else if (r.seq > showFromRevit.seq) showFromRevit.seq = r.seq;
  } catch (_) { return; }
  const p = showFromRevit.pending;
  if (!p) return;
  if (!state.items.length) {
    if (!showFromRevit.warned) { showFromRevit.warned = 1; toast('Revit sent a selection. Load a model (IFC or snapshot) and it will be shown here.', 'info', 7000); }
    return;
  }
  showFromRevit.pending = null;
  showFromRevit.seq = p.seq;
  showFromRevit.warned = 0;
  applyRevitSelection(p);
}
setInterval(pollRevitSelection, 500);


// =====================================================================================
// undo / redo (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z): cuts, section box, hide / isolate / ghost / colour, visibility tree,
// filters, status filter, opacity and selection. Lives per open model (cleared when the results are rebuilt).
// =====================================================================================
const UNDO_LIMIT = 10; // steps kept per open model (change here if it should be more)
const roundNum = (v) => (Math.abs(v) > 2 ? Math.round(v * 1000) / 1000 : Math.round(v * 1e6) / 1e6);
const roundDeep = (o) => (Array.isArray(o) ? o.map(roundDeep) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, roundDeep(v)])) : typeof o === 'number' ? roundNum(o) : o);
function boxState() {
  return clip.boxOn && !clip.box.isEmpty() ? roundDeep({ min: sceneToMm(clip.box.min), max: sceneToMm(clip.box.max), rot: clip.boxRot || 0 }) : null;
}
function captureUndo() {
  if (!state.items.length) return { empty: true };
  return {
    planes: roundDeep(section.serialize()),
    box: boxState(),
    statuses: [...state.filters].sort(),
    opacity: state.opacity,
    ghost: state.ghost,
    colorMode: state.colorMode,
    detailLevel: state.detailLevel,
    fx: filters.undoState(),
    vis: vis.undoState(),
    sel: [...state.selected].sort((a, b) => a - b),
    primary: state.primary
  };
}
function applyUndo(s) {
  if (s.empty || !state.items.length) return;
  state.filters = new Set(s.statuses);
  state.opacity = s.opacity;
  $('opacity').value = String(Math.round(state.opacity * 100));
  state.ghost = s.ghost;
  $('ghost').checked = !!s.ghost;
  if (s.colorMode && s.colorMode !== state.colorMode) setColorMode(s.colorMode, true);
  if (s.detailLevel && s.detailLevel !== state.detailLevel) setDetailLevel(s.detailLevel);
  updateCounts();
  vis.undoApply(s.vis);
  filters.undoApply(s.fx);
  if (JSON.stringify(roundDeep(section.serialize())) !== JSON.stringify(s.planes)) section.restore(s.planes);
  if (JSON.stringify(boxState()) !== JSON.stringify(s.box)) {
    if (s.box) {
      const a = section.sceneFromMm(s.box.min), b = section.sceneFromMm(s.box.max);
      clip.box.set(a.clone().min(b), a.clone().max(b));
      clip.boxRot = s.box.rot || 0;
      clip.boxOn = true;
      setSlidersFromBox();
    } else {
      clip.boxOn = false;
    }
    $('boxOn').checked = clip.boxOn;
    updateClipping();
  }
  const n = state.items.length;
  state.selected = new Set((s.sel || []).filter((i) => i < n && !state.fx.hide[i]));
  state.primary = state.selected.has(s.primary) ? s.primary : (state.selected.size ? [...state.selected][0] : -1);
  rebuildRows();
  applyVisuals();
  renderInspector();
  updateNavPos();
  redraw();
}
const undoHist = createHistory({
  capture: captureUndo,
  apply: applyUndo,
  limit: UNDO_LIMIT,
  onUpdate: (i) => {
    const u = $('btnUndo'), r = $('btnRedo');
    if (!u || !r) return;
    u.disabled = !i.canUndo; r.disabled = !i.canRedo;
    u.title = `Undo (Ctrl+Z)${i.canUndo ? ` - ${i.pos} step${i.pos === 1 ? '' : 's'} back` : ''}`;
    r.title = `Redo (Ctrl+Y)${i.canRedo ? ` - ${i.steps - i.pos} step${i.steps - i.pos === 1 ? '' : 's'} forward` : ''}`;
  }
});
hooks.undoReset = () => undoHist.reset();
hooks.undoSchedule = () => undoHist.schedule();
const doUndo = (redo) => {
  const ok = redo ? undoHist.redo() : undoHist.undo();
  if (!ok) toast(redo ? 'Nothing to redo.' : 'Nothing to undo.', 'info', 1500);
};
$('btnUndo').addEventListener('click', () => doUndo(false));
$('btnRedo').addEventListener('click', () => doUndo(true));
// after any user interaction: record a step when the state changed (one drag = one step)
['pointerup', 'keyup', 'change', 'click'].forEach((t) => window.addEventListener(t, (e) => {
  if (e.target && e.target.closest?.('#btnUndo, #btnRedo')) return;
  undoHist.schedule(80);
}, true));
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  const isUndo = k === 'z' && !e.shiftKey, isRedo = k === 'y' || (k === 'z' && e.shiftKey);
  if (!isUndo && !isRedo) return;
  // keep the browser's own text undo inside text boxes and dialogs
  if (e.target.matches?.('input:not([type=checkbox]):not([type=range]):not([type=radio]), textarea, select, [contenteditable=true]')) return;
  if (isClashOpen() || $('settings').open || document.querySelector('#mccOv.open, dialog[open]')) return;
  e.preventDefault();
  doUndo(isRedo);
});
window.__mcUndo = undoHist; // for tests / diagnostics

// =====================================================================================
// start
// =====================================================================================
$('opacity').value = String(Math.round(state.opacity * 100));
window.__mcState = state; // for diagnostics in the browser console
window.__mcClip = clip;
window.__mcView = { camera, controls, renderer, sceneBounds, bboxMmToScene }; // for tests
setMode(state.mode, true);
rebuildRows();
renderInspector();
if (location.protocol === 'file:') {
  const n = $('notice');
  n.style.display = 'block';
  n.innerHTML = 'This page was opened from disk and cannot read IFC. Open <b>http://localhost:48591/app</b> (with Revit running) or run <b>Start-WebApp.bat</b>.';
}
pollBridge();
setInterval(pollBridge, 5000);

initMenus();
// the Filter button shows that something is hidden, and the Revit button says why it is not connected
{
  const tree = $('visTree');
  const mark = () => {
    const info = tree.querySelector('.vtInfo')?.textContent || '';
    const on = !tree.hidden && / shown$/.test(info) && info !== 'All shown';
    $('mmFilter').classList.toggle('filtered', on);
    $('mmFilter').textContent = on ? 'Filter • ▾' : 'Filter ▾';
  };
  new MutationObserver(mark).observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  const say = () => { $('mmRevit').title = $('bridgeText').textContent; };
  new MutationObserver(say).observe($('bridgeText'), { childList: true, characterData: true, subtree: true });
}
