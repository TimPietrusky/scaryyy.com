"""Step 3 of the proof: Jo and the pale woman, in the room, shaded for film.

    blender -b -P scripts/proof/03-people.py

Reads assets-src/proof/room.blend (step 2) and the two people from step 1 (the game's own models, Jo with the
animation the game's own poses make), and writes assets-src/proof/people.blend.

The people are the game's: same meshes, same maps, same skeleton, same poses. What is added:

  * skin that scatters light under its surface (the map that tells the game what is skin tells Cycles too);
  * real hair: strands grown as curves from each person's own hair surface, shaded as hair. Jo's is short, dark
    and tousled; hers is long, straight and black, combed down over the hair she already has, so it hangs over
    her face as it does in the game;
  * cloth with sheen; the mesh subdivided once, so no outline is made of straight pieces;
  * the pale woman stays cold: her skin scatters blue-grey, a trace of her own cold light is left in her, and
    her edges are a little see-through.

Jo's hair rides his head bone. She has no skeleton (the game's model of her has none): she and her hair sway
together, a fraction of a degree, about her feet.
"""
import json
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plib  # noqa: E402
import mocap  # noqa: E402
import skin  # noqa: E402
from plib import MANIFEST, ROOT, b  # noqa: E402

bpy.ops.wm.open_mainfile(filepath=plib.BLEND)
scene = bpy.context.scene
scene.render.fps = MANIFEST["fps"]
scene.frame_start = 0
scene.frame_end = int(MANIFEST["clips"]["jo"]["react"]["to"] * MANIFEST["fps"])

KIND = {"hair": (64, 46, 31), "skin": (230, 153, 128), "top": (77, 128, 204), "trousers": (102, 102, 115), "shoe": (179, 51, 51)}


