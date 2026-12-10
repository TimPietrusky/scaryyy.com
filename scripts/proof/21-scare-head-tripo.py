"""head_tripo: a 3D scan of her face made into the head the page draws under her hair.

    blender -b -P scripts/proof/21-scare-head-tripo.py -- <take> [triangles]

Reads assets-src/proof/scare3d/tripo/<take>/pbr_model.glb (scripts/proof/21-scare-head-scan.mjs), the points marked
on its front view (marks.json beside it: the irises, the lids, the inner lip line, in the pixels of
look/colour_front.png, which 21-scare-head-look.py draws) and look/views.json (what a pixel of that view is in the
scan's own units). Leaves in assets-src/proof/scare3d/pack/<take>/ what scripts/proof/21-scare-head-tripo.mjs packs:
head.json, head.<array>.bin, head.png (docs/proof/scare3d/FORMAT.md, version 2).

What it does, in order:
  1. stands the scan up (Z up, face toward -Y), sizes it (crown to open chin 0.215 m) and puts its origin where the
     contract wants it (eyes at +0.010 up, the tip of the nose at +0.102 forward);
  2. cuts it off under the neck, opens the eyes (the scan's eyes are painted on a lid of skin), thins it to the
     triangle count, with more left round the eyes, the mouth and the teeth than on the scalp;
  3. finds the inside of the mouth (everything behind the inner lip line), lays the skin of the face out flat as one
     piece (one seam, up the back of the neck), the inside of the mouth beside it, and bakes the scan's colour
     into that one picture; where hair grows the scalp is painted near black;
  4. makes the neck a stub down to -0.21, deepens the mouth to a throat, sets two eyeballs in the sockets, pushes
     what is under her hair inside her hair's shell;
  5. names the parts (skin, inner mouth, upper and lower teeth, tongue, eyeballs), weights the jaw, finds the hinge
     and the angle that shuts the mouth.

Blender's axes while it works: X her left (the viewer's right), Y back (the face looks down -Y), Z up, metres.
The contract's are x = X, y = Z, z = -Y.
"""
import json
import math
import os
import sys
from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1 :]
take = argv[0]
TRIS = int(argv[1]) if len(argv) > 1 else 16500
ROOT = os.getcwd()
SRC = f"{ROOT}/assets-src/proof/scare3d/tripo/{take}"
BUST = os.environ.get("BUST") == "1"  # the version 3 bust (head_tripo_bust): neck, collarbones, the gown's neckline
OUT = f"{ROOT}/assets-src/proof/scare3d/pack/{take}" + ("_bust" if BUST else "")
os.makedirs(OUT, exist_ok=True)
marks = json.load(open(f"{SRC}/marks.json"))
views = json.load(open(f"{SRC}/look/views.json"))
SIZE = 2048  # the picture
HEAD_TALL = 0.215  # crown to the chin as it is in the scream
EYE_UP = 0.010  # the eyes above the origin
NOSE_FRONT = 0.102  # the tip of the nose in front of it
NECK_CUT = -0.212  # the scan is kept down to here: her neck, the pit of it, the collarbones, the top of the gown's neckline
SIDE_CUT = 0.105  # and no wider than this (inside her hair's shell; beyond it are shoulders, which she has her own)
BACK_CUT = 0.100
LOW_BACK = (-0.125, 0.040)  # below this height (Z), nothing further back than this (Y)
LOW_SIDE = (-0.120, 0.095)  # below this height (Z), nothing wider than this (|X|)
SHELL = os.environ.get("SHELL_OBJ", "assets-src/proof/scare3d/her_top.obj")  # her hair, from 21-scare-head-shell.mjs
FIT_AT = (0.0, 1.43, 0.005)
if BUST:
    # down to where the scan ends (about -0.23), out to inside her shoulder joints (+-0.14); the shoulders' tops kept
    NECK_CUT, SIDE_CUT, LOW_SIDE = -0.222, 0.145, (-1.0, 1.0)  # (the scan is closed by a flat cap at -0.23: cut above it)
GOWN_OUT = 0.007  # in the fading band, the surface lies this far outside her own gown
EYE_R = 0.0130
THROAT = 0.050  # how far behind the lips the mouth ends
HAIR = (0.016, 0.015, 0.017)  # the scalp where hair grows: dark wet hair, linear


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def inside(poly, pts):
    """Which of pts (n,2) are inside the polygon (k,2)."""
    x, y = pts[:, 0], pts[:, 1]
    res = np.zeros(len(pts), bool)
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi, xj, yj = poly[i][0], poly[i][1], poly[j][0], poly[j][1]
        hit = ((yi > y) != (yj > y)) & (x < (xj - xi) * (y - yi) / (yj - yi + 1e-30) + xi)
        res ^= hit
        j = i
    return res


def arrays(me):
    me.calc_loop_triangles()
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    tri = np.empty(len(me.loop_triangles) * 3, np.int64)
    me.loop_triangles.foreach_get("vertices", tri)
    return co.reshape(-1, 3), tri.reshape(-1, 3)


def tree(co, tri):
    return BVHTree.FromPolygons([tuple(p) for p in co.tolist()], [tuple(t) for t in tri.tolist()])


def edges_of(tri):
    e = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    e.sort(axis=1)
    return np.unique(e, axis=0)


def harmonic(n, edges, fixed, value, rounds=12000):
    """The smoothest weights on a mesh that are `value` at the `fixed` points."""
    w = np.full(n, 0.5)
    w[fixed] = value
    free = np.ones(n, bool)
    free[fixed] = False
    deg = np.maximum(np.bincount(edges.ravel(), minlength=n), 1).astype(float)
    a, b = edges[:, 0], edges[:, 1]
    for _ in range(rounds):
        s = np.bincount(a, weights=w[b], minlength=n) + np.bincount(b, weights=w[a], minlength=n)
        w[free] = (s / deg)[free]
    return w


def choose(me, faces):
    """Leaves the mesh (in object mode) with exactly these triangles chosen, their edges and points with them."""
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    faces = np.asarray(faces, bool)
    pv_ = np.empty(len(me.polygons) * 3, np.int64)
    me.polygons.foreach_get("vertices", pv_)
    vs = np.zeros(len(me.vertices), bool)
    vs[pv_.reshape(-1, 3)[faces].ravel()] = True
    ev = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get("vertices", ev)
    # an edge is chosen if a chosen triangle has it
    t = pv_.reshape(-1, 3)[faces]
    te = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    te.sort(axis=1)
    have = set(map(tuple, te.tolist()))
    ev = np.sort(ev.reshape(-1, 2), axis=1)
    es = np.fromiter((tuple(e) in have for e in ev.tolist()), bool, len(ev))
    me.polygons.foreach_set("select", faces.tolist())
    me.vertices.foreach_set("select", vs.tolist())
    me.edges.foreach_set("select", es.tolist())
    me.update()


def only(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


# ------------------------------------------------------------------ 1. the scan, stood up and sized
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=f"{SRC}/pbr_model.glb")
meshes = [o for o in scene.objects if o.type == "MESH"]
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
if len(meshes) > 1:
    bpy.ops.object.join()
src = bpy.context.view_layer.objects.active
for o in [o for o in scene.objects if o != src]:
    bpy.data.objects.remove(o)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
src.rotation_mode = "XYZ"
src.rotation_euler = (0, 0, math.radians(marks.get("turn", 0)))
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
src.name = "scan"
base = None
for m in src.data.materials:
    b = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m and m.node_tree else None
    if b and b.inputs["Base Color"].is_linked:
        base = b.inputs["Base Color"].links[0].from_node.image
print("scan: colour picture", base.name, base.size[:])

co, tri = arrays(src.data)
bvh = tree(co, tri)
mid, span, vsize = views["mid"], views["span"], marks["size"]
px = lambda p: np.array([mid[0] + (p[0] / vsize - 0.5) * span, mid[2] - (p[1] / vsize - 0.5) * span])  # X, Z of the scan
front_hit = lambda t, xz, y0=-50.0: t.ray_cast(Vector((xz[0], y0, xz[1])), Vector((0, 1, 0)))

