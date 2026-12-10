"""Step 4 of the proof: the render passes.

    blender -b assets-src/proof/people.blend -P scripts/proof/04-render.py -- <what> [frames]

  what    room      the empty room at 2560x1440, once per light (lamp, tv, rest) in one render, with its depth;
                    then the television alone twice more, showing two other frames of its film
          depth     the room's depth, without the haze (part of `room`)
          empty     the empty room once more without haze, per light: what the people's shadows are measured against
          jo        Jo's two clips (idle, react)
          ghost     the pale woman's sway
          all       all of it, in that order
  frames  optional, for jo or ghost: a comma list of frame numbers, to render only those

Everything is rendered in linear light and kept as EXR in assets-src/proof/renders/. Each render is then
encoded straight away (this file's `encode_*`) into 8-bit pictures in assets-src/proof/frames/, which
scripts/proof/05-pack.mjs makes atlases and web pictures from.

How the people are done, per frame:
  A. the person alone: everything else in the scene is a holdout (it is there, lit, bouncing light onto them and
     hiding what it hides of them, but leaves a hole in the picture). One render gives them lit by each light,
     with one alpha.
  B. their shadow: the person is taken out of the camera's sight but left in the room, and the room is rendered
     again round them, at full size, per light. Added up for the two states the page shows (lamp on, lamp cut:
     the television and the hall are on in both) and divided by the same sums of the room with nobody in it
     (`shadowref`, rendered once with the very same settings), it is how much of the room's light is left
     where they stand in it: the dark under a shoe, the shade they throw across the boards. Kept only where it
     darkens by more than the two renders' own grain differs. (A first version used Cycles' shadow catcher at
     half size and smoothed it; that smoothed away exactly the thin dark line where a foot meets the floor.)
     A seated or standing figure's shadow hardly moves: the idle loop and the pale woman's sway each use one.

Encoding (8 bits a channel, square root of linear light, so darks keep their steps):
  room      lo = min(light * k, 1) with its colour kept, as sqrt;  hi = what is left over, / 32, as sqrt, half size
  people    sqrt(min(light * k, 1)), premultiplied by alpha; the alpha as a picture of its own
  shadows   red: how much of the room's light is left with the lamp on; green: with the lamp cut
The k of each light is in RANGE below and goes into frames/meta.json for the page.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exrio  # noqa: E402
import plib  # noqa: E402
from plib import MANIFEST, ROOT  # noqa: E402

plib.use_motion()

import OpenImageIO as oiio  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :]
what = argv[0] if argv else "all"
only_frames = [int(f) for f in argv[1].split(",")] if len(argv) > 1 and argv[1] else None

scene = bpy.context.scene
plib.cycles(scene)
RENDERS = plib.RENDERS
FRAMES = os.path.join(plib.SRC, "frames")
os.makedirs(RENDERS, exist_ok=True)
os.makedirs(FRAMES, exist_ok=True)
W, H = plib.WIDTH, plib.HEIGHT
LIGHTS = plib.LIGHT_GROUPS
# How each light is scaled before it is stored (see above).
RANGE = {"room": {"lamp": 1.0, "tv": 2.0, "rest": 2.0}, "people": {"lamp": 0.22, "tv": 2.0, "rest": 2.0}}
HI = 32.0
PEOPLE_SCALE = 1.0
SHADOW_SCALE = 1.0
SHADOW_SAMPLES = 192
TV_WATTS = float(os.environ.get("PROOF_TV", "34"))
QUICK = os.environ.get("PROOF_QUICK") == "1"
TIMES = {}
RESUME = os.environ.get("PROOF_RESUME") == "1"
SHADOWS_A_RUN = int(os.environ.get("PROOF_SHADOWS_A_RUN", "0"))
_shadow_count = [0]
rng = np.random.default_rng(3)

people = [o for o in scene.objects if o.get("person")]
room = [o for o in scene.objects if not o.get("person") and o.type in ("MESH", "CURVES")]
haze = scene.objects.get("haze")
tv = scene.objects["tv-screen"]


def show(pid):
    """Which person is in the scene (None: nobody)."""
    for o in people:
        o.hide_render = o.get("person") != pid


def holdout(on):
    for o in room:
        if o is not haze:
            o.is_holdout = on


def open_house(on):
    """The house with its front really gone (and what is over the front of the room): the scene the section and
    the ground are rendered in. Everything but them is a holdout there."""
    for o in scene.objects:
        if o.get("front") or o.get("upper"):
            o.hide_render = on
        if o.get("open_only"):
            o.hide_render = not on
    for o in room:
        if o is not haze and not o.get("section"):
            o.is_holdout = on


FILMS = {"a": "film_a_graded.png", "b": "film_b_graded.png", "c": "film_c_graded.png"}
_film_light = {}


def film(shot):
    """Puts one shot of the film on the television: the picture on its glass, and the colour and strength of the
    light it throws (the picture's own average, so a dark shot lights the room less and a blue one bluer)."""
    img = bpy.data.images.load(os.path.join(plib.SRC, "film", FILMS[shot]), check_existing=True)
    tv.material_slots[0].material.node_tree.nodes["film"].image = img
    if shot not in _film_light:
        px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        _film_light[shot] = px.reshape(-1, 4)[:, :3].mean(axis=0)
    mean = _film_light[shot]
    if "a" not in _film_light:
        film("a")
        return film(shot)
    lum = lambda c: float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])
    light = scene.objects["tv_light"]
    light.data.color = tuple(float(v) for v in mean / max(mean.max(), 1e-4))
    light.data.energy = TV_WATTS * lum(mean) / lum(_film_light["a"]) * lum(_film_light["a"] / max(_film_light["a"].max(), 1e-4)) / max(lum(mean / max(mean.max(), 1e-4)), 1e-4)
    return img


