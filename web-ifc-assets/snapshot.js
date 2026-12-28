// Model Compare - Revit snapshot files (.mcsnap.json.gz) -> the same element objects the IFC reader makes,
// so compareModels(), the tables, filters, cuts, Excel/PDF and Jump to Revit work unchanged.
// Pure functions, no DOM: tested in Node.

import { groupMeshes, fitBudget, groupBuffers, geometryReady, packFit, applyFit } from './lod.js';
import { gridsOf, moveGrids } from './grid-label.js';
import { hostLevelOf } from './link-levels.js';
export { geometryReady };

export const SNAPSHOT_RE = /\.mcsnap(\.json)?(\.gz)?$|\.json\.gz$/i;

/** Inverse of the add-in's PackInts: base64 -> LEB128 varints -> zigzag -> add the value `stride` places before. */
export function unpackInts(b64, stride) {
  const bin = atob(b64);
  const out = new Int32Array(bin.length); // at least one byte per value
  let n = 0, shift = 0, z = 0;
  for (let i = 0; i < bin.length; i++) {
    const byte = bin.charCodeAt(i);
    z += (byte & 0x7f) * 2 ** shift;
    if (byte & 0x80) { shift += 7; continue; }
    const d = z % 2 ? -(z + 1) / 2 : z / 2;
    out[n] = d + (n >= stride ? out[n - stride] : 0);
    n++; z = 0; shift = 0;
  }
  return out.slice(0, n);
}

/**
 * The same numbers in the smallest typed array that holds them (mesh offsets in mm: Int16 up to +-32.7 m;
 * indices: Uint16 up to 65,535 vertices). Most elements are small, so this halves the memory the meshes keep.
 */
export function compactInts(a, signed) {
  if (!a || !a.length) return a;
  let lo = 0, hi = 0;
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < lo) lo = v; else if (v > hi) hi = v; }
  if (signed) return lo >= -32768 && hi <= 32767 && !(a instanceof Int16Array) ? Int16Array.from(a) : a;
  return lo >= 0 && hi <= 65535 && !(a instanceof Uint16Array) ? Uint16Array.from(a) : a;
}

/**
 * Reads a snapshot File/Blob (gzip or plain JSON) and returns the parsed object.
 * Streams: the file is never turned into one big text (a large project gives several GB of JSON, more than a
 * browser string can hold). The header is parsed first, then each element on its own. Meshes become Int32Arrays.
 * Format 2 (add-in 2.9.3+): "types" holds type parameters once per type (elements point to it with "tk"),
 * an element with "mref" uses the mesh of an earlier element, and every element is on its own line.
 * @param onProgress optional (fraction 0..1, elementsRead) callback
 * @param keep optional (element) => false for elements to leave out (models that are not ticked in the Team view)
 */
