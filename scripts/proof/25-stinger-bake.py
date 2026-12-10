"""
The scare's stinger and its small sounds, made from nothing here (numpy and Pedalboard: no recording, nothing from
any film or game). Called by scripts/proof/18-sound-pack.mjs, in its own Python (assets-src/proof/pack-tmp/venv-audio):

  .../venv-audio/bin/python scripts/proof/25-stinger-bake.py <pack-tmp dir>

Writes, into <dir> (each whole beside its place, then renamed into it), mono, 44.1 kHz:

  sting_crack_a/b/c.mp3   a broadband crack: rises in under 5 ms, gone in 60 ms (three, each its own grain and colour;
                          two of the three are laid together on a hit)
  sting_sub.mp3           the weight under the hit: a sine falling 80 -> 38 Hz over 0.25 s, and with it a layer at
                          110-140 Hz (130 falling to 112, a little worn so it has partials) that a phone can play
  sting_cluster.mp3       a short dissonant cluster: minor seconds high up (E6, F6, F#6 and E5 under them), struck and
                          dying in 0.4 s (transposed on a hit by up to two semitones either way: sound.js)
  buzz.mp3                the lamp's buzz: a 120 Hz hum with its partials, 0.2 s, rough at the edges
  stingers.json           seconds, peak dBFS, onset, bytes of each, for the report; the onsets go into fx.js
                          `ONSET` with the screams'. These begin at their first sample: the onset is where they
                          first pass -40 dBFS (librosa's backtracked onset has a floor of about 23 ms on a sound
                          that starts at once, and is kept beside it as `librosa_onset`)

Each is put at a peak of -1.5 dBFS (sound.js sets how loud each is played; the hit as a whole is measured by
scripts/proof/25-scare-loudness.mjs).
"""
import json
import os
import subprocess
import sys

import librosa
import numpy as np
from pedalboard import HighpassFilter, LowpassFilter, Pedalboard, PeakFilter, Reverb
from pedalboard.io import AudioFile

SR = 44100
PEAK = -1.5
rng = np.random.default_rng(20261210)


def env(n, rise, decay, hold=0.0):
    t = np.arange(n) / SR
    e = np.where(t < rise, t / max(rise, 1e-6), 1.0)
    after = np.clip(t - rise - hold, 0, None)
    return (e * np.exp(-after / decay)).astype(np.float32)


def glide(f0, f1, seconds, n):
    t = np.arange(n) / SR
    k = np.clip(t / seconds, 0, 1)
    f = f0 * (f1 / f0) ** k
    return np.sin(2 * np.pi * np.cumsum(f) / SR).astype(np.float32)


def crack(seed, low, high, body):
    r = np.random.default_rng(seed)
    n = int(0.06 * SR)
    x = r.standard_normal(n).astype(np.float32)
    # (grit: the noise comes in bursts, as a thing splitting does)
    grit = (r.random(n) < 0.35).astype(np.float32) * 0.6 + 0.4
    x = Pedalboard([HighpassFilter(low), LowpassFilter(high)])(x * grit, SR)
    thump = glide(body * 1.6, body, 0.03, n) * env(n, 0.001, 0.012)
    y = x * env(n, 0.0015, 0.014) + 0.5 * thump
    y[-int(0.006 * SR):] *= np.linspace(1, 0, int(0.006 * SR), dtype=np.float32)
    return y


def sub():
    n = int(0.42 * SR)
    deep = glide(80, 38, 0.25, n) * env(n, 0.003, 0.14, hold=0.06)
    mid = glide(130, 112, 0.3, n) * env(n, 0.002, 0.09, hold=0.03)
    mid = np.tanh(2.2 * mid) / np.tanh(2.2)
    y = deep + 0.55 * mid
    y[-int(0.02 * SR):] *= np.linspace(1, 0, int(0.02 * SR), dtype=np.float32)
    return Pedalboard([LowpassFilter(900)])(y.astype(np.float32), SR)


