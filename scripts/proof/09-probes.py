"""Step 9 of the proof: the room's light, measured where she can walk, and the room's depth to the millimetre.

    blender -b -P scripts/proof/09-probes.py [-- depth] [-- fit]

A live figure has to be lit as the path-traced room around her is. So the room's light is measured, in Cycles,
with the same scene and the same light groups the room's pictures were rendered with: at each point of a grid
through the room (every 40 cm across and deep, five heights from her ankles to over her head) hangs a small
white matte ball that takes the light and gives none back (it is seen by the camera and by nothing else: it
throws no shadow and bounces no light). The room itself is hidden from the camera only. Four cameras look at
the balls from four sides; each ball's picture says how much light of each group arrives from each side.

Two renders from each camera: one as the film was rendered, and one with no bounces at all, which is the light
that comes straight from a lamp. From them, for each ball:

  * the light that comes from everywhere (the lamp's after its first bounce, the television's, everything
    else's), each as nine numbers a colour (how it varies with the way a surface faces), in the game's axes;
  * the lamp's straight light: how strong it is by the angle it leaves the lamp at (straight down through the
    open shade, sideways through the linen, up), fitted over the balls that see the lamp. The page uses this
    with the lamp as a real light and a shadow map: a ball's own measurement stops at 40 cm.

Also (`depth`): the room's depth again at the picture's full size, exact (the film's is at half size and
softened, which is right for the camera's drift and wrong for telling whether her foot is before a chair leg).

Writes assets-src/proof/live/probes.json, probes.bin and room_depth16.png. `fit`: nothing is rendered, the
measurement is made again from the EXRs that are there.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exrio  # noqa: E402
import plib  # noqa: E402
from plib import MANIFEST  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
ONLY_DEPTH = "depth" in argv
ONLY_FIT = "fit" in argv
OUT = os.path.join(plib.SRC, "live")
RENDERS = os.path.join(OUT, "probe-renders")
os.makedirs(RENDERS, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=os.path.join(plib.SRC, "people.blend"))
scene = bpy.context.scene
scene.frame_set(0)
GROUPS = ["lamp", "tv", "rest"]

# The room without its people (as its pictures were rendered).
for o in scene.objects:
    if o.get("person"):
        o.hide_render = True
haze = scene.objects.get("haze")
film_camera = scene.camera


def exr_out(name, groups):
    tree = bpy.data.node_groups.get("probe_out")
    if tree:
        bpy.data.node_groups.remove(tree)
    tree = bpy.data.node_groups.new("probe_out", "CompositorNodeTree")
    scene.compositing_node_group = tree
    rl = tree.nodes.new("CompositorNodeRLayers")
    out = tree.nodes.new("CompositorNodeOutputFile")
    out.directory = RENDERS
    out.file_name = name
    out.format.media_type = "MULTI_LAYER_IMAGE"
    out.format.file_format = "OPEN_EXR_MULTILAYER"
    out.format.color_depth = "32"
    out.format.exr_codec = "ZIP"
    out.file_output_items.clear()
    for g in groups:
        item = out.file_output_items.new("RGBA", g)
        tree.links.new(rl.outputs[f"Combined_{g}"], out.inputs[item.name])
    for label, src in (("alpha", "Alpha"), ("depth", "Depth")):
        item = out.file_output_items.new("FLOAT", label)
        tree.links.new(rl.outputs[src], out.inputs[item.name])
    scene.render.use_compositing = True


def render(name, groups):
    path = os.path.join(RENDERS, name + ".exr")
    exr_out(name, groups)
    for stale in [f for f in os.listdir(RENDERS) if f.startswith(name) and f.endswith(".exr")]:
        os.remove(os.path.join(RENDERS, stale))
    t = time.time()
    bpy.ops.render.render(write_still=False)
    made = [f for f in os.listdir(RENDERS) if f.startswith(name) and f.endswith(".exr")]
    if not made:
        raise RuntimeError(f"no EXR for {name}")
    if made[0] != name + ".exr":
        os.replace(os.path.join(RENDERS, made[0]), path)
    print(f"rendered {name} in {time.time() - t:.1f} s", flush=True)
    return path


scene.view_layers[0].use_pass_z = True

# ------------------------------------------------------------------ the depth, exact
if ONLY_DEPTH or not ONLY_FIT:
    path = os.path.join(RENDERS, "room_depth.exr")
    if ONLY_DEPTH or not os.path.exists(path):
        plib.cycles(scene, 8, 1.0)
        scene.cycles.use_denoising = False
        scene.camera = film_camera
        scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = plib.WIDTH, plib.HEIGHT, 100
        scene.render.use_border = False
        if haze:
            haze.hide_render = True
        render("room_depth", [])
        if haze:
            haze.hide_render = False
    d = exrio.read_layers(path)["depth"][:, :, 0]
    ok = d < 1e5
    near, far = float(d[ok].min()), float(d[ok].max())
    t01 = np.clip(np.where(ok, (d - near) / (far - near), 1.0), 0.0, 1.0)
    v = np.round(t01 * 65535.0)
    coarse, fine = np.floor(v / 256.0), np.mod(v, 256.0)
    exrio.write_png(os.path.join(OUT, "room_depth16.png"), np.stack([coarse / 255.0, fine / 255.0, np.zeros_like(coarse)], axis=2).astype(np.float32))
    with open(os.path.join(OUT, "depth16.json"), "w") as fh:
        json.dump({"near": near, "far": far, "size": [int(d.shape[1]), int(d.shape[0])]}, fh)
    print("depth: from", round(near, 3), "to", round(far, 3), "m from the camera, at", d.shape[1], "x", d.shape[0], flush=True)
    if ONLY_DEPTH:
        sys.exit(0)

# ------------------------------------------------------------------ where the balls hang
ROOM = {"x0": 0.12, "x1": 4.88, "z0": 0.13, "z1": 4.47}
DOOR = MANIFEST["door"]
XS = [0.3 + 0.4 * i for i in range(13)]  # to 5.1: the last column stands in the doorway
ZS = [0.3 + 0.4 * i for i in range(11)]
YS = [0.12, 0.5, 0.9, 1.3, 1.7]
R = 0.022
lamp = scene.objects["lamp"]
lamp_b = lamp.matrix_world.translation.copy()
shade = scene.objects["lamp-shade"]
lamp_parts = set()


def box_of(o):
    c = [o.matrix_world @ Vector(v) for v in o.bound_box]
    return Vector((min(p.x for p in c), min(p.y for p in c), min(p.z for p in c))), Vector((max(p.x for p in c), max(p.y for p in c), max(p.z for p in c)))


deps = bpy.context.evaluated_depsgraph_get()
verts, faces = [], []
for o in scene.objects:
    if o.type != "MESH" or o.get("person") or o.name == "haze" or o.hide_render:
        continue
    lo, hi = box_of(o)
    if hi.x < -0.35 or lo.x > 5.7 or -lo.y < -0.4 or -hi.y > 4.8 or hi.z < -0.05 or lo.z > 2.7:
        continue
    centre = (lo + hi) / 2
    if abs(centre.x - lamp_b.x) < 0.35 and abs(centre.y - lamp_b.y) < 0.35 and hi.z > 0.3:
        lamp_parts.add(o.name)
        continue
    m = bpy.data.meshes.new_from_object(o.evaluated_get(deps))
    m.transform(o.matrix_world)
    base = len(verts)
    verts.extend(v.co.copy() for v in m.vertices)
    faces.extend(tuple(base + i for i in p.vertices) for p in m.polygons)
    bpy.data.meshes.remove(m)
tree = BVHTree.FromPolygons(verts, faces)
print("room for the balls:", len(faces), "faces; the lamp's own parts:", sorted(lamp_parts), flush=True)

DIRS = [Vector(d).normalized() for d in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1), (1, 1, 1), (1, 1, -1), (1, -1, 1), (1, -1, -1), (-1, 1, 1), (-1, 1, -1), (-1, -1, 1), (-1, -1, -1))]
shape = (len(YS), len(ZS), len(XS))
valid = np.zeros(shape, dtype=bool)
points = {}
for iy, y in enumerate(YS):
    for iz, z in enumerate(ZS):
        for ix, x in enumerate(XS):
            inside = ROOM["x0"] <= x <= ROOM["x1"] and ROOM["z0"] <= z <= ROOM["z1"]
            doorway = x > ROOM["x1"] and DOOR["az"] - 0.1 <= z <= DOOR["bz"] + 0.1
            if not (inside or doorway):
                continue
            p = plib.b(x, y, z)
            shut = sum(1 for d in DIRS if tree.ray_cast(p, d, 0.22)[0] is not None)
            # (in a chair's seat, in the bookcase: nothing she can be in, and no light to measure)
            if shut >= 10 or tree.find_nearest(p)[3] < R * 1.3:
                continue
            valid[iy, iz, ix] = True
            points[(iy, iz, ix)] = p
print("balls:", len(points), "of", valid.size, flush=True)

# ------------------------------------------------------------------ the balls and the cameras
VIEWS = {"a": (0.62, 0.71, -0.33), "b": (-0.66, 0.58, -0.47), "c": (0.31, -0.55, -0.78), "d": (-0.52, -0.69, 0.5), "e": (0.2, 0.3, 0.93)}
RES = 3072
keys = sorted(points)
centre_all = sum((points[k] for k in keys), Vector()) / len(keys)


def basis(d):
    """A camera looking along d: its right and its up."""
    q = Vector(d).normalized().to_track_quat("-Z", "Y")
    return q, q @ Vector((1, 0, 0)), q @ Vector((0, 1, 0))


def best_views():
    """Each camera turned a little, to the turn at which the fewest balls stand before one another."""
    out = {}
    rnd = np.random.default_rng(4)
    P = np.array([list(points[k]) for k in keys])
    for name, d0 in VIEWS.items():
        best = None
        for trial in range(60):
            d = Vector(d0) + Vector(rnd.normal(0, 0.06, 3)) * (trial > 0)
            d.normalize()
            _, right, up = basis(d)
            uv = np.stack([P @ np.array(right), P @ np.array(up)], axis=1)
            order = np.argsort(uv[:, 0])
            hidden = 0
            for a in range(len(order)):
                i = order[a]
                for b_ in range(a + 1, len(order)):
                    j = order[b_]
                    if uv[j, 0] - uv[i, 0] > 2.6 * R:
                        break
                    if abs(uv[j, 1] - uv[i, 1]) < 2.6 * R:
                        hidden += 1
            if best is None or hidden < best[0]:
                best = (hidden, d)
            if hidden == 0:
                break
        out[name] = best[1]
        print("view", name, "balls before one another:", best[0], flush=True)
    return out


views_path = os.path.join(RENDERS, "views.json")
if ONLY_FIT and os.path.exists(views_path):
    with open(views_path) as fh:
        view_dirs = {k: Vector(v) for k, v in json.load(fh).items()}
else:
    view_dirs = best_views()
    with open(views_path, "w") as fh:
        json.dump({k: list(v) for k, v in view_dirs.items()}, fh)

P = np.array([list(points[k]) for k in keys])
extent = 0.0
for d in view_dirs.values():
    _, right, up = basis(d)
    for axis in (right, up):
        s = (P - np.array(centre_all)) @ np.array(axis)
        extent = max(extent, float(np.abs(s).max()))
SCALE = 2 * (extent + 0.12)
PPM = RES / SCALE
print("cameras:", round(SCALE, 2), "m across,", round(PPM), "pixels a metre: a ball is", round(2 * R * PPM, 1), "pixels wide", flush=True)

if not ONLY_FIT:
    import bmesh

    bm = bmesh.new()
    for k in keys:
        made = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=10, radius=R)
        bmesh.ops.translate(bm, verts=made["verts"], vec=points[k])
    mesh = bpy.data.meshes.new("probes")
    bm.to_mesh(mesh)
    bm.free()
    for p in mesh.polygons:
        p.use_smooth = True
    balls = bpy.data.objects.new("probes", mesh)
    scene.collection.objects.link(balls)
    white = bpy.data.materials.new("probe_white")
    white.use_nodes = True
    nt = white.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    dif = nt.nodes.new("ShaderNodeBsdfDiffuse")
    dif.inputs["Color"].default_value = (0.8, 0.8, 0.8, 1.0)
    nt.links.new(dif.outputs[0], out_n.inputs["Surface"])
    mesh.materials.append(white)
    balls.visible_diffuse = False
    balls.visible_glossy = False
    balls.visible_transmission = False
    balls.visible_volume_scatter = False
    balls.visible_shadow = False
    for o in scene.objects:
        if o is not balls and o.type in ("MESH", "CURVES", "VOLUME"):
            o.visible_camera = False
    cam_data = bpy.data.cameras.new("probe_cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = SCALE
    cam_data.clip_start = 0.1
    cam_data.clip_end = 100.0
    cam = bpy.data.objects.new("probe_cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x = scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    scene.render.use_border = False
    for name, d in view_dirs.items():
        q, _, _ = basis(d)
        cam.rotation_mode = "QUATERNION"
        cam.rotation_quaternion = q
        cam.location = centre_all - Vector(d).normalized() * 30.0
        for kind in ("all", "straight"):
            target = os.path.join(RENDERS, f"probes_{name}_{kind}.exr")
            if os.path.exists(target) and "fresh" not in argv:
                continue
            plib.cycles(scene, 384 if kind == "all" else 256, 0.01)
            scene.cycles.use_denoising = False
            scene.cycles.adaptive_min_samples = 128
            if kind == "straight":
                scene.cycles.max_bounces = 0
                scene.cycles.diffuse_bounces = 0
                scene.cycles.glossy_bounces = 0
                scene.cycles.volume_bounces = 0
            render(f"probes_{name}_{kind}", GROUPS)

# ------------------------------------------------------------------ the measurement
ALBEDO = 0.8
samples = {k: {"n": [], "all": [], "straight": []} for k in keys}
for name, d in view_dirs.items():
    d = Vector(d).normalized()
    _, right, up = basis(d)
    A = exrio.read_layers(os.path.join(RENDERS, f"probes_{name}_all.exr"))
    B = exrio.read_layers(os.path.join(RENDERS, f"probes_{name}_straight.exr"))
    alpha = A["alpha"][:, :, 0]
    uv = np.stack([(P - np.array(centre_all)) @ np.array(right), (P - np.array(centre_all)) @ np.array(up)], axis=1)
    along = P @ np.array(d)
    px = RES / 2 + uv[:, 0] * PPM
    py = RES / 2 - uv[:, 1] * PPM
    rp = R * PPM
    used = 0
    for i, k in enumerate(keys):
        # (A ball with another before it, or behind it, in this view is left to the other views.)
        near = (np.abs(px - px[i]) < 2.3 * rp) & (np.abs(py - py[i]) < 2.3 * rp)
        if near.sum() > 1:
            continue
        x0, x1 = int(math.floor(px[i] - rp)), int(math.ceil(px[i] + rp)) + 1
        y0, y1 = int(math.floor(py[i] - rp)), int(math.ceil(py[i] + rp)) + 1
        if x0 < 0 or y0 < 0 or x1 > RES or y1 > RES:
            continue
        yy, xx = np.mgrid[y0:y1, x0:x1]
        dx = (xx + 0.5 - px[i]) / rp
        dy = -(yy + 0.5 - py[i]) / rp
        rr = dx * dx + dy * dy
        keep = (rr < 0.72) & (alpha[y0:y1, x0:x1] > 0.995)
        if keep.sum() < 20:
            continue
        dz = np.sqrt(1.0 - rr[keep])
        n = dx[keep][:, None] * np.array(right) + dy[keep][:, None] * np.array(up) - dz[:, None] * np.array(d)
        samples[k]["n"].append(n)
        samples[k]["all"].append(np.concatenate([A[g][y0:y1, x0:x1, :3][keep] for g in GROUPS], axis=1))
        samples[k]["straight"].append(np.concatenate([B[g][y0:y1, x0:x1, :3][keep] for g in GROUPS], axis=1))
        used += 1
    print("view", name, "balls read:", used, flush=True)


def sh_basis(n):
    """Nine functions of a direction (the game's axes: x, y up, z toward the camera)."""
    x, y, z = n[:, 0], n[:, 1], n[:, 2]
    return np.stack([np.ones_like(x), x, y, z, x * y, y * z, z * x, x * x - z * z, 3 * y * y - 1], axis=1)


lamp_g = np.array([lamp_b.x, lamp_b.z, -lamp_b.y])
# The television as a light: its glass, as six points (the game's axes), facing +z.
_tv = scene.objects["tv_light"]
TV_B = _tv.matrix_world.translation.copy()
TV_C = np.array([TV_B.x, TV_B.z, -TV_B.y])
TV_W, TV_H = float(_tv.data.size), float(_tv.data.size_y)
TV_AREA = TV_W * TV_H
TV_PTS = [TV_C + np.array([(ix - 1) * TV_W / 3.0, (iy - 0.5) * TV_H / 2.0, 0.0]) for ix in range(3) for iy in range(2)]
tv_rows = []
slo, shi = box_of(shade)
shade_pts = [lamp_b, Vector((lamp_b.x, lamp_b.y, slo.z + 0.02)), Vector((lamp_b.x, lamp_b.y, shi.z - 0.02)), Vector((slo.x + 0.03, lamp_b.y, (slo.z + shi.z) / 2)), Vector((shi.x - 0.03, lamp_b.y, (slo.z + shi.z) / 2)), Vector((lamp_b.x, slo.y + 0.03, (slo.z + shi.z) / 2)), Vector((lamp_b.x, shi.y - 0.03, (slo.z + shi.z) / 2))]
# Fourteen sides: along each axis both ways, and toward each corner (the game's axes: x, y up, z toward the camera).
SIDES = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)] + [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], dtype=np.float64)
SIDES /= np.linalg.norm(SIDES, axis=1, keepdims=True)
coef = np.zeros(shape + (3, 14, 3), dtype=np.float64)  # height, depth, across; group (lamp after a bounce, tv, rest); side; colour
got = np.zeros(shape + (3, 14), dtype=bool)  # height, depth, across; group (lamp after a bounce, tv, rest); nine; colour
have = np.zeros(shape, dtype=bool)
direct = []  # for the lamp's own shape: angle from straight down, strength at a metre, clear sight or not
for k in keys:
    s = samples[k]
    if not s["n"]:
        continue
    n_b = np.concatenate(s["n"])
    n = np.stack([n_b[:, 0], n_b[:, 2], -n_b[:, 1]], axis=1)
    a = np.concatenate(s["all"]) * math.pi / ALBEDO  # what falls on a surface facing n, by group
    st = np.concatenate(s["straight"]) * math.pi / ALBEDO
    if len(n) < 150:
        continue
    # The pictures have grain, and a dim light's has most. Each ball is looked at from fourteen sides (what
    # faces each side, averaged: several hundred points of the pictures each). Those fourteen colours are what is
    # kept: a surface is lit by the sides it faces, by how squarely it faces them. (Nine numbers fitted through
    # them were tried first: they dip under nothing on the dark side of a ball, one colour before the others,
    # and the top of her head went red.)
    side = np.argmax(n @ SIDES.T, axis=1)
    # (The television's straight light is taken out of what is kept by side, as the lamp's is: a strong light
    # from one side, kept as fourteen sides, spreads a third of the way round a figure, and she stood before the
    # screen with her back as bright as her front. It is given back as a light: below.)
    targets = [a[:, 0:3] - st[:, 0:3], a[:, 3:6] - st[:, 3:6], a[:, 6:9]]
    for gi, t in enumerate(targets):
        for i in range(len(SIDES)):
            m = side == i
            if m.sum() >= 12:
                coef[k][gi][i] = np.maximum(t[m].mean(axis=0), 0.0)
                got[k][gi][i] = True
    have[k] = True
    # The television's straight light at this ball, by side, against what a bare screen would give there.
    pos_ = np.array([points[k].x, points[k].z, -points[k].y])
    seen_, want_ = np.zeros(3), 0.0
    to_c = TV_C - pos_
    l_c = to_c / np.linalg.norm(to_c)
    for i in range(len(SIDES)):
        m = side == i
        if m.sum() < 12 or SIDES[i] @ l_c < 0.45:
            continue
        g = 0.0
        for q in TV_PTS:
            to = q - pos_
            r2 = float(to @ to)
            l = to / math.sqrt(r2)
            g += max(0.0, float(SIDES[i] @ l)) * max(0.0, float(-l[2])) / r2
        seen_ += np.maximum(st[m, 3:6].mean(axis=0), 0.0)
        want_ += g * TV_AREA / len(TV_PTS)
    if want_ > 1e-5 and pos_[2] > TV_C[2] + 0.25:
        tv_rows.append((k, seen_, want_, tree.ray_cast(points[k], (TV_B - points[k]).normalized(), (TV_B - points[k]).length - 0.05)[0] is None))
    # The lamp's straight light at this ball: its strength where a surface faces the lamp squarely.
    pos = np.array([points[k].x, points[k].z, -points[k].y])
    to = lamp_g - pos
    dist = float(np.linalg.norm(to))
    l = to / dist
    nl = n @ l
    lit = nl > 0.25
    if lit.sum() > 30:
        f = (st[lit, 0:3] * nl[lit, None]).sum(axis=0) / (nl[lit] ** 2).sum()
        clear = all(tree.ray_cast(points[k], (sp - points[k]).normalized(), (sp - points[k]).length - 0.02)[0] is None for sp in shade_pts)
        theta = math.degrees(math.acos(max(-1.0, min(1.0, float(-l[1]) * -1.0))))  # 0 straight below the lamp, 180 above
        direct.append((theta, f * dist * dist, clear, dist))
