"""Shared helpers for building PolyGone Wrong assets headlessly in Blender.

Authored Z-up in Blender units and exported Y-up, so Blender (x, y, z) becomes three.js (x, z, -y).
Assets face three.js +Z, which is Blender -Y. 1 unit = a cell's hex circumradius (cell centres 1.732 apart).

Every mesh carries a `Col` colour attribute (albedo per face corner, darkened near the ground as a cheap
contact shadow) and uses the `toy` material (white base colour multiplied by vertex colour in three.js).
Emissive bits use the `glow` material.
"""

import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

SQRT3 = math.sqrt(3)


def hex_color(h):
    """sRGB hex to a linear RGB tuple (colour attributes store linear values)."""
    h = h.lstrip("#")
    out = []
    for i in range(3):
        c = int(h[i * 2 : i * 2 + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def reset(seed=1):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(seed)


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def material(name):
    existing = bpy.data.materials.get(name)
    if existing:
        return existing
    mat = bpy.data.materials.new(name)
    tree = mat.node_tree
    bsdf = tree.nodes["Principled BSDF"]
    attr = tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    tree.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    if name == "glow":
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.85, 0.35, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def _paint(obj, color, slot):
    mesh = obj.data
    mesh.materials.clear()
    mesh.materials.append(material(slot))
    attr = mesh.color_attributes.get("Col") or mesh.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    c = hex_color(color) if isinstance(color, str) else color
    for d in attr.data:
        d.color = (*c, 1)
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.default_color_name = "Col"
    return obj


def _finish(obj, color, loc, rot, scale, smooth, slot):
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if smooth:
        bpy.ops.object.shade_smooth()
    else:
        bpy.ops.object.shade_flat()
    return _paint(obj, color, slot)


def from_bmesh(name, bm, color, smooth=False, slot="toy"):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return _finish(obj, color, (0, 0, 0), (0, 0, 0), (1, 1, 1), smooth, slot)


def bevel(obj, width, segments=1):
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(40)
    activate(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def box(size, loc, color, rot=(0, 0, 0), round=0.04, smooth=False, slot="toy"):
    """Box centred on loc."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = _finish(bpy.context.active_object, color, loc, rot, size, smooth, slot)
    if round:
        bevel(obj, min(round, min(size) * 0.45), 1)
    return obj


def cyl(r, h, loc, color, verts=10, r2=None, rot=(0, 0, 0), scale=(1, 1, 1), smooth=False, round=0.0, slot="toy"):
    """Cylinder/cone whose base sits at loc (before rot), axis +Z."""
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=h)
    obj = bpy.context.active_object
    obj.data.transform(Matrix.Translation((0, 0, h / 2)))
    obj = _finish(obj, color, loc, rot, scale, smooth, slot)
    if round:
        bevel(obj, round, 1)
    return obj


def hexp(r, h, loc, color, round=0.05, pointy=True, smooth=False, slot="toy"):
    """Hex prism, base at loc. Pointy = vertices on Blender ±Y (three.js ±Z), matching pointy-top cells."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=r, depth=h)
    obj = bpy.context.active_object
    obj.data.transform(Matrix.Translation((0, 0, h / 2)))
    rot = (0, 0, math.radians(30 if pointy else 0))
    obj = _finish(obj, color, loc, rot, (1, 1, 1), smooth, slot)
    if round:
        bevel(obj, round, 1)
    return obj


def ball(r, loc, color, scale=(1, 1, 1), seg=14, rings=9, rot=(0, 0, 0), smooth=True, slot="toy"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r)
    return _finish(bpy.context.active_object, color, loc, rot, scale, smooth, slot)


def rock(r, loc, color, scale=(1, 1, 1), subdiv=1, jitter=0.18, rot=(0, 0, 0), smooth=False, seed=None):
    """Chunky faceted boulder: an icosphere with jittered vertices."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=r)
    obj = bpy.context.active_object
    rnd = random.Random(seed) if seed is not None else random
    for v in obj.data.vertices:
        v.co *= 1 + (rnd.random() - 0.5) * 2 * jitter
    return _finish(obj, color, loc, rot, scale, smooth, "toy")


def poly(verts, faces, color, name="poly", smooth=False, slot="toy"):
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, color, smooth, slot)


def prism_x(outline, x0, x1, color, round=0.03):
    """Extrudes a (y, z) outline along x from x0 to x1."""
    n = len(outline)
    verts = [(x0, y, z) for y, z in outline] + [(x1, y, z) for y, z in outline]
    faces = [list(range(n)), list(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    obj = poly(verts, faces, color)
    if round:
        bevel(obj, round)
    return obj


def join(objs, name):
    objs = [o for o in objs if o is not None]
    activate(objs[0])
    for o in objs[1:]:
        o.select_set(True)
    bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    return obj


def ground_shade(obj, depth=0.35, floor=0.72, base=0.0):
    """Darkens colour toward z=base in world space: a cheap baked contact shadow."""
    mesh = obj.data
    attr = mesh.color_attributes["Col"]
    mw = obj.matrix_world
    for poly_ in mesh.polygons:
        for li in poly_.loop_indices:
            z = (mw @ mesh.vertices[mesh.loops[li].vertex_index].co).z - base
            t = max(0.0, min(1.0, z / depth))
            k = floor + (1 - floor) * (t * t * (3 - 2 * t))
            r, g, b, a = attr.data[li].color
            attr.data[li].color = (r * k, g * k, b * k, a)
    return obj


def part(objs, name, shade=True, base=0.0):
    obj = join(objs, name) if isinstance(objs, list) else objs
    obj.name = name
    obj.data.name = name
    if shade:
        ground_shade(obj, base=base)
    return obj


def set_pivot(obj, pivot):
    """Moves the object origin to `pivot` (world) without moving its geometry."""
    p = Vector(pivot)
    obj.data.transform(Matrix.Translation(-p))
    obj.location = p
    return obj


def empty(name, loc=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    if parent is not None:
        parent_to(obj, parent)
    return obj


def parent_to(child, parent):
    """Parents keeping the child's world position (parents carry no rotation or scale)."""
    bpy.context.view_layer.update()
    world = child.matrix_world.translation.copy()
    child.parent = parent
    child.matrix_parent_inverse = Matrix.Identity(4)
    child.location = world - parent.matrix_world.translation
    return child


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons) if obj.type == "MESH" else 0


def export(path):
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="SELECT")
    tris = sum(tri_count(o) for o in bpy.context.scene.objects)
    names = [o.name for o in bpy.context.scene.objects]
    print(f"  {path}: {tris} tris, nodes {names}")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_materials="EXPORT",
        export_extras=False,
        export_cameras=False,
        export_lights=False,
    )
