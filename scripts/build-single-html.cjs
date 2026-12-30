#!/usr/bin/env node
// Model Compare - build ONE self-contained HTML file from index.html + clash.html + web-ifc-assets.
// The result opens by double-click (file://) in Chrome/Edge, offline. Sources are not changed.
//
//   node scripts/build-single-html.cjs [outFile]
//
// How it works: every asset (JS modules, workers, web-ifc wasm, jsPDF) is gzipped + base64'd into one
// JSON block. A small loader decompresses them, turns them into blob: URLs, rewrites import specifiers
// to those blob URLs, then shows the Compare/View page (default) or the Clash page (#clash).
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'web-ifc-assets');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, '..', 'release', 'ModelCompare.html'));

const read = (rel) => fs.readFileSync(path.join(ASSETS, rel));
const readText = (rel) => fs.readFileSync(path.join(ASSETS, rel), 'utf8');

// Exact text patches. Each must match exactly `count` times, so a source change breaks the build loudly.
function patch(name, src, pairs) {
  for (const [from, to, count] of pairs) {
    const n = src.split(from).length - 1;
    if (n !== count) throw new Error(`${name}: expected ${count}x ${JSON.stringify(from)}, found ${n}`);
    src = src.split(from).join(to);
  }
  return src;
}

const FILE_GUARD = "location.protocol === 'file:'";
const files = {}; // logical path -> { kind, type, data(Buffer) }
const addText = (p, kind, text) => { files[p] = { kind, type: 'text/javascript', data: Buffer.from(text, 'utf8') }; };

// ES modules (imports are resolved at runtime by the loader)
const MODULES = [
  'compare.js', 'shape-diff.js', 'reviewed.js', 'compare-scope.js', 'team-models.js', 'bridge.js', 'layout.js', 'shell.js', 'projects.js', 'project-page.js', 'vistree.js', 'discipline-colors.js', 'history.js', 'snapshot.js', 'lod.js', 'detail-level.js', 'level-batch.js', 'menus.js', 'lattice.js', 'snapcache.js', 'vendor/meshopt_simplifier.js', 'xlsx.js', 'pdf-font.js', 'grid-label.js', 'link-levels.js', 'structure-walls.js', 'building-angle.js', 'storey-levels.js', 'section.js', 'drag-axis.js', 'measure.js', 'filters.js', 'clash-engine.js', 'clash-models.js', 'park-store.js', 'model-park.js', 'draw-light.js', 'raw-pager.js', 'record-store.js', 'comments.js', 'text-find.js', 'ignore-params.js', 'chips.js', 'help.js',
  'three/three.module.js', 'three/three.core.js',
  'three/addons/controls/OrbitControls.js', 'three/addons/controls/TransformControls.js',
  'three/addons/lines/LineMaterial.js', 'three/addons/lines/LineSegments2.js', 'three/addons/lines/LineSegmentsGeometry.js',
];
for (const m of MODULES) addText(m, 'module', readText(m));

addText('app.js', 'module', patch('app.js', readText('app.js'), [
  ["new URL('./ifc-worker.js', import.meta.url)", "__MC.url('ifc-worker.js')", 1],
  [FILE_GUARD, 'false', 3],
]));
addText('locations.js', 'module', patch('locations.js', readText('locations.js'), [
  ["new URL('./vendor/', import.meta.url).href", "''", 1],
  ["base + 'jspdf.umd.min.js'", "__MC.url('vendor/jspdf.umd.min.js')", 1],
  ["base + 'jspdf.plugin.autotable.min.js'", "__MC.url('vendor/jspdf.plugin.autotable.min.js')", 1],
  ["base + 'NotoSans-Regular.ttf'", "__MC.url('vendor/NotoSans-Regular.ttf')", 1],
  ["base + 'NotoSans-Bold.ttf'", "__MC.url('vendor/NotoSans-Bold.ttf')", 1],
]));
addText('clash-app.js', 'module', patch('clash-app.js', readText('clash-app.js'), [
  ["new Worker(new URL('./clash-worker.js', import.meta.url), { type: 'module' })", "new Worker(__MC.url('clash-worker.js'))", 1],
  ["new URL('./ifc-worker.js', import.meta.url)", "__MC.url('ifc-worker.js')", 1],
  ["new URL('./vendor/', import.meta.url).href", "''", 1],
  ["base + 'jspdf.umd.min.js'", "__MC.url('vendor/jspdf.umd.min.js')", 1],
  ["base + 'jspdf.plugin.autotable.min.js'", "__MC.url('vendor/jspdf.plugin.autotable.min.js')", 1],
  ["base + 'NotoSans-Regular.ttf'", "__MC.url('vendor/NotoSans-Regular.ttf')", 1],
  ["base + 'NotoSans-Bold.ttf'", "__MC.url('vendor/NotoSans-Bold.ttf')", 1],
  [FILE_GUARD, 'false', 1],
]));
// Module workers do not start from blob: URLs on a file:// page, so the clash worker becomes a classic
// worker with clash-engine.js inlined (its `export` keywords removed).
addText('clash-worker.js', 'script', [readText('clash-engine.js'), readText('park-store.js')].join('\n;\n').replace(/^export /gm, '') + '\n;\n' + patch('clash-worker.js', readText('clash-worker.js'), [
  ["import { runTest, clearCaches } from './clash-engine.js';", '', 1],
  ["import { arrayTable, parkArrays, loadParked, dropParked } from './park-store.js';", '', 1],
]));

