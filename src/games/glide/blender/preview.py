"""Renders one tile per object in a GLB: blender -b --python preview.py -- in.glb out_dir [names]"""

import math
import os
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :]
src, out_dir = args[0], args[1]
only = set(args[2].split(",")) if len(args) > 2 else None
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and (only is None or o.name in only)]

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
shading = scene.display.shading
shading.light = "STUDIO"
shading.color_type = "VERTEX"
shading.show_shadows = True
shading.shadow_intensity = 0.35
scene.render.resolution_x = 640
scene.render.resolution_y = 640
scene.world = bpy.data.worlds.new("w")
scene.world.color = (0.55, 0.6, 0.7)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.lens = 50

for o in objs:
    for other in scene.objects:
        if other.type == "MESH":
            other.hide_render = other is not o
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    center = sum(bb, Vector()) / 8
    radius = max((p - center).length for p in bb)
    dist = radius / math.tan(math.radians(18)) * 1.05
    direction = Vector((0.55, -0.85, 0.45)).normalized()
    cam.location = center + direction * dist
    cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = dist * 4
    scene.render.filepath = os.path.join(out_dir, f"{o.name}.png")
    bpy.ops.render.render(write_still=True)
