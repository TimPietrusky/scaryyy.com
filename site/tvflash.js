// The TV pad (Tim, 2026-12-10): the set loses its picture for a moment, and she is in it, far back.
//
// Each press is one disturbance (Tim: "make the tv glitch faster and more random in how the glitch looks"): a
// fifth to a third of a second (`look.dur`) of a picture that has lost its hold, a different one every press:
// which of its kinds are in it (`look.kinds`: it rolls, tears in bands that slip sideways, splits into its colours
// along some line, drops to static in bands, flickers, jumps, a frame of it negative), how many bands, where, how
// far, which way, how hard. Never the same kinds twice running. Inside it, for a few frames, she is in the
// cartoon: small, whole, standing far back in its scene (Tim: "far away in the background, not close"), somewhere
// a little different each time; then it settles back to the programme. Time-based, so it is as long on a 120 Hz
// screen as on a 60 Hz one. A press while one runs waits its turn: mashing the pad gives one after another, each
// with at least GAP frames of the programme between.
//
// The picture of her is her as she is at that moment: live.js draws her (her pose, where she is), all of her,
// through a camera some metres before her, facing her, her face shown (scare3d.js `Face`, the scare's head, while
// it is loaded) and lit (a cold light from the camera, the face's `glass` light, and the room's light on her
// raised), nothing of the room behind her. She is drawn once, on the disturbance's first frame (`faceTex`, with
// how much of her is at each point); every frame of it the picture is made afresh from the programme's own sheet
// and her, put into it where `look.her` says, with the cartoon dimmed and a dark edge round her so that she reads
// (GLITCH); tv.js puts it on the glass in the programme's place, with the glass, the bloom and the light (tv.js
// `flashing`).
//
// What the page (main.js) does with it:
//
//   const tvFlash = new TvFlash(gl, telly, { shown(rec) {...} });   // once
//   tvFlash.press();                                                // the pad
//   const rec = tvFlash.begin();                                    // every frame, before telly.light()
//   if (rec) tvFlash.render(live, view, herLight, cold, enc, scene); // the same frame, before the room is drawn
//
// begin() gives the same record back for each frame of the disturbance (and says what that frame is: `rec.now`);
// the first frame after it ends it (`end`): the set has the programme again, and `hooks.shown(rec)` is told.
// `hooks.start(rec)`: on its first frame (main.js: the set's static, in its sound).

/** Frames of the programme at least between two flashes. */
const GAP = 5;
/** Her picture's size (16:9, as the programme's). */
const W = 384;
const H = 216;
/** The light the set throws while she is on: a pale cold field (linear, the programme's white = 1). */
const LIGHT = [0.5, 0.55, 0.66];
/** Her height (live.js LIVE.height). */
const TALL = 1.55;
/** Which way her face looks: the middle of her face and a point 10 cm before it, at rest (metres, her own frame:
 * scare3d.js Face.FIT, front.js Front.MOUTH). The camera on all of her: how far before her, the height it looks at,
 * and half the picture's height there (metres: a little more than her height fills it). Her feet are then FEET
 * down the picture (0 its top). */
