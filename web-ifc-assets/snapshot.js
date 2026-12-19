// Model Compare - Revit snapshot files (.mcsnap.json.gz) -> the same element objects the IFC reader makes,
// so compareModels(), the tables, filters, cuts, Excel/PDF and Jump to Revit work unchanged.
// Pure functions, no DOM: tested in Node.

export const SNAPSHOT_RE = /\.mcsnap(\.json)?(\.gz)?$|\.json\.gz$/i;

/** Reads a snapshot File/Blob (gzip or plain JSON) and returns the parsed object. */
export async function readSnapshotFile(file) {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  const gz = head[0] === 0x1f && head[1] === 0x8b;
  let text;
  if (gz) {
    const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
    text = await new Response(stream).text();
  } else {
    text = await file.text();
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (_) {
    throw new Error('This is not a valid snapshot file (it could not be read).');
  }
  if (raw.format !== 'mcsnap' || !Array.isArray(raw.elements)) throw new Error('Not a Model Compare snapshot file.');
  if (raw.formatVersion > 1) throw new Error('This snapshot was made by a newer add-in. Update Model Compare.');
  return raw;
}

// Revit bookkeeping parameters that change on every save and would flag every element as changed
const NOISE_PARAMS = new Set(['Edited by']);
const CAD_CAT_RE = /\.(dwg|dxf|dgn|skp|sat|ifc|rvt)$/i;
const NON_MODEL_CAT_RE = /^(<.*>|Sheets|Cameras|Curtain Wall Grids|Railing Rail Path Extension Lines|Scope Boxes|Views|Viewports)$/i; // sketches, sheets, helper lines
const MIN_BOX_MM = 20; // draw very thin elements at least this thick so they can be seen and picked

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

/**
 * Mesh stored by the add-in: mv = integer mm offsets from the box minimum (x y z ...), mi = triangle vertex indices.
 * Returns scene-space buffers with flat normals (one vertex per triangle corner), or null when it is not usable.
 */
function meshBuffers(e, b, origin, rgb) {
  const mv = e.mv, mi = e.mi;
  if (!Array.isArray(mv) || !Array.isArray(mi) || mi.length < 3 || mi.length % 3 || mv.length % 3) return null;
  const nV = mv.length / 3;
  const [ox, oy, oz] = origin;
  const nTri = mi.length / 3;
  const positions = new Float32Array(nTri * 9);
  const normals = new Int8Array(nTri * 9);
  const colors = new Uint8Array(nTri * 9);
  const indices = new Uint32Array(nTri * 3);
  const p = new Float64Array(9);
  for (let t = 0; t < nTri; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = mi[t * 3 + k];
      if (!(vi >= 0 && vi < nV)) return null;
      // world mm (X, Y, Z up) -> scene metres (X, Z, -Y), relative to the shared origin
      const X = b[0] + mv[vi * 3], Y = b[1] + mv[vi * 3 + 1], Z = b[2] + mv[vi * 3 + 2];
      p[k * 3] = X / 1000 - ox;
      p[k * 3 + 1] = Z / 1000 - oy;
      p[k * 3 + 2] = -Y / 1000 - oz;
    }
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2];
    const vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx = Math.round((nx / len) * 127); ny = Math.round((ny / len) * 127); nz = Math.round((nz / len) * 127);
    for (let k = 0; k < 3; k++) {
      const o = (t * 3 + k) * 3;
      positions[o] = p[k * 3]; positions[o + 1] = p[k * 3 + 1]; positions[o + 2] = p[k * 3 + 2];
      normals[o] = nx; normals[o + 1] = ny; normals[o + 2] = nz;
      colors[o] = rgb[0]; colors[o + 1] = rgb[1]; colors[o + 2] = rgb[2];
      indices[t * 3 + k] = t * 3 + k;
    }
  }
  return { positions, normals, colors, indices };
}

const CAT_COLORS = {
  WALLS: [200, 196, 188], FLOORS: [180, 186, 194], ROOFS: [196, 170, 160], CEILINGS: [210, 210, 214],
  COLUMNS: [170, 176, 186], 'STRUCTURAL COLUMNS': [170, 176, 186], 'STRUCTURAL FRAMING': [176, 170, 184],
  DOORS: [196, 160, 120], WINDOWS: [150, 190, 214], DUCTS: [150, 200, 170], PIPES: [140, 190, 200], 'CABLE TRAYS': [214, 190, 130]
};
const DEFAULT_RGB = [200, 205, 212];

