// Model Compare - Model Compare (web app)
// Compares two IFC versions exported from Revit and jumps a Section Box to the changes in Revit.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { compareModels, pickAnchors, suggestNoise, hasOldShape, paramOf, STATUS_ORDER } from './compare.js';
import { reviewKey, reviewKeyOld, createReviewed } from './reviewed.js';
import { BRIDGE, bridgeHeaders, askBridgeCode } from './bridge.js';
import { buildXlsx, fileStamp, baseName } from './xlsx.js';
import { createSection } from './section.js';
import { createFilters } from './filters.js';
import { storeyLevels } from './storey-levels.js';
import { createVisTree, LIST_ONLY } from './vistree.js';
import { splitModels, partOf, cleanName } from './clash-models.js';
import { markStructure } from './structure-walls.js';
import { buildingAngles, turnedRect } from './building-angle.js';
import { parkModel, unparkModel, isParked, restoreRaw, sweepParked, batchBytes } from './model-park.js';
import { cleanParked } from './park-store.js';
import { classify, classColor, classAlpha, CLASSES, CLASS_ORDER } from './discipline-colors.js';
import { createMeasure, featureEdges, cutEdges, snapPoint, cutOpen } from './measure.js';
import { createLocations } from './locations.js';
import { finder } from './text-find.js';
import { ruleLines, ruleRegex, ruleLabel, exactRule, paramsByKind, createIgnoreUi } from './ignore-params.js';
import { chipClick } from './chips.js';
import { openHelp } from './help.js';
import { initLayout } from './layout.js';
import { initShell, isClashOpen, showMain } from './shell.js';
import { createHistory } from './history.js';
import { DETAIL_LEVELS } from './detail-level.js';
import { addLevel } from './level-batch.js';
import { initMenus, closeMenus } from './menus.js';
import { createSnapshotManager } from './projects.js';
import { createProjectWindow } from './project-page.js';
import { loadRaw, saveRaw, loadFit, saveFit, cacheInfo, clearCache } from './snapcache.js';
import { LOD_VERSION } from './lod.js';
import { SNAPSHOT_RE, eachParamName, readSnapshotFile, snapshotToParsed, fmtTaken, alignLinks, geometryReady, mergeSnapshots, borrowShapes, dropRepeatedModels, mergeForCompare } from './snapshot.js';
import { countByModel, pairFiles, labelOf } from './compare-scope.js';
import { keepOf, teamParts } from './team-models.js';
import { groupBuffers } from './lod.js';
import { drawLight, eachMaterial, motion } from './draw-light.js';
import { pageOut, pageIn, fetchMeshes, forgetPaged, isPagedOut, pagerStats } from './raw-pager.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createComments, createIssueUi, injectCommentCss, barHtml, bindBar, itemHtml, threadsText, issueRows, readView } from './comments.js';

// =====================================================================================
// state
// =====================================================================================
const STATUS = {
  added: { label: 'Added', color: 0x10b981, css: 'var(--added)' },
  deleted: { label: 'Deleted', color: 0xef4444, css: 'var(--deleted)' },
  mod_geom: { label: 'Geometry changed', color: 0xf59e0b, css: 'var(--mod_geom)' },
  replaced: { label: 'Replaced', color: 0xdb2777, css: 'var(--replaced)' },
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
  filters: new Set(['added', 'deleted', 'mod_geom', 'replaced', 'mod_param']),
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
  models: [],            // changes per model (compare of several models), see countByModel
  modelPick: '',         // the model whose changes are shown, '' = all
  focusOn: false,        // a change was clicked: it is solid in its status colour, everything else is faint grey (Compare only)
  modelOff: null,        // per item: 1 = belongs to another model than modelPick
  stashA: null,          // the compared versions, kept aside while in View: another model can be opened there
  stashB: null,
  stashV: null,          // { side, over }: the model opened in View, kept aside while in Compare; over = the compared file it stood in for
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
  placeToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = 'none'; }, ms);
}
/** A message must not lie on a button that it can speak of ("Remove cut", Compare in Snapshots). Then it goes above it. */
function placeToast() {
  const t = $('toast');
  t.style.bottom = '';
  if (t.style.display !== 'block') return;
  for (const b of [$('btnRemoveCut'), $('btnRemoveMeasure'), document.querySelector('#snapMgr.open .smFt')]) { // and not on Compare in the Snapshots window
    if (!b || b.style.display === 'none') continue;
    const m = t.getBoundingClientRect(), r = b.getBoundingClientRect();
    if (r.width && m.left < r.right + 6 && m.right > r.left - 6 && m.top < r.bottom + 6 && m.bottom > r.top - 6) t.style.bottom = `${Math.round(innerHeight - r.top + 8)}px`;
  }
}
$('toast').addEventListener('click', () => { $('toast').style.display = 'none'; });

let busyOn = false;
function busy(on, title) {
  busyOn = !!on;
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
  needsRender = true; // a new size empties the canvas
  placeToast();
}
let needsRender = true;
new ResizeObserver(onResize).observe(viewport);
onResize();

controls.addEventListener('change', () => { needsRender = true; });
let userMovedCamera = false;
controls.addEventListener('start', () => { userMovedCamera = true; });
// While the user turns, pans or zooms, elements of a few pixels are skipped (draw-light.js). The moment the mouse is let
// go everything is drawn again, also while the camera still glides to a stop.
controls.addEventListener('start', () => { motion.moving = true; });
controls.addEventListener('end', () => { motion.moving = false; motion.skipped = 0; needsRender = true; });
/** Fit the camera again once the layout and the geometry have settled, unless the user already moved it. */
function refitSoon() {
  userMovedCamera = false;
  for (const ms of [120, 600]) {
    setTimeout(() => { if (!userMovedCamera && state.items.length) fitBox(sceneBounds(), 'iso'); }, ms);
  }
}
const goodCamera = { at: new THREE.Vector3(1, 1, 1), to: new THREE.Vector3() };
/** A camera without a real position shows nothing and keeps the page busy for good: go back to the last good one. */
function keepCamera() {
  const p = camera.position, t = controls.target;
  if (Number.isFinite(p.x + p.y + p.z + t.x + t.y + t.z)) { goodCamera.at.copy(p); goodCamera.to.copy(t); return; }
  p.copy(goodCamera.at); t.copy(goodCamera.to);
  camera.quaternion.identity(); camera.lookAt(t);
  controls.update(); needsRender = true;
}
function loop() {
  requestAnimationFrame(loop);
  const moved = controls.update();
  keepCamera();
  if (needsRender || moved) {
    needsRender = false; // first: an error while drawing must not come back every frame
    renderer.render(scene, camera);
    hooks.afterRender?.();
  }
}
loop();
function redraw() { needsRender = true; }

const drawView = { height: () => renderer.domElement.height || 1, fovTan: () => Math.tan((camera.fov * Math.PI) / 360) };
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
  drawLight(batch, makeBatchMaterial(), drawView);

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
  const batch = parsed.batch;
  const done = await needRaw([rawOfParsed(parsed)]); // Coarse looks at the original shape of dense fences
  let ids;
  try { ids = await addLevel(batch, parsed.elements, level, () => stillWanted() && parsed.batch === batch); } finally { done(); }
  if (!ids) return false;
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
  if (state.measuring) paintMeasure();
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
  const picked = new Map([...want.keys()].map((p) => [p, 0])); // how many of the first entries are selected elements
  const add = (i) => {
    const it = state.items[i];
    if (!it) return;
    const pa = state.sides.A.parsed, pb = state.sides.B.parsed;
    if (it.ia >= 0 && want.has(pa)) want.get(pa).add(it.ia);
    if (it.ib >= 0 && want.has(pb)) want.get(pb).add(it.ib);
  };
  for (const i of state.selected) add(i); // first: they get room before anything else
  for (const [p, s] of want) picked.set(p, s.size);
  let vis = 0;
  const near = (i) => itemDrawn(i) && !cutAway(state.items[i]);
  for (let i = 0; i < state.items.length && vis <= DETAIL_VISIBLE_MAX; i++) if (near(i)) vis++;
  if (vis <= DETAIL_VISIBLE_MAX) for (let i = 0; i < state.items.length; i++) if (near(i)) add(i);
  let changed = false; // the drawn shapes changed, so their edge lines have to follow
  const toFetch = new Map(); // parsed -> shape groups whose original mesh is on the disk
  for (const [parsed, wantK] of want) {
    const batch = parsed.batch;
    const simple = (e) => {
      batch.setGeometryIdAt(parsed.elements[e].instanceId, parsed.elements[e].lodGroup.simpleId);
      parsed.detailOn.delete(e);
      changed = true;
    };
    for (const e of [...parsed.detailOn]) if (!wantK.has(e)) simple(e);
    let left = picked.get(parsed), room = null, inSight = false; // room = free indices: first for what is selected, then for what is only in sight
    const mine = new Set([...wantK].slice(0, left).map((e) => parsed.elements[e]?.lodGroup));
    const shownOf = (ok) => new Set([...parsed.detailOn].map((e) => parsed.elements[e].lodGroup).filter(ok));
    for (const e of wantK) {
      const isPicked = left-- > 0;
      if (parsed.detailOn.has(e)) continue;
      const el = parsed.elements[e];
      const g = el?.lodGroup;
      if (!g || !g.simplified) continue;
      let id = parsed.detail.get(g);
      if (id == null) {
        if (toFetch.get(parsed)?.has(g)) continue;
        if (isPicked) room ??= detailRoom(parsed, shownOf((x) => mine.has(x)));
        else if (!inSight) { inSight = true; room = detailRoom(parsed, shownOf(() => true), toFetch.get(parsed)); }
        if (g.fullTris * 3 > room) { if (isPicked) continue; break; } // no room: it stays simplified
        room -= g.fullTris * 3;
        if (!g.mv && !g.full) { if (!g.noFull && !detailNoFetch) (toFetch.get(parsed) || toFetch.set(parsed, new Set()).get(parsed)).add(g); continue; } // on the disk: fetched below
        id = addDetailGeometry(parsed, g);
        if (id == null && isPicked) { // shapes that are only in sight make room for what the user selected
          const others = [...parsed.detailOn].filter((x) => !mine.has(parsed.elements[x].lodGroup));
          while (others.length && detailRoom(parsed, shownOf(() => true)) < g.fullTris * 3) simple(others.pop());
          id = addDetailGeometry(parsed, g);
          if (id == null && others.length) { others.forEach(simple); id = addDetailGeometry(parsed, g); }
        }
        g.full = null;
        if (id == null) { if (isPicked) { room = 0; continue; } break; }
      }
      batch.setGeometryIdAt(el.instanceId, id);
      parsed.detailOn.add(e);
      changed = true;
    }
  }
  if (changed) edgesFollow();
  for (const [parsed, groups] of toFetch) fetchDetail(parsed, [...groups]);
}
/** Reads the original meshes of a few shapes from the disk, then draws them in full detail. */
const fetchingDetail = new WeakSet();
const askedAgain = new WeakSet(); // something else was selected while shapes were being read
let detailNoFetch = false; // while the fetched shapes are put in: what found no room is not read again and again
async function fetchDetail(parsed, groups) {
  if (fetchingDetail.has(parsed)) { askedAgain.add(parsed); return; } // the run that is under way looks again at its end
  fetchingDetail.add(parsed);
  try {
    const got = await fetchMeshes(rawOfParsed(parsed), groups);
    for (const g of groups) { const m = got.get(g); if (m && !g.mv) g.full = m; else if (!g.mv) g.noFull = true; }
  } catch (err) {
    console.warn(err);
    for (const g of groups) g.noFull = true; // stays as it is drawn now
    toast('Full detail could not be read back from the disk: ' + String(err?.message || err), 'warn', 8000);
  }
  fetchingDetail.delete(parsed);
  if (!parsed.batch) { askedAgain.delete(parsed); for (const g of groups) g.full = null; return; }
  detailNoFetch = true;
  try { updateDetail(); } finally { detailNoFetch = false; }
  for (const g of groups) g.full = null; // not wanted any more meanwhile, or no room for it
  if (askedAgain.delete(parsed)) updateDetail();
  hooks.caps?.();
  redraw();
}
/** True when the section box or a cut hides the whole element. */
const cutBox = new THREE.Box3(), cutPt = new THREE.Vector3();
function cutAway(it) {
  if (!clip.planes.length || !it?.bboxMm || clip.ignoreClasses.has(it.ifcType) || clip.ignoreSides.size) return false;
  const b = bboxMmToScene(it.bboxMm, cutBox);
  return clip.planes.some((pl) => pl.distanceToPoint(cutPt.set(pl.normal.x > 0 ? b.max.x : b.min.x, pl.normal.y > 0 ? b.max.y : b.min.y, pl.normal.z > 0 ? b.max.z : b.min.z)) < 0);
}
let edgesTimer = 0;
function edgesFollow() {
  clearTimeout(edgesTimer);
  edgesTimer = setTimeout(() => { for (const p of openModels()) if (p.edges || edgesFor === p) buildEdges(p); }, 500);
}
// A section box or cut leaves few elements in sight: draw those in full once it stops moving.
let detailTimer = 0;
function detailAfterCut() {
  clearTimeout(detailTimer);
  detailTimer = setTimeout(() => { if (openModels().some((p) => p.lodCount)) { updateDetail(); hooks.caps?.(); redraw(); } }, 250);
}
/** Indices that are free for more full-detail shapes when only those of `keep` stay, and `coming` ones are in. */
function detailRoom(parsed, keep, coming) {
  const batch = parsed.batch;
  let free = batch.geometry.index.count;
  for (const i of batch._geometryInfo) if (i.active) free -= i.reservedIndexCount;
  for (const [g, id] of parsed.detail) if (!keep.has(g)) free += batch._geometryInfo[id].reservedIndexCount;
  for (const g of coming || []) free -= g.fullTris * 3;
  return free;
}
function addDetailGeometry(parsed, g) {
  const batch = parsed.batch;
  const m = groupBuffers(g.mv ? g : { mv: g.full.mv, mi: g.full.mi, rgb: g.rgb }, true);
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
    eachMaterial(parsed.batch, (m) => m.dispose());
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
  it._dc = classify(it.ifcType, it.name, el?.props, !!el?.st);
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

/** Its model is unloaded (Models > Unload): it stays in the list, but there is no shape to draw. */
function itemParked(it) {
  const p = state.sides[it.status === 'deleted' ? 'A' : 'B'].parsed;
  return !!p?.elements[it.status === 'deleted' ? it.ia : it.ib]?.parked;
}

function applyVisuals() {
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  if (!A || !B || !A.batch || !B.batch) return;
  if (state.focusOn && !state.selected.size) { state.focusOn = false; paintFocusKey(); } // the clicked element was hidden
  for (const el of A.elements) A.batch.setVisibleAt(el.instanceId, false);
  for (const el of B.elements) B.batch.setVisibleAt(el.instanceId, false);

  const op = state.opacity;
  const fx = state.fx;
  for (let i = 0; i < state.items.length; i++) {
    const it = state.items[i];
    if (fx.hide[i] || itemParked(it)) continue;
    const sel = state.selected.has(i);
    const show = state.filters.has(it.status) || sel;
    if (state.focusOn) {
      const side = it.status === 'deleted' ? A : B;
      if (!sel && side === A) continue;
      const id = side.elements[side === A ? it.ia : it.ib].instanceId;
      side.batch.setVisibleAt(id, true);
      if (sel) setCol(side.batch, id, it, flatColor(STATUS[it.status].color, isBoxOnly(side.elements[side === A ? it.ia : it.ib]) ? 0.02 : 1)); // the old shape is drawn in updateSelectionOverlay
      else setCol(side.batch, id, it, flatColor(isDarkTheme() ? 0x94a3b8 : 0x64748b, fx.ghost[i] || state.visOff?.[i] ? 0.03 : clip.boxOn ? 0.12 : 0.05));
      continue;
    }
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
    if (hasOldShape(it) && state.ghost && show && !A.elements[it.ia].parked) {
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
  edgesFor = parsed; // the lines drawn now stay until the new ones are ready
  const batch = parsed.batch;
  let srcPos, srcIdx;
  const pos = [];
  const ids = [];
  let total = 0;
  const g = new THREE.BufferGeometry();
  const edgeCache = new Map();
  for (let n = 0; n < parsed.elements.length; n++) {
    if (n % 200 === 0) {
      await new Promise((r) => setTimeout(r, 0));
      if (job !== edgeJob || parsed.batch !== batch) return; // Unload / Reload made another batch: its edges are built after it
      srcPos = batch.geometry.attributes.position.array; // the buffers may have grown meanwhile
      srcIdx = batch.geometry.index.array;
    }
    const el = parsed.elements[n];
    if (el.parked) continue;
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
  if (job !== edgeJob || parsed.batch !== batch) return;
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
  disposeEdges(parsed);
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
  if (itemParked(it)) return false;
  if (state.focusOn) return !state.fx.hide[i] && (state.selected.has(i) || (it.status !== 'deleted' && !state.fx.ghost[i]));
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
  const picked = [...state.selected].filter((i) => !state.fx.hide[i] || inList(i)).slice(0, 40);
  const list = [...picked, ...picked.flatMap((i) => partsOf(i).filter((k) => !state.fx.hide[k] && !state.selected.has(k))).slice(0, 300)];
  for (const [k, i] of list.entries()) {
    const it = state.items[i];
    const side = it.status === 'deleted' ? 'A' : 'B';
    const parsed = state.sides[side].parsed;
    const el = parsed.elements[side === 'A' ? it.ia : it.ib];
    if (el.parked || !hasShape(parsed, el)) { overlayGroup.add(boxOutline(it)); continue; }
    const room = !!state.fx.hide[i]; // in the list, but not drawn
    const g = extractGeometry(parsed, el);
    const edges = new THREE.EdgesGeometry(g, 25);
    if (state.focusOn && k < picked.length) addSolid(g, STATUS[it.status].color, isBoxOnly(el) || room); else g.dispose();
    const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: state.focusOn && isDarkTheme() ? 0xfde68a : 0x0c4a6e, clippingPlanes: clip.planes }));
    line.renderOrder = 10;
    overlayGroup.add(line);
    if (state.focusOn && state.ghost && hasOldShape(it) && !state.sides.A.parsed.elements[it.ia].parked) addOldShape(it);
  }
}
/** False for an element that Revit gives no shape of its own (curtain wall, railing): it is only a point in the batch. */
function hasShape(parsed, el) { return el.hasMesh !== false || !parsed.snapshot?.includesMesh || el._src?.nm === true; }
/** The shape of a curtain wall, railing or stair is in its parts, which are elements of their own. */
const PARTS_OF = [
  [/^(WALLS|CURTAIN SYSTEMS|ROOFS|IFCCURTAINWALL)$/, /^(CURTAIN PANELS|CURTAIN WALL MULLIONS|IFCPLATE|IFCMEMBER)$/],
  [/^(RAILINGS|IFCRAILING)$/, /^(TOP RAILS|HANDRAILS|BALUSTERS|SUPPORTS|TERMINATIONS)$/],
  [/^(STAIRS|MULTISTORY STAIRS|IFCSTAIR)$/, /^(RUNS|LANDINGS|SUPPORTS|IFCSTAIRFLIGHT|IFCSLAB|IFCMEMBER)$/]
];
/** Indexes of the parts of an element without a shape: parts of that kind, from the same model, inside its box. */
function partsOf(i) {
  const it = state.items[i], at = (x) => state.sides[x.status === 'deleted' ? 'A' : 'B'].parsed.elements[x.status === 'deleted' ? x.ia : x.ib];
  const el = at(it), kind = PARTS_OF.find(([k]) => k.test(it.ifcType));
  if (!kind || hasShape(state.sides[it.status === 'deleted' ? 'A' : 'B'].parsed, el)) return [];
  const b = it.bboxMm, tol = 100, src = partOf(el), out = [];
  state.items.forEach((x, k) => {
    const c = x.bboxMm;
    if (kind[1].test(x.ifcType) && [0, 1, 2].every((a) => c[a] >= b[a] - tol && c[a + 3] <= b[a + 3] + tol) && partOf(at(x)) === src) out.push(k);
  });
  return out;
}
/** "Show only this": with the parts of elements that have no shape of their own, or a word when nothing can be shown. */
function showOnly(list) {
  const parts = list.flatMap(partsOf), all = [...new Set([...list, ...parts])];
  const cutsOff = parkCuts();
  filters.isolateItems(all);
  const drawn = all.some((i) => { const it = state.items[i], side = it.status === 'deleted' ? 'A' : 'B', p = state.sides[side].parsed; return hasShape(p, p.elements[side === 'A' ? it.ia : it.ib]); });
  if (!drawn) toast('Revit gives this element no 3D shape of its own, so there is nothing to show in 3D. Its outline marks the place.', 'warn', 7000);
  else if (parts.length) toast(`This element has no 3D shape of its own. Its ${fmtNum(parts.length)} parts are shown.`, 'info', 5000);
  else if (cutsOff) toast('Your cuts are off while only this is shown. They come back with Show all or Ctrl+Z.', 'info', 5000);
}
/** "Same type / category / storey": many elements all over the building, so the cuts stay in use. */
function showOnlyAll(list) {
  restoreCuts();
  filters.isolateItems(list);
}

// ---------------- cuts are put aside while one element is shown alone -----------------
let parkedCuts = null; // { planes, box (mm), auto: item numbers it was made for, storey } or null
/** Takes the cuts and the Section Box away, to put them back when the isolate ends. False when there were none. */
function parkCuts() {
  if (parkedCuts) return false; // cuts made since then are about the element shown alone: they stay
  const planes = section.serialize(), box = boxState();
  if (!planes.length && !box && !clip.ignoreClasses.size && !clip.ignoreSides.size) return false;
  parkedCuts = { planes, box, auto: isAutoBox() ? selKey() : null, storey: !!state.storeyCut };
  state.storeyCut = false;
  section.restore([]);
  setBoxState(null);
  showWholeModelButton(false);
  return planes.some((p) => p.enabled) || !!box;
}
/** The isolate ended: the cuts are back. Cuts made in the meantime stay too, and so does a newer Section Box. */
function restoreCuts() {
  const was = parkedCuts;
  if (!was) return;
  parkedCuts = null;
  if (was.planes.length) section.restore([...was.planes, ...section.serialize()]);
  const stale = was.auto != null && (!state.focusOn || was.auto !== selKey()); // the box of a clicked change, and another one is clicked now
  if (was.box && !stale && (!clip.boxOn || isAutoBox())) {
    setBoxState(was.box);
    if (boxFor) boxFor.origin = sceneOrigin();
    state.storeyCut = was.storey;
    autoBox = was.auto != null ? clip.box.clone() : null;
    if (autoBox) showWholeModelButton(true);
  }
  section.updateRemoveBtn();
}
const selKey = () => [...state.selected].sort((a, b) => a - b).join();
/** Section Box from boxState(), or none. */
function setBoxState(b) {
  if (b) {
    const p = section.sceneFromMm(b.min), q = section.sceneFromMm(b.max);
    clip.box.set(p.clone().min(q), p.clone().max(q));
    clip.boxRot = b.rot || 0;
    clip.boxOn = true;
    setSlidersFromBox();
  } else clip.boxOn = false;
  $('boxOn').checked = clip.boxOn;
  updateClipping();
}
/** Where a selected element is that has no shape here: its model is unloaded, or Revit gives it none. */
function boxOutline(it) {
  const b = bboxMmToScene(it.bboxMm, new THREE.Box3()), s = b.getSize(new THREE.Vector3());
  const box = new THREE.BoxGeometry(Math.max(s.x, 0.02), Math.max(s.y, 0.02), Math.max(s.z, 0.02));
  const line = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: isDarkTheme() ? 0xfde68a : 0x0c4a6e, clippingPlanes: clip.planes }));
  box.dispose();
  b.getCenter(line.position);
  line.renderOrder = 10;
  line.raycast = () => {};
  return line;
}
/** Scanned without 3D shapes: only its bounding box is known. */
const isBoxOnly = (el) => el.hasMesh === false;
/** The clicked element, drawn before everything else, so the grey surroundings never hide it. */
function addSolid(g, color, boxOnly) {
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, transparent: boxOnly, opacity: boxOnly ? 0.45 : 1, depthWrite: !boxOnly, clippingPlanes: clip.planes }));
  m.renderOrder = -1;
  m.raycast = () => {};
  overlayGroup.add(m);
}
/** The old shape of a clicked change: see-through red, with a red outline that also shows inside the new shape. */
function addOldShape(it) {
  const parsed = state.sides.A.parsed;
  const g = extractGeometry(parsed, parsed.elements[it.ia]);
  const edges = new THREE.EdgesGeometry(g, 25);
  // pushed back a little, so that faces both shapes share stay in the colour of the new one
  const fill = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: STATUS.deleted.color, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, clippingPlanes: clip.planes }));
  fill.renderOrder = 8;
  const line = new LineSegments2(new LineSegmentsGeometry().fromEdgesGeometry(edges), new LineMaterial({ color: isDarkTheme() ? 0xf87171 : 0xdc2626, linewidth: 2.5, depthTest: false, transparent: true, clippingPlanes: clip.planes }));
  line.material.resolution.set(viewport.clientWidth || 1, viewport.clientHeight || 1);
  line.renderOrder = 11;
  line.frustumCulled = false;
  edges.dispose();
  for (const o of [fill, line]) { o.raycast = () => {}; overlayGroup.add(o); }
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
      eachMaterial(p.batch, (m) => { m.clippingPlanes = clip.planes; if (countChanged) m.needsUpdate = true; });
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
  detailAfterCut();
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
function fitBox(box, dirName, minRadius = 1) {
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, minRadius);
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

