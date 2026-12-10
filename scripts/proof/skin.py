"""Real hands, and for Jo a real head: MakeHuman (MPFB) bodies under the game's clothes.

The game's people are generated meshes: good clothes, soft faces, and hands that are mittens. Their skeleton is
MPFB's "game_engine" one, moved onto the generated figure's joints (scripts/people-trial/07-rig.py). So an MPFB
human, which has five fingers on each hand, ears, a nose and lips, and skin weights for exactly these bones, can
be stood in the same skeleton:

  1. an MPFB human is built with the person's build (scripts/people/make.py has who they are);
  2. its skeleton is posed bone by bone onto the game figure's joints (every joint lands exactly; a bone with
     several children, like a hand with its five fingers, is turned by the best fit to all of them, a bone in a
     chain by the shortest swing), and the posed body becomes its new rest shape;
  3. of that body only what shows as skin is kept (head and neck down to under the collar, arms from under the
     sleeve's hem, hands), and the generated mesh loses its own skin and hair there;
  4. the kept skin hangs on the game's skeleton by MPFB's own weights, so the game's poses and the captured motion
     move it, fingers and all.

The pale woman's packed model has no skeleton: her hands are MPFB hands, fingers a little curled, set rigidly at
the ends of her sleeves.

Needs the MPFB extension and the CC0 "makehuman system assets" pack, as scripts/people/make.py does.
"""
import math
import os
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

SIDES = ("l", "r")
FINGERS = ("thumb", "index", "middle", "ring", "pinky")


def mpfb_human(macro_extra, race, skin, brows=None):
    from bl_ext.blender_org.mpfb.services.humanservice import HumanService
    from bl_ext.blender_org.mpfb.services.locationservice import LocationService
    from bl_ext.blender_org.mpfb.services.targetservice import TargetService

    data = LocationService.get_user_data()
    macro = TargetService.get_default_macro_info_dict()
    macro.update(macro_extra)
    macro["race"] = race
    before = set(bpy.data.objects)
    body = HumanService.create_human(scale=0.1, macro_detail_dict=macro)
    rig = HumanService.add_builtin_rig(body, "game_engine")
    HumanService.set_character_skin(os.path.join(data, "skins", skin), body, skin_type="GAMEENGINE")
    add = lambda kind, sub, rel: HumanService.add_mhclo_asset(os.path.join(data, sub, rel), body, asset_type=kind, subdiv_levels=0, material_type="GAMEENGINE")
    eyes = add("Eyes", "eyes", "low-poly/low-poly.mhclo")
    brow = add("Eyebrows", "eyebrows", brows) if brows else None
    TargetService.bake_targets(body)
    bpy.context.view_layer.update()
    made = [o for o in bpy.data.objects if o not in before]
    return body, rig, eyes, brow, made


def kabsch(src, dst):
    """The rotation that best carries the points `src` onto `dst` (both about the origin)."""
    a = np.array([list(p) for p in src], dtype=np.float64)
    b = np.array([list(p) for p in dst], dtype=np.float64)
    h = a.T @ b
    u, _, vt = np.linalg.svd(h)
    d = np.sign(np.linalg.det(vt.T @ u.T))
    r = vt.T @ np.diag([1.0, 1.0, d]) @ u.T
    return Matrix(r.tolist()).to_quaternion()


