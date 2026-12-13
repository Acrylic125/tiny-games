"""Moon Base props: the launch ship, orbital station, crater colony and lunar scenery.

Units are metres; every asset stands on z=0 at its origin unless noted. Sizes the game depends on (see
`levels/moon-base.ts`):
- ship: hull ±16 wide, y -62…+60 (nose +y), z -4.5…+7 (the game scales it ×2.4). A launch bay is cut into the tail:
  x ±BAY_HALF, y BAY_BACK…-62, deck top z=BAY_FLOOR, roof z=BAY_ROOF; the deck runs out to LIP, where the glider
  starts. Engine nacelles: x ±11, radius 3.8, y -64…-36, axis z=-2.2.
- station: wheel centred on the origin with radius 38 in XZ, solar wings out to x ±132.
- quarters: base radius 34, roof z=31.
- dome: wall radius 23, glass radius 22 sitting on z=6.5 (apex z=28.5). Module doors at angles 0/90/180/270°.
- module: cylinder along +x from 0 to 34, axis at z=7, radius 5.5.
- greenhouse: glass radius 17 on a 2 m base (apex z=19).
- reactor: core radius 7, z 0…17; radiator wings reach x ±17.
- walkway: one 20 m segment along +x, deck top at z=8, 3 m wide.
- pad: deck radius 22, top at PAD_DECK; legs reach z=-4 so the pad sits on uneven ground.
- rocket: base radius 9; body radius 3.4, tip at z=36.
- meteor, boulder: radius 1, scaled by the game.
- mast: lattice tower 34 m, dish at the top.
- solar: vertical tower, mast at the origin, blankets span x ±7.8, z 6.8…25.6, 26.5 m tall.
- hangar: 30 m wide, 15 m tall arch along y ±26, door at +y. dish: turret radius 5.6, ~30 m tall.
- container: 12 x 2.5 x 2.6 along x, `paint` slot tinted. lander: legs reach radius 5.6, ~11 m tall.
- lamp: 9 m post. tower: radius 7.6, 38 m with antenna. drill: platform 16 x 16, derrick 34 m, conveyor to x≈41.
- lift: anti-gravity emitter pad, ring radius 18.2, pylons at radius 20.6; the game draws a beam of radius 18.
"""

import math
import random
import sys

import bmesh
import bpy
from mathutils import Vector, noise

sys.path.append(__import__("os").path.dirname(__file__))
from common import (  # noqa: E402
    activate,
    bake_ao,
    box,
    cylinder,
    export,
    from_bmesh,
    hex_color,
    ico,
    join,
    lathe,
    mix,
    paint,
    paint_solid,
    reset,
    smooth,
    smoothstep,
    sphere,
    torus,
    tube,
)

OUT = sys.argv[sys.argv.index("--") + 1]
BAY_HALF = 4.5
BAY_BACK = -40.0
BAY_FLOOR = -3.0
BAY_ROOF = 2.6
LIP = (0.0, -63.5, BAY_FLOOR)
PAD_DECK = 9.0

WHITE = hex_color("#e3e5ea")
PANEL = hex_color("#c3c7cf")
STEEL = hex_color("#8d939c")
DARK = hex_color("#3c4048")
CHAR = hex_color("#22252b")
AMBER = hex_color("#ffa53a")
BLUE = hex_color("#3fb4ff")
WARM = hex_color("#ffd59a")
GLASS = hex_color("#a9d6ff")
ORANGE = hex_color("#e8762c")
YELLOW = hex_color("#f2c230")
REGOLITH = hex_color("#8e8a85")

TAU = math.tau


def painted(obj, color):
    if callable(color):
        return paint(obj, color)
    return paint_solid(obj, color)


def slab(points, z0, z1, name, slot="matte"):
    """Extrudes an (x, y) outline between heights z0 and z1."""
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, z0)) for x, y in points]
    hi = [bm.verts.new((x, y, z1)) for x, y in points]
    bm.faces.new(list(reversed(lo)))
    bm.faces.new(hi)
    n = len(points)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, slot)


def transformed(obj, rot, loc):
    obj.rotation_euler = rot
    obj.location = loc
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def bar(a, b, radius, slot="matte", sides=6):
    return tube([a, b], radius, sides, "bar", slot)


def finish(obj, distance, strength=0.75, ground=None, angle=40):
    smooth(obj, angle)
    bake_ao(obj, distance, strength=strength, ground=ground)
    return obj


# ---------------------------------------------------------------- ship


def ship_shape(s):
    """Hull plan-form factor 0…1 from tail (s=0) to nose (s=1)."""
    if s < 0.42:
        return 0.84 + 0.16 * s / 0.42
    u = (s - 0.42) / 0.58
    return max(1 - u * u, 0) ** 0.62


def ship_station(s):
    y = -62 + 122 * s
    f = ship_shape(s)
    u = max(0.0, (s - 0.42) / 0.58)
    return y, 16 * f, 6.5 * f, 4.5 * f, -1.4 * u * u


def ship_hull():
    bm = bmesh.new()
    around = 40
    rings = []
    steps = 64
    for i in range(steps):
        s = i / steps
        y, w, top, bot, zc = ship_station(s)
        ring = []
        for k in range(around):
            a = k / around * TAU
            c, sn = math.cos(a), math.sin(a)
            x = w * math.copysign(abs(c) ** (2 / 2.8), c)
            if sn >= 0:
                z = zc + top * abs(sn) ** (2 / 2.3)
            else:
                z = zc - bot * abs(sn) ** (2 / 4.5)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(around):
            k2 = (k + 1) % around
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    tip = bm.verts.new((0, 60, -1.4))
    for k in range(around):
        bm.faces.new((rings[-1][k], rings[-1][(k + 1) % around], tip))
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    hull = from_bmesh("hull", bm, "hull")
    # Open the launch bay through the tail.
    depth = -61 - BAY_BACK
    cutter = box((BAY_HALF * 2, depth + 4, BAY_ROOF - BAY_FLOOR), loc=(0, BAY_BACK - (depth + 4) / 2, (BAY_ROOF + BAY_FLOOR) / 2))
    mod = hull.modifiers.new("bay", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = cutter
    activate(hull)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter)

    def color(co, n, slot, f):
        if abs(co.x) < BAY_HALF + 0.01 and BAY_FLOOR - 0.01 < co.z < BAY_ROOF + 0.01 and co.y > -62.5:
            return CHAR
        if co.y < -61.5:
            return CHAR
        if n.z < -0.45:
            c = DARK
            # Belly plating in a darker checker.
            if (int((co.y + 100) / 7) + int((co.x + 100) / 5)) % 2:
                c = mix(c, CHAR, 0.4)
            return c
        c = mix(WHITE, PANEL, 0.5 + 0.5 * noise.noise(Vector((co.x * 0.05, co.y * 0.05, 3))))
        if (co.y + 100) % 6 < 0.22 or ((co.y + 100) % 18 < 9 and abs(co.x) % 4 < 0.12 and n.z > 0.6):
            c = mix(c, DARK, 0.55)
        # Dark flank stripe and a nose cap.
        if abs(co.z - 0.4) < 0.45 and abs(n.z) < 0.6:
            c = CHAR
        if co.y > 52:
            c = mix(c, CHAR, 0.85)
        return c

    return painted(hull, color)


