"""Builds PolyGone Wrong GLBs: blender -b --factory-startup --python assets.py -- out_dir [name ...]

Conventions (three.js space after export): origin at the ground centre of the footprint (the average of its
cell centres, as hex.ts footprintCentre), +Y up, facing +Z. Blender authoring: front is -Y, up is +Z.
"""

import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from common import (  # noqa: E402
    SQRT3,
    ball,
    box,
    cyl,
    empty,
    export,
    hexp,
    join,
    parent_to,
    part,
    prism_x,
    reset,
    rock,
    set_pivot,
)

C = {
    "grass": "#8fd16a",
    "leaf": "#62c85a",
    "leaf_dark": "#45a650",
    "leaf_light": "#9be07a",
    "trunk": "#a8693f",
    "wood": "#d39a62",
    "wood_dark": "#9a6038",
    "wood_light": "#f0c48c",
    "cream": "#fbecd0",
    "roof": "#ee6f6c",
    "roof_dark": "#c9505a",
    "window": "#8fd8ff",
    "stone": "#aeadc0",
    "stone_dark": "#83829a",
    "stone_light": "#cbcad8",
    "soil": "#8a5a3c",
    "soil_dark": "#6e452d",
    "carrot": "#ff9233",
    "copper": "#e98a45",
    "copper_light": "#ffb36b",
    "patina": "#6fd2bd",
    "sand": "#f1d28c",
    "sand_dark": "#d9b066",
    "shrub": "#a8c255",
    "shrub_dark": "#86a344",
    "flower": "#ff8fb8",
    "yellow": "#ffd75e",
    "skin": "#ffd3b0",
    "shirt": "#ffffff",
    "overalls": "#4f86d6",
    "hair": "#7a4b2a",
    "hat": "#f5d36b",
    "boot": "#6b4a36",
    "eye": "#2b2233",
    "goblin": "#86d35c",
    "goblin_dark": "#5fae43",
    "rag": "#a07850",
    "wolf": "#8f95ab",
    "wolf_light": "#e1e3ee",
    "wolf_dark": "#5d6176",
    "red": "#ff5a5a",
    "cave": "#7a6a86",
    "cave_dark": "#5b4d68",
    "cave_light": "#958aa3",
    "dark": "#2a2230",
    "steel": "#b9c0d2",
    "moss": "#7cc95e",
}

BUILDERS = {}


def asset(fn):
    BUILDERS[fn.__name__.replace("_", "-")] = fn
    return fn


def cell_xy(q, r):
    """Pointy-top axial cell centre in Blender XY (three.js x = x, z = -y)."""
    return (SQRT3 * (q + r / 2), -1.5 * r)


def eyes(x, y, z, gap, r=0.035, color=C["eye"]):
    return [ball(r, (sx * gap + x, y, z), color, seg=8, rings=6) for sx in (-1, 1)]


# --- builds ---------------------------------------------------------------------------------------


