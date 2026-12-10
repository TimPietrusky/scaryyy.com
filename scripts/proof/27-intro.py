"""Step 27 of the proof: the intro. Ten seconds of the living room, path-traced, after the page's black and title
(intro.js): her point of view, arriving and watching him. Four shots cut as a film is, the last landing on the
game's own frame.

    blender -b assets-src/proof/people.blend -P scripts/proof/27-intro.py -- <what> [frames=a-b|a,b,c] [samples=N] [pct=P]

  what   look     a few frames (`frames`, or one from each shot and the dip), as EXR in assets-src/proof/intro/look-exr/,
                  half size but the last frame; grade them with 27-intro-grade.py frames src=look-exr dst=look-png
         render   every frame (or `frames`), to assets-src/proof/intro/exr/f0000.exr ... (linear light, denoised);
                  frames already there are kept (delete or move them to make them again)
  While assets-src/.perf-quiet exists (a perf window), it waits at the next frame boundary. Run it under nice -n 19.

The room is the room the game shows (04-render.py's `room2`: the couch mended, the television a lit screen):
nothing in it is moved, added or exchanged. Jo is the game's Jo (jo-next): the film's Jo from people.blend with
step 26's two fixes to his body (his elbows where a man's are, his clothes weighted from a man's body), sitting
as he sits in the game, breathing his idle. The pale woman is not in it: the clip is what she sees. The
television shows what the page's programme shows at that moment of its clock (27-intro-tv.mjs, which counts the
page's black and title), and throws that shot's light.

The shots (game axes: x right, y up, z toward the open front; metres; 24 frames a second; seconds of the clip):
  2  0.00-2.75  the dark hall: a slow, unsteady creep toward the living room's open door, its edge sliding past
                close by; Jo far off on the couch
  3  2.75-4.75  an insert, 70 mm at f/1.8: Jo's face from his left, lit by the set alone (the lamp is light-linked
                off him for this shot: a cinematographer's cheat; the room behind him keeps it)
  4  4.75-6.25  an insert: the lamp from below; its bulb dips once (DIP), going red as a filament does
  5  6.25-10.0  from behind and to the right of the couch, an arc onto the game's line while the framing tightens
                to the game's crop and the lens lengthens to orthographic: the room flattens into the game's camera
                and crop (main.js view(): zoom 1.042, pan). It lands early and holds; its last frame IS the game's.
"""
import json
import math
import os
import runpy
import sys
import time

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
WHAT = ARGV[0] if ARGV else "look"
OPT = {a.split("=")[0]: (a.split("=", 1)[1] if "=" in a else True) for a in ARGV[1:]}

# 04-render.py's setup, run as it is, with nothing to render: its room2 set-up, its scene lists and plib's Cycles.
sys.argv = [sys.argv[0], "--", "none"]
R = runpy.run_path(os.path.join(HERE, "04-render.py"), run_name="render04")
import plib  # noqa: E402

scene = bpy.context.scene
OUT = os.path.join(plib.SRC, "intro")
EXR = os.path.join(OUT, "exr")
os.makedirs(EXR, exist_ok=True)
FPS = 24
W, H = 1280, 720
TV = json.load(open(os.path.join(OUT, "tv.json")))  # (27-intro-tv.mjs: its clock already counts the page's black and title)
N = len(TV["frames"])
REPORT = {"times": {}}

# ------------------------------------------------------------------ the room as the game has it
R["room2_setup"]()
# (room2_setup hides everybody: Jo comes back, she stays out)
for o in R["people"]:
    o.hide_render = o.get("person") != "jo"
scene.render.film_transparent = False

