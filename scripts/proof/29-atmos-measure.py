"""Step 29 of the proof (QUEUE item 16): the numbers of a room capture against another, by the same boxes every mock
is judged by, and the two side by side.

    <venv-audio python> scripts/proof/29-atmos-measure.py <now.png> <mock.png> <out-stem> ["label now" "label mock"]

Both are captures of the room's canvas (2880 x 1620, or scaled: the boxes scale with the width). Writes
<out-stem>.json and <out-stem>.png (the two at half size, labelled).
"""
import json
import subprocess
import sys

import numpy as np

LUM = np.array([0.2126, 0.7152, 0.0722])
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"
# (x, y, w, h) in a 2880 x 1620 canvas
BOXES = {
    "room": (90, 70, 2600, 1500),
    "hall": (2690, 70, 190, 1480),
    "armchair corner": (90, 1160, 400, 400),
    "under the sofa": (700, 1390, 900, 70),
    "lamp shade (highlight)": (1310, 360, 190, 150),
    "wall in the lamp's pool": (1050, 470, 200, 300),
    "shelf edge by the lamp": (1700, 330, 110, 520),
    "floor by the lamp": (1520, 1200, 170, 70),
    "far wall, left": (150, 210, 300, 400),
    "far wall, right top": (2350, 60, 280, 200),
    "TV screen": (500, 590, 260, 280),
}


def read(path):
    w, h = map(int, subprocess.run(["magick", "identify", "-format", "%w %h", path], capture_output=True, text=True, check=True).stdout.split())
    raw = subprocess.run(["magick", path, "-alpha", "off", "-depth", "8", "rgb:-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3).astype(np.float64)


def stats(a):
    s = a.shape[1] / 2880.0
    out = {}
    for name, (x, y, w, h) in BOXES.items():
        b = a[int(y * s) : int((y + h) * s), int(x * s) : int((x + w) * s)]
        l = b @ LUM
        out[name] = {"mean": round(float(l.mean()), 1), "black_pct": round(float((l <= 2).mean() * 100), 1), "p99": round(float(np.percentile(l, 99)), 1), "rgb": [round(float(c), 1) for c in b.reshape(-1, 3).mean(0)]}
    room = a[int(70 * s) : int(1570 * s), int(90 * s) : int(2690 * s)]
    l = room @ LUM
    bands = {}
    for lo, hi in ((3, 20), (20, 45), (45, 90)):
        m = (l > lo) & (l < hi)
        r = room[m].mean(0) if m.any() else np.zeros(3)
        bands[f"{lo}-{hi}"] = {"share_pct": round(float(m.mean() * 100), 1), "b_over_r": round(float(r[2] / max(r[0], 1e-6)), 2)}
    return {"boxes": out, "dark_bands": bands}


def main():
    now, mock, stem = sys.argv[1], sys.argv[2], sys.argv[3]
    ln = sys.argv[4] if len(sys.argv) > 4 else "now"
    lm = sys.argv[5] if len(sys.argv) > 5 else "mock"
    a, b = read(now), read(mock)
    res = {"now": now, "mock": mock, "a": stats(a), "b": stats(b)}
    with open(f"{stem}.json", "w") as fh:
        json.dump(res, fh, indent=1)
    for k in BOXES:
        x, y = res["a"]["boxes"][k], res["b"]["boxes"][k]
        print(f"{k:24s} mean {x['mean']:6.1f} -> {y['mean']:6.1f}   black {x['black_pct']:5.1f}% -> {y['black_pct']:5.1f}%   p99 {x['p99']:6.1f} -> {y['p99']:6.1f}")
    for k in res["a"]["dark_bands"]:
        x, y = res["a"]["dark_bands"][k], res["b"]["dark_bands"][k]
        print(f"luma {k:6s} B/R {x['b_over_r']:.2f} -> {y['b_over_r']:.2f}   share {x['share_pct']:5.1f}% -> {y['share_pct']:5.1f}%")
    lab = ["-font", FONT, "-fill", "#ddd", "-pointsize", "28", "-gravity", "north", "-background", "#111", "-splice", "0x44"]
    subprocess.run(["magick", "(", now, "-resize", "50%", *lab, "-annotate", "+0+8", ln, ")", "(", mock, "-resize", "50%", *lab, "-annotate", "+0+8", lm, ")", "+append", "+repage", f"{stem}.png"], check=True)


if __name__ == "__main__":
    main()
