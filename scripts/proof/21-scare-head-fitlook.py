# Her hair shell (grey) with the packed head (red) inside it at its fit: whatever red is seen pokes out of her hair.
import bpy, json, math, os, sys, numpy as np
argv = sys.argv[sys.argv.index("--") + 1:]
src, obj, out = argv[0], argv[1], argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE" if "BLENDER_EEVEE" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "CYCLES"
sc.render.resolution_x = sc.render.resolution_y = 600
sc.world = bpy.data.worlds.new("w"); sc.world.color = (0.5, 0.5, 0.5)
meta = json.load(open(f"{src}/head.json"))
pos = np.fromfile(f"{src}/head.pos.bin", "<f4").reshape(-1, 3).astype(float) + np.array(meta["fit"]["at"])
idx = np.fromfile(f"{src}/head.index.bin", "<u4").reshape(-1, 3)
B = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)
def mat(name, c):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; n.clear(); e = n.new("ShaderNodeEmission"); o = n.new("ShaderNodeOutputMaterial")
    e.inputs[0].default_value = (*c, 1); m.node_tree.links.new(e.outputs[0], o.inputs[0]); return m
me = bpy.data.meshes.new("head"); me.from_pydata(B(pos).tolist(), [], idx.tolist()); me.update()
me.materials.append(mat("red", (1, 0.05, 0.05)))
ob = bpy.data.objects.new("head", me); sc.collection.objects.link(ob)
V, F, g = [], {"hair": [], "skin": [], "cloth": [], "hand": []}, None
for line in open(obj):
    t = line.split()
    if not t: continue
    if t[0] == "v": V.append([float(x) for x in t[1:4]])
    elif t[0] == "g": g = t[1]
    elif t[0] == "f": F[g].append([int(x.split("/")[0]) - 1 for x in t[1:]])
V = np.array(V)
for name, c in ((("cloth", (0.6, 0.55, 0.45)),) if os.environ.get("NOHAIR") else (("hair", (0.12, 0.12, 0.14)), ("cloth", (0.6, 0.55, 0.45)))):
    m2 = bpy.data.meshes.new(name); m2.from_pydata(B(V).tolist(), [], F[name]); m2.update()
    m2.materials.append(mat(name, c))
    o2 = bpy.data.objects.new(name, m2); sc.collection.objects.link(o2)
mid = np.array([0, 0.005, 1.40])  # (Blender axes: x, -z, y)
for nm, (az, el) in {"front": (0, 0), "back": (180, 0), "left": (90, 0), "right": (-90, 0), "top": (0, 80), "back_high": (180, 35), "q_back_l": (135, 10), "q_back_r": (-135, 10)}.items():
    cam = bpy.data.cameras.new(nm); cam.type = "ORTHO"; cam.ortho_scale = 0.42
    co = bpy.data.objects.new(nm, cam); sc.collection.objects.link(co)
    a, e = math.radians(az), math.radians(el)
    d = np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)])
    co.location = mid + d * 2
    co.rotation_euler = (math.radians(90) - e, 0, a)
    sc.camera = co; sc.render.filepath = f"{out}/{os.environ.get('TAG', 'fit')}_{nm}.png"; bpy.ops.render.render(write_still=True)
