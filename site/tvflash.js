// The TV pad (Tim, 2026-12-10): her, for a moment, on Jo's television, then straight back to the programme.
//
// Each press is one flash. A press while one is due waits its turn: mashing the pad gives flashes one after
// another, each with at least GAP frames of the programme between. A flash is held for at least HOLD_FRAMES drawn
// frames and at least HOLD_MS (Tim: about 1/30 s, so that on a 120 Hz screen it is still seen: one frame of a
// dark picture at 8 ms was not).
//
// The picture is her as she is at that moment: live.js draws her (her pose, where she is, the room's light on her)
// through a camera put where the television is, looking at her, as if the set were filming her. Nothing of the
// room is drawn behind her (the room is pictures taken from the room's own camera): she stands before a pale, cold,
// backlit field, so that her black hair and her shape read at a glance. The frame is made grey and a little torn,
// and tv.js puts it on the glass in the programme's place, with the glass, the bloom and the light the programme
// has (tv.js `flashing`).
//
// What the page (main.js) does with it:
//
//   const tvFlash = new TvFlash(gl, telly, { shown(rec) {...} });   // once
//   tvFlash.press();                                                // the pad
//   const rec = tvFlash.begin();                                    // every frame, before telly.light()
//   if (rec) tvFlash.render(live, view, herLight, cold, enc, scene); // the same frame, before the room is drawn
//
// begin() gives the same record back for each frame the flash is held (it is drawn once, on its first); the first
// frame after the hold ends it (`end`): the set has the programme again, and `hooks.shown(rec)` is told.

/** Frames of the programme at least between two flashes. */
const GAP = 5;
/** Her picture's size (16:9, as the programme's). */
const W = 384;
const H = 216;
/** The light the set throws while she is on: a pale cold field (linear, the programme's white = 1). */
const LIGHT = [0.5, 0.55, 0.66];
/** The camera: where the television's glass is (live.js LIVE.tv.at), a hand's breadth before it. */
const EYE = [1.45, 0.9, 0.42];
/** Her height (live.js LIVE.height) and the two ways the set has her: her head close, or her from the waist up
 * (`down`: how far below the middle of her head the picture's middle is; `half`: half the picture's height, metres). */