cL, cR = front_hit(bvh, px(marks["irisL"]))[0], front_hit(bvh, px(marks["irisR"]))[0]
x0 = (cL.x + cR.x) / 2
crown = co[:, 2].max()
# (the chin: the lowest thing under the face that is no further back than a thumb's width behind the eyes; the neck
# and the chest are further back than that)
ipd = abs(cL.x - cR.x)
facefront = (np.abs(co[:, 0] - x0) < 0.4 * ipd) & (co[:, 1] < min(cL.y, cR.y) + 0.43 * ipd) & (co[:, 2] < min(cL.z, cR.z))
chin_z = co[facefront, 2].min()
scale = HEAD_TALL / (crown - chin_z)
nose_y = co[(np.abs(co[:, 0] - x0) < 0.1) & (co[:, 2] < cL.z) & (co[:, 2] > chin_z)][:, 1].min()
yaw = math.atan2(cL.y - cR.y, cL.x - cR.x)
roll = math.atan2(cL.z - cR.z, cL.x - cR.x)
origin = np.array([x0, nose_y + NOSE_FRONT / scale, (cL.z + cR.z) / 2 - EYE_UP / scale])
print(f"scan: one unit is {scale:.4f} m; between the eyes {abs(cL.x - cR.x) * scale * 1000:.1f} mm; turned {math.degrees(yaw):.2f} deg, tilted {math.degrees(roll):.2f} deg (left as they are)")


def to_head(p):
    return (np.asarray(p, float) - origin) * scale


front = lambda p: (px(p) - origin[[0, 2]]) * scale  # a pixel of the front view, as X and Z of the head
src.data.transform(__import__("mathutils").Matrix.Translation(Vector(-origin)))
src.data.transform(__import__("mathutils").Matrix.Scale(scale, 4))
src.data.update()
co, tri = arrays(src.data)
bvh = tree(co, tri)
lo, hi = co.min(0), co.max(0)
print("head: box", lo.round(3), hi.round(3))

chin_scan = co[int(np.argmin(np.where((np.abs(co[:, 0]) < 0.02) & (co[:, 1] < -0.045), co[:, 2], 9)))]
# the marks, in the head
iris = {k: np.array(front_hit(bvh, front(marks["iris" + k]), -1.0)[0]) for k in "LR"}
lids = {k: np.array([front(p) for p in marks["lids" + k]]) for k in "LR"}
lips2 = np.array([front(p) for p in marks["lips"]])
lipc = lips2.mean(0)
lips3 = []
for p in lips2:
    q = p + (p - lipc) / np.linalg.norm(p - lipc) * 0.0015  # just outside the line: on the lip, not in the mouth
    lips3.append(np.array(front_hit(bvh, q, -1.0)[0]))
lips3 = np.array(lips3)
u, s_, vt = np.linalg.svd(lips3 - lips3.mean(0))
lipn = vt[2] * (-1 if vt[2][1] > 0 else 1)  # out of the mouth (toward -Y)
lipo = lips3.mean(0)
print("eyes at", iris["L"].round(4), iris["R"].round(4), "| lips: middle", lipo.round(4), "facing", lipn.round(3), "off their plane by up to", np.abs((lips3 - lipo) @ lipn).max().round(4))


def hair_mask(p):
    """How much hair grows at a point of the head (0 skin, 1 scalp). Blender's axes."""
    x, y, z = p[:, 0], -p[:, 1], p[:, 2]  # y: forward
    line = np.interp(y, [-0.2, -0.050, -0.030, 0.02, 0.04, 0.066, 0.2], [-0.07, -0.07, 0.040, 0.040, 0.048, 0.070, 0.070])
    line = line + 0.0025 * np.sin(x * 190) * np.sin(y * 140 + 1.0)
    return smooth(line - 0.004, line + 0.005, z)


# the scan's own colour, with the scalp painted: what the bake reads
hm = hair_mask(co)
attr = src.data.color_attributes.new("hair", "FLOAT_COLOR", "POINT")
attr.data.foreach_set("color", np.repeat(hm[:, None], 4, 1).ravel())
mat = bpy.data.materials.new("scan-colour")
mat.use_nodes = True
nt = mat.node_tree
nt.nodes.clear()
n_out = nt.nodes.new("ShaderNodeOutputMaterial")
n_em = nt.nodes.new("ShaderNodeEmission")
n_tex = nt.nodes.new("ShaderNodeTexImage")
n_tex.image = base
n_at = nt.nodes.new("ShaderNodeAttribute")
n_at.attribute_name = "hair"
n_mix = nt.nodes.new("ShaderNodeMix")
n_mix.data_type = "RGBA"
n_mix.inputs["B"].default_value = (*HAIR, 1)
nt.links.new(n_at.outputs["Fac"], n_mix.inputs["Factor"])
nt.links.new(n_tex.outputs["Color"], n_mix.inputs["A"])
nt.links.new(n_mix.outputs["Result"], n_em.inputs["Color"])
nt.links.new(n_em.outputs["Emission"], n_out.inputs["Surface"])
src.data.materials.clear()
src.data.materials.append(mat)

# ------------------------------------------------------------------ 2. cut, open the eyes, thin
only(src)
bpy.ops.object.duplicate()
low = bpy.context.view_layer.objects.active
low.name = "head"
low.data.color_attributes.remove(low.data.color_attributes["hair"])
bm = bmesh.new()
bm.from_mesh(low.data)
n_before = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)  # (the file has every point again on each seam of its picture)
print("head: welded", n_before - len(bm.verts), "points of", n_before)
for co_, no_ in (((0, 0, NECK_CUT), (0, 0, 1)), ((SIDE_CUT, 0, 0), (-1, 0, 0)), ((-SIDE_CUT, 0, 0), (1, 0, 0)), ((0, BACK_CUT, 0), (0, -1, 0))):
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co_, plane_no=no_, clear_inner=True)
# and under the nape, the back goes: there it would stand out behind her gown's back (her hair covers the nape itself)
fc = np.array([f.calc_center_median()[:] for f in bm.faces])
bmesh.ops.delete(bm, geom=[f for f, c in zip(bm.faces[:], fc) if (c[2] < LOW_BACK[0] and c[1] > LOW_BACK[1]) or (c[2] < LOW_SIDE[0] and abs(c[0]) > LOW_SIDE[1])], context="FACES")
# (and the shoulders' tops narrower: from the side they stood between her hair and her gown)
# the eyes: the skin between the lids goes (a painted lid; the eyeballs come later)
eye_c = {}
for k in "LR":
    c = iris[k]
    fc = np.array([f.calc_center_median()[:] for f in bm.faces])
    sel = inside(lids[k], fc[:, [0, 2]]) & (fc[:, 1] > c[1] - 0.004) & (fc[:, 1] < c[1] + 0.012)
    bmesh.ops.delete(bm, geom=[f for f, s in zip(bm.faces[:], sel) if s], context="FACES")
    eye_c[k] = c + np.array([0, EYE_R - 0.0008, 0])  # the ball's middle: its front just behind where the scan's eye was
    print(f"eye {k}: took out {int(sel.sum())} triangles between the lids")
# what is not joined to the head goes (crumbs under the cut, anything loose)
bm.verts.ensure_lookup_table()
seen = set()
best = []
for v in bm.verts:
    if v.index in seen:
        continue
    part, todo = [], [v]
    seen.add(v.index)
    while todo:
        a = todo.pop()
        part.append(a)
        for e in a.link_edges:
            b = e.other_vert(a)
            if b.index not in seen:
                seen.add(b.index)
                todo.append(b)
    if len(part) > len(best):
        best = part
keep = {v.index for v in best}
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context="VERTS")
bmesh.ops.triangulate(bm, faces=bm.faces[:])
bm.to_mesh(low.data)
bm.free()
co, tri = arrays(low.data)
print("head: cut and opened:", len(tri), "triangles, lowest", co[:, 2].min().round(4))

# Thinned, place by place: the eyes, the lips and the inside of the mouth keep most, the rest of the face less, and
# what her hair covers (scalp, the back, the neck) least. (Blender's weighted thinning is all or nothing, so each
# place is thinned by itself, in edit mode, where only what is chosen is touched.)
def detail_of(c):
    d_eye = np.minimum(np.linalg.norm(c - iris["L"], axis=1), np.linalg.norm(c - iris["R"], axis=1))
    d_lip = np.linalg.norm(c - lipo, axis=1)
    mouth_in = ((c - lipo) @ lipn < 0.001) & (d_lip < 0.06) & inside(lipc + (lips2 - lipc) * 1.3, c[:, [0, 2]])
    a_ = (d_eye < 0.024) | (d_lip < 0.036) | mouth_in
    b_ = ~a_ & (hair_mask(c) < 0.5) & (((c[:, 1] < -0.012) & (c[:, 2] > -0.125)) | ((c[:, 1] < 0.02) & (c[:, 2] <= -0.125)) | ((np.abs(c[:, 0]) > 0.06) & (c[:, 2] > -0.06) & (c[:, 1] < 0.045)))
    # (the face; under it the front of the neck, the collarbones and the neckline; and the ears)
    return np.where(a_, 2, np.where(b_, 1, 0))


