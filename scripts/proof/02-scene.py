"""Step 2 of the proof: the house in Blender, made ready for Cycles.

    blender -b -P scripts/proof/02-scene.py

Reads assets-src/proof/export/house.glb (step 1: the game's own house with its own materials) and writes
assets-src/proof/room.blend. Nothing is moved and nothing is exchanged for something else. What is added is what
a path tracer wants and a game mesh lacks:

  * the game's painted-on shade (contact shadows, wear washes, the television's halo, the lamp's glow cards) is
    taken off: the render casts the real ones;
  * the window has real glass, the television an emitting screen behind glass, the floor lamp a real bulb in a
    translucent linen shade, the hall its pendant, the stairwell the landing's light from above;
  * cloth gets sheen, finished wood a clear coat, every hard edge a small rounding (a bevel at render time);
  * outside the window: a sodium street lamp down the road and the moon, and a faint night sky;
  * a touch of haze in the living room's air.

Lights are in three groups (lamp, tv, rest) so that one render gives the room once per light.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plib  # noqa: E402
from plib import MANIFEST, b  # noqa: E402

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(plib.EXPORT, "house.glb"))
scene = bpy.context.scene
plib.cycles(scene)
# PROOF_FRAME=house: the same steps for the WHOLE house, as the game's cutaway camera sees it (scripts/prerender/).
HOUSE = plib.HOUSE
if HOUSE:
    os.makedirs(plib.PRE, exist_ok=True)
    # What moves in the game is not in the picture: the game draws it itself, over the picture (the four doors'
    # leaves, the parcel). The doorways stand open in every pass.
    moved = 0
    for o in list(scene.objects):
        if o.type != "MESH":
            continue
        dyn = any(s.material and s.material.get("group") == "dyn" for s in o.material_slots)
        if dyn or "tripo_node" in o.name:
            bpy.data.objects.remove(o, do_unlink=True)
            moved += 1
    print("house: left to the game to draw (doors, parcel):", moved)

L = MANIFEST["lamp"]
P = MANIFEST["pendant"]
TV = MANIFEST["tv"]


def box_of(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


def extra(m, key, default=None):
    return m[key] if m and key in m.keys() else default


def principled(m):
    return next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m and m.node_tree else None


def output(m):
    return next(n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL")


# ------------------------------------------------------------------ what the render does not want
gone = 0
for o in list(scene.objects):
    if o.type != "MESH":
        continue
    mats = [s.material for s in o.material_slots if s.material]
    name = o.name
    fake = any(k in name for k in ("contact-shade", "tv-halo", "glass-room", "_wear", "roof-shade"))
    # Washes of shade and glow drawn on see-through cards.
    if mats and all(extra(m, "basic") and extra(m, "transparent") for m in mats):
        fake = True
    if any(extra(m, "shader") for m in mats):
        fake = True
    if fake:
        bpy.data.objects.remove(o, do_unlink=True)
        gone += 1
print("painted shade taken off:", gone)

# The front walls are not seen (it is a cutaway), but they are there: the room is lit as a closed room.
for o in scene.objects:
    if o.type != "MESH":
        continue
    groups = {extra(s.material, "group", "") for s in o.material_slots if s.material}
    if groups and groups <= {"front0", "front1"}:
        o.visible_camera = False
        o["front"] = True

# ------------------------------------------------------------------ materials
def colour_source(m):
    """What feeds the base colour (a link's socket), or None when it is a plain colour."""
    bs = principled(m)
    link = bs.inputs["Base Color"].links[0] if bs and bs.inputs["Base Color"].links else None
    return link.from_socket if link else None


def ensure_vertex_colour(m):
    """The game multiplies a mesh's own colours into these; so does the render."""
    bs = principled(m)
    if not bs or not extra(m, "vertexColors"):
        return
    nt = m.node_tree
    if any(n.type in ("VERTEX_COLOR", "ATTRIBUTE") for n in nt.nodes):
        return
    attr = nt.nodes.new("ShaderNodeVertexColor")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    src = colour_source(m)
    if src:
        nt.links.new(src, mix.inputs[6])
    else:
        mix.inputs[6].default_value = bs.inputs["Base Color"].default_value
    nt.links.new(attr.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bs.inputs["Base Color"])


def bevel(m, radius=0.003):
    """A small rounding on every hard edge, at render time: nothing built is ever knife-sharp."""
    bs = principled(m)
    if not bs:
        return
    nt = m.node_tree
    if any(n.type == "BEVEL" for n in nt.nodes):
        return
    node = nt.nodes.new("ShaderNodeBevel")
    node.samples = 4
    node.inputs["Radius"].default_value = radius
    link = bs.inputs["Normal"].links[0] if bs.inputs["Normal"].links else None
    if link:
        nt.links.new(link.from_socket, node.inputs["Normal"])
    nt.links.new(node.outputs["Normal"], bs.inputs["Normal"])


def cloth(m, sheen=0.35, tint=(1.0, 0.97, 0.93)):
    bs = principled(m)
    if not bs:
        return
    bs.inputs["Sheen Weight"].default_value = sheen
    bs.inputs["Sheen Roughness"].default_value = 0.45
    bs.inputs["Sheen Tint"].default_value = (*tint, 1.0)
    bs.inputs["Specular IOR Level"].default_value = 0.25


def coat(m, weight=0.3, rough=0.12):
    bs = principled(m)
    if not bs:
        return
    bs.inputs["Coat Weight"].default_value = weight
    bs.inputs["Coat Roughness"].default_value = rough


for m in bpy.data.materials:
    if m.node_tree:
        ensure_vertex_colour(m)

CLOTH = ("fam_couch_cloth", "fam_sofa_cloth", "fam_bookcase_cloth", "fam_bed_linen", "fam_bed_wool")
COATED = {"fam_ctable_top": (0.45, 0.1), "fam_ctable_wood": (0.3, 0.16), "fam_sofa_wood": (0.5, 0.1), "fam_bookcase_wood": (0.25, 0.2), "fam_tv_oak": (0.3, 0.16), "fam_tvset_shell": (0.6, 0.06), "fam_frame_wood": (0.4, 0.1), "fam_frame-gilt_wood": (0.3, 0.2), "fam_console": (0.25, 0.2)}
for m in bpy.data.materials:
    base = m.name.split(".")[0]
    if base in CLOTH:
        cloth(m)
    if base in COATED:
        coat(m, *COATED[base])
    if base.startswith("fam_") and base not in CLOTH and "plant" not in base and "basket" not in base:
        bevel(m, 0.002)

# By what they are, for the things the game builds in code (their materials have no names of their own).
floor_mats = set()
for o in scene.objects:
    if o.type != "MESH":
        continue
    lo, hi = box_of(o)
    mats = [s.material for s in o.material_slots if s.material]
    name = o.name
    # Curtains, the throw on the couch's arm, rugs: cloth.
    if "throw" in name or "rug" in name or "runner" in name:
        for m in mats:
            cloth(m, 0.5)
    if hi.x < 0.3 and lo.z > 0.9 and hi.z < 2.3 and len(o.data.polygons) > 2000 and lo.x > 0.1:
        o["curtain"] = True
        for m in mats:
            cloth(m, 0.45)
    # The boards: worn, but waxed. (The two ground-floor floors are the first two slabs.)
    if hi.z <= 0.001 and lo.z >= -0.05 and (hi.x - lo.x) > 4 and (hi.y - lo.y) > 4 and len(o.data.polygons) <= 12 and not extra(mats[0], "basic"):
        for m in mats:
            floor_mats.add(m)
    # Joinery (skirting, architraves, door linings, stair parts): painted wood with eased edges.
    if any(k in name for k in ("_trim", "_joinery", "_reveals", "_standing", "balusters")):
        for m in mats:
            bevel(m, 0.002)
            bs = principled(m)
            if bs and bs.inputs["Roughness"].default_value < 0.5:
                coat(m, 0.15, 0.25)
for m in floor_mats:
    coat(m, 0.22, 0.28)

# Papered walls: the plaster scan under the paper is the game's way to a surface that is not flat plastic. A lamp
# a hand from the wall rakes it into stucco; real paper over real plaster is smoother than that. And the stripe,
# which the game's even light shows plainly, is given a little more depth so that it still reads in a pool of light.
for m in bpy.data.materials:
    bs = principled(m)
    if not bs or not m.node_tree:
        continue
    texs = [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    stripe = next((n for n in texs if tuple(n.image.size) == (1024, 1024) and n.image.colorspace_settings.name == "sRGB" and any(l.to_node.type == "MIX" for l in n.outputs["Color"].links)), None)
    nm = next((n for n in m.node_tree.nodes if n.type == "NORMAL_MAP"), None)
    if stripe and nm and abs(nm.inputs["Strength"].default_value - 0.5) < 1e-3:
        nm.inputs["Strength"].default_value = 0.18
        gamma = m.node_tree.nodes.new("ShaderNodeGamma")
        gamma.inputs["Gamma"].default_value = 1.6
        link = stripe.outputs["Color"].links[0]
        to = link.to_socket
        m.node_tree.links.new(stripe.outputs["Color"], gamma.inputs["Color"])
        m.node_tree.links.new(gamma.outputs["Color"], to)
        # (The paper is no darker for it: the tint is lifted by what the curve takes.)
        mixn = to.node
        c = mixn.inputs[7].default_value
        mixn.inputs[7].default_value = (c[0] * 1.1, c[1] * 1.1, c[2] * 1.1, c[3])
        m["papered"] = True
print("papered walls:", [m.name for m in bpy.data.materials if m.get("papered")])
print("floors:", [m.name for m in floor_mats])
for m in bpy.data.materials:
    if m.name.startswith("tripo_material"):  # the panelled doors: painted, eggshell
        coat(m, 0.2, 0.3)

# ------------------------------------------------------------------ the window: real glass
for o in scene.objects:
    if "glass-" in o.name and o.type == "MESH":
        m = bpy.data.materials.new("window_glass")
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        glass = nt.nodes.new("ShaderNodeBsdfGlass")
        glass.inputs["IOR"].default_value = 1.5
        glass.inputs["Roughness"].default_value = 0.0
        glass.inputs["Color"].default_value = (0.94, 0.97, 0.95, 1.0)
        # A pane is thin: light goes straight through it (no caustic to wait for), and it mirrors the room.
        clear = nt.nodes.new("ShaderNodeBsdfTransparent")
        clear.inputs["Color"].default_value = (0.9, 0.93, 0.91, 1.0)
        path = nt.nodes.new("ShaderNodeLightPath")
        either = nt.nodes.new("ShaderNodeMath")
        either.operation = "MAXIMUM"
        nt.links.new(path.outputs["Is Shadow Ray"], either.inputs[0])
        nt.links.new(path.outputs["Is Diffuse Ray"], either.inputs[1])
        mix = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(either.outputs[0], mix.inputs[0])
        nt.links.new(glass.outputs[0], mix.inputs[1])
        nt.links.new(clear.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs["Surface"])
        o.data.materials.clear()
        o.data.materials.append(m)
        o["glass"] = True

# ------------------------------------------------------------------ the television
tv_images = {}
for o in scene.objects:
    if "tv-screen" in o.name:
        src = o.material_slots[0].material
        film = bpy.data.images.load(os.path.join(plib.SRC, "film", "film_a_graded.png"))
        m = bpy.data.materials.new("tv_screen")
        m.use_nodes = True
        nt = m.node_tree
        bs = principled(m)
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = film
        tex.name = "film"
        tex.extension = "EXTEND"
        gain = nt.nodes.new("ShaderNodeVectorMath")
        gain.operation = "SCALE"
        gain.name = "gain"
        gain.inputs[3].default_value = 1.0
        nt.links.new(tex.outputs["Color"], gain.inputs[0])
        nt.links.new(gain.outputs[0], bs.inputs["Emission Color"])
        # A screen in a dark room is far brighter than a camera exposed for the room can hold: the picture the
        # camera sees is held where it still reads as a picture, and the light it throws is the screen's own.
        # The picture is what the camera and the room's polished surfaces see. What the screen throws into the
        # room comes from an area light the size of the screen, a finger in front of it (below): cleaner than a
        # textured mesh as a source, and its colour is the shot's own, pulled to the cold white of a tube.
        path = nt.nodes.new("ShaderNodeLightPath")
        strength = nt.nodes.new("ShaderNodeMapRange")
        strength.inputs["To Min"].default_value = 4.6
        strength.inputs["To Max"].default_value = 0.0
        nt.links.new(path.outputs["Is Diffuse Ray"], strength.inputs["Value"])
        nt.links.new(strength.outputs["Result"], bs.inputs["Emission Strength"])
        # The glass of the set over the picture: black, with the room in it.
        bs.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bs.inputs["Roughness"].default_value = 0.08
        bs.inputs["Coat Weight"].default_value = 1.0
        bs.inputs["Coat Roughness"].default_value = 0.03
        o.data.materials.clear()
        o.data.materials.append(m)
        o.lightgroup = "tv"
        o["tv"] = True
        o.name = "tv-screen"

# ------------------------------------------------------------------ the floor lamp
LAMP_WATTS = float(os.environ.get("PROOF_LAMP", "130"))
SHADE_GLOW = float(os.environ.get("PROOF_SHADE", "7.0" if plib.HOUSE else "9.0"))
SHADE_SEEN = 1.63  # what the camera is shown of that glow (it was a third of 4.8 when the glow was 4.8)
lamp_at = b(L["x"], 1.49, L["z"])
shade = None
for o in scene.objects:
    if o.type != "MESH":
        continue
    lo, hi = box_of(o)
    centre = (lo + hi) / 2
    if abs(centre.x - lamp_at.x) > 0.3 or abs(centre.y - lamp_at.y) > 0.3 or lo.z < 1.3 or hi.z > 1.75:
        continue
    mats = [s.material for s in o.material_slots if s.material]
    if any(extra(m, "basic") for m in mats):
        # The bulb: glowing glass. It is seen; the light itself comes from the lamp inside it (below).
        m = bpy.data.materials.new("lamp_bulb")
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (1.0, 0.72, 0.42, 1.0)
        em.inputs["Strength"].default_value = 4.5
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        o.data.materials.clear()
        o.data.materials.append(m)
        o.lightgroup = "lamp"
        o.visible_diffuse = False
        o.visible_shadow = False
        o.visible_volume_scatter = False
        o.name = "lamp-bulb"
    elif len(o.data.polygons) > 1500:
        shade = o
    else:
        # The holder, the stem and the fitter's arms, a finger's width from the filament: their shadows are drawn
        # out across the wall as hard rings. A bulb is frosted and bigger than its filament; these throw none.
        o.visible_shadow = False
if shade:
    # Linen on card: it stops most of the light, lets some through (which is its glow), and hands the rest down
    # and up out of its open ends. Each side keeps the picture the game gave it.
    src = shade.material_slots[0].material
    weave = next((n.image for n in src.node_tree.nodes if n.type == "TEX_IMAGE" and n.image), None)
    m = bpy.data.materials.new("lamp_shade")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = weave
    old = next((n for n in src.node_tree.nodes if n.type == "TEX_IMAGE"), None)
    diffuse = nt.nodes.new("ShaderNodeBsdfDiffuse")
    through = nt.nodes.new("ShaderNodeBsdfTranslucent")
    tint = nt.nodes.new("ShaderNodeMix")
    tint.data_type = "RGBA"
    tint.blend_type = "MULTIPLY"
    tint.inputs[0].default_value = 1.0
    tint.inputs[7].default_value = (1.0, 0.86, 0.66, 1.0)
    nt.links.new(tex.outputs["Color"], tint.inputs[6])
    # (The same goes for the cloth as the bulb lights it, most of all inside the shade's open top, which this camera
    # looks down into: to the camera it is a fifth of itself, or the rim of the shade is a white ring.)
    held = nt.nodes.new("ShaderNodeMapRange")
    held.inputs["To Min"].default_value = 1.0
    held.inputs["To Max"].default_value = 0.2
    hold_c = nt.nodes.new("ShaderNodeMix")
    hold_c.data_type = "RGBA"
    hold_c.blend_type = "MULTIPLY"
    hold_c.inputs[0].default_value = 1.0
    grey_c = nt.nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        nt.links.new(held.outputs["Result"], grey_c.inputs[i])
    nt.links.new(tex.outputs["Color"], hold_c.inputs[6])
    nt.links.new(grey_c.outputs[0], hold_c.inputs[7])
    hold_t = nt.nodes.new("ShaderNodeMix")
    hold_t.data_type = "RGBA"
    hold_t.blend_type = "MULTIPLY"
    hold_t.inputs[0].default_value = 1.0
    nt.links.new(tint.outputs[2], hold_t.inputs[6])
    nt.links.new(grey_c.outputs[0], hold_t.inputs[7])
    nt.links.new(hold_c.outputs[2], diffuse.inputs["Color"])
    nt.links.new(hold_t.outputs[2], through.inputs["Color"])
    mix = nt.nodes.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.6
    nt.links.new(diffuse.outputs[0], mix.inputs[1])
    nt.links.new(through.outputs[0], mix.inputs[2])
    # The shade's own glow. The cloth is two skins (linen and lining): what a path tracer has to find to light
    # the room through both is a rare path, and it came out dim and blotched, so the room had a hard pool on the
    # wall and nothing else. The glow of a lit linen shade is given to the shade itself, as light it sends out,
    # in the lamp's own light group: about what half the bulb's light falling on it comes to.
    glow = nt.nodes.new("ShaderNodeEmission")
    # (To the camera the lit cloth is held under white, so its weave and its colour are still there to see; a
    # camera exposed for the room would burn it out, as it would the television's screen.)
    seen = nt.nodes.new("ShaderNodeLightPath")
    nt.links.new(seen.outputs["Is Camera Ray"], held.inputs["Value"])
    level = nt.nodes.new("ShaderNodeMapRange")
    level.inputs["To Min"].default_value = SHADE_GLOW
    level.inputs["To Max"].default_value = SHADE_SEEN
    nt.links.new(seen.outputs["Is Camera Ray"], level.inputs["Value"])
    nt.links.new(level.outputs["Result"], glow.inputs["Strength"])
    nt.links.new(tint.outputs[2], glow.inputs["Color"])
    add = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(mix.outputs[0], add.inputs[0])
    nt.links.new(glow.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], out.inputs["Surface"])
    shade.lightgroup = "lamp"
    shade.data.materials.clear()
    shade.data.materials.append(m)
    shade.name = "lamp-shade"
    lo, hi = box_of(shade)
    print("lamp shade:", tuple(round(v, 3) for v in lo), tuple(round(v, 3) for v in hi), "weave", weave.name if weave else None)

groups = scene.view_layers[0].lightgroups
for g in plib.LIGHT_GROUPS:
    groups.add(name=g)


def point(name, at, colour, watts, radius, group):
    data = bpy.data.lights.new(name, "POINT")
    data.color = colour
    data.energy = watts
    data.shadow_soft_size = radius
    o = bpy.data.objects.new(name, data)
    scene.collection.objects.link(o)
    o.location = at
    o.lightgroup = group
    return o


# The television's light: an area light the size of its screen (see the screen's material above).
tvl = bpy.data.lights.new("tv_light", "AREA")
tvl.shape = "RECTANGLE"
tvl.size = TV["w"]
tvl.size_y = TV["h"]
tvl.energy = float(os.environ.get("PROOF_TV", "34"))
tvl.color = (0.62, 0.8, 1.0)
tvo = bpy.data.objects.new("tv_light", tvl)
scene.collection.objects.link(tvo)
tvo.location = b(TV["x"], TV["y"], TV["z"] + 0.03)
tvo.rotation_euler = (-math.pi / 2, 0.0, 0.0)
tvo.lightgroup = "tv"
tvo.visible_camera = False
tvo.visible_glossy = False
# (Nor does it light the room's haze: a television is not a searchlight, and with its beam in the air the room
# with the lamp cut was a fog.)
tvo.visible_volume_scatter = False

# Tungsten, in a frosted globe 13 cm across: the edge of its pool on the wall is a soft one.
TUNGSTEN = (1.0, 0.68, 0.4)
point("lamp", lamp_at, TUNGSTEN, LAMP_WATTS, 0.065, "lamp")

# ------------------------------------------------------------------ the hall, the stairwell, outside
# The pendant: a white bulb under an enamel shade (its own shade stays in, and shapes the light).
for o in scene.objects:
    if o.type == "MESH":
        lo, hi = box_of(o)
        c = (lo + hi) / 2
        if abs(c.x - P["x"]) < 0.1 and abs(-c.y - P["z"]) < 0.1 and 1.9 < c.z < 2.2 and any(extra(s.material, "basic") for s in o.material_slots if s.material):
            m = bpy.data.materials.new("pendant_bulb")
            m.use_nodes = True
            principled(m).inputs["Emission Color"].default_value = (0.93, 0.95, 1.0, 1.0)
            principled(m).inputs["Emission Strength"].default_value = 40.0
            o.data.materials.clear()
            o.data.materials.append(m)
            o.lightgroup = "pendant" if HOUSE else "rest"
            o.visible_diffuse = False
            o.visible_shadow = False
# The hall at night under its pendant: a plain white bulb, a little cooler than the living room's tungsten and no
# brighter than a hall is. (At 80 W of cold white it read as a room in daylight beside this one.)
if HOUSE:
    # In the game the pendant is the player's to cut: its own pass. It lights a hall, warm white, as a hall is lit.
    point("pendant", b(P["x"], P["y"] - 0.05, P["z"]), (1.0, 0.86, 0.68), float(os.environ.get("PROOF_PENDANT", "24")), 0.04, "pendant")
else:
    point("pendant", b(P["x"], P["y"] - 0.05, P["z"]), (1.0, 0.9, 0.76), float(os.environ.get("PROOF_PENDANT", "11")), 0.04, "rest")
point("landing", b(MANIFEST["landing"]["x"], 2.8 + 2.3, MANIFEST["landing"]["z"]), (1.0, 0.92, 0.8), 17.0 if HOUSE else 30.0, 0.08, "rest")
if HOUSE:
    # The lights that are on all night and are nobody's to switch (src/level/house.ts, src/render/stage.ts): the
    # lamp on the bedside table, the light over the bathroom mirror, the street lamp by the path, the lamp by the
    # front door.
    BED = MANIFEST["bedside"]
    point("bedside", b(BED["x"], 2.8 + BED["y"] + 0.02, BED["z"]), (1.0, 0.7, 0.42), float(os.environ.get("PROOF_BEDSIDE", "22")), 0.03, "rest")
    MIR = MANIFEST["mirror"]
    point("bath", b(MIR["x"], 2.8 + MIR["y1"] + 0.2, 0.34), (1.0, 0.93, 0.84), float(os.environ.get("PROOF_BATH", "15")), 0.05, "rest")
    print("mirror glass silvered:", plib.silver_bare_glass(scene))
    point("streetlamp", b(MANIFEST["streetlamp"]["x"], MANIFEST["streetlamp"]["y"] - 0.08, MANIFEST["streetlamp"]["z"]), (1.0, 0.6, 0.3), float(os.environ.get("PROOF_STREETLAMP", "100")), 0.06, "rest")
    for o in scene.objects:
        if o.type != "MESH":
            continue
        lo, hi = box_of(o)
        # (the lamp by the front door, and the street lamp's head: small things that glow)
        if o.name.endswith("_garden") and len(o.data.polygons) < 200 and any(principled(s.material) and principled(s.material).inputs["Emission Strength"].default_value > 0.5 for s in o.material_slots if s.material):
            c = (lo + hi) / 2
            if abs(c.x - 9.75) < 0.2 and c.z < 2.6:
                point("porch", Vector((c.x + 0.12, c.y, c.z)), (1.0, 0.72, 0.45), 9.0, 0.03, "rest")
            for sl in o.material_slots:
                bs = principled(sl.material)
                if bs:
                    bs.inputs["Emission Strength"].default_value = 6.0
            o.visible_shadow = False
            o.lightgroup = "rest"


def far_light(name, toward, colour, strength, angle):
    data = bpy.data.lights.new(name, "SUN")
    data.color = colour
    data.energy = strength
    data.angle = angle
    o = bpy.data.objects.new(name, data)
    scene.collection.objects.link(o)
    o.rotation_euler = Vector(toward).normalized().to_track_quat("Z", "Y").to_euler()
    o.lightgroup = "rest"
    return o


# The street lamp down the road (the game's SPILL_DIR: in by the living-room window, over the sofa, onto the
# boards in front of the couch) and the moon (MOON_DIR: from the other side, in by the landing window).
# (The street lamp is a long way off: a soft-edged, faint sodium patch with the window's bars in it, not a
# spotlight.)
far_light("street", b(-0.893, 0.423, -0.157), (1.0, 0.62, 0.34), float(os.environ.get("PROOF_STREET", "0.2" if HOUSE else "0.28")), math.radians(3.0))
far_light("moon", b(0.785, 0.423, 0.453), (0.5, 0.67, 1.0), float(os.environ.get("PROOF_MOON", "0.18")), math.radians(1.0))

world = bpy.data.worlds.new("night")
world.use_nodes = True
scene.world = world
world.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.03, 0.07, 1.0)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.09
world.lightgroup = "rest"

