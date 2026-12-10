"""The film finish (QUEUE item 16, piece 1): one function, for everything the game's picture shares.

Display-referred: it takes the picture after the AgX curve (proof/main.js POST_FRAG `filmic()`, or
27-intro-grade.py's `filmic()`), 0..1 per channel, and gives the finished picture. It takes the place of the old
corner darkening (`1 - 0.2 * smoothstep(0.6, 1.25, r)`), not added to it.

    from finish import finish, FINISH
    out = finish(v)                       # v: H x W x 3 float32, after filmic(); returns the same shape
    out = finish(v, grain=0.0)            # the intro may leave its grain to the encoder, or keep it
    out = finish(v, keep=mask)            # mask: H x W, 1 on the TV's glass (it keeps its own light)

The page's POST_FRAG does the very same steps with the same numbers (FINISH below), as `finish()` in GLSL, added
with QUEUE 16 piece 1. FINISH is the one place the numbers live: change them here and copy them to POST_FRAG.
Exposure is not part of it (the page's 2.1 stays): the night comes from the key fall-off and the toe, so the lamp's
pool, the shade and the screen keep their level. Only numpy is used, so it runs inside Blender's Python too.

What it does, in order (l is luminance, Rec. 709 weights):
  1. a key fall-off: the picture's luminance blurred wide (the light of the neighbourhood: high round the lamp and
     the set, low far from them) sets a gain, (m / key_ref) ** key_pow, held to [key_min, key_max]. Near the lamp
     it is a little over 1 (the pool feels brighter by contrast), far from it well under 1 (the walls fall away).
     What is already bright (l from hi_lo to hi_hi) never goes down: the shade, the bulb's glow, the screen.
  2. depth in the middle: under `mid_pivot` the tone is taken to the power `mid_pow` (blended out by 0.75).
  3. a toe: everything under toe_lo goes to true black, easing up to toe_hi.
  4. the darks a little cool: moved toward the colour `cool` at their own luminance, by up to `cool_amt`, where l
     is between the toe and cool_hi (only the colour moves; the room's darks are warm, so it is a mix, not a multiply).
  5. the corners: 1 - vig * smoothstep(vig_r0, vig_r1, r), r the distance from the middle, the width as 1:aspect.
  6. grain: two noises (clumps 1.6 px across and fine), strongest in the mid-tones, as the page's.
"""
import numpy as np

FINISH = {
    "key_sigma": 0.075,   # the key's blur: standard deviation as a fraction of the picture's height
    "key_ref": 0.62,      # the neighbourhood luminance at which the key gain is 1
    "key_pow": 1.25,
    "key_min": 1.00,     # (1 and 1: off. Since mock 3 the fall-off is done with light, in the room's own
    "key_max": 1.00,     # light groups: scripts/proof/29-atmos-cut.mjs. Mock 2 used 0.42.)
    "hi_lo": 0.50,        # from here up, brightness is never taken away...
    "hi_hi": 0.80,        # ...and from here up not at all
    "mid_pivot": 0.50,
    "mid_pow": 1.50,
    "toe_lo": 0.014,
    "toe_hi": 0.075,
    "cool": (0.78, 0.95, 1.30),  # the darks' colour (normalised to luminance 1)...
    "cool_amt": 0.80,     # ...how far toward it, at most...
    "cool_in": 0.03,      # ...from the toe up to here...
    "cool_mid": 0.04,     # ...and fully to here, gone by cool_hi
    "cool_hi": 0.35,
    "cool_keep": 0.40,    # how much of their own hue the darks keep as they go cool (0: a cool grey)
    "vig": 0.30,
    "vig_r0": 0.50,
    "vig_r1": 1.30,
    "grain": 0.06,
}
LUM = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _box(a, r, axis):
    """A box blur of radius r (in samples) along one axis, edges held."""
    if r < 1:
        return a
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    p = np.pad(a, pad, mode="edge")
    c = np.cumsum(p, axis=axis)
    hi = np.take(c, np.arange(2 * r + 1, c.shape[axis]), axis=axis)
    lo = np.take(c, np.arange(0, c.shape[axis] - 2 * r - 1), axis=axis)
    return (hi - lo) / (2 * r + 1)


