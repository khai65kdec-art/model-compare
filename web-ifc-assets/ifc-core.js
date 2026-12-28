/* Model Compare - IFC reader core (runs inside the Web Worker; also loadable in Node for tests).
 *
 * Reads one IFC file with web-ifc and returns, for every product with geometry:
 *  - identity: GlobalId, Tag (= Revit ElementId for Revit exports), name, class, type, storey
 *  - properties (Psets, type name, material) for the "data changed" comparison
 *  - real-world bounding box in IFC millimetres (Z up, double precision) for Revit
 *  - a geometry fingerprint (surface area, volume, triangle count) for the "geometry changed" check
 *  - render buffers in Three.js Y-up metres, RELATIVE TO A SHARED ORIGIN so that models placed far
 *    from 0,0,0 (shared coordinates, e.g. 13 km / 33 km) do not shake when zooming in.
 */
/* exported SGParseIfc */
'use strict';

function SGParseIfc(api, WebIFC, bytes, options, onProgress) {
  const opts = options || {};
  const progress = onProgress || (() => {});
  const modelID = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: false });

  try {
    const schema = safeCall(() => api.GetModelSchema(modelID), '');

    progress('Reading storeys, types, materials, properties...');
    const storeyOf = buildStoreyMap(api, WebIFC, modelID);
    const typeOf = buildTypeMap(api, WebIFC, modelID, opts.includeTypeProps !== false);
    const materialOf = buildMaterialMap(api, WebIFC, modelID);
    const propsOf = buildPropertyMap(api, WebIFC, modelID);

    progress('Decoding 3D geometry...');
    let origin = opts.origin || null; // Three.js Y-up metres
    const elements = [];
    let meshCount = 0;
    let vertTotal = 0;
    let triTotal = 0;

    const readMesh = (mesh) => {
      const expressID = mesh.expressID;
      const geoms = mesh.geometries;
      const nGeom = geoms.size();
      if (nGeom === 0) return;

      const parts = [];
      let nVert = 0;
      let nIdx = 0;
      for (let i = 0; i < nGeom; i++) {
        const pg = geoms.get(i);
        const geom = api.GetGeometry(modelID, pg.geometryExpressID);
        const verts = api.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
        const idx = api.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
        if (verts.length >= 18 && idx.length >= 3) {
          parts.push({
            verts: new Float32Array(verts), // copy out of the WASM heap before delete()
            idx: new Uint32Array(idx),
            m: Array.from(pg.flatTransformation),
            c: pg.color ? [pg.color.x, pg.color.y, pg.color.z, pg.color.w] : [0.78, 0.8, 0.83, 1]
          });
          nVert += verts.length / 6;
          nIdx += idx.length;
        }
        geom.delete();
      }
      if (!parts.length) return;

      if (!origin) {
        // First element decides the shared origin (rounded to 100 m): A and B must use the same one.
        const m = parts[0].m;
        origin = [Math.round(m[12] / 100) * 100, Math.round(m[13] / 100) * 100, Math.round(m[14] / 100) * 100];
      }
      const [ox, oy, oz] = origin;

      const positions = new Float32Array(nVert * 3);
      const normals = new Int8Array(nVert * 3);
      const colors = new Uint8Array(nVert * 3);
      const indices = new Uint32Array(nIdx);

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
      let area = 0;
      let volume = 0;
      let refX = NaN, refY = 0, refZ = 0; // reference point for the volume sum (precision)
      let primary = null;
      let minAlpha = 1;

      // world coordinates of this element in double precision (Y-up metres)
      const world = new Float64Array(nVert * 3);
      let vBase = 0;
      let iBase = 0;
      for (const part of parts) {
        const m = part.m;
        const v = part.verts;
        const n = v.length / 6;
        const [cr, cg, cb, ca] = part.c;
        if (!primary || ca > primary[3] + 0.5) primary = part.c;
        if (ca < minAlpha) minAlpha = ca;
        const r8 = clamp255(cr), g8 = clamp255(cg), b8 = clamp255(cb);

        for (let k = 0; k < n; k++) {
          const s = k * 6;
          const x = v[s], y = v[s + 1], z = v[s + 2];
          const nx = v[s + 3], ny = v[s + 4], nz = v[s + 5];
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
          const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
          const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          let tnx = m[0] * nx + m[4] * ny + m[8] * nz;
          let tny = m[1] * nx + m[5] * ny + m[9] * nz;
          let tnz = m[2] * nx + m[6] * ny + m[10] * nz;
          const len = Math.hypot(tnx, tny, tnz) || 1;
          tnx /= len; tny /= len; tnz /= len;

          const o = (vBase + k) * 3;
          world[o] = wx; world[o + 1] = wy; world[o + 2] = wz;
          positions[o] = wx - ox;
          positions[o + 1] = wy - oy;
          positions[o + 2] = wz - oz;
          normals[o] = Math.round(tnx * 127);
          normals[o + 1] = Math.round(tny * 127);
          normals[o + 2] = Math.round(tnz * 127);
          colors[o] = r8; colors[o + 1] = g8; colors[o + 2] = b8;

          if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
          if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
          if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
        }

        const id = part.idx;
        for (let k = 0; k < id.length; k++) indices[iBase + k] = id[k] + vBase;

        // fingerprint: area + signed volume, in double precision
        if (Number.isNaN(refX)) {
          const o0 = vBase * 3;
          refX = world[o0]; refY = world[o0 + 1]; refZ = world[o0 + 2];
        }
        for (let k = 0; k + 2 < id.length; k += 3) {
          const a = (id[k] + vBase) * 3, b = (id[k + 1] + vBase) * 3, c = (id[k + 2] + vBase) * 3;
          const ax = world[a] - refX, ay = world[a + 1] - refY, az = world[a + 2] - refZ;
          const bx = world[b] - refX, by = world[b + 1] - refY, bz = world[b + 2] - refZ;
          const cx = world[c] - refX, cy = world[c + 1] - refY, cz = world[c + 2] - refZ;
          const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
          const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
          const crx = e1y * e2z - e1z * e2y;
          const cry = e1z * e2x - e1x * e2z;
          const crz = e1x * e2y - e1y * e2x;
          area += 0.5 * Math.sqrt(crx * crx + cry * cry + crz * crz);
          volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
        }

        vBase += n;
        iBase += id.length;
      }

      let line = null;
      try { line = api.GetLine(modelID, expressID, false); } catch (_) { /* ignore */ }
      const ifcType = line ? (api.GetNameFromTypeCode(line.type) || 'IFCPRODUCT') : 'IFCPRODUCT';
      const guid = line ? str(line.GlobalId) : '';
      const objectType = line ? str(line.ObjectType) : '';
      const tag = line ? str(line.Tag) : '';
      const roomName = line && ifcType.toUpperCase() === 'IFCSPACE' ? str(line.LongName) : ''; // Name is the number, LongName "Meeting room"
      const name = [roomName, line && str(line.Name)].filter(Boolean).join(' ') || objectType || `${ifcType} #${expressID}`;

      const props = Object.assign({}, propsOf.get(expressID) || {});
      const typeInfo = typeOf.get(expressID);
      if (typeInfo) {
        props['Type'] = typeInfo.name;
        Object.assign(props, typeInfo.props);
      }
      if (objectType) props['ObjectType'] = objectType;
      const mat = materialOf.get(expressID);
      if (mat) props['Material'] = mat;
      const layers = materialOf.layers.get(expressID);
      if (layers) props['Material layers'] = layers;
      if (line && line.PredefinedType && str(line.PredefinedType)) props['PredefinedType'] = str(line.PredefinedType);

      elements.push({
        expressID,
        guid: guid || `NO_GUID_${expressID}`,
        tag,
        name,
        ifcType: ifcType.toUpperCase(),
        storey: storeyOf.get(expressID) || '(No storey)',
        props,
        // IFC world, millimetres, Z up: X = x, Y = -z(three), Z = y(three)
        bboxMm: [
          round1(minX * 1000), round1(-maxZ * 1000), round1(minY * 1000),
          round1(maxX * 1000), round1(-minZ * 1000), round1(maxY * 1000)
        ],
        area: Math.round(area * 1e6) / 1e6,        // m2
        volume: Math.round(Math.abs(volume) * 1e9) / 1e9, // m3
        triCount: nIdx / 3,
        color: [primary[0], primary[1], primary[2], minAlpha],
        positions,
        normals,
        colors,
        indices
      });

      vertTotal += nVert;
      triTotal += nIdx / 3;
      meshCount++;
      if (meshCount % 500 === 0) progress(`Decoded ${meshCount.toLocaleString()} elements...`);
    };
    api.StreamAllMeshes(modelID, readMesh);
    // web-ifc leaves the rooms out. They are listed and compared like the rooms of a snapshot, and not drawn unless switched on.
    try { if (idsOfType(api, modelID, WebIFC.IFCSPACE).length) api.StreamAllMeshesWithTypes(modelID, [WebIFC.IFCSPACE], readMesh); } catch (_) { /* rooms without a usable shape */ }

    let grids = [];
    try { grids = readGrids(api, WebIFC, modelID); } catch (_) { grids = []; }

    return {
      schema,
      grids,
      origin: origin || [0, 0, 0],
      elements,
      stats: { elements: elements.length, vertices: vertTotal, triangles: triTotal }
    };
  } finally {
    api.CloseModel(modelID);
  }

  // ---------------------------------------------------------------- helpers

  function clamp255(v) {
    return Math.max(0, Math.min(255, Math.round(v * 255)));
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function safeCall(fn, fallback) {
    try { return fn(); } catch (_) { return fallback; }
  }
}

