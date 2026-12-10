"""Step 8 of the proof: the pale woman as a live figure, and what the page needs to light and move her.

    blender -b -P scripts/proof/08-live.py [-- look]

Reads assets-src/proof/people.blend (step 3: the room and the two people as they were filmed) and writes
assets-src/proof/live/: `live.json` and `live.bin` (scripts/proof/10-live-pack.mjs turns them into what the page
loads). Nothing is rendered here but, with `look`, a sheet of her walk for checking (live/walk-check.png).

  * Her mesh (the game's own, with the MPFB hands the film gave her), in her own space: up is y, she faces +z.
  * A skeleton. The game's model of her has none (she glides); a figure that is walked about needs one. Its
    joints are put where her proportions say they are, the skin is weighted to it (Blender's bone heat for her
    upper body; by rule for the gown below the hips, which hangs between two legs and belongs to neither, for
    her hair, which follows her head, and for her feet), and her hands ride the hand bones.
  * A slow walk from the Carnegie Mellon database (07_04, "slow walk"), put on that skeleton the way mocap.py
    put Jo's on his: one stride, looped, the travel taken out (the page moves her; the stride's length is
    written down so that her feet stay where they are put).
  * Her hair as ribbons: the film's own strands, one in fifty, each a strip that the page turns to the camera
    and cuts strands out of.
  * How much of the sky each point of her sees (her own body's shade on herself), for the light that comes
    from everywhere.
  * The room, for her: what stands between the lamp and her (a light copy of the furniture), where she can
    walk (a grid, with the furniture grown by her own width), the camera, the lamp, the television.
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

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mocap  # noqa: E402
import plib  # noqa: E402
from plib import MANIFEST  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
LOOK = "look" in argv
OUT = os.path.join(plib.SRC, "live")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.join(plib.SRC, "people.blend"))
scene = bpy.context.scene
scene.frame_set(0)
rng = random.Random(5)

ARRAYS = {}
BLOB = bytearray()


def put(name, array, comps=1):
    """One array into the blob (each starts on a multiple of four bytes)."""
    a = np.ascontiguousarray(array)
    while len(BLOB) % 4:
        BLOB.append(0)
    ARRAYS[name] = {"type": str(a.dtype), "offset": len(BLOB), "count": int(a.size), "comps": comps}
    BLOB.extend(a.tobytes())


# ------------------------------------------------------------------ her, as she stands
body = bpy.data.objects["ghost_body"]
hands = bpy.data.objects["ghost_hands"]
root = bpy.data.objects["ghost_root"]
hair = bpy.data.objects["ghost_hair"]
pivot = bpy.data.objects["ghost_pivot"]
if pivot.animation_data:
    pivot.animation_data_clear()
pivot.rotation_euler = (0.0, 0.0, 0.0)
for o in (body, hands):
    for m in o.modifiers:
        m.show_viewport = False
bpy.context.view_layer.update()
to_local = root.matrix_world.inverted()

# Her own space in Blender's axes: x across (her left is +x), z up, her toes toward -y. The page's: y up, +z the
# way she faces. One turn between them.
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
C_INV = C.inverted()


def model(v):
    return (v[0], v[2], -v[1])


def gather(ob):
    """An object's mesh in her own space: one vertex for each (vertex, place in the picture) it has."""
    me = ob.data
    m = to_local @ ob.matrix_world
    n3 = m.to_3x3().inverted().transposed()
    uv = me.uv_layers.active.data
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
    co = np.array([list(m @ me.vertices[vi].co) for vi, _, _ in verts], dtype=np.float64)
    no = np.array([list((n3 @ me.vertex_normals[vi].vector).normalized()) for vi, _, _ in verts], dtype=np.float64)
    # (A point no face of any size hangs on has no normal: it takes no light and is drawn as a black speck. It is
    # given the way out from her middle.)
    bare = np.linalg.norm(no, axis=1) < 0.5
    if bare.any():
        out_ = co[bare] * np.array([1.0, 1.0, 0.0])
        no[bare] = out_ / np.maximum(np.linalg.norm(out_, axis=1, keepdims=True), 1e-6)
        print("her:", ob.name, "points without a normal, given one:", int(bare.sum()))
    uvs = np.array([(u, v) for _, u, v in verts], dtype=np.float64)
    src = np.array([vi for vi, _, _ in verts], dtype=np.int64)
    return co, no, uvs, np.array(tris, dtype=np.int64), src


# Her gown has small holes in it (a missing face or two, as the model came): closed while she stands, by the
# cloth behind them; open, and black, when a stride pulls the cloth apart. They are filled: every gap of up to
# twelve edges gets a face, with the place in her picture its corners already have. (Her hem, cuffs and neck are
# long edges and stay open.)
import bmesh  # noqa: E402

_bm = bmesh.new()
_bm.from_mesh(body.data)
_uv = _bm.loops.layers.uv.active
_old = set(_bm.faces)
_filled = bmesh.ops.holes_fill(_bm, edges=[e for e in _bm.edges if e.is_boundary], sides=12)["faces"]
for f in _filled:
    for l in f.loops:
        src_l = next((o for o in l.vert.link_loops if o.face in _old), None)
        if src_l is not None:
            l[_uv].uv = src_l[_uv].uv
    f.smooth = True
_mesh = bpy.data.meshes.new("ghost_body_filled")
_bm.to_mesh(_mesh)
_bm.free()
body.data = _mesh
print("her: holes filled:", len(_filled), "faces")
# And one that is not a gap but a pocket: on her right side at the knee the model's cloth is pushed in on itself
# (a knot of faces sunk into the gown, dark inside). Seen from her side, mid-stride, it is a black diamond. The
# sunk points of her gown (those that see almost no sky, between her ankles and her waist) are drawn out to the
# surface their neighbours make.
_mw = to_local @ body.matrix_world
_pts = [_mw @ v.co for v in _mesh.vertices]
_tree = BVHTree.FromPolygons(_pts, [tuple(p.vertices) for p in _mesh.polygons])
_near = [[] for _ in _pts]
for e in _mesh.edges:
    _near[e.vertices[0]].append(e.vertices[1])
    _near[e.vertices[1]].append(e.vertices[0])
