"""Night-threat enemies (bat, brute, bomber, spitter, burrower, shaman, ogre boss).

Registered into assets.py's BUILDERS, so `pnpm assets:polygone [name ...]` builds them like any other asset.
Same conventions: Blender Z-up, front -Y, origin at the ground centre, one unit = a cell circumradius. Units
are about 1 unit tall (the ogre ~1.5). Animated parts are separate nodes with their pivot at the joint; the
names match enemy-view.ts: body, leg-l/r, arm-l/r, wing-l/r, head, fuse, drill, staff.
"""

import math

from common import ball, box, cyl, empty, parent_to, part, set_pivot

C = {
    "eye": "#2b2233",
    "white": "#ffffff",
    "red": "#ff5a5a",
    "yellow": "#ffd75e",
    "dark": "#2a2230",
    "steel": "#b9c0d2",
    "steel_dark": "#7d859c",
    "wood": "#d39a62",
    "wood_dark": "#9a6038",
    "cream": "#fff1d6",
    "rag": "#a07850",
    "bat": "#6c5a8e",
    "bat_dark": "#4b3d66",
    "bat_wing": "#8d74b8",
    "brute": "#9a8fb5",
    "brute_dark": "#6f6590",
    "moss": "#7cc95e",
    "bomb": "#3b3548",
    "bomb_band": "#ff8a3d",
    "spitter": "#5cc6a8",
    "spitter_dark": "#3a8f7c",
    "spitter_belly": "#d8f7c9",
    "toad_spot": "#b66bd6",
    "toad_sac": "#c5f26b",
    "mole": "#8a5a3c",
    "mole_dark": "#5e3b26",
    "mole_nose": "#ff9ab0",
    "robe": "#9b5fd1",
    "robe_dark": "#6f3fa3",
    "goblin": "#86d35c",
    "goblin_dark": "#5fae43",
    "orb": "#7dffb0",
    "ogre": "#d0735a",
    "ogre_dark": "#a3523f",
    "gold": "#ffcf4a",
}

BUILDERS = {}


def asset(fn):
    BUILDERS[fn.__name__.replace("_", "-")] = fn
    return fn


def limbs(root, parts):
    for name, objs, pivot in parts:
        obj = part(objs, name)
        set_pivot(obj, pivot)
        parent_to(obj, root)
    return root


def eyes(x, y, z, gap, r=0.04, color=C["eye"]):
    return [ball(r, (sx * gap + x, y, z), color, seg=8, rings=6) for sx in (-1, 1)]


def legs(root, color, foot, gap, hip, length=0.2, r=0.07):
    for side, sx in (("l", 1), ("r", -1)):
        leg = [
            cyl(r, length, (sx * gap, 0, 0.04), color, verts=8),
            ball(r * 1.15, (sx * gap, -0.03, 0.05), foot, scale=(1, 1.35, 0.7), seg=8, rings=6),
        ]
        limbs(root, [(f"leg-{side}", leg, (sx * gap, 0, hip))])


@asset
def bat():
    root = empty("bat")
    body = [
        ball(0.2, (0, 0, 0.9), C["bat"], scale=(1, 0.9, 1)),
        ball(0.13, (0, 0.02, 0.76), C["bat_dark"], scale=(1, 0.9, 1)),
        *eyes(0, -0.17, 0.95, 0.07, r=0.045, color=C["red"]),
        *eyes(0, -0.2, 0.95, 0.07, r=0.02, color=C["white"]),
    ]
    for sx in (-1, 1):
        body.append(cyl(0.06, 0.2, (sx * 0.1, 0, 1.03), C["bat_dark"], r2=0.0, verts=4, rot=(0, sx * 0.35, 0)))
        body.append(cyl(0.02, 0.07, (sx * 0.05, -0.17, 0.85), C["white"], r2=0.0, verts=4, rot=(math.pi, 0, 0)))
    limbs(root, [("body", body, (0, 0, 0.9))])
    for side, sx in (("l", 1), ("r", -1)):
        wing = [
            box((0.42, 0.26, 0.03), (sx * 0.38, 0.02, 0.93), C["bat_wing"], round=0.012),
            box((0.26, 0.18, 0.03), (sx * 0.66, 0.06, 0.9), C["bat_wing"], round=0.012, rot=(0, sx * -0.35, 0)),
            cyl(0.02, 0.6, (sx * 0.16, -0.1, 0.95), C["bat_dark"], verts=6, rot=(0, sx * math.radians(90), 0)),
        ]
        limbs(root, [(f"wing-{side}", wing, (sx * 0.15, 0, 0.93))])


