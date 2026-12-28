// Model Compare - clash engine (pure functions, no DOM): runs in clash-worker.js and in Node tests.
//
// Geometry is in scene metres (as produced by ifc-core.js). A model is
//   { name, disc, pos: Float32Array (xyz...), idx: Uint32Array (global vertex indices),
//     els: [{ ifcType, idxStart, idxCount, mesh?, off?, id?, own? }] }   (id = GUID, own = not from a linked model)
// An element of a Revit snapshot has `mesh` { mv, mi } (mm, Z up, relative to its box corner, shared by identical
// elements) and `off` (scene metres) instead of a range in pos / idx.
// A test is
//   { id, name, a: 'MEP', b: 'CST', type: 'hard' | 'clearance', tolMm, clearMm, ignore: ['IFCSPACE', ...] }
// Result: [{ test, a: [model, el], b: [model, el], kind: 'Hard' | 'Penetration' | 'Clearance',
//            distMm (negative = penetration depth), point: [x, y, z] (scene m) }]

const EPS = 1e-7;

// ------------------------------------------------------------------ classes

/*
 * An IFC file calls an element by its IFC class (IFCPIPESEGMENT), a Revit snapshot by its Revit category (PIPES). Every rule
 * below knows both, so the same model gives the same clashes whichever way it was opened.
 */
/** MEP "runs": a duct / pipe / tray passing through a wall or slab is a penetration (needs an opening / sleeve). */
const MEP_RUN = /^IFC(FLOWSEGMENT|PIPESEGMENT|DUCTSEGMENT|CABLECARRIERSEGMENT|CABLESEGMENT|FLOWFITTING|PIPEFITTING|DUCTFITTING|CABLECARRIERFITTING)$/;
const MEP_RUN_CAT = /^((FLEX )?(PIPES|DUCTS)|(PIPE|DUCT) (FITTINGS|INSULATIONS|PLACEHOLDERS)|DUCT LININGS|CABLE TRAYS|CABLE TRAY FITTINGS|CONDUITS|CONDUIT FITTINGS|MEP FABRICATION (PIPEWORK|DUCTWORK|CONTAINMENT))$/;
const HOST = /^IFC(WALL|WALLSTANDARDCASE|WALLELEMENTEDCASE|SLAB|SLABSTANDARDCASE|SLABELEMENTEDCASE|ROOF|PLATE|CURTAINWALL)$/;
const HOST_CAT = /^(WALLS|FLOORS|ROOFS|CURTAIN PANELS|CURTAIN SYSTEMS)$/;
export const ALWAYS_IGNORED = ['IFCSPACE', 'IFCOPENINGELEMENT', 'IFCANNOTATION', 'IFCGRID', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY', 'IFCVIRTUALELEMENT', 'IFCZONE'];
/** Revit categories that are not something built: rooms, openings, helper lines, terrain (IfcSite in an IFC file). */
const IGNORED_CAT = /^(ROOMS|SPACES|AREAS|HVAC ZONES|ZONES|MASS|MASS .*|TOPOGRAPHY|TOPOSOLID|TOPOSOLID .*|.*\bOPENINGS?|.*\bOPENING CUT|CENTER ?LINES?|LINES|PROPERTY LINES|PROPERTY LINE SEGMENTS|GRIDS|LEVELS|REFERENCE (PLANES|LINES|POINTS)|SCOPE BOXES|MATCHLINE|INTERNAL ORIGIN|SURVEY POINT|PROJECT BASE POINT|ANALYTICAL .*|.* TAGS|DETAIL ITEMS|LEGEND COMPONENTS|(PIPING|DUCT) SYSTEMS)$/;
/** Never tested, whatever the ignore list says. */
export function neverTested(type) { return ALWAYS_IGNORED.includes(type) || IGNORED_CAT.test(type); }

/** What an IFC class in an ignore list means for a Revit snapshot. */
const CATS_OF = {
  COVERING: ['CEILINGS', 'PIPE INSULATIONS', 'DUCT INSULATIONS', 'DUCT LININGS'],
  WALL: ['WALLS'], WALLSTANDARDCASE: ['WALLS'], SLAB: ['FLOORS', 'SLAB EDGES'], ROOF: ['ROOFS'], DOOR: ['DOORS'], WINDOW: ['WINDOWS'],
  COLUMN: ['COLUMNS', 'STRUCTURAL COLUMNS'], BEAM: ['STRUCTURAL FRAMING'], MEMBER: ['CURTAIN WALL MULLIONS'], PLATE: ['CURTAIN PANELS'],
  CURTAINWALL: ['CURTAIN SYSTEMS'], STAIR: ['STAIRS', 'RUNS', 'LANDINGS'], STAIRFLIGHT: ['RUNS'], RAMP: ['RAMPS'], RAMPFLIGHT: ['RAMPS'],
  RAILING: ['RAILINGS', 'TOP RAILS', 'HANDRAILS', 'BALUSTERS'], FOOTING: ['STRUCTURAL FOUNDATIONS'],
  FURNISHINGELEMENT: ['FURNITURE', 'FURNITURE SYSTEMS', 'CASEWORK'], FURNITURE: ['FURNITURE', 'FURNITURE SYSTEMS', 'CASEWORK'], SYSTEMFURNITUREELEMENT: ['FURNITURE SYSTEMS'],
  BUILDINGELEMENTPROXY: ['GENERIC MODELS', 'SPECIALTY EQUIPMENT'], GEOGRAPHICELEMENT: ['PLANTING', 'ENTOURAGE'],
  REINFORCINGBAR: ['STRUCTURAL REBAR', 'REBAR'], REINFORCINGMESH: ['STRUCTURAL FABRIC REINFORCEMENT', 'STRUCTURAL FABRIC AREAS'], MECHANICALFASTENER: ['STRUCTURAL CONNECTIONS'],
  FLOWSEGMENT: ['PIPES', 'DUCTS', 'FLEX PIPES', 'FLEX DUCTS', 'CABLE TRAYS', 'CONDUITS'], FLOWFITTING: ['PIPE FITTINGS', 'DUCT FITTINGS', 'CABLE TRAY FITTINGS', 'CONDUIT FITTINGS'],
  PIPESEGMENT: ['PIPES', 'FLEX PIPES'], PIPEFITTING: ['PIPE FITTINGS'], DUCTSEGMENT: ['DUCTS', 'FLEX DUCTS'], DUCTFITTING: ['DUCT FITTINGS'],
  CABLECARRIERSEGMENT: ['CABLE TRAYS', 'CONDUITS'], CABLECARRIERFITTING: ['CABLE TRAY FITTINGS', 'CONDUIT FITTINGS'], CABLESEGMENT: ['WIRES'],
  FLOWCONTROLLER: ['PIPE ACCESSORIES', 'DUCT ACCESSORIES'], VALVE: ['PIPE ACCESSORIES'], DAMPER: ['DUCT ACCESSORIES'],
  FLOWTERMINAL: ['AIR TERMINALS', 'PLUMBING FIXTURES', 'LIGHTING FIXTURES', 'SPRINKLERS', 'ELECTRICAL FIXTURES'],
  AIRTERMINAL: ['AIR TERMINALS'], SANITARYTERMINAL: ['PLUMBING FIXTURES'], LIGHTFIXTURE: ['LIGHTING FIXTURES'], FIRESUPPRESSIONTERMINAL: ['SPRINKLERS'],
  ELECTRICAPPLIANCE: ['ELECTRICAL FIXTURES'], ELECTRICDISTRIBUTIONBOARD: ['ELECTRICAL EQUIPMENT'],
  ENERGYCONVERSIONDEVICE: ['MECHANICAL EQUIPMENT'], FLOWMOVINGDEVICE: ['MECHANICAL EQUIPMENT'], UNITARYEQUIPMENT: ['MECHANICAL EQUIPMENT']
};

/**
 * The ignore box of a test as a list. Revit categories have spaces ("Cable Trays"), so names are separated by commas, semicolons
 * or lines; IFC classes may also be separated by spaces only.
 */
export function parseIgnore(text) {
  const out = [];
  for (const part of String(text || '').split(/[,;\n\r\t]+/)) {
    const words = part.trim().toUpperCase().split(/\s+/).filter(Boolean);
    out.push(...words.filter((w) => /^IFC/.test(w)));
    const cat = words.filter((w) => !/^IFC/.test(w)).join(' ');
    if (cat) out.push(cat);
  }
  return out;
}

/** Every type name (IFC class or Revit category, upper case) that an ignore list leaves out. */
export function ignoreSet(list) {
  const out = new Set();
  for (const raw of list || []) {
    const t = String(raw).trim().toUpperCase();
    if (!t) continue;
    out.add(t);
    for (const c of CATS_OF[t.replace(/^IFC/, '')] || []) if (/^IFC/.test(t)) out.add(c);
  }
  return out;
}

const isRun = (t) => MEP_RUN.test(t) || MEP_RUN_CAT.test(t);
const isHost = (t) => HOST.test(t) || HOST_CAT.test(t);
export function isPenetration(typeA, typeB) {
  return (isRun(typeA) && isHost(typeB)) || (isRun(typeB) && isHost(typeA));
}

// ------------------------------------------------------------------ per element data (cached)

/** Reads corner k (0 .. idxCount - 1) of an element into cor. */
const cor = [0, 0, 0];
function corner(model, el, k) {
  if (el.mesh) {
    const mv = el.mesh.mv, v = el.mesh.mi[k] * 3;
    cor[0] = mv[v] / 1000 + el.off[0]; cor[1] = mv[v + 2] / 1000 + el.off[1]; cor[2] = -mv[v + 1] / 1000 + el.off[2];
  } else {
    const v = model.idx[el.idxStart + k] * 3;
    cor[0] = model.pos[v]; cor[1] = model.pos[v + 1]; cor[2] = model.pos[v + 2];
  }
}

function elementBox(model, el) {
  if (el._box) return el._box;
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let k = 0; k < el.idxCount; k++) {
    corner(model, el, k);
    const x = cor[0], y = cor[1], z = cor[2];
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (z < b[2]) b[2] = z;
    if (x > b[3]) b[3] = x; if (y > b[4]) b[4] = y; if (z > b[5]) b[5] = z;
  }
  el._box = b;
  return b;
}