# (A side of a ball no camera saw enough of takes what the sides beside it have.)
missing = 0
for k in keys:
    if not have[k]:
        continue
    for gi in range(3):
        for i in range(14):
            if not got[k][gi][i]:
                missing += 1
                w = np.maximum(SIDES @ SIDES[i], 0.0) * got[k][gi]
                coef[k][gi][i] = (coef[k][gi] * w[:, None]).sum(axis=0) / max(1e-6, w.sum())
print("balls measured:", int(have.sum()), "| sides not seen and filled from their neighbours:", missing, "of", int(have.sum()) * 42, flush=True)

# Balls that could not hang (in furniture, in the wall) take what their neighbours have, so that the page can
# read between any eight.
filled = have.copy()
for _ in range(12):
    if filled.all():
        break
    nxt = filled.copy()
    new = coef.copy()
    for iy in range(shape[0]):
        for iz in range(shape[1]):
            for ix in range(shape[2]):
                if filled[iy, iz, ix]:
                    continue
                acc, w = 0.0, 0.0
                for dy, dz, dx, wt in ((0, 0, 1, 1), (0, 0, -1, 1), (0, 1, 0, 1), (0, -1, 0, 1), (1, 0, 0, 0.5), (-1, 0, 0, 0.5)):
                    jy, jz, jx = iy + dy, iz + dz, ix + dx
                    if 0 <= jy < shape[0] and 0 <= jz < shape[1] and 0 <= jx < shape[2] and filled[jy, jz, jx]:
                        acc = acc + coef[jy, jz, jx] * wt
                        w += wt
                if w > 0:
                    new[iy, iz, ix] = acc / w
                    nxt[iy, iz, ix] = True
    coef, filled = new, nxt