_sunk = set()
for i, p_ in enumerate(_pts):
    if not (0.14 < p_.z < 0.84):
        continue
    n_ = (_mw.to_3x3() @ _mesh.vertex_normals[i].vector).normalized()
    o_ = p_ + n_ * 0.004
    t1_ = n_.orthogonal().normalized()
    t2_ = n_.cross(t1_)
    hit_ = 0
    for k_ in range(12):
        a_ = 2 * math.pi * (k_ + 0.5) / 12
        r_ = 0.75 if k_ % 2 else 0.35
        d_ = t1_ * (r_ * math.cos(a_)) + t2_ * (r_ * math.sin(a_)) + n_ * math.sqrt(1 - r_ * r_)
        if _tree.ray_cast(o_, d_, 0.2)[0] is not None:
            hit_ += 1
    # (and on the outside of her: what is sunk into the gown, not her legs within it)
    if hit_ >= 9 and math.hypot(p_.x, p_.y) > 0.085:
        _sunk.add(i)
for _ in range(2):
    _sunk |= {j for i in _sunk for j in _near[i] if 0.14 < _pts[j].z < 0.84}
_inv = _mw.inverted()
for _ in range(30):
    moved = {}
    for i in _sunk:
        ns = _near[i]
        if ns:
            moved[i] = sum((_pts[j] for j in ns), Vector()) / len(ns)
    for i, p_ in moved.items():
        _pts[i] = p_
for i in _sunk:
    _mesh.vertices[i].co = _inv @ _pts[i]
_mesh.update()
print("her: sunk points of her gown drawn out:", len(_sunk))
b_co, b_no, b_uv, b_tri, b_src = gather(body)
h_co, h_no, h_uv, h_tri, h_src = gather(hands)
HEIGHT = float(b_co[:, 2].max())
print("her: body", len(b_co), "vertices", len(b_tri), "triangles; hands", len(h_co), len(h_tri), "; tall", round(HEIGHT, 3))

# What each point of her is (skin, hair, cloth), from the picture of her parts the film made.
import OpenImageIO as oiio  # noqa: E402

_cfg = oiio.ImageSpec()
_cfg["oiio:UnassociatedAlpha"] = 1  # (its alpha is one of the parts, not a transparency: the colours are left alone)
inp = oiio.ImageInput.open(os.path.join(plib.SRC, "ghost_parts.png"), _cfg)
spec = inp.spec()
parts = inp.read_image(oiio.FLOAT).reshape(spec.height, spec.width, spec.nchannels)
inp.close()
px = np.clip((b_uv[:, 0] * spec.width).astype(int), 0, spec.width - 1)
py = np.clip(((1.0 - b_uv[:, 1]) * spec.height).astype(int), 0, spec.height - 1)
at = parts[py, px, :3]
KIND_SKIN, KIND_HAIR, KIND_CLOTH, KIND_HAND = 0, 1, 2, 3
b_kind = np.where(at.max(axis=1) < 0.5, KIND_CLOTH, at.argmax(axis=1))
# The picture of her parts is cut into hundreds of small pieces and is read wrong at some of their edges: a point
# of her gown that is taken for hair is weighted to her head, stays behind when her leg swings, and tears a
# hole in the gown; it is also drawn hair-dark. So: no hair below her waist (her hair ends above it), and every
# point is what most of the points it is joined to are.
_h = b_co[:, 2]
print("her (as read): skin", int((b_kind == 0).sum()), "hair", int((b_kind == 1).sum()), "cloth", int((b_kind == 2).sum()), "| hair below her waist:", int(((b_kind == KIND_HAIR) & (_h < 0.88)).sum()))
b_kind = np.where((b_kind == KIND_HAIR) & (_h < 0.88), KIND_CLOTH, b_kind)
b_kind = np.where((b_kind == KIND_SKIN) & (_h > 0.25) & (_h < 0.7), KIND_CLOTH, b_kind)
_src_kind = {}
for i_, s_ in enumerate(b_src):
    _src_kind.setdefault(int(s_), []).append(i_)
_adj = {}
for e in body.data.edges:
    a_, c_ = e.vertices
    _adj.setdefault(a_, []).append(c_)
    _adj.setdefault(c_, []).append(a_)
changed = 0
for _ in range(3):
    kind_src = {s_: int(np.bincount(b_kind[idx], minlength=3).argmax()) for s_, idx in _src_kind.items()}
    new_kind = b_kind.copy()
    for s_, idx in _src_kind.items():
        ns = [kind_src[n_] for n_ in _adj.get(s_, []) if n_ in kind_src]
        if len(ns) >= 3:
            votes = np.bincount(ns, minlength=3)
            top_ = int(votes.argmax())
            if top_ != kind_src[s_] and votes[top_] >= 0.7 * len(ns):
                new_kind[idx] = top_
                changed += len(idx)
            else:
                new_kind[idx] = kind_src[s_]
    b_kind = new_kind
print("her: skin", int((b_kind == 0).sum()), "hair", int((b_kind == 1).sum()), "cloth", int((b_kind == 2).sum()), "| points set to what their neighbours are:", changed)

# ------------------------------------------------------------------ a skeleton
S = {"l": 1.0, "r": -1.0}
JOINTS = [
    ("pelvis", None, (0, 0, 0.84), (0, 0, 0.92)),
    ("spine_01", "pelvis", (0, 0, 0.92), (0, 0, 1.02)),
    ("spine_02", "spine_01", (0, 0, 1.02), (0, 0, 1.12)),
    ("spine_03", "spine_02", (0, 0, 1.12), (0, 0, 1.27)),
    ("neck_01", "spine_03", (0, 0, 1.27), (0, 0, 1.335)),
    ("head", "neck_01", (0, 0, 1.335), (0, 0, 1.53)),
]
for s, k in S.items():
    JOINTS += [
        (f"clavicle_{s}", "spine_03", (0.02 * k, 0, 1.235), (0.14 * k, 0, 1.245)),
        (f"upperarm_{s}", f"clavicle_{s}", (0.14 * k, 0, 1.245), (0.168 * k, 0, 1.085)),
        (f"lowerarm_{s}", f"upperarm_{s}", (0.168 * k, 0, 1.085), (0.17 * k, 0.015, 0.935)),
        (f"hand_{s}", f"lowerarm_{s}", (0.17 * k, 0.015, 0.935), (0.165 * k, 0.02, 0.80)),
        (f"thigh_{s}", "pelvis", (0.065 * k, 0, 0.80), (0.065 * k, -0.005, 0.43)),
        (f"calf_{s}", f"thigh_{s}", (0.065 * k, -0.005, 0.43), (0.063 * k, 0.02, 0.07)),
        (f"foot_{s}", f"calf_{s}", (0.063 * k, 0.02, 0.07), (0.063 * k, -0.085, 0.02)),
        (f"ball_{s}", f"foot_{s}", (0.063 * k, -0.085, 0.02), (0.063 * k, -0.14, 0.02)),
    ]