def launch_bay():
    """Interior of the tail bay: a lit hangar the glider launches from, with its deck running out past the tail.
    Non-glowing parts use the `bay` slot: the game shades it without the prop rim light, which would wash out
    surfaces that are all seen edge-on from inside."""
    parts = []
    h, back, fl, roof = BAY_HALF, BAY_BACK, BAY_FLOOR, BAY_ROOF
    lip = LIP[1]
    length = back - lip
    mid_y = (back + lip) / 2
    height = roof - fl
    deck = mix(DARK, STEEL, 0.3)
    wall = mix(STEEL, PANEL, 0.25)
    # Deck plate, with seams across it and the yellow-and-black hazard band at the lip.
    parts.append(painted(box((h * 2, length, 0.5), "bay", loc=(0, mid_y, fl - 0.25)), deck))
    for k in range(1, int(length / 3)):
        parts.append(painted(box((h * 2 - 0.4, 0.08, 0.02), "bay", loc=(0, back - k * 3, fl + 0.01)), CHAR))
    for k in range(16):
        stripe = YELLOW if k % 2 else CHAR
        parts.append(painted(box((h * 2 / 16, 1.1, 0.03), "bay", loc=(-h + (k + 0.5) * h * 2 / 16, lip + 0.75, fl + 0.015)), stripe))
    # Chevrons point out of the bay.
    for k in range(4):
        y = back - 4 - k * 4.5
        for side in (-1, 1):
            parts.append(painted(box((0.28, 2.0, 0.03), "bay", loc=(side * 0.7, y + 0.55, fl + 0.02), rot=(0, 0, side * 0.62)), YELLOW))
    # Runway lights along both deck edges and across the lip.
    for side in (-1, 1):
        parts.append(painted(box((0.14, length - 1.5, 0.06), "glow", loc=(side * (h - 0.35), mid_y + 0.75, fl + 0.03)), BLUE))
    for k in range(13):
        parts.append(painted(box((0.16, 0.16, 0.08), "glow", loc=(-h + 0.4 + k * (h * 2 - 0.8) / 12, lip + 0.12, fl + 0.04)), AMBER))
    # Walls: dark plating with seams, deep structural ribs and a light line at shoulder height.
    for side in (-1, 1):
        parts.append(painted(box((0.12, length, height), "bay", loc=(side * (h - 0.06), mid_y, fl + height / 2)), wall))
        for k in range(1, 4):
            parts.append(painted(box((0.04, length, 0.06), "bay", loc=(side * (h - 0.13), mid_y, fl + k * height / 4)), CHAR))
        for k in range(int(length / 2) + 1):
            y = back - 1 - k * 2
            parts.append(painted(box((0.7, 0.35, height), "bay", loc=(side * (h - 0.4), y, fl + height / 2)), STEEL))
            # Small amber status lights on alternate ribs.
            if k % 2:
                parts.append(painted(box((0.06, 0.14, 0.14), "glow", loc=(side * (h - 0.76), y, fl + 3.4)), AMBER))
        parts.append(painted(box((0.06, length - 2, 0.12), "glow", loc=(side * (h - 0.8), mid_y, fl + 1.6)), BLUE))
    # Roof with warm light bars.
    parts.append(painted(box((h * 2, length, 0.12), "bay", loc=(0, mid_y, roof - 0.06)), DARK))
    for k in range(int(length / 4)):
        parts.append(painted(box((h * 1.4, 0.45, 0.08), "glow", loc=(0, back - 2 - k * 4, roof - 0.15)), WARM))
    # Back wall with a lit hangar door.
    parts.append(painted(box((h * 2, 0.2, height), "bay", loc=(0, back - 0.1, fl + height / 2)), STEEL))
    parts.append(painted(box((5, 0.1, 3.8), "bay", loc=(0, back - 0.22, fl + 1.9)), CHAR))
    for x, z, sx, sz in ((0, fl + 3.85, 5.2, 0.15), (-2.55, fl + 1.9, 0.15, 3.9), (2.55, fl + 1.9, 0.15, 3.9)):
        parts.append(painted(box((sx, 0.12, sz), "glow", loc=(x, back - 0.26, z)), BLUE))
    # A heavy hazard-striped frame around the mouth, with port (red) and starboard (green) marker lights.
    span = h * 2 + 1.4
    for k in range(14):
        stripe = YELLOW if k % 2 else CHAR
        parts.append(painted(box((span / 14, 0.9, 0.7), "bay", loc=(-span / 2 + (k + 0.5) * span / 14, -62.1, roof + 0.3)), stripe))
    for side in (-1, 1):
        for k in range(8):
            stripe = YELLOW if k % 2 else CHAR
            seg = (height + 1) / 8
            parts.append(painted(box((0.7, 0.9, seg), "bay", loc=(side * (h + 0.35), -62.1, fl - 0.5 + (k + 0.5) * seg)), stripe))
        marker = hex_color("#3dff7a") if side > 0 else hex_color("#ff3b3b")
        parts.append(painted(sphere(0.32, "glow", loc=(side * (h + 0.35), -62.6, roof + 0.3)), marker))
    return parts


def ship():
    parts = [ship_hull()]
    y, w, top, _, zc = ship_station(0.8)
    # Long cockpit canopy along the spine, and a glowing bay band on each flank.
    parts.append(painted(sphere(1, "window", loc=(0, 30, 5.2), scale=(5.2, 16, 2.6), segments=32, rings=16), BLUE))
    for side in (-1, 1):
        for i in range(5):
            yy = -14 + i * 7
            ww = ship_station((yy + 62) / 122)[1]
            parts.append(painted(box((0.6, 5.6, 1.6), "window", loc=(side * (ww - 0.15), yy, 1.6)), BLUE))
        # Swept wings with amber tip lights.
        pts = [(13, -4), (34, -40), (37, -46), (31, -50), (13, -44)]
        wing = slab([(side * x, y) for x, y in (pts if side > 0 else list(reversed(pts)))], -1.2, 0.0, "wing", "hull")
        parts.append(painted(wing, lambda co, n, s, f: DARK if n.z < -0.5 else (PANEL if abs(co.x) % 6 > 0.25 else DARK)))
        parts.append(painted(sphere(0.9, "glow", loc=(side * 35, -45, -0.6), scale=(1, 2.5, 0.7)), AMBER))
        # Engine nacelles with glowing exhausts.
        nac = cylinder(3.8, 28, 24, "hull", loc=(side * 11, -64, -2.2), rot=(-math.pi / 2, 0, 0), radius2=3.2)
        parts.append(painted(nac, lambda co, n, s, f: CHAR if co.y < -62 or (co.y + 100) % 5 < 0.3 else STEEL))
        parts.append(painted(cylinder(3.0, 0.4, 24, "glow", loc=(side * 11, -64.2, -2.2), rot=(-math.pi / 2, 0, 0)), hex_color("#ff8a3a")))
        parts.append(painted(torus(3.6, 0.35, 32, 8, "glow", loc=(side * 11, -63.6, -2.2), rot=(math.pi / 2, 0, 0)), AMBER))
        # Amber light panels along the belly, the ship's signature glow.
        for i in range(11):
            yy = -54 + i * 7
            s = (yy + 62) / 122
            _, ww, _, bot, zz = ship_station(s)
            parts.append(painted(box((2.2, 5.2, 0.3), "glow", loc=(side * ww * 0.58, yy, zz - bot * 0.97)), AMBER))
        # Hanging probes, like instrument booms lowered under the hull.
        parts.append(painted(bar((side * 7, -30, -4), (side * 7, -30, -20), 0.3, "gloss"), STEEL))
        parts.append(painted(sphere(1, "hull", loc=(side * 7, -30, -21.5), scale=(1.1, 1.1, 2.2)), PANEL))
        parts.append(painted(sphere(0.45, "glow", loc=(side * 7, -30, -23.8)), AMBER))
        # Top antennas.
        parts.append(painted(bar((side * 3, -40, 5), (side * 3, -42, 13), 0.18, "gloss"), STEEL))
    parts.append(painted(bar((0, -48, 4), (0, -52, 15), 0.22, "gloss"), STEEL))
    parts.append(painted(sphere(0.4, "glow", loc=(0, -52, 15.2)), hex_color("#ff3b3b")))
    # Central belly glow.
    parts.append(painted(cylinder(4.5, 0.4, 32, "glow", loc=(0, 6, -4.9)), BLUE))
    parts += launch_bay()
    obj = join(parts, "ship")
    return finish(obj, 6, strength=0.65)


