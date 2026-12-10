"""Step 29 of the proof (QUEUE item 16, the atmosphere pass), phase 1: every sound of the atmosphere, baked.

    assets-src/proof/pack-tmp/venv-audio/bin/python scripts/proof/29-atmos-bake.py

In:  assets-src/proof/atmosphere/raw/*.mp3 (29-atmos-sfx.mjs: fal takes), the page's own packed beds
     (assets-src/proof/pack-tmp/audio/room.mp3, music.mp3) and the television's programme
     (assets-src/proof/tv/sound/programme.mp3), for the demo only.
Out: assets-src/proof/atmosphere/
       wav/<name>.wav         each sound, processed, levelled, 44.1 kHz mono float
       mp3/<name>.mp3         the same, encoded small
       atmos-beds.js          the two house-tone loops (rain, fridge) as base64 mp3: a module, as beds.js
       atmos-fx.js            every one-shot as base64 mp3, plus LENGTH, ONSET and BROWNOUT (the lamp's level
                              during the brownout, 60 a second, in step with the buzz)
       report.json            per sound: seconds, LUFS, true peak, bytes; the take picked and why
     docs/proof/atmosphere/demo.wav  40 s: the house tone, thinning as she comes close, silence, a door creak

Nothing here goes into proof/: phase 2 copies the two modules in.

The house tone is made of layers so that it can thin one at a time (sound.js, phase 2):
  rain     on the window, a loop; muffles and goes first
  fridge   down the hall, a loop; stops with its own shut-off clunk (fridge_off) when she is close
  clock    a tick and a tock, played live once a second; stops last, mid-beat
  air      the page's existing room bed (beds.js "room"), unchanged
  settle   three creaks of the house, now and then, never while she is near
Levels: each file is set so that, at the gain the plan gives it in sound.js, it sits against the existing room bed
(beds.js "room": -23.6 LUFS in its file, played at 0.5 through the master's 0.8, so -31.6 LUFS out).
"""
import base64
import json
import os
import subprocess
import sys

import librosa
import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy import signal

SR = 44100
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RAW = os.path.join(ROOT, "assets-src/proof/atmosphere/raw")
OUT = os.path.join(ROOT, "assets-src/proof/atmosphere")
WAV = os.path.join(OUT, "wav")
MP3 = os.path.join(OUT, "mp3")
DEMO = os.path.join(ROOT, "docs/proof/atmosphere/demo.wav")
for d in (WAV, MP3, os.path.dirname(DEMO)):
    os.makedirs(d, exist_ok=True)
rng = np.random.default_rng(29)
meter = pyln.Meter(SR)


# ------------------------------------------------------------------ measuring
def lufs(x):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[:, None]
    if len(x) < int(0.45 * SR):
        x = np.concatenate([x, np.zeros((int(0.45 * SR) - len(x), x.shape[1]))])
    return float(meter.integrated_loudness(x))


def true_peak(x):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1:
        x = x[:, None]
    up = signal.resample_poly(x, 4, 1, axis=0)
    return float(20 * np.log10(max(np.max(np.abs(up)), 1e-12)))


def sample_peak(x):
    return float(20 * np.log10(max(np.max(np.abs(x)), 1e-12)))


def db(x):
    return 20 * np.log10(np.maximum(x, 1e-12))


def frames_rms(y, win=0.05):
    n = int(win * SR)
    k = len(y) // n
    return np.sqrt(np.mean(y[: k * n].reshape(k, n) ** 2, axis=1) + 1e-20)


# ------------------------------------------------------------------ shaping
def load(name):
    y, _ = librosa.load(os.path.join(RAW, f"{name}.mp3"), sr=SR, mono=True)
    return y.astype(np.float64)


def hp(y, f=35, order=2):
    sos = signal.butter(order, f, "highpass", fs=SR, output="sos")
    return signal.sosfilt(sos, y)