BODY_NAMES = [j[0] for j in JOINTS]
# Her gown below the waist is a part of its own, on bones of its own: eight chains round her, three bones long,
# hung from her hips. Nothing of it is weighted to her legs: the page swings the chains (they are a cloth's
# worth of weight on a thread) and her legs push them out of the way. An edge of the gown is then as long
# mid-stride as it is when she stands, where before it was stretched between her knees like rubber.
SKIRT_CHAINS, SKIRT_BONES = 8, 3
SKIRT_Z = [0.80, 0.56, 0.33, 0.10]
SKIRT_AT = []
for c in range(SKIRT_CHAINS):
    a_ = 2 * math.pi * c / SKIRT_CHAINS  # 0 is before her, turning toward her left
    ring = lambda zz: (0.168 * math.sin(a_) * (1.0 + 0.06 * (0.8 - zz)), -0.112 * math.cos(a_) * (1.0 + 0.06 * (0.8 - zz)), zz)
    SKIRT_AT.append([ring(zz) for zz in SKIRT_Z])
    for k in range(SKIRT_BONES):
        JOINTS.append((f"skirt_{c}_{k}", "pelvis" if k == 0 else f"skirt_{c}_{k - 1}", ring(SKIRT_Z[k]), ring(SKIRT_Z[k + 1])))
NAMES = [j[0] for j in JOINTS]
BONE = {n: i for i, n in enumerate(NAMES)}

# Her body again as an object of its own, standing at the origin of the scene in her own space.
# (Welded, as the game has it: the copies a vertex has along the seams of her picture are one point here.)
_m = to_local @ body.matrix_world
me = bpy.data.meshes.new("live_body")
me.from_pydata([tuple(_m @ v.co) for v in body.data.vertices], [], [tuple(p.vertices) for p in body.data.polygons])
me.update()
live = bpy.data.objects.new("live_body", me)
scene.collection.objects.link(live)
arm_data = bpy.data.armatures.new("live_rig")
rig = bpy.data.objects.new("live_rig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, parent, head, tail in JOINTS:
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail = head, tail
    if parent:
        eb.parent = arm_data.edit_bones[parent]
    # (the heat that weights her body is not to find the gown's bones)
    eb.use_deform = not name.startswith("skirt_")
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="DESELECT")
live.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
heat_ok = True
try:
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
except Exception as e:
    print("bone heat failed:", e)
    heat_ok = False
nb = len(NAMES)
W_src = np.zeros((len(live.data.vertices), nb), dtype=np.float64)
for v in live.data.vertices:
    for g in v.groups:
        n = live.vertex_groups[g.group].name
        if n in BONE:
            W_src[v.index, BONE[n]] = g.weight
W = W_src[b_src]
unweighted = int((W.sum(axis=1) < 1e-4).sum())
print("her: bone heat", "ok" if heat_ok else "FAILED", "; vertices it left without a bone:", unweighted)

smooth = lambda x, a, b: np.clip((x - a) / (b - a), 0.0, 1.0) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0.0, 1.0))
x, y, z = b_co[:, 0], b_co[:, 1], b_co[:, 2]
left = smooth(x, -0.085, 0.085)


def rule(mask, weights):
    """Sets the weights of the masked vertices outright: {bone: array or number}."""
    W[mask] = 0.0
    for n, w in weights.items():
        W[mask, BONE[n]] = (w[mask] if isinstance(w, np.ndarray) else w)


# Her hair follows her head; what of it lies on her chest and back follows her chest a little too.
hair_m = b_kind == KIND_HAIR
up = smooth(z, 1.05, 1.3)
rule(hair_m, {"head": 0.35 + 0.65 * up, "spine_03": 0.65 * (1 - up)})
# The gown below her hips hangs between her legs: it goes some of the way with each, and stays with her hips.
skirt = (b_kind == KIND_CLOTH) & (z < 0.86)
hip = smooth(z, 0.66, 0.86)  # with the pelvis at the top
# Round her: between the two chains a point lies between. Down her: the bone at its height, eased over a hand's
# width at each joint.
turn_ = (np.arctan2(x, -y) / (2 * math.pi) * SKIRT_CHAINS) % SKIRT_CHAINS
c0 = np.floor(turn_).astype(int) % SKIRT_CHAINS
c1 = (c0 + 1) % SKIRT_CHAINS
tc = turn_ - np.floor(turn_)
seg = [1 - smooth(-z, -0.60, -0.52), None, smooth(-z, -0.37, -0.29)]
seg[1] = 1 - seg[0] - seg[2]
skirt_w = {"pelvis": hip}
for c in range(SKIRT_CHAINS):
    for k in range(SKIRT_BONES):
        skirt_w[f"skirt_{c}_{k}"] = (1 - hip) * seg[k] * ((c0 == c) * (1 - tc) + (c1 == c) * tc)
W_heat = W.copy()
rule(skirt, skirt_w)
# Her legs are inside her gown and are not her gown (they were told apart by colour alone, and by colour they
# are cloth): whatever lies within a hand's width of a leg's own line, under her hips, is her leg, and goes with
# its bones.
leg_m = np.zeros(len(b_co), dtype=bool)
for k_ in (1.0, -1.0):
    leg_m |= (z > 0.1) & (z < 0.8) & (np.hypot(x - 0.065 * k_, y - 0.005) < 0.056)
W[leg_m] = W_heat[leg_m]
for i_ in np.where(leg_m)[0]:
    # (a leg's point is moved by its own leg's bones only)
    side_ = "l" if x[i_] > 0 else "r"
    keep_ = np.zeros(nb)
    for n_ in (f"thigh_{side_}", f"calf_{side_}", f"foot_{side_}", "pelvis"):
        keep_[BONE[n_]] = W[i_, BONE[n_]]
    if keep_.sum() < 1e-3:
        keep_[BONE[f"thigh_{side_}" if z[i_] > 0.43 else f"calf_{side_}"]] = 1.0
    W[i_] = keep_ / keep_.sum()
