#!/usr/bin/env python3
"""Synthetic 2-storey substation (30 x 18 m) in 3 IFC2X3 files: ARC, CST, MEP (+ MEP rev2 with some clashes fixed).
Planted clashes are listed in EXPECT so the clash page can be checked against them."""
import hashlib, os, sys

OUT = sys.argv[1] if len(sys.argv) > 1 else '/root/test/substation'
os.makedirs(OUT, exist_ok=True)
B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'
def guid(s):
    h = int(hashlib.sha1(s.encode()).hexdigest(), 16)
    return ''.join(B64[(h >> (6 * k)) & 63] for k in range(22)).replace('$', '_', 0)

GX = [0, 6000, 12000, 18000, 24000, 30000]      # grids 1..6
GY = [0, 6000, 12000, 18000]                    # grids A..D
LV = [('GROUND FLOOR', 0), ('LEVEL 1', 5000), ('ROOF', 9500)]

class Ifc:
    def __init__(self, name, disc):
        self.lines, self.n, self.name, self.disc = [], 0, name, disc
        self.by_storey = {s: [] for s, _ in LV}
        self.tag = {'ARC': 1100000, 'CST': 2200000, 'MEP': 3300000}[disc]
        self.head()
    def add(self, txt):
        self.n += 1; self.lines.append(f'#{self.n}={txt};'); return f'#{self.n}'
    def pt(self, x, y, z=None):
        return self.add(f'IFCCARTESIANPOINT(({x:.1f},{y:.1f}))' if z is None else f'IFCCARTESIANPOINT(({x:.1f},{y:.1f},{z:.1f}))')
    def dir(self, *v):
        return self.add('IFCDIRECTION((' + ','.join(f'{a:.1f}' for a in v) + '))')
    def a2p3(self, x, y, z, axis=None, ref=None):
        return self.add(f'IFCAXIS2PLACEMENT3D({self.pt(x, y, z)},{self.dir(*axis) if axis else "$"},{self.dir(*ref) if ref else "$"})')
    def head(self):
        a = self.add
        org = a("IFCORGANIZATION($,'Model Compare test',$,$,$)")
        app = a(f"IFCAPPLICATION({org},'1.0','Substation generator','SUBGEN')")
        per = a("IFCPERSON($,'','',$,$,$,$,$)")
        pao = a(f"IFCPERSONANDORGANIZATION({per},{org},$)")
        self.oh = a(f"IFCOWNERHISTORY({pao},{app},$,.NOCHANGE.,$,$,$,1796628936)")
        u1 = a("IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)")
        u2 = a("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)")
        u3 = a("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)")
        ua = a(f"IFCUNITASSIGNMENT(({u1},{u2},{u3}))")
        wcs = self.a2p3(0, 0, 0)
        ctx = a(f"IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.01,{wcs},{self.dir(0, 1)})")
        self.body = a(f"IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,{ctx},$,.MODEL_VIEW.,$)")
        self.axisctx = a(f"IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Axis','Model',*,*,*,*,{ctx},$,.GRAPH_VIEW.,$)")
        proj = a(f"IFCPROJECT('{guid(self.name + 'proj')}',{self.oh},'66/22kV Substation (test)',$,$,'Substation','Design',({ctx}),{ua})")
        sp = a(f"IFCLOCALPLACEMENT($,{self.a2p3(0, 0, 0)})")
        site = a(f"IFCSITE('{guid('site')}',{self.oh},'Site',$,$,{sp},$,$,.ELEMENT.,$,$,0.,$,$)")
        bp = a(f"IFCLOCALPLACEMENT({sp},{self.a2p3(0, 0, 0)})")
        bld = a(f"IFCBUILDING('{guid('bld')}',{self.oh},'Substation',$,$,{bp},$,$,.ELEMENT.,$,$,$)")
        self.bp = bp
        self.storey = {}
        for nm, z in LV:
            p = a(f"IFCLOCALPLACEMENT({bp},{self.a2p3(0, 0, z)})")
            self.storey[nm] = (a(f"IFCBUILDINGSTOREY('{guid('st' + nm)}',{self.oh},'{nm}',$,$,{p},$,'{nm}',.ELEMENT.,{z:.1f})"), p, z)
        a(f"IFCRELAGGREGATES('{guid(self.name + 'r1')}',{self.oh},$,$,{proj},({site}))")
        a(f"IFCRELAGGREGATES('{guid(self.name + 'r2')}',{self.oh},$,$,{site},({bld}))")
        a(f"IFCRELAGGREGATES('{guid(self.name + 'r3')}',{self.oh},$,$,{bld},(" + ','.join(v[0] for v in self.storey.values()) + "))")
    def storey_of(self, z):
        best = LV[0][0]
        for nm, lz in LV:
            if z >= lz - 1: best = nm
        return best
    def product(self, cls, name, solids, z_ref, extra=''):
        """solids: list of IfcExtrudedAreaSolid refs placed in storey coords"""
        st = self.storey_of(z_ref)
        sid, sp, sz = self.storey[st]
        pl = self.add(f"IFCLOCALPLACEMENT({sp},{self.a2p3(0, 0, 0)})")
        rep = self.add(f"IFCSHAPEREPRESENTATION({self.body},'Body','SweptSolid',(" + ','.join(solids) + "))")
        pds = self.add(f"IFCPRODUCTDEFINITIONSHAPE($,$,({rep}))")
        self.tag += 1
        g = guid(f'{self.disc}|{name}|{self.tag}')
        tail = extra if extra else ''
        e = self.add(f"IFC{cls}('{g}',{self.oh},'{name}:{self.tag}',$,'{name}',{pl},{pds},'{self.tag}'{tail})")
        self.by_storey[st].append(e)
        return e, sz
    # geometry helpers, coordinates in project mm; converted to storey coords
    def box(self, cls, name, x0, y0, z0, x1, y1, z1, extra=''):
        st = self.storey_of(z0)
        sz = self.storey[st][2]
        prof = self.add(f"IFCRECTANGLEPROFILEDEF(.AREA.,$,{self.add(f'IFCAXIS2PLACEMENT2D({self.pt(0, 0)},$)')},{x1 - x0:.1f},{y1 - y0:.1f})")
        solid = self.add(f"IFCEXTRUDEDAREASOLID({prof},{self.a2p3((x0 + x1) / 2, (y0 + y1) / 2, z0 - sz)},{self.dir(0, 0, 1)},{z1 - z0:.1f})")
        return self.product(cls, name, [solid], z0, extra)[0]
    def run(self, cls, name, p0, p1, w, h=None, extra=''):
        """straight run (pipe if h is None -> round dia w; else rect w x h) from p0 to p1, axis parallel to X, Y or Z"""
        st = self.storey_of(min(p0[2], p1[2]))
        sz = self.storey[st][2]
        d = [p1[k] - p0[k] for k in range(3)]
        L = max(abs(v) for v in d)
        ax = tuple(v / L for v in d)
        ref = (0, 0, 1) if abs(ax[2]) < 0.5 else (1, 0, 0)
        p2 = self.add(f'IFCAXIS2PLACEMENT2D({self.pt(0, 0)},$)')
        if h is None: prof = self.add(f"IFCCIRCLEPROFILEDEF(.AREA.,$,{p2},{w / 2:.1f})")
        else: prof = self.add(f"IFCRECTANGLEPROFILEDEF(.AREA.,$,{p2},{h:.1f},{w:.1f})")  # local X = ref (up) -> height
        solid = self.add(f"IFCEXTRUDEDAREASOLID({prof},{self.a2p3(p0[0], p0[1], p0[2] - sz, ax, ref)},{self.dir(0, 0, 1)},{L:.1f})")
        return self.product(cls, name, [solid], min(p0[2], p1[2]), extra)[0]
    def grids(self):
        axes = {'U': [], 'V': []}
        for k, x in enumerate(GX):
            c = self.add(f"IFCPOLYLINE(({self.pt(x, -3000)},{self.pt(x, GY[-1] + 3000)}))")
            axes['U'].append(self.add(f"IFCGRIDAXIS('{k + 1}',{c},.T.)"))
        for k, y in enumerate(GY):
            c = self.add(f"IFCPOLYLINE(({self.pt(-3000, y)},{self.pt(GX[-1] + 3000, y)}))")
            axes['V'].append(self.add(f"IFCGRIDAXIS('{'ABCD'[k]}',{c},.T.)"))
        pl = self.add(f"IFCLOCALPLACEMENT({self.storey['GROUND FLOOR'][1]},{self.a2p3(0, 0, 0)})")
        g = self.add(f"IFCGRID('{guid('grid')}',{self.oh},'Grid',$,$,{pl},$,(" + ','.join(axes['U']) + "),(" + ','.join(axes['V']) + "),$)")
        self.by_storey['GROUND FLOOR'].append(g)
    def write(self):
        for st, els in self.by_storey.items():
            if els:
                self.add(f"IFCRELCONTAINEDINSPATIALSTRUCTURE('{guid(self.name + 'c' + st)}',{self.oh},$,$,(" + ','.join(els) + f"),{self.storey[st][0]})")
        hdr = ("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]','ExportOptionsSelection [CoordinateBase: Shared Coordinates]'),'2;1');\n"
               f"FILE_NAME('{self.name}','2026-12-10T00:00:00',(''),(''),'Model Compare test','Substation generator','');\nFILE_SCHEMA(('IFC2X3'));\nENDSEC;\nDATA;\n")
        with open(os.path.join(OUT, self.name), 'w') as f:
            f.write(hdr + '\n'.join(self.lines) + '\nENDSEC;\nEND-ISO-10303-21;\n')
        print(self.name, self.tag - {'ARC': 1100000, 'CST': 2200000, 'MEP': 3300000}[self.disc], 'elements')