def masks_for(pid):
    """
    The person's parts as one picture (scripts/people-trial/17-touchup.py paints them as flat colours): red is
    skin, green is hair, blue is cloth, alpha is shoe. Spread a few texels past each island's edge, so that a
    seam never reads the black between islands.
    """
    src = bpy.data.images.load(os.path.join(ROOT, "assets-src", "people-trial", pid, "touchup", "kind.png"))
    src.colorspace_settings.name = "Non-Color"
    w, h = src.size
    px = np.empty(w * h * 4, dtype=np.float32)
    src.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[:, :, :3]
    lin = lambda c: np.array([v / 255 for v in c], dtype=np.float32)
    names = list(KIND)
    dist = np.stack([np.abs(px - lin(KIND[n])).sum(axis=2) for n in names], axis=0)
    # Find the flat colours actually used (they are the five most common non-black ones), nearest first.
    known = px.sum(axis=2) > 0.01
    best = dist.argmin(axis=0)
    label = np.where(known, best, -1)
    for _ in range(12):
        missing = label < 0
        if not missing.any():
            break
        grown = label.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            shifted = np.roll(label, (dy, dx), axis=(0, 1))
            take = missing & (grown < 0) & (shifted >= 0)
            grown[take] = shifted[take]
        label = grown
    out = np.zeros((h, w, 4), dtype=np.float32)
    out[:, :, 0] = label == names.index("skin")
    out[:, :, 1] = label == names.index("hair")
    out[:, :, 2] = (label == names.index("top")) | (label == names.index("trousers"))
    out[:, :, 3] = label == names.index("shoe")
    img = bpy.data.images.new(f"{pid}_parts", w, h, alpha=True, float_buffer=False, is_data=True)
    img.pixels.foreach_set(out.ravel())
    path = os.path.join(plib.SRC, f"{pid}_parts.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    img.pack()
    bpy.data.images.remove(src)
    return img, label, names


def box_blur(a, r):
    """A box blur by running sums (twice over, which is near enough a soft one)."""
    for _ in range(2):
        for axis in (0, 1):
            c = np.cumsum(np.concatenate([np.zeros_like(np.take(a, [0], axis=axis)), a], axis=axis), axis=axis)
            n = a.shape[axis]
            lo = np.clip(np.arange(n) - r, 0, n)
            hi = np.clip(np.arange(n) + r + 1, 0, n)
            a = (np.take(c, hi, axis=axis) - np.take(c, lo, axis=axis))
    return a


def even_cloth(image, label, part, strength):
    """
    The colour maps were made from pictures of a lit person, and the light is still in them: his trousers carry
    pale and dark patches the size of a hand that no lamp in this room put there. Inside one part of the clothing,
    what changes slowly across the cloth is taken out (each texel against the average round it) and what changes
    quickly (the weave, a seam, a crease) is kept.
    """
    w, h = image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    lh, lw = label.shape
    yy = (np.arange(h) * lh // h)[:, None]
    xx = (np.arange(w) * lw // w)[None, :]
    mask = (label[yy, xx] == part).astype(np.float32)
    if mask.sum() < 100:
        return image
    lum = px[:, :, :3].mean(axis=2)
    r = max(8, w // 28)
    near = box_blur(lum * mask, r) / np.maximum(box_blur(mask, r), 1e-4)
    mean = float((lum * mask).sum() / mask.sum())
    gain = np.clip(mean / np.maximum(near, 1e-3), 0.6, 1.7) ** strength
    gain = 1 + (gain - 1) * mask
    out = px.copy()
    out[:, :, :3] = np.clip(px[:, :, :3] * gain[:, :, None], 0, 1)
    flat = bpy.data.images.new(image.name + "_even", w, h, alpha=True)
    flat.pixels.foreach_set(out.ravel())
    flat.pack()
    print("cloth evened: part", part, "texels", int(mask.sum()), "gain", round(float(gain.min()), 2), "to", round(float(gain.max()), 2))
    return flat


def person_material(pid, parts, cold, label=None, names=None):
    folder = os.path.join(ROOT, "public", "people", pid)
    files = os.listdir(folder)
    colour = bpy.data.images.load(os.path.join(folder, next(f for f in files if f.startswith("Color_"))))
    if label is not None and not cold:
        colour = even_cloth(colour, label, names.index("trousers"), 0.85)
    normal = bpy.data.images.load(os.path.join(folder, next(f for f in files if f.startswith("NormalGL_"))))
    gloss = bpy.data.images.load(os.path.join(folder, "gloss.jpg"))
    normal.colorspace_settings.name = "Non-Color"
    gloss.colorspace_settings.name = "Non-Color"
    for img in (colour, normal, gloss):
        img.pack()
    m = bpy.data.materials.new(f"{pid}_film")
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")

    def tex(image):
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = image
        return n

    tc, tn, tg, tp = tex(colour), tex(normal), tex(gloss), tex(parts)
    tp.interpolation = "Closest"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tp.outputs["Color"], sep.inputs["Color"])
    skin, hair, cloth_mask = sep.outputs["Red"], sep.outputs["Green"], sep.outputs["Blue"]
    gsep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tg.outputs["Color"], gsep.inputs["Color"])

    # Colour: the person's own map. The maps were made from pictures lit for a picture; the game takes a little
    # of their colour and lift out (people.ts, GRADES) and so does this. Hair under the strands is darker still.
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Saturation"].default_value = 1.0 if cold else 0.82
    hsv.inputs["Value"].default_value = 1.0 if cold else 0.92
    nt.links.new(tc.outputs["Color"], hsv.inputs["Color"])
    under = nt.nodes.new("ShaderNodeMix")
    under.data_type = "RGBA"
    under.blend_type = "MULTIPLY"
    nt.links.new(hair, under.inputs[0])
    nt.links.new(hsv.outputs["Color"], under.inputs[6])
    under.inputs[7].default_value = (0.25, 0.25, 0.27, 1.0) if cold else (0.34, 0.34, 0.35, 1.0)
    base = under.outputs[2]
    # (She is pale because her cloth is white and her skin is pale: no tint is laid over her, and she is lit by the
    # lamp as anything white in the room is.)
    nt.links.new(base, bs.inputs["Base Color"])

    # Skin: light goes in, runs a few millimetres and comes out redder (or, for her, greyer and bluer).
    bs.subsurface_method = "RANDOM_WALK"
    sss = nt.nodes.new("ShaderNodeMath")
    sss.operation = "MULTIPLY"
    nt.links.new(skin, sss.inputs[0])
    sss.inputs[1].default_value = 0.5
    nt.links.new(sss.outputs[0], bs.inputs["Subsurface Weight"])
    # (Shallow: at a few millimetres a lamp behind him lit his neck and ears up red like a hand over a torch.)
    bs.inputs["Subsurface Radius"].default_value = (0.7, 0.75, 0.9) if cold else (1.0, 0.4, 0.25)
    bs.inputs["Subsurface Scale"].default_value = 0.003 if cold else 0.0035
    bs.inputs["Subsurface Anisotropy"].default_value = 0.6
    nt.links.new(gsep.outputs["Green"], bs.inputs["Roughness"])
    bs.inputs["Specular IOR Level"].default_value = 0.4
    # Cloth: the soft light cotton gives back at a grazing angle.
    sheen = nt.nodes.new("ShaderNodeMath")
    sheen.operation = "MULTIPLY"
    nt.links.new(cloth_mask, sheen.inputs[0])
    sheen.inputs[1].default_value = 0.6 if cold else 0.45
    nt.links.new(sheen.outputs[0], bs.inputs["Sheen Weight"])
    bs.inputs["Sheen Roughness"].default_value = 0.5
    # Skin has a thin wet layer over it (it is what puts a point of light in an eye and a line on a nose).
    wet = nt.nodes.new("ShaderNodeMath")
    wet.operation = "MULTIPLY"
    nt.links.new(skin, wet.inputs[0])
    wet.inputs[1].default_value = 0.25
    nt.links.new(wet.outputs[0], bs.inputs["Coat Weight"])
    bs.inputs["Coat Roughness"].default_value = 0.22
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = 1.0
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
    if not cold:
        # Cloth gathers where the body bends: creases across the limb at the knees, the hips and the waist. Where
        # (the `fold` attribute, written below from his joints) and which way they run (round the limb: the pattern
        # is stretched along it, in the place each point has when he stands at rest, so that it goes with him).
        where = nt.nodes.new("ShaderNodeAttribute")
        where.attribute_name = "fold"
        place = nt.nodes.new("ShaderNodeAttribute")
        place.attribute_name = "restp"
        stretch = nt.nodes.new("ShaderNodeMapping")
        stretch.inputs["Scale"].default_value = (7.0, 7.0, 34.0)
        nt.links.new(place.outputs["Vector"], stretch.inputs["Vector"])
        creases = nt.nodes.new("ShaderNodeTexNoise")
        creases.inputs["Scale"].default_value = 1.0
        creases.inputs["Detail"].default_value = 1.5
        creases.inputs["Roughness"].default_value = 0.45
        nt.links.new(stretch.outputs["Vector"], creases.inputs["Vector"])
        amount = nt.nodes.new("ShaderNodeMath")
        amount.operation = "MULTIPLY"
        nt.links.new(where.outputs["Fac"], amount.inputs[0])
        nt.links.new(cloth_mask, amount.inputs[1])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Distance"].default_value = 0.02
        nt.links.new(amount.outputs[0], bump.inputs["Strength"])
        nt.links.new(creases.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(nm.outputs["Normal"], bump.inputs["Normal"])
        nt.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    if cold:
        # (The socket for a light of her own is left wired, at nothing: she is lit by the room.)
        glow = nt.nodes.new("ShaderNodeMix")
        glow.data_type = "RGBA"
        glow.blend_type = "MULTIPLY"
        glow.inputs[0].default_value = 1.0
        nt.links.new(base, glow.inputs[6])
        glow.inputs[7].default_value = (0.7, 0.85, 1.0, 1.0)
        nt.links.new(glow.outputs[2], bs.inputs["Emission Color"])
        # (No light of her own: she is lit by the room, like everything in it. The socket is left wired for a level
        # that wants her to glow.)
        bs.inputs["Emission Strength"].default_value = 0.0
    return m


def hair_material(pid, cold):
    m = bpy.data.materials.new(f"{pid}_hair")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    hair = nt.nodes.new("ShaderNodeBsdfHairPrincipled")
    hair.parametrization = "MELANIN"
    hair.inputs["Melanin"].default_value = 0.95 if cold else 0.86
    hair.inputs["Melanin Redness"].default_value = 0.15 if cold else 0.1
    hair.inputs["Roughness"].default_value = 0.16 if cold else 0.3
    hair.inputs["Radial Roughness"].default_value = 0.35 if cold else 0.5
    hair.inputs["Coat"].default_value = 0.5 if cold else 0.25
    hair.inputs["Random Color"].default_value = 0.08
    hair.inputs["Random Roughness"].default_value = 0.15
    nt.links.new(hair.outputs[0], out.inputs["Surface"])
    return m


def import_person(pid):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(plib.EXPORT, f"{pid}.glb"), merge_vertices=True)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        # (The game's hair cards are the game's stand-in for strands; the importer's bone shape is nobody's.)
        if o.type == "MESH" and ("haircards" in o.name or o.name.startswith("Icosphere")):
            bpy.data.objects.remove(o, do_unlink=True)
    new = [o for o in bpy.data.objects if o not in before]
    body = max((o for o in new if o.type == "MESH"), key=lambda o: len(o.data.polygons))
    arm = next((o for o in new if o.type == "ARMATURE"), None)
    root = next(o for o in new if o.name.startswith(f"{pid}_root"))
    body.name = f"{pid}_body"
    for o in new:
        o["person"] = pid
    return body, arm, root


def evaluated_mesh(body):
    """The body as it stands now (skinned), in the world: vertices, faces, per-face part, and a tree to find the surface with."""
    deps = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(deps)
    me = ev.to_mesh()
    mw = body.matrix_world
    verts = [mw @ v.co for v in me.vertices]
    normals = [(mw.to_3x3() @ v.normal).normalized() for v in me.vertices]
    faces = [tuple(p.vertices) for p in me.polygons]
    uv = me.uv_layers.active.data
    face_uv = []
    for p in me.polygons:
        u = sum((uv[i].uv[0] for i in p.loop_indices)) / len(p.loop_indices)
        v = sum((uv[i].uv[1] for i in p.loop_indices)) / len(p.loop_indices)
        face_uv.append((u, v))
    ev.to_mesh_clear()
    return verts, normals, faces, face_uv


def make_curves(name, strands, radius_root, radius_tip, material):
    """Strands (lists of world points) as one hair-curves object."""
    data = bpy.data.hair_curves.new(name)
    data.add_curves([len(s) for s in strands])
    flat = np.array([c for s in strands for p in s for c in p], dtype=np.float32)
    data.points.foreach_set("position", flat)
    radii = np.concatenate([np.linspace(radius_root, radius_tip, len(s), dtype=np.float32) for s in strands])
    data.points.foreach_set("radius", radii)
    data.materials.append(material)
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    return ob


def clump(strands, cell, pull):
    """Hair lies in locks: strands that start near one another draw together toward their tips. At the size a
    head is in this picture, single strands are finer than a pixel and a head of them is one flat mass; locks,
    with the gaps between them, are what reads as hair and what breaks its outline."""
    cells = {}
    for s_ in strands:
        key = (round(s_[0].x / cell), round(s_[0].y / cell), round(s_[0].z / cell))
        cells.setdefault(key, []).append(s_)
    out = []
    for group in cells.values():
        centre = sum((s_[0] for s_ in group), Vector()) / len(group)
        for s_ in group:
            away = s_[0] - centre
            n = len(s_) - 1
            out.append([p - away * (pull * (i / n) ** 1.5) for i, p in enumerate(s_)])
    return out


def area_weighted_faces(verts, faces, keep, count, rng):
    areas = []
    for i, f in enumerate(faces):
        if not keep[i]:
            areas.append(0.0)
            continue
        a, b_, c = verts[f[0]], verts[f[1]], verts[f[2]]
        areas.append(((b_ - a).cross(c - a)).length / 2)
    total = sum(areas)
    cum = np.cumsum(areas)
    picks = np.searchsorted(cum, [rng.random() * total for _ in range(count)])
    return picks


# ------------------------------------------------------------------ Jo
jo_parts, jo_label, names = masks_for("jo")
jo_body, jo_arm, jo_root = import_person("jo")
jo_body.data.materials.clear()
jo_body.data.materials.append(person_material("jo", jo_parts, cold=False, label=jo_label, names=names))
for p in jo_body.data.polygons:
    p.use_smooth = True
sub = jo_body.modifiers.new("smooth", "SUBSURF")
sub.levels = 1
sub.render_levels = 1
sub.subdivision_type = "CATMULL_CLARK"

# His hair is grown in his rest pose and rides his head from then on.
action = jo_arm.animation_data.action if jo_arm and jo_arm.animation_data else None
root_action = jo_root.animation_data.action if jo_root.animation_data else None
print("jo: armature", jo_arm.name if jo_arm else None, "action", action.name if action else None, "frames", tuple(action.frame_range) if action else None, "root action", root_action.name if root_action else None)


def at_rest(fn):
    """Runs fn with Jo standing in his rest pose at the origin, then gives him his animation back."""
    saved = (jo_arm.animation_data.action, jo_root.animation_data.action if jo_root.animation_data else None)
    slots = (getattr(jo_arm.animation_data, "action_slot", None), getattr(jo_root.animation_data, "action_slot", None) if jo_root.animation_data else None)
    jo_arm.animation_data.action = None
    if jo_root.animation_data:
        jo_root.animation_data.action = None
    for pb in jo_arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    keep = (jo_root.location.copy(), jo_root.rotation_quaternion.copy())
    jo_root.location = (0, 0, 0)
    jo_root.rotation_mode = "QUATERNION"
    jo_root.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    try:
        return fn()
    finally:
        jo_arm.animation_data.action = saved[0]
        if slots[0] is not None:
            jo_arm.animation_data.action_slot = slots[0]
        if jo_root.animation_data:
            jo_root.animation_data.action = saved[1]
            if slots[1] is not None:
                jo_root.animation_data.action_slot = slots[1]
        jo_root.location, jo_root.rotation_quaternion = keep
        bpy.context.view_layer.update()


# Real skin: an MPFB body under his clothes wherever his skin shows (skin.py). PROOF_HEAD=0 keeps his generated
# head and gives him only the arms and hands.
HEAD = os.environ.get("PROOF_HEAD", "1") == "1"
_folder = os.path.join(ROOT, "public", "people", "jo")
_colour = bpy.data.images.load(os.path.join(_folder, next(f for f in os.listdir(_folder) if f.startswith("Color_"))), check_existing=True)
jo_new = skin.fit_jo(scene, jo_body, jo_arm, at_rest, jo_label, names, _colour, head=HEAD, sheet_dir=os.path.join(ROOT, "assets-src", "people-trial", "jo"))
jo_skin = jo_new["skin"]


def face_part(face_uv, label):
    h, w = label.shape
    out = []
    for u, v in face_uv:
        x = min(w - 1, max(0, int(u * w)))
        y = min(h - 1, max(0, int(v * h)))
        out.append(label[y, x])
    return out


def grow_jo():
    sub.show_viewport = False
    bpy.context.view_layer.update()
    verts, normals, faces, face_uv = evaluated_mesh(jo_body)
    part = face_part(face_uv, jo_label)
    hair_i = names.index("hair")
    keep = [p == hair_i for p in part]
    print("jo: hair faces", sum(keep), "of", len(faces))
    rng = random.Random(7)
    count = 22000
    picks = area_weighted_faces(verts, faces, keep, count, rng)
    top = max(v.z for v in verts)
    centre = Vector((sum(verts[f[0]].x for i, f in enumerate(faces) if keep[i]) / max(1, sum(keep)), sum(verts[f[0]].y for i, f in enumerate(faces) if keep[i]) / max(1, sum(keep)), 0))
    strands = []
    # Tousled: locks lean their own way (a few hundred of them), and every strand strays a little from its lock.
    locks = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.3, 0.8))).normalized(), rng.uniform(0.6, 1.3)) for _ in range(400)]
    lock_at = []
    for _ in range(400):
        f = faces[picks[rng.randrange(count)]]
        lock_at.append((verts[f[0]] + verts[f[1]] + verts[f[2]]) / 3)
    for fi in picks:
        f = faces[fi]
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1:
            r1, r2 = 1 - r1, 1 - r2
        p = verts[f[0]] + (verts[f[1]] - verts[f[0]]) * r1 + (verts[f[2]] - verts[f[0]]) * r2
        n = (normals[f[0]] + normals[f[1]] + normals[f[2]]).normalized()
        # Nearest lock.
        k = min(range(0, 400, 1), key=lambda i: (lock_at[i] - p).length_squared) if False else None
        best, bd = 0, 1e9
        for i in range(0, 400, 7):
            d = (lock_at[i] - p).length_squared
            if d < bd:
                best, bd = i, d
        for i in range(max(0, best - 7), min(400, best + 7)):
            d = (lock_at[i] - p).length_squared
            if d < bd:
                best, bd = i, d
        lean, long = locks[best]
        # Shorter at the sides and the nape, longer on top; up there it lies over toward the front.
        high = max(0.0, min(1.0, (p.z - (top - 0.16)) / 0.13))
        length = (0.009 + 0.016 * high) * long * rng.uniform(0.7, 1.25)
        stray = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * 0.45
        tangent = (lean + stray - n * (lean + stray).dot(n))
        if tangent.length > 1e-5:
            tangent.normalize()
        pts = [p - n * 0.002]
        direction = n.copy()
        for s in range(5):
            t = (s + 1) / 5
            # Out of the scalp, then over: bent toward its lock, and down a little under its own weight.
            direction = (n * (1 - 0.75 * t) + tangent * (0.95 * t) + Vector((0, 0, -0.35 * t * t))).normalized()
            pts.append(pts[-1] + direction * (length / 5))
        strands.append(pts)
    return strands




