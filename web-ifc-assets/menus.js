// Drop-down menus that keep rarely used controls out of the way (header, list filter, 3D toolbar).
// Markup:  <span class="mm"><button class="btn mmBtn">Export ▾</button><div class="mmPop">...controls...</div></span>
// The controls inside a menu are the ordinary buttons with their ordinary ids, so the rest of the app does not
// know about menus. A click on a button closes its menu, unless the menu has data-keep (lists, sliders, trees).

let open = null; // the open .mm

export function closeMenus() {
  if (!open) return;
  open.classList.remove('open');
  open.querySelector('.mmBtn').setAttribute('aria-expanded', 'false');
  open = null;
}

/** Under its button, inside the window. Also right inside a transformed parent (a panel shown as a drawer). */
function place(mm) {
  const btn = mm.querySelector('.mmBtn');
  const pop = mm.querySelector('.mmPop');
  const r = btn.getBoundingClientRect();
  pop.style.left = '0px';
  pop.style.top = '0px';
  const zero = pop.getBoundingClientRect(); // where "0, 0" really is
  const x = Math.max(8, Math.min(window.innerWidth - zero.width - 8, r.left));
  const y = r.bottom + 4;
  pop.style.left = Math.round(x - zero.left) + 'px';
  pop.style.top = Math.round(y - zero.top) + 'px';
  pop.style.maxHeight = Math.max(160, window.innerHeight - y - 8) + 'px';
}

function toggle(mm) {
  const was = open === mm;
  closeMenus();
  if (was) return;
  open = mm;
  mm.classList.add('open');
  mm.querySelector('.mmBtn').setAttribute('aria-expanded', 'true');
  place(mm);
}

export function initMenus() {
  document.querySelectorAll('.mm > .mmBtn').forEach((b) => { b.setAttribute('aria-haspopup', 'true'); b.setAttribute('aria-expanded', 'false'); });
  // capture: runs before handlers that stop the event, and while the clicked element is still in the page
  document.addEventListener('click', (e) => {
    const path = e.composedPath();
    const btn = path.find((n) => n.classList?.contains('mmBtn'));
    if (btn) { toggle(btn.parentElement); return; }
    if (!open) return;
    if (!path.includes(open)) { closeMenus(); return; }
    const pop = open.querySelector('.mmPop');
    // closed after the button's own handler, which may need to know where the button is (Layout menu)
    if (!pop.hasAttribute('data-keep') && path.some((n) => n.tagName === 'BUTTON' && !n.closest('.modeSw'))) setTimeout(closeMenus, 0);
  }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { closeMenus(); e.stopPropagation(); } }, true);
  window.addEventListener('resize', () => { if (open) place(open); });
  window.addEventListener('mc-shown', closeMenus);

  // a button that is "on" inside a closed menu (cutting, the cut list) still has to be visible from outside
  for (const mm of document.querySelectorAll('.mm[data-mark]')) {
    const ids = mm.dataset.mark.split(' ');
    const mark = () => mm.querySelector('.mmBtn').classList.toggle('on', ids.some((id) => document.getElementById(id)?.classList.contains('on')));
    for (const id of ids) { const el = document.getElementById(id); if (el) new MutationObserver(mark).observe(el, { attributes: true, attributeFilter: ['class'] }); }
    mark();
  }
}