# ------------------------------------------------------------------ CST
cst = Ifc('Substation_CST.ifc', 'CST')
for x in GX:
    for y in GY:
        cst.box('FOOTING', 'Pad Footing 2000x2000x800', x - 1000, y - 1000, -1300, x + 1000, y + 1000, -500, ",.PAD_FOOTING.")
        cst.box('COLUMN', 'Concrete Column 500x500', x - 250, y - 250, -500, x + 250, y + 250, 9500)
cst.box('SLAB', 'Ground Slab 250', -250, -250, -250, 30250, 18250, 0, ",.FLOOR.")
for zt in (5000, 9500):
    cst.box('SLAB', f'Floor Slab 200', -250, -250, zt - 200, 30250, 18250, zt, ",.FLOOR.")
    for y in GY:          # beams along X (grids A-D)
        for i in range(5):
            cst.box('BEAM', 'Concrete Beam 300x700', GX[i] + 250, y - 150, zt - 700, GX[i + 1] - 250, y + 150, zt - 200)
    for x in GX:          # beams along Y (grids 1-6)
        for j in range(3):
            cst.box('BEAM', 'Concrete Beam 300x700', x - 150, GY[j] + 250, zt - 700, x + 150, GY[j + 1] - 250, zt - 200)
for k, x0 in enumerate((1500, 7500)):  # transformer plinths in bays 1-2 and 2-3
    cst.box('FOOTING', 'Transformer Plinth', x0, 7000, 0, x0 + 3000, 11000, 300, ",.PAD_FOOTING.")