@asset
def brute():
    root = empty("brute")
    body = [
        ball(0.4, (0, 0.04, 0.68), C["brute"], scale=(1.15, 0.95, 1.0)),
        ball(0.3, (0, -0.12, 0.6), C["brute_dark"], scale=(1, 0.7, 0.9)),
        ball(0.22, (0, -0.3, 0.98), C["brute"], scale=(1.1, 0.95, 0.9)),
        cyl(0.2, 0.1, (0, -0.24, 1.1), C["steel"], r2=0.15, verts=10, round=0.02),
        *eyes(0, -0.5, 1.0, 0.08, r=0.045, color=C["yellow"]),
        *eyes(0, -0.53, 1.0, 0.08, r=0.022),
        box((0.22, 0.04, 0.05), (0, -0.5, 0.88), C["dark"], round=0.015),
        *[cyl(0.03, 0.08, (sx * 0.07, -0.5, 0.86), C["cream"], r2=0.0, verts=4) for sx in (-1, 1)],
        ball(0.12, (0.18, 0.2, 0.98), C["moss"], scale=(1, 1, 0.5), seg=8, rings=6),
        ball(0.1, (-0.2, 0.16, 0.92), C["moss"], scale=(1, 1, 0.5), seg=8, rings=6),
        box((0.6, 0.38, 0.12), (0, 0.02, 0.4), C["rag"], round=0.04),
    ]
    limbs(root, [("body", body, (0, 0, 0.35))])
    legs(root, C["brute_dark"], C["brute_dark"], 0.18, 0.35, length=0.3, r=0.1)
    for side, sx in (("l", 1), ("r", -1)):
        arm = [
            cyl(0.09, 0.45, (sx * 0.47, 0, 0.36), C["brute"], verts=10),
            ball(0.15, (sx * 0.47, -0.02, 0.32), C["brute_dark"], scale=(1, 1, 0.9), seg=10, rings=7),
            ball(0.12, (sx * 0.47, 0, 0.83), C["brute"], seg=10, rings=7),
        ]
        limbs(root, [(f"arm-{side}", arm, (sx * 0.47, 0, 0.83))])


@asset
def bomber():
    root = empty("bomber")
    body = [
        ball(0.3, (0, 0.05, 0.42), C["bomb"], seg=16, rings=10),
        cyl(0.305, 0.08, (0, 0.05, 0.38), C["bomb_band"], verts=16),
        cyl(0.08, 0.08, (0, 0.05, 0.7), C["steel_dark"], verts=10),
        ball(0.16, (0, -0.22, 0.52), C["goblin"], scale=(1, 0.8, 0.9)),
        *eyes(0, -0.34, 0.56, 0.06, r=0.04, color=C["yellow"]),
        *eyes(0, -0.37, 0.56, 0.06, r=0.02),
        box((0.1, 0.02, 0.02), (0, -0.36, 0.46), C["dark"], round=0.008),
    ]
    for sx in (-1, 1):
        body.append(cyl(0.05, 0.16, (sx * 0.14, -0.22, 0.56), C["goblin"], r2=0.005, verts=5, rot=(0, sx * math.radians(70), 0)))
    limbs(root, [("body", body, (0, 0, 0.2))])
    legs(root, C["goblin_dark"], C["goblin_dark"], 0.1, 0.18, length=0.12, r=0.06)
    wick = cyl(0.02, 0.14, (0, 0.05, 0.78), C["wood_dark"], verts=6, rot=(0.3, 0, 0))
    wick = part(wick, "wick")
    parent_to(wick, bpy_object(root, "body"))
    spark = [ball(0.06, (0, 0.09, 0.92), C["yellow"], seg=8, rings=6, slot="glow"), ball(0.035, (0, 0.09, 0.92), C["white"], seg=6, rings=4, slot="glow")]
    limbs(root, [("fuse", spark, (0, 0.09, 0.92))])


def bpy_object(root, name):
    for child in root.children:
        if child.name == name:
            return child
    return root