@asset
def house():
    p = []
    # Stone foundation, wooden walls frame, plaster walls.
    p.append(hexp(2.25, 0.16, (0, 0, 0), C["stone"], round=0.06))
    p.append(box((2.9, 2.3, 0.22), (0, 0, 0.27), C["stone_dark"], round=0.05))
    p.append(box((2.8, 2.2, 1.3), (0, 0, 1.03), C["cream"], round=0.04))
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box((0.2, 0.2, 1.36), (sx * 1.4, sy * 1.1, 1.03), C["wood"], round=0.04))
    p.append(box((2.95, 2.35, 0.14), (0, 0, 1.72), C["wood"], round=0.04))
    # Gable attic and roof (ridge along X).
    half, wall_top, pitch = 1.1, 1.78, math.radians(36)
    ridge = wall_top + half * math.tan(pitch)
    p.append(prism_x([(-half, wall_top), (half, wall_top), (0, ridge)], -1.3, 1.3, C["cream"]))
    eave = 1.55
    slab_len = eave / math.cos(pitch)
    for side in (-1, 1):
        cy = side * eave / 2
        cz = ridge - (eave / 2) * math.tan(pitch)
        nx, nz = side * math.sin(pitch), math.cos(pitch)
        p.append(box((3.25, slab_len, 0.18), (0, cy + nx * 0.1, cz + nz * 0.1), C["roof"], rot=(-side * pitch, 0, 0), round=0.06))
        # Shingle steps.
        for k in range(1, 3):
            d = slab_len * k / 3 - slab_len / 2
            p.append(box((3.27, 0.08, 0.06), (0, cy + side * math.cos(pitch) * d + nx * 0.2, cz - math.sin(pitch) * d + nz * 0.2), C["roof_dark"], rot=(-side * pitch, 0, 0), round=0.02))
    p.append(cyl(0.13, 3.35, (-1.675, 0, ridge + 0.14), C["roof_dark"], verts=8, rot=(0, math.pi / 2, 0)))
    # Chimney.
    p.append(box((0.42, 0.42, 1.0), (0.85, 0.45, ridge - 0.05), C["stone"], round=0.05))
    p.append(box((0.52, 0.52, 0.14), (0.85, 0.45, ridge + 0.5), C["stone_dark"], round=0.04))
    # Front door, step and windows (front = -Y).
    fy = -1.1
    p.append(box((0.74, 0.1, 1.02), (0, fy - 0.03, 0.89), C["wood_dark"], round=0.03))
    p.append(box((0.58, 0.1, 0.9), (0, fy - 0.07, 0.83), C["wood"], round=0.03))
    p.append(ball(0.05, (0.18, fy - 0.14, 0.85), C["yellow"], seg=8, rings=6))
    p.append(box((0.9, 0.45, 0.16), (0, fy - 0.3, 0.08), C["stone_light"], round=0.04))
    for sx in (-1, 1):
        x = sx * 0.88
        p.append(box((0.6, 0.08, 0.56), (x, fy - 0.03, 1.08), C["wood"], round=0.03))
        p.append(box((0.46, 0.1, 0.42), (x, fy - 0.05, 1.08), C["window"], round=0.02))
        p.append(box((0.04, 0.12, 0.42), (x, fy - 0.06, 1.08), C["wood"], round=0))
        p.append(box((0.68, 0.24, 0.16), (x, fy - 0.12, 0.76), C["wood_dark"], round=0.03))
        for k in range(4):
            c = C["flower"] if k % 2 == 0 else C["yellow"]
            p.append(ball(0.075, (x - 0.24 + k * 0.16, fy - 0.14, 0.88), C["leaf"], seg=8, rings=6))
            p.append(ball(0.05, (x - 0.24 + k * 0.16, fy - 0.2, 0.92), c, seg=8, rings=6))
    # Side windows.
    for sx in (-1, 1):
        x = sx * 1.4
        p.append(box((0.08, 0.6, 0.56), (x + sx * 0.03, 0, 1.08), C["wood"], round=0.03))
        p.append(box((0.1, 0.46, 0.42), (x + sx * 0.05, 0, 1.08), C["window"], round=0.02))
    # Yard props: barrel, bushes, firewood.
    p.append(cyl(0.26, 0.55, (1.75, -0.95, 0.0), C["wood"], verts=12, smooth=False, round=0.03))
    for z in (0.12, 0.42):
        p.append(cyl(0.275, 0.05, (1.75, -0.95, z), C["wood_dark"], verts=12))
    for x, y, s in ((-1.85, -0.7, 1.0), (-1.75, 0.6, 0.8), (1.8, 0.8, 0.85)):
        p.append(ball(0.38 * s, (x, y, 0.28 * s), C["leaf"], scale=(1, 1, 0.85), seg=10, rings=7))
        p.append(ball(0.26 * s, (x + 0.2 * s, y - 0.15 * s, 0.45 * s), C["leaf_light"], seg=10, rings=7))
    for k in range(3):
        p.append(cyl(0.11, 0.7, (-0.35 + k * 0.23, 1.32, 0.11), C["wood_light"], verts=8, rot=(0, 0, 0), scale=(1, 1, 1)))
    part(p, "house")


