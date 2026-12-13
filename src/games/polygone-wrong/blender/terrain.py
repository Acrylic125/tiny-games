"""Terrain & biomes models (pines, boulders, crags, clay, berry bushes, reeds, iron ore, ruins, new items).

Registered into assets.py's BUILDERS, so `pnpm assets:polygone [name ...]` builds them like any other asset.
Same conventions: Blender Z-up, front -Y, origin at the cell's ground centre, one unit = a cell circumradius.
"""

import math
import random

from common import ball, box, cyl, part, rock

C = {
    "leaf": "#62c85a",
    "leaf_dark": "#45a650",
    "leaf_light": "#9be07a",
    "pine": "#3f9a62",
    "pine_dark": "#2f7f55",
    "pine_light": "#5bb97a",
    "snow": "#f4f8ff",
    "snow_shade": "#dfe8f5",
    "trunk": "#a8693f",
    "wood": "#d39a62",
    "wood_dark": "#9a6038",
    "wood_light": "#f0c48c",
    "stone": "#aeadc0",
    "stone_dark": "#83829a",
    "stone_light": "#cbcad8",
    "moss": "#7cc95e",
    "clay": "#d0835a",
    "clay_dark": "#a9603f",
    "clay_light": "#e8a57c",
    "berry": "#e2405f",
    "berry_dark": "#a92b4c",
    "blueberry": "#5a63d6",
    "reed": "#8fae4a",
    "reed_dark": "#6f8f38",
    "cattail": "#8a5a3c",
    "iron": "#7f8aa8",
    "iron_light": "#b6c0dc",
    "rust": "#d07a45",
    "ruin": "#efe2c6",
    "ruin_dark": "#cdbd9c",
    "gold": "#ffd75e",
    "gold_dark": "#d9a93a",
    "dark": "#2a2230",
}

BUILDERS = {}


def asset(fn):
    BUILDERS[fn.__name__.replace("_", "-")] = fn
    return fn


def scatter_rocks(count, radius, size, colours, seed, z_scale=0.6):
    rnd = random.Random(seed)
    out = []
    for k in range(count):
        a = rnd.random() * math.tau
        d = radius * (0.4 + rnd.random() * 0.6)
        r = size * (0.6 + rnd.random() * 0.6)
        out.append(rock(r, (math.cos(a) * d, math.sin(a) * d, r * 0.3), colours[k % len(colours)], scale=(1, 1, z_scale), seed=seed * 10 + k))
    return out


# --- overworld resources ---------------------------------------------------------------------------


@asset
def pine():
    p = [cyl(0.16, 0.55, (0, 0, 0), C["trunk"], r2=0.11, verts=8, round=0.02)]
    for k in range(3):
        a = math.radians(30 + 120 * k)
        p.append(ball(0.08, (math.cos(a) * 0.15, math.sin(a) * 0.15, 0.03), C["trunk"], scale=(1.6, 0.9, 0.9), rot=(0, 0, a), seg=8, rings=6))
    tiers = ((0.78, 0.4, 0.75, C["pine_dark"]), (0.62, 0.85, 0.7, C["pine"]), (0.44, 1.28, 0.62, C["pine_light"]))
    for k, (r, z, h, colour) in enumerate(tiers):
        p.append(cyl(r, h, (0, 0, z), colour, r2=0.04, verts=9, round=0.05))
        # Snow settles on the upper half of each tier as a paler cap.
        p.append(cyl(r * 0.64, h * 0.5, (0, 0, z + h * 0.42), C["snow"] if k else C["snow_shade"], r2=0.05, verts=9, round=0.03))
    p.append(ball(0.09, (0, 0, 1.9), C["snow"], seg=8, rings=6))
    part(p, "pine")


