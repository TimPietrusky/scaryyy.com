"""Step 27 of the proof, part 6: the intro's render on a rented Linux GPU (run before 27-intro.py, in the same Blender).

    blender -b assets-src/proof/people.blend -P scripts/proof/27-intro-cloud.py -P scripts/proof/27-intro.py -- render samples=96 frames=0-239

people.blend was saved on the Mac: its outside pictures are named by the Mac's paths (the project, and the MPFB
add-on's folder). Here they are pointed at the same files inside the bundle (27-intro-bundle.sh puts the add-on's two
under ext/mpfb/), and any that is still missing stops the run before a frame is made: a missing picture renders pink.

plib.cycles() asks for Apple's Metal; here it is wrapped so the scene renders on the card (OptiX, else CUDA), and the
run stops if no card is found (a CPU render of 240 frames would take a day and look the same as nothing).
PROOF_GPU=CUDA picks CUDA over OptiX.
"""

import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import plib  # noqa: E402  (the same module 04-render.py and 27-intro.py import after this)

ROOT = plib.ROOT


def bundled_path(path):
    # Match the directories copied by 27-intro-bundle.sh on any workstation.
    if not os.path.isabs(path) or path.startswith("//"):
        return path
    for folder, target in (("/mpfb/data/", "ext/mpfb"), ("/assets-src/", "assets-src"),
                           ("/public/people/", "public/people")):
        _, found, relative = path.rpartition(folder)
        if found:
            return os.path.join(ROOT, target, relative)
    return path


moved, missing = 0, []
for img in bpy.data.images:
    if img.packed_file or img.source not in ("FILE", "SEQUENCE", "TILED"):
        continue
    p = img.filepath
    new = bundled_path(p)
    if new != p:
        img.filepath = new
        moved += 1
    if not os.path.exists(bpy.path.abspath(img.filepath)):
        missing.append((img.name, img.filepath))
print(f"intro-cloud: {moved} pictures pointed into the bundle; {len(missing)} missing", flush=True)
if missing:
    for n, p in missing:
        print("intro-cloud: MISSING", n, p, flush=True)
    sys.exit(2)

_cycles = plib.cycles


def cycles(scene, *a, **k):
    _cycles(scene, *a, **k)  # (its Metal fails here and says so; the rest of its settings stand)
    prefs = bpy.context.preferences.addons["cycles"].preferences
    used = []
    for kind in ([os.environ["PROOF_GPU"]] if os.environ.get("PROOF_GPU") else ["OPTIX", "CUDA"]):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        used = []
        for d in prefs.devices:
            d.use = d.type == kind
            if d.use:
                used.append(d.name)
        if used:
            break
    if not used:
        print("intro-cloud: no GPU found; stopping", flush=True)
        sys.exit(3)
    scene.cycles.device = "GPU"
    print(f"intro-cloud: rendering on {prefs.compute_device_type}: {', '.join(used)}", flush=True)


plib.cycles = cycles
