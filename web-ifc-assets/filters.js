// Model Compare - filters (Dalux-style): value tree, parameter rules, isolate / hide / ghost / colour,
// plus manual hide / isolate from the right-click menu. Results are stored in state.fx and used by the
// 3D view, the list, "select inside", Jump and the Excel export.

import { finder } from './text-find.js';

const SETS_KEY = 'sgv.filtersets.v1';
const ON_KEY = 'sgv.filtersets.on.v1'; // { project: { on: [filter ids], t } } which filters are on, per project

const TREE_GROUPS = [
  { key: 'storey', label: 'Storey' },
  { key: 'ifcType', label: 'IFC class' },
  { key: 'type', label: 'Type' },
  { key: 'material', label: 'Material' }
];

const OPS = [
  ['eq', '='], ['ne', '≠'], ['contains', 'contains'], ['ncontains', 'does not contain'],
  ['starts', 'starts with'], ['gt', '>'], ['lt', '<'], ['ge', '≥'], ['le', '≤'],
  ['empty', 'is empty'], ['nempty', 'is not empty']
];

const ACTIONS = [
  ['isolate', 'Show only (isolate)'], ['hide', 'Hide'], ['ghost', 'Make transparent'], ['color', 'Colour']
];

// pseudo parameters that come from the element itself, not from a property set
const PSEUDO = {
  'Name': (it) => it.name,
  'IfcClass': (it) => it.ifcType,
  'Storey': (it) => it.storey,
  'GlobalId': (it) => it.guid,
  'ElementId': (it) => it.tag,
  'Status': (it, ctx) => ctx.STATUS[it.status]?.label ?? ''
};

// other names that people use for them, in lower case; "Category" is what Revit calls it, "IFC class" what this page calls it
const ALIAS = { category: 'IfcClass', 'ifc class': 'IfcClass', class: 'IfcClass', level: 'Storey', guid: 'GlobalId', 'element id': 'ElementId', id: 'ElementId' };

/** "200", "200 mm", "12.5 m²" -> { n, unit }; null for a text that only starts with a number ("200 mm Brick", "200x300"). */
export function measure(text) {
  const m = /^\s*([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[-+]?\d+)?)\s*([^\s\d]*[23]?(?:[/·*.][^\s\d]+[23]?)*)\s*$/i.exec(String(text));
  return m ? { n: parseFloat(m[1].replace(',', '.')), unit: m[2].toLowerCase() } : null;
}