@asset
def turret():
    base = []
    base.append(hexp(0.78, 0.3, (0, 0, 0), C["stone_dark"], round=0.06))
    base.append(hexp(0.66, 0.26, (0, 0, 0.28), C["stone"], round=0.06))
    base.append(cyl(0.42, 0.14, (0, 0, 0.52), C["wood_dark"], verts=12, round=0.03))
    base = part(base, "base")
    pivot = (0, 0, 0.64)
    head = []
    head.append(cyl(0.38, 0.12, (0, 0, 0.62), C["wood"], verts=12, round=0.03))
    head.append(box((0.62, 0.62, 0.42), (0, 0.04, 0.94), C["wood"], round=0.09))
    head.append(box((0.66, 0.1, 0.46), (0, -0.25, 0.94), C["wood_dark"], round=0.04))
    # Barrel along Blender -Y (three.js +Z).
    head.append(cyl(0.14, 0.62, (0, -0.2, 0.92), C["copper"], verts=10, rot=(math.pi / 2, 0, 0), round=0.02))
    for y in (-0.55, -0.8):
        head.append(cyl(0.175, 0.08, (0, y, 0.92), C["copper_light"], verts=10, rot=(math.pi / 2, 0, 0), round=0.02))
    head.append(cyl(0.09, 0.02, (0, -0.84, 0.92), C["dark"], verts=10, rot=(math.pi / 2, 0, 0)))
    # Stone hopper (ammo) on top.
    head.append(cyl(0.24, 0.22, (0, 0.12, 1.14), C["wood_dark"], r2=0.3, verts=8, round=0.03))
    for i, (x, y) in enumerate(((-0.08, 0.06), (0.1, 0.12), (0, 0.24), (0.02, 0.1))):
        head.append(rock(0.1, (x, y, 1.36 + (0.05 if i == 3 else 0)), C["stone_light"], seed=i))
    head = part(head, "head", base=0.6)
    set_pivot(head, pivot)
    root = empty("turret")
    parent_to(base, root)
    parent_to(head, root)


@asset
def wall():
    p = [hexp(0.95, 0.3, (0, 0, 0), C["stone_dark"], round=0.06), hexp(0.88, 0.5, (0, 0, 0.28), C["stone"], round=0.05)]
    for k in range(6):
        a = math.radians(60 * k)
        for j, z in enumerate((0.36, 0.56)):
            off = math.radians(14 if (k + j) % 2 else -14)
            x, y = math.cos(a + off) * 0.84, math.sin(a + off) * 0.84
            c = C["stone_light"] if (k + j) % 3 == 0 else C["stone"]
            p.append(box((0.16, 0.5, 0.17), (x, y, z), c, rot=(0, 0, a + off), round=0.04))
    p.append(hexp(0.92, 0.14, (0, 0, 0.76), C["stone"], round=0.05))
    for k in range(3):
        a = math.radians(40 + 120 * k)
        p.append(ball(0.16, (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.9), C["moss"], scale=(1.0, 0.8, 0.35), seg=10, rings=6))
    part(p, "wall")


FARM_CELLS = [(0, 0), (0, -1), (1, -1)]


@asset
def carrot_farm():
    """Origin at the footprint centroid (matches hex.ts footprintCentre); the anchor cell is at three.js z = +1."""
    p = []
    cells = [cell_xy(q, r) for q, r in FARM_CELLS]
    gx = sum(c[0] for c in cells) / 3
    gy = sum(c[1] for c in cells) / 3
    centres = [(x - gx, y - gy) for x, y in cells]
    for i, (x, y) in enumerate(centres):
        p.append(hexp(0.94, 0.14, (x, y, 0), C["wood"], round=0.04))
        p.append(hexp(0.8, 0.2, (x, y, 0.02), C["soil"], round=0.05))
        for k in range(3):
            a = math.radians(90 + 120 * k + 40 * i)
            cx, cy = x + math.cos(a) * 0.42, y + math.sin(a) * 0.42
            p.append(cyl(0.09, 0.08, (cx, cy, 0.18), C["carrot"], verts=8, round=0.02))
            for j in range(3):
                b = math.radians(120 * j + 20 * k)
                p.append(cyl(0.035, 0.32, (cx, cy, 0.22), C["leaf"], r2=0.01, verts=5, rot=(math.cos(b) * 0.4, math.sin(b) * 0.4, 0)))
    # Crate at the triangle centroid holds the stored carrots.
    cx = sum(c[0] for c in centres) / 3
    cy = sum(c[1] for c in centres) / 3
    p.append(box((0.62, 0.5, 0.3), (cx, cy, 0.34), C["wood_light"], round=0.04))
    for sy in (-1, 1):
        p.append(box((0.66, 0.06, 0.1), (cx, cy + sy * 0.24, 0.42), C["wood"], round=0.02))
    # Little sign post.
    sx, sy = centres[0][0] + 0.62, centres[0][1] - 0.2
    p.append(box((0.07, 0.07, 0.5), (sx, sy, 0.25 + 0.1), C["wood_dark"], round=0.02))
    p.append(box((0.32, 0.05, 0.2), (sx, sy - 0.05, 0.6), C["wood_light"], round=0.02))
    p.append(cyl(0.06, 0.02, (sx, sy - 0.08, 0.6), C["carrot"], verts=8, rot=(math.pi / 2, 0, 0)))
    farm = part(p, "farm")
    root = empty("carrot-farm")
    parent_to(farm, root)
    holder = empty("carrots", (cx, cy, 0.4), root)
    spots = [(-0.17, -0.1, 0), (0.0, -0.1, 0), (0.17, -0.1, 0), (-0.09, 0.1, 0.02), (0.09, 0.1, 0.02), (0.0, 0.0, 0.12)]
    for i, (dx, dy, dz) in enumerate(spots):
        c = carrot_mesh(f"carrot-{i + 1}", scale=0.55)
        c.location = (cx + dx, cy + dy, 0.4 + dz)
        parent_to(c, holder)