const FACE = { mid: [0, 1.4, 0.09], ahead: [0, 1.4, 0.19] };
const BODY = { dist: 4, at: 0.8, half: 0.95 };
const FEET = 0.5 + BODY.at / (2 * BODY.half);
/** The cold hard light on her face from the camera (linear; scare3d.js Face `glass`), and on her hair and skin. */
const KEY = [2.6, 2.9, 3.4];
/** What a disturbance can be made of (each press: some of them). */
const KINDS = ['roll', 'tear', 'split', 'static', 'flicker', 'jump', 'negative'];
const bits = (m) => {
  let n = 0;
  for (; m; m &= m - 1) n++;
  return n;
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
  vec2 q = vec2(f.x, 1.0 - f.y);
  vec2 uv = uCrop.xy + q * uCrop.zw;
  vec4 c = vec4(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += texture(uLayer, uv + vec2(float(i), float(j)) * uPx * 1.5);
  c /= 9.0;
  vec3 rgb = uEnc > 0.5 ? c.rgb * c.rgb * 8.0 : c.rgb;
  float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = mix(vec3(lum), rgb, 0.3) * vec3(0.92, 0.98, 1.05);
  rgb = 1.0 - exp(-rgb * uGain);
  // the dark she is in: near black, so that her lit face pops
  float a = clamp(c.a, 0.0, 1.0);
  vec2 d = f - 0.5;
  rgb += vec3(0.004, 0.0045, 0.006) * (1.0 - a);
  vec3 s = pow(max(rgb, vec3(0.0)), vec3(1.0 / 2.2));
  // (alpha: how much of her is at this point; the glass ignores it, the checks count it)
  o = vec4(clamp(s, 0.0, 1.0), a);
}`;

// One frame of the disturbance: the programme's picture (its sheet, where tv.js has it), with her in it while
// `uHer.w` is on, then rolled (`uRollY`), torn (`uTear`: bands, how far), split into its colours (`uSplit`: how far
// and which way), in bands of static (`uStatic`: bands, how much), flickering (`uFlick`), negative (`uInvert`).
// sRGB in and out, the top row first (as the sheet and her picture are).
const GLITCH = `#version 300 es
precision highp float;
uniform sampler2D uShow, uFace;
uniform vec4 uShowAt, uHer;
uniform vec2 uOut, uTear, uStatic, uSplit;
uniform float uFrame, uSeed, uRollY, uFlick, uInvert, uDim, uAmt;
out vec4 o;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// her picture, where she stands in the cartoon (x: her middle, y: her feet, z: her size); 0 outside it
vec4 her(vec2 q) {
  vec2 u = vec2((q.x - uHer.x) / uHer.z + 0.5, (q.y - uHer.y) / uHer.z + ${FEET.toFixed(4)});
  if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return vec4(0.0);
  return texture(uFace, u);
}
vec3 pick(vec2 q) {
  q = clamp(q, vec2(0.001), vec2(0.999));
  vec3 c = texture(uShow, uShowAt.xy + q * uShowAt.zw).rgb;
  if (uHer.w > 0.5) {
    // (the cartoon dimmed, a dark edge round her, and her over it)
    vec4 f = her(q);
    float px = 2.5 / uOut.y;
    float edge = max(max(her(q + vec2(px, 0.0)).a, her(q - vec2(px, 0.0)).a), max(her(q + vec2(0.0, px)).a, her(q - vec2(0.0, px)).a));
    c *= uDim * (1.0 - 0.6 * edge);
    c = mix(c, f.rgb, clamp(f.a, 0.0, 1.0));
  }
  return c;
}
void main() {
  vec2 f = gl_FragCoord.xy / uOut;
  vec2 q = vec2(f.x, fract(f.y + uRollY));
  float k = uFrame + uSeed;
  // bands that slip sideways (new ones every frame), and a fine wobble down the lines
  float band = floor(q.y * uTear.x);
  float slip = hash(vec2(band, k)) > 1.0 - 0.5 * uAmt ? (hash(vec2(band + 3.0, k)) - 0.5) * uTear.y : 0.0;
  q.x += slip + sin(q.y * 90.0 + k * 1.7) * 0.004 * uAmt * step(0.001, uTear.y);
  // its colours apart, along some line
  vec3 c = vec3(pick(q + uSplit).r, pick(q).g, pick(q - uSplit).b);
  // bands of static
  float sb = step(1.0 - 0.45 * uAmt, hash(vec2(floor(q.y * uStatic.x), k * 1.3)));
  float n = hash(gl_FragCoord.xy + k * 17.0);
  c = mix(c, vec3(n), sb * uStatic.y);
  c += (hash(gl_FragCoord.xy * 1.3 + k) - 0.5) * 0.16 * uAmt;
  // the bar between two pictures, where it rolls
  c *= mix(1.0, smoothstep(0.0, 0.05, q.y) * smoothstep(1.0, 0.95, q.y), step(0.001, abs(uRollY)));
  c = mix(c, 1.0 - c, uInvert);
  o = vec4(clamp(c * uFlick, 0.0, 1.0), 1.0);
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
    // her face, drawn once a disturbance, and kept for its frames
    this.faceTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.faceTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.faceFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.faceFb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.faceTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.prog = this.program(VERT, FRAG, ['uLayer', 'uCrop', 'uPx', 'uOut', 'uEnc', 'uSeed', 'uGain']);
    this.glitch = this.program(VERT, GLITCH, ['uShow', 'uFace', 'uShowAt', 'uHer', 'uOut', 'uTear', 'uStatic', 'uSplit', 'uFrame', 'uSeed', 'uRollY', 'uFlick', 'uInvert', 'uDim', 'uAmt']);
    /** The last disturbance's kinds (never the same twice running). */
    this.lastKinds = -1;
    // (for the checks: __tvFlash.constructor.MEASURE)
    if (typeof window !== 'undefined') window.__tvFlash = this;
  }

  program(vs, fs, names) {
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
    for (const n of names) u[n] = gl.getUniformLocation(p, n);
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
      // (on for its look's `dur` ms from its first frame, never fewer than HOLD_FRAMES frames, her in HER_FRAMES)
      const r = this.on;
      const e = now - r.t0;
      if (e < r.look.dur || r.frames < TvFlash.HOLD_FRAMES || r.faceFrames < TvFlash.HER_FRAMES) {
        r.frames++;
        this.stage(r, e);
        return r;
      }
      this.end();
    }
    if (this.queue <= 0 || this.drawn - this.lastAt <= GAP) return null;
    this.queue--;
    const look = this.roll();
    const rec = { n: ++this.n, pressedAt: Math.round(this.presses.shift() ?? 0), frame: this.drawn, at: Math.round(now), t0: now, frames: 1, faceFrames: 0, shot: 'far', seed: look.seed, look };
    this.on = rec;
    this.log.push(rec);
    this.stage(rec, 0);
    this.hooks.start?.(rec);
    return rec;
  }

  /** A disturbance's look, made up afresh each press: its kinds (never the same as the last's), its bands, its
   * colours' split, its roll, how hard, how long, and where she is in it. */
  roll() {
    const r = Math.random;
    const span = (a, b) => a + (b - a) * r();
    let kinds;
    // (at least two of them, and not the last's)
    do {
      kinds = 0;
      for (let b = 0; b < KINDS.length; b++) if (r() < 0.5) kinds |= 1 << b;
    } while (bits(kinds) < 2 || kinds === this.lastKinds);
    this.lastKinds = kinds;
    const has = (k) => (kinds & (1 << KINDS.indexOf(k))) !== 0;
    const dur = span(200, 350);
    const a = r() * Math.PI * 2;
    const split = has('split') ? span(0.008, 0.045) : 0.003;
    const herAt = span(0.12, 0.45) * dur;
    return {
      kinds: KINDS.filter(has),
      mask: kinds,
      dur: Math.round(dur),
      hard: +span(0.6, 1).toFixed(2),
      seed: +(r() * 97).toFixed(2),
      tear: has('tear') ? [Math.floor(span(6, 34)), +span(0.1, 0.5).toFixed(3)] : [1, 0],
      stat: has('static') ? [Math.floor(span(4, 22)), +span(0.5, 0.95).toFixed(2)] : [1, 0],
      split: [+(Math.cos(a) * split).toFixed(4), +(Math.sin(a) * split * 0.5).toFixed(4)],
      roll: has('roll') ? +((r() < 0.5 ? -1 : 1) * span(0.5, 2.2)).toFixed(2) : 0,
      flicker: has('flicker'),
      jump: has('jump'),
      negative: has('negative') ? Math.floor(r() * 3) : -1,
      her: { from: Math.round(herAt), to: Math.round(herAt + span(60, 100)), x: +span(0.3, 0.7).toFixed(3), feet: +span(0.52, 0.72).toFixed(3), size: +span(0.3, 0.42).toFixed(3) },
    };
  }

  /** What frame `e` ms into a disturbance is: her in it or not, how hard it is torn, its roll, its flicker; and the set is told. */
  stage(rec, e) {
    const L = rec.look;
    const D = L.dur;
    // (her: in her window, and never fewer than HER_FRAMES frames once she has come)
    const face = (e >= L.her.from && e < L.her.to) || (rec.faceFrames > 0 && rec.faceFrames < TvFlash.HER_FRAMES) || (e >= D && rec.faceFrames < TvFlash.HER_FRAMES);
    const h = (k) => {
      const x = Math.sin((rec.frames * 12.9898 + k * 78.233 + rec.seed) * 43758.5453);
      return x - Math.floor(x);
    };
    // torn hard at once, then settling over its last third
    const settle = Math.max(0, Math.min(1, (D - e) / (D / 3)));
    let amt = L.hard * (0.85 + 0.15 * h(1)) * settle;
    let roll = L.roll ? (L.roll * e) / D : 0;
    if (L.jump && h(2) > 0.55) roll += (h(3) - 0.5) * 0.3;
    roll *= settle > 0 ? 1 : 0;
    let flick = L.flicker && settle > 0 ? 0.4 + 1.0 * h(4) : 1;
    const invert = rec.frames - 1 === L.negative ? 1 : 0;
    if (face) {
      // (her: the picture held still enough to see her in it)
      amt *= 0.45;
      roll = 0;
      flick = Math.max(flick, 0.95);
      rec.faceFrames++;
    }
    rec.now = { e: Math.round(e), face, amt: +amt.toFixed(2), roll: +roll.toFixed(3), flick: +flick.toFixed(2), invert };
    const prog = this.telly.frame().light;
    const light = prog.map((c) => c * flick * (face ? 0.8 : 1 - 0.3 * amt));
    const was = this.telly.flashing;
    this.telly.flashing = { texture: this.texture, light, n: rec.n, face, bound: was?.n === rec.n ? was.bound : 0 };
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
    if (!rec) return;
    // (her face: drawn once, on its first frame, and kept for the rest of it)
    if (!rec.rendered) {
      rec.rendered = true;
      this.drawFace(live, view, light, cold, enc, scene, ensure, rec);
    }
    this.drawGlitch(rec);
  }

  /** Her face, into `faceTex`. */
  drawFace(live, view, light, cold, enc, scene, ensure, rec) {
    const gl = this.gl;
    let layer = null;
    if (live?.ready) {
      ensure?.();
      // (where her face is now and which way it looks, from her head's bone, as front.js `mouth` finds it: she
      // leans, turns her head, crouches; without it, from where she stands and her yaw)
      const yaw = live.at.yaw ?? 0;
      const at = TvFlash.headOf(live, FACE.mid) ?? [live.at.x + Math.sin(yaw) * 0.09, 1.4, live.at.z + Math.cos(yaw) * 0.09];
      const ahead = TvFlash.headOf(live, FACE.ahead) ?? [at[0] + Math.sin(yaw) * 0.1, at[1], at[2] + Math.cos(yaw) * 0.1];
      // (the way her face looks, level: the camera is before her, BODY.dist away, at the height it looks at)
      const fwd = norm([ahead[0] - at[0], 0, ahead[2] - at[2]]);
      const mid = [live.at.x, BODY.at, live.at.z];
      const eye = [mid[0] + fwd[0] * BODY.dist, BODY.at, mid[2] + fwd[2] * BODY.dist];
      const aspect = scene.w / scene.h;
      // (the picture is the 16:9 middle of the layer: its height is the layer's when the layer is wider than 16:9)
      const fovy = 2 * Math.atan(BODY.half / BODY.dist / Math.min(1, aspect / (W / H)));
      const toEye = norm(sub(eye, at));
      const v = { ...view, lens: null, vp: lookThrough(eye, mid, fovy, aspect), toEye, open: this.open };
      rec.she = { x: +live.at.x.toFixed(2), z: +live.at.z.toFixed(2), face: at.map((q) => +q.toFixed(2)), fwd: fwd.map((q) => +q.toFixed(2)), hasFace: !!live.face?.laid };
      // her face shown, her hair parted, a hard cold light from the camera: for this drawing only
      const L = live.constructor;
      const holdWas = L.PART_HOLD;
      const st = live.face?.state;
      const was = st ? { ...st } : null;
      L.PART_HOLD = 1.1;
      if (st) Object.assign(st, { show: 1, jaw: 0.12, gaze: null, glass: KEY, key: [0, 0, 0], bounce: [0.02, 0.022, 0.026], pull: 0.04, wide: 0.35, nearOn: 0 });
      try {
        live.draw(v, { f: null, w: scene.w, h: scene.h, depth: this.open }, { ...light, lamp: light.lamp.map((c) => c * TvFlash.ROOM), tv: light.tv.map((c) => c * TvFlash.ROOM) }, 1, cold, enc, false, null, (l) => (layer = l));
      } finally {
        L.PART_HOLD = holdWas;
        if (st) Object.assign(st, was);
      }
    }
    const aspect = scene.w / scene.h;
    const A = W / H;
    const crop = aspect >= A ? [(1 - A / aspect) / 2, 0, A / aspect, 1] : [0, (1 - aspect / A) / 2, 1, aspect / A];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.faceFb);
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
      // (her: alpha over half; her lit face: her points brighter than 100 of 255, and their mean)
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let her = 0;
      let herLum = 0;
      const mask = [];
      let face = 0;
      let faceLum = 0;
      let lum = 0;
      for (let i = 0; i < px.length; i += 4) {
        const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        lum += y;
        if (px[i + 3] > 127) {
          her++;
          herLum += y;
          mask.push(i / 4);
          if (y > 100) {
            face++;
            faceLum += y;
          }
        }
      }
      rec.cover = Math.round((her / (W * H)) * 1000) / 1000;
      rec.faceCover = Math.round((face / (W * H)) * 1000) / 1000;
      rec.faceMean = face ? Math.round(faceLum / face) : 0;
      rec.level = Math.round(lum / (W * H));
      rec.herMean = her ? Math.round(herLum / her) : 0;
      rec.mask = mask;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    rec.drawnHer = !!layer;
  }

  /** This frame of the disturbance, into the set's picture (`texture`). */
  drawGlitch(rec) {
    const gl = this.gl;
    const n = rec.now;
    const f = this.telly.frame();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    const pr = this.glitch;
    gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.telly.texture ?? this.empty);
    gl.uniform1i(pr.u.uShow, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.faceTex);
    gl.uniform1i(pr.u.uFace, 1);
    gl.uniform4fv(pr.u.uShowAt, f.rect);
    gl.uniform2f(pr.u.uOut, W, H);
    const L = rec.look;
    gl.uniform4f(pr.u.uHer, L.her.x, L.her.feet, L.her.size, n.face ? 1 : 0);
    gl.uniform2f(pr.u.uTear, L.tear[0], L.tear[1] * n.amt);
    gl.uniform2f(pr.u.uStatic, L.stat[0], L.stat[1] * (n.face ? 0.3 : 1));
    gl.uniform2f(pr.u.uSplit, L.split[0] * (0.3 + 0.7 * n.amt), L.split[1] * (0.3 + 0.7 * n.amt));
    gl.uniform1f(pr.u.uAmt, n.amt);
    gl.uniform1f(pr.u.uFrame, rec.frames);
    gl.uniform1f(pr.u.uSeed, rec.seed);
    gl.uniform1f(pr.u.uRollY, n.roll);
    gl.uniform1f(pr.u.uFlick, n.flick);
    gl.uniform1f(pr.u.uInvert, n.invert);
    gl.uniform1f(pr.u.uDim, TvFlash.DIM);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (TvFlash.MEASURE && n.face && rec.mask && rec.onTv === undefined) this.measureOnTv(rec);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** For the checks. */
  /** (For the checks: her on the set's picture, the first frame she is in it: how many of its points are her, their
   * mean level, and the cartoon's round her, in the box she stands in.) */
  measureOnTv(rec) {
    const gl = this.gl;
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const h = rec.look.her;
    const in_ = new Set();
    let x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (const k of rec.mask) {
      const u = ((k % W) + 0.5) / W;
      const v = (Math.floor(k / W) + 0.5) / H;
      const x = Math.floor(((u - 0.5) * h.size + h.x) * W);
      const y = Math.floor(((v - FEET) * h.size + h.feet) * H);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      in_.add(y * W + x);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const lum = (i) => 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
    let a = 0, b = 0, nb = 0;
    for (const i of in_) a += lum(i);
    const m = 6;
    for (let y = Math.max(0, y0 - m); y <= Math.min(H - 1, y1 + m); y++) for (let x = Math.max(0, x0 - m); x <= Math.min(W - 1, x1 + m); x++) if (!in_.has(y * W + x)) { b += lum(y * W + x); nb++; }
    rec.onTv = { herPx: in_.size, herShare: +(in_.size / (W * H)).toFixed(4), herTall: +((y1 - y0 + 1) / H).toFixed(3), herMean: in_.size ? Math.round(a / in_.size) : 0, roundMean: nb ? Math.round(b / nb) : 0 };
    delete rec.mask;
  }

  state() {
    return { queue: this.queue, drawn: this.drawn, n: this.n, on: !!this.on, log: this.log.map((r) => ({ ...r })) };
  }
}
/** Where her head's bone is in the room (metres), or null. */
TvFlash.headOf = (live, rest = TvFlash.HEAD_REST) => {
  const M = live.boneData;
  const i = live.bone?.head;
  if (!M || i === undefined) return null;
  const b = i * 16;
  const a = live.at;
  const cy = Math.cos(a.yaw ?? 0);
  const sy = Math.sin(a.yaw ?? 0);
  // (the bone's matrix skins a point of her at rest: the middle of her head at rest, through it)
  const r = rest;
  const p = [0, 1, 2].map((k) => M[b + k] * r[0] + M[b + 4 + k] * r[1] + M[b + 8 + k] * r[2] + M[b + 12 + k]);
  const out = [a.x + p[0] * cy + p[2] * sy, (a.y ?? 0) + p[1], a.z - p[0] * sy + p[2] * cy];
  return out.every(Number.isFinite) ? out : null;
};
/** The middle of her head with her standing at rest (metres, her own frame). */
TvFlash.HEAD_REST = [0, TALL - 0.12, 0.02];
/** How bright her picture is made (an exposure on her light). */
TvFlash.GAIN = 2.6;
/** How long a flash is held: at least this many drawn frames, and at least this long (ms; Tim: 50 to 80 ms, so
 * that it is seen: four frames at 60 Hz, eight at 120 Hz). */
TvFlash.HOLD_FRAMES = 3;
/** Frames she is in each disturbance, at least (Tim: seen in 2 frames or more). */
TvFlash.HER_FRAMES = 3;
/** The cartoon while she is in it (so that she reads against it), and the room's light on her (its share). */
TvFlash.DIM = 0.55;
TvFlash.ROOM = 4;
/** For the checks: count how much of each flash's picture is her (a read-back: never on in play). */
TvFlash.MEASURE = false;
