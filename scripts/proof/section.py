"""The slice through the building, and the ground in front of it, as real things.

The game draws its cut faces as a flat section drawing. Here the cut is modelled: the floor over the room as
joists between a plaster ceiling and floorboards, the outer wall as weatherboard, studs with wool between them
and plasterboard, the partition as a stud wall, the ground floor as boards on joists on a brick footing, and in
front of the house a strip of paving and a lawn. Sawn faces, each piece a little off the next in colour and by a
millimetre or two in depth.

Everything here is lit only by what light reaches it (see `04-render.py`, the `open` pass: the house is
rendered once more with its front really gone, and that render is what the section and the ground are taken
from, so the room's spill falls on the paving and comes back up onto the cut faces, and the moon and the sky do
the rest).

The floor over the room is cut further back than the walls (at z = SLAB_CUT, not at the front): from this
camera, which looks down, a slab cut at the front hides the top of the back wall and the pictures hung there.
"""
import math
import random

import bpy
from mathutils import Vector

SLAB_CUT = 3.0  # how far from the back wall the floor over the room is cut (metres; the front is at 4.6)
FRONT = 4.64  # the cut face of the walls and the ground floor
PATH = 2.4  # how wide the paving along the foot of the house is (it runs out of the foot of the frame: the lawn begins beyond)
rng = random.Random(21)


def gb(x, y, z):
    """A point of the game's (x right, y up, z toward the viewer) in Blender's axes."""
    return Vector((x, -z, y))


def _material(name, build):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bs = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    build(nt, bs)
    return m


def _object_colour(nt, strength=0.14):
    """Each piece its own shade: a random factor per object, about 1."""
    info = nt.nodes.new("ShaderNodeObjectInfo")
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value = 1.0 - strength
    ramp.inputs["To Max"].default_value = 1.0 + strength
    nt.links.new(info.outputs["Random"], ramp.inputs["Value"])
    return ramp.outputs["Result"], info


def _times(nt, colour_socket, factor_socket):
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1.0
    nt.links.new(colour_socket, mix.inputs[6])
    grey = nt.nodes.new("ShaderNodeCombineColor")
    for i in range(3):
        nt.links.new(factor_socket, grey.inputs[i])
    nt.links.new(grey.outputs[0], mix.inputs[7])
    return mix.outputs[2]


def timber(end_grain):
    """Sawn softwood. `end_grain`: the face that looks at the camera is the end of the piece (growth rings)."""

    def build(nt, bs):
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        info_factor, info = _object_colour(nt, 0.3)
        mapping = nt.nodes.new("ShaderNodeMapping")
        # (Each piece reads the grain at its own place, so no two ends carry the same rings.)
        offset = nt.nodes.new("ShaderNodeVectorMath")
        offset.operation = "SCALE"
        offset.inputs[3].default_value = 7.0
        combine = nt.nodes.new("ShaderNodeCombineXYZ")
        for i in range(3):
            nt.links.new(info.outputs["Random"], combine.inputs[i])
        nt.links.new(combine.outputs[0], offset.inputs[0])
        add = nt.nodes.new("ShaderNodeVectorMath")
        nt.links.new(geo.outputs["Position"], add.inputs[0])
        nt.links.new(offset.outputs[0], add.inputs[1])
        nt.links.new(add.outputs[0], mapping.inputs[0])
        wave = nt.nodes.new("ShaderNodeTexWave")
        wave.wave_type = "RINGS" if end_grain else "BANDS"
        wave.rings_direction = "Y" if end_grain else "X"
        wave.bands_direction = "Z"
        wave.inputs["Scale"].default_value = 38.0 if end_grain else 55.0
        wave.inputs["Distortion"].default_value = 2.2
        wave.inputs["Detail"].default_value = 3.0
        wave.inputs["Detail Scale"].default_value = 1.4
        nt.links.new(mapping.outputs[0], wave.inputs["Vector"])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        # (Old joists, sawn through: darkened with a house's years, not fresh from the yard.)
        ramp.color_ramp.elements[0].color = (0.085, 0.06, 0.04, 1.0)
        ramp.color_ramp.elements[1].color = (0.15, 0.11, 0.075, 1.0)
        nt.links.new(wave.outputs["Fac"], ramp.inputs[0])
        nt.links.new(_times(nt, ramp.outputs[0], info_factor), bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = 0.72
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.25
        bump.inputs["Distance"].default_value = 0.002
        nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], bs.inputs["Normal"])

    return _material("section_timber_end" if end_grain else "section_timber", build)


