"""
Listen-check by numbers for the voice takes and the demo (docs/proof/voice/README.md):
each take as decoded: seconds, integrated LUFS and true peak (ffmpeg ebur128), clipped samples (|x| >= 0.999),
lead (ms before the first sample over -50 dBFS), tail (the last 30 ms' level against the take's loudest 30 ms:
a fade ends far down; a cut-off ends high), and the hum's four notes (pyin). Then the demo: integrated, short-term
max and momentary max LUFS, true peak, clipped samples, the level of its first and last 0.3 s.
  assets-src/proof/pack-tmp/venv-audio/bin/python scripts/proof/28-voice-listen.py
Writes docs/proof/voice/check.json.
"""
import json, subprocess, sys
import numpy as np, librosa
B = 'assets-src/proof/voice/baked'
bake = json.load(open(f'{B}/bake.json'))

def ebur(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr
    s = r[r.rfind('Summary:'):]
    i = float(s.split(' I:')[1].split('LUFS')[0])
    tp = float(s.split('Peak:')[-1].split('dBFS')[0])
    mom = [float(x.split('M:')[1].split()[0]) for x in r.splitlines() if ' M:' in x and 'TARGET' in x]
    st = [float(x.split('S:')[1].split()[0]) for x in r.splitlines() if ' S:' in x and 'TARGET' in x]
    return i, tp, (max(mom) if mom else None), (max(st) if st else None)

out = {'takes': {}, 'demo': {}}
for name in sorted(bake):
    p = f'{B}/{name}.mp3'
    y, sr = librosa.load(p, sr=44100, mono=True)
    i, tp, _, _ = ebur(p)
    clip = int(np.sum(np.abs(y) >= 0.999))
    over = np.nonzero(np.abs(y) > 10 ** (-50 / 20))[0]
    lead = over[0] / sr * 1000 if len(over) else None
    w = int(0.03 * sr)
    frames = np.sqrt(np.convolve(y ** 2, np.ones(w) / w, mode='valid'))
    tail_db = 20 * np.log10(np.sqrt(np.mean(y[-w:] ** 2)) + 1e-9) - 20 * np.log10(frames.max() + 1e-9)
    out['takes'][name] = {'seconds': round(len(y) / sr, 3), 'lufs': i, 'true_peak': tp, 'clipped': clip, 'lead_ms': round(lead, 1), 'tail_db': round(float(tail_db), 1), 'bytes': bake[name]['bytes']}
# the hum's notes: median pitch of each voiced stretch
for name in ('her_hum_room', 'her_hum_broken_room'):
    y, sr = librosa.load(f'{B}/{name}.mp3', sr=22050)
    f0, vf, _ = librosa.pyin(y, fmin=80, fmax=500, sr=sr, hop_length=256)
    # (a new note where the voice stops, or where the pitch moves more than 1.2 semitones within 4 frames and stays)
    m = np.where(vf & ~np.isnan(f0), librosa.hz_to_midi(np.nan_to_num(f0, nan=1.0)), np.nan)
    notes, run = [], []
    for k in range(len(m)):
        if np.isnan(m[k]):
            if len(run) > 12: notes.append(run)
            run = []
            continue
        if len(run) > 8 and abs(np.median(m[k:k + 4]) - np.median(run[-6:])) > 1.2 and abs(m[min(k + 6, len(m) - 1)] - np.median(run[-6:])) > 1.2:
            notes.append(run)
            run = []
        run.append(m[k])
    if len(run) > 12: notes.append(run)
    out['takes'][name]['notes'] = [f'{librosa.midi_to_note(round(np.median(r)))} {100 * (np.median(r) - round(np.median(r))):+.0f}c' for r in notes]
# the demo
p = 'docs/proof/voice/demo.wav'
y, sr = librosa.load(p, sr=None, mono=False)
i, tp, mom, st = ebur(p)
lvl = lambda a: round(float(20 * np.log10(np.sqrt(np.mean(a ** 2)) + 1e-9)), 1)
out['demo'] = {'seconds': round(y.shape[1] / sr, 3), 'lufs': i, 'true_peak': tp, 'momentary_max': mom, 'short_term_max': st, 'clipped': int(np.sum(np.abs(y) >= 0.999)),
               'first_0_3s_dbfs': lvl(y[:, : int(0.3 * sr)]), 'last_0_3s_dbfs': lvl(y[:, -int(0.3 * sr):]), 'first_sample': float(np.abs(y[:, 0]).max()), 'last_sample': float(np.abs(y[:, -1]).max())}
json.dump(out, open('docs/proof/voice/check.json', 'w'), indent=1)
T = out['takes']
print(f"{len(T)} takes; LUFS {min(t['lufs'] for t in T.values())}..{max(t['lufs'] for t in T.values())}; worst TP {max(t['true_peak'] for t in T.values())}; clipped {sum(t['clipped'] for t in T.values())}; lead max {max(t['lead_ms'] for t in T.values())} ms")
print('tails over -30 dB (not faded out):', {k: v['tail_db'] for k, v in T.items() if v['tail_db'] > -30})
print('hum notes:', T['her_hum_room']['notes'], '| broken:', T['her_hum_broken_room']['notes'])
print('demo:', out['demo'])
bad = max(t['true_peak'] for t in T.values()) > -1.5 or sum(t['clipped'] for t in T.values()) or out['demo']['clipped']
sys.exit(1 if bad else 0)
