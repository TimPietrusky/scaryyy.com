"""Step 27 of the proof, part 6: the intro's contact sheet and its numbers, from the clip as the page plays it.

    ffmpeg -i assets-src/proof/intro/intro.mp4 <dir>/d%04d.png      (the clip decoded: what a player sees)
    blender -b --factory-startup -P scripts/proof/27-intro-sheet.py -- <dir> [game=assets-src/proof/intro/game-first.png]

Writes to docs/proof/intro/:
  sheet.png         one still from the middle of each shot, 2 x 2
  handoff.png       the clip's last frame | the game's first frame (the page's canvas, ready, no intro) | their
                    difference, four times as strong
  numbers.json      the mean difference of the two (0..255 a channel): over the whole frame, and without what the
                    page draws live and the clip cannot know (the television's picture, Jo's head and shoulders
                    over the couch), and at the best shift of up to 3 pixels
"""
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exrio  # noqa: E402
import OpenImageIO as oiio  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
DEC = ARGV[0]
OPT = {a.split("=")[0]: a.split("=", 1)[1] for a in ARGV[1:] if "=" in a}
# (v2: `mode=look` takes the look stills; see below)
GAME = OPT.get("game", os.path.join(ROOT, "assets-src", "proof", "intro", "game-first.png"))
OUT = os.path.join(ROOT, "docs", "proof", "intro")
os.makedirs(OUT, exist_ok=True)
SHOTS = [("hall", 0, 66), ("lamp", 66, 66), ("jo", 132, 60), ("out", 192, 72)]


def load(p):
    b = oiio.ImageBuf(p)
    s = b.spec()
    return np.array(b.get_pixels(oiio.FLOAT)).reshape(s.height, s.width, s.nchannels)[..., :3].astype(np.float32)


if OPT.get("mode") == "look":
    # v2's look: low-sample graded stills (27-intro.py look, 27-intro-grade.py frames src=look-exr dst=look-png),
    # each with its luma, and the last frame (full size) against the game's first frame.
    FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"
    lum3 = np.array([0.2126, 0.7152, 0.0722], np.float32)
    cells = [("title.png", "1 black + title (page)"), ("f0033.png", "2 hall creep"), ("f0090.png", "3 face insert"), ("f0122.png", "4 lamp insert"), ("f0130.png", "4 lamp, the dip"), ("f0150.png", "5 final, start"), ("f0195.png", "5 final, middle"), ("f0239.png", "5 final, last frame")]
    rep = {"stills": {}}
    tmp = os.path.join(OUT, "_cells")
    os.makedirs(tmp, exist_ok=True)
    args = []
    for i, (fn, label) in enumerate(cells):
        im = load(os.path.join(DEC, fn))
        y = float((im @ lum3).mean()) * 255
        rep["stills"][fn] = {"label": label, "luma": round(y, 1)}
        cp = os.path.join(tmp, f"{i}.png")
        subprocess.run(["magick", os.path.join(DEC, fn), "-resize", "640x360!", "-gravity", "south", "-background", "#05070c", "-splice", "0x30", "-font", FONT, "-pointsize", "17", "-fill", "#f3ead6", "-annotate", "+0+6", f"{label}   luma {y:.1f}", cp], check=True)
        args.append(cp)
    last = load(os.path.join(DEC, "f0239.png"))
    game = load(GAME)
    d = np.abs(last - game)
    h, w = d.shape[:2]
    LIVE = [(212, 250, 500, 412), (400, 296, 540, 440)]
    mask = np.ones((h, w), bool)
    for x0, y0, x1, y1 in LIVE:
        mask[y0:y1, x0:x1] = False
    best = min((float(np.abs(np.roll(np.roll(last, dy, 0), dx, 1) - game)[mask].mean()), dx, dy) for dy in range(-3, 4) for dx in range(-3, 4))
    rep["last_vs_game"] = {"luma_last": round(float((last @ lum3).mean()) * 255, 1), "luma_game": round(float((game @ lum3).mean()) * 255, 1), "mean_abs_255_all": round(float(d.mean()) * 255, 2), "mean_abs_255_without_live_parts": round(float(d[mask].mean()) * 255, 2), "best_shift": {"px": [best[1], best[2]], "mean_abs_255": round(best[0] * 255, 2)}, "share_within_8": round(float((d.max(axis=-1) <= 8 / 255).mean()), 4), "live_parts_left_out_px": LIVE, "note": "last frame rendered at 48 samples (look); the game frame is the page's canvas once ready, no intro, ?ui=0&set=full, 1280x720"}
    exrio.write_png(os.path.join(tmp, "diff.png"), np.repeat(np.clip((d @ lum3) * 4, 0, 1)[..., None], 3, axis=-1))
    for src, label, name in ((os.path.join(DEC, "f0239.png"), "clip, last frame  luma %.1f" % rep["last_vs_game"]["luma_last"], "a"), (GAME, "game, first frame  luma %.1f" % rep["last_vs_game"]["luma_game"], "b"), (os.path.join(tmp, "diff.png"), "difference x4  mean %.2f / 255 (%.2f without TV and Jo)" % (rep["last_vs_game"]["mean_abs_255_all"], rep["last_vs_game"]["mean_abs_255_without_live_parts"]), "c")):
        cp = os.path.join(tmp, f"h{name}.png")
        subprocess.run(["magick", src, "-resize", "640x360!", "-gravity", "south", "-background", "#05070c", "-splice", "0x30", "-font", FONT, "-pointsize", "17", "-fill", "#f3ead6", "-annotate", "+0+6", label, cp], check=True)
        args.append(cp)
    # 8 stills in 4 rows of 2, then the hand-off row of 3 (a row of its own, below)
    rows = []
    for k, group in enumerate((args[0:2], args[2:4], args[4:6], args[6:8], args[8:11])):
        r = os.path.join(tmp, f"row{k}.png")
        subprocess.run(["magick", *group, "-bordercolor", "#05070c", "-border", "4", "+append", r], check=True)
        rows.append(r)
    subprocess.run(["magick", *rows, "-background", "#05070c", "-gravity", "center", "-append", os.path.join(OUT, "sheet-v2.png")], check=True)
    for f in os.listdir(tmp):
        os.remove(os.path.join(tmp, f))
    os.rmdir(tmp)
    json.dump(rep, open(os.path.join(OUT, "sheet-v2.json"), "w"), indent=1)
    print("intro sheet v2:", json.dumps(rep), flush=True)
    raise SystemExit(0)