def plaster():
    def build(nt, bs):
        factor, _ = _object_colour(nt, 0.05)
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 60.0
        noise.inputs["Detail"].default_value = 4.0
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (0.56, 0.54, 0.5, 1.0)
        ramp.color_ramp.elements[1].color = (0.72, 0.7, 0.66, 1.0)
        nt.links.new(noise.outputs["Fac"], ramp.inputs[0])
        nt.links.new(_times(nt, ramp.outputs[0], factor), bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = 0.9
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.2
        bump.inputs["Distance"].default_value = 0.001
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], bs.inputs["Normal"])

    return _material("section_plaster", build)


def wool():
    """Mineral wool between the studs: a dull ochre, fibrous."""

    def build(nt, bs):
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 140.0
        noise.inputs["Detail"].default_value = 6.0
        noise.inputs["Roughness"].default_value = 0.75
        big = nt.nodes.new("ShaderNodeTexNoise")
        big.inputs["Scale"].default_value = 9.0
        mixf = nt.nodes.new("ShaderNodeMath")
        mixf.operation = "MULTIPLY"
        nt.links.new(noise.outputs["Fac"], mixf.inputs[0])
        nt.links.new(big.outputs["Fac"], mixf.inputs[1])
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (0.08, 0.065, 0.04, 1.0)
        ramp.color_ramp.elements[0].position = 0.1
        ramp.color_ramp.elements[1].color = (0.2, 0.17, 0.11, 1.0)
        ramp.color_ramp.elements[1].position = 0.45
        nt.links.new(mixf.outputs[0], ramp.inputs[0])
        nt.links.new(ramp.outputs[0], bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = 1.0
        bs.inputs["Sheen Weight"].default_value = 0.4
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.9
        bump.inputs["Distance"].default_value = 0.006
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], bs.inputs["Normal"])

    return _material("section_wool", build)


def brick():
    def build(nt, bs):
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        swap = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(geo.outputs["Position"], swap.inputs[0])
        uv = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(swap.outputs["X"], uv.inputs["X"])
        nt.links.new(swap.outputs["Z"], uv.inputs["Y"])
        tex = nt.nodes.new("ShaderNodeTexBrick")
        tex.offset = 0.5
        tex.inputs["Scale"].default_value = 1.0
        tex.inputs["Brick Width"].default_value = 0.225
        tex.inputs["Row Height"].default_value = 0.075
        tex.inputs["Mortar Size"].default_value = 0.009
        tex.inputs["Mortar Smooth"].default_value = 0.3
        tex.inputs["Bias"].default_value = -0.2
        tex.inputs["Color1"].default_value = (0.34, 0.13, 0.08, 1.0)
        tex.inputs["Color2"].default_value = (0.47, 0.2, 0.11, 1.0)
        tex.inputs["Mortar"].default_value = (0.5, 0.47, 0.42, 1.0)
        nt.links.new(uv.outputs[0], tex.inputs["Vector"])
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 45.0
        noise.inputs["Detail"].default_value = 5.0
        shade = nt.nodes.new("ShaderNodeMapRange")
        shade.inputs["To Min"].default_value = 0.72
        shade.inputs["To Max"].default_value = 1.12
        nt.links.new(noise.outputs["Fac"], shade.inputs["Value"])
        nt.links.new(_times(nt, tex.outputs["Color"], shade.outputs["Result"]), bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = 0.92
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.6
        bump.inputs["Distance"].default_value = 0.004
        height = nt.nodes.new("ShaderNodeMath")
        height.operation = "SUBTRACT"
        nt.links.new(noise.outputs["Fac"], height.inputs[0])
        nt.links.new(tex.outputs["Fac"], height.inputs[1])
        nt.links.new(height.outputs[0], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], bs.inputs["Normal"])

    return _material("section_brick", build)


