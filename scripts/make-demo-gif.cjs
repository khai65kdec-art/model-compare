// Re-makes docs/images/demo.gif and the README screenshots from the web app and the synthetic sample files.
// No Revit and no add-in needed. Needs Node 18+, Playwright with Chrome, and ffmpeg.
//   npm i playwright          (or set PLAYWRIGHT=<path to the playwright module>)
//   node scripts/make-demo-gif.cjs
// Set CHROME=<path> to use a Chrome that is already installed.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { writeGif, writeStill } = require('./demo-frames.cjs');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const ROOT = path.join(__dirname, '..');
const IMG = path.join(ROOT, 'docs', 'images');
const SAMPLE = (name) => path.join(ROOT, 'examples', 'Substation', `Substation_${name}.ifc`);
const PORT = 48593;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '');
  if (p === '' || p === '/app') p = '/index.html';
  p = p.replace(/^(\/app)?\/web-ifc\//, '/web-ifc-assets/');
  const file = path.join(ROOT, path.normalize(p));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

// where the elements are in the 3D view (px), checked by eye: look at the GIF again after a change to the layout or the camera
const DUCT = [
  { rect: [440, 250, 470, 290], label: 'Old position', at: [760, 235], to: [652, 389] },
  { label: 'New position', at: [520, 520], to: [640, 420] },
];
const CLASH = [
  { rect: [430, 190, 400, 430], label: 'Duct', at: [820, 640], to: [676, 466] },
  { label: 'Beam', at: [480, 190], to: [596, 356] },
  { rect: [2, 629, 322, 40], label: 'The clash you clicked', at: [560, 655] },
];
const steps = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-demo-'));

(async () => {
  await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });

  const box = async (locator) => { const b = await locator.boundingBox(); return [b.x, b.y, b.width, b.height]; };
  const step = async (title, sub, seconds, spots, crop) => {
    const image = path.join(tmp, `s${steps.length}.png`);
    await page.screenshot({ path: image });
    steps.push({ image, title, sub, seconds, spots, crop });
    return steps[steps.length - 1];
  };

  // no messages over the pictures (runs in the Clash frame too)
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = '#toast { display: none !important }';
    document.head.append(style);
  }));
  await page.goto(`http://localhost:${PORT}/app`);
  await page.waitForFunction(() => window.__mcState);
  await page.setInputFiles('#fileA', SAMPLE('MEP'));
  await page.setInputFiles('#fileB', SAMPLE('MEP_rev2'));
  await page.waitForTimeout(500);
  await step('1. Load the old and the new version, press Compare', 'Two IFC files, or two snapshots taken in Revit.', 4, [
    { rect: await box(page.locator('#slotA')), label: 'Old version', at: [350, 180] },
    { rect: await box(page.locator('#slotB')), label: 'New version', at: [550, 180] },
    { rect: await box(page.locator('#btnCompare')), label: 'Press Compare', at: [790, 180], to: [818, 48] },
  ], [235, 0, 680]);
  await page.click('#btnCompare');
  await page.waitForFunction(() => window.__mcState.items?.length, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await step('2. Only what changed is in the list', 'The model has 32 elements, 3 of them changed.', 3.5, [
    { rect: [2, 545, 322, 134], label: '3 changes', at: [470, 612] },
  ], [0, 360, 640]);

  const change = (text) => page.getByText(text).filter({ visible: true }).first();
  await change('Duct:Return Air').click();
  await page.waitForTimeout(2500);
  const compare = await step('3. Click a change to see what moved', 'The duct is 550 mm lower than before.', 5, [
    { rect: [2, 633, 322, 46], label: 'The change you clicked', at: [560, 665] },
    ...DUCT,
    { rect: [936, 322, 314, 36], label: 'How far it moved', at: [1080, 440] },
  ]);
  await page.click('#modeSw a[href*="clash"]');
  await page.waitForFunction(() => document.getElementById('clashFrame')?.style.visibility === 'visible');
  const clash = page.frames().find((f) => f !== page.mainFrame());
  await clash.waitForFunction(() => window.__mcClash);
  let loaded = 0;
  for (const disc of ['ARC', 'CST', 'MEP']) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), clash.click(`[data-add="${disc}"]`)]);
    await chooser.setFiles(SAMPLE(disc));
    loaded++;
    await clash.waitForFunction((n) => window.__mcClash.models.length === n, loaded, { timeout: 60000 });
  }
  await page.waitForTimeout(1500);
  await clash.click('#btnRun');
  await clash.waitForFunction(() => window.__mcClash.clashes?.length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await step('4. Clash: architecture, structure and MEP against each other', '10 clashes, put together in 8 groups.', 3.5, [
    { rect: [2, 556, 322, 136], label: 'List of clash groups', at: [620, 624] },
  ]);
  await clash.locator('#left').getByText(/^G007/).first().click();
  await page.waitForTimeout(2000);
  const clashStep = await step('5. Click a clash to see it in its own Section Box', 'Red and green are the two elements that clash.', 5, CLASH);
  await step('6. Jump to Revit opens the same place in Revit', 'This button needs the Revit add-in; everything else works without it.', 4, [
    { rect: await box(clash.locator('#btnJump')), label: 'Opens this clash in Revit', at: [1010, 160] },
  ], [740, 0, 540]);

  await clash.getByText('Compare', { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(1500);
  await page.getByText('Locations', { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(2000);
  const image = path.join(tmp, 'locations.png');
  await page.screenshot({ path: image });
  await writeStill(browser, { ...compare, title: 'Compare: old and new position of a change', sub: 'The list on the left, the exact offset on the right.' }, path.join(IMG, 'compare.png'));
  await writeStill(browser, { ...clashStep, title: 'Clash: one group at a time', sub: 'Red and green are the two elements that clash.' }, path.join(IMG, 'clash.png'));
  // the marked place is the one that the 3D view shows (the duct)
  await writeStill(browser, { image, crop: [0, 92, 1000], title: 'Locations: changes grouped by place', sub: 'Each place has its own Section Box and Jump to Revit button.', spots: [
    { rect: [6, 374, 316, 68], label: 'One place', at: [90, 540], to: [50, 450] },
    { rect: [98, 415, 98, 26], label: 'Opens it in Revit', at: [270, 600], to: [160, 447] },
    { rect: [440, 250, 460, 290], label: 'The same place in 3D', at: [700, 610] },
  ] }, path.join(IMG, 'locations.png'));
  await writeGif(browser, steps, path.join(IMG, 'demo.gif'));
  await browser.close();
  server.close();
  if (process.env.KEEP) fs.cpSync(tmp, process.env.KEEP, { recursive: true }); fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