# The lamp's own shape: strength at a metre by the angle the light leaves it at.
BINS = 24
lut = np.zeros((BINS, 3))
cnt = np.zeros(BINS)
by_bin = [[] for _ in range(BINS)]
for theta, f, clear, dist in direct:
    if clear and dist > 0.45:
        by_bin[min(BINS - 1, int(theta / 180.0 * BINS))].append(f)
for i in range(BINS):
    if by_bin[i]:
        lut[i] = np.median(np.array(by_bin[i]), axis=0)
        cnt[i] = len(by_bin[i])
known = np.where(cnt > 0)[0]
for i in range(BINS):
    if cnt[i] == 0 and len(known):
        j = known[np.abs(known - i).argmin()]
        lut[i] = lut[j]
print("lamp, straight light at a metre by angle (0 is straight down):", flush=True)
for i in range(BINS):
    print(f"  {i * 180 / BINS:5.1f} deg  n={int(cnt[i]):3d}  {lut[i].round(3)}", flush=True)
blocked_share = np.mean([0.0 if c else 1.0 for _, _, c, _ in direct]) if direct else 0
print("balls that do not see the whole lamp:", round(float(blocked_share) * 100), "%", flush=True)

# The screen's brightness (as a light): fitted over the balls that see it whole. Then, for every ball, how much
# of that it gets: what the furniture leaves of the television's straight light there.
clear_rows = [r for r in tv_rows if r[3]]
TV_L0 = sum(r[1] * r[2] for r in clear_rows) / max(1e-9, sum(r[2] * r[2] for r in clear_rows))
tv_see = np.ones(shape, dtype=np.float64)
for k, seen_, want_, _ in tv_rows:
    tv_see[k] = float(np.clip((seen_ @ np.array([0.2126, 0.7152, 0.0722])) / max(1e-9, (TV_L0 @ np.array([0.2126, 0.7152, 0.0722])) * want_), 0.0, 1.0))