def grow_on_scalp():
    """His hair, grown from the new head: where, and how thickly, is a soft measure read off his sheet (face.py)."""
    ssub = jo_skin.modifiers["smooth"]
    ssub.show_viewport = False
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    ev = jo_skin.evaluated_get(deps)
    me = ev.to_mesh()
    mw = jo_skin.matrix_world
    verts = [mw @ v.co for v in me.vertices]
    normals = [(mw.to_3x3() @ v.normal).normalized() for v in me.vertices]
    scalp = [d.value for d in jo_skin.data.attributes["hair_here"].data]
    assert len(scalp) == len(verts), (len(scalp), len(verts))
    tris = []
    for p in me.polygons:
        vs = list(p.vertices)
        for i in range(1, len(vs) - 1):
            tris.append((vs[0], vs[i], vs[i + 1]))
    ev.to_mesh_clear()
    ssub.show_viewport = True
    rng = random.Random(7)
    head_pts = [verts[i] for i, v in enumerate(scalp) if v > 0.5]
    if not head_pts:
        return []
    top = max(p.z for p in head_pts)
    low = min(p.z for p in head_pts)
    cx = sum(p.x for p in head_pts) / len(head_pts)
    cy = sum(p.y for p in head_pts) / len(head_pts)
    crown = Vector((cx, cy + 0.05, top))
    front = min(p.y for p in head_pts)
    # (On every face that has any hair, and then point by point by how much there is at that point: it thins out
    # toward its edge, at the temples, down the sideburns and at the nape, instead of stopping at a line.)
    keep = [max(scalp[i] for i in t) > 0.04 for t in tris]
    picks = area_weighted_faces(verts, tris, keep, 110000, rng)
    # Tufts: a couple of hundred places where his hair has its own mind about which way it goes. He does not comb it.
    locks = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 0.6), rng.uniform(-0.1, 1.0))).normalized(), Vector((rng.uniform(cx - 0.1, cx + 0.1), rng.uniform(front, cy + 0.13), rng.uniform(low, top)))) for _ in range(220)]
    hair = []
    for ti in picks:
        a, b_, c = tris[ti]
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1:
            r1, r2 = 1 - r1, 1 - r2
        here = scalp[a] * (1 - r1 - r2) + scalp[b_] * r1 + scalp[c] * r2
        if rng.random() > here ** 1.4:
            continue
        p = verts[a] + (verts[b_] - verts[a]) * r1 + (verts[c] - verts[a]) * r2
        n = (normals[a] + normals[b_] + normals[c]).normalized()
        high = max(0.0, min(1.0, (p.z - (top - 0.09)) / 0.06))
        lean = min(locks, key=lambda l: (l[1] - p).length_squared)[0]
        # It lies away from the crown, down the sides and the back; on top it stands up and goes where its tuft goes.
        flow = (p - crown)
        flow.z -= 0.04 * (1 - high)
        flow = flow.normalized() * (1 - 0.6 * high) + lean * (0.35 + 0.75 * high) + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))) * 0.2
        tangent = flow - n * flow.dot(n)
        if tangent.length < 1e-5:
            continue
        tangent.normalize()
        # Longer on top than at the sides; shortest where it is thinnest (the sideburn fades into his stubble).
        length = (0.014 + 0.03 * high) * (0.3 + 0.7 * here) * rng.uniform(0.7, 1.25)
        stand = 0.22 + 0.6 * high
        pts = [p - n * 0.0015]
        for k in range(6):
            t = (k + 1) / 6
            d = (n * (stand * (1 - 0.45 * t) + 0.08) + tangent * (0.45 + 0.6 * t) + Vector((0.0, 0.0, -0.3 * t * t * (1 - high)))).normalized()
            pts.append(pts[-1] + d * (length / 6))
        hair.append(pts)
    return hair