b_kind = np.where(leg_m, KIND_SKIN, b_kind)
skirt = skirt & ~leg_m
print("her: points of her legs under the gown:", int(leg_m.sum()), "; of the gown below her waist:", int(skirt.sum()))
# Her feet and ankles.
feet = (b_kind == KIND_SKIN) & (z < 0.2)
toe = smooth(-y, 0.07, 0.11)
shin = smooth(z, 0.05, 0.1)
side_l = (x > 0).astype(np.float64)
rule(
    feet,
    {
        "calf_l": side_l * shin,
        "foot_l": side_l * (1 - shin) * (1 - toe),
        "ball_l": side_l * (1 - shin) * toe,
        "calf_r": (1 - side_l) * shin,
        "foot_r": (1 - side_l) * (1 - shin) * (1 - toe),
        "ball_r": (1 - side_l) * (1 - shin) * toe,
    },
)
# Anything the heat left out: the nearest bone.
heads = np.array([j[2] for j in JOINTS])
tails = np.array([j[3] for j in JOINTS])
lost = W.sum(axis=1) < 1e-4
if lost.any():
    for i in np.where(lost)[0]:
        p = b_co[i]
        ab = tails - heads
        t = np.clip(((p - heads) * ab).sum(axis=1) / (ab * ab).sum(axis=1), 0, 1)
        d = np.linalg.norm(heads + ab * t[:, None] - p, axis=1)
        W[i, int(d.argmin())] = 1.0
# The upper body is smoothed a little along the mesh, so that no seam of the weighting shows as a crease.
neighbours = [[] for _ in range(len(b_co))]
by_src = {}
for i, s in enumerate(b_src):
    by_src.setdefault(int(s), []).append(i)
for e in body.data.edges:
    a, b_ = e.vertices
    for i in by_src.get(a, []):
        neighbours[i].extend(by_src.get(b_, []))
    for i in by_src.get(b_, []):
        neighbours[i].extend(by_src.get(a, []))
for _ in range(2):
    W2 = W.copy()
    for i, ns in enumerate(neighbours):
        if ns and not feet[i]:
            W2[i] = 0.5 * W[i] + 0.5 * W[ns].mean(axis=0)
    W = W2
# (Every copy of a vertex at a seam of her picture has the same weights, or the seam would open.)
for s, idx in by_src.items():
    if len(idx) > 1:
        W[idx] = W[idx].mean(axis=0)
W /= W.sum(axis=1, keepdims=True)

# Her hands: each rides its hand bone.
h_w = np.zeros((len(h_co), nb))
h_w[h_co[:, 0] > 0, BONE["hand_l"]] = 1.0
h_w[h_co[:, 0] <= 0, BONE["hand_r"]] = 1.0

# What of her legs is under her gown is not drawn (it is never to be seen, and where the gown swung clear of it
# it was: dark sticks). Her ankles and feet are.
_hidden = leg_m & (z > 0.2)
_keep = ~(_hidden[b_tri[:, 0]] | _hidden[b_tri[:, 1]] | _hidden[b_tri[:, 2]])
print("her: triangles of her legs under the gown, left out:", int((~_keep).sum()))
b_tri = b_tri[_keep]
co = np.concatenate([b_co, h_co])
no = np.concatenate([b_no, h_no])
uv = np.concatenate([b_uv, h_uv])
tri = np.concatenate([b_tri, h_tri + len(b_co)])
kind = np.concatenate([b_kind, np.full(len(h_co), KIND_HAND)])
weights = np.concatenate([W, h_w])


def top4(w):
    order = np.argsort(-w, axis=1)[:, :4]
    val = np.take_along_axis(w, order, axis=1)
    val /= val.sum(axis=1, keepdims=True)
    q = np.round(val * 255).astype(np.int64)
    q[:, 0] += 255 - q.sum(axis=1)
    return order.astype(np.uint8), q.astype(np.uint8)


joints4, weights4 = top4(weights)

# ------------------------------------------------------------------ her own shade on herself
tree = BVHTree.FromPolygons([Vector(c) for c in co], [tuple(int(i) for i in t) for t in tri])
ao = np.ones(len(co))
RAYS = 20
for i in range(len(co)):
    n = Vector(no[i])
    p = Vector(co[i]) + n * 0.004
    t1 = n.orthogonal().normalized()
    t2 = n.cross(t1)
    hit = 0.0
    for _ in range(RAYS):
        # (Rays as a matte surface would weigh them: more of them near the normal.)
        r1, r2 = rng.random(), rng.random()
        r = math.sqrt(r1)
        a = 2 * math.pi * r2
        d = t1 * (r * math.cos(a)) + t2 * (r * math.sin(a)) + n * math.sqrt(1 - r1)
        h = tree.ray_cast(p, d, 0.35)
        if h[0] is not None:
            hit += 1.0 - h[3] / 0.35
    ao[i] = 1.0 - hit / RAYS
for s, idx in by_src.items():
    if len(idx) > 1:
        ao[idx] = ao[idx].mean()
print("her: shade on herself from", round(float(ao.min()), 2), "to", round(float(ao.max()), 2), "mean", round(float(ao.mean()), 2))

# ------------------------------------------------------------------ the walk
bpy.context.view_layer.update()
rest_world = {b_.name: rig.matrix_world @ b_.matrix_local for b_ in arm_data.bones}
rest_rot = {n: m.to_quaternion() for n, m in rest_world.items()}
rest_pos = {n: m.translation.copy() for n, m in rest_world.items()}
my_facing = mocap.facing(rest_pos["thigh_l"], rest_pos["thigh_r"])
stand_height = rest_pos["pelvis"].z
TAKE = os.environ.get("PROOF_GHOST_WALK", "07_04")
walk = mocap.Take(scene, os.path.join(plib.SRC, "mocap", f"{TAKE}.bvh"), 2, int(os.environ.get("PROOF_GHOST_WALK_LAST", "440")))
loop_a, loop_b, miss = walk.cycle(lead=30, shortest=110)
z0 = mocap.yaw_between(walk.t_facing, my_facing)
fix = {}
for src, tgt in mocap.MAP.items():
    if src in mocap.AIM_SRC:
        d_t = (rest_pos[mocap.AIM_TGT[tgt]] - rest_pos[tgt]).normalized()
        d_s = z0 @ walk.t_dir[src]
        fix[tgt] = d_t.rotation_difference(d_s)
    else:
        fix[tgt] = Quaternion()
for s in "lr":
    fix["hand_" + s] = fix["lowerarm_" + s]
    fix["ball_" + s] = fix["foot_" + s]
