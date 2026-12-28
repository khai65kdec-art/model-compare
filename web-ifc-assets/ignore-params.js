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

const MANY = 10, SHARE = 0.2;
/** params: Map(name -> { having, changed }). Those that changed on many elements first, then all others by name. */
export function groupParams(params) {
  const list = [...params].map(([name, c]) => ({ name, ...nameLabel(name), changed: c?.changed ?? null, having: c?.having ?? null }));
  const isMany = (p) => p.changed >= MANY && p.changed >= SHARE * p.having;
  const byName = (a, b) => a.text.localeCompare(b.text, 'en', { numeric: true }) || a.note.localeCompare(b.note);
  return {
    many: list.filter(isMany).sort((a, b) => b.changed - a.changed || byName(a, b)),
    rest: list.filter((p) => !isMany(p)).sort(byName)
  };
}

/**
 * The section in the Settings window. The text box under Advanced holds the rules; tags and ticks only read and change it,
 * so Cancel and Save work as for every other setting.
 * @param {{ $:Function, esc:Function, fmtNum:Function, params:() => Map }} o
 */
export function createIgnoreUi({ $, esc, fmtNum, params }) {
  const box = $('setExclude'), tags = $('igTags'), pick = $('igPick'), list = $('igList'), search = $('igSearch'), add = $('igAdd');
  let groups = null;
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
  function paintList() {
    if (pick.hidden) return;
    const all = [...groups.many, ...groups.rest], st = ruleState(lines(), all.map((p) => p.name)), hit = finder(search.value);
    const row = (p) => {
      const s = st.get(p.name);
      const info = s.locked ? `by "${ruleLabel(s.locked).text}" above` : p.changed == null ? '' : p.changed ? `changed on ${fmtNum(p.changed)} element${p.changed === 1 ? '' : 's'}` : 'no change';
      return `<label class="igRow"${s.locked ? ' title="Remove that tag to compare this parameter again"' : ''}><input type="checkbox" data-name="${esc(p.name)}"${s.on ? ' checked' : ''}${s.locked ? ' disabled' : ''} /><span>${esc(p.text)}${note(p.note && `(${p.note})`)}</span><small>${esc(info)}</small></label>`;
    };
    const part = (title, l) => { const f = l.filter((p) => hit(p.name)); return f.length ? `<div class="igHead">${title}</div>${f.map(row).join('')}` : ''; };
    const html = part('Changed on many elements', groups.many) + part(groups.many.length ? 'Other parameters' : 'All parameters', groups.rest);
    list.innerHTML = html || `<div class="empty">${all.length ? 'No parameter with this name in the open models.' : 'Open a model first, then pick its parameters here.'}</div>`;
  }
  function paint() { paintTags(); paintList(); }
  function show(on) {
    pick.hidden = !on;
    add.setAttribute('aria-expanded', String(on));
    add.textContent = on ? 'Close list' : '+ Add parameter';
    if (!on) return;
    groups ||= groupParams(params());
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
  list.addEventListener('change', (e) => {
    const name = e.target.dataset?.name;
    if (name === undefined) return;
    const l = lines();
    if (e.target.checked) l.push(exactRule(name));
    const gone = e.target.checked ? [] : ruleState(l, [...groups.many, ...groups.rest].map((p) => p.name)).get(name).rules;
    write(l.filter((_, k) => !gone.includes(k)));
    [...list.querySelectorAll('[data-name]')].find((c) => c.dataset.name === name)?.focus(); // the list was drawn again
  });

  return {
    open(text) { box.value = text; groups = null; $('igAdv').open = false; show(false); paint(); }
  };
}