// Expanded triangles take 120 bytes each: keep those of the elements used last, not of the whole model.
const CACHE_TRIS = 3e6;
let cached = [], cachedTris = 0;

/** Triangle corner coordinates of one element: Float64Array(9 per triangle) + per triangle boxes. */
function elementTris(model, el) {
  if (el._tris) return el._tris;
  const n = Math.floor(el.idxCount / 3);
  const t = new Float64Array(n * 9);
  const bx = new Float64Array(n * 6);
  for (let f = 0; f < n; f++) {
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let c = 0; c < 3; c++) {
      corner(model, el, f * 3 + c);
      const x = cor[0], y = cor[1], z = cor[2];
      t[f * 9 + c * 3] = x; t[f * 9 + c * 3 + 1] = y; t[f * 9 + c * 3 + 2] = z;
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
    }
    bx[f * 6] = minX; bx[f * 6 + 1] = minY; bx[f * 6 + 2] = minZ;
    bx[f * 6 + 3] = maxX; bx[f * 6 + 4] = maxY; bx[f * 6 + 5] = maxZ;
  }
  const T = el._tris = { n, t, bx };
  cached.push(el);
  cachedTris += n;
  if (cachedTris > CACHE_TRIS) {
    const old = cached.splice(0, cached.length >> 1); // the callers hold T itself, so dropping it here is safe
    for (const e of old) { if (e !== el && e._tris) { cachedTris -= e._tris.n; e._tris = null; } else if (e === el) cached.push(e); }
  }
  return T;
}

const boxesOverlap = (a, b, g = 0) =>
  a[0] <= b[3] + g && a[3] + g >= b[0] && a[1] <= b[4] + g && a[4] + g >= b[1] && a[2] <= b[5] + g && a[5] + g >= b[2];

// ------------------------------------------------------------------ triangle / triangle (Möller 1997)

function sub(o, a, ai, b, bi) { o[0] = a[ai] - b[bi]; o[1] = a[ai + 1] - b[bi + 1]; o[2] = a[ai + 2] - b[bi + 2]; }
function cross(o, a, b) { o[0] = a[1] * b[2] - a[2] * b[1]; o[1] = a[2] * b[0] - a[0] * b[2]; o[2] = a[0] * b[1] - a[1] * b[0]; }
const e1 = [0, 0, 0], e2 = [0, 0, 0], n1 = [0, 0, 0], n2 = [0, 0, 0], dd = [0, 0, 0];