per_unit = stand_height / walk.t_hips_z
travel = walk.hips[loop_b] - walk.hips[loop_a]
travel.z = 0.0
walk_dir = travel.normalized()
span = loop_b - loop_a
seconds = span / 120.0
stride = travel.length * per_unit
turn = mocap.yaw_between(z0 @ walk_dir, my_facing)
print("walk:", TAKE, "loop", loop_a, loop_b, "miss", round(miss, 3), "|", round(seconds, 2), "s a stride of", round(stride, 3), "m:", round(stride / seconds, 2), "m/s | her legs to his", round(per_unit, 3))

FPS = 30
N = max(8, round(seconds * FPS))
LEAD = 24
# How much of the captured man's swing she keeps: her arms hang, her head is bowed and stays so.
# (Her feet stay flatter than the captured man's: his toe points as his foot swings and his heel peels high as it
# leaves the floor, which on her bare feet under a gown read as a dancer's.)
# (Her steps are short ones: her gown is 90 cm round at the hem, and the captured man's stride puts his ankles
# 47 cm apart, which no cloth that narrow goes round without stretching. At a little over half his swing her
# ankles are 26 cm apart at their widest, and the gown can hang round both.)
KEEP = {"thigh": 0.55, "calf": 0.62, "foot": 0.45, "ball": 0.3, "upperarm": 0.45, "lowerarm": 0.35, "hand": 0.3, "clavicle": 0.3, "head": 0.35, "neck_01": 0.4, "spine_03": 0.7, "spine_02": 0.8}


def take_at(f):
    rot, hips, _ = walk.at(f)
    near_end = (f - (loop_b - LEAD)) / LEAD
    if near_end > 0:
        rot2, hips2, _ = walk.at(f - span)
        k = mocap.smooth(near_end, 0, 1)
        rot = {n: rot[n].slerp(rot2[n], k) for n in mocap.MAP}
        # (The hips a stride back are a stride behind: brought forward by it.)
        hips = hips.lerp(hips2 + travel, k)
    return rot, hips


bones = arm_data.bones
rest_local = {}
for n in NAMES:
    p = bones[n].parent
    rest_local[n] = (p.matrix_local.inverted() @ bones[n].matrix_local) if p else bones[n].matrix_local.copy()
walk_q = np.zeros((N, nb, 4), dtype=np.float32)
walk_q[:, :, 3] = 1.0
walk_p = np.zeros((N, 3), dtype=np.float32)
last_q = {n: Quaternion() for n in BODY_NAMES}
world_frames = []
for k in range(N):
    f = loop_a + span * k / N
    rot, hips = take_at(f)
    want = {}
    for src, tgt in mocap.MAP.items():
        delta = z0 @ (rot[src] @ walk.t_rot[src].inverted()) @ z0.inverted()
        q = turn @ delta @ fix[tgt] @ rest_rot[tgt]
        keep = next((v for key, v in KEEP.items() if tgt.startswith(key)), 1.0)
        if keep < 1.0:
            q = rest_rot[tgt].slerp(q, keep)
        want[tgt] = q
    # Where her hips are: the take's, less the walking itself (the page does the walking).
    rel = hips - walk.hips[loop_a] - travel * (k / N)
    flat = turn @ z0 @ Vector((rel.x, rel.y, 0.0))
    pelvis = Vector((flat.x * per_unit, flat.y * per_unit, hips.z * per_unit))
    done = {}
    mats = {}
    for n in BODY_NAMES:
        p = bones[n].parent
        if p is None:
            parent_rot, parent_m = Quaternion(), Matrix.Identity(4)
        else:
            parent_rot, parent_m = done[p.name], mats[p.name]
        q = (parent_rot @ rest_local[n].to_quaternion()).inverted() @ want[n]
        if q.dot(last_q[n]) < 0:
            q.negate()
        last_q[n] = q.copy()
        loc = Vector((0, 0, 0))
        if n == "pelvis":
            loc = (parent_m @ rest_local[n]).inverted() @ pelvis
            walk_p[k] = loc
        walk_q[k, BONE[n]] = (q.x, q.y, q.z, q.w)
        done[n] = want[n]
        mats[n] = parent_m @ rest_local[n] @ Matrix.Translation(loc) @ q.to_matrix().to_4x4()
    world_frames.append(mats)
# Her feet on the floor: frame by frame the lower ankle is as high as it is when she stands (as Jo's was put on
# the boards in the film), eased over three frames so that the change of foot is not a step.
ankle = lambda k, side: world_frames[k % N][f"foot_{side}"].translation
low = np.array([min(ankle(k, "l").z, ankle(k, "r").z) for k in range(N)])
pin = rest_pos["foot_l"].z - low
pin = (np.roll(pin, 1) + pin + np.roll(pin, -1)) / 3.0
walk_p[:, 1] += pin
print("walk: the lower ankle rode from", round(float(low.min()) * 100, 1), "to", round(float(low.max()) * 100, 1), "cm; put at", round(rest_pos["foot_l"].z * 100, 1))
# The pelvis is centred across the stride (the take's own drift to one side is not hers).
mean_p = walk_p.mean(axis=0)
walk_p[:, 0] -= mean_p[0]
walk_p[:, 2] -= mean_p[2]
print("walk: hips ride", round(float(mean_p[1]) * 100, 1), "cm from where she stands; bob", round(float(walk_p[:, 1].max() - walk_p[:, 1].min()) * 100, 1), "cm")

# How far she has gone by each frame of the stride: as far as the foot that is down has gone back under her.
# The page moves her by this (not by the clock), so the foot that is down stays where it was put.
# (Her forward is -y: a planted foot goes toward +y under her. The pelvis's own to and fro is in walk_p.)
fore = lambda k, side: ankle(k, side).y - (walk_p[k % N][2] * 0.0)
went = np.zeros(N + 1, dtype=np.float32)
down = "l" if ankle(0, "l").z <= ankle(0, "r").z else "r"
for k in range(N):
    other = "r" if down == "l" else "l"
    if ankle(k, other).z < ankle(k, down).z - 0.004:
        down = other
    went[k + 1] = went[k] + max(0.0, fore(k + 1, down) - fore(k, down))
stride_was = stride
stride = float(went[N])
# (and she takes them a little quicker than he took his long ones)
QUICKER = 1.3
speed = stride / seconds * QUICKER
uneven = float(np.abs(np.diff(went) * N / stride - 1.0).mean())
print("walk: a stride by her own feet is", round(stride, 3), "m (the take's, to her size, was", round(stride_was, 3), "):", round(speed, 2), "m/s; it is uneven by", round(uneven * 100), "% from frame to frame")
slide = []

