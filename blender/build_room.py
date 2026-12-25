"""Doorway view of a small bedroom. Tall window, sit-down desk, bed.

Open front is +Y. The camera stands in the doorway and looks toward the window.
Wall colors stay neutral so sun, moon, and the lamp can tint the whole room.
Furniture and soft goods are modeled meshes, not scaled cubes.
"""
import math
import os
import bpy
import bmesh
import mathutils

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_GLB = os.path.join(ROOT, "public", "models", "room.glb")
OUT_BLEND = os.path.join(ROOT, "blender", "room.blend")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0


def principled(name, color, rough=0.55, metal=0.0, emission=None, strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")

    def setv(key, value):
        sock = bsdf.inputs.get(key)
        if sock is not None:
            sock.default_value = value

    setv("Base Color", (*color, 1))
    setv("Roughness", rough)
    setv("Metallic", metal)
    if emission is not None:
        key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
        setv(key, (*emission, 1))
        setv("Emission Strength", strength)
    if alpha < 1 and "Alpha" in bsdf.inputs:
        setv("Alpha", alpha)
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def activate(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def shade(obj):
    mesh = obj.data
    if hasattr(mesh, "polygons"):
        try:
            for poly in mesh.polygons:
                poly.use_smooth = True
        except AttributeError:
            pass
    try:
        activate(obj)
        bpy.ops.object.shade_smooth()
    except RuntimeError:
        pass
    return obj


def bevel(obj, width=0.006, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(40)
    return shade(obj)


def cube(name, loc, dims, mat, bev=0.005, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = dims
    bpy.ops.object.transform_apply(scale=True)
    if any(abs(v) > 1e-6 for v in rot):
        obj.rotation_euler = rot
        bpy.ops.object.transform_apply(rotation=True)
    obj.data.materials.append(mat)
    if bev:
        bevel(obj, bev)
    return obj


def cyl(name, loc, radius, depth, mat, verts=24, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return shade(obj)


def sphere(name, loc, radius, mat, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    return shade(obj)


def lathe(name, profile, loc, mat, segments=28):
    """Spin a (radius, height) profile into a solid form. A lamp shade, a leg."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for radius, z in profile:
        ring = []
        for i in range(segments):
            angle = i / segments * math.tau
            ring.append(bm.verts.new((math.cos(angle) * radius, math.sin(angle) * radius, z)))
        rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return shade(obj)


def finish(name, bm, loc, materials, rot=(0, 0, 0), sharp_deg=None, facet_slots=()):
    mesh = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if sharp_deg is not None or facet_slots:
        sharp_edges = [
            e for e in bm.edges
            if len(e.link_faces) == 2 and (
                (sharp_deg is not None and e.calc_face_angle(0.0) > math.radians(sharp_deg))
                or (facet_slots and any(f.material_index in facet_slots for f in e.link_faces) and e.calc_face_angle(0.0) > math.radians(6.0))
            )
        ]
        if sharp_edges:
            bmesh.ops.split_edges(bm, edges=sharp_edges)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    bpy.context.collection.objects.link(obj)
    for mat in materials:
        obj.data.materials.append(mat)
    return shade(obj)


def add_box(bm, center, size, slot=0):
    before = set(bm.faces)
    geom = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=geom["verts"], vec=size)
    bmesh.ops.translate(bm, verts=geom["verts"], vec=center)
    for face in bm.faces:
        if face not in before:
            face.material_index = slot


def ansi_60_rows():
    """Standard 61-key 60% mechanical layout (15u wide, 5 sculpted rows)."""
    return (
        # (width_u, slot): slot 1 = off-white alphas, 2 = dark slate mods, 3 = coral/amber accents
        ((1.0, 3), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (2.0, 2)),
        ((1.5, 2), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1.5, 2)),
        ((1.75, 2), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (2.25, 3)),
        ((2.25, 2), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (1, 1), (2.75, 2)),
        ((1.25, 2), (1.25, 2), (1.25, 2), (6.25, 1), (1.25, 2), (1.25, 2), (1.25, 2), (1.25, 2)),
    )


def add_cherry_keycap(bm, center, size, tilt_x, slot, convex=False):
    """Sculpted Cherry-profile mechanical keycap (tapered frustum with dished or convex top)."""
    w, d, h = size
    rb, rt = min(w, d) * 0.14, min(w, d) * 0.16
    hx_b, hy_b = max(0.001, w * 0.5 - rb), max(0.001, d * 0.5 - rb)
    hx_t, hy_t = max(0.001, w * 0.39 - rt), max(0.001, d * 0.37 - rt)
    corner = 3
    bot_r, top_r = [], []
    for q, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for s in range(corner):
            a = q * math.pi * 0.5 + s / corner * math.pi * 0.5
            ca, sa = math.cos(a), math.sin(a)
            bx, by = sx * hx_b + ca * rb, sy * hy_b + sa * rb
            tx, ty = sx * hx_t + ca * rt, sy * hy_t + sa * rt + 0.0005
            scoop = 0.0007 * math.cos(sy * 0.8) if convex else -0.0004 * (1.0 - (tx / max(0.004, w * 0.45)) ** 2)
            bot_r.append(bm.verts.new((bx, by, 0.0)))
            top_r.append(bm.verts.new((tx, ty, h + scoop)))
    n = len(bot_r)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((bot_r[i], bot_r[j], top_r[j], top_r[i]))
        f.material_index = slot
    cb = bm.faces.new(list(reversed(bot_r)))
    cb.material_index = slot
    ct = bm.faces.new(top_r)
    ct.material_index = slot
    transform_verts(bot_r + top_r, (tilt_x, 0.0, 0.0), offset=center)


def add_tapered_deck(bm, center, size_xy, radius, front_h, back_h, slot, corner=5, z_bot=0.0008):
    """CNC aluminum keyboard wedge case, thin at +Y and angled up toward -Y."""
    cx, cy = center
    hx = max(0.001, size_xy[0] / 2 - radius)
    hy = max(0.001, size_xy[1] / 2 - radius)
    front_y = cy + hy + radius
    back_y = cy - hy - radius
    span = max(1e-6, front_y - back_y)
    ring = []
    for i, (ox, oy) in enumerate(((hx, hy), (-hx, hy), (-hx, -hy), (hx, -hy))):
        for s in range(corner):
            angle = i * math.pi / 2 + s / corner * math.pi / 2
            ring.append((cx + ox + math.cos(angle) * radius, cy + oy + math.sin(angle) * radius))
    bottom, top_r = [], []
    for x, y in ring:
        t = (front_y - y) / span
        bottom.append(bm.verts.new((x, y, z_bot)))
        top_r.append(bm.verts.new((x, y, front_h + (back_h - front_h) * t)))
    count = len(ring)
    for i in range(count):
        j = (i + 1) % count
        face = bm.faces.new((bottom[i], bottom[j], top_r[j], top_r[i]))
        face.material_index = slot
    cap = bm.faces.new(list(reversed(bottom)))
    cap.material_index = slot
    cap = bm.faces.new(top_r)
    cap.material_index = slot


def make_keyboard():
    """Custom 60% CNC Aluminum Mechanical Keyboard (Tofu60 / Wooting 60HE Alumaze class).

    295 x 108 x 29 mm, 6.5° typing angle, thick anodized bezel, rear brass weight,
    subtle warm switch-plate underglow, and 3-tone sculpted Cherry PBT keycaps.
    Slots: 0 CNC aluminum case, 1 alpha PBT, 2 mod slate PBT, 3 accent PBT, 4 plate glow, 5 brass weight.
    """
    bm = bmesh.new()
    w, d = 0.295, 0.108
    front_h, back_h = 0.0175, 0.0298
    slope_ang = -math.atan2(back_h - front_h, d)

    # Low silicone bumpon feet + CNC high-profile anodized aluminum case.
    for fx in (-0.126, 0.126):
        for fy in (-0.042, 0.042):
            add_disc(bm, (fx, fy, 0.0), 0.0065, 0.0065, 0.0010, 2, segs=12)
    add_tapered_deck(bm, (0, 0), (w, d), 0.0075, front_h, back_h, 0, corner=5, z_bot=0.0010)
    # Recessed switch plate with warm per-key backlight glow peeking between keycaps.
    add_tapered_deck(bm, (0, 0.0), (0.276, 0.091), 0.0040, front_h - 0.0028, back_h - 0.0028, 4, corner=3, z_bot=0.010)
    # Rear machined brass weight bar (-Y) and left-rear USB-C port recess (+X, -Y).
    add_box(bm, (0.0, -d * 0.5 - 0.0004, 0.0115), (0.150, 0.0018, 0.010), 5)
    add_rounded_prism(bm, (0.118, -d * 0.5 - 0.0006, 0.0155), (0.013, 0.0022, 0.0062), 0.002, 2, corner=2)

    span_x = 0.273
    row_ys = (-0.0356, -0.0178, 0.0000, 0.0178, 0.0356)
    key_d = 0.0166
    gap = 0.0015
    for r_idx, (row, y) in enumerate(zip(ansi_60_rows(), row_ys)):
        t = (d * 0.5 - y) / d
        plate_z = (front_h - 0.0026) + ((back_h - 0.0026) - (front_h - 0.0026)) * t
        # Sculpted Cherry row heights (R1 taller at back, R3 home row lower, R4 front angled).
        row_h = (0.0080, 0.0072, 0.0067, 0.0071, 0.0074)[r_idx]
        x = span_x * 0.5
        for u_w, slot in row:
            kw = (u_w / 15.0) * span_x
            cx = x - kw * 0.5
            is_space = u_w > 5.0
            add_cherry_keycap(
                bm,
                (cx, y, plate_z),
                (kw - gap, key_d, row_h),
                slope_ang,
                slot,
                convex=is_space,
            )
            x -= kw
    return bm


def add_swept_tube(bm, pts, radius, slot, segs=10, cap_ends=True):
    """Smooth continuous parallel-transport swept tube along a 3D polyline (zero segment gaps)."""
    vecs = [mathutils.Vector(p) for p in pts]
    clean = [vecs[0]]
    for v in vecs[1:]:
        if (v - clean[-1]).length > 1e-5:
            clean.append(v)
    if len(clean) < 2:
        return []
    n_pts = len(clean)
    tangents = []
    for i in range(n_pts):
        if i == 0:
            t = clean[1] - clean[0]
        elif i == n_pts - 1:
            t = clean[-1] - clean[-2]
        else:
            t = clean[i + 1] - clean[i - 1]
        tangents.append(t.normalized())

    up = mathutils.Vector((0.0, 0.0, 1.0))
    if abs(tangents[0].dot(up)) > 0.92:
        up = mathutils.Vector((1.0, 0.0, 0.0))
    nrm = (up - tangents[0] * tangents[0].dot(up)).normalized()

    rings = []
    created = []
    for i, (p, tang) in enumerate(zip(clean, tangents)):
        if i > 0:
            rot = tangents[i - 1].rotation_difference(tang)
            nrm = (rot @ nrm)
            nrm = (nrm - tang * tang.dot(nrm)).normalized()
        binrm = tang.cross(nrm).normalized()
        r = radius(i / (n_pts - 1)) if callable(radius) else radius
        ring = []
        for s in range(segs):
            ang = s / segs * math.tau
            v = bm.verts.new(p + (nrm * math.cos(ang) + binrm * math.sin(ang)) * r)
            ring.append(v)
            created.append(v)
        rings.append(ring)

    for r0, r1 in zip(rings, rings[1:]):
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = slot
    if cap_ends:
        f_start = bm.faces.new(list(reversed(rings[0])))
        f_start.material_index = slot
        f_end = bm.faces.new(rings[-1])
        f_end.material_index = slot
    return created


def add_swept_braid(bm, pts, strand_r, twist_r, pitch, slot, strands=2, segs=7, step=0.0026):
    """Continuous smooth multi-strand twisted audiophile cable using Bishop frames & swept tubes."""
    vecs = [mathutils.Vector(p) for p in pts]
    samples = []
    dist = 0.0
    for a, b in zip(vecs, vecs[1:]):
        seg = b - a
        length = seg.length
        if length < 1e-6:
            continue
        cnt = max(1, int(length / step))
        for k in range(cnt):
            samples.append((a + seg * (k / cnt), dist + length * k / cnt))
        dist += length
    samples.append((vecs[-1], dist))
    if len(samples) < 2:
        return

    tangents = []
    for i in range(len(samples)):
        p_prev = samples[max(0, i - 1)][0]
        p_next = samples[min(len(samples) - 1, i + 1)][0]
        tangents.append((p_next - p_prev).normalized())

    up = mathutils.Vector((0.0, 0.0, 1.0))
    if abs(tangents[0].dot(up)) > 0.92:
        up = mathutils.Vector((1.0, 0.0, 0.0))
    nrm = (up - tangents[0] * tangents[0].dot(up)).normalized()
    frames = []
    for i, ((p, s), tang) in enumerate(zip(samples, tangents)):
        if i > 0:
            rot = tangents[i - 1].rotation_difference(tang)
            nrm = (rot @ nrm)
            nrm = (nrm - tang * tang.dot(nrm)).normalized()
        binrm = tang.cross(nrm).normalized()
        frames.append((p, s, nrm, binrm))

    for st in range(strands):
        phase0 = st / strands * math.tau
        strand_pts = []
        for p, s, n_v, b_v in frames:
            phi = s / pitch * math.tau + phase0
            strand_pts.append(p + (n_v * math.cos(phi) + b_v * math.sin(phi)) * twist_r)
        add_swept_tube(bm, strand_pts, strand_r, slot, segs=segs, cap_ends=True)


def _spline3(pts, subdiv=6):
    out = []
    n = len(pts)
    for i in range(n - 1):
        p0, p1 = pts[max(0, i - 1)], pts[i]
        p2, p3 = pts[i + 1], pts[min(n - 1, i + 2)]
        for k in range(subdiv):
            t = k / subdiv
            t2, t3 = t * t, t * t * t
            out.append(tuple(
                0.5 * (
                    2 * p1[d]
                    + (-p0[d] + p2[d]) * t
                    + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2
                    + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3
                )
                for d in range(3)
            ))
    out.append(pts[-1])
    return out


def make_keeb_cable():
    """Custom double-sleeved coiled keyboard cable with CNC GX16 5-pin aviator coupler,
    physically plugged into the Keyboard's rear USB-C port (+0.118, -0.054, +0.0155) AND
    routing cleanly up into the CalDigit Thunderbolt 4 Dock's front USB-C port!
    Slots: 0 braided Techflex paracord, 1 machined silver CNC metal, 2 dark heatshrink boot.
    """
    bm = bmesh.new()
    # 1. Keyboard-side USB-C connector seated flush inside the keyboard's rear port recess.
    add_rounded_prism(bm, (0.118, -0.0545, 0.0155), (0.0084, 0.0060, 0.0032), 0.0012, 1, corner=3)
    add_pillow_prism(bm, (0.118, -0.0625, 0.0155), (0.0118, 0.0145, 0.0066), 0.0026, 0.0012, 0.0012, 1, corner=4, steps=2)
    add_swept_tube(bm, [(0.118, -0.0695, 0.0155), (0.118, -0.0785, 0.0142)], lambda u: 0.0034 - 0.0008 * u, 2, segs=12)

    # Smooth lead-in curve from port down into the paracord coil on the mat.
    lead_in = _spline3([
        (0.118, -0.0780, 0.0142),
        (0.118, -0.0950, 0.0088),
        (0.113, -0.1100, 0.0046),
        (0.102, -0.1140, 0.0086),
    ], subdiv=5)
    add_swept_tube(bm, lead_in, 0.0022, 0, segs=10)

    # 2. Precision 22-loop double-sleeved paracord coil along X.
    loops = 22
    pts_per_loop = 16
    total_pts = loops * pts_per_loop
    coil_r = 0.0078
    coil_pts = []
    for k in range(total_pts + 1):
        u = k / total_pts
        ang = u * loops * math.tau
        cx = 0.102 - u * 0.112
        cy = -0.114 + math.cos(ang) * coil_r
        cz = 0.0086 + math.sin(ang) * coil_r
        coil_pts.append((cx, cy, cz))
    add_swept_tube(bm, coil_pts, 0.00215, 0, segs=9)

    # 3. Detailed CNC GX16 5-pin Aviator quick-disconnect coupler + heatshrink boots.
    add_rod(bm, (-0.006, -0.114, 0.0074), (-0.013, -0.114, 0.0074), 0.0033, 2, segs=14)
    add_rod(bm, (-0.013, -0.114, 0.0074), (-0.053, -0.114, 0.0074), 0.0058, 1, segs=20)
    # Threaded knurled locking collar + center flange + top retention screw boss
    add_rod(bm, (-0.024, -0.114, 0.0074), (-0.039, -0.114, 0.0074), 0.0075, 1, segs=20)
    add_rod(bm, (-0.030, -0.114, 0.0074), (-0.033, -0.114, 0.0074), 0.0081, 1, segs=20)
    add_disc(bm, (-0.019, -0.114, 0.0130), 0.0016, 0.0016, 0.0014, 1, segs=10)
    add_rod(bm, (-0.053, -0.114, 0.0074), (-0.062, -0.114, 0.0066), 0.0033, 2, segs=14)

    # 4. Connected host lead: curves naturally off the mat, across the desktop, and gracefully
    #    up over the cubby lip directly into TbDock's front USB-C port (-0.068, -0.317, +0.0408)!
    host_pts = _spline3([
        (-0.062, -0.114, 0.0066),
        (-0.074, -0.122, 0.0034),
        (-0.081, -0.146, 0.0022),
        (-0.080, -0.163, 0.0022),
        (-0.077, -0.176, -0.0012),
        (-0.072, -0.215, -0.0012),
        (-0.069, -0.248, 0.0045),
        (-0.068, -0.270, 0.0250),
        (-0.068, -0.285, 0.0392),
        (-0.068, -0.302, 0.0408),
    ], subdiv=6)
    add_swept_tube(bm, host_pts, 0.00215, 0, segs=10)

    # Dock-side USB-C strain relief + anodized plug seated flush into TbDock's USB-C port!
    add_swept_tube(bm, [(-0.068, -0.302, 0.0408), (-0.068, -0.309, 0.0408)], lambda u: 0.0026 + 0.0007 * u, 2, segs=12)
    add_pillow_prism(bm, (-0.068, -0.3135, 0.0408), (0.0096, 0.0095, 0.0052), 0.0020, 0.0010, 0.0010, 1, corner=3, steps=2)
    return bm


def add_disc(bm, center, rx, ry, thick, slot=0, segs=24):
    """A flat oval plate, used for the monitor foot and the coaster."""
    cx, cy, cz = center
    bottom, top = [], []
    for i in range(segs):
        angle = i / segs * math.tau
        x = cx + math.cos(angle) * rx
        y = cy + math.sin(angle) * ry
        bottom.append(bm.verts.new((x, y, cz)))
        top.append(bm.verts.new((x, y, cz + thick)))
    for i in range(segs):
        j = (i + 1) % segs
        face = bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
        face.material_index = slot
    cap = bm.faces.new(list(reversed(bottom)))
    cap.material_index = slot
    cap = bm.faces.new(top)
    cap.material_index = slot


def add_pillow_prism(bm, center, size, plan_r, bot_r, top_r, slot, corner=6, steps=4):
    """3D rounded prism with tangent-curved top and bottom edges (squircle pillow)."""
    cx, cy, cz = center
    sx, sy, sz = size
    br = min(bot_r, sz * 0.48, sx * 0.45, sy * 0.45)
    tr = min(top_r, sz * 0.48, sx * 0.45, sy * 0.45)
    levels = []
    for k in range(steps):
        ang = -math.pi * 0.5 * (1.0 - k / max(1, steps - 1))
        if k == 0:
            ang = -math.pi * 0.46
        z = cz - sz * 0.5 + br + math.sin(ang) * br
        inset = (1.0 - math.cos(ang)) * br
        levels.append((z, inset))
    for k in range(steps):
        ang = math.pi * 0.5 * (k / max(1, steps - 1))
        if k == steps - 1:
            ang = math.pi * 0.46
        z = cz + sz * 0.5 - tr + math.sin(ang) * tr
        inset = (1.0 - math.cos(ang)) * tr
        if not levels or z > levels[-1][0] + 1e-5:
            levels.append((z, inset))
    rings = []
    created = []
    for z, inset in levels:
        wx = max(0.002, sx - 2.0 * inset)
        wy = max(0.002, sy - 2.0 * inset)
        rr = min(max(0.0006, plan_r - inset), wx * 0.48, wy * 0.48)
        hx = max(0.0005, wx * 0.5 - rr)
        hy = max(0.0005, wy * 0.5 - rr)
        ring = []
        for i, (ox, oy) in enumerate(((hx, hy), (-hx, hy), (-hx, -hy), (hx, -hy))):
            for s in range(corner):
                a = i * math.pi * 0.5 + s / corner * math.pi * 0.5
                v = bm.verts.new((cx + ox + math.cos(a) * rr, cy + oy + math.sin(a) * rr, z))
                ring.append(v)
                created.append(v)
        rings.append(ring)
    n = len(rings[0])
    for lower, upper in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
            f.material_index = slot
    cap_b = bm.faces.new(list(reversed(rings[0])))
    cap_b.material_index = slot
    cap_t = bm.faces.new(rings[-1])
    cap_t.material_index = slot
    return created


def transform_verts(verts, rot_xyz=(0.0, 0.0, 0.0), offset=(0.0, 0.0, 0.0), pivot=(0.0, 0.0, 0.0)):
    """Rotate a list of bmesh verts around pivot in XYZ order, then translate."""
    mat = mathutils.Euler(rot_xyz, "XYZ").to_matrix()
    piv = mathutils.Vector(pivot)
    off = mathutils.Vector(offset)
    seen = set()
    for v in verts:
        if v in seen:
            continue
        seen.add(v)
        v.co = mat @ (v.co - piv) + piv + off
    return verts


def make_monitor(wide=0.54, tall=0.316, webcam=False):
    """24-inch 4K micro-bezel display (Dell UltraSharp / Studio class)."""
    bm = bmesh.new()
    cz = tall * 0.52
    # Sculpted slim chassis with stepped rear housing and micro-bezels.
    add_face_prism(bm, (0, -0.001, cz), (wide, 0.011, tall), 0.006, 0, corner=4)
    add_face_prism(bm, (0, -0.009, cz - 0.006), (wide * 0.78, 0.010, tall * 0.74), 0.014, 0, corner=5)
    add_face_prism(bm, (0, -0.015, cz), (0.122, 0.008, 0.118), 0.010, 0, corner=4)
    chin = 0.011
    border = 0.0045
    screen_h = tall - chin - border
    screen_z = (cz - tall / 2 + chin) + screen_h / 2
    add_box(bm, (0, 0.0052, screen_z), (wide - border * 2, 0.002, screen_h), 1)
    # Subtle bottom-right status tick.
    add_rounded_prism(bm, (-wide * 0.42, 0.0055, cz - tall / 2 + chin * 0.45), (0.008, 0.002, 0.0018), 0.0006, 0, corner=2)
    if webcam:
        top_z = cz + tall / 2
        # Opal / Brio compact cylindrical studio webcam with recessed dark glass lens.
        add_rounded_prism(bm, (0, -0.002, top_z + 0.003), (0.032, 0.018, 0.006), 0.003, 0, corner=3)
        add_face_prism(bm, (0, 0.005, top_z + 0.015), (0.076, 0.026, 0.022), 0.010, 0, corner=6)
        add_face_disc(bm, (0, 0.0185, top_z + 0.015), 0.0085, 0.0085, 0.0015, 0, segs=20)
        add_face_disc(bm, (0, 0.0198, top_z + 0.015), 0.0062, 0.0062, 0.0015, 2, segs=20)
    paint_uv(bm, 1)
    return bm


def add_rod(bm, start, end, radius, slot, segs=8):
    """A round bar. Used for the monitor arm, the hook, and the headband."""
    a = mathutils.Vector(start)
    b = mathutils.Vector(end)
    delta = b - a
    length = delta.length
    if length < 1e-5:
        return
    quat = mathutils.Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    rings = []
    for t in (0.0, 1.0):
        ring = []
        for i in range(segs):
            angle = i / segs * math.tau
            local = mathutils.Vector((math.cos(angle) * radius, math.sin(angle) * radius, length * t))
            ring.append(bm.verts.new(tuple(a + quat @ local)))
        rings.append(ring)
    for i in range(segs):
        j = (i + 1) % segs
        face = bm.faces.new((rings[0][i], rings[0][j], rings[1][j], rings[1][i]))
        face.material_index = slot
    cap = bm.faces.new(list(reversed(rings[0])))
    cap.material_index = slot
    cap = bm.faces.new(rings[1])
    cap.material_index = slot


def add_link(bm, start, end, width, depth, slot, corner=3):
    """One rounded housing between two points. The covered arm, not two rods."""
    a = mathutils.Vector(start)
    b = mathutils.Vector(end)
    delta = b - a
    length = delta.length
    if length < 1e-5:
        return
    existing = set(bm.verts)
    add_rounded_prism(bm, (0.0, 0.0, length / 2), (width, depth, length), min(width, depth) * 0.34, slot, corner=corner)
    quat = mathutils.Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
    for vert in bm.verts:
        if vert not in existing:
            vert.co = a + quat @ vert.co


def add_oriented_box(bm, center, size, rot, slot):
    """A box rotated in XYZ, then moved. Used for the VESA plates."""
    before = set(bm.faces)
    geom = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=geom["verts"], vec=size)
    for axis, angle in zip("XYZ", rot):
        if abs(angle) < 1e-8:
            continue
        bmesh.ops.rotate(
            bm,
            verts=geom["verts"],
            cent=mathutils.Vector((0.0, 0.0, 0.0)),
            matrix=mathutils.Matrix.Rotation(angle, 4, axis),
        )
    bmesh.ops.translate(bm, verts=geom["verts"], vec=center)
    for face in bm.faces:
        if face not in before:
            face.material_index = slot


def make_dual_arm(vesa_z=0.344):
    """Ergotron LX Dual Side-by-Side arm on rear desk edge (origin y = -0.91).

    Central rear C-clamp, machined pole with collar, two articulated gas-spring
    arms reaching ±0.28 m X and +0.13 m Y to recessed VESA heads behind each screen.
    """
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.0, 0.008), (0.082, 0.068, 0.016), 0.012, 0.002, 0.005, 0, corner=5, steps=3)
    add_box(bm, (0.0, -0.036, -0.012), (0.070, 0.014, 0.042), 0)
    add_box(bm, (0.0, -0.014, -0.030), (0.066, 0.048, 0.009), 0)
    add_rod(bm, (0.0, 0.0, 0.016), (0.0, 0.0, vesa_z - 0.020), 0.016, 1, segs=18)
    add_disc(bm, (0.0, 0.0, vesa_z - 0.072), 0.021, 0.021, 0.016, 0, segs=18)
    add_disc(bm, (0.0, 0.0, vesa_z - 0.022), 0.019, 0.019, 0.008, 0, segs=18)
    toe = math.radians(5)
    for s in (-1, 1):
        shoulder = (s * 0.024, 0.004, vesa_z - 0.058)
        elbow = (s * 0.135, 0.046, vesa_z - 0.024)
        head = (s * 0.280, 0.100, vesa_z)
        add_disc(bm, (shoulder[0], shoulder[1], shoulder[2] - 0.012), 0.016, 0.016, 0.024, 0, segs=14)
        add_link(bm, shoulder, elbow, 0.024, 0.034, 0, corner=4)
        add_disc(bm, (elbow[0], elbow[1], elbow[2] - 0.014), 0.017, 0.017, 0.028, 1, segs=14)
        add_link(bm, elbow, head, 0.020, 0.028, 0, corner=4)
        add_sphere(bm, head, 0.013, 1, segs=12, rings=6)
        add_oriented_box(
            bm,
            (s * 0.280, 0.109, vesa_z),
            (0.086, 0.005, 0.086),
            (math.radians(8), 0.0, s * toe),
            0,
        )
    return bm


def add_face_disc(bm, center, rx, rz, thick, slot=0, segs=24):
    """A disc in the XZ plane, pushed along +Y, so it faces the person."""
    cx, cy, cz = center
    back, front = [], []
    for i in range(segs):
        angle = i / segs * math.tau
        x = cx + math.cos(angle) * rx
        z = cz + math.sin(angle) * rz
        back.append(bm.verts.new((x, cy, z)))
        front.append(bm.verts.new((x, cy + thick, z)))
    for i in range(segs):
        j = (i + 1) % segs
        face = bm.faces.new((back[i], back[j], front[j], front[i]))
        face.material_index = slot
    cap = bm.faces.new(list(reversed(back)))
    cap.material_index = slot
    cap = bm.faces.new(front)
    cap.material_index = slot


def add_speaker_cone(bm, center, r_outer, r_inner, depth, slot, segs=32):
    """Concave woofer cone between r_outer (front) and r_inner (recessed)."""
    cx, cy, cz = center
    outer, inner = [], []
    for i in range(segs):
        a = i / segs * math.tau
        ca, sa = math.cos(a), math.sin(a)
        outer.append(bm.verts.new((cx + ca * r_outer, cy, cz + sa * r_outer)))
        inner.append(bm.verts.new((cx + ca * r_inner, cy - depth, cz + sa * r_inner)))
    created = outer + inner
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new((outer[i], outer[j], inner[j], inner[i]))
        f.material_index = slot
    cap = bm.faces.new(inner)
    cap.material_index = slot
    return created


def make_speaker():
    """Kanto ORA / Audioengine A2+ compact active studio monitor on 12° wedge stand.

    Grille-less matte charcoal cabinet (100 x 124 x 146 mm), silk-dome tweeter
    in waveguide, concave anodized aluminum woofer cone, and front slot port.
    Slots: 0 cabinet, 1 surround/port, 2 cone aluminum, 3 stand metal.
    """
    bm = bmesh.new()
    # Angled desktop C-wedge stand sitting flat on z=0.
    add_rounded_prism(bm, (0, 0.002, 0.003), (0.084, 0.108, 0.006), 0.010, 3, corner=4)
    wedge = add_rounded_prism(bm, (0, 0.0, 0.014), (0.082, 0.102, 0.006), 0.010, 3, corner=4)
    spin_x(wedge, 0.0, 0.014, math.radians(12))
    add_box(bm, (0, -0.042, 0.011), (0.074, 0.008, 0.016), 3)

    cab = []
    # Smooth 3D pillow enclosure built upright, then tilted 12° upward toward the chair.
    cab += add_pillow_prism(bm, (0, 0.0, 0.088), (0.100, 0.122, 0.144), 0.018, 0.010, 0.010, 0, corner=6, steps=4)
    # Tweeter waveguide + dome (top).
    before = set(bm.verts)
    add_face_disc(bm, (0, 0.061, 0.128), 0.019, 0.019, 0.0018, 1, segs=28)
    add_face_disc(bm, (0, 0.062, 0.128), 0.014, 0.014, 0.0012, 2, segs=24)
    add_sphere(bm, (0, 0.062, 0.128), 0.0085, 1, segs=16, rings=8)
    # Mid-woofer surround, concave aluminum cone, and phase plug (middle).
    add_face_disc(bm, (0, 0.061, 0.074), 0.037, 0.037, 0.0022, 1, segs=36)
    add_speaker_cone(bm, (0, 0.063, 0.074), 0.032, 0.011, 0.007, 2, segs=36)
    add_sphere(bm, (0, 0.058, 0.074), 0.011, 2, segs=18, rings=8)
    # Front bass-reflex slot port near the bottom.
    add_face_prism(bm, (0, 0.060, 0.027), (0.054, 0.004, 0.007), 0.003, 1, corner=3)
    cab += [v for v in bm.verts if v not in before]
    spin_x(cab, 0.0, 0.018, math.radians(12))
    return bm


def make_stand_base(span=1.18, depth=0.68, height=0.676):
    """Dual-motor standing desk frame (Uplift V2 / FlexiSpot E7 class) on the floor.

    Origin sits on the hardwood floor surface (z = 0.05) so the beveled T-feet,
    leveling glides, 3-stage telescoping columns, motor boxes, and cable tray
    are all visible and accurately proportioned up to the underside of DeskTop.
    """
    bm = bmesh.new()
    for s in (-1, 1):
        x = s * span / 2
        for y in (-depth / 2 + 0.038, depth / 2 - 0.038):
            add_disc(bm, (x, y, 0.0), 0.018, 0.018, 0.006, 1, segs=16)
        # Sculpted low-profile beveled T-foot.
        add_pillow_prism(bm, (x, 0.0, 0.020), (0.078, depth, 0.028), 0.018, 0.003, 0.008, 0, corner=5, steps=3)
        # 3-stage telescoping rectangular columns with dark glide collars.
        add_rounded_prism(bm, (x, -0.02, 0.175), (0.088, 0.062, 0.285), 0.008, 0, corner=3)
        add_rounded_prism(bm, (x, -0.02, 0.320), (0.091, 0.065, 0.008), 0.008, 1, corner=3)
        add_rounded_prism(bm, (x, -0.02, 0.435), (0.078, 0.054, 0.225), 0.007, 0, corner=3)
        add_rounded_prism(bm, (x, -0.02, 0.550), (0.081, 0.057, 0.008), 0.007, 1, corner=3)
        add_rounded_prism(bm, (x, -0.02, 0.612), (0.068, 0.046, 0.118), 0.006, 0, corner=3)
        # Top motor housing & side wing bracket under desktop.
        add_rounded_prism(bm, (x - s * 0.03, -0.02, height - 0.022), (0.145, 0.096, 0.036), 0.008, 0, corner=3)
        add_rounded_prism(bm, (x, 0.0, height - 0.010), (0.048, depth - 0.08, 0.020), 0.004, 0, corner=2)
    # Dual center crossbeams + control box + rear cable tray.
    for ry in (-0.06, 0.02):
        add_rounded_prism(bm, (0.0, ry, height - 0.018), (span - 0.06, 0.034, 0.028), 0.004, 0, corner=2)
    add_rounded_prism(bm, (0.18, -0.02, height - 0.040), (0.170, 0.084, 0.028), 0.006, 1, corner=3)
    add_rounded_prism(bm, (0.0, -0.24, height - 0.058), (0.58, 0.105, 0.042), 0.008, 0, corner=3)
    return bm


def make_stand_keypad():
    """Angled OLED memory paddle controller under the front-right lip."""
    bm = bmesh.new()
    body = add_pillow_prism(bm, (0.0, 0.0, 0.0), (0.112, 0.040, 0.014), 0.007, 0.003, 0.003, 0, corner=4, steps=3)
    before = set(bm.verts)
    add_box(bm, (-0.028, 0.0202, 0.0), (0.028, 0.0010, 0.0065), 1)
    for i in range(4):
        add_face_prism(bm, (0.002 + i * 0.014, 0.0203, 0.0), (0.009, 0.0012, 0.0055), 0.0018, 2, corner=2)
    body += [v for v in bm.verts if v not in before]
    spin_x(body, 0.0, 0.0, math.radians(-10))
    return bm


def add_stadium_cushion(bm, width_y, height_z, thick_x, rim_w, slot_pad, slot_inner, corner=7, profile=8):
    """Plush AirPods Max oblong memory-foam ear cushion along +X with recessed inner scrim."""
    hy_out = width_y * 0.5
    hz_out = height_z * 0.5
    r_out = min(hy_out, hz_out) * 0.78
    oy0 = hy_out - r_out
    oz0 = hz_out - r_out

    r_in = max(0.006, r_out - rim_w)
    iy0 = max(0.002, hy_out - rim_w - r_in)
    iz0 = max(0.002, hz_out - rim_w - r_in)

    path = []
    for q, (sy, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for s in range(corner):
            a = q * math.pi * 0.5 + s / corner * math.pi * 0.5
            ca, sa = math.cos(a), math.sin(a)
            path.append((
                (sy * oy0 + ca * r_out, sz * oz0 + sa * r_out),
                (sy * iy0 + ca * r_in, sz * iz0 + sa * r_in),
            ))
    n = len(path)
    loops = []
    created = []
    for p in range(profile + 1):
        u = p / profile * math.pi
        # u=0 is outer perimeter against the cup (x=0), u=pi/2 is cushion crown (x=thick_x), u=pi is inner well.
        t_rad = 0.5 * (1.0 - math.cos(u))
        x = math.sin(u) * thick_x
        ring = []
        for (yo, zo), (yi, zi) in path:
            y = yo + (yi - yo) * t_rad
            z = zo + (zi - zo) * t_rad
            v = bm.verts.new((x, y, z))
            ring.append(v)
            created.append(v)
        loops.append(ring)
    for a_ring, b_ring in zip(loops, loops[1:]):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((a_ring[i], a_ring[j], b_ring[j], b_ring[i]))
            f.material_index = slot_pad
    # Dark inner acoustic mesh floor inside the cushion opening.
    scrim = []
    for _, (yi, zi) in path:
        v = bm.verts.new((0.002, yi, zi))
        scrim.append(v)
        created.append(v)
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((loops[-1][i], loops[-1][j], scrim[j], scrim[i]))
        f.material_index = slot_pad
    cap = bm.faces.new(scrim)
    cap.material_index = slot_inner
    return created


def make_headphones():
    """AirPods Max hanging naturally on a short under-desk J-hanger.

    Anodized aluminum stadium-pillow cups (83.4 x 103.3 x 26.5 mm) clamp
    inward toward each other so the oblong knit memory-foam cushions face
    inward (never flat bullseye discs facing the camera), with split stainless
    rails, knit canopy, telescoping stems, and Digital Crown.
    Slots: 0 hook/dark scrim, 1 anodized cup/chrome, 2 ear cushion, 3 knit canopy.
    """
    bm = bmesh.new()
    # Short matte-black under-desk J-hanger bolted flush under the front lip.
    add_rounded_prism(bm, (0, 0.0, -0.002), (0.038, 0.042, 0.004), 0.005, 0, corner=3)
    add_rounded_prism(bm, (0, 0.016, -0.013), (0.024, 0.005, 0.022), 0.003, 0, corner=2)
    add_rounded_prism(bm, (0, 0.028, -0.023), (0.024, 0.028, 0.005), 0.003, 0, corner=2)
    add_rounded_prism(bm, (0, 0.041, -0.018), (0.024, 0.005, 0.012), 0.002, 0, corner=2)

    hy = 0.028
    # Breathable knit mesh canopy + twin stainless steel side frame rails.
    cols, steps = 7, 22
    upper, lower = [], []
    rail_f, rail_b = [], []
    for j in range(steps):
        t = j / (steps - 1)
        ang = (t - 0.5) * math.pi * 0.88
        x = math.sin(ang) * 0.066
        z = -0.068 + math.cos(ang) * 0.048
        rail_f.append((x, hy + 0.013, z))
        rail_b.append((x, hy - 0.013, z))
        top_r, bot_r = [], []
        for i in range(cols):
            u = i / (cols - 1) - 0.5
            sag = math.cos(u * math.pi) * 0.0022
            top_r.append(bm.verts.new((x, hy + u * 0.024, z + 0.0018 + sag)))
            bot_r.append(bm.verts.new((x, hy + u * 0.024, z - 0.0014 + sag)))
        upper.append(top_r)
        lower.append(bot_r)
    for j in range(steps - 1):
        for i in range(cols - 1):
            f1 = bm.faces.new((upper[j][i], upper[j][i + 1], upper[j + 1][i + 1], upper[j + 1][i]))
            f1.material_index = 3
            f2 = bm.faces.new((lower[j][i + 1], lower[j][i], lower[j + 1][i], lower[j + 1][i + 1]))
            f2.material_index = 3
        f3 = bm.faces.new((lower[j][0], upper[j][0], upper[j + 1][0], lower[j + 1][0]))
        f3.material_index = 3
        f4 = bm.faces.new((upper[j][-1], lower[j][-1], lower[j + 1][-1], upper[j + 1][-1]))
        f4.material_index = 3
    for rail in (rail_f, rail_b):
        for a, b in zip(rail, rail[1:]):
            add_rod(bm, a, b, 0.0022, 1, segs=8)

    # Lower headband caps, telescoping chrome stems, and inward-clamped anodized cups.
    for side, crown in ((-1, True), (1, False)):
        # Smooth lower headband housing cap + telescoping stainless stem anchored into upper-outer cup socket.
        add_link(bm, (side * 0.062, hy, -0.054), (side * 0.064, hy, -0.082), 0.011, 0.022, 3, corner=4)
        add_rod(bm, (side * 0.064, hy, -0.079), (side * 0.056, hy, -0.118), 0.0034, 1, segs=14)

        # Build anodized cup in Z-thickness [0..0.025], then permute (z, x, y) * (side, side, 1) (det = +1)
        # so z=0 sits flush against the cushion and z=+0.025 domes OUTWARD along side * X!
        cup_verts = add_pillow_prism(
            bm, (0.0, 0.0, 0.0125), (0.0834, 0.1033, 0.025), 0.035, 0.002, 0.010, 1, corner=8, steps=6
        )
        seen_c = set()
        for v in cup_verts:
            if v in seen_c:
                continue
            seen_c.add(v)
            xb, yb, zb = v.co.x, v.co.y, v.co.z
            v.co = mathutils.Vector((side * zb, side * xb, yb))

        # Plush stadium cushion facing INWARD (-side * X) from the x=0 split plane.
        cush_verts = add_stadium_cushion(bm, 0.079, 0.099, 0.015, 0.019, 2, 0, corner=7, profile=8)
        if side > 0:
            transform_verts(cush_verts, (0.0, 0.0, math.pi))

        # Upper-outer stem pivot collar on the aluminum shell so stem meets cup seamlessly.
        pivot_c = add_pillow_prism(bm, (0.0, 0.0, 0.0), (0.011, 0.016, 0.008), 0.0045, 0.002, 0.002, 1, corner=5, steps=2)
        transform_verts(pivot_c, (0.0, side * math.pi * 0.5, 0.0), offset=(side * 0.018, 0.0, 0.030))

        part = cup_verts + cush_verts + pivot_c
        if crown:
            before = set(bm.verts)
            add_rod(bm, (side * 0.012, -0.018, 0.049), (side * 0.012, -0.021, 0.056), 0.0052, 1, segs=14)
            add_rounded_prism(bm, (side * 0.012, 0.014, 0.051), (0.0045, 0.012, 0.004), 0.0018, 1, corner=2)
            part += [v for v in bm.verts if v not in before]
        transform_verts(part, (0.0, -side * math.radians(8), 0.0), offset=(side * 0.040, hy, -0.140))
    return bm


def add_turned_box(bm, center, size, angle, slot):
    """A box rotated around X, then moved. Used for the open laptop."""
    before = set(bm.faces)
    geom = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=geom["verts"], vec=size)
    bmesh.ops.rotate(
        bm,
        verts=geom["verts"],
        cent=mathutils.Vector((0.0, 0.0, 0.0)),
        matrix=mathutils.Matrix.Rotation(angle, 4, "X"),
    )
    bmesh.ops.translate(bm, verts=geom["verts"], vec=center)
    for face in bm.faces:
        if face not in before:
            face.material_index = slot


def uv_face_highest(bm, slot):
    """UV the glass cap that faces the chair, chosen by position rather than normal."""
    layer = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    faces = [face for face in bm.faces if face.material_index == slot]
    if not faces:
        return
    front = max(faces, key=lambda face: sum(vert.co.y for vert in face.verts) / len(face.verts))
    xs = [vert.co.x for vert in front.verts]
    zs = [vert.co.z for vert in front.verts]
    minx, maxx = min(xs), max(xs)
    minz, maxz = min(zs), max(zs)
    spanx = max(1e-6, maxx - minx)
    spanz = max(1e-6, maxz - minz)
    for face in faces:
        for loop in face.loops:
            if face is front:
                co = loop.vert.co
                loop[layer].uv = ((co.x - minx) / spanx, (co.z - minz) / spanz)
            else:
                loop[layer].uv = (0.5, 0.5)


def paint_uv(bm, slot):
    """Planar UV on the screen face so a picture can sit on it later."""
    layer = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    faces = [face for face in bm.faces if face.material_index == slot]
    if not faces:
        return
    front = max(faces, key=lambda face: face.normal.y)
    xs = [loop.vert.co.x for loop in front.loops]
    zs = [loop.vert.co.z for loop in front.loops]
    minx, maxx = min(xs), max(xs)
    minz, maxz = min(zs), max(zs)
    spanx = max(1e-6, maxx - minx)
    spanz = max(1e-6, maxz - minz)
    for face in bm.faces:
        for loop in face.loops:
            if face is front:
                co = loop.vert.co
                loop[layer].uv = ((co.x - minx) / spanx, (co.z - minz) / spanz)
            else:
                loop[layer].uv = (0.0, 0.0)


def add_flat_shape(bm, outline, center, scale, depth, slot):
    """A thin extruded silhouette. Outline points are (x, z) around the center."""
    cx, cy, cz = center
    front, back = [], []
    for x, z in outline:
        front.append(bm.verts.new((cx + x * scale, cy + depth, cz + z * scale)))
        back.append(bm.verts.new((cx + x * scale, cy, cz + z * scale)))
    # Fan from the middle so a bite stays a bite instead of filling in.
    cfront = bm.verts.new((cx, cy + depth, cz))
    cback = bm.verts.new((cx, cy, cz))
    count = len(outline)
    for i in range(count):
        j = (i + 1) % count
        face = bm.faces.new((cfront, front[i], front[j]))
        face.material_index = slot
        face = bm.faces.new((cback, back[j], back[i]))
        face.material_index = slot
        face = bm.faces.new((front[i], back[i], back[j], front[j]))
        face.material_index = slot
    return front + back + [cfront, cback]


def add_top_shape(bm, outline, center, scale, depth, slot):
    """A flat mark on a horizontal lid. Outline points are (x, y)."""
    cx, cy, cz = center
    top, bot = [], []
    for x, y in outline:
        top.append(bm.verts.new((cx + x * scale, cy + y * scale, cz + depth)))
        bot.append(bm.verts.new((cx + x * scale, cy + y * scale, cz)))
    ctop = bm.verts.new((cx, cy, cz + depth))
    cbot = bm.verts.new((cx, cy, cz))
    count = len(outline)
    for i in range(count):
        j = (i + 1) % count
        face = bm.faces.new((ctop, top[i], top[j]))
        face.material_index = slot
        face = bm.faces.new((cbot, bot[j], bot[i]))
        face.material_index = slot
        face = bm.faces.new((top[i], bot[i], bot[j], top[j]))
        face.material_index = slot
    return top + bot


def make_laptop():
    """Closed 13-inch MacBook Air (M3 flat unibody): 304.1 x 215.0 x 11.3 mm."""
    bm = bmesh.new()
    for fx in (-0.122, 0.122):
        for fy in (-0.080, 0.080):
            add_disc(bm, (fx, fy, 0.0), 0.0085, 0.0085, 0.0010, 1, segs=16)
    # Lower unibody base + dark port cutouts on +X + lid split seam + flat top lid.
    add_pillow_prism(bm, (0, 0, 0.0038), (0.3041, 0.2150, 0.0056), 0.011, 0.0022, 0.0005, 0, corner=6, steps=3)
    add_rounded_prism(bm, (0, 0, 0.0067), (0.3025, 0.2135, 0.0006), 0.010, 1, corner=5)
    add_pillow_prism(bm, (0, 0, 0.0093), (0.3041, 0.2150, 0.0046), 0.011, 0.0005, 0.0018, 0, corner=6, steps=3)
    # Front thumb scoop (+Y) and MagSafe + dual USB-C ports (+X).
    add_rounded_prism(bm, (0, 0.1072, 0.0062), (0.056, 0.0025, 0.0020), 0.0008, 1, corner=2)
    for py, pw in ((-0.066, 0.011), (-0.044, 0.0085), (-0.028, 0.0085)):
        add_box(bm, (0.1520, py, 0.0040), (0.0015, pw, 0.0024), 1)
    apple = []
    for i in range(36):
        ang = -math.pi * 0.5 + (i + 0.5) / 36 * math.tau
        x = math.cos(ang)
        z = math.sin(ang)
        bite = abs(ang - 0.9)
        if bite < 0.55:
            pull = math.cos(bite / 0.55 * math.pi * 0.5)
            x -= 0.32 * pull
            z -= 0.06 * pull
        apple.append((x, -z))
    leaf = [(0.02, -0.92), (0.28, -1.22), (0.46, -1.42), (0.16, -1.38), (-0.06, -1.02)]
    add_top_shape(bm, apple, (0.0, 0.0, 0.0116), 0.0125, 0.0004, 2)
    add_top_shape(bm, leaf, (0.0, 0.0, 0.0116), 0.0125, 0.0004, 2)
    return bm


def make_mat():
    """760 x 330 x 3.5 mm deep-slate minimalist desk mat."""
    bm = bmesh.new()
    add_pillow_prism(bm, (0, 0, 0.00175), (0.76, 0.33, 0.0035), 0.016, 0.0005, 0.0012, 0, corner=6, steps=3)
    return bm


def make_coaster():
    """Ember smart charging coaster (98 mm matte-black saucer with concentric brass charging rings)."""
    bm = bmesh.new()
    segs = 36
    profile = ((0.0, 0.0), (0.047, 0.0), (0.049, 0.002), (0.049, 0.0068), (0.044, 0.0068), (0.041, 0.0036), (0.0, 0.0036))
    rings = []
    for r, z in profile:
        if r < 1e-5:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            rings.append([bm.verts.new((math.cos(i / segs * math.tau) * r, math.sin(i / segs * math.tau) * r, z)) for i in range(segs)])
    for i in range(segs):
        j = (i + 1) % segs
        f_bot = bm.faces.new((rings[0][0], rings[1][j], rings[1][i]))
        f_bot.material_index = 0
        f_top = bm.faces.new((rings[-1][0], rings[-2][i], rings[-2][j]))
        f_top.material_index = 0
    for a_r, b_r in zip(rings[1:-1], rings[2:-1]):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((a_r[i], a_r[j], b_r[j], b_r[i]))
            f.material_index = 0
    # Concentric gold charging pin rings in the center dish.
    for r_pin in (0.015, 0.023):
        add_disc(bm, (0.0, 0.0, 0.0036), r_pin, r_pin, 0.0005, 1, segs=28)
        add_disc(bm, (0.0, 0.0, 0.0038), r_pin - 0.0018, r_pin - 0.0018, 0.0004, 0, segs=28)
    return bm


def make_charger():
    """Weighted MagSafe stand (Belkin / TwelveSouth class) holding iPhone 16 upright-tilted.

    UVs are written before spin_x so the upright lock-screen mapping stays intact.
    Slots: 0 stand dark base, 1 puck ring, 2 titanium frame/stalk, 3 phone_glass, 4 bezel.
    """
    bm = bmesh.new()
    # Weighted circular metal base + angled chrome stalk + MagSafe puck behind the phone.
    add_disc(bm, (0, -0.012, 0.0), 0.038, 0.038, 0.0065, 0, segs=32)
    add_disc(bm, (0, -0.012, 0.0065), 0.033, 0.033, 0.0020, 2, segs=32)
    add_rod(bm, (0, -0.022, 0.008), (0, -0.032, 0.082), 0.0042, 2, segs=12)
    lean = 0.42
    hinge_y, hinge_z = 0.0, 0.014

    def phone(center, size, radius, slot, corner=5):
        spin_x(add_face_prism(bm, center, size, radius, slot, corner=corner), hinge_y, hinge_z, lean)

    # MagSafe puck snapped to the rear center of the phone.
    phone((0, -0.003, 0.082), (0.056, 0.0055, 0.056), 0.027, 1, corner=7)
    phone((0, 0.004, 0.084), (0.0716, 0.0078, 0.1476), 0.010, 2, corner=7)
    glass = add_face_prism(bm, (0, 0.0086, 0.084), (0.0666, 0.0012, 0.1420), 0.0085, 3, corner=7)
    uv_face_highest(bm, 3)
    spin_x(glass, hinge_y, hinge_z, lean)
    # Dynamic Island + rear iPhone 16 vertical dual-camera bump + side buttons.
    phone((0, 0.0098, 0.144), (0.022, 0.0008, 0.0065), 0.003, 4, corner=4)
    phone((0.019, -0.002, 0.132), (0.022, 0.0035, 0.038), 0.009, 4, corner=5)
    phone((0.019, -0.0045, 0.141), (0.011, 0.0016, 0.011), 0.005, 4, corner=4)
    phone((0.019, -0.0045, 0.123), (0.011, 0.0016, 0.011), 0.005, 4, corner=4)
    phone((0.0368, 0.004, 0.104), (0.0026, 0.0038, 0.014), 0.001, 2, corner=2)
    phone((0.0368, 0.004, 0.085), (0.0026, 0.0038, 0.014), 0.001, 2, corner=2)
    phone((-0.0368, 0.004, 0.098), (0.0026, 0.0038, 0.020), 0.001, 2, corner=2)
    return bm


def add_rounded_prism(bm, center, size, radius, slot, corner=5):
    """A box with round corners, so a case or a lid is not a cube."""
    cx, cy, cz = center
    hx = max(0.001, size[0] / 2 - radius)
    hy = max(0.001, size[1] / 2 - radius)
    hz = size[2] / 2
    ring = []
    for i, (ox, oy) in enumerate(((hx, hy), (-hx, hy), (-hx, -hy), (hx, -hy))):
        for s in range(corner):
            angle = i * math.pi / 2 + s / corner * math.pi / 2
            ring.append((cx + ox + math.cos(angle) * radius, cy + oy + math.sin(angle) * radius))
    bottom, top = [], []
    for x, y in ring:
        bottom.append(bm.verts.new((x, y, cz - hz)))
        top.append(bm.verts.new((x, y, cz + hz)))
    count = len(ring)
    for i in range(count):
        j = (i + 1) % count
        face = bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
        face.material_index = slot
    cap = bm.faces.new(list(reversed(bottom)))
    cap.material_index = slot
    cap = bm.faces.new(top)
    cap.material_index = slot
    return top + bottom


def add_face_prism(bm, center, size, radius, slot, corner=5):
    """Rounded in the XZ face and thin along Y. size is (width, thickness, height)."""
    cx, cy, cz = center
    hx = max(0.001, size[0] / 2 - radius)
    hz = max(0.001, size[2] / 2 - radius)
    hy = size[1] / 2
    ring = []
    for i, (ox, oz) in enumerate(((hx, hz), (-hx, hz), (-hx, -hz), (hx, -hz))):
        for s in range(corner):
            angle = i * math.pi / 2 + s / corner * math.pi / 2
            ring.append((cx + ox + math.cos(angle) * radius, cz + oz + math.sin(angle) * radius))
    back, front = [], []
    for x, z in ring:
        back.append(bm.verts.new((x, cy - hy, z)))
        front.append(bm.verts.new((x, cy + hy, z)))
    count = len(ring)
    for i in range(count):
        j = (i + 1) % count
        face = bm.faces.new((back[i], back[j], front[j], front[i]))
        face.material_index = slot
    cap = bm.faces.new(list(reversed(back)))
    cap.material_index = slot
    cap = bm.faces.new(front)
    cap.material_index = slot
    return front + back


def add_sphere(bm, center, radius, slot, segs=10, rings=6):
    cx, cy, cz = center
    bands = []
    for r in range(1, rings):
        phi = r / rings * math.pi
        band = []
        wide = math.sin(phi) * radius
        z = cz + math.cos(phi) * radius
        for s in range(segs):
            angle = s / segs * math.tau
            band.append(bm.verts.new((cx + math.cos(angle) * wide, cy + math.sin(angle) * wide, z)))
        bands.append(band)
    north = bm.verts.new((cx, cy, cz + radius))
    south = bm.verts.new((cx, cy, cz - radius))

    def sew(lower, upper, flip=False):
        for i in range(segs):
            j = (i + 1) % segs
            order = (lower[i], lower[j], upper[j], upper[i]) if not flip else (lower[j], lower[i], upper[i], upper[j])
            face = bm.faces.new(order)
            face.material_index = slot

    for i in range(segs):
        j = (i + 1) % segs
        face = bm.faces.new((bands[0][j], bands[0][i], north))
        face.material_index = slot
        face = bm.faces.new((bands[-1][i], bands[-1][j], south))
        face.material_index = slot
    for lower, upper in zip(bands, bands[1:]):
        sew(lower, upper)


def add_oval_stem(bm, base, tip, rx, ry, slot, segs=8):
    """A flattened AirPods stem from base to tip."""
    ax, ay, az = base
    bx, by, bz = tip
    rings = []
    for t, scale in ((0.0, 1.0), (0.45, 0.86), (1.0, 0.62)):
        ring = []
        x = ax + (bx - ax) * t
        y = ay + (by - ay) * t
        z = az + (bz - az) * t
        for i in range(segs):
            angle = i / segs * math.tau
            ring.append(bm.verts.new((
                x + math.cos(angle) * rx * scale,
                y + math.sin(angle) * ry * scale,
                z,
            )))
        rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            face = bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
            face.material_index = slot
    cap = bm.faces.new(list(reversed(rings[0])))
    cap.material_index = slot
    cap = bm.faces.new(rings[-1])
    cap.material_index = slot


def add_stem(bm, base, radius, height, slot, segs=8):
    """A short round stem, used for an earbud."""
    x, y, z = base
    rings = []
    for t, scale in ((0.0, 1.0), (0.55, 0.85), (1.0, 0.7)):
        ring = []
        for i in range(segs):
            angle = i / segs * math.tau
            ring.append(bm.verts.new((
                x + math.cos(angle) * radius * scale,
                y + math.sin(angle) * radius * scale,
                z + height * t,
            )))
        rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            face = bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
            face.material_index = slot
    cap = bm.faces.new(list(reversed(rings[0])))
    cap.material_index = slot
    cap = bm.faces.new(rings[-1])
    cap.material_index = slot


def spin_x(verts, hinge_y, hinge_z, angle):
    """Rotate verts about a hinge parallel to X. Positive angle lifts +Y up."""
    c = math.cos(angle)
    s = math.sin(angle)
    for vert in verts:
        dy = vert.co.y - hinge_y
        dz = vert.co.z - hinge_z
        vert.co.y = hinge_y + dy * c - dz * s
        vert.co.z = hinge_z + dy * s + dz * c


def add_superellipsoid(bm, center, radii, slot, n=2.5, seg=18, ring=8, phi0=0.0, phi1=math.pi):
    """A squircle pebble. phi 0 is the top, phi pi is the bottom."""
    cx, cy, cz = center
    rx, ry, rz = radii
    rows = []
    for j in range(ring + 1):
        phi = phi0 + (phi1 - phi0) * j / ring
        sp, cp = math.sin(phi), math.cos(phi)
        row = []
        for i in range(seg):
            theta = i / seg * math.tau
            ct, st = math.cos(theta), math.sin(theta)
            row.append(bm.verts.new((
                cx + math.copysign(abs(ct) ** (2 / n), ct) * sp * rx,
                cy + math.copysign(abs(st) ** (2 / n), st) * sp * ry,
                cz + math.copysign(abs(cp) ** (2 / n), cp) * rz,
            )))
        rows.append(row)
    created = []
    for lower, upper in zip(rows, rows[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            face = bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
            face.material_index = slot
            created.extend((lower[i], lower[j], upper[j], upper[i]))
    return created


def make_airpods():
    """AirPods Pro 2 charging case (60.6 x 45.2 x 21.7 mm) lying naturally flat on its back,
    closed, just as someone casually sets it down on the desk/riser.

    Glossy white true-3D rounded pebble pillow, crisp equatorial lid parting seam with the
    subtle front lip finger-indent, glowing green front status LED dot on top, USB-C port +
    speaker holes along the bottom edge, and flush metallic side lanyard loop.
    Slots: 0 gloss white case, 1 dark seam/port well, 2 green status LED, 3 silicone, 4 metal trim.
    """
    bm = bmesh.new()
    # Main pebble body lying flat on its back: 60.6 mm (X) x 45.2 mm (Y) x 21.7 mm tall (Z).
    add_pillow_prism(bm, (0.0, 0.0, 0.01085), (0.0606, 0.0452, 0.0217), 0.0145, 0.0086, 0.0086, 0, corner=8, steps=5)

    # Subtle lid parting seam across y = +0.0076 (separating the 30.4 mm body from the 14.8 mm lid)
    # plus the shallow horizontal pill-shaped lid-opening indent on the upper face.
    for sx in (-1, 1):
        add_rod(bm, (sx * 0.0298, 0.0076, 0.0108), (sx * 0.0265, 0.0076, 0.0182), 0.00028, 1, segs=6)
    add_rod(bm, (-0.0265, 0.0076, 0.0215), (0.0265, 0.0076, 0.0215), 0.00024, 1, segs=6)
    add_rounded_prism(bm, (0.0, 0.0062, 0.02155), (0.0155, 0.0022, 0.0004), 0.0009, 1, corner=3)

    # Front glowing green charging/status LED dot facing UP (+Z) at (0, -0.0025, 0.0217).
    add_disc(bm, (0.0, -0.0025, 0.02165), 0.00095, 0.00095, 0.00035, 2, segs=12)

    # Bottom edge (-Y = -0.0226): brushed silver USB-C collar + dark port + speaker micro-holes.
    add_face_prism(bm, (0.0, -0.0225, 0.01085), (0.0098, 0.0008, 0.0042), 0.0018, 4, corner=4)
    add_face_prism(bm, (0.0, -0.0227, 0.01085), (0.0078, 0.0008, 0.0026), 0.0011, 1, corner=3)
    for dx in (-0.0125, -0.0102, -0.0079, 0.0085, 0.0108):
        add_face_disc(bm, (dx, -0.0228, 0.01085), 0.00055, 0.00055, 0.0006, 1, segs=8)

    # Right edge (+X = +0.0303): flush metallic AirPods Pro 2 lanyard loop insert.
    add_rounded_prism(bm, (0.0301, -0.0045, 0.01085), (0.0010, 0.0068, 0.0036), 0.0014, 4, corner=3)
    add_rounded_prism(bm, (0.0304, -0.0045, 0.01085), (0.0006, 0.0042, 0.0016), 0.0006, 1, corner=2)
    return bm


def make_watch():
    """Apple Watch Series 10 (45 x 38 x 9.7 mm) resting flat with full-length 248 mm Sport Band.

    Twelve points toward -Y so the dial reads right-way-up from the chair:
      - Pin strap half (-Y, 12 o'clock): 96 mm long with rounded tip & metal pin-and-tuck stud.
      - Sizing-hole tail (+Y, 6 o'clock): 114 mm long with rounded tip & 7 sizing holes.
    Slots: 0 sport band, 1 titanium case/pin, 2 OLED crystal (live dial texture), 3 unused.
    """
    bm = bmesh.new()

    def build_strap_half(y_lug, y_tip, has_holes=False):
        cols, steps = 9, 28
        sign = 1.0 if y_tip > y_lug else -1.0
        length = abs(y_tip - y_lug)
        top_g, bot_g = [], []
        for j in range(steps):
            v = j / (steps - 1)
            dist = v * length
            y = y_lug + sign * dist
            # Gentle lug flare (24 mm right at the case lug, tapering smoothly to 19.2 mm along the band,
            # then rounding cleanly into a semicircular tip over the last 9.6 mm).
            lug_flare = 0.0024 * math.exp(-dist / 0.010)
            body_half_w = 0.0108 - 0.0012 * v + lug_flare
            tip_rem = length - dist
            if tip_rem < 0.0096:
                frac = max(0.0, tip_rem / 0.0096)
                half_w = max(0.0012, body_half_w * math.sqrt(max(0.0, 1.0 - (1.0 - frac) ** 2)))
            else:
                half_w = body_half_w

            # Smooth fluoroelastomer drape from the Watch lug (z ~ 0.0076) down onto the desktop (z ~ 0.0004).
            arch = 0.0064 * math.exp(-dist / 0.022) + 0.0005 * math.sin(v * math.pi)
            thick = 0.0023 - 0.0004 * v
            u_row, l_row = [], []
            for i in range(cols):
                ux = (i / (cols - 1)) * 2.0 - 1.0
                x = ux * half_w
                camber = math.cos(ux * math.pi * 0.5) * 0.00065
                u_row.append(bm.verts.new((x, y, 0.0004 + arch + thick + camber)))
                l_row.append(bm.verts.new((x, y, 0.0004 + arch)))
            top_g.append(u_row)
            bot_g.append(l_row)

        for j in range(steps - 1):
            for i in range(cols - 1):
                if y_tip > y_lug:
                    q_top = (top_g[j][i], top_g[j][i + 1], top_g[j + 1][i + 1], top_g[j + 1][i])
                    q_bot = (bot_g[j][i + 1], bot_g[j][i], bot_g[j + 1][i], bot_g[j + 1][i + 1])
                else:
                    q_top = (top_g[j + 1][i], top_g[j + 1][i + 1], top_g[j][i + 1], top_g[j][i])
                    q_bot = (bot_g[j + 1][i + 1], bot_g[j + 1][i], bot_g[j][i], bot_g[j][i + 1])
                bm.faces.new(q_top).material_index = 0
                bm.faces.new(q_bot).material_index = 0
            if y_tip > y_lug:
                s_l = (bot_g[j][0], top_g[j][0], top_g[j + 1][0], bot_g[j + 1][0])
                s_r = (top_g[j][-1], bot_g[j][-1], bot_g[j + 1][-1], top_g[j + 1][-1])
            else:
                s_l = (bot_g[j + 1][0], top_g[j + 1][0], top_g[j][0], bot_g[j][0])
                s_r = (top_g[j + 1][-1], bot_g[j + 1][-1], bot_g[j][-1], top_g[j][-1])
            bm.faces.new(s_l).material_index = 0
            bm.faces.new(s_r).material_index = 0

        for end, flip in ((0, True), (-1, False)):
            rev = flip if y_tip > y_lug else not flip
            for i in range(cols - 1):
                quad = (
                    (top_g[end][i + 1], top_g[end][i], bot_g[end][i], bot_g[end][i + 1])
                    if rev
                    else (top_g[end][i], top_g[end][i + 1], bot_g[end][i + 1], bot_g[end][i])
                )
                bm.faces.new(quad).material_index = 0

        if has_holes:
            for hk in range(7):
                hy = y_lug + sign * (0.042 + hk * 0.0085)
                hz = 0.0004 + 0.0064 * math.exp(-abs(hy - y_lug) / 0.022) + 0.0025
                add_disc(bm, (0.0, hy, hz), 0.00145, 0.00195, 0.00035, 2, segs=12)
        else:
            py = y_lug + sign * 0.074
            pz = 0.0004 + 0.0064 * math.exp(-0.074 / 0.022) + 0.0025
            add_disc(bm, (0.0, py, pz), 0.0022, 0.0022, 0.0011, 1, segs=16)
            ty = y_lug + sign * 0.028
            tz = 0.0004 + 0.0064 * math.exp(-0.028 / 0.022) + 0.0026
            add_rounded_prism(bm, (0.0, ty, tz), (0.0135, 0.0032, 0.0006), 0.0012, 2, corner=2)

    build_strap_half(-0.019, -0.115, has_holes=False)
    build_strap_half(0.019, 0.133, has_holes=True)

    add_pillow_prism(bm, (0, 0, 0.0098), (0.038, 0.045, 0.0098), 0.0105, 0.0032, 0.0030, 1, corner=7, steps=4)
    add_pillow_prism(bm, (0, 0, 0.0146), (0.0325, 0.0395, 0.0022), 0.0085, 0.0004, 0.0012, 2, corner=6, steps=3)
    # The dial is a live texture painted in the app, so the crystal gets a flat top-down UV.
    layer = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        for loop in face.loops:
            if face.material_index == 2 and face.calc_center_median().z > 0.0140:
                co = loop.vert.co
                loop[layer].uv = ((co.x + 0.01625) / 0.0325, (co.y + 0.01975) / 0.0395)
            else:
                loop[layer].uv = (0.0, 0.0)
    add_rod(bm, (-0.019, -0.007, 0.0102), (-0.0235, -0.007, 0.0102), 0.0034, 1, segs=14)
    add_rounded_prism(bm, (-0.0195, 0.008, 0.0100), (0.0022, 0.010, 0.0034), 0.0008, 1, corner=2)
    return bm


def add_wheel(bm, center, radius, width, slot, segs=18):
    """Mouse scroll wheel with axle along X."""
    cx, cy, cz = center
    rings = []
    for side in (-0.5, 0.5):
        ring = [
            bm.verts.new((cx + side * width, cy + math.cos(i / segs * math.tau) * radius, cz + math.sin(i / segs * math.tau) * radius))
            for i in range(segs)
        ]
        rings.append(ring)
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new((rings[0][j], rings[0][i], rings[1][i], rings[1][j]))
        f.material_index = slot
    c0 = bm.faces.new(rings[0])
    c0.material_index = slot
    c1 = bm.faces.new(list(reversed(rings[1])))
    c1.material_index = slot


MOUSE_N = 2.55
MOUSE_Z0 = 0.0042
# Logitech G Pro X Superlight 2 shell stations: (y, half width, crest height). Front is -Y.
# Dense 36-station loft of the 125.0 x 63.5 x 40.0 mm symmetrical egg silhouette.
_MOUSE_CTRL = (
    (-0.0625, 0.0236, 0.0165),
    (-0.0608, 0.0274, 0.0195),
    (-0.0560, 0.0295, 0.0224),
    (-0.0480, 0.0303, 0.0254),
    (-0.0380, 0.0301, 0.0290),
    (-0.0280, 0.0295, 0.0326),
    (-0.0180, 0.0291, 0.0358),
    (-0.0080, 0.0292, 0.0383),
    (0.0020, 0.0297, 0.0397),
    (0.0100, 0.0303, 0.0400),
    (0.0200, 0.0311, 0.0392),
    (0.0310, 0.0317, 0.0368),
    (0.0420, 0.0309, 0.0324),
    (0.0515, 0.0283, 0.0258),
    (0.0580, 0.0242, 0.0182),
    (0.0612, 0.0190, 0.0124),
    (0.0625, 0.0132, 0.0086),
)


def _catmull_1d_stations(ctrl, subdiv=2):
    out = []
    n = len(ctrl)
    for i in range(n - 1):
        p0, p1 = ctrl[max(0, i - 1)], ctrl[i]
        p2, p3 = ctrl[i + 1], ctrl[min(n - 1, i + 2)]
        steps = subdiv + 1 if -0.042 <= p1[0] <= 0.012 else subdiv
        for k in range(steps):
            t = k / steps
            t2, t3 = t * t, t * t * t
            out.append(tuple(
                0.5 * (
                    2 * p1[d]
                    + (-p0[d] + p2[d]) * t
                    + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2
                    + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3
                )
                for d in range(3)
            ))
    out.append(ctrl[-1])
    return tuple(out)


MOUSE_SECTIONS = _catmull_1d_stations(_MOUSE_CTRL, subdiv=2)


def mouse_section(y):
    secs = MOUSE_SECTIONS
    if y <= secs[0][0]:
        return secs[0][1], secs[0][2]
    for (y0, w0, h0), (y1, w1, h1) in zip(secs, secs[1:]):
        if y <= y1:
            t = (y - y0) / (y1 - y0)
            return w0 + (w1 - w0) * t, h0 + (h1 - h0) * t
    return secs[-1][1], secs[-1][2]


def mouse_top_z(x, y):
    hw, h = mouse_section(y)
    u = min(1.0, abs(x) / hw) ** (MOUSE_N / 2)
    return MOUSE_Z0 + (h - MOUSE_Z0) * max(0.0, 1.0 - u * u) ** (1.0 / MOUSE_N)


def mouse_side_x(z, y):
    hw, h = mouse_section(y)
    t = max(0.0, min(1.0, (z - MOUSE_Z0) / (h - MOUSE_Z0))) ** (MOUSE_N / 2)
    return hw * max(0.0, 1.0 - t * t) ** (1.0 / MOUSE_N)


def _capsule_chains_yz(length, h_front, h_rear, arc_segs=10):
    """Smooth pill/capsule top & bottom chains in (s, t) with true semicircular rounded ends
    and optional front taper, ordered from s = -L/2 (front) to s = +L/2 (rear).
    """
    hl = length * 0.5
    rf = h_front * 0.5
    rr = h_rear * 0.5

    def end_arc(s_tip, r_end, sign_s, sign_t):
        sc = s_tip - sign_s * r_end
        return [
            (sc + sign_s * math.cos(math.pi * 0.5 * k / arc_segs) * r_end,
             sign_t * math.sin(math.pi * 0.5 * k / arc_segs) * r_end)
            for k in range(arc_segs + 1)
        ]

    neg_top = end_arc(-hl, rf, -1.0, 1.0)
    pos_top = list(reversed(end_arc(hl, rr, 1.0, 1.0)))
    neg_bot = end_arc(-hl, rf, -1.0, -1.0)
    pos_bot = list(reversed(end_arc(hl, rr, 1.0, -1.0)))

    mid_steps = 6
    s0, t0 = neg_top[-1]
    s1, t1 = pos_top[0]
    mid_top, mid_bot = [], []
    for k in range(1, mid_steps):
        u = k / mid_steps
        s = s0 + (s1 - s0) * u
        th = t0 + (t1 - t0) * u
        mid_top.append((s, th))
        mid_bot.append((s, -th))
    return neg_top + mid_top + pos_top, neg_bot + mid_bot + pos_bot


def add_superlight_side_button(
    bm, yc, zc, length, h_front, h_rear, pitch, proud,
    shell_slot=0, recess_slot=4,
):
    """Conforming G Pro X Superlight 2 pill side button on +X built 100% from quad/tri
    strips (zero non-planar n-gons) with a subtle hairline gap and flush sculpted profile.
    """
    cp, sp = math.cos(pitch), math.sin(pitch)

    def wall_vert(s, t, dx):
        y = yc + s * cp - t * sp
        z = zc + s * sp + t * cp
        return bm.verts.new((mouse_side_x(z, y) + dx, y, z))

    def ring_from_chains(top_c, bot_c, dx):
        perim = bot_c + list(reversed(top_c[1:-1]))
        return [wall_vert(s, t, dx) for s, t in perim]

    # 1. Flush hairline shadow-gray outline right on the shell surface (NO raised outer lip!).
    pad = 0.00018
    tc_out, bc_out = _capsule_chains_yz(length + pad * 2, h_front + pad * 2, h_rear + pad * 2, arc_segs=12)
    tc_in, bc_in = _capsule_chains_yz(length - 0.00012, h_front - 0.00012, h_rear - 0.00012, arc_segs=12)
    r_collar_flush = ring_from_chains(tc_out, bc_out, 0.00004)
    r_collar_in = ring_from_chains(tc_in, bc_in, 0.00004)
    mc = len(r_collar_flush)
    for i in range(mc):
        j = (i + 1) % mc
        f2 = bm.faces.new((r_collar_flush[i], r_collar_flush[j], r_collar_in[j], r_collar_in[i]))
        f2.material_index = recess_slot

    # 2. Matte-white sleek low-profile capsule button integrated cleanly into the side wall.
    profile = (
        (1.00, -0.00005),
        (0.99, proud * 0.65),
        (0.90, proud * 0.92),
        (0.72, proud * 1.00),
    )
    rings = []
    last_tc, last_bc = None, None
    for sc, dx in profile:
        l_s = length - (1.0 - sc) * min(h_front, h_rear)
        tc, bc = _capsule_chains_yz(l_s, h_front * sc, h_rear * sc, arc_segs=10)
        rings.append(ring_from_chains(tc, bc, dx))
        last_tc, last_bc = tc, bc

    nb = len(rings[0])
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(nb):
            j = (i + 1) % nb
            f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            f.material_index = shell_slot

    top_vs = [wall_vert(s, t, proud * 1.03) for s, t in last_tc]
    bot_vs = [wall_vert(s, t, proud * 1.03) for s, t in last_bc]
    spine_vs = [wall_vert((last_tc[k][0] + last_bc[k][0]) * 0.5, 0.0, proud * 1.06) for k in range(len(last_tc))]
    inner_ring = bot_vs + list(reversed(top_vs[1:-1]))
    for i in range(nb):
        j = (i + 1) % nb
        f = bm.faces.new((rings[-1][i], rings[-1][j], inner_ring[j], inner_ring[i]))
        f.material_index = shell_slot
    nc = len(last_tc)
    for k in range(nc - 1):
        if k == 0:
            f_b = bm.faces.new((bot_vs[0], bot_vs[1], spine_vs[1]))
            f_t = bm.faces.new((spine_vs[1], top_vs[1], top_vs[0]))
        elif k == nc - 2:
            f_b = bm.faces.new((bot_vs[k], bot_vs[k + 1], spine_vs[k]))
            f_t = bm.faces.new((spine_vs[k], top_vs[k + 1], top_vs[k]))
        else:
            f_b = bm.faces.new((bot_vs[k], bot_vs[k + 1], spine_vs[k + 1], spine_vs[k]))
            f_t = bm.faces.new((spine_vs[k], spine_vs[k + 1], top_vs[k + 1], top_vs[k]))
        f_b.material_index = shell_slot
        f_t.material_index = shell_slot


def _add_surface_ribbon_g(bm, gy, half_w, slot):
    """Crisp flat pad-printed metallic 'G' ribbon conforming to the mouse palm slope."""
    def proj(lx, ly, dz=0.00018):
        y = gy + ly
        return bm.verts.new((lx, y, mouse_top_z(lx, y) + dz))

    def strip(pts):
        left_v, right_v = [], []
        for i, (px, py) in enumerate(pts):
            p_prev = pts[max(0, i - 1)]
            p_next = pts[min(len(pts) - 1, i + 1)]
            tx, ty = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
            tl = math.hypot(tx, ty) or 1.0
            nx, ny = -ty / tl * half_w, tx / tl * half_w
            left_v.append(proj(px + nx, py + ny))
            right_v.append(proj(px - nx, py - ny))
        for k in range(len(pts) - 1):
            f = bm.faces.new((right_v[k], right_v[k + 1], left_v[k + 1], left_v[k]))
            f.material_index = slot

    arc = []
    for k in range(17):
        ang = math.radians(42) + k / 16 * math.radians(276)
        arc.append((-math.cos(ang) * 0.0041, -math.sin(ang) * 0.0044))
    strip(arc)
    strip([(-0.0002, 0.0), (-0.0044, 0.0)])
    strip([(-0.0040, -0.0003), (-0.0040, 0.0026)])


def make_mouse():
    """Logitech G Pro X Superlight 2 (White): 125.0 x 63.5 x 40.0 mm.

    High-density superellipse loft of the symmetrical central-arch silhouette,
    clean M1/M2 trigger plate seams staying strictly on the upper shoulder above
    the side buttons, black-rubber/white-core scroll wheel, tactile rounded-pill
    white side buttons on +X only (right side completely smooth), status pinhole,
    and flat pad-printed silver palm G mark.
    Slots: 0 matte white shell/buttons/wheel hub, 1 silver G, 2 dark base/well/seam/tire,
           3 gray accent, 4 subtle seam.
    """
    bm = bmesh.new()
    n = MOUSE_N
    add_disc(bm, (0.0, -0.045, 0.0), 0.022, 0.012, 0.0008, 0, segs=22)
    add_disc(bm, (0.0, 0.046, 0.0), 0.021, 0.011, 0.0008, 0, segs=22)
    add_pillow_prism(bm, (0.0, 0.001, 0.0028), (0.053, 0.116, 0.0042), 0.019, 0.0011, 0.0005, 2, corner=7, steps=3)

    steps = 44
    rings = []
    for y, hw, h in MOUSE_SECTIONS:
        ring = []
        for i in range(steps):
            ang = math.pi * i / (steps - 1)
            c, s = math.cos(ang), math.sin(ang)
            x = math.copysign(abs(c) ** (2 / n), c) * hw
            z = MOUSE_Z0 + (h - MOUSE_Z0) * abs(s) ** (2 / n)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        for i in range(steps - 1):
            f = bm.faces.new((lower[i], lower[i + 1], upper[i + 1], upper[i]))
            f.material_index = 0
    bot_hub = bm.verts.new((0.0, 0.0, MOUSE_Z0))
    for r_idx in range(len(rings) - 1):
        f_l = bm.faces.new((bot_hub, rings[r_idx + 1][0], rings[r_idx][0]))
        f_l.material_index = 2
        f_r = bm.faces.new((bot_hub, rings[r_idx][-1], rings[r_idx + 1][-1]))
        f_r.material_index = 2
    for ring, sign in ((rings[0], -1), (rings[-1], 1)):
        hub_z = MOUSE_Z0 + (ring[steps // 2].co.z - MOUSE_Z0) * 0.45
        hub = bm.verts.new((0.0, ring[0].co.y + sign * 0.0006, hub_z))
        for i in range(steps - 1):
            order = (hub, ring[i], ring[i + 1]) if sign < 0 else (hub, ring[i + 1], ring[i])
            fc = bm.faces.new(order)
            fc.material_index = 0
        fb = bm.faces.new((bot_hub, ring[0], hub) if sign < 0 else (bot_hub, hub, ring[0]))
        fb.material_index = 2
        fb2 = bm.faces.new((bot_hub, hub, ring[-1]) if sign < 0 else (bot_hub, ring[-1], hub))
        fb2.material_index = 2

    def top_seam(pts, half_w=0.00015):
        dense = []
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            seg_n = max(2, int(math.hypot(x1 - x0, y1 - y0) / 0.0014))
            for k in range(seg_n):
                u = k / seg_n
                dense.append((x0 + (x1 - x0) * u, y0 + (y1 - y0) * u))
        dense.append(pts[-1])
        lv, rv = [], []
        for i, (px, py) in enumerate(dense):
            p_prev = dense[max(0, i - 1)]
            p_next = dense[min(len(dense) - 1, i + 1)]
            tx, ty = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
            tl = math.hypot(tx, ty) or 1.0
            nx, ny = -ty / tl * half_w, tx / tl * half_w
            lv.append(bm.verts.new((px + nx, py + ny, mouse_top_z(px + nx, py + ny) + 0.00009)))
            rv.append(bm.verts.new((px - nx, py - ny, mouse_top_z(px - nx, py - ny) + 0.00009)))
        for k in range(len(dense) - 1):
            f = bm.faces.new((rv[k], rv[k + 1], lv[k + 1], lv[k]))
            f.material_index = 4

    # 1. Subtle shadow-gray center split between M1 & M2 triggers.
    top_seam([(0.0, -0.0622), (0.0, -0.0458)])
    top_seam([(0.0, -0.0235), (0.0, -0.0040)])

    # 2. Smoothly sweeping M1/M2 button plate seam in subtle shadow-gray (slot 4) so it reads
    #    as a fine molded panel line rather than a black stripe.
    for sx in (-1, 1):
        top_seam([
            (0.0, -0.0040),
            (sx * 0.0130, -0.0048),
            (sx * 0.0205, -0.0078),
            (sx * 0.0236, -0.0150),
            (sx * 0.0246, -0.0300),
            (sx * 0.0242, -0.0460),
            (sx * 0.0224, -0.0575),
            (sx * 0.0200, -0.0615),
        ])

    # Battery status LED pinhole centered behind the trigger seam.
    add_disc(bm, (0.0, 0.0030, mouse_top_z(0.0, 0.0030) + 0.00005), 0.00050, 0.00050, 0.00020, 4, segs=10)

    # Scroll wheel in a dark recessed well: black rubberized grip ring (slot 2) + white rims (slot 0).
    wy = -0.0348
    wz = mouse_top_z(0.0, wy)
    well = add_rounded_prism(bm, (0.0, wy, wz - 0.0020), (0.0086, 0.0220, 0.0042), 0.0038, 2, corner=5)
    spin_x(well, wy, wz, math.radians(17))
    add_wheel(bm, (0.0, wy, wz - 0.0058), 0.0094, 0.0052, 2, segs=24)
    add_wheel(bm, (0.0, wy, wz - 0.0058), 0.0074, 0.0062, 0, segs=20)

    # Authentic G Pro X Superlight 2 side buttons on +X ONLY (right side -X is completely smooth):
    # Sleek, low-profile matte-white elongated pills flush-integrated with a tight ~0.7 mm split.
    add_superlight_side_button(
        bm, yc=-0.0235, zc=0.0250, length=0.0150,
        h_front=0.0034, h_rear=0.0038, pitch=math.radians(11.0), proud=0.00048,
    )
    add_superlight_side_button(
        bm, yc=-0.0085, zc=0.0277, length=0.0138,
        h_front=0.0038, h_rear=0.0036, pitch=math.radians(7.0), proud=0.00054,
    )

    # Recessed USB-C charging port centered under the front trigger overhang.
    add_face_prism(bm, (0.0, -0.0624, 0.0090), (0.0086, 0.0014, 0.0030), 0.0014, 2, corner=4)

    # Pad-printed flat silver Logitech 'G' ribbon on the rear palm rest.
    _add_surface_ribbon_g(bm, gy=0.0365, half_w=0.00058, slot=1)
    return bm


def _kz_contour(theta):
    """Authentic KZ AS16 PRO pseudo-custom auricle / CIEM shell silhouette (in meters).
    Returns (x, y) around the perimeter (~24.6 mm x 19.2 mm):
      - +X (+12.2 mm): broad rounded upper concha bowl
      - -X (-12.4 mm): tapered rounded anti-tragus lower tip
      - +Y (+9.5 mm): convex helix outer curve
      - -Y (-9.2 mm): ergonomic concave antihelix waist pinch
    """
    c = math.cos(theta)
    s = math.sin(theta)
    x = 0.0121 * c - 0.0011 * math.cos(2.0 * theta) + 0.0004 * math.cos(3.0 * theta)
    taper = 0.84 + 0.21 * c - 0.07 * math.cos(2.0 * theta)
    y = 0.0094 * s * taper
    if s < 0.0:
        waist = math.exp(-((c + 0.08) / 0.46) ** 2) * ((-s) ** 1.6)
        y += 0.0024 * waist
    else:
        y += 0.0008 * math.exp(-((c - 0.35) / 0.55) ** 2) * (s ** 1.3)
    return x, y


def _build_kz_earpiece(bm, pose_mat, is_left=True):
    """Build one complete KZ AS16 PRO earpiece transformed by pose_mat:
      - Transparent deep-cyan ergonomic resin shell (slot 0: kz_resin)
      - Visible internal 8-BA miniature silver & brass armature cans + sound tubes (slots 1, 4)
      - Satin-silver metallic auricle bezel frame (slot 1: aluminum)
      - 3D-faceted cyan-teal diamond/starburst crystal faceplate inlay (slot 2: kz_gem)
      - Angled concha spout + gold brass nozzle + silver mesh filter + translucent smoked silicone tip (slots 4, 1, 3)
      - Protruding recessed 2-pin QDC clear shroud + angled cable boot + memory ear-hook entry (slots 0, 4, 6)
    """
    mir = 1.0 if is_left else -1.0
    local_before = set(bm.verts)

    n_seg = 40
    base_ring_xy = [_kz_contour(k / n_seg * math.tau) for k in range(n_seg)]
    base_ring_xy = [(x, y * mir) for (x, y) in base_ring_xy]
    if not is_left:
        base_ring_xy.reverse()

    # 1. Ergonomic transparent cyan resin body loft (z = 0.0005 .. 0.0108)
    layers = [
        (0.0005, 0.44, 0.0024, 0.0018 * mir),
        (0.0016, 0.72, 0.0016, 0.0012 * mir),
        (0.0036, 0.92, 0.0007, 0.0005 * mir),
        (0.0064, 1.00, 0.0000, 0.0000),
        (0.0090, 0.99, 0.0000, 0.0000),
        (0.0108, 0.95, 0.0000, 0.0000),
    ]
    shell_rings = []
    for zl, sc, sx, sy in layers:
        ring = []
        for bx, by in base_ring_xy:
            belly = 0.0
            if zl < 0.0045:
                belly = -0.0007 * math.exp(-(((bx - 0.0032) / 0.0065) ** 2 + ((by - 0.0020 * mir) / 0.0055) ** 2))
            ring.append(bm.verts.new((bx * sc + sx, by * sc + sy, zl + belly)))
        shell_rings.append(ring)

    v_bot_c = bm.verts.new((0.0026, 0.0018 * mir, 0.0001))
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        f = bm.faces.new((v_bot_c, shell_rings[0][kn], shell_rings[0][k]))
        f.material_index = 0
    for r0, r1 in zip(shell_rings, shell_rings[1:]):
        for k in range(n_seg):
            kn = (k + 1) % n_seg
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 0
    v_top_c = bm.verts.new((0.0, 0.0, 0.0108))
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        f = bm.faces.new((shell_rings[-1][k], shell_rings[-1][kn], v_top_c))
        f.material_index = 0

    # 2. Visible internal 8-BA miniature silver & brass driver array + 3 golden sound tubes!
    ba_units = [
        ((-0.0028, -0.0012 * mir, 0.0062), (0.0062, 0.0044, 0.0030), 14 * mir, 1),
        ((0.0038, -0.0024 * mir, 0.0066), (0.0050, 0.0034, 0.0025), -18 * mir, 1),
        ((0.0042, 0.0022 * mir, 0.0072), (0.0046, 0.0032, 0.0024), 8 * mir, 4),
        ((-0.0068, 0.0014 * mir, 0.0068), (0.0042, 0.0028, 0.0022), 28 * mir, 1),
        ((0.0010, 0.0016 * mir, 0.0040), (0.0040, 0.0026, 0.0020), -6 * mir, 1),
    ]
    for bc, bsz, byaw, bslot in ba_units:
        bv_set = set(bm.verts)
        add_box(bm, (0.0, 0.0, 0.0), bsz, bslot)
        b_new = [v for v in bm.verts if v not in bv_set]
        bmesh.ops.rotate(bm, verts=b_new, cent=(0, 0, 0), matrix=mathutils.Matrix.Rotation(math.radians(byaw), 3, "Z"))
        bmesh.ops.translate(bm, verts=b_new, vec=bc)
    for dy_t, z_t in ((-0.0010, 0.0052), (0.0004, 0.0046), (0.0016, 0.0050)):
        add_rod(bm, (-0.0015, dy_t * mir, z_t), (0.0048, (dy_t + 0.0016) * mir, 0.0008), 0.00042, 4, segs=6)

    # 3. Signature KZ AS16 PRO Satin-Silver Aluminum Perimeter Frame (slot 1: aluminum)
    bezel_out_b = [bm.verts.new((bx * 0.955, by * 0.955, 0.0108)) for bx, by in base_ring_xy]
    bezel_out_t = [bm.verts.new((bx * 0.935, by * 0.935, 0.0126)) for bx, by in base_ring_xy]
    bezel_in_t = []
    bezel_in_b = []
    for k, (bx, by) in enumerate(base_ring_xy):
        ang = k / n_seg * math.tau
        chev = 0.745 - 0.032 * math.cos(6.0 * ang)
        bezel_in_t.append(bm.verts.new((bx * chev, by * chev, 0.0126)))
        bezel_in_b.append(bm.verts.new((bx * (chev - 0.02), by * (chev - 0.02), 0.0113)))

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        for r0, r1 in ((bezel_out_b, bezel_out_t), (bezel_out_t, bezel_in_t), (bezel_in_t, bezel_in_b)):
            f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            f.material_index = 1

    # 4. 3D-Faceted Cyan-Teal Diamond / Starburst Geometric Crystal Lattice Inlay (slot 2: kz_gem)
    spine_pts = [
        (-0.0056, 0.0003 * mir, 0.01295),
        (0.0002, 0.0001 * mir, 0.01325),
        (0.0056, 0.0004 * mir, 0.01295),
    ]
    v_sp = [bm.verts.new(p) for p in spine_pts]

    n_mid = 10
    v_mid = []
    for m in range(n_mid):
        idx = int(round(m * n_seg / n_mid)) % n_seg
        bx, by = base_ring_xy[idx]
        zm = 0.01145 if (m % 2 == 0) else 0.01265
        v_mid.append(bm.verts.new((bx * 0.44, by * 0.44, zm)))

    step_m = n_seg // n_mid
    for m in range(n_mid):
        mn = (m + 1) % n_mid
        k0 = m * step_m
        k_mid = (k0 + step_m // 2) % n_seg
        for sub in range(step_m):
            ka = (k0 + sub) % n_seg
            kb = (ka + 1) % n_seg
            target_v = v_mid[m] if sub < (step_m // 2) else v_mid[mn]
            f = bm.faces.new((bezel_in_b[ka], bezel_in_b[kb], target_v))
            f.material_index = 2
        f_bridge = bm.faces.new((bezel_in_b[k_mid], v_mid[mn], v_mid[m]))
        f_bridge.material_index = 2

    def nearest_sp(v_co):
        if v_co.x < -0.0024:
            return 0
        elif v_co.x > 0.0026:
            return 2
        return 1

    for m in range(n_mid):
        mn = (m + 1) % n_mid
        s0 = nearest_sp(v_mid[m].co)
        s1 = nearest_sp(v_mid[mn].co)
        if s0 == s1:
            f = bm.faces.new((v_mid[m], v_mid[mn], v_sp[s0]))
            f.material_index = 2
        else:
            if s0 < s1:
                f1 = bm.faces.new((v_mid[m], v_mid[mn], v_sp[s1]))
                f2 = bm.faces.new((v_mid[m], v_sp[s1], v_sp[s0]))
            else:
                f1 = bm.faces.new((v_mid[m], v_mid[mn], v_sp[s0]))
                f2 = bm.faces.new((v_mid[mn], v_sp[s1], v_sp[s0]))
            f1.material_index = 2
            f2.material_index = 2

    # 5. Angled Concha Spout + Polished Gold Brass Nozzle + Silver Mesh Grille + Smoked Silicone Ear Tip!
    spout_base = mathutils.Vector((0.0046, 0.0024 * mir, 0.0016))
    spout_dir = mathutils.Vector((0.36, 0.44 * mir, -0.82)).normalized()
    add_rod(bm, tuple(spout_base - spout_dir * 0.0012), tuple(spout_base + spout_dir * 0.0022), 0.0033, 0, segs=16)
    noz_a = spout_base + spout_dir * 0.0020
    noz_b = spout_base + spout_dir * 0.0064
    add_rod(bm, tuple(noz_a), tuple(noz_b), 0.00265, 4, segs=18)
    add_rod(bm, tuple(spout_base + spout_dir * 0.0052), tuple(spout_base + spout_dir * 0.0061), 0.00295, 4, segs=18)
    add_rod(bm, tuple(noz_b), tuple(noz_b + spout_dir * 0.00045), 0.00245, 1, segs=16)

    tip_up = mathutils.Vector((0.0, 0.0, 1.0))
    tip_u = spout_dir.cross(tip_up).normalized()
    tip_v = spout_dir.cross(tip_u).normalized()
    tip_prof = [
        (-0.0042, 0.0055),
        (-0.0032, 0.0061),
        (-0.0014, 0.0059),
        (0.0005, 0.0050),
        (0.0020, 0.0035),
        (0.0024, 0.0022),
        (0.0008, 0.0021),
    ]
    tip_segs = 22
    tip_rings = []
    for ax, rad in tip_prof:
        c_pt = noz_b + spout_dir * ax
        ring = []
        for s in range(tip_segs):
            ang = s / tip_segs * math.tau
            off = (tip_u * math.cos(ang) + tip_v * math.sin(ang)) * rad
            ring.append(bm.verts.new(c_pt + off))
        tip_rings.append(ring)
    for r0, r1 in zip(tip_rings, tip_rings[1:]):
        for s in range(tip_segs):
            sn = (s + 1) % tip_segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = 3
    v_bore_c = bm.verts.new(noz_b + spout_dir * 0.0007)
    for s in range(tip_segs):
        sn = (s + 1) % tip_segs
        f = bm.faces.new((tip_rings[-1][s], tip_rings[-1][sn], v_bore_c))
        f.material_index = 1

    # 6. Recessed 2-Pin / QDC Protruding Clear Connector Post + Angled Cable Shroud + Ear-Hook!
    qdc_pos = mathutils.Vector((0.0094, -0.0058 * mir, 0.0074))
    qdc_dir = mathutils.Vector((0.68, -0.70 * mir, 0.18)).normalized()
    qdc_vset = set(bm.verts)
    add_rounded_prism(bm, (0.0, 0.0, 0.0018), (0.0038, 0.0062, 0.0038), 0.0010, 0, corner=3)
    for py in (-0.0013, 0.0013):
        add_rod(bm, (0.0, py, 0.0010), (0.0, py, 0.0048), 0.00042, 4, segs=8)
    add_rounded_prism(bm, (0.0, 0.0, 0.0055), (0.0045, 0.0070, 0.0052), 0.0013, 6, corner=3)
    qdc_rot = mathutils.Vector((0.0, 0.0, 1.0)).rotation_difference(qdc_dir).to_matrix().to_3x3()
    rim_yaw = mathutils.Matrix.Rotation(math.radians(38 * mir), 3, "Z")
    qdc_new = [v for v in bm.verts if v not in qdc_vset]
    bmesh.ops.rotate(bm, verts=qdc_new, cent=(0, 0, 0), matrix=qdc_rot @ rim_yaw)
    bmesh.ops.translate(bm, verts=qdc_new, vec=qdc_pos)

    hook_local = _spline3([
        tuple(qdc_pos + qdc_dir * 0.0076),
        (0.0155, -0.0125 * mir, 0.0085),
        (0.0195, -0.0185 * mir, 0.0072),
        (0.0175, -0.0255 * mir, 0.0052),
        (0.0105, -0.0295 * mir, 0.0036),
    ], subdiv=5)
    add_swept_tube(bm, hook_local, 0.00135, 6, segs=10)
    add_swept_tube(bm, hook_local, 0.00080, 5, segs=8)

    ep_verts = [v for v in bm.verts if v not in local_before]
    bmesh.ops.transform(bm, matrix=pose_mat, verts=ep_verts)

    p_end = pose_mat @ mathutils.Vector(hook_local[-1])
    p_prev = pose_mat @ mathutils.Vector(hook_local[-2])
    return p_end, (p_end - p_prev).normalized()


def make_iem():
    """KZ AS16 PRO 16-BA In-Ear Monitors + braided silver-plated OFC balanced cable,
    plugged into the AudioDac's front 4.4 mm jack and casually set down on the right
    side of the desk mat in a relaxed, human, asymmetric pose (zero rigid spirals!).

    Slots:
      0 kz_resin      (transparent deep-cyan ergonomic resin shell)
      1 aluminum      (satin-silver faceplate frame, BA cans, nozzle mesh)
      2 kz_gem        (3D-faceted cyan-teal diamond crystal faceplate inlay)
      3 kz_tip        (translucent dark-smoked silicone umbrella ear tip)
      4 brass         (gold-plated nozzle, 2-pin contacts, 4.4 mm Pentaconn plug)
      5 iem_silver    (silver-plated braided OFC audiophile cable)
      6 kz_hook       (translucent ear-hook sleeve & QDC connector boot / chin slider)
      7 stand_metal   (anodized gunmetal 4.4 mm plug barrel & Y-splitter hardware)
    """
    bm = bmesh.new()
    mat_z = 0.0035

    dac_ang = math.radians(-4.0)
    j_dir = mathutils.Vector((math.sin(dac_ang), math.cos(dac_ang), 0.0))
    j_pos = mathutils.Vector((0.3335, -0.6860, 0.0950))
    add_rod(bm, tuple(j_pos - j_dir * 0.0045), tuple(j_pos + j_dir * 0.0022), 0.0022, 4, segs=14)
    add_rod(bm, tuple(j_pos + j_dir * 0.0022), tuple(j_pos + j_dir * 0.0205), 0.0044, 7, segs=18)
    add_rod(bm, tuple(j_pos + j_dir * 0.0055), tuple(j_pos + j_dir * 0.0072), 0.0046, 4, segs=18)
    add_swept_tube(
        bm,
        [tuple(j_pos + j_dir * 0.0205), tuple(j_pos + j_dir * 0.0275)],
        lambda u: 0.0028 - 0.0010 * u,
        7,
        segs=12,
    )
    plug_exit = j_pos + j_dir * 0.0275

    # Left earpiece: resting FACEPLATE-UP near the front-right of DeskMat (yawed -32°).
    pose_L = (
        mathutils.Matrix.Translation((0.158, -0.264, mat_z + 0.0042))
        @ mathutils.Matrix.Rotation(math.radians(-32.0), 4, "Z")
        @ mathutils.Matrix.Rotation(math.radians(9.0), 4, "X")
        @ mathutils.Matrix.Rotation(math.radians(-7.0), 4, "Y")
    )
    hook_L_end, hook_L_tan = _build_kz_earpiece(bm, pose_L, is_left=True)

    # Right earpiece: resting ~6.8 cm away & rolled 56° onto its antihelix side (yawed +126°),
    # showing off the transparent cyan shell, internal 8-BA cans, gold nozzle, and smoked ear tip!
    pose_R = (
        mathutils.Matrix.Translation((0.098, -0.302, mat_z + 0.0086))
        @ mathutils.Matrix.Rotation(math.radians(126.0), 4, "Z")
        @ mathutils.Matrix.Rotation(math.radians(-56.0), 4, "X")
        @ mathutils.Matrix.Rotation(math.radians(11.0), 4, "Y")
    )
    hook_R_end, hook_R_tan = _build_kz_earpiece(bm, pose_R, is_left=False)

    # Place Y-splitter far back near the rear-right of DeskMat so the two parted earpiece leads
    # have realistic ~34-38 cm lengths looping casually across the desk mat & oak desktop!
    split_pos = mathutils.Vector((0.146, -0.506, mat_z + 0.0026))
    split_dir = mathutils.Vector((-0.22, 0.975, 0.0)).normalized()

    main_cable_ctrl = [
        tuple(plug_exit),
        (0.330, -0.642, 0.0880),
        (0.314, -0.612, 0.0420),
        (0.292, -0.585, 0.0055),
        (0.252, -0.566, 0.0015),
        (0.200, -0.556, 0.0024),
        (0.168, -0.534, mat_z + 0.0014),
        tuple(split_pos - split_dir * 0.0085),
    ]
    main_pts = _spline3(main_cable_ctrl, subdiv=7)
    add_swept_braid(bm, main_pts, strand_r=0.00062, twist_r=0.00062, pitch=0.011, slot=5, strands=4, segs=6, step=0.0025)

    add_rod(bm, tuple(split_pos - split_dir * 0.0085), tuple(split_pos + split_dir * 0.0075), 0.0027, 7, segs=16)
    add_rod(bm, tuple(split_pos - split_dir * 0.0010), tuple(split_pos + split_dir * 0.0012), 0.0029, 4, segs=16)

    slider_pos = split_pos + split_dir * 0.019
    add_rod(bm, tuple(slider_pos - split_dir * 0.0030), tuple(slider_pos + split_dir * 0.0030), 0.0021, 6, segs=14)

    # Long, relaxed ~35 cm parted left & right leads sweeping in natural asymmetric S-loops after the Y-split.
    lead_L_ctrl = [
        tuple(split_pos + split_dir * 0.0075),
        tuple(slider_pos + mathutils.Vector((0.0008, 0.0, 0.0))),
        (0.162, -0.456, mat_z + 0.0014),
        (0.186, -0.412, mat_z + 0.0014),
        (0.182, -0.354, mat_z + 0.0014),
        (0.146, -0.320, mat_z + 0.0034),
        (0.142, -0.268, mat_z + 0.0015),
        (0.174, -0.224, mat_z + 0.0016),
        (0.188, -0.252, mat_z + 0.0024),
        tuple(hook_L_end + hook_L_tan * 0.012),
        tuple(hook_L_end),
    ]
    lead_R_ctrl = [
        tuple(split_pos + split_dir * 0.0075),
        tuple(slider_pos - mathutils.Vector((0.0008, 0.0, 0.0))),
        (0.118, -0.468, mat_z + 0.0014),
        (0.082, -0.440, mat_z + 0.0014),
        (0.076, -0.382, mat_z + 0.0014),
        (0.112, -0.350, mat_z + 0.0014),
        (0.104, -0.246, mat_z + 0.0015),
        (0.074, -0.264, mat_z + 0.0020),
        (0.074, -0.318, mat_z + 0.0024),
        tuple(hook_R_end + hook_R_tan * 0.012),
        tuple(hook_R_end),
    ]
    add_swept_braid(bm, _spline3(lead_L_ctrl, subdiv=7), strand_r=0.00052, twist_r=0.00048, pitch=0.009, slot=5, strands=2, segs=6, step=0.0022)
    add_swept_braid(bm, _spline3(lead_R_ctrl, subdiv=7), strand_r=0.00052, twist_r=0.00048, pitch=0.009, slot=5, strands=2, segs=6, step=0.0022)
    return bm


def make_desk_wiring():
    """Discreet matte-black braided peripheral cables connecting Stream Deck MK.2, SoloCast USB mic,
    portable NVMe SSD, Thunderbolt 4 Dock, and Audio DAC cleanly with zero floating dead-ends!
    Placed at (0, 0, top). Slots: 0 dark braided sleeve (cable_sleeve), 1 anodized plug (aluminum).
    """
    bm = bmesh.new()
    mat_z = 0.0035

    # 1. Stream Deck MK.2 rear USB-C cable -> curves off left-rear of DeskMat -> behind Mic -> TbDock rear!
    sd_pts = _spline3([
        (0.733, -0.342, mat_z + 0.0110),
        (0.726, -0.376, mat_z + 0.0040),
        (0.742, -0.440, mat_z + 0.0018),
        (0.764, -0.518, mat_z + 0.0018),
        (0.778, -0.565, 0.0018),
        (0.790, -0.635, 0.0018),
        (0.796, -0.745, 0.0018),
        (0.792, -0.836, 0.0022),
        (0.720, -0.850, 0.0040),
        (0.535, -0.842, 0.0240),
        (0.462, -0.826, 0.0438),
        (0.456, -0.795, 0.0442),
        (0.456, -0.771, 0.0442),
    ], subdiv=6)
    add_swept_tube(bm, sd_pts, 0.00165, 0, segs=8)
    add_rounded_prism(bm, (0.456, -0.770, 0.0442), (0.0082, 0.0075, 0.0044), 0.0012, 1, corner=3)

    # 2. Centered HyperX SoloCast Mic rear USB-C cable -> drops behind stand -> tucks under riser into TbDock rear!
    mic_pts = _spline3([
        (0.505, -0.614, 0.0720),
        (0.505, -0.634, 0.0440),
        (0.505, -0.640, 0.0080),
        (0.505, -0.685, 0.0020),
        (0.500, -0.760, 0.0018),
        (0.478, -0.828, 0.0060),
        (0.446, -0.826, 0.0360),
        (0.436, -0.796, 0.0442),
        (0.436, -0.771, 0.0442),
    ], subdiv=6)
    add_swept_tube(bm, mic_pts, 0.00160, 0, segs=8)
    add_rounded_prism(bm, (0.436, -0.770, 0.0442), (0.0082, 0.0075, 0.0044), 0.0012, 1, corner=3)

    # 3. Short USB4 jumper inside the riser cubby connecting NvmeDrive rear to TbDock rear!
    nvme_pts = _spline3([
        (0.583, -0.778, 0.0405),
        (0.576, -0.800, 0.0395),
        (0.515, -0.804, 0.0410),
        (0.474, -0.785, 0.0440),
        (0.474, -0.771, 0.0442),
    ], subdiv=5)
    add_swept_tube(bm, nvme_pts, 0.00155, 0, segs=8)

    # 4. AudioDac rear USB/power leads + TbDock Thunderbolt uplink dropping cleanly off the rear desk edge!
    dac_rear = _spline3([
        (0.306, -0.786, 0.0910),
        (0.306, -0.836, 0.0845),
        (0.314, -0.862, 0.0520),
        (0.345, -0.915, 0.0030),
        (0.352, -0.946, -0.0180),
    ], subdiv=5)
    dock_rear = _spline3([
        (0.398, -0.771, 0.0442),
        (0.396, -0.826, 0.0432),
        (0.386, -0.865, 0.0180),
        (0.380, -0.912, 0.0035),
        (0.376, -0.946, -0.0180),
    ], subdiv=5)
    add_swept_tube(bm, dac_rear, 0.00165, 0, segs=8)
    add_swept_tube(bm, dock_rear, 0.00205, 0, segs=8)
    return bm


def make_mug():
    """Ember Mug 2 (10 oz matte obsidian smart mug: 82 mm wide, 96 mm tall) with LED bar & hot coffee.

    Slots: 0 matte charcoal ceramic, 1 dark roast coffee, 2 glowing status LED bar.
    """
    bm = bmesh.new()
    segs = 36
    profile = (
        (0.0375, 0.000),
        (0.0405, 0.005),
        (0.0412, 0.048),
        (0.0410, 0.092),
        (0.0396, 0.096),
        (0.0374, 0.096),
        (0.0365, 0.092),
        (0.0360, 0.078),
    )
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((math.cos(i / segs * math.tau) * r, math.sin(i / segs * math.tau) * r, z)) for i in range(segs)])
    for a_r, b_r in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((a_r[i], a_r[j], b_r[j], b_r[i]))
            f.material_index = 0
    bot_hub = bm.verts.new((0.0, 0.0, 0.0))
    coffee_hub = bm.verts.new((0.0, 0.0, 0.078))
    for i in range(segs):
        j = (i + 1) % segs
        fb = bm.faces.new((bot_hub, rings[0][j], rings[0][i]))
        fb.material_index = 0
        fc = bm.faces.new((coffee_hub, rings[-1][i], rings[-1][j]))
        fc.material_index = 1
    # Architectural squared-curve Ember handle on +X + glowing temperature LED pill near base (+Y).
    h_rings = []
    h_steps = 18
    for s in range(h_steps):
        t = s / (h_steps - 1)
        ang = math.radians(-78) + t * math.radians(156)
        cx = 0.039 + (abs(math.cos(ang)) ** 0.68) * 0.025
        cz = 0.050 + math.copysign(abs(math.sin(ang)) ** 0.80, math.sin(ang)) * 0.029
        ring = []
        for i in range(12):
            a = i / 12 * math.tau
            ring.append(bm.verts.new((cx + math.cos(a) * 0.0040, math.sin(a) * 0.0058, cz)))
        h_rings.append(ring)
    for lower, upper in zip(h_rings, h_rings[1:]):
        for i in range(12):
            j = (i + 1) % 12
            fh = bm.faces.new((lower[i], lower[j], upper[j], upper[i]))
            fh.material_index = 0
    add_face_prism(bm, (0.0, 0.0410, 0.015), (0.010, 0.0014, 0.0026), 0.0010, 2, corner=2)
    return bm


def make_riser_top(wide=0.68, deep=0.185, thick=0.015):
    """Balolo / Grovemade solid walnut cockpit shelf top with 45° beveled underside edge."""
    bm = bmesh.new()
    r_top, r_bot = 0.012, 0.010
    inset = 0.009
    hx_t, hy_t = wide * 0.5 - r_top, deep * 0.5 - r_top
    hx_b, hy_b = (wide - inset * 2) * 0.5 - r_bot, (deep - inset * 2) * 0.5 - r_bot
    ring_b, ring_m, ring_t = [], [], []
    corner = 5
    for q, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for s in range(corner):
            a = q * math.pi * 0.5 + s / corner * math.pi * 0.5
            ca, sa = math.cos(a), math.sin(a)
            ring_b.append(bm.verts.new((sx * hx_b + ca * r_bot, sy * hy_b + sa * r_bot, 0.0)))
            ring_m.append(bm.verts.new((sx * hx_t + ca * r_top, sy * hy_t + sa * r_top, thick * 0.58)))
            ring_t.append(bm.verts.new((sx * hx_t + ca * r_top, sy * hy_t + sa * r_top, thick)))
    n = len(ring_t)
    for a_r, b_r in ((ring_b, ring_m), (ring_m, ring_t)):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((a_r[i], a_r[j], b_r[j], b_r[i]))
            f.material_index = 0
    cb = bm.faces.new(list(reversed(ring_b)))
    cb.material_index = 0
    ct = bm.faces.new(ring_t)
    ct.material_index = 0
    return bm


def make_riser_base(wide=0.68, deep=0.185, height=0.063):
    """Recessed angled matte-black sled legs + suspended tech cubby tray under the walnut riser."""
    bm = bmesh.new()
    leg_x = wide * 0.5 - 0.080
    for s in (-1, 1):
        x = s * leg_x
        add_rounded_prism(bm, (x, 0.0, 0.0025), (0.022, deep - 0.026, 0.005), 0.004, 0, corner=3)
        for y in (-deep * 0.5 + 0.028, deep * 0.5 - 0.028):
            add_link(bm, (x, y, 0.004), (x - s * 0.010, y, height), 0.010, 0.022, 0, corner=3)
        add_rounded_prism(bm, (x - s * 0.010, 0.0, height - 0.002), (0.026, deep - 0.030, 0.004), 0.004, 0, corner=2)
    add_rounded_prism(bm, (0.0, 0.0, 0.033), (leg_x * 2 - 0.012, deep - 0.028, 0.0035), 0.005, 0, corner=3)
    return bm


def make_tb_dock():
    """CalDigit TS4 / Element Thunderbolt 4 Dock (132 x 76 x 19 mm) in the riser cubby.

    Ribbed anodized space-gray aluminum housing, dark front I/O panel, USB-C + SD slots,
    and crisp cyan Thunderbolt link LED.
    Slots: 0 anodized space-gray aluminum, 1 dark I/O face, 2 silver port collars, 3 cyan LED.
    """
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.0, 0.0095), (0.132, 0.076, 0.0185), 0.006, 0.002, 0.002, 0, corner=5, steps=3)
    # Signature CalDigit top cooling ribs.
    for i in range(9):
        rx = -0.052 + i * 0.013
        add_box(bm, (rx, 0.0, 0.0190), (0.0045, 0.068, 0.0012), 0)
    add_face_prism(bm, (0.0, 0.0382, 0.0095), (0.122, 0.0016, 0.0135), 0.0035, 1, corner=3)
    # Front SD/microSD slots, audio jack, twin USB-C 10Gbps ports, and cyan status LED.
    add_box(bm, (0.042, 0.0390, 0.0105), (0.022, 0.0012, 0.0022), 2)
    for px in (0.012, -0.004, -0.022):
        add_face_prism(bm, (px, 0.0390, 0.0095), (0.0085, 0.0014, 0.0036), 0.0014, 2, corner=2)
    add_face_disc(bm, (-0.038, 0.0390, 0.0095), 0.0026, 0.0026, 0.0012, 2, segs=12)
    add_sphere(bm, (-0.051, 0.0392, 0.0095), 0.0013, 3, segs=8, rings=4)
    return bm


def make_nvme_drive():
    """Samsung T7 Shield / Extreme Portable NVMe SSD (88 x 58 x 11 mm) in the riser cubby.

    Slots: 0 matte dark armor body, 1 brushed aluminum USB-C end cap, 2 cyan status tick.
    """
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.0, 0.0055), (0.088, 0.058, 0.0108), 0.008, 0.0025, 0.0025, 0, corner=5, steps=3)
    for ry in (-0.016, -0.005, 0.006, 0.017):
        add_rounded_prism(bm, (0.0, ry, 0.0110), (0.074, 0.0035, 0.0010), 0.0012, 0, corner=2)
    add_face_prism(bm, (0.0, 0.0290, 0.0055), (0.046, 0.0020, 0.0072), 0.003, 1, corner=3)
    add_face_prism(bm, (0.0, 0.0300, 0.0055), (0.0085, 0.0012, 0.0030), 0.0012, 0, corner=2)
    add_face_prism(bm, (0.015, 0.0300, 0.0055), (0.0045, 0.0012, 0.0016), 0.0006, 2, corner=2)
    return bm


def make_audio_dac():
    """Topping DX3 Pro+ / FiiO K7 Desktop Hi-Fi DAC & Headphone Amp (112 x 98 x 30 mm).

    Anodized black chassis, mini OLED sample-rate display, machined silver knurled
    volume wheel with warm halo ring, and 6.35mm + 4.4mm balanced headphone jacks.
    Slots: 0 anodized dark chassis, 1 machined silver knob/jacks, 2 dark glass face, 3 warm OLED/halo.
    """
    bm = bmesh.new()
    for fx in (-0.044, 0.044):
        for fy in (-0.036, 0.036):
            add_disc(bm, (fx, fy, 0.0), 0.006, 0.006, 0.002, 2, segs=12)
    add_pillow_prism(bm, (0.0, 0.0, 0.017), (0.112, 0.098, 0.030), 0.008, 0.003, 0.003, 0, corner=5, steps=3)
    add_face_prism(bm, (0.0, 0.0495, 0.017), (0.104, 0.002, 0.024), 0.005, 2, corner=4)
    # Mini OLED status readout bars on the center-left.
    add_face_prism(bm, (0.004, 0.0508, 0.0185), (0.022, 0.0008, 0.0055), 0.0012, 3, corner=2)
    add_face_prism(bm, (0.008, 0.0508, 0.0130), (0.014, 0.0008, 0.0022), 0.0008, 3, corner=2)
    # Knurled silver volume wheel with warm backlit ring on -X, balanced jacks on +X.
    add_face_disc(bm, (-0.030, 0.0502, 0.017), 0.0116, 0.0116, 0.0012, 3, segs=26)
    add_face_disc(bm, (-0.030, 0.0512, 0.017), 0.0102, 0.0102, 0.0105, 1, segs=30)
    add_face_disc(bm, (0.034, 0.0505, 0.017), 0.0048, 0.0048, 0.0025, 1, segs=16)
    add_face_disc(bm, (0.034, 0.0520, 0.017), 0.0028, 0.0028, 0.0015, 2, segs=14)
    add_face_disc(bm, (0.020, 0.0505, 0.017), 0.0038, 0.0038, 0.0022, 1, segs=16)
    return bm


def make_stream_deck():
    """Elgato Stream Deck MK.2 (118 x 84 x 56 mm) with zero-overlap CAD faceplate topology
    and crisp edge-split optical normals:
      - Sculpted 45° MK.2 desktop stand
      - Single manifold non-overlapping 12 x 8 faceplate grid (zero coplanar Z-fighting, zero shading streaks!)
      - 15 recessed dark key sockets + UV-mapped high-DPI OLED displays (slot 2: stream_deck_lcd)
      - 15 thick 3D beveled clear polycarbonate LCD keycaps (slot 3: deck_key_lens) with flat optical
        front windows and crisp 45° specular chamfer facets!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")

    # 1. Weighted Elgato MK.2 fixed-angle cradle stand sitting cleanly on z = 0.
    add_disc(bm, (0.0, 0.0, 0.0), 0.052, 0.034, 0.0009, 1, segs=24)
    add_pillow_prism(bm, (0.0, 0.0, 0.0038), (0.116, 0.082, 0.0064), 0.0085, 0.0010, 0.0022, 0, corner=6, steps=3)
    add_tapered_deck(bm, (0.0, -0.004), (0.115, 0.072), 0.0082, 0.0068, 0.0510, 0, corner=6, z_bot=0.0048)

    # 2. Removable MK.2 controller module tilted 43° backward toward the sitter & camera.
    lean = math.radians(43.0)
    piv_y, piv_z = 0.0345, 0.0102
    head_before = set(bm.verts)

    # Smooth rounded outer MK.2 chassis housing ending cleanly BEHIND the faceplate plane (y <= piv_y + 0.0088)
    add_pillow_prism(bm, (0.0, piv_y + 0.0025, piv_z + 0.0380), (0.118, 0.0124, 0.0775), 0.0082, 0.0018, 0.0018, 0, corner=8, steps=3)

    # Non-overlapping exact 2D faceplate grid at y_fp = piv_y + 0.0094 with 15 recessed key sockets (y_well = piv_y + 0.0072)!
    y_fp = piv_y + 0.0094
    y_well = piv_y + 0.0072
    pitch = 0.0190
    kh = 0.0072  # 14.4 x 14.4 mm socket opening per key
    grid_cz = piv_z + 0.0352

    # X stations from left (+X = +0.0545) to right (-X = -0.0545)
    xs = [0.0545]
    for c in range(5):
        kx = (2 - c) * pitch
        xs.extend([kx + kh, kx - kh])
    xs.append(-0.0545)

    # Z stations from bottom (piv_z + 0.0035) to top (piv_z + 0.0725)
    zs = [piv_z + 0.0035]
    for r in (2, 1, 0):
        kz = grid_cz + (1 - r) * pitch
        zs.extend([kz - kh, kz + kh])
    zs.append(piv_z + 0.0725)

    fp_verts = [[bm.verts.new((xv, y_fp, zv)) for xv in xs] for zv in zs]

    # Connect outer border of the faceplate cleanly back to y = piv_y + 0.0082 into the rounded housing
    n_x, n_z = len(xs), len(zs)
    perim_indices = (
        [(0, ix) for ix in range(n_x - 1)]
        + [(iz, n_x - 1) for iz in range(n_z - 1)]
        + [(n_z - 1, ix) for ix in range(n_x - 1, 0, -1)]
        + [(iz, 0) for iz in range(n_z - 1, 0, -1)]
    )
    perim_back = [bm.verts.new((xs[ix] * 1.018, piv_y + 0.0080, zs[iz])) for (iz, ix) in perim_indices]
    for p_i in range(len(perim_indices)):
        p_n = (p_i + 1) % len(perim_indices)
        iz0, ix0 = perim_indices[p_i]
        iz1, ix1 = perim_indices[p_n]
        f_rim = bm.faces.new((fp_verts[iz0][ix0], fp_verts[iz1][ix1], perim_back[p_n], perim_back[p_i]))
        f_rim.material_index = 0

    # Fill every non-hole cell of the faceplate as a single flat manifold surface; extrude the 15 holes inward!
    for iz in range(n_z - 1):
        for ix in range(n_x - 1):
            is_hole = (ix % 2 == 1) and (iz % 2 == 1)
            # Note: xs decreases with ix (+X -> -X), zs increases with iz (-Z -> +Z).
            # Viewed from +Y (+X left, +Z up): v00=(+X,-Z)=BL, v10=(-X,-Z)=BR, v11=(-X,+Z)=TR, v01=(+X,+Z)=TL.
            # Outward (+Y) winding is (TL, BL, BR, TR) = (v01, v00, v10, v11)!
            v_bl = fp_verts[iz][ix]
            v_br = fp_verts[iz][ix + 1]
            v_tr = fp_verts[iz + 1][ix + 1]
            v_tl = fp_verts[iz + 1][ix]
            if not is_hole:
                f_fp = bm.faces.new((v_tl, v_bl, v_br, v_tr))
                f_fp.material_index = 0
            else:
                # Extrude crisp dark recessed key-well walls down to y_well
                w_tl = bm.verts.new((v_tl.co.x - 0.0003, y_well, v_tl.co.z - 0.0003))
                w_bl = bm.verts.new((v_bl.co.x - 0.0003, y_well, v_bl.co.z + 0.0003))
                w_br = bm.verts.new((v_br.co.x + 0.0003, y_well, v_br.co.z + 0.0003))
                w_tr = bm.verts.new((v_tr.co.x + 0.0003, y_well, v_tr.co.z - 0.0003))
                for a0, a1, b1, b0 in (
                    (v_tl, v_bl, w_bl, w_tl),
                    (v_bl, v_br, w_br, w_bl),
                    (v_br, v_tr, w_tr, w_br),
                    (v_tr, v_tl, w_tl, w_tr),
                ):
                    fw = bm.faces.new((a0, b0, b1, a1))
                    fw.material_index = 1
                f_floor = bm.faces.new((w_tl, w_bl, w_br, w_tr))
                f_floor.material_index = 1

    # 3. 15 Recessed high-contrast OLED screens (slot 2) + crisp 3D beveled clear polycarbonate keycaps (slot 3)!
    for r in range(3):
        kz = grid_cz + (1 - r) * pitch
        for c in range(5):
            kx = (2 - c) * pitch

            # Sleek inner black switch housing skirt inside the well
            add_face_prism(bm, (kx, y_well + 0.0008, kz), (0.0132, 0.0016, 0.0132), 0.0022, 1, corner=5)

            # Flat backlit OLED display (12.2 x 12.2 mm) seated cleanly inside the keycap base!
            hw_q, hz_q = 0.0061, 0.0061
            yq = y_fp + 0.00025
            v_tl = bm.verts.new((kx + hw_q, yq, kz + hz_q))
            v_bl = bm.verts.new((kx + hw_q, yq, kz - hz_q))
            v_br = bm.verts.new((kx - hw_q, yq, kz - hz_q))
            v_tr = bm.verts.new((kx - hw_q, yq, kz + hz_q))
            f_lcd = bm.faces.new((v_tl, v_bl, v_br, v_tr))
            f_lcd.material_index = 2

            u0 = (c + 0.03) / 5.0
            u1 = (c + 0.97) / 5.0
            v_top = 1.0 - (r + 0.03) / 3.0
            v_bot = 1.0 - (r + 0.97) / 3.0
            uvs = ((u0, v_top), (u0, v_bot), (u1, v_bot), (u1, v_top))
            for loop, uv in zip(f_lcd.loops, uvs):
                loop[uv_layer].uv = uv

            # Crisp 3D clear optical polycarbonate keycap (2.8 mm proud above faceplate: vertical clear skirt
            # + 45° polished optical chamfer + dead-flat clear optical top window!)
            n_crn = 6
            y_l0 = y_fp + 0.00032
            y_l1 = y_fp + 0.00195
            y_l2 = y_fp + 0.00285

            def rounded_loop(half_s, rad, y_val):
                pts_2d = []
                inner = half_s - rad
                corners = ((inner, inner, 0.0), (-inner, inner, math.pi * 0.5), (-inner, -inner, math.pi), (inner, -inner, math.pi * 1.5))
                for cx_c, cz_c, a0 in corners:
                    for k in range(n_crn):
                        ang = a0 + (k / (n_crn - 1)) * (math.pi * 0.5)
                        pts_2d.append(bm.verts.new((kx + cx_c + math.cos(ang) * rad, y_val, kz + cz_c + math.sin(ang) * rad)))
                return pts_2d

            r_0 = rounded_loop(0.0066, 0.0020, y_l0)
            r_1 = rounded_loop(0.0065, 0.0019, y_l1)
            r_2 = rounded_loop(0.0056, 0.0016, y_l2)
            n_lv = len(r_0)
            for ra, rb in ((r_0, r_1), (r_1, r_2)):
                for i_l in range(n_lv):
                    j_l = (i_l + 1) % n_lv
                    f_s = bm.faces.new((ra[j_l], ra[i_l], rb[i_l], rb[j_l]))
                    f_s.material_index = 3
            f_cap = bm.faces.new(list(reversed(r_2)))
            f_cap.material_index = 3

    head_verts = [v for v in bm.verts if v not in head_before]
    spin_x(head_verts, piv_y, piv_z, lean)
    return bm


def make_mic():
    """HyperX SoloCast USB Condenser Microphone (158 mm tall on compact swivel stand).

    Weighted 76 mm round base, U-yoke tilt mount, pill-shaped condenser capsule
    tilted 14° toward the chair, woven acoustic grille, top tap-to-mute sensor,
    and glowing red/coral status LED pill on the front.
    Slots: 0 matte black body/stand, 1 dark charcoal mesh grille, 2 gunmetal trim, 3 red LED.
    """
    bm = bmesh.new()
    # Weighted matte-black circular desk base + swivel ball pedestal.
    add_pillow_prism(bm, (0.0, 0.0, 0.0045), (0.076, 0.076, 0.009), 0.037, 0.001, 0.004, 0, corner=8, steps=4)
    add_disc(bm, (0.0, -0.006, 0.009), 0.013, 0.013, 0.006, 2, segs=20)
    add_rod(bm, (0.0, -0.006, 0.014), (0.0, -0.010, 0.050), 0.0065, 0, segs=14)
    add_sphere(bm, (0.0, -0.010, 0.052), 0.0085, 2, segs=14, rings=7)

    # U-shaped swivel cradle gripping the capsule at z = 0.078.
    add_rounded_prism(bm, (0.0, -0.006, 0.057), (0.058, 0.012, 0.006), 0.004, 0, corner=3)
    for sx in (-1, 1):
        add_link(bm, (sx * 0.027, -0.006, 0.058), (sx * 0.028, 0.0, 0.082), 0.005, 0.011, 0, corner=3)
        add_face_disc(bm, (sx * 0.029, -0.005, 0.080), 0.0065, 0.0065, 0.010, 2, segs=16)
    # Rear USB-C port collar on the back of the capsule.

    # Condenser pill capsule (Ø 49 mm x 108 mm) pivoted 14° backward toward the sitter.
    cap_verts = []
    before = set(bm.verts)
    # Lower solid anodized body (z = 0.042..0.092) + equatorial trim ring + upper mesh grille (z = 0.094..0.148).
    add_pillow_prism(bm, (0.0, 0.0, 0.067), (0.049, 0.049, 0.050), 0.0238, 0.012, 0.001, 0, corner=8, steps=5)
    add_disc(bm, (0.0, 0.0, 0.0915), 0.0248, 0.0248, 0.0032, 2, segs=32)
    add_pillow_prism(bm, (0.0, 0.0, 0.121), (0.049, 0.049, 0.053), 0.0238, 0.001, 0.013, 1, corner=8, steps=5)
    # Front glowing HyperX red/coral status LED pill (+Y) + top tap-to-mute recessed ring.
    add_face_prism(bm, (0.0, 0.0246, 0.073), (0.0042, 0.0016, 0.013), 0.0018, 3, corner=3)
    add_disc(bm, (0.0, 0.0, 0.1472), 0.0115, 0.0115, 0.0012, 0, segs=24)
    add_disc(bm, (0.0, 0.0, 0.1482), 0.0045, 0.0045, 0.0008, 3, segs=16)
    cap_verts = [v for v in bm.verts if v not in before]
    spin_x(cap_verts, 0.0, 0.080, math.radians(-14))
    return bm


# Shared placement constants for the modern curved-bar architect clamp lamp so LampClamp, Lamp, and Bulb align 1:1.
LAMP_HEAD_OFFSET = (-0.145, 0.165, 0.430)
LAMP_HEAD_YAW = math.radians(-36)
LAMP_HEAD_TILT = math.radians(10)


def make_lamp_clamp():
    """Modern Sculpted Curved-Bar LED Clamp Lamp (BenQ e-Reading / Studio Architect class).

    Contemporary industrial design: flush anodized edge clamp with silver knurled dial,
    forward-swept oval aluminum boom, brushed-silver ball/ring joint, sculpted arched
    neck, and a sleek gently curved 230 mm wide aluminum LED light bar hovering at z = 0.430.
    Slots: 0 matte-black anodized aluminum, 1 brushed silver machined accents.
    """
    bm = bmesh.new()
    # Sleek low-profile edge clamp gripping the 28 mm desktop.
    add_pillow_prism(bm, (-0.006, 0.0, 0.005), (0.040, 0.046, 0.010), 0.010, 0.001, 0.003, 0, corner=5, steps=3)
    add_disc(bm, (-0.006, 0.0, 0.010), 0.014, 0.014, 0.0035, 1, segs=24)
    add_rounded_prism(bm, (0.011, 0.0, -0.015), (0.009, 0.040, 0.042), 0.003, 0, corner=2)
    add_rounded_prism(bm, (-0.004, 0.0, -0.033), (0.036, 0.040, 0.007), 0.005, 0, corner=3)
    add_rod(bm, (-0.009, 0.0, -0.036), (-0.009, 0.0, -0.052), 0.0048, 1, segs=14)

    # Forward-swept sculpted lower column -> silver precision ring joint -> curved upper swan neck.
    p0 = (-0.006, 0.0, 0.013)
    p1 = (-0.026, 0.026, 0.262)
    add_link(bm, p0, p1, 0.011, 0.016, 0, corner=4)
    # Brushed-silver machined rotary disc joint at p1.
    joint_d = add_pillow_prism(bm, (0.0, 0.0, 0.0), (0.028, 0.028, 0.012), 0.013, 0.002, 0.002, 1, corner=6, steps=2)
    transform_verts(joint_d, (math.radians(38), math.radians(52), 0.0), offset=p1)

    # Smooth Bezier-like curved aluminum neck arcing up to the floating curved LED bar at LAMP_HEAD_OFFSET.
    hx, hy, hz = LAMP_HEAD_OFFSET
    neck_pts = (
        p1,
        (-0.050, 0.058, 0.360),
        (-0.084, 0.098, 0.428),
        (-0.120, 0.138, 0.452),
        (hx, hy, hz + 0.012),
    )
    for a, b in zip(neck_pts, neck_pts[1:]):
        add_link(bm, a, b, 0.009, 0.013, 0, corner=4)
    add_sphere(bm, (hx, hy, hz + 0.012), 0.0095, 1, segs=14, rings=7)

    # Sleek gently-curved 236 mm wide modern LED wing bar + silver center touch ring on top.
    before = set(bm.verts)
    steps = 17
    span = 0.236
    bar_w, bar_h = 0.028, 0.0105
    rings = []
    prof = (
        (-bar_w * 0.50, 0.0020),
        (-bar_w * 0.46, bar_h * 0.85),
        (-bar_w * 0.32, bar_h),
        (bar_w * 0.32, bar_h),
        (bar_w * 0.46, bar_h * 0.85),
        (bar_w * 0.50, 0.0020),
        (bar_w * 0.38, 0.0000),
        (-bar_w * 0.38, 0.0000),
    )
    for s in range(steps):
        u = s / (steps - 1) - 0.5
        # Gentle modern arch in Z and subtle horizontal sweep in Y.
        bx = u * span
        by_c = -0.014 * (1.0 - (u * 2.0) ** 2)
        bz_c = 0.010 * (1.0 - (u * 2.0) ** 2)
        taper = 1.0 - 0.18 * abs(u * 2.0) ** 2
        rings.append([bm.verts.new((bx, by_c + py * taper, bz_c + pz)) for py, pz in prof])
    np = len(prof)
    for a_r, b_r in zip(rings, rings[1:]):
        for i in range(np):
            j = (i + 1) % np
            f = bm.faces.new((a_r[i], a_r[j], b_r[j], b_r[i]))
            f.material_index = 0
    c_l = bm.faces.new(list(reversed(rings[0])))
    c_l.material_index = 1
    c_r = bm.faces.new(rings[-1])
    c_r.material_index = 1
    # Brushed-silver capacitive touch dial on top center of the curved LED bar.
    add_disc(bm, (0.0, -0.014, 0.010 + bar_h), 0.013, 0.010, 0.0022, 1, segs=22)

    head_verts = [v for v in bm.verts if v not in before]
    transform_verts(head_verts, (LAMP_HEAD_TILT, 0.0, LAMP_HEAD_YAW), offset=LAMP_HEAD_OFFSET)
    return bm


def _curved_strip(bm, span, width, z0, z1, slot):
    """Curved underside strip matching make_lamp_clamp's arch 1:1."""
    steps = 15
    prof = ((-width * 0.5, z1), (width * 0.5, z1), (width * 0.44, z0), (-width * 0.44, z0))
    rings = []
    verts = []
    for s in range(steps):
        u = s / (steps - 1) - 0.5
        bx = u * span
        by_c = -0.014 * (1.0 - (u * 2.0) ** 2)
        bz_c = 0.010 * (1.0 - (u * 2.0) ** 2)
        taper = 1.0 - 0.18 * abs(u * 2.0) ** 2
        ring = []
        for py, pz in prof:
            v = bm.verts.new((bx, by_c + py * taper, bz_c + pz))
            ring.append(v)
            verts.append(v)
        rings.append(ring)
    for a_r, b_r in zip(rings, rings[1:]):
        for i in range(4):
            j = (i + 1) % 4
            f = bm.faces.new((a_r[i], a_r[j], b_r[j], b_r[i]))
            f.material_index = slot
    bm.faces.new(list(reversed(rings[0]))).material_index = slot
    bm.faces.new(rings[-1]).material_index = slot
    transform_verts(verts, (LAMP_HEAD_TILT, 0.0, LAMP_HEAD_YAW))
    return bm


def make_lamp_shade():
    """Warm inner reflector frame along the underside of the curved LED bar ('Lamp')."""
    return _curved_strip(bmesh.new(), 0.216, 0.021, -0.0012, 0.0012, 0)


def make_lamp_bulb():
    """Frosted warm opal LED diffuser lens along the underside of the curved bar ('Bulb')."""
    return _curved_strip(bmesh.new(), 0.206, 0.015, -0.0032, -0.0004, 0)


def make_chair():
    """A mesh task chair seen from behind: star base, pellicle seat, framed back."""
    bm = bmesh.new()
    for i in range(5):
        ang = i / 5 * math.tau + 0.3
        x = math.cos(ang) * 0.33
        y = math.sin(ang) * 0.33
        add_rod(bm, (0, 0, 0.09), (x, y, 0.055), 0.012, 0, segs=6)
        add_sphere(bm, (x, y, 0.026), 0.025, 0, segs=8, rings=4)
    add_rod(bm, (0, 0, 0.09), (0, 0, 0.40), 0.022, 0, segs=10)
    add_rounded_prism(bm, (0, -0.02, 0.42), (0.48, 0.42, 0.04), 0.03, 0, corner=4)
    cols, rows = 8, 5
    grid = []
    for j in range(rows + 1):
        v = j / rows
        y = -0.18 + v * 0.32
        z = 0.445 + math.sin(v * math.pi) * 0.018
        row = []
        for i in range(cols + 1):
            u = i / cols - 0.5
            row.append(bm.verts.new((u * 0.40, y, z)))
        grid.append(row)
    for j in range(rows):
        for i in range(cols):
            face = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]))
            face.material_index = 1
    # Backrest leans toward the camera. The frame is the loop, the fill is mesh.
    back = []
    bcols, brows = 8, 10
    for j in range(brows + 1):
        v = j / brows
        z = 0.52 + v * 0.46
        y = 0.14 + v * 0.10
        bow = math.sin(v * math.pi) * 0.012
        width = 0.36 - abs(v - 0.35) * 0.08
        row = []
        for i in range(bcols + 1):
            u = i / bcols - 0.5
            row.append(bm.verts.new((u * width, y + bow, z)))
        back.append(row)
    for j in range(brows):
        for i in range(bcols):
            face = bm.faces.new((back[j][i], back[j][i + 1], back[j + 1][i + 1], back[j + 1][i]))
            face.material_index = 1
    rim = [back[j][0] for j in range(brows + 1)]
    rim += [back[-1][i] for i in range(1, bcols + 1)]
    rim += [back[j][-1] for j in range(brows - 1, -1, -1)]
    rim += [back[0][i] for i in range(bcols - 1, 0, -1)]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        add_rod(bm, a.co, b.co, 0.014, 0, segs=6)
    for j in (2, 5, 8):
        a = back[j][0].co
        b = back[j][-1].co
        add_rod(bm, (a.x, a.y + 0.006, a.z), (b.x, b.y + 0.006, b.z), 0.004, 0, segs=4)
    add_rod(bm, (0, 0.16, 0.66), (0, 0.185, 0.66), 0.035, 0, segs=14)
    for x in (-0.26, 0.26):
        add_rod(bm, (x, -0.02, 0.44), (x, -0.02, 0.64), 0.008, 0, segs=6)
        add_rounded_prism(bm, (x, -0.04, 0.66), (0.04, 0.14, 0.016), 0.006, 0, corner=3)
    return bm


def make_pc():
    """Compact SFF tower (FormD T1 / NR200 class: 185 x 292 x 360 mm) with aluminum feet."""
    bm = bmesh.new()
    w, d, h = 0.185, 0.292, 0.360
    cz = 0.014 + h / 2
    for fx in (-w * 0.34, w * 0.34):
        for fy in (-d * 0.36, d * 0.36):
            add_disc(bm, (fx, fy, 0.0), 0.014, 0.014, 0.014, 2, segs=18)
    add_pillow_prism(bm, (0, 0, cz), (w, d, h), 0.010, 0.004, 0.004, 0, corner=5, steps=3)
    # Clean two-tone front bezel (+Y) with power button and ventilated side mesh.
    add_face_prism(bm, (0, d / 2 + 0.0012, cz), (w * 0.88, 0.003, h * 0.90), 0.007, 1, corner=4)
    add_face_disc(bm, (0, d / 2 + 0.003, cz + h * 0.38), 0.0055, 0.0055, 0.0015, 2, segs=16)
    add_rounded_prism(bm, (w / 2 + 0.001, 0.0, cz), (0.003, d * 0.84, h * 0.84), 0.006, 1, corner=3)
    add_rounded_prism(bm, (-w / 2 - 0.001, 0.0, cz), (0.003, d * 0.84, h * 0.84), 0.006, 1, corner=3)
    add_rounded_prism(bm, (0, 0.0, 0.014 + h + 0.001), (w * 0.78, d * 0.78, 0.003), 0.006, 1, corner=3)
    return bm


def make_rug(w, d):
    """Hand-tufted wool rug: a dense pile slab with softly rounded corners and edges."""
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.0, 0.008), (w, d, 0.016), 0.05, 0.002, 0.006, 0, corner=6, steps=3)
    return bm


def plane(name, loc, dims, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (dims[0], dims[1], 1)
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    return obj


# --- Room furnishing: bed, bedding, joinery, soft goods -------------------------------------

BED_HALF_X = 0.47
BED_HALF_Y = 0.96
BED_TOP = 0.47
BED_EDGE_R = 0.06
BED_DUVET_T = 0.034
BED_DUVET_LIFT = BED_DUVET_T + 0.004
BED_PUFF = 0.006


def new_verts_since(bm, before):
    return [v for v in bm.verts if v not in before]


def add_grid_shell(bm, grid, thick, slot):
    """Give a cloth grid real thickness: the outer face, an inset underside, and a sewn hem."""
    V = mathutils.Vector
    rows, cols = len(grid), len(grid[0])
    pts = [[V(p) for p in row] for row in grid]
    outer, inner = [], []
    for j in range(rows):
        o_row, i_row = [], []
        for i in range(cols):
            du = pts[j][min(i + 1, cols - 1)] - pts[j][max(i - 1, 0)]
            dv = pts[min(j + 1, rows - 1)][i] - pts[max(j - 1, 0)][i]
            n = du.cross(dv)
            n = n.normalized() if n.length > 1e-12 else V((0.0, 0.0, 1.0))
            o_row.append(bm.verts.new(pts[j][i]))
            i_row.append(bm.verts.new(pts[j][i] - n * thick))
        outer.append(o_row)
        inner.append(i_row)

    def quad(a, b, c, d):
        bm.faces.new((a, b, c, d)).material_index = slot

    for j in range(rows - 1):
        for i in range(cols - 1):
            quad(outer[j][i], outer[j][i + 1], outer[j + 1][i + 1], outer[j + 1][i])
            quad(inner[j][i], inner[j + 1][i], inner[j + 1][i + 1], inner[j][i + 1])
    rim = [(0, i) for i in range(cols)]
    rim += [(j, cols - 1) for j in range(1, rows)]
    rim += [(rows - 1, i) for i in range(cols - 2, -1, -1)]
    rim += [(j, 0) for j in range(rows - 2, 0, -1)]
    for k, (aj, ai) in enumerate(rim):
        bj, bi = rim[(k + 1) % len(rim)]
        quad(outer[aj][ai], inner[aj][ai], inner[bj][bi], outer[bj][bi])


def _drape(s, flat, r, flare):
    """Arc length across a rounded mattress edge -> (offset from center, drop below top, hang depth)."""
    a = abs(s)
    sign = 1.0 if s >= 0 else -1.0
    if a <= flat:
        return sign * a, 0.0, 0.0
    arc = math.pi * 0.5 * r
    if a <= flat + arc:
        t = (a - flat) / r
        return sign * (flat + r * math.sin(t)), r * (1.0 - math.cos(t)), 0.0
    d = a - flat - arc
    return sign * (flat + r + flare * (d / 0.2) ** 1.3), r + d, d


def _bed_cloth(bm, stations, lift, hang_neg, hang_pos, thick, slot, cols=60, flare=0.045, seed=0.0, puff=BED_PUFF):
    """Lay a thick cloth over the mattress. stations are (y, lift above top, extra drape inflate)."""
    flat = BED_HALF_X - BED_EDGE_R
    grid = []
    for y, zl, h in stations:
        r = BED_EDGE_R + lift + h
        arc = math.pi * 0.5 * r
        s0 = -(flat + arc + hang_neg)
        s1 = flat + arc + hang_pos
        row = []
        for i in range(cols + 1):
            s = s0 + (s1 - s0) * i / cols
            hang = hang_pos if s >= 0 else hang_neg
            off, drop, d = _drape(s, flat, r, flare)
            if d > 0:
                ripple = math.sin(y * 21.0 + seed) * 0.006 + math.sin(y * 47.0 + seed * 1.7) * 0.0025
                off += (1.0 if off > 0 else -1.0) * ripple * min(1.0, d / hang)
            wave = puff * (0.6 * math.sin(off * 9.0 + y * 3.0 + seed) + 0.4 * math.sin(y * 13.0 - off * 4.0))
            z = BED_TOP + lift + zl - drop + wave * max(0.25, 1.0 - drop / r)
            row.append((off, y, z))
        grid.append(row)
    add_grid_shell(bm, grid, thick, slot)


def make_mattress():
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.0, 0.355), (BED_HALF_X * 2, BED_HALF_Y * 2, 0.23), 0.05, 0.03, BED_EDGE_R, 0, corner=6, steps=5)
    return bm


def make_duvet():
    """Plump duvet with the head end turned back into a cuff, falling softly over both sides."""
    bm = bmesh.new()
    y_fold, cuff_end, rho = -0.30, -0.03, 0.004
    st = []
    for k in range(10):
        st.append((cuff_end + (y_fold - cuff_end) * k / 10, 2 * rho, 2 * rho))
    for k in range(9):
        phi = math.pi * k / 8
        zl = rho * (1.0 + math.cos(phi))
        st.append((y_fold - rho * math.sin(phi), zl, zl))
    flat_end = BED_HALF_Y - BED_EDGE_R
    for k in range(1, 46):
        st.append((y_fold + (flat_end - y_fold) * k / 45, 0.0, 0.0))
    rf = BED_EDGE_R + BED_DUVET_LIFT
    for k in range(1, 8):
        phi = 1.38 * k / 7
        st.append((flat_end + rf * math.sin(phi), -rf * (1.0 - math.cos(phi)), 0.0))
    _bed_cloth(bm, st, BED_DUVET_LIFT, 0.11, 0.17, BED_DUVET_T, 0, seed=0.4)
    return bm


def make_throw():
    """Chunky knit throw folded across the foot of the bed."""
    bm = bmesh.new()
    lift = BED_DUVET_LIFT + BED_PUFF + 0.016 + 0.008
    st = [(0.50 + 0.38 * k / 18 + 0.006 * math.sin(k * 1.3), 0.0, 0.0) for k in range(19)]
    _bed_cloth(bm, st, lift, 0.09, 0.21, 0.016, 0, cols=64, seed=2.1, puff=0.004)
    return bm


def add_pillow(bm, size, slot, rot=(0.0, 0.0, 0.0), offset=(0.0, 0.0, 0.0), nu=20, nv=14, plump=0.55):
    """A stuffed pillow: puffed faces meeting at a seam, with the corners pulled into soft ears."""
    w, d, h = size
    before = set(bm.verts)

    def surf(u, v, side):
        f = (max(0.0, 1.0 - abs(u) ** 2.4) * max(0.0, 1.0 - abs(v) ** 2.4)) ** plump
        x = u * w * 0.5 * (1.0 - 0.07 * v * v)
        y = v * d * 0.5 * (1.0 - 0.07 * u * u)
        return (x, y, side * h * 0.5 * f)

    us = [-math.cos(math.pi * i / nu) for i in range(nu + 1)]
    vs = [-math.cos(math.pi * j / nv) for j in range(nv + 1)]
    top, bot = {}, {}
    for j, v in enumerate(vs):
        for i, u in enumerate(us):
            vt = bm.verts.new(surf(u, v, 1.0))
            top[(i, j)] = vt
            edge = i in (0, nu) or j in (0, nv)
            bot[(i, j)] = vt if edge else bm.verts.new(surf(u, v, -1.0))
    for j in range(nv):
        for i in range(nu):
            a, b, c, e = (i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)
            for layer, order in ((top, (a, b, c, e)), (bot, (e, c, b, a))):
                quad = [layer[k] for k in order]
                if len(set(quad)) == 4:
                    bm.faces.new(quad).material_index = slot
                elif len(set(quad)) == 3:
                    seen = []
                    for q in quad:
                        if q not in seen:
                            seen.append(q)
                    bm.faces.new(seen).material_index = slot
    transform_verts(new_verts_since(bm, before), rot, offset=offset)


def make_pillows():
    """Two upright euro shams, two sleeping pillows leaning on them, and a terracotta lumbar."""
    bm = bmesh.new()
    for side, yaw in ((-1, 3.0), (1, -2.0)):
        add_pillow(bm, (0.46, 0.46, 0.15), 0, (math.radians(-72), math.radians(side * 2.0), math.radians(yaw)),
                   (side * 0.235, -0.83, BED_TOP + 0.215))
    for side, yaw in ((-1, -4.0), (1, 5.0)):
        add_pillow(bm, (0.46, 0.34, 0.13), 0, (math.radians(-38), math.radians(-side * 3.0), math.radians(yaw)),
                   (side * 0.232, -0.63, BED_TOP + 0.135))
    add_pillow(bm, (0.40, 0.22, 0.12), 1, (math.radians(-22), 0.0, math.radians(-3.0)), (0.02, -0.47, BED_TOP + 0.095), plump=0.5)
    return bm


def make_bed_plinth():
    """Recessed walnut plinth, so the bed reads as floating over a shadow gap."""
    bm = bmesh.new()
    add_rounded_prism(bm, (0.0, 0.01, 0.0425), (0.90, 1.80, 0.085), 0.02, 0, corner=4)
    return bm


def make_bed_upholstery():
    """Upholstered base rail and a tall channel-tufted headboard in a boucle weave."""
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.01, 0.18), (1.02, 1.95, 0.22), 0.05, 0.015, 0.035, 0, corner=6, steps=4)
    add_face_prism(bm, (0.0, -1.035, 0.52), (1.08, 0.03, 0.94), 0.03, 1, corner=5)
    channels = 9
    pitch = 1.06 / channels
    for k in range(channels):
        x = -0.53 + pitch * (k + 0.5)
        add_pillow_prism(bm, (x, -1.0, 0.53), (pitch - 0.014, 0.075, 0.92), 0.034, 0.01, 0.05, 0, corner=6, steps=4)
    return bm