function intervals(p0, p1, p2, d0, d1, d2, out) {
  // returns false if the triangle is coplanar with the other plane
  const isect = (va, vb, da, db) => va + (vb - va) * da / (da - db);
  if (d0 * d1 > 0) { out[0] = isect(p2, p0, d2, d0); out[1] = isect(p2, p1, d2, d1); }
  else if (d0 * d2 > 0) { out[0] = isect(p1, p0, d1, d0); out[1] = isect(p1, p2, d1, d2); }
  else if (d1 * d2 > 0 || d0 !== 0) { out[0] = isect(p0, p1, d0, d1); out[1] = isect(p0, p2, d0, d2); }
  else if (d1 !== 0) { out[0] = isect(p1, p0, d1, d0); out[1] = isect(p1, p2, d1, d2); }
  else if (d2 !== 0) { out[0] = isect(p2, p0, d2, d0); out[1] = isect(p2, p1, d2, d1); }
  else return false;
  if (out[0] > out[1]) { const s = out[0]; out[0] = out[1]; out[1] = s; }
  return true;
}
const ia = [0, 0], ib = [0, 0];

/** Do triangles A (a[ai..ai+8]) and B (b[bi..bi+8]) properly intersect? Coplanar contact does not count. */
export function triTri(a, ai, b, bi) {
  sub(e1, b, bi + 3, b, bi); sub(e2, b, bi + 6, b, bi); cross(n2, e1, e2);
  const d2 = -(n2[0] * b[bi] + n2[1] * b[bi + 1] + n2[2] * b[bi + 2]);
  const s2 = Math.hypot(n2[0], n2[1], n2[2]) * EPS;
  let da0 = n2[0] * a[ai] + n2[1] * a[ai + 1] + n2[2] * a[ai + 2] + d2;
  let da1 = n2[0] * a[ai + 3] + n2[1] * a[ai + 4] + n2[2] * a[ai + 5] + d2;
  let da2 = n2[0] * a[ai + 6] + n2[1] * a[ai + 7] + n2[2] * a[ai + 8] + d2;
  if (Math.abs(da0) < s2) da0 = 0; if (Math.abs(da1) < s2) da1 = 0; if (Math.abs(da2) < s2) da2 = 0;
  if (da0 * da1 > 0 && da0 * da2 > 0) return false;

  sub(e1, a, ai + 3, a, ai); sub(e2, a, ai + 6, a, ai); cross(n1, e1, e2);
  const d1 = -(n1[0] * a[ai] + n1[1] * a[ai + 1] + n1[2] * a[ai + 2]);
  const s1 = Math.hypot(n1[0], n1[1], n1[2]) * EPS;
  let db0 = n1[0] * b[bi] + n1[1] * b[bi + 1] + n1[2] * b[bi + 2] + d1;
  let db1 = n1[0] * b[bi + 3] + n1[1] * b[bi + 4] + n1[2] * b[bi + 5] + d1;
  let db2 = n1[0] * b[bi + 6] + n1[1] * b[bi + 7] + n1[2] * b[bi + 8] + d1;
  if (Math.abs(db0) < s1) db0 = 0; if (Math.abs(db1) < s1) db1 = 0; if (Math.abs(db2) < s1) db2 = 0;
  if (db0 * db1 > 0 && db0 * db2 > 0) return false;

  cross(dd, n1, n2);
  const ax = Math.abs(dd[0]), ay = Math.abs(dd[1]), az = Math.abs(dd[2]);
  const k = ax >= ay && ax >= az ? 0 : (ay >= az ? 1 : 2);
  if (!intervals(a[ai + k], a[ai + 3 + k], a[ai + 6 + k], da0, da1, da2, ia)) return false;
  if (!intervals(b[bi + k], b[bi + 3 + k], b[bi + 6 + k], db0, db1, db2, ib)) return false;
  // require a real overlap (not just touching at an edge / vertex)
  const tol = 1e-6;
  return ia[1] > ib[0] + tol && ib[1] > ia[0] + tol;
}

// ------------------------------------------------------------------ point / triangle distance (Ericson)

const cp = [0, 0, 0];
function closestOnTri(px, py, pz, t, o) {
  const ax = t[o], ay = t[o + 1], az = t[o + 2];
  const abx = t[o + 3] - ax, aby = t[o + 4] - ay, abz = t[o + 5] - az;
  const acx = t[o + 6] - ax, acy = t[o + 7] - ay, acz = t[o + 8] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { cp[0] = ax; cp[1] = ay; cp[2] = az; return; }
  const bpx = px - t[o + 3], bpy = py - t[o + 4], bpz = pz - t[o + 5];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { cp[0] = t[o + 3]; cp[1] = t[o + 4]; cp[2] = t[o + 5]; return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); cp[0] = ax + v * abx; cp[1] = ay + v * aby; cp[2] = az + v * abz; return; }
  const cpx = px - t[o + 6], cpy = py - t[o + 7], cpz = pz - t[o + 8];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { cp[0] = t[o + 6]; cp[1] = t[o + 7]; cp[2] = t[o + 8]; return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); cp[0] = ax + w * acx; cp[1] = ay + w * acy; cp[2] = az + w * acz; return; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    cp[0] = t[o + 3] + w * (t[o + 6] - t[o + 3]); cp[1] = t[o + 4] + w * (t[o + 7] - t[o + 4]); cp[2] = t[o + 5] + w * (t[o + 8] - t[o + 5]);
    return;
  }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  cp[0] = ax + abx * v + acx * w; cp[1] = ay + aby * v + acy * w; cp[2] = az + abz * v + acz * w;
}

// ------------------------------------------------------------------ point in closed mesh (ray parity along +X)

function pointInside(px, py, pz, T) {
  let hits = 0;
  const { n, t, bx } = T;
  for (let f = 0; f < n; f++) {
    const b = f * 6;
    if (py < bx[b + 1] || py > bx[b + 4] || pz < bx[b + 2] || pz > bx[b + 5] || px > bx[b + 3]) continue;
    // Möller-Trumbore with direction (1, 0, 0)
    const o = f * 9;
    const e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2];
    const e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
    const hx = 0, hy = -e2z, hz = e2y; // dir x e2
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const sx = px - t[o], sy = py - t[o + 1], sz = pz - t[o + 2];
    const u = inv * (sx * hx + sy * hy + sz * hz);
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = inv * qx; // dir . q
    if (v < 0 || u + v > 1) continue;
    const tt = inv * (e2x * qx + e2y * qy + e2z * qz);
    if (tt > 1e-9) hits++;
  }
  return (hits & 1) === 1;
}

// ------------------------------------------------------------------ narrow phase for one pair

/** Triangles of T whose box overlaps region R (grown by g). */
function trisIn(T, R, g) {
  const out = [];
  const { n, bx } = T;
  for (let f = 0; f < n; f++) {
    const b = f * 6;
    if (bx[b] <= R[3] + g && bx[b + 3] + g >= R[0] && bx[b + 1] <= R[4] + g && bx[b + 4] + g >= R[1] && bx[b + 2] <= R[5] + g && bx[b + 5] + g >= R[2]) out.push(f);
  }
  return out;
}