# The painted sky card behind the house is the game's backdrop; here the sky is the world.
for o in list(scene.objects):
    if o.name.endswith("_sky") or "treeline" in o.name:
        if not HOUSE:
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        # In the game's cutaway the sky and the line of trees under it are a large part of the picture: they are
        # the game's own painted cards, shown to the camera and to nothing else (they light nothing; the world
        # does that).
        o.visible_diffuse = False
        o.visible_glossy = False
        o.visible_transmission = False
        o.visible_volume_scatter = False
        o.visible_shadow = False
        o.lightgroup = "rest"
        for sl in o.material_slots:
            m = sl.material
            if not m or not m.node_tree:
                continue
            for n in m.node_tree.nodes:
                if n.type == "EMISSION":
                    n.inputs["Strength"].default_value = float(os.environ.get("PROOF_SKY", "0.08"))
            print("house: sky card", o.name, [n.type for n in m.node_tree.nodes])

# ------------------------------------------------------------------ the cut: a real section
# The game draws every cut face (the slab over the room, the ends of the walls) as a flat section drawing. Those
# faces go out of the camera's sight, and the slice through the building is modelled in their place (section.py):
# joists, boards, plaster, studs, wool, a brick footing, and the ground in front of the house.
import bmesh  # noqa: E402

import section  # noqa: E402


