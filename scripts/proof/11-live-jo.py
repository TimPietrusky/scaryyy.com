"""Step 11 of the proof: Jo as a live figure, with a skeleton the page can move.

    blender -b -P scripts/proof/11-live-jo.py

Jo is live now: the film of him was shot for one spot and one thing to do. The page needs him to sit, wonder at a
lamp that has gone out, get up, walk to it, switch it on, walk back, sit down again, turn back when it goes out
again, kick it over when he has had enough, and take fright at her wherever she stands. So he goes over as she
did: his meshes at rest in his own space (up is y, he faces +z), his skeleton (the game's own, 53 bones), and
what he does as turns of those bones, frame by frame:

  sit      the game's own seated pose, breathing (the film's first four seconds)
  recoil   the game's own start in his seat (the film's reaction, before he gets up)
  rise     getting up off a low seat: captured (CMU 13_05), as the film had it; played backwards he sits down
  walk     one stride, looped, the travel taken out: captured (CMU 07_12, "brisk walk")
  kick     a kick: captured (CMU 74_03)
  scared   a start on his feet: captured (CMU 79_73)

Captured motion is put on his skeleton as mocap.py put it for the film (each bone turned from its rest by what the
captured bone turned from the take's T-pose). The walk has the same table as hers: how far the planted foot has
gone back under him by each frame, and which feet are down, so that the page can keep a planted foot planted.

His hair: the film grew strands, which a page cannot draw. Seen from behind (which is how he is seen most) it is
now a cap: the part of his scalp the hair grows on, lifted off the skull by a centimetre and a half at its
thickest and down to nothing at its edge, with a clean line at the nape and round the ears; and short tufts over
its crown for an outline that is not a helmet's.

Reads assets-src/proof/people.blend; writes assets-src/proof/live/jo.json, jo.bin and jo_face.png.
"""
import json
import math
import os
import random
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mocap  # noqa: E402
import plib  # noqa: E402
from plib import MANIFEST  # noqa: E402

OUT = os.path.join(plib.SRC, "live")
MOCAP = os.path.join(plib.SRC, "mocap")
bpy.ops.wm.open_mainfile(filepath=os.path.join(plib.SRC, "people.blend"))
scene = bpy.context.scene
rng = random.Random(3)
rig = bpy.data.objects["jorig"]
root = bpy.data.objects["jo_root"]
parts = [bpy.data.objects[n] for n in ("jo_body", "jo_skin", "jo_eyes")]
for o in parts:
    for m in o.modifiers:
        if m.type == "SUBSURF":
            m.show_viewport = False
scene.frame_set(0)
bpy.context.view_layer.update()
FPS_FILM = scene.render.fps

BLOB = bytearray()
ARRAYS = {}


def put(name, array, comps=1):
    a = np.ascontiguousarray(array)
    while len(BLOB) % 4:
        BLOB.append(0)
    ARRAYS[name] = {"type": str(a.dtype), "offset": len(BLOB), "count": int(a.size), "comps": comps}
    BLOB.extend(a.tobytes())


# ------------------------------------------------------------------ his spaces
# In the room he hangs on an empty (`jo_root`: where he is and which way he faces). With that taken off he stands
# at the middle of the world, upright (z up), in metres: "the standing world". His own space for the page is that
# world turned so that up is y and he faces +z.
A_seat = rig.matrix_world.copy()
A_c = root.matrix_world.inverted() @ rig.matrix_world
SCALE = A_c.to_scale()[0]
bones = rig.data.bones
NAMES = [b.name for b in bones]
BI = {n: i for i, n in enumerate(NAMES)}
PARENT = [BI[b.parent.name] if b.parent else -1 for b in bones]


def rigid(m):
    return Matrix.Translation(m.translation) @ m.to_quaternion().to_matrix().to_4x4()


REST_W = {n: rigid(A_c @ bones[n].matrix_local) for n in NAMES}
rest_rot = {n: m.to_quaternion() for n, m in REST_W.items()}
rest_pos = {n: m.translation.copy() for n, m in REST_W.items()}
REST_L = {n: (REST_W[bones[n].parent.name].inverted() @ REST_W[n]) if bones[n].parent else REST_W[n].copy() for n in NAMES}
jo_facing = mocap.facing(rest_pos["thigh_l"], rest_pos["thigh_r"])
up = Vector((0, 0, 1))
left = up.cross(jo_facing).normalized()
R_M = Matrix((left, up, jo_facing)).to_4x4()  # the standing world to his own space
R_M_INV = R_M.inverted()
stand_height = rest_pos["pelvis"].z
foot_height = rest_pos["foot_l"].z
print("jo: scale", round(SCALE, 4), "| stands", round(stand_height, 3), "at the hips,", round(max(p.z for p in rest_pos.values()), 3), "at the top bone | faces", tuple(round(v, 2) for v in jo_facing), "| bones", len(NAMES))

# ------------------------------------------------------------------ his meshes, at rest, in his own space
import OpenImageIO as oiio  # noqa: E402