export async function readSnapshotFile(file, onProgress, keep) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  const total = file.size || 0;
  let readBytes = 0;
  const counter = new TransformStream({ transform(chunk, ctl) { readBytes += chunk.byteLength; ctl.enqueue(chunk); } });
  let stream = file.stream().pipeThrough(counter);
  if (gz) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();

  const bad = () => new Error('This is not a valid snapshot file (it could not be read).');
  const cutOff = () => new Error('The snapshot file is incomplete (it may still be syncing, or the copy was cut off).');
  let buf = '', raw = null, types = null, whole = false; // whole: read in one piece, without the element reader below
  const elements = [];
  // header: everything before "elements":[ (it cannot occur inside a JSON string, where quotes are escaped)
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += value;
    const at = buf.indexOf('"elements":[');
    if (at >= 0) {
      try { raw = JSON.parse(buf.slice(0, at) + '"elements":[]}'); } catch (_) { throw bad(); }
      buf = buf.slice(at + 12);
      break;
    }
    if (done) {
      try { raw = JSON.parse(buf); } catch (_) { throw bad(); }
      buf = '';
      whole = true;
      break;
    }
    if (buf.length > 256e6) throw bad();
  }
  if (!raw || raw.format !== 'mcsnap') throw new Error('Not a Model Compare snapshot file.');
  if (raw.formatVersion > 2) throw new Error('This snapshot was made by a newer add-in. Update Model Compare.');
  if (!Array.isArray(raw.elements)) throw cutOff(); // a header alone would read as a model where everything was deleted
  if (raw.elements.length) { elements.push(...raw.elements); }
  types = raw.types || null;

  const add = (txt) => {
    let e;
    try { e = JSON.parse(txt); } catch (_) { throw bad(); }
    if (typeof e.mvb === 'string') { e.mv = unpackInts(e.mvb, 3); delete e.mvb; }
    if (typeof e.mib === 'string') { e.mi = unpackInts(e.mib, 1); delete e.mib; }
    if (Array.isArray(e.mv)) e.mv = Int32Array.from(e.mv);
    if (Array.isArray(e.mi)) e.mi = Int32Array.from(e.mi);
    if (e.mv && e.mi && e.mref == null) { e.mv = compactInts(e.mv, true); e.mi = compactInts(e.mi, false); }
    if (e.mref != null) {
      const src = elements[e.mref];
      if (src && src.mv && src.mi) { e.mv = src.mv; e.mi = src.mi; } // shared, not copied
      delete e.mref;
    }
    if (e.tk != null && types) { e.tp = types[e.tk] || null; delete e.tk; }
    elements.push(!keep || keep(e) ? e : { mv: e.mv, mi: e.mi, out: true }); // left out: later elements can still use its mesh
  };

  // elements: cut the array into top-level objects. Format 2 puts one per line (fast path);
  // older files are one long line, so track strings and braces.
  let depth = 0, inStr = false, esc = false, start = -1, pos = 0, ended = false, lastReport = 0;
  for (;;) {
    if (!ended) {
      for (let i = pos; i < buf.length; i++) {
        const c = buf.charCodeAt(i);
        if (inStr) {
          if (esc) esc = false;
          else if (c === 92) esc = true; // \
          else if (c === 34) inStr = false; // "
          continue;
        }
        if (c === 34) { inStr = true; continue; }
        if (c === 123) { if (depth++ === 0) start = i; continue; } // {
        if (c === 125) { if (--depth === 0) { add(buf.slice(start, i + 1)); start = -1; } continue; } // }
        if (c === 93 && depth === 0) { ended = true; break; } // ] end of the elements array
      }
      // keep only the unfinished element
      if (start >= 0) { buf = buf.slice(start); pos = buf.length; start = 0; } else { buf = ''; pos = 0; }
    }
    if (ended) break;
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    if (onProgress && elements.length - lastReport > 2000) { lastReport = elements.length; onProgress(total ? Math.min(1, readBytes / total) : 0, elements.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  if (!ended && !whole) throw cutOff();
  try { reader.cancel(); } catch (_) { /* ignore */ }
  raw.elements = !keep ? elements : elements.filter((e) => !e.out && (!whole || keep(e)));
  delete raw.types;
  onProgress?.(1, elements.length);
  return raw;
}

// Revit bookkeeping parameters that change on every save and would flag every element as changed
const NOISE_PARAMS = new Set(['Edited by', '[Type] Edited by']);
const CAD_CAT_RE = /\.(dwg|dxf|dgn|skp|sat|ifc|rvt)$/i;
const NON_MODEL_CAT_RE = /^(<.*>|Sheets|Cameras|Curtain Wall Grids|Railing Rail Path Extension Lines|Scope Boxes|Views|Viewports|Detail Items|Generic Annotations|Revision Clouds)$/i; // sketches, sheets, helper lines, 2D view-only items (Masking Region, Filled Region, detail components)

/**
 * A snapshot element. Its parameters (`props`) are not copied into every element: they are put together when
 * somebody asks (inspector, filters, compare, tree), from the file's own objects, which are shared (type
 * parameters exist once per type). A model with 60,000 elements and ~60 parameters each needs about 60% less memory.
 * `props` behaves like a plain object; the one most recently built is kept, because callers read it several times in a row.
 */
let lastPropsOwner = null, lastProps = null;
export class SnapElement {
  constructor(src) { this._src = src; }
  get props() {
    if (this._props) return this._props;
    if (lastPropsOwner === this) return lastProps;
    const e = this._src, props = {};
    if (e.p) for (const k in e.p) if (!NOISE_PARAMS.has(k)) props[k] = e.p[k];
    if (e.tp) for (const k in e.tp) if (!NOISE_PARAMS.has(k)) props[k] = e.tp[k];
    if (e.type) props.Type = e.type;
    if (e.family) props.Family = e.family;
    if (e.phase) props.Phase = e.phase;
    if (e.workset) props.Workset = e.workset;
    if (e.link) props['Linked model'] = e.link;
    lastPropsOwner = this; lastProps = props;
    return props;
  }
  set props(v) { this._props = v; }
}
/**
 * Calls fn with the name of every parameter of an element, without putting `props` together (for all elements at once).
 * `seen` keeps the type parameters already read; give the same Set for elements that go together.
 */
export function eachParamName(el, seen, fn) {
  const e = el._src;
  if (!e || el._props) { for (const k in el.props) fn(k); return; }
  if (e.p) for (const k in e.p) if (!NOISE_PARAMS.has(k)) fn(k);
  if (e.tp && !seen.has(e.tp)) { seen.add(e.tp); for (const k in e.tp) if (!NOISE_PARAMS.has(k)) fn(k); }
  if (e.type) fn('Type');
  if (e.family) fn('Family');
  if (e.phase) fn('Phase');
  if (e.workset) fn('Workset');
  if (e.link) fn('Linked model');
}
const MIN_BOX_MM = 20;
// draw very thin elements at least this thick so they can be seen and picked
export const TRI_BUDGET = 8e6; // default triangles drawn per model (the app passes one that suits the graphics card)

// 6 faces x 4 vertices; normals per face
const FACES = [
  { n: [1, 0, 0], v: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { n: [-1, 0, 0], v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 1, 0], v: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [0, 0, 1], v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], v: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] }
];

/** Box mesh buffers in scene space (Y up, metres, relative to origin) from a bbox in mm (Z up). */
function boxBuffers(b, origin, rgb) {
  const [ox, oy, oz] = origin;
  // scene = (X, Z, -Y)
  const x0 = b[0] / 1000 - ox, x1 = b[3] / 1000 - ox;
  const y0 = b[2] / 1000 - oy, y1 = b[5] / 1000 - oy;
  const z0 = -b[4] / 1000 - oz, z1 = -b[1] / 1000 - oz;
  const lo = [x0, y0, z0], hi = [x1, y1, z1];
  const positions = new Float32Array(72);
  const normals = new Int8Array(72);
  const colors = new Uint8Array(72);
  const indices = new Uint32Array(36);
  FACES.forEach((f, fi) => {
    for (let k = 0; k < 4; k++) {
      const o = (fi * 4 + k) * 3;
      for (let a = 0; a < 3; a++) {
        positions[o + a] = f.v[k][a] ? hi[a] : lo[a];
        normals[o + a] = f.n[a] * 127;
        colors[o + a] = rgb[a];
      }
    }
    const i = fi * 4, j = fi * 6;
    indices.set([i, i + 1, i + 2, i, i + 2, i + 3], j);
  });
  return { positions, normals, colors, indices };
}

const CAT_COLORS = {
  WALLS: [200, 196, 188], FLOORS: [180, 186, 194], ROOFS: [196, 170, 160], CEILINGS: [210, 210, 214],
  COLUMNS: [170, 176, 186], 'STRUCTURAL COLUMNS': [170, 176, 186], 'STRUCTURAL FRAMING': [176, 170, 184],
  DOORS: [196, 160, 120], WINDOWS: [150, 190, 214], DUCTS: [150, 200, 170], PIPES: [140, 190, 200], 'CABLE TRAYS': [214, 190, 130]
};
const DEFAULT_RGB = [200, 205, 212];