# ---------------------------------------------------------------- base


def panels(base, line, spacing, width=0.12):
    a, b = hex_color(base) if isinstance(base, str) else base, hex_color(line) if isinstance(line, str) else line

    def fn(co, n, slot, f):
        if co.z % spacing < width or math.atan2(co.y, co.x) % (TAU / 16) < 0.012:
            return b
        return a

    return fn


def dome():
    parts = []
    parts.append(painted(cylinder(28, 1.5, 64, "matte"), hex_color("#7f8185")))
    wall = cylinder(23, 5, 64, "matte", loc=(0, 0, 1.5), cap=False)
    parts.append(painted(wall, lambda co, n, s, f: WARM if 3.3 < co.z < 4.3 and (math.atan2(co.y, co.x) % (TAU / 32)) > 0.06 else WHITE))
    parts.append(painted(cylinder(23.4, 0.5, 64, "gloss", loc=(0, 0, 6.2)), PANEL))
    glass = sphere(22, "glass", loc=(0, 0, 6.5), segments=48, rings=24)
    for v in glass.data.vertices:
        if v.co.z < 6.5:
            v.co.z = 6.5
    parts.append(painted(glass, GLASS))
    # Geodesic-looking frame: meridians and parallels.
    for k in range(16):
        a = k / 16 * TAU
        pts = [(math.cos(a) * 22.1 * math.cos(t), math.sin(a) * 22.1 * math.cos(t), 6.5 + 22.1 * math.sin(t)) for t in (i / 12 * math.pi / 2 for i in range(13))]
        parts.append(painted(tube(pts, 0.22, 6, "rib", "gloss", caps=False), hex_color("#eef0f4")))
    for t in (0.35, 0.75, 1.15):
        r = 22.1 * math.cos(t)
        parts.append(painted(torus(r, 0.2, 48, 6, "gloss", loc=(0, 0, 6.5 + 22.1 * math.sin(t))), hex_color("#eef0f4")))
    # Inside: a central tower with lit floors, ringed by terraces.
    parts.append(painted(cylinder(6, 18, 24, "matte", loc=(0, 0, 1.5)), lambda co, n, s, f: WARM if co.z % 4 < 1.2 and n.z < 0.5 else WHITE))
    for i, (r, z) in enumerate(((15, 6), (11, 10), (8, 14))):
        parts.append(painted(cylinder(r, 0.6, 40, "matte", loc=(0, 0, z)), PANEL))
        for k in range(10):
            a = k / 10 * TAU + i
            parts.append(painted(sphere(0.5, "glow", loc=(math.cos(a) * (r - 1), math.sin(a) * (r - 1), z + 1)), WARM))
    parts.append(painted(cylinder(1.6, 3, 16, "gloss", loc=(0, 0, 27.6)), PANEL))
    parts.append(painted(bar((0, 0, 30), (0, 0, 36), 0.15, "gloss"), STEEL))
    parts.append(painted(sphere(0.5, "glow", loc=(0, 0, 36.2)), hex_color("#ff3b3b")))
    # Door frames where the modules dock.
    for k in range(4):
        a = k / 4 * TAU
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(painted(box((2, 7, 7.5), "matte", loc=tuple(d * 23 + Vector((0, 0, 4.5))), rot=(0, 0, a)), PANEL))
    obj = join(parts, "dome")
    return finish(obj, 5, ground=0)


def module():
    parts = []
    body = cylinder(5.5, 34, 32, "matte", loc=(0, 0, 7), rot=(0, math.pi / 2, 0), cap=False)

    def color(co, n, s, f):
        if n.z > 0.75:
            # Solar skin along the top.
            return hex_color("#2a3858") if (co.x % 2.2) > 0.12 else PANEL
        return WHITE if (co.x % 4.25) > 0.18 else PANEL

    parts.append(painted(body, color))
    for i in range(9):
        parts.append(painted(torus(5.6, 0.22, 32, 6, "gloss", loc=(i * 4.25, 0, 7), rot=(0, math.pi / 2, 0)), PANEL))
    cap = sphere(5.5, "matte", loc=(34, 0, 7), scale=(0.55, 1, 1), segments=32, rings=16)
    parts.append(painted(cap, WHITE))
    parts.append(painted(cylinder(2.2, 1.2, 20, "gloss", loc=(36.6, 0, 7), rot=(0, math.pi / 2, 0)), STEEL))
    parts.append(painted(cylinder(6.2, 1.6, 32, "matte", loc=(-0.6, 0, 7), rot=(0, math.pi / 2, 0)), PANEL))
    for side in (-1, 1):
        for i in range(6):
            parts.append(painted(box((3.2, 0.4, 1.1), "window", loc=(4 + i * 5, side * 5.35, 7.6)), WARM))
    for x in (6, 17, 28):
        for side in (-1, 1):
            parts.append(painted(bar((x, side * 3.2, 3), (x, side * 4.5, -0.5), 0.35, "gloss"), STEEL))
            parts.append(painted(cylinder(1, 0.4, 12, "matte", loc=(x, side * 4.6, -0.4)), DARK))
        parts.append(painted(box((1.2, 7, 1), "matte", loc=(x, 0, 2.6)), STEEL))
    obj = join(parts, "module")
    return finish(obj, 4, ground=0)


def greenhouse():
    parts = []
    parts.append(painted(cylinder(17.6, 2, 48, "matte"), PANEL))
    glass = sphere(17, "glass", loc=(0, 0, 2), segments=40, rings=20)
    for v in glass.data.vertices:
        if v.co.z < 2:
            v.co.z = 2
    parts.append(painted(glass, hex_color("#c8f0d8")))
    for k in range(12):
        a = k / 12 * TAU
        pts = [(math.cos(a) * 17.1 * math.cos(t), math.sin(a) * 17.1 * math.cos(t), 2 + 17.1 * math.sin(t)) for t in (i / 10 * math.pi / 2 for i in range(11))]
        parts.append(painted(tube(pts, 0.18, 6, "rib", "gloss", caps=False), hex_color("#eef0f4")))
    for t in (0.28, 0.64, 1.02, 1.34):
        parts.append(painted(torus(17.1 * math.cos(t), 0.13, 48, 6, "gloss", loc=(0, 0, 2 + 17.1*math.sin(t))), WHITE))
    parts.append(painted(torus(17.5, 0.22, 64, 6, "glow", loc=(0, 0, 1.6)), hex_color("#52ebad")))
    # Terraced beds of crops under grow lights.
    rnd = random.Random(4)
    greens = [hex_color(c) for c in ("#3f8f3a", "#5aaa3c", "#2f7a46", "#7cbf4a")]
    for row in range(-3, 4):
        y = row * 3.6
        half = math.sqrt(max(15 ** 2 - y * y, 0)) - 1.5
        if half < 2:
            continue
        parts.append(painted(box((half * 2, 1.6, 1.0), "matte", loc=(0, y, 2.5)), hex_color("#5b4632")))
        x = -half + 1
        while x < half - 1:
            h = 0.8 + rnd.random() * 1.1
            parts.append(painted(sphere(0.9, "matte", loc=(x, y, 3 + h * 0.5), scale=(1, 0.8, h), segments=8, rings=6), rnd.choice(greens)))
            x += 1.6 + rnd.random() * 0.5
        parts.append(painted(box((half * 2, 0.3, 0.2), "glow", loc=(0, y, 7.5 - abs(row) * 0.6)), hex_color("#b2ffd3")))
    parts.append(painted(box((3, 2.2, 3.4), "matte", loc=(17.6, 0, 1.7)), WHITE))
    obj = join(parts, "greenhouse")
    return finish(obj, 4, ground=0)