// Classic IFC worker: web-ifc + ifc-core are prepended by the loader; the wasm is served from memory.
addText('ifc-worker.js', 'worker', patch('ifc-worker.js', readText('ifc-worker.js'), [
  // file:// pages cannot importScripts() blob URLs from a worker, so the loader prepends web-ifc + ifc-core here.
  ["importScripts('web-ifc-api-iife.js', 'ifc-core.js');",
   "// single-file build: web-ifc.wasm is embedded (gzip+base64) and served to web-ifc through fetch()\n" +
   "const __mcWasm = (async () => {\n" +
   "  const bin = atob(__MC_WASM_GZ); const u8 = new Uint8Array(bin.length);\n" +
   "  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);\n" +
   "  return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();\n" +
   "})();\n" +
   "const __mcFetch = self.fetch.bind(self);\n" +
   "self.fetch = (u, o) => (String(u).endsWith('web-ifc.wasm')\n" +
   "  ? __mcWasm.then((buf) => new Response(buf, { headers: { 'Content-Type': 'application/wasm' } }))\n" +
   "  : __mcFetch(u, o));", 1],
  ["api.SetWasmPath(new URL('./', self.location.href).href, true);", "api.SetWasmPath('https://mc.local/', true);", 1],
]));
addText('web-ifc-api-iife.js', 'script', readText('web-ifc-api-iife.js'));
addText('ifc-core.js', 'script', readText('ifc-core.js'));
addText('vendor/jspdf.umd.min.js', 'script', readText('vendor/jspdf.umd.min.js'));
addText('vendor/jspdf.plugin.autotable.min.js', 'script', readText('vendor/jspdf.plugin.autotable.min.js'));
for (const f of ['vendor/NotoSans-Regular.ttf', 'vendor/NotoSans-Bold.ttf']) files[f] = { kind: 'bin', type: 'font/ttf', data: read(f) };
files['web-ifc.wasm'] = { kind: 'bin', type: 'application/wasm', data: read('web-ifc.wasm') };

// Pages: keep <title>, <style> and the body markup; drop their <script> tags (the loader starts the app).
function page(file, linkPatches) {
  let html = fs.readFileSync(file, 'utf8');
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [, 'Model Compare'])[1];
  const linked = [...html.matchAll(/<link rel="stylesheet" href="[^"]*?([^\/"]+\.css)"[^>]*>/g)].map((m) => readText(m[1])).join('\n');
  const css = linked + '\n' + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  let body = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, '');
  body = patch(path.basename(file), body, linkPatches);
  return { title, css, body };
}
const pages = {
  index: page(path.join(ROOT, 'index.html'), [['href="/web-ifc/clash.html"', 'href="#clash"', 1]]),
  clash: page(path.join(ASSETS, 'clash.html'), [['href="/app"', 'href="#app"', 2], ['<a class="on" href="#" style=', '<a class="on" href="#clash" style=', 1]]),
};

const payload = { files: {}, pages };
for (const [p, f] of Object.entries(files)) {
  payload.files[p] = { kind: f.kind, type: f.type, gz: zlib.gzipSync(f.data, { level: 9 }).toString('base64') };
}
const json = JSON.stringify(payload).replace(/</g, '\\u003c');