# --- nature -----------------------------------------------------------------------------------


@asset
def tree():
    p = [cyl(0.2, 1.1, (0, 0, 0), C["trunk"], r2=0.13, verts=8, round=0.02)]
    for k in range(4):
        a = math.radians(45 + 90 * k)
        p.append(ball(0.1, (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.03), C["trunk"], scale=(1.6, 0.9, 0.9), rot=(0, 0, a), seg=8, rings=6))
    for x, y, z, r, c, s in (
        (0, 0, 1.45, 0.8, C["leaf"], 1),
        (0.5, -0.15, 1.25, 0.52, C["leaf_dark"], 2),
        (-0.5, 0.15, 1.3, 0.55, C["leaf_dark"], 3),
        (0.0, 0.45, 1.3, 0.5, C["leaf_dark"], 5),
        (0.1, -0.15, 2.0, 0.55, C["leaf_light"], 4),
    ):
        p.append(rock(r, (x, y, z), c, subdiv=2, jitter=0.07, seed=s))
    for k, (x, y, z) in enumerate(((0.3, -0.55, 1.45), (-0.35, -0.5, 1.2), (0.55, 0.05, 1.6))):
        p.append(ball(0.07, (x, y, z), C["red"], seg=8, rings=6))
    part(p, "tree")


@asset
def tree_stump():
    p = [cyl(0.24, 0.32, (0, 0, 0), C["trunk"], r2=0.2, verts=9, round=0.02), cyl(0.18, 0.03, (0, 0, 0.32), C["wood_light"], verts=9)]
    for k in range(4):
        a = math.radians(45 + 90 * k)
        p.append(ball(0.1, (math.cos(a) * 0.24, math.sin(a) * 0.24, 0.03), C["trunk"], scale=(1.6, 0.9, 0.9), rot=(0, 0, a), seg=8, rings=6))
    for k, (x, y) in enumerate(((0.45, -0.25), (-0.4, -0.35), (0.15, 0.45))):
        p.append(box((0.14, 0.08, 0.05), (x, y, 0.03), C["wood_light"], rot=(0, 0, k * 1.3), round=0.01))
    # Sapling hints at regrowth.
    p.append(cyl(0.02, 0.2, (0.04, -0.02, 0.33), C["leaf_dark"], verts=5))
    p.append(ball(0.07, (0.0, -0.02, 0.52), C["leaf_light"], scale=(1.3, 0.7, 0.5), rot=(0, 0, 0.5), seg=8, rings=5))
    p.append(ball(0.06, (0.09, -0.02, 0.5), C["leaf"], scale=(1.3, 0.7, 0.5), rot=(0, 0, -0.5), seg=8, rings=5))
    part(p, "tree-stump")


@asset
def shrub():
    p = []
    for k, (x, y, r) in enumerate(((0, 0, 0.36), (0.32, -0.15, 0.26), (-0.3, -0.1, 0.27), (0.05, 0.3, 0.25))):
        p.append(rock(r, (x, y, r * 0.75), C["shrub"] if k % 2 == 0 else C["shrub_dark"], subdiv=2, jitter=0.08, seed=k, scale=(1, 1, 0.9)))
    for k, (x, y, z) in enumerate(((0.1, -0.3, 0.5), (-0.28, -0.3, 0.38), (0.38, -0.32, 0.36), (-0.05, 0.1, 0.62))):
        p.append(ball(0.055, (x, y, z), C["flower"] if k % 2 else C["yellow"], seg=8, rings=6))
    part(p, "shrub")