def reactor():
    parts = []
    parts.append(painted(cylinder(12, 1.5, 48, "matte"), lambda co, n, s, f: YELLOW if n.z < 0.5 and (math.atan2(co.y, co.x) * 8) % 2 < 1 else hex_color("#6f7277")))
    parts.append(painted(cylinder(7, 14, 40, "matte", loc=(0, 0, 1.5)), panels("#d8dade", "#9aa0a8", 2.5)))
    parts.append(painted(sphere(7, "matte", loc=(0, 0, 15.5), scale=(1, 1, 0.45), segments=40, rings=12), WHITE))
    parts.append(painted(torus(7.15, 0.45, 48, 8, "glow", loc=(0, 0, 11)), hex_color("#59e8ff")))
    parts.append(painted(torus(7.15, 0.3, 48, 8, "glow", loc=(0, 0, 6)), hex_color("#59e8ff")))
    for k in range(8):
        a = k / 8 * TAU + 0.2
        d = Vector((math.cos(a), math.sin(a), 0))
        parts.append(painted(box((3.2, 0.4, 12), "matte", loc=tuple(d * 8.4 + Vector((0, 0, 7.5))), rot=(0, 0, a)), PANEL))
    # Radiator wings on struts, like the fins beside the reference reactor.
    for side in (-1, 1):
        parts.append(painted(bar((side * 7, 0, 8), (side * 11, 0, 9), 0.4, "gloss"), STEEL))
        fin = box((10, 0.4, 14), "gloss", loc=(side * 13.5, 0, 10))
        parts.append(painted(fin, lambda co, n, s, f: WHITE if (co.x % 1.6) > 0.15 else PANEL))
    obj = join(parts, "reactor")
    return finish(obj, 4, ground=0)


def solar():
    """Vertical solar tower (for a low polar sun): two cell blankets hanging from a boom on a 26 m mast."""
    parts = []
    gold = hex_color("#c9a24a")
    cell = hex_color("#1a2b5c")
    parts.append(painted(cylinder(0.35, 26.5, 12, "gloss"), STEEL))
    for k in range(3):
        a = k / 3 * TAU
        foot = (math.cos(a) * 3.2, math.sin(a) * 3.2, 0)
        parts.append(painted(bar(foot, (0, 0, 4.5), 0.16, "gloss"), STEEL))
        parts.append(painted(cylinder(0.5, 0.25, 10, "matte", loc=foot), DARK))
    parts.append(painted(box((16.2, 0.3, 0.35), "gloss", loc=(0, 0, 25.6)), STEEL))
    parts.append(painted(box((16.2, 0.25, 0.25), "gloss", loc=(0, 0, 6.6)), STEEL))
    for side in (-1, 1):
        cx = side * 4.1
        parts.append(painted(box((7.4, 0.1, 18.6), "matte", loc=(cx, 0, 16.1)), CHAR))
        # Cells as separate tiles over the backing so the grid shows between them, on both faces.
        for i in range(4):
            for j in range(12):
                x = cx - 2.7 + i * 1.8
                z = 7.4 + j * 1.5
                for face in (-1, 1):
                    parts.append(painted(box((1.65, 0.05, 1.36), "solar", loc=(x, face * 0.07, z)), cell))
        # Gold frame around each blanket.
        for x, z, sx, sz in ((cx, 25.35, 7.6, 0.18), (cx, 6.85, 7.6, 0.18), (cx - 3.75, 16.1, 0.16, 18.6), (cx + 3.75, 16.1, 0.16, 18.6)):
            parts.append(painted(box((sx, 0.2, sz), "gloss", loc=(x, 0, z)), gold))
    parts.append(painted(sphere(0.35, "glow", loc=(0, 0, 26.9)), hex_color("#ff3b3b")))
    obj = join(parts, "solar")
    return finish(obj, 3, ground=0)


def walkway():
    parts = []
    parts.append(painted(box((20, 3, 0.5), "matte", loc=(10, 0, 7.75)), STEEL))
    for side in (-1, 1):
        parts.append(painted(box((20, 0.2, 0.04), "matte", loc=(10, side * 1.2, 8.02)), YELLOW))
        parts.append(painted(box((20, 0.12, 0.12), "gloss", loc=(10, side * 1.45, 9.1)), PANEL))
        for x in range(0, 21, 4):
            parts.append(painted(box((0.12, 0.12, 1.2), "gloss", loc=(x, side * 1.45, 8.5)), PANEL))
        for x in (3, 17):
            parts.append(painted(bar((x, side * 1.2, 7.5), (x, side * 2.6, -4), 0.28, "gloss"), DARK))
        parts.append(painted(bar((3, side * 1.4, 7.4), (17, side * 1.4, 2), 0.14, "gloss"), DARK))
        parts.append(painted(bar((17, side * 1.4, 7.4), (3, side * 1.4, 2), 0.14, "gloss"), DARK))
    obj = join(parts, "walkway")
    return finish(obj, 3, ground=0)


def pad():
    parts = []
    for k in range(8):
        a = k / 8 * TAU
        parts.append(painted(cylinder(0.9, PAD_DECK + 3.5, 12, "matte", loc=(math.cos(a) * 15, math.sin(a) * 15, -4)), DARK))
        parts.append(painted(bar((math.cos(a) * 15, math.sin(a) * 15, 0), (math.cos(a + TAU / 8) * 15, math.sin(a + TAU / 8) * 15, PAD_DECK - 2), 0.25, "gloss"), STEEL))
    parts.append(painted(cylinder(6, PAD_DECK + 3, 24, "matte", loc=(0, 0, -4)), DARK))

    # Concentric rings at the paint boundaries; each face is painted by its centre so bands stay crisp.
    top = PAD_DECK
    profile = [(22, top - 1)] + [(r, top) for r in (22, 20.5, 19.5, 14, 8.5, 7.5, 3, 0.01)]
    deck_obj = lathe(profile, 48, "deck", "matte", close_bottom=True)
    polys = deck_obj.data.polygons

    def deck(co, n, s, f):
        c = polys[f].center
        r = math.hypot(c.x, c.y)
        if n.z < 0.5:
            return STEEL
        if r > 20.5:
            return YELLOW if (math.atan2(c.y, c.x) * 12 / math.pi) % 2 < 1 else CHAR
        if r > 19.5 or 7.5 < r < 8.5:
            return hex_color("#f2f2f0")
        if r < 3:
            return YELLOW
        return hex_color("#5a5d63") if r > 8.5 else hex_color("#45484d")

    parts.append(painted(deck_obj, deck))
    # Approach chevrons on both sides of the centre.
    for side in (-1, 1):
        for i in range(3):
            y = side * (11 + i * 2.6)
            for dx in (-1, 1):
                parts.append(painted(box((2.4, 0.7, 0.05), "matte", loc=(dx * 1.0, y + side * 0.6, top + 0.03), rot=(0, 0, dx * side * 0.6)), YELLOW))
    for k in range(24):
        a = k / 24 * TAU
        parts.append(painted(cylinder(0.45, 0.35, 8, "glow", loc=(math.cos(a) * 21.3, math.sin(a) * 21.3, PAD_DECK)), hex_color("#7dff9a") if k % 2 else AMBER))
    for k in range(4):
        a = k / 4 * TAU + TAU / 8
        parts.append(painted(cylinder(0.5, 0.25, 12, "glow", loc=(math.cos(a) * 8, math.sin(a) * 8, PAD_DECK)), hex_color("#7dff9a")))
    # Access ramp down the far side, and two flood-light masts.
    parts.append(painted(box((4, 18, 0.6), "matte", loc=(0, -29, PAD_DECK / 2 - 0.4), rot=(math.atan2(PAD_DECK, 18), 0, 0)), STEEL))
    for side in (-1, 1):
        parts.append(painted(cylinder(0.35, 14, 8, "gloss", loc=(side * 24, -6, 0)), STEEL))
        parts.append(painted(box((2.2, 0.8, 1), "glow", loc=(side * 24, -5.6, 14)), hex_color("#fff3d6")))
    obj = join(parts, "pad")
    return finish(obj, 4, ground=0)


