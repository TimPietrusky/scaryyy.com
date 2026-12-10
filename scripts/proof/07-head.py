"""Jo's head alone and large, to look at: front, three-quarter, profile and back, in the room's own light and in
plain soft light.

    blender -b assets-src/proof/people.blend -P scripts/proof/07-head.py -- <out.png> [frame] [soft]

Writes one sheet: the top row is the head where he stands in the room at that frame (default: on his feet behind
the couch, a metre from the lamp), lit by the room and by nothing else; the bottom row is the same head alone
under an even grey sky with one soft lamp. Each head is about a thousand pixels tall. With `soft`, only the
bottom row (it is the quick one).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
out = os.path.abspath(argv[0])
frame = int(argv[1]) if len(argv) > 1 else 182
soft_only = "soft" in argv[2:]
scene = bpy.context.scene
scene.frame_set(frame)
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()

jo = [o for o in scene.objects if o.get("person") == "jo"]
arm = next(o for o in jo if o.type == "ARMATURE")
eyes = next((o for o in jo if o.name == "jo_eyes"), None)
skin = next((o for o in jo if o.name == "jo_skin"), None)


def world_points(o):
    ev = o.evaluated_get(deps)
    me = ev.to_mesh()
    pts = [ev.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    return pts


# Which way his face looks: from the middle of his head out between his eyes.
head_bone = arm.pose.bones["head"]
base = arm.matrix_world @ head_bone.head
if eyes is not None:
    pts = world_points(eyes)
    mid = sum(pts, Vector()) / len(pts)
    axis = max(((p - mid) for p in pts), key=lambda v: v.length).normalized()
    left = [p for p in pts if (p - mid).dot(axis) > 0]
    right = [p for p in pts if (p - mid).dot(axis) <= 0]
    l, r = sum(left, Vector()) / len(left), sum(right, Vector()) / len(right)
    across = (l - r).normalized()
    centre = base + (arm.matrix_world.to_3x3() @ (head_bone.tail - head_bone.head)) * 0.0 + Vector((0, 0, 0))
    up = (arm.matrix_world.to_3x3() @ head_bone.y_axis).normalized()
    forward = (mid - base)
    forward -= up * forward.dot(up)
    forward -= across * forward.dot(across)
    forward.normalize()
    target = mid - forward * 0.085 + up * 0.012
else:
    up = (arm.matrix_world.to_3x3() @ head_bone.y_axis).normalized()
    forward = -(arm.matrix_world.to_3x3() @ head_bone.z_axis).normalized()
    across = up.cross(forward)
    target = base + up * 0.11
# (His right is the side this game's camera sees when he walks to the door.)
side = -across if across.dot(forward.cross(up)) > 0 else across
VIEWS = {
    "front": forward,
    "three-quarter": (forward + side * 0.9).normalized(),
    "profile": side,
    "back": (-forward + side * 0.35).normalized(),
}

cam = bpy.data.objects.new("head_cam", bpy.data.cameras.new("head_cam"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = 0.4
cam.data.clip_start = 0.01
scene.render.engine = "CYCLES"
scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 900, 1100, 100
scene.render.use_border = False
scene.render.use_compositing = False
scene.render.use_motion_blur = False
scene.render.film_transparent = False
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.view_settings.view_transform = "AgX"
scene.view_settings.exposure = 1.0
cam.data.ortho_scale = 0.4 * 1100 / 900 * 0.9
# (Its single views are kept out of the way, under assets-src/proof/head-views/.)
tmp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets-src", "proof", "head-views")
os.makedirs(tmp, exist_ok=True)


def shoot(tag, direction, distance):
    cam.location = target + direction * distance
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    # (Nothing nearer than his head: the couch, the lamp or her may stand between.)
    cam.data.clip_start = distance - 0.3
    scene.render.filepath = os.path.join(tmp, tag + ".png")
    bpy.ops.render.render(write_still=True)
    return scene.render.filepath


files = {}
# 1. in the room, as the room lights him
for o in scene.objects:
    if o.get("person") == "ghost":
        o.hide_render = True
if not soft_only:
    for name, d in VIEWS.items():
        files[("room", name)] = shoot(f"room_{name}", d, 0.9)
# 2. alone, under an even sky and one soft lamp
for o in scene.objects:
    o.hide_render = o.get("person") != "jo" and o is not cam
world = bpy.data.worlds.new("head_sky")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.5, 0.5, 1.0)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.45
scene.world = world
key = bpy.data.objects.new("head_key", bpy.data.lights.new("head_key", "AREA"))
key.data.size = 1.2
key.data.energy = 32.0
scene.collection.objects.link(key)
key.location = target + (forward + side * 0.6 + up * 0.7).normalized() * 1.6
key.rotation_euler = (target - key.location).to_track_quat("-Z", "Y").to_euler()
scene.view_settings.exposure = 0.0
for name, d in VIEWS.items():
    files[("soft", name)] = shoot(f"soft_{name}", d, 0.9)

rows = []
for light in (("soft",) if soft_only else ("room", "soft")):
    row = []
    for name in VIEWS:
        img = bpy.data.images.load(files[(light, name)])
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        row.append(px.reshape(h, w, 4))
    rows.append(np.concatenate(row, axis=1))
sheet = np.concatenate(rows[::-1], axis=0)  # (pixels run bottom row first)
res = bpy.data.images.new("head_sheet", sheet.shape[1], sheet.shape[0], alpha=False)
res.pixels.foreach_set(sheet.ravel())
res.filepath_raw = out
res.file_format = "PNG"
res.save()
print("wrote", out, sheet.shape[1], "x", sheet.shape[0], "| frame", frame)