def make_cat():
    """A sleeping cat curled into a loaf, tail wrapped around its paws."""
    bm = bmesh.new()
    add_superellipsoid(bm, (0.0, 0.0, 0.062), (0.150, 0.112, 0.066), 0, n=2.2, seg=28, ring=14)
    add_superellipsoid(bm, (0.105, 0.052, 0.074), (0.054, 0.050, 0.045), 0, n=2.1, seg=22, ring=11)
    add_superellipsoid(bm, (0.148, 0.060, 0.064), (0.020, 0.024, 0.016), 0, n=2.0, seg=14, ring=7)
    for side in (-1, 1):
        base_y = 0.052 + side * 0.026
        a = bm.verts.new((0.098, base_y - 0.014, 0.106))
        b = bm.verts.new((0.098, base_y + 0.014, 0.106))
        c = bm.verts.new((0.122, base_y, 0.104))
        tip = bm.verts.new((0.104, base_y + side * 0.006, 0.140))
        for tri in ((a, b, tip), (b, c, tip), (c, a, tip), (a, c, b)):
            bm.faces.new(tri).material_index = 0
    tail = []
    for k in range(22):
        t = k / 21
        ang = -2.4 + t * 3.3
        rad = 0.150 + 0.012 * math.sin(t * math.pi)
        tail.append((math.cos(ang) * rad * 0.98, math.sin(ang) * rad * 0.80 - 0.010, 0.022 + 0.010 * math.sin(t * math.pi)))
    add_swept_tube(bm, tail, lambda t: 0.019 - 0.008 * t, 0, segs=10)
    return bm