def rocket():
    parts = []
    parts.append(painted(cylinder(9, 2, 40, "matte"), lambda co, n, s, f: YELLOW if n.z < 0.5 and (math.atan2(co.y, co.x) * 10 / math.pi) % 2 < 1 else hex_color("#5f6267")))
    profile = [(2.4, 5), (3.4, 6.5), (3.4, 26), (3.2, 28.5), (2.6, 31.5), (1.6, 34), (0.6, 35.6), (0.05, 36)]
    body = lathe(profile, 32, "rocket_body", "gloss")

    def color(co, n, s, f):
        if 14 < co.z < 15.2 or 24.5 < co.z < 25.5:
            return ORANGE
        if co.z > 34.4:
            return CHAR
        return WHITE

    parts.append(painted(body, color))
    parts.append(painted(lathe([(1.6, 2), (2.8, 2.4), (2.4, 5.2), (1.4, 5.6)], 24, "bell", "matte", close_top=False, close_bottom=False), CHAR))
    for k in range(4):
        a = k / 4 * TAU + TAU / 8
        fin = slab([(0, 0), (4.5, -0.2), (4.2, 1.2), (0, 6)], -0.2, 0.2, "fin", "gloss")
        parts.append(painted(transformed(fin, (math.pi / 2, 0, a), (math.cos(a) * 3, math.sin(a) * 3, 6)), ORANGE))
    for k in range(3):
        a = k / 3 * TAU
        parts.append(painted(sphere(0.55, "window", loc=(math.cos(a) * 3.15, math.sin(a) * 3.15, 29), scale=(0.4, 1, 1)), BLUE))
    # Service tower with an access arm.
    for dx in (-1, 1):
        for dy in (-1, 1):
            parts.append(painted(bar((7 + dx, dy, 0), (7 + dx, dy, 30), 0.18, "gloss"), ORANGE))
    for z in range(2, 31, 4):
        parts.append(painted(box((2.2, 2.2, 0.2), "gloss", loc=(7, 0, z)), ORANGE))
    parts.append(painted(box((3.6, 1.2, 0.5), "gloss", loc=(4.8, 0, 27)), STEEL))
    obj = join(parts, "rocket")
    return finish(obj, 4, ground=0)


def rover():
    parts = []

    def body_col(co, n, s, f):
        if abs(co.z - 1.9) < 0.18 and abs(n.z) < 0.5:
            return ORANGE
        return WHITE

    parts.append(painted(box((5, 2.6, 1.3), "matte", loc=(0, 0, 1.9)), body_col))
    parts.append(painted(box((1.8, 2.4, 1.1), "matte", loc=(1.6, 0, 3.0)), WHITE))
    parts.append(painted(box((0.1, 2.0, 0.7), "window", loc=(2.52, 0, 3.05)), BLUE))
    for x in (-1.8, 0, 1.8):
        for side in (-1, 1):
            parts.append(painted(cylinder(0.75, 0.6, 16, "matte", loc=(x, side * 1.3, 0.75), rot=(math.pi / 2, 0, 0)), CHAR))
    parts.append(painted(box((2.4, 2.8, 0.1), "solar", loc=(-1.2, 0, 2.65)), hex_color("#1b2a55")))
    parts.append(painted(bar((-2, 1, 2.6), (-2, 1, 4.4), 0.06, "gloss"), STEEL))
    parts.append(painted(sphere(0.45, "gloss", loc=(-2, 1, 4.5), scale=(1, 1, 0.35)), WHITE))
    obj = join(parts, "rover")
    return finish(obj, 1.2, ground=0)


def astronaut():
    parts = []
    suit = hex_color("#f0f0ec")
    parts.append(painted(sphere(0.32, "matte", loc=(0, 0, 1.2), scale=(1, 0.8, 1.35), segments=16, rings=10), suit))
    parts.append(painted(sphere(0.24, "matte", loc=(0, 0, 1.75), segments=16, rings=10), suit))
    parts.append(painted(sphere(0.17, "gloss", loc=(0, 0.1, 1.76), scale=(1, 0.7, 0.8), segments=16, rings=10), hex_color("#d4a02a")))
    parts.append(painted(box((0.46, 0.26, 0.6), "matte", loc=(0, -0.3, 1.3)), PANEL))
    for side in (-1, 1):
        parts.append(painted(tube([(side * 0.14, 0, 0.85), (side * 0.15, 0.02, 0.45), (side * 0.15, 0, 0.05)], 0.1, 8, "leg", "matte"), suit))
        parts.append(painted(tube([(side * 0.3, 0, 1.45), (side * 0.38, 0.08, 1.1), (side * 0.36, 0.14, 0.85)], 0.08, 8, "arm", "matte"), suit))
    obj = join(parts, "astronaut")
    return finish(obj, 0.4, ground=0)


def tanks():
    parts = []
    for i, y in enumerate((-3.2, 0, 3.2)):
        parts.append(painted(cylinder(1.4, 9, 16, "gloss", loc=(-4.5, y, 2.2), rot=(0, math.pi / 2, 0)), WHITE if i != 1 else ORANGE))
        for x in (-4.6, 4.6):
            parts.append(painted(sphere(1.4, "gloss", loc=(x, y, 2.2), scale=(0.5, 1, 1), segments=16, rings=8), WHITE if i != 1 else ORANGE))
    for x in (-3, 3):
        parts.append(painted(box((0.6, 8.6, 1.4), "matte", loc=(x, 0, 0.7)), DARK))
    obj = join(parts, "tanks")
    return finish(obj, 2, ground=0)


def mast():
    parts = []
    for k in range(4):
        a = k / 4 * TAU + TAU / 8
        parts.append(painted(bar((math.cos(a) * 3, math.sin(a) * 3, 0), (math.cos(a) * 0.8, math.sin(a) * 0.8, 32), 0.15, "gloss"), PANEL))
    for z in range(2, 32, 4):
        r = 3 - 2.2 * z / 32
        parts.append(painted(torus(r * 1.0, 0.08, 4, 4, "gloss", loc=(0, 0, z), rot=(0, 0, TAU / 8)), PANEL))
    dish = lathe([(0.3, 0), (1.5, 0.15), (3, 0.6), (4.2, 1.3), (4.3, 1.45)], 32, "dish", "gloss", close_top=False)
    parts.append(painted(transformed(dish, (math.radians(55), 0, 0), (0, -0.6, 32)), WHITE))
    parts.append(painted(sphere(0.4, "glow", loc=(0, 0, 34.5)), hex_color("#ff3b3b")))
    parts.append(painted(cylinder(3.6, 0.6, 16, "matte"), DARK))
    obj = join(parts, "mast")
    return finish(obj, 3, ground=0)