@asset
def mine_entrance():
    p = []
    rnd = random.Random(7)
    for k, (x, y, z, r) in enumerate(((0, 0.25, 0.4, 0.78), (-0.55, 0.05, 0.3, 0.5), (0.55, 0.0, 0.3, 0.5), (-0.2, 0.4, 0.95, 0.42), (0.3, 0.35, 0.85, 0.38), (0.7, 0.45, 0.2, 0.35))):
        p.append(rock(r, (x, y, z), C["stone"] if k % 2 else C["stone_dark"], scale=(1, 0.85, 0.9), seed=rnd.randint(0, 99)))
    # Doorway facing -Y.
    p.append(box((0.62, 0.3, 0.78), (0, -0.42, 0.39), C["dark"], round=0.05))
    for sx in (-1, 1):
        p.append(box((0.12, 0.14, 0.9), (sx * 0.36, -0.55, 0.45), C["wood"], round=0.03))
    p.append(box((0.98, 0.16, 0.14), (0, -0.55, 0.92), C["wood_dark"], round=0.03))
    # Rails poking out.
    for sx in (-1, 1):
        p.append(box((0.04, 0.6, 0.04), (sx * 0.16, -0.75, 0.03), C["stone_dark"], round=0))
    for y in (-0.6, -0.85):
        p.append(box((0.48, 0.08, 0.03), (0, y, 0.015), C["wood_dark"], round=0))
    # Lantern.
    p.append(box((0.03, 0.03, 0.16), (0.36, -0.66, 0.84), C["dark"], round=0))
    p.append(box((0.12, 0.12, 0.15), (0.36, -0.66, 0.7), C["yellow"], round=0.03, slot="glow"))
    part(p, "mine-entrance")


def ore(name, crystals):
    p = []
    for k, (x, y, z, r, c) in enumerate(((0, 0.05, 0.3, 0.42, C["stone"]), (0.33, -0.15, 0.2, 0.28, C["stone_dark"]), (-0.32, -0.1, 0.2, 0.3, C["stone"]), (0.05, 0.3, 0.55, 0.25, C["stone_light"]))):
        p.append(rock(r, (x, y, z), c, scale=(1, 1, 0.85), seed=k + 11))
    for k, (x, y, z, r, c) in enumerate(crystals):
        p.append(rock(r, (x, y, z), c, subdiv=1, jitter=0.25, scale=(0.9, 0.9, 1.3), seed=k + 30))
    part(p, name)


@asset
def stone_ore():
    s, d = "#e4dccb", "#d2c7b1"
    ore("stone-ore", [(0.1, -0.3, 0.45, 0.12, d), (-0.25, -0.3, 0.32, 0.1, s), (0.3, -0.3, 0.32, 0.09, d), (-0.05, -0.15, 0.68, 0.11, s)])


@asset
def copper_ore():
    c, l, t = C["copper"], C["copper_light"], C["patina"]
    ore("copper-ore", [(0.1, -0.32, 0.45, 0.14, c), (-0.25, -0.3, 0.32, 0.12, l), (0.32, -0.3, 0.32, 0.1, t), (-0.05, -0.12, 0.7, 0.13, l), (0.2, 0.15, 0.6, 0.1, t)])


@asset
def ore_depleted():
    p = []
    rnd = random.Random(3)
    for k in range(7):
        a = rnd.random() * math.tau
        d = rnd.random() * 0.45
        r = 0.1 + rnd.random() * 0.12
        p.append(rock(r, (math.cos(a) * d, math.sin(a) * d, r * 0.35), C["stone_dark"] if k % 2 else C["stone"], scale=(1, 1, 0.6), seed=k))
    part(p, "ore-depleted")


@asset
def cave_floor():
    """Flat-top plot hex (vertices on ±X), floor top at y=0. Circumradius 3 * sqrt3 + 1."""
    R = 3 * SQRT3 + 1
    p = [hexp(R, 0.5, (0, 0, -0.5), C["cave"], round=0.08, pointy=False)]
    rnd = random.Random(5)
    # Lighter flagstones scattered over the floor for texture.
    for _ in range(26):
        a = rnd.random() * math.tau
        d = math.sqrt(rnd.random()) * (R - 1.2)
        s = 0.25 + rnd.random() * 0.35
        p.append(hexp(s, 0.03, (math.cos(a) * d, math.sin(a) * d, -0.01), C["cave_light"] if rnd.random() < 0.5 else C["cave_dark"], round=0.01, pointy=rnd.random() < 0.5))
    # Rocky rim along the edges, mostly outside the playable cells.
    for k in range(6):
        a0, a1 = math.radians(60 * k), math.radians(60 * (k + 1))
        for j in range(7):
            t = (j + 0.5) / 7
            x = (math.cos(a0) * (1 - t) + math.cos(a1) * t) * (R + 0.15)
            y = (math.sin(a0) * (1 - t) + math.sin(a1) * t) * (R + 0.15)
            r = 0.45 + rnd.random() * 0.35
            p.append(rock(r, (x, y, r * 0.3), C["cave_dark"] if j % 2 else C["cave"], scale=(1, 1, 1.4 + rnd.random()), seed=k * 10 + j))
        # Stalagmites at the corners.
        x, y = math.cos(a0) * (R + 0.1), math.sin(a0) * (R + 0.1)
        p.append(cyl(0.5, 1.8 + rnd.random(), (x, y, -0.2), C["cave_light"], r2=0.05, verts=7, round=0.04))
        if k % 2 == 0:
            p.append(rock(0.14, (x * 0.93, y * 0.93, 0.15), C["patina"], scale=(0.8, 0.8, 1.6), seed=k))
    part(p, "cave-floor", shade=False)


