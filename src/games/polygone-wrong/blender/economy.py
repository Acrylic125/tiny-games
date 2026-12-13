"""Upgrades & economy models: tier nodes on the house, turret, wall and carrot farm, plus the Spike Trap,
Ballista and Workbench.

Tier convention (builds.ts `showLevel`): a node named `lv-N` (or `<prefix>-lv-N`) shows only at level N;
`lv-N-up` shows from level N on. Same conventions as assets.py: Blender Z-up, front -Y, origin at the anchor
cell's ground centre, one unit = a cell circumradius.
"""

import math

import bpy

from common import SQRT3, ball, box, cyl, empty, hexp, parent_to, part, prism_x, rock, set_pivot

C = {
    "wood": "#d39a62",
    "wood_dark": "#9a6038",
    "wood_light": "#f0c48c",
    "trunk": "#a8693f",
    "stone": "#aeadc0",
    "stone_dark": "#83829a",
    "stone_light": "#cbcad8",
    "copper": "#e98a45",
    "copper_light": "#ffb36b",
    "patina": "#6fd2bd",
    "iron": "#7f8aa8",
    "iron_light": "#b6c0dc",
    "clay": "#d0835a",
    "clay_dark": "#a9603f",
    "soil": "#8a5a3c",
    "red": "#ff5a5a",
    "yellow": "#ffd75e",
    "cream": "#fbecd0",
    "straw": "#f2cf6b",
    "shirt": "#7fb8ff",
    "leaf": "#62c85a",
    "water": "#8fd8ff",
    "dark": "#2a2230",
}


def tier(name, parts, parent, shade=True):
    """Joins `parts` into one node called `name` under `parent`."""
    obj = part(parts, name, shade=shade)
    parent_to(obj, parent)
    return obj


def ring_points(n, r, start=0.0):
    return [(math.cos(start + math.tau * k / n) * r, math.sin(start + math.tau * k / n) * r) for k in range(n)]


# --- tiers on existing builds -------------------------------------------------------------------


def turret_tiers():
    """Lv2 Copper Turret: copper bands and a plated head. Lv3 Twin Turret: iron studs and two side barrels."""
    head = bpy.data.objects["head"]
    root = bpy.data.objects["turret"]
    p = [cyl(0.7, 0.06, (0, 0, 0.27), C["copper"], verts=6, rot=(0, 0, math.radians(30)), round=0.02)]
    for x, y in ring_points(6, 0.62, math.radians(30)):
        p.append(ball(0.06, (x, y, 0.42), C["copper_light"], seg=8, rings=6))
    tier("lv-2-up", p, root)
    p = [
        box((0.08, 0.5, 0.3), (sx * 0.34, 0.04, 0.94), C["copper"], round=0.03) for sx in (-1, 1)
    ]
    p.append(cyl(0.19, 0.06, (0, -0.86, 0.92), C["copper_light"], verts=10, rot=(math.pi / 2, 0, 0), round=0.02))
    tier("head-lv-2-up", p, head)
    p = []
    for x, y in ring_points(6, 0.72, 0):
        p.append(box((0.14, 0.14, 0.14), (x, y, 0.16), C["iron"], round=0.03))
    tier("lv-3-up", p, root)
    p = []
    # Side barrels (turret.ts TWIN_OFFSET = 0.17 in three.js units).
    for sx in (-1, 1):
        x = sx * 0.2
        p.append(cyl(0.085, 0.55, (x, -0.25, 0.8), C["iron"], verts=10, rot=(math.pi / 2, 0, 0), round=0.02))
        p.append(cyl(0.11, 0.06, (x, -0.76, 0.8), C["iron_light"], verts=10, rot=(math.pi / 2, 0, 0), round=0.02))
    p.append(box((0.04, 0.04, 0.4), (0.22, 0.22, 1.2), C["wood_dark"], round=0))
    p.append(box((0.2, 0.02, 0.13), (0.32, 0.22, 1.52), C["red"], round=0.01))
    tier("head-lv-3-up", p, head)