SHARE = [float(v) for v in os.environ.get("SHARE", "0.15,0.43,0.42").split(",")]  # hidden, face, eyes and mouth
target = TRIS - 2 * 324
only(low)
for tier in (0, 1, 2):
    co, tri = arrays(low.data)
    t_of = detail_of(co)
    chosen = (t_of[tri] == tier).all(1) if tier != 0 else (t_of[tri] == 0).any(1)
    # (a triangle between two places goes with the coarser one)
    if tier == 1:
        chosen = (t_of[tri] >= 1).all(1) & (t_of[tri] == 1).any(1)
    choose(low.data, chosen)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.decimate(ratio=min(1.0, target * SHARE[tier] / max(int(chosen.sum()), 1)))
    bpy.ops.object.mode_set(mode="OBJECT")
    co2, tri2 = arrays(low.data)
    t2 = detail_of(co2)
    print(f"thinned place {tier}: {int(chosen.sum())} triangles -> {len(tri2) - (len(tri) - int(chosen.sum()))}; in all {len(tri2)}")
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.quads_convert_to_tris()
bpy.ops.object.mode_set(mode="OBJECT")
low.name = "head"
only(low)
co, tri = arrays(low.data)
nV, nT = len(co), len(tri)
cen = co[tri].mean(1)
lbvh = tree(co, tri)

# ------------------------------------------------------------------ 3. the inside of the mouth; the picture
# The mouth: from a triangle deep in it, outward over every triangle that is behind the lips, until the lips.
seed = front_hit(lbvh, lipc, -1.0)[2]
assert seed is not None, "nothing behind the middle of the lips"
edge_faces = {}
for f, t in enumerate(tri.tolist()):
    for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
        edge_faces.setdefault((min(a, b), max(a, b)), []).append(f)
nb = [[] for _ in range(nT)]
for fs in edge_faces.values():
    if len(fs) == 2:
        nb[fs[0]].append(fs[1])
        nb[fs[1]].append(fs[0])
d_plane = (cen - lipo) @ lipn
in_line = inside(lips2, cen[:, [0, 2]])
# A triangle may be mouth if it is seen through the lip line from the front, or is not seen from the front at all
# (it is behind a lip or a cheek). The skin round the mouth is all seen from the front: that ring is what stops it.
fnl = np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]])
fnl /= np.maximum(np.linalg.norm(fnl, axis=1), 1e-12)[:, None]
near_m = np.linalg.norm(cen - lipo, axis=1) < 0.085
seen = np.zeros(nT, bool)
for f in np.nonzero(near_m & (fnl[:, 1] < -0.05))[0]:
    h = front_hit(lbvh, cen[f][[0, 2]], -1.0)
    seen[f] = h[0] is not None and abs(h[0].y - cen[f, 1]) < 0.0015
may = near_m & (in_line | ~seen)
pocket = np.zeros(nT, bool)
todo = deque([seed])
pocket[seed] = True
while todo:
    f = todo.popleft()
    for g in nb[f]:
        if may[g] and not pocket[g]:
            pocket[g] = True
            todo.append(g)
print("mouth:", int(pocket.sum()), "triangles inside the lips; deepest", (-d_plane[pocket]).max().round(4), "m behind them")

hm_v = hair_mask(co)
scalp = (hm_v[tri] > 0.985).all(1) & ~pocket
face = ~scalp & ~pocket
# The pieces of the picture. Laid out as one piece, the skin gives the neck's rim most of the picture and the face a
# stamp (a head is too round to flatten in one). So: 0 the front of the face, from hairline to under the chin and
# to a thumb's width before the ears (a shallow mask: it flattens with little stretch, and it has no seam on it);
# 4 and 5 her right and left sides (ear, jaw, neck); 1 the scalp; 2 and 3 the upper and lower halves of the mouth.
dv = cen - np.array([0.0, 0.005, -0.015])
alpha = np.degrees(np.arccos(-dv[:, 1] / np.linalg.norm(dv, axis=1)))  # how far round from straight ahead
MASK = float(os.environ.get("MASK", 72))
under = (cen[:, 2] < chin_scan[2] + 0.012) & (cen[:, 1] < 0.012)  # 6: the front of the neck and what is under it
group = np.where(pocket, np.where(cen[:, 2] > lipo[2], 2, 3), np.where(scalp, 1, np.where(alpha < MASK, 0, np.where(under, 6, np.where(cen[:, 0] < 0, 4, 5)))))
# (a crumb of one piece inside another goes to the piece round it)
for _ in range(3):
    lab = -np.ones(nT, int)
    n_lab = 0
    sizes = []
    for f0_ in range(nT):
        if lab[f0_] >= 0:
            continue
        q_ = [f0_]
        lab[f0_] = n_lab
        k_ = 0
        while k_ < len(q_):
            for g_ in nb[q_[k_]]:
                if lab[g_] < 0 and group[g_] == group[f0_]:
                    lab[g_] = n_lab
                    q_.append(g_)
            k_ += 1
        sizes.append(q_)
        n_lab += 1
    big = {int(g_): max((len(q_) for q_ in sizes if group[q_[0]] == g_), default=0) for g_ in np.unique(group)}
    moved = 0
    for q_ in sizes:
        g_ = int(group[q_[0]])
        if len(q_) < 0.2 * big[g_] and g_ not in (2, 3):
            around = [int(group[h_]) for f_ in q_ for h_ in nb[f_] if group[h_] != g_ and group[h_] not in (2, 3)]
            if around:
                group[q_] = np.bincount(around).argmax()
                moved += len(q_)
    if not moved:
        break
print("pieces:", {n_: int((group == v_).sum()) for n_, v_ in (("face", 0), ("scalp", 1), ("mouth above", 2), ("mouth below", 3), ("her right side", 4), ("her left side", 5), ("neck and chest", 6))})

me = low.data
bm = bmesh.new()
bm.from_mesh(me)
bm.faces.ensure_lookup_table()
bm.edges.ensure_lookup_table()
# (the triangles of `tri` are the mesh's faces, in order: it was triangulated when it was thinned)
assert len(bm.faces) == nT and all(len(f.verts) == 3 for f in bm.faces)
for e in bm.edges:
    fs = e.link_faces
    e.seam = bool(len(fs) == 2 and group[fs[0].index] != group[fs[1].index])
bm.to_mesh(me)
bm.free()
if not me.uv_layers:
    me.uv_layers.new(name="uv")


def unwrap(which, how):
    choose(low.data, group == which)
    bpy.ops.object.mode_set(mode="EDIT")
    if how == "flat":
        bpy.ops.uv.unwrap(method="ANGLE_BASED", fill_holes=True, correct_aspect=False, margin=0.0)
    elif how == "slim":
        # (keeps areas; it falls over on a piece with a scan's small tunnels in it, so only for the simple pieces)
        bpy.ops.uv.unwrap(method="MINIMUM_STRETCH", fill_holes=True, correct_aspect=False, margin=0.0, iterations=60)
    bpy.ops.object.mode_set(mode="OBJECT")


for g_, how in ((0, "flat"), (4, "flat"), (5, "flat"), (6, "flat"), (1, "slim"), (2, os.environ.get("MOUTH", "slim")), (3, os.environ.get("MOUTH", "slim"))):
    unwrap(g_, how)
me = low.data
uvl = me.uv_layers.active
uv = np.empty(len(me.loops) * 2)
uvl.data.foreach_get("uv", uv)
uv = uv.reshape(-1, 2)
loop_v = np.empty(len(me.loops), np.int64)
me.loops.foreach_get("vertex_index", loop_v)
loop_f = np.repeat(np.arange(nT), 3)  # triangles: three loops a face, in order
lg = group[loop_f]


def upright(sel, across, up):
    """Turns a piece (the unwrap leaves it any way round) so that it lies as it is seen from outside."""
    A = uv[sel] - uv[sel].mean(0)
    B = np.stack([across[loop_v[sel]], up[loop_v[sel]]], 1)
    B = B - B.mean(0)
    U_, S_, Vt_ = np.linalg.svd(A.T @ B)
    Rm = (U_ @ Vt_).T
    if np.linalg.det(Rm) < 0:
        Rm = (U_ @ np.diag([1.0, -1.0]) @ Vt_).T
    uv[sel] = A @ Rm.T


