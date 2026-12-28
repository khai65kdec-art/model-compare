// Model Compare - discipline colours (like Dalux): the 3D view can colour every element by what it is
// (architecture, structure, ducts, fire pipes...) instead of the model's own colours.
// Pure functions, no DOM: tested in Node. Each colour has a light-theme and a dark-theme value.
import { disciplineOf } from './vistree.js';

// key: [label, light, dark, alpha]. M&E is purple like Dalux; fire is red, water blue, drainage orange.
export const CLASSES = {
  arch:      ['Architecture',        0xd6d6d4, 0xb4b6ba, 1],
  glass:     ['Glass / windows',     0x9fd3cf, 0x7fc4c0, 0.45],
  facade:    ['Louvres / cladding',  0x1f9d55, 0x34c070, 1],
  struct:    ['Structure (concrete)', 0x6b6fd6, 0x8a8ef0, 1],
  steel:     ['Structural steel',    0x1f8a4c, 0x3db36b, 1],
  site:      ['Site / terrain',      0xb9c79a, 0x8fa36f, 1],
  duct:      ['Ducts / HVAC',        0xb620e0, 0xcf5af2, 1],
  fire:      ['Fire / sprinkler',    0xe02424, 0xff5a5a, 1],
  pipe:      ['Pipes (water)',       0x3b4fd8, 0x6f82f5, 1],
  drain:     ['Drainage / waste',    0xe07b20, 0xf59a44, 1],
  elec:      ['Electrical',          0xd9a400, 0xf2c230, 1],
  equip:     ['Equipment',           0x7c3aed, 0xa07af5, 1],
  helper:    ['Helpers / other',     0xbfc5cc, 0x6b7480, 1]
};
export const CLASS_ORDER = ['arch', 'glass', 'facade', 'struct', 'steel', 'site', 'duct', 'equip', 'fire', 'pipe', 'drain', 'elec', 'helper'];

/** Colour (0xRRGGBB) and opacity factor of a class in the given theme. */
export function classColor(key, dark) {
  const c = CLASSES[key] || CLASSES.arch;
  return dark ? c[2] : c[1];
}
export function classAlpha(key) { return (CLASSES[key] || CLASSES.arch)[3]; }

const FIRE_RE = /\b(fire|sprinkler|fp\b|hose|hydrant|wet riser|dry riser|fm-?200|deluge)/i;
const DRAIN_RE = /\b(sanit|waste|drain|storm|vent\b|sewer|soil|rain ?water|grease|condensate)/i;
const FACADE_RE = /(louv|screen|cladding|facade|façade|fin\b|baffle|grille)/i;

/**
 * Which colour class an element belongs to.
 * @param cat   Revit category ("PIPES", upper case) or IFC class ("IFCPIPESEGMENT")
 * @param name  element name (family: type)
 * @param structural a wall or floor of a structural model (structure-walls.js)
 * @param props element parameters ({ 'System Type': '...', ... }) - used to tell fire from water from drainage
 */
export function classify(cat, name, props, structural = false) {
  const c = String(cat || '').toUpperCase().trim();
  const disc = structural ? 'Structure' : disciplineOf(c);
  const nm = String(name || '');
  if (disc === 'Helpers') return 'helper';
  if (disc === 'Site') return 'site';
  if (disc === 'Structure') {
    // steel members (trusses, beams, braces) green, concrete / other structure blue, like the Dalux reference
    if (/^(STRUCTURAL FRAMING|STRUCTURAL TRUSSES|STRUCTURAL CONNECTIONS|IFCBEAM|IFCMEMBER)$/.test(c)) {
      let mat = '';
      if (props) for (const [k, v] of Object.entries(props)) if (/material/i.test(k) && typeof v === 'string') mat += ' ' + v;
      return /concrete|precast|rc\b|reinforced/i.test(mat + ' ' + nm) ? 'struct' : 'steel';
    }
    return 'struct';
  }
  if (disc === 'Architecture') {
    if (/^(WINDOWS|CURTAIN PANELS|IFCWINDOW|IFCCURTAINWALL)$/.test(c) || /glass|glazing/i.test(nm)) return 'glass';
    if (FACADE_RE.test(nm)) return 'facade';
    return 'arch';
  }
  // M&E: look at the system parameters first, then the name
  let sys = '';
  if (props) for (const [k, v] of Object.entries(props)) if (/system|service/i.test(k) && typeof v === 'string') sys += ' ' + v;
  const probe = sys + ' ' + nm;
  if (/^(SPRINKLERS|IFCFIRESUPPRESSIONTERMINAL)$/.test(c) || FIRE_RE.test(probe)) return 'fire';
  if (disc === 'Electrical') return 'elec';
  // generic IFC flow classes (IfcFlowSegment...) do not say what they carry: use the name / system text
  const generic = /^IFC(FLOW|DISTRIBUTION|ENERGY)/.test(c);
  if (generic) {
    if (/cable|conduit|tray|electr|light|lumin|switch|panel|busbar|trunking/i.test(probe)) return 'elec';
    if (DRAIN_RE.test(probe)) return 'drain';
    if (/pipe|water|plumb|valve|pump|tank|boiler|chill|hydron/i.test(probe)) return /pump|tank|boiler|chill/i.test(probe) ? 'equip' : 'pipe';
  }
  if (disc === 'Mechanical') return /^(MECHANICAL EQUIPMENT|IFCUNITARYEQUIPMENT|IFCFAN|IFCCHILLER|IFCBOILER|IFCCOOLINGTOWER|IFCCOIL)$/.test(c) ? 'equip' : 'duct';
  // plumbing
  if (/^(PLUMBING EQUIPMENT|IFCPUMP|IFCTANK)$/.test(c)) return 'equip';
  if (DRAIN_RE.test(probe)) return 'drain';
  return 'pipe';
}