function num(v) { return Number.isFinite(v) ? v : 0; }

/** "Arch.rvt : 37 : location <Not Shared>" or "Arch.rvt : 37 : location <Not Shared> (1234)" -> "arch.rvt" */
export function linkKey(name) {
  return String(name || '').replace(/\s*\(\d+\)\s*$/, '').split(' : ')[0].trim().toLowerCase();
}

/** Linked models that a snapshot contains (from its header, and its elements for older files). */
export function linksOf(raw) {
  const m = new Map();
  for (const l of raw.links || []) m.set(linkKey(l), String(l).replace(/\s*\(\d+\)\s*$/, '').split(' : ')[0].trim());
  for (const e of raw.elements || []) if (e.link && !m.has(linkKey(e.link))) m.set(linkKey(e.link), String(e.link).split(' : ')[0].trim());
  return m;
}

/** Stands for the model itself (its own elements, not those of a link) in the sets of alignLinks(). */
export const HOST = '*host*';

/** False when only links were scanned ("this model" unticked). Files without that mark are judged by their elements. */
export function hasHost(raw) {
  if (raw.skippedHost) return false;
  return (raw.elements || []).some((e) => !e.link) || !linksOf(raw).size;
}

/**
 * Two snapshots taken with different parts (the model itself or a link left out, or a link not loaded) would show every
 * element of that part as added or deleted. Returns, per side, the parts to leave out so both compare the same set of
 * models, and `common`: how many parts are left on both sides (0 = nothing to compare).
 */
export function alignLinks(rawA, rawB) {
  const parts = (raw) => {
    const m = linksOf(raw);
    if (hasHost(raw)) m.set(HOST, raw.model?.title || 'the model itself');
    return m;
  };
  const a = parts(rawA), b = parts(rawB);
  const onlyA = [...a.keys()].filter((k) => !b.has(k)), onlyB = [...b.keys()].filter((k) => !a.has(k));
  return {
    skipA: new Set(onlyA), skipB: new Set(onlyB), common: a.size - onlyA.length,
    names: [...onlyA.map((k) => a.get(k)), ...onlyB.map((k) => b.get(k))], namesA: [...a.values()], namesB: [...b.values()]
  };
}

/** The version to compare the newest one (versions[0]) with: the one before it that scanned the same part, or null. */
export function previousOf(M) {
  const n = M.versions[0];
  const links = (v) => new Set((v.links || []).map(linkKey));
  const mine = n && links(n);
  return M.versions.find((v, i) => i && !!v.skippedHost === !!n.skippedHost && (!n.skippedHost || !mine.size || [...links(v)].some((l) => mine.has(l)))) || null;
}

/**
 * Add-ins before 2.10.2 could leave a few giant triangles in the mesh of a thin, long part (a 4 mm fence wire with two
 * triangles over the whole site). A triangle cannot be larger than the element's own surface, so one that is far larger
 * (20x, and over 10 m2) is left out. Returns the elements, with a cleaned copy where needed (the snapshot itself is not changed).
 */
export function dropGiantTriangles(list, addinVersion) {
  const v = String(addinVersion || '0').split('.').map(Number);
  if ((v[0] - 2 || (v[1] || 0) - 10 || (v[2] || 0) - 2) >= 0) return list;
  const done = new Map(); // index array -> cleaned index array (elements can share one mesh)
  return list.map((e) => {
    const { mv, mi } = e;
    if (!mv || !mi || !(e.area > 0)) return e;
    const lim = Math.max(10, 20 * e.area) * 2e6; // doubled mm2
    const d = [0, 1, 2].map((a) => Math.abs(e.bbox[a + 3] - e.bbox[a]));
    if (Math.hypot(d[0] * d[1], d[1] * d[2], d[0] * d[2]) < lim) return e; // no triangle in this box can be that large
    let out = done.get(mi);
    if (!out) {
      const keep = [];
      for (let t = 0; t < mi.length; t += 3) {
        const a = mi[t] * 3, b = mi[t + 1] * 3, c = mi[t + 2] * 3;
        const ux = mv[b] - mv[a], uy = mv[b + 1] - mv[a + 1], uz = mv[b + 2] - mv[a + 2];
        const wx = mv[c] - mv[a], wy = mv[c + 1] - mv[a + 1], wz = mv[c + 2] - mv[a + 2];
        if (Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) <= lim) keep.push(mi[t], mi[t + 1], mi[t + 2]);
      }
      out = keep.length === mi.length || !keep.length ? mi : mi.constructor.from(keep);
      done.set(mi, out);
    }
    return out === mi ? e : { ...e, mi: out };
  });
}

/**
 * Snapshot -> the object the IFC worker returns: { schema, grids, origin, elements, stats }.
 * @param origin shared scene origin in Three.js Y-up metres; null = take it from the first element
 * @param skipLinks optional Set of linkKey()s (and HOST) whose elements are left out
 */
