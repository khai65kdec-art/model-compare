// Draws the frames of the README GIFs: the screenshot is dimmed except for the parts that matter, and each of those
// gets a red outline and an arrow with a short label. A caption bar goes below the picture.
// A step: { image, title, sub, seconds, crop, spots: [{ rect: [x, y, w, h], label, at: [x, y], to: [x, y] }] }   (px in 1280 x 720)
//   crop: [x, y, w] shows only that 16:9 part of the picture, enlarged; all coordinates stay those of the full picture
//   at = centre of the label, to = where the arrow points (default: nearest edge of rect)
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

const W = 1280, PICTURE = 720, H = 806;
const RED = '#ef3b3b';

function html(step, plain) {
  const [ox, oy, ow] = step.crop || [0, 0, W], z = W / ow;
  const pt = (p) => p && [(p[0] - ox) * z, (p[1] - oy) * z];
  const spots = plain ? [] : (step.spots || []).map((s) => ({ ...s, at: pt(s.at), to: pt(s.to), rect: s.rect && [...pt(s.rect), s.rect[2] * z, s.rect[3] * z] }));
  const pad = 4;
  const box = (r) => ({ x: r[0] - pad, y: r[1] - pad, w: r[2] + pad * 2, h: r[3] + pad * 2 });
  const holes = spots.filter((s) => s.rect).map((s) => { const b = box(s.rect); return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9" fill="black"/>`; }).join('');
  let marks = '', labels = '';
  for (const s of spots) {
    const lw = s.label.length * 13.6 + 40, lh = 46, [cx, cy] = s.at;
    if (s.rect && !s.noFrame) { const b = box(s.rect); marks += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="9" fill="none" stroke="${RED}" stroke-width="4"/>`; }
    let to = s.to;
    if (!to) { const b = box(s.rect); to = [Math.max(b.x, Math.min(cx, b.x + b.w)), Math.max(b.y, Math.min(cy, b.y + b.h))]; }
    // the arrow starts at the edge of the label that faces the target
    const dx = to[0] - cx, dy = to[1] - cy, k = Math.min(lw / 2 / Math.abs(dx || 1e-6), lh / 2 / Math.abs(dy || 1e-6));
    const sx = cx + dx * k, sy = cy + dy * k, len = Math.hypot(to[0] - sx, to[1] - sy), ux = (to[0] - sx) / len, uy = (to[1] - sy) / len;
    const tip = [to[0] - ux * 5, to[1] - uy * 5], neck = [tip[0] - ux * 22, tip[1] - uy * 22];
    const head = `${tip} ${neck[0] - uy * 14},${neck[1] + ux * 14} ${neck[0] + uy * 14},${neck[1] - ux * 14}`;
    for (const [c, w] of [['#fff', 5], [RED, 0]]) marks += `<line x1="${sx}" y1="${sy}" x2="${neck[0]}" y2="${neck[1]}" stroke="${c}" stroke-width="${8 + w}"/><polygon points="${head}" fill="${c}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`;
    labels += `<g><rect x="${cx - lw / 2}" y="${cy - lh / 2}" width="${lw}" height="${lh}" rx="10" fill="${RED}" stroke="#fff" stroke-width="2.5"/><text x="${cx}" y="${cy + 8}" text-anchor="middle" font-size="22" font-weight="700" fill="#fff">${s.label}</text></g>`;
  }
  const img = `data:image/png;base64,${fs.readFileSync(step.image).toString('base64')}`;
  return `<!doctype html><body style="margin:0;background:#0f172a;font-family:'DejaVu Sans',Arial,sans-serif">
<svg width="${W}" height="${PICTURE}" style="display:block;font-family:inherit"><image href="${img}" x="${-ox * z}" y="${-oy * z}" width="${W * z}" height="${PICTURE * z}"/>
<mask id="m"><rect width="${W}" height="${PICTURE}" fill="white"/>${holes}</mask>${spots.length ? `<rect width="${W}" height="${PICTURE}" fill="#0b1220" opacity=".64" mask="url(#m)"/>` : ''}${marks}${labels}</svg>
<div style="padding:11px 20px;color:#fff"><div style="font-size:27px;font-weight:700;white-space:nowrap">${step.title}</div><div style="font-size:19px;color:#bad6f7;margin-top:4px;white-space:nowrap">${step.sub || ''}</div></div>`;
}

/** Renders the steps and writes the GIF: each step is shown plain for a moment, then with its marks. */
async function writeGif(browser, steps, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-gif-'));
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const list = []; let total = 0;
  for (const [i, step] of steps.entries()) {
    for (const plain of step.spots?.length ? [true, false] : [false]) {
      const file = path.join(tmp, `${String(i).padStart(2, '0')}${plain ? 'a' : 'b'}.png`), sec = plain ? 0.8 : step.seconds;
      await page.setContent(html(step, plain));
      await page.screenshot({ path: file });
      list.push(`file '${file}'\nduration ${sec}`); total += sec;
    }
  }
  await page.close();
  fs.writeFileSync(path.join(tmp, 'list.txt'), `${list.join('\n')}\n${list[list.length - 1].split('\n')[0]}\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-vf',
    'split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-fps_mode', 'vfr', '-loop', '0', out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${path.basename(out)}: ${steps.length} steps, ${total.toFixed(1)} s, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
}

/** One step as a picture (PNG) with its marks. */
async function writeStill(browser, step, out) {
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.setContent(html(step, false));
  await page.screenshot({ path: out });
  await page.close();
}

module.exports = { writeGif, writeStill };