function str(val) {
  if (val == null) return '';
  if (typeof val === 'object') {
    if ('value' in val) return val.value == null ? '' : String(val.value);
    return '';
  }
  return String(val);
}

function refId(val) {
  return val && typeof val === 'object' && 'value' in val ? val.value : (typeof val === 'number' ? val : 0);
}

function vecToArray(vec) {
  const out = [];
  for (let i = 0; i < vec.size(); i++) out.push(vec.get(i));
  return out;
}

function idsOfType(api, modelID, type) {
  try {
    return vecToArray(api.GetLineIDsWithType(modelID, type, true));
  } catch (_) {
    try { return vecToArray(api.GetLineIDsWithType(modelID, type)); } catch (__) { return []; }
  }
}

function getLine(api, modelID, id) {
  try { return api.GetLine(modelID, id, false); } catch (_) { return null; }
}

function asList(v) {
  if (Array.isArray(v)) return v;
  if (v == null) return [];
  return [v];
}

/** IfcValue -> display string. Numbers keep full precision; the comparison rounds them. */
function valueToString(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(valueToString).join(', ');
  if (typeof v === 'object') {
    if ('value' in v) {
      const raw = v.value;
      if (typeof raw === 'boolean') return raw ? 'True' : 'False';
      if (v.type !== 1 && (raw === '.T.' || raw === 'T')) return 'True'; // type 1 = text: a Mark "T" stays "T"
      if (v.type !== 1 && (raw === '.F.' || raw === 'F')) return 'False';
      return raw == null ? '' : String(raw);
    }
    return '';
  }
  return String(v);
}