/** Uniform grid of triangle ids over region R, for fast neighbour queries. */
function gridOf(T, list, R, g) {
  const nCell = Math.max(1, Math.min(24, Math.round(Math.cbrt(list.length / 4))));
  const sx = (R[3] - R[0] + 2 * g) / nCell || 1, sy = (R[4] - R[1] + 2 * g) / nCell || 1, sz = (R[5] - R[2] + 2 * g) / nCell || 1;
  const ox = R[0] - g, oy = R[1] - g, oz = R[2] - g;
  const cells = new Map();
  const cl = (v) => Math.max(0, Math.min(nCell - 1, Math.floor(v)));
  for (const f of list) {
    const b = f * 6;
    const x0 = cl((T.bx[b] - ox) / sx), x1 = cl((T.bx[b + 3] - ox) / sx);
    const y0 = cl((T.bx[b + 1] - oy) / sy), y1 = cl((T.bx[b + 4] - oy) / sy);
    const z0 = cl((T.bx[b + 2] - oz) / sz), z1 = cl((T.bx[b + 5] - oz) / sz);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const key = (x * nCell + y) * nCell + z;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = []));
      c.push(f);
    }
  }
  const stamp = new Int32Array(T.n);
  let tick = 0;
  return {
    query(b0, b1, b2, b3, b4, b5, fn) {
      tick++;
      const x0 = cl((b0 - ox) / sx), x1 = cl((b3 - ox) / sx), y0 = cl((b1 - oy) / sy), y1 = cl((b4 - oy) / sy), z0 = cl((b2 - oz) / sz), z1 = cl((b5 - oz) / sz);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        const c = cells.get((x * nCell + y) * nCell + z);
        if (!c) continue;
        for (const f of c) {
          if (stamp[f] === tick) continue;
          stamp[f] = tick;
          if (fn(f) === true) return true;
        }
      }
      return false;
    }
  };
}

/**
 * The three directions an element is built along (its thickness, length and height), or null when they are the axes of the
 * model anyway or when it has none. A box, wall, slab or duct: the directions its faces look at. A round pipe: its run.
 */
function ownAxes(T) {
  if (T.axes !== undefined) return T.axes;
  T.axes = null;
  const { n, t } = T, N = new Float64Array(n * 4); // unit normal + area
  let total = 0, best = -1;
  for (let f = 0; f < n; f++) {
    sub(e1, t, f * 9 + 3, t, f * 9); sub(e2, t, f * 9 + 6, t, f * 9); cross(n1, e1, e2);
    const l = Math.hypot(n1[0], n1[1], n1[2]);
    if (!(l > 0)) continue;
    N[f * 4] = n1[0] / l; N[f * 4 + 1] = n1[1] / l; N[f * 4 + 2] = n1[2] / l; N[f * 4 + 3] = l;
    total += l;
  }
  if (!total) return null;
  const NEAR = Math.cos(Math.PI / 180), WIDE = Math.sin(Math.PI / 180);
  const dot = (f, d) => N[f * 4] * d[0] + N[f * 4 + 1] * d[1] + N[f * 4 + 2] * d[2];
  /** Area that looks along d (both ways), and the mean direction of it. */
  const facing = (d) => {
    let area = 0; const m = [0, 0, 0];
    for (let f = 0; f < n; f++) {
      const c = dot(f, d);
      if (Math.abs(c) < NEAR) continue;
      const w = N[f * 4 + 3], s = c < 0 ? -w : w;
      area += w; m[0] += N[f * 4] * s; m[1] += N[f * 4 + 1] * s; m[2] += N[f * 4 + 2] * s;
    }
    return { area, dir: unit(m) };
  };
  /** The largest face among those that pass (a few large triangles are tried, each with everything that looks the same way). */
  const largest = (ok) => {
    let top = null;
    const tried = [];
    for (let k = 0; k < 6; k++) {
      best = -1;
      for (let f = 0; f < n; f++) if (N[f * 4 + 3] > 0 && (best < 0 || N[f * 4 + 3] > N[best * 4 + 3]) && ok(f) && !tried.some((d) => Math.abs(dot(f, d)) >= NEAR)) best = f;
      if (best < 0) break;
      const r = facing([N[best * 4], N[best * 4 + 1], N[best * 4 + 2]]);
      tried.push(r.dir);
      if (!top || r.area > top.area) top = r;
    }
    return top;
  };
  const a = largest(() => true);
  const b = largest((f) => Math.abs(dot(f, a.dir)) < WIDE);
  let axes = null;
  if (b) {
    const c = unit(crossOf(a.dir, b.dir));
    if (a.area + b.area + facing(c).area >= 0.6 * total) axes = [a.dir, b.dir, c];
  }
  if (!axes) { // round: the direction that (nearly) no face looks at
    let run = null;
    for (let f = 0; f < n && !run; f++) if (N[f * 4 + 3] > 0 && Math.abs(dot(f, a.dir)) < 0.9 && Math.abs(dot(f, a.dir)) > 0.05) {
      const d = unit(crossOf(a.dir, [N[f * 4], N[f * 4 + 1], N[f * 4 + 2]]));
      let side = 0;
      for (let g = 0; g < n; g++) if (Math.abs(dot(g, d)) < WIDE) side += N[g * 4 + 3];
      if (side >= 0.6 * total) run = d;
      else if (f > 400) break;
    }
    // across the run: level and square to it, as in a model whose axes follow the pipe
    if (run && Math.abs(run[1]) < 0.9999) { const u = unit(crossOf(run, [0, 1, 0])); axes = [run, u, unit(crossOf(run, u))]; }
  }
  if (axes) {
    axes = axes.filter((d) => Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])) < 1 - 1.5e-8); // within 0.01 degree of a model axis: the boxes say the same
    if (axes.length) T.axes = axes.map(sameDirection);
  }
  return T.axes;
}
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const crossOf = (a, b) => { const o = [0, 0, 0]; cross(o, a, b); return o; };

// Most elements of a building share a few directions: one array per direction (within 2 mm over 100 m), so the extent of an
// element along it is measured once however many clashes the element has.
let directions = [];
function sameDirection(d) {
  const k = directions.find((x) => Math.abs(Math.abs(x[0] * d[0] + x[1] * d[1] + x[2] * d[2]) - 1) < 2e-10);
  if (!k && directions.length < 500) directions.push(d);
  return k || d;
}
function extent(T, d) {
  const had = T.along?.get(d);
  if (had) return had;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < T.t.length; i += 3) { const v = T.t[i] * d[0] + T.t[i + 1] * d[1] + T.t[i + 2] * d[2]; if (v < lo) lo = v; if (v > hi) hi = v; }
  const r = [lo, hi];
  (T.along ||= new Map()).set(d, r);
  return r;
}
/**
 * How far two elements go into each other. Along the axes of the model that is the overlap of their boxes. A box around an
 * element that stands at an angle is much larger than the element, so there the directions of the elements themselves count
 * too: two walls that only touch have depth 0 whatever way the building is turned.
 */