cfg = oiio.ImageSpec()
cfg["oiio:UnassociatedAlpha"] = 1
inp = oiio.ImageInput.open(os.path.join(plib.SRC, "jo_parts.png"), cfg)
spec = inp.spec()
label = inp.read_image(oiio.FLOAT).reshape(spec.height, spec.width, spec.nchannels)
inp.close()
SKIN, HAIR, CLOTH, FLAT = 0, 1, 2, 3

used_bones = set()
meshes = []
for o in parts:
    me = o.data
    M0 = R_M @ A_c @ rig.matrix_world.inverted() @ o.matrix_world
    n3 = M0.to_3x3().inverted().transposed()
    uv = me.uv_layers.active.data
    groups = {g.index: g.name for g in o.vertex_groups}
    verts, index, tris = [], {}, []
    for p in me.polygons:
        corners = []
        for li in p.loop_indices:
            vi = me.loops[li].vertex_index
            u, v = uv[li].uv
            key = (vi, round(u, 5), round(v, 5))
            if key not in index:
                index[key] = len(verts)
                verts.append((vi, u, v))
            corners.append(index[key])
        for k in range(1, len(corners) - 1):
            tris.append((corners[0], corners[k], corners[k + 1]))
    co = np.array([list(M0 @ me.vertices[vi].co) for vi, _, _ in verts])
    no = np.array([list((n3 @ me.vertex_normals[vi].vector).normalized()) for vi, _, _ in verts])
    uvs = np.array([(u, 1.0 - v) for _, u, v in verts])
    w = []
    for vi, _, _ in verts:
        got = [(groups[g.group], g.weight) for g in me.vertices[vi].groups if groups[g.group] in BI and g.weight > 1e-4]
        got.sort(key=lambda t: -t[1])
        got = got[:4] or [("pelvis", 1.0)]
        total = sum(t[1] for t in got)
        w.append([(n, x / total) for n, x in got])
        used_bones.update(n for n, _ in got)
    if o.name == "jo_body":
        px = np.clip((uvs[:, 0] * spec.width).astype(int), 0, spec.width - 1)
        py = np.clip((uvs[:, 1] * spec.height).astype(int), 0, spec.height - 1)
        at = label[py, px]
        kind = np.where(at[:, :3].max(axis=1) < 0.5, CLOTH, at[:, :3].argmax(axis=1))
    elif o.name == "jo_skin":
        kind = np.full(len(co), SKIN)
    else:
        kind = np.full(len(co), FLAT)
    meshes.append({"name": o.name, "object": o, "co": co, "no": no, "uv": uvs, "tri": np.array(tris), "w": w, "kind": kind, "src": [vi for vi, _, _ in verts]})
    print("jo:", o.name, len(co), "points", len(tris), "triangles")

# ------------------------------------------------------------------ his shade on himself, as he sits
deps = bpy.context.evaluated_depsgraph_get()
Gw = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
posed, all_v, all_f = [], [], []
for m in meshes:
    ev = m["object"].evaluated_get(deps)
    wm = Gw @ m["object"].matrix_world
    pv = [wm @ v.co for v in ev.data.vertices]
    n3 = wm.to_3x3().inverted().transposed()
    pn = [(n3 @ v.normal).normalized() for v in ev.data.vertices]
    posed.append((pv, pn))
    base = len(all_v)
    all_v.extend(pv)
    all_f.extend(tuple(base + i for i in p.vertices) for p in ev.data.polygons)
centre0 = Gw @ A_seat @ rig.pose.bones["pelvis"].matrix.translation
for o in scene.objects:
    if o.type != "MESH" or o.get("person") or o.name == "haze" or o.hide_render:
        continue
    c = Gw @ o.matrix_world @ (sum((Vector(b) for b in o.bound_box), Vector()) / 8)
    if (c - centre0).length > 1.6 or max(o.dimensions) > 4:
        continue
    em = bpy.data.meshes.new_from_object(o.evaluated_get(deps))
    em.transform(Gw @ o.matrix_world)
    base = len(all_v)
    all_v.extend(v.co.copy() for v in em.vertices)
    all_f.extend(tuple(base + i for i in p.vertices) for p in em.polygons)
    bpy.data.meshes.remove(em)
tree = BVHTree.FromPolygons(all_v, all_f)
for m, (pv, pn) in zip(meshes, posed):
    ao_src = np.ones(len(pv))
    for i in range(len(pv)):
        n = pn[i]
        p = pv[i] + n * 0.005
        t1 = n.orthogonal().normalized()
        t2 = n.cross(t1)
        hit = 0.0
        for _ in range(16):
            r1, r2 = rng.random(), rng.random()
            r = math.sqrt(r1)
            a = 2 * math.pi * r2
            d = t1 * (r * math.cos(a)) + t2 * (r * math.sin(a)) + n * math.sqrt(1 - r1)
            h = tree.ray_cast(p, d, 0.4)
            if h[0] is not None:
                hit += 1.0 - h[3] / 0.4
        ao_src[i] = 1.0 - hit / 16
    # (His back and his seat are against the couch only while he sits: what the couch shades of him is not kept
    # at more than half, so that he is not dark there when he stands.)
    m["ao"] = np.maximum(ao_src[m["src"]], 0.5)

