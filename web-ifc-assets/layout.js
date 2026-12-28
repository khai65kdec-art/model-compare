// layout.js - dockable, resizable, floating side panels (like Revit's Project Browser / Properties).
//
// Each panel (an <aside>) has a title bar. Drag it to:
//   - a free screen edge   -> dock there
//   - top/bottom half of another panel -> stack with it
//   - centre of another panel          -> tab with it
//   - anywhere else                    -> float as a window (move, resize from the corner, dock back with the button)
// Sizes, sides, order, tab/stack mode and floating rectangles are saved in localStorage ("sgv.layout").
// Focus mode hides every panel. Below 900px wide the panels become slide-in drawers.
//
// initLayout(cfg) is shared by the Compare page and the Clash page:
//   cfg.main    : the grid container (default #main)
//   cfg.center  : the main work area, never moved (default #center)
//   cfg.panels  : [{ el, title }, ...] (default #left "List" and #right "Details")
//   cfg.key     : localStorage key (default 'sgv.layout')
//   cfg.menuBtn / cfg.focusBtn : header buttons (default #btnLayout / #btnFocus)

const SP = 6;            // splitter thickness (px)
const MINW = 240;        // minimum panel width (px)
const MINC = 320;        // minimum centre width (px)
const EDGE = 110;        // width of the screen-edge drop strips (px)
const DRAG_PX = 5;       // movement before a title-bar press becomes a drag

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? +v : d);

const ICONS = {
  split: '<svg viewBox="0 0 30 20" width="30" height="20"><rect x="1" y="1" width="28" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="2" y="2" width="7" height="16" fill="currentColor" opacity=".35"/><rect x="21" y="2" width="7" height="16" fill="currentColor" opacity=".35"/></svg>',
  left: '<svg viewBox="0 0 30 20" width="30" height="20"><rect x="1" y="1" width="28" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="2" y="2" width="9" height="7.5" fill="currentColor" opacity=".35"/><rect x="2" y="10.5" width="9" height="7.5" fill="currentColor" opacity=".35"/></svg>',
  right: '<svg viewBox="0 0 30 20" width="30" height="20"><rect x="1" y="1" width="28" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="19" y="2" width="9" height="7.5" fill="currentColor" opacity=".35"/><rect x="19" y="10.5" width="9" height="7.5" fill="currentColor" opacity=".35"/></svg>',
};



function defaults() {
  return {
    v: 2,
    p: {
      1: { where: 'left', ord: 1, last: 'left', rect: null, hidden: false },
      2: { where: 'right', ord: 2, last: 'right', rect: null, hidden: false },
    },
    w: { left: 340, right: 360 },
    ratio: { left: 0.5, right: 0.5 },
    dm: { left: 'stack', right: 'stack' },
    tab: { left: 1, right: 2 },
  };
}