export function snapshotToParsed(raw, origin, skipLinks, opts = {}) {
  const els = skipLinks && skipLinks.size ? raw.elements.filter((e) => !skipLinks.has(e.link ? linkKey(e.link) : HOST)) : raw.elements;
  let org = origin;
  const shiftMm = Array.isArray(opts.shiftMm) && opts.shiftMm.some((v) => v) ? opts.shiftMm : null; // see alignShift()
  if (!org) {
    const f = els.find((e) => Array.isArray(e.bbox) && e.bbox.length === 6 && !CAD_CAT_RE.test(String(e.cat || '')) && !NON_MODEL_CAT_RE.test(String(e.cat || '')));
    const fb = f && f.bbox.map((v, i) => v + (shiftMm ? shiftMm[i % 3] : 0));
    org = fb ? [Math.round(((fb[0] + fb[3]) / 2000) / 100) * 100, Math.round(((fb[2] + fb[5]) / 2000) / 100) * 100, Math.round((-(fb[1] + fb[4]) / 2000) / 100) * 100] : [0, 0, 0];
  }
  // Meshes: identical ones become one geometry drawn as instances; over the triangle budget every mesh is
  // simplified a little more, step by step (shape kept), never replaced by a box.
  const keep = (e) => Array.isArray(e.bbox) && e.bbox.length === 6 && !CAD_CAT_RE.test(String(e.cat || '')) && !NON_MODEL_CAT_RE.test(String(e.cat || ''));
  const kept = dropGiantTriangles(els.filter(keep), raw.addinVersion);
  const rgbOf = (e) => CAT_COLORS[String(e.cat || '').toUpperCase()] || DEFAULT_RGB;
  const { groups, groupOf } = groupMeshes(kept.map((e) => ({ e, rgb: rgbOf(e) })));
  const fit = applyFit(groups, opts.savedFit) || fitBudget(groups, opts.budget || TRI_BUDGET);
  const fitToSave = !fit.cached && fit.ok && fit.ms > 300 ? packFit(groups, fit) : null; // worth keeping for the next time
  for (const g of groups) g.out = groupBuffers(g, false);
  const lodCat = {};
  const elements = [];
  const hostLevel = hostLevelOf(raw, opts.other); // opts.other: the snapshot it is compared with
  let n = 0;
  for (let k = 0; k < kept.length; k++) {
    const e = kept[k]; // CAD imports (older snapshots) have huge, meaningless boxes and are left out
    const b = e.bbox.map((v, i) => num(v) + (shiftMm ? shiftMm[i % 3] : 0));
    // normalise and give thin elements some thickness (drawing only; the stored bbox stays exact)
    const draw = [Math.min(b[0], b[3]), Math.min(b[1], b[4]), Math.min(b[2], b[5]), Math.max(b[0], b[3]), Math.max(b[1], b[4]), Math.max(b[2], b[5])];
    for (let a = 0; a < 3; a++) {
      if (draw[a + 3] - draw[a] < MIN_BOX_MM) {
        const c = (draw[a] + draw[a + 3]) / 2;
        draw[a] = c - MIN_BOX_MM / 2; draw[a + 3] = c + MIN_BOX_MM / 2;
      }
    }
    const rgb = rgbOf(e);
    const g = groupOf[k];
    // Revit gave this element no shape at all (Railing containers whose parts are separate elements, Sun Path, points,
    // legend components...): its bounding box is not a shape, and drawn as a box it shows up as a floating plate
    // (a railing's box can be 100 m long). It stays in the list, compare and inspector, but nothing is drawn.
    // Snapshots written without any 3D shape (includesMesh false) keep drawing boxes.
    const noShape = !g && raw.includesMesh === true && !e.nm;
    const buf = g ? null : boxBuffers(noShape ? [(draw[0] + draw[3]) / 2, (draw[1] + draw[4]) / 2, (draw[2] + draw[5]) / 2, (draw[0] + draw[3]) / 2, (draw[1] + draw[4]) / 2, (draw[2] + draw[5]) / 2] : draw, org, rgb);
    const cat = String(e.cat || 'Element');
    const lc = lodCat[cat] || (lodCat[cat] = [0, 0, 0]); // full detail, simplified, box
    lc[g ? (g.simplified ? 1 : 0) : 2]++;

    const name = e.family && e.type ? `${e.family}: ${e.type}` : (e.type || e.family || `${e.cat || 'Element'} ${e.id}`);
    n++;
    elements.push(Object.assign(new SnapElement(e), {
      expressID: n,
      guid: e.guid || `NO_GUID_${e.uid || e.id}`,
      tag: e.id != null ? String(e.id) : '',
      uid: e.uid || '',
      lk: e.lk || '',
      ...(e.tm ? { tm: e.tm, tf: !!e.tf } : null),
      ...(e.tb ? { tb: e.tb, tbOnly: !!e.tbOnly } : null),
      name,
      ifcType: String(e.cat || 'ELEMENT').toUpperCase(),
      storey: e.hl || hostLevel(e) || e.level || '(No storey)',
      bboxMm: [b[0], b[1], b[2], b[3], b[4], b[5]].map((v) => Math.round(v * 10) / 10),
      area: num(e.area),
      volume: num(e.vol),
      triCount: g ? g.tris : 12,
      hasMesh: !!g,
      color: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1],
      // mesh: shared geometry in local space + this element's offset (the batch draws it as an instance)
      ...(g ? { mesh: g.out, lodGroup: g, off: [b[0] / 1000 - org[0], b[2] / 1000 - org[1], -b[1] / 1000 - org[2]] } : buf)
    }));
  }
  return {
    schema: 'Revit snapshot',
    grids: gridsOf(raw),
    origin: org,
    elements,
    fitToSave,
    stats: {
      elements: elements.length,
      triangles: elements.reduce((s, x) => s + x.triCount, 0),
      meshes: elements.filter((x) => x.hasMesh).length,
      uniqueMeshes: groups.length,
      lod: { before: fit.before, after: fit.after, steps: fit.steps, ms: fit.ms, ok: fit.ok, panels: fit.panels || 0,
        panelElements: elements.filter((x) => x.lodGroup && x.lodGroup.panel).length,
        full: elements.filter((x) => x.lodGroup && !x.lodGroup.simplified).length,
        simplified: elements.filter((x) => x.lodGroup && x.lodGroup.simplified).length,
        box: elements.filter((x) => !x.hasMesh).length, byCategory: lodCat }
    },
    snapshot: {
      takenAt: raw.takenAt, takenBy: raw.takenBy, trigger: raw.trigger, note: raw.note,
      model: raw.model?.title || '', revit: raw.revitVersion, links: raw.links || [], includesMesh: !!raw.includesMesh
    }
  };
}


/**
 * Moves the model of snapshot `raw` into the internal coordinates of snapshot `ref`, using the shared-coordinate
 * placement both headers carry (`shared`, add-in 2.11+): shared = o + x * bx + y * by (mm, rotation about the vertical axis).
 * Returns { shift: [dx, dy, dz] mm to add to every coordinate of raw, rotDeg: how much raw is turned against ref }
 * or null when either snapshot has no placement (older snapshots).
 * A rotation cannot be applied by a shift: mergeSnapshots() turns the shapes too (`cs` = its cosine and sine).
 */