def cluster():
    n = int(0.5 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n, np.float32)
    for f, a in ((1318.5, 1.0), (1396.9, 0.9), (1480.0, 0.75), (659.3, 0.5)):
        # (each a struck bar: a few partials not quite in tune with it, each dying at its own rate, and a beat)
        for p, (m, d) in enumerate(((1.0, 0.32), (2.76, 0.12), (5.4, 0.05))):
            y += (a / (p + 1) * np.sin(2 * np.pi * f * m * t + rng.random() * 6.28) * np.exp(-t / d) * (1 + 0.25 * np.sin(2 * np.pi * (5 + p) * t))).astype(np.float32)
    y *= env(n, 0.004, 10.0)
    y[-int(0.03 * SR):] *= np.linspace(1, 0, int(0.03 * SR), dtype=np.float32)
    return Pedalboard([Reverb(room_size=0.2, damping=0.5, wet_level=0.12, dry_level=0.9)])(y, SR)


def buzz():
    n = int(0.2 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n, np.float32)
    for h, a in ((1, 1.0), (2, 0.7), (3, 0.5), (4, 0.25), (5, 0.3), (7, 0.15)):
        y += (a * np.sin(2 * np.pi * 120 * h * t)).astype(np.float32)
    # (a bad contact: it catches and lets go)
    chop = np.repeat((rng.random(n // 220 + 1) < 0.8).astype(np.float32), 220)[:n]
    chop = np.convolve(chop, np.ones(40) / 40, mode="same")
    y = np.tanh(1.8 * y * chop) * env(n, 0.004, 1.0)
    y[-int(0.02 * SR):] *= np.linspace(1, 0, int(0.02 * SR), dtype=np.float32)
    return Pedalboard([HighpassFilter(90), PeakFilter(240, 3, 1.2)])(y.astype(np.float32), SR)


def write(y, path, kbit=64):
    y = y / max(np.abs(y).max(), 1e-9) * 10 ** (PEAK / 20)
    wav = f"{path}.tmp.wav"
    with AudioFile(wav, "w", SR, 1) as f:
        f.write(y[None, :].astype(np.float32))
    tmp = f"{path}.tmp.mp3"
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", wav, "-ac", "1", "-ar", str(SR), "-b:a", f"{kbit}k", tmp], check=True)
    os.remove(wav)
    os.replace(tmp, path)


def main():
    dir = sys.argv[1]
    made = {
        "sting_crack_a": crack(11, 1800, 16000, 190),
        "sting_crack_b": crack(23, 700, 9000, 140),
        "sting_crack_c": crack(37, 2600, 18000, 260),
        "sting_sub": sub(),
        "sting_cluster": cluster(),
        "buzz": buzz(),
    }
    out = {}
    for name, y in made.items():
        path = f"{dir}/{name}.mp3"
        write(y, path, 96 if name.startswith("sting_crack") or name == "sting_cluster" else 64)
        z, _ = librosa.load(path, sr=SR, mono=True)
        a = np.abs(z)
        on = librosa.onset.onset_detect(y=z, sr=SR, hop_length=64, backtrack=True, units="time")
        rise = int(np.argmax(a > 0.01))
        top = int(np.argmax(a))
        out[name] = {"seconds": round(len(z) / SR, 3), "peak": round(float(20 * np.log10(a.max())), 2), "onset": round(rise / SR, 4), "librosa_onset": round(float(on[0]) if len(on) else -1, 4), "rise_ms": round((top - rise) / SR * 1000, 2), "bytes": os.path.getsize(path)}
        print(f"{name:15} {out[name]['seconds']:5.2f} s  peak {out[name]['peak']:6.2f} dBFS  onset {out[name]['onset']:.4f} s  first rise to top {out[name]['rise_ms']:5.1f} ms  {out[name]['bytes']:6d} bytes")
    tmp = f"{dir}/stingers.json.tmp"
    with open(tmp, "w") as f:
        json.dump(out, f, indent=1)
    os.replace(tmp, f"{dir}/stingers.json")


main()
