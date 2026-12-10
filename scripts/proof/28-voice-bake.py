"""
The ghost's voice and Jo's spoken lines, made ready offline (docs/proof/voice/PLAN.md). Pedalboard and librosa:

  assets-src/proof/pack-tmp/venv-audio/bin/python scripts/proof/28-voice-bake.py

Reads the raw takes in assets-src/proof/voice/raw/ (scripts/proof/28-voice-takes.mjs and 28-voice-sfx.mjs).
Writes, into assets-src/proof/voice/baked/:

  her_<take>_room.mp3   her, pitched down a little, close to the ear, in the living room's short echo
  her_<take>_far.mp3    the same heard from out before the room (outside it, at the glass): no top, more room,
                        6 dB down (the screams' `_far`, scripts/proof/24-scream-bake.py, with a cut that keeps a
                        whisper's air)
  jo_<take>_dry.mp3     Jo as he is, close and dry
  jo_<take>_room.mp3    Jo in the living room's echo (the same ROOM as the screams)
  bake.json             seconds, LUFS, true peak, bytes of each

Her hum is made here: a hum take cut into four notes and each moved to an original four-note phrase (Bb3 G3 A3
E3), off-key by a few tens of cents, the last note sagging; a second hum breaks off in its third note. Two takes
are reversed (a reverse-reverb swell into "Jo...", and "I never... left." backwards) and one is doubled.

Loudness: each file is set to its target integrated loudness (EBU R128, as decoded) and held at or under
TP_MAX dBTP true peak as decoded (measured with ffmpeg's ebur128 after encoding; made again if over).
"""
import json
import os
import subprocess
import sys

import librosa
import numpy as np
import pyloudnorm
from pedalboard import (Compressor, Gain, HighpassFilter, LowpassFilter, LowShelfFilter, PeakFilter, Pedalboard,
                        PitchShift, Reverb)
from pedalboard.io import AudioFile

SR = 44100
RAW = 'assets-src/proof/voice/raw'
OUT = 'assets-src/proof/voice/baked'
TP_MAX = -1.5

# ---- the rooms (the living room's, as the screams have it: scripts/proof/24-scream-bake.py)
ROOM = lambda: Pedalboard([HighpassFilter(60), Reverb(room_size=0.26, damping=0.62, wet_level=0.2, dry_level=0.86, width=0.75)])
FAR = lambda cut: Pedalboard([HighpassFilter(140), LowpassFilter(cut), Reverb(room_size=0.36, damping=0.72, wet_level=0.32, dry_level=0.7, width=0.5), LowpassFilter(cut * 1.6)])
# ---- her close to the ear: pitched down a little, the low end a close microphone gives a breath, a little air
CLOSE = lambda semis: Pedalboard([PitchShift(semis), HighpassFilter(70), LowShelfFilter(180, gain_db=5, q=0.7), PeakFilter(3800, gain_db=2, q=0.9),
                                  Compressor(threshold_db=-26, ratio=2.5, attack_ms=3, release_ms=80)])
JO = lambda: Pedalboard([HighpassFilter(80), Compressor(threshold_db=-24, ratio=2, attack_ms=5, release_ms=90)])

# ---- targets, LUFS integrated (the page's own: Jo's hm/grunt/rage -18.4, sigh -20.3, breath -22.0, gasp -21.4,
# jo_yelp -14.0, jo_scream -14.4; the room bed -23.6, the music -22.2: docs/proof/voice/README.md)
HER = -21.0
HER_BREATH = -22.0
FAR_DOWN = 6.0
JO_TALK = -18.5
JO_QUIET = -21.0
JO_SHOUT = -14.5