def fit(sel, x0_, y0_, x1_, y1_):
    """Puts the chosen loops' uv into a room of the picture given in pixels from its top-left corner."""
    p = uv[sel]
    lo_, hi_ = p.min(0), p.max(0)
    s = min((x1_ - x0_) / (hi_[0] - lo_[0]), (y1_ - y0_) / (hi_[1] - lo_[1]))
    q = (p - (lo_ + hi_) / 2) * s
    uv[sel, 0] = ((x0_ + x1_) / 2 + q[:, 0]) / SIZE
    uv[sel, 1] = 1 - ((y0_ + y1_) / 2 - q[:, 1]) / SIZE
    return s


upright(lg == 0, co[:, 0], co[:, 2])
upright(lg == 5, co[:, 1], co[:, 2])  # her left side, seen from her left: the back of her head to the right
upright(lg == 4, -co[:, 1], co[:, 2])
upright(lg == 6, co[:, 0], co[:, 2])
upright(lg == 2, co[:, 0], co[:, 1])  # the roof of the mouth, seen from below
upright(lg == 3, co[:, 0], -co[:, 1])
EYE_T = 448
f_room = (8, 8, 1300, 1404)
fit(lg == 0, *f_room)
fit(lg == 5, 1316, 8, 2040, 468)
fit(lg == 4, 1316, 476, 2040, 936)
fit(lg == 6, 1316, 944, 2040, 1404)
m_room, m_room2 = (8, 1420, 628, 2040), (636, 1420, 1256, 2040)
fit(lg == 2, *m_room)
fit(lg == 3, *m_room2)
e_room = (1264, 1420, 1264 + EYE_T, 1420 + EYE_T)
fit(lg == 1, 1720, 1420, 1840, 1540)
tall = 1404
# metres of skin to a pixel
for n_, g_ in (("face", 0), ("side", 5), ("neck", 6), ("mouth", 3)):
    fi = np.nonzero(group == g_)[0]
    e3 = np.linalg.norm(co[tri[fi, 0]] - co[tri[fi, 1]], axis=1)
    e2 = np.linalg.norm((uv[fi * 3] - uv[fi * 3 + 1]) * SIZE, axis=1)
    print(f"picture: {n_}: {np.median(e3 / np.maximum(e2, 1e-9)) * 1000:.3f} mm a pixel (from {np.percentile(e3 / np.maximum(e2, 1e-9), 10) * 1000:.3f} to {np.percentile(e3 / np.maximum(e2, 1e-9), 90) * 1000:.3f})")
uvl.data.foreach_set("uv", uv.ravel())

# bake the scan's colour into it
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 8
scene.cycles.use_denoising = False
img = bpy.data.images.new("head", SIZE, SIZE, alpha=True)
img.generated_color = (0, 0, 0, 0)
lm = bpy.data.materials.new("head")
lm.use_nodes = True
t_ = lm.node_tree.nodes.new("ShaderNodeTexImage")
t_.image = img
lm.node_tree.nodes.active = t_
low.data.materials.clear()
low.data.materials.append(lm)
low.data.polygons.foreach_set("use_smooth", [True] * len(low.data.polygons))
low.data.update()
bpy.ops.object.select_all(action="DESELECT")
src.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = 0.0015
scene.render.bake.max_ray_distance = 0.005
scene.render.bake.margin = 12
scene.render.bake.margin_type = "EXTEND"
bpy.ops.object.bake(type="EMIT")
pix = np.empty(SIZE * SIZE * 4, np.float32)
img.pixels.foreach_get(pix)
pix = pix.reshape(SIZE, SIZE, 4)[::-1].copy()  # row 0 at the top


def fill(rgb, a):
    """Every empty point of the picture gets the colour of what is nearest (so no dark line shows at a seam when
    the picture is drawn small)."""
    levels = [(rgb * a[..., None], a.copy())]
    while levels[-1][1].shape[0] > 1:
        c, w = levels[-1]
        h = c.shape[0] // 2
        levels.append((c.reshape(h, 2, h, 2, 3).sum((1, 3)), w.reshape(h, 2, h, 2).sum((1, 3))))
    up = None
    for c, w in reversed(levels):
        col = c / np.maximum(w, 1e-6)[..., None]
        if up is not None:
            col = np.where(w[..., None] > 0, col, np.repeat(np.repeat(up, 2, 0), 2, 1))
        up = col
    return up


# where the picture is used: the pieces drawn here, and a few points round them (the bake spreads a margin itself)
covered = np.zeros((SIZE, SIZE), bool)
tpx = np.stack([uv[:, 0] * SIZE, (1 - uv[:, 1]) * SIZE], 1).reshape(nT, 3, 2)
# (and, in the same pass, how much of the scan's fine shape is kept: all of it, but less and less behind the teeth,
# where the thinned cavity is too coarse for it to mean anything, and none at the throat)
keep_v = 1 - np.clip((-((co - lipo) @ lipn) - 0.014) / 0.012, 0, 1)
keep_f = np.where(pocket[:, None], keep_v[tri], 1.0)
keep = np.ones((SIZE, SIZE), np.float32)
for t, kf in zip(tpx, keep_f):
    x0_, y0_ = np.floor(t.min(0)).astype(int) - 1
    x1_, y1_ = np.ceil(t.max(0)).astype(int) + 1
    x0_, y0_, x1_, y1_ = max(x0_, 0), max(y0_, 0), min(x1_, SIZE - 1), min(y1_, SIZE - 1)
    yy, xx = np.mgrid[y0_ : y1_ + 1, x0_ : x1_ + 1]
    px_, py_ = xx + 0.5, yy + 0.5
    d = (t[1, 1] - t[2, 1]) * (t[0, 0] - t[2, 0]) + (t[2, 0] - t[1, 0]) * (t[0, 1] - t[2, 1])
    if abs(d) < 1e-12:
        continue
    a_ = ((t[1, 1] - t[2, 1]) * (px_ - t[2, 0]) + (t[2, 0] - t[1, 0]) * (py_ - t[2, 1])) / d
    b_ = ((t[2, 1] - t[0, 1]) * (px_ - t[2, 0]) + (t[0, 0] - t[2, 0]) * (py_ - t[2, 1])) / d
    in_ = (a_ >= -0.02) & (b_ >= -0.02) & (a_ + b_ <= 1.02)
    covered[y0_ : y1_ + 1, x0_ : x1_ + 1] |= in_
    if kf.min() < 1:
        k_ = keep[y0_ : y1_ + 1, x0_ : x1_ + 1]
        k_[in_] = np.clip(a_ * kf[0] + b_ * kf[1] + (1 - a_ - b_) * kf[2], 0, 1)[in_]
for _ in range(10):
    g = covered.copy()
    g[1:] |= covered[:-1]
    g[:-1] |= covered[1:]
    g[:, 1:] |= covered[:, :-1]
    g[:, :-1] |= covered[:, 1:]
    covered = g
pix[..., :3] = fill(pix[..., :3], covered.astype(np.float32))
print(f"picture: baked; {covered.mean() * 100:.0f}% of it is used")

# the scan's fine shape (cracks, lashes, creases, the teeth's edges) as a normal map on the thinned head
nmat = bpy.data.materials.new("scan-shape")
nmat.use_nodes = True
nimg_src = next((n.image for m_ in [m for m in bpy.data.materials] if m_.node_tree for n in m_.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and n.image.name.startswith("Normal")), None)
if nimg_src is not None:
    nimg_src.colorspace_settings.name = "Non-Color"
    tn = nmat.node_tree.nodes.new("ShaderNodeTexImage")
    tn.image = nimg_src
    nm = nmat.node_tree.nodes.new("ShaderNodeNormalMap")
    nmat.node_tree.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nmat.node_tree.links.new(nm.outputs["Normal"], nmat.node_tree.nodes["Principled BSDF"].inputs["Normal"])
