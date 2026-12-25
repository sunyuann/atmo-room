"""Renders the clay previews used in the docs (docs/media/blender-*.png).

    blender --background --python blender/render_previews.py

Uses the fast Workbench engine, so it takes a few seconds. Run build_room.py first so room.blend is current.
"""
import math
import os

import bpy
import mathutils

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "media")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "blender", "room.blend"))

# Show each material's own colour in the viewport so the clay render reads as the real room.
for mat in bpy.data.materials:
    if mat.node_tree:
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bc = bsdf.inputs["Base Color"].default_value
            mat.diffuse_color = (bc[0], bc[1], bc[2], 1.0)
            mat.metallic = bsdf.inputs["Metallic"].default_value
            mat.roughness = bsdf.inputs["Roughness"].default_value

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.image_settings.file_format = "PNG"
shading = scene.display.shading
shading.light = "STUDIO"
shading.show_shadows = True
shading.show_cavity = True
shading.cavity_type = "BOTH"
shading.show_specular_highlight = True

cam_data = bpy.data.cameras.new("PreviewCam")
cam = bpy.data.objects.new("PreviewCam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam


def shoot(name, eye, target, fov=50, w=1600, h=900, hide=()):
    cam.location = mathutils.Vector(eye)
    cam.rotation_euler = (mathutils.Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam_data.angle = math.radians(fov)
    cam_data.clip_start = 0.01
    scene.render.resolution_x, scene.render.resolution_y = w, h
    shading.color_type = "MATERIAL"
    shading.show_object_outline = True
    for n in hide:
        ob = bpy.data.objects.get(n)
        if ob:
            ob.hide_render = True
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    for n in hide:
        ob = bpy.data.objects.get(n)
        if ob:
            ob.hide_render = False
    print("saved", scene.render.filepath)


# The doorway: the same view the web app opens with.
shoot("blender-room.png", (0.45, 2.1, 1.55), (0.45, -1.2, 1.05), fov=62, hide=("Ceiling",))
# The desk, up close.
shoot("blender-desk.png", (0.45, 0.34, 1.18), (0.45, -0.46, 0.80), fov=50, hide=("Chair",))