# ---------------------------------------------------------------- scenery


def lift():
    """Anti-gravity lift emitter: a 20 m pad with a glowing ring and six pylons. The game draws the beam above it."""
    rnd = random.Random(9)
    teal = hex_color("#5ff2d6")
    profile = [(0, 1.6), (5, 1.6), (6, 1.2), (18.8, 1.2), (20, 0.6), (21, -3), (0, -3)]
    pad = lathe(list(reversed(profile)), 72, "lift", "matte")

    def color(co, n, s, f):
        r = math.hypot(co.x, co.y)
        if r > 19.6:
            return mix(DARK, REGOLITH, 0.4)
        # Hazard band inside the rim, then plated rings.
        if 16.6 < r < 17.6:
            return YELLOW if int((math.atan2(co.y, co.x) + TAU) / TAU * 48) % 2 else CHAR
        return mix(DARK, STEEL, 0.25 + 0.2 * (int(r / 2.2) % 2))

    parts = [painted(pad, color)]
    parts.append(painted(torus(18.2, 0.45, 96, 10, "glow", loc=(0, 0, 1.25)), teal))
    parts.append(painted(torus(5.6, 0.3, 48, 8, "glow", loc=(0, 0, 1.65)), teal))
    parts.append(painted(cylinder(5.1, 0.3, 48, "gloss", loc=(0, 0, 1.5)), CHAR))
    for k in range(6):
        a = k / 6 * TAU + rnd.random() * 0.05
        x, y = math.cos(a) * 20.6, math.sin(a) * 20.6
        pylon = box((1.4, 1.4, 7), "gloss", loc=(0, 0, 3.5))
        transformed(pylon, (0, -0.18, a), (x, y, -1))
        parts.append(painted(pylon, lambda co, n, s, f: CHAR if co.z < 1.5 else STEEL))
        tip = Vector((math.cos(a) * 19.4, math.sin(a) * 19.4, 5.6))
        parts.append(painted(sphere(0.55, "glow", loc=tuple(tip)), teal))
    obj = join(parts, "lift")
    return finish(obj, 4, ground=-0.5)


def rock(name, seed, crust):
    obj = ico(1, 5 if crust else 4, "meteor" if crust else "matte")
    rnd = random.Random(seed)
    off = Vector((rnd.random() * 50, rnd.random() * 50, rnd.random() * 50))

    def shape(co):
        d = co.normalized()
        k = 1 + 0.28 * noise.fractal(d * 1.3 + off, 1.0, 2.0, 4) + 0.08 * noise.noise(d * 4 + off)
        return d * k

    for v in obj.data.vertices:
        v.co = shape(v.co)
    if crust:
        # Molten cracks along a noise contour, painted per vertex so they stay thin and smooth; the game's
        # `meteor` material makes the orange glow.
        def color(co, n, s, f):
            crack = abs(noise.noise(co.normalized() * 2.6 + off))
            rock_col = mix(hex_color("#3a3532"), hex_color("#5c534c"), 0.5 + noise.noise(co * 3 + off))
            return mix(hex_color("#ff6a1f"), rock_col, smoothstep(0.02, 0.06, crack))

        painted(obj, color)
    else:
        for v in obj.data.vertices:
            if v.co.z < -0.35:
                v.co.z = -0.35 + (v.co.z + 0.35) * 0.2
        painted(obj, lambda co, n, s, f: mix(hex_color("#6f6b66"), hex_color("#a29d96"), 0.5 + 0.8 * noise.noise(co * 2.5 + off)))
    obj.name = name
    obj.data.name = name
    smooth(obj, 50)
    bake_ao(obj, 0.8, strength=0.6, ground=-0.35 if not crust else None)
    return obj


# ---------------------------------------------------------------- base expansion


def arch(radius, length, sides=24, name="arch", slot="matte"):
    """Half-cylinder shell along y (from -length/2 to +length/2), open at both ends, normals out."""
    bm = bmesh.new()
    rows = []
    for end in (-1, 1):
        rows.append([bm.verts.new((radius * math.cos(math.pi * k / sides), end * length / 2, radius * math.sin(math.pi * k / sides))) for k in range(sides + 1)])
    for k in range(sides):
        f = bm.faces.new((rows[0][k], rows[0][k + 1], rows[1][k + 1], rows[1][k]))
        f.normal_update()
        c = f.calc_center_median()
        # An open surface has no inside for recalc_face_normals to find, so point each face away from the axis.
        if f.normal.dot(Vector((c.x, 0, c.z))) < 0:
            f.normal_flip()
    return from_bmesh(name, bm, slot)


def hangar():
    """Arched hangar 30 m wide, 15 m tall, 52 m long along y; the open door faces +y with a lit interior."""
    parts = []
    outer = arch(15, 52, 32, "hangar", "matte")

    def shell(co, n, s, f):
        c = mix(WHITE, PANEL, 0.4 + 0.4 * noise.noise(Vector((co.x * 0.1, co.y * 0.1, 7))))
        if (co.y + 100) % 6.5 < 0.35:
            c = mix(c, DARK, 0.6)
        if co.z < 2:
            c = mix(DARK, STEEL, 0.3)
        return c

    parts.append(painted(outer, shell))
    inner = arch(14.4, 51.4, 32, "hangar_in", "bay")
    for poly in inner.data.polygons:
        poly.flip()
    parts.append(painted(inner, mix(DARK, STEEL, 0.4)))
    # Back wall and the door frame (the space between the two shells at the front).
    back = lathe([(0, 0), (15, 0)], 32, "back", "matte", close_top=False, close_bottom=False)
    parts.append(painted(transformed(back, (math.pi / 2, 0, 0), (0, -26, 0)), PANEL))
    for k in range(12):
        a0 = math.pi * k / 12
        a1 = math.pi * (k + 1) / 12
        stripe = YELLOW if k % 2 else CHAR
        pts = [(15.6 * math.cos(a0), 15.6 * math.sin(a0)), (15.6 * math.cos(a1), 15.6 * math.sin(a1)), (14.2 * math.cos(a1), 14.2 * math.sin(a1)), (14.2 * math.cos(a0), 14.2 * math.sin(a0))]
        seg = slab(pts, 0, 1.2, "frame", "bay")
        parts.append(painted(transformed(seg, (math.pi / 2, 0, 0), (0, 26.6, 0)), stripe))
    # Outer ribs.
    for k in range(9):
        y = -24 + k * 6
        parts.append(painted(torus(15.25, 0.35, 48, 6, "gloss", loc=(0, y, 0), rot=(math.pi / 2, 0, 0), scale=(1, 1, 1)), STEEL))
    # Floor, ceiling light bars and parked cargo inside.
    parts.append(painted(box((28, 51, 0.3), "bay", loc=(0, 0, 0.15)), mix(DARK, STEEL, 0.3)))
    for k in range(7):
        y = -22 + k * 7
        for a in (0.62, 1.57, 2.52):
            parts.append(painted(box((1.4, 4, 0.25), "glow", loc=(13.9 * math.cos(a), y, 13.9 * math.sin(a)), rot=(0, -(math.pi / 2 - a), 0)), WARM))
    for x, y in ((-8, -14), (-8, -8), (9, -18), (7, 4)):
        parts.append(painted(box((4, 5, 3), "bay", loc=(x, y, 1.8)), mix(ORANGE, STEEL, 0.3)))
    # Side window strips glowing at shoulder height.
    for side in (-1, 1):
        a = math.radians(30)
        parts.append(painted(box((0.2, 44, 1.0), "window", loc=(side * 15.05 * math.cos(a), 0, 15.05 * math.sin(a)), rot=(0, side * (math.pi / 2 - a), 0)), WARM))
    obj = join(parts, "hangar")
    return finish(obj, 6, strength=0.6, ground=0)