def split_by_material(o, wanted):
    """The faces of `o` that wear one of `wanted`, as an object of their own."""
    slots = [i for i, sl in enumerate(o.material_slots) if sl.material in wanted]
    if not slots or len(slots) == len(o.material_slots):
        return o if slots else None
    twin = o.copy()
    twin.data = o.data.copy()
    scene.collection.objects.link(twin)
    for ob, keep in ((twin, True), (o, False)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        gone = [f for f in bm.faces if (f.material_index in slots) != keep]
        bmesh.ops.delete(bm, geom=gone, context="FACES")
        bm.to_mesh(ob.data)
        bm.free()
    twin.name = o.name + "_cut"
    return twin


cut_mats = set()
for m in bpy.data.materials:
    bs = principled(m)
    img = next((n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image and tuple(n.image.size) == (1024, 128)), None) if bs else None
    if img:
        cut_mats.add(m)
        bs.inputs["Emission Strength"].default_value = 0.0
cuts = 0
for o in list(scene.objects):
    if o.type == "MESH" and any(sl.material in cut_mats for sl in o.material_slots):
        part = split_by_material(o, cut_mats)
        if part:
            part.visible_camera = False
            part["cut"] = True
            cuts += 1
print("the game's cut faces, out of sight:", cuts)

# What is over the room is not in the picture: the floor above is cut back (section.SLAB_CUT) so that the top of
# the back wall and the pictures on it are seen, and from this camera everything upstairs would hang into the
# top of the frame. It all stays where it is for the light (the room keeps its ceiling); only the camera loses it.
upper = 0
for o in scene.objects:
    if o.type != "MESH" or o.get("cut"):
        continue
    lo, hi = box_of(o)
    if lo.z >= 2.55 and not HOUSE:
        o.visible_camera = False
        o["upper"] = True
        upper += 1
    # The plinth the game stands the house on: the modelled footing takes its place in the picture.
    # (The block itself goes: the space under the boards is modelled now, and the block filled it and kept the
    # light out. The ground it stands on stays; in the whole-house picture the ground is seen, and is the game's.)
    if hi.z <= -0.03 and lo.z >= -0.36 and (hi.x - lo.x) > 9 and len(o.data.polygons) <= 12:
        if hi.z - lo.z > 0.1:
            o.visible_camera = False
            o["plinth"] = True
            o.hide_render = True
        elif not HOUSE:
            o.visible_camera = False
            o["plinth"] = True
print("upstairs, out of sight:", upper)

if HOUSE:
    made = section.build_house(scene)
    print("house: the cut through both floors,", len(made), "pieces")
else:
    FRAME_X0, FRAME_X1 = plib.X0 - 0.3, plib.X1 + 0.3
    made = section.build(scene, -0.09, FRAME_X1, [("sec_wall_left", -0.09, 0.09, 2.8, "outer"), ("sec_wall_part", 4.94, 5.06, 2.6, "partition")])
    made.append(section.box(scene, "sec_part_cap", 4.94, 5.06, 2.6, 2.604, section.SLAB_CUT, section.FRONT, section.timber(False), jitter=0))
    made.append(section.box(scene, "sec_left_cap", -0.09, 0.09, 2.8, 2.804, section.SLAB_CUT - 0.4, section.FRONT, section.timber(False), jitter=0))
    # How far the ground is seen: to where the foot of the frame meets it.
    z_far = (-plib.V_FOOT - 0.34 * math.cos(plib.PITCH)) / math.sin(plib.PITCH)
    made += section.ground(scene, FRAME_X0 - 0.3, FRAME_X1, z_far)
    print("section and ground:", len(made), "pieces; ground seen to z =", round(z_far, 2))
    # The game's lawn and its fallen leaves run right up to the wall; under the paving they go (blades came up through
    # the flags).
    for o in scene.objects:
        if o.type == "MESH" and (o.name.endswith("_grass") or o.name.endswith("_fallen-leaves")):
            bm = bmesh.new()
            bm.from_mesh(o.data)
            mw = o.matrix_world
            under = []
            for f in bm.faces:
                c = mw @ f.calc_center_median()
                if FRAME_X0 - 0.8 < c.x < FRAME_X1 + 0.5 and section.FRONT - 0.5 < -c.y < section.FRONT + section.PATH + 0.03:
                    under.append(f)
            bmesh.ops.delete(bm, geom=under, context="FACES")
            bm.to_mesh(o.data)
            bm.free()
            print("under the paving:", o.name, len(under), "faces taken out")
    # In the `open` pass (04-render.py) the room has only the back part of its ceiling: this stands in for it there.
    bpy.ops.mesh.primitive_plane_add(size=1.0)
    back = bpy.context.active_object
    back.name = "open_ceiling"
    back.location = b(4.8, 2.6, section.SLAB_CUT / 2 - 0.2)
    back.scale = (9.9, section.SLAB_CUT - 0.4, 1.0)
    back.rotation_euler = (math.pi, 0.0, 0.0)
    back.data.materials.append(section.plaster())
    back.visible_camera = False
    back.hide_render = True
    back["open_only"] = True

# The curtain pole and the curtains on the left wall's window run straight at the camera: all of them that shows is
# their ends, a murky upright at the picture's left edge. They stay for the light (the street lamp comes in past
# them) and go from the camera's sight.
hidden_left = 0
for o in list(scene.objects):
    if o.type != "MESH" or o.get("section"):
        continue
    lo, hi = box_of(o)
    is_pole = 2.1 < lo.z and hi.z < 2.35 and hi.x < 0.35 and (hi.y - lo.y) > 1.2
    is_bracket = 2.0 < lo.z and hi.z < 2.4 and hi.x < 0.35 and lo.x > 0.05 and (hi.x - lo.x) < 0.3 and (hi.y - lo.y) < 0.3
    if o.get("curtain") or is_pole or is_bracket:
        o.visible_camera = False
        hidden_left += 1
print("curtains, pole and brackets out of the camera's sight:", hidden_left)

# ------------------------------------------------------------------ wear, and where things meet
def wear(m):
    """Paper in a lived-in room is not one flat tone: a little darker toward the skirting and into the corners,
    and faintly clouded. (By position, not by rays: an occlusion node on every wall made every bounce of light
    in the room pay for eight more rays, and the render ten times longer.)"""
    bs = principled(m)
    if not bs or m.get("worn"):
        return
    nt = m.node_tree
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs[0])

    def ramp(sock, a, b_, lo, hi):
        n = nt.nodes.new("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHSTEP"
        n.inputs["From Min"].default_value = a
        n.inputs["From Max"].default_value = b_
        n.inputs["To Min"].default_value = lo
        n.inputs["To Max"].default_value = hi
        nt.links.new(sock, n.inputs["Value"])
        return n.outputs["Result"]

    def times(a, b_):
        n = nt.nodes.new("ShaderNodeMath")
        n.operation = "MULTIPLY"
        nt.links.new(a, n.inputs[0])
        nt.links.new(b_, n.inputs[1])
        return n.outputs[0]

    # Toward the floor, toward the room's two back corners (x = 0.09 and 4.94), and cloudy.
    low = ramp(sep.outputs["Z"], 0.1, 1.0, 0.74, 1.0)
    left = ramp(sep.outputs["X"], 0.09, 0.8, 0.72, 1.0)
    right = ramp(sep.outputs["X"], 4.94, 4.2, 0.72, 1.0)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.3
    noise.inputs["Detail"].default_value = 3.0
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    cloud = ramp(noise.outputs["Fac"], 0.3, 0.7, 0.86, 1.0)
    factor = times(times(low, left), times(right, cloud))
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 1.0
    src = colour_source(m)
    if src:
        nt.links.new(src, mul.inputs[6])
    else:
        mul.inputs[6].default_value = bs.inputs["Base Color"].default_value
    grey = nt.nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        nt.links.new(factor, grey.inputs[i])
    nt.links.new(grey.outputs[0], mul.inputs[7])
    nt.links.new(mul.outputs[2], bs.inputs["Base Color"])
    m["worn"] = True


for m in bpy.data.materials:
    if m.get("papered"):
        wear(m)

# ------------------------------------------------------------------ things
# The shade the furniture's maker painted into its cloth (folds, creases, wear, in the mesh's own colours) was
# for a game that could not light a fold. Path-traced, it is shade on top of shade: the couch came out mottled.
# The cloth keeps a quarter of it, and its own grey-green is brought up to where a woven cloth sits.
for m in bpy.data.materials:
    base = m.name.split(".")[0]
    if base in ("fam_couch_cloth", "fam_sofa_cloth"):
        nt = m.node_tree
        for n in list(nt.nodes):
            if n.type != "MIX" or n.blend_type != "MULTIPLY":
                continue
            painted = [i for i in (n.inputs[6], n.inputs[7]) if i.links and i.links[0].from_node.type in ("VERTEX_COLOR", "ATTRIBUTE")]
            if not painted:
                continue
            sock = painted[0]
            src = sock.links[0].from_socket
            less = nt.nodes.new("ShaderNodeMix")
            less.data_type = "RGBA"
            less.blend_type = "MIX"
            less.inputs[0].default_value = 0.25
            less.inputs[6].default_value = (0.62, 0.62, 0.62, 1.0)  # (about what the painted shade averages)
            nt.links.new(src, less.inputs[7])
            nt.links.new(less.outputs[2], sock)
            other = n.inputs[7] if sock == n.inputs[6] else n.inputs[6]
            if not other.links and base == "fam_couch_cloth":
                c = other.default_value
                other.default_value = (c[0] * 1.35, c[1] * 1.35, c[2] * 1.35, c[3])

# Where things stand on the boards: the floor is a little darker in every crease (under a couch's foot, round a
# pot, along the skirting), as dust and lost light make it. Measured by the path tracer, ray by ray.
for m in floor_mats:
    bs = principled(m)
    src = colour_source(m)
    if bs and src and not m.get("creased"):
        nt = m.node_tree
        ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 6
        ao.inputs["Distance"].default_value = 0.16
        ramp = nt.nodes.new("ShaderNodeMapRange")
        ramp.inputs["From Min"].default_value = 0.3
        ramp.inputs["To Min"].default_value = 0.22
        nt.links.new(ao.outputs["AO"], ramp.inputs["Value"])
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        nt.links.new(src, mul.inputs[6])
        grey = nt.nodes.new("ShaderNodeCombineColor")
        for i in range(3):
            nt.links.new(ramp.outputs["Result"], grey.inputs[i])
        nt.links.new(grey.outputs[0], mul.inputs[7])
        nt.links.new(mul.outputs[2], bs.inputs["Base Color"])
        m["creased"] = True
        if HOUSE:
            # No two boards of a floor are one tone, and a floor is worn where it is walked on: each board (14 cm
            # wide, a couple of metres long, laid along the house) a little lighter or darker than its neighbours,
            # and a slow unevenness over that.
            geo = nt.nodes.new("ShaderNodeNewGeometry")
            boards = nt.nodes.new("ShaderNodeTexBrick")
            boards.offset = 0.37
            boards.inputs["Scale"].default_value = 1.0
            boards.inputs["Brick Width"].default_value = 1.9
            boards.inputs["Row Height"].default_value = 0.14
            boards.inputs["Mortar Size"].default_value = 0.0
            boards.inputs["Bias"].default_value = 0.0
            boards.inputs["Color1"].default_value = (0.84, 0.84, 0.84, 1.0)
            boards.inputs["Color2"].default_value = (1.08, 1.08, 1.08, 1.0)
            nt.links.new(geo.outputs["Position"], boards.inputs["Vector"])
            worn = nt.nodes.new("ShaderNodeTexNoise")
            worn.inputs["Scale"].default_value = 0.9
            worn.inputs["Detail"].default_value = 3.0
            nt.links.new(geo.outputs["Position"], worn.inputs["Vector"])
            lift = nt.nodes.new("ShaderNodeMapRange")
            lift.inputs["From Min"].default_value = 0.3
            lift.inputs["From Max"].default_value = 0.7
            lift.inputs["To Min"].default_value = 0.88
            lift.inputs["To Max"].default_value = 1.06
            nt.links.new(worn.outputs["Fac"], lift.inputs["Value"])
            both = nt.nodes.new("ShaderNodeVectorMath")
            both.operation = "SCALE"
            nt.links.new(boards.outputs["Color"], both.inputs[0])
            nt.links.new(lift.outputs["Result"], both.inputs[3])
            vary = nt.nodes.new("ShaderNodeMix")
            vary.data_type = "RGBA"
            vary.blend_type = "MULTIPLY"
            vary.inputs[0].default_value = 1.0
            nt.links.new(mul.outputs[2], vary.inputs[6])
            nt.links.new(both.outputs[0], vary.inputs[7])
            nt.links.new(vary.outputs[2], bs.inputs["Base Color"])

# The couch: its cloth is a dark one, and all the camera sees of it is its shadow side. More of the soft light
# woven cloth gives back at a grazing angle, and its weave a little deeper, so its back is cloth and not a hole.
for m in bpy.data.materials:
    if m.name.split(".")[0] in ("fam_couch_cloth", "fam_sofa_cloth"):
        cloth(m, 0.8, (1.0, 0.95, 0.88))
        for n in m.node_tree.nodes:
            if n.type == "NORMAL_MAP":
                n.inputs["Strength"].default_value = min(1.6, n.inputs["Strength"].default_value * 1.6)
        if HOUSE and not m.get("napped"):
            # Sat-on cloth is not one flat tone: the nap lies this way and that, and it is worn paler where
            # backs and arms have rubbed it.
            bs = principled(m)
            src = colour_source(m)
            if bs and src:
                nt = m.node_tree
                geo = nt.nodes.new("ShaderNodeNewGeometry")
                fine = nt.nodes.new("ShaderNodeTexNoise")
                fine.inputs["Scale"].default_value = 14.0
                fine.inputs["Detail"].default_value = 4.0
                nt.links.new(geo.outputs["Position"], fine.inputs["Vector"])
                nap = nt.nodes.new("ShaderNodeMapRange")
                nap.inputs["From Min"].default_value = 0.28
                nap.inputs["From Max"].default_value = 0.72
                nap.inputs["To Min"].default_value = 0.8
                nap.inputs["To Max"].default_value = 1.22
                nt.links.new(fine.outputs["Fac"], nap.inputs["Value"])
                grey = nt.nodes.new("ShaderNodeCombineColor")
                for i in range(3):
                    nt.links.new(nap.outputs["Result"], grey.inputs[i])
                mul = nt.nodes.new("ShaderNodeMix")
                mul.data_type = "RGBA"
                mul.blend_type = "MULTIPLY"
                mul.inputs[0].default_value = 1.0
                nt.links.new(src, mul.inputs[6])
                nt.links.new(grey.outputs[0], mul.inputs[7])
                nt.links.new(mul.outputs[2], bs.inputs["Base Color"])
                m["napped"] = True

# Where Jo sits: a cushion that has been sat in for an evening has given. The seat under him is pressed down and
# the back cushion behind his shoulders pressed in, its top edge a little lower there (the top edge is the part of
# this the camera sees, and it stays when he has got up and gone).
SEAT = MANIFEST["couch"]
for o in scene.objects:
    if o.type == "MESH" and o.name.endswith("_couch"):
        lo, hi = box_of(o)
        inv = o.matrix_world.inverted()
        back_face = lo.y + (hi.y - lo.y) * 0.34  # (Blender's -y is toward the viewer: the back cushions are at the low end)
        moved = 0
        for v in o.data.vertices:
            p = o.matrix_world @ v.co
            side = math.exp(-((p.x - SEAT["x"]) / 0.24) ** 2)
            push = Vector((0.0, 0.0, 0.0))
            if p.z > 0.62 and p.y < back_face + 0.12:
                # the back cushion: in toward the couch's back, and down along its top
                high = min(1.0, max(0.0, (p.z - 0.62) / 0.3))
                push.y -= 0.03 * side * (1 - 0.5 * high)
                push.z -= 0.028 * side * high
            elif 0.3 < p.z <= 0.62 and p.y > back_face - 0.1:
                # the seat cushion
                depth = math.exp(-((p.y - (back_face + 0.3)) / 0.26) ** 2)
                push.z -= 0.035 * side * depth
            if push.length > 1e-4:
                v.co = inv @ (p + push)
                moved += 1
        o.data.update()
        print("couch: cushions pressed where he sits,", moved, "points; back cushions face at y", round(back_face, 2))

        # Cushions that have been sat on for years have given along their tops: each back cushion is a little lower
        # in its middle than at its corners.
        mid = (lo.x + hi.x) / 2
        arm = 0.2
        for v in o.data.vertices:
            p = o.matrix_world @ v.co
            if p.z > 0.7 and lo.x + arm < p.x < hi.x - arm:
                span = (mid - lo.x - arm)
                u = ((p.x - lo.x - arm) % span) / span
                high = min(1.0, (p.z - 0.7) / 0.25)
                v.co = inv @ (p + Vector((0.0, 0.0, -0.016 * math.sin(math.pi * u) ** 2 * high)))
        o.data.update()

        # Piping: the cord sewn along the seams. This couch's mesh is one soft skin with no edges to follow, so the
        # seams are laid on it where an upholsterer puts them (found by dropping points onto the cloth): along the
        # front top edge of the back cushions, round the panel of the outer back, down
        # its middle, and along the tops of the arms.
        from mathutils.bvhtree import BVHTree  # noqa: E402

        wv = [o.matrix_world @ v.co for v in o.data.vertices]
        tree = BVHTree.FromPolygons(wv, [tuple(pl.vertices) for pl in o.data.polygons])

        def drop(points, direction):
            out = []
            for p in points:
                hit, normal, _, _ = tree.ray_cast(Vector(p) - Vector(direction) * 3.0, Vector(direction))
                if hit is not None:
                    out.append(hit + normal * 0.0015)
            return out

        def run(a, b_, n=60):
            return [Vector(a).lerp(Vector(b_), i / (n - 1)) for i in range(n)]

        down, inward = (0.0, 0.0, -1.0), (0.0, 1.0, 0.0)
        x0, x1 = lo.x + 0.045, hi.x - 0.045
        top = hi.z
        lines = [
            # (Not along the back's top edge: that edge is the couch's outline against the lit wall, and a cord on
            # it stood off the sagging cushions like a wire.)
            # (the cushions' front top edge: not in the game's picture, where it read as a wire along the couch's back)
            *([] if HOUSE else [drop(run((lo.x + arm + 0.02, back_face - 0.03, 0), (hi.x - arm - 0.02, back_face - 0.03, 0), 90), down)]),
            drop(run((x0, 0, 0.1), (x0, 0, top - 0.12), 40), inward),  # the outer back's panel: left, right, foot, middle
            drop(run((x1, 0, 0.1), (x1, 0, top - 0.12), 40), inward),
            drop(run((x0, 0, 0.1), (x1, 0, 0.1), 90), inward),
            drop(run((mid, 0, 0.1), (mid, 0, top - 0.06), 40), inward),
            drop(run((lo.x + 0.1, lo.y + 0.08, 0), (lo.x + 0.1, hi.y - 0.06, 0), 50), down),  # the arms' tops
            drop(run((hi.x - 0.1, lo.y + 0.08, 0), (hi.x - 0.1, hi.y - 0.06, 0), 50), down),
        ]
        cord = bpy.data.curves.new("couch_piping", "CURVE")
        cord.dimensions = "3D"
        cord.bevel_depth = 0.0038
        cord.bevel_resolution = 2
        kept = 0
        for pts in lines:
            # (A point that fell through a gap between cushions lands far from its neighbours: the cord is cut there.)
            runs, cur = [], []
            for q in pts:
                if cur and (q - cur[-1]).length > 0.08:
                    runs.append(cur)
                    cur = []
                cur.append(q)
            runs.append(cur)
            for r in runs:
                if len(r) < 4:
                    continue
                sp = cord.splines.new("POLY")
                sp.points.add(len(r) - 1)
                for pt, q in zip(sp.points, r):
                    pt.co = (q.x, q.y, q.z, 1.0)
                kept += 1
        piping = bpy.data.objects.new("couch_piping", cord)
        scene.collection.objects.link(piping)
        # (The cloth's own material takes its colour from the mesh's painted colours, which a cord has none of: it
        # came out black, a wire lying along the cushions. The cord has the cloth's colour, a shade darker.)
        pm = bpy.data.materials.new("couch_piping")
        pm.use_nodes = True
        pbs = principled(pm)
        pbs.inputs["Base Color"].default_value = (0.105, 0.1, 0.082, 1.0)
        pbs.inputs["Roughness"].default_value = 0.85
        pbs.inputs["Sheen Weight"].default_value = 0.6
        cord.materials.append(pm)
        print("couch: piping in", kept, "runs")

# The plant: a leaf lets a little light through, and has a wax to it.
for m in bpy.data.materials:
    if m.name.startswith("fam_plant"):
        bs = principled(m)
        src = colour_source(m)
        if bs and src:
            nt = m.node_tree
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            nt.links.new(src, sep.inputs["Color"])
            green = nt.nodes.new("ShaderNodeMath")
            green.operation = "SUBTRACT"
            nt.links.new(sep.outputs["Green"], green.inputs[0])
            nt.links.new(sep.outputs["Red"], green.inputs[1])
            leaf = nt.nodes.new("ShaderNodeMapRange")
            leaf.inputs["From Min"].default_value = 0.0
            leaf.inputs["From Max"].default_value = 0.06
            leaf.inputs["To Min"].default_value = 0.0
            leaf.inputs["To Max"].default_value = 0.35
            nt.links.new(green.outputs[0], leaf.inputs["Value"])
            through = nt.nodes.new("ShaderNodeBsdfTranslucent")
            lit = nt.nodes.new("ShaderNodeMix")
            lit.data_type = "RGBA"
            lit.blend_type = "MULTIPLY"
            lit.inputs[0].default_value = 1.0
            nt.links.new(src, lit.inputs[6])
            lit.inputs[7].default_value = (1.6, 2.0, 0.9, 1.0)
            nt.links.new(lit.outputs[2], through.inputs["Color"])
            mix = nt.nodes.new("ShaderNodeMixShader")
            nt.links.new(leaf.outputs["Result"], mix.inputs[0])
            nt.links.new(bs.outputs[0], mix.inputs[1])
            nt.links.new(through.outputs[0], mix.inputs[2])
            nt.links.new(mix.outputs[0], output(m).inputs["Surface"])
            bs.inputs["Coat Weight"].default_value = 0.25
            bs.inputs["Coat Roughness"].default_value = 0.25


def islands(me):
    """The loose parts of a mesh, as lists of vertex indices."""
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    seen = set()
    out = []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack = [v]
        part = []
        seen.add(v.index)
        while stack:
            a = stack.pop()
            part.append(a.index)
            for e in a.link_edges:
                o2 = e.other_vert(a)
                if o2.index not in seen:
                    seen.add(o2.index)
                    stack.append(o2)
        out.append(part)
    bm.free()
    return out


def tint_vertices(me, verts, fn):
    """Runs fn(r, g, b) over the mesh's own colours at these vertices."""
    if not me.color_attributes:
        return
    attr = me.color_attributes[0]
    chosen = set(verts)
    if attr.domain == "POINT":
        for i in chosen:
            c = attr.data[i].color
            attr.data[i].color = (*fn(c[0], c[1], c[2]), c[3])
    else:
        for loop in me.loops:
            if loop.vertex_index in chosen:
                c = attr.data[loop.index].color
                attr.data[loop.index].color = (*fn(c[0], c[1], c[2]), c[3])


# The bookcase: its two valve radios were one radio twice, and its books one row many times over. The second
# radio is the smaller, blue-grey one the level first had beside the brown one (furnish.ts: 0.44 m against
# 0.5 m, 0x39474f against 0x86603e), and every book keeps its own colour a little more loudly, and its own height.
import colorsys  # noqa: E402
import random  # noqa: E402

rng = random.Random(4)
shelf = next((f for f in [(3.15, 4.75)]), None)
radio2 = (3.98, 4.64, 0.95, 1.33)  # x from, x to, height from, to: the right-hand radio's place on the middle shelf
changed = {"radio": 0, "books": 0}
for o in scene.objects:
    if o.type != "MESH" or not any(sl.material and sl.material.name.startswith("fam_bookcase") for sl in o.material_slots):
        continue
    me = o.data
    mw = o.matrix_world
    co = [mw @ v.co for v in me.vertices]
    is_cloth = any(sl.material.name.startswith("fam_bookcase_cloth") for sl in o.material_slots)
    for part in islands(me):
        xs = [co[i].x for i in part]
        zs = [co[i].z for i in part]
        if min(xs) >= radio2[0] and max(xs) <= radio2[1] and min(zs) >= radio2[2] and max(zs) <= radio2[3] and max(zs) - min(zs) < 0.36:
            # Smaller, about the middle of its foot, and blue-grey.
            cx = (radio2[0] + radio2[1]) / 2
            inv = mw.inverted()
            for i in part:
                p = co[i]
                # (For the game's whole-house picture it is narrower still: at that size two radios of one shape
                # read as one radio twice, whatever their colours.)
                q = Vector((cx + (p.x - cx) * (0.6 if HOUSE else 0.86), p.y, 0.945 + (p.z - 0.945) * (0.92 if HOUSE else 0.82)))
                me.vertices[i].co = inv @ q
            tint_vertices(me, part, lambda r, g, b_: (r * 0.5, g * 0.72, b_ * 0.95))
            changed["radio"] += 1
        elif is_cloth and max(zs) - min(zs) > 0.12 and max(xs) - min(xs) < 0.09:
            # A standing book: its own colour, and its own depth on the shelf (no row of books has one face).
            back = rng.uniform(0.0, 0.035)
            for i in part:
                me.vertices[i].co.y += back
            k = rng.uniform(0.8, 1.2)
            sat = rng.uniform(1.3, 1.9)

            def louder(r, g, b_, k=k, sat=sat):
                h, s2, v = colorsys.rgb_to_hsv(min(1, r), min(1, g), min(1, b_))
                return colorsys.hsv_to_rgb(h, min(1.0, s2 * sat), min(1.0, v * k))

            tint_vertices(me, part, louder)
            changed["books"] += 1
    me.update()
print("bookcase:", changed)

# The rug: woven cloth with a soft sheen. (A real pile was tried as short hair on it and is not here: Blender's
# particle hair grew metres long from this mesh and filled the room. It keeps its flat weave.)
for o in scene.objects:
    if o.type == "MESH" and ("rug" in o.name or "runner" in o.name):
        for m in [sl.material for sl in o.material_slots if sl.material]:
            cloth(m, 0.7)
# ...and it has a thickness: a centimetre and a half of it, with a soft edge.
for o in scene.objects:
    if o.type != "MESH" or "rug-trim" in o.name:
        continue
    lo, hi = box_of(o)
    if hi.z < 0.03 and lo.z > -0.01 and 1.0 < lo.x < 1.3 and 3.0 < hi.x < 3.4 and len(o.data.polygons) >= 100:
        solid = o.modifiers.new("thick", "SOLIDIFY")
        solid.thickness = 0.026 if HOUSE else 0.014
        solid.offset = 1.0
        ease = o.modifiers.new("soft", "BEVEL")
        ease.width = 0.005
        ease.segments = 3
        print("rug thickened:", o.name)
        # A bound edge: a darker woven border a hand wide, and a thin line inside it. (By where on the rug a point
        # is; the rug is the game's, its border is how a rug is finished.)
        for m in [sl.material for sl in o.material_slots if sl.material]:
            bs = principled(m)
            src = colour_source(m)
            if not bs or not src or m.get("bound"):
                continue
            nt = m.node_tree
            geo = nt.nodes.new("ShaderNodeNewGeometry")
            sep = nt.nodes.new("ShaderNodeSeparateXYZ")
            nt.links.new(geo.outputs["Position"], sep.inputs[0])

            def math_(op, a, b_):
                n = nt.nodes.new("ShaderNodeMath")
                n.operation = op
                for i, v in enumerate((a, b_)):
                    if isinstance(v, (int, float)):
                        n.inputs[i].default_value = v
                    else:
                        nt.links.new(v, n.inputs[i])
                return n.outputs[0]

            dx = math_("MINIMUM", math_("SUBTRACT", sep.outputs["X"], lo.x), math_("SUBTRACT", hi.x, sep.outputs["X"]))
            dy = math_("MINIMUM", math_("SUBTRACT", sep.outputs["Y"], lo.y), math_("SUBTRACT", hi.y, sep.outputs["Y"]))
            d = math_("MINIMUM", dx, dy)

            def step(a, b_, lo_v, hi_v):
                n = nt.nodes.new("ShaderNodeMapRange")
                n.interpolation_type = "SMOOTHSTEP"
                n.inputs["From Min"].default_value = a
                n.inputs["From Max"].default_value = b_
                n.inputs["To Min"].default_value = lo_v
                n.inputs["To Max"].default_value = hi_v
                nt.links.new(d, n.inputs["Value"])
                return n.outputs["Result"]

            border = step(0.07, 0.078, 0.42, 1.0)
            line_in = step(0.115, 0.12, 0.0, 1.0)
            line_out = step(0.132, 0.137, 1.0, 0.0)
            line = math_("SUBTRACT", 1.0, math_("MULTIPLY", math_("MULTIPLY", line_in, line_out), 0.45))
            factor = math_("MULTIPLY", border, line)
            grey = nt.nodes.new("ShaderNodeCombineColor")
            for i in range(3):
                nt.links.new(factor, grey.inputs[i])
            mul = nt.nodes.new("ShaderNodeMix")
            mul.data_type = "RGBA"
            mul.blend_type = "MULTIPLY"
            mul.inputs[0].default_value = 1.0
            nt.links.new(src, mul.inputs[6])
            nt.links.new(grey.outputs[0], mul.inputs[7])
            nt.links.new(mul.outputs[2], bs.inputs["Base Color"])
            m["bound"] = True

# ------------------------------------------------------------------ haze
# The living room's air, very slightly dusty: enough that the lamp's two cones and the television's glow have
# a body, not enough to grey the room.
bpy.ops.mesh.primitive_cube_add(size=1.0)
haze = bpy.context.active_object
haze.name = "haze"
# (Clear of every wall, the floor and the ceiling by a few centimetres. A volume whose face lies IN a wall's face
# leaves Cycles unsure, point by point, whether that wall is in the haze: it showed as a band across the room.)
haze.location = b(2.5, 1.3, 2.3)
haze.scale = (4.76, 4.34, 2.5)
hm = bpy.data.materials.new("haze")
hm.use_nodes = True
nt = hm.node_tree
nt.nodes.clear()
out = nt.nodes.new("ShaderNodeOutputMaterial")
vol = nt.nodes.new("ShaderNodeVolumeScatter")
vol.inputs["Density"].default_value = 0.005
vol.inputs["Anisotropy"].default_value = 0.5
vol.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
nt.links.new(vol.outputs[0], out.inputs["Volume"])
haze.data.materials.append(hm)
haze.visible_shadow = False
scene.cycles.volume_step_rate = 1.0

# ------------------------------------------------------------------ smooth shading, camera, done
for o in scene.objects:
    if o.type == "MESH":
        try:
            for p in o.data.polygons:
                p.use_smooth = p.use_smooth
        except Exception:
            pass
plib.make_camera(scene)
vl = scene.view_layers[0]
vl.use_pass_z = True
vl.cycles.denoising_store_passes = True
bpy.ops.wm.save_as_mainfile(filepath=plib.BLEND)
print("saved", plib.BLEND)