def pose_onto(rig, joints, scales):
    """Poses `rig` so that every bone's head is at joints[name] (world, the rig standing at the origin).
    `scales`: name -> uniform scale for that bone and all below it."""
    bones = rig.data.bones
    order = []

    def walk(b):
        order.append(b)
        for c in b.children:
            walk(c)

    for b in bones:
        if b.parent is None:
            walk(b)
    turned = {}
    scaled = {}
    for b in order:
        parent_turn = turned.get(b.parent.name, Quaternion()) if b.parent else Quaternion()
        s = scales.get(b.name, scaled.get(b.parent.name, 1.0) if b.parent else 1.0)
        scaled[b.name] = s
        kids = [c for c in b.children if c.name in joints]
        if b.name not in joints:
            turned[b.name] = parent_turn
            continue
        if len(kids) >= 3:
            src = [c.head_local - b.head_local for c in kids]
            dst = [joints[c.name] - joints[b.name] for c in kids]
            turn = kabsch(src, dst)
        elif len(kids) >= 1:
            # (Two children: their mean; one: itself.)
            m = sum((c.head_local for c in kids), Vector()) / len(kids) - b.head_local
            j = sum((joints[c.name] for c in kids), Vector()) / len(kids) - joints[b.name]
            if m.length > 1e-5 and j.length > 1e-5:
                turn = (parent_turn @ m).rotation_difference(j) @ parent_turn
                if len(kids) == 2:
                    # ...and about that, so that the two lie where the two lie.
                    a = (turn @ (kids[0].head_local - kids[1].head_local))
                    c = joints[kids[0].name] - joints[kids[1].name]
                    axis = j.normalized()
                    a -= axis * a.dot(axis)
                    c -= axis * c.dot(axis)
                    if a.length > 1e-5 and c.length > 1e-5:
                        turn = a.rotation_difference(c) @ turn
            else:
                turn = parent_turn
        else:
            turn = parent_turn
        turned[b.name] = turn
    # Written parents first: a pose bone's matrix is in the skeleton's own space.
    for b in order:
        if b.name not in joints:
            continue
        pb = rig.pose.bones[b.name]
        m = Matrix.Translation(joints[b.name]) @ (turned[b.name].to_matrix().to_4x4() @ b.matrix_local.to_3x3().to_4x4()) @ Matrix.Scale(scaled[b.name], 4)
        pb.matrix = rig.matrix_world.inverted() @ m
        bpy.context.view_layer.update()
    return turned


def posed_coords(ob):
    # (MPFB hides its helper geometry with a mask: with it on, the posed mesh has fewer points than the mesh.)
    for m in list(ob.modifiers):
        if m.type != "ARMATURE":
            ob.modifiers.remove(m)
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(deps)
    me = ev.to_mesh()
    co = [ob.matrix_world @ v.co for v in me.vertices]
    ev.to_mesh_clear()
    return co


def vertex_labels(body, label, names):
    """What each vertex of a generated figure is (index into names, by its texel in the parts picture)."""
    me = body.data
    uv = me.uv_layers.active.data
    h, w = label.shape
    votes = [dict() for _ in me.vertices]
    for loop in me.loops:
        u, v = uv[loop.index].uv
        k = int(label[min(h - 1, max(0, int(v * h))), min(w - 1, max(0, int(u * w)))])
        d = votes[loop.vertex_index]
        d[k] = d.get(k, 0) + 1
    return [max(d, key=d.get) if d else -1 for d in votes]


def weights_of(ob):
    names = [g.name for g in ob.vertex_groups]
    return [{names[g.group]: g.weight for g in v.groups if g.weight > 0.0} for v in ob.data.vertices]


