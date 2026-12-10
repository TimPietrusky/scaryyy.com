"""Step 26 of the proof: her hair made again by AnyHair (the default since; step 8's behind ?hair=old). No window.

    assets-src/tools/blender-5.3/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/proof/26-hair-next.py -- [groom] [bake]

Needs Blender 5.3 (assets-src/tools/blender-5.3/, not the system's 5.2) and the AnyHair add-on, v1.0.0, Apache-2.0
(assets-src/tools/anyhair-1.0.0/pkg/any_hair: the release's zip as it is, imported as a package; nothing is installed
into Blender's own settings). Neither is part of the game; both are in .gitignore.

  * groom: her hair as the page has it (the hair part of her body in assets-src/proof/live/live.json, the shell
    that her parting opens) is handed to AnyHair as the hair mesh; it grows strands through it with a centre
    parting and flyaways. The strands, as the Geometry Nodes finish leaves them (children and flyaways included),
    go to assets-src/proof/hair-next/groom.npz; the Blender file to hair-next/groom.blend.
  * bake: the strands made into ribbons by the same rules as step 8's (one strip a ribbon, turned to the camera by
    the page; loose ones narrow; the same parameters, the same bones), as many ribbons and points as step 8 made
    or fewer, to assets-src/proof/hair-next/hair.json and hair.bin. `25-shrink.mjs body triangles hair` packs them into her body
    (proof/assets/live/live.js); 26-hair-pack.mjs keeps step 8's in proof/assets/live/hair_old.js for ?hair=old.
Everything here is in her own space as the page has it (+Y up, she faces +Z); Blender's is (x, -z, y).
"""
import json
import math
import os
import random
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets-src", "proof", "live")
OUT = os.path.join(ROOT, "assets-src", "proof", "hair-next")
os.makedirs(OUT, exist_ok=True)
argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
want = lambda s: not argv or s in argv
if bpy.app.version < (5, 3, 0):
    raise SystemExit(f"26-hair-next: needs Blender 5.3 or later, this is {bpy.app.version_string}")

L = json.load(open(os.path.join(SRC, "live.json")))
BIN = open(os.path.join(SRC, "live.bin"), "rb").read()
DT = {"uint16": np.uint16, "int8": np.int8, "uint8": np.uint8, "float32": np.float32, "uint32": np.uint32}


def arr(name):
    a = L["arrays"][name]
    return np.frombuffer(BIN, dtype=DT[a["type"]], count=a["count"], offset=a["offset"]).reshape(-1, a["comps"])


lo, hi = np.array(L["box"]["lo"]), np.array(L["box"]["hi"])
b_pos = lo + (hi - lo) * arr("pos").astype(np.float64) / 65535.0
b_kind = arr("shade")[:, 1]
b_uv = arr("uv").astype(np.float64) / 65535.0
b_tri = arr("index").reshape(-1, 3).astype(np.int64)
BONE = {n: i for i, n in enumerate(L["bones"])}
to_b = lambda p: (p[0], -p[2], p[1])  # her space to Blender's
from_b = lambda a: np.stack([a[..., 0], a[..., 2], -a[..., 1]], axis=-1)

