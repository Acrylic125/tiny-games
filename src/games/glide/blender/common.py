"""Shared helpers for building glide assets headlessly in Blender.

Assets are authored Z-up in Blender units (1 unit = 1 game metre unless a script says it is normalised) and
exported Y-up, so Blender (x, y, z) becomes three.js (x, z, -y): Blender +Y is the game's forward (-z).

Every mesh carries a `Col` colour attribute: albedo painted per face corner, multiplied by ambient occlusion
baked in Cycles. Material slots only name a shading model; the game swaps in its own TSL materials by name.
"""

import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise


def hex_color(h):
    """sRGB hex to a linear RGB tuple (colour attributes store linear values)."""
    h = h.lstrip("#")
    out = []
    for i in range(3):
        c = int(h[i * 2 : i * 2 + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.render.bake.target = "VERTEX_COLORS"
    scene.world = bpy.data.worlds.new("bake")
    random.seed(1)


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def from_bmesh(name, bm, slot="matte"):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material(slot))
    return obj


def _finish_primitive(slot, loc, rot, scale):
    obj = bpy.context.active_object
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    activate(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(material(slot))
    return obj


def cylinder(radius, depth, verts=16, slot="matte", loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), radius2=None, cap=True):
    """Cylinder (or cone/frustum with radius2) standing on z=0 before transforms."""
    if radius2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, end_fill_type="NGON" if cap else "NOTHING")
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius, radius2=radius2, depth=depth, end_fill_type="NGON" if cap else "NOTHING")
    obj = bpy.context.active_object
    obj.data.transform(Matrix.Translation((0, 0, depth / 2)))
    return _finish_primitive(slot, loc, rot, scale)


def box(size, slot="matte", loc=(0, 0, 0), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1)
    return _finish_primitive(slot, loc, rot, size)


def sphere(radius, slot="matte", loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), segments=16, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius)
    return _finish_primitive(slot, loc, rot, scale)


def ico(radius, subdiv=2, slot="matte", loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius)
    return _finish_primitive(slot, loc, rot, scale)


def torus(major, minor, major_seg=32, minor_seg=12, slot="matte", loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=major_seg, minor_segments=minor_seg)
    return _finish_primitive(slot, loc, rot, scale)


def bevel(obj, width, segments=2, angle=40):
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle)
    mod.harden_normals = False
    apply_modifiers(obj)
    return obj


