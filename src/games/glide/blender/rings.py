"""Course furniture: score ring, special rings (boost, lift, redirect) and the finish gate.

Rings are normalised: the inner (flyable) edge sits at radius 1, so the game scales each one by its collision
radius (`RING_RADIUS`, `SPECIAL_RADIUS` in course.ts) and the visible hole is exactly the hit area. Rings lie
in Blender's XZ plane: the glider enters through -Y (the face it sees on approach) and leaves through +Y, which
is the game's local -z.

The gate is in metres. `gate_top` is centred on the course's finish point with the banner centre at z=0;
`gate_leg` is a unit-height shaft (z 0..1) the game stretches from the ground up to z=-3 under each pylon
head at x=±24.

Slots: `shell` (painted, lit), `light` (unlit strips the game colours per ring state), `banner` (checker).
"""

import math
import sys

import bmesh
import bpy
from mathutils import Matrix

sys.path.append(__import__("os").path.dirname(__file__))
from common import (  # noqa: E402
    activate,
    bake_ao,
    export,
    from_bmesh,
    hex_color,
    join,
    material,
    mix,
    paint,
    reset,
    smooth,
)

OUT = sys.argv[sys.argv.index("--") + 1]

GOLD = hex_color("#f2b631")
GOLD_DEEP = hex_color("#c9851b")
GRAPHITE = hex_color("#262a35")
STEEL = hex_color("#6b7284")
PEARL = hex_color("#eef1f6")
WHITE = (1.0, 1.0, 1.0)
ACCENT = {"boost": hex_color("#18c6ea"), "lift": hex_color("#3fe36a"), "redirect": hex_color("#ef46c9")}


def rounded_rect(r0, r1, y0, y1, corner, steps=3):
    """Closed (r, y) profile, counter-clockwise, with rounded corners."""
    pts = []
    corners = [(r1 - corner, y0 + corner, -90), (r1 - corner, y1 - corner, 0), (r0 + corner, y1 - corner, 90), (r0 + corner, y0 + corner, 180)]
    for cr, cy, start in corners:
        for k in range(steps + 1):
            a = math.radians(start + 90 * k / steps)
            pts.append((cr + corner * math.cos(a), cy + corner * math.sin(a)))
    return pts


def circle(cr, cy, radius, steps=6):
    return [(cr + radius * math.cos(k / steps * math.tau), cy + radius * math.sin(k / steps * math.tau)) for k in range(steps)]


def revolve(profile, name, slot, segments=96, a0=0.0, a1=math.tau):
    """Sweeps a closed (r, y) profile around Blender's Y axis. A partial sweep gets end caps."""
    full = abs(a1 - a0 - math.tau) < 1e-6
    bm = bmesh.new()
    rings = []
    count = segments if full else segments + 1
    for i in range(count):
        a = a0 + (a1 - a0) * i / segments
        # Angle 0 is the top of the ring (+Z), increasing towards +X.
        rings.append([bm.verts.new((r * math.sin(a), y, r * math.cos(a))) for r, y in profile])
    n = len(profile)
    for i in range(count if full else count - 1):
        a = rings[i]
        b = rings[(i + 1) % count]
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new((a[k], a[k2], b[k2], b[k]))
    if not full:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, slot)