def wall_tiers():
    """Lv1 Palisade (wood stakes), Lv2 Stone Wall (the original model), Lv3 Brick Rampart (clay + iron)."""
    stone = bpy.data.objects["wall"]
    root = empty("wall-root")
    stone.name = "lv-2"
    stone.data.name = "lv-2"
    parent_to(stone, root)
    p = [hexp(0.9, 0.14, (0, 0, 0), C["soil"], round=0.04)]
    for k, (x, y) in enumerate(ring_points(7, 0.5, 0.3) + [(0, 0)]):
        h = 0.85 + (k % 3) * 0.1
        p.append(cyl(0.17, h, (x, y, 0.05), C["trunk"] if k % 2 else C["wood"], verts=7, round=0.02))
        p.append(cyl(0.17, 0.2, (x, y, 0.05 + h), C["wood_light"], r2=0.02, verts=7))
    p.append(box((1.3, 0.08, 0.1), (0, -0.55, 0.55), C["wood_dark"], round=0.02))
    p.append(box((1.3, 0.08, 0.1), (0, 0.55, 0.55), C["wood_dark"], round=0.02))
    tier("lv-1", p, root)
    p = [hexp(0.97, 0.32, (0, 0, 0), C["stone_dark"], round=0.06), hexp(0.9, 0.62, (0, 0, 0.3), C["clay"], round=0.05)]
    for j, z in enumerate((0.42, 0.62, 0.82)):
        for k in range(6):
            a = math.radians(60 * k + (30 if j % 2 else 0))
            p.append(box((0.12, 0.46, 0.16), (math.cos(a) * 0.86, math.sin(a) * 0.86, z), C["clay_dark"] if (j + k) % 2 else C["clay"], rot=(0, 0, a), round=0.03))
    p.append(cyl(0.95, 0.08, (0, 0, 0.55), C["iron"], verts=6, rot=(0, 0, math.radians(30)), round=0.02))
    p.append(hexp(0.95, 0.14, (0, 0, 0.92), C["stone"], round=0.05))
    for x, y in ring_points(6, 0.62, math.radians(30)):
        p.append(cyl(0.07, 0.3, (x, y, 1.04), C["iron_light"], r2=0.0, verts=6))
    tier("lv-3", p, root)
    root.name = "wall"


FARM_CELLS = [(0, 0), (0, -1), (1, -1)]


def cell_xy(q, r):
    return (SQRT3 * (q + r / 2), -1.5 * r)


def farm_tiers():
    """Lv2 Fenced Farm: a post-and-rail fence. Lv3 Irrigated Farm: scarecrow, water barrel and copper pipe."""
    root = bpy.data.objects["carrot-farm"]
    cells = [cell_xy(q, r) for q, r in FARM_CELLS]
    gx = sum(c[0] for c in cells) / 3
    gy = sum(c[1] for c in cells) / 3
    corners = [((x - gx) * 1.75, (y - gy) * 1.75) for x, y in cells]
    p = []
    for i in range(3):
        (x0, y0), (x1, y1) = corners[i], corners[(i + 1) % 3]
        steps = 4
        for k in range(steps):
            t = k / steps
            p.append(box((0.1, 0.1, 0.45), (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 0.22), C["wood_dark"], round=0.02))
        length = math.hypot(x1 - x0, y1 - y0)
        angle = math.atan2(y1 - y0, x1 - x0)
        for z in (0.22, 0.38):
            p.append(box((length, 0.06, 0.06), ((x0 + x1) / 2, (y0 + y1) / 2, z), C["wood"], rot=(0, 0, angle), round=0.015))
    tier("lv-2-up", p, root)
    sx, sy = corners[1][0] * 0.55, corners[1][1] * 0.55
    p = [
        box((0.07, 0.07, 1.05), (sx, sy, 0.5), C["wood_dark"], round=0.02),
        box((0.6, 0.06, 0.06), (sx, sy, 1.18), C["wood_dark"], round=0.02),
        ball(0.17, (sx, sy, 1.06), C["shirt"], scale=(1.2, 0.8, 1.1)),
        ball(0.13, (sx, sy, 1.36), C["straw"]),
        cyl(0.22, 0.04, (sx, sy, 1.46), C["straw"], verts=12),
        cyl(0.11, 0.14, (sx, sy, 1.48), C["straw"], r2=0.06, verts=10),
        box((0.1, 0.06, 0.12), (sx - 0.32, sy, 1.15), C["straw"], round=0.02),
        box((0.1, 0.06, 0.12), (sx + 0.32, sy, 1.15), C["straw"], round=0.02),
    ]
    bx, by = corners[2][0] * 0.62, corners[2][1] * 0.62
    p.append(cyl(0.24, 0.5, (bx, by, 0), C["wood"], verts=12, round=0.03))
    p.append(cyl(0.25, 0.05, (bx, by, 0.1), C["iron"], verts=12))
    p.append(cyl(0.25, 0.05, (bx, by, 0.38), C["iron"], verts=12))
    p.append(cyl(0.2, 0.02, (bx, by, 0.5), C["water"], verts=12))
    cx, cy = corners[0][0] * 0.35, corners[0][1] * 0.35
    length = math.hypot(cx - bx, cy - by)
    p.append(cyl(0.04, length, (bx, by, 0.3), C["copper"], verts=8, rot=(0, math.pi / 2, math.atan2(cy - by, cx - bx))))
    p.append(ball(0.07, (cx, cy, 0.3), C["copper_light"], seg=8, rings=6))
    tier("lv-3-up", p, root)


