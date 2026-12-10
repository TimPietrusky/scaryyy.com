"""Shared by the proof's Blender steps: where things are, the camera, and the render settings.

The game's axes are x right, y up, z toward the viewer; Blender's are x right, z up, -y toward the viewer.
"""
import json
import math
import os

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "proof")
EXPORT = os.path.join(SRC, "export")
RENDERS = os.path.join(SRC, "renders")
BLEND = os.path.join(SRC, "room.blend")
# The same steps build the WHOLE house for the game itself (scripts/prerender/): PROOF_FRAME=house.
HOUSE = os.environ.get("PROOF_FRAME") == "house"
PRE = os.path.join(ROOT, "assets-src", "prerender")
if HOUSE:
    BLEND = os.path.join(PRE, "house.blend")
    RENDERS = os.path.join(PRE, "renders")

with open(os.path.join(EXPORT, "manifest.json")) as f:
    MANIFEST = json.load(f)


def use_motion():
    """What 03-people.py found when it laid captured motion on Jo: the reaction's beats and where it ends."""
    path = os.path.join(EXPORT, "motion.json")
    if os.path.exists(path):
        with open(path) as fh:
            m = json.load(fh)
        MANIFEST["beats"].update({k: v for k, v in m["beats"].items() if v is not None})
        MANIFEST["clips"]["jo"]["react"]["to"] = m["react_to"]

# The frame: the game's cutaway camera (orthographic, looking straight at the open front, tipped 9 degrees
# down), cropped to the living room: from just outside its left wall to the hall door, from the cut ends of the
# ground floor's boards and joists up to the top of the floor that is cut through over the room (section.py).
# 16:9. (The footing and the ground in front of the house are below the frame.)
PITCH = math.radians(9)
V_TOP = 2.30
V_FOOT = -0.93
X0 = -0.20
X1 = X0 + (V_TOP - V_FOOT) * 16 / 9
WIDTH, HEIGHT = 2560, 1440
FRAME_W = X1 - X0
FRAME_H = FRAME_W * HEIGHT / WIDTH
V_BOTTOM = V_TOP - FRAME_H
LIGHT_GROUPS = ["lamp", "tv", "rest"]
if HOUSE:
    # The game's whole cutaway: the house, the garden strip beside it with the street lamp and the path, the roof
    # and sky over it and the ground in front of it, at 256 pixels a metre. The game's camera shows a part of
    # this, at whatever size the window is; what it can frame is in src/render/stage.ts (layoutCutaway) and the
    # intro's shots (src/game/intro.ts): x from -0.4 to 13.3, and a margin for the camera's drift.
    V_TOP, V_FOOT = 8.6, -2.9
    X0, X1 = -1.2, 13.8
    WIDTH, HEIGHT = 3840, 2944
    FRAME_W = X1 - X0
    FRAME_H = FRAME_W * HEIGHT / WIDTH
    V_BOTTOM = V_TOP - FRAME_H
    # One pass for each light the simulation can switch (the lamp, the pendant), one for the television (which
    # flickers), and one for everything that is always on.
    LIGHT_GROUPS = ["lamp", "pendant", "tv", "rest"]


def b(x, y, z):
    """A point of the game's, in Blender's axes."""
    return Vector((x, -z, y))


def to_screen(p):
    """A Blender point as a pixel of the full frame (x right, y down), and its depth along the view."""
    x, y, z = p[0], -p[1], p[2]  # back to the game's x, z, y
    gx, gz, gy = x, y, z
    u = gx
    v = gy * math.cos(PITCH) - gz * math.sin(PITCH)
    depth = -(gy * -math.sin(PITCH) + gz * -math.cos(PITCH))  # along the view, growing away from the camera is negative z
    px = (u - X0) / FRAME_W * WIDTH
    py = (V_TOP - v) / FRAME_H * HEIGHT
    return px, py, -depth