/** Adds the place of an element to `box`, and for a moved or reshaped one also its old place (a comparison shows both). */
function placesOf(it, box, tmp = new THREE.Box3()) {
  box.union(bboxMmToScene(it.bboxMm, tmp));
  const old = !isView() && hasOldShape(it) && bothSnapshotsOrIfc() ? state.sides.A.parsed?.elements[it.ia] : null;
  if (old) box.union(bboxMmToScene(old.bboxMm, tmp));
  return box;
}
/** How far the models of these elements are turned in their file (radians); 0 = along the axes, or not all the same way. */
function turnOf(list) {
  let rot = null;
  for (const it of list) {
    const del = it.status === 'deleted', own = state.sides[del ? 'A' : 'B'].parsed, el = own?.elements[del ? it.ia : it.ib];
    if (!el) return 0;
    const id = partOf(el), r = state.sides.B.parsed?.turned?.get(id) ?? own.turned?.get(id) ?? 0; // the new version decides for both
    if (!r || (rot != null && Math.abs(r - rot) > 0.002)) return 0;
    rot ??= r;
  }
  return rot || 0;
}
/** Adds the corner points of an element (scene metres) to a turnedRect(); false when its shape is not known. */
function addShape(parsed, el, rect) {
  if (el.parked || el.hasMesh === false) return false;
  if (el.lodGroup?.mv) {
    const v = el.lodGroup.mv, [ox, , oz] = el.off;
    for (let i = 0; i < v.length; i += 3) rect.add(v[i] / 1000 + ox, v[i + 1] / 1000 - oz);
    return true;
  }
  if (!parsed.batch || el.geometryId == null) return false;
  // also for a shape whose original mesh is on the disk (raw-pager.js): the drawn one, moved to its place
  const r = parsed.batch.getGeometryRangeAt(el.lodGroup ? el.lodGroup.simpleId : el.geometryId), p = parsed.batch.geometry.attributes.position.array;
  const ox = el.off ? el.off[0] : 0, oz = el.off ? el.off[2] : 0;
  for (let i = r.vertexStart * 3, end = (r.vertexStart + r.vertexCount) * 3; i < end; i += 3) rect.add(p[i] + ox, -(p[i + 2] + oz));
  return true;
}
const selectedItems = () => [...state.selected].map((i) => state.items[i]);
const TURNED_MAX = 2000; // elements; more than that is a part of the building, and the plain box is good enough
/**
 * The box around these elements along the direction of a turned building: { box, rot } for clip.box and clip.boxRot.
 * null = the building lies along the axes of its file (or a shape is not known): use the box along the axes, as always.
 */