print("normal map: the scan's own", nimg_src.name if nimg_src else "(none: its shape only)")
src.data.materials.clear()
src.data.materials.append(nmat)
nimg = bpy.data.images.new("head-normal", SIZE, SIZE, alpha=False, is_data=True)
t_.image = nimg
bpy.ops.object.select_all(action="DESELECT")
src.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
scene.render.bake.normal_space = "TANGENT"
bpy.ops.object.bake(type="NORMAL")
npix = np.empty(SIZE * SIZE * 4, np.float32)
nimg.pixels.foreach_get(npix)
npix = npix.reshape(SIZE, SIZE, 4)[::-1, :, :3].copy()
flat_n = np.array([0.5, 0.5, 1.0], np.float32)
npix = np.where(covered[..., None], npix, flat_n)
npix = flat_n + (npix - flat_n) * keep[..., None]
nv_ = npix * 2 - 1
npix = (nv_ / np.maximum(np.linalg.norm(nv_, axis=-1, keepdims=True), 1e-6)) * 0.5 + 0.5
src.data.materials.clear()
src.data.materials.append(mat)
t_.image = img
bend = np.degrees(np.arccos(np.clip(npix[covered][:, 2] * 2 - 1, -1, 1)))
print(f"normal map: baked; it bends the light by {np.median(bend):.1f} degrees at the middle point, {np.percentile(bend, 95):.1f} at one in twenty")

# ------------------------------------------------------------------ 4. neck, throat, eyeballs
P = co.copy()  # the points, to be moved (the picture is made; from here the shape may leave the scan)
edges = edges_of(tri)
bcount = {}
for (a, b), fs in edge_faces.items():
    if len(fs) == 1:
        bcount.setdefault(a, []).append(b)
        bcount.setdefault(b, []).append(a)
rim = np.array(sorted(bcount))
rim_eye = {k: rim[np.linalg.norm(co[rim] - iris[k], axis=1) < 0.03] for k in "LR"}
rim_neck = rim[(co[rim, 2] < NECK_CUT + 0.004) | (np.abs(co[rim, 0]) > SIDE_CUT - 0.004) | (co[rim, 1] > BACK_CUT - 0.004) | ((co[rim, 2] < LOW_BACK[0] + 0.01) & (co[rim, 1] > LOW_BACK[1] - 0.01)) | ((co[rim, 2] < LOW_SIDE[0] + 0.006) & (np.abs(co[rim, 0]) > LOW_SIDE[1] - 0.006))]
print("rims: neck", len(rim_neck), "eye L", len(rim_eye["L"]), "eye R", len(rim_eye["R"]), "other", len(rim) - len(rim_neck) - len(rim_eye["L"]) - len(rim_eye["R"]))

# the throat: what is behind the lips is drawn out backward until the mouth is THROAT deep
pv = np.zeros(nV, bool)
pv[tri[pocket].ravel()] = True
depth = -((P - lipo) @ lipn)
deep = depth[pv].max()
if deep < THROAT:
    add = (THROAT - deep) * smooth(0.45 * deep, deep, depth)
    P[pv] -= lipn * add[pv, None]
print(f"mouth: was {deep * 1000:.1f} mm deep, is {(-((P - lipo) @ lipn))[pv].max() * 1000:.1f} mm")

# the eyes: the rim of each opening is laid on its ball, and the lid round it eased toward it
adj = [[] for _ in range(nV)]
for a, b in edges.tolist():
    adj[a].append(b)
    adj[b].append(a)
for k in "LR":
    c = eye_c[k]
    move = np.zeros((nV, 3))
    ring = rim_eye[k]
    v = P[ring] - c
    move[ring] = c + v / np.linalg.norm(v, axis=1)[:, None] * (EYE_R + 0.00025) - P[ring]
    level = {int(i): 0 for i in ring}
    frontier = list(level)
    for step in (1, 2, 3):
        nxt = []
        for a in frontier:
            for b in adj[a]:
                if b not in level:
                    level[b] = step
                    nxt.append(b)
        for b in nxt:
            src_ = [a for a in adj[b] if level.get(a, 9) == step - 1]
            move[b] = np.mean(move[src_], axis=0) * (0.55, 0.28, 0.1)[step - 1]
            # (never into the ball)
        frontier = nxt
    P += move
    out = np.linalg.norm(P - c, axis=1)
    push = (out < EYE_R + 0.0002) & ~np.isin(np.arange(nV), ring)
    P[push] = c + (P[push] - c) / out[push, None] * (EYE_R + 0.0004)
    print(f"eye {k}: ball at {c.round(4)}, rim moved by up to {np.linalg.norm(move[ring], axis=1).max() * 1000:.1f} mm, {int(push.sum())} points of lid lifted off it")

# ------------------------------------------------------------------ 5. parts, the jaw
# Parts of the mouth, from where they are seen in the front view: the marks give the rows of teeth and the tongue.
part_f = np.where(pocket, 1, 0)
vis = {}
if "teeth_upper" in marks:
    pb = tree(co, tri[pocket])
    pidx = np.nonzero(pocket)[0]
    for name, val, reach in (("tongue", 4, 0.030), ("teeth_upper", 2, 0.011), ("teeth_lower", 3, 0.011)):
        poly = np.array([front(p) for p in marks[name]])
        for f in pidx[inside(poly, cen[pidx][:, [0, 2]])]:
            h = front_hit(pb, cen[f][[0, 2]], -1.0)
            if h[0] is not None and cen[f, 1] - h[0].y < reach:
                part_f[f] = val
    print("parts:", {n: int((part_f == v).sum()) for n, v in (("skin", 0), ("inner mouth", 1), ("upper teeth", 2), ("lower teeth", 3), ("tongue", 4))})

# The jaw. Where it hinges: on the line through the joints in front of the ears, placed so that turning the middle
# of the lower lip about it brings it up to the middle of the upper lip.
up_n = marks["lips_upper"]
top = lips3[np.argmax(lips3[:up_n, 2])]  # the upper lip's middle (its highest point of the line)
top = lips3[:up_n][np.argmin(np.abs(lips3[:up_n, 0]))]
bot = lips3[up_n:][np.argmin(np.abs(lips3[up_n:, 0]) + 10 * (lips3[up_n:, 2] - lips3[up_n:, 2].min()))]
a2, b2 = np.array([bot[1], bot[2]]), np.array([top[1], top[2] - 0.001])  # (Y, Z): from, to
guess = np.array([-0.012, -0.020]) if "jaw_guess" not in marks else np.array(marks["jaw_guess"])
m2, d2 = (a2 + b2) / 2, (b2 - a2) / np.linalg.norm(b2 - a2)
perp = np.array([-d2[1], d2[0]])
pivot2 = m2 + perp * ((guess - m2) @ perp)
ang = math.degrees(math.acos(np.clip(((a2 - pivot2) @ (b2 - pivot2)) / (np.linalg.norm(a2 - pivot2) * np.linalg.norm(b2 - pivot2)), -1, 1)))
print(f"jaw: hinge at Y {pivot2[0]:.4f} Z {pivot2[1]:.4f}; {ang:.1f} degrees shut it (lower lip {bot.round(4)} to upper lip {top.round(4)})")

chin = P[int(np.argmin(np.linalg.norm(co - chin_scan, axis=1)))]
part_v = np.zeros(nV, int)  # the highest part a point touches
for val in (1, 2, 3, 4):
    part_v[tri[part_f == val].ravel()] = val
skin_v = np.ones(nV, bool)
skin_v[tri[pocket].ravel()] = False
lip_top, lip_bot, corner = lips3[:up_n, 2].max(), lips3[:, 2].min(), (lips3[0, 2] + lips3[up_n - 1, 2]) / 2
zero = (skin_v & ((P[:, 2] > lip_top + 0.012) | (P[:, 1] > 0.004) | (P[:, 2] < chin[2] - (0.038 if BUST else 0.05)))) | (part_v == 2) | ((part_v == 1) & (P[:, 2] > lip_top - 0.002))
one = (skin_v & (P[:, 2] < lip_bot - 0.008) & (P[:, 2] > chin[2] - 0.003) & (np.abs(P[:, 0]) < 0.022) & (P[:, 1] < chin[1] + 0.022)) | (part_v == 3) | (part_v == 4) | ((part_v == 1) & (P[:, 2] < lip_bot + 0.004))
one &= ~zero
# the corners of the mouth go half way (the contract: about 128): the skin within 4 mm of each corner of the lip line
half_ = skin_v & ~zero & ~one & (np.minimum(np.linalg.norm(P - lips3[0], axis=1), np.linalg.norm(P - lips3[up_n - 1], axis=1)) < 0.004)
fixed = np.nonzero(zero | one | half_)[0]
jaw = harmonic(nV, edges, fixed, np.where(one[fixed], 1.0, np.where(half_[fixed], 0.5, 0.0)))
print(f"jaw: held at 0 on {int(zero.sum())} points, at 1 on {int(one.sum())}; chin {chin.round(4)}; at the corners of the mouth {jaw[np.argmin(np.linalg.norm(P - lips3[0], axis=1))]:.2f} / {jaw[np.argmin(np.linalg.norm(P - lips3[up_n - 1], axis=1))]:.2f}")