names = sorted(n for n in os.listdir(DEC) if n.endswith(".png"))
n = len(names)
frame = lambda i: load(os.path.join(DEC, names[i]))  # noqa: E731
# (ffmpeg numbers from 1)
picks = [(name, f0 + k // 2) for name, f0, k in SHOTS]
stills = [frame(i) for _, i in picks]
h, w = stills[0].shape[:2]
gap = 6
sheet = np.full((2 * h + 3 * gap, 2 * w + 3 * gap, 3), 0.02, np.float32)
for k, im in enumerate(stills):
    y, x = gap + (k // 2) * (h + gap), gap + (k % 2) * (w + gap)
    sheet[y:y + h, x:x + w] = im
if "last" not in OPT:
    exrio.write_png(os.path.join(OUT, "sheet.png"), sheet)

last = load(OPT["last"]) if "last" in OPT else frame(n - 1)
TAG = OPT.get("tag", "")
game = load(GAME)
if game.shape != last.shape:
    raise SystemExit(f"sizes differ: clip {last.shape}, game {game.shape}")
d = np.abs(last - game)
# What the page draws live: the television's picture (its glass), Jo above the couch's back. In pixels of a
# 1280 x 720 frame, found from the frame itself (the glass is the screen rectangle the room was rendered with).
sx, sy = w / 1280, h / 720
LIVE = [(int(212 * sx), int(250 * sy), int(500 * sx), int(412 * sy)), (int(400 * sx), int(296 * sy), int(540 * sx), int(440 * sy))]
mask = np.ones((h, w), bool)
for x0, y0, x1, y1 in LIVE:
    mask[y0:y1, x0:x1] = False
lum = np.array([0.2126, 0.7152, 0.0722], np.float32)
best = None
for dy in range(-3, 4):
    for dx in range(-3, 4):
        a = np.roll(np.roll(last, dy, 0), dx, 1)
        m = float(np.abs(a - game)[mask].mean())
        if best is None or m < best[0]:
            best = (m, dx, dy)
rep = {
    "frames": n,
    "stills": {name: i for name, i in picks},
    "last_vs_game_mean_abs_255": {"all": round(float(d.mean()) * 255, 2), "without_live_parts": round(float(d[mask].mean()) * 255, 2), "without_live_parts_best_shift": round(best[0] * 255, 2), "best_shift_px": [best[1], best[2]], "luma_mean_clip": round(float((last @ lum).mean()) * 255, 1), "luma_mean_game": round(float((game @ lum).mean()) * 255, 1), "share_of_pixels_within_8": round(float((d.max(axis=-1) <= 8 / 255).mean()), 4)},
    "live_parts_left_out_px": LIVE,
    "game_frame": os.path.relpath(GAME, ROOT),
}
side = np.full((h, 3 * w + 2 * gap, 3), 0.02, np.float32)
side[:, :w] = last
side[:, w + gap:2 * w + gap] = game
side[:, 2 * w + 2 * gap:] = np.repeat(np.clip((d @ lum) * 4, 0, 1)[..., None], 3, axis=-1)
exrio.write_png(os.path.join(OUT, f"handoff{TAG}.png"), side)
json.dump(rep, open(os.path.join(OUT, f"numbers{TAG}.json"), "w"), indent=1)
print("intro sheet:", json.dumps(rep), flush=True)
