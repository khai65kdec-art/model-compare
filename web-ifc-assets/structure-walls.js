// Model Compare - walls and floors that are structure.
// Revit has one category for a partition and a shear wall, so all of them counted as Architecture, also in a structural
// model. In a structural model they now count as Structure. In every other model nothing changes.
// Pure functions, tested in Node.
import { disciplineOf } from './vistree.js';
import { disciplineOfName, partOf } from './clash-models.js';

const WALL_OR_FLOOR = /^(WALLS|FLOORS|IFCWALL\w*|IFCSLAB\w*)$/;
const YES = /^(yes|true|1)$/i, NO = /^(no|false|0)$/i;

/** What Revit ("Structural") or the IFC file ("LoadBearing") says about a wall or floor; '' = nothing. */
function said(e) {
  const s = e._src;
  if (s) return String(s.p?.Structural ?? s.tp?.Structural ?? '').trim();
  const p = e.props || {};
  for (const k in p) if (/(^|\.)LoadBearing$/i.test(k)) return String(p[k]).trim();
  return '';
}

/**
 * Marks (`st`) the walls and floors of structural models. A model is structural when its name says so, or, when the name
 * says nothing, when at least 70% of it is structure: columns, beams, foundations and walls or floors marked as structural.
 * A wall marked as not structural stays what it was.
 * @param elements [{ ifcType, props, _src?, tm? }]  @param host name of the file's own model
 */
export function markStructure(elements, host) {
  const parts = new Map();
  for (const e of elements) {
    const id = partOf(e);
    let p = parts.get(id);
    if (!p) parts.set(id, p = { disc: disciplineOfName(id || host), own: 0, marked: 0, rest: 0, walls: [] });
    if (p.disc && p.disc !== 'CST') continue;
    const d = disciplineOf(e.ifcType);
    if (d === 'Structure') p.own++;
    else if (WALL_OR_FLOOR.test(String(e.ifcType || '').toUpperCase())) {
      const s = said(e);
      if (YES.test(s)) p.marked++; else p.rest++;
      if (!NO.test(s)) p.walls.push(e);
    } else if (d !== 'Helpers' && d !== 'Site') p.rest++;
  }
  for (const p of parts.values()) {
    const yes = p.disc === 'CST' || (!p.disc && p.own > 0 && p.own + p.marked >= 0.7 * (p.own + p.marked + p.rest));
    if (yes) for (const e of p.walls) e.st = true;
  }
  return elements;
}