# --- characters ----------------------------------------------------------------------------------


def limbs(root, parts):
    for name, objs, pivot in parts:
        obj = part(objs, name)
        set_pivot(obj, pivot)
        parent_to(obj, root)
    return root


@asset
def player():
    root = empty("player")
    body = [
        ball(0.2, (0, 0, 0.44), C["overalls"], scale=(1, 0.85, 1.05)),
        ball(0.17, (0, 0, 0.56), C["shirt"], scale=(1.05, 0.85, 0.7)),
        box((0.22, 0.05, 0.12), (0, -0.17, 0.48), C["overalls"], round=0.03),
        ball(0.27, (0, 0, 0.9), C["skin"], scale=(1, 0.95, 0.95)),
        ball(0.275, (0, 0.03, 0.95), C["hair"], scale=(1, 0.95, 0.9)),
        cyl(0.42, 0.04, (0, 0, 1.06), C["hat"], verts=16, round=0.015),
        cyl(0.22, 0.16, (0, 0, 1.06), C["hat"], r2=0.18, verts=12, round=0.03),
        cyl(0.225, 0.04, (0, 0, 1.1), C["red"], verts=12),
        ball(0.06, (0, -0.26, 0.86), C["skin"], seg=8, rings=6),
        *eyes(0, -0.245, 0.92, 0.09, r=0.04),
        ball(0.04, (0.15, -0.22, 0.85), C["flower"], scale=(1, 0.4, 0.7), seg=8, rings=6),
        ball(0.04, (-0.15, -0.22, 0.85), C["flower"], scale=(1, 0.4, 0.7), seg=8, rings=6),
    ]
    hair_front = box((0.42, 0.08, 0.1), (0, -0.2, 1.02), C["hair"], round=0.04)
    body.append(hair_front)
    limbs(root, [("body", body, (0, 0, 0.3))])
    for side, sx in (("l", 1), ("r", -1)):
        leg = [cyl(0.075, 0.2, (sx * 0.09, 0, 0.08), C["overalls"], verts=8), ball(0.085, (sx * 0.09, -0.03, 0.06), C["boot"], scale=(1, 1.3, 0.75), seg=10, rings=6)]
        limbs(root, [(f"leg-{side}", leg, (sx * 0.09, 0, 0.3))])
        arm = [cyl(0.055, 0.22, (sx * 0.22, 0, 0.36), C["shirt"], verts=8), ball(0.065, (sx * 0.22, 0, 0.34), C["skin"], seg=8, rings=6)]
        limbs(root, [(f"arm-{side}", arm, (sx * 0.22, 0, 0.58))])
    hand = bpy.data.objects["arm-r"]
    empty("hand-r", (-0.22, 0, 0.34), hand)


@asset
def goblin():
    root = empty("goblin")
    body = [
        ball(0.2, (0, 0, 0.38), C["rag"], scale=(1, 0.85, 1.0)),
        box((0.36, 0.3, 0.06), (0, 0, 0.3), C["wood_dark"], round=0.02),
        ball(0.24, (0, 0, 0.72), C["goblin"], scale=(1.05, 0.95, 0.9)),
        *eyes(0, -0.21, 0.76, 0.09, r=0.05, color=C["yellow"]),
        *eyes(0, -0.245, 0.76, 0.09, r=0.025),
        ball(0.06, (0, -0.24, 0.68), C["goblin_dark"], scale=(1, 1, 1.2), seg=8, rings=6),
        box((0.14, 0.03, 0.03), (0, -0.21, 0.6), C["dark"], round=0.01),
    ]
    for sx in (-1, 1):
        body.append(cyl(0.09, 0.32, (sx * 0.2, 0, 0.75), C["goblin"], r2=0.01, verts=6, rot=(0, sx * math.radians(70), 0)))
    limbs(root, [("body", body, (0, 0, 0.25))])
    for side, sx in (("l", 1), ("r", -1)):
        limbs(root, [(f"leg-{side}", [cyl(0.06, 0.2, (sx * 0.08, 0, 0.04), C["goblin_dark"], verts=8), ball(0.07, (sx * 0.08, -0.03, 0.04), C["goblin_dark"], scale=(1, 1.3, 0.7), seg=8, rings=6)], (sx * 0.08, 0, 0.25))])
        arm = [cyl(0.05, 0.22, (sx * 0.2, 0, 0.25), C["goblin"], verts=8), ball(0.06, (sx * 0.2, 0, 0.24), C["goblin_dark"], seg=8, rings=6)]
        if side == "r":
            arm.append(cyl(0.05, 0.42, (sx * 0.2, 0.0, 0.2), C["wood"], r2=0.09, verts=8, rot=(math.radians(70), 0, 0)))
        limbs(root, [(f"arm-{side}", arm, (sx * 0.2, 0, 0.47))])