/** Metres per length unit, or radians per angle unit, of one IfcSIUnit / IfcConversionBasedUnit line; 0 = unknown. */
function unitScale(api, modelID, u, depth = 0) {
  const prefixes = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 0.001, MICRO: 1e-6 };
  if (!u || depth > 3) return 0;
  if (u.ConversionFactor) {
    const f = getLine(api, modelID, refId(u.ConversionFactor)); // e.g. FOOT = 0.3048 x METRE
    const n = f ? Number(str(f.ValueComponent)) * unitScale(api, modelID, getLine(api, modelID, refId(f.UnitComponent)), depth + 1) : 0;
    if (n > 0) return n;
  }
  const name = str(u.Name);
  if (/METRE|RADIAN/i.test(name)) return prefixes[str(u.Prefix)] || 1;
  return /foot|feet/i.test(name) ? 0.3048 : /inch/i.test(name) ? 0.0254 : /degree/i.test(name) ? Math.PI / 180 : 0;
}

/**
 * Metres per file length unit ('LENGTHUNIT') or radians per file angle unit ('PLANEANGLEUNIT'). The project says which unit
 * the file uses: a file in feet also holds the metre, as the base of the foot.
 */
function fileUnit(api, WebIFC, modelID, kind) {
  const ofKind = (id) => { const u = getLine(api, modelID, id); return u && str(u.UnitType) === kind ? unitScale(api, modelID, u) : 0; };
  for (const pid of idsOfType(api, modelID, WebIFC.IFCPROJECT)) {
    const set = getLine(api, modelID, refId(getLine(api, modelID, pid)?.UnitsInContext));
    for (const r of asList(set?.Units)) { const n = ofKind(refId(r)); if (n) return n; }
  }
  // no units on the project: the first unit of that kind in the file
  for (const type of [WebIFC.IFCCONVERSIONBASEDUNIT, WebIFC.IFCSIUNIT]) for (const id of idsOfType(api, modelID, type)) { const n = ofKind(id); if (n) return n; }
  return kind === 'LENGTHUNIT' ? 0.001 : 1;
}

