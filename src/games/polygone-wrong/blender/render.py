"""Renders from exported GLBs, so it also checks they re-import.

  icons: blender -b --factory-startup --python render.py -- icons glb_dir out_dir name ...
  sheet: blender -b --factory-startup --python render.py -- sheet glb_dir out.png
"""

import math
import os
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
mode, glb_dir = args[0], args[1]


def setup(res_x, res_y):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.film_transparent = True
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.75, 0.8, 0.9, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.2
    sun.data.angle = math.radians(25)
    sun.rotation_euler = (math.radians(40), 0, math.radians(30))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    scene.collection.objects.link(cam)
    scene.camera = cam
    return scene, cam


def load(name, offset=(0, 0, 0)):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(glb_dir, f"{name}.glb"))
    new = [o for o in bpy.context.scene.objects if o not in before]
    for o in new:
        if o.parent is None:
            o.location = Vector(o.location) + Vector(offset)
    bpy.context.view_layer.update()
    return [o for o in new if o.type == "MESH"]


def frame(cam, meshes, direction, pad=1.1):
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    center = sum(pts, Vector()) / len(pts)
    d = direction.normalized()
    cam.location = center + d * 50
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = 200
    inv = cam.matrix_world.inverted()
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    local = [inv @ p for p in pts]
    span = max(max(p.x for p in local) - min(p.x for p in local), max(p.y for p in local) - min(p.y for p in local))
    cam.data.ortho_scale = span * pad
    cx = (max(p.x for p in local) + min(p.x for p in local)) / 2
    cy = (max(p.y for p in local) + min(p.y for p in local)) / 2
    cam.location = cam.matrix_world @ Vector((cx, cy, 0))


# Blender (1, -1, 1) is three.js (1, 1, 1): the isometric view of an asset's front (+Z) and +X side.
ISO = Vector((1, -1, 1.15))

def level_one(meshes):
    """Hides upgrade-tier nodes (economy.py convention: `lv-N` only at N, `lv-N-up` from N) so icons show level 1."""
    import re

    keep = []
    for o in meshes:
        m = re.search(r"(?:^|-)lv-(\d+)(-up)?(?:\.\d+)?$", o.name)
        if m and not (int(m.group(1)) == 1 or (m.group(2) and int(m.group(1)) <= 1)):
            o.hide_render = True
            continue
        keep.append(o)
    return keep


if mode == "icons":
    out_dir = args[2]
    os.makedirs(out_dir, exist_ok=True)
    for name in args[3:]:
        scene, cam = setup(128, 128)
        meshes = level_one(load(name))
        frame(cam, meshes, Vector((0.9, -1.3, 1.2)), pad=1.08)
        scene.render.filepath = os.path.join(out_dir, f"{name}.png")
        bpy.ops.render.render(write_still=True)
else:
    import numpy as np

    out = args[2]
    names = args[3:] or sorted(f[:-4] for f in os.listdir(glb_dir) if f.endswith(".glb"))
    tile, cols = 300, 6
    rows = math.ceil(len(names) / cols)
    sheet = np.zeros((rows * tile, cols * tile, 4), dtype=np.float32)
    sheet[...] = (0.8, 0.85, 0.75, 1)
    tmp = out + ".tile.png"
    for i, name in enumerate(names):
        scene, cam = setup(tile, tile)
        frame(cam, load(name), ISO, pad=1.1)
        scene.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(tmp)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(tile, tile, 4)
        r, c = rows - 1 - i // cols, i % cols
        dst = sheet[r * tile : (r + 1) * tile, c * tile : (c + 1) * tile]
        a = px[..., 3:4]
        dst[..., :3] = px[..., :3] * a + dst[..., :3] * (1 - a)
        bpy.data.images.remove(img)
    os.remove(tmp)
    img = bpy.data.images.new("sheet", cols * tile, rows * tile, alpha=True)
    img.pixels[:] = sheet.ravel()
    img.filepath_raw = out
    img.file_format = "PNG"
    img.save()
    print("sheet order:", names)