# ------------------------------------------------------------------ her hair, as ribbons
curves = hair.data
pts = np.empty(len(curves.points) * 3, dtype=np.float32)
curves.attributes["position"].data.foreach_get("vector", pts)
pts = pts.reshape(-1, 3)
hm = to_local @ hair.matrix_world
pts = (np.array(hm.to_3x3()) @ pts.T).T + np.array(hm.translation)
first = [c.first_point_index for c in curves.curves]
count = [c.points_length for c in curves.curves]
b_tree = BVHTree.FromPolygons([Vector(c) for c in b_co], [tuple(int(i) for i in t) for t in b_tri])
cards = {"pos": [], "tan": [], "nor": [], "par": [], "joints": [], "weights": [], "idx": []}
n_cards = 0
n_loose = 0
for ci in range(len(first)):
    p = pts[first[ci] : first[ci] + count[ci]]
    if len(p) < 4:
        continue
    lift = np.mean([b_tree.find_nearest(Vector(q))[3] or 0.0 for q in p[:3]])
    loose = lift > 0.0075
    if rng.random() > (0.2 if loose else 0.021):
        continue
    step_ = 2 if len(p) > 12 else 1
    line = p[::step_]
    if len(line) < 3:
        continue
    strip = 3 if loose else rng.randrange(3)
    width = 0.0045 if loose else rng.uniform(0.012, 0.02)
    flip = rng.random() < 0.5
    base = len(cards["pos"])
    length = float(np.linalg.norm(np.diff(line, axis=0), axis=1).sum())
    run = 0.0
    for i, q in enumerate(line):
        a, b_ = line[max(0, i - 1)], line[min(len(line) - 1, i + 1)]
        t = (b_ - a) / max(1e-6, np.linalg.norm(b_ - a))
        if i:
            run += float(np.linalg.norm(q - line[i - 1]))
        near = b_tree.find_nearest(Vector(q))
        n = np.array(near[1]) if near[1] is not None else np.array((0.0, -1.0, 0.0))
        # (A strand that has left the hair behind it is lit as the air is: its normal leans out, off her.)
        out = q - np.array((0.0, 0.0, q[2]))
        out = out / max(1e-6, np.linalg.norm(out))
        k_free = min(1.0, (near[3] or 0.0) / 0.03)
        n = n * (1 - k_free) + out * k_free
        n = n / max(1e-6, np.linalg.norm(n))
        head_w = float(smooth(np.array([q[2]]), 1.05, 1.3)[0])
        w_head = 0.35 + 0.65 * head_w
        for side in (-1.0, 1.0):
            cards["pos"].append(q)
            cards["tan"].append(t)
            cards["nor"].append(n)
            # side, how far along (0 root, 1 tip), which strip of strands, half width (tapering), how freely it swings
            taper = 1.0 - 0.45 * (run / max(1e-6, length)) ** 2
            cards["par"].append((side if not flip else -side, run / max(1e-6, length), strip, width * 0.5 * taper, min(1.0, run / 0.55)))
            cards["joints"].append((BONE["head"], BONE["spine_03"], 0, 0))
            cards["weights"].append((round(w_head * 255), 255 - round(w_head * 255), 0, 0))
    for i in range(len(line) - 1):
        a = base + i * 2
        cards["idx"] += [a, a + 1, a + 2, a + 1, a + 3, a + 2]
    n_cards += 1
    n_loose += int(loose)
print("hair:", n_cards, "ribbons (", n_loose, "loose ),", len(cards["pos"]), "vertices,", len(cards["idx"]) // 3, "triangles, from", len(first), "strands")

# ------------------------------------------------------------------ the room, for her
ROOM = {"x0": 0.12, "x1": 4.88, "z0": 0.13, "z1": 4.47}  # the living room's floor, inside its walls (game x, z)
DOOR = MANIFEST["door"]
people = {o for o in scene.objects if o.get("person")} | {live, rig}


def box_of(o):
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]
    return Vector((min(p.x for p in c), min(p.y for p in c), min(p.z for p in c))), Vector((max(p.x for p in c), max(p.y for p in c), max(p.z for p in c)))


deps = bpy.context.evaluated_depsgraph_get()
room_objects = []
for o in scene.objects:
    if o.type != "MESH" or o in people or o.name == "haze" or o.hide_render:
        continue
    lo, hi = box_of(o)
    # (in or at the living room: Blender's y is the game's -z)
    if hi.x < -0.35 or lo.x > 5.7 or -lo.y < -0.4 or -hi.y > 4.8 or hi.z < -0.05 or lo.z > 2.7:
        continue
    room_objects.append(o)


def world_mesh(o, ratio=1.0):
    """An object's triangles in the world, as the game's axes have them (x, y up, z toward the camera)."""
    ev = o.evaluated_get(deps)
    m = bpy.data.meshes.new_from_object(ev)
    m.transform(o.matrix_world)
    if ratio < 1.0:
        tmp = bpy.data.objects.new("tmp_decimate", m)
        scene.collection.objects.link(tmp)
        mod = tmp.modifiers.new("d", "DECIMATE")
        mod.ratio = ratio
        d2 = bpy.context.evaluated_depsgraph_get()
        m2 = bpy.data.meshes.new_from_object(tmp.evaluated_get(d2))
        bpy.data.objects.remove(tmp, do_unlink=True)
        bpy.data.meshes.remove(m)
        m = m2
    m.calc_loop_triangles()
    v = np.array([(p.co.x, p.co.z, -p.co.y) for p in m.vertices], dtype=np.float64).reshape(-1, 3)
    t = np.array([tuple(lt.vertices) for lt in m.loop_triangles], dtype=np.int64).reshape(-1, 3)
    bpy.data.meshes.remove(m)
    return v, t


# Everything in the room, whole: for where she can walk.
all_v, all_t = [], []
n_v = 0
for o in room_objects:
    v, t = world_mesh(o)
    if len(t) == 0:
        continue
    all_v.append(v)
    all_t.append(t + n_v)
    n_v += len(v)
all_v = np.concatenate(all_v)
all_t = np.concatenate(all_t)
room_tree = BVHTree.FromPolygons([Vector(p) for p in all_v], [tuple(int(i) for i in t) for t in all_t])
print("room:", len(room_objects), "objects,", len(all_t), "triangles")

