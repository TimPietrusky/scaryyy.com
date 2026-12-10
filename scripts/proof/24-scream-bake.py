"""
Queue item 4 of PLAN.md: the screams, as they are heard where she is. Offline, with Pedalboard; onsets with librosa.

  assets-src/proof/pack-tmp/venv-audio/bin/python scripts/proof/24-scream-bake.py <pack-tmp dir> <her scream mp3>

Called by scripts/proof/18-sound-pack.mjs after it has levelled Jo's voice (it reads <dir>/jo_scream.mp3 and
<dir>/jo_scream_b.mp3 from there). Writes, into <dir>:

  scare_room.mp3, jo_scream_room.mp3, jo_scream_b_room.mp3   in the living room: its short echo
  scare_far.mp3,  jo_scream_far.mp3,  jo_scream_b_far.mp3    heard from out before the room (she is outside it,
                                                             or at the glass): the top lost, quieter, more room
  onsets.json   where each scream begins, seconds into the decoded mp3 (librosa onset, backtracked), the
                originals included: sound.js starts a scream so that this lands on the hit frame
  bake.json     what was made: seconds, peak dBFS, bytes, onset, for the report

Every file is written whole beside its place and renamed into it. Peaks are held at or under PEAK dBFS as decoded
(an mp3 can come back a little over what was put in: it is measured and made again if it does).
"""
import json
import os
import subprocess
import sys

import librosa
import numpy as np
from pedalboard import Gain, HighpassFilter, LowpassFilter, Pedalboard, Reverb
from pedalboard.io import AudioFile

SR = 44100
PEAK = -1.0  # the most any of them may reach, dBFS, decoded

# The room: a living room of a few metres with soft furniture, a third of a second or so of answer.
ROOM = lambda: Pedalboard([HighpassFilter(60), Reverb(room_size=0.26, damping=0.62, wet_level=0.2, dry_level=0.86, width=0.75)])
# Out before the room: what comes through the room's open side and the glass, from farther: no top, more of the room.
FAR = lambda cut: Pedalboard([HighpassFilter(140), LowpassFilter(cut), Reverb(room_size=0.36, damping=0.72, wet_level=0.32, dry_level=0.7, width=0.5), LowpassFilter(cut * 1.6)])

# name: (source, chain, peak dBFS it is put at, kbit/s, channels)
def plan(dir, her):
    return {
        "scare_room": (her, ROOM(), -1.2, 96, 2),
        "scare_far": (her, FAR(2200), -2.5, 64, 1),
        "jo_scream_room": (f"{dir}/jo_scream.mp3", ROOM(), -1.2, 72, 1),
        "jo_scream_far": (f"{dir}/jo_scream.mp3", FAR(1300), -6.0, 48, 1),
        "jo_scream_b_room": (f"{dir}/jo_scream_b.mp3", ROOM(), -1.2, 72, 1),
        "jo_scream_b_far": (f"{dir}/jo_scream_b.mp3", FAR(1300), -6.0, 48, 1),
    }


def read(path):
    with AudioFile(path).resampled_to(SR) as f:
        return f.read(f.frames)


def peak_db(y):
    return float(20 * np.log10(max(np.abs(y).max(), 1e-9)))


def decoded(path):
    y, _ = librosa.load(path, sr=SR, mono=False)
    return y


def onset(path):
    y = decoded(path)
    m = y if y.ndim == 1 else y.mean(0)
    on = librosa.onset.onset_detect(y=m, sr=SR, hop_length=64, backtrack=True, units="time")
    return float(on[0]) if len(on) else 0.0


def encode(y, path, kbit, channels):
    wav = f"{path}.tmp.wav"
    with AudioFile(wav, "w", SR, y.shape[0]) as f:
        f.write(y.astype(np.float32))
    tmp = f"{path}.tmp.mp3"
    subprocess.run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", wav, "-ac", str(channels), "-ar", str(SR), "-b:a", f"{kbit}k", tmp], check=True)
    os.remove(wav)
    os.replace(tmp, path)


def bake(src, board, peak, kbit, channels, out):
    dry = read(src)
    # (room for the tail: half a second of nothing after it, then cut back to where it has died)
    y = np.concatenate([dry, np.zeros((dry.shape[0], SR // 2), np.float32)], axis=1)
    y = board(y, SR)
    level = np.abs(y).max(0)
    alive = np.nonzero(level > 10 ** (-62 / 20) * level.max())[0]
    y = y[:, : alive[-1] + 1 if len(alive) else y.shape[1]]
    n = min(int(0.04 * SR), y.shape[1])
    y[:, -n:] *= np.linspace(1, 0, n, dtype=np.float32)
    want = peak
    for _ in range(4):
        z = Gain(want - peak_db(y))(y, SR)
        encode(z, out, kbit, channels)
        got = peak_db(decoded(out))
        if got <= PEAK:
            break
        want -= got - PEAK + 0.15
    return got


def main():
    dir, her = sys.argv[1], sys.argv[2]
    onsets = {"scare": onset(her), "jo_scream": onset(f"{dir}/jo_scream.mp3"), "jo_scream_b": onset(f"{dir}/jo_scream_b.mp3")}
    made = {}
    for name, (src, board, peak, kbit, channels) in plan(dir, her).items():
        out = f"{dir}/{name}.mp3"
        got = bake(src, board, peak, kbit, channels, out)
        onsets[name] = onset(out)
        made[name] = {"seconds": round(librosa.get_duration(path=out), 3), "peak": round(got, 2), "bytes": os.path.getsize(out), "onset": round(onsets[name], 4), "kbit": kbit, "channels": channels}
        print(f"{name:18} {made[name]['seconds']:6.2f} s  peak {got:6.2f} dBFS  onset {onsets[name]:.4f} s  {made[name]['bytes']:6d} bytes")
    for name in ("scare", "jo_scream", "jo_scream_b"):
        print(f"{name:18} onset {onsets[name]:.4f} s (as it is)")
    for file, body in (("onsets.json", {k: round(v, 4) for k, v in onsets.items()}), ("bake.json", made)):
        tmp = f"{dir}/{file}.tmp"
        with open(tmp, "w") as f:
            json.dump(body, f, indent=1)
        os.replace(tmp, f"{dir}/{file}")


main()
