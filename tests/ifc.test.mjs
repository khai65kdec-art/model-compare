// Reading an IFC file: units, storeys of rooms, text values, curved grid lines.   node tests/ifc.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { parse } = createRequire(import.meta.url)('./ifc-node.cjs');

const MM = '#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);\n#4=IFCUNITASSIGNMENT((#1));';
// a file in feet also holds the metre, as the base of the foot
const FEET = "#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#2=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#1);\n#3=IFCCONVERSIONBASEDUNIT(#5,.LENGTHUNIT.,'FOOT',#2);\n#5=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);\n#4=IFCUNITASSIGNMENT((#3));";
const pad = (s) => s.padEnd(22, '0');
/** A storey with a room, a wall (in `inside`) and a grid; `u` = size of 1 m in the file unit. */
const ifc = ({ units = MM, u = 1000, schema = 'IFC4', axis = '#60=IFCPOLYLINE((#61,#62));', inside = '#30', mark = "IFCLABEL('T')", layer = 0.2, setName = '$' } = {}) => {
  const n = (v) => { const s = String(Math.round(v * u * 1e6) / 1e6); return s.includes('.') ? s : s + '.'; };
  const block = (id, x, w, d, h) => `#${id}=IFCCARTESIANPOINT((${n(x)},0.,0.));\n#${id + 1}=IFCAXIS2PLACEMENT3D(#${id},$,$);\n#${id + 2}=IFCLOCALPLACEMENT($,#${id + 1});\n#${id + 3}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#12,${n(w)},${n(d)});\n#${id + 4}=IFCEXTRUDEDAREASOLID(#${id + 3},#11,#13,${n(h)});\n#${id + 5}=IFCSHAPEREPRESENTATION(#14,'Body','SweptSolid',(#${id + 4}));\n#${id + 6}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${id + 5}));`;
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('a.ifc','2026-01-01T00:00:00',(''),(''),'','','');\nFILE_SCHEMA(('${schema}'));\nENDSEC;\nDATA;
${units}
#10=IFCCARTESIANPOINT((0.,0.,0.));\n#11=IFCAXIS2PLACEMENT3D(#10,$,$);\n#9=IFCCARTESIANPOINT((0.,0.));\n#12=IFCAXIS2PLACEMENT2D(#9,$);\n#13=IFCDIRECTION((0.,0.,1.));
#14=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.01,#11,$);\n#15=IFCPROJECT('${pad('P')}',$,'P',$,$,$,$,(#14),#4);
#16=IFCLOCALPLACEMENT($,#11);\n#17=IFCBUILDING('${pad('B')}',$,'B',$,$,#16,$,$,.ELEMENT.,$,$,$);\n#20=IFCBUILDINGSTOREY('${pad('S')}',$,'Level 1',$,$,#16,$,$,.ELEMENT.,0.);
#21=IFCRELAGGREGATES('${pad('R1')}',$,$,$,#15,(#17));\n#22=IFCRELAGGREGATES('${pad('R2')}',$,$,$,#17,(#20));\n#23=IFCRELAGGREGATES('${pad('R3')}',$,$,$,#20,(#30));
${block(70, 0, 4, 4, 2.8)}\n#30=IFCSPACE('${pad('SP')}',$,'101',$,$,#72,#76,'Meeting room',.ELEMENT.,.INTERNAL.,$);
${block(80, 5, 0.2, 3, 2.8)}\n#31=IFCWALL('${pad('W')}',$,'Wall',$,$,#82,#86,'77'${schema === 'IFC4' ? ',$' : ''});
#32=IFCRELCONTAINEDINSPATIALSTRUCTURE('${pad('R4')}',$,$,$,(#31),${inside});
#33=IFCPROPERTYSINGLEVALUE('Mark',$,${mark},$);\n#34=IFCPROPERTYSINGLEVALUE('External',$,IFCBOOLEAN(.T.),$);\n#35=IFCPROPERTYSET('${pad('PS')}',$,'Pset',$,(#33,#34));\n#36=IFCRELDEFINESBYPROPERTIES('${pad('R5')}',$,$,$,(#31),#35);
#40=IFCMATERIAL('Brick'${schema === 'IFC4' ? ',$,$' : ''});\n#41=IFCMATERIALLAYER(#40,${n(layer)},$${schema === 'IFC4' ? ',$,$,$,$' : ''});\n#42=IFCMATERIALLAYERSET((#41),${setName}${schema === 'IFC4' ? ',$' : ''});\n#43=IFCMATERIALLAYERSETUSAGE(#42,.AXIS2.,.POSITIVE.,0.${schema === 'IFC4' ? ',$' : ''});\n#44=IFCRELASSOCIATESMATERIAL('${pad('R6')}',$,$,$,(#31),#43);
#61=IFCCARTESIANPOINT((${n(6)},0.));\n#62=IFCCARTESIANPOINT((${n(6)},${n(9)}));\n${axis.replace(/\{([\d.]+)\}/g, (_, v) => n(Number(v)))}
#63=IFCGRIDAXIS('2',#60,.T.);\n#64=IFCCARTESIANPOINT((0.,0.));\n#65=IFCPOLYLINE((#64,#61));\n#66=IFCGRIDAXIS('A',#65,.T.);\n#67=IFCGRID('${pad('G')}',$,'Grid',$,$,#16,$,(#63),(#66),$${schema === 'IFC4' ? ',$' : ''});
ENDSEC;\nEND-ISO-10303-21;\n`;
};
const byType = (r, t) => r.elements.find((e) => e.ifcType.toUpperCase() === t);
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1, `${m}: ${a} / ${b}`);

for (const [name, o] of [['millimetres', {}], ['metres', { units: '#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#4=IFCUNITASSIGNMENT((#1));', u: 1 }], ['feet', { units: FEET, u: 1 / 0.3048 }], ['IFC2X3, feet', { units: FEET, u: 1 / 0.3048, schema: 'IFC2X3' }]]) {
  test(`${name}: grid lines and elements have the same scale`, async () => {
    const r = await parse(ifc(o)), g = r.grids.find((x) => x.tag === '2');
    near(g.x0, 6000, 'grid x'); near(Math.abs(g.y1 - g.y0), 9000, 'grid length');
    const b = byType(r, 'IFCWALL').bboxMm; near(b[5] - b[2], 2800, 'wall height'); near(b[0], 4900, 'wall x');
  });
}
test('a thicker material layer is seen, whatever the unit of the file', async () => {
  for (const o of [{}, { units: '#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);\n#4=IFCUNITASSIGNMENT((#1));', u: 1 }, { units: FEET, u: 1 / 0.3048, schema: 'IFC2X3' }]) {
    const of = async (layer) => JSON.stringify(byType(await parse(ifc({ ...o, layer })), 'IFCWALL').props), a = await of(0.2), b = await of(0.25);
    assert.match(a, /Brick/); assert.notEqual(a, b, a);
  }
});
test('a layer set with a name: the name stays the material, its layers are a value of their own', async () => {
  const of = async (o) => byType(await parse(ifc(o)), 'IFCWALL').props;
  for (const schema of ['IFC4', 'IFC2X3']) {
    const a = await of({ schema, setName: "'EXT 200'" }), b = await of({ schema, setName: "'EXT 200'", layer: 0.25 });
    assert.equal(a.Material, 'EXT 200'); assert.equal(b.Material, 'EXT 200');
    assert.equal(a['Material layers'], 'Brick 200'); assert.equal(b['Material layers'], 'Brick 250');
    assert.equal('Material layers' in (await of({ schema })), false); // without a name "Material" already shows them
  }
});
test('an element inside a room is on the storey of the room', async () => {
  assert.equal(byType(await parse(ifc()), 'IFCWALL').storey, 'Level 1'); assert.equal(byType(await parse(ifc({ inside: '#20' })), 'IFCWALL').storey, 'Level 1');
});
test('rooms are read, named by their name and number', async () => {
  const s = byType(await parse(ifc()), 'IFCSPACE'); assert.equal(s.name, 'Meeting room 101'); assert.equal(s.storey, 'Level 1');
});
test('the text "T" stays "T", a yes/no value becomes True', async () => {
  const p = byType(await parse(ifc()), 'IFCWALL').props; assert.equal(p['Pset.Mark'], 'T'); assert.equal(p['Pset.External'], 'True');
});
test('grid line on an arc: circle in degrees or radians, and an IFC4 curve through three points', async () => {
  const quarter = (a, b) => `#50=IFCCIRCLE(#12,{6});\n#60=IFCTRIMMEDCURVE(#50,(IFCPARAMETERVALUE(${a})),(IFCPARAMETERVALUE(${b})),.T.,.PARAMETER.);`;
  const deg = MM.replace('((#1))', '((#1,#6))') + "\n#6=IFCCONVERSIONBASEDUNIT(#5,.PLANEANGLEUNIT.,'DEGREE',#7);\n#5=IFCDIMENSIONALEXPONENTS(0,0,0,0,0,0,0);\n#7=IFCMEASUREWITHUNIT(IFCPLANEANGLEMEASURE(0.017453292519943295),#8);\n#8=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);";
  const q = 6 * Math.SQRT1_2;
  for (const o of [{ units: deg, axis: quarter('0.', '90.') }, { axis: quarter('0.', '1.5707963267948966') }, { axis: `#50=IFCCARTESIANPOINTLIST2D(((6000.,0.),(${(q * 1000).toFixed(3)},${(q * 1000).toFixed(3)}),(0.,6000.)));\n#60=IFCINDEXEDPOLYCURVE(#50,(IFCARCINDEX((1,2,3))),.F.);` }]) {
    const g = (await parse(ifc(o))).grids.filter((x) => x.tag === '2'); assert.ok(g.length > 8, 'pieces: ' + g.length);
    for (const x of g) near(Math.hypot(x.x0, x.y0), 6000, 'on the circle'); near(g[0].x0, 6000, 'from'); near(g[g.length - 1].y1, 6000, 'to');
  }
});