function turnedBox(list) {
  if (!list.length || list.length > TURNED_MAX) return null;
  const rot = turnOf(list);
  if (!rot) return null;
  const all = new THREE.Box3(), tmp = new THREE.Box3(), rect = turnedRect(rot);
  for (const it of list) {
    const A = state.sides.A.parsed, B = state.sides.B.parsed;
    placesOf(it, all, tmp);
    if (it.status !== 'deleted' && !addShape(B, B.elements[it.ib], rect)) return null;
    // a comparison also shows the old place, see placesOf()
    if (it.status === 'deleted' || (!isView() && hasOldShape(it) && bothSnapshotsOrIfc())) { const old = A?.elements[it.ia]; if (!old || !addShape(A, old, rect)) return null; }
  }
  const q = rect.get();
  if (!q) return null;
  return { rot, box: new THREE.Box3(new THREE.Vector3(q.cx - q.dx / 2, all.min.y, -q.cy - q.dy / 2), new THREE.Vector3(q.cx + q.dx / 2, all.max.y, -q.cy + q.dy / 2)) };
}
function selectionBox() {
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();
  for (const i of state.selected) placesOf(state.items[i], box, tmp);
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
  if (state.measuring) { measureClick(e); return; }
  const hit = pick(e);
  if (!hit) {
    hidePickMenu();
    if (!e.ctrlKey) selectItems([], -1);
    return;
  }
  showDetails();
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
/** The edges of an element (its own coordinates), kept for the ones used last. */
const edgeCache = new Map();
function edgesOf(batch, id) {
  const r = batch.getGeometryRangeAt(id);
  if (!r || r.indexCount > 180000) return [];
  const key = `${batch.uuid}|${id}|${r.indexStart}|${r.indexCount}`;
  let e = edgeCache.get(key);
  if (!e) {
    e = featureEdges(batch.geometry.attributes.position.array, batch.geometry.index.array, r.indexStart, r.indexCount);
    if (edgeCache.size > 40) edgeCache.delete(edgeCache.keys().next().value);
    edgeCache.set(key, e);
  }
  return e;
}
/** The point under the mouse for Measure: on a surface or on a cut, caught by the corners and edges of that element. */
function measurePick(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = [e.clientX - rect.left, e.clientY - rect.top];
  pointer.set((mouse[0] / rect.width) * 2 - 1, -(mouse[1] / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const ray = raycaster.ray, objs = [];
  for (const side of ['A', 'B']) { const p = state.sides[side].parsed; if (p?.batch && !objs.includes(p.batch)) objs.push(p.batch); }
  const seen = (h) => {
    const side = h.object === state.sides.B.parsed?.batch ? 'B' : 'A', item = state.sides[side].parsed.itemOfElement?.[state.sides[side].parsed.byInstance[h.batchId]];
    if (item == null || (side === 'A' && state.items[item].status !== 'deleted') || !itemDrawn(item)) return null;
    return { ignored: isIgnored(side, state.items[item]) };
  };
  const hits = raycaster.intersectObjects(objs, false).map((h) => ({ h, s: seen(h) })).filter((x) => x.s);
  const first = hits.find((x) => x.s.ignored || !isClipped(x.h.point));
  // the cut the ray comes through: the solid part of an element is open there, and that surface is what is seen
  let enter = 0, plane = null;
  for (const pl of clip.planes) {
    const down = pl.normal.dot(ray.direction);
    if (down <= 1e-9) continue;
    const t = -pl.distanceToPoint(ray.origin) / down;
    if (t > enter) { enter = t; plane = pl; }
  }
  let hit = first?.h || null, cut = null;
  if (plane && (!hit || hit.distance > enter)) {
    const p = ray.at(enter, new THREE.Vector3());
    if (!isClipped(p)) {
      const by = new Map();
      for (const { h, s } of hits) { if (s.ignored) continue; const k = `${h.object.uuid}|${h.batchId}`; if (!by.has(k)) by.set(k, { h, at: [] }); by.get(k).at.push(h.distance); }
      for (const x of by.values()) if (cutOpen(x.at, enter)) { cut = { point: p, object: x.h.object, batchId: x.h.batchId }; break; }
    }
  }
  if (cut) hit = cut;
  if (!hit) return null;
  const batch = hit.object, parsed = batch === state.sides.B.parsed?.batch ? state.sides.B.parsed : state.sides.A.parsed;
  const off = parsed.elements[parsed.byInstance[hit.batchId]].off || [0, 0, 0], gid = batch.getGeometryIdAt(hit.batchId);
  const normal = cut ? plane.normal.clone() : hit.face.normal.clone().normalize();
  if (normal.dot(ray.direction) > 0) normal.negate(); // towards the camera
  const local = [hit.point.x - off[0], hit.point.y - off[1], hit.point.z - off[2]];
  let edges;
  if (cut) {
    const r = batch.getGeometryRangeAt(gid), n = plane.normal;
    edges = r.indexCount > 180000 ? [] : cutEdges(batch.geometry.attributes.position.array, batch.geometry.index.array, r.indexStart, r.indexCount, n.toArray(), plane.constant + n.x * off[0] + n.y * off[1] + n.z * off[2]);
  } else edges = edgesOf(batch, gid);
  const q = new THREE.Vector3(), free = !cut && first.s.ignored;
  const toScreen = (x, y, z) => { q.set(x + off[0], y + off[1], z + off[2]).project(camera); return q.z > 1 ? null : [(q.x + 1) / 2 * rect.width, (1 - q.y) / 2 * rect.height]; };
  const s = snapPoint(edges, local, normal.toArray(), toScreen, mouse, (p) => free || !isClipped(q.set(p[0] + off[0], p[1] + off[1], p[2] + off[2])));
  return { point: new THREE.Vector3(s.point[0] + off[0], s.point[1] + off[1], s.point[2] + off[2]), normal, kind: s.kind, edge: s.edge && s.edge.map((x, i) => x + off[i % 3]) };
}

const measureOf = new WeakMap(); // the open model -> its measurements, so they are back after a switch between View and Compare
let measureText = '';
const measure = createMeasure({
  scene, camera, renderer, container: $('center'), redraw, fmtNum,
  toMm: (p) => { const m = sceneToMm(p); return [m.x, m.y, m.z].map((x) => Math.round(x * 1000) / 1000); },
  fromMm: (m) => { const [ox, oy, oz] = sceneOrigin(); return new THREE.Vector3(m[0] / 1000 - ox, m[2] / 1000 - oy, -m[1] / 1000 - oz); },
  pick: measurePick,
  busy: () => section.busy() || section.pickingFace,
  onChange: (removed) => { if (removed) { measureText = ''; keepMeasures(); hooks.undoSchedule?.(); } paintMeasure(); }
});
function keepMeasures() {
  const p = state.items.length ? state.sides.B.parsed : null;
  if (p) measureOf.set(p, measure.get());
  $('btnRemoveMeasure').style.display = measure.count ? 'inline-flex' : 'none';
}
/** Other results are on the screen: the measurements of that model, or none. */
function syncMeasures() {
  measureText = '';
  const p = state.items.length ? state.sides.B.parsed : null;
  measure.refresh((p && measureOf.get(p)) || []);
  keepMeasures();
  paintMeasure();
}
function paintMeasure() {
  const on = { corner: ' · on a corner', edge: ' · on an edge' }[measure.hoverKind] || '';
  $('measureInfo').textContent = measure.started ? `Click the end point${on}`
    : measureText ? `${measureText} · click for the next one · Ctrl+Z: undo · Esc: stop`
      : `Measure: click the start point${on}` + (state.detailLevel === 'fine' ? '' : ' (simplified shapes: set Detail to Fine for exact sizes)');
}
function measureClick(e) {
  const done = measure.click(e);
  measureText = done ? done.text : '';
  if (done) keepMeasures();
  paintMeasure();
}
function setMeasuring(on) {
  state.measuring = on;
  measureText = '';
  if (on) { hidePickMenu(); section.cancelPick(); }
  measure.setOn(on);
  $('btnMeasure').classList.toggle('on', on);
  $('measureInfo').style.display = on ? 'block' : 'none';
  paintMeasure();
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

// What one side holds, so that it can be kept aside and put back.
const SIDE_KEYS = ['file', 'parsed', 'coordinateBase', 'snapRaw', 'multi', 'cacheJob'];
const takeSide = (s) => Object.fromEntries(SIDE_KEYS.map((k) => [k, s[k]]));
const putSide = (s, x) => { for (const k of SIDE_KEYS) s[k] = x?.[k] ?? null; };
const isTeam = (s) => /^team\|/.test(s?.file?.mcKey || ''); // several models drawn together: never one of the two versions to compare
/** Forgets the model that was opened in View and is kept aside. */
function dropViewed() {
  if (state.stashV && state.stashV.side.parsed !== state.sides.B.parsed) disposeBatch(state.stashV.side.parsed);
  state.stashV = null;
}
/** Name and date of what a side holds: "Tower_ARC · 19 Dec 2026 09:30", or the name of the IFC file. */
function sideName(side) {
  const s = state.sides[side];
  return s.snapRaw ? `${s.snapRaw.model?.title || s.file?.name || ''} · ${fmtTaken(s.snapRaw.takenAt)}` : s.file?.name || '';
}
/** The A / B box in the header. */
function paintSlot(side) {
  const { file, parsed, snapRaw, multi, coordinateBase } = state.sides[side];
  $(`name${side}`).textContent = file ? sideName(side) : side === 'A' ? 'Choose old version' : isView() ? 'Open a model' : 'Choose new version';
  $(`slot${side}`).title = file ? sideName(side) : isView() ? 'IFC file or Revit snapshot to view' : `${side === 'A' ? 'Old' : 'New'} IFC file or Revit snapshot (version ${side})`;
  setSideMeta(side, !file ? 'Click for an IFC file, or Snapshots'
    : parsed ? `${fmtNum(parsed.stats.elements)} elements · ${parsed.schema || 'IFC'} · ${coordinateBase || ''}`
    : snapRaw ? `Snapshot · ${fmtNum(snapRaw.elements.length)} elements${snapRaw.includesMesh ? ' · 3D' : ' · boxes'}${snapRaw.note ? ' · ' + snapRaw.note : ''}`
    : `${multi ? multi.length + ' files · ' : ''}${(file.size / 1048576).toFixed(1)} MB · not read yet`);
}

/** @returns false when the file could not be read: the side keeps what it had, so a caller must not go on. */
async function chooseFile(side, file, preRaw, multi) {
  if (!file) return false;
  const isSnap = SNAPSHOT_RE.test(file.name);
  if (!isSnap && !/\.ifc$/i.test(file.name)) {
    toast('Choose an .ifc file or a Revit snapshot (.mcsnap.json.gz)', 'warn');
    return false;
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
      return false;
    }
  }
  if (isView()) side = 'B';
  const s = state.sides[side];
  const other = state.sides[side === 'A' ? 'B' : 'A'];
  if (isView()) { // both sides are the one open model
    if (state.items.length) clearResults();
    if (other.parsed && other.parsed !== s.parsed) disposeBatch(other.parsed);
    putSide(other, null);
  } else {
    if (other.parsed === s.parsed) other.parsed = null;
    if (side === 'B') dropViewed(); // View goes with the new version from now on
  }
  if (isView() && s.parsed && s.parsed === state.stashB?.parsed) { edgeJob++; disposeEdges(s.parsed); } // one of the compared versions: it stays for Compare
  else disposeBatch(s.parsed);
  s.parsed = null;
  s.file = file;
  s.multi = multi || null; // several IFC files compared together: [{ label, file }]
  s.snapRaw = snapRaw;
  s.cacheJob = cacheJob;
  if (snapRaw) s.coordinateBase = 'Revit internal coordinates';
  else readCoordinateBase(multi ? multi[0].file : file).then((cb) => { if (s.file === file) s.coordinateBase = cb; });
  paintSlot(side);
  sweepParked(parkSides());
  if (isView()) { openView(); return true; }
  if (state.sides.A.file && state.sides.B.file && !multi && !preRaw) toast('Both files chosen. Click "Compare".', 'info', 3000);
  return true;
}

/** A snapshot of the list, read or taken from the cache of this browser. @param skip models to leave out (teamPlan in team-models.js) */
async function readListed(f, skip) {
  const keep = keepOf(skip);
  let raw = await loadRaw(f); // the whole file was read before
  if (raw) { if (keep) raw.elements = raw.elements.filter(keep); return raw; }
  // a part of a file is kept in the cache under its own key
  const id = !keep ? f : { name: f.name, size: f.size, mcKey: `${f.mcKey || `${f.name}|${f.lastModified || 0}`}|without:${[...(skip.host ? ['*host*'] : []), ...[...skip.links].sort()].join('|')}` };
  if (keep) raw = await loadRaw(id);
  if (raw) return raw;
  raw = await readSnapshotFile(f, undefined, keep);
  if (f.size > 20e6) { const r0 = raw; Promise.resolve().then(() => saveRaw(id, r0)).catch(() => {}); }
  return raw;
}

/**
 * Team view: the latest snapshots of the ticked models of one project, drawn together in View.
 * @param specs teamPlan() with { file, shapes: [Files with 3D] }, the model open in Revit first (Jump to Revit uses its coordinates)
 * @param count how many models are ticked
 * @returns notes about models that could not be aligned
 */
async function chooseTeam(specs, count, onStep) {
  if (!specs.length) return [];
  if (!isView()) setMode('view');
  const parts = [], shapes = new Map();
  let borrowed = 0, boxes = 0, noShapes = 0;
  for (const [i, s] of specs.entries()) {
    onStep?.(`Reading ${i + 1} of ${specs.length}`, s.label || s.file.name);
    await new Promise((r) => setTimeout(r, 20));
    let raw = await readListed(s.file, s.skip);
    if (!raw.includesMesh) {
      const donors = []; // scanned with 3D off: use the shapes of an earlier 3D scan
      for (const f of s.shapes || []) {
        if (!shapes.has(f)) shapes.set(f, await readListed(f));
        donors.push(shapes.get(f));
      }
      const r = borrowShapes(raw, donors);
      raw = r.raw; borrowed += r.borrowed; boxes += r.boxes;
      if (!raw.includesMesh) noShapes += (s.host ? 1 : 0) + s.links.length;
    }
    parts.push(...teamParts(raw, s));
  }
  if (!parts.some((p) => p.raw.elements.length)) throw new Error('the ticked models have no elements in their snapshots.');
  onStep?.('Putting the models together', '');
  await new Promise((r) => setTimeout(r, 30));
  const once = dropRepeatedModels(parts);
  const { raw, notes } = mergeSnapshots(once.parts);
  raw.model.title = raw.model.modelName = `Team view (${count} model${count === 1 ? '' : 's'})`;
  const total = [...new Set(specs.flatMap((s) => [s.file, ...(s.shapes || [])]))].reduce((a, f) => a + (f.size || 0), 0);
  const pseudo = new File([], `Team view ${count} model${count === 1 ? '' : 's'}.mcsnap.json.gz`);
  Object.defineProperty(pseudo, 'size', { value: total });
  pseudo.mcKey = 'team|' + specs.map((s) => `${s.file.mcKey || s.file.name}#${[...(s.host ? ['*host*'] : []), ...s.links.map((l) => l.key)].join(',')}${(s.shapes || []).map((f) => '@' + (f.mcKey || f.name)).join('')}`).join('|');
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

/**
 * Compare several models: each one only with its own older version (Snapshots > Several models / All).
 * @param specs [{ label, a: old File, b: new File, shapes: File with 3D or null, onlyKey, foreign }] models of the open Revit file first
 */
async function chooseScope(specs, onStep) {
  if (isView()) setMode('compare', false, true);
  const raws = new Map(), files = [...new Set(specs.flatMap((s) => [s.a, s.b, s.shapes]).filter(Boolean))];
  for (const [i, f] of files.entries()) { // a file can hold several of the models
    onStep?.(`Reading ${i + 1} of ${files.length}`, f.name);
    await new Promise((r) => setTimeout(r, 20));
    let raw = await loadRaw(f);
    if (!raw) { raw = await readSnapshotFile(f); if (f.size > 20e6) { const r0 = raw; Promise.resolve().then(() => saveRaw(f, r0)).catch(() => {}); } }
    raws.set(f, raw);
  }
  onStep?.('Putting the models together', '');
  await new Promise((r) => setTimeout(r, 30));
  // scans made with 3D off are drawn with the shapes of a 3D scan, the elements that did not change
  const drawn = new Map();
  const shaped = (f, donors) => {
    const raw = raws.get(f);
    if (raw.includesMesh) return raw;
    const d = donors.map((x) => raws.get(x)).find((x) => x?.includesMesh);
    if (!d) return raw;
    if (!drawn.has(f)) drawn.set(f, borrowShapes(raw, d).raw);
    return drawn.get(f);
  };
  const units = specs.map((s) => ({ label: s.label, onlyKey: s.onlyKey, foreign: s.foreign, a: shaped(s.a, [s.shapes, s.b]), b: shaped(s.b, [s.shapes, s.a]) }));
  const { A, B, notes } = mergeForCompare(units);
  for (const [side, raw] of [['A', A], ['B', B]]) {
    const k = side.toLowerCase();
    const f = new File([], `${raw.model?.title || 'model'} ${side === 'A' ? 'old' : 'new'}.mcsnap.json.gz`);
    Object.defineProperty(f, 'size', { value: [...new Set(specs.map((s) => s[k]))].reduce((n, x) => n + (x.size || 0), 0) });
    f.mcKey = 'scope|' + specs.map((s) => `${s[k].mcKey || s[k].name}#${s.onlyKey || ''}${s.shapes ? '@' + (s.shapes.mcKey || s.shapes.name) : ''}`).join('|');
    await chooseFile(side, f, raw);
  }
  const bad = notes.filter((n) => !n.aligned).map((n) => n.label);
  await runCompare();
  if (bad.length) toast(`${bad.join(', ')}: no shared-coordinate information in the snapshots (made before add-in 2.11). The changes are right, but the model is drawn at its own origin and may not line up with the others.`, 'warn', 14000);
}

/** Compare several IFC files: pairs = [{ label, a: old File, b: new File }]. */
async function chooseIfcPairs(pairs) {
  if (isView()) setMode('compare', false, true);
  for (const side of ['A', 'B']) {
    const k = side.toLowerCase(), list = pairs.map((p) => ({ label: p.label, file: p[k] }));
    if (list.length === 1) { await chooseFile(side, list[0].file); continue; }
    const f = new File([], `${list.length} IFC files (${side === 'A' ? 'old' : 'new'}).ifc`);
    Object.defineProperty(f, 'size', { value: list.reduce((n, x) => n + x.file.size, 0) });
    await chooseFile(side, f, null, list);
  }
  await runCompare();
}

/** Several IFC files read one after the other into one model; every element knows the model it is from. */
async function parseMulti(side, list, origin) {
  const out = { schema: '', grids: [], origin, elements: [], stats: { elements: 0, triangles: 0 } };
  for (const { label, file } of list) {
    busy(true, `Reading ${label}...`);
    const r = await parseInWorker(side, file, out.origin);
    out.origin = r.origin;
    out.schema ||= r.schema;
    for (const g of r.grids || []) out.grids.push(g);
    for (const el of r.elements) { el.tm = label; out.elements.push(el); }
    out.stats.triangles += r.stats?.triangles || 0;
  }
  out.stats.elements = out.elements.length;
  return out;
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

/** A model ready to draw, with what the page needs to know about it as a whole. */
async function parseSide(side, origin) {
  const r = await readSide(side, origin), s = state.sides[side];
  markStructure(r.elements, s.snapRaw?.model?.title || s.file?.name || '');
  r.turned = buildingAngles(r.elements); // now: buildBatch() drops the shapes
  settleRaw();
  return r;
}

/** IFC files go through the web-ifc worker; snapshots are turned into box elements right here. */
async function readSide(side, origin) {
  const s = state.sides[side];
  if (s.snapRaw) {
    await pageIn(s.snapRaw); // its original meshes may be on the disk (raw-pager.js)
    await restoreRaw(s.snapRaw);
    // compare the same linked models on both sides (a link left out of one snapshot is not "all deleted")
    const other = state.sides[side === 'A' ? 'B' : 'A'];
    const al = other.snapRaw && other.snapRaw !== s.snapRaw && !isView() ? alignLinks(state.sides.A.snapRaw, state.sides.B.snapRaw) : null;
    state.linkNote = al && al.names.length ? al.names : null;
    const skip = al ? (side === 'A' ? al.skipA : al.skipB) : null;
    await geometryReady;
    const tParse = performance.now();
    const fitSig = `${LOD_VERSION}|${triBudget()}|${skipSig(skip)}`;
    const savedFit = await loadFit(s.file, fitSig);
    const r = snapshotToParsed(s.snapRaw, origin, skip, { budget: triBudget(), savedFit, other: al ? other.snapRaw : null });
    if (r.fitToSave) { const fit = r.fitToSave, f = s.file; r.fitToSave = null; Promise.resolve(s.cacheJob).then(() => saveFit(f, fitSig, fit)).then((ok) => { window.__mcTiming.fitSaved = ok; }); }
    (window.__mcTiming ||= {}).parseMs = Math.round(performance.now() - tParse);
    r.skipSig = skipSig(skip);
    return r;
  }
  if (s.multi) return parseMulti(side, s.multi, origin);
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

/** The pending notes ("shown simplified", filters of another project), once, for the toast that ends a compare or view. */
function takeBoxedNote() {
  const notes = [state.boxedNote, state.filterNote].filter(Boolean); // filterNote: filters of another project are off now (filters.js)
  state.boxedNote = state.filterNote = null;
  return notes.map((n) => '\n' + n).join('');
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
    toast(`Choose ${!state.sides.A.file && !state.sides.B.file ? 'two versions' : !state.sides.A.file ? 'the old version (A)' : 'the new version (B)'} first: click Snapshots for a Revit model, or A and B for IFC files.`, 'warn', 7000);
    return;
  }
  if (location.protocol === 'file:' && !(state.sides.A.snapRaw && state.sides.B.snapRaw)) {
    toast('This page was opened from disk. Open http://localhost:48591/app (with Revit running) or ModelCompare.html, which needs no Revit.', 'error', 10000);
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
    { const rawDone = await needRaw([state.sides.A.snapRaw, state.sides.B.snapRaw]); try { recompare(true); } finally { rawDone(); } }
    busy(false);
    const c = countByStatus();
    const boxedNote = takeBoxedNote();
    const back = aIsNewer();
    const shared = state.items.length - c.added - c.deleted - c.replaced, unrelated = !shared && (c.added || c.replaced) && (c.deleted || c.replaced); // replaced = paired by place, not by ID
    toast((unrelated ? 'These two files have no element in common (by GlobalId). Are they two versions of the same model?\n' : '') + `Compare done: ${fmtNum(c.added)} added, ${fmtNum(c.deleted)} deleted, ${fmtNum(c.mod_geom)} geometry changed, ${fmtNum(c.replaced)} replaced, ${fmtNum(c.mod_param)} parameters changed.` +
      (back ? '\nA (old) was taken after B (new), so Added and Deleted are the other way round. Choose the older version as A.' : '') +
      (state.shapesSkipped ? `\nThe shapes of ${fmtNum(state.shapesSkipped)} elements were not compared, to save time: an opening moved inside one of them would be missed. Click Compare again to go on.` : '') +
      (state.shapesMissing ? `\n${fmtNum(state.shapesMissing)} elements have a 3D shape in only one of the two files, so an opening moved inside one of them would be missed. Take both snapshots with 3D shapes.` : '') +
      (state.shapesTooBig.length ? `\nToo detailed to compare the shape: ${state.shapesTooBig.slice(0, 3).join(', ')}${state.shapesTooBig.length > 3 ? ` and ${fmtNum(state.shapesTooBig.length - 3)} more` : ''}. A change inside ${state.shapesTooBig.length > 1 ? 'one of them' : 'it'}, such as a pit in terrain, may be missed.` : '') +
      (bothSnapshotsOrIfc() ? '' : '\nOne side is a snapshot and the other an IFC file: geometry changes are not compared.') +
      (state.linkNote ? `\nNot compared, because only one of the two snapshots contains it: ${state.linkNote.join(', ')}.` : '') +
      (state.noise.length ? `\n${state.noise.length === 1 ? 'One parameter' : `${state.noise.length} parameters`} changed on many elements at once: click "Ignore..." above the list to see ${state.noise.length === 1 ? 'it' : 'them'}.` : '') + boxedNote, unrelated || back ? 'warn' : 'success', !unrelated && !back && bothSnapshotsOrIfc() && !state.linkNote && !boxedNote && !state.noise.length ? 6000 : 12000);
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

/** Is the "old" snapshot the newer one? */
function aIsNewer() {
  const at = (s) => Date.parse(state.sides[s].snapRaw?.takenAt || '') || 0;
  return !!at('A') && !!at('B') && at('A') > at('B');
}

// View mode: one model, no compare. A is an alias of B, so every element is "unchanged" and all
// the tools (cuts, filters, Jump to Revit) work exactly as in Compare mode.
async function openView() {
  const B = state.sides.B, file = B.file;
  if (!file) { $('fileB').click(); return; }
  if (location.protocol === 'file:' && !B.snapRaw) {
    toast('This page was opened from disk. Open http://localhost:48591/app (with Revit running) or ModelCompare.html, which needs no Revit.', 'error', 10000);
    return;
  }
  try {
    if (!B.parsed) {
      busy(true, 'Reading the IFC file (large files can take 1-2 minutes)...');
      const r = await parseSide('B', null);
      if (B.file !== file) return; // another model was opened meanwhile: it is shown instead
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
    if (B.file !== file) return;
    if (!isView()) { busy(false); return; }
    putSide(state.sides.A, B);
    { const rawDone = await needRaw([state.sides.A.snapRaw, state.sides.B.snapRaw]); try { recompare(true); } finally { rawDone(); } }
    busy(false);
    if (!B.parsed.edges) buildEdges(B.parsed);
    else updateEdgeVisibility();
    const boxedNote = takeBoxedNote();
    toast(`${isTeam(B) || !B.snapRaw ? B.file.name.replace(/\.mcsnap\.json\.gz$/i, '') : sideName('B')}: ${fmtNum(state.items.length)} elements. Click an element to see its properties; J or Auto jump opens it in Revit.` + boxedNote, 'success', boxedNote ? 12000 : 6000);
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

// ---------------- original meshes on the disk (raw-pager.js) -----------------
// A few seconds after the page comes to rest, the original meshes of the open snapshots go to the disk; the drawn shapes
// stay on the graphics card. Whoever needs the originals asks with needRaw() first and calls the function it gives when done.
let rawHolds = 0, rawTimer = 0;
const PAGE_OUT_AFTER_MS = 4000;
const pagingOn = () => localStorage.getItem('mc.rawOnDisk') !== '0';
function settleRaw(ms = PAGE_OUT_AFTER_MS) {
  clearTimeout(rawTimer);
  if (!pagingOn()) return;
  rawTimer = setTimeout(async () => {
    if (rawHolds || busyOn || parkBusy || levelBusy) { settleRaw(); return; }
    const byRaw = new Map();
    for (const x of parkSides()) if (x.raw && x.parsed?.batch) { if (!byRaw.has(x.raw)) byRaw.set(x.raw, { parsed: [], jobs: [] }); byRaw.get(x.raw).parsed.push(x.parsed); byRaw.get(x.raw).jobs.push(x.side.cacheJob); }
    rawHolds++;
    try {
      for (const [raw, o] of byRaw) {
        await Promise.all(o.jobs); // the reopen cache is written from the same meshes
        if (rawHolds > 1 || busyOn || parkBusy) break; // somebody needs them now
        await pageOut(raw, o.parsed);
      }
    } catch (err) { console.warn('The original shapes stay in memory:', err); } // no room on the disk: nothing was let go of
    rawHolds--;
    if (rawHolds || busyOn || parkBusy) settleRaw();
  }, ms);
}
/** Brings the original meshes of these snapshots back. Call the function it returns when the work is done. */
async function needRaw(raws) {
  rawHolds++;
  clearTimeout(rawTimer);
  let open = true;
  const done = () => { if (open) { open = false; rawHolds--; settleRaw(); } };
  try { for (const raw of new Set(raws)) if (raw) await pageIn(raw); } catch (err) { done(); throw err; }
  return done;
}
const rawOfParsed = (parsed) => parkSides().find((x) => x.parsed === parsed)?.raw || null;
window.__mcPager = { stats: pagerStats, isOut: (side = 'B') => isPagedOut(state.sides[side].snapRaw), settle: settleRaw, need: needRaw }; // for tests

// ---------------- Unload / Reload one model (model-park.js) -----------------
/** Everything that is open, also what is kept aside for the other tab. */
function parkSides() {
  const out = new Map();
  for (const s of [state.sides.A, state.sides.B, state.stashA, state.stashB, state.stashV?.side]) if (s && (s.parsed || s.snapRaw)) { const k = s.parsed || s.snapRaw; if (!out.has(k)) out.set(k, { parsed: s.parsed, raw: s.snapRaw, side: s }); }
  return [...out.values()];
}
const parkTools = {
  buildBatch,
  swap(old, batch) {
    scene.remove(old);
    old.geometry.dispose();
    eachMaterial(old, (m) => m.dispose());
    old.dispose();
    batch.visible = old.visible;
    eachMaterial(batch, (m) => { m.clippingPlanes = clip.planes; });
    scene.add(batch);
  }
};
const partName = (part) => part || cleanName((state.sides.B.snapRaw || state.sides.A.snapRaw)?.model?.title || (state.sides.B.file || state.sides.A.file)?.name.replace(/\.ifc$/i, '')) || 'The model';
const mbText = (bytes) => (bytes < 1048576 ? 'less than 1 MB' : `about ${fmtNum(Math.round(bytes / 1048576))} MB`);
let parkBusy = false;
/**
 * Unloads (off) or reloads a model in View and Compare. Nothing is lost: the list, changes, issues and filters stay.
 * @param part partOf() of its elements
 * @param fromClash asked by the Clash page, which has already done its own copy
 * @returns { ok, freed }
 */
async function setParked(part, off, fromClash) {
  if (parkBusy) return { ok: false, freed: 0 };
  parkBusy = true;
  const name = partName(part);
  const open = parkSides().filter((x) => x.parsed?.batch);
  let freed = 0, ok = true;
  busy(true, `${off ? 'Unloading' : 'Reloading'} ${name}...`);
  await new Promise((r) => setTimeout(r, 20));
  levelJob++; // work on the old batch stops
  edgeJob++;
  try {
    const keys = off && !fromClash ? openFiles().filter((o) => o.part === part).map((o) => o.key) : [];
    for (const x of open) {
      await x.side.cacheJob; // the snapshot is still being written to the reopen cache
      if (x.raw) await forgetPaged(x.raw); // Unload keeps its own record of the meshes
      if (off) freed += await parkModel(x.parsed, x.raw, part, parkTools);
      else await unparkModel(x.parsed, x.raw, part, parkTools);
    }
    if (state.detailLevel !== 'fine') { // the lighter shapes of the other models are made again
      const size = () => open.reduce((n, x) => n + batchBytes(x.parsed.batch), 0), s0 = size();
      await levelForNewModel();
      freed = Math.max(0, freed - (size() - s0));
    }
    if (keys.length) freed += await (window.__mcShell.clash?.unload(keys) || 0);
  } catch (err) {
    console.error(err);
    ok = false;
    const why = String(err?.message || err || '');
    toast(off ? `${name} could not be unloaded${/quota|room|disk/i.test(why + err?.name) ? ': there is no room on the disk for its shapes' : ''}. It is still loaded.`
      : `${name} could not be reloaded: ${/memory|allocation|Array buffer/i.test(why) ? 'the browser ran out of memory. Unload another model first' : why}. ${/stored/.test(why) ? 'Open its snapshot or file again.' : ''}`, 'error', 12000);
  }
  if (levelBusy) levelBusy = false;
  for (const x of open) disposeEdges(x.parsed);
  busy(false);
  parkBusy = false;
  settleRaw();
  if (isView() && state.sides.B.parsed?.batch && state.items.length) buildEdges(state.sides.B.parsed);
  if (state.items.length) applyVisuals();
  renderLoadMenu();
  renderByModel();
  renderInspector();
  if (ok && off && !fromClash) toast(`${name} is unloaded, ${mbText(freed)} freed. It stays in the list with its parameters and changes. Click Reload to see it again.`, 'success', 8000);
  else if (ok && !off) toast(`${name} is loaded again.`, 'success', 3000);
  return { ok, freed };
}

/** Models ▾ above the list: every model that is open, with Unload or Reload. */
function renderLoadMenu() {
  const rows = new Map();
  for (const o of state.items.length ? openFiles() : []) {
    const r = rows.get(o.part);
    if (!r) rows.set(o.part, { name: o.model, n: o.count, off: o.parked });
    else { r.n = Math.max(r.n, o.count); r.off ||= o.parked; }
  }
  const all = [...rows].sort((a, b) => a[1].name.localeCompare(b[1].name, 'en', { numeric: true })), off = all.filter(([, r]) => r.off).length;
  $('mmModels').textContent = off ? `Models ${all.length - off}/${all.length} ▾` : 'Models ▾';
  $('mmModels').classList.toggle('some', off > 0);
  $('loadRows').innerHTML = all.length ? all.map(([part, r]) => `<div class="ldRow${r.off ? ' off' : ''}"><div class="ldN"><b title="${esc(r.name)}">${esc(r.name)}</b><small>${r.off ? 'Unloaded · ' : ''}${fmtNum(r.n)} elements</small></div>
    <button class="btn small ldB" data-part="${esc(part)}" data-off="${r.off ? '' : 1}" title="${r.off ? 'Bring the shapes of this model back' : 'Free the memory this model uses. Its elements, parameters and changes stay in the list.'}">${r.off ? 'Reload' : 'Unload'}</button></div>`).join('')
    + '<p>Unload a model you do not need now: the page gets lighter and the model stays in the list. Reload brings it back, without Revit or the file.</p>'
    : '<div class="mmEmpty">No model open yet.</div>';
}
$('loadRows').addEventListener('click', (e) => { const b = e.target.closest('.ldB'); if (b) setParked(b.dataset.part, !!b.dataset.off); });

function clearResults() {
  hideAllModels();
  state.noise = [];
  state.params = null;
  showNoiseCount();
  state.items = [];
  state.anchors = [];
  state.selected.clear();
  state.primary = -1;
  groupByModel();
  vis.onNewResults();
  filters.onNewResults();
  section.onResultsChanged();
  syncMeasures();
  hooks.undoReset?.();
  fillFilterOptions();
  updateCounts();
  rebuildRows();
  renderInspector();
  paintFocusKey();
  updateSelectionOverlay();
  updateEdgeVisibility();
  renderLoadMenu();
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
  $('brandSub').textContent = mode === 'view' ? 'View one model · jump to Revit' : 'Compare 2 versions · jump Section Box to Revit';
  const B = state.sides.B;
  if (!B.file) paintSlot('B');
  if (mode === 'view' && !$('groupBy').value) $('groupBy').value = 'storey';
  if (mode === 'compare' && $('groupBy').value === 'storey') $('groupBy').value = '';
  if (mode === 'view' && $('leftTabs').querySelector('.on')?.dataset.ltab === 'locations') $('leftTabs').querySelector('[data-ltab="changes"]').click();
  if (init) return;
  const A = state.sides.A;
  if (mode === 'view') {
    clearResults(); // first: it hides what is drawn of both sides
    // both compared versions stay as they are for Compare, also files that are chosen but not compared yet
    if (A.file) { state.stashA = takeSide(A); state.stashB = B.file ? takeSide(B) : null; }
    putSide(A, null);
    const v = state.stashV;
    if (v && !quiet && (v.over || null) === (B.file || null)) { putSide(B, v.side); state.stashV = null; } else dropViewed(); // what was open in View
    paintSlot('B');
    if (B.file && !quiet) openView();
  } else {
    clearResults();
    const mine = state.stashB, viewed = takeSide(B), swap = !!viewed.file && viewed.file !== mine?.file && (!!mine || isTeam(viewed));
    putSide(A, state.stashA);
    if (swap) { // another model was opened in View: Compare goes on with its own two versions, View with that model
      edgeJob++;
      disposeEdges(viewed.parsed);
      state.stashV = { side: viewed, over: mine?.file || null };
      putSide(B, mine);
    }
    state.stashA = state.stashB = null;
    paintSlot('A'); paintSlot('B');
    if (quiet) return;
    if (A.parsed && B.parsed) {
      if (A.parsed.origin.join() !== B.parsed.origin.join()) runCompare();
      else {
        recompare(swap);
        if (openModels().some((p) => p.shownLevel !== state.detailLevel)) setDetailLevel(state.detailLevel); // changed while in View
      }
    } else if (A.file && B.file) toast('Click Compare to compare the two versions.', 'info', 4000);
    else if (B.file) toast('Choose the old version (A) and click Compare.', 'info', 4000);
  }
}

const excludeLines = () => ruleLines(state.settings.exclude);
const excludeRegexes = () => excludeLines().map(ruleRegex);
/** Every parameter of the open models, with the counts of the last comparison (none in View: nothing was compared), and the kinds of element that have it. */
function knownParams() {
  const els = ['A', 'B'].flatMap((side) => (isView() && side === 'A' ? [] : [state.sides[side].parsed?.elements || []])).flat();
  const kinds = paramsByKind(els, eachParamName);
  if (!isView() && state.params?.size) return { params: state.params, kinds };
  const params = new Map();
  for (const names of kinds.values()) for (const n of names) params.set(n, null);
  return { params, kinds };
}

function showNoiseCount() {
  const n = state.noise.length, ign = excludeLines().length;
  $('btnNoise').textContent = n ? `Ignore... (${n})` : 'Ignore...';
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
    (lines.length ? `<div style="margin-top:10px"><b>Ignored now</b> <small>(untick to compare it again)</small></div>` + lines.map((l, k) => `<label class="nzRow"><input type="checkbox" data-ex="${k}" checked /><span>${esc(ruleLabel(l).text)}${ruleLabel(l).note ? ` (${esc(ruleLabel(l).note)})` : ''}</span></label>`).join('') : '');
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
    const re = exactRule(state.noise[Number(c.dataset.nz)].key);
    if (!lines.includes(re)) lines.push(re);
  }
  $('noiseDlg').close();
  if (lines.join('\n') === excludeLines().join('\n')) return;
  state.settings.exclude = lines.join('\n');
  saveSettings();
  recompare(false);
}

/** The drawn shape of an IFC element, for compareModels (a snapshot element has its own mesh). */
function ifcShape(side, el) {
  const batch = state.sides[side].parsed?.batch;
  if (!batch || el._src || el.parked) return null;
  const r = batch.getGeometryRangeAt(el.geometryId);
  if (!r || !r.indexCount) return null;
  const i = batch.geometry.index.array.slice(r.indexStart, r.indexStart + r.indexCount);
  for (let k = 0; k < i.length; k++) i[k] -= r.vertexStart;
  return { v: batch.geometry.attributes.position.array.subarray(r.vertexStart * 3, (r.vertexStart + r.vertexCount) * 3), i, off: offOf(el).map((x) => x * 1000), k: 1000 };
}
/** Shapes in a snapshot are rounded and lightened by the add-in by a few mm; another add-in version may do it another way. */
function shapeFloor() {
  const a = state.sides.A.snapRaw, b = state.sides.B.snapRaw;
  return a && b ? (a.addinVersion === b.addinVersion ? 5 : 20) : 2;
}

function recompare(fit) {
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  if (!A || !B) return;
  // shapes are compared with the original meshes: bring them back first
  const raws = [state.sides.A.snapRaw, state.sides.B.snapRaw].filter(Boolean);
  if (raws.some(isPagedOut)) {
    busy(true, 'Comparing...');
    needRaw(raws).then((done) => { try { busy(false); recompare(fit); } finally { done(); } },
      (err) => { busy(false); toast('Compare error: ' + String(err?.message || err), 'error', 12000); });
    return;
  }
  settleRaw();
  const prevGuid = state.primary >= 0 ? state.items[state.primary]?.guid : null;
  const tol = Number($('tolerance').value) || 5;
  const res = compareModels(A.elements, B.elements, { toleranceMm: tol, exclude: excludeRegexes(), skipGeometry: !bothSnapshotsOrIfc(), shapeOf: ifcShape, shapeFloorMm: shapeFloor() });
  state.items = res.items;
  state.params = res.params;
  state.shapesSkipped = res.shapesSkipped;
  state.shapesMissing = res.shapesMissing;
  state.shapesTooBig = res.shapesTooBig;
  state.duplicates = res.duplicates;
  state.noise = isView() ? [] : suggestNoise(res, A.elements, B.elements);
  showNoiseCount();
  A.itemOfElement = new Array(A.elements.length);
  B.itemOfElement = new Array(B.elements.length);
  state.items.forEach((it, i) => {
    if (it.ia >= 0) A.itemOfElement[it.ia] = i;
    if (it.ib >= 0) B.itemOfElement[it.ib] = i;
  });
  state.anchors = pickAnchors(state.items.map((it) => { const e = B.elements[it.ib]; return e ? { ...it, uid: e.uid, lk: e.lk, tf: e.tf } : it; }), 40);
  state.selected.clear();
  groupByModel();
  vis.onNewResults();
  filters.onNewResults();
  section.onResultsChanged();
  state.primary = -1;
  syncMeasures();
  hooks.undoReset?.();
  if (prevGuid) {
    const i = state.items.findIndex((x) => x.guid === prevGuid);
    if (i >= 0) { state.selected.add(i); state.primary = i; }
  }
  fillFilterOptions();
  updateCounts();
  rebuildRows();
  applyVisuals();
  renderLoadMenu();
  renderInspector();
  if (fit) { fitBox(sceneBounds(), 'iso'); refitSoon(); }
  keepOrDropBox();
  hooks.locations?.();
}

let boxFor = null; // the models and the origin that the box on screen belongs to
/** A cut stays where it is when the same model is compared again. For other models it would cut at a chance place, often an empty one. */
function keepOrDropBox() {
  const nameOf = (s) => (s.snapRaw?.team?.length ? s.snapRaw.team.map((t) => t.label).sort().join('|') : s.snapRaw?.model?.title || s.file?.name || '');
  const names = [nameOf(state.sides.A), nameOf(state.sides.B)], origin = sceneOrigin(), was = boxFor;
  boxFor = { names, origin };
  if (!clip.boxOn) return;
  if (was && !clip.box.isEmpty() && was.names.some((n) => names.includes(n))) {
    clip.box.translate(new THREE.Vector3(...origin.map((v, k) => was.origin[k] - v)));
    setSlidersFromBox();
  } else {
    clip.boxOn = false;
    $('boxOn').checked = false;
    clip.boxRot = 0;
    clip.box.makeEmpty();
    state.storeyCut = false;
    showWholeModelButton(false);
  }
  updateClipping();
}

function countByStatus() {
  const c = { added: 0, deleted: 0, mod_geom: 0, replaced: 0, mod_param: 0, unchanged: 0 };
  for (const it of state.items) c[it.status]++;
  return c;
}

/** The model an element is from: a model of the comparison, a linked model of the snapshot, or the model itself. */
function modelOf(el, host) {
  return el.tm || String(el._src?.link || '').split(' : ')[0].replace(/\.rvt$/i, '').trim() || host;
}
/** After a compare: which model every change belongs to, and the table of changes per model (two models or more). */
function groupByModel() {
  dropAutoBox();
  const A = state.sides.A, B = state.sides.B;
  if (!isView() && state.items.length) {
    const host = B.snapRaw?.model?.title || B.file?.name || '';
    for (const it of state.items) it.model = modelOf(it.ib >= 0 ? B.parsed.elements[it.ib] : A.parsed.elements[it.ia], host);
    state.models = countByModel(state.items, B.snapRaw?.scope || B.multi?.map((m) => m.label) || [host]);
  } else state.models = [];
  if (state.models.length < 2) state.models = [];
  if (!state.models.some((m) => m.name === state.modelPick)) state.modelPick = '';
  setModelOff();
  renderByModel();
}
function setModelOff() {
  state.modelOff = state.modelPick ? Uint8Array.from(state.items, (it) => (it.model === state.modelPick ? 0 : 1)) : null;
}
function renderByModel() {
  const on = state.models.length > 1;
  $('byModel').hidden = !on;
  $('groupByModel').hidden = !on;
  if (!on) { if ($('groupBy').value === 'model') $('groupBy').value = ''; $('byModelRows').innerHTML = ''; return; }
  const keys = ['added', 'deleted', 'mod_geom', 'replaced', 'mod_param'];
  const row = (m, name, label, away) => `<tr data-model="${esc(name)}" class="${state.modelPick === name ? 'on' : ''}${away ? ' away' : ''}" tabindex="0" title="${esc(label)}${away ? ' (unloaded)' : ''}: ${fmtNum(m.added)} added, ${fmtNum(m.deleted)} deleted, ${fmtNum(m.mod_geom)} geometry changed, ${fmtNum(m.replaced)} replaced, ${fmtNum(m.mod_param)} parameters changed, ${fmtNum(m.unchanged)} unchanged">
    <td class="nm">${esc(label)}</td>${keys.map((k) => `<td class="${m[k] ? 'c-' + k : 'c-0'}">${fmtNum(m[k])}</td>`).join('')}</tr>`;
  const parked = new Set();
  if (parkSides().some((x) => x.parsed?.parked?.size)) for (const it of state.items) if (itemParked(it)) parked.add(it.model);
  $('byModelRows').innerHTML = row(countByStatus(), '', `All ${state.models.length} models`) + state.models.map((m) => row(m, m.name, m.name, parked.has(m.name))).join('');
}
/** Shows the changes of one model ('' = all): list, counters and locations; the other models turn grey in 3D. */
function setModelPick(name, fit) {
  if (name === state.modelPick) return;
  state.modelPick = name;
  dropAutoBox();
  setModelOff();
  if (state.modelOff) { for (const i of [...state.selected]) if (state.modelOff[i]) state.selected.delete(i); if (!state.selected.has(state.primary)) state.primary = state.selected.size ? [...state.selected][0] : -1; }
  renderByModel();
  updateCounts();
  filters.evaluate();
  toolCtx.onChange();
  if (!fit) return;
  const box = new THREE.Box3(), tmp = new THREE.Box3();
  state.items.forEach((it, i) => { if (!state.modelOff?.[i] && !state.fx.hide[i]) box.union(bboxMmToScene(it.bboxMm, tmp)); });
  if (!name) fitBox(sceneBounds(), 'keep'); else if (!box.isEmpty()) fitBox(box.expandByScalar(1), 'keep');
}
$('byModelRows').addEventListener('click', (e) => { const r = e.target.closest('tr'); if (r) setModelPick(r.dataset.model, true); });
$('byModelRows').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const r = e.target.closest('tr');
  if (!r) return;
  e.preventDefault(); e.stopPropagation();
  setModelPick(r.dataset.model, true);
  [...$('byModelRows').children].find((x) => x.dataset.model === r.dataset.model)?.focus();
});

function updateCounts() {
  const c = state.models.find((m) => m.name === state.modelPick) || countByStatus();
  for (const k of STATUS_ORDER) $(`cnt-${k}`).textContent = fmtNum(c[k]);
  document.querySelectorAll('.stat').forEach((b) => b.classList.toggle('off', !state.filters.has(b.dataset.status)));
}

/** state.storeyLevels: name -> { base, top, cut } in scene metres, see storey-levels.js. */
function computeStoreyLevels() {
  const tmp = new THREE.Box3();
  state.storeyLevels = storeyLevels(state.items.map((it) => {
    bboxMmToScene(it.bboxMm, tmp);
    return { storey: it.storey, cat: it.ifcType, y0: tmp.min.y, y1: tmp.max.y, area: (tmp.max.x - tmp.min.x) * (tmp.max.z - tmp.min.z) };
  }));
}

/** Choosing a storey cuts the model to that storey (Section Box from its floor to the next floor). */
function cutToStorey(name) {
  const lv = name ? state.storeyLevels?.get(name) : null;
  if (!lv) {
    if (parkedCuts?.storey) parkedCuts.box = null;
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
  // Like a plan cut in Dalux: only the top is cut (just under the floor of the next level), everything below stays.
  clip.box.set(new THREE.Vector3(b.min.x - 1, b.min.y - 1, b.min.z - 1), new THREE.Vector3(b.max.x + 1, lv.cut, b.max.z + 1));
  clip.boxOn = true;
  $('boxOn').checked = true;
  state.storeyCut = true;
  setSlidersFromBox();
  updateClipping();
  fitBox(new THREE.Box3(new THREE.Vector3(b.min.x, lv.base, b.min.z), new THREE.Vector3(b.max.x, lv.top, b.max.z)), 'iso');
  toast(`Cut above ${name}. Click "Remove cut" to see the whole model again.`, 'info', 3500);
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

/** Not taken out by a filter or the visibility tree. A changed room is in the list although rooms are not drawn (vistree.js). */
function inList(i) {
  const { fx, visOff } = state;
  return !!fx.reveal?.has(i) || (!fx.out[i] && (!visOff?.[i] || visOff[i] === LIST_ONLY));
}
const hiddenNote = () => { const n = state.hiddenChanges; return n ? `${fmtNum(n)} change${n > 1 ? 's are' : ' is'} hidden by a filter or the visibility tree (Filter menu).` : ''; };
function filteredItemIndexes() {
  const q = $('search').value.trim(), found = finder(q);
  const storey = $('filterStorey').value;
  const cls = $('filterClass').value;
  const out = [];
  state.hiddenChanges = 0;
  for (let i = 0; i < state.items.length; i++) {
    const it = state.items[i];
    if (!isView() && !state.filters.has(it.status)) continue;
    if (state.modelOff && state.modelOff[i]) continue; // another model than the one chosen in the table
    if (storey && it.storey !== storey) continue;
    if (cls && it.ifcType !== cls) continue;
    if (q && !found(it.searchText)) continue;
    if (!inList(i)) { if (it.status !== 'unchanged') state.hiddenChanges++; continue; } // a filter or the visibility tree
    out.push(i);
  }
  return out;
}

// ---------------- reviewed changes (reviewed.js) -----------------
const HIDE_REVIEWED_KEY = 'mc.cmp.hidereviewed';
const reviewed = createReviewed(localStorage);
const reviewKeys = new WeakMap(); // item -> key, made when first needed
function keyOf(it) {
  if (it.status === 'unchanged') return '';
  let k = reviewKeys.get(it);
  if (!k) {
    const a = it.ia >= 0 ? state.sides.A.parsed.elements[it.ia] : null, b = it.ib >= 0 ? state.sides.B.parsed.elements[it.ib] : null;
    const mm = it.geomReasons.length === 1 && it.geomReasons[0] === 'shape' ? it.shapeMm : 0;
    reviewKeys.set(it, k = reviewKey(a, b, mm));
    const old = reviewKeyOld(a, b, mm);
    if (!reviewed.has(k) && reviewed.has(old)) oldTicks.set(k, old); // ticked with a version before 2.14.6
  }
  return k;
}
const oldTicks = new Map(); // key -> the key it was ticked with
const isTicked = (it) => { const k = keyOf(it); return !!k && (reviewed.has(k) || (oldTicks.has(k) && reviewed.has(oldTicks.get(k)))); };
const isReviewed = (i) => isTicked(state.items[i]);
/** Ticks or unticks changes and repaints the list. */
function setReviewed(list, on) {
  const keys = list.map((i) => keyOf(state.items[i])).filter(Boolean);
  if (!on) for (const k of [...keys]) if (oldTicks.has(k)) keys.push(oldTicks.get(k));
  if (!keys.length) return;
  if (!reviewed.set(keys, on)) toast('The ticks could not be saved: the storage of this browser is full. They are kept until the page is closed.', 'warn', 8000);
  rebuildRows();
}
/** The first change after the chosen one that is not reviewed, in the order of the list; starts again at the top. */
function nextUnreviewed(mark) {
  const list = state.rows.filter((r) => r.item !== undefined && state.items[r.item].status !== 'unchanged').map((r) => r.item);
  const at = list.indexOf(state.primary), order = [...list.slice(at + 1), ...list.slice(0, at + 1)];
  if (mark) setReviewed([...state.selected], true);
  const next = order.find((i) => !isReviewed(i));
  if (next === undefined) { const more = hiddenNote(); toast((list.length ? 'Every change in the list is reviewed.' : 'There are no changes in the list.') + (more ? `\n${more}` : ''), more ? 'warn' : 'success', more ? 8000 : undefined); return; }
  selectItems([next], next, { focus: true, scrollList: true });
  if ($('autoJump').checked) jumpToRevit();
}
function updateReviewBar(idx) {
  let all = 0, done = 0;
  for (const i of idx) if (state.items[i].status !== 'unchanged') { all++; if (isReviewed(i)) done++; }
  $('rvCount').textContent = `${fmtNum(done)} / ${fmtNum(all)} done${state.hiddenChanges ? ` · ${fmtNum(state.hiddenChanges)} hidden` : ''}`;
  $('rvCount').title = hiddenNote();
  $('rvBar').style.width = `${all ? (100 * done) / all : 0}%`;
  $('btnRvNext').disabled = $('btnRvDone').disabled = !all;
}

function rebuildRows() {
  let idx = filteredItemIndexes();
  if (!isView()) {
    updateReviewBar(idx);
    if ($('rvHide').checked) idx = idx.filter((i) => state.items[i].status === 'unchanged' || !isReviewed(i));
  }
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

/** What changed in the geometry, in a few words: "Δ 150 mm", "size changed 300 mm", "turned", "shape changed". */
function changeNote(it) {
  if (!hasOldShape(it) || !it.deltaMm) return '';
  const size = `size changed ${fmtNum(it.sizeMm)} mm`;
  if (it.change === 'size') return size;
  if (it.change === 'turned') return 'turned';
  if (it.change) return it.deltaMm.dist >= 1 ? `Δ ${fmtNum(it.deltaMm.dist)} mm${it.change === 'both' ? ', size changed' : ''}` : '';
  return it.geomReasons.length ? 'shape changed' : '';
}
/** What to do when nothing is open: the last work again, or Snapshots. */
function openHtml() {
  const last = window.__mcSnap?.last();
  return `<div class="emptyBtns">${last ? `<button class="btn primary" data-open="last" title="${esc(last.label)}">Open the last one again</button><small>${esc(last.label)}</small>` : ''}<button class="btn${last ? '' : ' primary'}" data-open="snap">Open Snapshots</button><small>for a Revit model</small></div>`;
}
document.addEventListener('click', (e) => {
  const k = e.target.closest?.('[data-open]')?.dataset.open;
  if (k === 'snap') snapMgr.open(); else if (k === 'last') snapMgr.reopen();
});
function renderVisibleRows() {
  const top = listEl.scrollTop;
  const h = listEl.clientHeight;
  const first = Math.max(0, Math.floor(top / ROW_H) - 5);
  const last = Math.min(state.rows.length, Math.ceil((top + h) / ROW_H) + 5);
  if (!state.rows.length) {
    listInner.innerHTML = state.items.length
      ? (!isView() && !$('search').value.trim() && state.items.every((it) => it.status === 'unchanged')
        ? `<div class="empty"><b>No changes.</b><br>The two versions are the same: all ${fmtNum(state.items.length)} elements are unchanged. Click <b>Same</b> above to list them.</div>`
        : !isView() && $('rvHide').checked && filteredItemIndexes().length ? `<div class="empty">Every change here is reviewed. Untick <b>Hide done</b> below to see them.${state.hiddenChanges ? `<br><br>${hiddenNote()}` : ''}</div>`
        : `<div class="empty">No elements match the filters.${!isView() && state.hiddenChanges ? `<br><br>${hiddenNote()}` : ''}</div>`)
      : isView()
        ? `<div class="empty"><b>No model is open.</b>${openHtml()}<br>IFC file: click <b>B</b> at the top, or drop the file on it.</div>`
        : `<div class="empty"><b>Nothing to compare yet.</b>${openHtml()}<br>IFC files: click <b>A</b> (old) and <b>B</b> (new) at the top, or drop the files on them. Then click <b>Compare</b>.</div>`;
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
    const sub = [it.ifcType.replace(/^IFC/, ''), it.storey, changeNote(it), state.visOff?.[row.item] === LIST_ONLY ? 'not drawn in 3D' : '',
      it.status === 'mod_param' || (it.status === 'replaced' && it.changedKeys.length) ? `${it.changedKeys.length} params` : ''].filter(Boolean).join(' · ');
    const cm = cmtBadge(it);
    if (isView()) {
      html += `<div class="li${cls}" data-row="${r}" style="top:${y}px">
      <div class="t"><div class="n">${esc(it.name)}</div><div class="s">${esc([it.tag ? 'ID ' + it.tag : '', sub].filter(Boolean).join(' · '))}</div></div>${cm}</div>`;
      continue;
    }
    const seen = it.status !== 'unchanged' && isReviewed(row.item);
    html += `<div class="li${cls}${seen ? ' seen' : ''}" data-row="${r}" style="top:${y}px">
      <span class="bar" style="background:${st.css}"></span>${it.status === 'unchanged' ? '' : `<label class="rv" title="Reviewed"><input type="checkbox" data-rv="${row.item}"${seen ? ' checked' : ''} aria-label="Reviewed: ${esc(it.name)}" /></label>`}
      <div class="t"><div class="n">${esc(it.name)}</div><div class="s">${esc(sub)}</div></div>${cm}
      <span class="badge" style="background:${st.css}">${esc(st.label)}</span></div>`;
  }
  listInner.innerHTML = html;
}
listEl.addEventListener('scroll', () => requestAnimationFrame(renderVisibleRows));
new ResizeObserver(() => renderVisibleRows()).observe(listEl);

listInner.addEventListener('change', (e) => {
  if (e.target.dataset.rv === undefined) return;
  const i = Number(e.target.dataset.rv);
  setReviewed(state.selected.size > 1 && state.selected.has(i) ? [...state.selected] : [i], e.target.checked); // one tick for everything selected
});
listInner.addEventListener('click', (e) => {
  if (e.target.closest('.rv')) return;
  const rowEl = e.target.closest('.li[data-row]');
  if (!rowEl) return;
  showDetails();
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
  if (e.target.closest('.rv')) return;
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
/** The user clicked an element: its details are what they want to see, not the Summary. */
function showDetails() { if (state.rightTab !== 'detail') document.querySelector('#right .tabs [data-tab="detail"]')?.click(); }
function selectItems(list, primary, opt = {}) {
  state.cmtPlace = null;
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

// ---------------- a clicked change: Section Box around it -----------------
const FOCUS_MAX = 40; // more elements than this are shown the usual way
const AUTOBOX_KEY = 'mc.cmp.autobox';
let autoBox = null; // the box made for the last clicked change
const isAutoBox = () => !!autoBox && clip.boxOn && clip.box.equals(autoBox);
/** A click on a change (list, Prev / Next): tight Section Box around its old and new shape, everything around it grey. */
function focusChange() {
  const el = selectionBox();
  if (el.isEmpty()) return false;
  state.focusOn = true;
  const s = el.getSize(new THREE.Vector3()), size = Math.max(s.x, s.y, s.z);
  // a box the user made (Cut menu, Show in Web) stays as long as the element is in it
  const own = clip.boxOn && !clip.box.isEmpty() && !isAutoBox() && !state.storeyCut && webBoxBounds().containsBox(el);
  if ($('autoBox').checked && !own) {
    const t = turnedBox(selectedItems()), room = t ? Math.max(...t.box.getSize(new THREE.Vector3()).toArray()) : size;
    autoBox = (t ? t.box : el.clone()).expandByScalar(Math.max(0.1 * room, Math.min(1, Math.max(0.4, 0.4 * room))));
    setWebBox(autoBox.clone(), t ? t.rot : 0);
  }
  fitBox(el.expandByScalar(0.15 * size + 0.1), 'keep', 0.3);
  return true;
}
/** Takes away the box of a clicked change (not a box the user made). */
function dropAutoBox() {
  if (isAutoBox()) {
    clip.boxOn = false;
    $('boxOn').checked = false;
    updateClipping();
    showWholeModelButton(false);
  }
  autoBox = null;
  state.focusOn = false;
}

function afterSelectionChange(opt) {
  if (!state.selected.size) state.focusOn = false;
  const focused = opt.focus && !opt.plain && !isView() && state.selected.size && state.selected.size <= FOCUS_MAX && focusChange();
  if (opt.focus && !focused) dropAutoBox();
  if (opt.place) state.focusOn = !isView() && state.selected.size > 0; // a location: status colours, the rest grey, as for a clicked change
  paintFocusKey();
  applyVisuals();
  renderVisibleRows();
  updateNavPos();
  if (state.rightTab === 'detail') renderInspector();
  if ($('commentsPanel').style.display !== 'none') renderCommentsPanel();
  if (opt.scrollList) scrollRowIntoView(rowOfItem(state.primary));
  if (opt.focus && !focused && state.selected.size) fitBox(selectionBox().expandByScalar(1.5));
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
  renderInspectorBody();
  const it = state.rightTab !== 'summary' && state.primary >= 0 ? state.items[state.primary] : null;
  if (it && state.visOff?.[state.primary] === LIST_ONLY) $('inspector').insertAdjacentHTML('afterbegin', '<div class="jumpResult info parkNote"><span>Rooms are not drawn in 3D. To see them, open Filter above the list and switch on Rooms.</span></div>');
  if (!it || !itemParked(it)) return;
  const part = partOf(state.sides[it.status === 'deleted' ? 'A' : 'B'].parsed.elements[it.status === 'deleted' ? it.ia : it.ib]);
  $('inspector').insertAdjacentHTML('afterbegin', `<div class="jumpResult info parkNote"><span>${esc(partName(part))} is unloaded: only the outline of this element is shown.</span><button class="btn small" data-reload="${esc(part)}">Reload</button></div>`);
}
$('inspector').addEventListener('click', (e) => { const b = e.target.closest('[data-reload]'); if (b) setParked(b.dataset.reload, false); });
function renderInspectorBody() {
  const box = $('inspector');
  if (state.rightTab === 'summary') {
    box.innerHTML = renderSummary();
    return;
  }
  const place = state.primary < 0 && state.cmtPlace && state.cmtPlace === state.cmtOpen ? comments.threads().find((x) => x.id === state.cmtPlace) : null;
  if (place) {
    box.innerHTML = `<div class="card" id="cmtCard"><h4>Issue</h4>${issues.detailHtml(place, { tab: state.cmtTab })}</div>`;
    issues.bindDetail($('cmtCard'), place, { rerender: (tab) => { state.cmtTab = tab; renderInspector(); }, onDeleted: () => { state.cmtOpen = state.cmtPlace = null; } });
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
    <tr${sizeText(ea, A, it) !== sizeText(eb, B, it) ? ' class="chg"' : ''}><td class="k">Box size (mm)</td><td>${sizeText(ea, A, it)}</td><td>${sizeText(eb, B, it)}</td></tr>
    ${it.shapeMm ? `<tr class="chg"><td class="k">Shape</td><td colspan="2">changed by up to about ${fmtNum(it.shapeMm)} mm</td></tr>` : ''}` : '';

  const stays = it.change === 'size' || it.change === 'turned'; // its centre moved only because it got longer
  const delta = stays ? `<div>Change</div><div>${esc(changeNote(it))}, same place</div>` : it.deltaMm ? `<div>Offset</div><div class="mono">ΔX ${fmtNum(it.deltaMm.x)} · ΔY ${fmtNum(it.deltaMm.y)} · ΔZ ${fmtNum(it.deltaMm.z)} (${fmtNum(it.deltaMm.dist)} mm)</div>` : '';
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
        ${it.oldGuid ? `<div>Was</div><div>deleted and drawn again<br><span class="mono">${esc(it.oldTag || it.oldGuid)}</span></div>` : ''}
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
        <div>Size (mm)</div><div class="mono">${sizeText(el, state.sides.B.parsed, it)}</div>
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

/** Size of an element: along the axes of the file, or along the building when that is turned (it = its item). */
function sizeText(el, parsed, it) {
  const b = el.bboxMm, rot = turnOf([it]), rect = turnedRect(rot);
  const q = rot && addShape(parsed, el, rect) ? rect.get() : null;
  if (!q) return `${fmtNum(b[3] - b[0])} × ${fmtNum(b[4] - b[1])} × ${fmtNum(b[5] - b[2])}`;
  return `<span title="Measured along the building, which is turned ${fmtNum(rot * 180 / Math.PI, 1)}° in this file">${fmtNum(q.dx * 1000)} × ${fmtNum(q.dy * 1000)} × ${fmtNum(b[5] - b[2])}</span>`;
}

function paramValues(k, ea, eb) { return [paramOf(ea, k) ?? '—', paramOf(eb, k) ?? '—']; }

function renderParamTable(it, ea, eb) {
  const changed = new Set(it.changedKeys);
  const keys = new Set([...Object.keys(ea?.props || {}), ...Object.keys(eb?.props || {})]);
  const rows = [];
  for (const k of ['Name', 'IfcClass']) if (changed.has(k)) rows.push([k, ...paramValues(k, ea, eb), true]);
  const first = new Set(rows.map((r) => r[0]));
  if (changed.has('Storey')) keys.add('Storey');
  const sorted = [...keys].filter((k) => !first.has(k)).sort((a, b) => (changed.has(b) - changed.has(a)) || a.localeCompare(b));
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
    if (!byStorey.has(it.storey)) byStorey.set(it.storey, { added: 0, deleted: 0, mod_geom: 0, replaced: 0, mod_param: 0 });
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
      <div>Tolerance</div><div>${$('tolerance').value} mm</div>
    </div>${warnCoord}${dup}</div>
    <div class="card"><h4>By status</h4><div class="kv">
      ${STATUS_ORDER.map((s) => `<div>${STATUS[s].label}</div><div><b>${fmtNum(c[s])}</b></div>`).join('')}
    </div></div>
    ${state.models.length ? `<div class="card"><h4>Changes by model</h4><table class="params byModelSum">
      <tr><th>Model</th><th>+</th><th>−</th><th>Geom</th><th title="Replaced">Repl</th><th>Param</th></tr>
      ${state.models.map((m) => `<tr><td class="k">${esc(m.name)}</td><td>${fmtNum(m.added)}</td><td>${fmtNum(m.deleted)}</td><td>${fmtNum(m.mod_geom)}</td><td>${fmtNum(m.replaced)}</td><td>${fmtNum(m.mod_param)}</td></tr>`).join('')}
    </table></div>` : ''}
    <div class="card"><h4>Changes by storey</h4><table class="params">
      <tr><th>Storey</th><th>+</th><th>−</th><th>Geom</th><th title="Replaced">Repl</th><th>Param</th></tr>
      ${[...byStorey.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([k, v]) =>
        `<tr><td class="k">${esc(k)}</td><td>${v.added}</td><td>${v.deleted}</td><td>${v.mod_geom}</td><td>${v.replaced}</td><td>${v.mod_param}</td></tr>`).join('')}
    </table></div>
    <div class="card"><h4>Changes by IFC class</h4><table class="params">
      ${[...byClass.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${v}</td></tr>`).join('')}
    </table></div>`;
}

document.querySelectorAll('#right .tabs button').forEach((b) => b.addEventListener('click', () => { // not the tabs of the left panel
  state.rightTab = b.dataset.tab;
  document.querySelectorAll('#right .tabs button').forEach((x) => x.classList.toggle('on', x === b));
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
    status: it.status === 'replaced' ? 'mod_geom' : it.status, // the add-in knows no "replaced": it colours it like a changed shape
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
 * the "Section Box" button would make (elements + padding, along the axes or along a turned building).
 */
function jumpSection(list) {
  const sel = new THREE.Box3(), tmp = new THREE.Box3();
  for (const it of list) placesOf(it, sel, tmp);
  // the tight box of a clicked change is for the screen; Revit gets the padding from Settings
  if (clip.boxOn && !clip.box.isEmpty() && !isAutoBox() && webBoxBounds().intersectsBox(sel)) return sceneBoxToSection(clip.box, clip.boxRot);
  if (sel.isEmpty()) return null;
  const t = turnedBox(list);
  if (t) return sceneBoxToSection(t.box.expandByScalar(padMetres()), t.rot);
  return sceneBoxToSection(sel.expandByScalar(padMetres()), 0);
}

/** The way the web looks at the model (IFC axes), so Revit shows it from the same side. */
function viewDirection(cam = camera) {
  cam.updateMatrixWorld(); // the camera may have been moved since the last frame (issue view)
  const e = cam.matrixWorld.elements, v = (x, y, z) => ({ x, y: -z, z: y });
  return { forward: v(-e[8], -e[9], -e[10]), up: v(e[4], e[5], e[6]) };
}
/** Jump of an issue without an element, or whose element is not in this model: the Section Box of the issue. */
function jumpToIssue(c) {
  if (!state.items.length) { toast('Open the model of this issue first, so its place in Revit can be found.', 'warn', 6000); return; }
  const v = readView(c.view), b = v?.box;
  if (!b) { toast('This issue has no element in the open model and no Section Box to jump to.', 'warn', 6000); return; }
  // from the issue itself, not from the page: the page keeps its own view when nothing of the issue is in the open model
  const box = new THREE.Box3().setFromPoints([section.sceneFromMm(b.min), section.sceneFromMm(b.max)]);
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), r = b.rot, w = Math.abs(half.x * Math.cos(r)) + Math.abs(half.z * Math.sin(r)), d = Math.abs(half.x * Math.sin(r)) + Math.abs(half.z * Math.cos(r));
  const m = sceneToMm(box.getCenter(new THREE.Vector3())), k = 1000;
  const bboxMm = { minX: m.x - w * k, minY: m.y - d * k, minZ: m.z - half.y * k, maxX: m.x + w * k, maxY: m.y + d * k, maxZ: m.z + half.y * k };
  const eye = camera.clone();
  eye.position.copy(section.sceneFromMm(v.camera)); eye.up.set(0, 1, 0); eye.lookAt(section.sceneFromMm(v.target)); eye.updateMatrixWorld();
  jumpToRevit({ items: [{ name: c.target?.name || 'Issue', foreign: true, status: null, bboxMm }], section: sceneBoxToSection(box, r), view: viewDirection(eye) });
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
    view: place?.view || viewDirection(),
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
  const changed = state.items.filter((x) => x.status === 'added' || hasOldShape(x) || x.status === 'mod_param');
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
/** Name of the project of the open snapshot; '' for IFC files. */
function openProject() { return String((state.sides.B.snapRaw || state.sides.A.snapRaw)?.model?.projectLabel || ''); }
function exportExcel() {
  if (!state.items.length) {
    toast('Nothing to export yet.', 'warn');
    return;
  }
  const A = state.sides.A.parsed;
  const B = state.sides.B.parsed;
  const head = ['Status', 'What changed', 'Name', 'GlobalId', 'ElementId', 'IFC class', 'Type', 'Storey', 'Grid', 'ΔX (mm)', 'ΔY (mm)', 'ΔZ (mm)', 'Offset (mm)',
    'Volume A (m³)', 'Volume B (m³)', 'Changed params count', 'Changed params', 'Centre X (mm)', 'Centre Y (mm)', 'Centre Z (mm)', 'Issues', 'Reviewed'];
  const rows1 = [head];
  const rows2 = [['GlobalId', 'ElementId', 'Name', 'Status', 'Parameter', 'Value A (old)', 'Value B (new)']];
  const order = state.items.map((_, i) => i).filter((i) => state.items[i].status !== 'unchanged' && inList(i));
  for (const i of order) {
    const it = state.items[i];
    const ea = it.ia >= 0 ? A.elements[it.ia] : null;
    const eb = it.ib >= 0 ? B.elements[it.ib] : null;
    const bb = it.bboxMm;
    rows1.push([
      STATUS[it.status].label, locations.changeText(it).replace(/\n/g, '; '), it.name, it.guid, it.tag ? Number(it.tag) || it.tag : '', it.ifcType, (eb || ea).props.Type || '', it.storey, locations.gridOfBox(it.bboxMm),
      ...['x', 'y', 'z', 'dist'].map((k) => (!it.deltaMm ? '' : it.change === 'size' || it.change === 'turned' ? 0 : Math.round(it.deltaMm[k]))),
      ea ? ea.volume : '', eb ? eb.volume : '', it.changedKeys.length, it.changedKeys.slice(0, 12).join('; '),
      Math.round((bb[0] + bb[3]) / 2), Math.round((bb[1] + bb[4]) / 2), Math.round((bb[2] + bb[5]) / 2),
      commentText(it), isTicked(it) ? 'Yes' : '', ...(state.models.length ? [it.model] : [])
    ]);
    if (ea && eb) {
      for (const k of it.changedKeys) {
        const [va, vb] = paramValues(k, ea, eb);
        rows2.push([it.guid, it.tag, it.name, STATUS[it.status].label, k, va, vb]);
      }
    }
  }
  // the counts are those of the sheet "Changes"; what a filter or the tree keeps out of it is counted next to them
  const listed = new Set(order), all = countByStatus(), left = {}, byModelLeft = new Map();
  state.items.forEach((it, i) => {
    if (it.status === 'unchanged' || listed.has(i)) return;
    const m = byModelLeft.get(it.model) || {};
    byModelLeft.set(it.model, m);
    for (const o of [left, m]) o[it.status] = (o[it.status] || 0) + 1;
  });
  const anyLeft = order.length < state.items.length - all.unchanged;
  const rows0 = [
    ['Model Compare: change report'],
    ['Date', new Date().toLocaleString('en-GB')],
    ...(openProject() ? [['Project', openProject()]] : []),
    ['A (old)', sideName('A')],
    ['B (new)', sideName('B')],
    ['Tolerance (mm)', Number($('tolerance').value)],
    [],
    ['Status', 'Count', ...(anyLeft ? ['Hidden by a filter or the visibility tree, not in this file'] : [])],
    ...STATUS_ORDER.map((s) => [STATUS[s].label, all[s] - (left[s] || 0), ...(anyLeft ? [left[s] || 0] : [])]),
    ...(state.models.length ? [[], ['Model', ...STATUS_ORDER.map((s) => STATUS[s].label)], ...state.models.map((m) => [m.name, ...STATUS_ORDER.map((s) => m[s] - (byModelLeft.get(m.name)?.[s] || 0))])] : [])
  ];
  if (state.models.length) rows1[0].push('Model');
  const blob = buildXlsx([
    { name: 'Summary', rows: rows0, widths: [state.models.length ? 44 : 22, state.models.length ? 18 : 40, 14, 14, 18, 12] },
    { name: 'Changes', rows: rows1, widths: [18, 44, 50, 25, 11, 22, 40, 18, 9, 9, 9, 12, 12, 12, 10, 60, 13, 13, 11, 11, 60, 10, 40], freeze: true, filter: true },
    { name: 'Parameter details', rows: rows2, widths: [25, 11, 50, 14, 45, 35, 35], freeze: true, filter: true },
    { name: 'Issues', rows: issueRows(comments.threads()), widths: [6, 40, 10, 18, 11, 18, 16, 50, 40, 22, 11, 26, 16, 24, 60], freeze: true, filter: true }
  ]);
  const a = document.createElement('a');
  const stamp = fileStamp();
  a.href = URL.createObjectURL(blob);
  a.download = `Model_Compare_${baseName(state.sides.B.snapRaw?.model?.title || state.sides.B.file?.name)}_${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  toast(`Excel report with ${fmtNum(order.length)} change${order.length === 1 ? '' : 's'} saved to your Downloads folder: ${a.download}`, 'success', 6000);
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// =====================================================================================
// section tool, filters, context menu, box select, saved views
// =====================================================================================
/** The project of the open model, for the filters that are on; '' = not known (IFC files, old snapshots). */
function projectKey() { return String((state.sides.B.snapRaw || state.sides.A.snapRaw)?.model?.projectKey || ''); }
const toolCtx = {
  scene, camera, renderer, controls, clip, state, $, toast, fmtNum, esc, STATUS, MAX_JUMP_ITEMS,
  redraw, updateClipping, sceneBounds, isIgnored, inList: (i) => inList(i),
  onIgnoreChange: () => applyVisuals(), onRemoveBtn: () => placeToast(),
  onBoxEdited: () => setSlidersFromBox(), sceneOrigin, sceneToMm, bboxMmToScene, itemDrawn, selectItems, bridgeFetch, turnedBox, projectKey, isAutoBox: () => isAutoBox(),
  cutsParked: () => !!parkedCuts, isolateEnded: () => restoreCuts(),
  onChange: () => { rebuildRows(); applyVisuals(); renderInspector(); hooks.locations?.(); hooks.undoSchedule?.(); }
};
const section = createSection(toolCtx);
toolCtx.afterEvaluate = (fx) => {
  vis.applyTo(fx);
  const off = state.modelOff;
  if (off && off.length === fx.ghost.length) for (let i = 0; i < off.length; i++) if (off[i] && !fx.hide[i]) fx.ghost[i] = 1;
};
const filters = createFilters(toolCtx);
// visibility tree (Filter menu): model > discipline > category > type, levels; eyes + Only, presets
const vis = createVisTree({
  state, $, esc, fmtNum, toast, cutToStorey,
  storeyOrder: (a, b) => {
    const lv = state.storeyLevels;
    const la = lv?.get(a), lb = lv?.get(b);
    if (la && lb) return la.base - lb.base;
    return String(a).localeCompare(String(b), 'en', { numeric: true });
  },
  onChange: (fit) => {
    filters.endReveal();
    filters.evaluate();
    toolCtx.onChange();
    if (fit) fitVisible();
  }
});
toolCtx.resetTree = () => vis.reset(true);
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
  commentText, sideName, openProject, showWhole: () => showWholeModelButton(true),
  beforeSnapshot: (w, h) => section.flushCaps(w, h)
});
hooks.caps = section.scheduleCaps;
hooks.locations = () => locations.build();
$('btnPdf').addEventListener('click', () => locations.exportPdf());
hooks.clipChanged = () => { section.updateRemoveBtn(); section.scheduleCaps(); hooks.markers?.(); };
hooks.afterRender = () => { measure.place(); section.updateOverlay(); placePickMenu(); };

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
  if (group === 'isolate') { (key === 'this' ? showOnly : showOnlyAll)(pickTargets(key)); hidePickMenu(); return; }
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
    else if (k === 'isolate') showOnly(sel);
    else if (k === 'hideType') filters.hideItems(filters.itemsWhere('type', typeName));
    else if (k === 'hideClass') filters.hideItems(filters.itemsWhere('ifcType', cls));
    else if (k === 'isoType') showOnlyAll(filters.itemsWhere('type', typeName));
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
  const at = { clientX: e.clientX, clientY: e.clientY };
  const show = (up) => {
    if (rightDownAt && Math.hypot(up.clientX - rightDownAt[0], up.clientY - rightDownAt[1]) > 5) return; // that was a pan
    const hit = pick(at);
    showMenu(at.clientX, at.clientY, hit ? hit.item : null);
  };
  if (e.buttons & 2) window.addEventListener('pointerup', show, { once: true, capture: true }); // some systems ask for the menu when the button goes down
  else show(e);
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
window.addEventListener('pointercancel', () => { if (boxSel) { boxSel = null; controls.enabled = true; rubber.style.display = 'none'; } });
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
    statuses: [...state.filters], replaced: 1,
    opacity: state.opacity,
    filters: filters.serialize()
  };
}
$('viewSel').addEventListener('change', () => {
  const v = loadViews()[Number($('viewSel').value)];
  if (v) applyView(v);
});
function applyView(saved) {
  const v = readView(saved);
  if (!v || !state.items.length) return;
  state.filters = new Set(v.statuses || [...state.filters]);
  if (!v.replaced && state.filters.has('added') && state.filters.has('deleted')) state.filters.add('replaced'); // saved before that status existed
  state.opacity = v.opacity ?? state.opacity;
  $('opacity').value = String(Math.round(state.opacity * 100));
  updateCounts();
  filters.restore(v.filters);
  parkedCuts = saved.parked || null; // the view brings its own cuts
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
let guidTwice = new Map();     // guid -> indexes, for a guid that two items have (a link placed twice, one of them removed)
const linkOf = (it) => state.sides[it.ib >= 0 ? 'B' : 'A'].parsed?.elements[it.ib >= 0 ? it.ib : it.ia]?.lk || '';
/** @param link UniqueId of the link placement, when the issue knows it */
function itemOfGuid(guid, link = '') {
  if (guidToItemFor !== state.items) {
    guidToItem = new Map(); guidTwice = new Map();
    state.items.forEach((it, i) => {
      if (guidToItem.has(it.guid)) guidTwice.set(it.guid, [...(guidTwice.get(it.guid) || [guidToItem.get(it.guid)]), i]);
      guidToItem.set(it.guid, i);
    });
    // the GUID it had in the old version: drawn again, or a link placement that has another GUID now
    state.items.forEach((it, i) => { const old = it.oldGuid || it.guidA; if (old && !guidToItem.has(old)) guidToItem.set(old, i); });
    guidToItemFor = state.items;
  }
  const same = link ? guidTwice.get(guid)?.find((i) => linkOf(state.items[i]) === link) : undefined;
  return same ?? guidToItem.get(guid);
}
function cmtBadge(it) {
  const old = it.oldGuid || it.guidA, x = cmtIndex.get(it.guid) || (old && cmtIndex.get(old)); // issues made before it was drawn again
  if (!x) return '';
  return `<span class="cm mcc-badge${x.open ? '' : ' done'}" title="${x.total} issue(s), ${x.open} active">💬${x.open || x.total}</span>`;
}
function issuesOf(it) {
  const old = it.oldGuid || it.guidA, list = [...new Set([...comments.forGuid(it.guid), ...(old ? comments.forGuid(old) : [])])];
  // two placements of one link with the same GUID: each has its own issues
  return guidTwice.has(it.guid) ? list.filter((c) => !c.target.link || !linkOf(it) || c.target.link === linkOf(it)) : list;
}
function commentText(it) { return threadsText(issuesOf(it)); }
function modelName() { return (isView() ? state.sides.B.file?.name : state.sides.B.file?.name || state.sides.A.file?.name) || ''; }
/** Project and model of the open snapshot, so the Project window knows where an issue belongs (nothing for an IFC). */
function projectOfOpen() {
  const m = (state.sides.B.snapRaw || state.sides.A.snapRaw)?.model;
  return m?.projectKey ? { project: m.projectKey, modelKey: String(m.modelKey || '').replace(/^(team|scope):/, '') } : {};
}
function targetOf(it) {
  const link = linkOf(it);
  return { kind: 'element', mode: state.mode, guid: it.guid, ...(link ? { link } : null), name: it.name, ifcType: it.ifcType, tag: it.tag || '', storey: it.storey, model: modelName(), ...projectOfOpen() };
}
/** Picture of the 3D view for an issue (JPEG, at most 960 px wide). */
function snapshotForIssue() {
  hidePickMenu();
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const w = Math.min(960, src.width), h = Math.round(src.height * w / src.width);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c2 = cv.getContext('2d');
  c2.drawImage(src, 0, 0, w, h);
  measure.paint(c2, w / (src.clientWidth || w));
  return cv.toDataURL('image/jpeg', 0.72);
}
function issueContext() {
  if (!state.items.length) { toast('Open a model first.', 'warn'); return null; }
  const sel = state.primary >= 0 ? state.items[state.primary] : null;
  return { target: sel ? targetOf(sel) : { kind: 'view', mode: state.mode, model: modelName(), ...projectOfOpen() }, view: captureView() };
}
/** Something of the model is in the picture (inside the Section Box and the cuts too). */
function sceneShowsSomething(only = null) {
  camera.updateMatrixWorld();
  const seen = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const b = new THREE.Box3();
  const inPicture = (i) => { bboxMmToScene(state.items[i].bboxMm, b); return seen.intersectsBox(b) && (!clip.planes.length || section.boxTouchesRegion(b)); };
  if (only) return only.some(inPicture);
  for (let i = 0; i < state.items.length; i++) if (itemDrawn(i) && inPicture(i)) return true;
  return false;
}
/**
 * Shows an issue in 3D, also one made in Clash. Never leaves an empty screen: when its view shows nothing of the open model,
 * the page goes to its element, and without one the view stays as it was.
 * @returns 'element' | 'view' | '' (nothing of it is in the open model)
 */
function showIssue(c, quiet = false) {
  const t = c.target || {}, view = readView(c.view);
  const say = (m) => { if (!quiet) toast(m, 'warn', 7000); };
  if (!state.items.length) { say(`Open the model of this issue first${t.model ? `: ${t.model}` : ''}. ${window.__mcSnap?.last() ? 'Click "Open the last one again" or Snapshots.' : 'Click Snapshots.'}`); return ''; }
  const found = [...new Set([t.guid, t.guid2].map((g) => (g == null ? undefined : itemOfGuid(g, t.link))).filter((i) => i !== undefined))];
  const before = { ...captureView(), parked: parkedCuts };
  if (view) applyView(view);
  if (found.length) {
    state.cmtOpen = c.id;
    if (found.some((i) => state.fx.hide[i] || state.fx.ghost[i])) { // an issue is about something that must be seen
      filters.reveal(found);
      say('What this issue is about is hidden by a filter or the visibility tree. It is shown now; your filters stay as they are.');
    }
    selectItems(found, found[0], { focus: !view });
    if (view && !sceneShowsSomething(found)) { // the element is somewhere else in this version
      clip.boxOn = false;
      $('boxOn').checked = false;
      section.restore([]);
      selectItems(found, found[0], { focus: true });
    }
    if (state.rightTab !== 'detail') document.querySelector('#right .tabs [data-tab="detail"]')?.click();
    return 'element';
  }
  const named = t.guid != null, away = `"${t.name || t.guid}" is not in the model that is open now.`;
  if (view && !sceneShowsSomething()) {
    if (view.filters || view.statuses) applyView({ ...view, filters: before.filters, statuses: before.statuses }); // its filters are about another model
    if (!sceneShowsSomething()) {
      applyView(before);
      say(`${named ? away : 'This issue is not in the model that is open now.'} Open ${t.model || 'its model'} to see it in 3D.`);
      return '';
    }
  }
  if (!view) { say(named ? away : 'This issue has no 3D view.'); return ''; }
  if (named) say(`${away} Showing its place.`);
  // no element to select: the issue itself is shown in Details, so it can be read and closed
  selectItems([], -1);
  state.cmtOpen = state.cmtPlace = c.id;
  if (state.rightTab !== 'detail') document.querySelector('#right .tabs [data-tab="detail"]')?.click(); else renderInspector();
  return 'view';
}
function goToComment(c, quiet = false) { return showIssue(c, quiet) === 'element'; }
function commentsCardHtml(it) {
  const list = issuesOf(it);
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
  const c = issuesOf(it).find((x) => x.id === state.cmtOpen);
  if (c) issues.bindDetail(card, c, { rerender: (tab) => { state.cmtTab = tab; renderInspector(); }, onDeleted: () => { state.cmtOpen = null; } });
}
function renderCommentsPanel() {
  const all = comments.threads();
  const active = all.filter((c) => c.status !== 'closed').length; // also resolved ones: somebody has to approve them
  $('cmtCount').innerHTML = active ? `<span class="mcc-badge" title="Issues that are not closed">${active}</span>` : '';
  if ($('commentsPanel').style.display === 'none') return;
  $('cmtBar').innerHTML = barHtml(comments);
  bindBar($('cmtBar'), comments);
  const f = $('cmtFilter').value, who = $('cmtWho').value;
  const list = issues.filtered(all, {
    st: f === 'all' ? ['active', 'resolved', 'closed'] : f === 'open' ? ['active', 'resolved'] : [f],
    who: who === 'me' ? comments.user() || '\u0000' : '', by: who === 'by' ? comments.user() || '\u0000' : '', due: who === 'late' ? 'late' : '', q: $('cmtSearch').value
  });
  const cur = state.primary >= 0 ? state.items[state.primary]?.guid : null;
  $('cmtList').innerHTML = (state.items.length || !all.length ? '' : `<div class="empty">No model is open, so an issue cannot be shown in 3D.${openHtml()}</div>`) + (list.length ? list.map((c) => itemHtml(c, c.id === state.cmtOpen || (cur && c.target?.guid === cur))).join('')
    : `<div class="empty">${all.length ? 'No issues match.' : 'No issues yet. Select an element and click <b>+ New issue</b>. Choose the shared folder to see the team\'s issues.'}</div>`);
  $('cmtList').querySelectorAll('.mcc-item').forEach((el) => el.addEventListener('click', () => {
    const c = comments.threads().find((x) => x.id === el.dataset.id);
    if (!c) return;
    state.cmtTab = 'shot';
    if (!showIssue(c)) issues.openTable(c.id);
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
  onView: (c) => !!showIssue(c),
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
    const ifcs = [...e.dataTransfer.files].filter((f) => /\.ifc$/i.test(f.name));
    if (ifcs.length > 1 && !isView()) openIfcScope(side, ifcs);
    else chooseFile(side, e.dataTransfer.files[0]);
  });
}

// ---------------- several IFC files: old and new, paired by name -----------------
const ifcSet = { A: [], B: [], rows: [] }; // files, rows: [{ a, b, on }] indexes
function pairIfc() { ifcSet.rows = pairFiles(ifcSet.A.map((f) => f.name), ifcSet.B.map((f) => f.name)).map((p) => ({ ...p, on: true })); renderIfcScope(); }
const ifcReady = () => ifcSet.rows.filter((r) => r.on && r.a >= 0 && r.b >= 0);
function renderIfcScope() {
  const opt = (side, cur) => `<option value="-1">(no ${side === 'A' ? 'old' : 'new'} file)</option>` + ifcSet[side].map((f, i) => `<option value="${i}"${i === cur ? ' selected' : ''}>${esc(f.name)}</option>`).join('');
  $('ifcRows').innerHTML = ifcSet.rows.length ? `<table class="ifcT"><tr><th></th><th>Old file</th><th>New file</th></tr>${ifcSet.rows.map((r, k) => {
    const ok = r.a >= 0 && r.b >= 0;
    return `<tr class="${ok ? '' : 'off'}"><td><input type="checkbox" data-k="${k}" aria-label="Compare this pair"${ok && r.on ? ' checked' : ''}${ok ? '' : ' disabled'}></td><td><select data-k="${k}" data-s="a" aria-label="Old file">${opt('A', r.a)}</select></td><td><select data-k="${k}" data-s="b" aria-label="New file">${opt('B', r.b)}</select></td></tr>`;
  }).join('')}</table>` : '<div class="empty">Choose the old files and the new files. They are paired by name; ARC is never paired with MEP.</div>';
  const n = ifcReady().length, alone = ifcSet.rows.filter((r) => r.a < 0 || r.b < 0).length;
  $('ifcInfo').textContent = alone && ifcSet.A.length && ifcSet.B.length ? `${alone} file${alone > 1 ? 's have' : ' has'} no partner and will not be compared. Choose one in its row.` : '';
  $('ifcGo').disabled = !n;
  $('ifcGo').textContent = n > 1 ? `Compare ${n} models` : 'Compare';
}
function openIfcScope(side, files) {
  ifcSet.A = []; ifcSet.B = [];
  if (side) ifcSet[side] = files;
  pairIfc();
  closeMenus();
  $('ifcScope').showModal();
}
$('btnIfcScope').addEventListener('click', () => openIfcScope());
for (const side of ['A', 'B']) {
  $(`ifcPick${side}`).addEventListener('click', () => $(`ifcFiles${side}`).click());
  $(`ifcFiles${side}`).addEventListener('change', (e) => { ifcSet[side] = [...e.target.files].filter((f) => /\.ifc$/i.test(f.name)); e.target.value = ''; pairIfc(); });
}
$('ifcRows').addEventListener('change', (e) => {
  const t = e.target, r = ifcSet.rows[Number(t.dataset.k)];
  if (!r) return;
  if (t.type === 'checkbox') r.on = t.checked;
  else {
    const v = Number(t.value), s = t.dataset.s;
    if (v >= 0) for (const x of ifcSet.rows) if (x !== r && x[s] === v) x[s] = -1; // one file, one row
    r[s] = v; r.on = true;
    ifcSet.rows = ifcSet.rows.filter((x) => x.a >= 0 || x.b >= 0);
    for (const [k, set] of [['a', 'A'], ['b', 'B']]) ifcSet[set].forEach((_, i) => { if (!ifcSet.rows.some((x) => x[k] === i)) ifcSet.rows.push({ a: -1, b: -1, on: true, [k]: i }); });
  }
  renderIfcScope();
});
$('ifcCancel').addEventListener('click', () => $('ifcScope').close());
$('ifcGo').addEventListener('click', () => {
  const used = new Set();
  const pairs = ifcReady().map((r) => ({ label: labelOf(ifcSet.B[r.b].name, used), a: ifcSet.A[r.a], b: ifcSet.B[r.b] }));
  $('ifcScope').close();
  if (pairs.length) chooseIfcPairs(pairs);
});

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
  chooseScope,
  onTeamNew: (n, label) => {
    const b = $('btnSnap');
    b.textContent = n ? `Snapshots (${n} new)` : 'Snapshots';
    b.title = n ? `${n} model${n === 1 ? ' has' : 's have'} a newer snapshot than your Team view of ${label}` : 'Revit snapshots: compare versions of a (cloud) model without exporting IFC';
  },
  runCompare: () => runCompare(),
  onPaint: () => placeToast(),
  onLast: () => { if (!state.items.length) renderVisibleRows(); },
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
$('btnRvDone').addEventListener('click', () => nextUnreviewed(true));
$('btnRvNext').addEventListener('click', () => nextUnreviewed(false));
$('rvHide').checked = localStorage.getItem(HIDE_REVIEWED_KEY) === '1';
$('rvHide').addEventListener('change', (e) => { try { localStorage.setItem(HIDE_REVIEWED_KEY, e.target.checked ? '1' : '0'); } catch (_) { /* ignore */ } rebuildRows(); });
window.addEventListener('storage', (e) => { if (e.key === reviewed.storageKey) { reviewed.reload(); if (state.items.length) rebuildRows(); } }); // another tab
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
document.querySelectorAll('.stat').forEach((b) => b.addEventListener('click', (e) => {
  state.filters = chipClick(state.filters, b.dataset.status, e, STATUS_ORDER.filter((s) => s !== 'unchanged'));
  updateCounts();
  rebuildRows();
  applyVisuals();
}));

document.querySelectorAll('[data-cam]').forEach((b) => b.addEventListener('click', () => {
  fitBox(clip.boxOn ? clip.box.clone() : sceneBounds(), b.dataset.cam);
}));
$('btnFitAll').addEventListener('click', () => { if (!fitInBox()) fitBox(sceneBounds(), 'keep'); });
$('btnFitSel').addEventListener('click', () => { if (state.selected.size) fitBox(selectionBox().expandByScalar(1.5)); else if (!fitInBox()) fitVisible(); });
/** With a Section Box on, Fit goes to what is left of the model in it. A plan cut spans the whole model: nothing special there. */
function fitInBox() {
  if (!clip.boxOn || clip.box.isEmpty()) return false;
  const box = webBoxBounds().intersect(sceneBounds());
  if (box.isEmpty()) return false;
  fitBox(box, 'keep');
  return true;
}
$('btnMeasure').addEventListener('click', () => { setMeasuring(!state.measuring); $('btnMeasure').blur(); }); // blur: Enter would press it again
$('btnRemoveMeasure').addEventListener('click', () => { measure.clear(); measureText = ''; keepMeasures(); paintMeasure(); });
$('ghost').addEventListener('change', (e) => { state.ghost = e.target.checked; paintFocusKey(); applyVisuals(); });
let opacityTimer = null;
$('detailLevel').value = state.detailLevel;
$('detailLevel').addEventListener('change', (e) => { setDetailLevel(e.target.value); hooks.undoSchedule?.(); });
// Clash has the same choice: what was chosen there counts here too
window.addEventListener('mc-shown', () => {
  const level = localStorage.getItem('mc.detaillevel');
  if (DETAIL_LEVELS.includes(level) && level !== state.detailLevel) { setDetailLevel(level); hooks.undoSchedule?.(); }
});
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
  const t = turnedBox(selectedItems());
  clip.box = (t ? t.box : selectionBox()).expandByScalar(padMetres());
  clip.boxRot = t ? t.rot : 0;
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
window.addEventListener('themechange', () => { renderer.setClearColor(clearColor(state.mode === 'view'), 1); if (state.colorMode === 'discipline' || state.focusOn) applyVisuals(); needsRender = true; });
renderer.setClearColor(clearColor(state.mode === 'view'), 1);
$('btnToggleLeft').addEventListener('click', () => panelLayout.toggle(1));

// Clash runs in this same window (shell.js): switching tabs never reloads, and Clash can use the models open here
/**
 * A parsed model with per-element geometry again (the batch holds it), as plain data for the Clash page.
 * @param part id of one model in the file (splitModels), null = everything
 */
function exportParsed(parsed, part = null) {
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
  const elements = (part == null ? parsed.elements : parsed.elements.filter((el) => partOf(el) === part)).map((el) => {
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
const splitDone = new WeakMap(); // parsed -> its models; the elements of an open file do not change
function modelsIn(parsed, host) {
  if (!splitDone.has(parsed)) splitDone.set(parsed, splitModels(parsed.elements, host));
  return splitDone.get(parsed);
}
// every model on its own, also when one file holds several (links, Team view, a comparison of several models)
function openFiles() {
  const out = [];
  const seen = new Set();
  for (const side of ['A', 'B']) {
    const s = state.sides[side];
    if (!s.parsed || !s.parsed.batch || !s.file || seen.has(s.parsed)) continue;
    seen.add(s.parsed);
    const raw = s.snapRaw, host = raw ? raw.model?.title || s.file.name : s.file.name;
    const parts = modelsIn(s.parsed, host);
    for (const p of parts) {
      const at = raw ? (raw.team || []).find((t) => t.label === p.name || p.name.startsWith(t.label + ' \u203a '))?.takenAt || raw.takenAt : '';
      out.push({
        key: [s.file.name || '', s.file.size || 0, raw?.takenAt || '', p.id].join('|'),
        part: p.id, parked: isParked(s.parsed, p.id), reload: () => setParked(p.id, false),
        name: at ? `${p.name} · ${fmtTaken(at)}` : p.name,
        model: p.name, modelKey: p.key, disc: p.disc, count: p.count, taken: at ? fmtTaken(at) : '',
        side: isView() ? 'view' : side,
        kind: raw ? 'snapshot' : 'ifc',
        coordinateBase: s.coordinateBase || null,
        place: raw ? { model: raw.model, shared: raw.shared } : null, // to line snapshots of several Revit files up
        file: s.file,
        ready: () => needRaw([raw]), // Clash calculates with the original meshes: call before get(), then call what it returns
        get: () => exportParsed(s.parsed, parts.length > 1 ? p.id : null)
      });
    }
  }
  // the old version of a model that is also open in a newer one
  const now = new Set(out.filter((o) => o.side === 'B').map((o) => o.modelKey));
  for (const o of out) o.old = o.side === 'A' && now.has(o.modelKey);
  return out;
}
initShell({
  setMode: (m) => setMode(m),
  loadedFiles: openFiles,
  unload: (part) => setParked(part, true, true)
});
cleanParked(); // what earlier pages left on the disk
$('btnToggleRight').addEventListener('click', () => panelLayout.toggle(2));

// settings dialog
const ignoreUi = createIgnoreUi({ $, esc, fmtNum, params: knownParams });
$('btnSettings').addEventListener('click', () => {
  ignoreUi.open(state.settings.exclude);
  $('setPad').value = state.settings.padMm;
  $('setPadErr').textContent = '';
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
$('setPad').addEventListener('input', () => { $('setPadErr').textContent = ''; });
$('setSave').addEventListener('click', () => {
  const pad = $('setPad').value.trim() === '' ? 0 : Number($('setPad').value);
  if (!(pad >= 0)) { // it would become 0 without a word
    $('setPadErr').textContent = 'Type 0 or more.';
    $('setPad').focus();
    return;
  }
  state.settings.exclude = $('setExclude').value;
  state.settings.padMm = pad;
  state.settings.colorOnJump = $('setColorOnJump').checked;
  saveSettings();
  $('settings').close();
  recompare(false);
});

$('btnHelp').addEventListener('click', () => openHelp('compare'));
/** The view was close to one change and is not any more: when that leaves the camera inside the model, step back until all of it is in the picture. */
function backOut() {
  const b = sceneBounds();
  if (!clip.boxOn && !b.isEmpty() && b.containsPoint(camera.position)) fitBox(b, 'keep');
}

// keyboard
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input:not([type=checkbox]):not([type=range]), textarea, select')) return;
  if ($('settings').open || $('noiseDlg').open || document.querySelector('#mccOv.open, dialog.mcc-dlg[open], #helpDlg[open]')) return;
  const k = e.key.toLowerCase();
  if (k === '?') openHelp('compare');
  else if (k === 'arrowdown' || k === 'n') { e.preventDefault(); step(1); }
  else if (k === 'arrowup' || k === 'p') { e.preventDefault(); step(-1); }
  else if (k === 'j') jumpToRevit();
  else if (k === 'r' && !isView() && state.items.length && !e.ctrlKey && !e.metaKey && !e.altKey) nextUnreviewed(true);
  else if (k === 'f') $('btnFitSel').click();
  else if (k === 'enter' && !state.measuring && measure.count && (e.target === document.body || e.target === renderer.domElement)) setMeasuring(true); // as in Dalux: one more
  else if (k === 'escape') { hideMenu(); hidePickMenu(); if (section.cancelPick()) return; if (state.measuring) setMeasuring(false); else { const boxed = isAutoBox() || state.focusOn; dropAutoBox(); selectItems([], -1); if (boxed) backOut(); } }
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
wholeBtn.title = 'Remove the Section Box around the element (the selection stays highlighted)';
wholeBtn.style.display = 'none';
const boxBtns = document.createElement('div');
boxBtns.style.cssText = 'position:absolute;bottom:40px;left:50%;transform:translateX(-50%);z-index:20;display:flex;gap:8px;white-space:nowrap';
const focusKey = document.createElement('span');
focusKey.className = 'focusKey';
boxBtns.append(focusKey, wholeBtn, revitBoxBtn);
/** "New / Old" next to the button while a moved or reshaped element is shown. */
function paintFocusKey() {
  const it = state.focusOn && state.ghost ? [...state.selected].map((i) => state.items[i]).find((x) => x && hasOldShape(x)) : null;
  focusKey.style.display = it ? 'inline-flex' : 'none';
  if (!it) return;
  const note = (side, i) => (isBoxOnly(state.sides[side].parsed.elements[i]) ? ' (box, no 3D in snapshot)' : '');
  focusKey.innerHTML = `<i class="new" style="background:${STATUS[it.status].css}"></i>New${note('B', it.ib)} <i class="old"></i>Old${note('A', it.ia)}`;
}
paintFocusKey();
$('autoBox').checked = localStorage.getItem(AUTOBOX_KEY) !== '0';
$('autoBox').addEventListener('change', (e) => {
  try { localStorage.setItem(AUTOBOX_KEY, e.target.checked ? '1' : '0'); } catch (_) { /* ignore */ }
  const on = e.target.checked, any = state.selected.size;
  if (!on) dropAutoBox();
  if (any && state.selected.size <= FOCUS_MAX && !isView()) afterSelectionChange({ focus: true }); else applyVisuals();
});
$('viewport').appendChild(boxBtns);
// in a narrow 3D view these buttons go above "Remove cut", which is in the corner next to them
new ResizeObserver(() => { boxBtns.style.bottom = viewport.clientWidth < 660 ? '76px' : '40px'; }).observe(viewport);
function showWholeModelButton(on) { wholeBtn.style.display = on ? 'block' : 'none'; if (!on) revitBoxBtn.style.display = 'none'; }
wholeBtn.addEventListener('click', () => {
  clip.boxOn = false;
  $('boxOn').checked = false;
  updateClipping();
  showWholeModelButton(false);
  if (state.focusOn) { dropAutoBox(); paintFocusKey(); applyVisuals(); }
  fitBox(sceneBounds(), 'keep');
});
setInterval(() => { if (wholeBtn.style.display !== 'none' && !(clip.boxOn && !clip.box.isEmpty())) showWholeModelButton(false); }, 700);

function applyRevitSelection(sel) {
  if (!state.items.length) return false;
  if (isClashOpen()) showMain(); // the element is shown here, behind the Clash window
  const { found, missing } = itemsForRevitSelection(sel.items);
  if (found.length) {
    if (found.some((i) => state.modelOff?.[i])) setModelPick(''); // picked in another model than the one chosen in the table
    selectItems(found, found[0], { focus: true, scrollList: true, plain: true }); // its box comes from applyRevitBox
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
    focus: state.focusOn && state.selected.size > 0,
    autoBox: isAutoBox(),
    statuses: [...state.filters].sort(),
    opacity: state.opacity,
    ghost: state.ghost,
    colorMode: state.colorMode,
    detailLevel: state.detailLevel,
    model: state.modelPick,
    fx: filters.undoState(),
    parked: parkedCuts,
    vis: vis.undoState(),
    measures: measure.get(),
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
  if (s.model !== undefined && s.model !== state.modelPick) { state.modelPick = s.model; setModelOff(); renderByModel(); }
  updateCounts();
  vis.undoApply(s.vis);
  measure.set(s.measures);
  measureText = '';
  keepMeasures();
  paintMeasure();
  filters.undoApply(s.fx);
  if (JSON.stringify(roundDeep(section.serialize())) !== JSON.stringify(s.planes)) section.restore(s.planes);
  if (JSON.stringify(boxState()) !== JSON.stringify(s.box)) setBoxState(s.box);
  parkedCuts = s.parked || null;
  section.updateRemoveBtn();
  autoBox = s.autoBox && clip.boxOn ? clip.box.clone() : null;
  if (autoBox) showWholeModelButton(true);
  state.focusOn = !!s.focus;
  const n = state.items.length;
  state.selected = new Set((s.sel || []).filter((i) => i < n && (!state.fx.hide[i] || inList(i))));
  state.primary = state.selected.has(s.primary) ? s.primary : (state.selected.size ? [...state.selected][0] : -1);
  if (!state.selected.size) state.focusOn = false;
  paintFocusKey();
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
  if (!redo && measure.cancelStart()) { paintMeasure(); return; } // first the point that was just clicked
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
try { motion.on = localStorage.getItem('mc.skipSmall') !== '0'; } catch (_) {}
window.__mcDraw = motion; // for tests
window.__mcSelect = (list) => selectItems(list, list.length ? list[0] : -1); // for tests
window.__mcClip = clip;
window.__mcView = { camera, controls, renderer, sceneBounds, bboxMmToScene }; // for tests
setMode(state.mode, true);
rebuildRows();
renderInspector();
if (location.protocol === 'file:') {
  const n = $('notice');
  n.style.display = 'block';
  n.innerHTML = 'This page was opened from disk and cannot read IFC. Open <b>http://localhost:48591/app</b> (with Revit running) or open <b>ModelCompare.html</b> from the download, which needs no Revit.';
}
pollBridge();
setInterval(pollBridge, 5000);

initMenus();
// the Filter button shows that something is hidden, and the Revit button says why it is not connected
{
  const tree = $('visTree');
  const mark = () => {
    const on = !tree.hidden && !!tree.querySelector('.vtInfo[data-off]'); // not for rooms and helper lines, which are off from the start
    $('mmFilter').classList.toggle('filtered', on);
    $('mmFilter').textContent = on ? 'Filter • ▾' : 'Filter ▾';
  };
  new MutationObserver(mark).observe(tree, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  const say = () => { $('mmRevit').title = $('bridgeText').textContent; };
  new MutationObserver(say).observe($('bridgeText'), { childList: true, characterData: true, subtree: true });
}