export function alignShift(raw, ref) {
  const a = raw && raw.shared, r = ref && ref.shared;
  const ok = (v) => Array.isArray(v) && v.length === 7 && v.every(Number.isFinite);
  if (!ok(a) || !ok(r)) return null;
  const dx = a[0] - r[0], dy = a[1] - r[1], dz = a[2] - r[2];
  // R_ref^T * d: ref's axes are the columns (bx, by) of R_ref, so the inverse takes dot products with them
  const shift = [dx * r[3] + dy * r[4], dx * r[5] + dy * r[6], dz];
  // R_ref^T * R_raw: first column = ref-frame direction of raw's X axis
  const c = a[3] * r[3] + a[4] * r[4], s = a[3] * r[5] + a[4] * r[6];
  const rotDeg = Math.atan2(s, c) * 180 / Math.PI;
  const len = Math.hypot(c, s) || 1;
  return { shift: shift.map((v) => Math.round(v * 10) / 10), rotDeg: Math.round(rotDeg * 1000) / 1000, cs: [c / len, s / len] };
}

/** Two snapshots of one Revit file: their internal coordinates are the same, whatever their `shared` headers say. */
export function sameModel(a, b) {
  const x = a?.model, y = b?.model;
  if (!x || !y) return false;
  const eq = (k) => !!x[k] && !!y[k] && String(x[k]).toLowerCase() === String(y[k]).toLowerCase();
  if (x.modelGuid && y.modelGuid) return eq('modelGuid');
  return eq('modelKey') || eq('path');
}

/** Where the model of `raw` sits in the coordinates of `ref` (see alignShift): no move for one Revit file, null = unknown. */
export function placementIn(raw, ref) { return sameModel(raw, ref) ? { shift: [0, 0, 0], rotDeg: 0 } : alignShift(raw, ref); }

const TURN_MIN_DEG = 0.001; // 3 mm over 200 m
const BOX_TRIS = Uint16Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);

/**
 * Returns a function that turns elements about the vertical axis by [cos, sin] and then shifts them (mm).
 * A shared mesh is turned once and stays shared, so instancing keeps working. An element that is drawn as its box
 * gets a turned box as its mesh: the axis-aligned box around it would be larger than the element.
 */
function turner([c, s], shift, hasShapes) {
  const meshes = new Map(), boxes = new Map();
  const turnMesh = (mv) => {
    const n = mv.length / 3, x = new Float64Array(n), y = new Float64Array(n);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = mv[i * 3], b = mv[i * 3 + 1], z = mv[i * 3 + 2];
      const u = x[i] = c * a - s * b, v = y[i] = s * a + c * b;
      if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const out = new Int32Array(mv.length);
    for (let i = 0; i < n; i++) { out[i * 3] = Math.round(x[i] - x0); out[i * 3 + 1] = Math.round(y[i] - y0); out[i * 3 + 2] = mv[i * 3 + 2] - z0; }
    return { mv: compactInts(out, true), lo: [x0, y0, z0], hi: [x1, y1, z1] };
  };
  return (o) => {
    const b = o.bbox;
    if (!Array.isArray(b) || b.length !== 6 || !b.every(Number.isFinite)) return;
    const lo = [Math.min(b[0], b[3]), Math.min(b[1], b[4]), Math.min(b[2], b[5])];
    const d = [Math.abs(b[3] - b[0]), Math.abs(b[4] - b[1]), Math.abs(b[5] - b[2])];
    // The box turned as a box. A scan without 3D knows nothing better, and a turned box is larger than the turned shape,
    // so that is what the other scan is compared with (compare.js).
    const xs = [0, d[0]].flatMap((u) => [0, d[1]].map((v) => c * (lo[0] + u) - s * (lo[1] + v) + shift[0])), ys = [0, d[0]].flatMap((u) => [0, d[1]].map((v) => s * (lo[0] + u) + c * (lo[1] + v) + shift[1]));
    o.tb = [Math.min(...xs), Math.min(...ys), lo[2] + shift[2], Math.max(...xs), Math.max(...ys), lo[2] + d[2] + shift[2]];
    let t;
    if (o.mv && o.mi && o.mv.length >= 9) {
      t = meshes.get(o.mv);
      if (!t) meshes.set(o.mv, t = turnMesh(o.mv));
      o.mv = t.mv;
    } else {
      o.tbOnly = true;
      // thin parts get some thickness, like in snapshotToParsed (the drawn box only)
      const k = d.map((v) => Math.max(MIN_BOX_MM, Math.round(v))), key = k.join('x');
      const draw = !hasShapes || o.nm; // without a shape in a file with 3D nothing is drawn
      if (draw) for (let a = 0; a < 3; a++) lo[a] -= (k[a] - d[a]) / 2;
      const [w, h, z] = draw ? k : d;
      t = draw ? boxes.get(key) : null;
      if (!t) { t = turnMesh([0, 0, 0, w, 0, 0, w, h, 0, 0, h, 0, 0, 0, z, w, 0, z, w, h, z, 0, h, z]); if (draw) boxes.set(key, t); }
      if (draw) { o.mv = t.mv; o.mi = BOX_TRIS; }
    }
    const x = c * lo[0] - s * lo[1] + shift[0], y = s * lo[0] + c * lo[1] + shift[1], z = lo[2] + shift[2];
    o.bbox = [x + t.lo[0], y + t.lo[1], z + t.lo[2], x + t.hi[0], y + t.hi[1], z + t.hi[2]];
  };
}

/**
 * Moves elements that are ready to draw (exportParsed() in app.js: positions, normals, exact, bboxMm) to another place.
 * @param al from placementIn()  @param from, to scene origin of the elements now and afterwards (metres, Y up)
 */
