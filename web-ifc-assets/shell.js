// Model Compare - one window for Compare / View / Clash.
// Compare and View live in this page; Clash lives in a full-window frame on top of it that is created the first
// time it is opened and then only hidden / shown. So switching never reloads anything: models loaded in View or
// Compare and the models, tests and results in Clash all stay loaded until the window is closed.
//
// Dev/server build: the frame loads ./clash.html?embedded=1 (same origin).
// Single-file build: the loader provides window.__MC.clashDoc() (a srcdoc that reuses the already unpacked scripts).

let frame = null;
let ready = false;
let visible = false;
let cfg = {};

function frameHtmlSrc() {
  if (window.__MC && typeof window.__MC.clashDoc === 'function') return { srcdoc: window.__MC.clashDoc() };
  const u = new URL('./clash.html', import.meta.url);
  u.searchParams.set('embedded', '1');
  return { src: u.href };
}

function setHash(h) {
  try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch (_) { /* ignore */ }
}

function ensureFrame() {
  if (frame) return frame;
  frame = document.createElement('iframe');
  frame.id = 'clashFrame';
  frame.title = 'Clash';
  // hidden until the clash page has painted its header, so the switch never shows a blank page
  frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:80;visibility:hidden;background:transparent;';
  frame.setAttribute('allow', 'clipboard-write');
  const s = frameHtmlSrc();
  if (s.srcdoc) frame.srcdoc = s.srcdoc; else frame.src = s.src;
  document.body.appendChild(frame);
  return frame;
}

/** Called by the clash page (inside the frame) once its layout is ready. */
function frameReady() {
  ready = true;
  if (visible) reveal();
}

function reveal() {
  frame.style.visibility = 'visible';
  document.body.classList.add('clash-open');
  try { frame.contentWindow.focus(); } catch (_) { /* ignore */ }
  try { frame.contentWindow.dispatchEvent(new Event('mc-shown')); } catch (_) { /* ignore */ }
}

export function openClash() {
  visible = true;
  setHash('clash');
  ensureFrame();
  if (ready) reveal();
  cfg.onClash?.();
}

/** Back to Compare or View (called by the clash page's mode buttons). */
export function showMain(mode) {
  visible = false;
  setHash('');
  if (frame) frame.style.visibility = 'hidden';
  document.body.classList.remove('clash-open');
  if (mode) cfg.setMode?.(mode);
  window.focus();
  window.dispatchEvent(new Event('mc-shown'));
}

export function isClashOpen() { return visible; }

/**
 * @param {{ setMode:(m:string)=>void, loadedFiles:()=>Array<{name:string,file:File,label:string}>, onClash?:()=>void }} c
 */
export function initShell(c) {
  cfg = c || {};
  window.__mcShell = {
    show: showMain,
    ready: frameReady,
    // IFC files already open in Compare / View, offered in Clash as "Use an open model"
    loadedFiles: () => { try { return cfg.loadedFiles?.() || []; } catch (_) { return []; } },
    unload: (part) => cfg.unload?.(part), // a model unloaded in Clash is unloaded in Compare / View too
    clash: null // set by the Clash page: { unload(keys) }
  };
  const link = document.querySelector('#modeSw a[href*="clash"]');
  if (link) link.addEventListener('click', (e) => { e.preventDefault(); openClash(); });
  if (/^#clash\b/.test(location.hash)) openClash();
}
