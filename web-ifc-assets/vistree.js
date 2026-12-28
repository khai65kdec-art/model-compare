// Model Compare - visibility tree (like the Dalux layer tree / Revit Visibility-Graphics):
// Model (host + each linked model) > Discipline > Category > Type, plus Levels.
// Every node has an eye (on / off / mixed) and "Only"; toggles stack, so any mix of categories can be shown.
// Hidden elements are ghosted or hidden in 3D (one pass over the batch, via state.fx) and left out of the list.
// The choice is remembered per model; named presets ("Plumbing + Ducts") work on any model.

import { finder } from './text-find.js';

const MEM_KEY = 'mc.vis.model.v1';
const PRESET_KEY = 'mc.vis.presets.v1';
const MODE_KEY = 'mc.vis.mode';
const OPEN_KEY = 'mc.vis.open';

// Revit category (upper case, from snapshots) or IFC class -> discipline
const DISC = [
  ['Site', /^(TOPOGRAPHY|SITE|TOPOSOLID|PARKING|PLANTING|ROADS|ENTOURAGE|IFCSITE|IFCGEOGRAPHICELEMENT|IFCROAD|IFCCIVILELEMENT)$/],
  ['Helpers', /^(CENTER ?LINE|LINES|SPACES|ROOMS|AREAS|INTERNAL ORIGIN|SURVEY POINT|PROJECT BASE POINT|LEGEND COMPONENTS|DETAIL ITEMS|MATCHLINE|REFERENCE PLANES|GRIDS|LEVELS|ANALYTICAL .*|.*TAGS|IFCSPACE|IFCANNOTATION|IFCGRID|IFCVIRTUALELEMENT)$/],
  ['Plumbing', /^(PIPES|PIPE FITTINGS|PIPE ACCESSORIES|PIPE INSULATIONS|FLEX PIPES|PLUMBING FIXTURES|PLUMBING EQUIPMENT|SPRINKLERS|PIPING SYSTEMS|PIPE PLACEHOLDERS|MEP FABRICATION PIPEWORK|FIRE PROTECTION|IFCPIPE.*|IFCSANITARYTERMINAL|IFCVALVE|IFCPUMP|IFCTANK|IFCFIRESUPPRESSIONTERMINAL|IFCWASTETERMINAL)$/],
  ['Mechanical', /^(IFCFLOW(SEGMENT|FITTING|TERMINAL|CONTROLLER|MOVINGDEVICE|STORAGEDEVICE|TREATMENTDEVICE)|IFCENERGYCONVERSIONDEVICE|IFCDISTRIBUTION(FLOW|CHAMBER)?ELEMENT|DUCTS|DUCT FITTINGS|DUCT ACCESSORIES|DUCT INSULATIONS|DUCT LININGS|FLEX DUCTS|AIR TERMINALS|MECHANICAL EQUIPMENT|MECHANICAL CONTROL DEVICES|DUCT SYSTEMS|DUCT PLACEHOLDERS|MEP FABRICATION (DUCTWORK|HANGERS)|IFCDUCT.*|IFCAIRTERMINAL.*|IFCDAMPER|IFCFAN|IFCUNITARYEQUIPMENT|IFCAIRTOAIRHEATRECOVERY|IFCCOIL|IFCCHILLER|IFCBOILER|IFCCOOLINGTOWER)$/],
  ['Electrical', /^(CABLE TRAYS|CABLE TRAY FITTINGS|CABLE TRAY RUNS|CONDUITS|CONDUIT FITTINGS|CONDUIT RUNS|MEP FABRICATION CONTAINMENT|ELECTRICAL EQUIPMENT|ELECTRICAL FIXTURES|LIGHTING DEVICES|LIGHTING FIXTURES|DATA DEVICES|FIRE ALARM DEVICES|COMMUNICATION DEVICES|SECURITY DEVICES|NURSE CALL DEVICES|TELEPHONE DEVICES|AUDIO VISUAL DEVICES|WIRES|IFCCABLE.*|IFCLIGHTFIXTURE|IFCLAMP|IFCELECTRIC.*|IFCSWITCHINGDEVICE|IFCOUTLET|IFCJUNCTIONBOX|IFCPROTECTIVEDEVICE|IFCALARM|IFCSENSOR|IFCCOMMUNICATIONSAPPLIANCE|IFCAUDIOVISUALAPPLIANCE|IFCDISTRIBUTIONCONTROLELEMENT)$/],
  ['Structure', /^(STRUCTURAL .*|STRUCTURAL|FOUNDATIONS?|REBAR.*|STRUCTURAL REBAR|IFCBEAM.*|IFCFOOTING|IFCCOLUMN|IFCPILE|IFCSTRUCTURAL.*|IFCREINFORCING.*|IFCTENDON.*|IFCMEMBER|IFCPLATE)$/]
];
export function disciplineOf(cat) {
  const c = String(cat || '').toUpperCase().trim();
  for (const [d, re] of DISC) if (re.test(c)) return d;
  return 'Architecture';
}
/** The name shown for a discipline. */
const discLabel = (k) => (k.kind === 'D' && k.label === 'Helpers' ? 'Rooms and helper lines' : k.label);
const DISC_ORDER = ['Architecture', 'Structure', 'Site', 'Mechanical', 'Plumbing', 'Electrical', 'Helpers'];
/** Not drawn because rooms are off by default, but a change of one is a change of the project: it stays in the list of Compare. */
const ROOM_CAT = /^(ROOMS|SPACES|AREAS|IFCSPACE)$/;
export const LIST_ONLY = 2; // value in state.visOff: 1 = switched off, 2 = not drawn, but listed
const DEFAULT_OFF_DISC = new Set(['Helpers']); // centre lines, spaces, origin points: noise in 3D