@asset
def wolf():
    root = empty("wolf")
    body = [
        ball(0.26, (0, 0.05, 0.52), C["wolf"], scale=(0.85, 1.55, 0.85)),
        ball(0.2, (0, -0.3, 0.55), C["wolf_light"], scale=(0.9, 0.8, 0.9)),
        ball(0.2, (0, -0.42, 0.74), C["wolf"], scale=(1, 1, 0.95)),
        ball(0.1, (0, -0.62, 0.69), C["wolf_light"], scale=(0.8, 1.3, 0.7), seg=10, rings=7),
        ball(0.04, (0, -0.75, 0.71), C["dark"], seg=8, rings=6),
        *eyes(0, -0.57, 0.8, 0.08, r=0.035, color=C["red"]),
    ]
    for sx in (-1, 1):
        body.append(cyl(0.08, 0.2, (sx * 0.11, -0.4, 0.86), C["wolf_dark"], r2=0.0, verts=4, rot=(0, sx * 0.25, 0)))
    limbs(root, [("body", body, (0, 0, 0.5))])
    for name, x, y in (("leg-fl", 0.12, -0.25), ("leg-fr", -0.12, -0.25), ("leg-bl", 0.12, 0.35), ("leg-br", -0.12, 0.35)):
        limbs(root, [(name, [cyl(0.06, 0.38, (x, y, 0.02), C["wolf_dark"], r2=0.05, verts=8), ball(0.065, (x, y - 0.02, 0.03), C["wolf_light"], scale=(1, 1.2, 0.6), seg=8, rings=6)], (x, y, 0.42))])
    ta = math.radians(-105)
    tip = (0, 0.42 - math.sin(ta) * 0.4, 0.6 + math.cos(ta) * 0.4)
    tail = [cyl(0.09, 0.4, (0, 0.42, 0.6), C["wolf"], r2=0.05, verts=8, rot=(ta, 0, 0), smooth=True), ball(0.07, tip, C["wolf_light"], seg=8, rings=6)]
    limbs(root, [("tail", tail, (0, 0.42, 0.6))])


@asset
def dweller():
    root = empty("dweller")
    body = [ball(0.32, (0, 0, 0.2), C["sand"], scale=(1, 1.1, 0.75), seg=16, rings=10)]
    for k in range(5):
        a = math.radians(-60 + 30 * k)
        body.append(cyl(0.06, 0.16, (math.sin(a) * 0.12, 0.08 + math.cos(a) * 0.12, 0.36), C["sand_dark"], r2=0.0, verts=5, rot=(-0.4, math.sin(a) * 0.5, 0)))
    for sx in (-1, 1):
        body.append(ball(0.09, (sx * 0.13, -0.24, 0.38), C["shirt"], seg=10, rings=7))
        body.append(ball(0.05, (sx * 0.13, -0.315, 0.39), C["dark"], seg=8, rings=6))
        body.append(ball(0.07, (sx * 0.27, -0.25, 0.04), C["sand_dark"], scale=(1, 1.3, 0.6), seg=8, rings=6))
    body.append(box((0.16, 0.03, 0.03), (0, -0.35, 0.16), C["dark"], round=0.01, rot=(0, 0.2, 0)))
    limbs(root, [("body", body, (0, 0, 0))])
    loot = carrot_mesh("loot", scale=0.7)
    loot.location = (0, 0.15, 0.4)
    loot.rotation_euler = (0, 0.4, 0)
    parent_to(loot, root)


# --- items (pickups / held tools) ---------------------------------------------------------------