@asset
def spitter():
    """A squat toxic toad that lobs gobs: wide mouth, bulging eyes on top, warts, throat sac."""
    root = empty("spitter")
    body = [
        ball(0.32, (0, 0.06, 0.34), C["spitter"], scale=(1.15, 1.1, 0.75)),
        ball(0.24, (0, -0.04, 0.28), C["spitter_belly"], scale=(1, 1, 0.6)),
    ]
    for x, y, z in ((0.18, 0.2, 0.5), (-0.14, 0.26, 0.5), (0.02, 0.34, 0.44), (-0.24, 0.06, 0.48), (0.25, -0.02, 0.46)):
        body.append(ball(0.05, (x, y, z), C["toad_spot"], seg=8, rings=6))
    limbs(root, [("body", body, (0, 0, 0.2))])
    legs(root, C["spitter_dark"], C["spitter_dark"], 0.2, 0.2, length=0.14, r=0.07)
    head = [
        ball(0.24, (0, -0.2, 0.5), C["spitter"], scale=(1.25, 0.95, 0.7)),
        ball(0.15, (0, -0.28, 0.36), C["toad_sac"], scale=(1.1, 0.8, 0.7)),
        box((0.36, 0.03, 0.03), (0, -0.42, 0.46), C["dark"], round=0.012),
        ball(0.04, (0, -0.42, 0.48), C["toad_sac"], seg=8, rings=6),
    ]
    for sx in (-1, 1):
        head.append(ball(0.1, (sx * 0.15, -0.22, 0.66), C["spitter"], seg=10, rings=7))
        head.append(ball(0.07, (sx * 0.15, -0.28, 0.69), C["yellow"], seg=8, rings=6))
        head.append(ball(0.035, (sx * 0.15, -0.33, 0.7), C["eye"], seg=8, rings=6))
    limbs(root, [("head", head, (0, -0.1, 0.42))])
    parent_to(bpy_object(root, "head"), bpy_object(root, "body"))


@asset
def burrower():
    root = empty("burrower")
    body = [
        ball(0.33, (0, 0.06, 0.32), C["mole"], scale=(1, 1.25, 0.9), seg=16, rings=10),
        ball(0.2, (0, -0.2, 0.36), C["mole_dark"], scale=(1, 0.8, 0.9)),
        *eyes(0, -0.34, 0.46, 0.08, r=0.03),
        ball(0.05, (0, -0.42, 0.37), C["mole_nose"], seg=8, rings=6),
        box((0.22, 0.12, 0.06), (0, 0.1, 0.62), C["steel"], round=0.03),
        cyl(0.05, 0.1, (0, 0.1, 0.65), C["gold"], verts=8, slot="glow"),
    ]
    limbs(root, [("body", body, (0, 0, 0.2))])
    for side, sx in (("l", 1), ("r", -1)):
        claw = [ball(0.11, (sx * 0.3, -0.18, 0.14), C["mole_nose"], scale=(1, 1.2, 0.5), seg=8, rings=6)]
        for k in (-1, 0, 1):
            claw.append(cyl(0.025, 0.12, (sx * 0.3 + k * 0.05, -0.27, 0.14), C["cream"], r2=0.0, verts=4, rot=(math.pi / 2, 0, 0)))
        limbs(root, [(f"arm-{side}", claw, (sx * 0.3, -0.1, 0.2))])
    drill = [cyl(0.13, 0.32, (0, -0.4, 0.3), C["steel"], r2=0.0, verts=8, rot=(math.pi / 2, 0, 0))]
    for k in range(3):
        drill.append(cyl(0.135 - k * 0.04, 0.03, (0, -0.44 - k * 0.08, 0.3), C["steel_dark"], verts=8, rot=(math.pi / 2, 0, 0)))
    limbs(root, [("drill", drill, (0, -0.4, 0.3))])
    parent_to(bpy_object(root, "drill"), bpy_object(root, "body"))