def make_slat_panel(width, height, slats):
    """Fluted walnut acoustic panel: vertical slats over a black felt backing."""
    bm = bmesh.new()
    add_box(bm, (0.0, 0.004, height * 0.5), (width, 0.008, height), 1)
    pitch = width / slats
    for k in range(slats):
        x = -width * 0.5 + pitch * (k + 0.5)
        add_rounded_prism(bm, (x, 0.018, height * 0.5), (pitch * 0.64, 0.020, height), 0.002, 0, corner=2)
    return bm


def ripple_drape(name, loc, width, height, pleats, depth, mat, sway=0.0):
    """Floor-to-ceiling architectural ripplefold linen drape: lush trochoidal S-waves with real cloth thickness."""
    cols, rows = int(round(pleats * 14)), 48
    seed = 0.7 if sway >= 0 else 2.1
    grid = []
    for j in range(rows + 1):
        v = j / rows
        flare = 1.0 + 0.085 * (v ** 1.35)
        row = []
        for i in range(cols + 1):
            u = i / cols
            phase = (u * pleats + 0.14) * math.tau
            # Trochoid S-fold: fabric gathers horizontally as it bends in Y, rounding the front lobes naturally.
            amp = depth * (0.86 + 0.24 * v) * (0.92 + 0.12 * math.sin(u * 4.3 + seed))
            dx_fold = -math.sin(phase) * amp * 0.34
            x = (u - 0.5) * width * flare + dx_fold + sway * (v ** 1.55)
            y = (math.cos(phase) + 0.16 * math.cos(2.0 * phase)) * amp
            y += math.sin(v * 3.2 + u * 2.4 + seed) * depth * 0.08 * v
            hem_wave = 0.0018 * math.cos(phase) * (v ** 3)
            row.append((x, y, -v * height + hem_wave))
        grid.append(row)
    bm = bmesh.new()
    add_grid_shell(bm, grid, 0.0024, 0)
    return finish(name, bm, loc, [mat], sharp_deg=55)