function num(v) { return Number.isFinite(v) ? v : 0; }

/**
 * Snapshot -> the object the IFC worker returns: { schema, grids, origin, elements, stats }.
 * @param origin shared scene origin in Three.js Y-up metres; null = take it from the first element
 */
export function snapshotToParsed(raw, origin) {
  const els = raw.elements;
  let org = origin;
  if (!org) {
    const f = els.find((e) => Array.isArray(e.bbox) && e.bbox.length === 6 && !CAD_CAT_RE.test(String(e.cat || '')) && !NON_MODEL_CAT_RE.test(String(e.cat || '')));
    org = f ? [Math.round(((f.bbox[0] + f.bbox[3]) / 2000) / 100) * 100, Math.round(((f.bbox[2] + f.bbox[5]) / 2000) / 100) * 100, Math.round((-(f.bbox[1] + f.bbox[4]) / 2000) / 100) * 100] : [0, 0, 0];
  }
  const elements = [];
  let n = 0;
  for (const e of els) {
    if (!Array.isArray(e.bbox) || e.bbox.length !== 6) continue;
    if (CAD_CAT_RE.test(String(e.cat || '')) || NON_MODEL_CAT_RE.test(String(e.cat || ''))) continue; // CAD imports (older snapshots) have huge, meaningless boxes
    const b = e.bbox.map(num);
    // normalise and give thin elements some thickness (drawing only; the stored bbox stays exact)
    const draw = [Math.min(b[0], b[3]), Math.min(b[1], b[4]), Math.min(b[2], b[5]), Math.max(b[0], b[3]), Math.max(b[1], b[4]), Math.max(b[2], b[5])];
    for (let a = 0; a < 3; a++) {
      if (draw[a + 3] - draw[a] < MIN_BOX_MM) {
        const c = (draw[a] + draw[a + 3]) / 2;
        draw[a] = c - MIN_BOX_MM / 2; draw[a + 3] = c + MIN_BOX_MM / 2;
      }
    }
    const rgb = CAT_COLORS[String(e.cat || '').toUpperCase()] || DEFAULT_RGB;
    const mesh = meshBuffers(e, b, org, rgb);
    const buf = mesh || boxBuffers(draw, org, rgb);

    const props = {};
    if (e.p) for (const [k, v] of Object.entries(e.p)) if (!NOISE_PARAMS.has(k)) props[k] = v;
    if (e.type) props.Type = e.type;
    if (e.family) props.Family = e.family;
    if (e.phase) props.Phase = e.phase;
    if (e.workset) props.Workset = e.workset;
    if (e.link) props['Linked model'] = e.link;

    const name = e.family && e.type ? `${e.family}: ${e.type}` : (e.type || e.family || `${e.cat || 'Element'} ${e.id}`);
    n++;
    elements.push({
      expressID: n,
      guid: e.guid || `NO_GUID_${e.uid || e.id}`,
      tag: e.id != null ? String(e.id) : '',
      uid: e.uid || '',
      lk: e.lk || '',
      name,
      ifcType: String(e.cat || 'ELEMENT').toUpperCase(),
      storey: e.level || '(No storey)',
      props,
      bboxMm: [b[0], b[1], b[2], b[3], b[4], b[5]].map((v) => Math.round(v * 10) / 10),
      area: num(e.area),
      volume: num(e.vol),
      triCount: mesh ? buf.indices.length / 3 : 12,
      hasMesh: !!mesh,
      color: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1],
      ...buf
    });
  }
  return {
    schema: 'Revit snapshot',
    grids: [],
    origin: org,
    elements,
    stats: { elements: elements.length, vertices: elements.reduce((s, x) => s + x.positions.length / 3, 0), triangles: elements.reduce((s, x) => s + x.triCount, 0), meshes: elements.filter((x) => x.hasMesh).length },
    snapshot: {
      takenAt: raw.takenAt, takenBy: raw.takenBy, trigger: raw.trigger, note: raw.note,
      model: raw.model?.title || '', revit: raw.revitVersion, links: raw.links || [], includesMesh: !!raw.includesMesh
    }
  };
}

/** "2026-12-19T09:30:00+08:00" -> "19 Dec 2026 09:30" (as written, no time-zone conversion). */
export function fmtTaken(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso || '');
  if (!m) return iso || '';
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1];
  return `${Number(m[3])} ${mon} ${m[1]} ${m[4]}:${m[5]}`;
}