/**
 * Grid lines in IFC world millimetres: [{ tag, x0, y0, x1, y1, part? }], see grid-label.js. Used to describe a location as
 * "E-2" like a clash report. A curved axis comes as short pieces with the same `part`.
 */
function readGrids(api, WebIFC, modelID) {
  const scale = fileUnit(api, WebIFC, modelID, 'LENGTHUNIT') * 1000;
  const rad = fileUnit(api, WebIFC, modelID, 'PLANEANGLEUNIT');
  const num = (v) => (v && typeof v === 'object' && 'value' in v ? Number(v.value) : Number(v));
  const coords = (id) => { const p = getLine(api, modelID, id); return p ? asList(p.Coordinates || p.DirectionRatios).map(num) : [0, 0, 0]; };
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // matrix = { x, y, z (axes), o (origin) } in file units
  const ident = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], o: [0, 0, 0] };
  const apply = (m, p) => [0, 1, 2].map((k) => m.o[k] + m.x[k] * p[0] + m.y[k] * (p[1] || 0) + m.z[k] * (p[2] || 0));
  const mul = (a, b) => ({ x: norm(apply({ ...a, o: [0, 0, 0] }, b.x)), y: norm(apply({ ...a, o: [0, 0, 0] }, b.y)), z: norm(apply({ ...a, o: [0, 0, 0] }, b.z)), o: apply(a, b.o) });
  const axis2 = (id) => {
    const a = getLine(api, modelID, id);
    if (!a) return ident;
    const o = coords(refId(a.Location)).concat([0, 0, 0]).slice(0, 3);
    const z = a.Axis ? norm(coords(refId(a.Axis)).concat([0, 0, 1]).slice(0, 3)) : [0, 0, 1];
    let x = a.RefDirection ? coords(refId(a.RefDirection)).concat([0, 0, 0]).slice(0, 3) : [1, 0, 0];
    const y = norm(cross(z, x));
    x = norm(cross(y, z));
    return { x, y, z, o };
  };
  const cache = new Map();
  const placement = (id, depth = 0) => {
    if (!id || depth > 50) return ident;
    if (cache.has(id)) return cache.get(id);
    const lp = getLine(api, modelID, id);
    const m = lp ? mul(lp.PlacementRelTo ? placement(refId(lp.PlacementRelTo), depth + 1) : ident, axis2(refId(lp.RelativePlacement))) : ident;
    cache.set(id, m);
    return m;
  };
  const arc = (cx, cy, r, from, sweep) => { // points along an arc, a piece every 5 degrees
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 36)));
    return Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(from + sweep * i / n), cy + r * Math.sin(from + sweep * i / n), 0]);
  };
  const TURN = 2 * Math.PI, turn = (a) => ((a % TURN) + TURN) % TURN;
  const arcOf3 = (p, q, r) => { // through three points; null when they are in line
    const d = 2 * (p[0] * (q[1] - r[1]) + q[0] * (r[1] - p[1]) + r[0] * (p[1] - q[1]));
    const size = Math.hypot(r[0] - p[0], r[1] - p[1]);
    if (Math.abs(d) < 1e-9 * size * size || !size) return null;
    const s2 = (a) => a[0] * a[0] + a[1] * a[1];
    const cx = (s2(p) * (q[1] - r[1]) + s2(q) * (r[1] - p[1]) + s2(r) * (p[1] - q[1])) / d, cy = (s2(p) * (r[0] - q[0]) + s2(q) * (p[0] - r[0]) + s2(r) * (q[0] - p[0])) / d;
    const at = (a) => Math.atan2(a[1] - cy, a[0] - cx), from = at(p), end = turn(at(r) - from);
    return arc(cx, cy, Math.hypot(p[0] - cx, p[1] - cy), from, turn(at(q) - from) <= end ? end : end - TURN);
  };
  /** { pts, curved } of an axis: IfcPolyline, IfcIndexedPolyCurve (IFC4) or a trimmed line / circle; null = another curve. */
  const axisPoints = (c) => {
    if (!c) return null;
    if (c.BasisCurve) {
      const base = getLine(api, modelID, refId(c.BasisCurve));
      const ends = [c.Trim1, c.Trim2].map((t) => {
        const o = { p: null, v: null };
        for (const x of asList(t)) { if (x && x.type === 5) o.p = coords(refId(x)); else if (x != null) o.v = num(x); }
        return o;
      });
      if (!base) return null;
      if (base.Radius) {
        const m = axis2(refId(base.Position)), r = num(base.Radius), x0 = Math.atan2(m.x[1], m.x[0]);
        const at = (e) => (e.v != null ? x0 + e.v * rad : e.p ? Math.atan2(e.p[1] - m.o[1], e.p[0] - m.o[0]) : null);
        const a = at(ends[0]), b = at(ends[1]);
        if (a == null || b == null) return null;
        const fwd = str(c.SenseAgreement) !== 'false';
        return { pts: arc(m.o[0], m.o[1], r, a, fwd ? turn(b - a) || TURN : -(turn(a - b) || TURN)), curved: true };
      }
      if (base.Pnt) {
        const o = coords(refId(base.Pnt)), v = getLine(api, modelID, refId(base.Dir)), d = v ? norm(coords(refId(v.Orientation)).concat([0, 0]).slice(0, 3)) : null, len = v ? num(v.Magnitude) : 0;
        const pts = ends.map((e) => e.p || (d && e.v != null ? [0, 1, 2].map((k) => (o[k] || 0) + d[k] * len * e.v) : null));
        return pts[0] && pts[1] ? { pts } : null;
      }
      return null;
    }
    if (!Array.isArray(c.Points)) {
      const all = asList(getLine(api, modelID, refId(c.Points))?.CoordList).map((p) => asList(p).map(num));
      const segs = asList(c.Segments).map((g) => asList(g && g.value).map((i) => all[Number(i) - 1]).filter(Boolean));
      if (!segs.length) return { pts: all, curved: all.length > 2 };
      const pts = [];
      for (const g of segs) pts.push(...((g.length === 3 && arcOf3(...g)) || g));
      return { pts, curved: pts.length > 2 };
    }
    return { pts: c.Points.map((p) => coords(refId(p))) };
  };
  const out = [];
  let part = 0;
  for (const gid of idsOfType(api, modelID, WebIFC.IFCGRID)) {
    const g = getLine(api, modelID, gid);
    if (!g) continue;
    const m = placement(refId(g.ObjectPlacement));
    for (const list of [g.UAxes, g.VAxes, g.WAxes]) {
      for (const ref of asList(list)) {
        const ax = getLine(api, modelID, refId(ref));
        if (!ax) continue;
        const line = axisPoints(getLine(api, modelID, refId(ax.AxisCurve)));
        if (!line || line.pts.length < 2) continue;
        const pts = (line.curved ? line.pts : [line.pts[0], line.pts[line.pts.length - 1]]).map((p) => apply(m, p));
        if (line.curved) part++;
        for (let i = 1; i < pts.length; i++) {
          const [a, b] = [pts[i - 1], pts[i]];
          if (a[0] === b[0] && a[1] === b[1]) continue;
          out.push({ tag: str(ax.AxisTag), x0: a[0] * scale, y0: a[1] * scale, x1: b[0] * scale, y1: b[1] * scale, ...(line.curved ? { part } : null) });
        }
      }
    }
  }
  return out;
}