def skin_material(name, image, tint=(1.0, 1.0, 1.0), saturation=0.85, attribute_dark=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Saturation"].default_value = saturation
    nt.links.new(tex.outputs["Color"], hsv.inputs["Color"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    nt.links.new(hsv.outputs["Color"], mul.inputs[6])
    mul.inputs[7].default_value = (*tint, 1.0)
    base = mul.outputs[2]
    if attribute_dark:
        # Where hair grows (scalp, jaw) the skin under it is in its shade.
        for attr, colour, amount in attribute_dark:
            a = nt.nodes.new("ShaderNodeAttribute")
            a.attribute_name = attr
            # (Only where the hair is thick: where it thins out to nothing the skin is skin, not a smudge.)
            thick = nt.nodes.new("ShaderNodeMapRange")
            thick.interpolation_type = "SMOOTHSTEP"
            thick.inputs["From Min"].default_value = 0.5
            thick.inputs["From Max"].default_value = 0.92
            nt.links.new(a.outputs["Fac"], thick.inputs["Value"])
            k = nt.nodes.new("ShaderNodeMath")
            k.operation = "MULTIPLY"
            nt.links.new(thick.outputs["Result"], k.inputs[0])
            k.inputs[1].default_value = amount
            dark = nt.nodes.new("ShaderNodeMix")
            dark.data_type = "RGBA"
            nt.links.new(k.outputs[0], dark.inputs[0])
            nt.links.new(base, dark.inputs[6])
            dark.inputs[7].default_value = (*colour, 1.0)
            base = dark.outputs[2]
    nt.links.new(base, bs.inputs["Base Color"])
    # Skin: light goes in a little way and comes out warmer. (Shallow, and not much of it: at a few millimetres a
    # lamp behind a hand lit it up orange like a hand over a torch.)
    bs.subsurface_method = "RANDOM_WALK"
    bs.inputs["Subsurface Weight"].default_value = 0.35
    bs.inputs["Subsurface Radius"].default_value = (1.0, 0.45, 0.3)
    bs.inputs["Subsurface Scale"].default_value = 0.0022
    bs.inputs["Roughness"].default_value = 0.48
    bs.inputs["Specular IOR Level"].default_value = 0.4
    bs.inputs["Coat Weight"].default_value = 0.08
    bs.inputs["Coat Roughness"].default_value = 0.3
    # Pores and knuckles' worth of fine relief, so it is not a wax surface.
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 900.0
    noise.inputs["Detail"].default_value = 3.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.12
    bump.inputs["Distance"].default_value = 0.0004
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs[0], bs.inputs["Normal"])
    return m


def rebind(ob, co_world, like, arm):
    """`ob` (an MPFB mesh) takes the shape `co_world` as its own and hangs on `arm` where `like` does."""
    for m in list(ob.modifiers):
        ob.modifiers.remove(m)
    world = ob.matrix_world.copy()
    ob.parent = like.parent
    ob.parent_type = like.parent_type
    ob.matrix_parent_inverse = like.matrix_parent_inverse.copy()
    ob.matrix_basis = like.matrix_basis.copy()
    bpy.context.view_layer.update()
    inv = ob.matrix_world.inverted()
    for v, p in zip(ob.data.vertices, co_world):
        v.co = inv @ p
    ob.data.update()
    mod = ob.modifiers.new("skeleton", "ARMATURE")
    mod.object = arm


def fit_jo(scene, jo_body, jo_arm, at_rest, label, names, colour_image, head=True, sheet_dir=None):
    """Gives Jo MPFB skin wherever his skin shows. Run with him as imported (his animation is put back after).
    With `sheet_dir` (the folder of his character sheet's views) his head is brought to the sheet and painted from
    it (face.py). Returns the new objects: {"skin", "eyes"}."""
    import face

    body, rig, eyes, brow, made = mpfb_human(
        {"gender": 1.0, "age": 0.57, "muscle": 0.5, "weight": 0.55, "height": 0.56, "proportions": 0.5},
        {"caucasian": 1.0, "asian": 0.0, "african": 0.0},
        "young_caucasian_male/young_caucasian_male.mhmat",
    )
    src = next(n.image for n in body.material_slots[0].material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    out = {"image": src, "hair": None}

    def work():
        aw = jo_arm.matrix_world
        joints = {b.name: aw @ b.head_local for b in jo_arm.data.bones}
        mw = jo_body.matrix_world
        gen_co = [mw @ v.co for v in jo_body.data.vertices]
        gen_lab = vertex_labels(jo_body, label, names)
        gen_w = weights_of(jo_body)
        skin_i, hair_i, top_i = names.index("skin"), names.index("hair"), names.index("top")

        # ---- how big his hands and his head are against the MPFB man's
        def spread(heads):
            root = heads["hand_l"]
            return sum((heads[f"{f}_01_l"] - root).length for f in FINGERS) / 5

        mp_heads = {b.name: rig.matrix_world @ b.head_local for b in rig.data.bones}
        hand_scale = spread(joints) / spread(mp_heads)
        # His head: how wide the skin of it is, ear to ear, against the MPFB head.
        gen_head = [p for p, k, w in zip(gen_co, gen_lab, gen_w) if k == skin_i and w.get("head", 0) > 0.6]
        mp_w = weights_of(body)
        mp_rest = [body.matrix_world @ v.co for v in body.data.vertices]
        helper = {g.name: g.index for g in body.vertex_groups}
        is_body = [any(g.group == helper["body"] for g in v.groups) for v in body.data.vertices]
        mp_head = [p for p, w, ok in zip(mp_rest, mp_w, is_body) if ok and w.get("head", 0) > 0.6]
        wide = lambda pts: max(p.x for p in pts) - min(p.x for p in pts)
        head_scale = max(0.92, min(1.12, wide(gen_head) / wide(mp_head)))
        print("skin: jo's hand is", round(hand_scale, 3), "of the MPFB man's, his head", round(head_scale, 3))
        pose_onto(rig, joints, {"hand_l": hand_scale, "hand_r": hand_scale, "head": head_scale})
        co = posed_coords(body)
        eye_co = posed_coords(eyes)

        # ---- what of it is kept
        # The neck: down to just inside his collar. How high the collar stands, all the way round his neck, is
        # read off the cloth he wears.
        neck = joints["neck_01"]
        # (Cloth by its colour as well as by the parts picture: round the collar that picture has a tab of his
        # neck down as shirt. What is the colour of skin there is skin.)
        cw, ch = colour_image.size
        cpx = np.empty(cw * ch * 4, dtype=np.float32)
        colour_image.pixels.foreach_get(cpx)
        cpx = cpx.reshape(ch, cw, 4)
        guv = jo_body.data.uv_layers.active.data
        vert_uv = {}
        for loop in jo_body.data.loops:
            vert_uv.setdefault(loop.vertex_index, guv[loop.index].uv)
        relabelled = 0
        for i, (q, k) in enumerate(zip(gen_co, gen_lab)):
            if k == top_i and abs(q.z - neck.z) < 0.1 and (Vector((q.x - neck.x, q.y - neck.y))).length < 0.14 and i in vert_uv:
                u, v = vert_uv[i]
                c = cpx[min(ch - 1, max(0, int(v * ch))), min(cw - 1, max(0, int(u * cw))), :3]
                if c[0] - c[2] > 0.09 and (c.max() - c.min()) > 0.12:
                    gen_lab[i] = skin_i
                    relabelled += 1
        print("skin: points at the collar that the parts picture called shirt and are the colour of skin:", relabelled)
        bins = [None] * 24
        for q, k, gw in zip(gen_co, gen_lab, gen_w):
            # (Cloth that hangs from his shoulders, not a scrap of his neck that the parts picture took for cloth.)
            if k == top_i and abs(q.z - neck.z) < 0.14 and gw.get("head", 0) + gw.get("neck_01", 0) < 0.5:
                dxy = Vector((q.x - neck.x, q.y - neck.y))
                if dxy.length < 0.13:
                    b_ = int((math.atan2(dxy.y, dxy.x) + math.pi) / (2 * math.pi) * 24) % 24
                    bins[b_] = q.z if bins[b_] is None else max(bins[b_], q.z)
        lowest = min(b_ for b_ in bins if b_ is not None)
        # ...and how wide its opening is there: the nearest to his neck's middle that the cloth's top edge comes.
        opening = [None] * 24
        for q, k, gw in zip(gen_co, gen_lab, gen_w):
            if k == top_i and gw.get("head", 0) + gw.get("neck_01", 0) < 0.5:
                dxy = Vector((q.x - neck.x, q.y - neck.y))
                if dxy.length < 0.13:
                    b_ = int((math.atan2(dxy.y, dxy.x) + math.pi) / (2 * math.pi) * 24) % 24
                    if bins[b_] is not None and q.z > bins[b_] - 0.012:
                        opening[b_] = dxy.length if opening[b_] is None else min(opening[b_], dxy.length)

        def opening_at(p):
            dxy = Vector((p.x - neck.x, p.y - neck.y))
            b_ = int((math.atan2(dxy.y, dxy.x) + math.pi) / (2 * math.pi) * 24) % 24
            near = [opening[j % 24] for j in (b_ - 1, b_, b_ + 1) if opening[j % 24] is not None]
            return min(near) if near else 0.09
        highest = max(b_ for b_ in bins if b_ is not None)

        def collar_at(p):
            dxy = Vector((p.x - neck.x, p.y - neck.y))
            b_ = int((math.atan2(dxy.y, dxy.x) + math.pi) / (2 * math.pi) * 24) % 24
            near = [bins[j % 24] for j in (b_ - 1, b_, b_ + 1) if bins[j % 24] is not None]
            return (max(near) if near else lowest), dxy.length

        # The arms: from a little above where the sleeve ends.
        hem = {}
        for s in SIDES:
            a, b_ = joints[f"upperarm_{s}"], joints[f"lowerarm_{s}"]
            d = (b_ - a)
            ts = [(p - a).dot(d) / d.length_squared for p, k, w in zip(gen_co, gen_lab, gen_w) if k == skin_i and w.get(f"upperarm_{s}", 0) > 0.5]
            hem[s] = min(ts, default=0.5)
        print("skin: collar from", round(lowest, 3), "to", round(max(b_ for b_ in bins if b_ is not None), 3), "(neck joint", round(neck.z, 3), "); sleeves end at", {s: round(t, 2) for s, t in hem.items()}, "of the upper arm")
        keep = []
        for i, (p, w, ok) in enumerate(zip(co, mp_w, is_body)):
            k = False
            if ok:
                if head:
                    high, r = collar_at(p)
                    part = w.get("head", 0) + w.get("neck_01", 0)
                    if w.get("head", 0) > 0.5 or ((part > 0.4 or r < 0.09) and p.z > high - 0.045 and r < 0.14):
                        k = True
                for s in SIDES:
                    low = w.get(f"lowerarm_{s}", 0) + w.get(f"hand_{s}", 0) + sum(w.get(f"{f}_0{n}_{s}", 0) for f in FINGERS for n in (1, 2, 3))
                    up = w.get(f"upperarm_{s}", 0)
                    a, b_ = joints[f"upperarm_{s}"], joints[f"lowerarm_{s}"]
                    t = (p - a).dot(b_ - a) / (b_ - a).length_squared
                    if low > 0.5 or (low + up > 0.6 and t > hem[s] - 0.14):
                        k = True
            keep.append(k)
        bm = bmesh.new()
        bm.from_mesh(body.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep[v.index]], context="VERTS")
        kept_co = [co[i] for i, k in enumerate(keep) if k]
        bm.to_mesh(body.data)
        bm.free()
        body.data.update()
        assert len(body.data.vertices) == len(kept_co), (len(body.data.vertices), len(kept_co))
        new_w = weights_of(body)
        if head:
            # At the collar the new neck is drawn in toward its own middle, so that it goes down INSIDE the collar:
            # the foot of the MPFB man's neck is wider than the collar's opening, and a tab of it stood up outside
            # the cloth. Nothing of it is cut away (that left holes); it is narrowed to fit, from three
            # centimetres above the cloth's edge down.
            for i, p in enumerate(kept_co):
                if new_w[i].get("head", 0) >= 0.5:
                    continue
                high, r = collar_at(p)
                if r >= 0.14 or p.z > high + 0.03 or r < 1e-4:
                    continue
                limit = opening_at(p) - 0.005 + max(0.0, p.z - high) * 0.9
                if p.z < high:
                    limit -= min(0.012, (high - p.z) * 0.5)
                if r > limit:
                    pull = max(0.4, limit / r)
                    kept_co[i] = Vector((neck.x + (p.x - neck.x) * pull, neck.y + (p.y - neck.y) * pull, p.z))
        marks = None
        if head and sheet_dir:
            # His face, brought to his sheet: proportions, then features (face.py).
            kept_co, marks = face.sculpt(kept_co, new_w, eye_co)
        rebind(body, kept_co, jo_body, jo_arm)
        rebind(eyes, eye_co, jo_body, jo_arm)
        if not head:
            bpy.data.objects.remove(eyes, do_unlink=True)
        bpy.data.objects.remove(rig, do_unlink=True)

        # ---- the generated figure loses the skin it showed (and, with a new head, its hair): on its arms, and on
        # its head and neck above the collar. A face goes only if there is no cloth in it, so the cloth keeps its
        # own edge; what is inside the collar stays as it was.
        gone = {skin_i, hair_i} if head else {skin_i}
        arm_bones = [f"{b}_{s_}" for s_ in SIDES for b in ("upperarm", "lowerarm", "hand")] + [f"{f}_0{n}_{s_}" for s_ in SIDES for f in FINGERS for n in (1, 2, 3)]
        on_arm = lambda i: sum(gen_w[i].get(b, 0) for b in arm_bones) > 0.5

        def above_collar(i):
            # (All of its own skin round the neck goes, down inside the collar too: what was left of it there
            # showed as torn scraps under his chin. So does anything of it that stands above the collar's edge,
            # whatever the parts picture took it for: a scrap of his mouth marked as cloth stayed on his new face.)
            # (And all of it that is higher than his collar stands anywhere is his old head, whatever bone it hangs
            # on: his old lips hung on none, and stayed in front of his new mouth.)
            if gen_w[i].get("head", 0) > 0.5 or gen_co[i].z > highest + 0.03:
                return True
            high, r = collar_at(gen_co[i])
            if r >= 0.14:
                return False
            return gen_co[i].z > high + 0.003 or (gen_lab[i] in gone and gen_co[i].z > high - 0.08)

        gbm = bmesh.new()
        gbm.from_mesh(jo_body.data)
        gbm.verts.ensure_lookup_table()
        dead = []
        for f in gbm.faces:
            vs = [v.index for v in f.verts]
            arms = all(gen_lab[i] in gone for i in vs) and sum(on_arm(i) for i in vs) * 2 > len(vs)
            heads = head and all(above_collar(i) for i in vs)
            if arms or heads:
                dead.append(f)
        bmesh.ops.delete(gbm, geom=dead, context="FACES")
        bmesh.ops.delete(gbm, geom=[v for v in gbm.verts if not v.link_faces], context="VERTS")
        gbm.to_mesh(jo_body.data)
        gbm.free()
        jo_body.data.update()
        print("skin: the generated figure gave up", len(dead), "faces of skin" + (" and hair" if head else ""), "; the MPFB body keeps", len(kept_co), "points")

        # ---- his skin's picture and where his hair grows
        # (Named so as not to meet MPFB's own vertex groups.)
        body.data.attributes.new("hair_here", "FLOAT", "POINT")
        if marks is not None:
            out["image"], hair = face.paint(body, kept_co, new_w, marks, sheet_dir, src)
            attr = body.data.attributes["hair_here"]
            for i, v in enumerate(hair):
                attr.data[i].value = float(v)
            print("skin: points that grow hair:", int((hair > 0.5).sum()), "fully,", int(((hair > 0.05) & (hair <= 0.5)).sum()), "thinly")

    at_rest(work)
    # ---- materials
    body.data.materials.clear()
    # (Under his hair his scalp is in its shade. No tint: the picture is his sheet's own skin.)
    body.data.materials.append(skin_material("jo_skin", out["image"], (1.0, 1.0, 1.0), 1.0, [("hair_here", (0.03, 0.022, 0.017), 0.8)]))
    for p in body.data.polygons:
        p.use_smooth = True
    sub = body.modifiers.new("smooth", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    body.name = "jo_skin"
    eyes.name = "jo_eyes"
    if head:
        # The whites of his eyes are not paper: with the lamp on them they were the brightest thing in his face.
        em = eyes.material_slots[0].material
        ebs = next((n for n in em.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        link = ebs.inputs["Base Color"].links[0] if ebs and ebs.inputs["Base Color"].links else None
        if link:
            dim = em.node_tree.nodes.new("ShaderNodeMix")
            dim.data_type = "RGBA"
            dim.blend_type = "MULTIPLY"
            dim.inputs[0].default_value = 1.0
            dim.inputs[7].default_value = (0.62, 0.6, 0.58, 1.0)
            em.node_tree.links.new(link.from_socket, dim.inputs[6])
            em.node_tree.links.new(dim.outputs[2], ebs.inputs["Base Color"])
            ebs.inputs["Roughness"].default_value = 0.12
    result = {"skin": body, "eyes": eyes if head else None, "brows": None}
    for o in (body, eyes if head else None):
        if o is not None:
            o["person"] = "jo"
    return result


def tone_for(colour_image, label, skin_i, src, keep=0.6):
    """The tint that brings an MPFB skin picture to the tone a person's own picture gives their skin."""
    w, h = colour_image.size
    px = np.empty(w * h * 4, dtype=np.float32)
    colour_image.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[:, :, :3]
    target = np.median(px[label_resized(label, h, w) == skin_i], axis=0)
    sw, sh = src.size
    spx = np.empty(sw * sh * 4, dtype=np.float32)
    src.pixels.foreach_get(spx)
    spx = spx.reshape(sh, sw, 4)[:, :, :3]
    mean = np.median(spx[spx.sum(axis=2) > 0.3], axis=0)
    grey = float(target.mean())
    target = grey + (target - grey) * keep
    tint = tuple(float(max(0.5, min(1.6, t / max(m, 1e-3)))) for t, m in zip(target, mean))
    print("skin: tone", [round(float(v), 3) for v in target], "over MPFB", [round(float(v), 3) for v in mean], "->", [round(v, 2) for v in tint])
    return tint


def label_resized(label, h, w):
    lh, lw = label.shape
    if (lh, lw) == (h, w):
        return label
    yy = (np.arange(h) * lh // h)[:, None]
    xx = (np.arange(w) * lw // w)[None, :]
    return label[yy, xx]


def splay(arm, manifest, fps):
    """Jo's fingers in his start: spread wide as the hands come up, easing back as he gets to his feet. (The game's
    grip only curls a finger; a hand thrown up in fright is an open, spread one.)"""
    beats = manifest["beats"]
    r0 = manifest["clips"]["jo"]["react"]["from"]
    f0 = round((r0 + beats["recoil"]) * fps)
    f1 = round((r0 + beats["rise"] + 0.5) * fps)
    fan = {"thumb": 28.0, "index": 13.0, "middle": 2.0, "ring": -9.0, "pinky": -20.0}
    scene = bpy.context.scene
    for s in SIDES:
        hand = arm.data.bones[f"hand_{s}"]
        roots = {f: arm.data.bones[f"{f}_01_{s}"] for f in FINGERS}
        # The palm's normal, at rest: across the knuckles, along the hand.
        along = (roots["middle"].head_local - hand.head_local).normalized()
        across = (roots["index"].head_local - roots["pinky"].head_local).normalized()
        normal = along.cross(across).normalized()
        for f in FINGERS:
            b = roots[f]
            pb = arm.pose.bones[b.name]
            pb.rotation_mode = "QUATERNION"
            axis = b.matrix_local.to_3x3().inverted() @ normal
            for frame in range(f0 - 1, f1 + 1):
                scene.frame_set(frame)
                t = frame / fps - r0
                k = max(0.0, min(1.0, (t - beats["recoil"]) / 0.14))
                k = k * k * (3 - 2 * k)
                out_ = max(0.0, min(1.0, (t - beats["rise"]) / 0.5))
                k *= 1 - out_ * out_ * (3 - 2 * out_)
                q = pb.rotation_quaternion.copy()
                pb.rotation_quaternion = q @ Quaternion(axis, math.radians(fan[f]) * k)
                pb.keyframe_insert("rotation_quaternion", frame=frame)
    scene.frame_set(0)


def ghost_hands(scene, gh_body, gh_root, label, names, colour_image=None):
    """MPFB hands at the ends of the pale woman's sleeves. Returns the hands' object."""
    body, rig, eyes, brow, made = mpfb_human(
        {"gender": 0.0, "age": 0.5, "muscle": 0.3, "weight": 0.32, "height": 0.5, "proportions": 0.55},
        {"caucasian": 0.5, "asian": 0.5, "african": 0.0},
        "young_asian_female/young_asian_female.mhmat",
    )
    bpy.context.view_layer.update()
    # Fingers a little curled, as a hand hangs: each joint bent toward the palm.
    rest_len = {}
    for s in SIDES:
        hand = rig.data.bones[f"hand_{s}"]
        roots = {f: rig.data.bones[f"{f}_01_{s}"] for f in FINGERS}
        along = (roots["middle"].head_local - hand.head_local).normalized()
        across = (roots["index"].head_local - roots["pinky"].head_local).normalized()
        palm = along.cross(across).normalized()
        if palm.z > 0:
            palm = -palm  # (as MPFB stands, arms out, the palms look at the floor)
        rest_len[s] = (roots["middle"].head_local - hand.head_local).length + sum(rig.data.bones[f"middle_0{n}_{s}"].length for n in (1, 2, 3))
        for f in FINGERS:
            for n, deg in ((1, 20.0), (2, 28.0), (3, 16.0)):
                b = rig.data.bones[f"{f}_0{n}_{s}"]
                pb = rig.pose.bones[b.name]
                pb.rotation_mode = "QUATERNION"
                d = (b.tail_local - b.head_local).normalized()
                toward = palm if f != "thumb" else (roots["index"].head_local - b.head_local).normalized()
                bend = d.cross(toward)
                if bend.length < 1e-4:
                    continue
                axis = b.matrix_local.to_3x3().inverted() @ bend.normalized()
                pb.rotation_quaternion = Quaternion(axis, math.radians(deg * (0.35 if f == "thumb" else 1.0) * (1.25 if f in ("ring", "pinky") else 1.0)))
    bpy.context.view_layer.update()
    co = posed_coords(body)
    w = weights_of(body)
    helper = {g.name: g.index for g in body.vertex_groups}
    is_body = [any(g.group == helper["body"] for g in v.groups) for v in body.data.vertices]
    mw = gh_body.matrix_world
    gen_co = [mw @ v.co for v in gh_body.data.vertices]
    gen_lab = vertex_labels(gh_body, label, names)
    skin_i = names.index("skin")
    inv_root = gh_root.matrix_world.inverted()
    local = [inv_root @ p for p in gen_co]
    height = max(p.z for p in local)
    # Which way she faces: the way her feet point (they lie forward of her middle).
    torso = [p for p in gen_co if 0.4 * height < (inv_root @ p).z < 0.8 * height]
    feet = [p for p in gen_co if (inv_root @ p).z < 0.06 * height]
    tc = sum(torso, Vector()) / len(torso)
    fc = sum(feet, Vector()) / len(feet)
    facing = Vector((fc.x - tc.x, fc.y - tc.y, 0.0)).normalized()
    # Her skin, as her own picture has it: what the new hands are toned to.
    keep_all = [False] * len(co)
    new_co = list(co)
    dead_verts = set()
    for s in SIDES:
        # Her own hand on this side: skin, between her knees and her waist, well out from her middle.
        sign = 1.0 if s == "l" else -1.0
        idx = [i for i, (p, k) in enumerate(zip(local, gen_lab)) if k == skin_i and 0.3 * height < p.z < 0.62 * height and p.x * sign > 0.1]
        if len(idx) < 20:
            print("skin: no hand found on her", s, "side")
            continue
        pts = np.array([list(gen_co[i]) for i in idx])
        centre = pts.mean(axis=0)
        vals, vecs = np.linalg.eigh(np.cov((pts - centre).T))
        axis = Vector(vecs[:, 2].tolist())
        if axis.z > 0:
            axis = -axis  # from the wrist down to the finger tips
        proj = (pts - centre) @ np.array(list(axis))
        length = float(proj.max() - proj.min())
        wrist = Vector(centre.tolist()) + axis * float(proj.min())
        # The MPFB hand: its wrist, which way its palm runs, how long it is to the middle finger's tip.
        hb = rig.pose.bones[f"hand_{s}"]
        m_wrist = rig.matrix_world @ hb.head
        m_axis = (rig.matrix_world @ rig.pose.bones[f"middle_01_{s}"].head) - m_wrist
        m_len = rest_len[s]
        m_axis.normalize()
        idx_r = rig.matrix_world @ rig.pose.bones[f"index_01_{s}"].head
        pinky_r = rig.matrix_world @ rig.pose.bones[f"pinky_01_{s}"].head
        m_across = (idx_r - pinky_r)
        m_across -= m_axis * m_across.dot(m_axis)
        m_across.normalize()
        # Hers: hanging straight down from the cuff, thumb forward (the way her feet point), palm to her thigh.
        axis = (axis + Vector((0.0, 0.0, -1.0))).normalized()
        across = facing - axis * facing.dot(axis)
        across.normalize()
        src = Matrix((m_axis, m_across, m_axis.cross(m_across))).transposed()
        dst = Matrix((axis, across, axis.cross(across))).transposed()
        rot = dst @ src.inverted()
        # (A hand is about a ninth of a person's height. Her generated mitten was longer: a paddle.)
        scale = 0.108 * height / m_len
        print("skin: her", s, "mitten was", round(length, 3), "m long; her hand is", round(m_len * scale, 3), "| scale", round(scale, 3))
        for i, (p, ww, ok) in enumerate(zip(co, w, is_body)):
            part = ww.get(f"hand_{s}", 0) + sum(ww.get(f"{f}_0{n}_{s}", 0) for f in FINGERS for n in (1, 2, 3))
            fore = ww.get(f"lowerarm_{s}", 0)
            t = (p - m_wrist).dot(m_axis)
            if ok and (part > 0.5 or (part + fore > 0.6 and t > -0.05)):
                keep_all[i] = True
                new_co[i] = wrist + rot @ ((p - m_wrist) * scale)
        dead_verts.update(idx)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep_all[v.index]], context="VERTS")
    bm.to_mesh(body.data)
    bm.free()
    kept = [p for p, k in zip(new_co, keep_all) if k]
    for m in list(body.modifiers):
        body.modifiers.remove(m)
    body.parent = None
    body.matrix_world = Matrix.Identity(4)
    for v, p in zip(body.data.vertices, kept):
        v.co = p
    body.data.update()
    body.vertex_groups.clear()
    src_img = next(n.image for n in body.material_slots[0].material.node_tree.nodes if n.type == "TEX_IMAGE" and n.image)
    body.data.materials.clear()
    # Pale skin: the MPFB woman's, with most of its colour taken out and lifted. Pale, not grey.
    # (Not toned to the skin her own picture gives her, which is grey: pale skin under a lamp is pale and warm.)
    body.data.materials.append(skin_material("ghost_skin", src_img, (1.12, 1.1, 1.08), 0.4))
    for p in body.data.polygons:
        p.use_smooth = True
    sub = body.modifiers.new("smooth", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    for o in (rig, eyes):
        bpy.data.objects.remove(o, do_unlink=True)
    # Her own mittens go.
    gbm = bmesh.new()
    gbm.from_mesh(gh_body.data)
    gbm.verts.ensure_lookup_table()
    dead = [f for f in gbm.faces if all(v.index in dead_verts for v in f.verts)]
    bmesh.ops.delete(gbm, geom=dead, context="FACES")
    bmesh.ops.delete(gbm, geom=[v for v in gbm.verts if not v.link_faces], context="VERTS")
    gbm.to_mesh(gh_body.data)
    gbm.free()
    gh_body.data.update()
    print("skin: her mittens,", len(dead), "faces, gave way to", len(kept), "points of hand")
    body.name = "ghost_hands"
    body["person"] = "ghost"
    return body