# ------------------------------------------------------------------ the eyeballs, the stub, and out
# The fit: the back and top of the skull are brought inside her hair's shell, 4 mm under it, so that nothing of the
# head shows through her hair from behind. From the middle of the head outward, each point of the skin behind the ears
# is drawn in to the shell less 4 mm; how much is softened over the points round it so no crease is made.
if os.path.exists(SHELL):
    from mathutils.bvhtree import BVHTree
    hv, hf, g_ = [], [], None
    for line in open(SHELL):
        t = line.split()
        if not t:
            continue
        if t[0] == "v":
            x_, y_, z_ = (float(u) for u in t[1:4])
            hv.append((x_ - FIT_AT[0], -(z_ - FIT_AT[2]), y_ - FIT_AT[1]))  # her rest space -> this head's (Blender axes)
        elif t[0] == "g":
            g_ = t[1]
        elif t[0] == "f" and g_ == "hair":
            ids = [int(u.split("/")[0]) - 1 for u in t[1:]]
            hf += [(ids[0], ids[k_], ids[k_ + 1]) for k_ in range(1, len(ids) - 1)]
    shell = BVHTree.FromPolygons(hv, hf)
    c0 = np.array([0.0, 0.010, 0.010])
    back_ = (P[:, 1] > -0.02) & (P[:, 2] > -0.09)
    k = np.ones(nV)
    for i in np.nonzero(back_)[0]:
        d = P[i] - c0
        r = np.linalg.norm(d)
        h = shell.ray_cast(Vector(c0), Vector(d / r), 1.0)
        if h[0] is not None:
            k[i] = min(1.0, (h[3] - 0.004) / r)
    print(f"fit: {int((k < 1).sum())} points of the skull were outside her hair (less 4 mm)")
    P_was = P.copy()
    a_, b_ = edges[:, 0], edges[:, 1]
    for _ in range(12):
        sm = np.zeros(nV)
        cnt = np.zeros(nV)
        np.add.at(sm, a_, k[b_]); np.add.at(sm, b_, k[a_])
        np.add.at(cnt, a_, 1); np.add.at(cnt, b_, 1)
        k = np.minimum(k, np.where(cnt > 0, (sm + k) / (cnt + 1), k) + 0.0005)
    k = np.minimum(k, 1.0)
    moved = k < 1
    P[moved] = c0 + (P[moved] - c0) * k[moved, None]
    print(f"fit: drew in {int(moved.sum())} points, the furthest by {np.linalg.norm(P - P_was, axis=1).max() * 1000:.1f} mm")

chest_v, fade_v = np.zeros(nV), np.ones(nV)
if BUST:
    import heapq
    # the gown's cloth on the scan (part 7): what is outside the round neckline marked on the front view (inside it is
    # the skin of her throat and chest), and lower than the top of the gown's shoulders
    neck_poly = np.array([front(q) for q in marks["neckline"]])
    gown_top = front([1024, marks["gown_top"]])[1]
    cen_b = P[tri].mean(1)
    cloth = (cen_b[:, 2] < gown_top) & ~inside(neck_poly, co[tri].mean(1)[:, [0, 2]]) & (part_f == 0)
    part_f = np.where(cloth, 7, part_f)
    print(f"bust: cloth {int(cloth.sum())} triangles (outside the neckline, under {gown_top:.3f})")
    # how far each point is, over the surface, from the open lower and outer edge
    rim_low = rim_neck[(co[rim_neck, 2] < -0.10)]
    dist = np.full(nV, 9.0)
    elen = np.linalg.norm(P[edges[:, 0]] - P[edges[:, 1]], axis=1)
    nb_ = [[] for _ in range(nV)]
    for (a_, b_), l_ in zip(edges, elen):
        nb_[a_].append((b_, l_)); nb_[b_].append((a_, l_))
    hq = [(0.0, int(r)) for r in rim_low]
    for r in rim_low:
        dist[r] = 0.0
    heapq.heapify(hq)
    while hq:
        d_, a_ = heapq.heappop(hq)
        if d_ > dist[a_] or d_ > 0.08:
            continue
        for b_, l_ in nb_[a_]:
            if d_ + l_ < dist[b_]:
                dist[b_] = d_ + l_
                heapq.heappush(hq, (d_ + l_, b_))
    FADE = 0.035
    fade_v = smooth(0.0, FADE, dist)
    chest_v = 1 - smooth(-0.200, -0.152, P[:, 2])  # 0 above y -0.152 (under the jaw's reach), 1 from -0.200 down
    # the lowest band onto her gown: from the axis of her body outward, level, to her gown's surface and GOWN_OUT more
    gv, gf, g_ = [], [], None
    for line in open(SHELL):
        t = line.split()
        if not t:
            continue
        if t[0] == "v":
            x_, y_, z_ = (float(u) for u in t[1:4])
            gv.append((x_ - FIT_AT[0], -(z_ - FIT_AT[2]), y_ - FIT_AT[1]))
        elif t[0] == "g":
            g_ = t[1]
        elif t[0] == "f" and g_ == "cloth":
            ids = [int(u.split("/")[0]) - 1 for u in t[1:]]
            gf += [(ids[0], ids[k_], ids[k_ + 1]) for k_ in range(1, len(ids) - 1)]
    gown = BVHTree.FromPolygons(gv, gf)
    wrap = 1 - smooth(FADE, FADE + 0.035, dist)  # all of it in the fading band, none 3.5 cm above the band
    moved_, most = 0, 0.0
    P_pre = P.copy()
    for i in np.nonzero(wrap > 0)[0]:
        if P[i, 2] > -0.12:
            continue
        # the nearest point of her gown, and which side of it this point is (her gown's normal turned to face out from her axis)
        p_ = Vector(P[i].tolist())
        loc, nrm, _, _ = gown.find_nearest(p_, 0.2)
        if loc is None:
            continue
        out_ = Vector((loc.x, loc.y, 0.0))
        if nrm.dot(out_) < 0:
            nrm = -nrm
        under = GOWN_OUT - (p_ - loc).dot(nrm)
        if under > 0:
            P[i] = np.array((p_ + nrm * (under * float(wrap[i])))[:])
            moved_ += 1
            most = max(most, under * float(wrap[i]))
    # (the move, smoothed over the points round each one, so the cloth is laid on and not crumpled; then once more
    # out to her gown where the smoothing took a point back under it)
    D = P - P_pre
    for _ in range(10):
        sm = np.zeros_like(D)
        cnt = np.zeros(nV)
        np.add.at(sm, edges[:, 0], D[edges[:, 1]]); np.add.at(sm, edges[:, 1], D[edges[:, 0]])
        np.add.at(cnt, edges[:, 0], 1); np.add.at(cnt, edges[:, 1], 1)
        D = np.where((wrap > 0)[:, None], (D + sm) / (1 + cnt[:, None]), 0.0)
    P = P_pre + D
    for i in np.nonzero(wrap > 0.5)[0]:
        p_ = Vector(P[i].tolist())
        loc, nrm, _, _ = gown.find_nearest(p_, 0.2)
        if loc is None:
            continue
        if nrm.dot(Vector((loc.x, loc.y, 0.0))) < 0:
            nrm = -nrm
        under = GOWN_OUT * 0.6 - (p_ - loc).dot(nrm)
        if under > 0:
            P[i] = np.array((p_ + nrm * (under * float(wrap[i])))[:])
    P[:, 0] = np.clip(P[:, 0], -0.150, 0.150)
    print(f"bust: brought {moved_} points of the lowest band out onto her gown, by up to {most * 1000:.0f} mm; fade over the last {FADE * 100:.1f} cm")

# normals: each point's, as Blender makes them (the normal map was baked against Blender's), on the moved shape
low.data.vertices.foreach_set("co", P.ravel())
low.data.update()
N = np.empty(nV * 3)
low.data.vertices.foreach_get("normal", N)
N = N.reshape(-1, 3)

V, NN, UV, PART, JAW, IDX = [], [], [], [], [], []
CHEST, FADE_ = [], []
key = {}
luv = uv.reshape(nT, 3, 2)
for f in range(nT):
    for i in range(3):
        v = int(tri[f, i])
        k = (v, int(part_f[f]), round(float(luv[f, i, 0]) * 8192), round(float(luv[f, i, 1]) * 8192))
        if k not in key:
            key[k] = len(V)
            V.append(P[v])
            NN.append(N[v])
            UV.append((luv[f, i, 0], 1 - luv[f, i, 1]))
            PART.append(part_f[f])
            JAW.append(jaw[v])
            CHEST.append(chest_v[v])
            FADE_.append(fade_v[v])
        IDX.append(key[k])