# ------------------------------------------------------------------ his hair: a cap, and tufts
# (The page's hair is no longer this cap: scripts/proof/10b-jo-pack.mjs makes it, from his skin's mesh and the
# points marked as hair here, as a picture read per pixel and a shell lifted off his scalp. What is kept of this
# part is which points of his skin the film grew hair on (their `kind`); the cap and the tufts written below are
# replaced when he is packed.)
hair = bpy.data.objects["jo_hair"]
hw = hair.matrix_world
hp = np.empty(len(hair.data.points) * 3, dtype=np.float32)
hair.data.attributes["position"].data.foreach_get("vector", hp)
hp = hp.reshape(-1, 3)
hp = (np.array(hw.to_3x3()) @ hp.T).T + np.array(hw.translation)
first = [c.first_point_index for c in hair.data.curves]
count = [c.points_length for c in hair.data.curves]
# (The strands are where his head is at frame 0; brought to where his head is at rest, in his own space.)
head_now = rig.matrix_world @ rig.pose.bones["head"].matrix
head_rest = rig.matrix_world @ bones["head"].matrix_local
to_rest = R_M @ A_c @ rig.matrix_world.inverted() @ head_rest @ head_now.inverted()
roots = KDTree(len(first))
for i, f0 in enumerate(first):
    roots.insert(to_rest @ Vector(hp[f0]), i)
roots.balance()
skin_m = next(m for m in meshes if m["name"] == "jo_skin")
sk = skin_m["object"].data
src_co = {vi: Vector(skin_m["co"][i]) for i, vi in enumerate(skin_m["src"])}
head_at = R_M @ rest_pos["head"]
crown = max(p.y for p in src_co.values())
# Where hair grows. In front and on top: where the film grew it. At the back the film's hair stopped in a V high
# on his skull and left a bare nape, which from behind (and he is seen from behind) read as a wig worn too high.
# So the back is cut as a barber cuts it: a level line across the nape, a couple of centimetres under his ear
# lobes, turning up behind each ear and going round it.
grown = {vi: roots.find(p)[2] < 0.008 for vi, p in src_co.items()}
head_pts = [p for p in src_co.values() if p.y > head_at.y]
ear_out = max(abs(p.x - head_at.x) for p in head_pts)
ear_pts = [p for p in head_pts if abs(p.x - head_at.x) > ear_out - 0.012]
EAR_LO, EAR_HI = min(p.y for p in ear_pts), max(p.y for p in ear_pts)
EAR_Z = sum(p.z for p in ear_pts) / len(ear_pts)
NAPE = EAR_LO - float(os.environ.get("PROOF_JO_NAPE", "0.022"))
BEHIND = float(os.environ.get("PROOF_JO_BEHIND", "0.012"))
print("jo: his head: bone foot y", round(head_at.y, 3), "z", round(head_at.z, 3), "crown", round(crown, 3), "ears y", round(EAR_LO, 3), "to", round(EAR_HI, 3), "at z", round(EAR_Z, 3), "out", round(ear_out, 3),
      "; the film's hair at the back came down to y", round(min((p.y for vi, p in src_co.items() if grown[vi] and abs(p.x - head_at.x) < 0.02 and p.z < EAR_Z), default=0), 3), "; nape line y", round(NAPE, 3))


def nape_line(p):
    """How low hair grows at a point behind his ears: level across the nape, up and round behind the ear."""
    side = min(1.0, max(0.0, (abs(p.x - head_at.x) - 0.034) / 0.034))
    side = side * side * (3 - 2 * side)
    return NAPE + (EAR_LO + 0.014 - NAPE) * side


def allowed(p):
    if p.z < EAR_Z - BEHIND:
        return p.y >= nape_line(p)
    if p.y < EAR_LO + 0.01:
        return False
    # (forward of his ear: nothing under the temple)
    if p.z > head_at.z + 0.01 and p.y < head_at.y + 0.075:
        return False
    return True


def cut(p):
    """Hair the film did not grow: the back of his head down to the nape's line."""
    return p.z < EAR_Z - BEHIND and p.y >= nape_line(p) and p.y < EAR_HI + 0.03


scalp_src = {vi for vi, g in grown.items() if (g and allowed(src_co[vi])) or cut(src_co[vi])}
near_src = {}
for e in sk.edges:
    a, b_ = e.vertices
    near_src.setdefault(a, []).append(b_)
    near_src.setdefault(b_, []).append(a)
# (no islands, no holes: a point is hair if most of the points it is joined to are)
for _ in range(3):
    new = set(scalp_src)
    for vi, ns in near_src.items():
        if vi not in src_co:
            continue
        share = sum(1 for n in ns if n in scalp_src) / max(1, len(ns))
        if share >= 0.6 and allowed(src_co[vi]):
            new.add(vi)
        elif share <= 0.34:
            new.discard(vi)
    scalp_src = new