def lp(y, f, order=2):
    sos = signal.butter(order, f, "lowpass", fs=SR, output="sos")
    return signal.sosfilt(sos, y)


def bp(y, lo, hi, order=2):
    sos = signal.butter(order, [lo, hi], "bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, y)


def fade(y, fin=0.004, fout=0.05):
    y = y.copy()
    a, b = int(fin * SR), int(fout * SR)
    if a:
        y[:a] *= np.linspace(0, 1, a) ** 2
    if b:
        y[-b:] *= np.linspace(1, 0, b) ** 2
    return y


def trim(y, rel_db=-42, keep_tail=True, pre=0.004):
    """The silence before the sound cut off (and after it, past its tail): the sound starts on the event."""
    env = frames_rms(y, 0.005)
    above = np.where(db(env) > db(env.max()) + rel_db)[0]
    if not len(above):
        return y
    s = max(0, int(above[0] * 0.005 * SR) - int(pre * SR))
    e = len(y) if keep_tail else min(len(y), int((above[-1] + 1) * 0.005 * SR) + int(0.08 * SR))
    if not keep_tail:
        # the tail: to where it is 55 dB under its loudest
        tail = np.where(db(env) > db(env.max()) - 55)[0]
        e = min(len(y), int((tail[-1] + 1) * 0.005 * SR) + int(0.02 * SR))
    return y[s:e]


def level(y, target, tp_max=-1.0):
    """Brought to `target` LUFS; if its true peak would pass `tp_max`, a soft limiter takes the peaks (counted)."""
    y = y * 10 ** ((target - lufs(y)) / 20)
    tp = true_peak(y)
    limited = 0
    if tp > tp_max:
        # a plain soft clip above the ceiling, oversampled, so the peaks are rounded rather than cut
        ceil = 10 ** ((tp_max - 0.3) / 20)
        up = signal.resample_poly(y, 4, 1)
        over = np.abs(up) > ceil * 0.7
        limited = int(np.sum(over) // 4)
        k = ceil * 0.7
        up = np.where(over, np.sign(up) * (k + (ceil - k) * np.tanh((np.abs(up) - k) / (ceil - k))), up)
        y = signal.resample_poly(up, 1, 4)
    return y, limited


def reverb(y, seconds=0.35, wet_db=-16, bright=5000):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t / (seconds / 6.9))
    ir = lp(ir, bright)
    ir[: int(0.006 * SR)] = 0
    ir /= np.sqrt(np.sum(ir**2))
    out = np.concatenate([y, np.zeros(n)])
    wet = signal.fftconvolve(y, ir)
    wet = np.concatenate([wet, np.zeros(max(0, len(out) - len(wet)))])[: len(out)]
    return out + wet * 10 ** (wet_db / 20)


# ------------------------------------------------------------------ picking among takes
def describe(y):
    env = frames_rms(y, 0.02)
    act = float(np.sum(db(env) > db(env.max()) - 30) * 0.02)
    h, p = librosa.effects.hpss(y.astype(np.float32))
    harm = float(np.sum(h.astype(np.float64) ** 2) / max(np.sum(y**2), 1e-20))
    flat = float(np.mean(librosa.feature.spectral_flatness(y=y.astype(np.float32))))
    cent = float(np.mean(librosa.feature.spectral_centroid(y=y.astype(np.float32), sr=SR)))
    clipped = int(np.sum(np.abs(y) >= 0.999))
    # how far it has died away by its last quarter second (a take cut off by the model's length ends loud)
    q = int(0.25 * SR)
    # (seconds between the last moment within 20 dB of its loudest and the end of the take: under 0.2 s, it was cut)
    f50 = frames_rms(y, 0.05)
    loud = np.where(db(f50) > db(f50.max()) - 20)[0]
    tail = float(len(y) / SR - (loud[-1] + 1) * 0.05) if len(loud) else 0.0
    return {"decay_s": round(tail, 2), "seconds": round(len(y) / SR, 3), "active_s": round(act, 2), "harmonic": round(harm, 3), "flatness": round(flat, 4), "centroid_hz": round(cent), "clipped": clipped}


def pick(names, want_active):
    """The take that is most a creak (tonal, little noise), closest to the length wanted, with nothing clipped."""
    rows = {}
    for n in names:
        d = describe(trim(load(n)))
        d["score"] = round(d["harmonic"] - 4 * d["flatness"] - 0.15 * abs(d["active_s"] - want_active) - (1 if d["clipped"] else 0) - (0.3 if d["decay_s"] < 0.2 else 0) + 0.1 * min(d["decay_s"], 0.6), 3)
        rows[n] = d
    best = max(rows, key=lambda n: rows[n]["score"])
    return best, rows


# ------------------------------------------------------------------ made by hand
def clock_tick(tock=False):
    """A mantel clock's escapement: a sharp click, a ring of small brass modes, a little wooden case thump."""
    n = int(0.16 * SR)
    t = np.arange(n) / SR
    click = rng.standard_normal(n) * np.exp(-t / 0.0007)
    modes = [(2650, 0.030), (4120, 0.018), (6300, 0.010), (1530, 0.040)] if not tock else [(2280, 0.030), (3560, 0.020), (5600, 0.010), (1310, 0.045)]
    ring = sum(np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / d) * (0.6 if i else 1.0) for i, (f, d) in enumerate(modes))
    case = np.sin(2 * np.pi * (190 if not tock else 165) * t) * np.exp(-t / 0.012)
    y = 0.9 * bp(click, 1500, 9000) + 0.22 * ring + 0.35 * case
    return fade(reverb(y, 0.4, -20, 4000), 0.0005, 0.08)