if HEAD:
    jo_strands = at_rest(grow_on_scalp)
    # (Drawn together into pointed tufts: it is tousled hair, and tufts are what its outline is made of.)
    jo_hair = make_curves("jo_hair", clump(jo_strands, 0.017, 0.78), 0.00016, 0.00004, hair_material("jo", False))
else:
    jo_strands = at_rest(grow_jo)
    sub.show_viewport = True
    jo_hair = make_curves("jo_hair", clump(jo_strands, 0.018, 0.7), 0.00024, 0.00007, hair_material("jo", False))


def parent_to_head(ob):
    """Hair made in the rest pose is hung on the head bone, exactly where it was grown."""
    def do():
        pb = jo_arm.pose.bones["head"]
        ob.parent = jo_arm
        ob.parent_type = "BONE"
        ob.parent_bone = "head"
        bone_world = jo_arm.matrix_world @ pb.matrix @ Matrix.Translation((0, pb.bone.length, 0))
        ob.matrix_parent_inverse = bone_world.inverted()
        ob.matrix_basis = Matrix.Identity(4)
    at_rest(do)


parent_to_head(jo_hair)
jo_hair["person"] = "jo"
print("jo: strands", len(jo_strands))


def fold_weights():
    """Where his clothes crease (see person_material): near the knees, across the hips, round the waist, at the
    elbows' height on the sleeves and where the shoulders pull the cloth."""
    w = jo_arm.matrix_world
    joint = lambda n: w @ jo_arm.data.bones[n].head_local
    knees = [joint("calf_l"), joint("calf_r")]
    hips = [joint("thigh_l"), joint("thigh_r")]
    pits = [joint("upperarm_l") + Vector((0, 0, -0.07)), joint("upperarm_r") + Vector((0, 0, -0.07))]
    waist = joint("spine_01").z
    mw = jo_body.matrix_world
    me = jo_body.data
    fold = me.attributes.new("fold", "FLOAT", "POINT")
    restp = me.attributes.new("restp", "FLOAT_VECTOR", "POINT")
    for v in me.vertices:
        p = mw @ v.co
        k = max(math.exp(-((p - j).length / 0.12) ** 2) for j in knees)
        h = max(math.exp(-((p - j).length / 0.12) ** 2) for j in hips) * 0.9
        a = max(math.exp(-((p - j).length / 0.1) ** 2) for j in pits) * 0.9
        g = math.exp(-((p.z - waist) / 0.07) ** 2) * 0.8
        fold.data[v.index].value = min(1.0, max(k, h, g, a))
        restp.data[v.index].vector = p