/** Read a saved state (current or the older 2.6.6 format) into a valid state object. */
function sanitize(raw) {
  const S = defaults();
  if (!raw || typeof raw !== 'object') return S;
  if (raw.v === 2) {
    for (const n of [1, 2]) {
      const r = raw.p && raw.p[n];
      if (!r) continue;
      const p = S.p[n];
      if (['left', 'right', 'float'].includes(r.where)) p.where = r.where;
      p.ord = num(r.ord, p.ord);
      if (r.last === 'left' || r.last === 'right') p.last = r.last;
      if (r.rect && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(+r.rect[k]))) p.rect = { x: +r.rect.x, y: +r.rect.y, w: +r.rect.w, h: +r.rect.h };
      p.hidden = !!r.hidden;
      if (p.where === 'float' && !p.rect) p.where = p.last;
    }
    for (const side of ['left', 'right']) {
      S.w[side] = clamp(num(raw.w && raw.w[side], S.w[side]), MINW, 4000);
      S.ratio[side] = clamp(num(raw.ratio && raw.ratio[side], 0.5), 0.15, 0.85);
      S.dm[side] = raw.dm && raw.dm[side] === 'tabs' ? 'tabs' : 'stack';
      S.tab[side] = raw.tab && raw.tab[side] === 2 ? 2 : (raw.tab && raw.tab[side] === 1 ? 1 : S.tab[side]);
    }
    return S;
  }
  // 2.6.6 format: { mode, dock, swap, w1, w2, wD, ratio, hide1, hide2, tab }
  const w1 = clamp(num(raw.w1, 340), MINW, 4000);
  const w2 = clamp(num(raw.w2, 360), MINW, 4000);
  if (raw.mode === 'left' || raw.mode === 'right') {
    const side = raw.mode;
    S.p[1].where = S.p[2].where = S.p[1].last = S.p[2].last = side;
    S.p[1].ord = raw.swap ? 2 : 1; S.p[2].ord = raw.swap ? 1 : 2;
    S.w[side] = clamp(num(raw.wD, 380), MINW, 4000);
    S.ratio[side] = clamp(num(raw.ratio, 0.5), 0.15, 0.85);
    S.dm[side] = raw.dock === 'tabs' ? 'tabs' : 'stack';
    S.tab[side] = raw.tab === 2 ? 2 : 1;
  } else {
    const L = raw.swap ? 2 : 1;
    const R = raw.swap ? 1 : 2;
    S.p[L].where = S.p[L].last = 'left';
    S.p[R].where = S.p[R].last = 'right';
    S.w.left = L === 1 ? w1 : w2;
    S.w.right = R === 1 ? w1 : w2;
  }
  S.p[1].hidden = !!raw.hide1; S.p[2].hidden = !!raw.hide2;
  return S;
}


// ---- theme: Light / Dark / System (localStorage "sgv.theme"; <html data-theme="light|dark">) ----------
const THEME_KEY = 'sgv.theme';
export function themePref() { try { return localStorage.getItem(THEME_KEY) || 'system'; } catch (_) { return 'system'; } }
export function isDark() { return document.documentElement.dataset.theme === 'dark'; }
export function applyTheme(pref) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const was = document.documentElement.dataset.theme;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.themePref = pref;
  document.querySelectorAll('#themeSw [data-theme]').forEach((b) => b.classList.toggle('on', b.dataset.theme === pref));
  if (was !== document.documentElement.dataset.theme) window.dispatchEvent(new CustomEvent('themechange', { detail: { dark } }));
}
export function initTheme() {
  if (initTheme.done) return; initTheme.done = true;
  applyTheme(themePref());
  document.querySelectorAll('#themeSw [data-theme]').forEach((b) => b.addEventListener('click', () => {
    try { localStorage.setItem(THEME_KEY, b.dataset.theme); } catch (_) { /* ignore */ }
    applyTheme(b.dataset.theme);
  }));
  const mqd = window.matchMedia('(prefers-color-scheme: dark)');
  mqd.addEventListener('change', () => { if (themePref() === 'system') applyTheme('system'); });
  // theme picked in the other part of the window (Clash frame <-> Compare/View)
  window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) applyTheme(themePref()); });
}