cst.box('SLAB', 'Cable Trench Cover', 13000, 1000, -50, 29000, 1800, 0, ",.FLOOR.")
cst.write()

# ------------------------------------------------------------------ ARC (walls on grid lines -> ARC x CST clashes with columns, as in real models)
arc = Ifc('Substation_ARC.ifc', 'ARC')
arc.grids()
def wall(x0, y0, x1, y1, z0, z1, t=250, name='Basic Wall:Blockwork 250'):
    if y0 == y1: return arc.box('WALLSTANDARDCASE', name, x0, y0 - t / 2, z0, x1, y0 + t / 2, z1)
    return arc.box('WALLSTANDARDCASE', name, x0 - t / 2, y0, z0, x0 + t / 2, y1, z1)
for z0, z1 in ((0, 4800), (5000, 9300)):
    wall(0, 0, 30000, 0, z0, z1); wall(0, 18000, 30000, 18000, z0, z1)
    wall(0, 0, 0, 18000, z0, z1); wall(30000, 0, 30000, 18000, z0, z1)
FIREWALL = wall(12000, 0, 12000, 18000, 0, 4800, 300, 'Basic Wall:Firewall 300 2HR')      # grid 3, ground
wall(6000, 6000, 6000, 18000, 0, 4800, 300, 'Basic Wall:Firewall 300 2HR')                 # between transformers
wall(12000, 12000, 30000, 12000, 0, 4800, 200, 'Basic Wall:Blockwork 200')                 # switchgear / battery room
wall(12000, 9000, 30000, 9000, 5000, 9300, 200, 'Basic Wall:Blockwork 200')                # control room / relay room
for x in (3000, 9000):
    arc.box('DOOR', 'Roller Shutter 4000x4500', x - 2000, -150, 0, x + 2000, 150, 4500)
arc.box('DOOR', 'Double Door 1800x2400', 20100, -150, 0, 21900, 150, 2400)
arc.box('DOOR', 'Single Door 1000x2100', 25000, 11900, 0, 26000, 12100, 2100)
for x in range(14000, 30000, 4000):
    arc.box('WINDOW', 'Window 1500x1200', x, 17875, 6200, x + 1500, 18125, 7400)
arc.box('COVERING', 'Ceiling:Mineral Fibre 600x600', 12150, 9100, 8000, 29850, 17850, 8020, ",.CEILING.")
arc.box('STAIR', 'Stair 1200', 27500, 13000, 0, 29700, 17500, 5000, ",.STRAIGHT_RUN_STAIR.")
arc.box('RAILING', 'Roof Parapet Railing', 0, -50, 9500, 30000, 50, 10600)
arc.box('COVERING', 'Raised Floor 600', 12150, 9100, 5000, 29850, 17850, 5400, ",.FLOORING.")
arc.write()

