// Model Compare - parameters that are not counted as a change (Settings): tags, a list to pick from, own rules under Advanced.
// Saved as text, one rule per line, as before. A picked parameter is the line ^Name$ (exactly this name); any other line is
// a part of a name or a regular expression. The rule functions have no DOM and are tested in Node.
import { finder } from './text-find.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const ruleLines = (text) => String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const exactRule = (name) => `^${escapeRe(name)}$`;

/** The parameter name of a line made by exactRule, null for any other line. */
export function exactName(line) {
  if (!/^\^.+\$$/.test(line)) return null;
  const name = line.slice(1, -1).replace(/\\(.)/g, '$1');
  return exactRule(name) === line ? name : null;
}

/** A line is (a part of) a parameter name as the page shows it. A regular expression works too. */
export function ruleRegex(line) {
  const text = escapeRe(line);
  try { return new RegExp(`(?:${line.replace(/^\[Type\]/, '\\[Type\\]')})|(?:${text})`, 'i'); } catch (_) { return new RegExp(text, 'i'); }
}

/** How a parameter or a rule is shown: { text, note }. */
export function nameLabel(name) {
  if (name === 'IfcClass') return { text: 'IFC class', note: '' };
  const m = /^\[Type\]\s*(.+)$/i.exec(name);
  return m ? { text: m[1], note: 'type' } : { text: name, note: '' };
}
export function ruleLabel(line) {
  const name = exactName(line);
  if (name != null) return nameLabel(name);
  if (/^\[Type\]$/i.test(line)) return { text: 'All type parameters', note: '' };
  if (/[\\^$*+?|{}]|\.\*|\[(?!Type\])/i.test(line)) return { text: line, note: 'own rule' };
  const l = nameLabel(line);
  return { text: l.text, note: l.note ? 'type, and similar names' : 'and similar names' };
}

/** Which rules hold for a parameter. `locked`: a rule that also holds for other parameters, so unticking one name cannot undo it. */
export function ruleState(lines, names) {
  const res = lines.map(ruleRegex), hits = lines.map(() => new Set()), by = new Map();
  for (const n of names) {
    const mine = [];
    res.forEach((r, k) => { if (r.test(n)) { mine.push(k); hits[k].add(n.toLowerCase()); } });
    by.set(n, mine);
  }
  const out = new Map();
  for (const [n, mine] of by) {
    const wide = mine.find((k) => exactName(lines[k]) == null && hits[k].size > 1);
    out.set(n, { on: mine.length > 0, rules: mine, locked: wide === undefined ? null : lines[wide] });
  }
  return out;
}

const MANY = 10, SHARE = 0.2, FEW_KINDS = 3;

/** "PIPE FITTINGS" -> "Pipe Fittings", "IFCFLOWTERMINAL" -> "Flow Terminal" */
export function kindLabel(cat) {
  let s = String(cat || 'Element').toUpperCase().trim();
  if (/^IFC/.test(s)) s = s.slice(3).replace(/(STANDARDCASE|ELEMENTEDCASE)$/, '').replace(/(?<=.)(SEGMENT|FITTING|TERMINAL|CONTROLLER|DEVICE|ELEMENT|PROXY|PART|FLIGHT|ASSEMBLY)/g, ' $1');
  return s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, a, c) => a + c.toUpperCase());
}

/** Which kinds of element have which parameter: Map(kind -> Set(names)). Type parameters are shared by the elements of a type and read once per kind. */
export function paramsByKind(elements, eachName) {
  const cats = new Map(), out = new Map();
  for (const el of elements) {
    let c = cats.get(el.ifcType);
    if (!c) {
      const kind = kindLabel(el.ifcType);
      if (!out.has(kind)) out.set(kind, new Set());
      cats.set(el.ifcType, c = { names: out.get(kind), seen: new Set() });
    }
    eachName(el, c.seen, (n) => c.names.add(n));
  }
  return out;
}

/**
 * The groups of the list: [{ key, title, params }]. Changed on many elements, then what (nearly) every kind of element has,
 * then one group per kind. A parameter of two or three kinds is in the group of each of them.
 * params: Map(name -> { having, changed } or null), kinds: see paramsByKind
 */