function buildStoreyMap(api, WebIFC, modelID) {
  const storeyName = new Map();
  for (const sid of idsOfType(api, modelID, WebIFC.IFCBUILDINGSTOREY)) {
    const st = getLine(api, modelID, sid);
    if (st) storeyName.set(sid, str(st.Name) || str(st.LongName) || `Storey #${sid}`);
  }

  // Parts of an aggregate (stair flights of a stair, panels of a curtain wall, rooms of a storey...)
  const children = [], parentOf = new Map();
  for (const rid of idsOfType(api, modelID, WebIFC.IFCRELAGGREGATES)) {
    const rel = getLine(api, modelID, rid);
    if (!rel) continue;
    const parent = refId(rel.RelatingObject);
    for (const r of asList(rel.RelatedObjects)) { children.push([parent, refId(r)]); parentOf.set(refId(r), parent); }
  }
  /** The storey a spatial element is, or is in (a room of the storey). */
  const storeyAt = (id) => {
    for (let n = 0; id && n < 20; n++, id = parentOf.get(id)) if (storeyName.has(id)) return storeyName.get(id);
    return '';
  };

  const of = new Map();
  for (const rid of idsOfType(api, modelID, WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE)) {
    const rel = getLine(api, modelID, rid);
    if (!rel) continue;
    const name = storeyAt(refId(rel.RelatingStructure));
    if (!name) continue;
    for (const r of asList(rel.RelatedElements)) {
      const id = refId(r);
      if (id) of.set(id, name);
    }
  }

  // the parts inherit the storey
  for (const id of storeyName.keys()) if (!of.has(id)) of.set(id, storeyName.get(id));
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const [p, c] of children) {
      if (!of.has(c) && of.has(p)) { of.set(c, of.get(p)); changed = true; }
    }
    if (!changed) break;
  }
  return of;
}