export function placeElements(elements, al, from, to) {
  const turn = Math.abs(al.rotDeg) > TURN_MIN_DEG ? turner(al.cs, al.shift, true) : null;
  const [c, s] = turn ? al.cs : [1, 0], [sx, sy, sz] = al.shift.map((v) => v / 1000);
  const moved = turn || al.shift.some((v) => v);
  for (const e of elements) {
    const p = e.positions, n = e.normals;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i] + from[0], y = -(p[i + 2] + from[2]);
      p[i] = c * x - s * y + sx - to[0];
      p[i + 1] = p[i + 1] + from[1] + sz - to[1];
      p[i + 2] = -(s * x + c * y + sy) - to[2];
    }
    if (turn) for (let i = 0; i < n.length; i += 3) { const x = n[i], y = -n[i + 2]; n[i] = Math.round(c * x - s * y); n[i + 2] = -Math.round(s * x + c * y); }
    if (moved) {
      const o = { bbox: e.bboxMm, mv: e.exact?.mv, mi: e.exact?.mi };
      if (turn) turn(o); else o.bbox = o.bbox.map((v, k) => v + al.shift[k % 3]);
      e.bboxMm = o.bbox.map((v) => Math.round(v * 10) / 10);
      const was = e.tb && { bbox: e.tb }; // turned before (Team view)
      if (was && turn) turn(was);
      if (was) e.tb = was.tb || was.bbox.map((v, k) => v + al.shift[k % 3]);
      else if (o.tb) { e.tb = o.tb; e.tbOnly = !!o.tbOnly; }
      if (e.exact && turn) e.exact = { mv: o.mv, mi: e.exact.mi, off: [o.bbox[0] / 1000 - to[0], o.bbox[2] / 1000 - to[1], -o.bbox[1] / 1000 - to[2]] };
    }
    if (e.exact && !turn) e.exact.off = [e.exact.off[0] + from[0] + sx - to[0], e.exact.off[1] + from[1] + sz - to[1], e.exact.off[2] + from[2] - sy - to[2]];
  }
}

/** Only scans by add-in 2.11+ know where the Revit file sits; another scan of the same file in the list may know it. */
function withPlacement(parts) {
  return parts.map((p) => {
    if (p.raw.shared) return p;
    const q = parts.find((x) => x.raw.shared && sameModel(x.raw, p.raw));
    return q ? { ...p, raw: { ...p.raw, shared: q.raw.shared } } : p;
  });
}

const shapeId = (e) => (e.uid ? `${e.uid}|${e.lk || linkKey(e.link)}` : '');

/**
 * A scan made with 3D off only knows the box of every element, and boxes of L-shaped floors, roofs, sites and curtain
 * walls hide the building. The shapes are taken from an earlier 3D scan (`donor`) of the same Revit file instead, for
 * elements that did not change: same element, same box size, same volume and area. The box, values and position stay
 * those of `raw`. Changed and new elements keep their box.
 * Known limit: an element that was only mirrored or turned by 180 degrees has the same box, volume and area, so it
 * shows its old shape until the next 3D scan.
 * @param donor a 3D scan, or several: the first one that knows an element supplies its shape
 * @returns { raw, borrowed, boxes } raw = a copy with the shapes; boxes = elements that are still drawn as a box
 */
export function borrowShapes(raw, donor) {
  const donors = [donor].flat().filter((d) => d?.includesMesh && sameModel(raw, d));
  if (!raw || raw.includesMesh || !donors.length) return { raw, borrowed: 0, boxes: 0 };
  const byId = new Map();
  for (const d of donors) {
    const mine = new Map(); // of two elements with one id in a file the last one counts
    for (const e of dropGiantTriangles(d.elements, d.addinVersion)) { const k = shapeId(e); if (k && !byId.has(k)) mine.set(k, e); }
    for (const [k, e] of mine) byId.set(k, e);
  }
  const near = (a, b) => Math.abs(num(a) - num(b)) <= 1e-3 * Math.max(1, Math.abs(num(b)));
  const size = (b, a) => Math.abs(b[a + 3] - b[a]);
  let borrowed = 0, boxes = 0;
  const elements = raw.elements.map((e) => {
    const d = byId.get(shapeId(e));
    if (d && Array.isArray(e.bbox) && Array.isArray(d.bbox) && near(e.vol, d.vol) && near(e.area, d.area)
      && [0, 1, 2].every((a) => Math.abs(size(e.bbox, a) - size(d.bbox, a)) <= 1)) {
      if (d.mv && d.mi) { borrowed++; return { ...e, mv: d.mv, mi: d.mi }; }
      return e; // the 3D scan found no shape for it either: nothing to draw
    }
    boxes++;
    return { ...e, nm: true };
  });
  return { raw: { ...raw, includesMesh: true, elements }, borrowed, boxes };
}

/**
 * One building model can reach the team view twice: from its own snapshot and as a link inside another model's snapshot
 * (or as a link of two models). Drawn twice it flickers, counts double and stays visible when one copy is switched off.
 * Same model = same name and at least 30% of the elements in common (a link carries no file id, and another file can have
 * the same name). One copy stays: one that can be lined up, then one that places the link several times, then the newest
 * scan, then the model's own scan. The model open in Revit always keeps its own elements, so Jump can select them.
 * The copy that stays is drawn where its own snapshot puts it (a link moved inside the host differs from its own file).
 * @param list as for mergeSnapshots
 * @returns { parts, dropped: [names] } parts keep their order; a part can get dropHost / more dropLinks
 */
