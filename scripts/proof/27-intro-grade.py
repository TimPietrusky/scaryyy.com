"""Step 27 of the proof, part 3: the intro's frames graded as the page grades the room, and written as pictures.

    blender -b --factory-startup -P scripts/proof/27-intro-grade.py -- <what> [frames=a-b|a,b] [gain=G]

  what   frames   every EXR of assets-src/proof/intro/exr/ to an 8-bit PNG in assets-src/proof/intro/png/
         fit      the last frame against the game's own first frame (a PNG of the page's canvas, the same size:
                  assets-src/proof/intro/game-first.png): the one gain on light that brings them closest, written
                  to assets-src/proof/intro/grade.json; then `frames` uses it

The grade is the page's last pass (proof/main.js POST_FRAG), the same numbers: exposure 2.1 times the light, its
AgX curve with the page's own touch more depth and colour, its darkening toward the corners. The page's loss of
focus toward the edges, its glow and its grain are not added: the camera's own depth of field is the focus here,
and grain is what a small video can least afford.
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exrio  # noqa: E402
import OpenImageIO as oiio  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "assets-src", "proof", "intro")
EXR = os.path.join(OUT, "exr")
PNG = os.path.join(OUT, "png")
os.makedirs(PNG, exist_ok=True)
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
WHAT = ARGV[0] if ARGV else "frames"
OPT = {a.split("=")[0]: (a.split("=", 1)[1] if "=" in a else True) for a in ARGV[1:]}
EXPOSURE = 2.1
GRADE = os.path.join(OUT, "grade.json")
gain = float(OPT["gain"]) if "gain" in OPT else (json.load(open(GRADE))["gain"] if os.path.exists(GRADE) else 1.0)
SRC_DIR = os.path.join(OUT, OPT.get("src", "exr"))
DST_DIR = os.path.join(OUT, OPT.get("dst", "png"))
os.makedirs(DST_DIR, exist_ok=True)
SHOTS = json.load(open(os.path.join(OUT, "shots.json")))["shots"] if os.path.exists(os.path.join(OUT, "shots.json")) else []
# Night: each shot's light, in stops against the game's own (0). The last shot comes back to the game's exposure
# as its camera lands (27-intro.py's ease), so its last frame is graded exactly as the page grades the room.
# And a night's toe: what is dim falls further toward black (the curve's output to a power), the same way back.
TRIM = {"hall": (-1.5, 1.4), "face": (-0.9, 1.3), "glimpse": (-1.3, 1.35), "out": (-1.2, 1.3)}


def trim(f):
    """(gain, power) for a frame of the clip."""
    for sh in SHOTS:
        if sh["f0"] <= f < sh["f0"] + sh["n"]:
            stops, power = TRIM.get(sh["name"], (0.0, 1.0))
            if sh["name"] == "out":
                t = min(1.0, (f - sh["f0"]) / max(1, sh["n"] - 1) * 1.12)
                k = 1 - t * t * (3 - 2 * t)
                stops, power = stops * k, 1 + (power - 1) * k
            return 2.0 ** stops, power
    return 1.0, 1.0

INTO = np.array([[0.842479062253094, 0.0423282422610123, 0.0423756549057051], [0.0784335999999992, 0.878468636469772, 0.0784336], [0.0792237451477643, 0.0791661274605434, 0.879142973793104]], dtype=np.float32)
BACK = np.array([[1.19687900512017, -0.0528968517574562, -0.0529716355144438], [-0.0980208811401368, 1.15190312990417, -0.0980434501171241], [-0.0990297440797205, -0.0989611768448433, 1.15107367264116]], dtype=np.float32)
LUM = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def filmic(x):
    # (GLSL's mat3(...) is filled column by column: `into * v` is v @ INTO with the rows as written above)
    v = np.maximum(x, 0.0) @ INTO
    v = np.clip(np.log2(np.maximum(v, 1e-10)), -12.47393, 4.026069)
    v = (v + 12.47393) / (4.026069 + 12.47393)
    v2 = v * v
    v4 = v2 * v2
    v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232
    v = np.clip(v @ BACK, 0.0, 1.0)
    v = v ** 1.07
    grey = (v @ LUM)[..., None]
    return np.clip(grey + (v - grey) * 1.12, 0.0, 1.0)


def vignette(h, w):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    at = np.stack([(x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5], axis=-1) * np.array([w / h, 1.0], dtype=np.float32)
    r = np.linalg.norm(at, axis=-1)
    t = np.clip((r - 0.6) / (1.25 - 0.6), 0, 1)
    return (1.0 - 0.2 * t * t * (3 - 2 * t))[..., None]


_vig = {}


def grade(lin, g=None, power=1.0):
    h, w = lin.shape[:2]
    if (h, w) not in _vig:
        _vig[(h, w)] = vignette(h, w)
    v = filmic(lin[..., :3] * EXPOSURE * (gain if g is None else g))
    if power != 1.0:
        v = v ** power
    return v * _vig[(h, w)]


def read(path):
    return exrio.read_layers(path)


def first_rgb(layers):
    for k in ("rgb", "RGB", "Combined", "", "default"):
        if k in layers:
            return layers[k]
    return next(iter(layers.values()))


def load_exr(f, d=None):
    buf = oiio.ImageBuf(os.path.join(d or EXR, f"f{f:04d}.exr"))
    a = np.array(buf.get_pixels(oiio.FLOAT)).reshape(buf.spec().height, buf.spec().width, buf.spec().nchannels)
    return a[..., :3].astype(np.float32)


def write(path, rgb):
    rng = np.random.default_rng(len(path))
    v = np.clip(rgb + (rng.random(rgb.shape, dtype=np.float32) - 0.5) / 255.0, 0, 1)
    exrio.write_png(path, v)


def frames_wanted():
    have = sorted(int(n[1:5]) for n in os.listdir(SRC_DIR) if n.endswith(".exr"))
    if "frames" in OPT:
        s = str(OPT["frames"])
        if "-" in s:
            a, b = s.split("-")
            return [f for f in have if int(a) <= f <= int(b)]
        return [int(x) for x in s.split(",")]
    return have


if WHAT == "fit":
    game = oiio.ImageBuf(os.path.join(OUT, "game-first.png"))
    gs = game.spec()
    g = np.array(game.get_pixels(oiio.FLOAT)).reshape(gs.height, gs.width, gs.nchannels)[..., :3]
    last = int(OPT.get("last", 263))
    lin = load_exr(last, SRC_DIR)
    if lin.shape[:2] != g.shape[:2]:
        raise SystemExit(f"sizes differ: game {g.shape[:2]}, frame {lin.shape[:2]}")
    # (Jo and the television are drawn live by the page and differ by design; the rest of the room is the test)
    mask = np.ones(g.shape[:2], bool)
    fit = json.loads(OPT.get("mask", "[]")) if "mask" in OPT else []
    for x0, y0, x1, y1 in fit:
        mask[y0:y1, x0:x1] = False
    best = None
    for k in np.exp(np.linspace(np.log(0.4), np.log(2.5), 93)):
        d = np.abs(grade(lin, k)[mask] - g[mask]).mean()
        if best is None or d < best[1]:
            best = (float(k), float(d))
    full = np.abs(grade(lin, best[0]) - g).mean(axis=-1)
    rep = {"gain": round(best[0], 4), "mean_abs_diff_255_masked": round(best[1] * 255, 2), "mean_abs_diff_255_all": round(float(full.mean()) * 255, 2), "masked_out": fit, "frame": last}
    json.dump(rep, open(GRADE, "w"), indent=1)
    write(os.path.join(OUT, "fit-last.png"), grade(lin, best[0]))
    exrio.write_png(os.path.join(OUT, "fit-diff.png"), np.repeat(np.clip(full * 4, 0, 1)[..., None], 3, axis=-1))
    print("intro grade fit:", json.dumps(rep), flush=True)
else:
    todo = frames_wanted()
    for f in todo:
        k, pw = trim(f)
        write(os.path.join(DST_DIR, f"f{f:04d}.png"), grade(load_exr(f, SRC_DIR), gain * k, pw))
    print(f"intro grade: {len(todo)} frames, gain {gain}", flush=True)
