// The TV pad (Tim, 2026-12-10): her, for a moment, on Jo's television, then straight back to the programme.
//
// Each press is one flash. A press while one is due waits its turn: mashing the pad gives flashes one after
// another, each with at least GAP frames of the programme between. A flash is held for at least HOLD_FRAMES drawn
// frames and at least HOLD_MS (Tim: 50 to 80 ms, so that it is seen: one frame of a dark picture, 8 ms on his
// 120 Hz screen, was not).
//
// The picture is her face as it is at that moment (Tim: her FACE, from the front, bright, filling the screen):
// live.js draws her (her pose, where she is) through a camera put close before her face, facing her, her hair
// held parted (Live.PART_HOLD) and her face shown (scare3d.js `Face`, the scare's own head, while it is loaded)
// under a hard cold light from the camera (the face's `glass` light). Nothing of the room is drawn behind her: the
// field is near black, so her face pops. The frame is made grey and a little torn, and tv.js puts it on the
// glass in the programme's place, with the glass, the bloom and the light the programme has (tv.js `flashing`).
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
/** Her height (live.js LIVE.height). */
const TALL = 1.55;
/** Her face, as the set has it: the middle of her face and a point 10 cm before it, at rest (metres, her own frame:
 * between her eyes and her mouth, scare3d.js Face.FIT, front.js Front.MOUTH); how far the camera is before it, and
 * half the picture's height there (metres: brow to chin fills it). */
const FACE = { mid: [0, 1.4, 0.09], ahead: [0, 1.4, 0.19], dist: 0.75, half: 0.062 };
/** The cold hard light on her face from the camera (linear; scare3d.js Face `glass`), and on her hair and skin. */
const KEY = [2.6, 2.9, 3.4];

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
  rgb = 1.0 - exp(-rgb * uGain);
  // the dark she is in: near black, so that her lit face pops
  float a = clamp(c.a, 0.0, 1.0);
  vec2 d = f - 0.5;
  rgb += vec3(0.004, 0.0045, 0.006) * (1.0 - a);
  rgb *= 1.0 - dot(d, d) * 0.9;
  vec3 s = pow(max(rgb, vec3(0.0)), vec3(1.0 / 2.2));
  // fine grain and scan lines, on the picture as it is sent
  s += (hash(gl_FragCoord.xy + uSeed * 31.0) - 0.5) * 0.03;
  s *= 0.92 + 0.08 * step(0.5, fract(gl_FragCoord.y * 0.5));
  // a line dropped out
  float line = abs(f.y - fract(uSeed * 0.618 + 0.2));
  s = mix(s, vec3(0.75, 0.77, 0.8), step(line, 0.004) * 0.45);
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
    // (for the checks: __tvFlash.constructor.MEASURE)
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
    const rec = { n: ++this.n, pressedAt: Math.round(this.presses.shift() ?? 0), frame: this.drawn, at: Math.round(now), t0: now, frames: 1, shot: 'face', seed: Math.random() * 97 };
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
      // (where her face is now and which way it looks, from her head's bone, as front.js `mouth` finds it: she
      // leans, turns her head, crouches; without it, from where she stands and her yaw)
      const yaw = live.at.yaw ?? 0;
      const at = TvFlash.headOf(live, FACE.mid) ?? [live.at.x + Math.sin(yaw) * 0.09, 1.4, live.at.z + Math.cos(yaw) * 0.09];
      const ahead = TvFlash.headOf(live, FACE.ahead) ?? [at[0] + Math.sin(yaw) * 0.1, at[1], at[2] + Math.cos(yaw) * 0.1];
      const fwd = norm(sub(ahead, at));
      const eye = [at[0] + fwd[0] * FACE.dist, at[1] + fwd[1] * FACE.dist + 0.02, at[2] + fwd[2] * FACE.dist];
      const aspect = scene.w / scene.h;
      // (the picture is the 16:9 middle of the layer: its height is the layer's when the layer is wider than 16:9)
      const fovy = 2 * Math.atan(FACE.half / FACE.dist / Math.min(1, aspect / (W / H)));
      const toEye = norm(sub(eye, at));
      const v = { ...view, lens: null, vp: lookThrough(eye, at, fovy, aspect), toEye, open: this.open };
      rec.she = { x: +live.at.x.toFixed(2), z: +live.at.z.toFixed(2), face: at.map((q) => +q.toFixed(2)), fwd: fwd.map((q) => +q.toFixed(2)), hasFace: !!live.face?.laid };
      // her face shown, her hair parted, a hard cold light from the camera: for this drawing only
      const L = live.constructor;
      const holdWas = L.PART_HOLD;
      const st = live.face?.state;
      const was = st ? { ...st } : null;
      L.PART_HOLD = 1.1;
      if (st) Object.assign(st, { show: 1, jaw: 0.12, gaze: null, glass: KEY, key: [0, 0, 0], bounce: [0.02, 0.022, 0.026], pull: 0.04, wide: 0.35, nearOn: 0 });
      try {
        live.draw(v, { f: null, w: scene.w, h: scene.h, depth: this.open }, { ...light, lamp: light.lamp.map((c) => c * 0.25), tv: light.tv.map((c) => c * 0.25) }, 1, cold, enc, false, null, (l) => (layer = l));
      } finally {
        L.PART_HOLD = holdWas;
        if (st) Object.assign(st, was);
      }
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
      // (her: alpha over half; her lit face: her points brighter than 100 of 255, and their mean)
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let her = 0;
      let face = 0;
      let faceLum = 0;
      let lum = 0;
      for (let i = 0; i < px.length; i += 4) {
        const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        lum += y;
        if (px[i + 3] > 127) {
          her++;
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
TvFlash.HOLD_MS = 60;
/** For the checks: count how much of each flash's picture is her (a read-back: never on in play). */
TvFlash.MEASURE = false;