function readPropertySet(api, modelID, psetId, cache) {
  if (cache.has(psetId)) return cache.get(psetId);
  let out = null;
  const pset = getLine(api, modelID, psetId);
  if (pset && Array.isArray(pset.HasProperties)) {
    out = {};
    const psetName = str(pset.Name) || 'Pset';
    for (const pr of pset.HasProperties) {
      const prop = getLine(api, modelID, refId(pr));
      if (!prop) continue;
      const key = str(prop.Name);
      if (!key) continue;
      let val = '';
      if (prop.NominalValue !== undefined) val = valueToString(prop.NominalValue);
      else if (prop.EnumerationValues !== undefined) val = valueToString(prop.EnumerationValues);
      else if (prop.ListValues !== undefined) val = valueToString(prop.ListValues);
      if (val !== '') out[`${psetName}.${key}`] = val;
    }
  }
  cache.set(psetId, out);
  return out;
}

function buildPropertyMap(api, WebIFC, modelID) {
  const of = new Map();
  const cache = new Map();
  for (const rid of idsOfType(api, modelID, WebIFC.IFCRELDEFINESBYPROPERTIES)) {
    const rel = getLine(api, modelID, rid);
    if (!rel) continue;
    const props = readPropertySet(api, modelID, refId(rel.RelatingPropertyDefinition), cache);
    if (!props) continue; // quantity sets are skipped: geometry is compared separately
    for (const r of asList(rel.RelatedObjects)) {
      const id = refId(r);
      if (!id) continue;
      let m = of.get(id);
      if (!m) { m = {}; of.set(id, m); }
      Object.assign(m, props);
    }
  }
  return of;
}