def static_burst(seconds=0.75):
    """An old set losing its signal for a moment: hiss with the vertical-hold buzz in it, crackle, a thunk at each end."""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    hiss = bp(rng.standard_normal(n), 180, 9000)
    am = 0.55 + 0.45 * np.sign(np.sin(2 * np.pi * 59.94 * t)) * 0.5 + 0.2 * np.sin(2 * np.pi * 15.0 * t)
    buzz = sum(np.sin(2 * np.pi * 59.94 * k * t) / k for k in range(1, 12)) * 0.25
    crackle = np.zeros(n)
    for _ in range(int(seconds * 40)):
        i = rng.integers(0, n - 200)
        crackle[i : i + 60] += rng.standard_normal(60) * rng.uniform(0.3, 1.0) * np.exp(-np.arange(60) / 12)
    env = np.minimum(1, t / 0.004) * np.minimum(1, (seconds - t) / 0.06)
    thunk = np.zeros(n)
    k = int(0.05 * SR)
    thunk[:k] = np.sin(2 * np.pi * 70 * t[:k]) * np.exp(-t[:k] / 0.012)
    y = (hiss * am * 0.8 + bp(buzz, 50, 2000) + 0.5 * bp(crackle, 600, 8000)) * env + 0.8 * thunk
    return fade(y, 0.0008, 0.03)