const TALL = 1.55;
const SHOTS = {
  face: { down: 0.04, half: 0.28 },
  figure: { down: 0.36, half: 0.5 },
};

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
// Her layer (linear, premultiplied; `uEnc`: stored as sqrt(c / 8)) to the set's picture (sRGB, the top row first,
// as the programme's sheet is): the part of it that is 16:9, smoothed down, grey, dark, scan lines, grain, a few
// bands slipped sideways and a line dropped out.
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uLayer;
uniform vec4 uCrop;      // the part of the layer that is the picture: x, y, w, h (0..1, y up)
uniform vec2 uPx;        // a texel of the layer
uniform vec2 uOut;       // the picture's size
uniform float uEnc, uSeed, uGain;
out vec4 o;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 f = gl_FragCoord.xy / uOut;          // (x across; y: 0 the top of the picture, as tv.js reads it)
  float band = floor(f.y * 27.0);
  float h = hash(vec2(band, uSeed));
  float slip = h > 0.84 ? (hash(vec2(band + 7.0, uSeed)) - 0.5) * 0.09 : 0.0;
  vec2 q = vec2(f.x + slip, 1.0 - f.y);
  vec2 uv = uCrop.xy + q * uCrop.zw;
  vec4 c = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += texture(uLayer, uv + vec2(float(i), float(j)) * uPx * 1.5);
  c /= 9.0;
  vec3 rgb = uEnc > 0.5 ? c.rgb * c.rgb * 8.0 : c.rgb;
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = mix(vec3(lum), rgb, 0.3) * vec3(0.92, 0.98, 1.05);
  rgb = (1.0 - exp(-rgb * uGain)) * 0.85;
  // the field she stands before: pale and cold, lit from behind her, brightest about her head, falling off to
  // the edges (so that her black hair and her shape stand out against it)
  float a = clamp(c.a, 0.0, 1.0);
  vec2 d = f - vec2(0.5, 0.35);
  vec3 bg = vec3(0.34, 0.37, 0.43) * (1.15 - dot(d, d) * 1.6);
  rgb += bg * (1.0 - a);
  vec3 s = pow(max(rgb, vec3(0.0)), vec3(1.0 / 2.2));
  // fine grain and scan lines, on the picture as it is sent
  s += (hash(gl_FragCoord.xy + uSeed * 31.0) - 0.5) * 0.03;
  s *= 0.92 + 0.08 * step(0.5, fract(gl_FragCoord.y * 0.5));
  // a line dropped out
  float line = abs(f.y - fract(uSeed * 0.618 + 0.2));
  s = mix(s, vec3(0.85, 0.87, 0.9), step(line, 0.004) * 0.5);
  // (alpha: how much of her is at this point; the glass ignores it, the checks count it)
  o = vec4(clamp(s, 0.0, 1.0), a);
}`;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A perspective camera at `eye` looking at `at`: its matrix, column by column, for uniformMatrix4fv. */
function lookThrough(eye, at, fovy, aspect, near = 0.05, far = 20) {
  const z = norm(sub(eye, at));
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  const V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const f = 1 / Math.tan(fovy / 2);
  const P = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += P[k * 4 + r] * V[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

export class TvFlash {
  constructor(gl, telly, hooks = {}) {
    this.gl = gl;
    this.telly = telly;
    this.hooks = hooks;
    this.queue = 0;
    this.drawn = 0;       // frames drawn (begin() calls)
    this.lastAt = -1e9;   // the frame the last flash was on
    this.n = 0;
    this.log = [];        // every flash: { n, pressedAt, frame, at, shot, she, ... }
    this.presses = [];    // performance.now() of every press not yet shown
    this.on = null;
    // (nothing hides her: a depth that is far everywhere, live.js `view.open`)
    this.open = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.open);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.empty = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.empty);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    // her picture, as the set shows it
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.prog = this.program(VERT, FRAG);
    // (for the captures: __tvFlash.constructor.SHOT = 'face' or 'figure' holds the framing)
    if (typeof window !== 'undefined') window.__tvFlash = this;
  }

  program(vs, fs) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`tvflash shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`tvflash program: ${gl.getProgramInfoLog(p)}`);
    const u = {};
    for (const n of ['uLayer', 'uCrop', 'uPx', 'uOut', 'uEnc', 'uSeed', 'uGain']) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  }

  /** The pad: one more flash, now or as soon as the last one has had its gap. */
  press() {
    this.queue++;
    this.presses.push(performance.now());
  }

  /**
   * A frame begins (before telly.light()). The flash of the frame before is over; if one is due, this frame is it:
   * the set is told, and the record is given back (then `render` it, this frame).
   */
  begin() {
    this.drawn++;
    const now = performance.now();
    if (this.on) {
      // (held: at least HOLD_FRAMES frames, and at least HOLD_MS since its first frame was drawn)
      const r = this.on;
      if (r.frames < TvFlash.HOLD_FRAMES || now - r.t0 < TvFlash.HOLD_MS) {
        r.frames++;
        return r;
      }
      this.end();
    }
    if (this.queue <= 0 || this.drawn - this.lastAt <= GAP) return null;
    this.queue--;
    const rec = { n: ++this.n, pressedAt: Math.round(this.presses.shift() ?? 0), frame: this.drawn, at: Math.round(now), t0: now, frames: 1, shot: TvFlash.SHOT ?? (Math.random() < 0.55 ? 'face' : 'figure'), seed: Math.random() * 97 };
    this.on = rec;
    this.telly.flashing = { texture: this.texture, light: LIGHT, n: rec.n };
    this.log.push(rec);
    return rec;
  }

  /** The frame that showed it has been drawn: the set goes back to the programme on the next. */
  end() {
    const rec = this.on;
    if (!rec) return;
    rec.bound = this.telly.flashing?.bound ?? 0;
    rec.ms = Math.round((performance.now() - rec.t0) * 10) / 10;
    this.telly.flashing = null;
    this.on = null;
    // (the programme's frames between two flashes are counted from the last frame of this one)
    this.lastAt = this.drawn - 1;
    this.hooks.shown?.(rec);
  }

  /**
   * Her picture for this frame: live.js draws her through the set's camera into its layer (the page's scene size,
   * so that it is the same layer as hers in the room), and this makes the set's picture of it.
   * `ensure`: called first, to have her shadow maps made if she is not shown in the room this frame.
   */
  render(live, view, light, cold, enc, scene, ensure) {
    const gl = this.gl;
    const rec = this.on;
    // (drawn once, on its first frame, and held)
    if (!rec || rec.rendered) return;
    rec.rendered = true;
    let layer = null;
    if (live?.ready) {
      ensure?.();
      const S = SHOTS[rec.shot];
      // (where her head is now, from her head's bone, as front.js `mouth` finds it: she leans, crouches, reaches)
      const head = TvFlash.headOf(live);
      const h = head ?? [live.at.x, TALL - 0.12, live.at.z];
      const at = [rec.shot === 'face' ? h[0] : (h[0] + live.at.x) / 2, h[1] - S.down, rec.shot === 'face' ? h[2] : (h[2] + live.at.z) / 2];
      const dist = Math.max(0.6, Math.hypot(at[0] - EYE[0], at[1] - EYE[1], at[2] - EYE[2]));
      const aspect = scene.w / scene.h;
      const fovy = 2 * Math.atan(S.half / dist);
      const v = { ...view, lens: null, vp: lookThrough(EYE, at, fovy, aspect), toEye: norm(sub(EYE, at)), open: this.open };
      rec.she = { x: +live.at.x.toFixed(2), z: +live.at.z.toFixed(2), head: head ? head.map((v) => +v.toFixed(2)) : null, dist: +dist.toFixed(2) };
      live.draw(v, { f: null, w: scene.w, h: scene.h, depth: this.open }, light, 1, cold, enc, false, null, (l) => (layer = l));
    }
    const aspect = scene.w / scene.h;
    const A = W / H;
    const crop = aspect >= A ? [(1 - A / aspect) / 2, 0, A / aspect, 1] : [0, (1 - aspect / A) / 2, 1, aspect / A];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    const pr = this.prog;
    gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer ? layer.t : this.empty);
    gl.uniform1i(pr.u.uLayer, 0);
    gl.uniform4fv(pr.u.uCrop, crop);
    gl.uniform2f(pr.u.uPx, 1 / (layer?.w ?? 1), 1 / (layer?.h ?? 1));
    gl.uniform2f(pr.u.uOut, W, H);
    gl.uniform1f(pr.u.uEnc, enc);
    gl.uniform1f(pr.u.uSeed, rec.seed);
    gl.uniform1f(pr.u.uGain, TvFlash.GAIN);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (TvFlash.MEASURE) {
      // (for the checks: how much of the picture is her, from its alpha)
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let her = 0;
      let lum = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] > 127) her++;
        lum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
      }
      rec.cover = Math.round((her / (W * H)) * 1000) / 1000;
      rec.level = Math.round(lum / (W * H));
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    rec.drawnHer = !!layer;
  }

  /** For the checks. */
  state() {
    return { queue: this.queue, drawn: this.drawn, n: this.n, on: !!this.on, log: this.log.map((r) => ({ ...r })) };
  }
}
/** Where her head's bone is in the room (metres), or null. */
TvFlash.headOf = (live) => {
  const M = live.boneData;
  const i = live.bone?.head;
  if (!M || i === undefined) return null;
  const b = i * 16;
  const a = live.at;
  const cy = Math.cos(a.yaw ?? 0);
  const sy = Math.sin(a.yaw ?? 0);
  // (the bone's matrix skins a point of her at rest: the middle of her head at rest, through it)
  const r = TvFlash.HEAD_REST;
  const p = [0, 1, 2].map((k) => M[b + k] * r[0] + M[b + 4 + k] * r[1] + M[b + 8 + k] * r[2] + M[b + 12 + k]);
  const out = [a.x + p[0] * cy + p[2] * sy, (a.y ?? 0) + p[1], a.z - p[0] * sy + p[2] * cy];
  return out.every(Number.isFinite) ? out : null;
};
/** The middle of her head with her standing at rest (metres, her own frame). */
TvFlash.HEAD_REST = [0, TALL - 0.12, 0.02];
/** For the captures: one framing held ('face', 'figure'), or null for either. */
TvFlash.SHOT = null;
/** How bright her picture is made (an exposure on her light). */
TvFlash.GAIN = 2.6;
/** How long a flash is held: at least this many drawn frames, and at least this long (ms; 1/30 s less a little for
 * the frame clock's jitter: two frames at 60 Hz, four at 120 Hz). */
TvFlash.HOLD_FRAMES = 2;
TvFlash.HOLD_MS = 30;
/** For the checks: count how much of each flash's picture is her (a read-back: never on in play). */
TvFlash.MEASURE = false;