def add_lathe_bm(bm, profile, center, slot, segs=32, flutes=0, flute_amp=0.0, cap_bottom=True):
    """Spin (radius, z) pairs into a closed vessel, optionally fluted like a ribbed ceramic."""
    cx, cy, cz = center
    rings = []
    for radius, z in profile:
        ring = []
        for i in range(segs):
            a = i / segs * math.tau
            r = radius * (1.0 + flute_amp * math.cos(a * flutes)) if flutes else radius
            ring.append(bm.verts.new((cx + math.cos(a) * r, cy + math.sin(a) * r, cz + z)))
        rings.append(ring)
    for lower, upper in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((lower[i], lower[j], upper[j], upper[i])).material_index = slot
    if cap_bottom:
        bm.faces.new(list(reversed(rings[0]))).material_index = slot
    bm.faces.new(rings[-1]).material_index = slot


def make_pot():
    """Ribbed stoneware planter with a rolled lip and dark soil."""
    bm = bmesh.new()
    add_lathe_bm(bm, [(0.050, 0.0), (0.058, 0.010), (0.064, 0.060), (0.066, 0.112), (0.070, 0.122), (0.066, 0.127),
                      (0.060, 0.120), (0.058, 0.098)],
                 (0.0, 0.0, 0.0), 0, segs=48, flutes=22, flute_amp=0.035)
    add_disc(bm, (0.0, 0.0, 0.100), 0.057, 0.057, 0.008, 1, segs=32)
    return bm


