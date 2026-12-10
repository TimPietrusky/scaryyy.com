"""Jo's face: the MPFB head brought to his own character sheet, and its skin painted from it.

His sheet (assets-src/people-trial/jo/upload_front.jpg and upload_right.jpg: the front and right views the game's
Jo was generated from) is the reference. Everything is measured in units of the distance between his eyes, which
needs no guess at how large the pictures are:

  pass 1, proportions   the head's own marks down its middle (under the nose, between the lips, under the chin)
                        are found on the mesh and moved to where the sheet's front view has them below the eye
                        line: his face is longer than the MPFB man's
  pass 2, features      the same marks and the tip of the nose and the chin are moved forward or back to where
                        the sheet's profile has them in front of the eye
  paint                 the sheet's front view is laid on the head from the front and its profile from each
                        side (each where the surface faces that way), into the MPFB skin picture's own layout:
                        his brows, the shadow of his eye sockets, his lips, his stubble as a darkening of the
                        jaw, his sideburns and his hairline are his sheet's. Where no view sees the surface
                        (the crown, the back of the neck) the MPFB skin is kept, brought to his tone.
  hair                  where hair grows is read off the same pictures (dark, above the brows or behind the
                        temple), and off where hair grows on any head for the crown and the back; it is a soft
                        measure, not a line, so the hair thins out to its edge.

The marks' places in the two pictures were read off them by eye, on a grid, to a few pixels.
"""
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# ---- the sheet, in pixels of its 1536 x 1536 pictures
FRONT = {"file": "upload_front.jpg", "eye_r": (744.8, 164.0), "eye_l": (796.0, 163.2), "subnasale": 198.0, "stomion": 216.8, "menton": 268.0}
SIDE = {"file": "upload_right.jpg", "cornea": (830.0, 166.0), "tip": (860.8, 195.2), "subnasale": (844.8, 200.8), "stomion": (841.5, 220.0), "pogonion": (842.0, 250.0), "menton": (828.0, 264.8), "ear": (746.0, 182.0), "back": (668.0, 190.0)}
F_IPD = FRONT["eye_l"][0] - FRONT["eye_r"][0]  # pixels between his eyes, front view
F_EYE = (FRONT["eye_l"][1] + FRONT["eye_r"][1]) / 2
# The profile is a little smaller in its picture than the front view is in its: by the eye-to-chin height in both.
S_IPD = F_IPD * (SIDE["menton"][1] - SIDE["cornea"][1]) / (FRONT["menton"] - F_EYE)
BELOW = {k: (FRONT[k] - F_EYE) / F_IPD for k in ("subnasale", "stomion", "menton")}  # below the eye line, in eye-distances
BELOW["tip"] = (SIDE["tip"][1] - SIDE["cornea"][1]) / S_IPD
BELOW["pogonion"] = (SIDE["pogonion"][1] - SIDE["cornea"][1]) / S_IPD
AHEAD = {k: (SIDE[k][0] - SIDE["cornea"][0]) / S_IPD for k in ("tip", "subnasale", "stomion", "pogonion", "menton")}  # in front of the eye's surface
BACKGROUND = np.array([0.8, 0.8, 0.8], dtype=np.float32)
PASS_1 = 0.65  # how far the first pass takes the face's marks toward the sheet's heights


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def marks(co, weights, eye_co):
    """The head's own landmarks (he stands at rest: facing -y, z up)."""
    mid_x = sum(p.x for p in eye_co) / len(eye_co)
    left = [p for p in eye_co if p.x > mid_x]
    right = [p for p in eye_co if p.x <= mid_x]
    el, er = sum(left, Vector()) / len(left), sum(right, Vector()) / len(right)
    m = {"cx": (el.x + er.x) / 2, "ipd": abs(el.x - er.x), "z_eye": (el.z + er.z) / 2, "y_cornea": min(p.y for p in eye_co), "y_eye": (el.y + er.y) / 2}
    head = [(i, p) for i, p in enumerate(co) if weights[i].get("head", 0) > 0.5]
    # The profile down the middle of his face, top to bottom: in every two millimetres of height, the point of the
    # mesh's middle that stands furthest forward (the mesh has the inside of the mouth and the nostrils on its
    # middle too; they are behind it).
    front_half = [p for _, p in head if abs(p.x - m["cx"]) < 0.008 and p.y < m["y_eye"] + 0.02]
    low_z = min(p.z for p in front_half)
    step = 0.002
    n_bins = int((m["z_eye"] + 0.02 - low_z) / step) + 1
    env = [None] * n_bins
    for p in front_half:
        b_ = int((m["z_eye"] + 0.02 - p.z) / step)
        if 0 <= b_ < n_bins and (env[b_] is None or p.y < env[b_]):
            env[b_] = p.y
    known = [i for i, v in enumerate(env) if v is not None]
    ys = np.interp(np.arange(n_bins), known, [env[i] for i in known])
    # (A slice with no point of the surface in it has only the inside: each takes the furthest forward of itself
    # and its two neighbours.)
    pad = np.pad(ys, 1, mode="edge")
    ys = np.minimum(np.minimum(pad[:-2], pad[1:-1]), pad[2:])
    ys = np.convolve(np.pad(ys, 1, mode="edge"), [0.25, 0.5, 0.25], mode="valid")
    zs = m["z_eye"] + 0.02 - (np.arange(n_bins) + 0.5) * step
    below = (m["z_eye"] - zs) / m["ipd"]  # how far below the eye line, in eye-distances
    ahead = (m["y_cornea"] - ys) / m["ipd"]

    def find(lo, hi, most):
        inside = (below >= lo) & (below <= hi)
        if not inside.any():
            return None
        i = int(np.argmax(np.where(inside, ahead if most else -ahead, -1e9)))
        return i

    # The marks, each looked for where a head has it: the tip of the nose, the upper lip, the dip under the nose
    # between them, the line between the lips just under the upper lip, the chin, and the fold above it.
    tip_i = find(0.4, 0.78, True)
    lip_i = find(below[tip_i] + 0.3, below[tip_i] + 0.6, True)
    sub_i = find(below[tip_i] + 0.1, below[lip_i], False)
    sto_i = find(below[lip_i] + 0.04, below[lip_i] + 0.26, False)
    pog_i = find(below[sto_i] + 0.35, below[sto_i] + 0.75, True)
    for n, i in (("tip", tip_i), ("subnasale", sub_i), ("upper_lip", lip_i), ("stomion", sto_i), ("pogonion", pog_i)):
        m[n] = (float(ys[i]), float(zs[i]))
    if os.environ.get("PROOF_FACE_DEBUG"):
        print("face: profile (below eye:ahead of eye; in eye-distances):", " ".join(f"{b_:.2f}:{a:.2f}" for b_, a in zip(below, ahead) if b_ > 0))
    front = [p for _, p in head if p.y < m["y_eye"] + 0.03 and abs(p.x - m["cx"]) < 0.03]
    low = min(front, key=lambda p: p.z)
    m["menton"] = (low.y, low.z)
    ears = sorted(head, key=lambda ip: -abs(ip[1].x - m["cx"]))[:40]
    m["y_ear"] = sum(p.y for _, p in ears) / len(ears)
    m["z_ear"] = sum(p.z for _, p in ears) / len(ears)
    m["y_back"] = max(p.y for _, p in head)
    m["top"] = max(p.z for _, p in head)
    return m