def channel_blip():
    """The set changing channel by itself: the tuner's relay clicks, a breath of nothing, a 'tsk' of noise, a low pop."""
    n = int(0.24 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    k = int(0.006 * SR)
    y[:k] += bp(rng.standard_normal(k), 2000, 9000) * np.exp(-np.arange(k) / (0.0012 * SR))
    a, b = int(0.045 * SR), int(0.11 * SR)
    seg = bp(rng.standard_normal(b - a), 500, 7000) * np.hanning(b - a) ** 0.5
    y[a:b] += 0.7 * seg
    pop = np.sin(2 * np.pi * 55 * (t - 0.045)) * np.exp(-np.maximum(t - 0.045, 0) / 0.02) * (t >= 0.045)
    y += 0.9 * pop
    y += 0.05 * np.sin(2 * np.pi * 15734 * t) * np.exp(-t / 0.08)  # the line whine of the tube, coming back
    return fade(y, 0.0003, 0.04)


def brownout():
    """The lamp browning out: the level it falls to and struggles at (60 a second), and its buzz, in step.
    It ends a little dimmer than it started: the house is worse afterwards."""
    fps = 60
    seconds = 2.2
    m = int(seconds * fps)
    lvl = np.ones(m)
    t = np.arange(m) / fps
    i = 0
    cur = 1.0
    # in: falls to about half in 80 ms
    for j in range(m):
        tt = t[j]
        if tt < 0.08:
            cur = 1 - 0.55 * (tt / 0.08)
        elif tt < 1.55:
            if rng.random() < 0.22:
                cur = float(np.clip(rng.normal(0.45, 0.16), 0.12, 0.8))
        elif tt < 2.05:
            k = (tt - 1.55) / 0.5
            cur = cur + (0.82 - cur) * min(1, k * 1.4)
            if rng.random() < 0.1:
                cur *= 0.8
        else:
            cur = 0.82
        lvl[j] = cur
    lvl = np.round(lvl, 3)
    n = int(seconds * SR)
    ts = np.arange(n) / SR
    lv = np.interp(ts, t, lvl)
    strain = np.clip(1 - lv, 0, 1) ** 0.7
    hum = sum(np.sin(2 * np.pi * 120 * k * ts + k) / k**0.8 for k in range(1, 14))
    hum = bp(hum, 90, 3500)
    # arcing: crackle where the level drops fast
    drop = np.clip(-np.gradient(lv) * SR / 40, 0, 1)
    arc = bp(rng.standard_normal(n), 1500, 9000) * np.clip(drop + 0.15 * (rng.random(n) < 0.004), 0, 1)
    arc = signal.lfilter([1], [1, -0.95], arc) * 0.08
    y = hum * strain * 0.6 + arc
    return fade(y, 0.002, 0.15), lvl.tolist()


def fridge_off(fridge):
    """The fridge's compressor stopping: its hum sags in pitch over half a second, a clunk, a small rattle."""
    seg = fridge[: int(1.4 * SR)]
    n = len(seg)
    # pitch sag by reading the segment slower and slower
    rate = np.linspace(1.0, 0.55, n)
    pos = np.cumsum(rate)
    pos = pos[pos < n - 1]
    sag = np.interp(pos, np.arange(n), seg)
    m = len(sag)
    env = np.ones(m)
    env[int(0.25 * m) :] = np.linspace(1, 0, m - int(0.25 * m)) ** 2
    y = sag * env
    t = np.arange(int(0.5 * SR)) / SR
    clunk = np.sin(2 * np.pi * 62 * t) * np.exp(-t / 0.035) * 0.6 + bp(rng.standard_normal(len(t)), 300, 2500) * np.exp(-t / 0.01) * 0.25
    rattle = bp(rng.standard_normal(len(t)), 800, 4000) * (np.sin(2 * np.pi * 23 * t) > 0.6) * np.exp(-t / 0.12) * 0.08
    at = int(0.32 * m)
    out = np.zeros(max(m, at + len(t)))
    out[:m] += y
    out[at : at + len(t)] += clunk + rattle
    return fade(out, 0.01, 0.1)


def fridge_on(fridge):
    """The fridge starting again, a while after she has gone: a clunk, then its hum swells in."""
    t = np.arange(int(0.5 * SR)) / SR
    clunk = np.sin(2 * np.pi * 58 * t) * np.exp(-t / 0.03) * 0.6 + bp(rng.standard_normal(len(t)), 300, 2500) * np.exp(-t / 0.008) * 0.25
    hum = fridge[int(2 * SR) : int(3.4 * SR)].copy()
    hum *= np.linspace(0, 1, len(hum)) ** 1.5
    out = np.zeros(int(0.08 * SR) + len(hum))
    out[: len(clunk)] += clunk
    out[int(0.08 * SR) :] += hum
    return fade(out, 0.002, 0.25)


# ------------------------------------------------------------------ encode, pack
def encode(name, y, kbps):
    w = os.path.join(WAV, f"{name}.wav")
    m = os.path.join(MP3, f"{name}.mp3")
    sf.write(w, y.astype(np.float32), SR, subtype="FLOAT")
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", w, "-ac", "1", "-ar", str(SR), "-b:a", f"{kbps}k", m], check=True)
    return m


def main():
    report = {"sounds": {}, "picks": {}}
    made = {}  # name -> (signal, kbps, group, planned gain, what for)

    # -- the loops
    rain = hp(load("rain"), 60)
    rain, lim = level(rain, -23.6)
    made["rain"] = (rain, 48, "beds", 0.5, "house tone: rain on the window (loop)")
    fridge_raw = hp(load("fridge"), 30)
    fridge, lim2 = level(fridge_raw, -24.0)
    made["fridge"] = (fridge, 40, "beds", 0.35, "house tone: the fridge down the hall (loop)")
    for nm, y in (("rain", rain), ("fridge", fridge)):
        r = db(frames_rms(y, 1.0))
        report["sounds"].setdefault(nm, {})["loop_rms_std_db"] = round(float(np.std(r)), 2)

    # -- creaks: the better of two takes per length
    for length, want in (("short", 0.8), ("med", 1.7), ("long", 3.0)):
        best, rows = pick([f"creak_{length}_a", f"creak_{length}_b"], want)
        report["picks"][f"creak_{length}"] = {"picked": best, "takes": rows}
        y = fade(trim(hp(load(best), 50), keep_tail=False), 0.003, 0.3)
        y, _ = level(y, -20.0)
        made[f"door_creak_{length}"] = (y, 64, "fx", 0.5, f"the hall door creeping open ({length})")

    # -- the house settling: all three (never the same one twice running)
    for k in "abc":
        y = fade(trim(hp(load(f"settle_{k}"), 50), keep_tail=False), 0.003, 0.15)
        y = lp(y, 6000)
        y, _ = level(y, -24.0)
        made[f"settle_{k}"] = (y, 48, "fx", 0.5, "house tone: the house settling, now and then")

    # -- the frame slipping: the better take
    best, rows = pick(["frame_a", "frame_b"], 0.5)
    report["picks"]["frame_slip"] = {"picked": best, "takes": rows}
    y = fade(trim(hp(load(best), 60), keep_tail=False), 0.002, 0.08)
    y, _ = level(y, -22.0)
    made["frame_slip"] = (y, 64, "fx", 0.5, "the picture frame slips on its nail")

    # -- made by hand
    tick = clock_tick(False)
    tock = clock_tick(True)
    # the clock is set as a stream: a tick a second at -36 LUFS (at its gain, 6 dB under the room bed)
    stream = np.zeros(SR * 8)
    for i in range(8):
        s = tick if i % 2 == 0 else tock
        stream[i * SR : i * SR + len(s)] += s[: max(0, min(len(s), len(stream) - i * SR))]
    g = 10 ** ((-30.0 - lufs(stream)) / 20)
    made["clock_tick"] = (tick * g, 48, "fx", 0.5, "house tone: the clock in the hall, tick (played live once a second)")
    made["clock_tock"] = (tock * g, 48, "fx", 0.5, "house tone: the clock in the hall, tock")
    report["sounds"]["clock_stream_lufs_at_1hz"] = round(lufs(stream * g), 2)

    y, _ = level(static_burst(), -18.0)
    made["tv_static"] = (y, 64, "fx", 0.5, "the TV drops to static")
    y = channel_blip()
    y = y * 10 ** ((-6.0 - sample_peak(y)) / 20)
    made["tv_channel"] = (y, 64, "fx", 0.5, "the TV changes channel by itself (relay click, blip)")
    buzz, brown = brownout()
    buzz, _ = level(buzz, -24.0)
    made["lamp_brownout"] = (buzz, 64, "fx", 0.5, "the lamp browns out (in step with BROWNOUT)")
    y, _ = level(fridge_off(fridge_raw), -28.0)
    made["fridge_off"] = (y, 48, "fx", 0.5, "the fridge's compressor stops (the silence begins)")
    y, _ = level(fridge_on(fridge_raw), -28.0)
    made["fridge_on"] = (y, 48, "fx", 0.5, "the fridge starts again, a while after she has gone")

    # -- encode, measure, pack
    beds, fx, length, onset = {}, {}, {}, {}
    total = 0
    for name, (y, kbps, group, gain, what) in made.items():
        m = encode(name, y, kbps)
        dec, _ = librosa.load(m, sr=SR, mono=True)
        b = open(m, "rb").read()
        b64 = base64.b64encode(b).decode()
        total += len(b64)
        (beds if group == "beds" else fx)[name] = b64
        length[name] = round(len(y) / SR, 4)
        env = frames_rms(dec.astype(np.float64), 0.002)
        on = int(np.argmax(db(env) > db(env.max()) - 20)) * 0.002
        onset[name] = round(on, 4)
        rep = report["sounds"].setdefault(name, {})
        rep.update({
            "what": what,
            "seconds": round(len(y) / SR, 3),
            "lufs": round(lufs(dec), 2),
            "true_peak_dbtp": round(true_peak(dec), 2),
            "sample_peak_dbfs": round(sample_peak(dec), 2),
            "clipped": int(np.sum(np.abs(dec) >= 0.999)),
            "kbps": kbps,
            "mp3_bytes": len(b),
            "base64_bytes": len(b64),
            "group": group,
            "planned_gain": gain,
            "lufs_out_at_gain": round(lufs(dec) + 20 * np.log10(gain * 0.8), 2),
        })

    head = "// Written by scripts/proof/29-atmos-bake.py: do not edit. {what}\n// Each is an mp3 as base64 (a module, so that it arrives where the page may fetch nothing). Phase 2: proof/sound.js plays them.\n"
    with open(os.path.join(OUT, "atmos-beds.js"), "w") as fh:
        fh.write(head.format(what="The house tone's two loops: rain on the window, the fridge down the hall."))
        fh.write(f"export default {json.dumps(beds)};\n")
    with open(os.path.join(OUT, "atmos-fx.js"), "w") as fh:
        fh.write(head.format(what="The atmosphere's one-shots: the door, the frame, the TV, the lamp, the clock, the house settling, the fridge."))
        fh.write(f"export default {json.dumps(fx)};\n")
        fh.write(f"export const LENGTH = {json.dumps(length)};\n")
        fh.write(f"export const ONSET = {json.dumps(onset)};\n")
        fh.write("// The lamp's level through the brownout, 60 a second (1 = as it was): main.js multiplies S.lampLevel by it, started with the buzz.\n")
        fh.write(f"export const BROWNOUT = {json.dumps(brown)};\n")
    sizes = {f: os.path.getsize(os.path.join(OUT, f)) for f in ("atmos-beds.js", "atmos-fx.js")}
    report["modules"] = sizes
    report["modules_total"] = sum(sizes.values())

    # -- the demo
    demo(made, report)
    with open(os.path.join(OUT, "report.json"), "w") as fh:
        json.dump(report, fh, indent=1)
    print(json.dumps({"modules": sizes, "total": report["modules_total"], "demo": report["demo"]}, indent=1))
    for n, r in report["sounds"].items():
        if isinstance(r, dict) and "lufs" in r:
            print(f"{n:16s} {r['seconds']:6.2f} s  {r['lufs']:7.2f} LUFS  TP {r['true_peak_dbtp']:6.2f}  out {r['lufs_out_at_gain']:7.2f}  {r['base64_bytes']:7d} B")
    for k, v in report["picks"].items():
        print(k, "->", v["picked"], {t: (d["score"], d["active_s"], d["harmonic"], d["flatness"]) for t, d in v["takes"].items()})


def pan(y, p):
    """Equal-power pan, p from -1 (left) to 1 (right)."""
    a = (p + 1) * np.pi / 4
    return np.stack([y * np.cos(a), y * np.sin(a)], axis=1)


def place(buf, y, at):
    i = int(at * SR)
    if i >= len(buf):
        return
    n = min(len(y), len(buf) - i)
    buf[i : i + n] += y[:n]


def looped(y, seconds, offset=0.0):
    n = int(seconds * SR)
    k = int(offset * SR) % len(y)
    reps = int(np.ceil((n + k) / len(y))) + 1
    # each pass crossfades into the next over 1.5 s, as sound.js's bed() does
    cross = int(min(1.5, len(y) / SR / 4) * SR)
    w = np.ones(len(y))
    w[:cross] = np.linspace(0, 1, cross)
    w[-cross:] = np.linspace(1, 0, cross)
    out = np.zeros(reps * (len(y) - cross) + cross)
    for r in range(reps):
        s = r * (len(y) - cross)
        out[s : s + len(y)] += y * w
    return out[k : k + n]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def demo(made, report):
    """40 s at the page's own levels (master 0.8): the house tone whole, she comes close (13 to 27 s) and it thins
    layer by layer to silence, the hall door creaks open in the silence (30 s), and as she draws back (35 s on) the
    house slowly comes back. The `near` curve is the one the plan gives sound.js."""
    L = 40.0
    n = int(L * SR)
    t = np.arange(n) / SR
    near = smooth(13, 21, t) * 0.7 + smooth(22.5, 27, t) * 0.3 - smooth(35, 40, t) * 0.8
    near = np.clip(near, 0, 1)
    master = 0.8
    out = np.zeros((n, 2))
    room, _ = librosa.load(os.path.join(ROOT, "assets-src/proof/pack-tmp/audio/room.mp3"), sr=SR, mono=False)
    room = room.T if room.ndim == 2 else np.stack([room, room], 1)
    music, _ = librosa.load(os.path.join(ROOT, "assets-src/proof/pack-tmp/audio/music.mp3"), sr=SR, mono=False)
    music = music.T if music.ndim == 2 else np.stack([music, music], 1)
    tv, _ = librosa.load(os.path.join(ROOT, "assets-src/proof/tv/sound/programme.mp3"), sr=SR, mono=True)
    # what the plan does with `near`
    g_rain = 1 - smooth(0.12, 0.5, near)
    g_air = 1 - smooth(0.45, 0.9, near)
    g_amb = 1 - 0.985 * smooth(0.5, 0.92, near)        # the TV and the music bed: down to -36 dB
    fridge_cut = float(t[np.argmax(near >= 0.6)]) if np.any(near >= 0.6) else None
    clock_stop = float(t[np.argmax(near >= 0.85)]) if np.any(near >= 0.85) else None
    # air (the page's room bed) and the music bed, as the page plays them
    air = np.stack([looped(room[:, c], L) for c in range(2)], 1) * 0.5
    mus = np.stack([looped(music[:, c], L, 3.0) for c in range(2)], 1) * 0.2
    tvs = lp(looped(tv, L, 20.0), 2400) * 0.3
    out += air * g_air[:, None] + (mus + pan(tvs, -0.35)) * g_amb[:, None]
    # rain: wide (two different places in the loop, one per ear), muffling as it goes
    rain = made["rain"][0]
    rl, rr = looped(rain, L, 0.0), looped(rain, L, 7.3)
    cutoff = 14000 - 12500 * smooth(0.05, 0.45, near)
    # (a moving low-pass in blocks of 50 ms)
    rain_st = np.zeros((n, 2))
    blk = int(0.05 * SR)
    zi = [None, None]
    for s in range(0, n, blk):
        f = float(cutoff[min(s, n - 1)])
        b, a = signal.butter(2, f, "lowpass", fs=SR)
        for c, src in enumerate((rl, rr)):
            if zi[c] is None:
                zi[c] = signal.lfilter_zi(b, a) * 0
            rain_st[s : s + blk, c], zi[c] = signal.lfilter(b, a, src[s : s + blk], zi=zi[c])
    out += rain_st * (0.5 * g_rain)[:, None]
    # the fridge, from the hall (right), until it shuts off
    fr = looped(made["fridge"][0], L, 2.0) * 0.35
    if fridge_cut is not None:
        i = int(fridge_cut * SR)
        fr[i:] = 0
        fr[max(0, i - 512) : i] *= np.linspace(1, 0, min(512, i))
        place_st = pan(made["fridge_off"][0] * 0.5, 0.45)
        tmp = np.zeros((n, 2))
        place(tmp, place_st, fridge_cut)
        out += tmp
    out += pan(fr, 0.45)
    # the clock (left, in the hall's far end): a tick a second, with a few milliseconds of play, until it stops
    tk, tc = made["clock_tick"][0] * 0.5, made["clock_tock"][0] * 0.5
    clock = np.zeros((n, 2))
    beat = 0.37
    i = 0
    while beat < L:
        if clock_stop is not None and beat >= clock_stop:
            break
        place(clock, pan(tk if i % 2 == 0 else tc, -0.3), beat + rng.normal(0, 0.003))
        beat += 1.0
        i += 1
    out += clock
    # the house settling twice while all is calm
    for at, k in ((5.2, "a"), (10.8, "c")):
        tmp = np.zeros((n, 2))
        place(tmp, pan(made[f"settle_{k}"][0] * 0.5, 0.2 if k == "a" else -0.15), at)
        out += tmp
    # the hall door creeps open (right), in the silence
    creak_at = 30.0
    tmp = np.zeros((n, 2))
    place(tmp, pan(made["door_creak_long"][0] * 0.5, 0.6), creak_at)
    out += tmp
    # the house coming back: the rain (above, by `near`), the fridge after a while
    if fridge_cut is not None:
        tmp = np.zeros((n, 2))
        place(tmp, pan(made["fridge_on"][0] * 0.5, 0.45), 38.2)
        out += tmp
    out *= master
    sf.write(DEMO, out.astype(np.float32), SR, subtype="PCM_24")
    # measure: whole, and each part
    parts = {"0-13 whole tone": (0, 13), "13-27 thinning": (13, 27), "27-30 silence": (27, 30), "30-34 creak": (30, 34), "34-40 return": (34, 40)}
    rep = {
        "file": os.path.relpath(DEMO, ROOT),
        "seconds": L,
        "lufs_integrated": round(lufs(out), 2),
        "true_peak_dbtp": round(true_peak(out), 2),
        "sample_peak_dbfs": round(sample_peak(out), 2),
        "clipped": int(np.sum(np.abs(out) >= 0.999)),
        "fridge_off_at": round(fridge_cut, 2) if fridge_cut else None,
        "clock_stops_at": round(clock_stop, 2) if clock_stop else None,
        "creak_at": creak_at,
        "parts": {},
    }
    for k, (a, b) in parts.items():
        seg = out[int(a * SR) : int(b * SR)]
        rms = float(20 * np.log10(np.sqrt(np.mean(seg**2)) + 1e-12))
        rep["parts"][k] = {"lufs": round(lufs(seg), 1) if rms > -90 else None, "rms_dbfs": round(rms, 1), "peak_dbfs": round(sample_peak(seg), 1)}
    report["demo"] = rep


if __name__ == "__main__":
    main()