def paving():
    """Concrete flags along the foot of the house: pale, a little stained, with joints."""

    def build(nt, bs):
        geo = nt.nodes.new("ShaderNodeNewGeometry")
        swap = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(geo.outputs["Position"], swap.inputs[0])
        uv = nt.nodes.new("ShaderNodeCombineXYZ")
        nt.links.new(swap.outputs["X"], uv.inputs["X"])
        nt.links.new(swap.outputs["Y"], uv.inputs["Y"])
        tex = nt.nodes.new("ShaderNodeTexBrick")
        tex.offset = 0.0
        tex.inputs["Brick Width"].default_value = 0.6
        tex.inputs["Row Height"].default_value = 0.45
        tex.inputs["Mortar Size"].default_value = 0.008
        tex.inputs["Color1"].default_value = (0.43, 0.41, 0.37, 1.0)
        tex.inputs["Color2"].default_value = (0.5, 0.48, 0.44, 1.0)
        tex.inputs["Mortar"].default_value = (0.12, 0.11, 0.09, 1.0)
        nt.links.new(uv.outputs[0], tex.inputs["Vector"])
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 5.0
        noise.inputs["Detail"].default_value = 8.0
        noise.inputs["Roughness"].default_value = 0.7
        shade = nt.nodes.new("ShaderNodeMapRange")
        shade.inputs["To Min"].default_value = 0.65
        shade.inputs["To Max"].default_value = 1.15
        nt.links.new(noise.outputs["Fac"], shade.inputs["Value"])
        nt.links.new(_times(nt, tex.outputs["Color"], shade.outputs["Result"]), bs.inputs["Base Color"])
        # Smooth stone, damp with the night: it holds a soft picture of the lit room in it. That picture is the
        # room's spill on the ground, and it goes when the lamp goes. (The flags lie in the shadow of the floor's
        # own edge, so the lamp cannot light them directly; what they give back is what they mirror.)
        damp = nt.nodes.new("ShaderNodeMapRange")
        damp.inputs["From Min"].default_value = 0.3
        damp.inputs["From Max"].default_value = 0.7
        damp.inputs["To Min"].default_value = 0.16
        damp.inputs["To Max"].default_value = 0.42
        nt.links.new(noise.outputs["Fac"], damp.inputs["Value"])
        nt.links.new(damp.outputs["Result"], bs.inputs["Roughness"])
        fine = nt.nodes.new("ShaderNodeTexNoise")
        fine.inputs["Scale"].default_value = 220.0
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.12
        bump.inputs["Distance"].default_value = 0.001
        nt.links.new(fine.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], bs.inputs["Normal"])

    return _material("section_paving", build)