def report(tag, m):
    below = {k: round((m["z_eye"] - m[k][1]) / m["ipd"], 2) for k in ("tip", "subnasale", "stomion", "pogonion", "menton")}
    ahead = {k: round((m["y_cornea"] - m[k][0]) / m["ipd"], 2) for k in ("tip", "subnasale", "stomion", "pogonion", "menton")}
    print(f"face: {tag}: eyes {m['ipd'] * 1000:.1f} mm apart | below the eye line {below} | ahead of the eye {ahead}")


def sculpt(co, weights, eye_co):
    """Returns the head's points moved to the sheet's proportions (pass 1) and features (pass 2)."""
    co = [p.copy() for p in co]
    m = marks(co, weights, eye_co)
    report("the MPFB head", m)
    print("face: the sheet: below the eye line", {k: round(v, 2) for k, v in BELOW.items()}, "| ahead of the eye", {k: round(v, 2) for k, v in AHEAD.items()})
    ipd = m["ipd"]
    head_w = lambda i: float(smooth(weights[i].get("head", 0), 0.15, 0.7))
    # ---- pass 1: how long his face is, and where on it the nose ends, the mouth is and the chin begins. (Most of
    # the way to the sheet, not all of it: the MPFB man's nose is a centimetre longer than Jo's, and a nose pressed
    # all the way up into that is a nose with no underside. The paint below is laid by the marks wherever they are.)
    keys = ["tip", "subnasale", "stomion", "pogonion", "menton"]
    have = [m["z_eye"]] + [m[k][1] for k in keys]
    want = [m["z_eye"]] + [m[k][1] + PASS_1 * ((m["z_eye"] - BELOW[k] * ipd) - m[k][1]) for k in keys]
    for i, p in enumerate(co):
        w = head_w(i)
        if w <= 0 or p.z >= m["z_eye"]:
            continue
        # (np.interp wants its x rising.)
        dz = float(np.interp(p.z, have[::-1], [b - a for a, b in zip(have, want)][::-1]))
        p.z += max(-0.03, min(0.03, dz)) * w
    m = marks(co, weights, eye_co)
    report("after pass 1 (proportions)", m)
    # ---- pass 2: how far his nose, his lips and his chin stand out
    keys = ["tip", "subnasale", "stomion", "pogonion"]
    zk = [m["z_eye"] + 0.2 * ipd] + [m[k][1] for k in keys] + [m["menton"][1] - 0.015]
    dyk = [0.0] + [(m["y_cornea"] - AHEAD[k] * ipd) - m[k][0] for k in keys] + [0.0]
    dyk = [max(-0.012, min(0.012, v)) for v in dyk]
    wide = [0.02, 0.017, 0.021, 0.03, 0.034, 0.034]
    for i, p in enumerate(co):
        w = head_w(i)
        if w <= 0 or p.z > zk[0] or p.z < zk[-1]:
            continue
        dy = float(np.interp(p.z, zk[::-1], dyk[::-1]))
        s = float(np.interp(p.z, zk[::-1], wide[::-1]))
        side = np.exp(-(((p.x - m["cx"]) / s) ** 2))
        front = float(smooth(m["y_cornea"] + 0.04 - p.y, 0.0, 0.03))
        p.y += dy * side * front * w
    m = marks(co, weights, eye_co)
    report("after pass 2 (features)", m)
    return co, m