@asset
def boulder():
    p = [
        rock(0.55, (0, 0.05, 0.38), C["stone"], scale=(1.1, 1, 0.85), subdiv=2, jitter=0.12, seed=41),
        rock(0.32, (0.48, -0.22, 0.2), C["stone_dark"], scale=(1, 1, 0.8), subdiv=2, jitter=0.15, seed=42),
        rock(0.24, (-0.45, -0.25, 0.15), C["stone_light"], scale=(1, 1, 0.75), subdiv=2, jitter=0.15, seed=43),
        # Moss on the crown says "surface rock", unlike the cave ores.
        rock(0.33, (-0.05, 0.1, 0.78), C["moss"], scale=(1.1, 1, 0.3), subdiv=2, jitter=0.1, seed=44),
    ]
    p += scatter_rocks(3, 0.65, 0.07, [C["stone_dark"], C["stone"]], 5)
    part(p, "boulder")


@asset
def crag():
    p = []
    for k, (x, y, z, r, sz) in enumerate(((0, 0.1, 0.0, 0.55, 2.6), (0.42, -0.2, 0.0, 0.38, 1.7), (-0.4, -0.15, 0.0, 0.34, 1.3), (0.05, -0.45, 0.0, 0.25, 0.9))):
        colour = (C["stone_dark"], C["stone"], C["stone_light"], C["stone"])[k]
        p.append(rock(r, (x, y, z + r * sz * 0.5), colour, scale=(1, 1, sz), subdiv=1, jitter=0.12, seed=60 + k))
    p.append(rock(0.3, (0.02, 0.12, 1.45), C["moss"], scale=(1.2, 1.1, 0.35), subdiv=2, jitter=0.1, seed=70))
    for k, (x, y) in enumerate(((0.1, 0.2), (-0.1, 0.05))):
        p.append(cyl(0.03, 0.22, (x, y, 1.5), C["leaf_dark"], r2=0.0, verts=4, rot=(0.25 * (k - 0.5), 0.2, 0)))
    part(p, "crag")


def clay_lumps(seed):
    p = [rock(0.62, (0, 0, 0.02), C["clay"], scale=(1.1, 1, 0.32), subdiv=2, jitter=0.08, seed=seed)]
    # Wet darker rim and smoothed light ridges, like a riverbank cut.
    p.append(rock(0.7, (0, 0, -0.03), C["clay_dark"], scale=(1.1, 1, 0.2), subdiv=2, jitter=0.05, seed=seed + 1))
    for k, (x, y) in enumerate(((0.2, -0.15), (-0.25, 0.1), (0.05, 0.3))):
        p.append(ball(0.14, (x, y, 0.2), C["clay_light"], scale=(1.4, 0.8, 0.45), rot=(0, 0, k * 1.1), seg=10, rings=6))
    return p


@asset
def clay_deposit():
    p = clay_lumps(80)
    p.append(cyl(0.025, 0.55, (0.42, 0.25, 0.1), C["wood"], verts=6, rot=(0.35, -0.3, 0)))
    p.append(box((0.16, 0.04, 0.2), (0.32, 0.18, 0.08), C["dark"], rot=(0.35, -0.3, 0), round=0.015))
    part(p, "clay-deposit")


def bush(seed):
    p = []
    for k, (x, y, r) in enumerate(((0, 0, 0.42), (0.34, -0.12, 0.3), (-0.33, -0.08, 0.31), (0.05, 0.32, 0.3), (0.02, -0.12, 0.38))):
        z = r * 0.85 + (0.2 if k == 4 else 0)
        colour = (C["leaf"], C["leaf_dark"], C["leaf_dark"], C["leaf_dark"], C["leaf_light"])[k]
        p.append(rock(r, (x, y, z), colour, subdiv=2, jitter=0.07, seed=seed + k, scale=(1, 1, 0.9)))
    return p


@asset
def berry_bush():
    p = bush(90)
    rnd = random.Random(9)
    for k in range(11):
        a = rnd.uniform(-2.6, 0.5)
        z = 0.35 + rnd.random() * 0.45
        d = 0.42 + 0.08 * math.sin(z * 3)
        colour = C["blueberry"] if k % 4 == 3 else C["berry"]
        p.append(ball(0.075, (math.cos(a) * d, math.sin(a) * d, z), colour, seg=10, rings=7))
        p.append(ball(0.02, (math.cos(a) * (d + 0.06), math.sin(a) * (d + 0.06), z + 0.03), "#ffffff", seg=6, rings=4))
    part(p, "berry-bush")