# ------------------------------------------------------------------ groom
if want("groom"):
    sys.path.insert(0, os.path.join(ROOT, "assets-src", "tools", "anyhair-1.0.0", "pkg"))
    import any_hair  # noqa: E402
    from any_hair.core import generate_volumetric_groom  # noqa: E402
    from any_hair.core.types import GroomConfig  # noqa: E402

    any_hair.register()  # (its scene settings; the groom's finish modifier reads nothing from them)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    hair_tri = b_tri[(b_kind[b_tri] == L["kinds"]["hair"]).all(axis=1)]
    used = np.unique(hair_tri)
    remap = -np.ones(len(b_pos), dtype=np.int64)
    remap[used] = np.arange(len(used))
    me = bpy.data.meshes.new("her_hair_shell")
    me.from_pydata([to_b(p) for p in b_pos[used]], [], [tuple(t) for t in remap[hair_tri]])
    uvl = me.uv_layers.new(name="UVMap")
    loops_v = np.empty(len(me.loops), dtype=np.int64)
    me.loops.foreach_get("vertex_index", loops_v)
    uv_used = b_uv[used]
    uvl.data.foreach_set("uv", np.stack([uv_used[loops_v, 0], 1.0 - uv_used[loops_v, 1]], axis=1).astype(np.float32).ravel())
    me.update()
    shell = bpy.data.objects.new("her_hair_shell", me)
    bpy.context.scene.collection.objects.link(shell)
    bpy.context.view_layer.objects.active = shell
    print("26 groom: her hair shell,", len(used), "vertices,", len(hair_tri), "triangles, from", round(float(b_pos[used][:, 1].min()), 3), "to", round(float(b_pos[used][:, 1].max()), 3), "m high")
    cfg = GroomConfig(
        front_axis="NEG_Y",  # (she faces +Z: Blender's -Y)
        parting_mode="CENTER",
        auto_budget=False,
        strand_count=int(os.environ.get("HN_STRANDS", 20000)),
        points_per_strand=int(os.environ.get("HN_POINTS", 24)),
        gn_children=int(os.environ.get("HN_CHILDREN", 2)),
        gn_flyaway_strength=float(os.environ.get("HN_FLY", 0.45)),
        generate_guides=False,
        seed=519201,
    )
    t0 = time.time()
    res = generate_volumetric_groom(context=bpy.context, source_obj=shell, head_obj=None, config=cfg)
    print("26 groom: AnyHair:", res.curve_count, "strands of", res.points_per_curve, "points;", round(time.time() - t0, 1), "s; front", res.detected_front_axis, "; stats", json.dumps({k: v for k, v in res.stats.items() if isinstance(v, (int, float, str))})[:900])
    groom = bpy.data.objects[res.groom_object_name]
    deps = bpy.context.evaluated_depsgraph_get()
    ev = groom.evaluated_get(deps)
    cu = ev.data
    pts = np.empty(len(cu.points) * 3, dtype=np.float32)
    cu.attributes["position"].data.foreach_get("vector", pts)
    pts = pts.reshape(-1, 3)
    mw = np.array(ev.matrix_world)
    pts = pts @ mw[:3, :3].T + mw[:3, 3]
    offs = np.array([c.first_point_index for c in cu.curves] + [len(cu.points)], dtype=np.int64)
    np.savez_compressed(os.path.join(OUT, "groom.npz"), pts=from_b(pts).astype(np.float32), offs=offs)
    print("26 groom: after the finish (children, flyaways):", len(cu.curves), "strands,", len(cu.points), "points ->", os.path.join(OUT, "groom.npz"))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "groom.blend"), compress=True)

# ------------------------------------------------------------------ bake
smooth = lambda x, a, b: np.clip((x - a) / (b - a), 0.0, 1.0) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0.0, 1.0))


def old_ribbons():
    """Step 8's ribbons as live.json has them: [first vertex, end vertex, loose] for each."""
    par = arr("hair_par")
    starts = np.flatnonzero(np.r_[True, par[2::2, 1] <= par[:-2:2, 1]]) * 2
    ends = np.r_[starts[1:], len(par)]
    return [(int(a), int(b), bool(par[a, 2] == 3)) for a, b in zip(starts, ends)]