# ------------------------------------------------------------------ Jo as the game has him (jo-next): step 26's fixes 1 and 2
if "nofix" not in OPT:
    src = open(os.path.join(HERE, "26-jo-rebuild.py")).read()
    a = src.index("# ------------------------------------------------------------------ 1. his elbows")
    b = src.index("# ------------------------------------------------------------------ his spaces")
    rig = bpy.data.objects["jorig"]
    for o in (bpy.data.objects[n] for n in ("jo_body", "jo_skin", "jo_eyes")):
        for m in o.modifiers:
            if m.type == "SUBSURF":
                m.show_viewport = False
    scene.frame_set(0)
    bpy.context.view_layer.update()
    ns = {"bpy": bpy, "np": __import__("numpy"), "math": math, "os": os, "sys": sys, "rig": rig, "OPT": {}, "REPORT": {}, "plib": plib, "Vector": Vector, "Matrix": Matrix}
    t = time.time()
    exec(compile(src[a:b], "26-jo-rebuild.py (fixes 1, 2)", "exec"), ns)
    for o in (bpy.data.objects[n] for n in ("jo_body", "jo_skin", "jo_eyes")):
        for m in o.modifiers:
            if m.type == "SUBSURF":
                m.show_viewport = True
    REPORT["jo_next"] = {k: v for k, v in ns["REPORT"].items()}
    print("intro: jo-next fixes in", round(time.time() - t, 1), "s", json.dumps(REPORT["jo_next"])[:400], flush=True)

# ------------------------------------------------------------------ the television: the programme's sheet on the glass
tv = scene.objects["tv-screen"]
mat = tv.material_slots[0].material
nt = mat.node_tree
film = nt.nodes["film"]
plain = film.image
PLAIN_LIN = 0.5 if plain.is_float or plain.colorspace_settings.name.lower() in ("linear", "linear rec.709", "non-color") else ((0.5 + 0.055) / 1.055) ** 2.4
sheet = bpy.data.images.load(os.path.join(OUT, "show_full.png"), check_existing=True)
sheet.colorspace_settings.name = "sRGB"
film.image = sheet
film.extension = "EXTEND"
film.interpolation = "Cubic"
mapping = nt.nodes.new("ShaderNodeMapping")
coord = nt.nodes.new("ShaderNodeTexCoord")
uv_in = film.inputs["Vector"].links[0].from_socket if film.inputs["Vector"].is_linked else coord.outputs["UV"]
nt.links.new(uv_in, mapping.inputs["Vector"])
nt.links.new(mapping.outputs["Vector"], film.inputs["Vector"])
# The page puts the picture on the glass at GLASS (1.9) times the blank screen the room was rendered with.
gain = nt.nodes.new("ShaderNodeMix")
gain.data_type = "RGBA"
gain.blend_type = "MULTIPLY"
gain.inputs["Factor"].default_value = 1.0
gain.inputs["B"].default_value = (1.9 * PLAIN_LIN,) * 3 + (1.0,)
outs = [l for l in nt.links if l.from_node == film and l.from_socket.name == "Color"]
for l in outs:
    to = l.to_socket
    nt.links.remove(l)
    nt.links.new(gain.outputs["Result"], to)
nt.links.new(film.outputs["Color"], gain.inputs["A"])
tv_light = scene.objects["tv_light"]
TV_WATTS = 34.0
print("intro: tv glass, plain screen", plain.colorspace_settings.name, "->", round(PLAIN_LIN, 4), "linear; links", [(l.from_node.name, l.to_node.name) for l in nt.links], flush=True)


def set_tv(f):
    fr = TV["frames"][min(f, N - 1)]
    x, y, w, h = fr["rect"]
    # (the sheet's rect is y down; Blender's image is y up: the screen's uv 0..1 onto that rect)
    mapping.inputs["Location"].default_value = (x, 1.0 - y - h, 0.0)
    mapping.inputs["Scale"].default_value = (w, h, 1.0)
    L = fr["light"]
    top = max(L)
    tv_light.data.color = tuple(c / top for c in L)
    tv_light.data.energy = TV_WATTS * top