export function dropRepeatedModels(list) {
  const parts = withPlacement(list);
  const ref = parts[0].raw;
  const nameOf = (s) => linkKey(s).replace(/\.rvt$/, '');
  const byName = new Map(); // name -> [{ i: part index, links: [link names], own, lined, at, ids }]
  parts.forEach((p, i) => {
    const lined = i === 0 || sameModel(p.raw, ref) || !!alignShift(p.raw, ref);
    const own = nameOf(modelLabel(p.raw)), mine = new Map();
    for (const e of p.raw.elements) {
      if (p.onlyLink ? e.link !== p.onlyLink : e.link && p.dropLinks?.has(e.link)) continue;
      const isOwn = !e.link, name = isOwn ? own : nameOf(e.link), key = (isOwn ? 'own|' : 'link|') + name;
      let c = mine.get(key);
      if (!c) mine.set(key, c = { i, name, own: isOwn, links: new Set(), lined, at: Date.parse(p.raw.takenAt) || 0, ids: new Set() });
      if (e.link) c.links.add(e.link);
      const id = e.guid || e.uid; // the IFC GUID survives a new import of a linked IFC file
      if (id) c.ids.add(id);
    }
    for (const c of mine.values()) { if (!byName.has(c.name)) byName.set(c.name, []); byName.get(c.name).push(c); }
  });
  const same = (a, b) => {
    const [x, y] = a.ids.size <= b.ids.size ? [a.ids, b.ids] : [b.ids, a.ids];
    let n = 0;
    for (const id of x) if (y.has(id)) n++;
    return n > 0 && n >= 0.3 * x.size;
  };
  const isOpen = (c) => c.own && parts[c.i].foreign === false;
  const rank = (a, b) => isOpen(b) - isOpen(a) || b.lined - a.lined || (b.links.size > 1) - (a.links.size > 1) || b.at - a.at || b.own - a.own || a.i - b.i;
  const out = parts.map((p) => ({ ...p })), dropped = new Set();
  for (const all of byName.values()) {
    const kept = [];
    for (const c of [...all].sort(rank)) {
      // scans of one Revit file are sorted out in the snapshot list
      if (!kept.some((k) => !sameModel(parts[k.i].raw, parts[c.i].raw) && same(k, c))) { kept.push(c); continue; }
      const o = out[c.i];
      if (c.own) { o.dropHost = true; dropped.add(modelLabel(o.raw)); }
      else {
        o.dropLinks = new Set([...(o.dropLinks || []), ...c.links]);
        dropped.add(String([...c.links][0]).split(' : ')[0].replace(/\.rvt$/i, '').trim());
      }
    }
  }
  // the first part stays even when empty: its coordinates are the reference
  const left = (p) => p.raw.elements.some((e) => (p.onlyLink ? e.link === p.onlyLink && !p.dropLinks?.has(e.link) : e.link ? !p.dropLinks?.has(e.link) : !p.dropHost));
  return { parts: out.filter((p, i) => i === 0 || left(p)), dropped: [...dropped] };
}

const versionNo = (v) => String(v || '0').split('.').reduce((n, x, i) => n + (Number(x) || 0) * 1000 ** (2 - i), 0);

/** "Arch.rvt" -> "Arch", for the name a model gets in the merged picture. */
const modelLabel = (raw) => String(raw?.model?.modelName || raw?.model?.title || 'Model').replace(/\.rvt$/i, '').trim() || 'Model';

/**
 * Several snapshots (one per discipline model) as ONE snapshot, so View, filters, the tree, the inspector and Jump
 * work unchanged. Every model shows up as a linked model named after it; models of its own links are "Name > Link".
 * All coordinates are moved (and turned, when project north differs) into the first snapshot's internal coordinates, so Jump to Revit is right
 * when the first one is the model open in Revit. Elements of the other models are marked `tf` (foreign): the add-in
 * must not look them up by id in the open model, only place the Section Box.
 * @param parts [{ raw, label?, onlyLink?, dropLinks?, foreign? }] the first is the reference. onlyLink: take just that linked
 *   model of the file (a scan of one link); dropLinks: leave these linked models out (they come from another file);
 *   foreign: the elements are not in the model open in Revit (default: every part but the first)
 * @returns { raw, notes: [{ label, aligned, shift, rotDeg, elements }] } notes tell what could not be aligned
 */
export function mergeSnapshots(list) {
  const parts = withPlacement(list);
  const ref = parts[0].raw;
  const elements = [], notes = [], links = [], off = [];
  let grids = []; // of the first model that has some and could be lined up
  const used = new Set();
  let takenAt = '', includesMesh = false, shared = null;
  parts.forEach((part, i) => {
    const raw = part.raw;
    let label = part.label || modelLabel(raw);
    for (let n = 2; used.has(label); n++) label = `${part.label || modelLabel(raw)} (${n})`;
    used.add(label);
    const al = i === 0 || sameModel(raw, ref) ? { shift: [0, 0, 0], rotDeg: 0 } : alignShift(raw, ref);
    const turn = al && Math.abs(al.rotDeg) > TURN_MIN_DEG ? turner(al.cs, al.shift, !!raw.includesMesh) : null;
    const only = part.onlyLink || null, drop = part.dropLinks && part.dropLinks.size ? part.dropLinks : null;
    const foreign = part.foreign != null ? !!part.foreign : i > 0;
    let count = 0;
    const sh = al ? al.shift : null;
    if (al && !grids.length) grids = moveGrids(gridsOf(raw), al);
    const hostLevel = hostLevelOf(raw);
    const note = { label, aligned: !!al, shift: sh, rotDeg: al ? al.rotDeg : null, elements: 0 };
    notes.push(note);
    // files of older add-ins need this repair, whatever version the first file has
    for (const e of dropGiantTriangles(raw.elements, raw.addinVersion)) {
      if (only ? e.link !== only || drop?.has(only) : e.link ? drop?.has(e.link) : part.dropHost) continue; // one linked model of a file / links shown from another file
      const link = only ? label : e.link ? `${label} \u203a ${e.link}` : label;
      const o = { ...e, link, tm: label, tf: foreign }, hl = hostLevel(e);
      if (hl) o.hl = hl; // the level itself stays: it is a value of the element
      if (!raw.includesMesh) o.nm = true; // this file has no 3D: draw its boxes even when another part of the merge has 3D
      count++;
      if (turn) turn(o);
      else if (sh && (sh[0] || sh[1] || sh[2]) && Array.isArray(e.bbox)) o.bbox = e.bbox.map((v, k) => v + sh[k % 3]);
      elements.push(o);
    }
    note.elements = count;
    if (count) links.push(label);
    if (!only) for (const l of raw.links || []) if (!(drop && drop.has(String(l).replace(/\s*\(\d+\)\s*$/, '')))) links.push(`${label} \u203a ${l}`);
    for (const w of raw.offWorksets || []) {
      if (only && w.link !== only) continue;
      off.push({ ...w, link: only ? label : w.link ? `${label} \u203a ${w.link}` : label });
    }
    if ((Date.parse(raw.takenAt) || 0) > (Date.parse(takenAt) || 0)) takenAt = raw.takenAt;
    if (raw.includesMesh) includesMesh = true;
    if (i === 0) shared = raw.shared || null;
  });
  const raw = {
    format: 'mcsnap', formatVersion: 2, addinVersion: parts.map((p) => p.raw.addinVersion).sort((a, b) => versionNo(b) - versionNo(a))[0], revitVersion: ref.revitVersion,
    // its own key: what is switched off here must not switch off things in the single model, or the other way round
    model: { ...(ref.model || {}), modelKey: `team:${ref.model?.modelKey || ref.model?.modelGuid || ref.model?.title || ''}`, title: `Team view (${parts.length} models)`, modelName: `Team view (${parts.length} models)` },
    takenAt, takenBy: '', trigger: 'team', note: links.filter((l) => !l.includes('\u203a')).join(', '),
    units: 'mm', space: 'revit-internal', includesLinks: true, includesMesh, count: elements.length,
    links, offWorksets: off, shared, grids, team: parts.map((p, i) => ({ label: notes[i].label, takenAt: p.raw.takenAt, takenBy: p.raw.takenBy })),
    elements
  };
  return { raw, notes };
}