if want("bake"):
    rng = random.Random(8)
    olds = old_ribbons()
    n_old, loose_old, verts_old = len(olds), sum(o[2] for o in olds), sum(o[1] - o[0] for o in olds)
    mass_old = [o for o in olds if not o[2]]
    mass_verts_old = sum(o[1] - o[0] for o in mass_old)
    d = np.load(os.path.join(OUT, "groom.npz"))
    pts, offs = d["pts"].astype(np.float64), d["offs"]
    b_tree = BVHTree.FromPolygons([Vector(c) for c in b_pos], [tuple(int(i) for i in t) for t in b_tri])

    def outside(q):
        """How far a point is OUT of her (0 inside her hair or her body)."""
        co, no, _, dist = b_tree.find_nearest(Vector(q))
        if co is None:
            return 0.0
        return float(dist) if (Vector(q) - co).dot(no) > 0 else 0.0

    # Loose: a strand whose last half leaves her hair by more than 12 mm (AnyHair's flyaways and halo).
    strands, hairpins = [], 0
    for a, b in zip(offs[:-1], offs[1:]):
        p = pts[a:b]
        if len(p) < 4:
            continue
        seg = np.linalg.norm(np.diff(p, axis=0), axis=1)
        length = float(seg.sum())
        if length < 0.05:
            continue
        # (a strand that turns back on itself within a few centimetres, round her ear, is no ribbon's: left out)
        at20 = np.stack([np.interp(np.linspace(0.0, length, 20), np.r_[0.0, np.cumsum(seg)], p[:, k]) for k in range(3)], axis=1)
        v = np.diff(at20, axis=0)
        v = v / np.maximum(1e-9, np.linalg.norm(v, axis=1))[:, None]
        if float((v[1:] * v[:-1]).sum(axis=1).min()) < 0.5:
            hairpins += 1
            continue
        tail = p[len(p) // 2 :: 3]
        lift = float(np.mean([outside(q) for q in tail]))
        strands.append((p, seg, length, lift > 0.012))
    print("26 bake:", len(strands), "strands of 5 cm or more;", sum(s[3] for s in strands), "loose;", hairpins, "that turn back on themselves left out")

    # AnyHair's flyaways are held to its own "outward allowance" (0.3 mm on her shell): none leaves her hair. Then
    # step 8's loose ribbons (the film's own loose strands) are kept as they are, and AnyHair makes the mass of it.
    keep_loose = not any(s[3] for s in strands)
    # Pick as many as step 8 has, loose and not, spread evenly over her head by their roots (no two within SPACE).
    order = list(range(len(strands)))
    rng.shuffle(order)
    picked, roots = [], {True: [], False: []}
    want_n = {True: 0 if keep_loose else loose_old, False: n_old - loose_old}
    for space in (0.012, 0.008, 0.005, 0.0):
        for i in order:
            p, _, _, loose = strands[i]
            if len(roots[loose]) >= want_n[loose] or i in picked:
                continue
            if space and roots[loose] and np.min(np.linalg.norm(np.array(roots[loose]) - p[0], axis=1)) < space:
                continue
            picked.append(i)
            roots[loose].append(p[0])
    print("26 bake: picked", len(picked), "(", len(roots[True]), "loose ) for step 8's", n_old, "(", loose_old, "loose )")

    # Points along each: by length, the same budget of vertices as step 8's ribbons, or fewer.
    # (by length, and more where a strand turns: no turn between two segments over 35 degrees if 20 points do it;
    # AnyHair's strands turn smoothly, but a few points along one that goes round her crown make a kink)
    # (AnyHair grows its strands in the volume of the hair mesh, a little under its surface: under her shell they are
    # not seen, and where her shell has an edge, over her face, the edge is all that shows. So each point is laid at
    # least LIFT out of her, along the surface's normal, where step 8's strands lay: 3.5 mm out, in the middle.)
    LIFT = 0.003

    def lifted(line):
        move = np.zeros_like(line)
        for k_, q in enumerate(line):
            co, no, _, dist = b_tree.find_nearest(Vector(q))
            if co is None:
                continue
            d_ = dist if (Vector(q) - co).dot(no) > 0 else -dist
            if d_ < LIFT:
                move[k_] = np.array(co) + np.array(no) * LIFT - q
        # (the move smoothed along the strand: the nearest point of her jumps from place to place, and a ribbon
        # that followed each jump would kink)
        for _ in range(4):
            m_ = move.copy()
            m_[1:-1] = 0.25 * move[:-2] + 0.5 * move[1:-1] + 0.25 * move[2:]
            m_[-1] = 0.5 * move[-2] + 0.5 * move[-1]
            move = m_
        return line + move

    def resample(p, seg, length, n):
        run_at = np.r_[0.0, np.cumsum(seg)]
        want_at = np.linspace(0.0, length, n)
        return lifted(np.stack([np.interp(want_at, run_at, p[:, k]) for k in range(3)], axis=1))

    def worst_turn(line):
        v = np.diff(line, axis=0)
        v = v / np.maximum(1e-9, np.linalg.norm(v, axis=1))[:, None]
        return float((v[1:] * v[:-1]).sum(axis=1).min()) if len(v) > 1 else 1.0

    budget = (mass_verts_old if keep_loose else verts_old) // 2
    total_len = sum(strands[i][2] for i in picked)
    per_m = (budget - 2 * len(picked)) / total_len
    for _ in range(60):
        lines = {}
        for i in picked:
            p, seg, length, loose = strands[i]
            n = int(max(3, min(14, math.floor(length * per_m) + 2)))
            line = resample(p, seg, length, n)
            while worst_turn(line) < math.cos(math.radians(35)) and n < 20:
                n += 1
                line = resample(p, seg, length, n)
            lines[i] = line
        if sum(len(l) for l in lines.values()) <= budget:
            break
        per_m *= 0.95
    print("26 bake: points:", sum(len(l) for l in lines.values()), "of a budget of", budget, "; turns over 35 degrees left:", sum(worst_turn(l) < math.cos(math.radians(35)) for l in lines.values()))
    cards = {"pos": [], "tan": [], "nor": [], "par": [], "joints": [], "weights": [], "idx": []}
    n_loose = 0
    for i in picked:
        p, seg, length, loose = strands[i]
        line = lines[i]
        strip = 3 if loose else rng.randrange(3)
        width = 0.0045 if loose else rng.uniform(0.012, 0.02)
        flip = rng.random() < 0.5
        base = len(cards["pos"])
        run = 0.0
        for j, q in enumerate(line):
            a_, b_ = line[max(0, j - 1)], line[min(len(line) - 1, j + 1)]
            t = (b_ - a_) / max(1e-6, np.linalg.norm(b_ - a_))
            if j:
                run += float(np.linalg.norm(q - line[j - 1]))
            near = b_tree.find_nearest(Vector(q))
            nn = np.array(near[1]) if near[1] is not None else np.array((0.0, 1.0, 0.0))
            # (as step 8: a strand that has left the hair behind it is lit as the air is: its normal leans out, off her)
            out = np.array((q[0], 0.0, q[2]))
            out = out / max(1e-6, np.linalg.norm(out))
            k_free = min(1.0, (near[3] or 0.0) / 0.03)
            nn = nn * (1 - k_free) + out * k_free
            nn = nn / max(1e-6, np.linalg.norm(nn))
            w_head = 0.35 + 0.65 * float(smooth(np.array([q[1]]), 1.05, 1.3)[0])
            for side in (-1.0, 1.0):
                cards["pos"].append(q)
                cards["tan"].append(t)
                cards["nor"].append(nn)
                taper = 1.0 - 0.45 * (run / max(1e-6, length)) ** 2
                cards["par"].append((side if not flip else -side, run / max(1e-6, length), strip, width * 0.5 * taper, min(1.0, run / 0.55)))
                cards["joints"].append((BONE["head"], BONE["spine_03"], 0, 0))
                cards["weights"].append((round(w_head * 255), 255 - round(w_head * 255), 0, 0))
        for j in range(len(line) - 1):
            a_ = base + j * 2
            cards["idx"] += [a_, a_ + 1, a_ + 2, a_ + 1, a_ + 3, a_ + 2]
        n_loose += int(loose)

    c_pos = np.array(cards["pos"])
    n_new, verts_new = len(picked), len(c_pos)
    o_arr = {k: arr(k) for k in ("hair_pos", "hair_tan", "hair_nor", "hair_par", "hair_joints", "hair_weights")}
    o_idx = arr("hair_index").reshape(-1, 3)
    kept = []
    if keep_loose:
        for a_, b_, loose in olds:
            if loose:
                kept.append((a_, b_))
                n_loose += 1
    if (c_pos < lo).any() or (c_pos > hi).any():
        raise SystemExit(f"26 bake: ribbons leave her box: {c_pos.min(axis=0)} {c_pos.max(axis=0)} (box {lo} {hi})")
    _par = np.array(cards["par"], dtype=np.float64)
    out_arrays = {
        "hair_pos": np.round((c_pos - lo) / (hi - lo) * 65535.0).astype(np.uint16),
        "hair_tan": np.round(np.array(cards["tan"]) * 127).astype(np.int8),
        "hair_nor": np.round(np.array(cards["nor"]) * 127).astype(np.int8),
        "hair_par": np.clip(np.round(np.stack([(_par[:, 0] + 1) * 127.5, _par[:, 1] * 255, _par[:, 2], _par[:, 3] / 0.00005, _par[:, 4] * 255], axis=1)), 0, 255).astype(np.uint8),
        "hair_joints": np.array(cards["joints"], dtype=np.uint8),
        "hair_weights": np.array(cards["weights"], dtype=np.uint8),
    }
    idx = np.array(cards["idx"], dtype=np.int64).reshape(-1, 3)
    for a_, b_ in kept:  # (step 8's loose ribbons, every number as it was)
        base = len(out_arrays["hair_pos"])
        for k in out_arrays:
            out_arrays[k] = np.concatenate([out_arrays[k], o_arr[k][a_:b_]])
        t_ = o_idx[((o_idx >= a_) & (o_idx < b_)).all(axis=1)].astype(np.int64)
        idx = np.concatenate([idx, t_ - a_ + base])
    c_pos = out_arrays["hair_pos"]
    out_arrays["hair_index"] = idx.reshape(-1).astype(np.uint16 if len(c_pos) < 65536 else np.uint32)
    blob, table = bytearray(), {}
    for name, a in out_arrays.items():
        while len(blob) % 4:
            blob.append(0)
        flat = np.ascontiguousarray(a).reshape(-1)
        table[name] = {"type": {np.dtype(np.uint16): "uint16", np.dtype(np.int8): "int8", np.dtype(np.uint8): "uint8", np.dtype(np.uint32): "uint32"}[flat.dtype], "offset": len(blob), "count": int(flat.size), "comps": int(a.shape[1]) if a.ndim > 1 else 1}
        blob += flat.tobytes()
    with open(os.path.join(OUT, "hair.bin.tmp"), "wb") as f:
        f.write(blob)
    os.replace(os.path.join(OUT, "hair.bin.tmp"), os.path.join(OUT, "hair.bin"))
    meta = {"arrays": table, "ribbons": n_new + len(kept), "loose": n_loose, "anyhair": {"ribbons": n_new, "vertices": verts_new}, "kept_from_step_8": {"ribbons": len(kept), "vertices": int(sum(b_ - a_ for a_, b_ in kept))},
            "vertices": len(c_pos), "triangles": len(out_arrays["hair_index"]) // 3,
            "was": {"ribbons": n_old, "loose": loose_old, "vertices": verts_old}, "from": "AnyHair 1.0.0 (Apache-2.0), centre parting, flyaways"}
    with open(os.path.join(OUT, "hair.json.tmp"), "w") as f:
        json.dump(meta, f, indent=1)
    os.replace(os.path.join(OUT, "hair.json.tmp"), os.path.join(OUT, "hair.json"))
    print("26 bake: hair:", n_new + len(kept), "ribbons (", n_new, "AnyHair,", len(kept), "loose kept from step 8 ),", len(c_pos), "vertices,", len(out_arrays["hair_index"]) // 3, "triangles; step 8's:", n_old, "ribbons (", loose_old, "loose ),", verts_old, "vertices,", len(o_idx), "triangles")
