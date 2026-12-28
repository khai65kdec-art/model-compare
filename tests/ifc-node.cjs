// The IFC reader of the page (web-ifc + ifc-core.js) in Node, for tests. web-ifc is built for browsers only: it gets no
// `process` here, and its fetch() of the wasm file reads the disk.
const fs = require('fs'), path = require('path'), vm = require('vm');
const A = path.join(__dirname, '../web-ifc-assets') + '/';
globalThis.WorkerGlobalScope ||= class {};
const WebIFC = vm.runInThisContext(`(function (process, require, module, exports) {${fs.readFileSync(A + 'web-ifc-api-iife.js', 'utf8')};return WebIFC;})`, { filename: A + 'web-ifc-api-iife.js' })();
const { SGParseIfc } = require(A + 'ifc-core.js');
let api = null;
async function ifcApi() {
  if (api) return api;
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => new Response(fs.readFileSync(A + 'web-ifc.wasm'), { headers: { 'Content-Type': 'application/wasm' } });
  try { api = new WebIFC.IfcAPI(); api.SetWasmPath(A, true); await api.Init(undefined, true); } finally { globalThis.fetch = real; }
  return api;
}
/** IFC text -> { grids, elements, ... } as the page gets it. */
async function parse(text) { return SGParseIfc(await ifcApi(), WebIFC, new TextEncoder().encode(text), {}, () => {}); }
module.exports = { ifcApi, parse };