# How far each point of the scalp is from the edge of the hair, in rings of points.
ring = {vi: 0 for vi in scalp_src if any(n not in scalp_src for n in near_src.get(vi, []))}
frontier = list(ring)
while frontier:
    nxt = []
    for vi in frontier:
        for n in near_src.get(vi, []):
            if n in scalp_src and n not in ring:
                ring[n] = ring[vi] + 1
                nxt.append(n)
    frontier = nxt
edge_len = float(np.mean([(src_co[e.vertices[0]] - src_co[e.vertices[1]]).length for e in sk.edges if e.vertices[0] in scalp_src and e.vertices[1] in scalp_src]))
skin_kind = np.array([HAIR if vi in scalp_src else SKIN for vi in skin_m["src"]])
skin_m["kind"] = skin_kind
# The cap: the scalp's own faces, lifted. Thickest over the crown, a little less at the back, nothing at its edge.
cap_index = {}
cap_co, cap_no, cap_uv, cap_w, cap_tri, cap_ao = [], [], [], [], [], []
src_no = {vi: Vector(skin_m["no"][i]) for i, vi in enumerate(skin_m["src"])}
src_first = {}
for i, vi in enumerate(skin_m["src"]):
    src_first.setdefault(vi, i)
THICK = float(os.environ.get("PROOF_JO_HAIR", "0.015"))
for p in sk.polygons:
    if not all(v in scalp_src for v in p.vertices):
        continue
    corner = []
    for vi in p.vertices:
        if vi not in cap_index:
            cap_index[vi] = len(cap_co)
            pos = src_co[vi]
            n = src_no[vi]
            far = min(1.0, ring.get(vi, 0) * edge_len / 0.028)
            far = far * far * (3 - 2 * far)
            high = min(1.0, max(0.0, (pos.y - NAPE) / max(1e-3, crown - NAPE)))
            # (a little uneven, as hair lies: by where the point is, not by chance, so that it is the same every time)
            rough = 0.75 + 0.25 * math.sin(pos.x * 310.0 + pos.y * 170.0) * math.sin(pos.z * 260.0 - pos.y * 90.0)
            lift = THICK * far * (0.55 + 0.45 * high) * rough + 0.0008
            cap_co.append(list(pos + n * lift))
            cap_no.append(list(n))
            # (where along a strand this point is, for the page's streaks: round his head, and down it)
            cap_uv.append((math.atan2(pos.x - head_at.x, pos.z - head_at.z) / (2 * math.pi) + 0.5, (crown - pos.y) / max(1e-3, crown - NAPE)))
            cap_w.append(skin_m["w"][src_first[vi]])
            cap_ao.append(0.55 + 0.45 * far)
        corner.append(cap_index[vi])
    for k in range(1, len(corner) - 1):
        cap_tri.append((corner[0], corner[k], corner[k + 1]))
meshes.append({"name": "jo_hair", "co": np.array(cap_co), "no": np.array(cap_no), "uv": np.clip(np.array(cap_uv), 0, 1), "tri": np.array(cap_tri), "w": cap_w, "kind": np.full(len(cap_co), HAIR), "ao": np.array(cap_ao)})
print("jo: hair grows on", len(scalp_src), "points of his scalp (the film's strands stood on", sum(grown.values()), "); the cap:", len(cap_co), "points,", len(cap_tri), "triangles, up to", round(THICK * 1000), "mm thick; nape line", round((NAPE - head_at.y) * 100, 1), "cm over the head bone's foot")
# Tufts: short ribbons over the crown and the back of the cap, lying the way the hair lies (back and down), for an
# outline with some life in it. None at the edge of the hair.
cards = {"pos": [], "tan": [], "nor": [], "par": [], "idx": []}
scalp_list = [vi for vi in scalp_src if ring.get(vi, 0) >= 3]
for _ in range(420):
    vi = scalp_list[rng.randrange(len(scalp_list))]
    n = src_no[vi]
    start = src_co[vi] + n * (THICK * 0.8)
    lie = (Vector((rng.uniform(-0.25, 0.25), -1.0, -0.55)) - n * Vector((0.0, -1.0, -0.55)).dot(n)).normalized()
    length = rng.uniform(0.018, 0.034)
    pts = [start + lie * (length * k / 3) + n * (0.004 * math.sin(math.pi * k / 3) + 0.002 * k / 3) for k in range(4)]
    width = rng.uniform(0.006, 0.01)
    strip = rng.randrange(3)
    flip = rng.random() < 0.5
    base = len(cards["pos"])
    for k, q in enumerate(pts):
        t = (pts[min(3, k + 1)] - pts[max(0, k - 1)]).normalized()
        for side in (-1.0, 1.0):
            cards["pos"].append(tuple(q))
            cards["tan"].append(tuple(t))
            cards["nor"].append(tuple(n))
            cards["par"].append((((side if not flip else -side) + 1) * 127.5, k / 3 * 255, strip, width * (1.0 - 0.5 * (k / 3) ** 2) / 0.00005, 0))
    for k in range(3):
        a = base + k * 2
        cards["idx"] += [a, a + 1, a + 2, a + 1, a + 3, a + 2]