// License texts of the bundled libraries, readable in the built file
const LICENSES = [
  ['three.js', 'three/LICENSE'], ['web-ifc', 'web-ifc-LICENSE.md'], ['Libraries inside web-ifc', 'web-ifc-THIRD-PARTY.txt'],
  ['meshoptimizer', 'vendor/meshoptimizer-LICENSE.md'], ['jsPDF', 'vendor/jspdf-LICENSE.txt'],
  ['Libraries inside jsPDF', 'vendor/jspdf-THIRD-PARTY.txt'], ['jsPDF-AutoTable', 'vendor/jspdf-autotable-LICENSE.txt'],
  ['Noto Sans (font of the PDF reports)', 'vendor/NotoSans-OFL.txt'],
];
const licenses = [['Model Compare', fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8')], ...LICENSES.map(([n, f]) => [n, readText(f)])]
  .map(([n, t]) => `##### ${n} #####\n\n${t.trim()}\n`).join('\n\n').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const loader = String.raw`
(async () => {
  const say = (t) => {
    let e = document.getElementById('mcBoot');
    if (!e) { e = document.createElement('div'); e.id = 'mcBoot'; e.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;padding:14px 20px;background:#fef2f2;color:#991b1b;font:14px Segoe UI,system-ui,sans-serif'; document.body.appendChild(e); }
    e.textContent = t;
  };
  try {
    if (!('DecompressionStream' in window)) throw new Error('This browser is too old. Use a current Chrome or Edge.');
    const data = JSON.parse(document.getElementById('mcData').textContent);
    const want = 'index'; // Clash opens inside this page (#clash is handled by shell.js)
    // Paint the page chrome (header, panels, colours) immediately, before the 6 MB of scripts are unpacked,
    // so switching Compare / View / Clash never shows a blank or half-built page.
    const pg = data.pages[want];
    document.title = pg.title;
    const st = document.createElement('style'); st.textContent = pg.css; document.head.appendChild(st);
    document.body.innerHTML = pg.body;
    try {
      if (want === 'index' && localStorage.getItem('sgv.mode') === 'view') {
        document.body.classList.add('view-mode');
        document.querySelectorAll('#modeSw button[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === 'view'));
      }
    } catch (_) { /* ignore */ }
    const unzip = async (b64) => {
      const bin = atob(b64); const u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    };
    const raw = {};
    await Promise.all(Object.entries(data.files).map(async ([p, f]) => { raw[p] = await unzip(f.gz); }));
    const urls = {};
    const blobUrl = (p, content, type) => (urls[p] = URL.createObjectURL(new Blob([content], { type })));
    const text = (p) => new TextDecoder().decode(raw[p]);
    window.__MC = { url: (p) => { if (!urls[p]) throw new Error('Not in bundle: ' + p); return urls[p]; } };

    for (const [p, f] of Object.entries(data.files)) {
      if (f.kind === 'bin' || f.kind === 'script') blobUrl(p, raw[p], f.type);
    }
    const resolve = (from, spec) => {
      if (spec === 'three') return 'three/three.module.js';
      if (spec.startsWith('three/addons/')) return spec;
      if (!spec.startsWith('.')) return null;
      const parts = from.split('/'); parts.pop();
      for (const s of spec.split('/')) { if (s === '..') parts.pop(); else if (s !== '.') parts.push(s); }
      return parts.join('/');
    };
    // Modules import each other through bare "mc/<path>" names mapped by an import map (handles any import order).
    const rewrite = (p, src, to) => src.replace(/(\bfrom\s*|\bimport\s*)(['"])([^'"\n]+)\2/g, (m, kw, q, spec) => {
      const r = resolve(p, spec);
      return r && data.files[r] ? kw + q + to(r) + q : m;
    });
    const imports = {};
    for (const [p, f] of Object.entries(data.files)) {
      if (f.kind === 'module') imports['mc/' + p] = blobUrl(p, rewrite(p, text(p), (r) => 'mc/' + r), 'text/javascript');
    }
    const im = document.createElement('script'); im.type = 'importmap';
    im.textContent = JSON.stringify({ imports }); document.head.appendChild(im);
    // Workers cannot load other blob URLs on a file:// page, so the IFC worker gets web-ifc prepended here.
    for (const [p, f] of Object.entries(data.files)) {
      if (f.kind === 'worker') {
        const pre = [text('web-ifc-api-iife.js'), text('ifc-core.js'), 'var __MC_WASM_GZ = ' + JSON.stringify(data.files['web-ifc.wasm'].gz) + ';'];
        blobUrl(p, pre.join('\n;\n') + '\n;\n' + text(p), f.type);
      }
    }

    // Clash is a frame inside this window (shell.js), made from this srcdoc: it reuses the unpacked scripts,
    // so switching Compare / View / Clash never reloads and nothing that is loaded is lost.
    const themeHead = document.head.querySelector('script:not([id])');
    window.__MC.imports = imports;
    window.__MC.clashDoc = () => {
      const c = data.pages.clash;
      return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><title>' + c.title + '</title>' +
        (themeHead ? '<script>' + themeHead.textContent + '<\/script>' : '') +
        '<style>html,body{margin:0;height:100%;overflow:hidden}html{background:#eef2f6}html[data-theme="dark"]{background:#0d131c}</style>' +
        '<style>' + c.css + '</style>' +
        '<script type="importmap">' + JSON.stringify({ imports }) + '<\/script>' +
        '<script>window.__MC = parent.__MC;<\/script>' +
        '</head><body>' + c.body + '<script type="module">import "mc/clash-app.js";<\/script></body></html>';
    };
    await import('mc/app.js');
  } catch (err) {
    console.error(err);
    say('Model Compare could not start: ' + ((err && err.message) || err));
  }
})();
`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Model Compare</title>
<script>(function(){try{var p=localStorage.getItem("sgv.theme")||"system";var d=p==="dark"||(p==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";}catch(e){}setTimeout(function(){document.documentElement.classList.add("layout-ready")},8000);})();</script>
<style>html,body{margin:0;height:100%;overflow:hidden}html{background:#eef2f6}html[data-theme="dark"]{background:#0d131c}</style>
<!-- Model Compare single-file build ${new Date().toISOString().slice(0, 10)}. Generated by scripts/build-single-html.cjs; edit the sources in v2/, not this file. -->
</head>
<body>

<script id="mcLicenses" type="text/plain">
${licenses}
</script>
<script id="mcData" type="application/json">${json}</script>
<script>${loader}</script>
</body>
</html>
`;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html);
console.log(`Wrote ${OUT} (${(html.length / 1048576).toFixed(1)} MB)`);
