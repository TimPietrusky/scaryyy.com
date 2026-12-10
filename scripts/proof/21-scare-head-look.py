"""Looks at a head for the jump scare: turntable stills of a scan as it came, or of the packed head.

    blender -b -P scripts/proof/21-scare-head-look.py -- scan <file.glb> <out folder> [size] [turn]
    blender -b -P scripts/proof/21-scare-head-look.py -- packed <head.json> <out folder> [size] [jaw 0..1]

`scan`: the model as the 3D service returned it, turned by `turn` degrees about the upright so that it stands as
Blender stands things (Z up, the face toward -Y; Tripo's comes facing +X, so -90), drawn twice from each side: its own colour with no light at all (what the picture on it is), and plain
grey clay under one soft light (what the shape is). Straight-on views are without perspective, to measure on:
their scale is printed and written to <out>/views.json (metres across the picture, where the middle is).

`packed`: the head as the page gets it (the pack step's head.json + its arrays and picture), with the jaw turned
by the jaw weights, lit by a soft sky and a key light: front, 30 and 60 degrees each way, from below, and close on
the mouth and on the eyes.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
mode, src, out = argv[0], os.path.abspath(argv[1]), os.path.abspath(argv[2])
size = int(argv[3]) if len(argv) > 3 else 1024
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = "GPU"
except Exception as e:  # the CPU does it too
    print("cycles on the CPU:", e)
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = size
scene.render.film_transparent = False
scene.view_settings.view_transform = "Standard"
scene.render.image_settings.file_format = "PNG"
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]


def camera(name, at, to, ortho=None, lens=85.0):
    cam = bpy.data.cameras.new(name)
    ob = bpy.data.objects.new(name, cam)
    scene.collection.objects.link(ob)
    ob.location = at
    d = Vector(to) - Vector(at)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    if ortho:
        cam.type = "ORTHO"
        cam.ortho_scale = ortho
    else:
        cam.lens = lens
    cam.clip_start, cam.clip_end = 0.01, 50
    return ob


def shot(cam, file):
    scene.camera = cam
    scene.render.filepath = file
    bpy.ops.render.render(write_still=True)


def flat_material(image):
    m = bpy.data.materials.new("flat")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    e = nt.nodes.new("ShaderNodeEmission")
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = image
    nt.links.new(t.outputs["Color"], e.inputs["Color"])
    nt.links.new(e.outputs["Emission"], o.inputs["Surface"])
    return m


def lit_material(image=None, colour=(0.6, 0.6, 0.6)):
    m = bpy.data.materials.new("lit")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.6
    if image:
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = image
        m.node_tree.links.new(t.outputs["Color"], b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = (*colour, 1)
    return m


def key_light(strength=3.0):
    for o in [o for o in scene.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o)
    l = bpy.data.lights.new("key", "AREA")
    l.energy, l.size = strength * 40, 1.2
    ob = bpy.data.objects.new("key", l)
    scene.collection.objects.link(ob)
    ob.location = (0.6, -1.6, 0.9)
    ob.rotation_euler = (Vector((0, 0, 0)) - ob.location).to_track_quat("-Z", "Y").to_euler()


if mode == "scan":
    bpy.ops.import_scene.gltf(filepath=src)
    meshes = [o for o in scene.objects if o.type == "MESH"]
    for o in meshes:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.rotation_mode = "XYZ"
    ob.rotation_euler = (0, 0, math.radians(float(argv[4]) if len(argv) > 4 else 0.0))
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    co = np.array([v.co[:] for v in ob.data.vertices])
    lo, hi = co.min(0), co.max(0)
    print("scan: points", len(co), "triangles", len(ob.data.polygons), "box", lo.round(4), hi.round(4), "size", (hi - lo).round(4))
    images = [n.image for m in ob.data.materials if m and m.use_nodes for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    print("scan: pictures", [(i.name, i.size[:]) for i in images])
    base = None
    for m in ob.data.materials:
        if not (m and m.use_nodes):
            continue
        b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if b and b.inputs["Base Color"].is_linked:
            base = b.inputs["Base Color"].links[0].from_node.image
    base = base or (images[0] if images else None)
    mid = (lo + hi) / 2
    span = float((hi - lo).max()) * 1.08
    R = span * 3
    views = {"front": (0, -1, 0), "back": (0, 1, 0), "left": (1, 0, 0), "right": (-1, 0, 0), "q_left": (0.7071, -0.7071, 0), "q_right": (-0.7071, -0.7071, 0), "below": (0, -0.82, -0.57), "top": (0, -0.01, 1)}
    # ("left" is the side at +X: HER left if her face is toward -Y)
    cams = {n: camera(n, tuple(mid + np.array(d) * R), tuple(mid), ortho=span) for n, d in views.items()}
    json.dump({"mid": mid.tolist(), "span": span, "size": size, "lo": lo.tolist(), "hi": hi.tolist(), "views": views}, open(os.path.join(out, "views.json"), "w"), indent=1)
    for look in ("colour", "clay"):
        ob.data.materials.clear()
        if look == "colour":
            ob.data.materials.append(flat_material(base))
            bg.inputs["Color"].default_value = (0.18, 0.18, 0.18, 1)
            bg.inputs["Strength"].default_value = 1.0
            scene.cycles.samples = 4
        else:
            ob.data.materials.append(lit_material())
            bg.inputs["Color"].default_value = (0.5, 0.5, 0.5, 1)
            bg.inputs["Strength"].default_value = 0.35
            key_light(2.5)
            scene.cycles.samples = 32
            for p in ob.data.polygons:
                p.use_smooth = True
        for n, cam in cams.items():
            if look == "clay" and n in ("back", "top"):
                continue
            shot(cam, os.path.join(out, f"{look}_{n}.png"))
    print("scan: looked at", src)

if mode == "packed":
    # argv: packed <pack folder> <out folder> [size] [jaw: how far SHUT, 0..1] [names of the views, comma separated]
    shut = float(argv[4]) if len(argv) > 4 else 0.0
    wanted = argv[5].split(",") if len(argv) > 5 else None
    meta = json.load(open(os.path.join(src, "head.json")))
    rd = lambda n, t, k: np.fromfile(os.path.join(src, f"head.{n}.bin"), t).reshape(-1, k)
    pos, nor, uv, idx = rd("pos", "<f4", 3).astype(float), rd("nor", "<f4", 3), rd("uv", "<f4", 2), rd("index", "<u4", 3)
    part, jaw = rd("part", "u1", 1)[:, 0], rd("jaw", "u1", 1)[:, 0] / 255.0
    # the jaw, as the page turns it: about the X axis through jawPivot, shut by jawAngle times the weight
    piv = np.array(meta["jawPivot"])
    a = -np.radians(meta["jawAngle"]) * shut * jaw
    rel = pos - piv
    cy, sy = np.cos(a), np.sin(a)
    # (turning the chin UP and forward: y' = y cos - z sin, z' = y sin + z cos, with a negative for the contract's "-")
    pos = np.stack([pos[:, 0], piv[1] + rel[:, 1] * cy - rel[:, 2] * sy, piv[2] + rel[:, 1] * sy + rel[:, 2] * cy], 1)
    B = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)  # the contract's axes to Blender's
    me = bpy.data.meshes.new("head")
    me.from_pydata(B(pos).tolist(), [], idx.tolist())
    me.update()
    uvl = me.uv_layers.new(name="uv")
    li = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get("vertex_index", li)
    uvb = uv[li].copy()
    uvb[:, 1] = 1 - uvb[:, 1]
    uvl.data.foreach_set("uv", uvb.ravel())
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new("head", me)
    scene.collection.objects.link(ob)
    look = os.environ.get("LOOK", "lit")
    if look == "parts":
        cols = np.array([(0.8, 0.75, 0.7), (0.35, 0.05, 0.05), (1, 1, 0.3), (0.3, 1, 0.4), (1, 0.3, 0.8), (0.3, 0.6, 1), (0.2, 0.9, 1), (0.95, 0.6, 0.2)])
        ca = me.color_attributes.new("c", "FLOAT_COLOR", "POINT")
        c = cols[part] * (0.35 + 0.65 * jaw[:, None]) if os.environ.get("JAW") else cols[part]
        if os.environ.get("JAW"):
            c = np.stack([jaw, 0.15 + 0 * jaw, 1 - jaw], 1)
        if os.environ.get("STREAM"):  # chest or fade, from 0 (blue) to 255 (red)
            w_ = np.fromfile(os.path.join(src, f"head.{os.environ['STREAM']}.bin"), "u1") / 255.0
            c = np.stack([w_, 0.15 + 0 * w_, 1 - w_], 1)
        ca.data.foreach_set("color", np.concatenate([c, np.ones((len(c), 1))], 1).ravel())
        m = bpy.data.materials.new("parts")
        m.use_nodes = True
        at = m.node_tree.nodes.new("ShaderNodeAttribute")
        at.attribute_name = "c"
        m.node_tree.links.new(at.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
        me.materials.append(m)
    else:
        image = bpy.data.images.load(os.path.join(src, "head.png"))
        m = lit_material(image)
        m.use_backface_culling = True
        me.materials.append(m)
        # the normal map, as the page lights with it (tangent space, green up); NORMAL=0 leaves it out
        np_ = os.path.join(src, "head.normal.png")
        if os.path.exists(np_) and os.environ.get("NORMAL", "1") != "0":
            ni = bpy.data.images.load(np_)
            ni.colorspace_settings.name = "Non-Color"
            tn = m.node_tree.nodes.new("ShaderNodeTexImage")
            tn.image = ni
            nm = m.node_tree.nodes.new("ShaderNodeNormalMap")
            nm.inputs["Strength"].default_value = float(os.environ.get("NORMAL", "1"))
            m.node_tree.links.new(tn.outputs["Color"], nm.inputs["Color"])
            for n in m.node_tree.nodes:
                if n.type == "BSDF_PRINCIPLED":
                    m.node_tree.links.new(nm.outputs["Normal"], n.inputs["Normal"])
    # backs of triangles are not drawn by the page: show a hole as a hole (pure green behind a back face)
    m = me.materials[0]
    nt = m.node_tree
    outn = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = outn.inputs["Surface"].links[0].from_node
    mix = nt.nodes.new("ShaderNodeMixShader")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    # (HOLES=green paints the back of a triangle green, to find one; as the page has it, a back is not there at all)
    if os.environ.get("HOLES") == "green":
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (0, 1, 0, 1)
    else:
        em = nt.nodes.new("ShaderNodeBsdfTransparent")
        scene.cycles.transparent_max_bounces = 32
    nt.links.new(geo.outputs["Backfacing"], mix.inputs["Fac"])
    nt.links.new(bsdf.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], outn.inputs["Surface"])
    bg.inputs["Color"].default_value = (0.42, 0.44, 0.48, 1)
    bg.inputs["Strength"].default_value = 0.55
    key_light(1.6)
    scene.cycles.samples = 48
    eye_mid = (np.array(meta["eyeL"]) + np.array(meta["eyeR"])) / 2
    mouth = np.array(meta["mouth"])
    face_c = np.array([0, (eye_mid[1] + meta["chin"][1]) / 2 + 0.02, 0.0])
    cb = lambda p: (p[0], -p[2], p[1])

    def orbit(deg, up=0.0, dist=0.75, at=face_c):
        r, e = math.radians(deg), math.radians(up)
        d = np.array([math.sin(r) * math.cos(e), math.sin(e), math.cos(r) * math.cos(e)])
        return cb(at + d * dist), cb(at)

    shots = {
        "front": (*orbit(0), 85), "left30": (*orbit(30), 85), "right30": (*orbit(-30), 85), "left60": (*orbit(60), 85), "right60": (*orbit(-60), 85),
        "left90": (*orbit(90), 85), "back": (*orbit(180), 85), "below": (*orbit(0, -38), 85), "above": (*orbit(0, 30), 85),
        "mouth": (*orbit(0, -4, 0.34, mouth + np.array([0, -0.008, 0])), 85), "mouth_left": (*orbit(32, -6, 0.34, mouth + np.array([0, -0.008, 0])), 85),
        "eyes": (*orbit(0, 0, 0.34, eye_mid), 85), "eyes_left": (*orbit(35, 4, 0.34, eye_mid), 85),
        # as the scare has her: the face filling the frame from brow to chin, a wide lens a hand's width away
        "lunge": (*orbit(0, -3, 0.20, np.array([0, (eye_mid[1] + meta["chin"][1]) / 2 + 0.012, 0.06])), 24),
    }
    tag = "" if shut == 0 else f"_shut{int(shut * 100)}"
    for name, (at, to, lens) in shots.items():
        if wanted and name not in wanted:
            continue
        shot(camera(name, at, to, lens=lens), os.path.join(out, f"{'parts_' if look == 'parts' else ''}{name}{tag}.png"))
    print("packed: looked at", src)