@asset
def shaman():
    root = empty("shaman")
    body = [
        cyl(0.3, 0.55, (0, 0, 0.18), C["robe"], r2=0.14, verts=12, round=0.03),
        cyl(0.3, 0.06, (0, 0, 0.18), C["robe_dark"], verts=12),
        ball(0.2, (0, 0, 0.82), C["goblin"], scale=(1.05, 0.95, 0.9)),
        box((0.3, 0.06, 0.26), (0, -0.19, 0.8), C["cream"], round=0.05),
        *eyes(0, -0.23, 0.84, 0.07, r=0.035, color=C["orb"]),
        cyl(0.22, 0.22, (0, 0, 0.92), C["robe_dark"], r2=0.0, verts=10),
    ]
    for k, sx in enumerate((-1, 1)):
        body.append(cyl(0.06, 0.26, (sx * 0.12, 0.03, 1.0), C["gold"], r2=0.0, verts=4, rot=(0, sx * 0.5, 0)))
        body.append(ball(0.04, (sx * 0.1, -0.2, 0.62 + k * 0.03), C["red"], seg=6, rings=4))
    limbs(root, [("body", body, (0, 0, 0.18))])
    legs(root, C["goblin_dark"], C["robe_dark"], 0.09, 0.2, length=0.14, r=0.06)
    staff = [
        cyl(0.03, 1.05, (-0.3, -0.06, 0.05), C["wood_dark"], verts=8),
        ball(0.1, (-0.3, -0.06, 1.15), C["orb"], seg=10, rings=7, slot="glow"),
        cyl(0.07, 0.12, (-0.3, -0.06, 1.0), C["gold"], r2=0.11, verts=6),
        ball(0.06, (-0.3, -0.06, 0.55), C["goblin"], seg=8, rings=6),
    ]
    limbs(root, [("staff", staff, (-0.3, -0.06, 0.55))])


@asset
def ogre():
    root = empty("ogre")
    body = [
        ball(0.52, (0, 0.04, 0.82), C["ogre"], scale=(1.1, 0.95, 1.0)),
        ball(0.38, (0, -0.16, 0.72), C["cream"], scale=(1, 0.6, 0.95)),
        box((0.9, 0.5, 0.16), (0, 0.02, 0.42), C["rag"], round=0.05),
        ball(0.27, (0, -0.22, 1.32), C["ogre"], scale=(1.1, 0.95, 0.95)),
        *eyes(0, -0.46, 1.38, 0.1, r=0.05, color=C["yellow"]),
        *eyes(0, -0.5, 1.38, 0.1, r=0.025),
        box((0.24, 0.05, 0.06), (0, -0.47, 1.22), C["dark"], round=0.02),
        cyl(0.24, 0.12, (0, -0.2, 1.52), C["gold"], verts=10),
    ]
    for sx in (-1, 1):
        body.append(cyl(0.035, 0.1, (sx * 0.09, -0.46, 1.2), C["cream"], r2=0.0, verts=4))
        body.append(cyl(0.08, 0.3, (sx * 0.22, -0.18, 1.45), C["cream"], r2=0.0, verts=6, rot=(0, sx * 0.7, 0)))
        body.append(cyl(0.05, 0.1, (sx * 0.12, -0.2, 1.64), C["gold"], r2=0.0, verts=4))
        body.append(ball(0.15, (sx * 0.5, 0.02, 1.12), C["steel"], scale=(1, 1, 0.6), seg=10, rings=6))
    body.append(cyl(0.05, 0.12, (0, -0.2, 1.64), C["gold"], r2=0.0, verts=4))
    limbs(root, [("body", body, (0, 0, 0.42))])
    legs(root, C["ogre_dark"], C["ogre_dark"], 0.24, 0.42, length=0.38, r=0.13)
    for side, sx in (("l", 1), ("r", -1)):
        arm = [
            cyl(0.12, 0.55, (sx * 0.62, 0, 0.5), C["ogre"], verts=10),
            ball(0.17, (sx * 0.62, -0.02, 0.46), C["ogre_dark"], seg=10, rings=7),
        ]
        if side == "r":
            arm.append(cyl(0.08, 0.75, (sx * 0.62, 0.0, 0.42), C["wood_dark"], r2=0.17, verts=8, rot=(math.radians(70), 0, 0)))
            for k in range(3):
                arm.append(cyl(0.04, 0.1, (sx * 0.62 + (k - 1) * 0.08, -0.58, 0.62), C["steel"], r2=0.0, verts=4, rot=(math.radians(70), 0, 0)))
        limbs(root, [(f"arm-{side}", arm, (sx * 0.62, 0, 1.08))])
