// Re-makes docs/images/demo.gif and the README screenshots from the web app and the synthetic sample files.
// No Revit and no add-in needed. Needs Node 18+, Playwright with Chrome, and ffmpeg.
//   npm i playwright          (or set PLAYWRIGHT=<path to the playwright module>)
//   node scripts/make-demo-gif.cjs
// Set CHROME=<path> to use a Chrome that is already installed.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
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

const frames = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-demo-'));

(async () => {
  await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });

  const caption = (text) => page.evaluate((t) => {
    let d = document.getElementById('demoCaption');
    if (!d) {
      d = document.createElement('div');
      d.id = 'demoCaption';
      d.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;'
        + 'background:#14213d;color:#fff;font:600 21px system-ui,sans-serif;padding:11px 22px;border-radius:10px;white-space:nowrap;box-shadow:0 6px 24px #0005';
      document.body.appendChild(d);
    }
    d.textContent = t;
    d.style.display = t ? '' : 'none';
  }, text);
  const shot = async (seconds) => {
    const file = path.join(tmp, `f${String(frames.length).padStart(3, '0')}.png`);
    await page.screenshot({ path: file });
    frames.push({ file, seconds });
  };
  const still = async (name) => { await caption(''); await page.screenshot({ path: path.join(IMG, name) }); };
  // turn the 3D view a little, one frame per step
  const orbit = async (steps) => {
    const x = 640, y = 400;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(x + i * 14, y);
      await page.waitForTimeout(120);
      await shot(0.18);
    }
    await page.mouse.up();
  };

  await page.goto(`http://localhost:${PORT}/app`);
  await page.waitForFunction(() => window.__mcState);
  await caption('1. Load the old and the new version (IFC or Revit snapshot)');
  await shot(2);
  await page.setInputFiles('#fileA', SAMPLE('MEP'));
  await page.setInputFiles('#fileB', SAMPLE('MEP_rev2'));
  await page.waitForTimeout(500);
  await caption('2. Press Compare');
  await shot(2);
  await page.click('#btnCompare');
  await page.waitForFunction(() => window.__mcState.items?.length, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  await caption('Only what changed is listed: 3 of 32 elements');
  await shot(3);

  const change = (text) => page.getByText(text).filter({ visible: true }).first();
  await change('Duct:Return Air').click();
  await page.waitForTimeout(2500);
  await caption('3. Click a change: old position in red, new position in blue');
  await shot(2);
  await orbit(10);
  await change('Power Transformer').click();
  await page.waitForTimeout(2500);
  await shot(2);
  await still('compare.png');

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
  await page.waitForTimeout(800);
  await caption('4. Clash check: architecture x structure x MEP');
  await shot(3);
  await page.waitForTimeout(4000); // let the result toast go
  await clash.locator('#left').getByText(/^G007/).first().click();
  await page.waitForTimeout(2000);
  await caption('5. Each clash opens in its own Section Box');
  await shot(2.5);
  await still('clash.png');
  await caption('With the Revit add-in, "Jump to Revit" takes you to the same element');
  await shot(3);

  await clash.getByText('Compare', { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(1500);
  await page.getByText('Locations', { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(2000);
  await still('locations.png');

  await browser.close();
  server.close();

  const list = path.join(tmp, 'list.txt');
  const last = frames[frames.length - 1];
  fs.writeFileSync(list, frames.map((f) => `file '${f.file}'\nduration ${f.seconds}`).join('\n') + `\nfile '${last.file}'\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf',
    'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    '-fps_mode', 'vfr', '-loop', '0', path.join(IMG, 'demo.gif')]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`demo.gif: ${frames.length} frames, ${frames.reduce((s, f) => s + f.seconds, 0).toFixed(1)} s, `
    + `${(fs.statSync(path.join(IMG, 'demo.gif')).size / 1e6).toFixed(1)} MB`);
})().catch((e) => { console.error(e); process.exit(1); });
