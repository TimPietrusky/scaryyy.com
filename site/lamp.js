// The lamp, kicked over. In the room's pictures the lamp stands; when Jo kicks it, a part of the picture is drawn
// again from two patches that were path-traced for it (scripts/proof/04-render.py, `lamp`): the same part with the
// lamp gone, and with the lamp lying where it falls. For the second it is in the air the lamp is drawn here, live,
// as a rigid thing going over; when it has landed the path-traced picture of it lying there fades in over it.
// The room's exact depth changes with it (what a figure is behind), and the floor she and Jo can walk on.
import { PROBES } from './assets/live/live.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x, a = 0, b = 1) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec3 aCol;
layout(location = 3) in vec3 aCol2;
uniform mat4 uVP, uModel;
uniform float uOver;
uniform vec4 uDepthOf;
uniform vec2 uD16;
out vec3 vWorld, vNormal, vCol;
out float vDepth;
void main() {
  vec4 pw = uModel * vec4(aPos, 1.0);
  vWorld = pw.xyz;
  vNormal = mat3(uModel) * aNor;
  vCol = mix(aCol, aCol2, uOver);
  vDepth = (dot(pw.xyz, uDepthOf.xyz) - uDepthOf.w - uD16.x) / (uD16.y - uD16.x);
  gl_Position = uVP * pw;
}`;
const FRAG = `#version 300 es
precision highp float;
in vec3 vWorld, vNormal, vCol;
in float vDepth;
out vec4 o;
uniform sampler2D uDepth, uDepth16;
uniform vec2 uShear, uPan, uTarget, uD16Size;
uniform float uPivot, uZoom, uEnc, uShow, uTurned;
uniform vec3 uSides[6];      // the light arriving from +x, -x, +y, -y, +z, -z where it is (all but the television's)
uniform vec3 uSidesTv[6];    // the television's, after a bounce
uniform vec3 uTvFix;         // (the television's share, set against the room's pictures: see Lamp.TV)
uniform vec3 uTvPts[6];
uniform vec3 uTvL, uToEye;
float roomDepth(vec2 uv) {
  vec3 e = texelFetch(uDepth16, ivec2(clamp(uv, 0.0, 0.99999) * uD16Size), 0).rgb;
  return (e.r * 65280.0 + e.g * 255.0) / 65535.0;
}
void main() {
  vec2 s = vec2(gl_FragCoord.x / uTarget.x, 1.0 - gl_FragCoord.y / uTarget.y);
  vec2 base = (s - 0.5) / uZoom + 0.5 + uPan;
  float d = texture(uDepth, base).r;
  vec2 uv = base + uShear * (d - uPivot);
  d = texture(uDepth, uv).r;
  uv = base + uShear * (d - uPivot);
  float vis = smoothstep(-0.0006, 0.0012, roomDepth(uv) - vDepth);
  if (vis * uShow < 0.004) discard;
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  // (Standing, the picture's shade is lit evenly all the way round, the linen passing the light on: so it is lit
  // as one face until it has begun to go, and its shading up and down is in its colour: see Lamp.LINEN_UP.)
  n = normalize(mix(vec3(-0.35, 0.1, 0.93), n, uTurned));
  vec3 w = n * n;
  vec3 around = w.x * (n.x > 0.0 ? uSides[0] : uSides[1]) + w.y * (n.y > 0.0 ? uSides[2] : uSides[3]) + w.z * (n.z > 0.0 ? uSides[4] : uSides[5]);
  vec3 aroundTv = w.x * (n.x > 0.0 ? uSidesTv[0] : uSidesTv[1]) + w.y * (n.y > 0.0 ? uSidesTv[2] : uSidesTv[3]) + w.z * (n.z > 0.0 ? uSidesTv[4] : uSidesTv[5]);
  float tv = 0.0;
  for (int i = 0; i < 6; i++) {
    vec3 to = uTvPts[i] - vWorld;
    float r2 = dot(to, to);
    vec3 l = to * inversesqrt(r2);
    tv += max(0.0, dot(n, l) * 0.8 + 0.2) * max(0.0, -l.z) / max(r2, 0.06);
  }
  vec3 c = vCol / 3.14159265 * (around + uTvFix * (aroundTv + uTvL * tv));
  float a = vis * uShow;
  c *= a;
  o = vec4(uEnc > 0.5 ? sqrt(min(c / 8.0, 1.0)) : c, a);
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`lamp: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`lamp: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export class Lamp {
  /** `info`: what scripts/proof/16-room-pack.mjs wrote about the lamp (room2.lamp). `loadImage`: the page's loader. */
  constructor(gl, live, info, loadImage) {
    this.gl = gl;
    this.live = live;
    this.info = info;
    this.loadImage = loadImage;
    this.ready = false;
    this.state = 'stands';   // stands, flying, fallen
    this.t = 0;
    this.tex = {};
  }

  async load() {
    const gl = this.gl;
    const info = this.info;
    if (!info) return;
    const picture = async (file, nearest) => {
      const img = await this.loadImage(file);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
      const f = nearest ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return { t, img };
    };
    const [goneTv, goneRest, fallenTv, fallenRest, goneD, fallenD] = await Promise.all([
      picture('patch_gone_tv.webp'),
      picture('patch_gone_rest.webp'),
      picture('patch_fallen_tv.webp'),
      picture('patch_fallen_rest.webp'),
      this.loadImage('patch_gone_depth16.webp'),
      this.loadImage('patch_fallen_depth16.webp'),
    ]);
    this.tex = { gone: { tv: goneTv.t, rest: goneRest.t }, fallen: { tv: fallenTv.t, rest: fallenRest.t } };
    // Keep one full depth map. Save only the rectangle covered by the lamp, then swap that
    // rectangle on the GPU at takeoff, landing and reset. No pixel readback or full-size copies.
    if (goneD && fallenD) {
      const [w, h] = this.live.depthSize;
      const x = Math.round(info.rect[0] * w), y = Math.round(info.rect[1] * h);
      const width = goneD.naturalWidth, height = goneD.naturalHeight;
      const read = gl.createFramebuffer();
      const whole = this.live.pictures.depth16;
      const framebuffer = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, whole, 0);
      const stands = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, stands);
      gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB8, x, y, width, height, 0);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
      const patch = (image) => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
        return t;
      };
      this.depth = { read, whole, x, y, width, height, stands, gone: patch(goneD), fallen: patch(fallenD) };
    }

    // The lamp itself: its points as it stands (the room's axes), a normal and a colour each.
    const s = atob(info.mesh);
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    const nv = info.vertices;
    const pn = new Float32Array(bytes.buffer, 0, nv * 6);
    const col = new Float32Array(bytes.buffer, nv * 24, nv * 3);
    const idx = new Uint16Array(bytes.buffer.slice(nv * 36, nv * 36 + info.triangles * 6));
    // Its shade as the room's pictures have it with the bulb out: dark linen outside, a lining inside. (The mesh
    // came with one cream for both, which is the shade lit from within: kicked, it flashed bright.) Two colours
    // each, set against the two pictures it has to pass for: the one of it standing and the one of it lying.
    const col2 = col.slice();
    for (let i = 0; i < nv; i++) {
      const is = (c) => Math.abs(col[i * 3] - c[0]) + Math.abs(col[i * 3 + 1] - c[1]) + Math.abs(col[i * 3 + 2] - c[2]) < 0.02;
      let to = null;
      if (is(Lamp.WAS.shade)) {
        to = Lamp.LINING;
        if ((pn[i * 6] - info.foot[0]) * pn[i * 6 + 3] + (pn[i * 6 + 2] - info.foot[2]) * pn[i * 6 + 5] > 0) {
          // (how high up the shade this is, 0 its lower rim, 1 its upper)
          const up = clamp((pn[i * 6 + 1] - 1.337) / 0.326, 0, 1);
          const T = Lamp.LINEN_UP;
          let j = 0;
          while (j < T.length - 2 && up > T[j + 1][0]) j++;
          const f = clamp((up - T[j][0]) / (T[j + 1][0] - T[j][0]), 0, 1);
          const linen = T[j][1].map((v, ch) => v * (1 - f) + T[j + 1][1][ch] * f);
          to = [linen, linen.map((v, ch) => v * Lamp.LINEN_LIES[ch])];
        }
      } else if (is(Lamp.WAS.plug)) to = Lamp.PLUG;
      if (to) {
        col.set(to[0], i * 3);
        col2.set(to[1], i * 3);
      }
    }
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, pn, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, col2, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.count = idx.length;
    this.prog = compile(gl, VERT, FRAG);

    // How it goes over: about its foot, by the turn that lays it down, and slid to where it lies.
    const F = info.fall; // 4 x 4, row by row
    const foot = info.foot;
    const R = [F[0], F[1], F[2], F[4], F[5], F[6], F[8], F[9], F[10]];
    const angle = Math.acos(clamp((R[0] + R[4] + R[8] - 1) / 2, -1, 1));
    const ax = [R[7] - R[5], R[2] - R[6], R[3] - R[1]];
    const al = Math.hypot(...ax) || 1;
    this.axis = ax.map((v) => v / al);
    this.angle = angle;
    const moved = [F[0] * foot[0] + F[1] * foot[1] + F[2] * foot[2] + F[3], F[4] * foot[0] + F[5] * foot[1] + F[6] * foot[2] + F[7], F[8] * foot[0] + F[9] * foot[1] + F[10] * foot[2] + F[11]];
    this.slide = [moved[0] - foot[0], moved[1] - foot[1], moved[2] - foot[2]];
    this.foot = foot;
    // Where it lies on the floor, for who walks there: from its foot to its shade.
    this.lies = [[moved[0], moved[2]], [moved[0] + info.way[0] * info.tall * 0.97, moved[2] + info.way[2] * info.tall * 0.97]];
    this.sides = new Float32Array(18);
    this.ready = true;
  }

  patchDepth(state) {
    const gl = this.gl, d = this.depth;
    if (!d) return;
    const framebuffer = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, d.read);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, d[state], 0);
    gl.bindTexture(gl.TEXTURE_2D, d.whole);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, d.x, d.y, 0, 0, d.width, d.height);
    // The room samples a second texture with depth and lighting packed together.
    this.live.depthPatch = d;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
  }

  get flying() {
    return this.ready && this.state === 'flying';
  }
  /** Kicked: it goes over. */
  kick() {
    if (!this.ready || this.state !== 'stands') return;
    this.state = 'flying';
    this.t = 0;
    this.patchDepth('gone');
  }
  reset() {
    if (!this.ready) return;
    if (this.state !== 'stands') this.patchDepth('stands');
    this.state = 'stands';
    this.landed = false;
    this.t = 0;
    this.floor(false);
  }
  /** For a still: the lamp as it is some way into going over, or lying (`t` seconds after the kick). */
  hold(t) {
    if (!this.ready) return;
    this.reset();
    if (t === null || t === undefined || t < 0) return;
    this.kick();
    this.step(t);
  }
  step(dt) {
    if (!this.ready || this.state === 'stands') return;
    this.t += dt;
    if (this.state === 'flying' && this.t >= Lamp.DOWN && !this.landed) {
      this.landed = true;
      this.onLand?.();
    }
    if (this.state === 'flying' && this.t >= Lamp.DOWN + Lamp.REST + Lamp.FADE) {
      this.state = 'fallen';
      this.landed = false;
      this.patchDepth('fallen');
      this.floor(true);
    }
  }
  /** The floor where it lies is shut to walking (and opened again when it stands). */
  floor(shut) {
    const fl = this.live.floor;
    if (!fl) return;
    if (!this.bits0) this.bits0 = fl.bits.slice();
    fl.bits.set(this.bits0);
    if (!shut) return;
    const [a, b] = this.lies;
    const reach = 0.36;
    for (let j = 0; j < fl.h; j++) {
      for (let i = 0; i < fl.w; i++) {
        const [x, z] = fl.centre(i, j);
        const k = clamp(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2), 0, 1);
        const d = Math.hypot(x - (a[0] + (b[0] - a[0]) * k), z - (a[1] + (b[1] - a[1]) * k));
        if (d < reach + 0.12 * k) {
          const n = j * fl.w + i;
          fl.bits[n >> 3] |= 1 << (7 - (n & 7));
        }
      }
    }
  }

  /** How much of each patch shows at this moment: [gone, fallen], 0 to 1. */
  get patches() {
    if (!this.ready || this.state === 'stands') return [0, 0];
    if (this.state === 'fallen') return [0, 1];
    return [smooth(this.t, 0, 0.05), smooth(this.t, Lamp.DOWN + Lamp.REST, Lamp.DOWN + Lamp.REST + Lamp.FADE)];
  }
  /** How far over it is (0 standing, 1 lying), and how far along its slide. */
  get over() {
    const t = this.t;
    const T = Lamp.DOWN;
    if (t < T) return [Math.pow(t / T, 2.3), 1 - (1 - t / T) ** 2];
    // (it comes down, jumps a little, and lies)
    const b = (t - T) / Lamp.REST;
    return [b < 1 ? 1 - 0.05 * Math.sin(Math.PI * b) * (1 - b) : 1, 1];
  }
  model() {
    const [k, sl] = this.over;
    const a = this.angle * k;
    const [x, y, z] = this.axis;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const t = 1 - c;
    const R = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
    const f = this.foot;
    // (a jolt up off the boards as it is struck)
    const hop = 0.035 * Math.sin(Math.PI * clamp(this.t / 0.22, 0, 1));
    const tx = f[0] - (R[0] * f[0] + R[1] * f[1] + R[2] * f[2]) + this.slide[0] * sl;
    const ty = f[1] - (R[3] * f[0] + R[4] * f[1] + R[5] * f[2]) + this.slide[1] * sl + hop;
    const tz = f[2] - (R[6] * f[0] + R[7] * f[1] + R[8] * f[2]) + this.slide[2] * sl;
    return new Float32Array([R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, tx, ty, tz, 1]);
  }

  /**
   * The lamp in the air, into the layer the live figures are drawn in (live.js calls this from its own draw, with
   * its camera and its layer): lit by what light there is where it is.
   */
  draw(vp, layer, view, scene, light, enc) {
    if (!this.flying) return;
    const gl = this.gl;
    const live = this.live;
    const pr = this.prog;
    const show = 1 - this.patches[1];
    if (show <= 0.004) return;
    gl.useProgram(pr.p);
    const c = live.meta.camera;
    const bind = (name, t, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(pr.u[name], unit);
    };
    bind('uDepth', scene.depth, 0);
    bind('uDepth16', live.pictures.depth16, 1);
    gl.uniformMatrix4fv(pr.u.uVP, false, vp);
    gl.uniformMatrix4fv(pr.u.uModel, false, this.model());
    gl.uniform4f(pr.u.uDepthOf, c.forward[0], c.forward[1], c.forward[2], c.along);
    gl.uniform2f(pr.u.uD16, live.meta.depth16.near, live.meta.depth16.far);
    gl.uniform2f(pr.u.uD16Size, live.depthSize[0], live.depthSize[1]);
    gl.uniform2fv(pr.u.uShear, view.shear);
    gl.uniform2fv(pr.u.uPan, view.pan);
    gl.uniform2f(pr.u.uTarget, layer.w, layer.h);
    gl.uniform1f(pr.u.uPivot, view.pivot);
    gl.uniform1f(pr.u.uZoom, view.zoom);
    gl.uniform1f(pr.u.uEnc, enc);
    gl.uniform1f(pr.u.uShow, show);
    gl.uniform1f(pr.u.uOver, clamp(this.over[0], 0, 1));
    gl.uniform1f(pr.u.uTurned, smooth(this.over[0], 0, 0.12));
    gl.uniform3f(pr.u.uToEye, -c.forward[0], -c.forward[1], -c.forward[2]);
    // the light from each side where its shade is at this moment (up by the wall as it stands, out over the
    // boards as it lies), from what was measured in the room
    const turned = this.angle * this.over[0];
    const reach = this.info.tall * 0.88;
    const mid = [this.foot[0] + this.info.way[0] * reach * Math.sin(turned), this.foot[2] + this.info.way[2] * reach * Math.sin(turned)];
    const ys = PROBES.ys ?? [0.12, 0.5, 0.9, 1.3, 1.7];
    const high = Math.max(0.12, reach * Math.cos(turned));
    let h0 = 0;
    while (h0 < ys.length - 2 && high > ys[h0 + 1]) h0++;
    const hk = clamp((high - ys[h0]) / (ys[h0 + 1] - ys[h0]), 0, 1);
    const sh = this.sh ?? (this.sh = new Float32Array(70 * 3));
    for (const [name, weights] of [['uSides', [light.lamp, [0, 0, 0], [light.rest, light.rest, light.rest]]], ['uSidesTv', [[0, 0, 0], light.tv, [0, 0, 0]]]]) {
      live.ambient(weights, mid[0], mid[1], sh);
      for (let k = 0; k < 6; k++) for (let ch = 0; ch < 3; ch++) this.sides[k * 3 + ch] = sh[(h0 * 14 + k) * 3 + ch] * (1 - hk) + sh[((h0 + 1) * 14 + k) * 3 + ch] * hk;
      gl.uniform3fv(pr.u[name], this.sides);
    }
    const o = clamp(this.over[0], 0, 1);
    gl.uniform3f(pr.u.uTvFix, Lamp.TV[0][0] * (1 - o) + Lamp.TV[1][0] * o, Lamp.TV[0][1] * (1 - o) + Lamp.TV[1][1] * o, Lamp.TV[0][2] * (1 - o) + Lamp.TV[1][2] * o);
    gl.uniform3fv(pr.u.uTvPts, live.tvPts);
    const seen = live.tvSeen(mid[0], mid[1]);
    const k = (PROBES.tv.area / 6) * (seen[h0] * (1 - hk) + seen[h0 + 1] * hk);
    gl.uniform3f(pr.u.uTvL, PROBES.tv.brightness[0] * light.tv[0] * k, PROBES.tv.brightness[1] * light.tv[1] * k, PROBES.tv.brightness[2] * light.tv[2] * k);
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }
}
Lamp.WAS = { shade: [0.72, 0.62, 0.47], plug: [0.73, 0.708, 0.644] };
// (each: standing, lying)
// The linen, by how high up the shade: the pictures have it dark at its upper rim and lightest low down (it
// passes light on). Then how much of that it shows lying.
Lamp.LINEN_UP = [[0, [0.035, 0.026, 0.017]], [0.13, [0.0625, 0.0462, 0.0307]], [0.3, [0.11, 0.086, 0.06]], [0.49, [0.1025, 0.0804, 0.0562]], [0.68, [0.0479, 0.0389, 0.0316]], [0.87, [0.0287, 0.0253, 0.0235]], [1, [0.022, 0.019, 0.017]]];
Lamp.LINEN_LIES = [1, 1, 1];
Lamp.LINING = [[0.066, 0.066, 0.07], [0.078, 0.075, 0.074]];
Lamp.PLUG = [[0.3, 0.29, 0.27], [0.3, 0.29, 0.27]];
// How much of the television's light it takes, standing and lying, by the same two pictures.
Lamp.TV = [[1, 1, 1], [1, 1, 1]];
Lamp.DOWN = 0.62;   // seconds from the kick to the boards
Lamp.REST = 0.2;    // its jump as it lands
Lamp.FADE = 0.3;    // the path-traced picture of it lying there, coming in over the live one