CELL = 0.05
RADIUS = 0.21  # half her width, and a little
gx0, gz0 = -0.1, -0.1
gw, gh = round((5.6 - gx0) / CELL), round((4.7 - gz0) / CELL)
blocked = np.ones((gh, gw), dtype=bool)
floor_y = np.zeros((gh, gw), dtype=np.float32)
for j in range(gh):
    for i in range(gw):
        cx, cz = gx0 + (i + 0.5) * CELL, gz0 + (j + 0.5) * CELL
        inside = ROOM["x0"] <= cx <= ROOM["x1"] and ROOM["z0"] <= cz <= ROOM["z1"]
        doorway = ROOM["x1"] < cx <= 5.32 and DOOR["az"] + 0.06 <= cz <= DOOR["bz"] - 0.06
        if not (inside or doorway):
            continue
        h = room_tree.ray_cast(Vector((cx, 1.72, cz)), Vector((0, -1, 0)), 3.0)
        if h[0] is None:
            continue
        top = h[0].y
        floor_y[j, i] = max(0.0, top)
        blocked[j, i] = top > 0.075
# The furniture grown by her own half-width: where her middle can be.
rr = math.ceil(RADIUS / CELL)
grown = blocked.copy()
ys, xs = np.where(blocked)
for dj in range(-rr, rr + 1):
    for di in range(-rr, rr + 1):
        if (dj * dj + di * di) * CELL * CELL > RADIUS * RADIUS:
            continue
        jj = np.clip(ys + dj, 0, gh - 1)
        ii = np.clip(xs + di, 0, gw - 1)
        grown[jj, ii] = True
print("room: she can stand on", int((~grown).sum()), "of", gw * gh, "cells (", round(float((~grown).sum()) * CELL * CELL, 1), "square metres )")

# What can stand between a light and her: the furniture, lightly. Not the room's own shell (nothing of it is
# between the lamp and anywhere she can be), not the lamp itself.
lamp = scene.objects["lamp"]
lamp_at = lamp.matrix_world.translation
occ_v, occ_t = [], []
n_v = 0
skipped = []
for o in room_objects:
    lo, hi = box_of(o)
    size = hi - lo
    centre = (lo + hi) / 2
    shell = (size.x > 4.0 and size.y > 3.5) or (max(size.x, size.y) > 4.0 and min(size.x, size.y) < 0.5) or lo.z > 2.2
    near_lamp = abs(centre.x - lamp_at.x) < 0.35 and abs(centre.y - lamp_at.y) < 0.35 and hi.z > 0.3
    if shell or near_lamp or not o.visible_shadow or (hi.z < 0.08):
        skipped.append(o.name)
        continue
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    v, t = world_mesh(o, 1.0 if tris < 220 else max(0.03, 220 / tris))
    if len(t) == 0:
        continue
    occ_v.append(v)
    occ_t.append(t + n_v)
    n_v += len(v)
occ_v = np.concatenate(occ_v)
occ_t = np.concatenate(occ_t)
# (One point for all the copies of it: a chair's panels do not share their corners in the game's meshes.)
o_lo, o_hi = occ_v.min(axis=0) - 1e-3, occ_v.max(axis=0) + 1e-3
occ_q = np.round((occ_v - o_lo) / (o_hi - o_lo) * 65535.0).astype(np.uint16)
occ_q, back = np.unique(occ_q, axis=0, return_inverse=True)
occ_t = back.reshape(-1)[occ_t]
occ_t = occ_t[(occ_t[:, 0] != occ_t[:, 1]) & (occ_t[:, 1] != occ_t[:, 2]) & (occ_t[:, 0] != occ_t[:, 2])]
# (and no point that no triangle uses)
used, back = np.unique(occ_t.reshape(-1), return_inverse=True)
occ_q = occ_q[used]
occ_t = back.reshape(-1, 3)
print("room: what can shade her:", len(occ_t), "triangles,", len(occ_q), "points; left out", len(skipped))

# ------------------------------------------------------------------ writing it down
cam = scene.camera
fwd_b = cam.matrix_world.to_3x3() @ Vector((0.0, 0.0, -1.0))
game = lambda v: [float(v[0]), float(v[2]), float(-v[1])]
tv = scene.objects["tv_light"]
jo_root = scene.objects["jo_root"]
G = MANIFEST["ghost"]
inv_bind = []
rest_t, rest_q = [], []
for n in NAMES:
    m = rest_world[n].inverted() @ C_INV  # from her own space (the page's axes) to the bone's
    # (The page's world matrices carry C in them: skin = world * inverse bind, and both ends are in her space.)
    inv_bind.append([m[r][c] for r in range(3) for c in range(4)])
    rl = rest_local[n]
    rest_t.append(list(rl.translation))
    q = rl.to_quaternion()
    rest_q.append((q.x, q.y, q.z, q.w))

lo3, hi3 = co.min(axis=0), co.max(axis=0)
quant = lambda a, lo, hi: np.round((a - lo) / (hi - lo) * 65535.0).astype(np.uint16)
m_co = np.array([model(c) for c in co])
c_pos = np.array([model(p) for p in cards["pos"]])
both = np.concatenate([m_co, c_pos])
m_lo, m_hi = both.min(axis=0) - 1e-4, both.max(axis=0) + 1e-4
put("pos", quant(m_co, m_lo, m_hi), 3)
put("nor", np.round(np.array([model(n) for n in no]) * 127).astype(np.int8), 3)
put("uv", np.round(np.stack([uv[:, 0], 1.0 - uv[:, 1]], axis=1) * 65535).astype(np.uint16), 2)
put("joints", joints4, 4)
put("weights", weights4, 4)
put("shade", np.stack([np.round(ao * 255), kind], axis=1).astype(np.uint8), 2)
put("index", tri.astype(np.uint16 if len(co) < 65536 else np.uint32).reshape(-1), 1)
put("rest_t", np.array(rest_t, dtype=np.float32), 3)
put("rest_q", np.array(rest_q, dtype=np.float32), 4)
put("inv_bind", np.array(inv_bind, dtype=np.float32), 12)
put("walk_q", walk_q, 4)
put("walk_p", walk_p, 3)
put("walk_went", went, 1)
# Which feet are down at each frame of the stride (within a centimetre of the lower ankle): the page plants them.
put("walk_down", np.array([[1 if ankle(k, s_).z - min(ankle(k, "l").z, ankle(k, "r").z) < 0.011 else 0 for s_ in "lr"] for k in range(N)], dtype=np.uint8), 2)
put("hair_pos", quant(c_pos, m_lo, m_hi), 3)
put("hair_tan", np.round(np.array([model(t) for t in cards["tan"]]) * 127).astype(np.int8), 3)
put("hair_nor", np.round(np.array([model(n) for n in cards["nor"]]) * 127).astype(np.int8), 3)
# (side, how far along, which strip, half width, how freely it swings: a byte each; the half width in units of 50 microns)
_par = np.array(cards["par"], dtype=np.float64)
put("hair_par", np.clip(np.round(np.stack([(_par[:, 0] + 1) * 127.5, _par[:, 1] * 255, _par[:, 2], _par[:, 3] / 0.00005, _par[:, 4] * 255], axis=1)), 0, 255).astype(np.uint8), 5)
put("hair_joints", np.array(cards["joints"], dtype=np.uint8), 4)
put("hair_weights", np.array(cards["weights"], dtype=np.uint8), 4)
put("hair_index", np.array(cards["idx"], dtype=np.uint16 if len(cards["pos"]) < 65536 else np.uint32), 1)
put("occ_pos", occ_q, 3)
put("occ_index", occ_t.astype(np.uint16 if len(occ_q) < 65536 else np.uint32).reshape(-1), 1)
put("nav", np.packbits(grown.reshape(-1)), 1)
put("nav_floor", np.clip(np.round(floor_y * 1000), 0, 255).astype(np.uint8).reshape(-1), 1)