def house_tiers():
    """Lv2 Farmhouse: porch lanterns and a flag. Lv3 Manor: a stone tower with a copper roof and banner."""
    house = bpy.data.objects["house"]
    root = empty("house-root")
    parent_to(house, root)
    fy = -1.1
    p = []
    for sx in (-1, 1):
        x = sx * 0.5
        p.append(box((0.05, 0.05, 0.25), (x, fy - 0.12, 1.32), C["dark"], round=0))
        p.append(box((0.14, 0.14, 0.18), (x, fy - 0.16, 1.2), C["yellow"], round=0.03, slot="glow"))
    p.append(cyl(0.04, 2.6, (1.95, 0.1, 0), C["wood_dark"], verts=8))
    p.append(ball(0.07, (1.95, 0.1, 2.62), C["yellow"], seg=8, rings=6))
    p.append(box((0.04, 0.6, 0.38), (1.95, -0.22, 2.3), C["red"], round=0.02))
    for k in range(3):
        p.append(box((0.7, 0.14, 0.14), (-1.95 + 0, -0.9 + k * 0.17, 0.07 + (k % 2) * 0.1), C["trunk"], rot=(0, 0, 0.3), round=0.03))
    tier("lv-2-up", p, root)
    tx, ty = -1.85, 0.55
    p = [cyl(0.5, 0.2, (tx, ty, 0), C["stone_dark"], verts=8, round=0.04), cyl(0.42, 2.3, (tx, ty, 0.15), C["stone"], verts=8, round=0.03)]
    for z in (0.7, 1.4):
        p.append(cyl(0.45, 0.1, (tx, ty, z), C["stone_light"], verts=8, round=0.02))
    p.append(box((0.18, 0.08, 0.3), (tx, ty - 0.42, 1.75), C["dark"], round=0.02))
    p.append(cyl(0.56, 0.75, (tx, ty, 2.45), C["copper"], r2=0.0, verts=8))
    p.append(cyl(0.58, 0.08, (tx, ty, 2.42), C["patina"], verts=8))
    p.append(cyl(0.025, 0.5, (tx, ty, 3.15), C["dark"], verts=6))
    p.append(box((0.03, 0.4, 0.22), (tx, ty - 0.21, 3.5), C["yellow"], round=0.01))
    p.append(box((0.5, 0.05, 0.6), (0, -1.17, 1.95), C["red"], round=0.02))
    p.append(cyl(0.1, 0.03, (0, -1.2, 1.95), C["yellow"], verts=10, rot=(math.pi / 2, 0, 0)))
    tier("lv-3-up", p, root)
    root.name = "house-tiers"


# --- new builds ---------------------------------------------------------------------------------


def spikes():
    root = empty("spikes")
    p = [hexp(0.9, 0.12, (0, 0, 0), C["wood_dark"], round=0.04), hexp(0.78, 0.14, (0, 0, 0.02), C["soil"], round=0.04)]
    tier("frame", p, root)
    stakes = empty("stakes", (0, 0, 0), root)
    spots = ring_points(6, 0.52, math.radians(30)) + [(0, 0)] + ring_points(3, 0.27, 0)
    p = []
    for k, (x, y) in enumerate(spots):
        tilt = (x * 0.25, y * 0.25)
        p.append(cyl(0.09, 0.55, (x, y, 0.1), C["wood"] if k % 2 else C["wood_light"], r2=0.0, verts=6, rot=(-tilt[1], tilt[0], 0)))
    tier("lv-1", p, stakes)
    p = []
    for k, (x, y) in enumerate(spots):
        tilt = (x * 0.25, y * 0.25)
        p.append(cyl(0.1, 0.12, (x, y, 0.1), C["wood_dark"], verts=6, rot=(-tilt[1], tilt[0], 0)))
        p.append(cyl(0.09, 0.55, (x, y, 0.2), C["iron_light"] if k % 2 else C["iron"], r2=0.0, verts=6, rot=(-tilt[1], tilt[0], 0)))
    tier("lv-2", p, stakes)