# (a ball that could not hang, or is beside or behind the glass: as its neighbours)
known_see = np.zeros(shape, dtype=bool)
for k, *_ in tv_rows:
    known_see[k] = True
for _ in range(14):
    if known_see.all():
        break
    nxt, new = known_see.copy(), tv_see.copy()
    for iy in range(shape[0]):
        for iz in range(shape[1]):
            for ix in range(shape[2]):
                if known_see[iy, iz, ix]:
                    continue
                vals = [tv_see[jy, jz, jx] for jy, jz, jx in ((iy, iz, ix + 1), (iy, iz, ix - 1), (iy, iz + 1, ix), (iy, iz - 1, ix), (iy + 1, iz, ix), (iy - 1, iz, ix)) if 0 <= jy < shape[0] and 0 <= jz < shape[1] and 0 <= jx < shape[2] and known_see[jy, jz, jx]]
                if vals:
                    new[iy, iz, ix] = sum(vals) / len(vals)
                    nxt[iy, iz, ix] = True
    known_see, tv_see = nxt, new
print("television, as a light: brightness", TV_L0.round(3), "from", len(clear_rows), "balls that see it whole; balls that get under half of it:", int((tv_see < 0.5).sum()), "of", tv_see.size, flush=True)

# The television's light was measured as the scene has it; the film gives it each shot's own colour and
# strength (04-render.py, `film`). What each shot's light is, against the light that was measured.
tv_light = scene.objects["tv_light"]
measured = np.array(tv_light.data.color) * tv_light.data.energy
TV_WATTS = float(os.environ.get("PROOF_TV", "34"))
lum = lambda c: float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])
means = {}
for shot in "abc":
    img = bpy.data.images.load(os.path.join(plib.SRC, "film", f"film_{shot}_graded.png"), check_existing=True)
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    means[shot] = px.reshape(-1, 4)[:, :3].mean(axis=0)
tv_shots = []
for shot in "abc":
    mean = means[shot]
    colour = mean / max(mean.max(), 1e-4)
    energy = TV_WATTS * lum(mean) / lum(means["a"]) * lum(means["a"] / max(means["a"].max(), 1e-4)) / max(lum(colour), 1e-4)
    tv_shots.append([float(v) for v in colour * energy / measured])