meta = {
    "arrays": ARRAYS,
    "bones": NAMES,
    "parents": [BONE[j[1]] if j[1] else -1 for j in JOINTS],
    # the page's world for bone 0 starts from this (her own space, the page's axes, from the skeleton's)
    "toModel": [C[r][c] for r in range(4) for c in range(4)],
    "box": {"lo": [float(v) for v in m_lo], "hi": [float(v) for v in m_hi]},
    "height": HEIGHT,
    "kinds": {"skin": KIND_SKIN, "hair": KIND_HAIR, "cloth": KIND_CLOTH, "hand": KIND_HAND},
    "body": len(BODY_NAMES),
    "skirt": {"chains": SKIRT_CHAINS, "bones": SKIRT_BONES, "first": BONE["skirt_0_0"], "joints": [[model(p_) for p_ in chain] for chain in SKIRT_AT]},
    "walk": {"frames": int(N), "fps": FPS, "seconds": seconds, "stride": stride, "speed": speed, "take": TAKE, "uneven": uneven},
    "occluders": {"lo": [float(v) for v in o_lo], "hi": [float(v) for v in o_hi], "triangles": int(len(occ_t))},
    "nav": {"x0": gx0, "z0": gz0, "cell": CELL, "w": int(gw), "h": int(gh), "radius": RADIUS, "room": ROOM},
    "camera": {
        "x0": plib.X0,
        "frameW": plib.FRAME_W,
        "vTop": plib.V_TOP,
        "frameH": plib.FRAME_H,
        "pitch": plib.PITCH,
        # how far along the view the camera itself is (a point's depth, as the depth pass has it, is its own
        # distance along the view less this)
        "along": float(cam.matrix_world.translation.dot(fwd_b)),
        "forward": game(fwd_b),
    },
    "lamp": {"at": game(lamp_at), "radius": float(lamp.data.shadow_soft_size), "colour": list(lamp.data.color), "watts": float(lamp.data.energy), "shade": {"lo": game(box_of(scene.objects["lamp-shade"])[0]), "hi": game(box_of(scene.objects["lamp-shade"])[1])}},
    "tv": {"at": game(tv.matrix_world.translation), "w": float(tv.data.size), "h": float(tv.data.size_y), "normal": game(tv.matrix_world.to_3x3() @ Vector((0, 0, -1)))},
    "jo": {"at": game(jo_root.matrix_world.translation), "couch": MANIFEST["couch"]},
    "start": {"x": G["x"], "z": G["z"], "yaw": None},
    "door": DOOR,
}
# Which way she faced in the film, as the page's yaw (about y, from +z toward +x).
f_world = root.matrix_world.to_3x3() @ Vector((0.0, -1.0, 0.0))
meta["start"]["yaw"] = math.atan2(f_world.x, -f_world.y)
with open(os.path.join(OUT, "live.json"), "w") as fh:
    json.dump(meta, fh, indent=1)
with open(os.path.join(OUT, "live.bin"), "wb") as fh:
    fh.write(BLOB)
print("wrote live.json and live.bin:", round(len(BLOB) / 1024), "KB")

# ------------------------------------------------------------------ a look at the walk
if LOOK:
    for o in scene.objects:
        if o not in (live, rig):
            o.hide_render = True
    live.hide_render = False
    # (The check is of the weights that are written down, not of the bone heat's own.)
    for g in list(live.vertex_groups):
        live.vertex_groups.remove(g)
    groups = [live.vertex_groups.new(name=n) for n in NAMES]
    for sv, idx in by_src.items():
        for bi in np.nonzero(W[idx[0]] > 0.003)[0]:
            groups[int(bi)].add([int(sv)], float(W[idx[0], bi]), "REPLACE")
    for n in NAMES:
        rig.pose.bones[n].rotation_mode = "QUATERNION"
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "SINGLE"
    scene.render.film_transparent = False
    scene.render.use_compositing = False
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 360, 640, 100
    cd = bpy.data.cameras.new("look")
    cd.type = "ORTHO"
    cd.ortho_scale = 1.9
    co_ = bpy.data.objects.new("look", cd)
    scene.collection.objects.link(co_)
    scene.camera = co_
    shots = []
    for view, loc, rot in (("side", (-6, 0, 0.8), (math.pi / 2, 0, -math.pi / 2)), ("front", (0, -6, 0.8), (math.pi / 2, 0, 0)), ("threeq", (-4.2, -4.2, 0.8), (math.pi / 2, 0, -math.pi / 4))):
        co_.location, co_.rotation_euler = loc, rot
        for k in range(0, N, max(1, N // 6))[:6]:
            for n in BODY_NAMES:
                q = walk_q[k, BONE[n]]
                rig.pose.bones[n].rotation_quaternion = Quaternion((q[3], q[0], q[1], q[2]))
            rig.pose.bones["pelvis"].location = Vector([float(v) for v in walk_p[k]]) + Vector((0, float(mean_p[1]) * 0 , 0))
            bpy.context.view_layer.update()
            path = os.path.join(OUT, f"look_{view}_{k:03d}.png")
            scene.render.filepath = path
            bpy.ops.render.render(write_still=True)
            shots.append(path)
    print("LOOK", " ".join(shots))