at_rest(fold_weights)

# His fingers in his start (skin.py): spread, as a hand thrown up in fright is.
skin.splay(jo_arm, MANIFEST, scene.render.fps)

# From the moment he rises he moves as a man moved: captured motion, laid on his skeleton (mocap.py).
G0 = MANIFEST["ghost"]
motion = mocap.apply(scene, jo_arm, jo_root, MANIFEST, os.path.join(plib.SRC, "mocap"), at_rest, (G0["x"], G0["z"]), gone_x=plib.X1 + 0.5)

# His feet on the floor. The captured man's legs are not quite his, and the couch he gets up from is not the stool
# the captured man got up from: frame by frame the lower foot is put on the boards (never by more than a few
# centimetres).
ground = bpy.data.objects.new("jo_ground", None)
scene.collection.objects.link(ground)
ground["person"] = "jo"
jo_root.parent = ground
react = MANIFEST["clips"]["jo"]["react"]
beats = MANIFEST["beats"]
f_from = round((react["from"] + beats["rise"] + 0.3) * scene.render.fps)
f_full = round((react["from"] + motion["up"]) * scene.render.fps)
f_to = round(react["to"] * scene.render.fps)
sub.show_viewport = False
lifted = []
for f in range(f_from, f_to + 1):
    scene.frame_set(f)
    deps = bpy.context.evaluated_depsgraph_get()
    ev = jo_body.evaluated_get(deps)
    co = np.empty(len(ev.data.vertices) * 3, dtype=np.float32)
    ev.data.vertices.foreach_get("co", co)
    lowest = min((ev.matrix_world @ Vector(c)).z for c in co.reshape(-1, 3)[::3])
    k = min(1.0, (f - f_from) / max(1, f_full - f_from))
    k = k * k * (3 - 2 * k)
    lift = max(-0.08, min(0.08, -lowest)) * k
    lifted.append(lift)