/** "PIPE FITTINGS" -> "Pipe Fittings"; IFC classes stay as they are. */
export function niceCat(c) {
  const s = String(c || 'Element');
  if (/^IFC/.test(s)) return s;
  return s.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
}
/** "Snowdon Towers Sample HVAC.rvt : 5 : location <Not Shared>" -> "Snowdon Towers Sample HVAC" */
export function linkName(s) {
  return String(s || '').split(' : ')[0].replace(/\.rvt$/i, '').trim() || String(s || 'Linked model');
}

/**
 * Builds the tree index for a list of items. Pure (no DOM): tested in Node.
 * @param items  [{ storey, ifcType, ... }]
 * @param info   (i) => ({ source, type, st }) for item i; st = a wall or floor of a structural model (structure-walls.js)
 */
export function buildIndex(items, info) {
  const leaves = []; // { key, src, disc, cat, type, n }
  const leafOf = new Int32Array(items.length);
  const storeyOf = new Int32Array(items.length);
  const storeys = []; const storeyIdx = new Map();
  const map = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const { source, type, st: structural } = info(i);
    const cat = niceCat(it.ifcType);
    const disc = structural ? 'Structure' : disciplineOf(it.ifcType);
    const key = source + '\u0001' + disc + '\u0001' + cat + '\u0001' + (type || '(No type)');
    let li = map.get(key);
    if (li === undefined) { li = leaves.length; map.set(key, li); leaves.push({ key, src: source, disc, cat, type: type || '(No type)', n: 0 }); }
    leaves[li].n++;
    leafOf[i] = li;
    const st = it.storey || '(No storey)';
    let si = storeyIdx.get(st);
    if (si === undefined) { si = storeys.length; storeyIdx.set(st, si); storeys.push({ name: st, n: 0 }); }
    storeys[si].n++;
    storeyOf[i] = si;
  }
  // tree: source > discipline > category > type (leaf indexes under each node)
  const root = { id: '', label: '', kids: new Map(), leaves: [] };
  leaves.forEach((L, li) => {
    const path = [['S', L.src], ['D', L.disc], ['C', L.cat], ['T', L.type]];
    let node = root;
    let id = '';
    for (const [k, v] of path) {
      id += (id ? '\u0001' : '') + k + ':' + v;
      if (!node.kids.has(v)) node.kids.set(v, { id, kind: k, label: v, kids: new Map(), leaves: [] });
      node = node.kids.get(v);
      node.leaves.push(li);
    }
  });
  return { leaves, leafOf, storeys, storeyOf, root };
}

/**
 * The leaves that a node's eye and "Only" switch on. For a whole model these leave out the helpers (Rooms, Spaces, origin
 * points...): a Room is a solid volume that can stand higher than the roof and would cover the model. They are switched
 * on at their own row. A model that holds nothing but helpers, and every row below the model, is taken as a whole.
 */