def carrot_mesh(name, scale=1.0):
    s = scale
    p = [cyl(0.12 * s, 0.42 * s, (0, 0, 0), C["carrot"], r2=0.025 * s, verts=10, rot=(math.pi / 2, 0, 0), smooth=True)]
    p.append(ball(0.12 * s, (0, 0, 0), C["carrot"], scale=(1, 0.5, 1), seg=10, rings=6))
    for k in range(3):
        b = math.radians(-30 + 30 * k)
        p.append(cyl(0.04 * s, 0.26 * s, (0, 0.02 * s, 0), C["leaf"], r2=0.01 * s, verts=5, rot=(-math.pi / 2 + b * 0.6, b, 0)))
    obj = join(p, name)
    # Lie on the ground, origin at the ground centre of the bounding box.
    for v in obj.data.vertices:
        v.co.z += 0.12 * s
        v.co.y += 0.08 * s
    return obj


@asset
def carrot():
    part(carrot_mesh("carrot"), "carrot", base=0)


@asset
def stone():
    part([rock(0.2, (0, 0, 0.14), C["stone_dark"], scale=(1, 0.9, 0.75), seed=2), rock(0.12, (0.16, -0.1, 0.09), C["stone"], scale=(1, 1, 0.8), seed=5)], "stone")


@asset
def wood():
    p = []
    for k, (x, z) in enumerate(((-0.13, 0.1), (0.13, 0.1), (0, 0.29))):
        p.append(cyl(0.11, 0.6, (x, 0.3, z), C["trunk"], verts=8, rot=(math.pi / 2, 0, 0), round=0.02))
        p.append(cyl(0.085, 0.01, (x, -0.305, z), C["wood_light"], verts=8, rot=(math.pi / 2, 0, 0)))
    part(p, "wood")


@asset
def copper():
    p = [rock(0.17, (0, 0, 0.13), C["copper"], scale=(1, 0.9, 0.8), seed=8), rock(0.1, (0.14, -0.08, 0.08), C["copper_light"], seed=3), rock(0.07, (-0.13, -0.08, 0.06), C["patina"], seed=4)]
    part(p, "copper")


def handle():
    return [cyl(0.035, 0.75, (0, 0, -0.1), C["wood"], verts=8, round=0.01), cyl(0.045, 0.14, (0, 0, -0.1), C["wood_dark"], verts=8)]


@asset
def pickaxe():
    """Origin at the grip; handle along +Y (three.js), pick head arcs across Z."""
    p = handle()
    p.append(cyl(0.065, 0.12, (0, 0, 0.54), C["wood_dark"], verts=8, round=0.01))
    pts = [(y, 0.6 - 0.22 * (y / 0.4) ** 2) for y in (-0.4 + 0.1 * k for k in range(9))]
    for (y0, z0), (y1, z1) in zip(pts, pts[1:]):
        r = 0.06 - 0.035 * max(abs(y0), abs(y1)) / 0.4
        p.append(cyl(r, math.hypot(y1 - y0, z1 - z0) + 0.02, (0, y0, z0), C["steel"], r2=r * 0.9, verts=6, rot=(math.atan2(-(y1 - y0), z1 - z0), 0, 0)))
    part(p, "pickaxe", shade=False)


@asset
def axe():
    p = handle()
    blade = [(0.0, 0.48), (0.0, 0.66), (-0.14, 0.72), (-0.24, 0.72), (-0.24, 0.42), (-0.14, 0.42)]
    p.append(prism_x(blade, -0.045, 0.045, C["steel"], round=0.015))
    p.append(prism_x([(-0.27, 0.43), (-0.22, 0.43), (-0.22, 0.71), (-0.27, 0.71)], -0.035, 0.035, "#eef1f8", round=0.01))
    p.append(box((0.12, 0.14, 0.22), (0, 0.03, 0.57), C["wood_dark"], round=0.03))
    part(p, "axe", shade=False)


# Terrain & biomes models live in terrain.py.
import terrain  # noqa: E402

BUILDERS.update(terrain.BUILDERS)

# Upgrades & economy: tier nodes on existing builds plus new builds, in economy.py.
import economy  # noqa: E402

BUILDERS.update(economy.builders(dict(BUILDERS)))


# Night threats: new enemies, in night.py.
import night  # noqa: E402

BUILDERS.update(night.BUILDERS)


def main():
    args = sys.argv[sys.argv.index("--") + 1 :]
    out_dir = args[0]
    names = args[1:] or list(BUILDERS)
    os.makedirs(out_dir, exist_ok=True)
    for name in names:
        reset()
        BUILDERS[name]()
        export(os.path.join(out_dir, f"{name}.glb"))


main()