def key_light(l, sigma_frac):
    """The neighbourhood's light: luminance averaged down to an eighth, blurred (three boxes, about a Gaussian),
    and laid back up smoothly. The page does the same at an eighth of its canvas, from its half-size copy."""
    h, w = l.shape
    s = 8
    H, W = (h + s - 1) // s, (w + s - 1) // s
    p = np.pad(l, ((0, H * s - h), (0, W * s - w)), mode="edge")
    small = p.reshape(H, s, W, s).mean(axis=(1, 3))
    sigma = sigma_frac * h / s
    r = max(1, int(round(np.sqrt(12 * sigma * sigma / 3 + 1) / 2 - 0.5)))  # three boxes of radius r ~ that sigma
    for _ in range(3):
        small = _box(_box(small, r, 0), r, 1)
    ys = (np.arange(h) + 0.5) / s - 0.5
    xs = (np.arange(w) + 0.5) / s - 0.5
    y0 = np.clip(np.floor(ys).astype(int), 0, H - 1)
    x0 = np.clip(np.floor(xs).astype(int), 0, W - 1)
    y1 = np.clip(y0 + 1, 0, H - 1)
    x1 = np.clip(x0 + 1, 0, W - 1)
    fy = np.clip(ys - np.floor(ys), 0, 1)[:, None]
    fx = np.clip(xs - np.floor(xs), 0, 1)[None, :]
    a = small[y0][:, x0] * (1 - fx) + small[y0][:, x1] * fx
    b = small[y1][:, x0] * (1 - fx) + small[y1][:, x1] * fx
    return a * (1 - fy) + b * fy


def finish(v, params=None, grain=None, seed=0, keep=None):
    P = dict(FINISH, **(params or {}))
    v = np.clip(np.asarray(v, dtype=np.float32)[..., :3], 0.0, 1.0)
    h, w = v.shape[:2]
    l = v @ LUM
    # 1. the key fall-off, the bright kept
    m = key_light(l, P["key_sigma"])
    g = np.clip((np.maximum(m, 1e-4) / P["key_ref"]) ** P["key_pow"], P["key_min"], P["key_max"])
    # (what is bright keeps its level exactly; so does whatever `keep` marks: the TV's glass, which is a picture
    # with its own light, not a wall)
    hold = smoothstep(P["hi_lo"], P["hi_hi"], l)
    if keep is not None:
        hold = np.maximum(hold, np.clip(keep, 0, 1))
    g = g + (1.0 - g) * hold
    l1 = l * g
    # 2. depth in the middle (not on what `keep` marks)
    deep = P["mid_pivot"] * (np.maximum(l1, 0) / P["mid_pivot"]) ** P["mid_pow"]
    l2 = deep + (l1 - deep) * smoothstep(0.25, 0.75, l1)
    if keep is not None:
        l2 = l2 + (l1 - l2) * np.clip(keep, 0, 1)
    # 3. the toe
    l3 = l2 * smoothstep(P["toe_lo"], P["toe_hi"], l2)
    c = v * (l3 / np.maximum(l, 1e-6))[..., None]
    # 4. the darks a little cool, at the same luminance
    # (towards a cool grey of the same luminance, not a multiply: the room's darks are warm wood under a warm lamp,
    # and a multiply leaves them warm)
    s = (1 - smoothstep(P["cool_mid"], P["cool_hi"], l3)) * smoothstep(P["toe_lo"], P["cool_in"], l3) * P["cool_amt"]
    cool = np.array(P["cool"], dtype=np.float32)
    cool = cool / float(cool @ LUM)
    tint = c * cool
    tint = tint * (l3 / np.maximum(tint @ LUM, 1e-6))[..., None]
    goal = l3[..., None] * cool + (tint - l3[..., None] * cool) * P["cool_keep"]
    c = c + (goal - c) * s[..., None]
    # 5. the corners
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot(((x + 0.5) / w - 0.5) * (w / h), (y + 0.5) / h - 0.5)
    c = c * (1 - P["vig"] * smoothstep(P["vig_r0"], P["vig_r1"], r))[..., None]
    c = np.clip(c, 0.0, 1.0)
    # 6. grain
    amount = P["grain"] if grain is None else grain
    if amount > 0:
        rng = np.random.default_rng(seed)
        coarse = rng.random(((h + 1) // 2 + 1, (w + 1) // 2 + 1)).astype(np.float32)
        coarse = np.repeat(np.repeat(coarse, 2, 0), 2, 1)[:h, :w]
        fine = rng.random((h, w)).astype(np.float32)
        n = (coarse + fine - 1.0) * 0.5
        c = c + (n * (amount * (1 - 0.6 * c.mean(axis=-1)) + 1 / 255))[..., None] * (c.max(axis=-1, keepdims=True) > 0)
    return np.clip(c, 0.0, 1.0)
