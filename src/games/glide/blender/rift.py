"""Architecture and fractured lunar basalt for Moon Base. Z=0 is deck level."""
import math
import random

import bmesh
from math import cos, sin, tau

from common import (bake_ao, box, cylinder, from_bmesh, ico, join, lathe, paint_solid,
                    smooth, sphere, torus, tube)

PEARL = "#e8ecfa"
SLATE = "#354061"
INK = "#141d36"
GOLD = "#e79442"
ICE = "#45eaff"
HONEY = "#ffb95b"


class Assembly:
    def __init__(self):
        self.parts = []

    def add(self, mesh, color):
        self.parts.append(paint_solid(mesh, color))

    def shell(self, profile, color, slot="hull", segments=48):
        self.add(lathe(profile, segments, slot=slot), color)

    def rim(self, r, z, width, color, slot="glow"):
        self.add(torus(r, width, 64, 6, slot, loc=(0, 0, z)), color)

    def beam(self, points, radius, color, slot="gloss"):
        self.add(tube(points, radius, 6, slot=slot), color)

    def finish(self, name):
        obj = smooth(join(self.parts, name), 34)
        bake_ao(obj, 5, strength=0.68, samples=16)
        return obj


def polar(a, r, z):
    return (cos(a)*r, sin(a)*r, z)


def observatory():
    """Fluted central spindle with cantilevered viewing galleries and a split crown."""
    m = Assembly()
    m.shell([(35, 0), (32, 8), (18, 16), (13, 62), (9, 91), (3, 109)], INK)
    for z, r in ((7, 37), (23, 29), (57, 24), (65, 28), (83, 15)):
        m.shell([(r*.58, z-6), (r, z-1), (r, z), (r*.9, z+1), (r*.9, z+4),
                 (r, z+4.2), (r*.94, z+6), (r*.53, z+7)], PEARL)
        m.shell([(r*.92, z+.7), (r*.92, z+4)], INK)
        m.rim(r*.99, z-.7, .48, GOLD, "gloss")
        for i in range(32):
            a = tau*i/32
            m.add(box((.6, r*.137, 1.8), "window", polar(a, r*.92, z+2.4), (0, 0, a)),
                  HONEY if i%7 else SLATE)
    for i in range(8):
        a = tau*i/8
        points = [polar(a, r, z) for r, z in [(32, 0), (25, 18), (19, 36), (17, 53), (13, 78), (10, 99), (5, 121)]]
        m.beam(points, lambda t, _: 2.8*(1-t)+.36, PEARL)
        m.beam([polar(a, 20, 34), polar(a, 18, 52)], .55, ICE, "glow")
        m.beam([polar(a, 11, 94), polar(a, 5, 121)], .5, GOLD)
    m.shell([(5, 96), (2, 118), (.5, 141)], GOLD)
    m.rim(9, 105, .7, ICE)
    m.add(ico(1.6, 2, "glow", (0, 0, 141)), HONEY)
    return m.finish("observatory")


def wheel():
    """Segmented mass driver, centred at the origin in the XZ plane."""
    m = Assembly()
    for r, y, thickness, color, slot in [(120, 0, 4, SLATE, "hull"), (115, -2, .85, ICE, "glow"),
                                         (127, 0, 1.2, GOLD, "gloss"), (131, 0, .5, HONEY, "glow")]:
        m.add(torus(r, thickness, 160, 8, slot, rot=(math.pi/2, 0, 0), loc=(0, y, 0)), color)
    for i in range(48):
        a = i*tau/48
        rot = (0, -a, 0)
        def pos(r, y):
            return (r*cos(a), y, r*sin(a))
        if i%4 == 0:
            m.add(box((20, 15, 7), "hull", pos(122, 0), rot), PEARL)
            m.add(box((21, 8, 4), "gloss", pos(122, 0), rot), GOLD)
            m.add(box((14, 1, 2), "glow", pos(122, -7.6), rot), HONEY)
        else:
            m.add(box((7, 10, 14), "hull", pos(121, 0), rot), PEARL)
            m.add(box((3, 1, 11), "matte", pos(121, -5), rot), INK)
            m.add(box((.85, 1, 8), "glow", pos(121, -5.4), rot), ICE)
    return m.finish("wheel")


def foundation():
    """Underslung platform. Radial load-bearing ribs converge under a luminous rim."""
    m = Assembly()
    m.shell([(12, -66), (15, -33), (29, -16), (40, -11), (42, -6), (42, 0)], INK)
    m.shell([(39, -12), (43, -8), (43, -5), (40, -4)], PEARL)
    m.rim(42, -3, .65, ICE)
    m.rim(41, -.2, .6, GOLD, "gloss")
    for i in range(16):
        a = i*tau/16
        m.beam([polar(a, 13, -46), polar(a, 20, -22), polar(a, 40, -9)], 1.55, SLATE)
        m.add(box((3, 6, 5), "gloss", polar(a, 42, -7), (0, 0, a)), GOLD if i%4 == 0 else SLATE)
        m.add(box((.6, 4, 1.2), "window", polar(a, 43.6, -7), (0, 0, a)), HONEY)
    return m.finish("foundation")