def subdivide(obj, levels=1):
    mod = obj.modifiers.new("subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    apply_modifiers(obj)
    return obj


def decimate(obj, ratio):
    mod = obj.modifiers.new("decimate", "DECIMATE")
    mod.ratio = ratio
    apply_modifiers(obj)
    return obj


def apply_modifiers(obj):
    activate(obj)
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def displace(obj, fn):
    """Moves every vertex: fn(co: Vector) -> Vector."""
    for v in obj.data.vertices:
        v.co = fn(v.co.copy())
    obj.data.update()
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


def smooth(obj, angle=35):
    activate(obj)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return obj


def flat(obj):
    activate(obj)
    bpy.ops.object.shade_flat()
    return obj


def paint(obj, fn):
    """Albedo per face corner: fn(position, face normal, slot name, face index) -> linear rgb."""
    mesh = obj.data
    attr = mesh.color_attributes.get("Col") or mesh.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    slots = [s.material.name if s.material else "" for s in obj.material_slots]
    verts = mesh.vertices
    for poly in mesh.polygons:
        slot = slots[poly.material_index] if slots else ""
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            r, g, b = fn(co, poly.normal, slot, poly.index)
            attr.data[li].color = (r, g, b, 1)
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.default_color_name = attr.name
    return obj


def paint_solid(obj, color):
    c = hex_color(color) if isinstance(color, str) else color
    return paint(obj, lambda *_: c)


def bake_ao(obj, distance, strength=0.85, ground=None, samples=48, floor=0.25):
    """Bakes AO into a temporary attribute and multiplies it into `Col`. `ground` adds a contact plane at that z."""
    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.world.light_settings.distance = distance
    others = [o for o in scene.objects if o is not obj]
    for o in others:
        o.hide_render = True
    plane = None
    if ground is not None:
        bpy.ops.mesh.primitive_plane_add(size=distance * 60, location=(0, 0, ground))
        plane = bpy.context.active_object
    mesh = obj.data
    ao = mesh.color_attributes.new("AO", "FLOAT_COLOR", "CORNER")
    mesh.color_attributes.active_color = ao
    activate(obj)
    bpy.ops.object.bake(type="AO")
    col = mesh.color_attributes["Col"]
    for a, c in zip(ao.data, col.data):
        k = 1 - strength * (1 - max(a.color[0], floor))
        r, g, b, _ = c.color
        c.color = (r * k, g * k, b * k, 1)
    mesh.color_attributes.remove(mesh.color_attributes["AO"])
    mesh.color_attributes.active_color = mesh.color_attributes["Col"]
    # The exporter reads the render (default) attribute, which removing "AO" can leave unset.
    mesh.color_attributes.default_color_name = "Col"
    if plane:
        bpy.data.objects.remove(plane)
    for o in others:
        o.hide_render = False
    return obj


def tube(points, radius, sides=12, name="tube", slot="matte", caps=True, twist=0.0, uv_scale=1.0):
    """Sweeps a circle along a polyline, rotating `twist` rad per unit length.

    `radius` is a number or fn(t, column angle) -> r. Writes UV (u = arclength, v = column / sides).
    """
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    pts = [Vector(p) for p in points]
    lengths = [0.0]
    for a, b in zip(pts, pts[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    total = lengths[-1]
    # Parallel-transport frames so the tube doesn't twist on curves.
    tangents = []
    for i in range(len(pts)):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        tangents.append((b - a).normalized())
    ref = Vector((0, 0, 1)) if abs(tangents[0].z) < 0.9 else Vector((1, 0, 0))
    normal = tangents[0].cross(ref).normalized()
    rings = []
    for i, p in enumerate(pts):
        t = tangents[i]
        normal = (normal - t * normal.dot(t)).normalized()
        binormal = t.cross(normal)
        ring = []
        for k in range(sides):
            ang = k / sides * math.tau + twist * lengths[i]
            # Radius and UV are keyed on the column, so grooves and stripes spiral with the twist.
            r = radius(lengths[i] / total, k / sides * math.tau) if callable(radius) else radius
            ring.append(bm.verts.new(p + (normal * math.cos(ang) + binormal * math.sin(ang)) * r))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            f = bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
            for loop, (u, v) in zip(f.loops, ((lengths[i], k), (lengths[i], k + 1), (lengths[i + 1], k + 1), (lengths[i + 1], k))):
                loop[uv].uv = (u * uv_scale, v / sides)
    if caps:
        for ring, end in ((rings[0], True), (rings[-1], False)):
            f = bm.faces.new(list(reversed(ring)) if end else ring)
            for loop in f.loops:
                loop[uv].uv = (0, 0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, slot)


def lathe(profile, segments=24, name="lathe", slot="matte", close_top=True, close_bottom=True):
    """Revolves (radius, z) pairs around Z, bottom to top."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = []
        for k in range(segments):
            a = k / segments * math.tau
            ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(segments):
            k2 = (k + 1) % segments
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    if close_bottom:
        bm.faces.new(list(reversed(rings[0])))
    if close_top:
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, slot)


def metaball(blobs, resolution, name="meta", slot="matte"):
    """blobs: [(x, y, z, radius)]. Returns a mesh object."""
    mb = bpy.data.metaballs.new(name)
    mb.resolution = resolution
    mb.render_resolution = resolution
    obj = bpy.data.objects.new(name, mb)
    bpy.context.scene.collection.objects.link(obj)
    for x, y, z, r in blobs:
        e = mb.elements.new()
        e.co = (x, y, z)
        e.radius = r
    activate(obj)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(material(slot))
    return obj


def fbm(p, octaves=4):
    return noise.fractal(Vector(p), 1.0, 2.0, octaves, noise_basis="PERLIN_NEW")


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def export(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
        print(f"  {o.name}: {tri_count(o)} tris, slots {[s.material.name for s in o.material_slots]}")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
        export_materials="EXPORT",
        export_extras=False,
        export_cameras=False,
        export_lights=False,
    )


def prism(outline, depth, slot="matte", name="prism"):
    """Extrudes a (y, z) outline along +x from 0 to depth: build facing +x, then `place` it."""
    bm = bmesh.new()
    front = [bm.verts.new((0, y, z)) for y, z in outline]
    back = [bm.verts.new((depth, y, z)) for y, z in outline]
    n = len(outline)
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bmesh(name, bm, slot)


def lancet(width, height, steps=6):
    """Equilateral pointed-arch outline in (y, z), base at z=0, apex at `height`."""
    w = width / 2
    spring = height - width * math.sin(math.pi / 3)
    right = [(-w + width * math.cos(a), spring + width * math.sin(a)) for a in (k / steps * math.pi / 3 for k in range(steps + 1))]
    left = [(w - width * math.cos(a), spring + width * math.sin(a)) for a in (k / steps * math.pi / 3 for k in range(steps - 1, -1, -1))]
    return [(-w, 0), (w, 0)] + right + left


def place(obj, angle=0.0, radius=0.0, z=0.0, tilt=0.0):
    """Rotates a part built facing +x by `angle` about Z and moves it out to `radius` at height z."""
    obj.data.transform(Matrix.Rotation(tilt, 4, "Y"))
    obj.data.transform(Matrix.Rotation(angle, 4, "Z"))
    obj.data.transform(Matrix.Translation((math.cos(angle) * radius, math.sin(angle) * radius, z)))
    obj.data.update()
    return obj


def conifer(name, seed, tiers, radius, base, spacing, height, droop=0.9, spokes=9):
    """Tiers of star-shaped branch skirts with drooping tips. radius/height are fns of tier fraction t."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    for i in range(tiers):
        t = i / tiers
        r_tier = radius(t)
        z0 = base + i * spacing
        h = height(t)
        n_spokes = max(5, spokes - i // 2)
        rot = rnd.random() * math.tau
        top = bm.verts.new((0, 0, z0 + h))
        hub = bm.verts.new((0, 0, z0 + h * 0.12))
        n = n_spokes * 2
        outer, mid = [], []
        for k in range(n):
            a = rot + k / n * math.tau
            tip = k % 2 == 0
            r = r_tier * (1.0 if tip else 0.62) * (0.9 + rnd.random() * 0.2)
            z = z0 - (droop if tip else -0.05 * h) * (0.8 + rnd.random() * 0.4) * (h / 5)
            outer.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
            rm = r_tier * 0.5 * (1.0 if tip else 0.42)
            mid.append(bm.verts.new((math.cos(a) * rm, math.sin(a) * rm, z0 + h * 0.42)))
        for k in range(n):
            k2 = (k + 1) % n
            bm.faces.new((outer[k], outer[k2], mid[k2], mid[k]))
            bm.faces.new((mid[k], mid[k2], top))
            bm.faces.new((outer[k2], outer[k], hub))
    return from_bmesh(name, bm, "foliage")


def restyle(obj, mapping, default=None):
    """Renames material slots to shading models once colours are painted: {old name: new name}."""
    for slot in obj.material_slots:
        name = mapping.get(slot.material.name, default or slot.material.name)
        slot.material = material(name)
    activate(obj)
    bpy.ops.object.material_slot_remove_unused()
    return obj