export function initLayout(cfg = {}) {
  initTheme();
  const main = cfg.main || $('main');
  const center = cfg.center || $('center');
  const KEY = cfg.key || 'sgv.layout';
  const panels = cfg.panels || [{ el: $('left'), title: 'List' }, { el: $('right'), title: 'Details' }];
  if (!main || !center || panels.length < 2 || !panels[0].el || !panels[1].el) return null;
  const els = { 1: panels[0].el, 2: panels[1].el };
  const titles = { 1: panels[0].title || 'Panel 1', 2: panels[1].title || 'Panel 2' };

  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { /* ignore */ }
  let S = sanitize(raw);
  let focus = false;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { /* ignore */ } };

  const mq = window.matchMedia('(max-width: 900px)');
  const el = (n) => els[n];
  const vis = (n) => !focus && !S.p[n].hidden;
  const dockPanels = (side) => [1, 2].filter((n) => S.p[n].where === side).sort((a, b) => S.p[a].ord - S.p[b].ord);
  const visPanels = (side) => dockPanels(side).filter(vis);
  const capW = () => Math.max(MINW, main.clientWidth * 0.6);
  /** Widths of the two docks on this screen. Saved ones can come from a wider screen: the 3D view keeps its minimum. S.w stays as saved. */
  const dockWidths = () => {
    const w = {};
    for (const side of ['left', 'right']) w[side] = visPanels(side).length ? Math.min(S.w[side], capW()) : 0;
    const over = w.left + w.right - Math.max(2 * MINW, main.clientWidth - MINC - SP * 2);
    if (w.left && w.right && over > 0) {
      const spare = { left: w.left - MINW, right: w.right - MINW }, all = spare.left + spare.right;
      for (const side of ['left', 'right']) w[side] = Math.round(w[side] - over * spare[side] / all);
    }
    return w;
  };
  const normalize = () => { for (const side of ['left', 'right']) dockPanels(side).forEach((n, i) => { S.p[n].ord = i + 1; }); };

  // ---- structure ----------------------------------------------------------------------------
  const mkDiv = (cls, id) => { const d = document.createElement('div'); d.className = cls; if (id) d.id = id; return d; };
  const docks = { left: mkDiv('dock', 'dockL'), right: mkDiv('dock', 'dockR') };
  const bars = {}; const hsplit = {};
  for (const side of ['left', 'right']) {
    const bar = mkDiv('dockBar'); bar.dataset.side = side;
    bar.innerHTML = `<button data-t="1">${titles[1]}</button><button data-t="2">${titles[2]}</button>`;
    bars[side] = bar;
    const hs = mkDiv('spl h'); hs.dataset.side = side; hs.tabIndex = 0;
    hs.setAttribute('role', 'separator'); hs.setAttribute('aria-orientation', 'horizontal'); hs.title = 'Drag to resize · double-click to reset';
    hsplit[side] = hs;
  }
  const v1 = mkDiv('spl v'); const v2 = mkDiv('spl v');
  v1.dataset.side = 'left'; v2.dataset.side = 'right';
  for (const s of [v1, v2]) { s.tabIndex = 0; s.setAttribute('role', 'separator'); s.setAttribute('aria-orientation', 'vertical'); s.title = 'Drag to resize · double-click to reset'; }
  docks.left.style.gridArea = 'dl'; v1.style.gridArea = 'v1'; center.style.gridArea = 'c'; v2.style.gridArea = 'v2'; docks.right.style.gridArea = 'dr';
  main.replaceChildren(docks.left, v1, center, v2, docks.right);

  const back = mkDiv('', 'drawerBack'); document.body.appendChild(back);
  const exitFocus = document.createElement('button');
  exitFocus.id = 'focusExit'; exitFocus.className = 'btn'; exitFocus.textContent = 'Show panels (H)';
  document.body.appendChild(exitFocus);

  // a panel that is hidden leaves a tab at the edge of the 3D view, to bring it back
  const edges = {}, edgeBox = { left: mkDiv('edgeTabs left'), right: mkDiv('edgeTabs right') };
  center.append(edgeBox.left, edgeBox.right);
  for (const n of [1, 2]) {
    const b = edges[n] = document.createElement('button');
    b.type = 'button'; b.textContent = titles[n]; b.title = `Show the panel ${titles[n]} again`;
    b.addEventListener('click', () => { S.p[n].hidden = false; save(); apply(); });
  }

  // panel title bars + float resize handle
  const heads = {};
  for (const n of [1, 2]) {
    const head = mkDiv('pHead');
    head.title = 'Drag to move this panel: to a screen edge, onto another panel (top/bottom = stack, middle = tab) or anywhere else to float it';
    head.innerHTML = `<span class="grip">⋮⋮</span><b>${titles[n]}</b><span class="pSpacer"></span>` +
      '<button class="pBtn" data-act="float"></button><button class="pBtn" data-act="hide" title="Hide this panel">✕</button>';
    el(n).insertBefore(head, el(n).firstChild);
    heads[n] = head;
    const rz = mkDiv('fResize'); rz.title = 'Drag to resize'; el(n).appendChild(rz);
    head.addEventListener('pointerdown', (e) => onHeadDown(n, e));
    head.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) toggleFloat(n); });
    head.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]'); if (!b) return;
      if (b.dataset.act === 'float') toggleFloat(n);
      else if (b.dataset.act === 'hide') { S.p[n].hidden = true; save(); apply(); }
    });
    rz.addEventListener('pointerdown', (e) => startFloatResize(n, rz, e));
    el(n).addEventListener('pointerdown', () => { if (S.p[n].where === 'float') raise(n); }, true);
  }

  let zTop = 50;
  const raise = (n) => { el(n).style.zIndex = String(++zTop); };

  function ensureChildren(parent, list) {
    const cur = Array.from(parent.children);
    if (cur.length === list.length && cur.every((c, i) => c === list[i])) return;
    parent.replaceChildren(...list);
  }
  const clampRect = (r) => {
    const w = clamp(r.w, 240, Math.max(240, window.innerWidth));
    const h = clamp(r.h, 180, Math.max(180, window.innerHeight));
    return { x: Math.round(clamp(r.x, 0, window.innerWidth - w)), y: Math.round(clamp(r.y, 0, window.innerHeight - h)), w: Math.round(w), h: Math.round(h) };
  };

  // ---- apply state to the DOM ---------------------------------------------------------------
  function apply() {
    const narrow = mq.matches;
    main.classList.toggle('narrow', narrow);
    exitFocus.style.display = focus ? 'block' : 'none';
    const bf = cfg.focusBtn || $('btnFocus'); if (bf) bf.classList.toggle('on', focus);
    for (const n of [1, 2]) {
      const p = S.p[n];
      if (p.where !== 'float') p.last = p.where;
      const f = el(n); const h = heads[n];
      const fb = h.querySelector('[data-act=float]');
      fb.textContent = p.where === 'float' ? '⇲' : '⧉';
      fb.title = p.where === 'float' ? 'Dock this panel back' : 'Float this panel as a window';
      edgeBox[p.last].append(edges[n]);
      edges[n].hidden = narrow || focus || !p.hidden;
    }

    if (narrow) {
      main.replaceChildren(docks.left, v1, center, v2, docks.right, el(1), el(2));
      for (const side of ['left', 'right']) docks[side].style.display = 'none';
      v1.style.display = v2.style.display = 'none';
      main.style.gridTemplateColumns = 'minmax(0,1fr)'; main.style.gridTemplateRows = 'minmax(0,1fr)'; main.style.gridTemplateAreas = '"c"';
      for (const n of [1, 2]) {
        const f = el(n);
        f.classList.remove('floating'); f.style.cssText = '';
        f.classList.toggle('dr-right', S.p[n].last === 'right');
      }
      renderMenu();
      return;
    }
    back.classList.remove('show');
    for (const n of [1, 2]) el(n).classList.remove('dr-right', 'open');

    const widths = dockWidths();
    for (const side of ['left', 'right']) {
      const dock = docks[side];
      const all = dockPanels(side);
      const list = visPanels(side);
      dock.style.display = list.length ? 'flex' : 'none';
      const tabs = list.length === 2 && S.dm[side] === 'tabs';
      const stack = list.length === 2 && !tabs;
      const bar = bars[side]; const hs = hsplit[side];
      bar.style.display = tabs ? 'flex' : 'none';
      hs.style.display = stack ? '' : 'none';
      let active = S.tab[side];
      if (!list.includes(active)) active = list[0];
      const seq = [bar];
      all.forEach((n, i) => {
        if (i === 1) seq.push(hs);
        const f = el(n);
        seq.push(f);
        f.classList.remove('floating');
        f.style.position = ''; f.style.left = f.style.top = f.style.width = f.style.height = ''; f.style.zIndex = '';
        const shown = list.includes(n) && (!tabs || n === active);
        f.style.display = shown ? '' : 'none';
        f.style.flex = stack ? `${(i === 0 ? S.ratio[side] : 1 - S.ratio[side]) * 100} 1 0` : '1 1 0';
      });
      if (all.length < 2) seq.splice(1, 0, hs);
      ensureChildren(dock, seq);
      bar.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.t) === active));
    }
    main.style.gridTemplateAreas = '"dl v1 c v2 dr"';
    main.style.gridTemplateColumns = `${widths.left}px ${widths.left ? SP : 0}px minmax(0,1fr) ${widths.right ? SP : 0}px ${widths.right}px`;
    main.style.gridTemplateRows = 'minmax(0,1fr)';
    v1.style.display = widths.left ? '' : 'none';
    v2.style.display = widths.right ? '' : 'none';

    // floating windows live directly on <body>
    for (const n of [1, 2]) {
      const p = S.p[n]; const f = el(n);
      if (p.where !== 'float') continue;
      p.rect = clampRect(p.rect || { x: 80, y: 120, w: 380, h: 480 });
      if (f.parentNode !== document.body) document.body.appendChild(f);
      f.classList.add('floating');
      f.style.position = 'fixed';
      f.style.left = p.rect.x + 'px'; f.style.top = p.rect.y + 'px'; f.style.width = p.rect.w + 'px'; f.style.height = p.rect.h + 'px';
      f.style.flex = ''; f.style.display = vis(n) ? '' : 'none';
      if (!f.style.zIndex) raise(n);
    }
    renderMenu();
  }

  // ---- splitters ----------------------------------------------------------------------------
  let raf = 0;
  const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(); }); };
  const otherWidth = (side) => { const o = side === 'left' ? 'right' : 'left'; return visPanels(o).length ? dockWidths()[o] + SP : 0; };
  const maxWidth = (side) => Math.max(MINW, main.clientWidth - MINC - SP * 2 - otherWidth(side));

  function startSplit(sp, e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const isH = sp.classList.contains('h');
    const side = sp.dataset.side;
    sp.setPointerCapture(e.pointerId);
    sp.classList.add('drag'); document.body.classList.add(isH ? 'dragging-h' : 'dragging-v');
    const move = (ev) => {
      if (isH) {
        const r = docks[side].getBoundingClientRect();
        S.ratio[side] = clamp((ev.clientY - r.top) / r.height, 0.15, 0.85);
      } else {
        const r = main.getBoundingClientRect();
        S.w[side] = Math.round(clamp(side === 'left' ? ev.clientX - r.left : r.right - ev.clientX, MINW, maxWidth(side)));
      }
      schedule();
    };
    const up = () => {
      try { sp.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); sp.removeEventListener('pointercancel', up);
      sp.classList.remove('drag'); document.body.classList.remove('dragging-h', 'dragging-v');
      save();
    };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up); sp.addEventListener('pointercancel', up);
  }
  function resetSplit(sp) {
    const side = sp.dataset.side;
    if (sp.classList.contains('h')) S.ratio[side] = 0.5; else S.w[side] = defaults().w[side];
    save(); apply();
  }
  function nudge(sp, e) {
    const side = sp.dataset.side;
    const isH = sp.classList.contains('h');
    if (e.key === 'Enter') { resetSplit(sp); return; }
    const dir = (isH ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 })[e.key];
    if (!dir) return;
    e.preventDefault();
    const step = e.shiftKey ? 60 : 20;
    if (isH) S.ratio[side] = clamp(S.ratio[side] + dir * step / Math.max(1, docks[side].clientHeight), 0.15, 0.85);
    else S.w[side] = Math.round(clamp(S.w[side] + (side === 'left' ? dir : -dir) * step, MINW, maxWidth(side)));
    save(); apply();
  }
  for (const sp of [v1, v2, hsplit.left, hsplit.right]) {
    sp.addEventListener('pointerdown', (e) => startSplit(sp, e));
    sp.addEventListener('dblclick', () => resetSplit(sp));
    sp.addEventListener('keydown', (e) => nudge(sp, e));
  }
  for (const side of ['left', 'right']) {
    bars[side].addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; S.tab[side] = Number(b.dataset.t); save(); apply(); });
  }

  // ---- floating windows ---------------------------------------------------------------------
  function floatPanel(n, at) {
    const p = S.p[n];
    const r = el(n).getBoundingClientRect();
    const w = clamp(r.width || 380, 300, 480);
    const h = clamp(r.height || 480, 300, Math.max(300, window.innerHeight - 90));
    p.rect = clampRect({ x: at ? at.x : r.left + 40, y: at ? at.y : r.top + 40, w, h });
    if (p.where !== 'float') p.last = p.where;
    p.where = 'float'; p.hidden = false;
    el(n).style.zIndex = ''; normalize(); save(); apply();
  }
  function dockPanel(n, side, ord) {
    const p = S.p[n];
    p.where = side || p.last || (n === 1 ? 'left' : 'right');
    p.hidden = false;
    p.ord = ord === undefined ? 1e6 : ord;
    normalize(); save(); apply();
  }
  function toggleFloat(n) { if (S.p[n].where === 'float') dockPanel(n); else floatPanel(n); }

  function startFloatResize(n, handle, e) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const p = S.p[n]; const r0 = { ...p.rect }; const sx = e.clientX; const sy = e.clientY;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => { p.rect = clampRect({ ...r0, w: r0.w + ev.clientX - sx, h: r0.h + ev.clientY - sy }); apply(); };
    const up = () => {
      try { handle.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      save();
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  }

  // ---- drag a panel by its title bar --------------------------------------------------------
  function onHeadDown(n, e) {
    if (e.button !== 0 || mq.matches || e.target.closest('button')) return;
    const head = e.currentTarget;
    const sx = e.clientX; const sy = e.clientY;
    let drag = null;
    try { head.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const move = (ev) => {
      if (!drag) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_PX) return; drag = beginDrag(n, ev, sx, sy); }
      drag.move(ev);
    };
    const end = (ev, cancelled) => {
      try { head.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', cancel);
      if (drag) drag.end(ev, cancelled);
    };
    const up = (ev) => end(ev, false);
    const cancel = (ev) => end(ev, true);
    head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', cancel);
  }

  function beginDrag(n, e0, sx, sy) {
    const p = S.p[n];
    const f = el(n);
    const floating = p.where === 'float';
    const r0 = f.getBoundingClientRect();
    const grab = { dx: sx - r0.left, dy: sy - r0.top };
    const origRect = p.rect ? { ...p.rect } : null;
    let cancelled = false;
    let zone = { op: 'float' };
    document.body.classList.add('dragging-panel');

    // ghost (docked panels only: a floating panel moves itself)
    let ghost = null;
    if (!floating) {
      ghost = mkDiv('', 'panelGhost');
      ghost.style.width = clamp(r0.width, 200, 320) + 'px'; ghost.style.height = clamp(r0.height, 120, 220) + 'px';
      ghost.innerHTML = `<div class="gh">${titles[n]}</div><div class="gb"></div>`;
      document.body.appendChild(ghost);
    }
    const mainR = main.getBoundingClientRect();
    const mkZone = (cls) => { const d = mkDiv('dz ' + cls); document.body.appendChild(d); return d; };
    const strips = {};
    for (const side of ['left', 'right']) {
      const free = visPanels(side).filter((m) => m !== n).length === 0 && !(p.where === side && visPanels(side).length === 1);
      if (!free) continue;
      const d = mkZone('edge'); d.textContent = side === 'left' ? 'Dock left' : 'Dock right';
      d.style.top = mainR.top + 'px'; d.style.height = mainR.height + 'px'; d.style.width = EDGE + 'px';
      d.style.left = (side === 'left' ? mainR.left : mainR.right - EDGE) + 'px';
      strips[side] = d;
    }
    const hl = mkZone('hl');

    const place = (r, label) => {
      hl.style.display = r ? 'flex' : 'none';
      if (r) { hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px'; hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px'; hl.textContent = label || ''; }
    };

    function zoneAt(x, y) {
      const inR = (r) => r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      if (!floating && f.style.display !== 'none' && inR(f.getBoundingClientRect())) return { op: 'stay' };
      for (const side of ['left', 'right']) {
        for (const m of visPanels(side).filter((q) => q !== n)) {
          if (el(m).style.display === 'none') continue;
          const r = el(m).getBoundingClientRect();
          if (!inR(r)) continue;
          const rx = (x - r.left) / r.width; const ry = (y - r.top) / r.height;
          if (rx > 0.2 && rx < 0.8 && ry > 0.25 && ry < 0.75) return { op: 'tab', side, target: m, rect: r, label: 'Add as tab' };
          const before = ry < 0.5;
          const half = { left: r.left, width: r.width, height: r.height / 2, top: before ? r.top : r.top + r.height / 2 };
          return { op: 'stack', side, target: m, before, rect: half, label: before ? 'Stack above' : 'Stack below' };
        }
      }
      if (y >= mainR.top && y <= mainR.bottom) {
        if (strips.left && x <= mainR.left + EDGE && x >= mainR.left) return { op: 'edge', side: 'left', rect: strips.left.getBoundingClientRect(), label: 'Dock left' };
        if (strips.right && x >= mainR.right - EDGE && x <= mainR.right) return { op: 'edge', side: 'right', rect: strips.right.getBoundingClientRect(), label: 'Dock right' };
      }
      return { op: 'float' };
    }

    function move(ev) {
      zone = zoneAt(ev.clientX, ev.clientY);
      if (floating) {
        p.rect = clampRect({ ...p.rect, x: ev.clientX - grab.dx, y: ev.clientY - grab.dy });
        f.style.left = p.rect.x + 'px'; f.style.top = p.rect.y + 'px';
      } else {
        ghost.style.left = ev.clientX - 24 + 'px'; ghost.style.top = ev.clientY - 12 + 'px';
      }
      for (const side of Object.keys(strips)) strips[side].classList.toggle('on', zone.op === 'edge' && zone.side === side);
      if (zone.op === 'stack' || zone.op === 'tab') place(zone.rect, zone.label);
      else if (zone.op === 'edge') place(null);
      else if (zone.op === 'float' && !floating) {
        const w = clamp(r0.width, 300, 480); const h = clamp(r0.height, 300, 560);
        place({ left: ev.clientX - 24, top: ev.clientY - 12, width: w, height: Math.min(h, window.innerHeight - ev.clientY + 12) }, 'Release to float');
      } else place(null);
    }

    function cleanup() {
      window.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('dragging-panel');
      ghost && ghost.remove(); hl.remove();
      for (const side of Object.keys(strips)) strips[side].remove();
    }
    function onKey(ev) {
      if (ev.key !== 'Escape') return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      cancelled = true;
      if (floating && origRect) { p.rect = origRect; apply(); }
      cleanup();
    }
    window.addEventListener('keydown', onKey, true);

    function end(ev) {
      if (cancelled) return;
      cleanup();
      const z = zoneAt(ev.clientX, ev.clientY);
      if (z.op === 'stay') return;
      if (z.op === 'float') {
        if (floating) { save(); return; }
        floatPanel(n, { x: ev.clientX - 24, y: ev.clientY - 12 });
        return;
      }
      p.last = p.where === 'float' ? p.last : p.where;
      p.where = z.side; p.hidden = false;
      if (z.op === 'edge') p.ord = 1e6;
      else if (z.op === 'tab') { p.ord = 1e6; S.dm[z.side] = 'tabs'; S.tab[z.side] = n; }
      else { const t = S.p[z.target]; p.ord = t.ord + (z.before ? -0.5 : 0.5); S.dm[z.side] = 'stack'; }
      f.style.zIndex = '';
      normalize(); save(); apply();
    }
    move(e0);
    return { move, end };
  }

  // ---- toggles, drawers, focus --------------------------------------------------------------
  function toggle(n) {
    if (mq.matches) {
      const open = el(n).classList.toggle('open');
      el(n === 1 ? 2 : 1).classList.remove('open');
      back.classList.toggle('show', open);
      return;
    }
    if (focus) { focus = false; S.p[n].hidden = false; } else S.p[n].hidden = !S.p[n].hidden;
    save(); apply();
  }
  function setFocus(on) {
    focus = on === undefined ? !focus : !!on;
    if (mq.matches) { el(1).classList.remove('open'); el(2).classList.remove('open'); back.classList.remove('show'); }
    apply();
  }
  back.addEventListener('click', () => { el(1).classList.remove('open'); el(2).classList.remove('open'); back.classList.remove('show'); });
  exitFocus.addEventListener('click', () => setFocus(false));
  mq.addEventListener('change', apply);
  window.addEventListener('resize', schedule);

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'h') return;
    if (e.target.matches && e.target.matches('input:not([type=checkbox]):not([type=range]), textarea, select')) return;
    if (document.querySelector('dialog[open], #mccOv.open')) return;
    setFocus();
  });

  // ---- layout menu --------------------------------------------------------------------------
  const menu = mkDiv('', 'layoutMenu');
  document.body.appendChild(menu);
  const sameSide = () => S.p[1].where !== 'float' && S.p[1].where === S.p[2].where;
  const currentPreset = () => {
    const a = S.p[1].where; const b = S.p[2].where;
    if (a === 'float' || b === 'float') return '';
    if (a === b) return a;
    return 'split';
  };
  function renderMenu() {
    const cur = currentPreset();
    const preset = (m, title, desc) => `<button class="lmOpt${cur === m ? ' on' : ''}" data-mode="${m}">${ICONS[m]}<span><b>${title}</b><small>${desc}</small></span></button>`;
    const dm = sameSide() ? S.dm[S.p[1].where] : S.dm.left;
    const sharing = [1, 2].some((n) => S.p[n].where !== 'float') && (sameSide());
    menu.innerHTML = `
      <div class="lmHead">Panel layout</div>
      ${preset('split', 'One on each side', `${titles[1]} and ${titles[2]} on opposite sides`)}
      ${preset('left', 'Both on the left', 'Share one column on the left')}
      ${preset('right', 'Both on the right', 'Share one column on the right')}
      <div class="lmRow${sharing ? '' : ' off'}">
        <span>When sharing a column</span>
        <span class="modeSw"><button data-dock="stack" class="${dm === 'stack' ? 'on' : ''}">Stacked</button><button data-dock="tabs" class="${dm === 'tabs' ? 'on' : ''}">Tabs</button></span>
      </div>
      <div class="lmRow"><button class="btn" data-act="swap">⇄ Swap sides / order</button><button class="btn" data-act="focus">${focus ? 'Show panels' : 'Hide both panels'} (H)</button></div>
      <div class="lmRow"><button class="btn" data-act="reset">Reset layout</button></div>
      <div class="lmNote">Drag a panel's title bar to move it: to a screen edge, onto another panel (top/bottom = stack, middle = tab) or anywhere else to float it. Drag the thin bars to resize; double-click a bar to reset it.</div>`;
  }
  function setPreset(m) {
    if (m === 'split') { S.p[1].where = 'left'; S.p[2].where = 'right'; }
    else { S.p[1].where = S.p[2].where = m; S.p[1].ord = 1; S.p[2].ord = 2; }
    for (const n of [1, 2]) { S.p[n].hidden = false; S.p[n].last = S.p[n].where; el(n).style.zIndex = ''; }
    normalize();
  }
  menu.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.mode) setPreset(t.dataset.mode);
    else if (t.dataset.dock) { S.dm.left = S.dm.right = t.dataset.dock; }
    else if (t.dataset.act === 'swap') {
      const o1 = S.p[1].ord; S.p[1].ord = S.p[2].ord; S.p[2].ord = o1;
      for (const n of [1, 2]) if (S.p[n].where !== 'float') S.p[n].where = S.p[n].where === 'left' ? 'right' : 'left';
      normalize();
    } else if (t.dataset.act === 'focus') { setFocus(); menu.classList.remove('open'); return; }
    else if (t.dataset.act === 'reset') { S = defaults(); for (const n of [1, 2]) el(n).style.zIndex = ''; }
    save(); apply();
  });
  function openMenu(btn) {
    if (menu.classList.toggle('open')) {
      const r = btn.getBoundingClientRect();
      menu.style.top = r.bottom + 6 + 'px';
      menu.style.left = Math.max(8, Math.min(window.innerWidth - 328, r.right - 320)) + 'px';
    }
  }
  const btnLayout = cfg.menuBtn || $('btnLayout');
  if (btnLayout) btnLayout.addEventListener('click', (e) => { e.stopPropagation(); openMenu(btnLayout); });
  const btnFocus = cfg.focusBtn || $('btnFocus');
  if (btnFocus) btnFocus.addEventListener('click', () => setFocus());
  document.addEventListener('click', (e) => { if (!e.composedPath().includes(menu) && e.target !== btnLayout) menu.classList.remove('open'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.classList.remove('open'); });

  normalize();
  apply();
  // Compare/View and Clash run side by side in one window (Clash in a frame): a layout change in one is applied to the other
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try { S = sanitize(JSON.parse(e.newValue)); normalize(); apply(); } catch (_) { /* ignore */ }
  });
  document.documentElement.classList.add('layout-ready');
  return { toggle, setFocus, apply, state: () => S };
}
