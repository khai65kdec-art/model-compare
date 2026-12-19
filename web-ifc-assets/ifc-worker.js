/* Model Compare - Web Worker: reads one IFC file with web-ifc (WASM) off the main thread. */
/* global WebIFC, SGParseIfc, importScripts */
'use strict';

importScripts('web-ifc-api-iife.js', 'ifc-core.js');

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

    const result = SGParseIfc(api, WebIFC, bytes, { origin }, progress);

    progress(`Sending ${result.elements.length.toLocaleString()} elements to the page...`);
    const transfer = [];
    for (const el of result.elements) {
      transfer.push(el.positions.buffer, el.normals.buffer, el.colors.buffer, el.indices.buffer);
    }
    self.postMessage({ type: 'done', side, result }, transfer);
  } catch (err) {
    self.postMessage({ type: 'error', side, error: (err && err.message) || String(err) });
  }
};