n_scan = len(IDX) // 3

# the eyeballs: a ball each, its pupil at its front; the picture of an eye is laid on it from the pupil outward
TH = np.radians([0, 9, 18, 27, 38, 52, 70, 90, 125, 180])
SEG = 18
TH_MAX = math.radians(105)
ecx, ecy = (e_room[0] + e_room[2]) / 2 / SIZE, (e_room[1] + e_room[3]) / 2 / SIZE
erad = (EYE_T / 2 - 6) / SIZE
for k, val in (("L", 5), ("R", 6)):
    c = eye_c[k]
    first = len(V)
    for ti, th in enumerate(TH):
        for sgm in range(SEG):
            ph = 2 * math.pi * sgm / SEG
            d = np.array([math.sin(th) * math.cos(ph), -math.cos(th), math.sin(th) * math.sin(ph)])
            V.append(c + d * EYE_R)
            NN.append(d)
            rho = min(th / TH_MAX, 1.0) * erad
            UV.append((ecx + rho * math.cos(ph), ecy - rho * math.sin(ph)))
            PART.append(val)
            JAW.append(0.0)
            CHEST.append(0.0)
            FADE_.append(1.0)
    for ti in range(len(TH) - 1):
        for sgm in range(SEG):
            a, b = first + ti * SEG + sgm, first + ti * SEG + (sgm + 1) % SEG
            c2, d2_ = a + SEG, b + SEG
            IDX += [a, b, c2, b, d2_, c2]
    # (which way each turns is set right below, with every other triangle; the two at each pole with no area go)

V, NN, UV = np.array(V), np.array(NN), np.array(UV)
PART, JAW, IDX = np.array(PART), np.array(JAW), np.array(IDX).reshape(-1, 3)
CHEST, FADE_ = np.array(CHEST), np.array(FADE_)
# every triangle counter-clockwise from outside: checked against its points' normals
fn = np.cross(V[IDX[:, 1]] - V[IDX[:, 0]], V[IDX[:, 2]] - V[IDX[:, 0]])
flip = (fn * NN[IDX].mean(1)).sum(1) < 0
flip[:n_scan] = False  # (the scan's own triangles are as the scan has them)
IDX[flip] = IDX[flip][:, [0, 2, 1]]
gone = np.linalg.norm(fn, axis=1) < 1e-14
IDX = IDX[~gone]
print(f"turned over {int(flip.sum())} triangles, dropped {int(gone.sum())} with no area")

# The page draws one side of a triangle. Where the back of one can be seen from outside the face (the undersides of
# the lashes and of the lids' edges, which the scan has as thin fins), it gets a second triangle facing the other way.
bv = tree(V, IDX)
fc = V[IDX].mean(1)
fn = np.cross(V[IDX[:, 1]] - V[IDX[:, 0]], V[IDX[:, 2]] - V[IDX[:, 0]])
# (round the eyes only: lower down, the neck's inside is seen through its open end, and that is no hole)
by_eye = np.minimum(np.linalg.norm(fc - eye_c["L"], axis=1), np.linalg.norm(fc - eye_c["R"], axis=1)) < 0.034
near = np.nonzero(by_eye & (PART[IDX[:, 0]] == 0))[0]
seen_back = np.zeros(len(IDX), bool)
for yaw in (-75, -50, -25, 0, 25, 50, 75):
    for pitch in (-40, -15, 10, 30):
        y_, p_ = math.radians(yaw), math.radians(pitch)
        d = np.array([math.sin(y_) * math.cos(p_), -math.cos(y_) * math.cos(p_), math.sin(p_)])
        for f in near[(fn[near] @ d) < 0]:
            h = bv.ray_cast(Vector(fc[f] + d * 0.5), Vector(-d))
            if h[2] == f:
                seen_back[f] = True
bk = np.nonzero(seen_back)[0]
if len(bk):
    vs, inv = np.unique(IDX[bk].ravel(), return_inverse=True)
    first = len(V)
    # (a hair's breadth off the first side, 0.03 mm, so the two are never drawn into the same depth)
    V, NN, UV = np.concatenate([V, V[vs] - NN[vs] * 0.00003]), np.concatenate([NN, -NN[vs]]), np.concatenate([UV, UV[vs]])
    PART, JAW = np.concatenate([PART, PART[vs]]), np.concatenate([JAW, JAW[vs]])
    CHEST, FADE_ = np.concatenate([CHEST, CHEST[vs]]), np.concatenate([FADE_, FADE_[vs]])
    IDX = np.concatenate([IDX, (first + inv.reshape(-1, 3))[:, [0, 2, 1]]])
print(f"given a second side: {len(bk)} triangles of the face whose back can be seen")

