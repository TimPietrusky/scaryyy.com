"""Numbers for raw or processed voice takes: seconds, speech span, voiced fraction (pyin: a whisper has ~none),
median pitch, spectral flatness. Usage: python 28-voice-probe.py file...  """
import sys
import numpy as np, librosa
for p in sys.argv[1:]:
    y, sr = librosa.load(p, sr=22050, mono=True)
    rms = librosa.feature.rms(y=y, hop_length=256)[0]
    db = 20*np.log10(rms+1e-9); alive = np.nonzero(db > db.max()-40)[0]
    span = (alive[-1]-alive[0])*256/sr if len(alive) else 0
    f0, vf, vp = librosa.pyin(y, fmin=60, fmax=700, sr=sr, hop_length=256)
    live = db > db.max()-30
    vfrac = float(np.mean(vf[live[:len(vf)]])) if live.any() else 0
    med = float(np.nanmedian(f0[vf])) if vf.any() else float('nan')
    flat = float(np.mean(librosa.feature.spectral_flatness(y=y)[0][live[:len(librosa.feature.spectral_flatness(y=y)[0])]] )) if live.any() else 0
    print(f"{p.split('/')[-1]:34} {len(y)/sr:5.2f}s span {span:5.2f}s voiced {vfrac:4.2f} f0 {med:6.1f}Hz flat {flat:.3f}")
