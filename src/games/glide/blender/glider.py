"""Paraglider: inflated-cell canopy with an airfoil section, and a reclined pilot in a pod harness.

Units are the model's own (the game scales the glider by 0.75). The canopy arcs on a circle of radius 4
centred 0.8 above the carabiners, spanning ±1.1 rad; the wingtips must stay where `WINGTIPS` expects them.
"""

import math
import sys

import bmesh
from mathutils import Vector

sys.path.append(__import__("os").path.dirname(__file__))
from common import (  # noqa: E402
    bake_ao,
    cylinder,
    export,
    from_bmesh,
    hex_color,
    join,
    mix,
    paint,
    reset,
    restyle,
    smooth,
    sphere,
    tube,
)

OUT = sys.argv[sys.argv.index("--") + 1]
RADIUS = 4.0
LIFT = 0.8
HALF_ARC = 1.1
CELLS = 34
SUB = 4

ORANGE = hex_color("#ff5a1f")
GOLD = hex_color("#ffc23a")
CREAM = hex_color("#fff1dc")
NAVY = hex_color("#16224f")
TEAL = hex_color("#1fb5a8")


def airfoil(t):
    """Upper and lower offsets (fraction of chord) at t from leading edge (0) to trailing edge (1)."""
    thick = 0.13 * (2.97 * math.sqrt(t) - 1.26 * t - 3.52 * t**2 + 2.84 * t**3 - 1.0 * t**4)
    camber = 0.06 * 4 * t * (1 - t)
    return camber + thick, camber - thick * 0.45


def canopy():
    bm = bmesh.new()
    chord_steps = 18
    span_steps = CELLS * SUB
    rings = []
    for i in range(span_steps + 1):
        s = i / span_steps * 2 - 1
        a = s * HALF_ARC
        chord = 2.7 * math.sqrt(max(1 - 0.72 * s * s, 0.05))
        sweep = -0.55 * s * s
        center = Vector((RADIUS * math.sin(a), sweep, LIFT + RADIUS * math.cos(a)))
        up = Vector((math.sin(a), 0, math.cos(a)))
        # Each cell bulges between its ribs.
        cell = (i % SUB) / SUB
        bulge = math.sin(math.pi * cell) * 0.045
        thin = 1 - 0.45 * s * s
        ring = []
        # Loop: leading edge → upper surface → trailing edge → lower surface back to leading edge.
        for k in range(chord_steps * 2):
            if k < chord_steps:
                t = (1 - math.cos(math.pi * k / chord_steps)) / 2
                off = airfoil(t)[0] * thin + bulge * math.sin(math.pi * t)
            else:
                t = (1 + math.cos(math.pi * (k - chord_steps) / chord_steps)) / 2
                off = airfoil(t)[1] * thin - bulge * 0.4 * math.sin(math.pi * t)
            y = sweep + chord * (0.38 - t)
            p = center + up * off * chord
            p.y = y
            ring.append(bm.verts.new(p))
        rings.append(ring)
    n = chord_steps * 2
    for i in range(span_steps):
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = from_bmesh("canopy", bm, "canopy")

    def color(co, normal, slot, face):
        a = math.atan2(co.x, co.z - LIFT)
        s = a / HALF_ARC
        cell = int((s + 1) / 2 * CELLS)
        # Chord position from leading edge, 0..1.
        chord = 2.7 * math.sqrt(max(1 - 0.72 * s * s, 0.05))
        t = (0.38 * chord + (-0.55 * s * s) - co.y) / chord
        c = ORANGE
        if abs(s) > 0.72:
            c = NAVY
        elif abs(s) > 0.6:
            c = CREAM
        elif abs(s) < 0.1:
            c = GOLD
        # A teal chevron across the top surface.
        if abs(t - 0.25 - abs(s) * 0.35) < 0.07 and abs(s) < 0.6:
            c = TEAL
        if t > 0.9:
            c = CREAM
        # Underside is in its own shade; cell openings at the leading edge are dark.
        below = normal.dot(Vector((math.sin(a), 0, math.cos(a)))) < -0.2
        if below:
            c = mix(c, (0, 0, 0), 0.28)
            if t < 0.06:
                c = (0.02, 0.02, 0.03)
        # Alternate cells slightly so seams read.
        if cell % 2:
            c = mix(c, (1, 1, 1), 0.06)
        return c

    paint(obj, color)
    smooth(obj, 50)
    return obj