function depthOf(TA, TB, boxDepth) {
  let depth = boxDepth;
  for (const axes of [ownAxes(TA), ownAxes(TB)]) for (const d of axes || []) {
    const a = extent(TA, d), b = extent(TB, d);
    depth = Math.min(depth, Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])));
  }
  return depth;
}

const MAX_TRI_TESTS = 4e6;

/** Closed solid, and how much of the box along its own directions it fills (a straight box or pipe: most of it; a bend: little). */
function solidity(T) {
  if (T.solid !== undefined) return T.solid;
  const { n, t } = T, sum = [0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let vol = 0, area = 0;
  const [ox, oy, oz] = t;
  for (let o = 0; o < n * 9; o += 9) {
    sub(e1, t, o + 3, t, o); sub(e2, t, o + 6, t, o); cross(n1, e1, e2);
    area += Math.hypot(n1[0], n1[1], n1[2]);
    for (let k = 0; k < 3; k++) sum[k] += n1[k];
    vol += (n1[0] * (t[o] - ox) + n1[1] * (t[o + 1] - oy) + n1[2] * (t[o + 2] - oz)) / 6;
    for (let c = 0; c < 9; c++) { const v = t[o + c], k = c % 3; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  }
  if (!(Math.hypot(sum[0], sum[1], sum[2]) <= 1e-3 * area)) return (T.solid = -1); // open: "inside" means nothing
  let box = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
  const ax = ownAxes(T);
  if (ax?.length === 3) box = Math.min(box, ax.reduce((p, d) => { const [a, b] = extent(T, d); return p * (b - a); }, 1));
  return (T.solid = box > 0 ? Math.min(1, Math.abs(vol) / box) : -1);
}
/** Where edge PQ goes through triangle o of t; adds the point to out. */
function pierce(p, i, j, t, o, out) {
  sub(e1, t, o + 3, t, o); sub(e2, t, o + 6, t, o); cross(n1, e1, e2);
  const a = n1[0] * (p[i] - t[o]) + n1[1] * (p[i + 1] - t[o + 1]) + n1[2] * (p[i + 2] - t[o + 2]);
  const b = n1[0] * (p[j] - t[o]) + n1[1] * (p[j + 1] - t[o + 1]) + n1[2] * (p[j + 2] - t[o + 2]);
  if (a * b > 0 || a === b) return;
  const f = a / (a - b), x = p[i] + f * (p[j] - p[i]), y = p[i + 1] + f * (p[j + 1] - p[i + 1]), z = p[i + 2] + f * (p[j + 2] - p[i + 2]);
  closestOnTri(x, y, z, t, o);
  if (Math.abs(cp[0] - x) + Math.abs(cp[1] - y) + Math.abs(cp[2] - z) < 1e-6) out.push(x, y, z);
}
/**
 * The depth of a clash with a bent or L-shaped element. The boxes of a bend and a column overlap by the size of the column
 * although the bend only grazes it. So the common part of the two solids is measured itself: its corners are the corners of
 * one inside the other and the points where an edge of one goes through a face of the other. Its smallest width, over the
 * directions of the faces that meet, is the depth.
 * @returns depth in metres, or Infinity when it cannot be told for sure (the caller keeps the larger value)
 */
function commonDepth(TA, TB, la, lb, R) {
  if (solidity(TA) < 0 || solidity(TB) < 0 || Math.min(TA.solid, TB.solid) >= 0.7) return Infinity;
  const pts = [], dirs = [[1, 0, 0], [0, 1, 0], [0, 0, 1], ...(ownAxes(TA) || []), ...(ownAxes(TB) || [])];
  const face = (T, o) => { sub(e1, T.t, o + 3, T.t, o); sub(e2, T.t, o + 6, T.t, o); cross(n1, e1, e2); return unit(n1); };
  const addDir = (d) => { if (dirs.length < 200 && !dirs.some((x) => Math.abs(x[0] * d[0] + x[1] * d[1] + x[2] * d[2]) > 0.9998)) dirs.push(d); };
  const grid = gridOf(TB, lb, R, 1e-6);
  let tests = 0, flush = false;
  for (const f of la) {
    const b = f * 6, o = f * 9;
    let nf = null;
    grid.query(TA.bx[b], TA.bx[b + 1], TA.bx[b + 2], TA.bx[b + 3], TA.bx[b + 4], TA.bx[b + 5], (g) => {
      const q = g * 9, before = pts.length;
      tests++;
      for (const [i, j] of [[0, 3], [3, 6], [6, 0]]) { pierce(TA.t, o + i, o + j, TB.t, q, pts); pierce(TB.t, q + i, q + j, TA.t, o, pts); }
      nf ||= face(TA, o);
      const ng = face(TB, q);
      if (Math.abs(nf[0] * ng[0] + nf[1] * ng[1] + nf[2] * ng[2]) > 1 - 1e-9 && Math.abs(nf[0] * (TB.t[q] - TA.t[o]) + nf[1] * (TB.t[q + 1] - TA.t[o + 1]) + nf[2] * (TB.t[q + 2] - TA.t[o + 2])) < 1e-5) flush = true;
      if (pts.length > before) { addDir(nf); addDir(ng); }
      return flush || tests > 2e5;
    });
    if (flush || tests > 2e5) return Infinity; // faces in one plane: their common corners are not found this way
  }
  for (const [T, list, O] of [[TA, la, TB], [TB, lb, TA]]) {
    const done = new Set();
    for (const f of list) for (let c = 0; c < 3; c++) {
      const o = f * 9 + c * 3, x = T.t[o], y = T.t[o + 1], z = T.t[o + 2];
      if (x < R[0] || x > R[3] || y < R[1] || y > R[4] || z < R[2] || z > R[5]) continue;
      const k = `${x},${y},${z}`;
      if (done.has(k)) continue;
      done.add(k);
      if (done.size * O.n > 2e7) return Infinity;
      if (pointInside(x + 1.1e-7, y + 1.3e-7, z + 1.7e-7, O)) pts.push(x, y, z);
    }
  }
  if (pts.length < 12) return Infinity; // no solid has fewer than four corners
  let depth = Infinity;
  for (const d of dirs) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pts.length; i += 3) { const v = pts[i] * d[0] + pts[i + 1] * d[1] + pts[i + 2] * d[2]; if (v < lo) lo = v; if (v > hi) hi = v; }
    depth = Math.min(depth, hi - lo);
  }
  return depth;
}