def soil():
    def build(nt, bs):
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 30.0
        noise.inputs["Detail"].default_value = 6.0
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (0.05, 0.055, 0.025, 1.0)
        ramp.color_ramp.elements[1].color = (0.12, 0.13, 0.06, 1.0)
        nt.links.new(noise.outputs["Fac"], ramp.inputs[0])
        nt.links.new(ramp.outputs[0], bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = 1.0

    return _material("section_soil", build)


def grass_blade():
    def build(nt, bs):
        info = nt.nodes.new("ShaderNodeHairInfo")
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (0.05, 0.1, 0.03, 1.0)
        ramp.color_ramp.elements[1].color = (0.2, 0.32, 0.09, 1.0)
        nt.links.new(info.outputs["Intercept"], ramp.inputs[0])
        vary = nt.nodes.new("ShaderNodeMapRange")
        vary.inputs["To Min"].default_value = 0.6
        vary.inputs["To Max"].default_value = 1.25
        nt.links.new(info.outputs["Random"], vary.inputs["Value"])
        nt.links.new(_times(nt, ramp.outputs[0], vary.outputs["Result"]), bs.inputs["Base Color"])
        bs.inputs["Roughness"].default_value = 0.55
        bs.inputs["Subsurface Weight"].default_value = 0.0
        bs.inputs["Sheen Weight"].default_value = 0.2

    return _material("section_grass", build)


def dark():
    def build(nt, bs):
        bs.inputs["Base Color"].default_value = (0.012, 0.011, 0.01, 1.0)
        bs.inputs["Roughness"].default_value = 1.0

    return _material("section_dark", build)


def brass():
    def build(nt, bs):
        bs.inputs["Base Color"].default_value = (0.55, 0.4, 0.16, 1.0)
        bs.inputs["Metallic"].default_value = 1.0
        bs.inputs["Roughness"].default_value = 0.35

    return _material("section_brass", build)


def box(scene, name, x0, x1, y0, y1, z0, z1, mat, bevel=0.0015, jitter=0.002):
    """A box in the game's axes (y up, z toward the viewer). Its face toward the viewer sits a hair in or out, as sawn pieces do."""
    dz = rng.uniform(-jitter, jitter) if jitter else 0.0
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    o = bpy.context.active_object
    o.name = name
    o.location = gb((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1 + dz) / 2)
    o.scale = (abs(x1 - x0), abs(z1 + dz - z0), abs(y1 - y0))
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = o.modifiers.new("ease", "BEVEL")
        mod.width = bevel
        mod.segments = 3
    o.data.materials.append(mat)
    o["section"] = True
    return o


def build(scene, x_from, x_to, wall_ends):
    """
    `wall_ends`: the walls the cut goes through, as (name, x0, x1, top, kind), kind "outer" or "partition".
    Returns every object made.
    """
    made = []
    add = lambda *a, **k: made.append(box(scene, *a, **k)) or made[-1]
    t_end, t_side, pl, wo, br, dk = timber(True), timber(False), plaster(), wool(), brick(), dark()

    # ---- the ground floor: boards on joists on a brick footing, across the whole front
    add("sec_floor_backing", x_from, x_to, -0.34, 0.0, FRONT - 0.3, FRONT - 0.28, dk, bevel=0, jitter=0)
    x = x_from
    n = 0
    while x < x_to:  # floorboards run front to back: their ends show, boards of three widths
        w = min(rng.choice((0.115, 0.14, 0.14, 0.165)), x_to - x)
        # (Their top lip is rounded with wear: it is the one part of them the room's light reaches.)
        add(f"sec_board_{n}", x + 0.0008, x + w - 0.0008, -0.022, 0.0, FRONT - 0.3, FRONT, t_end, bevel=0.005, jitter=0.003)
        x += w
        n += 1
    # Joists at about 400 mm: set out by hand eighty years ago, no two bays the same, one doubled where a wall
    # once stood on it. The bays between them are the dark under a floor.
    x = math.floor(x_from / 0.4) * 0.4 + rng.uniform(-0.03, 0.03)
    n = 0
    while x < x_to:
        w = rng.uniform(0.044, 0.063)
        deep = rng.uniform(0.0, 0.02)
        if x + w > x_from:
            add(f"sec_joist_{n}", max(x, x_from), min(x + w, x_to), -0.172 - rng.uniform(0.0, 0.012), -0.022, FRONT - 0.28, FRONT - 0.004 - deep, t_end, jitter=0)
            if rng.random() < 0.14 and x + 2 * w + 0.004 < x_to:
                add(f"sec_joist_{n}_b", x + w + 0.003, x + 2 * w + 0.003, -0.172, -0.022, FRONT - 0.28, FRONT - 0.01 - deep, t_end, jitter=0)
        x += 0.4 + rng.uniform(-0.035, 0.035)
        n += 1
    add("sec_wallplate", x_from, x_to, -0.2, -0.172, FRONT - 0.12, FRONT - 0.002, t_side, jitter=0)
    add("sec_dpc", x_from, x_to, -0.204, -0.2, FRONT - 0.125, FRONT + 0.004, dk, bevel=0, jitter=0)
    add("sec_footing", x_from, x_to, -0.36, -0.204, FRONT - 0.22, FRONT + 0.002, br, bevel=0.002, jitter=0)

    # ---- the walls the cut goes through
    for name, x0, x1, top, kind in wall_ends:
        z0, z1 = FRONT - 0.14, FRONT
        skin = 0.0125 if kind == "partition" else 0.015
        inner0 = x0 + (skin if kind == "partition" else 0.022)
        inner1 = x1 - skin
        if kind == "outer":
            # Weatherboard outside (lapped boards: their ends show as a run of small tilted rectangles; here, one each 15 cm).
            y = 0.0
            k = 0
            while y < top:
                h = min(0.15, top - y)
                add(f"{name}_clad_{k}", x0 - 0.004 * (k % 2), inner0, y, y + h - 0.004, z0, z1, t_end, bevel=0.001)
                y += h
                k += 1
        else:
            add(f"{name}_skin_a", x0, inner0, 0.0, top, z0, z1, pl, bevel=0.0008)
        add(f"{name}_skin_b", inner1, x1, 0.0, top, z0, z1, pl, bevel=0.0008)
        # Plates top and bottom, a noggin half-way up: their ends. Wool between.
        add(f"{name}_sole", inner0, inner1, 0.0, 0.045, z0, z1, t_end)
        add(f"{name}_top_a", inner0, inner1, top - 0.09, top - 0.045, z0, z1, t_end)
        add(f"{name}_top_b", inner0, inner1, top - 0.045, top, z0, z1, t_end)
        add(f"{name}_noggin", inner0, inner1, 1.22, 1.265, z0, z1, t_end)
        add(f"{name}_wool_a", inner0 + 0.001, inner1 - 0.001, 0.045, 1.22, z0, z1 - 0.012, wo, bevel=0.004, jitter=0.004)
        add(f"{name}_wool_b", inner0 + 0.001, inner1 - 0.001, 1.265, top - 0.09, z0, z1 - 0.012, wo, bevel=0.004, jitter=0.004)

    # ---- the floor over the room, cut back to SLAB_CUT: plaster ceiling, joists, boards
    z1 = SLAB_CUT
    add("sec_slab_backing", x_from, x_to, 2.6, 2.8, z1 - 0.42, z1 - 0.4, dk, bevel=0, jitter=0)
    add("sec_slab_cap", x_from, x_to, 2.8, 2.802, z1 - 0.42, z1 - 0.01, dk, bevel=0, jitter=0)
    # (Lath and plaster, 22 mm, its lower edge crumbled round: the edge is what catches the room's light.)
    add("sec_ceiling", x_from, x_to, 2.6, 2.622, z1 - 0.4, z1, pl, bevel=0.009, jitter=0)
    x = x_from
    n = 0
    while x < x_to:
        w = min(rng.choice((0.115, 0.14, 0.14, 0.165)), x_to - x)
        add(f"sec_upboard_{n}", x + 0.0008, x + w - 0.0008, 2.778, 2.8, z1 - 0.4, z1, t_end, bevel=0.004, jitter=0.003)
        x += w
        n += 1
    x = math.floor(x_from / 0.4) * 0.4 + 0.2 + rng.uniform(-0.03, 0.03)
    n = 0
    while x < x_to:
        w = rng.uniform(0.044, 0.063)
        deep = rng.uniform(0.0, 0.02)
        if x + w > x_from:
            add(f"sec_upjoist_{n}", max(x, x_from), min(x + w, x_to), 2.622, 2.778, z1 - 0.4, z1 - 0.003 - deep, t_end, jitter=0)
            if rng.random() < 0.14 and x + 2 * w + 0.004 < x_to:
                add(f"sec_upjoist_{n}_b", x + w + 0.003, x + 2 * w + 0.003, 2.622, 2.778, z1 - 0.4, z1 - 0.012 - deep, t_end, jitter=0)
            # Strutting between some of the joists, set well back in the dark of the bay.
            if rng.random() < 0.55 and x + 0.45 < x_to:
                back = rng.uniform(0.2, 0.34)
                add(f"sec_strut_{n}", x + w, x + 0.4, 2.64 + rng.uniform(0, 0.03), 2.72 + rng.uniform(0, 0.03), z1 - back - 0.04, z1 - back, t_side, jitter=0)
        x += 0.4 + rng.uniform(-0.035, 0.035)
        n += 1
    return made


def build_house(scene, front=4.70):
    """The cut through the WHOLE house, for the game's cutaway: both floors' edges, the ceiling over the upper
    floor, and the ends of every wall the cut goes through. It stands a centimetre proud of the front wall's outer
    face (the front walls stay in the scene, out of the camera's sight, so that the rooms are lit as closed
    rooms): what lights it is the night outside, so it is quiet and dark, and is the same in every state of the
    house's lights."""
    made = []
    add = lambda *a, **k: made.append(box(scene, *a, **k)) or made[-1]
    t_end, t_side, pl, wo, br, dk = timber(True), timber(False), plaster(), wool(), brick(), dark()
    x_from, x_to = -0.09, 9.69

    def edge(tag, y0, y1, ceiling):
        """A floor seen end on between y0 and y1: (plaster under it,) joists, boards on top."""
        add(f"{tag}_backing", x_from, x_to, y0, y1, front - 0.3, front - 0.28, dk, bevel=0, jitter=0)
        low = y0
        if ceiling:
            add(f"{tag}_ceiling", x_from, x_to, y0, y0 + 0.022, front - 0.28, front, pl, bevel=0.006, jitter=0)
            low = y0 + 0.022
        x, n = x_from, 0
        while x < x_to:
            w = min(rng.choice((0.115, 0.14, 0.14, 0.165)), x_to - x)
            add(f"{tag}_board_{n}", x + 0.0008, x + w - 0.0008, y1 - 0.022, y1, front - 0.28, front, t_end, bevel=0.004, jitter=0.003)
            x += w
            n += 1
        x, n = math.floor(x_from / 0.4) * 0.4 + rng.uniform(-0.03, 0.03) + (0.2 if ceiling else 0.0), 0
        while x < x_to:
            w = rng.uniform(0.044, 0.063)
            deep = rng.uniform(0.0, 0.02)
            if x + w > x_from:
                add(f"{tag}_joist_{n}", max(x, x_from), min(x + w, x_to), low, y1 - 0.022, front - 0.28, front - 0.004 - deep, t_end, jitter=0)
                if rng.random() < 0.14 and x + 2 * w + 0.004 < x_to:
                    add(f"{tag}_joist_{n}_b", x + w + 0.003, x + 2 * w + 0.003, low, y1 - 0.022, front - 0.28, front - 0.01 - deep, t_end, jitter=0)
            x += 0.4 + rng.uniform(-0.035, 0.035)
            n += 1

    # The ground floor's boards on their joists, on a plate, a damp course and a brick footing.
    edge("sec_ground", -0.172, 0.0, False)
    add("sec_wallplate", x_from, x_to, -0.2, -0.172, front - 0.12, front - 0.002, t_side, jitter=0)
    add("sec_dpc", x_from, x_to, -0.204, -0.2, front - 0.125, front + 0.004, dk, bevel=0, jitter=0)
    add("sec_footing", x_from - 0.2, x_to + 0.2, -0.36, -0.204, front - 0.22, front + 0.002, br, bevel=0.002, jitter=0)
    # The floor between the storeys, and the ceiling over the upper one.
    edge("sec_mid", 2.6, 2.8, True)
    edge("sec_top", 5.4, 5.6, True)

    def wall(name, x0, x1, y0, y1, outer):
        z0, z1 = front - 0.14, front
        skin = 0.015 if outer else 0.0125
        inner0, inner1 = x0 + (0.022 if outer else skin), x1 - (0.022 if outer else skin)
        if outer:
            # Brick outside (this house is brick): the wall's own end, a course every 75 mm.
            add(f"{name}_brick", x0, x1, y0, y1, z0, z1, br, bevel=0.002, jitter=0)
            return
        add(f"{name}_skin_a", x0, inner0, y0, y1, z0, z1, pl, bevel=0.0008)
        add(f"{name}_skin_b", inner1, x1, y0, y1, z0, z1, pl, bevel=0.0008)
        add(f"{name}_sole", inner0, inner1, y0, y0 + 0.045, z0, z1, t_end)
        add(f"{name}_top_a", inner0, inner1, y1 - 0.09, y1 - 0.045, z0, z1, t_end)
        add(f"{name}_top_b", inner0, inner1, y1 - 0.045, y1, z0, z1, t_end)
        add(f"{name}_noggin", inner0, inner1, y0 + 1.22, y0 + 1.265, z0, z1, t_end)
        add(f"{name}_wool_a", inner0 + 0.001, inner1 - 0.001, y0 + 0.045, y0 + 1.22, z0, z1 - 0.012, wo, bevel=0.004, jitter=0.004)
        add(f"{name}_wool_b", inner0 + 0.001, inner1 - 0.001, y0 + 1.265, y1 - 0.09, z0, z1 - 0.012, wo, bevel=0.004, jitter=0.004)

    for floor_y in (0.0, 2.8):
        wall(f"sec_left_{int(floor_y)}", -0.09, 0.09, floor_y, floor_y + 2.6, True)
        wall(f"sec_right_{int(floor_y)}", 9.51, 9.69, floor_y, floor_y + 2.6, True)
    wall("sec_part_living", 4.94, 5.06, 0.0, 2.6, False)
    wall("sec_part_bath", 3.14, 3.26, 2.8, 5.4, False)
    wall("sec_part_bed", 6.19, 6.31, 2.8, 5.4, False)
    return made


def ground(scene, x_from, x_to, z_to):
    """The ground in front of the house: a run of paving flags at the foot of the wall, then the lawn, in blades."""
    made = []
    pv = box(scene, "ground_paving", x_from, x_to, -0.36, -0.325, FRONT + 0.002, FRONT + PATH, paving(), bevel=0.004, jitter=0)
    made.append(pv)
    made.append(box(scene, "ground_soil", x_from - 0.5, x_to + 0.5, -0.4, -0.338, FRONT + PATH, z_to + 2.5, soil(), bevel=0, jitter=0))
    # Blades: a mown lawn, about twelve thousand to the square metre, each three to seven centimetres.
    strands = []
    blade_rng = random.Random(5)
    area = (x_to - x_from + 1.0) * (z_to + 0.6 - FRONT - PATH)
    # (Only where the lawn is in the picture at all.)
    for _ in range(int(max(0.0, area) * 12000) if z_to + 0.6 > FRONT + PATH else 0):
        x = blade_rng.uniform(x_from - 0.5, x_to + 0.5)
        z = blade_rng.uniform(FRONT + PATH, z_to + 0.6)
        h = blade_rng.uniform(0.03, 0.07) * (0.6 if z < FRONT + PATH + 0.05 else 1.0)
        lean = Vector((blade_rng.uniform(-1, 1), blade_rng.uniform(-1, 1), 0.0)) * blade_rng.uniform(0.0, 0.025)
        root = gb(x, -0.338, z)
        strands.append([root, root + Vector((0, 0, h * 0.5)) + lean * 0.3, root + Vector((0, 0, h * 0.85)) + lean * 0.75, root + Vector((0, 0, h)) + lean * 1.2])
    import numpy as np

    if not strands:
        return made
    data = bpy.data.hair_curves.new("ground_lawn")
    data.add_curves([4] * len(strands))
    data.points.foreach_set("position", np.array([c for s in strands for p in s for c in p], dtype=np.float32))
    data.points.foreach_set("radius", np.tile(np.array([0.0016, 0.0014, 0.001, 0.0003], dtype=np.float32), len(strands)))
    data.materials.append(grass_blade())
    lawn = bpy.data.objects.new("ground_lawn", data)
    scene.collection.objects.link(lawn)
    lawn["section"] = True
    made.append(lawn)
    for o in made:
        o["section"] = True
    return made