def dish():
    """Radio telescope: 26 m dish on a yoke over a turret; total height ~30 m."""
    parts = []
    parts.append(painted(cylinder(5, 6, 24, "matte"), PANEL))
    parts.append(painted(cylinder(5.6, 0.8, 24, "gloss", loc=(0, 0, 6)), STEEL))
    for side in (-1, 1):
        parts.append(painted(box((1.2, 3, 10), "gloss", loc=(side * 6, 0, 11)), STEEL))
    parts.append(painted(box((13, 2.4, 1.4), "gloss", loc=(0, 0, 6.8)), STEEL))
    prof = [(0, 0)]
    for k in range(1, 13):
        r = 13 * k / 12
        prof.append((r, r * r / 42))
    bowl = lathe(prof, 48, "dish", "gloss", close_top=False, close_bottom=False)
    back = lathe([(r, z - 0.35) for r, z in prof], 48, "dish_back", "matte", close_top=False, close_bottom=False)
    for poly in back.data.polygons:
        poly.flip()

    def panels_fn(co, n, s, f):
        r = math.hypot(co.x, co.y)
        a = math.atan2(co.y, co.x)
        c = WHITE
        if r % 2.6 < 0.12 or (a * 24 / TAU) % 1 < 0.04:
            c = mix(WHITE, STEEL, 0.6)
        return c

    painted(bowl, panels_fn)
    painted(back, PANEL)
    tilt = math.radians(38)
    dish_parts = [bowl, back]
    for k in range(4):
        a = k / 4 * TAU + 0.4
        dish_parts.append(painted(bar((math.cos(a) * 12, math.sin(a) * 12, 3.6), (0, 0, 11), 0.14, "gloss"), STEEL))
    dish_parts.append(painted(cylinder(0.9, 2, 12, "gloss", loc=(0, 0, 10.5)), STEEL))
    dish_parts.append(painted(sphere(0.4, "glow", loc=(0, 0, 12.6)), hex_color("#ff3b3b")))
    d = join(dish_parts, "dish_head")
    transformed(d, (tilt, 0, 0), (0, 0, 13))
    parts.append(d)
    obj = join(parts, "dish")
    return finish(obj, 5, strength=0.55, ground=0)


def container():
    """Cargo container 12 x 2.5 x 2.6 m along x. The `paint` slot is tinted per instance by the game."""
    parts = [painted(box((12, 2.5, 2.6), "paint", loc=(0, 0, 1.3)), hex_color("#e4e6ea"))]
    for k in range(25):
        x = -5.8 + k * 0.48
        for side in (-1, 1):
            parts.append(painted(box((0.16, 0.08, 2.2), "paint", loc=(x, side * 1.28, 1.3)), hex_color("#c9ccd2")))
    for x in (-6.02, 6.02):
        parts.append(painted(box((0.12, 2.6, 2.7), "gloss", loc=(x, 0, 1.33)), DARK))
    for x in (-6, 6):
        for y in (-1.25, 1.25):
            parts.append(painted(box((0.3, 0.3, 2.7), "gloss", loc=(x, y, 1.35)), DARK))
    obj = join(parts, "container")
    return finish(obj, 1.5, ground=0)


def lander():
    """Lunar lander, ~10 m tall: gold-foil descent stage on four legs, crew cabin with lit windows."""
    parts = []
    gold = hex_color("#d0a23c")
    foil = lathe([(0, 2.6), (3.2, 2.6), (3.4, 3.2), (3.4, 4.6), (3.2, 5.2), (0, 5.2)], 8, "stage", "gloss")
    parts.append(painted(foil, lambda co, n, s, f: mix(gold, hex_color("#8a6a2a"), 0.5 + 0.5 * noise.noise(co * 1.7))))
    for k in range(4):
        a = k / 4 * TAU + TAU / 8
        c, sn = math.cos(a), math.sin(a)
        parts.append(painted(bar((c * 3, sn * 3, 4.2), (c * 5.6, sn * 5.6, 0.4), 0.16, "gloss"), STEEL))
        parts.append(painted(bar((c * 3, sn * 3, 2.7), (c * 5.4, sn * 5.4, 0.6), 0.1, "gloss"), STEEL))
        parts.append(painted(cylinder(0.8, 0.2, 12, "matte", loc=(c * 5.6, sn * 5.6, 0)), DARK))
    cabin = sphere(2.6, "matte", loc=(0, 0, 7), scale=(1, 0.9, 0.75), segments=12, rings=8)
    parts.append(painted(cabin, lambda co, n, s, f: mix(WHITE, PANEL, 0.5 + 0.5 * noise.noise(co * 2))))
    parts.append(painted(box((1.6, 0.3, 0.8), "window", loc=(0, 2.3, 7.4)), WARM))
    parts.append(painted(bar((-1, 0, 8.6), (-1.6, 0, 10.4), 0.07, "gloss"), STEEL))
    parts.append(painted(sphere(0.6, "gloss", loc=(-1.6, 0, 10.6), scale=(1, 1, 0.3)), WHITE))
    for k in range(4):
        a = k / 4 * TAU
        parts.append(painted(box((0.5, 0.5, 0.5), "gloss", loc=(math.cos(a) * 2.6, math.sin(a) * 2.3, 7)), DARK))
    parts.append(painted(cylinder(1.1, 1.2, 12, "gloss", loc=(0, 0, 1.6), radius2=0.6), CHAR))
    obj = join(parts, "lander")
    return finish(obj, 3, ground=0)


def lamp():
    """Light post, 9 m, with a downward floodlight head."""
    parts = [painted(cylinder(0.14, 9, 8, "gloss"), STEEL), painted(cylinder(0.5, 0.3, 8, "matte"), DARK)]
    parts.append(painted(box((1.4, 0.6, 0.35), "gloss", loc=(0.5, 0, 9)), DARK))
    parts.append(painted(box((1.2, 0.45, 0.08), "glow", loc=(0.5, 0, 8.8)), WARM))
    obj = join(parts, "lamp")
    return finish(obj, 1, ground=0)


def tower():
    """Habitat tower: radius 7, 30 m tall, rings of lit windows on each floor, roof deck and antenna."""
    parts = []
    body = cylinder(7, 28, 40, "matte")

    def color(co, n, s, f):
        c = mix(WHITE, PANEL, 0.4 + 0.5 * noise.noise(Vector((co.x * 0.2, co.y * 0.2, co.z * 0.1))))
        if co.z % 4.5 < 0.25:
            c = mix(c, DARK, 0.6)
        if co.z < 1.5:
            c = mix(DARK, STEEL, 0.3)
        return c

    parts.append(painted(body, color))
    for k in range(5):
        z = 3.2 + k * 4.5
        parts.append(painted(cylinder(7.04, 0.9, 40, "window", loc=(0, 0, z), cap=False), WARM if k % 2 else hex_color("#bfe6ff")))
    parts.append(painted(cylinder(7.6, 0.6, 40, "gloss", loc=(0, 0, 28)), STEEL))
    parts.append(painted(cylinder(5, 2, 24, "matte", loc=(0, 0, 28.6), radius2=3), PANEL))
    parts.append(painted(bar((0, 0, 30.6), (0, 0, 38), 0.15, "gloss"), STEEL))
    parts.append(painted(sphere(0.35, "glow", loc=(0, 0, 38.2)), hex_color("#ff3b3b")))
    for k in range(6):
        a = k / 6 * TAU
        parts.append(painted(box((0.8, 0.8, 28), "gloss", loc=(math.cos(a) * 7.2, math.sin(a) * 7.2, 14)), STEEL))
    obj = join(parts, "tower")
    return finish(obj, 4, ground=0)