def pilot():
    suit = hex_color("#25348a")
    pod = hex_color("#1b1d27")
    accent = ORANGE
    skin = hex_color("#e0a882")
    parts = []

    # Pod harness: a teardrop fairing for the legs, reaching forward from the seat.
    pod_pts = [(0, -0.75 + i * 0.12, -1.25 - 0.08 * math.sin(i / 20 * math.pi)) for i in range(21)]
    parts.append(tube(pod_pts, lambda t, a: 0.36 * math.sin(math.pi * min(max(t, 0.03), 0.97)) ** 0.55 * (1 - 0.35 * t), 16, "pod", "pod"))
    # Back fairing / reserve bump behind the seat.
    parts.append(sphere(0.27, "pod", loc=(0, -0.62, -1.17), scale=(0.95, 1.7, 0.85), segments=20, rings=12))
    # Torso, reclined.
    torso_pts = [(0, -0.45 + 0.05 * i, -1.08 + 0.13 * i) for i in range(6)]
    parts.append(tube(torso_pts, lambda t, a: 0.25 - 0.04 * t, 12, "torso", "suit"))
    # Arms up to the brake toggles on the risers.
    for side in (-1, 1):
        arm = [(side * 0.24, -0.25, -0.55), (side * 0.36, -0.15, -0.45), (side * 0.34, -0.05, -0.15), (side * 0.27, 0.0, 0.05)]
        parts.append(tube(arm, 0.075, 8, "arm", "suit"))
        parts.append(sphere(0.085, "glove", loc=(side * 0.26, 0.0, 0.08)))
        # Risers from carabiner to the line cascade.
        parts.append(cylinder(0.025, 0.95, 6, "riser", loc=(side * 0.22, 0, -0.85)))
        parts.append(sphere(0.05, "metal", loc=(side * 0.22, 0, -0.85)))
    # Helmet with a dark visor.
    parts.append(sphere(0.2, "helmet", loc=(0, -0.13, -0.3), scale=(1, 1.1, 1), segments=20, rings=12))
    parts.append(sphere(0.16, "visor", loc=(0, -0.02, -0.33), scale=(1.05, 0.9, 0.62), segments=16, rings=10))
    parts.append(sphere(0.1, "skin", loc=(0, -0.08, -0.43)))

    colors = {
        "pod": pod,
        "suit": suit,
        "glove": hex_color("#111318"),
        "riser": hex_color("#ffcc33"),
        "metal": hex_color("#c9ccd6"),
        "helmet": GOLD,
        "visor": hex_color("#0c1430"),
        "skin": skin,
    }
    painted = []
    for p in parts:
        key = p.material_slots[0].material.name
        base = colors.get(key, suit)
        if key == "pod":
            # A bright stripe down each flank of the pod.
            paint(p, lambda co, n, s, f, base=base: accent if abs(abs(co.x) - 0.3) < 0.05 and co.z > -1.3 else base)
        else:
            paint(p, lambda *_, base=base: base)
        painted.append(p)
    obj = join(painted, "pilot")
    # Colours are painted, so slots collapse to two shading models: matte cloth and glossy shells.
    restyle(obj, {"helmet": "gloss", "visor": "gloss", "metal": "gloss"}, default="matte")
    smooth(obj, 45)
    return obj


reset()
c = canopy()
bake_ao(c, 1.2, strength=0.6)
p = pilot()
bake_ao(p, 0.4, strength=0.7)
export([c, p], OUT)