# (Measured first, with him untouched, and only then written: a lift already in place would be measured back in.)
# (Not smoothed from frame to frame: smoothed, the foot that lands was left a few centimetres over the boards for
# a frame, hanging on nothing. Each frame's lower foot is ON the floor.)
smoothed = list(lifted)
for i, f in enumerate(range(f_from, f_to + 1)):
    ground.location = (0.0, 0.0, smoothed[i])
    ground.keyframe_insert("location", frame=f)
ground.location = (0.0, 0.0, 0.0)
ground.keyframe_insert("location", frame=f_from - 1)
sub.show_viewport = True
scene.frame_set(0)
# What the reaction's beats are now, and where it ends (two frames after he is out of the picture): for the
# render and the page.
fps = scene.render.fps
react_to = math.ceil((react["from"] + motion["gone"]) * fps + 2) / fps
with open(os.path.join(plib.EXPORT, "motion.json"), "w") as fh:
    json.dump({"beats": motion, "react_to": react_to}, fh, indent=1)
print("jo: lift by frame", [round(v * 100) for v in lifted])
print("jo: feet put on the floor over", len(lifted), "frames, by", round(min(lifted) * 100, 1), "to", round(max(lifted) * 100, 1), "cm")

# ------------------------------------------------------------------ the pale woman
gh_parts, gh_label, _ = masks_for("ghost")
gh_body, _, gh_root = import_person("ghost")
gh_body.data.materials.clear()
gh_body.data.materials.append(person_material("ghost", gh_parts, cold=True))
for p in gh_body.data.polygons:
    p.use_smooth = True