def drill():
    """Mining rig: a 34 m lattice derrick over a platform, with a hopper and a conveyor running out along +x."""
    parts = []
    parts.append(painted(box((16, 16, 2.4), "matte", loc=(0, 0, 1.2)), mix(DARK, STEEL, 0.4)))
    h = 34
    for i in range(4):
        a = i / 4 * TAU + TAU / 8
        b = (i + 1) / 4 * TAU + TAU / 8
        base_a = (math.cos(a) * 6, math.sin(a) * 6, 2.4)
        top_a = (math.cos(a) * 1.6, math.sin(a) * 1.6, h)
        parts.append(painted(bar(base_a, top_a, 0.3, "gloss"), ORANGE))
        for k in range(6):
            t0 = k / 6
            t1 = (k + 1) / 6
            ra0 = 6 + (1.6 - 6) * t0
            ra1 = 6 + (1.6 - 6) * t1
            z0 = 2.4 + (h - 2.4) * t0
            z1 = 2.4 + (h - 2.4) * t1
            p0 = (math.cos(a) * ra0, math.sin(a) * ra0, z0)
            p1 = (math.cos(b) * ra1, math.sin(b) * ra1, z1)
            parts.append(painted(bar(p0, p1, 0.12, "gloss"), ORANGE))
            parts.append(painted(bar(p0, (math.cos(b) * ra0, math.sin(b) * ra0, z0), 0.12, "gloss"), ORANGE))
    parts.append(painted(box((4, 4, 2), "matte", loc=(0, 0, h + 1)), DARK))
    parts.append(painted(sphere(0.45, "glow", loc=(0, 0, h + 2.5)), AMBER))
    parts.append(painted(cylinder(1.2, h - 3, 12, "gloss", loc=(0, 0, 2.4)), STEEL))
    hopper = cylinder(4.5, 6, 16, "matte", loc=(10, 0, 2.4), radius2=2)
    parts.append(painted(transformed(hopper, (math.pi, 0, 0), (10, 0, 11)), YELLOW))
    for x, y in ((7, -3), (13, -3), (7, 3), (13, 3)):
        parts.append(painted(bar((x, y, 0), (x, y, 5.2), 0.2, "gloss"), STEEL))
    belt = box((30, 2.4, 0.8), "matte", loc=(26, 0, 3.6), rot=(0, math.radians(6), 0))
    parts.append(painted(belt, DARK))
    for k in range(6):
        x = 14 + k * 5.5
        parts.append(painted(bar((x, 0, 0), (x, 0, 4.2 - (x - 14) * 0.1), 0.18, "gloss"), STEEL))
    obj = join(parts, "drill")
    return finish(obj, 4, strength=0.6, ground=0)


def station():
    """Transit wheel in XZ, with a 64 m clear bore and paired photovoltaic wings."""
    parts = []
    for y in (-5, 5):
        for r, thickness, slot, color in ((38, 3, "hull", WHITE), (34.5, 0.65, "glow", BLUE),
                                           (42, 0.9, "gloss", ORANGE)):
            parts.append(painted(torus(r, thickness, 96, 10, slot, loc=(0, y, 0), rot=(math.pi/2, 0, 0)), color))
    for i in range(24):
        a = TAU * i / 24
        def radial(r, y):
            return (r * math.cos(a), y, r * math.sin(a))
        rot = (0, -a, 0)
        parts.append(painted(box((5, 11, 2), "gloss", loc=radial(38, 0), rot=rot), DARK))
        if i % 3 == 0:
            parts.append(painted(box((10, 17, 9), "hull", loc=radial(38, 0), rot=rot), PANEL))
            parts.append(painted(box((10.2, 3, 9.2), "matte", loc=radial(38, 0), rot=rot), ORANGE))
            parts.append(painted(box((3, 0.5, 8), "matte", loc=radial(38, -8.5), rot=rot), CHAR))
            for dz in (-2.4, 0, 2.4):
                p = Vector(radial(38, -8.8)) + Vector((-math.sin(a), 0, math.cos(a))) * dz
                parts.append(painted(box((1.5, 0.3, 1.4), "window", loc=tuple(p), rot=rot), WARM))
    for side in (-1, 1):
        parts.append(painted(bar((side*42, 0, 0), (side*132, 0, 0), 1.6, "gloss", 12), STEEL))
        for i in range(4):
            x = side * (56 + 21*i)
            for sign in (-1, 1):
                z = sign * 20
                parts.append(painted(box((19, 1, 36), "gloss", loc=(x, 0, z)), AMBER))
                for col in range(3):
                    for row in range(6):
                        loc = (x + (col-1)*6, 0, z + (row-2.5)*5.8)
                        parts.append(painted(box((5.7, 1.2, 5.5), "solar", loc=loc), hex_color("#274887")))
        parts.append(painted(sphere(1.2, "glow", loc=(side*132, 0, 0)), ORANGE))
    return finish(join(parts, "station"), 6)


def quarters():
    """Stacked pressurised decks, with recessed ribbon windows and an insulated roof."""
    parts = []
    for r, h, z, color in ((34, 2, 0, DARK), (27, 22, 2, CHAR), (25, 4, 24, WHITE),
                           (18, 1, 28, STEEL), (12, 2, 29, PANEL)):
        parts.append(painted(cylinder(r, h, 64, "hull", loc=(0, 0, z)), color))
    for j in range(3):
        z = 2 + 7*j
        parts.append(painted(cylinder(30, 4.2, 64, "hull", loc=(0, 0, z)), WHITE))
        parts.append(painted(cylinder(30.2, 0.6, 64, "matte", loc=(0, 0, z+3)), ORANGE))
        for i in range(40):
            a = TAU * i / 40
            loc = (27*math.cos(a), 27*math.sin(a), z+5.5)
            parts.append(painted(box((0.4, 3.5, 1.7), "window", loc=loc, rot=(0, 0, a)), WARM if (i+j*7)%5 else DARK))
    for i in range(8):
        a = TAU*(i+0.5)/8
        parts.append(painted(box((6, 4, 25), "gloss", loc=(29*math.cos(a), 29*math.sin(a), 13), rot=(0, 0, a)), PANEL))
    return finish(join(parts, "quarters"), 5, ground=0)


from rift import bridge, conservatory, escarpment, foundation, highrise, ice, observatory, wheel

if __name__ == "__main__":
    reset()
    cliff = escarpment()
    paint(cliff, lambda p, n, s, i: mix(hex_color("#151731"), hex_color("#9691ae"),
          max(0, p.z)**2 * (.38 + max(0, n.z)*.62) + .085 * math.sin(i*37)))
    objs = [
        highrise(), ice(), cliff, bridge(), conservatory(), foundation(), observatory(), wheel(),
        station(),
        quarters(),
        ship(),
        solar(),
        pad(),
        rocket(),
        lift(),
        dish(),
        rock("meteor", 3, True),
        rock("boulder", 7, False),
    ]
    export(objs, OUT)