# ------------------------------------------------------------------ what he does
ORDER = mocap.ORDER
MAP = mocap.MAP
frames_q, frames_p, CLIPS = [], [], {}


def film_frame(f):
    """The film's own pose at a frame: every bone's turn from rest, and his hips' place in their rest's own axes (metres)."""
    scene.frame_set(f)
    bpy.context.view_layer.update()
    q = np.zeros((len(NAMES), 4), dtype=np.float32)
    for n in NAMES:
        r = rig.pose.bones[n].matrix_basis.to_quaternion()
        q[BI[n]] = (r.x, r.y, r.z, r.w)
    return q, np.array(rig.pose.bones["pelvis"].matrix_basis.translation) * SCALE


def add_clip(name, qs, ps, fps, **more):
    CLIPS[name] = {"at": len(frames_q), "frames": len(qs), "fps": fps, **more}
    frames_q.extend(qs)
    frames_p.extend(ps)


clips = MANIFEST["clips"]["jo"]
f0 = round(clips["idle"]["from"] * FPS_FILM)
f1 = round(clips["idle"]["to"] * FPS_FILM)
got = [film_frame(f) for f in range(f0, f1 + 1, 4)]
add_clip("sit", [g[0] for g in got], [g[1] for g in got], FPS_FILM / 4)
r0 = round(clips["react"]["from"] * FPS_FILM)
r1 = round((clips["react"]["from"] + MANIFEST["beats"]["rise"]) * FPS_FILM)
got = [film_frame(f) for f in range(r0, r1 + 1)]
add_clip("recoil", [g[0] for g in got], [g[1] for g in got], FPS_FILM)
# (How his hands hang and his fingers lie when he is on his feet: the film's, from where he walks.)
loose_q, _ = film_frame(round((clips["react"]["from"] + MANIFEST["beats"]["walk"] + 0.6) * FPS_FILM))
scene.frame_set(0)
bpy.context.view_layer.update()
seat_q, seat_p = film_frame(0)
# Where his hips are as he sits, in the standing world.
seat_pelvis = (A_c @ rig.pose.bones["pelvis"].matrix).translation.copy()


def calibrate(take):
    z0 = mocap.yaw_between(take.t_facing, jo_facing)
    fix = {}
    for src, tgt in MAP.items():
        if src in mocap.AIM_SRC:
            d_t = (rest_pos[mocap.AIM_TGT[tgt]] - rest_pos[tgt]).normalized()
            fix[tgt] = d_t.rotation_difference(z0 @ take.t_dir[src])
        else:
            fix[tgt] = Quaternion()
    for s in "lr":
        fix["hand_" + s] = fix["lowerarm_" + s]
        fix["ball_" + s] = fix["foot_" + s]
    return z0, fix


def to_bones(take, z0, fix, rot, turn, pelvis_at, base_q):
    """One frame of a take as his bones' turns from rest (all of them: those no take moves keep `base_q`) and his hips' place."""
    want = {tgt: turn @ (z0 @ (rot[src] @ take.t_rot[src].inverted()) @ z0.inverted()) @ fix[tgt] @ rest_rot[tgt] for src, tgt in MAP.items()}
    q = np.array(base_q, dtype=np.float32)
    world_rot, world_m = {}, {}
    loc = Vector((0, 0, 0))
    for n in NAMES:
        p = bones[n].parent
        p_rot = world_rot[p.name] if p else Quaternion()
        p_m = world_m[p.name] if p else Matrix.Identity(4)
        rl = REST_L[n]
        if n in want:
            local = (p_rot @ rl.to_quaternion()).inverted() @ want[n]
            q[BI[n]] = (local.x, local.y, local.z, local.w)
        else:
            local = Quaternion((q[BI[n]][3], q[BI[n]][0], q[BI[n]][1], q[BI[n]][2]))
        move = Vector((0, 0, 0))
        if n == "pelvis":
            move = (p_m @ rl).inverted() @ pelvis_at
            loc = move
        world_rot[n] = p_rot @ rl.to_quaternion() @ local
        world_m[n] = p_m @ rl @ Matrix.Translation(move) @ local.to_matrix().to_4x4()
    return q, np.array(loc), world_m


def no_flips(qs):
    for i in range(1, len(qs)):
        flip = (qs[i] * qs[i - 1]).sum(axis=1) < 0
        qs[i][flip] *= -1
    return qs