@asset
def berry_bush_picked():
    p = bush(90)
    rnd = random.Random(9)
    # A few small green berries promise the next crop.
    for _ in range(4):
        a = rnd.uniform(-2.6, 0.5)
        z = 0.4 + rnd.random() * 0.35
        p.append(ball(0.045, (math.cos(a) * 0.44, math.sin(a) * 0.44, z), C["leaf_light"], seg=8, rings=6))
    part(p, "berry-bush-picked")


@asset
def reeds():
    p = []
    rnd = random.Random(12)
    for k in range(9):
        a = rnd.random() * math.tau
        d = rnd.random() * 0.4
        x, y = math.cos(a) * d, math.sin(a) * d
        h = 0.7 + rnd.random() * 0.55
        tilt = (rnd.uniform(-0.15, 0.15), rnd.uniform(-0.15, 0.15), 0)
        p.append(cyl(0.035, h, (x, y, 0), C["reed"] if k % 2 else C["reed_dark"], r2=0.015, verts=5, rot=tilt))
        if k % 3 == 0:
            p.append(cyl(0.06, 0.22, (x + tilt[1] * h, y - tilt[0] * h, h * 0.72), C["cattail"], verts=8, round=0.03, rot=tilt))
    for k in range(4):
        a = k * 1.6
        p.append(ball(0.18, (math.cos(a) * 0.35, math.sin(a) * 0.35, 0.02), C["reed_dark"], scale=(1.8, 0.5, 0.2), rot=(0, 0, a), seg=8, rings=4))
    part(p, "reeds")


# --- mines ------------------------------------------------------------------------------------------


@asset
def iron_ore():
    p = []
    for k, (x, y, z, r, c) in enumerate(((0, 0.05, 0.3, 0.42, C["stone_dark"]), (0.33, -0.15, 0.2, 0.28, C["stone"]), (-0.32, -0.1, 0.2, 0.3, C["stone_dark"]), (0.05, 0.3, 0.55, 0.25, C["stone"]))):
        p.append(rock(r, (x, y, z), c, scale=(1, 1, 0.85), seed=k + 11))
    # Blocky metallic chunks with rust spots, distinct from copper's round crystals.
    for k, (x, y, z, s) in enumerate(((0.12, -0.32, 0.42, 0.2), (-0.24, -0.3, 0.3, 0.16), (0.3, -0.26, 0.28, 0.13), (-0.02, -0.12, 0.68, 0.17))):
        p.append(box((s, s * 0.9, s * 1.1), (x, y, z), C["iron"] if k % 2 else C["iron_light"], rot=(0.4 * k, 0.3, 0.7 * k), round=0.025))
    for x, y, z in ((0.0, -0.4, 0.25), (-0.35, -0.2, 0.42), (0.38, -0.1, 0.4)):
        p.append(ball(0.05, (x, y, z), C["rust"], scale=(1, 0.5, 1), seg=8, rings=5))
    part(p, "iron-ore")


# --- ruins ------------------------------------------------------------------------------------------


@asset
def pillar():
    p = [cyl(0.42, 0.16, (0, 0, 0), C["ruin_dark"], verts=8, round=0.03), cyl(0.3, 0.95, (0, 0, 0.16), C["ruin"], verts=10, round=0.02)]
    # Broken, slanted top: a tilted short drum.
    p.append(cyl(0.3, 0.22, (0.02, 0, 1.06), C["ruin"], verts=10, rot=(0.25, 0.15, 0), round=0.03))
    # Fluting.
    for k in range(5):
        a = k * math.tau / 5 + 0.3
        p.append(box((0.05, 0.05, 0.8), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.6), C["ruin_dark"], round=0.02))
    p.append(cyl(0.29, 0.3, (0.55, -0.25, 0.0), C["ruin"], verts=10, rot=(math.pi / 2, 0, 0.6), round=0.03))
    p.append(rock(0.22, (-0.05, 0.05, 1.28), C["moss"], scale=(1.2, 1, 0.3), subdiv=2, jitter=0.1, seed=95))
    p += scatter_rocks(3, 0.55, 0.08, [C["ruin_dark"], C["ruin"]], 9)
    part(p, "pillar")