gsub = gh_body.modifiers.new("smooth", "SUBSURF")
gsub.levels = 1
gsub.render_levels = 1
# Where she stands (the game's `shelf` node, beside the bookcase), facing the couch.
G = MANIFEST["ghost"]
if gh_root.animation_data:
    gh_root.animation_data_clear()
gh_root.rotation_mode = "XYZ"
gh_root.location = b(G["x"], 0.0, G["z"])
gh_root.rotation_euler = (0.0, 0.0, G["yaw"])
bpy.context.view_layer.update()


def grow_ghost():
    gsub.show_viewport = False
    bpy.context.view_layer.update()
    verts, normals, faces, face_uv = evaluated_mesh(gh_body)
    part = face_part(face_uv, gh_label)
    hair_i = names.index("hair")
    keep = [p == hair_i for p in part]
    print("ghost: hair faces", sum(keep), "of", len(faces))
    hair_faces = [f for i, f in enumerate(faces) if keep[i]]
    tree = BVHTree.FromPolygons(verts, hair_faces)
    rng = random.Random(11)
    count = 20000
    picks = area_weighted_faces(verts, faces, keep, count, rng)
    zs = [verts[f[0]].z for i, f in enumerate(faces) if keep[i]]
    top, bottom = max(zs), min(zs)
    print("ghost: hair from", round(bottom, 3), "to", round(top, 3))
    strands = []
    loose = []
    step = 0.022
    for fi in picks:
        f = faces[fi]
        r1, r2 = rng.random(), rng.random()
        if r1 + r2 > 1:
            r1, r2 = 1 - r1, 1 - r2
        p = verts[f[0]] + (verts[f[1]] - verts[f[0]]) * r1 + (verts[f[2]] - verts[f[0]]) * r2
        # Each strand runs down the hair she has, a hair's breadth (well, a few millimetres) off it, to its
        # lower edge, and a little way on: long hair ends unevenly.
        lift = rng.uniform(0.001, 0.007)
        extra = rng.uniform(0.0, 0.07) * (1.0 if rng.random() < 0.8 else 2.0)
        sway = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)) * 0.08
        # One strand in thirty has left the rest: it stands off the hair by a centimetre or three, wanders, and
        # hangs on past the ends. They are what the edge of long hair is made of.
        stray = rng.random() < 0.035
        if stray:
            lift = rng.uniform(0.008, 0.03)
            extra = rng.uniform(0.04, 0.16)
            sway = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0)) * 0.22
        pts = []
        pos = p.copy()
        free = 0.0
        for _ in range(40):
            hit = tree.find_nearest(pos)
            if hit[0] is None:
                break
            on, n, _, dist = hit
            if dist < 0.02 and free == 0.0:
                pos = on + n * lift
                pts.append(pos.copy())
                down = Vector((0, 0, -1)) + sway * 0.3
                tangent = down - n * down.dot(n)
                if tangent.length < 0.15:
                    # The underside of the hair's lower edge: from here it hangs free.
                    free = 1e-6
                    continue
                pos = pos + tangent.normalized() * step
            else:
                if free == 0.0:
                    free = 1e-6
                pts.append(pos.copy())
                free += step
                if free > extra:
                    break
                pos = pos + (Vector((0, 0, -1)) + sway).normalized() * step
            if pos.z < bottom - 0.09:
                break
        if len(pts) >= 3:
            (loose if stray else strands).append(pts)
    return strands, loose