export function groupParams(params, kinds = new Map()) {
  const of = new Map();
  for (const [kind, names] of kinds) for (const n of names) { if (!params.has(n)) continue; if (!of.has(n)) of.set(n, []); of.get(n).push(kind); }
  const list = [...params].map(([name, c]) => ({ name, ...nameLabel(name), changed: c?.changed ?? null, having: c?.having ?? null, kinds: (of.get(name) || []).sort() }));
  const isMany = (p) => p.changed >= MANY && p.changed >= SHARE * p.having;
  const word = (p) => (/^\p{L}/u.test(p.text) ? 0 : 1); // formulas such as "-C/2" are names too: after the words
  const byName = (a, b) => word(a) - word(b) || a.text.localeCompare(b.text, 'en', { numeric: true }) || a.note.localeCompare(b.note);
  const byChange = (a, b) => (b.changed || 0) - (a.changed || 0) || byName(a, b);
  list.sort(byChange);
  const isCommon = (p) => !p.kinds.length || p.kinds.length > FEW_KINDS;
  const groups = [{ key: '!many', title: 'Changed on many elements', params: list.filter(isMany) }, { key: '!common', title: 'Common to many kinds of element', params: list.filter(isCommon) }];
  const by = new Map();
  for (const p of list) if (!isCommon(p)) for (const k of p.kinds) { if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
  for (const k of [...by.keys()].sort((a, b) => a.localeCompare(b))) groups.push({ key: k, title: k, params: by.get(k) });
  return { list, byName, groups: groups.filter((g) => g.params.length) };
}

/**
 * The section in the Settings window. The text box under Advanced holds the rules; tags and ticks only read and change it,
 * so Cancel and Save work as for every other setting.
 * @param {{ $:Function, esc:Function, fmtNum:Function, params:() => ({ params: Map, kinds: Map }) }} o
 */
export function createIgnoreUi({ $, esc, fmtNum, params }) {
  const box = $('setExclude'), tags = $('igTags'), pick = $('igPick'), list = $('igList'), search = $('igSearch'), add = $('igAdd');
  let groups = null;
  const opened = new Set(); // keys of the open groups
  const lines = () => ruleLines(box.value);
  const write = (l) => { box.value = l.join('\n'); paint(); };
  const note = (t) => (t ? ` <small>${esc(t)}</small>` : '');

  function paintTags() {
    tags.querySelectorAll('.igTag').forEach((t) => t.remove());
    add.insertAdjacentHTML('beforebegin', lines().map((l, k) => {
      const { text, note: n } = ruleLabel(l);
      return `<span class="igTag"><span>${esc(text)}${note(n)}</span><button type="button" data-k="${k}" title="Compare this again" aria-label="Remove ${esc(text)}">✕</button></span>`;
    }).join(''));
  }
  const plural = (n, word) => `${fmtNum(n)} ${word}${n === 1 ? '' : 's'}`;
  function paintList() {
    if (pick.hidden) return;
    const { list: all, groups: gs, byName } = groups, st = ruleState(lines(), all.map((p) => p.name)), q = search.value.trim(), hit = finder(q);
    const row = (p, g) => {
      const s = st.get(p.name);
      const info = s.locked ? `by "${ruleLabel(s.locked).text}" above` : p.changed == null ? '' : p.changed ? `changed on ${plural(p.changed, 'element')}` : 'no change';
      const where = g ? '' : p.kinds.length > FEW_KINDS || !p.kinds.length ? 'many kinds' : p.kinds.join(', ');
      return `<label class="igRow${g ? ' in' : ''}"${s.locked ? ' title="Remove that tag to compare this parameter again"' : ''}><input type="checkbox" data-name="${esc(p.name)}" data-in="${esc(g)}"${s.on ? ' checked' : ''}${s.locked ? ' disabled' : ''} /><span>${esc(p.text)}${note(p.note && `(${p.note})`)}${note(where && `· ${where}`)}</span><small>${esc(info)}</small></label>`;
    };
    const group = (g) => { // the rows of a closed group are not made: a model can have thousands of parameters
      const on = opened.has(g.key), ticked = g.params.filter((p) => st.get(p.name).on).length, changed = g.params.filter((p) => p.changed).length;
      const info = [ticked && `${fmtNum(ticked)} ticked`, changed && g.key !== '!many' && `${fmtNum(changed)} changed`, plural(g.params.length, 'parameter')].filter(Boolean).join(' · ');
      return `<button type="button" class="igGroup" data-g="${esc(g.key)}" aria-expanded="${on}"><i>${on ? '▾' : '▸'}</i><span>${esc(g.title)}</span><small>${info}</small></button>${on ? g.params.map((p) => row(p, g.key)).join('') : ''}`;
    };
    const top = list.scrollTop;
    const found = q ? all.filter((p) => hit(p.name) || hit(p.text)).sort(byName) : [];
    const html = q ? gs.filter((g) => hit(g.title)).map(group).join('') + (found.length ? `<div class="igHead">${plural(found.length, 'parameter')} found</div>${found.map((p) => row(p, '')).join('')}` : '') : gs.map(group).join('');
    list.innerHTML = html || `<div class="empty">${all.length ? 'No parameter with this name in the open models.' : 'Open a model first, then pick its parameters here.'}</div>`;
    list.scrollTop = top;
  }
  function paint() { paintTags(); paintList(); }
  function show(on) {
    pick.hidden = !on;
    add.setAttribute('aria-expanded', String(on));
    add.textContent = on ? 'Close list' : '+ Add parameter';
    if (!on) return;
    if (!groups) {
      const p = params();
      groups = groupParams(p.params, p.kinds);
      opened.clear();
      const g = groups.groups;
      if (g.length === 1 || g[0]?.key === '!many') opened.add(g[0].key);
    }
    search.value = '';
    list.scrollTop = 0;
    paintList();
    search.focus();
  }

  add.addEventListener('click', () => show(pick.hidden));
  search.addEventListener('input', () => { paintList(); list.scrollTop = 0; });
  box.addEventListener('input', paint);
  tags.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    write(lines().filter((_, k) => k !== Number(b.dataset.k)));
    add.focus();
  });
  list.addEventListener('click', (e) => {
    const g = e.target.closest('[data-g]')?.dataset.g;
    if (g === undefined) return;
    if (!opened.delete(g)) opened.add(g);
    paintList();
    const b = [...list.querySelectorAll('[data-g]')].find((x) => x.dataset.g === g);
    b.focus({ preventScroll: true });
    if (opened.has(g)) { // the rows below the last visible line would open unseen
      const d = b.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (d > list.clientHeight / 2) list.scrollTop += d;
    }
  });
  list.addEventListener('change', (e) => {
    const name = e.target.dataset?.name, inGroup = e.target.dataset?.in;
    if (name === undefined) return;
    const l = lines();
    if (e.target.checked) l.push(exactRule(name));
    const gone = e.target.checked ? [] : ruleState(l, groups.list.map((p) => p.name)).get(name).rules;
    write(l.filter((_, k) => !gone.includes(k)));
    [...list.querySelectorAll('[data-name]')].find((c) => c.dataset.name === name && c.dataset.in === inGroup)?.focus({ preventScroll: true }); // the list was drawn again
  });

  return {
    open(text) { box.value = text; groups = null; $('igAdv').open = false; show(false); paint(); }
  };
}