FPS = 30
# ---- getting up (and, backwards, sitting down)
STAND0, STAND1, HURRY = 1240, 1566, 1.3
stand = mocap.Take(scene, os.path.join(MOCAP, "13_05.bvh"), STAND0, STAND1)
z_s, fix_s = calibrate(stand)
seat_turn = mocap.yaw_between(z_s @ stand.face[STAND0], jo_facing)
seat_z = stand.hips[STAND0].z
up_z = max(stand.hips[f].z for f in range(STAND0, STAND1))
across = stand_height / stand.t_hips_z
rise_scale = (up_z * across - seat_pelvis.z) / (up_z - seat_z)
# (up to where he is on his feet and still: before the captured man turns and steps off)
f_up = next(f for f in range(STAND0, STAND1) if stand.hips[f].z - seat_z > 0.985 * (up_z - seat_z))
f_end = min(STAND1 - 1, f_up + 30)
qs, ps, last_m = [], [], None
n_rise = round((f_end - STAND0) / 120.0 / HURRY * FPS)
for k in range(n_rise + 1):
    f = STAND0 + (f_end - STAND0) * k / n_rise
    rot, hips, _ = stand.at(f)
    flat = seat_turn @ z_s @ Vector((hips.x - stand.hips[STAND0].x, hips.y - stand.hips[STAND0].y, 0.0))
    pelvis = Vector((seat_pelvis.x + flat.x * across, seat_pelvis.y + flat.y * across, seat_pelvis.z + (hips.z - seat_z) * rise_scale))
    # (out of the game's seated pose over the first third of a second, as the film did)
    k_in = mocap.smooth(k / FPS, 0.0, 0.35)
    q, loc, last_m = to_bones(stand, z_s, fix_s, rot, seat_turn, pelvis, seat_q if k_in < 1 else loose_q)
    if k_in < 1:
        base = seat_q.copy()
        flip = (q * base).sum(axis=1) < 0
        base[flip] *= -1
        q = base * (1 - k_in) + q * k_in
        q /= np.linalg.norm(q, axis=1, keepdims=True)
        loc = seat_p * (1 - k_in) + loc * k_in
    qs.append(q)
    ps.append(loc)
end_face = seat_turn @ z_s @ stand.face[int(f_end)]
end_pelvis = last_m["pelvis"].translation
add_clip("rise", no_flips(qs), ps, FPS, end={"x": float((R_M @ end_pelvis).x), "z": float((R_M @ end_pelvis).z), "yaw": float(math.atan2((R_M @ end_face).x, (R_M @ end_face).z))})
print("jo: gets up in", round(n_rise / FPS, 2), "s; ends", tuple(round(v, 2) for v in (R_M @ end_pelvis)), "(his own space), facing", round(math.degrees(CLIPS["rise"]["end"]["yaw"])), "degrees off the way he sat")

# ---- the walk
walk = mocap.Take(scene, os.path.join(MOCAP, "07_12.bvh"), 2, 262)
loop_a, loop_b, miss = walk.cycle()
z_w, fix_w = calibrate(walk)
per_unit = stand_height / walk.t_hips_z
travel = walk.hips[loop_b] - walk.hips[loop_a]
travel.z = 0.0
span = loop_b - loop_a
seconds = span / 120.0
turn_w = mocap.yaw_between(z_w @ travel.normalized(), jo_facing)
N = max(8, round(seconds * FPS))
LEAD = 14
qs, ps, world = [], [], []
for k in range(N):
    f = loop_a + span * k / N
    rot, hips, _ = walk.at(f)
    near_end = (f - (loop_b - LEAD)) / LEAD
    if near_end > 0:
        rot2, hips2, _ = walk.at(f - span)
        kk = mocap.smooth(near_end, 0, 1)
        rot = {n: rot[n].slerp(rot2[n], kk) for n in MAP}
        hips = hips.lerp(hips2 + travel, kk)
    rel = hips - walk.hips[loop_a] - travel * (k / N)
    flat = turn_w @ z_w @ Vector((rel.x, rel.y, 0.0))
    pelvis = Vector((flat.x * per_unit, flat.y * per_unit, hips.z * per_unit))
    q, loc, wm = to_bones(walk, z_w, fix_w, rot, turn_w, pelvis, loose_q)
    qs.append(q)
    ps.append(loc)
    world.append(wm)
ps = np.array(ps)
ankle = lambda k, s: world[k % N][f"foot_{s}"].translation
low = np.array([min(ankle(k, "l").z, ankle(k, "r").z) for k in range(N)])
pin = foot_height - low
pin = (np.roll(pin, 1) + pin + np.roll(pin, -1)) / 3.0
# (the pelvis bone's own axes: which of them is up is found, not assumed)
up_axis = (REST_W["pelvis"].to_3x3().inverted() @ up)
ps += np.outer(pin, np.array(up_axis))
flat_axes = [REST_W["pelvis"].to_3x3().inverted() @ v for v in (left, jo_facing)]
for ax in flat_axes:
    a = np.array(ax)
    ps -= np.outer(np.ones(N) * (ps @ a).mean(), a)