const EDGES = [[0, 3], [3, 6], [6, 0]];
const MAX_HITS = 5000;

/** Is the point in the solid, or on its surface (2 mm)? */
function inOrOn(x, y, z, T) {
  if (pointInside(x + 1.234e-5, y + 2.345e-5, z + 3.456e-5, T)) return true;
  const { bx, t, n } = T, e = 0.002;
  for (let f = 0, b = 0; f < n; f++, b += 6) {
    if (x < bx[b] - e || y < bx[b + 1] - e || z < bx[b + 2] - e || x > bx[b + 3] + e || y > bx[b + 4] + e || z > bx[b + 5] + e) continue;
    closestOnTri(x, y, z, t, f * 9);
    if (Math.hypot(cp[0] - x, cp[1] - y, cp[2] - z) <= e) return true;
  }
  return false;
}
/**
 * The place of a clash: the middle of where the two surfaces cross, for a pipe through a wall the middle of the hole. When
 * that is not in both elements (they meet in two places, or around a corner), the crossing nearest to it.
 * It was the mean of the triangles that touch: half a duct away for a long duct that only ends in the wall.
 */
function crossingPoint(pts, TA, TB) {
  if (!pts.length) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i++) { const k = i % 3, v = pts[i]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const m = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  if (inOrOn(...m, TA) && inOrOn(...m, TB)) return m;
  let best = Infinity, at = 0;
  for (let i = 0; i < pts.length; i += 3) { const d = (pts[i] - m[0]) ** 2 + (pts[i + 1] - m[1]) ** 2 + (pts[i + 2] - m[2]) ** 2; if (d < best) { best = d; at = i; } }
  return pts.slice(at, at + 3);
}

/**
 * Hard clash between two elements. Returns null or { depth (m), point [x,y,z] }.
 * depth ~ smallest extent of the overlap of the two elements (see depthOf): a pipe through a wall gives the
 * pipe diameter or the wall thickness, a beam just touching a slab gives ~0 (filtered by tolerance).
 */
function hardPair(ma, ea, mb, eb) {
  const A = elementBox(ma, ea), B = elementBox(mb, eb);
  const R = [Math.max(A[0], B[0]), Math.max(A[1], B[1]), Math.max(A[2], B[2]), Math.min(A[3], B[3]), Math.min(A[4], B[4]), Math.min(A[5], B[5])];
  const boxDepth = Math.min(R[3] - R[0], R[4] - R[1], R[5] - R[2]);
  const TA = elementTris(ma, ea), TB = elementTris(mb, eb);
  const la = trisIn(TA, R, 1e-6), lb = trisIn(TB, R, 1e-6);
  if (la.length && lb.length) {
    const grid = gridOf(TB, lb, R, 1e-6);
    const pts = []; // where the surfaces really cross
    let hits = 0, tests = 0;
    for (const f of la) {
      const b = f * 6;
      grid.query(TA.bx[b], TA.bx[b + 1], TA.bx[b + 2], TA.bx[b + 3], TA.bx[b + 4], TA.bx[b + 5], (g) => {
        const gb = g * 6;
        if (TB.bx[gb] > TA.bx[b + 3] || TB.bx[gb + 3] < TA.bx[b] || TB.bx[gb + 1] > TA.bx[b + 4] || TB.bx[gb + 4] < TA.bx[b + 1] || TB.bx[gb + 2] > TA.bx[b + 5] || TB.bx[gb + 5] < TA.bx[b + 2]) return false;
        tests++;
        if (triTri(TA.t, f * 9, TB.t, g * 9)) {
          const o = f * 9, q = g * 9;
          hits++;
          for (const [i, j] of EDGES) { pierce(TA.t, o + i, o + j, TB.t, q, pts); pierce(TB.t, q + i, q + j, TA.t, o, pts); }
          if (hits >= MAX_HITS) return true; // enough to place the clash point
        }
        return tests > MAX_TRI_TESTS;
      });
      if (hits >= MAX_HITS || tests > MAX_TRI_TESTS) break;
    }
    if (hits) {
      const mid = [(R[0] + R[3]) / 2, (R[1] + R[4]) / 2, (R[2] + R[5]) / 2];
      return { depth: Math.min(depthOf(TA, TB, boxDepth), commonDepth(TA, TB, la, lb, R)), point: crossingPoint(pts, TA, TB) || mid };
    }
  }
  // no surface crossing: one element may sit completely inside the other
  const inside = (Bx, Tx, Ms, Es) => {
    if (!(Bx[0] >= R[0] - 1e-6 && Bx[1] >= R[1] - 1e-6 && Bx[2] >= R[2] - 1e-6 && Bx[3] <= R[3] + 1e-6 && Bx[4] <= R[4] + 1e-6 && Bx[5] <= R[5] + 1e-6)) return false;
    const T = elementTris(Ms, Es);
    if (!T.n) return false;
    const cx = (Bx[0] + Bx[3]) / 2, cy = (Bx[1] + Bx[4]) / 2, cz = (Bx[2] + Bx[5]) / 2;
    return pointInside(cx + 1.234e-5, cy + 2.345e-5, cz + 3.456e-5, Tx);
  };
  if (inside(A, TB, ma, ea) || inside(B, TA, mb, eb)) {
    return { depth: depthOf(TA, TB, boxDepth), point: [(R[0] + R[3]) / 2, (R[1] + R[4]) / 2, (R[2] + R[5]) / 2] };
  }
  return null;
}