print("television: each shot's light against the light measured:", [[round(v, 3) for v in t] for t in tv_shots], flush=True)

# How well nine numbers say what was measured: the pictures' own grain taken out by looking at each ball from 26
# sides (the mean of what faces each) and comparing those.
blob = bytearray()
arrays = {}


def put(name, a):
    a = np.ascontiguousarray(a)
    while len(blob) % 4:
        blob.append(0)
    arrays[name] = {"type": str(a.dtype), "offset": len(blob), "count": int(a.size)}
    blob.extend(a.tobytes())


# (Stored as the square root, in two bytes: the light near the lamp is hundreds of times the light in a corner.)
TOP = float(coef.max()) * 1.001
put("sides", np.round(np.sqrt(np.clip(coef / TOP, 0.0, 1.0)) * 65535.0).astype(np.uint16))
put("lut", lut.astype(np.float32))
put("tvsee", np.round(tv_see * 255).astype(np.uint8))
with open(os.path.join(OUT, "probes.bin"), "wb") as fh:
    fh.write(blob)
with open(os.path.join(OUT, "probes.json"), "w") as fh:
    json.dump(
        {
            "arrays": arrays,
            "xs": XS,
            "ys": YS,
            "zs": ZS,
            "groups": ["lamp after a bounce", "tv after a bounce", "rest"],
            "order": "height, depth (z), across (x); group; side; colour",
            "sides": [[float(v) for v in d] for d in SIDES],
            "top": TOP,
            "measured": int(have.sum()),
            "lut": {"bins": BINS, "of": "strength at one metre by angle from straight down, degrees 0 to 180"},
            "lamp": [float(v) for v in lamp_g],
            "tvShots": tv_shots,
            "tv": {"brightness": [float(v) for v in TV_L0], "points": [[float(v) for v in q] for q in TV_PTS], "area": TV_AREA},
        },
        fh,
        indent=1,
    )
print("wrote probes.json and probes.bin:", round(len(blob) / 1024), "KB", flush=True)