# ---- her takes: name: (raw file, keep from, keep to (s; None: to the end), target LUFS, pitch semitones)
HER_TAKES = {
    'jo': ('her_jo_a', 0.1, None, HER, -1.5),
    'jo_long': ('her_jo_b', 0.12, 2.3, HER, -1.5),
    'turn': ('her_turn', 0.1, None, HER, -1.5),
    'never': ('her_never_v2', 0.1, None, HER, -1.5),
    'sit': ('her_sit_v2', 0.1, None, HER, -1.5),
    'dont': ('her_dont', 0.1, None, HER, -1.5),
    'cold': ('her_cold_v2', 0.1, None, HER, -1.5),
    'shh': ('her_shh', 0.08, None, HER_BREATH, -1.0),
    'laugh': ('her_laugh', 0.08, 2.45, HER, -1.5),
    'inhale': ('her_inhale', 0.1, 1.9, HER_BREATH, -1.0),
}
# ---- Jo's: name: (raw file, keep from, keep to, target LUFS)
JO_TAKES = {
    'hello': ('jo_hello', 0.05, None, JO_TALK),
    'hello_b': ('jo_hello_b', 0.05, None, JO_TALK),
    'mara': ('jo_mara', 0.0, None, JO_TALK),
    'mara_b': ('jo_mara_b', 0.05, None, JO_QUIET),
    'whos': ('jo_whos', 0.05, None, JO_TALK),
    'laugh': ('jo_laugh', 0.02, 2.95, JO_QUIET),
    'okay': ('jo_okay', 0.05, None, JO_QUIET),
    'breath': ('jo_breath', 0.02, 2.6, JO_QUIET),
    'no': ('jo_no', 0.1, None, JO_TALK),
    'house': ('jo_house', 0.08, 3.35, JO_QUIET),
    'stop': ('jo_stop', 0.15, 3.1, JO_QUIET),
    'bolt': ('jo_bolt', 0.05, None, JO_SHOUT),
}

# ---- the hum: an original four-note phrase (midi), each note: (raw seconds from, to, target midi, cents off, sag)
MELODY_A = [(0.32, 0.80, 58, +30, 0), (2.28, 2.80, 55, -40, 0), (3.45, 3.98, 57, +25, 0), (0.95, 1.62, 52, -20, -75)]
MELODY_B = [(0.12, 0.64, 58, -25, 0), (1.40, 1.92, 55, +45, 0), (2.50, 2.82, 57, -35, 0)]


def read(path):
    with AudioFile(path).resampled_to(SR) as f:
        y = f.read(f.frames)
    return y.mean(0, keepdims=True).astype(np.float32)


def trim(y, top_db=45):
    """The silence at both ends cut (at -top_db from its loudest), a fade at each end."""
    level = np.abs(y[0])
    win = 256
    env = np.sqrt(np.convolve(level ** 2, np.ones(win) / win, mode='same'))
    alive = np.nonzero(env > env.max() * 10 ** (-top_db / 20))[0]
    if len(alive):
        a = max(0, alive[0] - int(0.01 * SR))
        b = min(y.shape[1], alive[-1] + int(0.03 * SR))
        y = y[:, a:b]
    return fades(y)