def bridge():
    """One 24 m triangular truss span along +X with twin lit guide rails."""
    m = Assembly()
    m.add(box((24, 8, 2), "matte", (12, 0, -1)), SLATE)
    for side in (-1, 1):
        y = side*4
        m.beam([(0, y, 0), (24, y, 0)], .7, PEARL)
        m.beam([(0, y, 1), (24, y, 1)], .34, HONEY, "glow")
        m.beam([(0, y, -6), (24, y, -6)], .55, GOLD)
        for i in range(3):
            x = i*8
            m.beam([(x, y, -1), (x+4, y, -6), (x+8, y, -1)], .5, PEARL)
    return m.finish("bridge")


def conservatory():
    """Botanical ‘lantern’ with a spiral lattice and a miniature forest."""
    m = Assembly()
    m.shell([(26, 0), (34, 5), (34, 9), (32, 12)], SLATE)
    m.rim(34, 8, 1.1, "#58ffb4")
    m.rim(33, 11, 1, PEARL, "hull")
    m.add(sphere(32, "glass", loc=(0, 0, 20), scale=(1, 1, 1.14), segments=48, rings=24), "#60ffdc")
    for side in (-1, 1):
        for i in range(10):
            pts = []
            for j in range(17):
                t = -.24 + j*1.69/16
                pts.append(polar(i*tau/10 + side*t*.8, 32.25*cos(t), 20+36.75*sin(t)))
            m.beam(pts, .41, PEARL)
    m.rim(4, 56, 1, GOLD, "gloss")
    rng = random.Random(18)
    for i in range(48):
        a = i*2.4
        r = 26*(i/48)**.5
        h = (32-r*.71)*rng.uniform(.64, 1)
        m.add(cylinder(.6, h, 6, "matte", polar(a, r, 11)), "#543944")
        m.add(ico(5, 1, "leaf", polar(a, r, 11+h), scale=(1, 1, 1.55)),
              rng.choice(["#13a779", "#44d77b", "#aadf4b", "#069584"]))
    return m.finish("conservatory")


def escarpment():
    """A jointed basalt outcrop with a split crown and sharp, sloping strata."""
    rng = random.Random(927)
    bm = bmesh.new()
    for k in range(14):
        a = k*2.4
        r = .66*math.sqrt(k/13)
        x, y = cos(a)*r, sin(a)*r
        width = rng.uniform(.25, .51)
        top = 1-r*rng.uniform(.18, .75)
        prev = None
        facets = [rng.uniform(.78, 1.2) for _ in range(7)]
        for z, scale in [(0, 1.6), (.33, 1.12), (.69, 1), (.94, .88), (1, .59)]:
            row = []
            for i, facet in enumerate(facets):
                b = i*tau/7+a
                d = width*scale*facet*rng.uniform(.91, 1.09)
                row.append(bm.verts.new((x+d*cos(b)+.18*z, y+d*sin(b), top*z+cos(b)*.042*z)))
            if prev:
                for i in range(7):
                    bm.faces.new((prev[i-1], prev[i], row[i], row[i-1]))
            prev = row
        bm.faces.new(row)
    return from_bmesh("escarpment", bm, "basalt")


def highrise():
    """One staggered residential spire with a slant-cut roof and illuminated facade."""
    m = Assembly()
    rng = random.Random(38)
    m.shell([(9, 0), (8, 8), (8, 63), (6, 71), (2, 78)], INK, segments=8)
    for k in range(8):
        a = k*tau/8
        h = 64 + 9*cos(a)
        m.add(box((2, 2, h), "hull", polar(a, 8, h*.5), (0, 0, a)), PEARL)
        m.add(box((2.1, 2.1, 4), "gloss", polar(a, 8, h-2), (0, 0, a)), GOLD)
        m.add(box((.5, .5, 18), "glow", polar(a, 9.1, h-14), (0, 0, a)), ICE)
        for j in range(11):
            if rng.random() < .24:
                continue
            b = a+tau/16
            m.add(box((.45, 4, 1.6), "window", polar(b, 7.5, j*4.6+8), (0, 0, b)),
                  HONEY if rng.random() < .75 else "#ffdcb9")
    for z in (5, 23, 47):
        m.shell([(8, z-1), (10, z), (10, z+1), (8, z+2)], PEARL, segments=8)
    m.beam([(0, 0, 66), (0, 0, 92)], .46, GOLD)
    m.add(ico(.9, 1, "glow", (0, 0, 92)), "#ff5643")
    return m.finish("highrise")


def ice():
    """Prismatic ice growing from cracks in shaded cliffs."""
    m = Assembly()
    rng = random.Random(77)
    for k in range(9):
        a = k*2.4
        h = 1 if not k else rng.uniform(.25, .8)
        x = cos(a)*k*.032
        y = sin(a)*k*.032
        p = lathe([(.105, 0), (.103, h*.78), (.002, h)], 5, slot="frost")
        for v in p.data.vertices:
            v.co.x += x*(1+v.co.z*1.6)
            v.co.y += y*(1+v.co.z*1.6)
        m.add(p, rng.choice(["#64eafa", "#328aff", "#a4c9ff"]))
    return join(m.parts, "ice")