/** Smallest distance (m) between two elements if below `clear`, from vertices to triangles both ways. */
function clearPair(ma, ea, mb, eb, clear) {
  const A = elementBox(ma, ea), B = elementBox(mb, eb);
  const R = [Math.max(A[0], B[0]) - clear, Math.max(A[1], B[1]) - clear, Math.max(A[2], B[2]) - clear,
    Math.min(A[3], B[3]) + clear, Math.min(A[4], B[4]) + clear, Math.min(A[5], B[5]) + clear];
  const TA = elementTris(ma, ea), TB = elementTris(mb, eb);
  let best = clear, bp = null;
  const one = (TP, TQ) => {
    const lq = trisIn(TQ, R, clear);
    if (!lq.length) return;
    const grid = gridOf(TQ, lq, R, clear);
    const lp = trisIn(TP, R, clear);
    let tests = 0;
    for (const f of lp) {
      for (let c = 0; c < 3; c++) {
        const o = f * 9 + c * 3;
        const px = TP.t[o], py = TP.t[o + 1], pz = TP.t[o + 2];
        const r = best;
        grid.query(px - r, py - r, pz - r, px + r, py + r, pz + r, (g) => {
          tests++;
          closestOnTri(px, py, pz, TQ.t, g * 9);
          const d = Math.hypot(cp[0] - px, cp[1] - py, cp[2] - pz);
          if (d < best) { best = d; bp = [(cp[0] + px) / 2, (cp[1] + py) / 2, (cp[2] + pz) / 2]; }
          return tests > MAX_TRI_TESTS;
        });
        if (tests > MAX_TRI_TESTS) return;
      }
    }
  };
  one(TA, TB);
  one(TB, TA);
  // edge to edge (two boxes crossing at right angles: the closest points are on edges, not vertices)
  const lb = trisIn(TB, R, clear);
  if (lb.length) {
    const grid = gridOf(TB, lb, R, clear);
    const la = trisIn(TA, R, clear);
    let tests = 0;
    for (const f of la) {
      for (let c = 0; c < 3; c++) {
        const o = f * 9 + c * 3, o2 = f * 9 + ((c + 1) % 3) * 3;
        const ax = TA.t[o], ay = TA.t[o + 1], az = TA.t[o + 2], bx = TA.t[o2], by = TA.t[o2 + 1], bz = TA.t[o2 + 2];
        const r = best;
        grid.query(Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r, Math.max(az, bz) + r, (g) => {
          for (let e = 0; e < 3; e++) {
            tests++;
            const q = g * 9 + e * 3, q2 = g * 9 + ((e + 1) % 3) * 3;
            const d = segSeg(ax, ay, az, bx, by, bz, TB.t[q], TB.t[q + 1], TB.t[q + 2], TB.t[q2], TB.t[q2 + 1], TB.t[q2 + 2]);
            if (d < best) { best = d; bp = [ss[0], ss[1], ss[2]]; }
          }
          return tests > MAX_TRI_TESTS;
        });
        if (tests > MAX_TRI_TESTS) break;
      }
      if (tests > MAX_TRI_TESTS) break;
    }
  }
  return bp ? { dist: best, point: bp } : null;
}

// closest distance between segments P0P1 and Q0Q1; midpoint of the closest points goes to ss
const ss = [0, 0, 0];
function segSeg(p0x, p0y, p0z, p1x, p1y, p1z, q0x, q0y, q0z, q1x, q1y, q1z) {
  const ux = p1x - p0x, uy = p1y - p0y, uz = p1z - p0z, vx = q1x - q0x, vy = q1y - q0y, vz = q1z - q0z;
  const wx = p0x - q0x, wy = p0y - q0y, wz = p0z - q0z;
  const a = ux * ux + uy * uy + uz * uz, b = ux * vx + uy * vy + uz * vz, c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz, e = vx * wx + vy * wy + vz * wz;
  const D = a * c - b * b;
  let sN, sD = D, tN, tD = D;
  if (D < 1e-12) { sN = 0; sD = 1; tN = e; tD = c; } else {
    sN = b * e - c * d; tN = a * e - b * d;
    if (sN < 0) { sN = 0; tN = e; tD = c; } else if (sN > sD) { sN = sD; tN = e + b; tD = c; }
  }
  if (tN < 0) { tN = 0; if (-d < 0) sN = 0; else if (-d > a) sN = sD; else { sN = -d; sD = a; } }
  else if (tN > tD) { tN = tD; if (-d + b < 0) sN = 0; else if (-d + b > a) sN = sD; else { sN = -d + b; sD = a; } }
  const sc = Math.abs(sN) < 1e-12 ? 0 : sN / sD, tc = Math.abs(tN) < 1e-12 ? 0 : (tD ? tN / tD : 0);
  const px = p0x + sc * ux, py = p0y + sc * uy, pz = p0z + sc * uz, qx = q0x + tc * vx, qy = q0y + tc * vy, qz = q0z + tc * vz;
  ss[0] = (px + qx) / 2; ss[1] = (py + qy) / 2; ss[2] = (pz + qz) / 2;
  return Math.hypot(px - qx, py - qy, pz - qz);
}

// ------------------------------------------------------------------ the same element in two files

const MEP_TYPE = /^IFC(FLOW|PIPE|DUCT|CABLE|ENERGYCONVERSION|DISTRIBUTION|UNITARYEQUIPMENT|VALVE|DAMPER|AIRTERMINAL|SANITARY|FIRESUPPRESSION|LIGHTFIXTURE|ELECTRIC)|^(FLEX )?(PIPE|DUCT|CABLE TRAY|CONDUIT)|^(MEP |MECHANICAL|ELECTRICAL|PLUMBING|LIGHTING|SPRINKLERS|AIR TERMINALS|FIRE ALARM|DATA DEVICES|COMMUNICATION|SECURITY DEVICES|WIRES)/;
const isMep = (t) => MEP_TYPE.test(t);
const NEAR_MM = 5;
/** The element's box as its file states it (mm). The drawn shape is no measure: a snapshot without 3D shapes has only a box, and a mesh can be simplified. */
function statedBox(m, el) { return el.bb || elementBox(m, el).map((v) => v * 1000); }
const sameBox = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= NEAR_MM);
/** "ARC_A.rvt : 43 : location Site" and "Project > ARC_A" -> "arc_a" */
const modelName = (s) => String(s || '').split(/ [>\u203a] /).pop().split(' : ')[0].split(' · ')[0].trim().toLowerCase().replace(/\.(rvt|ifc)$/, '');

/**
 * The same model can be in two files: a snapshot also holds the linked models, so ARC can be in the ARC file and again in the
 * CST file (as a link). Each of its elements would clash with its own copy and with the neighbours of that copy.
 * Same model = same name, at least 30% of the elements in common and most of those in the same place, so an older version is
 * recognised and a link placed somewhere else is not. The copy that belongs to its own file stays, else the one that fills
 * most of its file, else the first. Elements that are repeated in models with other names are left out one by one.
 * @returns { drop: Set of elements left out, models: [{ name, kept, dropped, count }] } kept / dropped: index in `models`
 */
