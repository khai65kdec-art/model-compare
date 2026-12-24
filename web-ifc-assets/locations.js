// Model Compare - change locations: changed elements grouped by storey and distance, with
// one-click Section Box / Jump, and a PDF report (cover + one page per location with 3D pictures).
import * as THREE from 'three';
import { fileStamp } from './xlsx.js';

export function createLocations(ctx) {
  const { state, clip, $, esc, fmtNum, toast, STATUS } = ctx;
  const loc = { list: [], current: -1, gapMm: 3000 };

  // ------------------------------------------------------------------ grid location ("E-2"), like a clash report

  function gridLabel(x, y) {
    const grids = state.sides.B.parsed?.grids?.length ? state.sides.B.parsed.grids : state.sides.A.parsed?.grids;
    if (!grids || !grids.length) return '';
    const info = grids.map((g) => {
      const dx = g.x1 - g.x0, dy = g.y1 - g.y0, L = Math.hypot(dx, dy) || 1;
      return { tag: g.tag, ux: dx / L, uy: dy / L, d: Math.abs((x - g.x0) * dy - (y - g.y0) * dx) / L };
    }).sort((a, b) => a.d - b.d);
    const a = info[0];
    const b = info.find((g) => Math.abs(a.ux * g.uy - a.uy * g.ux) > 0.34);
    if (!b) return a.tag;
    const t = [a.tag, b.tag].sort((p, q) => (isNaN(Number(p)) ? 0 : 1) - (isNaN(Number(q)) ? 0 : 1));
    return `${t[0]}-${t[1]}`;
  }
  function gridOfBox(bb) { return gridLabel((bb[0] + bb[3]) / 2, (bb[1] + bb[4]) / 2); }
  function where(l) { const g = gridOfBox(l.bb); return g ? `${g} : ${l.storey}` : l.storey; }

  // ------------------------------------------------------------------ grouping

  function build() {
    const idx = [];
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      if (it.status === 'unchanged' || state.fx.hide[i] || state.modelOff?.[i]) continue;
      idx.push(i);
    }
    // union-find over boxes closer than the gap, inside the same storey
    const parent = new Int32Array(idx.length).map((_, k) => k);
    const find = (k) => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
    const g = loc.gapMm;
    const byStorey = new Map();
    idx.forEach((i, k) => {
      const s = state.items[i].storey;
      if (!byStorey.has(s)) byStorey.set(s, []);
      byStorey.get(s).push(k);
    });
    for (const ks of byStorey.values()) {
      ks.sort((a, b) => state.items[idx[a]].bboxMm[0] - state.items[idx[b]].bboxMm[0]);
      for (let x = 0; x < ks.length; x++) {
        const A = state.items[idx[ks[x]]].bboxMm;
        for (let y = x + 1; y < ks.length; y++) {
          const B = state.items[idx[ks[y]]].bboxMm;
          if (B[0] > A[3] + g) break;
          if (B[1] > A[4] + g || A[1] > B[4] + g || B[2] > A[5] + g || A[2] > B[5] + g) continue;
          parent[find(ks[x])] = find(ks[y]);
        }
      }
    }
    const groups = new Map();
    idx.forEach((i, k) => {
      const r = find(k);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(i);
    });
    const levels = state.storeyLevels || new Map();
    const list = [...groups.values()].map((items) => {
      const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      const counts = { added: 0, deleted: 0, mod_geom: 0, replaced: 0, mod_param: 0 };
      for (const i of items) {
        const b = state.items[i].bboxMm;
        for (let a = 0; a < 3; a++) { bb[a] = Math.min(bb[a], b[a]); bb[a + 3] = Math.max(bb[a + 3], b[a + 3]); }
        counts[state.items[i].status]++;
      }
      const storey = state.items[items[0]].storey;
      return { items, bb, counts, storey, level: levels.get(storey)?.base ?? 1e9 };
    });
    list.sort((a, b) => a.level - b.level || a.storey.localeCompare(b.storey) || a.bb[0] - b.bb[0] || a.bb[1] - b.bb[1]);
    list.forEach((l, n) => { l.id = `L${String(n + 1).padStart(2, '0')}`; });
    loc.list = list;
    loc.current = -1;
    render();
  }

  // ------------------------------------------------------------------ panel

  const chip = (st, n) => n ? `<span class="locChip" style="background:${STATUS[st].css}" title="${STATUS[st].label}">${n}</span>` : '';
  function sizeText(bb) {
    return `${fmtNum((bb[3] - bb[0]) / 1000, 1)} × ${fmtNum((bb[4] - bb[1]) / 1000, 1)} × ${fmtNum((bb[5] - bb[2]) / 1000, 1)} m`;
  }
  function describe(l) {
    if (l.items.length === 1) return state.items[l.items[0]].name;
    const types = new Map();
    for (const i of l.items) { const t = state.items[i].ifcType.replace(/^IFC/, ''); types.set(t, (types.get(t) || 0) + 1); }
    return [...types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, n]) => `${n} ${t.toLowerCase()}`).join(', ');
  }

  function render() {
    const host = $('locList');
    $('locCount').textContent = loc.list.length ? `${loc.list.length} locations` : '';
    if (!state.items.length) { host.innerHTML = '<div class="empty">Run a compare first.</div>'; return; }
    if (!loc.list.length) { host.innerHTML = '<div class="empty">No changes to show.</div>'; return; }
    host.innerHTML = loc.list.map((l, n) => `
      <div class="locRow${n === loc.current ? ' on' : ''}" data-loc="${n}">
        <div class="locHead"><b>${l.id}</b><span class="locStorey">${esc(where(l))}</span>
          <span class="locChips">${chip('added', l.counts.added)}${chip('deleted', l.counts.deleted)}${chip('mod_geom', l.counts.mod_geom)}${chip('replaced', l.counts.replaced)}${chip('mod_param', l.counts.mod_param)}</span></div>
        <div class="locSub">${esc(describe(l))} · ID ${esc(l.items.slice(0, 3).map((i) => state.items[i].tag).filter(Boolean).join(', '))}${l.items.length > 3 ? '…' : ''}</div>
        <div class="locBtns"><button class="btn small" data-la="show">Section Box</button><button class="btn small revit" data-la="jump">Jump to Revit</button></div>
      </div>`).join('');
    $('locPos').textContent = loc.current >= 0 ? `${loc.current + 1} / ${loc.list.length}` : `– / ${loc.list.length}`;
  }

  function show(n, opt = {}) {
    const l = loc.list[n];
    if (!l) return;
    loc.current = n;
    clip.box = ctx.bboxMmToScene(l.bb, new THREE.Box3()).expandByScalar(ctx.padMetres());
    clip.boxRot = 0;
    clip.boxOn = true;
    $('boxOn').checked = true;
    ctx.setSlidersFromBox();
    ctx.updateClipping();
    if (opt.noSelect) ctx.selectItems([], -1, {}); else ctx.selectItems(l.items, l.items[0], {});
    ctx.fitBox(clip.box.clone(), opt.dir || 'iso');
    render();
    const row = $('locList').querySelector(`[data-loc="${n}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }

  function bind() {
    $('locList').addEventListener('click', (e) => {
      const row = e.target.closest('[data-loc]');
      if (!row) return;
      const n = Number(row.dataset.loc);
      show(n);
      if (e.target.dataset.la === 'jump') ctx.jumpToRevit();
    });
    $('locPrev').addEventListener('click', () => show(Math.max(0, loc.current - 1)));
    $('locNext').addEventListener('click', () => show(Math.min(loc.list.length - 1, loc.current + 1)));
    $('locGap').addEventListener('change', () => { loc.gapMm = Number($('locGap').value); build(); });
    $('locPdf').addEventListener('click', exportPdf);
  }

  // ------------------------------------------------------------------ PDF report

  let pdfLib = null;
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('Cannot load ' + src));
      document.head.appendChild(s);
    });
  }
  async function loadPdf() {
    if (pdfLib) return pdfLib;
    const base = new URL('./vendor/', import.meta.url).href;
    await loadScript(base + 'jspdf.umd.min.js');
    await loadScript(base + 'jspdf.plugin.autotable.min.js');
    const { jsPDF } = window.jspdf;
    const auto = window.autoTable?.default || window.autoTable || ((doc, o) => doc.autoTable(o));
    pdfLib = { jsPDF, autoTable: auto };
    return pdfLib;
  }

  const hexRgb = (css) => {
    const m = { added: [16, 185, 129], deleted: [239, 68, 68], mod_geom: [245, 158, 11], replaced: [219, 39, 119], mod_param: [139, 92, 246], unchanged: [148, 163, 184] };
    return m[css];
  };

  function changeText(it) {
    if (it.status === 'added') return 'New element';
    if (it.status === 'deleted') return 'Removed';
    const parts = [];
    if (it.status === 'replaced') parts.push(`Deleted and drawn again${it.oldTag ? ` (was ID ${it.oldTag})` : ''}`);
    if (it.status === 'mod_geom' || it.status === 'replaced') {
      const d = it.deltaMm;
      const moved = d && d.dist > 0.5;
      if (moved) {
        const ax = [['X', d.x], ['Y', d.y], ['Z', d.z]].filter(([, v]) => Math.abs(v) >= 0.5).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${fmtNum(v)}`);
        parts.push(`Moved ${fmtNum(d.dist)} mm (${ax.join(', ')})`);
      }
      const r = it.geomReasons || [];
      if (r.includes('bbox') && !moved) parts.push(`Size changed (${fmtNum(d?.bboxDiff || 0)} mm)`);
      if (r.includes('area') || r.includes('volume') || r.includes('shape')) parts.push('Shape changed');
    }
    if (it.changedKeys?.length) parts.push(`Parameters: ${it.changedKeys.slice(0, 6).join(', ')}${it.changedKeys.length > 6 ? ` +${it.changedKeys.length - 6}` : ''}`);
    return parts.join('\n') || 'Changed';
  }

  /** "Family:Type:12345" -> "Family:Type" (Revit IFC names end with the element id). */
  function shortName(it, type) {
    let n = String(it.name || '');
    if (it.tag && n.endsWith(':' + it.tag)) n = n.slice(0, -(String(it.tag).length + 1));
    return n && n !== type ? n : '';
  }
  const prettyClass = (c) => {
    const t = String(c || '').replace(/^ifc/i, '').replace(/(standardcase|elementedcase)$/i, '').toLowerCase();
    return t ? t[0].toUpperCase() + t.slice(1) : '';
  };

  /** Render the current view to a JPEG of a fixed size. */
  function snapshot(w, h) {
    const r = ctx.renderer;
    const old = r.getSize(new THREE.Vector2());
    const oldAspect = ctx.camera.aspect;
    r.setSize(w, h, false);
    ctx.camera.aspect = w / h;
    ctx.camera.updateProjectionMatrix();
    ctx.beforeSnapshot?.(w, h);
    r.render(ctx.scene, ctx.camera);
    const url = r.domElement.toDataURL('image/jpeg', 0.85);
    r.setSize(old.x, old.y, false);
    ctx.camera.aspect = oldAspect;
    ctx.camera.updateProjectionMatrix();
    ctx.beforeSnapshot?.(old.x, old.y);
    return url;
  }

  async function exportPdf() {
    if (!loc.list.length) { toast('No change locations to export. Run a compare first.', 'warn'); return; }
    let lib;
    try { lib = await loadPdf(); } catch (e) { toast('Could not load the PDF library: ' + e.message, 'error'); return; }
    const { jsPDF, autoTable } = lib;
    const saved = {
      box: clip.box.clone(), boxOn: clip.boxOn, rot: clip.boxRot || 0,
      cam: ctx.camera.position.clone(), target: ctx.controls.target.clone(),
      sel: [...state.selected], primary: state.primary
    };
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const W = 297, H = 210, M = 12;
    const A = state.sides.A, B = state.sides.B;
    const date = new Date().toLocaleString('en-GB');

    const footer = () => {
      const n = doc.getNumberOfPages();
      for (let p = 1; p <= n; p++) {
        doc.setPage(p);
        doc.setFontSize(8);
        doc.setTextColor(120);
        doc.text(`Model Compare · IFC · ${B.file?.name || ''}`, M, H - 6);
        doc.text(`Page ${p} / ${n}`, W - M, H - 6, { align: 'right' });
      }
    };
    const statusRow = (st) => hexRgb(st);

    // header, as in a clash report
    doc.setFontSize(18);
    doc.setTextColor(20, 32, 51);
    doc.text('Change Report', M, 18);
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(`${A.file?.name || 'A'} (old)  vs  ${B.file?.name || 'B'} (new)   ·   ${date}`, M, 25);
    const c = { added: 0, deleted: 0, mod_geom: 0, replaced: 0, mod_param: 0 };
    for (const l of loc.list) for (const k in c) c[k] += l.counts[k];
    const total = c.added + c.deleted + c.mod_geom + c.replaced + c.mod_param;
    autoTable(doc, {
      startY: 29, margin: { left: M }, tableWidth: 170, theme: 'grid',
      head: [['Tolerance', 'Locations', 'Changes', 'Added', 'Deleted', 'Geometry', 'Replaced', 'Parameters']],
      body: [[`${$('tolerance').value} mm`, fmtNum(loc.list.length), fmtNum(total), fmtNum(c.added), fmtNum(c.deleted), fmtNum(c.mod_geom), fmtNum(c.replaced), fmtNum(c.mod_param)]],
      styles: { fontSize: 9, halign: 'center' }, headStyles: { fillColor: [51, 65, 85] }
    });

    // one table: a picture per location, one line per changed element
    ctx.busy(true, 'Creating the PDF report...');
    const shotW = 640, shotH = 480;
    const imgs = [];
    try {
      for (let n = 0; n < loc.list.length; n++) {
        $('busyA').textContent = `Picture ${n + 1} of ${loc.list.length}`;
        await new Promise((r) => setTimeout(r, 0));
        show(n, { dir: 'iso', noSelect: true });
        ctx.applyVisuals();
        imgs.push(snapshot(shotW, shotH));
      }
      const IMG_W = 46, IMG_H = IMG_W * shotH / shotW;
      const NCOL = 8;
      const COLS = ['Location', 'Grid Location', 'Status', 'Item ID', 'Category', 'Family / Type', 'Change', 'Comments'];
      const LOC_H = IMG_H + 3;
      let y = doc.lastAutoTable.finalY + 6;
      // One table per location: its head (picture + location, then column titles) is repeated
      // when the table continues on the next page, so no element line is ever shown without them.
      loc.list.forEach((l, n) => {
        const k = l.counts;
        const sum = [k.added && `${k.added} added`, k.deleted && `${k.deleted} deleted`, k.mod_geom && `${k.mod_geom} geometry`, k.replaced && `${k.replaced} replaced`, k.mod_param && `${k.mod_param} parameters`].filter(Boolean).join(' · ');
        if (y + LOC_H + 6 + 12 > H - 12) { doc.addPage(); y = M; }
        const body = l.items.map((i) => {
          const it = state.items[i];
          const type = ctx.typeOf(i);
          const nm = shortName(it, type);
          return [
            l.id,
            where(l),
            { content: STATUS[it.status].label, status: it.status },
            it.tag ? `Element ID:\n${it.tag}` : `GlobalId:\n${it.guid}`,
            prettyClass(it.ifcType),
            nm ? `${type}\n${nm}` : type,
            changeText(it),
            ctx.commentText ? ctx.commentText(it) : ''
          ];
        });
        autoTable(doc, {
          startY: y, margin: { left: M, right: M, bottom: 12, top: M }, theme: 'grid',
          head: [
            [{
              content: `${l.id}    ${where(l)}\n${l.items.length} changed element${l.items.length === 1 ? '' : 's'}: ${sum}`,
              colSpan: NCOL, img: imgs[n],
              styles: { minCellHeight: LOC_H, fillColor: [241, 245, 249], fontSize: 9, textColor: [20, 32, 51], valign: 'middle', halign: 'left', cellPadding: { left: IMG_W + 5, top: 2, bottom: 2, right: 2 } }
            }],
            COLS
          ],
          body,
          showHead: 'everyPage',
          rowPageBreak: 'avoid',
          styles: { fontSize: 7.5, cellPadding: 1.3, overflow: 'linebreak', valign: 'middle', lineColor: [203, 213, 225] },
          headStyles: { fillColor: [37, 99, 235], valign: 'middle' },
          columnStyles: { 0: { cellWidth: 16, fontStyle: 'bold' }, 1: { cellWidth: 34 }, 2: { cellWidth: 22 }, 3: { cellWidth: 24 }, 4: { cellWidth: 24 }, 5: { cellWidth: 70 }, 7: { cellWidth: 32 } },
          didParseCell: (d) => {
            if (d.section === 'body' && d.cell.raw && d.cell.raw.status) {
              d.cell.styles.textColor = statusRow(d.cell.raw.status);
              d.cell.styles.fontStyle = 'bold';
            }
          },
          didDrawCell: (d) => {
            if (d.section === 'head' && d.cell.raw && d.cell.raw.img) {
              const h = Math.min(IMG_H, d.cell.height - 2);
              const w = h * shotW / shotH;
              doc.addImage(d.cell.raw.img, 'JPEG', d.cell.x + 1.5, d.cell.y + (d.cell.height - h) / 2, w, h);
            }
          }
        });
        y = doc.lastAutoTable.finalY + 5;
      });
      footer();
      const stamp = fileStamp();
      doc.save(`Model_Compare_Locations_${(B.file?.name || 'model').replace(/\.ifc$/i, '')}_${stamp}.pdf`);
      toast(`PDF report with ${loc.list.length} locations saved to your Downloads folder.`, 'success', 6000);
    } catch (e) {
      toast('PDF error: ' + e.message, 'error', 10000);
    } finally {
      ctx.busy(false);
      clip.box.copy(saved.box);
      clip.boxOn = saved.boxOn;
      clip.boxRot = saved.rot;
      $('boxOn').checked = clip.boxOn;
      ctx.setSlidersFromBox();
      ctx.updateClipping();
      ctx.selectItems(saved.sel, saved.primary, {});
      ctx.camera.position.copy(saved.cam);
      ctx.controls.target.copy(saved.target);
      ctx.controls.update();
      ctx.redraw();
    }
  }

  bind();
  render();
  return { build, render, show, exportPdf, gridOfBox };
}
