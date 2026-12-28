/* Model Compare - Web Worker: reads one IFC file with web-ifc (WASM) off the main thread. */
/* global WebIFC, SGParseIfc, importScripts */
'use strict';

importScripts('web-ifc-api-iife.js', 'ifc-core.js');

/** What is wrong with a file that is not a whole IFC file; '' when it looks whole. (A copy that stopped half-way would show the missing elements as deleted.) */
function notWhole(bytes) {
  const text = (a, b) => { let s = ''; for (let i = Math.max(0, a); i < Math.min(bytes.length, b); i++) s += String.fromCharCode(bytes[i]); return s; };
  if (!/ISO-10303-21/i.test(text(0, 4096))) return 'this is not an IFC file, or it is damaged.';
  const end = text(bytes.length - 4096, bytes.length).replace(/[\s\0]+$/, '');
  // END-ISO may be missing (some programs leave it out), the end of the data may not: a copy can also stop right after a ";"
  return /END-ISO-10303-21/i.test(end) || (/ENDSEC\s*;$/i.test(end) && /#\d+\s*=/.test(end)) ? '' : 'the file is incomplete: it stops in the middle. Copy it again, or wait until it is fully downloaded or exported.';
}

self.onmessage = async (e) => {
  const { side, file, origin } = e.data;
  const progress = (message) => self.postMessage({ type: 'progress', side, message });
  try {
    progress(`Starting IFC reader (${file.name})...`);
    const api = new WebIFC.IfcAPI();
    api.SetWasmPath(new URL('./', self.location.href).href, true);
    await api.Init(undefined, true);

    progress(`Loading ${file.name} (${(file.size / 1048576).toFixed(0)} MB)...`);
    const bytes = new Uint8Array(await file.arrayBuffer());

    const wrong = notWhole(bytes);
    if (wrong) throw Object.assign(new Error(wrong), { plain: true });

    const result = SGParseIfc(api, WebIFC, bytes, { origin }, progress);

    progress(`Sending ${result.elements.length.toLocaleString()} elements to the page...`);
    const transfer = [];
    for (const el of result.elements) {
      transfer.push(el.positions.buffer, el.normals.buffer, el.colors.buffer, el.indices.buffer);
    }
    self.postMessage({ type: 'done', side, result }, transfer);
  } catch (err) {
    const msg = (err && err.message) || String(err);
    self.postMessage({ type: 'error', side, error: err?.plain || /memory|allocation|Array buffer/i.test(msg) ? msg : `the file is damaged or is not a complete IFC file. Export it again. (${msg})` });
  }
};