# ------------------------------------------------------------------ MEP
EXPECT = []
def mep_file(name, rev2=False):
    m = Ifc(name, 'MEP')
    # transformers on plinths (touch plinth = no clash). T2 is 40 mm into the firewall at grid 3 (x=11850) in rev1
    m.box('ENERGYCONVERSIONDEVICE', 'Power Transformer 66/22kV T1', 2000, 7500, 300, 5000, 10500, 4000)
    t2x = 11810 - 3000 if rev2 else 11890 - 3000
    m.box('ENERGYCONVERSIONDEVICE', 'Power Transformer 66/22kV T2', t2x, 7500, 300, t2x + 3000, 10500, 4000)
    # switchgear panels on ground (room x 12-30, y 12-18)
    for i in range(8):
        m.box('ELECTRICDISTRIBUTIONPOINT', 'MV Switchgear Panel', 13500 + i * 1000, 15500, 0, 14400 + i * 1000, 17000, 2300, ",.SWITCHBOARD.")
    # ground floor cable tray at z 3500 from transformers (x 3000) through the firewall at grid 3 -> Penetration MEP x ARC
    m.run('FLOWSEGMENT', 'Cable Tray:Ladder 600x100', (3000, 13500, 3500), (27000, 13500, 3500), 600, 100)
    # vertical cable riser from ground to level 1 through slab -> Penetration MEP x CST
    m.run('FLOWSEGMENT', 'Cable Tray:Riser 400x100', (27000, 13500, 3500), (27000, 13500, 7000), 400, 100)
    # level 1 main supply duct 800x400 at beam soffit (touching beams along Y, bottom 8800): no clash
    m.run('FLOWSEGMENT', 'Duct:Supply Air 800x400', (13000, 10500, 8600), (29000, 10500, 8600), 800, 400)   # 8400-8800 touches beam soffit
    # return duct 600x300 running 100 mm into the beams along Y -> 3 hard clashes in one group (rev2: lowered)
    zr = 8200 if rev2 else 8750
    m.run('FLOWSEGMENT', 'Duct:Return Air 600x300', (13000, 15000, zr), (29000, 15000, zr), 600, 300)
    # sprinkler main DN100 (OD 114) 7 mm into beam soffit -> below 10 mm tolerance, ignored
    m.run('FLOWSEGMENT', 'Pipe:Sprinkler DN100', (15000, 9300, 8750), (15000, 17700, 8750), 114)
    # sprinkler branch DN50 (OD 60) through the beam on grid C -> hard
    m.run('FLOWSEGMENT', 'Pipe:Sprinkler DN50', (21000, 9300, 8800), (21000, 17700, 8800), 60)
    # sprinkler drops through the ceiling (IFCCOVERING ignored by MEP x ARC)
    for y in (11000, 14000, 17000):
        m.run('FLOWSEGMENT', 'Pipe:Sprinkler Drop DN25', (21000, y, 8800), (21000, y, 7950), 33)
        m.box('FLOWTERMINAL', 'Sprinkler Head Pendent', 20960, y - 40, 7920, 21040, y + 40, 7990)
    # air terminals in ceiling
    for x in (16000, 20000, 24000, 28000):
        m.box('FLOWTERMINAL', 'Supply Diffuser 600x600', x - 300, 10200, 7980, x + 300, 10800, 8030)
    # exhaust fan in the external wall of the battery room (ground, wall y=18000) -> hard MEP x ARC
    m.box('FLOWMOVINGDEVICE', 'Wall Exhaust Fan 450', 22000, 17700, 3000, 22600, 18300, 3600)
    # light fitting on level 1 hitting column at grid 4/B (x 18000 y 6000) -> hard MEP x CST
    lx = 17600 if rev2 else 17900
    m.box('FLOWTERMINAL', 'LED Batten 1200', lx - 1200, 5850, 4200, lx, 5950, 4300)
    # chilled water pipe DN150 through the external wall at grid A on level 1 -> Penetration MEP x ARC
    m.run('FLOWSEGMENT', 'Pipe:Chilled Water DN150', (20000, -2000, 7500), (20000, 8500, 7500), 168)
    # split AC outdoor unit on roof, clear of everything
    m.box('ENERGYCONVERSIONDEVICE', 'Condensing Unit', 20000, 2000, 9500, 21200, 2900, 10500)
    # duct 100 mm below the beams on grid B (clearance test target)
    m.run('FLOWSEGMENT', 'Duct:Exhaust 400x200', (19000, 2000, 8100), (19000, 8000, 8100), 400, 200)  # top 8200, beam soffit 8800 -> 600 clear
    m.run('FLOWSEGMENT', 'Duct:Kitchen Exhaust 300x200', (25000, 3000, 8670), (25000, 8000, 8670), 300, 200)   # top 8770: 30 mm under beam B (clearance)
    m.write()
    return m

mep_file('Substation_MEP.ifc')
mep_file('Substation_MEP_rev2.ifc', rev2=True)