def add_leaf(bm, base, yaw, pitch, length, width, slot, droop=0.25, roll=0.0):
    """A glossy rubber-plant leaf: pointed oval, V-folded along the midrib, drooping at the tip."""
    grid = []
    for j in range(9):
        u = j / 8
        half = width * 0.5 * math.sin(math.pi * min(1.0, u * 1.05) ** 0.85)
        row = []
        for i in range(5):
            v = i / 4 * 2.0 - 1.0
            row.append((u * length, v * max(half, 0.0008), -droop * length * u * u + abs(v) * half * 0.28))
        grid.append(row)
    rot = mathutils.Euler((roll, -pitch, yaw), "XYZ").to_matrix()
    b = mathutils.Vector(base)
    grid = [[tuple(rot @ mathutils.Vector(p) + b) for p in row] for row in grid]
    add_grid_shell(bm, grid, 0.0012, slot)


def make_plant():
    """Rubber plant (Ficus elastica): upright stems carrying broad leaves, kept off the glass."""
    bm = bmesh.new()
    leaves = (
        (0.00, 0.13, 1.05, 0.11, 0.050),
        (0.70, 0.11, 0.85, 0.12, 0.054),
        (1.40, 0.15, 0.95, 0.12, 0.052),
        (2.10, 0.10, 0.80, 0.11, 0.050),
        (2.75, 0.14, 1.00, 0.12, 0.054),
        (3.30, 0.09, 0.70, 0.10, 0.046),
        (-0.40, 0.20, 1.20, 0.09, 0.042),
        (1.75, 0.22, 1.25, 0.09, 0.044),
        (0.95, 0.25, 1.35, 0.08, 0.038),
    )
    for yaw, h, pitch, length, width in leaves:
        stem_base = (0.0, 0.0, 0.0)
        top = (math.cos(yaw) * 0.018, math.sin(yaw) * 0.012, h)
        add_swept_tube(bm, [stem_base, (top[0] * 0.5, top[1] * 0.5, h * 0.55), top], 0.0028, 1, segs=6)
        add_leaf(bm, top, yaw, pitch * 0.72, length, width, 0, droop=0.30, roll=0.15 * math.sin(yaw * 3.0))
    return bm