def make_camera(scene):
    cam = bpy.data.cameras.new("cutaway")
    cam.type = "ORTHO"
    cam.ortho_scale = FRAME_W
    cam.clip_start = 1.0
    cam.clip_end = 200.0
    ob = bpy.data.objects.new("cutaway", cam)
    scene.collection.objects.link(ob)
    ob.rotation_euler = (math.radians(90) - PITCH, 0.0, 0.0)
    u = (X0 + X1) / 2
    v = (V_TOP + V_BOTTOM) / 2
    gz = 2.3
    gy = (v + gz * math.sin(PITCH)) / math.cos(PITCH)
    centre = b(u, gy, gz)
    fwd = Vector((0.0, math.cos(PITCH), -math.sin(PITCH)))
    ob.location = centre - fwd * 40.0
    scene.camera = ob
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.resolution_percentage = 100
    return ob


def cycles(scene, samples=256, noise=0.02):
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = "GPU"
    except Exception as e:
        print("GPU not used:", e)
    c = scene.cycles
    c.samples = samples
    c.use_adaptive_sampling = True
    c.adaptive_threshold = noise
    c.adaptive_min_samples = 32
    c.max_bounces = 10
    c.diffuse_bounces = 8
    c.glossy_bounces = 4
    c.transmission_bounces = 8
    c.volume_bounces = 1
    c.transparent_max_bounces = 24
    # (A clamp on bounced light is what keeps fireflies out, and it is also what takes the room's fill away: at 6
    # it was eating the light the lamp's pool hands on to the rest of the room. It is left loose; the samples and
    # the denoiser deal with what speckle that leaves.)
    c.sample_clamp_indirect = 40.0
    c.sample_clamp_direct = 0.0
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 0.5
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    try:
        c.denoising_prefilter = "ACCURATE"
    except Exception:
        pass
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.display_settings.display_device = "sRGB"
    scene.render.use_persistent_data = True


def outputs(scene, directory, name):
    """
    One render, every light: the three light groups are denoised one by one (Cycles only denoises the sum) and
    written, with the alpha and the depth, as one multi-layer EXR in linear light: <directory>/<name>.exr with
    the layers lamp, tv, rest, alpha, depth.
    """
    tree = bpy.data.node_groups.get("proof_out")
    if tree:
        bpy.data.node_groups.remove(tree)
    tree = bpy.data.node_groups.new("proof_out", "CompositorNodeTree")
    scene.compositing_node_group = tree
    rl = tree.nodes.new("CompositorNodeRLayers")
    out = tree.nodes.new("CompositorNodeOutputFile")
    out.directory = directory
    out.file_name = name
    out.format.media_type = "MULTI_LAYER_IMAGE"
    out.format.file_format = "OPEN_EXR_MULTILAYER"
    out.format.color_depth = "16"
    out.format.exr_codec = "ZIP"
    out.file_output_items.clear()
    for g in LIGHT_GROUPS:
        item = out.file_output_items.new("RGBA", g)
        dn = tree.nodes.new("CompositorNodeDenoise")
        dn.inputs["HDR"].default_value = True
        dn.inputs["Prefilter"].default_value = "Accurate"
        tree.links.new(rl.outputs[f"Combined_{g}"], dn.inputs["Image"])
        tree.links.new(rl.outputs["Denoising Albedo"], dn.inputs["Albedo"])
        tree.links.new(rl.outputs["Denoising Normal"], dn.inputs["Normal"])
        tree.links.new(dn.outputs["Image"], out.inputs[item.name])
    for label, src in (("alpha", "Alpha"), ("depth", "Depth")):
        item = out.file_output_items.new("FLOAT", label)
        tree.links.new(rl.outputs[src], out.inputs[item.name])
    scene.render.use_compositing = True
    return out


def silver_bare_glass(scene):
    """The bathroom mirror's glass comes out of the game without a material (the game draws its reflection with a
    shader of its own), and a mesh with none renders as blank white card. It is given old, dark silvering: it
    mirrors the room, a good deal darker than the room is, as the game's own mirror reads."""
    import bpy

    done = []
    for o in scene.objects:
        if o.type != "MESH" or any(sl.material for sl in o.material_slots):
            continue
        m = bpy.data.materials.get("mirror_glass") or bpy.data.materials.new("mirror_glass")
        m.use_nodes = True
        p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        p.inputs["Base Color"].default_value = (0.2, 0.235, 0.29, 1.0)
        p.inputs["Metallic"].default_value = 1.0
        p.inputs["Roughness"].default_value = 0.05
        if o.material_slots:
            o.material_slots[0].material = m
        else:
            o.data.materials.append(m)
        done.append(o.name)
    return done