def solid(points, faces, name, slot):
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in points]
    for f in faces:
        bm.faces.new([verts[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, slot)


def plate(outline, thickness, name, slot):
    """Extrudes an (x, z) outline symmetrically along Y."""
    n = len(outline)
    pts = [(x, -thickness / 2, z) for x, z in outline] + [(x, thickness / 2, z) for x, z in outline]
    faces = [list(range(n)), list(range(2 * n - 1, n - 1, -1))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return solid(pts, faces, name, slot)


def block(x0, x1, y0, y1, z0, z1, name, slot):
    pts = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return solid(pts, faces, name, slot)


def transform(obj, matrix):
    obj.data.transform(matrix)
    obj.data.update()
    return obj


def radial(angle):
    """Rotation that takes +Z (the top of a ring) to the rim direction at `angle`."""
    return Matrix.Rotation(angle, 4, "Y")


def band_colour(outer, front, inner):
    """Paints a band by which way each face points: outer rim, entry/exit faces, inner (flyable) face."""

    def color(co, normal, slot, face):
        if slot == "light":
            return WHITE
        r = math.hypot(co.x, co.z) or 1
        n_r = (normal.x * co.x + normal.z * co.z) / r
        if n_r < -0.6:
            return inner
        if n_r > 0.6:
            return outer
        return front

    return color


def ring_body(name, inner, outer, depth, clamps, outer_col, front_col, inner_col, clamp_col, segments=72):
    """Band with recessed light strips on both faces and the inner edge, held by clamps."""
    half = depth / 2
    thick = outer - inner
    parts = [revolve(rounded_rect(inner, outer, -half, half, thick * 0.22), f"{name}_band", "shell", segments)]
    mid = (inner + outer) / 2
    gap = math.radians(5.5)
    for k in range(clamps):
        a = k / clamps * math.tau
        b = (k + 1) / clamps * math.tau
        steps = max(4, segments // clamps)
        # Strips run between the clamps, so they read as segmented lamps rather than a neon tube.
        for cr, cy, size in ((mid, -half, thick * 0.17), (mid, half, thick * 0.17), (inner, 0.0, thick * 0.14)):
            parts.append(revolve(circle(cr, cy, size), f"{name}_strip", "light", steps, a + gap, b - gap))
        clamp = revolve(
            rounded_rect(inner - thick * 0.12, outer + thick * 0.18, -half * 1.28, half * 1.28, thick * 0.12),
            f"{name}_clamp",
            "clamp",
            3,
            a - gap * 0.7,
            a + gap * 0.7,
        )
        parts.append(clamp)
    obj = join(parts, name)
    base = band_colour(outer_col, front_col, inner_col)

    def color(co, normal, slot, face):
        if slot == "clamp":
            r = math.hypot(co.x, co.z) or 1
            n_r = (normal.x * co.x + normal.z * co.z) / r
            return clamp_col if n_r > 0.6 else GRAPHITE
        return base(co, normal, slot, face)

    paint(obj, color)
    # Clamps were their own slot only so the painter could tell them apart.
    names = [s.material.name for s in obj.material_slots]
    for poly in obj.data.polygons:
        if names[poly.material_index] == "clamp":
            poly.material_index = names.index("shell")
    activate(obj)
    bpy.ops.object.material_slot_remove_unused()
    return obj


def finish(obj, ao=0.12):
    smooth(obj, 40)
    # AO only on the painted shell; strips are unlit.
    bake_ao(obj, ao, strength=0.55)
    return obj


def score_ring():
    return finish(ring_body("ring", 1.0, 1.16, 0.2, 8, GOLD, GOLD_DEEP, GRAPHITE, STEEL))


def special_base(name, kind):
    return ring_body(name, 1.0, 1.13, 0.16, 6, PEARL, mix(PEARL, ACCENT[kind], 0.35), GRAPHITE, ACCENT[kind])


def recolor(obj, col):
    paint(obj, lambda co, n, slot, f: WHITE if slot == "light" else col)
    return obj


def boost():
    parts = [special_base("boost", "boost")]
    # Trailing hoops behind the entry read as a tunnel you shoot through.
    for depth, scale in ((0.9, 0.93), (1.8, 0.86)):
        hoop = ring_body("hoop", 1.0, 1.08, 0.08, 6, PEARL, PEARL, GRAPHITE, ACCENT["boost"], 48)
        transform(hoop, Matrix.Translation((0, depth, 0)) @ Matrix.Scale(scale, 4))
        parts.append(hoop)
    # Forward-pointing chevrons on the rim.
    for k in range(4):
        chevron = solid(
            [(-0.05, -0.2, 1.12), (0.05, -0.2, 1.12), (-0.05, 0.3, 1.16), (0.05, 0.3, 1.16), (-0.05, -0.2, 1.28), (0.05, -0.2, 1.28)],
            [(0, 1, 3, 2), (4, 2, 3, 5), (0, 2, 4), (1, 5, 3), (0, 4, 5, 1)],
            "chevron",
            "shell",
        )
        recolor(chevron, ACCENT["boost"])
        transform(chevron, radial(math.pi / 4 + k * math.pi / 2))
        parts.append(chevron)
    return finish(join(parts, "boost"))


def lift():
    parts = [special_base("lift", "lift")]
    # Arrows on the upper rim point the way the ring throws you: up.
    for angle, size in ((-0.6, 0.8), (0.0, 1.0), (0.6, 0.8)):
        s = size * 0.22
        outline = [(-s * 0.32, 0), (s * 0.32, 0), (s * 0.32, s * 0.9), (s * 0.8, s * 0.9), (0, s * 1.7), (-s * 0.8, s * 0.9), (-s * 0.32, s * 0.9)]
        arrow = plate(outline, 0.07, "arrow", "shell")
        recolor(arrow, ACCENT["lift"])
        transform(arrow, radial(angle) @ Matrix.Translation((0, 0, 1.13)))
        parts.append(arrow)
    # Side vanes give it a winged silhouette.
    for side in (-1, 1):
        vane = plate([(0, -0.05), (0.34, -0.02), (0.3, 0.05), (0, 0.06)], 0.1, "vane", "shell")
        recolor(vane, mix(PEARL, ACCENT["lift"], 0.5))
        transform(vane, Matrix.Translation((side * 1.12, 0, 0)) @ Matrix.Scale(side, 4, (1, 0, 0)))
        parts.append(vane)
    return finish(join(parts, "lift"))


def redirect():
    parts = [special_base("redirect", "redirect")]
    # Canted vanes like a turbine stator: the ring spins and the blades sell the twist.
    for k in range(8):
        vane = plate([(-0.03, 0), (0.03, 0), (0.03, 0.22), (-0.03, 0.22)], 0.3, "vane", "shell")
        recolor(vane, ACCENT["redirect"] if k % 2 == 0 else PEARL)
        transform(vane, radial(k / 8 * math.tau) @ Matrix.Translation((0, 0, 1.12)) @ Matrix.Rotation(math.radians(35), 4, "Z"))
        parts.append(vane)
    return finish(join(parts, "redirect"))


SPAN = 24


def gate_top():
    parts = []
    # Truss over the banner: two rails tied by diagonal braces.
    for z in (3.4, 4.6):
        for y in (-0.5, 0.5):
            parts.append(block(-SPAN, SPAN, y - 0.18, y + 0.18, z - 0.18, z + 0.18, "rail", "shell"))
    bays = 16
    for i in range(bays):
        x0 = -SPAN + 2 * SPAN * i / bays
        x1 = x0 + 2 * SPAN / bays
        for y in (-0.5, 0.5):
            a, b = (x0, x1) if i % 2 == 0 else (x1, x0)
            brace = solid(
                [(a - 0.12, y - 0.1, 3.4), (a + 0.12, y - 0.1, 3.4), (a - 0.12, y + 0.1, 3.4), (a + 0.12, y + 0.1, 3.4),
                 (b - 0.12, y - 0.1, 4.6), (b + 0.12, y - 0.1, 4.6), (b - 0.12, y + 0.1, 4.6), (b + 0.12, y + 0.1, 4.6)],
                [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)],
                "brace",
                "shell",
            )
            parts.append(brace)
    # Checkered banner: real quads per check, so the pattern is geometry and needs no texture.
    cols, rows = 16, 3
    for i in range(cols):
        for j in range(rows):
            x0 = -SPAN + 2 * SPAN * i / cols
            z0 = -3 + 6 * j / rows
            parts.append(block(x0, x0 + 2 * SPAN / cols, -0.12, 0.12, z0, z0 + 6 / rows, f"check_{(i + j) % 2}", "banner"))
    # Glow bar under the banner and lamp lenses on the pylon heads.
    parts.append(block(-SPAN + 2, SPAN - 2, -0.2, 0.2, -3.45, -3.15, "underglow", "light"))
    for side in (-1, 1):
        x = side * SPAN
        head = block(x - 1.9, x + 1.9, -1.9, 1.9, -3.4, 5.0, "head", "shell")
        parts.append(head)
        parts.append(block(x - 2.2, x + 2.2, -2.2, 2.2, 5.0, 5.5, "cap", "shell"))
        parts.append(block(x - 1.2, x + 1.2, -1.2, 1.2, 5.5, 7.1, "lamp", "light"))
        parts.append(block(x - 1.5, x + 1.5, -1.5, 1.5, 7.1, 7.4, "lamptop", "shell"))
        # Vertical light strips on the faces that look along the course.
        for y in (-1.95, 1.95):
            parts.append(block(x - 0.35, x + 0.35, y - 0.06, y + 0.06, -2.8, 4.4, "strip", "light"))

    obj = join(parts, "gate_top")

    polys = obj.data.polygons

    def color(co, normal, slot, face):
        # Corners sit on shared edges, so classify by face centre.
        c = polys[face].center
        if slot == "light":
            return WHITE
        if slot == "banner":
            i = int((c.x + SPAN) / (2 * SPAN / cols))
            j = int((c.z + 3) / (6 / rows))
            return hex_color("#f4f4f2") if (i + j) % 2 == 0 else hex_color("#15161c")
        if abs(c.x) > SPAN - 2.3:
            # Pylon heads: pearl with graphite caps.
            return GRAPHITE if c.z > 4.9 else PEARL
        return STEEL

    paint(obj, color)
    smooth(obj, 30)
    bake_ao(obj, 1.2, strength=0.5)
    return obj


def gate_leg():
    sides = 8
    pts = []
    for z, r in ((0, 1.7), (1, 1.45)):
        for k in range(sides):
            a = (k + 0.5) / sides * math.tau
            pts.append((r * math.cos(a), r * math.sin(a), z))
    faces = [list(range(sides - 1, -1, -1)), list(range(sides, 2 * sides))]
    faces += [(k, (k + 1) % sides, sides + (k + 1) % sides, sides + k) for k in range(sides)]
    shaft = solid(pts, faces, "shaft", "shell")
    parts = [shaft]
    for y in (-1.62, 1.62):
        strip = block(-0.25, 0.25, y - 0.06, y + 0.06, 0.02, 0.98, "legstrip", "light")
        parts.append(strip)
    obj = join(parts, "gate_leg")
    paint(obj, lambda co, n, slot, f: WHITE if slot == "light" else mix(PEARL, STEEL, 0.35 if abs(n.y) > 0.5 else 0.0))
    return obj


reset()
objs = [score_ring(), boost(), lift(), redirect(), gate_top(), gate_leg()]
export(objs, OUT)