def photo(sheet_dir, name):
    img = bpy.data.images.load(os.path.join(sheet_dir, name), check_existing=True)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(h, w, 4)[::-1, :, :3].copy()  # top row first


def sample(pic, u, v):
    """The picture at (u across, v down), between its pixels."""
    h, w = pic.shape[:2]
    u = np.clip(u, 0, w - 1.001)
    v = np.clip(v, 0, h - 1.001)
    x0, y0 = np.floor(u).astype(int), np.floor(v).astype(int)
    fx, fy = (u - x0)[..., None], (v - y0)[..., None]
    return (pic[y0, x0] * (1 - fx) + pic[y0, x0 + 1] * fx) * (1 - fy) + (pic[y0 + 1, x0] * (1 - fx) + pic[y0 + 1, x0 + 1] * fx) * fy


def looks(m, front, side, P, N, seen=None):
    """What the sheet shows at the points P (n x 3, with normals N): its colour, how much to trust it, and how
    much of it is hair. From the front view where the surface faces front, from the profile where it faces a side.
    `seen` (n x 3): whether each point is in plain sight from the front, from his right and from his left (the
    inside of his mouth and his nostrils, and the skin behind his ears, are not, and take nothing from a view
    that cannot see them)."""
    sf = F_IPD / m["ipd"]
    ss = S_IPD / m["ipd"]
    uf = (FRONT["eye_l"][0] + FRONT["eye_r"][0]) / 2 + (P[:, 0] - m["cx"]) * sf
    # (Down the face both pictures are read by his marks: whatever height a mark is at on the head, it takes the
    # row that mark is on in the picture. Above the eyes and under the chin, by the picture's scale.)
    keys = ["tip", "subnasale", "stomion", "pogonion", "menton"]
    zk = np.array([m["z_eye"]] + [m[k][1] for k in keys])
    f_rows = np.array([F_EYE] + [F_EYE + BELOW[k] * F_IPD for k in keys])
    s_rows = np.array([SIDE["cornea"][1], SIDE["tip"][1], SIDE["subnasale"][1], SIDE["stomion"][1], SIDE["pogonion"][1], SIDE["menton"][1]])

    def rows(z, table, scale):
        inside = np.interp(z, zk[::-1], table[::-1])
        return np.where(z > zk[0], table[0] + (zk[0] - z) * scale, np.where(z < zk[-1], table[-1] + (zk[-1] - z) * scale, inside))

    vf = rows(P[:, 2], f_rows, sf)
    # (In the profile, front to back runs by his own marks: the eye's surface, the ear, the back of his head.)
    ahead = m["y_cornea"] - P[:, 1]
    us = np.where(
        ahead >= 0,
        SIDE["cornea"][0] + ahead * ss,
        np.interp(P[:, 1], [m["y_cornea"], m["y_ear"], m["y_back"]], [SIDE["cornea"][0], SIDE["ear"][0], SIDE["back"][0]]),
    )
    vs = rows(P[:, 2], s_rows, ss)
    cf, cs = sample(front, uf, vf), sample(side, us, vs)

    def real(c, below_chin):
        # Not the grey the pictures were taken against, nor (below his chin) the grey of his shirt.
        spread = c.max(axis=1) - c.min(axis=1)
        bg = (np.abs(c - BACKGROUND).max(axis=1) < 0.07) & (spread < 0.05)
        shirt = below_chin & (spread < 0.05)
        return (~(bg | shirt)).astype(np.float32)

    below = P[:, 2] < m["menton"][1] - 0.004
    wf = np.clip(-N[:, 1], 0, 1) ** 3 * real(cf, below)
    ws = np.clip(np.abs(N[:, 0]), 0, 1) ** 3 * real(cs, below)
    if seen is not None:
        wf *= seen[:, 0]
        ws *= np.where(N[:, 0] < 0, seen[:, 1], seen[:, 2])
    # (The front view does not go round the side of his head, nor the profile across his face.)
    wf *= smooth(0.105 - np.abs(P[:, 0] - m["cx"]), 0.0, 0.02)
    total = wf + ws
    colour = (cf * wf[:, None] + cs * ws[:, None]) / np.maximum(total, 1e-5)[:, None]
    lum = colour @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    dark = smooth(0.40 - lum, 0.0, 0.16)
    # Hair, not brow or beard: above his brows from the front; from the side, above the line of his jaw and behind
    # his temple.
    up = (P[:, 2] - m["z_eye"]) / m["ipd"]
    back = (P[:, 1] - m["y_cornea"]) / m["ipd"]
    zone_f = smooth(up, 0.3, 0.42)
    zone_s = smooth(back, 0.5, 0.72) * smooth(up, -1.0, -0.72) + smooth(up, 0.3, 0.42) * smooth(back, 0.0, 0.2)
    zone = (zone_f * wf + np.clip(zone_s, 0, 1) * ws) / np.maximum(total, 1e-5)
    return colour, total, dark * zone