def add_book(bm, center, depth, thick, height, cover_slot, page_slot=0, lean=0.0):
    """Hardback standing on its tail: two boards, a spine facing +X, and an inset page block."""
    before = set(bm.verts)
    b = 0.0024
    for side in (-1, 1):
        add_box(bm, (0.0, side * (thick * 0.5 - b * 0.5), height * 0.5), (depth, b, height), cover_slot)
    add_rounded_prism(bm, (depth * 0.5 - b * 0.5, 0.0, height * 0.5), (b * 1.6, thick, height), b * 0.7, cover_slot, corner=3)
    add_box(bm, (-0.0015, 0.0, height * 0.5), (depth - b - 0.004, thick - 2.0 * b, height - 0.007), page_slot)
    transform_verts(new_verts_since(bm, before), (lean, 0.0, 0.0), offset=center)


def make_shelf_books():
    bm = bmesh.new()
    y = -0.30
    for thick, height, slot in ((0.034, 0.238, 1), (0.026, 0.224, 2), (0.040, 0.246, 3), (0.022, 0.212, 4), (0.030, 0.230, 1)):
        add_book(bm, (0.0, y + thick * 0.5, 0.0), 0.150, thick, height, slot)
        y += thick + 0.0015
    add_book(bm, (0.0, y + 0.0735, 0.0), 0.140, 0.026, 0.205, 2, lean=math.radians(17))
    return bm