gh_strands, gh_loose = grow_ghost()
gsub.show_viewport = True
gh_hair = make_curves("ghost_hair", clump(gh_strands, 0.03, 0.7) + gh_loose, 0.00034, 0.00012, hair_material("ghost", True))
print("ghost: loose strands", len(gh_loose))
gh_hair["person"] = "ghost"
# Her hands (skin.py): MPFB hands at the ends of her sleeves.
# (Toned to the skin her own picture gives her feet and face: pale, and no paler.)
_gfolder = os.path.join(ROOT, "public", "people", "ghost")
_gcol = bpy.data.images.load(os.path.join(_gfolder, next(f for f in os.listdir(_gfolder) if f.startswith("Color_"))), check_existing=True)
gh_hands = skin.ghost_hands(scene, gh_body, gh_root, gh_label, names, colour_image=_gcol)
# She, her hair and her hands as one thing: a pivot at her feet carries them.
pivot = bpy.data.objects.new("ghost_pivot", None)
scene.collection.objects.link(pivot)
pivot.location = gh_root.location
bpy.context.view_layer.update()
for o in (gh_root, gh_hair, gh_hands):
    world = o.matrix_world.copy()
    o.parent = pivot
    o.matrix_parent_inverse = pivot.matrix_world.inverted()
    o.matrix_world = world
pivot["person"] = "ghost"
pivot.rotation_mode = "XYZ"
sway = MANIFEST["clips"]["ghost"]["sway"]
f0, f1 = int(sway["from"] * scene.render.fps), int(sway["to"] * scene.render.fps)
for f in range(f0, f1 + 1):
    w = 2 * math.pi * (f - f0) / (f1 - f0)
    pivot.rotation_euler = (math.radians(0.35) * math.sin(w), math.radians(0.25) * math.sin(w + 1.3), math.radians(0.5) * math.sin(w + 2.1))
    pivot.keyframe_insert("rotation_euler", frame=f)
print("ghost: strands", len(gh_strands))

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(plib.SRC, "people.blend"))
print("saved people.blend")