def paint(body, co, weights, m, sheet_dir, base):
    """The MPFB skin picture with his sheet laid on the head. Returns (image, hair measure per point of the mesh)."""
    front, side = photo(sheet_dir, FRONT["file"]), photo(sheet_dir, SIDE["file"])
    me = body.data
    W, H = base.size
    bpx = np.empty(W * H * 4, dtype=np.float32)
    base.pixels.foreach_get(bpx)
    bpx = bpx.reshape(H, W, 4)
    mw3 = body.matrix_world.to_3x3()
    P = np.array([list(p) for p in co], dtype=np.float32)
    Nv = np.array([list((mw3 @ v.normal).normalized()) for v in me.vertices], dtype=np.float32)
    on_head = np.array([w.get("head", 0) + w.get("neck_01", 0) for w in weights], dtype=np.float32)
    # What each point of the head is in plain sight of: a ray from just off it toward each view meets nothing.
    tree = BVHTree.FromPolygons([Vector(p) for p in co], [tuple(pl.vertices) for pl in me.polygons])
    seen_v = np.zeros((len(co), 3), dtype=np.float32)
    for i, p in enumerate(co):
        if on_head[i] < 0.2:
            continue
        n = Vector(Nv[i].tolist())
        for k, d in enumerate((Vector((0, -1, 0)), Vector((-1, 0, 0)), Vector((1, 0, 0)))):
            hit = tree.ray_cast(p + n * 0.0012 + d * 0.0012, d, 0.4)
            seen_v[i, k] = 0.0 if hit[0] is not None else 1.0
    uv = me.uv_layers.active.data
    acc_c = np.zeros((H, W, 3), dtype=np.float32)
    acc_w = np.zeros((H, W), dtype=np.float32)
    covered = np.zeros((H, W), dtype=bool)
    for poly in me.polygons:
        vs = list(poly.vertices)
        if sum(on_head[v] for v in vs) / len(vs) < 0.3:
            continue
        ls = list(poly.loop_indices)
        for k in range(1, len(vs) - 1):
            tri_v = (vs[0], vs[k], vs[k + 1])
            tri_uv = np.array([[uv[ls[0]].uv[0] * W, uv[ls[0]].uv[1] * H], [uv[ls[k]].uv[0] * W, uv[ls[k]].uv[1] * H], [uv[ls[k + 1]].uv[0] * W, uv[ls[k + 1]].uv[1] * H]], dtype=np.float32)
            x0, x1 = int(max(0, np.floor(tri_uv[:, 0].min()) - 1)), int(min(W - 1, np.ceil(tri_uv[:, 0].max()) + 1))
            y0, y1 = int(max(0, np.floor(tri_uv[:, 1].min()) - 1)), int(min(H - 1, np.ceil(tri_uv[:, 1].max()) + 1))
            if x1 < x0 or y1 < y0:
                continue
            xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            a, b_, c = tri_uv
            d = (b_[1] - c[1]) * (a[0] - c[0]) + (c[0] - b_[0]) * (a[1] - c[1])
            if abs(d) < 1e-9:
                continue
            l0 = ((b_[1] - c[1]) * (xs - c[0]) + (c[0] - b_[0]) * (ys - c[1])) / d
            l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
            l2 = 1 - l0 - l1
            inside = (l0 >= -0.06) & (l1 >= -0.06) & (l2 >= -0.06)  # (a little past its edge: no seam is left unpainted)
            if not inside.any():
                continue
            l = np.stack([l0[inside], l1[inside], l2[inside]], axis=1).astype(np.float32)
            pts = l @ P[list(tri_v)]
            nrm = l @ Nv[list(tri_v)]
            nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-6)
            colour, trust, _ = looks(m, front, side, pts, nrm, l @ seen_v[list(tri_v)])
            yy, xx = (ys[inside] - 0.5).astype(int), (xs[inside] - 0.5).astype(int)
            # (Where two faces of the mesh share a place in the picture, the one a view sees better has it.)
            fresh = (~covered[yy, xx]) | (trust > acc_w[yy, xx])
            acc_c[yy[fresh], xx[fresh]] = colour[fresh]
            acc_w[yy[fresh], xx[fresh]] = trust[fresh]
            covered[yy, xx] = True
    # The MPFB skin, brought to his tone: by what the sheet and it each have where the sheet is surest (his cheeks
    # and forehead, seen square on).
    sure = acc_w > 0.6
    lum = acc_c @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    skinlike = sure & (lum > np.percentile(lum[sure], 45))
    tone = np.median(acc_c[skinlike], axis=0) / np.maximum(np.median(bpx[:, :, :3][skinlike], axis=0), 1e-3)
    print("face: painted", int(covered.sum()), "texels of", W, "x", H, "| sure of", int(sure.sum()), "| his tone over the MPFB skin's", [round(float(v), 2) for v in tone])
    out = bpx.copy()
    out[:, :, :3] = np.clip(bpx[:, :, :3] * tone, 0, 1)
    k = np.clip(acc_w / 0.3, 0, 1)[:, :, None]
    out[:, :, :3] = out[:, :, :3] * (1 - k) + acc_c * k
    img = bpy.data.images.new("jo_skin_painted", W, H, alpha=True)
    img.pixels.foreach_set(out.ravel())
    img.pack()
    # ---- where his hair grows, point by point of the mesh
    _, trust, hairy = looks(m, front, side, P, Nv, seen_v)
    hair = np.zeros(len(co), dtype=np.float32)
    chin_z, top = m["menton"][1], m["top"]
    for i, p in enumerate(co):
        if weights[i].get("head", 0) < 0.5:
            continue
        h = float(hairy[i]) if trust[i] > 0.15 else 0.0
        # (Where no view of the sheet sees the head, by where hair grows on any head: the crown and the back, down to
        # the nape, clear of the ears.)
        rel = (p.z - chin_z) / (top - chin_z)
        unseen = 1.0 - float(smooth(trust[i], 0.1, 0.4))
        crown = float(smooth(rel, 0.74, 0.86)) * float(smooth(p.y - m["y_cornea"], 0.045, 0.075))
        back = float(smooth(rel, 0.42, 0.56)) * float(smooth(p.y - m["y_ear"], 0.02, 0.045))
        hair[i] = max(h, max(crown, back) * max(unseen, 0.0), crown if Nv[i][2] > 0.6 else 0.0)
    near = [[] for _ in co]
    for e in me.edges:
        a_, b_ = e.vertices
        near[a_].append(b_)
        near[b_].append(a_)
    for _ in range(2):
        hair = np.array([0.5 * hair[i] + 0.5 * (sum(hair[j] for j in ns) / len(ns)) if ns else hair[i] for i, ns in enumerate(near)], dtype=np.float32)
    # His hair's colour, off the sheet: the darker half of what is surely hair.
    return img, hair