def make_book_stack():
    """Two coffee-table books lying flat, slightly turned."""
    bm = bmesh.new()
    z = 0.0
    for thick, slot, yaw, w in ((0.030, 1, 4.0, 0.25), (0.024, 2, -7.0, 0.22)):
        before = set(bm.verts)
        add_box(bm, (0.0, 0.0, thick * 0.5), (0.17, w, thick), slot)
        add_box(bm, (-0.002, 0.0, thick * 0.5), (0.168, w - 0.006, thick - 0.005), 0)
        transform_verts(new_verts_since(bm, before), (0.0, 0.0, math.radians(yaw)), offset=(0.0, 0.0, z))
        z += thick
    return bm


def make_vase():
    """Tall matte stoneware bottle vase with a few dried stems."""
    bm = bmesh.new()
    add_lathe_bm(bm, [(0.030, 0.0), (0.042, 0.030), (0.046, 0.080), (0.036, 0.140), (0.016, 0.175), (0.013, 0.205), (0.016, 0.212)],
                 (0.0, 0.0, 0.0), 0, segs=36)
    for k, (dx, dy, h) in enumerate(((0.04, 0.03, 0.40), (-0.03, 0.05, 0.36), (0.01, -0.06, 0.44))):
        pts = [(0.0, 0.0, 0.19), (dx * 0.4, dy * 0.4, 0.19 + h * 0.45), (dx, dy, 0.19 + h)]
        add_swept_tube(bm, pts, 0.0016, 1, segs=5)
        for t in (0.55, 0.72, 0.86, 1.0):
            px, py, pz = dx * t, dy * t, 0.19 + h * t
            add_superellipsoid(bm, (px, py, pz), (0.010, 0.010, 0.016), 1, n=2.0, seg=8, ring=5)
    return bm


def make_ledge():
    """Floating walnut ledge with a hidden bracket and a softened front edge."""
    bm = bmesh.new()
    add_pillow_prism(bm, (0.0, 0.0, 0.0), (0.19, 0.74, 0.034), 0.006, 0.003, 0.004, 0, corner=3, steps=3)
    return bm


def make_artwork(w=0.60, h=0.78):
    """Gallery frame: thin walnut moulding, deep white mat, and an inset canvas."""
    bm = bmesh.new()
    f = 0.022
    for x, z, sx, sz in ((0.0, h * 0.5 - f * 0.5, w, f), (0.0, -h * 0.5 + f * 0.5, w, f),
                         (w * 0.5 - f * 0.5, 0.0, f, h), (-w * 0.5 + f * 0.5, 0.0, f, h)):
        add_box(bm, (x, 0.0, z), (sx, 0.034, sz), 0)
    add_box(bm, (0.0, 0.004, 0.0), (w - 2 * f, 0.006, h - 2 * f), 1)
    add_box(bm, (0.0, 0.0085, 0.01), (w * 0.62, 0.004, h * 0.62), 2)
    bm.normal_update()
    paint_uv(bm, 2)
    return bm


def make_sconce():
    """Brass swing-arm reading sconce with a linen cone shade and a warm opal glow."""
    bm = bmesh.new()
    add_lathe_bm(bm, [(0.036, 0.0), (0.036, 0.008), (0.030, 0.012)], (0.0, 0.0, 0.0), 0, segs=32)
    verts = [v for v in bm.verts]
    transform_verts(verts, (0.0, math.radians(90), 0.0))
    add_swept_tube(bm, [(0.010, 0.0, 0.0), (0.06, 0.0, 0.010), (0.14, 0.0, 0.050), (0.215, 0.0, 0.060), (0.235, 0.0, 0.040)], 0.0048, 0, segs=12)
    add_sphere(bm, (0.06, 0.0, 0.010), 0.009, 0, segs=14, rings=7)
    add_lathe_bm(bm, [(0.078, -0.072), (0.074, -0.066), (0.040, 0.010), (0.018, 0.024)], (0.235, 0.0, 0.030), 1, segs=40, cap_bottom=False)
    add_disc(bm, (0.235, 0.0, -0.034), 0.034, 0.034, 0.006, 2, segs=28)
    return bm


UV_MATERIALS = {
    "Floor", "Plaster", "PlasterDeep", "Walnut", "DeskOak", "Upholstery", "UpholsteryDeep", "Sheet", "Duvet", "Pillow",
    "PillowAccent", "Throw", "CurtainCloth", "Felt", "StoneSill", "Leaf", "PotStone", "Ceiling",
}


def world_uv_pass():
    """Metric box-projected UVs on painted surfaces so grain, weave, and planks keep real scale."""
    bpy.context.view_layer.update()
    for ob in list(bpy.data.objects):
        if ob.type != "MESH":
            continue
        slots = {i for i, m in enumerate(ob.data.materials) if m and m.name.split(".")[0] in UV_MATERIALS}
        if not slots:
            continue
        mw = ob.matrix_world
        rot = mw.to_3x3()
        corners = [mw @ mathutils.Vector(c) for c in ob.bound_box]
        dx = max(c.x for c in corners) - min(c.x for c in corners)
        dy = max(c.y for c in corners) - min(c.y for c in corners)
        dz = max(c.z for c in corners) - min(c.z for c in corners)
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        layer = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
        for f in bm.faces:
            if f.material_index not in slots:
                continue
            n = rot @ f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                p = mw @ loop.vert.co
                if az >= ax and az >= ay:
                    uv = (p.y, p.x) if dy > dx else (p.x, p.y)
                elif ax >= ay:
                    uv = (p.z, p.y) if dz > dy else (p.y, p.z)
                else:
                    uv = (p.z, p.x) if dz > dx else (p.x, p.z)
                loop[layer].uv = uv
        bm.to_mesh(ob.data)
        bm.free()


# Neutral plaster so colored light actually lands on it.
plaster = principled("Plaster", (0.88, 0.84, 0.78), 0.92)
plaster_deep = principled("PlasterDeep", (0.84, 0.79, 0.72), 0.92)
floor_m = principled("Floor", (0.66, 0.50, 0.35), 0.6)
wood = principled("Walnut", (0.40, 0.25, 0.15), 0.48)
wood_dark = principled("WoodDark", (0.36, 0.24, 0.14), 0.48)
desk_oak = principled("DeskOak", (0.76, 0.62, 0.46), 0.5)
linen = principled("Linen", (0.90, 0.87, 0.80), 0.82)
sheet = principled("Sheet", (0.95, 0.93, 0.89), 0.85)
duvet = principled("Duvet", (0.88, 0.85, 0.79), 0.88)
pillow_m = principled("Pillow", (0.96, 0.94, 0.90), 0.85)
pillow_accent = principled("PillowAccent", (0.68, 0.40, 0.28), 0.9)
upholstery = principled("Upholstery", (0.60, 0.53, 0.45), 0.95)
upholstery_deep = principled("UpholsteryDeep", (0.30, 0.26, 0.22), 0.95)
felt_m = principled("Felt", (0.09, 0.09, 0.10), 0.95)
stone_m = principled("StoneSill", (0.86, 0.82, 0.75), 0.7)
window_black = principled("WindowFrame", (0.05, 0.05, 0.055), 0.42, metal=0.55)
dried = principled("DriedStem", (0.72, 0.62, 0.46), 0.8)
mat_board = principled("MatBoard", (0.95, 0.94, 0.91), 0.9)
book_d = principled("BookD", (0.80, 0.74, 0.64), 0.6)
soil_m = principled("Soil", (0.16, 0.12, 0.09), 0.95)
rug_m = principled("Rug", (0.86, 0.81, 0.73), 0.95)
leaf = principled("Leaf", (0.20, 0.34, 0.22), 0.45)
pot_m = principled("PotStone", (0.80, 0.76, 0.70), 0.8)
ceramic = principled("Ceramic", (0.9, 0.86, 0.78), 0.35)
lamp_shade = principled("LampShade", (0.95, 0.9, 0.8), 0.7, emission=(1.0, 0.82, 0.58), strength=0.14)
brass = principled("Metal", (0.72, 0.56, 0.34), 0.28, metal=0.72)
ceramic_lamp = principled("Ceramic", (0.9, 0.86, 0.78), 0.45)
phone_frame = principled("PhoneFrame", (0.46, 0.46, 0.48), 0.36, metal=0.58)
phone_glass = principled("PhoneGlass", (0.08, 0.09, 0.10), 0.2, emission=(0.7, 0.74, 0.78), strength=0.15)
coil = principled("Led", (0.85, 0.78, 0.55), 0.4, emission=(1.0, 0.82, 0.45), strength=0.35)
cork = principled("Cork", (0.55, 0.38, 0.24), 0.72)
bulb = principled("Bulb", (1, 0.88, 0.62), 0.2, emission=(1, 0.78, 0.45), strength=2.2)
sky_m = principled("SkyMat", (0.45, 0.62, 0.78), 0.4, emission=(0.45, 0.62, 0.8), strength=0.8)
glass = principled("Glass", (0.75, 0.84, 0.9), 0.08, alpha=0.22)
bezel = principled("Bezel", (0.12, 0.12, 0.13), 0.35)
lens = principled("Lens", (0.04, 0.04, 0.05), 0.12)
screen = principled("ScreenMat", (0.75, 0.82, 0.86), 0.25, emission=(0.7, 0.78, 0.82), strength=0.2)
white_top = principled("WhiteTop", (0.94, 0.93, 0.91), 0.38)
desk_leg = principled("Metal", (0.82, 0.82, 0.8), 0.32, metal=0.35)
mat_m = principled("DeskMat", (0.16, 0.17, 0.19), 0.78)
case_m = principled("Case", (0.20, 0.21, 0.23), 0.42, metal=0.48)
panel_m = principled("Panel", (0.13, 0.14, 0.16), 0.38)
plastic = principled("Plastic", (0.18, 0.16, 0.15), 0.42)
keeb_case = principled("KeebCase", (0.22, 0.23, 0.26), 0.36, metal=0.68)
keeb_alpha = principled("KeebAlpha", (0.92, 0.91, 0.89), 0.42)
keeb_mod = principled("KeebMod", (0.24, 0.26, 0.30), 0.45)
keeb_accent = principled("KeebAccent", (0.88, 0.43, 0.30), 0.42)
keeb_glow = principled("KeebGlow", (0.95, 0.78, 0.52), 0.35, emission=(1.0, 0.76, 0.45), strength=0.45)
cable_braid = principled("CableBraid", (0.78, 0.79, 0.82), 0.62)
cyan_led = principled("CyanLed", (0.38, 0.86, 0.98), 0.25, emission=(0.30, 0.82, 1.0), strength=0.95)
coral_led = principled("CoralLed", (0.98, 0.34, 0.32), 0.25, emission=(1.0, 0.26, 0.24), strength=1.05)
ice_led = principled("IceLed", (0.86, 0.90, 0.98), 0.25, emission=(0.82, 0.88, 1.0), strength=0.80)
ember_body = principled("EmberBody", (0.15, 0.15, 0.17), 0.44)
dock_metal = principled("DockMetal", (0.48, 0.50, 0.54), 0.36, metal=0.68)
mic_grille = principled("MicGrille", (0.22, 0.23, 0.25), 0.68)
arm_black = principled("ArmBlack", (0.07, 0.07, 0.08), 0.55)
arm_joint = principled("ArmJoint", (0.18, 0.18, 0.19), 0.42)
keycap_mac = principled("KeycapMac", (0.7, 0.68, 0.66), 0.4)
track_glass = principled("TrackGlass", (0.78, 0.8, 0.82), 0.16)
aluminum = principled("Aluminum", (0.82, 0.83, 0.84), 0.42, metal=0.72)
laptop_lid = principled("LaptopLid", (0.74, 0.75, 0.76), 0.55, metal=0.22)
lid_mark = principled("LidMark", (0.02, 0.02, 0.025), 0.45, metal=0.0)
driver = principled("Driver", (0.42, 0.42, 0.43), 0.55)
canopy = principled("Canopy", (0.87, 0.86, 0.84), 0.86)
graphite = principled("Graphite", (0.34, 0.34, 0.36), 0.45)
pellicle = principled("Pellicle", (0.07, 0.08, 0.09), 0.8)
airpod_white = principled("AirpodWhite", (0.94, 0.94, 0.93), 0.30, emission=(0.7, 0.7, 0.68), strength=0.05)
silicone = principled("Silicone", (0.64, 0.64, 0.63), 0.52)
airpod_led = principled("StatusLed", (0.45, 0.85, 0.5), 0.3, emission=(0.4, 1.0, 0.45), strength=0.8)
strap = principled("Strap", (0.28, 0.31, 0.35), 0.60)
watch_case = principled("WatchCase", (0.74, 0.75, 0.77), 0.32, metal=0.68)
watch_face = principled("WatchFace", (0.05, 0.06, 0.07), 0.22)
watch_hand = principled("WatchHand", (0.88, 0.88, 0.86), 0.38)
mouse_body = principled("MouseBody", (0.95, 0.95, 0.94), 0.28)
mouse_base = principled("MouseBase", (0.80, 0.81, 0.82), 0.38, metal=0.62)
mouse_wheel = principled("MouseWheel", (0.60, 0.61, 0.63), 0.62)
mouse_seam = principled("MouseSeam", (0.74, 0.75, 0.76), 0.40)
kz_resin = principled("KzResin", (0.015, 0.35, 0.46), 0.06, metal=0.06, alpha=0.52)
kz_gem = principled("KzGem", (0.04, 0.52, 0.65), 0.12, metal=0.62, emission=(0.02, 0.22, 0.30), strength=0.10)
kz_tip = principled("KzTip", (0.12, 0.13, 0.15), 0.28, alpha=0.74)
kz_hook = principled("KzHook", (0.82, 0.86, 0.90), 0.16, alpha=0.42)
iem_silver = principled("IemSilver", (0.86, 0.88, 0.92), 0.24, metal=0.74)
deck_body = principled("DeckBody", (0.055, 0.058, 0.065), 0.44, metal=0.45)
deck_well = principled("DeckWell", (0.015, 0.016, 0.020), 0.65, metal=0.42)
stream_deck_lcd = principled("StreamDeckScreen", (0.96, 0.98, 1.0), 0.16, emission=(1.0, 1.0, 1.0), strength=0.95)
deck_key_lens = principled("DeckKeyLens", (0.92, 0.96, 1.0), 0.04, alpha=0.32)
cable_sleeve = principled("CableSleeve", (0.11, 0.11, 0.12), 0.68)
coffee_m = principled("Coffee", (0.14, 0.09, 0.06), 0.24)
clock_accent = principled("ClockAccent", (0.94, 0.72, 0.18), 0.42)
cup_metal = principled("CupMetal", (0.81, 0.82, 0.84), 0.34, metal=0.72)
speaker_cab = principled("SpeakerCab", (0.19, 0.19, 0.21), 0.52)
lamp_body = principled("LampBody", (0.92, 0.88, 0.81), 0.62)
stand_metal = principled("StandMetal", (0.13, 0.13, 0.14), 0.5, metal=0.3)
arm_pivot = principled("ArmPivot", (0.62, 0.63, 0.64), 0.32, metal=0.45)
ear_pad = principled("EarPad", (0.70, 0.70, 0.69), 0.72)
metal = principled("Metal", (0.5, 0.48, 0.44), 0.35, metal=0.65)
cloth = principled("CurtainCloth", (0.95, 0.93, 0.89), 0.9)
throw_m = principled("Throw", (0.36, 0.38, 0.29), 0.92)
cat_m = principled("Cat", (0.80, 0.52, 0.30), 0.75)
book_a = principled("BookA", (0.45, 0.28, 0.24), 0.6)
book_b = principled("BookB", (0.28, 0.36, 0.42), 0.6)
book_c = principled("BookC", (0.62, 0.5, 0.28), 0.55)
glow_m = principled("Glow", (1, 0.8, 0.5), 0.4, emission=(1.0, 0.7, 0.4), strength=0.6)
frame_m = principled("Frame", (0.4, 0.28, 0.16), 0.45)
art = principled("Art", (0.55, 0.62, 0.58), 0.7)
art2 = principled("Art2", (0.55, 0.62, 0.58), 0.7)
art3 = principled("Art3", (0.55, 0.62, 0.58), 0.7)
ceiling_m = principled("Ceiling", (0.93, 0.91, 0.87), 0.95)
trim_white = principled("Trim", (0.90, 0.89, 0.87), 0.5)
downlight_m = principled("DownlightLens", (1.0, 0.92, 0.80), 0.3, emission=(1.0, 0.86, 0.66), strength=1.6)