/**
 * Old and new snapshots of several models as two snapshots, so Compare works on them unchanged. A model is placed the same
 * way on both sides (as its new scan says): it is compared in its own coordinates, and a project base point that was
 * moved in between is not a change of every element.
 * @param units [{ label, a: old raw, b: new raw, onlyKey, foreign }] the first is the reference. onlyKey: linkKey() of the
 *   linked model to take from the files; without it the model's own elements are taken
 * @returns { A, B, notes: [{ label, aligned }] }
 */
export function mergeForCompare(units) {
  const all = units.flatMap((u) => [u.b, u.a]);
  const sharedOf = (u) => u.b.shared || u.a.shared || all.find((x) => x.shared && sameModel(x, u.b))?.shared || null;
  const ref = units[0], refAt = { shared: sharedOf(ref) };
  const place = units.map((u, i) => (i === 0 || sameModel(u.b, ref.b) ? { shift: [0, 0, 0], rotDeg: 0 } : alignShift({ shared: sharedOf(u) }, refAt)));
  const alone = units.length === 1 && !ref.onlyKey; // one model: its elements stay as they are
  const build = (side) => {
    const elements = [], off = [];
    let takenAt = '', includesMesh = false, grids = [];
    units.forEach((u, i) => {
      const raw = u[side], al = place[i], hostLevel = hostLevelOf(raw, side === 'a' ? u.b : u.a);
      if (al && !grids.length) grids = moveGrids(gridsOf(raw), al);
      const mine = (link) => (u.onlyKey ? !!link && linkKey(link) === u.onlyKey : !link);
      const sh = al && al.shift.some((v) => v) ? al.shift : null;
      const turn = al && Math.abs(al.rotDeg) > TURN_MIN_DEG ? turner(al.cs, al.shift, !!raw.includesMesh) : null;
      for (const e of dropGiantTriangles(raw.elements, raw.addinVersion)) {
        if (!mine(e.link)) continue;
        if (alone) { elements.push(e); continue; }
        const o = { ...e, link: u.label, tm: u.label, tf: !!u.foreign, at: e.bbox }, hl = hostLevel(e); // at: where it is in its own file
        if (hl) o.hl = hl;
        if (!raw.includesMesh) o.nm = true;
        if (turn) turn(o);
        else if (sh && Array.isArray(e.bbox)) o.bbox = e.bbox.map((v, k) => v + sh[k % 3]);
        elements.push(o);
      }
      for (const w of raw.offWorksets || []) if (mine(w.link)) off.push(alone ? w : { ...w, link: u.label });
      if ((Date.parse(raw.takenAt) || 0) > (Date.parse(takenAt) || 0)) takenAt = raw.takenAt;
      if (raw.includesMesh) includesMesh = true;
    });
    const raw = ref[side];
    if (alone) return { ...raw, links: [], skippedHost: false, offWorksets: off, elements, count: elements.length };
    const title = units.length === 1 ? ref.label : `${units.length} models`;
    return {
      format: 'mcsnap', formatVersion: 2, addinVersion: units.map((u) => u[side].addinVersion).sort((x, y) => versionNo(y) - versionNo(x))[0], revitVersion: raw.revitVersion,
      model: { ...(raw.model || {}), modelKey: `scope:${raw.model?.modelKey || raw.model?.modelGuid || raw.model?.title || ''}`, title, modelName: title },
      takenAt, takenBy: '', trigger: 'scope', note: '', units: 'mm', space: 'revit-internal', includesLinks: true, includesMesh, skippedHost: true,
      count: elements.length, links: units.map((u) => u.label), offWorksets: off, shared: refAt.shared, grids, scope: units.map((u) => u.label), team: units.map((u) => ({ label: u.label, takenAt: u[side].takenAt })), elements
    };
  };
  return { A: build('a'), B: build('b'), notes: units.map((u, i) => ({ label: u.label, aligned: !!place[i] })) };
}

/** "2026-12-19T09:30:00+08:00" -> "19 Dec 2026 09:30" (as written, no time-zone conversion). */
/** When a snapshot was taken, on the clock of this computer: the same moment reads the same in every window. */
export function fmtTaken(iso) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(iso || '')) return iso || '';
  const d = new Date(iso), p = (n) => String(n).padStart(2, '0');
  if (isNaN(d)) return iso;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  return `${d.getDate()} ${mon} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