def ballista():
    root = empty("ballista")
    p = [hexp(0.8, 0.28, (0, 0, 0), C["stone_dark"], round=0.06), hexp(0.66, 0.2, (0, 0, 0.26), C["stone"], round=0.05)]
    p.append(cyl(0.45, 0.12, (0, 0, 0.46), C["wood_dark"], verts=12, round=0.03))
    tier("base", p, root)
    pivot = (0, 0, 0.58)
    p = [cyl(0.36, 0.1, (0, 0, 0.56), C["wood"], verts=12, round=0.03)]
    p.append(box((0.12, 0.12, 0.3), (0, 0.1, 0.72), C["wood_dark"], round=0.03))
    # Stock along -Y (three.js +Z), slightly raised at the front.
    p.append(box((0.22, 1.25, 0.14), (0, -0.25, 0.86), C["wood"], round=0.04))
    p.append(box((0.08, 1.1, 0.04), (0, -0.25, 0.95), C["wood_dark"], round=0.01))
    # Bow arms sweep back from the front.
    for sx in (-1, 1):
        p.append(box((0.62, 0.1, 0.1), (sx * 0.32, -0.72, 0.88), C["wood_dark"], rot=(0, 0, sx * -0.35), round=0.03))
        p.append(ball(0.06, (sx * 0.6, -0.58, 0.88), C["copper"], seg=8, rings=6))
    p.append(box((1.1, 0.02, 0.02), (0, -0.48, 0.9), C["cream"], round=0))
    # Loaded bolt with a copper head.
    p.append(cyl(0.035, 0.9, (0, -0.1, 0.99), C["trunk"], verts=6, rot=(math.pi / 2, 0, 0)))
    p.append(cyl(0.07, 0.16, (0, -1.0, 0.99), C["iron_light"], r2=0.0, verts=6, rot=(math.pi / 2, 0, 0)))
    p.append(box((0.12, 0.08, 0.02), (0, 0.25, 0.99), C["red"], round=0))
    head = part(p, "head", base=0.55)
    set_pivot(head, pivot)
    parent_to(head, root)
    p = []
    for x, y in ring_points(6, 0.7, math.radians(30)):
        p.append(box((0.12, 0.12, 0.3), (x, y, 0.15), C["iron"], round=0.03))
    p.append(cyl(0.7, 0.06, (0, 0, 0.25), C["copper"], verts=6, rot=(0, 0, math.radians(30)), round=0.02))
    tier("lv-2-up", p, root)
    p = [box((0.26, 0.5, 0.06), (0, -0.6, 0.8), C["iron"], round=0.02)]
    for sx in (-1, 1):
        p.append(box((0.5, 0.06, 0.06), (sx * 0.34, -0.68, 0.96), C["iron_light"], rot=(0, 0, sx * -0.35), round=0.02))
    tier("head-lv-2-up", p, head)


def workbench():
    p = []
    p.append(box((1.25, 0.7, 0.12), (0, 0, 0.62), C["wood"], round=0.04))
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box((0.1, 0.1, 0.58), (sx * 0.52, sy * 0.25, 0.28), C["wood_dark"], round=0.02))
    p.append(box((1.1, 0.08, 0.08), (0, 0.25, 0.18), C["wood_dark"], round=0.02))
    # Anvil, hammer, saw, planks.
    p.append(box((0.3, 0.18, 0.1), (0.32, 0.05, 0.73), C["iron"], round=0.02))
    p.append(box((0.4, 0.14, 0.08), (0.32, 0.05, 0.84), C["iron_light"], round=0.02))
    p.append(box((0.05, 0.32, 0.05), (-0.05, -0.12, 0.71), C["wood_light"], rot=(0, 0, 0.5), round=0.01))
    p.append(box((0.16, 0.08, 0.08), (0.03, -0.26, 0.72), C["iron"], rot=(0, 0, 0.5), round=0.01))
    p.append(prism_x([(-0.15, 0.68), (0.2, 0.68), (0.2, 0.74), (-0.15, 0.8)], -0.52, -0.2, C["stone_light"], round=0.005))
    for k in range(3):
        p.append(box((0.9, 0.18, 0.05), (-0.05, -0.55 - k * 0.02, 0.03 + k * 0.05), C["wood_light"] if k % 2 else C["wood"], rot=(0, 0, 0.1 * k), round=0.01))
    p.append(rock(0.12, (0.62, -0.42, 0.06), C["stone"], seed=2))
    p.append(ball(0.08, (-0.5, 0.42, 0.06), C["copper"], seg=8, rings=6))
    part(p, "workbench")


def builders(base):
    def wrap(name, extra):
        def build():
            base[name]()
            extra()

        return build

    return {
        "turret": wrap("turret", turret_tiers),
        "wall": wrap("wall", wall_tiers),
        "carrot-farm": wrap("carrot-farm", farm_tiers),
        "house": wrap("house", house_tiers),
        "spikes": spikes,
        "ballista": ballista,
        "workbench": workbench,
    }