# --- Shell ---
cube("Floor", (0, 0.0, 0.025), (2.85, 2.45, 0.05), floor_m, 0.002)
cube("WallLeft", (-1.38, 0.0, 1.15), (0.06, 2.45, 2.3), plaster_deep, 0.002)
cube("WallRight", (1.38, -0.45, 1.15), (0.06, 1.45, 2.3), plaster, 0.002)

# Back wall with a taller, wider window punched out of slabs.
cube("WallBackLeft", (-0.90, -1.16, 1.15), (0.96, 0.06, 2.3), plaster, 0.002)
cube("WallBackRight", (1.34, -1.16, 1.15), (0.16, 0.06, 2.3), plaster, 0.002)
cube("WallBackTop", (0.43, -1.16, 2.24), (1.72, 0.06, 0.18), plaster, 0.002)
cube("WallBackBottom", (0.43, -1.16, 0.31), (1.72, 0.06, 0.62), plaster, 0.002)
# Tall painted skirting with a crisp top, in the wall color, not a dark stripe.
cube("BaseboardL", (-1.3425, 0.0475, 0.10), (0.015, 2.355, 0.10), plaster, 0.002)
cube("BaseboardB", (0.44, -1.1225, 0.10), (1.82, 0.015, 0.10), plaster, 0.002)
cube("BaseboardR", (1.3425, -0.4275, 0.10), (0.015, 1.405, 0.10), plaster, 0.002)

# Flat plaster ceiling with flush trimless downlights over the bed and the desk.
cube("Ceiling", (0.0, 0.0175, 2.33), (2.82, 2.415, 0.06), ceiling_m, 0.0)


def make_downlights(spots):
    bm = bmesh.new()
    for x, y in spots:
        add_disc(bm, (x, y, -0.003), 0.046, 0.046, 0.003, 0, segs=32)
        add_disc(bm, (x, y, -0.0036), 0.032, 0.032, 0.0012, 1, segs=32)
    return bm


finish("Downlights", make_downlights(((-0.80, -0.45), (-0.80, 0.55), (0.50, -0.50), (0.50, 0.45))),
       (0.0, 0.0, 2.30), [trim_white, downlight_m])

# Window: slim black steel-look frames, a single high transom, so the sea reads as one view.
wx, wy, wz = 0.43, -1.145, 1.37
plane("Sky", (wx, -1.28, wz), (1.86, 1.58), sky_m, rot=(math.radians(90), 0, 0))
plane("Window", (wx, wy, wz), (1.66, 1.50), glass, rot=(math.radians(90), 0, 0))
cube("FrameL", (-0.40, -1.12, wz), (0.045, 0.06, 1.50), window_black, 0.002)
cube("FrameR", (1.26, -1.12, wz), (0.045, 0.06, 1.50), window_black, 0.002)
cube("FrameT", (wx, -1.12, 2.12), (1.705, 0.06, 0.045), window_black, 0.002)
cube("FrameB", (wx, -1.12, 0.62), (1.705, 0.06, 0.045), window_black, 0.002)
for i, x in enumerate((0.14, 0.72)):
    cube(f"MullionV{i}", (x, -1.115, wz), (0.024, 0.04, 1.48), window_black, 0.0015)
cube("MullionH0", (wx, -1.115, 1.84), (1.64, 0.04, 0.024), window_black, 0.0015)

cube("Sill", (0.43, -1.078, 0.61), (1.68, 0.105, 0.036), stone_m, 0.004)
finish("Pot", make_pot(), (0.86, -1.066, 0.628), [pot_m, soil_m])
finish("Plant", make_plant(), (0.86, -1.066, 0.736), [leaf, dried])

# Recessed architectural ceiling track with full floor-to-ceiling sheer-ivory ripplefold linen drapes.
cube("CurtainTrack", (0.415, -0.992, 2.294), (1.92, 0.028, 0.012), trim_white, 0.002)
ripple_drape("Curtain0", (1.155, -0.992, 2.290), 0.31, 2.236, 4.5, 0.021, cloth, sway=0.016)
ripple_drape("Curtain1", (-0.335, -0.992, 2.290), 0.29, 2.236, 4.2, 0.021, cloth, sway=-0.015)

# Fluted walnut slat wall behind the bed, floor to ceiling.
finish("SlatPanel", make_slat_panel(0.865, 2.25, 20), (-0.9025, -1.13, 0.05), [wood, felt_m], sharp_deg=40)

# --- Bed: floating walnut plinth, boucle channel headboard, layered hotel bedding. ---
bed_loc = (-0.78, 0.095, 0.05)
finish("BedFrame", make_bed_plinth(), bed_loc, [wood], sharp_deg=40)
finish("BedUpholstery", make_bed_upholstery(), bed_loc, [upholstery, upholstery_deep])
finish("Mattress", make_mattress(), bed_loc, [sheet])
finish("Duvet", make_duvet(), bed_loc, [duvet])
finish("Throw", make_throw(), bed_loc, [throw_m])
finish("Pillows", make_pillows(), bed_loc, [pillow_m, pillow_accent])
finish("Cat", make_cat(), (bed_loc[0] + 0.14, bed_loc[1] + 0.20, bed_loc[2] + BED_TOP + BED_DUVET_LIFT - 0.004), [cat_m],
       rot=(0, 0, math.radians(62)))
finish("Rug", make_rug(1.40, 1.35), (-0.60, 0.475, 0.05), [rug_m])

# Bedside wall: brass reading sconce, a floating walnut ledge with books, and a framed print.
finish("Sconce", make_sconce(), (-1.35, -0.70, 1.10), [brass, lamp_body, glow_m], sharp_deg=55)
finish("Shelf", make_ledge(), (-1.255, -0.40, 1.56), [wood])
finish("ShelfBooks", make_shelf_books(), (-1.255, -0.40, 1.577), [linen, book_a, book_b, book_c, book_d], sharp_deg=40)
finish("ShelfStack", make_book_stack(), (-1.247, -0.31, 1.577), [linen, book_c, book_d], sharp_deg=40)
finish("Vase", make_vase(), (-1.255, -0.12, 1.577), [pot_m, dried])
finish("WallPrint", make_artwork(), (-1.333, 0.42, 1.38), [wood, mat_board, art], rot=(0, 0, math.radians(-90)), sharp_deg=40)

# Desk-side wall (screen-left): a floating walnut ledge with a rubber plant and art books, and a small gallery pair below.
finish("Shelf2", make_ledge(), (1.255, -0.45, 1.62), [wood], rot=(0, 0, math.radians(180)))
finish("Pot2", make_pot(), (1.222, -0.70, 1.637), [pot_m, soil_m])
finish("Plant2", make_plant(), (1.205, -0.70, 1.745), [leaf, dried])
finish("ShelfStack2", make_book_stack(), (1.240, -0.34, 1.637), [linen, book_c, book_d], rot=(0, 0, math.radians(180)), sharp_deg=40)
finish("Print2", make_artwork(0.34, 0.46), (1.333, -0.62, 1.30), [wood, mat_board, art2], rot=(0, 0, math.radians(90)), sharp_deg=40)
finish("Print3", make_artwork(0.26, 0.34), (1.333, -0.22, 1.34), [wood, mat_board, art3], rot=(0, 0, math.radians(90)), sharp_deg=40)

# 140 x 75 cm standing desk at sitting height. The sitter faces -Y, so their left is +X.
floor_z = 0.05
desk_z = 0.74
top = desk_z + 0.014
underside_z = desk_z - 0.014
mat_top = top + 0.0035
cube("DeskTop", (0.50, -0.575, desk_z), (1.40, 0.75, 0.028), desk_oak, 0.004)
finish("StandBase", make_stand_base(height=underside_z - floor_z), (0.50, -0.575, floor_z), [stand_metal, bezel])
finish("StandKeypad", make_stand_keypad(), (-0.08, -0.218, underside_z - 0.006), [stand_metal, coil, bezel])

# Modern Sculpted Curved-Bar LED Clamp Lamp on the left desk edge.
# Inner reflector stays "Lamp" and opal strip "Bulb" so click + warm light work seamlessly.
clamp_x, clamp_y = 1.19, -0.62
hood_loc = (
    clamp_x + LAMP_HEAD_OFFSET[0],
    clamp_y + LAMP_HEAD_OFFSET[1],
    top + LAMP_HEAD_OFFSET[2],
)
finish("LampClamp", make_lamp_clamp(), (clamp_x, clamp_y, top), [stand_metal, aluminum])
finish("Lamp", make_lamp_shade(), hood_loc, [lamp_shade])
finish("Bulb", make_lamp_bulb(), hood_loc, [bulb])

# Dual 24" micro-bezel displays centered on the chair, slight toe-in, one central rear-clamped arm.
lift = 0.182
mon_y, mon_z, toe = -0.76, top + lift, math.radians(5)
tilt = math.radians(8)
finish("MonitorL", make_monitor(), (0.22, mon_y, mon_z), [bezel, screen], rot=(tilt, 0, -toe))
finish("MonitorR", make_monitor(webcam=True), (0.78, mon_y, mon_z), [bezel, screen, lens], rot=(tilt, 0, toe))
finish("MonitorArm", make_dual_arm(lift + 0.164), (0.50, -0.91, top), [arm_black, arm_joint])

# Balolo/Grovemade walnut & matte-black cockpit riser with Audio DAC, AirPods Pro 2,
# CalDigit Thunderbolt 4 Dock, and Portable NVMe SSD in the lower tech cubby.
riser_y = -0.735
finish("RiserMetal", make_riser_base(), (0.50, riser_y, top), [stand_metal])
finish("RiserShelf", make_riser_top(), (0.50, riser_y, top + 0.063), [wood])
finish("TbDock", make_tb_dock(), (0.42, riser_y + 0.004, top + 0.0348), [dock_metal, bezel, aluminum, cyan_led])
finish("NvmeDrive", make_nvme_drive(), (0.59, riser_y + 0.008, top + 0.0348), [stand_metal, aluminum, cyan_led], rot=(0, 0, math.radians(8)))
finish("AudioDac", make_audio_dac(), (0.31, riser_y, top + 0.078), [stand_metal, aluminum, bezel, glow_m], rot=(0, 0, math.radians(-4)))
finish("Airpods", make_airpods(), (0.685, riser_y + 0.006, top + 0.078), [airpod_white, bezel, airpod_led, silicone, aluminum], rot=(0, 0, math.radians(-34)))

# Compact active studio monitors flanking the riser under the outer corners of the displays.
finish("SpeakerL", make_speaker(), (0.04, -0.735, top), [speaker_cab, bezel, aluminum, arm_black], rot=(0, 0, math.radians(-13)))
finish("SpeakerR", make_speaker(), (0.96, -0.735, top), [speaker_cab, bezel, aluminum, arm_black], rot=(0, 0, math.radians(13)))

# Silver AirPods Max on an under-desk J-hanger on the front right, clear of keypad & legs.
finish("Headphones", make_headphones(), (0.09, -0.228, underside_z), [bezel, cup_metal, ear_pad, canopy], rot=(0, 0, math.radians(22)))

# Deep-slate desk mat with Custom 60% CNC Mechanical Keyboard, Coiled Aviator Cable,
# Logitech G Pro X Superlight 2, Elgato Stream Deck MK.2, and KZ AS16 PRO IEMs.
finish("DeskMat", make_mat(), (0.45, -0.375, top), [mat_m])
finish("Keyboard", make_keyboard(), (0.50, -0.375, mat_top), [keeb_case, keeb_alpha, keeb_mod, keeb_accent, keeb_glow, brass])
finish("KeebCable", make_keeb_cable(), (0.50, -0.375, mat_top), [cable_braid, aluminum, bezel])
finish("Mouse", make_mouse(), (0.23, -0.375, mat_top), [mouse_body, aluminum, bezel, mouse_wheel, mouse_seam], rot=(0, 0, math.radians(-5)))
# Stream Deck MK.2 at the left hand, angled toward the chair with 15 OLED keys & clear acrylic lenses.
finish("StreamDeck", make_stream_deck(), (0.745, -0.305, mat_top), [deck_body, deck_well, stream_deck_lcd, deck_key_lens], rot=(0, 0, math.radians(20)), sharp_deg=26)
# KZ AS16 PRO wired IEMs: 4.4 mm into AudioDac, casually set down on the right side of the DeskMat.
finish("Iem", make_iem(), (0.0, 0.0, top), [kz_resin, aluminum, kz_gem, kz_tip, brass, iem_silver, kz_hook, stand_metal], sharp_deg=36, facet_slots=(1, 2))
# Clean peripheral cords connecting StreamDeck, SoloCast Mic, NVMe, TbDock, and AudioDac.
finish("DeskWiring", make_desk_wiring(), (0.0, 0.0, top), [cable_sleeve, aluminum])

# HyperX SoloCast USB Condenser Microphone centered cleanly between the riser and 60% keyboard.
finish("Mic", make_mic(), (0.505, -0.590, top), [stand_metal, mic_grille, keeb_case, coral_led], rot=(0, 0, 0))

# Right desktop: Ember smart charging coaster + matte-obsidian Ember Mug 2 with status LED.
finish("Coaster", make_coaster(), (-0.06, -0.45, top), [ember_body, brass])
finish("Mug", make_mug(), (-0.06, -0.45, top + 0.0038), [ember_body, coffee_m, ice_led], rot=(0, 0, math.radians(62)))

# Left wing: closed 13" MacBook Air, upright-tilted iPhone 16 on MagSafe stand, and Apple Watch with full-length band.
finish("Laptop", make_laptop(), (1.005, -0.540, top), [laptop_lid, bezel, lid_mark])
finish("Charger", make_charger(), (0.90, -0.305, top), [stand_metal, coil, phone_frame, phone_glass, bezel], rot=(0, 0, math.radians(26)))
finish("Watch", make_watch(), (1.075, -0.320, top), [strap, watch_case, watch_face, watch_hand], rot=(0, 0, math.radians(42)))

# Stealth matte-gunmetal SFF PC tower on the floor between the standing-desk feet.
finish("Pc", make_pc(), (0.14, -0.74, floor_z), [case_m, panel_m, aluminum])

finish("Chair", make_chair(), (0.50, 0.12, floor_z - 0.025), [graphite, pellicle])

# Verify exact 3D triangle mesh intersections across all desk items before exporting.
from mathutils.bvhtree import BVHTree
bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()
desk_check_names = [
    "MonitorL", "MonitorR", "MonitorArm", "RiserMetal", "RiserShelf", "TbDock",
    "NvmeDrive", "AudioDac", "StreamDeck", "SpeakerL", "SpeakerR", "Headphones",
    "StandKeypad", "DeskMat", "Keyboard", "KeebCable", "Mouse", "Airpods", "Mic", "Iem",
    "DeskWiring", "Coaster", "Mug", "Laptop", "Charger", "Watch", "LampClamp", "StandBase", "Pc", "Chair",
]
intended_touch = {
    frozenset(("MonitorL", "MonitorArm")),
    frozenset(("MonitorR", "MonitorArm")),
    frozenset(("RiserMetal", "RiserShelf")),
    frozenset(("RiserMetal", "TbDock")),
    frozenset(("RiserMetal", "NvmeDrive")),
    frozenset(("RiserShelf", "AudioDac")),
    frozenset(("RiserShelf", "Airpods")),
    frozenset(("DeskMat", "Keyboard")),
    frozenset(("DeskMat", "KeebCable")),
    frozenset(("Keyboard", "KeebCable")),
    frozenset(("TbDock", "KeebCable")),
    frozenset(("AudioDac", "Iem")),
    frozenset(("DeskMat", "Mouse")),
    frozenset(("DeskMat", "StreamDeck")),
    frozenset(("DeskMat", "Iem")),
    frozenset(("StreamDeck", "DeskWiring")),
    frozenset(("Mic", "DeskWiring")),
    frozenset(("NvmeDrive", "DeskWiring")),
    frozenset(("TbDock", "DeskWiring")),
    frozenset(("AudioDac", "DeskWiring")),
    frozenset(("DeskMat", "DeskWiring")),
    frozenset(("Coaster", "Mug")),
}
bvhs = {}
for nm in desk_check_names:
    ob = bpy.data.objects.get(nm)
    if not ob:
        continue
    bm_chk = bmesh.new()
    bm_chk.from_object(ob, depsgraph)
    bm_chk.transform(ob.matrix_world)
    bvhs[nm] = BVHTree.FromBMesh(bm_chk, epsilon=0.0)
    bm_chk.free()
for i, a in enumerate(desk_check_names):
    if a not in bvhs:
        continue
    for b in desk_check_names[i + 1:]:
        if b not in bvhs or frozenset((a, b)) in intended_touch:
            continue
        hits = bvhs[a].overlap(bvhs[b])
        if hits:
            print(f"MESH_OVERLAP: {a} <-> {b} ({len(hits)} tri pairs)")

room_check_names = [
    "BedFrame", "BedUpholstery", "Mattress", "Duvet", "Throw", "Pillows", "Cat", "Ceiling", "Downlights",
    "Rug", "SlatPanel", "Curtain0", "Curtain1", "CurtainTrack", "Sill", "Pot", "Plant", "Sconce", "Shelf",
    "ShelfBooks", "ShelfStack", "Vase", "WallPrint", "DeskTop", "StandBase", "Chair", "MonitorArm", "LampClamp",
    "SpeakerL", "SpeakerR", "Laptop", "Headphones", "Pc",
    "Shelf2", "Pot2", "Plant2", "ShelfStack2", "Print2", "Print3", "Bulb", "Lamp", "WallRight",
]
room_touch = {
    frozenset(p) for p in (
        ("BedFrame", "BedUpholstery"), ("BedFrame", "Rug"), ("BedUpholstery", "Mattress"), ("BedUpholstery", "Pillows"),
        ("Mattress", "Pillows"), ("Mattress", "Duvet"), ("Duvet", "Cat"), ("Duvet", "Pillows"), ("Ceiling", "Downlights"),
        ("Ceiling", "CurtainTrack"), ("Ceiling", "SlatPanel"), ("Pot", "Sill"), ("Pot", "Plant"), ("Shelf", "ShelfBooks"), ("Shelf", "ShelfStack"),
        ("Shelf", "Vase"), ("Curtain0", "CurtainTrack"), ("Curtain1", "CurtainTrack"), ("DeskTop", "StandBase"),
        ("DeskTop", "MonitorArm"), ("DeskTop", "LampClamp"), ("DeskTop", "SpeakerL"), ("DeskTop", "SpeakerR"),
        ("DeskTop", "Laptop"), ("DeskTop", "Headphones"), ("BedUpholstery", "Duvet"),
        ("Shelf2", "Pot2"), ("Shelf2", "ShelfStack2"), ("Pot2", "Plant2"),
        ("WallRight", "Print2"), ("WallRight", "Print3"), ("WallRight", "Shelf2"), ("Lamp", "Bulb"), ("Lamp", "LampClamp"),
        ("Bulb", "LampClamp"), ("WallRight", "Ceiling"), ("WallRight", "Curtain0"), ("WallRight", "CurtainTrack"),
    )
}
for nm in room_check_names:
    ob = bpy.data.objects.get(nm)
    if not ob or nm in bvhs:
        continue
    bm_chk = bmesh.new()
    bm_chk.from_object(ob, depsgraph)
    bm_chk.transform(ob.matrix_world)
    bvhs[nm] = BVHTree.FromBMesh(bm_chk, epsilon=0.0)
    bm_chk.free()
for i, a in enumerate(room_check_names):
    for b in room_check_names[i + 1:]:
        if a not in bvhs or b not in bvhs or frozenset((a, b)) in room_touch:
            continue
        if a in desk_check_names and b in desk_check_names:
            continue
        hits = bvhs[a].overlap(bvhs[b])
        if hits:
            print(f"MESH_OVERLAP: {a} <-> {b} ({len(hits)} tri pairs)")

world_uv_pass()

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format="GLB",
    export_apply=True,
    export_yup=True,
)
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
print("exported", OUT_GLB)