# the eye's picture: drawn here from the scan's own iris
def eye_picture(k):
    c2 = front(marks["iris" + k])
    r_iris = marks["iris_radius"] / vsize * span * scale
    n = 384
    half = r_iris * 1.6
    cam = bpy.data.cameras.new("eye")
    cam.type = "ORTHO"
    cam.ortho_scale = half * 2
    ob = bpy.data.objects.new("eye", cam)
    scene.collection.objects.link(ob)
    ob.location = (c2[0], -1, c2[1])
    ob.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = ob
    scene.render.resolution_x = scene.render.resolution_y = n
    scene.view_settings.view_transform = "Standard"
    scene.cycles.samples = 16
    low.hide_render = True
    hm_keep = n_mix.inputs["B"].default_value[:]
    scene.render.filepath = f"{OUT}/eye_{k}.png"
    bpy.ops.render.render(write_still=True)
    low.hide_render = False
    im = bpy.data.images.load(scene.render.filepath)
    a = np.empty(n * n * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(n, n, 4)[::-1, :, :3].copy()
    yy, xx = np.mgrid[0:n, 0:n]
    wx, wz = c2[0] + (xx / n - 0.5) * half * 2, c2[1] - (yy / n - 0.5) * half * 2
    ok = inside(lids[k] * 0.9 + lids[k].mean(0) * 0.1, np.stack([wx.ravel(), wz.ravel()], 1)).reshape(n, n)
    rr = np.hypot(xx - n / 2, yy - n / 2) / (n / 2) * half / r_iris  # 1 at the iris's edge
    return a, ok, rr


def eye_tile():
    a, ok, rr = eye_picture("L")
    T = EYE_T
    bins = np.linspace(0, 1.6, 97)
    prof = np.zeros((96, 3))
    for i in range(96):
        m = ok & (rr >= bins[i]) & (rr < bins[i + 1])
        prof[i] = np.median(a[m], axis=0) if m.sum() > 6 else (prof[i - 1] if i else a[ok].mean(0))
    white = np.median(a[ok & (rr > 1.12) & (rr < 1.5)], axis=0) if (ok & (rr > 1.12) & (rr < 1.5)).sum() > 20 else prof[-1]
    resid = np.where(ok[..., None] & (rr[..., None] < 1.02), a - prof[np.clip((rr / 1.6 * 96).astype(int), 0, 95)], 0)
    yy, xx = np.mgrid[0:T, 0:T]
    rho = np.hypot(xx - T / 2 + 0.5, yy - T / 2 + 0.5) / (T / 2 - 6)  # 0 at the pupil, 1 at TH_MAX
    th = rho * TH_MAX
    ph = np.arctan2(-(yy - T / 2 + 0.5), xx - T / 2 + 0.5)
    r_iris = marks["iris_radius"] / vsize * span * scale
    q = np.sin(np.minimum(th, math.pi / 2)) * EYE_R / r_iris  # the same in iris radii, as the front view shows it
    q = np.where(th > math.pi / 2, 9, q)
    out = prof[np.clip((q / 1.6 * 96).astype(int), 0, 95)]
    rng = np.random.default_rng(7)
    vein = np.zeros((T, T))
    for _ in range(26):
        a0, w0 = rng.uniform(0, 2 * math.pi), rng.uniform(0.02, 0.05)
        wob = a0 + 0.25 * np.sin(q * rng.uniform(2, 5) + rng.uniform(0, 6))
        dphi = np.angle(np.exp(1j * (ph - wob)))
        vein = np.maximum(vein, np.exp(-(dphi / w0) ** 2) * smooth(1.25, 2.1, q) * rng.uniform(0.3, 1.0))
    # Her eyes are dead (the flat picture): a milky iris barely darker than the ball, a soft grey pupil with no hard
    # black in it, a thin grey ring at the iris's edge, and a grey-white ball with only a trace of veins.
    lum = (out * np.array([0.30, 0.59, 0.11])).sum(-1, keepdims=True)
    cloud = np.array([0.80, 0.83, 0.86])
    out = 0.30 * (0.6 * out + 0.4 * lum) + 0.70 * cloud * (0.55 + 0.45 * np.clip(lum / max(float(lum.mean()), 1e-3), 0.6, 1.3))
    pupil = (1 - smooth(0.16, 0.36, q))[..., None]
    out = out * (1 - 0.42 * pupil) + np.array([0.36, 0.38, 0.40]) * 0.42 * pupil
    ring = np.exp(-((q - 0.98) / 0.06) ** 2)[..., None]
    out = out * (1 - 0.30 * ring) + np.array([0.45, 0.47, 0.50]) * 0.30 * ring
    far = smooth(1.15, 2.2, q)[..., None]
    ball = np.array([0.80, 0.78, 0.76]) * (1 - 0.28 * far) + np.array([0.02, -0.01, -0.02]) * far
    ball = ball * (1 - 0.18 * vein[..., None]) + np.array([0.55, 0.38, 0.38]) * 0.18 * vein[..., None]
    mixw = smooth(1.00, 1.12, q)[..., None]
    out = out * (1 - mixw) + ball * mixw
    # the iris's own grain back on it, sampled from the scan's view
    n = a.shape[0]
    sx = np.clip((n / 2 + q * np.cos(ph) * r_iris / (r_iris * 1.6) * n / 2).astype(int), 0, n - 1)
    sy = np.clip((n / 2 - q * np.sin(ph) * r_iris / (r_iris * 1.6) * n / 2).astype(int), 0, n - 1)
    out = out + 0.45 * resid[sy, sx].mean(-1, keepdims=True) * (q[..., None] < 1.0)
    return np.clip(out, 0, 1)


tile = eye_tile()
# (the rendered view is display colour; the baked picture is kept linear until it is written: bring the tile there)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
picture = pix[..., :3].copy()
is_byte = not img.is_float
tile_p = tile if is_byte else lin(tile)
picture[e_room[1] : e_room[1] + EYE_T, e_room[0] : e_room[0] + EYE_T] = tile_p
out_img = bpy.data.images.new("out", SIZE, SIZE, alpha=False)
buf = np.ones((SIZE, SIZE, 4), np.float32)
buf[..., :3] = picture[::-1]
out_img.pixels.foreach_set(buf.ravel())
out_img.filepath_raw = f"{OUT}/head.png"
out_img.file_format = "PNG"
out_img.save()
npix[e_room[1] : e_room[1] + EYE_T, e_room[0] : e_room[0] + EYE_T] = (0.5, 0.5, 1.0)
n_out = bpy.data.images.new("out-normal", SIZE, SIZE, alpha=False, is_data=True)
buf = np.ones((SIZE, SIZE, 4), np.float32)
buf[..., :3] = npix[::-1]
n_out.pixels.foreach_set(buf.ravel())
n_out.filepath_raw = f"{OUT}/head.normal.png"
n_out.file_format = "PNG"
n_out.save()

# to the contract's axes: x = X, y = Z, z = -Y
C = lambda p: np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
Vc, Nc = C(V).astype("<f4"), C(NN).astype("<f4")
Nc /= np.maximum(np.linalg.norm(Nc, axis=1), 1e-12)[:, None]
Vc.tofile(f"{OUT}/head.pos.bin")
Nc.tofile(f"{OUT}/head.nor.bin")
UV.astype("<f4").tofile(f"{OUT}/head.uv.bin")
IDX.astype("<u4").tofile(f"{OUT}/head.index.bin")
PART.astype("u1").tofile(f"{OUT}/head.part.bin")
JAW = np.where(CHEST > 0, 0.0, JAW)  # (the contract: no jaw where the chest pulls)
np.round(np.clip(JAW, 0, 1) * 255).astype("u1").tofile(f"{OUT}/head.jaw.bin")
if BUST:
    np.round(np.clip(CHEST, 0, 1) * 255).astype("u1").tofile(f"{OUT}/head.chest.bin")
    np.round(np.clip(FADE_, 0, 1) * 255).astype("u1").tofile(f"{OUT}/head.fade.bin")
c3 = lambda p: [round(float(v), 5) for v in C(np.asarray(p))]
crown_i = int(np.argmax(P[:, 2]))
meta = {
    "count": int(len(Vc)),
    "triangles": int(len(IDX)),
    "eyeL": c3(eye_c["L"] + np.array([0, -EYE_R, 0])),
    "eyeR": c3(eye_c["R"] + np.array([0, -EYE_R, 0])),
    "mouth": c3(lipo),
    "chin": c3(chin),
    "crown": c3(P[crown_i]),
    "eyeballL": c3(eye_c["L"]),
    "eyeballR": c3(eye_c["R"]),
    "eyeRadius": EYE_R,
    "jawPivot": [0.0, round(float(pivot2[1]), 5), round(float(-pivot2[0]), 5)],
    "jawOpen": 1.0,
    "jawAngle": round(ang, 2),
    "fit": {"at": [0, 1.43, 0.005], "scale": 1, "turn": [0, 0, 0]},
    "doubleSided": False,
    "notes": "A scan (tripo3d/h3.5/multiview-to-3d) of four reference busts of our scare face, bald, in the scream. The picture is the scan's colour with no light baked in by us (the service's own de-lit colour); the scalp is painted dark where hair grows. The normal picture is the full scan's shape (and its own normal picture) baked onto this thinned mesh; it is flat on the eyeballs and fades to flat behind the teeth. The eye picture is laid on each ball from the pupil outward: 105 degrees from the pupil at the rim of its tile. Neck: the scan's own neck, the pit of the throat, the collarbones and the top of its gown's neckline, cut hard at y = -0.212, at |x| = 0.105 (0.095 below y = -0.12) and behind z = -0.04 below y = -0.125, all on the head bone (no chest, no fade, the cloth still part 0); with the default fit all of it below about y = -0.07 lies 3 to 6 cm INSIDE her own gown's front. Teeth and tongue are their own parts (2, 3, 4), marked on the scan's front view; the lower teeth take in the gum between them; lower teeth and tongue are held at jaw 255, the corners of the mouth at 128. The back and top of the skull are drawn in 4 mm under her hair shell (default fit), so the back of the skull is flatter than a real one. This head stops at the version 2 neck; the version 3 bust is a separate asset, head_tripo_bust. A few triangles of the lashes are there twice, once each way (their backs can be seen).",
    "made": {"take": take, "unit": scale, "eye_tile": [int(v) for v in e_room], "mouth_rooms": [[int(v) for v in m_room], [int(v) for v in m_room2]], "face_room": [int(v) for v in f_room]},
}
if BUST:
    meta["notes"] = (
        "The version 3 bust of head_tripo: the same face, mouth, parts, jaw and eyes, with the scan's neck, the pit of the throat, "
        "the collarbones, the tops of the shoulders and its gown's neckline, down to where the scan ends (about y = -0.23) and out to |x| = 0.145. "
        "chest: 0 down to y = -0.152 (below the jaw's reach), 255 from y = -0.20 down. fade: 0 at the open lower, outer and back edges, "
        "255 from 3.5 cm in (measured over the surface). The gown on the scan is part 7, found by its colour. "
        f"In the fading band the surface is brought out level from her body's axis onto her own gown plus {GOWN_OUT * 1000:.0f} mm "
        "(her gown from proof/assets/live/live.js at rest, default fit), blending to the scan's own shape over 3.5 cm above the band. "
        "Above that band the scan's chest lies INSIDE her gown's front (her gown is fuller than a real chest), so her gown has to be cut away "
        "there for it to show: from her collar down to about her y 1.21, inside |x| < 0.12. "
        "The back and top of the skull are drawn in 4 mm under her hair shell. A few triangles of the lashes are there twice, once each way."
    )
json.dump(meta, open(f"{OUT}/head.json", "w"), indent=1)
box = Vc.min(0), Vc.max(0)
print(f"head: {len(Vc)} points, {len(IDX)} triangles; box {box[0].round(3)} .. {box[1].round(3)}; parts {np.bincount(PART, minlength=7).tolist()}")
print("head: left in", OUT)