def camera_sees(pid, on):
    for o in people:
        if o.get("person") == pid and o.type in ("MESH", "CURVES"):
            o.visible_camera = on


def render(name, percent, samples, noise, border=None, fixed=False):
    """One render to RENDERS/<name>.exr. `border` is (x0, y0, x1, y1) in pixels of the picture at this percentage, y down.
    `fixed`: every pixel gets every sample (two renders that are to be divided must be sampled alike)."""
    if QUICK and not border:
        # (PROOF_QUICK=1: the full-frame renders at half size and a quarter of the samples, for a look before the real thing.)
        percent, samples = percent // 2, max(48, samples // 4)
    scene.render.resolution_percentage = percent
    scene.cycles.samples = samples
    scene.cycles.adaptive_threshold = noise
    scene.cycles.use_adaptive_sampling = not fixed
    w, h = round(W * percent / 100), round(H * percent / 100)
    if border:
        x0, y0, x1, y1 = border
        scene.render.use_border = True
        scene.render.use_crop_to_border = True
        scene.render.border_min_x = (x0 + 1e-3) / w
        scene.render.border_max_x = (x1 + 1e-3) / w
        scene.render.border_min_y = (h - y1 + 1e-3) / h
        scene.render.border_max_y = (h - y0 + 1e-3) / h
    else:
        scene.render.use_border = False
    plib.outputs(scene, RENDERS, name)
    for stale in [f for f in os.listdir(RENDERS) if f.startswith(name) and f.endswith(".exr")]:
        os.remove(os.path.join(RENDERS, stale))
    t = time.time()
    bpy.ops.render.render(write_still=False)
    took = time.time() - t
    made = [f for f in os.listdir(RENDERS) if f.startswith(name) and f.endswith(".exr")]
    if not made:
        raise RuntimeError(f"no EXR for {name}")
    path = os.path.join(RENDERS, name + ".exr")
    if made[0] != name + ".exr":
        os.replace(os.path.join(RENDERS, made[0]), path)
    TIMES[name] = round(took, 1)
    print(f"rendered {name} in {took:.1f} s", flush=True)
    return path


# ------------------------------------------------------------------ encoding
def dither(a):
    return a + (rng.random(a.shape, dtype=np.float32) - 0.5) / 255.0


def keep_colour(x):
    """x clipped to 1 by its brightest channel: a warm shade stays warm instead of going white."""
    peak = np.maximum(x.max(axis=2, keepdims=True), 1e-6)
    return x * np.minimum(1.0, 1.0 / peak)


def resize(a, w, h):
    src = oiio.ImageBuf(oiio.ImageSpec(a.shape[1], a.shape[0], a.shape[2], oiio.FLOAT))
    src.set_pixels(oiio.ROI(0, a.shape[1], 0, a.shape[0]), np.ascontiguousarray(a, dtype=np.float32))
    dst = oiio.ImageBufAlgo.resize(src, roi=oiio.ROI(0, w, 0, h))
    return np.array(dst.get_pixels(oiio.FLOAT)).reshape(h, w, a.shape[2])


_open = {}