def fades(y, fin=0.006, fout=0.04):
    y = y.copy()
    n = min(int(fin * SR), y.shape[1] // 4)
    y[:, :n] *= np.linspace(0, 1, n, dtype=np.float32)
    n = min(int(fout * SR), y.shape[1] // 3)
    y[:, -n:] *= np.linspace(1, 0, n, dtype=np.float32) ** 1.5
    return y


def cut(y, a, b):
    return y[:, int(a * SR): (int(b * SR) if b else None)]


def tail(y, board, seconds=0.6):
    """Run a board with room for its tail, then cut back to where the tail has died (-60 dB)."""
    y = np.concatenate([y, np.zeros((1, int(seconds * SR)), np.float32)], axis=1)
    y = board(y, SR).mean(0, keepdims=True)
    env = np.abs(y[0])
    alive = np.nonzero(env > env.max() * 10 ** (-60 / 20))[0]
    y = y[:, : alive[-1] + 1] if len(alive) else y
    return fades(y, 0.002, 0.04)


def f0_median(y):
    f0, vf, _ = librosa.pyin(y[0], fmin=80, fmax=500, sr=SR, hop_length=512)
    return float(librosa.hz_to_midi(np.nanmedian(f0[vf]))) if vf.any() else None


def note(src, a, b, target, cents, sag):
    seg = cut(src, a - 0.03, b + 0.03)
    have = f0_median(seg)
    shift = target - have + cents / 100
    if not sag:
        return PitchShift(shift)(seg, SR)
    # the last note sags: four pieces, each a little flatter, crossfaded
    parts = np.array_split(np.arange(seg.shape[1]), 4)
    out = np.zeros_like(seg)
    xf = int(0.02 * SR)
    for i, idx in enumerate(parts):
        a0, b0 = max(0, idx[0] - xf), min(seg.shape[1], idx[-1] + 1 + xf)
        piece = PitchShift(shift + sag / 100 * (i / 3))(seg[:, a0:b0], SR)
        w = np.ones(b0 - a0, np.float32)
        if a0 > 0:
            w[: 2 * xf] = np.linspace(0, 1, 2 * xf)
        if b0 < seg.shape[1]:
            w[-2 * xf:] = np.linspace(1, 0, 2 * xf)
        out[:, a0:b0] += piece[:, : b0 - a0] * w
    return out


def join(notes, gap=0.05, xf=0.03):
    """The notes one after the other, each crossfaded into a small breath of space."""
    n = int(xf * SR)
    out = np.zeros((1, 0), np.float32)
    for k, seg in enumerate(notes):
        seg = seg.copy()
        seg[:, :n] *= np.linspace(0, 1, n)
        seg[:, -n:] *= np.linspace(1, 0, n)
        if k:
            out = np.concatenate([out, np.zeros((1, int(gap * SR)), np.float32)], axis=1)
        out = np.concatenate([out, seg], axis=1)
    return out


def hum(raw, melody, broken):
    src = read(f'{RAW}/{raw}.mp3')
    notes = [note(src, *m) for m in melody]
    # (the third note catches: 70 ms of it almost gone)
    k = notes[2]
    c = k.shape[1] // 2
    w = np.ones(k.shape[1], np.float32)
    dip = int(0.07 * SR)
    w[c - dip // 2: c - dip // 2 + dip] = np.hanning(dip) * -0.9 + 1
    notes[2] = k * w
    y = join(notes, gap=0.04 if not broken else 0.06)
    if broken:
        # broken off: the last note stops dead (12 ms), as if the breath went
        y = y[:, : y.shape[1] - int(0.04 * SR)]
        y[:, -int(0.012 * SR):] *= np.linspace(1, 0, int(0.012 * SR))
        return Pedalboard([HighpassFilter(70), LowShelfFilter(180, gain_db=4, q=0.7)])(y, SR)
    return fades(Pedalboard([HighpassFilter(70), LowShelfFilter(180, gain_db=4, q=0.7)])(y, SR), 0.02, 0.15)


def reverse_swell(y):
    """A reverse-reverb swell into the take: reversed, a long echo, reversed back."""
    r = y[:, ::-1].copy()
    r = tail(r, Pedalboard([Reverb(room_size=0.7, damping=0.5, wet_level=0.55, dry_level=0.6, width=0)]), 1.2)
    return fades(r[:, ::-1].copy(), 0.05, 0.04)


def doubled(y):
    """Doubled: a second voice four semitones under, 22 ms behind, 4 dB down."""
    lo = Gain(-4)(PitchShift(-4)(y, SR), SR)
    lo = np.concatenate([np.zeros((1, int(0.022 * SR)), np.float32), lo], axis=1)
    out = np.zeros((1, lo.shape[1]), np.float32)
    out[:, : y.shape[1]] += y
    out += lo
    return fades(out)


# ---- loudness and encoding
meter = pyloudnorm.Meter(SR)


def ebur(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    s = r[r.rfind('Summary:'):]
    i = float(s.split(' I:')[1].split('LUFS')[0])
    tp = float(s.split('Peak:')[-1].split('dBFS')[0])
    return i, tp


def encode(y, path, kbit, rate):
    wav = f'{path}.tmp.wav'
    with AudioFile(wav, 'w', SR, 1) as f:
        f.write(np.clip(y, -1, 1).astype(np.float32))
    tmp = f'{path}.tmp.mp3'
    subprocess.run(['ffmpeg', '-y', '-hide_banner', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', str(rate), '-b:a', f'{kbit}k', tmp], check=True)
    os.remove(wav)
    os.replace(tmp, path)


def level(y, target, path, kbit, rate):
    """Set to `target` LUFS as decoded, true peak at or under TP_MAX: soft-limited first, then the gain, checked."""
    g = target - meter.integrated_loudness(y[0].astype(np.float64))
    for _ in range(6):
        z = Gain(g)(y, SR)
        # a soft limit on the few peaks a whisper's consonants throw (only what is over -3 dBFS is touched)
        over = np.abs(z) > 10 ** (-3 / 20)
        if over.any():
            t = 10 ** (-3 / 20)
            z = np.where(over, np.sign(z) * (t + (1 - t) * np.tanh((np.abs(z) - t) / (1 - t))), z).astype(np.float32)
        encode(z, path, kbit, rate)
        i, tp = ebur(path)
        if tp > TP_MAX:
            # the peaks are too high for this loudness: compress harder and go again
            y = Compressor(threshold_db=-20, ratio=4, attack_ms=1, release_ms=60)(y, SR)
            g = target - meter.integrated_loudness(y[0].astype(np.float64))
            continue
        if abs(i - target) <= 0.4:
            break
        g += target - i
    return i, tp


def main():
    os.makedirs(OUT, exist_ok=True)
    made = {}

    def put(name, y, target, kind):
        kbit, rate = {'room': (40, 32000), 'far': (16, 16000), 'dry': (32, 32000), 'joroom': (24, 24000)}[kind]
        path = f'{OUT}/{name}.mp3'
        # (a tap is answered at once: nothing more than 10 ms before the take is within 40 dB of its loudest)
        env = np.abs(y[0])
        first = np.nonzero(env > env.max() * 10 ** (-40 / 20))[0]
        if len(first) and first[0] > int(0.01 * SR):
            y = fades(y[:, first[0] - int(0.01 * SR):], 0.008, 0.001)
        i, tp = level(y, target, path, kbit, rate)
        secs = float(librosa.get_duration(path=path))
        made[name] = {'seconds': round(secs, 3), 'lufs': round(i, 1), 'true_peak': round(tp, 1), 'bytes': os.path.getsize(path), 'kbit': kbit, 'rate': rate}
        print(f'{name:22} {secs:5.2f} s  {i:6.1f} LUFS  TP {tp:5.1f} dBTP  {made[name]["bytes"]:6d} B', flush=True)

    def her(name, close, target):
        put(f'her_{name}_room', tail(close, ROOM()), target, 'room')
        put(f'her_{name}_far', tail(close, FAR(2600)), target - FAR_DOWN, 'far')

    for name, (raw, a, b, target, semis) in HER_TAKES.items():
        y = trim(cut(read(f'{RAW}/{raw}.mp3'), a, b))
        close = trim(CLOSE(semis)(y, SR))
        if name == 'laugh':
            # the laugh breaks: it stops dead (10 ms), mid-breath
            close[:, -int(0.01 * SR):] *= np.linspace(1, 0, int(0.01 * SR))
        her(name, close, target)
        if name == 'jo':
            her('jo_rev', reverse_swell(close), target)
        if name == 'never':
            her('never_rev', fades(close[:, ::-1].copy(), 0.03, 0.06), target)
        if name == 'dont':
            her('dont_dbl', doubled(close), target)
    her('hum', hum('her_hum_src_a', MELODY_A, False), HER_BREATH)
    her('hum_broken', hum('her_hum_src_b', MELODY_B, True), HER_BREATH)

    for name, (raw, a, b, target) in JO_TAKES.items():
        y = trim(JO()(trim(cut(read(f'{RAW}/{raw}.mp3'), a, b)), SR))
        put(f'jo_{name}_dry', y, target, 'dry')
        put(f'jo_{name}_room', tail(y, ROOM()), target, 'joroom')

    with open(f'{OUT}/bake.json.tmp', 'w') as f:
        json.dump(made, f, indent=1)
    os.replace(f'{OUT}/bake.json.tmp', f'{OUT}/bake.json')
    worst = max(v['true_peak'] for v in made.values())
    print(f'{len(made)} files, {sum(v["bytes"] for v in made.values())} bytes, worst true peak {worst} dBTP')
    if worst > TP_MAX:
        sys.exit(1)


main()