fwd = lambda k, s: ankle(k, s).dot(jo_facing)
went = np.zeros(N + 1, dtype=np.float32)
down = "l" if ankle(0, "l").z <= ankle(0, "r").z else "r"
for k in range(N):
    other = "r" if down == "l" else "l"
    if ankle(k, other).z < ankle(k, down).z - 0.004:
        down = other
    went[k + 1] = went[k] + max(0.0, fwd(k, down) - fwd(k + 1, down))
stride = float(went[N])
add_clip("walk", no_flips(qs), list(ps), FPS, stride=stride, seconds=seconds, speed=stride / seconds)
put("walk_went", went, 1)
put("walk_down", np.array([[1 if ankle(k, s).z - min(ankle(k, "l").z, ankle(k, "r").z) < 0.012 else 0 for s in "lr"] for k in range(N)], dtype=np.uint8), 2)
print("jo: walk loop", loop_a, loop_b, "miss", round(miss, 3), "|", round(seconds, 2), "s a stride of", round(stride, 3), "m:", round(stride / seconds, 2), "m/s")


def feet_down(world):
    """For each frame, which feet are on the floor (left, right): low, and not on their way anywhere."""
    out = []
    lows = min(min(w["foot_l"].translation.z, w["foot_r"].translation.z) for w in world)
    for k, w in enumerate(world):
        row = []
        for s in "lr":
            z = w[f"foot_{s}"].translation.z
            a = world[max(0, k - 1)][f"foot_{s}"].translation
            b_ = world[min(len(world) - 1, k + 1)][f"foot_{s}"].translation
            row.append(1 if z - lows < 0.035 and (b_ - a).length * FPS / 2 < 0.45 else 0)
        out.append(row)
    return np.array(out, dtype=np.uint8)


def one_shot(name, file, first, last, pick, before, after, note, turning=None):
    """A captured move on the spot: the part of a take round its liveliest moment, his hips relative to where they start.
    `turning`: instead, the part of the take in which he turns round by that many degrees (the shortest such)."""
    take = mocap.Take(scene, os.path.join(MOCAP, file), first, last)
    z0, fix = calibrate(take)
    if turning:
        fr = list(range(first, last))
        un = [math.atan2(take.face[fr[0]].x, take.face[fr[0]].y)]
        for f in fr[1:]:
            d = math.atan2(take.face[f].x, take.face[f].y) - un[-1]
            un.append(un[-1] + (d + math.pi) % (2 * math.pi) - math.pi)
        best_i, best_j, j = 0, len(un) - 1, 0
        for i in range(len(un)):
            j = max(j, i)
            while j < len(un) - 1 and abs(un[j] - un[i]) < math.radians(turning):
                j += 1
            if abs(un[j] - un[i]) >= math.radians(turning) and j - i < best_j - best_i:
                best_i, best_j = i, j
        a = max(first, fr[best_i] - round(before * 120))
        b_ = min(last - 1, fr[best_j] + round(after * 120))
        best = (a + b_) // 2
    else:
        # the liveliest moment: where the chosen joint moves fastest
        best, peak = first + 1, 0.0
        for f in range(first + 2, last - 2):
            d = 0.0
            for n in pick:
                d = max(d, take.rot[f + 2][n].rotation_difference(take.rot[f - 2][n]).angle)
            if d > peak:
                best, peak = f, d
        a = max(first, best - round(before * 120))
        b_ = min(last - 1, best + round(after * 120))
    turn = mocap.yaw_between(z0 @ take.face[a], jo_facing)
    unit = stand_height / take.t_hips_z
    n = round((b_ - a) / 120.0 * FPS)
    qs, ps, wm, world = [], [], None, []
    for k in range(n + 1):
        f = a + (b_ - a) * k / n
        rot, hips, _ = take.at(f)
        flat = turn @ z0 @ Vector((hips.x - take.hips[a].x, hips.y - take.hips[a].y, 0.0))
        pelvis = Vector((flat.x * unit, flat.y * unit, hips.z * unit))
        q, loc, wm = to_bones(take, z0, fix, rot, turn, pelvis, loose_q)
        qs.append(q)
        ps.append(loc)
        world.append(wm)
    # (his feet on the floor at his own leg's length, not the captured man's: his lowest ankle is set at his own)
    lowest = min(min(w["foot_l"].translation.z, w["foot_r"].translation.z) for w in world)
    ps = [p_ + np.array(up_axis) * (foot_height - lowest) for p_ in ps]
    put(f"{name}_down", feet_down(world), 2)
    end_face = turn @ z0 @ take.face[int(b_)]
    end = wm["pelvis"].translation
    # which foot went highest (the one that kicks), and when
    add_clip(name, no_flips(qs), ps, FPS, peak=round((best - a) / 120.0, 3), end={"x": float((R_M @ end).x), "z": float((R_M @ end).z), "yaw": float(math.atan2((R_M @ end_face).x, (R_M @ end_face).z))})
    print(f"jo: {name}: {note}: frames {a} to {b_} of {file} ({round((b_ - a) / 120.0, 2)} s), its liveliest moment {round((best - a) / 120.0, 2)} s in; ends", tuple(round(v, 2) for v in (R_M @ end)))