function buildTypeMap(api, WebIFC, modelID, includeTypeProps) {
  const of = new Map();
  const cache = new Map();
  const typeCache = new Map();
  for (const rid of idsOfType(api, modelID, WebIFC.IFCRELDEFINESBYTYPE)) {
    const rel = getLine(api, modelID, rid);
    if (!rel) continue;
    const tid = refId(rel.RelatingType);
    let info = typeCache.get(tid);
    if (!info) {
      const t = getLine(api, modelID, tid);
      info = { name: t ? (str(t.Name) || `Type #${tid}`) : `Type #${tid}`, props: {} };
      if (t && includeTypeProps && Array.isArray(t.HasPropertySets)) {
        for (const ps of t.HasPropertySets) {
          const p = readPropertySet(api, modelID, refId(ps), cache);
          if (!p) continue;
          for (const [k, v] of Object.entries(p)) info.props[`[Type] ${k}`] = v;
        }
      }
      typeCache.set(tid, info);
    }
    for (const r of asList(rel.RelatedObjects)) {
      const id = refId(r);
      if (id) of.set(id, info);
    }
  }
  return of;
}

function buildMaterialMap(api, WebIFC, modelID) {
  const of = new Map();
  of.layers = new Map(); // element -> its layers, when the layer set has a name of its own: "Material" shows only that name
  const nameCache = new Map(), layersOf = new Map();
  const mm = fileUnit(api, WebIFC, modelID, 'LENGTHUNIT') * 1000; // thicknesses are shown in mm, whatever the unit of the file

  const materialName = (id, depth = 0) => {
    if (!id || depth > 4) return '';
    if (nameCache.has(id)) return nameCache.get(id);
    const m = getLine(api, modelID, id);
    let name = '';
    if (m) {
      if (m.ForLayerSet) name = materialName(refId(m.ForLayerSet), depth + 1);            // LayerSetUsage
      else if (m.MaterialLayers) {                                                        // LayerSet
        const layers = m.MaterialLayers.map((l) => {
          const layer = getLine(api, modelID, refId(l));
          const mat = layer ? materialName(refId(layer.Material), depth + 1) : '';
          const t = layer && layer.LayerThickness ? Number(str(layer.LayerThickness)) : null;
          return t != null && !Number.isNaN(t) ? `${mat} ${Math.round(t * mm * 10) / 10}` : mat;
        }).join(' | ');
        name = str(m.LayerSetName) || layers;
        if (name !== layers) layersOf.set(id, layers);
      } else if (m.Materials) name = m.Materials.map((x) => materialName(refId(x), depth + 1)).join(' | '); // List
      else if (m.ForProfileSet) name = materialName(refId(m.ForProfileSet), depth + 1);
      else if (m.MaterialProfiles) name = str(m.Name) || m.MaterialProfiles.map((p) => {
        const pl = getLine(api, modelID, refId(p));
        return pl ? materialName(refId(pl.Material), depth + 1) : '';
      }).join(' | ');
      else if (m.MaterialConstituents) name = str(m.Name) || m.MaterialConstituents.map((c) => {
        const cl = getLine(api, modelID, refId(c));
        return cl ? materialName(refId(cl.Material), depth + 1) : '';
      }).join(' | ');
      else name = str(m.Name);
    }
    nameCache.set(id, name);
    return name;
  };

  for (const rid of idsOfType(api, modelID, WebIFC.IFCRELASSOCIATESMATERIAL)) {
    const rel = getLine(api, modelID, rid);
    if (!rel) continue;
    const mid = refId(rel.RelatingMaterial), name = materialName(mid);
    if (!name) continue;
    const layers = layersOf.get(mid) || layersOf.get(refId(getLine(api, modelID, mid)?.ForLayerSet));
    for (const r of asList(rel.RelatedObjects)) {
      const id = refId(r);
      if (!id) continue;
      of.set(id, name);
      if (layers) of.layers.set(id, layers);
    }
  }
  return of;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SGParseIfc };
}