export function repeatedElements(models) {
  const drop = new Set(), found = [];
  if (models.length < 2) return { drop, models: found };
  const groups = new Map(); // one per file and linked model instance
  models.forEach((m, mi) => m.els.forEach((el) => {
    const key = mi + '|' + (el.src || '');
    let g = groups.get(key);
    if (!g) groups.set(key, g = { mi, own: !el.src, name: modelName(el.src || m.title || m.name), label: el.src || m.title || m.name, els: [], ids: new Map() });
    g.els.push(el);
    if (el.id) g.ids.set(el.id, el);
  }));
  const share = (g) => g.els.length / models[g.mi].els.length;
  const kept = [];
  for (const g of [...groups.values()].sort((x, y) => (y.own - x.own) || (share(y) - share(x)) || (x.mi - y.mi))) {
    const twin = kept.find((k) => {
      if (k.mi === g.mi || k.name !== g.name || !g.name) return false;
      const [few, many] = g.ids.size <= k.ids.size ? [g, k] : [k, g];
      let both = 0, there = 0;
      for (const [id, el] of few.ids) {
        const o = many.ids.get(id);
        if (!o) continue;
        both++;
        if (sameBox(statedBox(models[few.mi], el), statedBox(models[many.mi], o))) there++;
      }
      return both > 0 && both >= 0.3 * few.ids.size && there >= 0.5 * both;
    });
    if (!twin) { kept.push(g); continue; }
    for (const el of g.els) drop.add(el);
    found.push({ name: g.label.split(' : ')[0], kept: twin.mi, dropped: g.mi, count: g.els.length });
  }
  // Which of two copies stays: the one that is not a link, else the one in the slot of its trade (IFC does not say what was a link)
  const better = (x, y) => (!x.el.src !== !y.el.src ? !x.el.src : fits(x) !== fits(y) ? fits(x) : false);
  const fits = (x) => (models[x.mi].disc === 'MEP') === isMep(x.el.ifcType);
  const first = new Map(); // id -> [{ el, box, mi }]
  for (const g of kept) for (const el of g.els) {
    if (!el.id || !el.idxCount) continue;
    const me = { el, box: statedBox(models[g.mi], el), mi: g.mi }, l = first.get(el.id);
    if (!l) { first.set(el.id, [me]); continue; }
    const k = l.findIndex((x) => x.mi !== g.mi && sameBox(x.box, me.box));
    if (k < 0) l.push(me); else if (better(me, l[k])) { drop.add(l[k].el); l[k] = me; } else drop.add(el);
  }
  return { drop, models: found };
}

// ------------------------------------------------------------------ test runner

/**
 * Run one clash test. models: array of models; progress(fraction, text).
 * Broad phase: sweep and prune on X over element boxes (grown by the clearance).
 */
export function runTest(models, test, progress = () => {}) {
  const ignore = ignoreSet(test.ignore);
  const { drop: twice, models: repeated } = repeatedElements(models);
  const pick = (disc) => {
    const out = [];
    models.forEach((m, mi) => {
      if (m.disc !== disc) return;
      m.els.forEach((el, ei) => {
        if (!el.idxCount || neverTested(el.ifcType) || ignore.has(el.ifcType) || twice.has(el)) return;
        const box = elementBox(m, el);
        if (box[3] - box[0] < 1e-6 && box[4] - box[1] < 1e-6 && box[5] - box[2] < 1e-6) return; // no shape in Revit: only a point here
        out.push({ mi, ei, box });
      });
    });
    return out;
  };
  const A = pick(test.a), B = pick(test.b);
  const same = test.a === test.b;
  const tol = (test.tolMm || 0) / 1000;
  const clear = test.type === 'clearance' ? (test.clearMm || 0) / 1000 : 0;
  const events = [];
  A.forEach((x, k) => events.push([x.box[0] - clear, 0, k]));
  B.forEach((x, k) => events.push([x.box[0] - clear, 1, k]));
  events.sort((p, q) => p[0] - q[0]);
  const activeA = [], activeB = [];
  const pairs = [];
  for (const [x0, side, k] of events) {
    const me = side === 0 ? A[k] : B[k];
    const other = side === 0 ? activeB : activeA;
    // drop boxes that ended before this one starts
    for (let j = other.length - 1; j >= 0; j--) {
      const o = side === 0 ? B[other[j]] : A[other[j]];
      if (o.box[3] + clear < x0) { other[j] = other[other.length - 1]; other.pop(); }
    }
    for (const j of other) {
      const o = side === 0 ? B[j] : A[j];
      if (!boxesOverlap(me.box, o.box, clear)) continue;
      const pa = side === 0 ? me : o, pb = side === 0 ? o : me;
      if (same && (pa.mi > pb.mi || (pa.mi === pb.mi && pa.ei >= pb.ei))) continue; // each pair once, not itself
      if (same && pa.mi === pb.mi) continue; // same file: not a coordination clash
      const ia = models[pa.mi].els[pa.ei].id;
      if (ia && pa.mi !== pb.mi && ia === models[pb.mi].els[pb.ei].id) continue; // an older version of the same element
      pairs.push([pa, pb]);
    }
    (side === 0 ? activeA : activeB).push(k);
  }

  const out = [];
  const t0 = Date.now();
  for (let p = 0; p < pairs.length; p++) {
    if (p % 200 === 0) progress(p / Math.max(1, pairs.length), `${test.name}: ${p.toLocaleString()} / ${pairs.length.toLocaleString()} candidate pairs, ${out.length} clashes (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    const [pa, pb] = pairs[p];
    const ma = models[pa.mi], ea = ma.els[pa.ei], mb = models[pb.mi], eb = mb.els[pb.ei];
    const h = hardPair(ma, ea, mb, eb);
    if (h) {
      if (h.depth * 1000 + 1e-9 < (test.tolMm || 0)) {
        // too little for a hard clash, but in a clearance test nothing is closer than two elements that touch
        if (test.type === 'clearance' && clear > 0) out.push({ test: test.id, a: [pa.mi, pa.ei], b: [pb.mi, pb.ei], kind: 'Clearance', distMm: -Math.round(h.depth * 1000) || 0, point: h.point });
        continue;
      }
      out.push({
        test: test.id, a: [pa.mi, pa.ei], b: [pb.mi, pb.ei],
        kind: isPenetration(ea.ifcType, eb.ifcType) ? 'Penetration' : 'Hard',
        distMm: -Math.round(h.depth * 1000), point: h.point
      });
      continue;
    }
    if (test.type === 'clearance' && clear > 0) {
      const c = clearPair(ma, ea, mb, eb, clear);
      if (c) out.push({ test: test.id, a: [pa.mi, pa.ei], b: [pb.mi, pb.ei], kind: 'Clearance', distMm: Math.round(c.dist * 1000), point: c.point });
    }
  }
  progress(1, `${test.name}: ${out.length} clashes`);
  void tol;
  return { clashes: out, pairs: pairs.length, repeated };
}

/** Free the per element caches (after a run, to give memory back). */
export function clearCaches(models) {
  for (const m of models) for (const el of m.els) { el._tris = null; }
  cached = []; cachedTris = 0;
  directions = [];
}