one_shot("kick", "74_03.bvh", 2, 395, ["RightLeg", "LeftLeg"], 1.0, 0.95, "a kick")
one_shot("scared", "79_73.bvh", 2, 500, ["LeftForeArm", "RightForeArm", "Spine1"], 0.45, 1.1, "a start")
# (a man walking who turns round and walks back: the turn itself, for when Jo turns back to the lamp or to the couch)
one_shot("turn", "36_02.bvh", 2, 1700, [], 0.3, 0.3, "turning round", turning=165)
scene.frame_set(0)

# ------------------------------------------------------------------ writing it down
face = next((n.image for n in bpy.data.materials["jo_skin"].node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None)
if face:
    face.filepath_raw = os.path.join(OUT, "jo_face.png")
    face.file_format = "PNG"
    face.save()
co_all = np.concatenate([m["co"] for m in meshes] + [np.array(cards["pos"])])
lo, hi = co_all.min(axis=0) - 1e-4, co_all.max(axis=0) + 1e-4
out_parts = []
for m in meshes:
    n = len(m["co"])
    joints = np.zeros((n, 4), dtype=np.uint8)
    weights = np.zeros((n, 4), dtype=np.int64)
    for i, ws in enumerate(m["w"]):
        q = [round(x * 255) for _, x in ws]
        q[0] += 255 - sum(q)
        for k, (bn, _) in enumerate(ws):
            joints[i, k] = BI[bn]
            weights[i, k] = q[k]
    key = m["name"]
    put(f"{key}_pos", np.round((m["co"] - lo) / (hi - lo) * 65535.0).astype(np.uint16), 3)
    put(f"{key}_nor", np.round(m["no"] * 127).astype(np.int8), 3)
    put(f"{key}_uv", np.round(np.clip(m["uv"], 0, 1) * 65535).astype(np.uint16), 2)
    put(f"{key}_joints", joints, 4)
    put(f"{key}_weights", weights.astype(np.uint8), 4)
    put(f"{key}_shade", np.stack([np.round(m["ao"] * 255), m["kind"]], axis=1).astype(np.uint8), 2)
    put(f"{key}_index", m["tri"].astype(np.uint16 if n < 65536 else np.uint32).reshape(-1), 1)
    out_parts.append(key)
put("hair_pos", np.round((np.array(cards["pos"]) - lo) / (hi - lo) * 65535.0).astype(np.uint16), 3)
put("hair_tan", np.round(np.array(cards["tan"]) * 127).astype(np.int8), 3)
put("hair_nor", np.round(np.array(cards["nor"]) * 127).astype(np.int8), 3)
put("hair_par", np.clip(np.round(np.array(cards["par"])), 0, 255).astype(np.uint8), 5)
put("hair_index", np.array(cards["idx"], dtype=np.uint16), 1)
rest_t, rest_q, inv_bind = [], [], []
for n in NAMES:
    rl = REST_L[n]
    rest_t.append(list(rl.translation))
    q = rl.to_quaternion()
    rest_q.append((q.x, q.y, q.z, q.w))
    m = REST_W[n].inverted() @ R_M_INV
    inv_bind.append([m[r][c] for r in range(3) for c in range(4)])
put("rest_t", np.array(rest_t, dtype=np.float32), 3)
put("rest_q", np.array(rest_q, dtype=np.float32), 4)
put("inv_bind", np.array(inv_bind, dtype=np.float32), 12)
put("clip_q", np.array(frames_q, dtype=np.float32), 4)
put("clip_p", np.array(frames_p, dtype=np.float32), 3)
rq = R_M.to_quaternion()
# Where he sits, in the room (the game's axes), and which way he faces there (about the vertical, from +z toward +x).
seat_at = Gw @ root.matrix_world.translation
seat_face = Gw.to_3x3() @ (A_seat.to_3x3() @ (A_c.to_3x3().inverted() @ jo_facing))
meta = {
    "arrays": ARRAYS,
    "parts": out_parts,
    "bones": NAMES,
    "parents": PARENT,
    "root": [rq.x, rq.y, rq.z, rq.w],
    "box": {"lo": [float(v) for v in lo], "hi": [float(v) for v in hi]},
    "clips": CLIPS,
    "seat": {"x": float(seat_at.x), "y": float(seat_at.y), "z": float(seat_at.z), "yaw": float(math.atan2(seat_face.x, seat_face.z))},
    "headBone": BI["head"],
    "standHeight": float(stand_height),
    "footHeight": float(foot_height),
    "face": bool(face),
}
with open(os.path.join(OUT, "jo.json"), "w") as fh:
    json.dump(meta, fh, indent=1)
with open(os.path.join(OUT, "jo.bin"), "wb") as fh:
    fh.write(BLOB)
print("jo: clips", {k: (v["frames"], v["fps"]) for k, v in CLIPS.items()}, "| seat", meta["seat"])
print("wrote jo.json and jo.bin:", round(len(BLOB) / 1024), "KB")