def chest_base():
    p = [box((0.78, 0.52, 0.42), (0, 0, 0.21), C["wood"], round=0.04)]
    for x in (-0.28, 0.28):
        p.append(box((0.09, 0.56, 0.46), (x, 0, 0.23), C["gold_dark"], round=0.02))
    for x in (-0.36, 0.36):
        for y in (-0.24, 0.24):
            p.append(box((0.08, 0.08, 0.44), (x, y, 0.22), C["wood_dark"], round=0.02))
    return p


@asset
def chest():
    p = chest_base()
    # Rounded lid, closed.
    p.append(cyl(0.27, 0.8, (-0.4, 0, 0.42), C["wood_dark"], verts=12, rot=(0, math.pi / 2, 0), scale=(1, 0.95, 1), round=0.03))
    for x in (-0.28, 0.28):
        p.append(cyl(0.285, 0.09, (x - 0.045, 0, 0.42), C["gold"], verts=12, rot=(0, math.pi / 2, 0), scale=(1, 0.95, 1)))
    p.append(box((0.14, 0.06, 0.16), (0, -0.28, 0.42), C["gold"], round=0.02, slot="glow"))
    part(p, "chest")


@asset
def chest_open():
    p = chest_base()
    p.append(box((0.66, 0.4, 0.05), (0, 0, 0.4), C["dark"], round=0))
    # Lid flipped back, resting open.
    p.append(box((0.8, 0.12, 0.42), (0, 0.33, 0.6), C["wood_dark"], rot=(-0.35, 0, 0), round=0.04))
    for x in (-0.28, 0.28):
        p.append(box((0.09, 0.14, 0.44), (x, 0.34, 0.6), C["gold_dark"], rot=(-0.35, 0, 0), round=0.02))
    p.append(ball(0.05, (0.15, 0.05, 0.43), C["gold"], seg=8, rings=5))
    part(p, "chest-open")


# --- items ------------------------------------------------------------------------------------------


@asset
def berries():
    p = []
    for k, (x, y, z) in enumerate(((0, 0, 0.1), (0.13, 0.06, 0.09), (-0.1, 0.09, 0.09), (0.04, -0.12, 0.09))):
        p.append(ball(0.1, (x, y, z), C["berry"] if k != 3 else C["blueberry"], seg=12, rings=8))
        p.append(ball(0.025, (x - 0.03, y - 0.06, z + 0.05), "#ffffff", seg=6, rings=4))
    p.append(ball(0.09, (0.02, 0.18, 0.18), C["leaf"], scale=(1.6, 0.8, 0.3), rot=(0, 0, 0.4), seg=8, rings=5))
    part(p, "berries", shade=False)


@asset
def clay():
    p = [box((0.42, 0.26, 0.18), (0, 0, 0.09), C["clay"], round=0.05), box((0.3, 0.22, 0.14), (0.05, 0.02, 0.24), C["clay_light"], rot=(0, 0, 0.3), round=0.05)]
    part(p, "clay", shade=False)


@asset
def iron():
    p = []
    for k, (x, y, z) in enumerate(((-0.1, 0, 0.07), (0.12, 0.02, 0.07), (0.01, 0.01, 0.2))):
        p.append(cyl(0.2, 0.14, (x, y, z - 0.07), C["iron_light"] if k == 2 else C["iron"], r2=0.15, verts=4, rot=(0, 0, math.pi / 4), scale=(1.4, 0.7, 1), round=0.02))
    part(p, "iron", shade=False)