export function createFilters(ctx) {
  const { state, esc, fmtNum, $ } = ctx;
  const f = {
    sets: loadSets(),
    project: null,       // key of the open project; null until a model is open
    noId: new Set(),     // filters written by an earlier version: they stay as they are in the first project opened
    touched: false,      // a filter was changed before a model was open
    unchecked: Object.fromEntries(TREE_GROUPS.map((g) => [g.key, new Set()])),
    hidden: new Set(),   // item indexes hidden from the right-click menu
    isolate: null,       // Set of item indexes, or null
    reveal: null,        // items shown whatever the filters and the visibility tree say (an issue was opened), or null
    keys: [],            // the parameter names that are offered
    names: new Set(), low: new Map(), // all of them; in lower case -> as written
    valueCache: new Map(),
    treeSearch: '',
    open: new Set(['storey'])
  };
  for (const s of f.sets) if (!s.id) { s.id = newId(); f.noId.add(s.id); }
  state.fx = { hide: new Uint8Array(0), out: new Uint8Array(0), ghost: new Uint8Array(0), color: new Int32Array(0), active: false };

  function loadSets() {
    try {
      const s = JSON.parse(localStorage.getItem(SETS_KEY) || '[]');
      return Array.isArray(s) ? s.filter((x) => x && typeof x === 'object').map((x) => ({ ...x, rules: (Array.isArray(x.rules) ? x.rules : []).filter((r) => r && typeof r === 'object') })) : [];
    } catch (_) { return []; }
  }
  function saveSets() {
    try { localStorage.setItem(SETS_KEY, JSON.stringify(f.sets)); } catch (_) { /* private mode */ }
    if (f.project == null) f.touched = true; else saveOn();
  }
  function newId() { return Math.random().toString(36).slice(2, 10); }
  function loadOn() { try { const o = JSON.parse(localStorage.getItem(ON_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (_) { return {}; } }
  function saveOn() {
    const all = loadOn();
    all[f.project] = { on: f.sets.filter((s) => s.enabled).map((s) => s.id), t: Date.now() };
    for (const k of Object.keys(all).sort((a, b) => (all[b].t || 0) - (all[a].t || 0)).slice(100)) delete all[k];
    try { localStorage.setItem(ON_KEY, JSON.stringify(all)); } catch (_) { /* private mode */ }
  }
  /**
   * Every filter is there in every project, but it is only on where it was switched on: "Level = L03" of one project
   * hid most of the next one. The first project opened after the update keeps the filters that are on.
   */
  function forProject(key) {
    if (key === f.project) return;
    const all = loadOn(), mine = all[key], keep = f.project == null && (f.touched || !Object.keys(all).length);
    f.project = key;
    if (!keep) {
      const on = new Set(Array.isArray(mine?.on) ? mine.on : []), was = f.sets.filter((s) => s.enabled && !on.has(s.id) && !f.noId.has(s.id)).length;
      for (const s of f.sets) s.enabled = on.has(s.id) || (s.enabled && f.noId.has(s.id));
      if (was && !mine) state.filterNote = `${was === 1 ? 'One filter was' : `${was} filters were`} on for another project and ${was === 1 ? 'is' : 'are'} off here. Switch ${was === 1 ? 'it' : 'them'} on in Filters if you need ${was === 1 ? 'it' : 'them'}.`;
    }
    f.noId.clear();
    saveSets();
  }

  function mainElement(it) {
    const side = it.status === 'deleted' ? 'A' : 'B';
    const p = state.sides[side].parsed;
    return p ? p.elements[side === 'A' ? it.ia : it.ib] : null;
  }

  function treeValue(it, key) {
    if (key === 'storey') return it.storey || '(No storey)';
    if (key === 'ifcType') return it.ifcType;
    const el = mainElement(it);
    const props = el ? el.props : {};
    if (key === 'type') return props.Type || '(No type)';
    if (key === 'material') return props.Material || '(No material)';
    return '';
  }

  /** The parameter that a typed name stands for: capitals do not matter. Null when no element has it. */
  function resolve(typed) {
    const key = String(typed || '').trim(), low = key.toLowerCase();
    if (PSEUDO[key] || f.names.has(key)) return key;
    return f.low.get(low) || ALIAS[low] || null;
  }
  // a rule like "Categry = Doors" cannot match anything: the filter is left out, and the panel says why
  const pointless = (r) => state.items.length > 0 && !['ne', 'ncontains', 'empty'].includes(r.op) && !resolve(r.key);

  function paramValue(it, typed) {
    const key = resolve(typed) || typed, pseudo = PSEUDO[key];
    if (pseudo) return pseudo(it, ctx);
    const el = mainElement(it);
    const v = el && el.props ? el.props[key] : undefined;
    return v == null ? '' : v;
  }

  /** Called after every compare: parameter names and tree values come from the new results. */
  function onNewResults() {
    if (state.items.length) forProject(ctx.projectKey?.() || ''); // the page also calls this while nothing is open
    const keys = new Set(Object.keys(PSEUDO));
    for (const side of ['A', 'B']) {
      const p = state.sides[side].parsed;
      if (!p) continue;
      for (const el of p.elements) for (const k in el.props) keys.add(k);
    }
    f.names = new Set(keys);
    f.low = new Map([...keys].map((k) => [k.toLowerCase(), k]));
    if (!f.low.has('category')) keys.add('Category');
    keys.delete('IfcClass'); keys.add('IFC class');
    f.keys = [...keys].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    f.valueCache.clear();
    f.hidden.clear();
    f.isolate = null;
    f.reveal = null;
    $('dlKeys').innerHTML = f.keys.map((k) => `<option value="${esc(k)}">`).join('');
    evaluate();
    ctx.isolateEnded?.();
    render();
  }

  function compileRule(r) {
    const op = r.op || 'eq';
    const raw = String(r.value ?? '');
    const low = raw.toLowerCase();
    const num = parseFloat(raw.replace(',', '.'));
    const asNum = (v) => parseFloat(String(v).replace(',', '.'));
    const key = resolve(r.key) || r.key || '';
    const want = measure(raw);
    // the same text, or the same measure: "200" also finds "200 mm" and "200.0", but not "200 mm Brick"
    const equal = (s) => {
      if (s.toLowerCase() === low) return true;
      const v = want && measure(s);
      return !!v && v.n === want.n && (v.unit === want.unit || !v.unit || !want.unit);
    };
    return (it) => {
      const v = paramValue(it, key);
      const s = String(v);
      const sl = s.toLowerCase();
      switch (op) {
        case 'eq': return equal(s);
        case 'ne': return !equal(s);
        case 'contains': return sl.includes(low);
        case 'ncontains': return !sl.includes(low);
        case 'starts': return sl.startsWith(low);
        case 'gt': return asNum(s) > num;
        case 'lt': return asNum(s) < num;
        case 'ge': return asNum(s) >= num;
        case 'le': return asNum(s) <= num;
        case 'empty': return s.trim() === '';
        case 'nempty': return s.trim() !== '';
        default: return false;
      }
    };
  }

  function compileSet(set) {
    const rules = (set.rules || []).filter((r) => r.key);
    if (!rules.length || (set.match === 'any' ? rules.every(pointless) : rules.some(pointless))) return null;
    const fns = rules.map(compileRule);
    return set.match === 'any' ? (it) => fns.some((fn) => fn(it)) : (it) => fns.every((fn) => fn(it));
  }

  /** Recompute state.fx (hide / ghost / colour per item). */
  function evaluate() {
    const n = state.items.length;
    const hide = new Uint8Array(n);
    const ghost = new Uint8Array(n);
    const color = new Int32Array(n).fill(-1);
    const sets = f.sets.filter((s) => s.enabled).map((s) => ({ s, fn: compileSet(s) })).filter((x) => x.fn);
    const isolateSets = sets.filter((x) => x.s.action === 'isolate');
    const treeActive = TREE_GROUPS.filter((g) => f.unchecked[g.key].size);
    f.matchCount = new Map();
    for (const x of sets) f.matchCount.set(x.s, 0);

    for (let i = 0; i < n; i++) {
      const it = state.items[i];
      let h = f.hidden.has(i) || (f.isolate != null && !f.isolate.has(i));
      for (const g of treeActive) if (f.unchecked[g.key].has(treeValue(it, g.key))) { h = true; break; }
      let inIsolate = isolateSets.length === 0;
      for (const x of sets) {
        if (!x.fn(it)) continue;
        f.matchCount.set(x.s, f.matchCount.get(x.s) + 1);
        if (x.s.action === 'isolate') inIsolate = true;
        else if (x.s.action === 'hide') h = true;
        else if (x.s.action === 'ghost') ghost[i] = 1;
        else if (x.s.action === 'color') color[i] = parseInt(String(x.s.color || '#ff00ff').slice(1), 16);
      }
      if (!inIsolate) h = true;
      hide[i] = h ? 1 : 0;
    }
    state.fx = { hide, ghost, color, active: !!(sets.length || treeActive.length || f.hidden.size || f.isolate) };
    state.fx.out = hide.slice(); // by the filters alone, see inList() in app.js
    state.fx.reveal = f.reveal;
    ctx.afterEvaluate?.(state.fx); // visibility tree (vistree.js): switched-off elements
    if (f.reveal) for (const i of f.reveal) if (i < n) { hide[i] = 0; ghost[i] = 0; }
    const gone = (i) => hide[i] && !ctx.inList(i);
    for (const sel of [...state.selected]) if (gone(sel)) state.selected.delete(sel);
    if (state.primary >= 0 && gone(state.primary)) state.primary = state.selected.size ? [...state.selected][0] : -1;
  }

  let applyTimer = null;
  function changed(rerender = true, debounce = 0) {
    clearTimeout(applyTimer);
    f.reveal = null;
    const run = () => {
      evaluate();
      if (!f.isolate) ctx.isolateEnded?.();
      if (rerender) render(); else updateCounts();
      ctx.onChange();
    };
    if (debounce) applyTimer = setTimeout(run, debounce); else run();
  }

  // ------------------------------------------------------------------ manual hide / isolate

  function hideItems(list) { for (const i of list) f.hidden.add(i); changed(); }
  function isolateItems(list) { f.isolate = new Set(list); f.hidden.clear(); changed(); }
  /** Everything visible again: hand-hidden elements, values, rule filters (switched off, not deleted) and the visibility tree. */
  function showAll() {
    f.hidden.clear();
    f.isolate = null;
    for (const g of TREE_GROUPS) f.unchecked[g.key].clear();
    if (f.sets.some((s) => s.enabled)) { for (const s of f.sets) s.enabled = false; saveSets(); }
    ctx.resetTree?.();
    changed();
  }
  /** Shows these elements although something hides them, until the user changes what is shown. Filters stay as they are. */
  function reveal(list) { f.reveal = new Set(list); evaluate(); render(); ctx.onChange(); }
  function itemsWhere(key, value) {
    const out = [];
    for (let i = 0; i < state.items.length; i++) if (treeValue(state.items[i], key) === value) out.push(i);
    return out;
  }
  function typeOf(i) { return treeValue(state.items[i], 'type'); }

  // ------------------------------------------------------------------ panel

  function treeCounts(key) {
    const m = new Map();
    for (const it of state.items) {
      const v = treeValue(it, key);
      const c = m.get(v) || [0, 0];
      c[0]++;
      if (it.status !== 'unchanged') c[1]++;
      m.set(v, c);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }));
  }

  function updateCounts() {
    const box = $('fxCounts');
    if (!box) return;
    let hidden = 0;
    for (let i = 0; i < state.fx.hide.length; i++) hidden += state.fx.hide[i];
    box.innerHTML = state.items.length
      ? `${fmtNum(state.items.length - hidden)} of ${fmtNum(state.items.length)} elements shown` +
        (state.fx.active ? ' · <a href="#" data-act="showall">Reset all filters</a>' : '')
      : 'Run a compare first.';
    document.querySelectorAll('[data-setcount]').forEach((el) => {
      const s = f.sets[Number(el.dataset.setcount)];
      el.textContent = s && f.matchCount?.has(s) ? `${fmtNum(f.matchCount.get(s))} match` : '';
      const no = [...new Set((s?.rules || []).filter((r) => r.key && pointless(r)).map((r) => r.key.trim()))], hint = el.closest('.fxSet').querySelector('.fxHint');
      hint.hidden = !no.length;
      hint.textContent = no.length ? `No element has a parameter named ${no.map((k) => `"${k}"`).join(', ')}, so this filter does nothing. Choose a name from the list, for example Category, Type or Storey.` : '';
    });
  }

  function render() {
    const host = $('filtersPanel');
    if (!host) return;
    const manual = f.hidden.size || f.isolate
      ? `<div class="fxNote">${f.isolate ? `Isolated: ${fmtNum(f.isolate.size)} elements` : `Hidden manually: ${fmtNum(f.hidden.size)} elements`}
          <button class="btn small" data-act="clearmanual">Show again</button></div>` : '';

    const sets = f.sets.map((s, si) => `
      <div class="fxSet${s.enabled ? '' : ' off'}" data-set="${si}">
        <div class="row-flex">
          <input type="checkbox" data-k="enabled" ${s.enabled ? 'checked' : ''} title="Apply this filter" />
          <input class="fxName" data-k="name" value="${esc(s.name)}" />
          <span class="fxCount" data-setcount="${si}"></span>
          <button class="btn small" data-act="delset" title="Delete filter">✕</button>
        </div>
        <div class="row-flex">
          <select data-k="action">${ACTIONS.map(([v, l]) => `<option value="${v}"${s.action === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <input type="color" data-k="color" value="${esc(s.color || '#ec4899')}" ${s.action === 'color' ? '' : 'hidden'} />
          <select data-k="match"><option value="all"${s.match !== 'any' ? ' selected' : ''}>all rules (AND)</option><option value="any"${s.match === 'any' ? ' selected' : ''}>any rule (OR)</option></select>
        </div>
        ${(s.rules || []).map((r, ri) => `
          <div class="fxRule" data-rule="${ri}">
            <input list="dlKeys" data-r="key" placeholder="Parameter name" value="${esc(r.key || '')}" />
            <select data-r="op">${OPS.map(([v, l]) => `<option value="${v}"${(r.op || 'eq') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>
            <input data-r="value" list="dlv-${si}-${ri}" placeholder="Value" value="${esc(r.value ?? '')}" ${r.op === 'empty' || r.op === 'nempty' ? 'disabled' : ''} />
            <datalist id="dlv-${si}-${ri}"></datalist>
            <button class="btn small" data-act="delrule" title="Remove rule">✕</button>
          </div>`).join('')}
        <div class="fxHint" role="status" hidden></div>
        <button class="btn small" data-act="addrule">+ Rule</button>
      </div>`).join('');

    const q = f.treeSearch.trim(), found = finder(q);
    const tree = state.items.length ? TREE_GROUPS.map((g) => {
      const entries = treeCounts(g.key);
      const offN = f.unchecked[g.key].size;
      const isOpen = f.open.has(g.key) || !!q;
      const list = isOpen ? entries.filter(([v]) => !q || found(v)).slice(0, 600).map(([v, [n, ch]]) => `
          <label class="fxVal"><input type="checkbox" data-tv="${esc(v)}" ${f.unchecked[g.key].has(v) ? '' : 'checked'} />
            <span class="t">${esc(v)}</span><span class="mono">${fmtNum(n)}${ch ? ` · <b>${fmtNum(ch)}</b>` : ''}</span></label>`).join('') : '';
      return `<div class="fxGroup" data-group="${g.key}">
        <div class="fxGroupHead" data-act="toggle">${isOpen ? '▾' : '▸'} ${g.label} <small>(${entries.length}${offN ? `, ${offN} hidden` : ''})</small>
          <span style="margin-left:auto"><a href="#" data-act="all">All</a> · <a href="#" data-act="none">None</a></span></div>
        <div class="fxVals">${list}</div></div>`;
    }).join('') : '';

    host.innerHTML = `
      <div class="section"><div id="fxCounts" style="font-size:12px;color:var(--muted)"></div>${manual}</div>
      <div class="section">
        <div class="row-flex" style="justify-content:space-between"><b>Rule filters</b><button class="btn small" data-act="addset">+ New filter</button></div>
        <small style="color:var(--muted)">Filters run from top to bottom. They are saved in this browser, and each project remembers which ones are on.</small>
        ${sets || ''}
      </div>
      <div class="section">
        <div class="row-flex" style="justify-content:space-between"><b>Show / hide by value</b></div>
        <small style="color:var(--muted)">Numbers: all elements · <b>changed</b>.</small>
        <input type="search" id="fxTreeSearch" placeholder="Find a storey, class, type or material..." value="${esc(f.treeSearch)}" style="margin-top:5px" />
        ${tree}
      </div>`;
    updateCounts();
  }

  function setOf(el) { const s = el.closest('[data-set]'); return s ? f.sets[Number(s.dataset.set)] : null; }

  function bindPanel() {
    const host = $('filtersPanel');
    host.addEventListener('click', (e) => {
      const a = e.target.closest('[data-act]');
      if (!a) return;
      const act = a.dataset.act;
      if (a.tagName === 'A') e.preventDefault();
      const set = setOf(a);
      if (act === 'addset') {
        f.sets.push({ id: newId(), name: `Filter ${f.sets.length + 1}`, enabled: true, action: 'isolate', match: 'all', color: '#ec4899', rules: [{ key: '', op: 'eq', value: '' }] });
        saveSets(); render();
      } else if (act === 'delset' && set) {
        f.sets.splice(f.sets.indexOf(set), 1); saveSets(); changed();
      } else if (act === 'addrule' && set) {
        set.rules.push({ key: '', op: 'eq', value: '' }); saveSets(); render();
      } else if (act === 'delrule' && set) {
        set.rules.splice(Number(a.closest('[data-rule]').dataset.rule), 1); saveSets(); changed();
      } else if (act === 'toggle') {
        const g = a.closest('[data-group]').dataset.group;
        if (f.open.has(g)) f.open.delete(g); else f.open.add(g);
        render();
      } else if (act === 'all' || act === 'none') {
        const g = a.closest('[data-group]').dataset.group;
        f.unchecked[g].clear();
        if (act === 'none') for (const [v] of treeCounts(g)) f.unchecked[g].add(v);
        changed();
      } else if (act === 'showall') {
        showAll();
      } else if (act === 'clearmanual') {
        f.hidden.clear(); f.isolate = null; changed();
      }
    });
    host.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.tv !== undefined) {
        const g = t.closest('[data-group]').dataset.group;
        if (t.checked) f.unchecked[g].delete(t.dataset.tv); else f.unchecked[g].add(t.dataset.tv);
        changed(false);
        return;
      }
      const set = setOf(t);
      if (!set) return;
      if (t.dataset.k) {
        set[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
        saveSets();
        changed(t.dataset.k === 'action' || t.dataset.k === 'enabled');
      } else if (t.dataset.r) {
        const rule = set.rules[Number(t.closest('[data-rule]').dataset.rule)];
        rule[t.dataset.r] = t.value;
        saveSets();
        changed(t.dataset.r === 'op');
      }
    });
    host.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'fxTreeSearch') {
        f.treeSearch = t.value;
        clearTimeout(f.searchTimer);
        f.searchTimer = setTimeout(() => {
          render();
          const s = $('fxTreeSearch');
          s.focus();
          s.setSelectionRange(s.value.length, s.value.length);
        }, 200);
        return;
      }
      const set = setOf(t);
      if (!set || !t.dataset.r || t.tagName !== 'INPUT') return;
      const rule = set.rules[Number(t.closest('[data-rule]').dataset.rule)];
      rule[t.dataset.r] = t.value;
      saveSets();
      changed(false, 350);
    });
    host.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t.dataset.r !== 'value') return;
      const set = setOf(t);
      const rule = set.rules[Number(t.closest('[data-rule]').dataset.rule)];
      const dl = document.getElementById(t.getAttribute('list'));
      if (dl) dl.innerHTML = valuesOf(rule.key).map((v) => `<option value="${esc(v)}">`).join('');
    });
  }

  function valuesOf(key) {
    if (!key) return [];
    if (f.valueCache.has(key)) return f.valueCache.get(key);
    const vals = new Set();
    for (const it of state.items) {
      const v = paramValue(it, key);
      if (v !== '' && vals.size < 300) vals.add(String(v));
    }
    const out = [...vals].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    f.valueCache.set(key, out);
    return out;
  }

  // ------------------------------------------------------------------ saved views

  function serialize() {
    const guid = (i) => state.items[i]?.guid;
    return {
      unchecked: Object.fromEntries(TREE_GROUPS.map((g) => [g.key, [...f.unchecked[g.key]]])),
      hidden: [...f.hidden].map(guid),
      isolate: f.isolate ? [...f.isolate].map(guid) : null,
      enabledSets: f.sets.map((s) => !!s.enabled)
    };
  }
  function restore(d) {
    if (!d) return;
    const byGuid = new Map(state.items.map((it, i) => [it.guid, i]));
    const idx = (list) => (list || []).map((g) => byGuid.get(g)).filter((i) => i != null);
    for (const g of TREE_GROUPS) f.unchecked[g.key] = new Set(d.unchecked?.[g.key] || []);
    f.hidden = new Set(idx(d.hidden));
    f.isolate = d.isolate ? new Set(idx(d.isolate)) : null;
    (d.enabledSets || []).forEach((en, i) => { if (f.sets[i]) f.sets[i].enabled = en; });
    saveSets();
    changed();
  }

  /** Undo/redo snapshot: everything the user can change here (index based, valid while the same results stay loaded). */
  function undoState() {
    return {
      unchecked: Object.fromEntries(TREE_GROUPS.map((g) => [g.key, [...f.unchecked[g.key]].sort()])),
      hidden: [...f.hidden].sort((a, b) => a - b),
      isolate: f.isolate ? [...f.isolate].sort((a, b) => a - b) : null,
      reveal: f.reveal ? [...f.reveal].sort((a, b) => a - b) : null,
      sets: JSON.parse(JSON.stringify(f.sets))
    };
  }
  function undoApply(d) {
    for (const g of TREE_GROUPS) f.unchecked[g.key] = new Set(d.unchecked?.[g.key] || []);
    f.hidden = new Set(d.hidden || []);
    f.isolate = d.isolate ? new Set(d.isolate) : null;
    f.sets = JSON.parse(JSON.stringify(d.sets || []));
    saveSets();
    changed();
    if (d.reveal) reveal(d.reveal);
  }

  bindPanel();
  render();
  return { undoState, undoApply, onNewResults, evaluate, render, hideItems, isolateItems, showAll, reveal, endReveal: () => { f.reveal = null; }, itemsWhere, typeOf, treeValue, serialize, restore };
}
