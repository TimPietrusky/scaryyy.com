"""Step 29 of the proof (QUEUE item 16), the second look mock: the film finish of scripts/proof/finish.py (the very
function the page and the intro will share) on a current capture of the room.

    assets-src/proof/pack-tmp/venv-audio/bin/python scripts/proof/29-atmos-mock2.py [capture.png]

The capture is the page as shown (after the AgX curve and the old corner darkening). Within the room's canvas,
the old corner darkening is taken back off, then finish() is applied, as POST_FRAG will. The hall stands in for its
path-traced plates (the pendant off): taken to a quarter before the finish, marked "stand-in" in the report.
Out: docs/proof/atmosphere/finish-mock2-full.png, finish-mock2.png (now | mock), finish-mock2.json (the numbers).
"""
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from finish import FINISH, LUM, finish, smoothstep  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "docs/proof/tv-signs/page/desk-22.png")
OUT = os.path.join(ROOT, "docs/proof/atmosphere")
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"


def read(path):
    w, h = map(int, subprocess.run(["magick", "identify", "-format", "%w %h", path], capture_output=True, text=True, check=True).stdout.split())
    raw = subprocess.run(["magick", path, "-alpha", "off", "-depth", "16", "-endian", "MSB", "rgb:-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=">u2").reshape(h, w, 3).astype(np.float32) / 65535.0


def write(path, a):
    h, w = a.shape[:2]
    raw = (np.clip(a, 0, 1) * 65535 + 0.5).astype(">u2").tobytes()
    subprocess.run(["magick", "-size", f"{w}x{h}", "-depth", "16", "-endian", "MSB", "rgb:-", "-depth", "8", path], input=raw, check=True)


def main():
    a = read(SRC)
    H, W = a.shape[:2]
    # the canvas: the rows and columns that are not the page's plain background
    bg = a[4, W // 2]
    rows = np.where(np.abs(a[:, W // 3 : 2 * W // 3] - bg).max(axis=(1, 2)) > 6 / 255)[0]
    y0, y1 = int(rows[0]), int(rows[-1]) + 1
    cv = a[y0:y1].copy()
    h, w = cv.shape[:2]
    # the old corner darkening off
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot(((xx + 0.5) / w - 0.5) * (w / h), (yy + 0.5) / h - 0.5)
    cv /= (1 - 0.2 * smoothstep(0.6, 1.25, r))[..., None]
    # the hall: a stand-in for its plates (pendant off): right of the partition, soft edged
    sx = W / 2880.0
    hx = int(2690 * sx)
    hy0, hy1 = int(160 * sx) - y0, int(1640 * sx) - y0
    m = np.zeros((h, w), np.float32)
    m[max(hy0, 0) : hy1, hx:] = 1
    k = 28
    m = np.cumsum(np.pad(m, ((0, 0), (k, k)), mode="edge"), axis=1)
    m = (m[:, 2 * k :] - m[:, : -2 * k]) / (2 * k)
    cv *= (1 - 0.75 * m)[..., None]
    # the TV's glass keeps its own light (the page knows it as its screen rectangle, uTvRect, times "the room shows
    # here", scene.a, so Jo in front of it is finished as he is anywhere). A capture has no scene.a: the rectangle
    # here stops at the top of the couch's back, where his shoulders and the couch begin, and is feathered 10 px.
    keep = np.zeros((h, w), np.float32)
    tx0, tx1, ty0, ty1 = int(492 * sx), int(1110 * sx), int(662 * sx) - y0, int(985 * sx) - y0
    keep[ty0:ty1, tx0:tx1] = 1
    for ax in (0, 1):
        f = 10
        pad = [(0, 0), (0, 0)]
        pad[ax] = (f + 1, f)
        c = np.cumsum(np.pad(keep, pad, mode="edge"), axis=ax)
        keep = (np.take(c, np.arange(2 * f + 1, c.shape[ax]), axis=ax) - np.take(c, np.arange(0, c.shape[ax] - 2 * f - 1), axis=ax)) / (2 * f + 1)
    params = json.loads(os.environ["FINISH_PARAMS"]) if os.environ.get("FINISH_PARAMS") else None
    fin = finish(cv, params=params, seed=29, keep=keep)
    out = a.copy()
    out[y0:y1] = fin
    write(os.path.join(OUT, "finish-mock2-full.png"), out)

    # the numbers, in the capture's pixels (2880 x 1800 as captured; scaled for another size)
    def box(x, y, bw, bh):
        return (int(x * sx), int(y * sx), int(bw * sx), int(bh * sx))

    regions = {
        "room": box(90, 160, 2600, 1500),
        "hall": box(2690, 160, 190, 1480),
        "armchair corner": box(90, 1250, 400, 400),
        "under the sofa": box(700, 1480, 900, 70),
        "lamp shade (highlight)": box(1310, 450, 190, 150),
        "wall in the lamp's pool": box(1050, 560, 200, 300),
        "far wall, left": box(150, 300, 300, 400),
        "TV screen": box(500, 680, 260, 280),
    }
    res = {"source": os.path.relpath(SRC, ROOT), "canvas_rows": [y0, y1], "hall_is_stand_in": True, "finish": dict(FINISH, **(params or {})), "regions": {}}
    for name, (x, y, bw, bh) in regions.items():
        before, after = a[y : y + bh, x : x + bw], out[y : y + bh, x : x + bw]
        lb, la = before @ LUM, after @ LUM
        res["regions"][name] = {
            "mean_luma_now": round(float(lb.mean() * 255), 1),
            "mean_luma_mock": round(float(la.mean() * 255), 1),
            "black_now_pct": round(float((lb <= 2 / 255).mean() * 100), 1),
            "black_mock_pct": round(float((la <= 2 / 255).mean() * 100), 1),
            "p99_luma_now": round(float(np.percentile(lb, 99) * 255), 1),
            "p99_luma_mock": round(float(np.percentile(la, 99) * 255), 1),
            "mean_rgb_mock": [round(float(c * 255), 1) for c in after.reshape(-1, 3).mean(0)],
        }
    with open(os.path.join(OUT, "finish-mock2.json"), "w") as fh:
        json.dump(res, fh, indent=1)
    for n, v in res["regions"].items():
        print(f"{n:26s} mean {v['mean_luma_now']:6.1f} -> {v['mean_luma_mock']:6.1f}   black {v['black_now_pct']:5.1f}% -> {v['black_mock_pct']:5.1f}%   p99 {v['p99_luma_now']:6.1f} -> {v['p99_luma_mock']:6.1f}")
    lab = ["-font", FONT, "-fill", "#ddd", "-pointsize", "28", "-gravity", "north", "-background", "#111", "-splice", "0x44"]
    subprocess.run(["magick", "(", SRC, "-resize", "50%", *lab, "-annotate", "+0+8", "now (v31 capture)", ")",
                    "(", os.path.join(OUT, "finish-mock2-full.png"), "-resize", "50%", *lab, "-annotate", "+0+8", "mock 2: key kept, fall-off deeper, true-black darks, grain", ")",
                    "+append", "+repage", os.path.join(OUT, "finish-mock2.png")], check=True)
    print("wrote", os.path.join(OUT, "finish-mock2.png"))


if __name__ == "__main__":
    main()
