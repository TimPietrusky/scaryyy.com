"""Reads the multi-layer EXRs the renders write (Blender's Python has OpenImageIO in it)."""
import numpy as np
import OpenImageIO as oiio


def read_layers(path):
    """Every layer of an EXR as {name: array [h, w, channels]} in linear light."""
    inp = oiio.ImageInput.open(path)
    if not inp:
        raise RuntimeError(f"cannot read {path}: {oiio.geterror()}")
    layers = {}
    sub = 0
    while inp.seek_subimage(sub, 0):
        spec = inp.spec()
        px = inp.read_image(oiio.FLOAT)
        groups = {}
        for i, n in enumerate(spec.channelnames):
            layer, _, chan = n.rpartition(".")
            groups.setdefault(layer, []).append((chan, i))
        for layer, chans in groups.items():
            order = sorted(chans, key=lambda c: "RGBAVXYZ".find(c[0][-1]) if c[0][-1] in "RGBAVXYZ" else 99)
            layers[layer] = np.stack([px[:, :, i] for _, i in order], axis=-1)
        sub += 1
    inp.close()
    return layers


def write_png(path, array, bits=8):
    """array [h, w, c] in 0..1."""
    a = np.clip(array, 0.0, 1.0)
    h, w = a.shape[:2]
    c = a.shape[2] if a.ndim == 3 else 1
    if bits == 8:
        data = (a * 255.0 + 0.5).astype(np.uint8)
        spec = oiio.ImageSpec(w, h, c, oiio.UINT8)
    else:
        data = (a * 65535.0 + 0.5).astype(np.uint16)
        spec = oiio.ImageSpec(w, h, c, oiio.UINT16)
    spec.attribute("oiio:ColorSpace", "sRGB")
    spec.attribute("png:compressionLevel", 6)
    out = oiio.ImageOutput.create(path)
    out.open(path, spec)
    out.write_image(data.reshape(h, w, c))
    out.close()