def encode_room(path, tag, lights, open_path=None):
    """The room's light passes, with the section and the ground laid in from the `open` pass (where they are lit)."""
    L = exrio.read_layers(path)
    if open_path:
        O = exrio.read_layers(open_path)
        _open["alpha"] = np.clip(O["alpha"][:, :, :1], 0.0, 1.0)
        for g in LIGHTS:
            _open[g] = np.maximum(O[g][:, :, :3], 0.0)
        _open["tv_mean"] = float(L["tv"][:, :, :3].mean())
    info = {}
    for g in lights:
        x = np.maximum(L[g][:, :, :3], 0.0)
        if _open:
            # (For the television's other shots the section takes the first shot's light on it, scaled: it is next to nothing.)
            k = 1.0 if open_path else float(x.mean()) / max(_open["tv_mean"], 1e-6)
            x = x * (1.0 - _open["alpha"]) + _open[g] * k
        x = x * RANGE["room"][g]
        lo = keep_colour(x)
        hi = x - lo
        name = f"room_{tag}" if len(lights) == 1 else f"room_{g}"
        exrio.write_png(os.path.join(FRAMES, f"{name}_lo.png"), dither(np.sqrt(lo)))
        top = float(hi.max())
        if top > 0.02:
            small = resize(hi, hi.shape[1] // 2, hi.shape[0] // 2)
            exrio.write_png(os.path.join(FRAMES, f"{name}_hi.png"), dither(np.sqrt(np.clip(small / HI, 0, 1))))
        info[name] = {"k": RANGE["room"][g], "hi": top > 0.02, "peak": round(float(x.max()), 2), "mean": [round(float(v), 5) for v in L[g][:, :, :3].mean(axis=(0, 1))]}
    return info


def encode_depth(path):
    """How far each point of the room is from the camera, along its view: 0 the nearest, 1 the farthest, at half size."""
    d = exrio.read_layers(path)["depth"][:, :, 0]
    ok = d < 1e6
    near, far = float(d[ok].min()), float(d[ok].max())
    z = np.where(ok, (d - near) / (far - near), 1.0)[:, :, None].astype(np.float32)
    # Its green channel says where the picture is the cut through the building (the `open` render's own alpha):
    # the page holds that part's exposure still when the eye opens up for the dark room.
    cut = np.zeros_like(z)
    open_exr = os.path.join(RENDERS, "room_open.exr")
    if os.path.exists(open_exr):
        a = np.clip(exrio.read_layers(open_exr)["alpha"][:, :, :1], 0.0, 1.0)
        if a.shape[:2] == z.shape[:2]:
            cut = a.astype(np.float32)
    exrio.write_png(os.path.join(FRAMES, "room_depth.png"), np.concatenate([z, cut, np.zeros_like(z)], axis=2))
    return {"near": near, "far": far}


def encode_person(path, pid, frame, rect):
    """rect: where the render sits in the 75% picture (x0, y0, x1, y1)."""
    L = exrio.read_layers(path)
    alpha = np.clip(L["alpha"][:, :, 0], 0.0, 1.0)
    h, w = alpha.shape
    if (w, h) != (rect[2] - rect[0], rect[3] - rect[1]):
        print("size differs from its border:", (w, h), rect, flush=True)
    ys, xs = np.where(alpha > 0.004)
    if len(xs) == 0:
        return None
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    x0, y0 = x0 - x0 % 2, y0 - y0 % 2
    x1, y1 = min(w, x1 + (x1 - x0) % 2), min(h, y1 + (y1 - y0) % 2)
    a = alpha[y0:y1, x0:x1, None]
    out = {}
    for g in LIGHTS:
        rgb = np.maximum(L[g][y0:y1, x0:x1, :3], 0.0) * RANGE["people"][g]
        # (What the render gives is already multiplied by alpha; it cannot be brighter than its alpha allows.)
        rgb = keep_colour(rgb / np.maximum(a, 1e-4)) * a
        out[g] = np.sqrt(rgb)
    # (The alpha is a picture of its own. A PNG's alpha is "unassociated": written into one, the colours would be
    # divided by it, and what is stored here is already multiplied by it on purpose.)
    for size, tag in ((1.0, ""), (0.5, "_h")):
        for g in LIGHTS + ["alpha"]:
            img = a if g == "alpha" else out[g]
            if size != 1.0:
                # (Shrunk in linear light: undo the square root, shrink, put it back.)
                lin = resize(img if g == "alpha" else img ** 2, max(1, img.shape[1] // 2), max(1, img.shape[0] // 2))
                img = lin if g == "alpha" else np.sqrt(np.clip(lin, 0, 1))
            exrio.write_png(os.path.join(FRAMES, pid, f"{frame:03d}_{g}{tag}.png"), img)
    k = 1.0 / PEOPLE_SCALE
    return {"x": (rect[0] + x0) * k, "y": (rect[1] + y0) * k, "w": (x1 - x0) * k, "h": (y1 - y0) * k, "pw": int(x1 - x0), "ph": int(y1 - y0)}


_ref = None


def shadow_ref():
    """The room with nobody in it, per light, sampled exactly as the shadow renders are."""
    global _ref
    if _ref is None:
        _ref = exrio.read_layers(os.path.join(RENDERS, "shadowref.exr"))
    return _ref


def blur3(a):
    p = np.pad(a, ((1, 1), (1, 1)) + ((0, 0),) * (a.ndim - 2), mode="edge")
    k = [1, 2, 1]
    return sum(p[y : y + a.shape[0], x : x + a.shape[1]] * (k[y] * k[x] / 16.0) for y in range(3) for x in range(3))


def states(L, crop=None):
    """The room's light in the two states the page shows: lamp on, lamp cut."""
    get = (lambda g: np.maximum(L[g][:, :, :3], 0.0)) if crop is None else (lambda g: np.maximum(L[g][crop[1] : crop[3], crop[0] : crop[2], :3], 0.0))
    off = get("tv") + get("rest")
    return get("lamp") + off, off


def encode_shadow(path, pid, frame, rect):
    """rect: where the render sits in the full picture."""
    x0, y0, x1, y1 = rect
    lum = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    layers = exrio.read_layers(path)
    # A shadow render kept from an earlier run (PROOF_RESUME) was cut where the person's outline then put it; if
    # the person has changed since by a hair (it was his hair), that is a pixel or two from where it would be cut
    # now. Where it really lies is found by the room itself: off the person's shadow the render IS the empty room,
    # noise and all, and only at its true place does it agree with it.
    eh, ew = layers["rest"].shape[:2]
    if (eh, ew) != (y1 - y0, x1 - x0) or RESUME:
        ref = shadow_ref()
        mine = (layers["rest"][::3, ::3, :3] + layers["tv"][::3, ::3, :3]) @ lum
        whole = (ref["rest"][:, :, :3] + ref["tv"][:, :, :3]) @ lum
        best = None
        for dy in range(-6, 7):
            for dx in range(-6, 7):
                xa, ya = x0 + dx, y0 + dy
                if xa < 0 or ya < 0 or ya + eh > whole.shape[0] or xa + ew > whole.shape[1]:
                    continue
                d = float(np.median(np.abs(mine - whole[ya : ya + eh : 3, xa : xa + ew : 3])))
                if best is None or d < best[0]:
                    best = (d, xa, ya)
        if best is None:
            return None
        if (best[1], best[2]) != (x0, y0) or (eh, ew) != (y1 - y0, x1 - x0):
            print(f"shadow {pid} {frame}: kept render lies at {best[1]},{best[2]} ({ew}x{eh}), not {x0},{y0} ({x1 - x0}x{y1 - y0})", flush=True)
        x0, y0 = best[1], best[2]
        x1, y1 = x0 + ew, y0 + eh
        rect = (x0, y0, x1, y1)
    with_them = states(layers)
    without = states(shadow_ref(), rect)
    ratio = np.ones((y1 - y0, x1 - x0, 3), dtype=np.float32)
    for i in range(2):
        s = blur3(with_them[i] @ lum)
        e = blur3(without[i] @ lum)
        r = np.clip(s / np.maximum(e, 1e-4), 0.0, 1.0)
        # Two renders of one room never agree to the last few per cent, and less well where it is darkest:
        # only what is plainly a shadow is kept, and it is kept whole.
        grain = 0.035 + 0.12 * np.clip(1.0 - e / 0.004, 0.0, 1.0)
        dark = np.clip(((1.0 - r) - grain) / np.maximum(0.25 - grain, 0.05), 0.0, 1.0)
        dark = dark * dark * (3.0 - 2.0 * dark)
        ratio[:, :, i] = 1.0 - (1.0 - r) * dark
    off = (1.0 - ratio[:, :, :2]).max(axis=2) > 0.04
    # (Stray single texels are not shadows.)
    near = blur3(off.astype(np.float32)) > 0.3
    ys, xs = np.where(off & near)
    if len(xs) == 0:
        return None
    pad = 10
    cx0, cx1, cy0, cy1 = max(0, xs.min() - pad), min(ratio.shape[1], xs.max() + 1 + pad), max(0, ys.min() - pad), min(ratio.shape[0], ys.max() + 1 + pad)
    cx0, cy0 = cx0 - cx0 % 2, cy0 - cy0 % 2
    cx1, cy1 = cx1 - (cx1 - cx0) % 2, cy1 - (cy1 - cy0) % 2
    crop = ratio[cy0:cy1, cx0:cx1]
    # Its border must be exactly "no change", or the edge of the picture would show as a line on the floor.
    hh, ww = crop.shape[:2]
    yy, xx = np.mgrid[0:hh, 0:ww]
    edge = np.minimum(np.minimum(xx, ww - 1 - xx), np.minimum(yy, hh - 1 - yy)).astype(np.float32)
    fade = np.clip(edge / 6.0, 0.0, 1.0)[:, :, None]
    crop = 1.0 + (crop - 1.0) * fade
    exrio.write_png(os.path.join(FRAMES, pid, f"{frame:03d}_shadow.png"), crop)
    exrio.write_png(os.path.join(FRAMES, pid, f"{frame:03d}_shadow_h.png"), resize(crop, max(1, ww // 2), max(1, hh // 2)))
    k = 1.0 / SHADOW_SCALE
    return {"x": (x0 + cx0) * k, "y": (y0 + cy0) * k, "w": (cx1 - cx0) * k, "h": (cy1 - cy0) * k, "pw": int(cx1 - cx0), "ph": int(cy1 - cy0)}


# ------------------------------------------------------------------ what to render
def load_meta():
    path = os.path.join(FRAMES, "meta.json")
    if os.path.exists(path):
        with open(path) as f:
            return json.load(f)
    return {}


def save_meta(meta):
    with open(os.path.join(FRAMES, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)


def set_film(image_path):
    tex = tv.material_slots[0].material.node_tree.nodes["film"]
    if image_path:
        tex.image = bpy.data.images.load(image_path, check_existing=True)


def do_room():
    meta = load_meta()
    show(None)
    holdout(False)
    haze.hide_render = False
    scene.render.use_motion_blur = False
    scene.frame_set(0)
    film("a")
    path = render("room_main", 100, 640, 0.008)
    # The same again with the front of the house really gone: only the section and the ground are taken from it.
    open_house(True)
    open_path = render("room_open", 100, 320, 0.01)
    open_house(False)
    info = encode_room(path, "main", LIGHTS, open_path)
    info["room_tv_a"] = info.pop("room_tv")
    for a, b_ in (("room_tv_lo.png", "room_tv_a_lo.png"), ("room_tv_hi.png", "room_tv_a_hi.png")):
        if os.path.exists(os.path.join(FRAMES, a)):
            os.replace(os.path.join(FRAMES, a), os.path.join(FRAMES, b_))
    # The television alone, showing two other shots of its film: everything else is switched off for it.
    off = [o for o in scene.objects if o.type == "LIGHT" and o.name != "tv_light"]
    for o in off:
        o.hide_render = True
    world_strength = scene.world.node_tree.nodes["Background"].inputs[1].default_value
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
    for shot in ("b", "c"):
        film(shot)
        path = render(f"room_tv_{shot}", 100, 320, 0.012)
        info.update(encode_room(path, f"tv_{shot}", ["tv"]))
    film("a")
    for o in off:
        o.hide_render = False
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = world_strength
    meta["room"] = {**meta.get("room", {}), **info}
    meta["size"] = [W, H]
    meta["hi"] = HI
    meta["range"] = RANGE
    meta["times"] = {**meta.get("times", {}), **TIMES}
    save_meta(meta)


def do_depth():
    """The room's depth, for the page's parallax. Without the haze: a depth pass through a volume is the depth of
    wherever each ray happened to scatter, which is noise."""
    show(None)
    holdout(False)
    haze.hide_render = True
    scene.frame_set(0)
    path = render("room_depth", 50, 8, 0.1)
    meta = load_meta()
    meta.setdefault("room", {})["depth"] = encode_depth(path)
    meta["times"] = {**meta.get("times", {}), **TIMES}
    save_meta(meta)
    haze.hide_render = False


def do_empty():
    """The room with nobody in it, sampled as the shadow renders are (see `encode_shadow`)."""
    show(None)
    holdout(False)
    haze.hide_render = True
    scene.frame_set(0)
    scene.render.use_motion_blur = False
    film("a")
    render("shadowref", int(SHADOW_SCALE * 100), SHADOW_SAMPLES, 0.01, fixed=True)
    meta = load_meta()
    meta["times"] = {**meta.get("times", {}), **TIMES}
    save_meta(meta)


def bounds(pid):
    """The person on screen, as (x0, y0, x1, y1) in full-frame pixels, from where their skin and hair are now."""
    deps = bpy.context.evaluated_depsgraph_get()
    xs, ys = [], []
    for o in people:
        if o.get("person") != pid or o.type != "MESH":
            continue
        ev = o.evaluated_get(deps)
        mw = ev.matrix_world
        me = ev.data
        co = np.empty(len(me.vertices) * 3, dtype=np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)[::7]
        for c in co:
            px, py, _ = plib.to_screen(mw @ Vector(c))
            xs.append(px)
            ys.append(py)
    return min(xs), min(ys), max(xs), max(ys)


def do_person(pid, clips):
    meta = load_meta()
    os.makedirs(os.path.join(FRAMES, pid), exist_ok=True)
    fps = MANIFEST["fps"]
    store = meta.setdefault(pid, {})
    haze.hide_render = True
    show(pid)
    todo = []
    for clip, spec in clips.items():
        f0, f1 = round(spec["from"] * fps), round(spec["to"] * fps)
        # (A loop's last frame is its first again: it is not rendered twice.)
        last = f1 - 1 if clip in ("idle", "sway") else f1
        for f in range(f0, last + 1, spec["step"]):
            if only_frames is None or f in only_frames:
                todo.append((clip, f))
    px_per_m = W / plib.FRAME_W
    # A. the person alone. Every frame sharp, as the room is: with a shutter's blur on him he read as a smeared
    # cut-out against a pin-sharp room, not as a man moving. (Twenty-four held frames a second carry the motion.)
    holdout(True)
    camera_sees(pid, True)
    scene.render.use_motion_blur = False
    film("a")
    rects = {}
    for clip, f in todo:
        scene.frame_set(f)
        bx0, by0, bx1, by1 = bounds(pid)
        rects[f] = (bx0, by0, bx1, by1)
        m = 0.09 * px_per_m  # hair stands out from the skin, and a hand may be between two sampled points
        s = PEOPLE_SCALE
        w, h = round(W * s), round(H * s)
        x0, y0 = max(0, math.floor((bx0 - m) * s)), max(0, math.floor((by0 - m) * s))
        x1, y1 = min(w, math.ceil((bx1 + m) * s)), min(h, math.ceil((by1 + m) * s))
        if x1 - x0 < 8 or y1 - y0 < 8:
            store[str(f)] = {"clip": clip, "sprite": None, "shadow": None}
            continue
        # (PROOF_RESUME=1 picks a stopped run up where it stopped: what is already rendered is not rendered again.)
        if RESUME and str(f) in store and store[str(f)].get("sprite") and os.path.exists(os.path.join(FRAMES, pid, f"{f:03d}_lamp.png")):
            continue
        path = render(f"{pid}_{f:03d}_a", int(s * 100), 192, 0.02, (x0, y0, x1, y1))
        store[str(f)] = {"clip": clip, "sprite": encode_person(path, pid, f, (x0, y0, x1, y1)), "shadow": None}
        meta["times"] = {**meta.get("times", {}), **TIMES}
        save_meta(meta)
    # B. their shadow in the room
    holdout(False)
    camera_sees(pid, False)
    scene.render.use_motion_blur = False
    # (One shadow for a figure that stays where it is.)
    first = {}
    for clip, f in todo:
        first.setdefault(clip, f)
    # (Every frame of the reaction has its own: he is never without his shadow.)
    wanted = [(clip, f) for clip, f in todo if clip == "react" or first[clip] == f]
    for clip, f in wanted:
        if f not in rects or store[str(f)]["sprite"] is None:
            continue
        scene.frame_set(f)
        bx0, by0, bx1, by1 = rects[f]
        s = SHADOW_SCALE
        w, h = round(W * s), round(H * s)
        # A shadow lies away from the lamp and the television, which are at the back: toward the viewer (down
        # the picture, which is not far: the floor is seen nearly edge on) and to either side.
        # (Further on the side away from the lamp, which is where a shadow goes. She stands against the bookcase:
        # her shadow is on it, as high as she is; his falls on the floor and the couch.)
        lamp_px = (MANIFEST["lamp"]["x"] - plib.X0) * px_per_m
        right_of_lamp = (bx0 + bx1) / 2 > lamp_px
        left, right = (0.55, 1.3) if right_of_lamp else (1.3, 0.55)
        top = by0 - 0.12 * px_per_m if pid == "ghost" else by0 + 0.35 * (by1 - by0)
        x0, y0 = max(0, math.floor((bx0 - left * px_per_m) * s)), max(0, math.floor(top * s))
        x1, y1 = min(w, math.ceil((bx1 + right * px_per_m) * s)), min(h, math.ceil((by1 + 0.4 * px_per_m) * s))
        if x1 - x0 < 16 or y1 - y0 < 16:
            continue
        path = os.path.join(RENDERS, f"{pid}_{f:03d}_b.exr")
        if not (RESUME and os.path.exists(path)):
            # (Blender has hung, twice out of three long runs, some forty to fifty-five shadow renders into one
            # process. PROOF_SHADOWS_A_RUN=30 stops a process after that many, with exit code 3; scripts/proof/
            # README.md has the loop that runs it again with PROOF_RESUME=1 until it is done.)
            if SHADOWS_A_RUN and _shadow_count[0] >= SHADOWS_A_RUN:
                save_meta(meta)
                print("stopping after", SHADOWS_A_RUN, "shadow renders: run again with PROOF_RESUME=1", flush=True)
                sys.exit(3)
            _shadow_count[0] += 1
            path = render(f"{pid}_{f:03d}_b", int(s * 100), SHADOW_SAMPLES, 0.01, (x0, y0, x1, y1), fixed=True)
        store[str(f)]["shadow"] = encode_shadow(path, pid, f, (x0, y0, x1, y1))
        save_meta(meta)
    # The frames of a clip whose figure stays put share its first frame's shadow.
    for clip, f in todo:
        if clip != "react" and str(first[clip]) in store and store[str(f)]["sprite"] is not None:
            store[str(f)]["shadow_of"] = first[clip]
    meta["times"] = {**meta.get("times", {}), **TIMES}
    save_meta(meta)
    camera_sees(pid, True)
    show(None)


# ------------------------------------------------------------------ the room again, for the live round
# (`room2`, `lamp`: written to frames2/, beside the film's frames, which stay as they were.)
#
# What changed in the room since the film:
#   * the couch's back has no cord along it (it stood off the sagging cushions as a dark lid);
#   * the television is rendered once, showing an even grey and throwing white light of its usual strength: the
#     page plays a programme on its glass and gives the television's light picture each shot's own colour;
#   * the floor lamp can be kicked over. Two patches of the room are rendered for it, the same rectangle of the
#     picture twice: with the lamp gone (it is in the air, drawn live), and with it lying where it lands. The
#     lamp is off in both (it is only ever kicked when it has been cut), so only the television's light and
#     "everything else" are kept of them, and their depth.
FRAMES2 = os.path.join(plib.SRC, "frames2")
LAMP_NAMES = ("f152_m130", "f154_m132", "f155_m133", "f156_m131", "f158_m135", "f160_m133", "lamp-bulb", "lamp-shade")


def plain_television():
    img = bpy.data.images.get("tv_plain") or bpy.data.images.new("tv_plain", 16, 9)
    img.pixels = [0.5, 0.5, 0.5, 1.0] * (16 * 9)
    tv.material_slots[0].material.node_tree.nodes["film"].image = img
    light = scene.objects["tv_light"]
    light.data.color = (1.0, 1.0, 1.0)
    light.data.energy = TV_WATTS


def mend_couch():
    """The couch's cushions were pressed and sagged point by point (02-scene.py), and its welts and panel borders
    are long strips with a point only at each corner: the cushion tops went down between the corners and the
    welts stayed straight, a wire standing off the top of the back. Their long edges are cut into short ones and
    the new points given the same press and sag."""
    import bmesh

    o = next((x for x in scene.objects if x.type == "MESH" and x.name.endswith("_couch")), None)
    if o is None:
        return
    Mw = o.matrix_world
    inv = Mw.inverted()
    ws = [Mw @ v.co for v in o.data.vertices]
    lo = Vector((min(p.x for p in ws), min(p.y for p in ws), min(p.z for p in ws)))
    hi = Vector((max(p.x for p in ws), max(p.y for p in ws), max(p.z for p in ws)))
    seat_x = MANIFEST["couch"]["x"]
    back_face = lo.y + (hi.y - lo.y) * 0.34
    mid, arm = (lo.x + hi.x) / 2, 0.2

    def given(p):
        side = math.exp(-((p.x - seat_x) / 0.24) ** 2)
        push = Vector((0.0, 0.0, 0.0))
        if p.z > 0.62 and p.y < back_face + 0.12:
            high = min(1.0, max(0.0, (p.z - 0.62) / 0.3))
            push.y -= 0.03 * side * (1 - 0.5 * high)
            push.z -= 0.028 * side * high
        elif 0.3 < p.z <= 0.62 and p.y > back_face - 0.1:
            push.z -= 0.035 * side * math.exp(-((p.y - (back_face + 0.3)) / 0.26) ** 2)
        q = p + push
        if q.z > 0.7 and lo.x + arm < q.x < hi.x - arm:
            span = mid - lo.x - arm
            u = ((q.x - lo.x - arm) % span) / span
            push.z -= 0.016 * math.sin(math.pi * u) ** 2 * min(1.0, (q.z - 0.7) / 0.25)
        return push

    bm = bmesh.new()
    bm.from_mesh(o.data)
    long = [e for e in bm.edges if e.calc_length() > 0.12]
    if not long:
        bm.free()
        return
    was = [(Mw @ e.verts[0].co, Mw @ e.verts[1].co) for e in long]
    old = {v.index for v in bm.verts}
    # (each long edge by its own length, so every piece is about 4 cm)
    by_cuts = {}
    for e in long:
        by_cuts.setdefault(max(1, int(e.calc_length() / 0.04)), []).append(e)
    for cuts, edges in by_cuts.items():
        bmesh.ops.subdivide_edges(bm, edges=[e for e in edges if e.is_valid], cuts=cuts, use_grid_fill=True)
    bm.verts.index_update()
    moved = 0
    for v in bm.verts:
        if v.index in old and v.index < len(ws):
            continue
        p = Mw @ v.co
        best, at = 1e9, None
        for a, b in was:
            ab = b - a
            t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
            d = (a + ab * t - p).length
            if d < best:
                best, at = d, (a, b, t)
        if best > 0.004:
            continue  # (a point of the fill between two cut edges takes what its place gives it)
        a, b, t = at
        v.co = inv @ (p + given(p) - given(a).lerp(given(b), t))
        moved += 1
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    print("couch:", len(long), "long edges cut,", moved, "new points set down on the cushions", flush=True)


def room2_setup():
    global FRAMES
    FRAMES = FRAMES2
    os.makedirs(FRAMES, exist_ok=True)
    show(None)
    holdout(False)
    haze.hide_render = False
    scene.render.use_motion_blur = False
    scene.frame_set(0)
    cord = scene.objects.get("couch_piping")
    if cord:
        cord.hide_render = True
    mend_couch()
    plain_television()


def exact_depth(name, border=None):
    """The depth to the millimetre (two bytes a point), over the whole picture or a part of it."""
    haze.hide_render = True
    path = render(name, 100, 8, 1.0, border)
    haze.hide_render = False
    return exrio.read_layers(path)["depth"][:, :, 0]


def write_depth16(d, near, far, file):
    ok = d < 1e5
    t01 = np.clip(np.where(ok, (d - near) / (far - near), 1.0), 0.0, 1.0)
    v = np.round(t01 * 65535.0)
    exrio.write_png(os.path.join(FRAMES, file), np.stack([np.floor(v / 256.0) / 255.0, np.mod(v, 256.0) / 255.0, np.zeros_like(v)], axis=2).astype(np.float32))


def do_room2():
    room2_setup()
    path = os.path.join(RENDERS, "room2_main.exr")
    open_path = os.path.join(RENDERS, "room2_open.exr")
    if not (RESUME and os.path.exists(path)):
        path = render("room2_main", 100, 640, 0.008)
    if not (RESUME and os.path.exists(open_path)):
        open_house(True)
        open_path = render("room2_open", 100, 320, 0.01)
        open_house(False)
    info = encode_room(path, "main", LIGHTS, open_path)
    # the depth: the film's (half size, for the camera's drift) and the exact one
    haze.hide_render = True
    info["depth"] = encode_depth(render("room2_depth", 50, 8, 0.1))
    haze.hide_render = False
    d = exact_depth("room2_depth16")
    ok = d < 1e5
    near, far = float(d[ok].min()), float(d[ok].max())
    write_depth16(d, near, far, "room_depth16.png")
    meta = {"room": info, "size": [W, H], "hi": HI, "range": RANGE, "depth16": {"near": near, "far": far, "size": [W, H]}, "times": dict(TIMES), "tvLight": {"colour": [1.0, 1.0, 1.0], "watts": TV_WATTS}}
    with open(os.path.join(FRAMES, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)


def lamp_fall():
    """The lamp's parts, the move that lays it down, and the rectangle of the picture its two patches cover."""
    from mathutils import Matrix

    parts = [scene.objects[n] for n in LAMP_NAMES if n in scene.objects]
    # Where it lies. He kicks it from the television's side and it goes over to the right; a kicked lamp turns as
    # it goes, and this one comes down pointing out into the room, in the open boards between the couch's arm
    # and the plant, where it can be seen (lying along the bookcase's foot, its shade was behind the plant's
    # leaves). It rests on the rim of its foot and the widest rim of its shade.
    L = MANIFEST["lamp"]
    foot = Vector((L["x"], -L["z"], 0.0))
    pts = [o.matrix_world @ v.co for o in parts for v in o.data.vertices]
    top = max(p.z for p in pts)
    r_foot = max(math.hypot(p.x - foot.x, p.y - foot.y) for p in pts if p.z < 0.08)
    r_shade = max(math.hypot(p.x - foot.x, p.y - foot.y) for p in pts)
    lean = max(math.atan2(math.hypot(p.x - foot.x, p.y - foot.y) - r_foot, p.z) for p in pts if p.z > 0.5)
    CLEAR = 4.0  # (the plant's leaves begin at x 4.07 in the picture)
    for degrees in range(15, 80):
        way = Vector((math.cos(math.radians(degrees)), -math.sin(math.radians(degrees)), 0.0))
        axis = Vector((0, 0, 1)).cross(way).normalized()
        turn = Matrix.Rotation(math.pi / 2 - lean, 4, axis)
        # (about its foot, and set down on the boards)
        fall = Matrix.Translation(foot) @ turn @ Matrix.Translation(-foot)
        moved = [fall @ p for p in pts]
        fall = Matrix.Translation(Vector((0, 0, -min(p.z for p in moved) + 0.003))) @ fall
        moved = [fall @ p for p in pts]
        if max(p.x for p in moved) <= CLEAR:
            break
    low = sorted(p.z for p in moved if (p - (fall @ foot)).length < r_foot + 0.02)
    print("lamp:", len(parts), "parts; foot rim", round(r_foot, 3), "shade rim", round(r_shade, 3), "tall", round(top, 3), "lean", round(math.degrees(lean), 1), "turned", degrees, "| lying from x", round(min(p.x for p in moved), 2), "to", round(max(p.x for p in moved), 2), "z (toward us)", round(-max(p.y for p in moved), 2), "to", round(-min(p.y for p in moved), 2), "up to", round(max(p.z for p in moved), 2), "foot's low point", round(low[0], 3) if low else None, flush=True)
    # The rectangle of the picture the two patches cover: the lamp standing, the lamp lying, and room round both
    # for their shadows.
    px = [plib.to_screen(p)[:2] for p in pts + moved]
    x0 = max(0, int(min(p[0] for p in px)) - 150)
    x1 = min(W, int(max(p[0] for p in px)) + 110)
    y0 = max(0, int(min(p[1] for p in px)) - 70)
    y1 = min(H, int(max(p[1] for p in px)) + 150)
    x0, y0 = x0 // 2 * 2, y0 // 2 * 2
    x1, y1 = x1 // 2 * 2, y1 // 2 * 2
    return parts, fall, (x0, y0, x1 - x0, y1 - y0), {"foot": foot, "way": way, "top": top, "pts": pts}


def do_lamp():
    room2_setup()
    with open(os.path.join(FRAMES, "meta.json")) as f:
        meta = json.load(f)
    near, far = meta["depth16"]["near"], meta["depth16"]["far"]
    from mathutils import Matrix

    parts, fall, (x0, y0, pw, ph), more = lamp_fall()
    x1, y1 = x0 + pw, y0 + ph
    foot, way, top = more["foot"], more["way"], more["top"]
    lamp_light = scene.objects["lamp"]
    stand = {o.name: o.matrix_world.copy() for o in parts}
    M = 32
    border = (max(0, x0 - M), max(0, y0 - M), min(W, x1 + M), min(H, y1 + M))
    crop = (x0 - border[0], y0 - border[1], x1 - x0, y1 - y0)
    print("lamp: the patch is", x1 - x0, "x", y1 - y0, "at", x0, y0, flush=True)
    lamp_light.hide_render = True
    out = {"rect": [x0, y0, x1 - x0, y1 - y0], "states": {}}
    for state in ("gone", "fallen"):
        for o in parts:
            o.hide_render = state == "gone"
            o.matrix_world = fall @ stand[o.name] if state == "fallen" else stand[o.name]
        bpy.context.view_layer.update()
        path = os.path.join(RENDERS, f"patch_{state}.exr")
        if not (RESUME and os.path.exists(path)):
            path = render(f"patch_{state}", 100, 640, 0.008, border)
        Lr = exrio.read_layers(path)
        cx, cy, cw, ch = crop
        for g in ("tv", "rest"):
            x = np.maximum(Lr[g][cy : cy + ch, cx : cx + cw, :3], 0.0) * RANGE["room"][g]
            exrio.write_png(os.path.join(FRAMES, f"patch_{state}_{g}_lo.png"), dither(np.sqrt(keep_colour(x))))
        d = exact_depth(f"patch_{state}_depth", border)
        write_depth16(d[cy : cy + ch, cx : cx + cw], near, far, f"patch_{state}_depth16.png")
        out["states"][state] = {"peak": {g: round(float(np.maximum(Lr[g][:, :, :3], 0).max() * RANGE["room"][g]), 2) for g in ("tv", "rest")}}
    for o in parts:
        o.hide_render = False
        o.matrix_world = stand[o.name]
    lamp_light.hide_render = False
    # The lamp itself, for the second it is in the air: its parts as they stand (the game's axes), and the move
    # that lays it down.
    G = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
    verts, faces, cols = [], [], []
    for o in parts:
        base = len(verts)
        colour = (0.3, 0.3, 0.3)
        for sl in o.material_slots:
            m = sl.material
            if m and m.use_nodes:
                pn = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
                if pn:
                    colour = tuple(pn.inputs["Base Color"].default_value[:3])
        if o.name == "lamp-shade":
            colour = (0.72, 0.62, 0.47)
        if o.name == "lamp-bulb":
            colour = (0.6, 0.55, 0.5)
        mw = G @ o.matrix_world
        n3 = mw.to_3x3().inverted().transposed()
        for v in o.data.vertices:
            verts.append(list(mw @ v.co) + list((n3 @ v.normal).normalized()))
            cols.append(colour)
        for p_ in o.data.polygons:
            vs = [base + i for i in p_.vertices]
            for k in range(1, len(vs) - 1):
                faces.append((vs[0], vs[k], vs[k + 1]))
    Gf = G @ fall @ G.inverted()
    out["lamp"] = {"fall": [Gf[r][c] for r in range(4) for c in range(4)], "foot": [foot.x, 0.0, -foot.y], "way": [way.x, 0.0, -way.y], "tall": top, "vertices": len(verts), "triangles": len(faces)}
    blob = np.concatenate([np.array(verts, dtype=np.float32).reshape(-1), np.array(cols, dtype=np.float32).reshape(-1)]).tobytes() + np.array(faces, dtype=np.uint16).tobytes()
    with open(os.path.join(FRAMES, "lamp.bin"), "wb") as f:
        f.write(blob)
    meta["lamp"] = out
    meta["times"] = {**meta.get("times", {}), **TIMES}
    with open(os.path.join(FRAMES, "meta.json"), "w") as f:
        json.dump(meta, f, indent=1)


def do_look():
    """A quick look before the long renders: the top of the couch, and the lamp lying where it falls (lit by its
    own light as it stood, only so that it can be seen)."""
    room2_setup()
    out = os.path.join(ROOT, "assets-src", "proof", "scratch")
    path = render("look_sofa", 100, 96, 0.02, (680, 740, 1440, 1040))
    Lr = exrio.read_layers(path)
    exrio.write_png(os.path.join(out, "look_sofa.png"), np.sqrt(np.clip(keep_colour(np.maximum(Lr["lamp"][:, :, :3], 0.0) * 4.0), 0, 1)))
    parts, fall, rect, _ = lamp_fall()
    stand = {o.name: o.matrix_world.copy() for o in parts}
    for o in parts:
        o.matrix_world = fall @ stand[o.name]
    bpy.context.view_layer.update()
    x0, y0, w, h = rect
    path = render("look_lamp", 100, 96, 0.02, (x0, y0, x0 + w, y0 + h))
    Lr = exrio.read_layers(path)
    exrio.write_png(os.path.join(out, "look_lamp.png"), np.sqrt(np.clip(keep_colour(np.maximum(Lr["lamp"][:, :, :3] * 0.6 + Lr["tv"][:, :, :3] * 3.0, 0.0)), 0, 1)))


t_all = time.time()
if what == "look":
    do_look()
if what == "room2":
    do_room2()
if what == "lamp":
    do_lamp()
if what in ("room", "all"):
    do_room()
if what in ("room", "depth", "all"):
    do_depth()
if what in ("empty", "all"):
    do_empty()
if what in ("ghost", "all"):
    do_person("ghost", MANIFEST["clips"]["ghost"])
if what in ("jo", "all"):
    do_person("jo", MANIFEST["clips"]["jo"])
print(f"done {what} in {time.time() - t_all:.0f} s", flush=True)