export function leavesToShow(leaves, node) {
  if (node.kind !== 'S') return node.leaves;
  const main = node.leaves.filter((li) => !DEFAULT_OFF_DISC.has(leaves[li].disc));
  return main.length ? main : node.leaves;
}
/** 'on' (all of leavesToShow are on), 'off' (nothing at all is on) or 'mixed'. */
export function nodeState(leaves, leafOn, node) {
  if (!node.leaves.some((li) => leafOn[li])) return 'off';
  return leavesToShow(leaves, node).every((li) => leafOn[li]) ? 'on' : 'mixed';
}
/** Click on the eye of a node: off = everything in it, helpers too; on = leavesToShow, the rest stays as it is. */
export function toggleLeaves(leaves, leafOn, node) {
  if (nodeState(leaves, leafOn, node) === 'on') for (const li of node.leaves) leafOn[li] = 0;
  else for (const li of leavesToShow(leaves, node)) leafOn[li] = 1;
}

export function createVisTree(o) {
  const { state, $, esc, fmtNum } = o;
  let ix = null;
  let leafOn = new Uint8Array(0);
  let storeyOn = new Uint8Array(0);
  let wsets = []; // worksets that are off in Revit: { key, label, src, n, on }
  let wsOf = new Int32Array(0); // item -> index in wsets, -1 = its workset is on
  let picked = false; // "Only" or a preset: the user wants to see just that, so rooms are not listed either
  let mode = localStorage.getItem(MODE_KEY) === 'ghost' ? 'ghost' : 'hide'; // default: switched-off elements are hidden (like Dalux)
  let q = '';
  let open = new Set();
  try { open = new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || '[]')); } catch (_) { /* ignore */ }
  let modelKey = '';
  let presetUi = ''; // '' | 'save' | 'del'
  state.visOff = null;

  const host = $('visTree');

  // ---------------------------------------------------------------- data
  function itemInfo(i) {
    const it = state.items[i];
    const side = it.status === 'deleted' ? 'A' : 'B';
    const p = state.sides[side].parsed;
    const el = p ? p.elements[side === 'A' ? it.ia : it.ib] : null;
    const props = el?.props || {};
    const src = props['Linked model'] ? 'Link: ' + linkName(props['Linked model']) : hostName();
    return { source: src, type: props.Type || props.ObjectType || el?.name || '', st: !!el?.st };
  }
  function hostName() {
    const s = state.sides.B.snapRaw || state.sides.A.snapRaw;
    if (s) return s.model?.title || 'Host model';
    const f = state.sides.B.file || state.sides.A.file;
    return f ? f.name.replace(/\.ifc$/i, '') : 'Model';
  }
  function currentModelKey() {
    const s = state.sides.B.snapRaw;
    if (s) return 'snap:' + (s.model?.modelKey || s.model?.title || '');
    const f = state.sides.B.file;
    return f ? 'file:' + f.name.toLowerCase() : '';
  }

  /**
   * Worksets that Revit does not show ("Visible in all views" off, or closed), from the snapshot header (add-in 2.10.2+).
   * Their elements start hidden, like in Revit; each workset can be switched on in the tree.
   */
  function indexWorksets() {
    const offOf = (raw) => new Set((raw?.offWorksets || []).map((w) => (w.link || '') + '\u0001' + w.name));
    const off = { A: offOf(state.sides.A.snapRaw), B: offOf(state.sides.B.snapRaw) };
    wsets = [];
    wsOf = new Int32Array(state.items.length).fill(-1);
    if (!off.A.size && !off.B.size) return;
    const at = new Map();
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      const side = it.status === 'deleted' ? 'A' : 'B';
      const props = state.sides[side].parsed?.elements[side === 'A' ? it.ia : it.ib]?.props;
      if (!props?.Workset || !off[side].has((props['Linked model'] || '') + '\u0001' + props.Workset)) continue;
      const src = props['Linked model'] ? 'Link: ' + linkName(props['Linked model']) : hostName();
      const key = src + '\u0001' + props.Workset;
      let k = at.get(key);
      if (k === undefined) { k = wsets.length; at.set(key, k); wsets.push({ key, label: props.Workset, src, n: 0, on: 0 }); }
      wsets[k].n++;
      wsOf[i] = k;
    }
  }

  /** New compare / model: index the items, restore this model's last choice. */
  function onNewResults() {
    if (!state.items.length) { ix = null; wsets = []; state.visOff = null; render(); return; }
    ix = buildIndex(state.items, itemInfo);
    indexWorksets();
    leafOn = new Uint8Array(ix.leaves.length).fill(1);
    storeyOn = new Uint8Array(ix.storeys.length).fill(1);
    modelKey = currentModelKey();
    const mem = loadMem()[modelKey];
    picked = false;
    if (mem) applySaved(mem);
    else ix.leaves.forEach((L, li) => { if (DEFAULT_OFF_DISC.has(L.disc)) leafOn[li] = 0; });
    computeMask();
    render();
  }

  function computeMask() {
    if (!ix) { state.visOff = null; return; }
    const n = state.items.length;
    let any = false;
    const off = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const cut = !storeyOn[ix.storeyOf[i]] || (wsOf[i] >= 0 && !wsets[wsOf[i]].on);
      if (!cut && leafOn[ix.leafOf[i]]) continue;
      const it = state.items[i];
      off[i] = !cut && !picked && state.mode === 'compare' && it.status !== 'unchanged' && ROOM_CAT.test(it.ifcType) ? LIST_ONLY : 1;
      any = true;
    }
    state.visOff = any ? off : null;
  }

  /** Called at the end of filters.evaluate(): turned-off elements become ghosts or hidden. */
  function applyTo(fx) {
    const off = state.visOff;
    if (!off || fx.hide.length !== off.length) return;
    if (mode === 'hide') { for (let i = 0; i < off.length; i++) if (off[i]) fx.hide[i] = 1; }
    else { for (let i = 0; i < off.length; i++) if (off[i] && !fx.hide[i]) fx.ghost[i] = 1; }
    fx.active = fx.active || true;
  }

  // ---------------------------------------------------------------- persistence
  const catKey = (L) => [L.src, L.disc, L.cat].join('\u0001');
  function loadMem() { try { return JSON.parse(localStorage.getItem(MEM_KEY) || '{}'); } catch (_) { return {}; } }
  function saved() {
    // stored by name, so it still fits after the model changes
    const offLeaves = []; const offStoreys = [];
    ix.leaves.forEach((L, li) => { if (!leafOn[li]) offLeaves.push(L.key); });
    ix.storeys.forEach((S, si) => { if (!storeyOn[si]) offStoreys.push(S.name); });
    // for names that are new in a later version: helpers (rooms...) that are on, and categories that are off as a whole
    const onHelpers = [], catOn = new Map();
    ix.leaves.forEach((L, li) => {
      if (leafOn[li] && DEFAULT_OFF_DISC.has(L.disc)) onHelpers.push(L.key);
      catOn.set(catKey(L), (catOn.get(catKey(L)) || 0) + leafOn[li]);
    });
    const offCats = [...catOn].filter(([, n]) => !n).map(([k]) => k);
    return { offLeaves, offStoreys, onHelpers, offCats, picked, onWorksets: wsets.filter((w) => w.on).map((w) => w.key), st: 1, t: Date.now() };
  }
  function applySaved(m) {
    picked = !!m.picked;
    const offL = new Set(m.offLeaves || []); const offS = new Set(m.offStoreys || []);
    const onH = m.onHelpers ? new Set(m.onHelpers) : null, offC = new Set(m.offCats || []);
    // saved before 2.14.3: nothing says which helpers were on, so a new room follows the rooms that were off
    const helperOff = onH ? null : new Set(ix.leaves.filter((L) => DEFAULT_OFF_DISC.has(L.disc) && offL.has(L.key)).map(catKey));
    // saved before 2.14.5: structural walls and floors were under Architecture then
    const before = (k) => (m.st ? k : k.replace('\u0001Structure\u0001', '\u0001Architecture\u0001'));
    ix.leaves.forEach((L, li) => {
      const helper = DEFAULT_OFF_DISC.has(L.disc);
      leafOn[li] = offL.has(L.key) || offC.has(catKey(L)) || offL.has(before(L.key)) || offC.has(before(catKey(L))) || (helper && (onH ? !onH.has(L.key) : L.cat === 'IFCSPACE' || helperOff.has(catKey(L)))) ? 0 : 1;
    });
    ix.storeys.forEach((S, si) => { storeyOn[si] = offS.has(S.name) ? 0 : 1; });
    const onW = new Set(m.onWorksets || []);
    for (const w of wsets) w.on = onW.has(w.key) ? 1 : 0;
  }
  function remember() {
    if (!ix || !modelKey) return;
    const all = loadMem();
    all[modelKey] = saved();
    const keys = Object.keys(all).sort((a, b) => (all[b].t || 0) - (all[a].t || 0));
    for (const k of keys.slice(40)) delete all[k]; // keep the last 40 models
    try { localStorage.setItem(MEM_KEY, JSON.stringify(all)); } catch (_) { /* ignore */ }
  }
  function loadPresets() { try { const p = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); return Array.isArray(p) ? p : []; } catch (_) { return []; } }
  function savePresets(p) { try { localStorage.setItem(PRESET_KEY, JSON.stringify(p)); } catch (_) { /* ignore */ } }
  /** A preset is the set of categories (and disciplines) that are on, so it works on another model too. */
  function presetNow(name) {
    const on = new Set(); const offSrc = new Set();
    const srcOn = new Map();
    ix.leaves.forEach((L, li) => { if (leafOn[li]) on.add(L.cat); srcOn.set(L.src, (srcOn.get(L.src) || 0) + leafOn[li]); });
    for (const [s, n] of srcOn) if (!n) offSrc.add(s);
    return { name, cats: [...on], offSources: [...offSrc], storeysOff: ix.storeys.filter((S, si) => !storeyOn[si]).map((S) => S.name) };
  }
  function applyPreset(p) {
    const cats = new Set(p.cats || []); const offSrc = new Set(p.offSources || []); const offS = new Set(p.storeysOff || []);
    ix.leaves.forEach((L, li) => { leafOn[li] = cats.has(L.cat) && !offSrc.has(L.src) ? 1 : 0; });
    ix.storeys.forEach((S, si) => { storeyOn[si] = offS.has(S.name) ? 0 : 1; });
    picked = true;
    changed(true);
  }

  // ---------------------------------------------------------------- actions
  function changed(fit) {
    computeMask();
    remember();
    render();
    o.onChange(fit);
  }
  function nodeById(id) {
    let node = ix.root;
    for (const part of id.split('\u0001')) { const v = part.slice(2); node = node.kids.get(v); if (!node) return null; }
    return node;
  }
  function toggleNode(id) {
    const node = nodeById(id); if (!node) return;
    toggleLeaves(ix.leaves, leafOn, node);
    changed(false);
  }
  function onlyNode(id) {
    const node = nodeById(id); if (!node) return;
    picked = true;
    leafOn.fill(0);
    for (const li of leavesToShow(ix.leaves, node)) leafOn[li] = 1;
    changed(true);
  }
  function all(v) { picked = !v; leafOn.fill(v ? 1 : 0); if (v) { storeyOn.fill(1); for (const w of wsets) w.on = 1; } changed(false); }
  function reset(quiet) {
    if (!ix) return;
    picked = false;
    leafOn.fill(1); storeyOn.fill(1);
    for (const w of wsets) w.on = 0;
    ix.leaves.forEach((L, li) => { if (DEFAULT_OFF_DISC.has(L.disc)) leafOn[li] = 0; });
    if (quiet === true) { computeMask(); remember(); render(); } else changed(true);
  }

  /** Indexes of the elements that are switched on (for Fit). */
  function visibleIndexes() {
    const out = [];
    for (let i = 0; i < state.items.length; i++) if (!state.visOff || !state.visOff[i]) if (!state.fx?.hide?.[i]) out.push(i);
    return out;
  }

  // ---------------------------------------------------------------- render
  const EYE_ON = '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="M12 5c-5 0-9 4.5-10 7 1 2.5 5 7 10 7s9-4.5 10-7c-1-2.5-5-7-10-7zm0 11.5A4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 0 1 0 9zm0-7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" d="M2.3 3.7 3.7 2.3l18 18-1.4 1.4-3.3-3.3A10.6 10.6 0 0 1 12 19c-5 0-9-4.5-10-7a13 13 0 0 1 4.1-5.2L2.3 3.7zM12 5c5 0 9 4.5 10 7a13.4 13.4 0 0 1-3.2 4.4l-2.9-2.9A4.5 4.5 0 0 0 10.5 8.1L8.4 6A10.8 10.8 0 0 1 12 5z"/></svg>';
  const EYE_MIX = '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="currentColor" opacity=".55" d="M12 5c-5 0-9 4.5-10 7 1 2.5 5 7 10 7s9-4.5 10-7c-1-2.5-5-7-10-7zm0 11.5A4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 0 1 0 9z"/><rect x="8" y="11" width="8" height="2" fill="currentColor"/></svg>';
  const eye = (s) => (s === 'on' ? EYE_ON : s === 'off' ? EYE_OFF : EYE_MIX);

  function sortKids(node) {
    const k = [...node.kids.values()];
    if (k[0]?.kind === 'D') return k.sort((a, b) => DISC_ORDER.indexOf(a.label) - DISC_ORDER.indexOf(b.label));
    if (k[0]?.kind === 'S') return k.sort((a, b) => (a.label.startsWith('Link: ') - b.label.startsWith('Link: ')) || a.label.localeCompare(b.label));
    return k.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  }
  function nodeMatches(node, ql) {
    if (ql.test(discLabel(node))) return true;
    for (const k of node.kids.values()) if (nodeMatches(k, ql)) return true;
    return false;
  }
  function rowsHtml(node, depth, ql, out, limit) {
    for (const k of sortKids(node)) {
      if (out.n > limit) return;
      if (ql && !nodeMatches(k, ql)) continue;
      const st = nodeState(ix.leaves, leafOn, k);
      const extra = k.kind === 'S' && leavesToShow(ix.leaves, k).length < k.leaves.length;
      const n = k.leaves.reduce((s, li) => s + ix.leaves[li].n, 0);
      const isLeaf = k.kind === 'T';
      const isOpen = !isLeaf && (open.has(k.id) || (ql && !ql.test(discLabel(k))) || (ql && k.kind !== 'C'));
      const dot = k.kind === 'D' ? `<span class="vtDot" style="background:var(--dc-${k.label}, #94a3b8)"></span>` : '';
      out.html += `<div class="vtRow ${st}" data-id="${esc(k.id)}" style="padding-left:${4 + depth * 14}px">
        ${isLeaf ? '<span class="vtCaret"></span>' : `<button class="vtCaret" data-act="open" title="${isOpen ? 'Collapse' : 'Expand'}">${isOpen ? '▾' : '▸'}</button>`}
        <button class="vtEye" data-act="eye" title="${st === 'on' ? 'Hide' : 'Show'}${extra && st !== 'on' ? ' (rooms and helper lines have their own eye)' : ''}" aria-pressed="${st !== 'off'}">${eye(st)}</button>
        ${dot}<span class="vtLabel" title="${esc(discLabel(k))}${k.kind === 'D' && k.label === 'Helpers' ? ': rooms, areas, centre lines, origin points. Not drawn at first. Changed rooms are always in the list of Compare.' : ''}">${esc(discLabel(k))}</span>
        <span class="vtN">${fmtNum(n)}</span>
        <button class="vtOnly" data-act="only" title="Show only this">Only</button>
      </div>`;
      out.n++;
      if (isOpen) rowsHtml(k, depth + 1, ql, out, limit);
    }
  }

  function render() {
    if (!host) return;
    if (!ix) { host.innerHTML = ''; host.hidden = true; return; }
    host.hidden = false;
    const found = finder(q), ql = q.trim() ? { test: found } : null;
    const out = { html: '', n: 0 };
    // one model only: start at the disciplines
    const top = ix.root.kids.size === 1 ? [...ix.root.kids.values()][0] : ix.root;
    rowsHtml(top, 0, ql, out, 2500);
    let offN = 0;
    if (state.visOff) for (let i = 0; i < state.visOff.length; i++) offN += state.visOff[i] ? 1 : 0;
    const presets = loadPresets();
    const stRows = ix.storeys.map((S, si) => ({ S, si }))
      .sort((a, b) => (o.storeyOrder ? o.storeyOrder(a.S.name, b.S.name) : a.S.name.localeCompare(b.S.name, 'en', { numeric: true })))
      .filter(({ S }) => !ql || ql.test(S.name))
      .map(({ S, si }) => `<div class="vtRow ${storeyOn[si] ? 'on' : 'off'}" data-st="${si}" style="padding-left:18px">
        <button class="vtEye" data-act="steye" title="${storeyOn[si] ? 'Hide' : 'Show'} this level">${eye(storeyOn[si] ? 'on' : 'off')}</button>
        <span class="vtLabel" title="${esc(S.name)}">${esc(S.name)}</span><span class="vtN">${fmtNum(S.n)}</span>
        <button class="vtOnly" data-act="stcut" title="Section box around this level">✂</button>
        <button class="vtOnly" data-act="stonly" title="Show only this level">Only</button></div>`).join('');
    const wsShown = wsets.map((w, k) => ({ w, k })).filter(({ w }) => !ql || ql.test(w.label))
      .sort((a, b) => a.w.label.localeCompare(b.w.label, 'en', { numeric: true }) || a.w.src.localeCompare(b.w.src));
    const wsRows = wsShown.map(({ w, k }) => `<div class="vtRow ${w.on ? 'on' : 'off'}" data-ws="${k}" style="padding-left:18px">
        <button class="vtEye" data-act="wseye" title="${w.on ? 'Hide' : 'Show'} this workset">${eye(w.on ? 'on' : 'off')}</button>
        <span class="vtLabel" title="${esc(w.label)} (${esc(w.src)})">${esc(w.label)}</span><span class="vtN">${fmtNum(w.n)}</span></div>`).join('');
    const wsAll = wsets.every((w) => w.on) ? 'on' : wsets.some((w) => w.on) ? 'mixed' : 'off';
    const stAll = storeyOn.every((v) => v) ? 'on' : storeyOn.some((v) => v) ? 'mixed' : 'off';
    host.innerHTML = `
      <div class="vtBar"><input type="search" id="vtQ" placeholder="Find a category, type, level..." value="${esc(q)}"></div>
      <div class="vtBar">
        <button class="btn small" data-act="all" title="Show everything">All</button>
        <button class="btn small" data-act="none" title="Hide everything">None</button>
        <button class="btn small" data-act="reset" title="Back to the default view">Reset</button>
        <select id="vtMode" title="How switched-off elements look in 3D" style="margin-left:auto"><option value="hide">Off: hidden</option><option value="ghost">Off: ghost</option></select>
      </div>
      <div class="vtBar">
        <select id="vtPreset" title="Saved filter presets" style="flex:1;max-width:none"><option value="">Presets...</option>${presets.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}<option value="__save">+ Save current as preset...</option>${presets.length ? '<option value="__del">Delete a preset...</option>' : ''}</select>
        <span class="vtInfo"${storeyOn.every((x) => x) && ix.leaves.every((L, li) => leafOn[li] || DEFAULT_OFF_DISC.has(L.disc)) ? '' : ' data-off'}>${offN ? `${fmtNum(state.items.length - offN)} / ${fmtNum(state.items.length)} shown` : 'All shown'}</span>
      </div>
      ${presetUi === 'save' ? `<div class="vtBar"><input type="text" id="vtPName" placeholder='Preset name, e.g. "Plumbing + Ducts"'><button class="btn small primary" data-act="psave">Save</button><button class="btn small" data-act="pcancel">Cancel</button></div>` : ''}
      ${presetUi === 'del' ? `<div class="vtBar"><select id="vtPDel">${presets.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select><button class="btn small" data-act="pdel">Delete</button><button class="btn small" data-act="pcancel">Cancel</button></div>` : ''}
      <div class="vtTree" id="vtTree">
        ${out.html || '<div class="vtEmpty">Nothing matches.</div>'}${out.n > 2500 ? '<div class="vtEmpty">Too many rows: search to narrow.</div>' : ''}
        <div class="vtRow ${stAll} vtHead" data-id="__levels"><button class="vtCaret" data-act="lvopen">${open.has('__levels') || ql ? '▾' : '▸'}</button>
          <button class="vtEye" data-act="lveye" title="All levels">${eye(stAll)}</button><span class="vtLabel"><b>Levels</b></span><span class="vtN">${ix.storeys.length}</span></div>
        ${open.has('__levels') || ql ? stRows : ''}
        ${wsets.length ? `<div class="vtRow ${wsAll} vtHead" data-id="__worksets"><button class="vtCaret" data-act="wsopen">${open.has('__worksets') || ql ? '▾' : '▸'}</button>
          <button class="vtEye" data-act="wsall" title="All worksets that are off in Revit">${eye(wsAll)}</button><span class="vtLabel" title="Worksets that are closed or not visible by default in Revit. Hidden here until you switch them on."><b>Worksets off in Revit</b></span><span class="vtN">${wsets.length}</span></div>
        ${open.has('__worksets') || ql ? wsRows : ''}` : ''}
      </div>`;
    host.querySelector('#vtMode').value = mode;
  }

  // ---------------------------------------------------------------- events (delegated, bound once)
  if (host) {
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || !ix) return;
      const act = b.dataset.act;
      const row = b.closest('[data-id]');
      const id = row?.dataset.id;
      const st = b.closest('[data-st]');
      if (act === 'open' && id) { if (open.has(id)) open.delete(id); else open.add(id); saveOpen(); render(); }
      else if (act === 'eye' && id) toggleNode(id);
      else if (act === 'only' && id) onlyNode(id);
      else if (act === 'all') all(1);
      else if (act === 'none') all(0);
      else if (act === 'reset') reset();
      else if (act === 'lvopen') { if (open.has('__levels')) open.delete('__levels'); else open.add('__levels'); saveOpen(); render(); }
      else if (act === 'lveye') { const v = storeyOn.every((x) => x) ? 0 : 1; storeyOn.fill(v); changed(false); }
      else if (act === 'steye' && st) { const si = Number(st.dataset.st); storeyOn[si] = storeyOn[si] ? 0 : 1; changed(false); }
      else if (act === 'stonly' && st) { const si = Number(st.dataset.st); storeyOn.fill(0); storeyOn[si] = 1; changed(true); }
      else if (act === 'stcut' && st) o.cutToStorey?.(ix.storeys[Number(st.dataset.st)].name);
      else if (act === 'wsopen') { if (open.has('__worksets')) open.delete('__worksets'); else open.add('__worksets'); saveOpen(); render(); }
      else if (act === 'wsall') { const v = wsets.every((w) => w.on) ? 0 : 1; for (const w of wsets) w.on = v; changed(false); }
      else if (act === 'wseye') { const w = wsets[Number(b.closest('[data-ws]')?.dataset.ws)]; if (w) { w.on = w.on ? 0 : 1; changed(false); } }
      else if (act === 'pcancel') { presetUi = ''; render(); }
      else if (act === 'psave') {
        const name = (host.querySelector('#vtPName')?.value || '').trim();
        if (!name) { host.querySelector('#vtPName')?.focus(); return; }
        const ps = loadPresets();
        const k = ps.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
        const p = presetNow(name);
        if (k >= 0) ps[k] = p; else ps.push(p);
        savePresets(ps); presetUi = ''; render();
        o.toast?.(`Preset "${name}" saved. It works on other models too.`, 'success', 3500);
      } else if (act === 'pdel') {
        const ps = loadPresets();
        ps.splice(Number(host.querySelector('#vtPDel').value), 1);
        savePresets(ps); presetUi = ''; render();
      }
    });
    host.addEventListener('keydown', (e) => {
      if (e.target.id === 'vtPName' && e.key === 'Enter') host.querySelector('[data-act=psave]').click();
      if (e.key === 'Escape' && presetUi) { presetUi = ''; render(); }
    });
    host.addEventListener('input', (e) => {
      if (e.target.id !== 'vtQ') return;
      q = e.target.value;
      render();
      const n = host.querySelector('#vtQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length);
    });
    host.addEventListener('change', (e) => {
      if (e.target.id === 'vtMode') {
        mode = e.target.value === 'hide' ? 'hide' : 'ghost';
        try { localStorage.setItem(MODE_KEY, mode); } catch (_) { /* ignore */ }
        o.onChange(false);
      } else if (e.target.id === 'vtPreset') {
        const v = e.target.value;
        e.target.value = '';
        const ps = loadPresets();
        if (v === '__save') { presetUi = 'save'; render(); host.querySelector('#vtPName')?.focus();
        } else if (v === '__del') { presetUi = 'del'; render();
        } else if (v !== '') applyPreset(ps[Number(v)]);
      }
    });
  }
  function saveOpen() { try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open].slice(-200))); } catch (_) { /* ignore */ } }

  /** Undo/redo snapshot: what is switched off (by name), the hide/ghost mode. */
  function undoState() {
    if (!ix) return null;
    const m = saved(); delete m.t;
    m.offLeaves.sort(); m.offStoreys.sort(); m.onWorksets.sort();
    m.mode = mode;
    return m;
  }
  function undoApply(d) {
    if (!ix || !d) return;
    applySaved(d);
    if (d.mode) { mode = d.mode; try { localStorage.setItem(MODE_KEY, mode); } catch (_) { /* ignore */ } }
    changed(false);
  }

  return { undoState, undoApply, onNewResults, applyTo, visibleIndexes, render, reset, applyPreset, presetNow, state: () => ({ ix, leafOn, storeyOn, mode }) };
}