# ------------------------------------------------------------------ the camera
G = lambda x, y, z: Vector((x, -z, y))  # noqa: E731  (a point of the game's, in Blender's axes)
cam_data = bpy.data.cameras.new("intro")
cam = bpy.data.objects.new("intro", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.sensor_fit = "HORIZONTAL"
cam_data.sensor_width = 36.0
PITCH = plib.PITCH
FWD = Vector((0.0, math.cos(PITCH), -math.sin(PITCH)))  # the game camera's view, in Blender's axes
UPV = Vector((0.0, math.sin(PITCH), math.cos(PITCH)))
RIGHT = Vector((1.0, 0.0, 0.0))
# The plane of the game's frame (plib.make_camera): where its centre is, and its size.
GZ_PLANE = 2.3


def plane_point(u, v):
    """A point of the game frame's plane, from its picture coordinates in metres (u across, v up)."""
    gy = (v + GZ_PLANE * math.sin(PITCH)) / math.cos(PITCH)
    return G(u, gy, GZ_PLANE)


# The game's crop of its frame at the hand-off (main.js view(): zoom 1.042, pan as at its start).
ZOOM = 1.042
PAN = (0.0, -0.002 + 0.0008 * math.sin(1.0))
U_END = plib.X0 + (0.5 + PAN[0]) * plib.FRAME_W
V_END = plib.V_TOP - (0.5 + PAN[1]) * plib.FRAME_H
W_END = plib.FRAME_W / ZOOM

ease = lambda t: t * t * (3 - 2 * t)  # noqa: E731
lerp = lambda a, b, t: a + (b - a) * t  # noqa: E731
vlerp = lambda a, b, t: a.lerp(b, t)  # noqa: E731


def drift_ease(t, k=0.25):
    """A dolly that is already moving at the cut and settles a little: mostly even pace."""
    return (1 - k) * t + k * ease(t)


# v2: her point of view. The black and the title before the first shot are the page's (intro.js), not frames.
SHOTS = [
    # name, first frame, frames, camera from, to (game axes), look from, to, lens mm, f-stop, focus point, handheld
    # 2. the dark hall: a slow creep toward the open door, unsteady, the door's edge sliding past close by; Jo far off
    {"name": "hall", "f0": 0, "n": 66, "p0": (6.75, 1.44, 3.13), "p1": (6.05, 1.41, 3.1), "l0": (1.7, 0.95, 1.85), "l1": (1.75, 0.93, 1.9), "mm": 35, "fstop": 2.8, "focus": (1.9, 1.15, 2.85), "hand": 1.0},
    # 3. an insert, long lens, shallow: Jo's face from his left, the set's colours on it, his eyes on the screen
    {"name": "face", "f0": 66, "n": 48, "p0": (0.9, 1.27, 2.83), "p1": (0.94, 1.27, 2.81), "l0": (1.9, 1.2, 2.86), "l1": (1.9, 1.2, 2.86), "mm": 70, "fstop": 1.8, "focus": (1.86, 1.3, 2.8), "hand": 0.25},
    # 4. the glimpse: a wide from Jo's left, past him to the hall door behind him. The lamp dips; for those frames she
    #    stands in the doorway, dark against the hall; the light comes back and she is gone
    {"name": "glimpse", "f0": 114, "n": 36, "p0": (0.74, 1.28, 1.98), "p1": (0.77, 1.27, 2.0), "l0": (3.47, 1.03, 3.27), "l1": (3.47, 1.03, 3.25), "mm": 35, "fstop": 4.0, "focus": (2.9, 1.1, 2.6), "hand": 0.3},
    # 5. from behind and to the right of the couch, an arc round to the front while the lens closes in and the room
    #    flattens, onto the game's camera and the game's crop; it lands early and holds
    {"name": "out", "f0": 150, "n": 90},
]
LAST = SHOTS[-1]["f0"] + SHOTS[-1]["n"] - 1
# The lamp's dip in shot 4 (frames of the clip): its level, then back. A filament dimming goes red (main.js).
DIP = {126: 0.5, 127: 0.14, 128: 0.06, 129: 0.05, 130: 0.05, 131: 0.06, 132: 0.05, 133: 0.08, 134: 0.45, 135: 0.9}
# ...and while it is down she is in the doorway (seven frames), facing Jo; never in any other frame.
SHE = range(127, 134)
SHE_AT = (5.12, 2.95)   # (game x, z: in the living room's door, a step into the hall)


def look(p, at):
    d = (at - p).normalized()
    return d.to_track_quat("-Z", "Y").to_matrix().to_4x4()


def hand(f, k):
    """A held camera's slow sway: a few unrelated slow waves, never a sine you can see (radians, metres)."""
    t = f / FPS
    yaw = 0.0042 * math.sin(t * 2.1 + 0.4) + 0.0021 * math.sin(t * 5.3 + 1.9) + 0.0009 * math.sin(t * 11.7)
    pitch = 0.0033 * math.sin(t * 1.7 + 2.2) + 0.0017 * math.sin(t * 4.6 + 0.3) + 0.0008 * math.sin(t * 9.9 + 1.0)
    roll = 0.0035 * math.sin(t * 1.3 + 1.1) + 0.0012 * math.sin(t * 3.9)
    bob = 0.006 * math.sin(t * 3.4 + 0.7) + 0.003 * math.sin(t * 7.1)
    return yaw * k, pitch * k, roll * k, bob * k


def set_camera(f):
    s = next((x for x in SHOTS if x["f0"] <= f < x["f0"] + x["n"]), SHOTS[-1])
    t = min(1.0, (f - s["f0"]) / max(1, s["n"] - 1))
    if s["name"] != "out":
        e = drift_ease(t)
        p = vlerp(G(*s["p0"]), G(*s["p1"]), e)
        at = vlerp(G(*s["l0"]), G(*s["l1"]), e)
        yaw, pitch, roll, bob = hand(f, s["hand"])
        p = p + Vector((0, 0, bob))
        cam_data.type = "PERSP"
        cam_data.lens = s["mm"]
        cam_data.shift_x = cam_data.shift_y = 0.0
        cam_data.clip_start, cam_data.clip_end = 0.05, 200.0
        cam_data.dof.use_dof = True
        cam_data.dof.aperture_fstop = s["fstop"]
        cam_data.dof.focus_distance = (G(*s["focus"]) - p).length
        sway = Matrix.Rotation(yaw, 4, "Y") @ Matrix.Rotation(pitch, 4, "X") @ Matrix.Rotation(roll, 4, "Z")
        cam.matrix_world = Matrix.Translation(p) @ look(p, at) @ sway
        return s["name"], t
    # 5: the plane of the game's frame is framed from 5.9 m across to the game's crop (a slow push), while the
    # camera swings from 28 degrees to the right of the game's line onto it, and from 4.4 m off to as far as an
    # orthographic camera is (1/distance to 0), and from 17 to the game's 9 degrees down (the room has no ceiling over its front, as the game's cutaway has none: tipped down, the frame starts under it). Orthographic at the end.
    cam_data.dof.use_dof = False
    e = ease(min(1.0, t * 1.12))  # (lands ten frames early and holds: the game takes over from a still frame)
    e2 = 1 - (1 - e) ** float(OPT.get("qexp", 2.2))
    u = lerp(2.55, U_END, e)
    v = lerp(0.72, V_END, e)
    w = lerp(5.9, W_END, e)
    q = lerp(1 / 4.4, 0.0, e2)
    yaw = math.radians(lerp(float(OPT.get("yaw0", 28.0)), 0.0, e))
    pitch = math.radians(lerp(17.0, math.degrees(PITCH), e))
    centre = plane_point(u, v)
    rot = Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(math.radians(90) - pitch, 4, "X")
    fwd = (rot.to_3x3() @ Vector((0.0, 0.0, -1.0))).normalized()
    if q < 1 / 900.0 and e >= 1.0:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = w
        cam_data.clip_start, cam_data.clip_end = 1.0, 200.0
        cam.matrix_world = Matrix.Translation(centre - fwd * 40.0) @ rot
    else:
        d = 1.0 / max(q, 1 / 2000.0)
        cam_data.type = "PERSP"
        cam_data.lens = 36.0 * d / w
        cam_data.clip_start, cam_data.clip_end = max(0.05, d - 6.0), d + 60.0
        cam.matrix_world = Matrix.Translation(centre - fwd * d) @ rot
    return "out", t


# ------------------------------------------------------------------ her, for the glimpse
# Her film figure (03-people.py: her body, hands and hair on `ghost_pivot`), moved from her spot by the bookcase into
# the hall door and turned to face Jo. Hidden in every frame but SHE.
pivot = bpy.data.objects["ghost_pivot"]
HER = [o for o in scene.objects if o.get("person") == "ghost"]
_spot = plib.MANIFEST["ghost"]
# (game yaw: from +z toward +x, which is Blender's own +Z turn.) She faces Jo across the room: toward -x.
_to_jo = math.atan2(1.9 - SHE_AT[0], 2.9 - SHE_AT[1])
if pivot.animation_data:
    pivot.animation_data.action = None   # her sway: seven frames do not need it, and it would undo the move
_at = G(SHE_AT[0], 0.0, SHE_AT[1])
pivot.location = (_at.x, _at.y, pivot.location.z)
pivot.rotation_euler = (0.0, 0.0, _to_jo - _spot["yaw"])
print("intro: her at", tuple(round(v, 3) for v in pivot.location), "turn", round(math.degrees(_to_jo - _spot["yaw"]), 1))


# Only the TV's spill (and the night's sky) reaches her: every other light and glowing thing leaves her out, so she is
# a dark figure against the lit hall. (She shows in no other frame, so this holds for the whole clip.)
her_coll = bpy.data.collections.new("intro_her_tv_only")
for o in HER:
    if o.type in ("MESH", "CURVES"):
        her_coll.objects.link(o)


def _glows(o):
    for sl in o.material_slots:
        m = sl.material
        if m and m.use_nodes and any(nd.type == "EMISSION" or (nd.type == "BSDF_PRINCIPLED" and nd.inputs["Emission Strength"].default_value > 0) for nd in m.node_tree.nodes):
            return True
    return False


# (her=dark: not the TV's either, only what the room gives back: a shape against the hall)
_TV_TOO = OPT.get("her") == "dark"
HER_DARK = [o for o in scene.objects if (_TV_TOO or (o.name != "tv_light" and getattr(o, "lightgroup", "") != "tv")) and (o.type == "LIGHT" or (o.type == "MESH" and o.get("person") is None and _glows(o)))]
for o in HER_DARK:
    o.light_linking.receiver_collection = her_coll
for co in her_coll.collection_objects:
    co.light_linking.link_state = "EXCLUDE"
print("intro: her lit by the TV only; left out of", len(HER_DARK), "lights:", ", ".join(o.name for o in HER_DARK)[:400])


def set_her(f):
    on = f in SHE
    for o in HER:
        o.hide_render = not on


# His hair as the page draws it (proof/live.js Live.JO_HAIR, near-black brown): the film's strands read auburn.
for sl in bpy.data.objects["jo_hair"].material_slots:
    for nd in sl.material.node_tree.nodes:
        if nd.type == "BSDF_HAIR_PRINCIPLED":
            nd.inputs["Melanin"].default_value = 0.95
            nd.inputs["Melanin Redness"].default_value = 0.3


# ------------------------------------------------------------------ the lamp's dip
lamp_light = scene.objects["lamp"]
LAMP_BASE = (lamp_light.data.energy, tuple(lamp_light.data.color))
_emit = []
for o in scene.objects:
    if getattr(o, "lightgroup", "") == "lamp" and o.type == "MESH":
        for sl in o.material_slots:
            if not sl.material or not sl.material.use_nodes:
                continue
            for nd in sl.material.node_tree.nodes:
                if nd.type == "EMISSION":
                    inp = nd.inputs["Strength"]
                    if inp.is_linked:
                        mul = sl.material.node_tree.nodes.new("ShaderNodeMath")
                        mul.operation = "MULTIPLY"
                        mul.inputs[1].default_value = 1.0
                        src_sock = inp.links[0].from_socket
                        sl.material.node_tree.links.new(src_sock, mul.inputs[0])
                        sl.material.node_tree.links.new(mul.outputs[0], inp)
                        _emit.append((mul.inputs[1], 1.0))
                    else:
                        _emit.append((inp, inp.default_value))
                elif nd.type == "BSDF_PRINCIPLED" and nd.inputs["Emission Strength"].default_value > 0 and not nd.inputs["Emission Strength"].is_linked:
                    _emit.append((nd.inputs["Emission Strength"], nd.inputs["Emission Strength"].default_value))
print("intro: lamp dip drives the light and", len(_emit), "emissions", flush=True)


# In the face insert his face takes only the set's light: the lamp (its light, its bulb, its shade) is linked off
# Jo for that shot, a cinematographer's cheat; the room behind him keeps the lamp.
jo_coll = bpy.data.collections.new("intro_jo_no_lamp")
for o in scene.objects:
    if o.get("person") == "jo" and o.type in ("MESH", "CURVES"):
        jo_coll.objects.link(o)
LAMP_EMITTERS = [lamp_light] + [scene.objects[n] for n in ("lamp-shade", "lamp-bulb") if n in scene.objects]


def set_link(f):
    face = SHOTS[1]["f0"] <= f < SHOTS[1]["f0"] + SHOTS[1]["n"]
    for o in LAMP_EMITTERS:
        want = jo_coll if face else (her_coll if o in HER_DARK else None)   # (she is hidden in the face shot)
        if o.light_linking.receiver_collection != want:
            o.light_linking.receiver_collection = want
            if want:
                for co in want.collection_objects:
                    co.light_linking.link_state = "EXCLUDE"


def set_lamp(f):
    k = DIP.get(f, 1.0)
    warm = k ** 0.55
    lamp_light.data.energy = LAMP_BASE[0] * k
    c0 = LAMP_BASE[1]
    lamp_light.data.color = (c0[0], c0[1] * (0.42 + 0.58 * warm), c0[2] * (0.14 + 0.86 * warm))
    for sock, base in _emit:
        sock.default_value = base * k


json.dump({"fps": FPS, "frames": LAST + 1, "shots": [{k: v for k, v in x.items() if k in ("name", "f0", "n")} for x in SHOTS], "dip": DIP, "she": [SHE.start, SHE.stop - 1]}, open(os.path.join(OUT, "shots.json"), "w"), indent=1)


# ------------------------------------------------------------------ Jo's breath: his idle, back and forth
IDLE = int(round(plib.MANIFEST["clips"]["jo"]["idle"]["to"] * FPS))


def jo_frame(f):
    k = f % (2 * IDLE)
    return k if k < IDLE else 2 * IDLE - k


# ------------------------------------------------------------------ render
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.resolution_percentage = int(OPT.get("pct", 100))
scene.render.use_compositing = False
scene.render.use_motion_blur = False
scene.render.use_border = False
scene.render.image_settings.file_format = "OPEN_EXR"
scene.render.image_settings.color_depth = "16"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.exr_codec = "ZIP"
c = scene.cycles
c.samples = int(OPT.get("samples", 160))
c.adaptive_threshold = float(OPT.get("noise", 0.02))
c.adaptive_min_samples = 32
c.use_adaptive_sampling = True
c.seed = 7
c.use_animated_seed = False
c.use_denoising = True
c.denoiser = "OPENIMAGEDENOISE"
c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
try:
    c.denoising_prefilter = "ACCURATE"
    c.denoising_quality = "HIGH"
except Exception:
    pass
scene.view_settings.view_transform = "Standard"


def frames_wanted():
    if "frames" in OPT:
        s = str(OPT["frames"])
        if "-" in s:
            a, b = s.split("-")
            return list(range(int(a), int(b) + 1))
        return [int(x) for x in s.split(",")]
    if WHAT == "look":
        return [x["f0"] + x["n"] // 2 for x in SHOTS[:2]] + [120, 127, 130, 138, SHOTS[3]["f0"], SHOTS[3]["f0"] + 45, LAST]
    return list(range(LAST + 1))


todo = frames_wanted()
dest = os.path.join(OUT, OPT.get("dst", "look-exr")) if WHAT == "look" else EXR
if WHAT == "path":
    # (no render: where four points of the room fall in the picture, frame by frame, over the last shot. A zoom that
    # jumps shows as a step in the room's size on screen; a move that carries it changes smoothly.)
    from bpy_extras.object_utils import world_to_camera_view
    PTS = {"tv": (1.45, 0.9, 0.33), "lamp": (2.6, 1.5, 0.42), "door": (5.0, 2.06, 2.95), "couch": (2.15, 0.45, 3.41),
           "back_l": (0.83, 1.2, 0.33), "back_r": (4.75, 1.2, 0.4), "front_l": (1.3, 0.45, 3.41), "front_r": (3.0, 0.45, 3.41)}
    rows = []
    for f in range(SHOTS[3]["f0"], LAST + 1):
        name, t = set_camera(f)
        bpy.context.view_layer.update()
        xy = {k: tuple(round(c_, 4) for c_ in world_to_camera_view(scene, cam, G(*v))[:2]) for k, v in PTS.items()}
        rows.append({"f": f, "type": cam_data.type, "lens": round(cam_data.lens, 2), "xy": xy})
    json.dump(rows, open(os.path.join(OUT, f"path-out{OPT.get('tag', '')}.json"), "w"), indent=0)
    print("intro: path", len(rows), "frames ->", os.path.join(OUT, "path-out.json"), flush=True)
    sys.exit(0)
os.makedirs(dest, exist_ok=True)
if WHAT == "look":
    c.samples = int(OPT.get("samples", 48))
t_all = time.time()
done = 0
QUIET = os.path.join(plib.ROOT, "assets-src", ".perf-quiet")
for f in todo:
    # (a perf window: the tester's file says the machine must be quiet. Wait at the frame boundary.)
    waited = 0
    while os.path.exists(QUIET):
        if waited % 300 == 0:
            print(f"intro: .perf-quiet is there; waiting before frame {f} ({waited} s)", flush=True)
        time.sleep(10)
        waited += 10
    if waited:
        REPORT.setdefault("waited", {})[f] = waited
    ext = ".exr"
    # (a look: small, but the last frame at full size, to be held against the game's)
    if WHAT == "look":
        scene.render.resolution_percentage = 100 if f == LAST else int(OPT.get("pct", 50))
    path = os.path.join(dest, f"f{f:04d}{ext}")
    if WHAT != "look" and os.path.exists(path) and "again" not in OPT:
        continue
    scene.frame_set(jo_frame(f))
    set_tv(f)
    set_lamp(f)
    set_link(f)
    set_her(f)
    name, t = set_camera(f)
    scene.render.filepath = path
    t0 = time.time()
    bpy.ops.render.render(write_still=True)
    took = time.time() - t0
    REPORT["times"][f] = round(took, 1)
    done += 1
    print(f"intro: frame {f} ({name} {t:.2f}) {cam_data.type} lens {cam_data.lens:.1f} in {took:.1f} s -> {path}", flush=True)
REPORT["frames_rendered"] = done
REPORT["seconds"] = round(time.time() - t_all, 1)
REPORT["samples"] = c.samples
REPORT["size"] = [W * scene.render.resolution_percentage // 100, H * scene.render.resolution_percentage // 100]
log = os.path.join(OUT, f"render-{WHAT}.json")
old = json.load(open(log)) if os.path.exists(log) else {}
old.setdefault("runs", []).append(REPORT)
json.dump(old, open(log, "w"), indent=1)
print(f"intro: {WHAT} {done} frames in {REPORT['seconds']} s", flush=True)
