// She, out past the room's open side. The room is a picture through a long lens far away: walked toward that
// camera she would hardly grow. So what is before the room's floor is seen through a second lens, a near one,
// that she walks right up to: every step out she is larger, until her head and shoulders fill the screen.
//
//   * The join. Where the room's floor ends, the near lens shows exactly what the room's camera shows; it comes
//     to tell over the first metre out (live.js, `lens` in her shaders: a fixed bend of the space out there, the
//     same for everything in it, so a foot that is down stays where it is on the screen).
//   * The screen, not the picture. The room's canvas is the room's picture and no more (on a phone it is a strip
//     of the screen, moved about). Out here she is drawn on a canvas of her own that covers the whole page, by a
//     second copy of her (the same shaders, the same light, the same pose: `Live.mirror`), through the page's own
//     tone curve. Where the room's floor stops being walked on, one hands her to the other.
//   * The light. Behind her is the room she has left: its lamp and its television light her back and her edges,
//     less with every step; what came to her from everywhere in the room does not follow her out.
//
// No library: plain WebGL2, a context of its own.
import { LIVE } from './assets/live/live.js';
import { Live } from './live.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// The same travelling fracture runs over the live surface and releases its
// flakes. Coordinates are in short screen edges so the burst stays round.
const FRACTURE = `
uniform vec4 uBreak;  // progress, direction, random seed, burst enabled
uniform vec2 uScale;
float noiseAt(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 offsetAt(vec2 uv) {
  return (uv - vec2(.5, .52)) * uScale;
}
float ageAt(vec2 uv) {
  vec2 p = offsetAt(uv);
  float wave = length(p) * .44;
  float ragged = .13 * noiseAt(floor(p*47.) + uBreak.z) + .09 * noiseAt(floor(p*143.) - uBreak.z);
  return uBreak.x - clamp(wave + ragged, .025, .55);
}`;

// Instanced splinters sample the alpha and radiance of her moving body on the
// GPU. No readback, image snapshots, or allocations proportional to resolution.
const FLAKE_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
uniform sampler2D uLayer;
uniform vec2 uGrid;
uniform float uEnc, uExposure;
out vec2 vLocal;
out vec4 vInk;
${FRACTURE}
void main() {
  vec2 cell = vec2(mod(float(gl_InstanceID),uGrid.x),floor(float(gl_InstanceID)/uGrid.x));
  vec2 key = cell + uBreak.z;
  vec3 r = vec3(noiseAt(key),noiseAt(key+13.),noiseAt(key-7.));
  vec2 uv = (cell + .08 + .84*r.xy) / uGrid;
  vec4 c = textureLod(uLayer,uv,0.);
  float t = ageAt(uv);
  if (c.a < .09 || t <= 0.) { gl_Position=vec4(2.,2.,0.,1.); return; }
  vec2 d = offsetAt(uv);
  float side = uBreak.y;
  vec2 v = normalize(d + .26*(r.xy-.5) + vec2(.0001));
  float reach = (.18 + 1.2*r.z*r.z) * (1.-exp(-4.3*t));
  vec2 p = d + v*reach + vec2(side*.54*t, .26*t-.86*t*t);
  float spin = r.x*6.28 + t*(r.y-.5)*18.;
  vec2 axis = vec2(cos(spin),sin(spin));
  float life = (1.-smoothstep(.59,1.,uBreak.x))*(1.-smoothstep(.22,.74,t));
  float size = (.0014 + .0065*pow(r.y,3.)) * (.44+.56*life);
  vec2 flake = mat2(axis,vec2(-axis.y,axis.x)) * (aPos*vec2(1.7+r.z,.64)*size);
  gl_Position = vec4(2.*(p+flake)/uScale+vec2(0.,.04),0.,1.);
  vec3 l = (uEnc>.5 ? c.rgb*c.rgb*8. : c.rgb) * uExposure / max(.1,c.a);
  vec3 ink = .018 + min(vec3(.76),sqrt(max(vec3(0.),l))*.87);
  float glint = pow(abs(axis.x),16.) * step(.74,r.z);
  vInk = vec4(ink + glint*vec3(.62,.72,.82),life*c.a);
  vLocal = aPos;
}`;
const FLAKE_FRAG = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec4 vInk;
out vec4 o;
void main() {
  float edge = abs(vLocal.x)*.82 + abs(vLocal.y+.22*vLocal.x);
  float a = vInk.a * (1.-smoothstep(.67,1.,edge));
  o = vec4(vInk.rgb*a,a);
}`;

// Her layer, to the page: what the room's last pass does to her when she is in the room (main.js, POST_FRAG: the
// exposure, the cold the room takes when she is in it, the curve, the grain, the fade), so that she is the same
// woman on either side of the join.
const TONE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uLayer;
${FRACTURE}
uniform vec2 uPx, uGrain;
uniform float uExposure, uEnc, uFade, uCool;
uniform vec4 uCabinet;
uniform float uCast;
// (the scare's one-frame tear, as the room's last pass has it (main.js TEAR): kind 1 a scanline offset, 2 the
// colours split, 3 a pop of light; how much; its seed)
uniform vec4 uTear;
// (the room's finish, as its last pass has it (main.js POST_FRAG, FINISH): mid power, toe from, toe to; the darks'
// cool pull with the lamp on, out, how much of their own hue they keep, on, out; how far out the lamp is. Without
// it a dark red on her was the room's out here and not crushed and cooled as the room's is: Tim, 2026-12-10)
uniform vec4 uFin, uFin2;
uniform float uFinOut;
vec3 filmic(vec3 x) {
  const mat3 into = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 back = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  vec3 v = into * max(x, vec3(0.0));
  v = clamp(log2(max(v, vec3(1e-10))), -12.47393, 4.026069);
  v = (v + 12.47393) / (4.026069 + 12.47393);
  vec3 v2 = v * v;
  vec3 v4 = v2 * v2;
  v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
  v = clamp(back * v, 0.0, 1.0);
  v = pow(v, vec3(1.07));
  float grey = dot(v, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(grey), v, 1.12), 0.0, 1.0);
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec4 at(vec2 uv) {
  vec4 t = texture(uLayer, uv);
  return vec4(uEnc > 0.5 ? t.rgb * t.rgb * 8.0 : t.rgb, t.a);
}
vec2 tearUv(vec2 uv) {
  if (uTear.x < 0.5 || uTear.x > 1.5) return uv;
  float band = floor(uv.y * (12.0 + 18.0 * fract(uTear.z * 0.618)));
  float h = hash(vec2(band, uTear.z));
  return vec2(uv.x + (h - 0.5) * 0.16 * uTear.y * step(0.4, h), uv.y);
}
void main() {
  vec2 uv = tearUv(vUv);
  // (as soft at her edge as the room's own pictures are: live.js, OVER_FRAG)
  vec4 c = at(uv) * 0.28;
  c += (at(uv + uPx * vec2(1.15, 0.45)) + at(uv + uPx * vec2(-0.45, 1.15)) + at(uv + uPx * vec2(-1.15, -0.45)) + at(uv + uPx * vec2(0.45, -1.15))) * 0.18;
  if (uTear.x > 1.5 && uTear.x < 2.5) {
    vec2 s = vec2(0.014 * uTear.y, 0.0);
    vec4 r = at(uv + s);
    vec4 b = at(uv - s);
    c = vec4(r.r, c.g, b.b, max(c.a, max(r.a, b.a)));
  }
  if (uBreak.w > .5) c *= 1. - smoothstep(-.032, .022, ageAt(uv));
  // The cutout below her belongs to the game. Beyond the glass the light
  // hits the hardware, leaving a soft, offset shadow of her actual pose.
  float shadeAlpha=0.;
  vec2 panel=abs(vec2(uv.x,1.-uv.y)-uCabinet.zw-uCabinet.xy*.5)-uCabinet.xy*.5;
  if(uCast>.001 && c.a<.998 && max(panel.x,panel.y)>0.){
    vec2 d=vec2(.004,.006)/uScale;
    vec2 q=uv-vec2(.013,-.012)/uScale;
    shadeAlpha=.25*uCast*(texture(uLayer,q+d).a+texture(uLayer,q-d).a+
      texture(uLayer,q+vec2(-d.x,d.y)).a+texture(uLayer,q+vec2(d.x,-d.y)).a);
  }
  if (c.a < 0.003) {
    o = vec4(0.,0.,0.,shadeAlpha);
    return;
  }
  vec3 l = c.rgb / c.a * uExposure;
  float grey = dot(l, vec3(0.2126, 0.7152, 0.0722));
  l = mix(l, mix(vec3(grey), l, 0.9) * vec3(0.93, 0.99, 1.09), uCool);
  l = filmic(l);
  if (uFin.x > 0.0) {
    const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
    float lu = dot(l, LW);
    float l2 = mix(0.5 * pow(max(lu, 0.0) / 0.5, uFin.x), lu, smoothstep(0.25, 0.75, lu));
    float l3 = l2 * smoothstep(uFin.y, uFin.z, l2);
    l *= l3 / max(lu, 1e-6);
    float s = (1.0 - smoothstep(0.04, 0.35, l3)) * smoothstep(uFin.y, 0.03, l3) * mix(uFin2.x, uFin2.y, uFinOut);
    vec3 cool = vec3(0.78, 0.95, 1.30) / dot(vec3(0.78, 0.95, 1.30), LW);
    vec3 keepHue = l * (cool / max(dot(l * cool, LW) / max(l3, 1e-6), 1e-6));
    l = mix(l, mix(l3 * cool, keepHue, mix(uFin2.z, uFin2.w, uFinOut)), s);
  }
  if (uTear.x > 2.5) l = min(l * (1.0 + 0.9 * uTear.y) + 0.08 * uTear.y, vec3(1.0));
  float n = (hash(floor(gl_FragCoord.xy / 1.6) + uGrain) + hash(gl_FragCoord.xy + uGrain.yx) - 1.0) * 0.5;
  l += n * (0.05 * (1.0 - 0.6 * dot(l, vec3(0.333))) + 1.0 / 255.0);
  o = vec4(max(l, vec3(0.0)) * uFade * c.a, c.a+shadeAlpha*(1.-c.a));
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`front: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`front: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export class Front {
  /**
   * `room`: the room's canvas (hers goes right after it in the page, over it and under everything else).
   * `options`: set ('half' or 'full'), float (whether the room is drawn in floats), base (where the pictures
   * are), depth16 (the room's exact depth: its file, near and far), keep (for captures).
   */
  constructor(room, manifest, options) {
    this.room = room;
    this.manifest = manifest;
    this.options = options;
    this.ready = false;
    this.on = false;
    this.told = null;
    this.brought = 0;
    /** The scare's: where her mouth is put at the end of a lunge, off the middle of the page (shares of it, across and down); and how much of the page's shorter side her face then takes (null: `Front.FACE_FILL`). */
    this.aim = [0, 0];
    this.fill = null;
    /** The scare's tear on this frame: [kind (1 scanlines, 2 colours split, 3 a pop of light), how much, seed, 0], or null. */
    this.tear = null;
    /** The scare's: where she is drawn put off where she stands, [x, y, z] metres in the room (her leave at the tap), or null. Where she stands does not change. */
    this.away = null;
    this.fracture = null;
    const el = (this.el = document.createElement('canvas'));
    el.id = 'front';
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    room.after(el);
    const gl = (this.gl = el.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!options.keep }));
    if (!gl) return;
    el.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ready = false;
      this.on = false;
      el.hidden = true;
      if (this.live) {
        this.live.twinned = false;
        this.live.floor.open = false;
      }
    });
    this.float = !!options.float && (!!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'));
  }

  /**
   * `lunge`, 0..1 (the scare's): from wherever she stands, in the room or out before it, she is brought through
   * the near lens toward the camera, until at 1 her face nearly fills the page. Only where she is drawn: where
   * she stands does not change, and back at 0 she is where she was.
   */
  get lunge() {
    return this.brought;
  }
  set lunge(v) {
    this.brought = clamp(+v || 0, 0, 1);
    if (this.live) this.live.lunge = this.brought;
  }

  /** The second copy of her, and her pictures again (they are in the browser's store by now). `live`: she, in the room. */
  async load(live) {
    const gl = this.gl;
    if (!gl) return false;
    const o = this.options;
    this.live = live;
    this.twin = new Live(gl, this.manifest, { set: o.set, float: this.float });
    // (What came to her from everywhere in the room does not follow her out: `dim`.)
    this.dim = 1;
    const ambient = this.twin.ambient.bind(this.twin);
    this.twin.ambient = (...a) => {
      const out = ambient(...a);
      if (this.dim < 1) for (let i = 0; i < out.length; i++) out[i] *= this.dim;
      return out;
    };
    const image = (file) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = `${o.base}${file}`;
      });
    await this.twin.load(image, o.depth16);
    this.tone = compile(gl, VERT, TONE_FRAG);
    this.flakes = compile(gl, FLAKE_VERT, FLAKE_FRAG);
    // (The room's film depth only moves what hides her by the camera's drift, a point or two: here it is one value,
    // the middle one, and nothing is moved.)
    this.flat = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.flat);
    const range = this.manifest.depth.far - this.manifest.depth.near;
    const pivot = Math.round(clamp((this.manifest.joDepth - this.manifest.depth.near) / range, 0, 1) * 255);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([pivot, pivot, pivot, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.ready = this.twin.ready;
    live.twinned = this.ready;
    live.floor.open = this.ready;
    return this.ready;
  }

  /**
   * The near lens, for this moment: where its axis is (through the point of the screen her face is to come to),
   * how far it is, and how she is put for it. `view`: the room's own (main.js). Everything in page pixels is
   * measured against the page (`#app`), which this canvas covers.
   */
  lens(live, view) {
    const c = LIVE.camera;
    // (the page's own measures when it gives them (main.js `boxes`, kept from its last resize): read here, in a
    // frame, a box would have the browser lay the page out again after the scare's styles)
    const given = this.options?.boxes?.();
    const page = given?.page ?? this.el.parentElement.getBoundingClientRect();
    const box = given?.box ?? this.room.getBoundingClientRect();
    const W = Math.max(1, page.width);
    const H = Math.max(1, page.height);
    // the room's picture within the page: how much of it across and down, and its top left corner
    const room = [box.width / W, box.height / H, (box.left - page.left) / W, (box.top - page.top) / H];
    const sin = Math.sin(c.pitch);
    const cos = Math.cos(c.pitch);
    const n = [-c.forward[0], -c.forward[1], -c.forward[2]];
    const end = live.floor.end;
    // Where her face is to be when she has come all the way: the middle of the page across, a little over its
    // middle down (over the pads, on a phone held upright). At the end of a lunge (`brought`, 0..1) it is her
    // mouth that is aimed, at a little under the middle of the page.
    const k = this.brought;
    const walked = H > W ? Front.FACE_AT[1] : Front.FACE_AT[0];
    const to = [0.5 + this.aim[0], walked + (Front.MOUTH_AT - walked) * k + this.aim[1]];
    const u = ((to[0] - room[2]) / room[0] - 0.5) / view.zoom + 0.5 + view.pan[0];
    const v = ((to[1] - room[3]) / room[1] - 0.5) / view.zoom + 0.5 + view.pan[1];
    // the point of the lens's axis in the plane (square to the view) through the end of the room's floor
    const vv = c.vTop - v * c.frameH;
    const y = (vv + end * sin) * cos;
    const at = [c.x0 + u * c.frameW, y, end - (y * sin) / cos];
    // How large she is to be at the last: her shoulders a little wider than the page, or her head and shoulders
    // as tall as it, whichever comes first.
    const perMetre = (box.width * view.zoom) / c.frameW;
    const most = clamp(Math.min((W * Front.FILL[0]) / (Front.SHOULDERS * perMetre), (H * Front.FILL[1]) / (Front.BUST * perMetre)), 2.5, 14);
    // (how far out her face is when she has come all the way: her face is nearer the lens than her feet are)
    const faceOut = (o) => o + Front.FACE * sin;
    const last = faceOut(Live.REACH * cos);
    let far = (last * most) / (most - 1);
    // Her, put for it: her face comes onto the axis as she comes (all of her moved as one: nothing of her is bent).
    const a = live.at;
    // (what of her is aimed: a point at the height of her face over where she stands; in a lunge, her mouth as
    // her bones have it at this moment)
    const aim = [a.x, a.y + Front.FACE, a.z];
    if (k > 0) this.mouth(live).forEach((v, i) => (aim[i] += (v - aim[i]) * k));
    const F = [aim[0] - at[0], aim[1] - at[1], aim[2] - at[2]];
    const o = F[0] * n[0] + F[1] * n[1] + F[2] * n[2];
    const r = [F[0] - o * n[0], F[1] - o * n[1], F[2] - o * n[2]];
    const first = faceOut(Front.FROM);
    // A lunge: she is brought along the axis from where she is to where her face nearly fills the page (brow to
    // chin most of the page's shorter side), and the lens draws back as she comes, so that what it makes of
    // her face so near is still a face.
    const close = (Math.min(W, H) * (this.fill ?? Front.FACE_FILL)) / (Front.BROW_CHIN * perMetre);
    const farAt1 = Math.max(far, close * Front.LUNGE_AT);
    // (how large the lens makes her face, with her face that far out and the lens that far)
    const makes = (out, lens) => 1 + (lens / Math.max(lens - out, 0.12) - 1) * smooth(out, Front.FROM, Front.FROM + Front.OVER);
    let come = o;
    if (k > 0) {
      // From in the room she is first brought to where the lens begins to tell (a share of the lunge by how far
      // that is); from there on she grows evenly, by the same part of herself with every part of the lunge, so
      // that a lunge that trembles about its end trembles a little and not by half the page.
      const before = clamp((Front.FROM - o) * Front.LUNGE_ROOM, 0, 0.4);
      const was = makes(o, far);
      far += (farAt1 - far) * k;
      if (k < before) come = o + (Front.FROM - o) * (k / before);
      else {
        const want = was * Math.pow(close / was, (k - before) / (1 - before));
        let lo = Math.max(o, Front.FROM);
        let hi = far - 0.13;
        for (let i = 0; i < 28; i++) {
          const mid = (lo + hi) / 2;
          if (makes(mid, far) < want) lo = mid;
          else hi = mid;
        }
        come = (lo + hi) / 2;
      }
    }
    const f = Math.pow(clamp((last - come) / (last - first), 0, 1), Front.GATHER);
    const put = [r[0] * (f - 1) + n[0] * (come - o), r[1] * (f - 1) + n[1] * (come - o), r[2] * (f - 1) + n[2] * (come - o)];
    return { room, page: [W, H], lens: { at: [...at, far], dir: [...n, Front.FROM], put: [...put, Front.OVER] }, most, close, far, out: (a.z - end) * cos, f, lunge: k };
  }

  /** Where the middle of her mouth is in the room at this moment (her head's bone, as she is posed). */
  mouth(live) {
    const M = live.boneData;
    const b = live.bone.head * 16;
    const p = Front.MOUTH;
    const m = [0, 1, 2].map((r) => M[b + r] * p[0] + M[b + 4 + r] * p[1] + M[b + 8 + r] * p[2] + M[b + 12 + r]);
    const a = live.at;
    const cy = Math.cos(a.yaw);
    const sy = Math.sin(a.yaw);
    return [a.x + m[0] * cy + m[2] * sy, a.y + m[1], a.z - m[0] * sy + m[2] * cy];
  }

  /** Which way her face points in the room at this moment (her head's bone: a unit vector). */
  facing(live) {
    const M = live.boneData;
    const b = live.bone.head * 16;
    const a = live.at;
    const cy = Math.cos(a.yaw);
    const sy = Math.sin(a.yaw);
    return [M[b + 8] * cy + M[b + 10] * sy, M[b + 9], -M[b + 8] * sy + M[b + 10] * cy];
  }

  /** The room's view, as this canvas needs it. */
  view(view, L) {
    const r = L.room;
    // (`rim`: how much of the room's lamp and television, behind her out here, comes round her edges)
    return { ...view, frame: [r[0], r[1], (r[2] + r[0] / 2) * 2 - 1, 1 - (r[3] + r[1] / 2) * 2], room: r, before: Math.max(Live.REACH + 4, L.far + 2), lens: L.lens, rim: Front.RIM * smooth(L.out, 0, Front.RIM_BY) };
  }

  /** What the lens makes of a point of the room (live.js, `lens`, in her shaders). */
  bend(p, lens) {
    const [ax, ay, az, far] = lens.at;
    const [nx, ny, nz, from] = lens.dir;
    const d = [p[0] + lens.put[0] - ax, p[1] + lens.put[1] - ay, p[2] + lens.put[2] - az];
    const o = d[0] * nx + d[1] * ny + d[2] * nz;
    const g = 1 + (far / Math.max(far - o, 0.12) - 1) * smooth(o, from, from + lens.put[3]);
    return [ax + o * nx + (d[0] - o * nx) * g, ay + o * ny + (d[1] - o * ny) * g, az + o * nz + (d[2] - o * nz) * g];
  }

  /** Where a point of her is on the page (pixels from its top left corner), with the lens. */
  onPage(live, view, p) {
    const L = this.lens(live, view);
    const m = this.twin.camera(this.view(view, L));
    const q = this.bend(p, L.lens);
    const x = m[0] * q[0] + m[4] * q[1] + m[8] * q[2] + m[12];
    const y = m[1] * q[0] + m[5] * q[1] + m[9] * q[2] + m[13];
    return [(x * 0.5 + 0.5) * L.page[0], (0.5 - y * 0.5) * L.page[1]];
  }

  // She leads the crossing with one hand. Her feet travel in jumps, so
  // time the lift and release by the uninterrupted walk, but fit the palm
  // to the lower lip of the picture using the pose actually on screen.
  crossingHand(live, p, L) {
    if (!p.crossing || !live.shown || live.quietFabric?.matches || this.away || this.lunge) {
      this.lead = null;
      return null;
    }
    const distance = live.go.z - live.floor.end;
    const portrait = L.page[1] > L.page[0];
    const release = portrait ? 2.09 : 2.36;
    const forward = live.go.speed > .04 && Math.cos(live.go.yaw) > .25;
    const strength = forward ? smooth(distance, .28, 1.12) * smooth(distance, release + .51, release) : 0;
    if (!this.lead) {
      if (!strength) return null;
      this.lead = { side: live.at.x > 2.5 ? 'r' : 'l', last: live.time, weight: 0 };
    }
    const lead = this.lead;
    const dt = clamp(live.time - lead.last, 0, .08);
    lead.last = live.time;
    lead.weight += clamp(strength - lead.weight, -dt * 6, dt * 5);
    if (!strength && lead.weight < .001) {
      this.lead = null;
      return null;
    }
    const a = live.at, c = Math.cos(a.yaw), s = Math.sin(a.yaw);
    const amount = lead.weight * smooth(c, .25, .75);
    if (amount < .001) return null;
    const shoulder = live.world[live.bone['upperarm_' + lead.side]].t;
    const m = this.twin.camera(this.view(p.view, L));
    const lip = 1 - 2 * (L.room[3] + L.room[1] + Math.min(.018 * L.room[1], 6 / L.page[1]));
    const x = shoulder[0] + (lead.side === 'l' ? .11 : -.11);
    // Pivot through a natural arc until the base of her fingers meets
    // the rim. Before it comes within reach she simply leads with her arm.
    let low = portrait ? .52 : .75, high = 1.53;
    for (let i = 0; i < 6; i++) {
      const angle = (low + high) * .5;
      const y = shoulder[1] - .266 * Math.cos(angle) - .095 * Math.cos(angle - .46);
      const z = shoulder[2] + .266 * Math.sin(angle) + .095 * Math.sin(angle - .46);
      const q = this.bend([a.x + c*x + s*z, a.y + y, a.z + c*z - s*x], L.lens);
      if (m[1]*q[0] + m[5]*q[1] + m[9]*q[2] + m[13] < lip) low = angle;
      else high = angle;
    }
    return { side: lead.side, amount, angle: (low + high) * .5 };
  }

  /**
   * Once a frame, after the room is drawn. `p`: view (the room's), show (how much of her is to be seen),
   * exposure, cool, fade, time (as the room's last pass has them).
   */
  frame(live, p) {
    const el = this.el;
    const on = this.ready && live.ready && live.fronted && p.show > 0.003 && !!live.lit;
    if (!on) {
      this.lead = null;
      if (this.on) {
        this.on = false;
        el.hidden = true;
      }
      return;
    }
    const gl = this.gl;
    const twin = this.twin;
    // (the scare's `away`: she is drawn put off her place for this frame only, and her place is given back at once)
    const aw = this.away;
    const was = aw ? [live.at.x, live.at.y, live.at.z] : null;
    if (aw) {
      live.at.x += aw[0];
      live.at.y += aw[1];
      live.at.z += aw[2];
    }
    let L;
    try {
      L = this.lens(live, p.view);
    } catch (e) {
      if (was) [live.at.x, live.at.y, live.at.z] = was;
      throw e;
    }
    this.told = L;
    // As many points as the page has (two a pixel at the most), up to what a second layer of this size may cost.
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const most = this.options.keep ? 2.4e6 : 1.6e6;
    const k = Math.min(1, Math.sqrt(most / (L.page[0] * dpr * L.page[1] * dpr)));
    const w = Math.max(16, Math.round(L.page[0] * dpr * k));
    const h = Math.max(16, Math.round(L.page[1] * dpr * k));
    if (el.width !== w || el.height !== h) {
      el.width = w;
      el.height = h;
    }
    // Her light out here: the room's straight lights reach her as far as they reach (the lamp's and the
    // television's, on her back); the light from everywhere stays in the room.
    this.dim = 1 - (1 - Front.DARK) * smooth(L.out, 0, Front.DARK_BY);
    twin.mirror(live, this.crossingHand(live, p, L));
    if (was) [live.at.x, live.at.y, live.at.z] = was;
    twin.maps(true, false);
    const enc = this.float ? 0 : 1;
    twin.draw(this.view(p.view, L), { f: null, w, h, depth: this.flat }, live.lit.light, p.show, live.lit.cold, enc, false, null, (layer) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const pr = this.tone;
      gl.useProgram(pr.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, layer.t);
      gl.uniform1i(pr.u.uLayer, 0);
      const fx = this.fracture;
      const short = Math.min(w, h);
      gl.uniform4f(pr.u.uBreak, fx?.u ?? 0, fx?.side ?? 0, fx?.seed ?? 0, fx?.kind ?? 0);
      gl.uniform2f(pr.u.uScale, w / short, h / short);
      gl.uniform2f(pr.u.uPx, Live.EDGE / w, Live.EDGE / h);
      gl.uniform2f(pr.u.uGrain, Math.floor(p.time * 24) * 17.0, Math.floor(p.time * 24) * 29.0);
      gl.uniform1f(pr.u.uExposure, p.exposure);
      gl.uniform1f(pr.u.uEnc, enc);
      gl.uniform1f(pr.u.uFade, p.fade);
      gl.uniform1f(pr.u.uCool, p.cool);
      gl.uniform4fv(pr.u.uCabinet,L.room);
      gl.uniform1f(pr.u.uCast, .34*smooth(L.out,0,.62)*p.fade*(fx?0:1));
      const fin = p.fin;
      gl.uniform4f(pr.u.uFin, fin ? fin.mid : 0, fin ? fin.toe[0] : 0, fin ? fin.toe[1] : 0, 0);
      gl.uniform4f(pr.u.uFin2, fin ? fin.cool[0] : 0, fin ? fin.cool[1] : 0, fin ? fin.keep[0] : 0, fin ? fin.keep[1] : 0);
      gl.uniform1f(pr.u.uFinOut, p.lampOut ?? 0);
      const tear = this.tear;
      gl.uniform4f(pr.u.uTear, tear?.[0] ?? 0, tear?.[1] ?? 0, tear?.[2] ?? 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, twin.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (fx) {
        const { p: program, u } = this.flakes;
        const cells = this.options.set === 'half' ? 144 : 196;
        const nx = Math.ceil(w / short * cells), ny = Math.ceil(h / short * cells);
        gl.useProgram(program);
        gl.uniform1i(u.uLayer, 0);
        gl.uniform1f(u.uEnc, enc);
        gl.uniform1f(u.uExposure, p.exposure);
        gl.uniform2f(u.uGrid, nx, ny);
        gl.uniform4f(u.uBreak, fx.u, fx.side, fx.seed, fx.kind);
        gl.uniform2f(u.uScale, w / short, h / short);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nx * ny);
        gl.disable(gl.BLEND);
      }
    });
    if (!this.on) {
      this.on = true;
      el.hidden = false;
    }
  }
}
Front.FACE = 1.42;          // how high her face is (metres)
Front.FACE_AT = [0.45, 0.4]; // where down the page her face comes to at the last: a wide page, a page held upright
Front.SHOULDERS = 0.44;     // how wide her shoulders are, and how tall her head and shoulders (metres)
Front.BUST = 0.56;
Front.FILL = [1.12, 0.98];  // how much of the page's width her shoulders take at the last, and of its height her head and shoulders
Front.MOUTH = [0, 1.365, 0.09]; // the middle of her mouth as she stands (her own space: metres, up, and out before her)
Front.MOUTH_AT = 0.54;      // where down the page her mouth is at the end of a lunge
Front.BROW_CHIN = 0.14;     // her face, brow to chin (metres)
Front.FACE_FILL = 0.85;     // how much of the page's shorter side that takes at the end of a lunge
Front.LUNGE_AT = 0.42;      // how far from the lens her mouth is at the end of a lunge (metres)
Front.LUNGE_ROOM = 0.07;    // from in the room: the share of a lunge that brings her to the room's open side, a metre of the way
Front.FROM = 0.25;          // how far out the lens begins to tell (metres past the end of the room's floor)
Front.OVER = 1.0;           // and over how far it comes to tell in full
Front.GATHER = 1.5;         // how soon her face comes onto the lens's axis as she comes (1: evenly)
Front.RIM = 30;             // how much of the room's lamp and television comes round her edges when she is well out (0: none)
Front.RIM_BY = 1.2;         // and how far out that is (metres)
Front.DARK = 0.1;           // how much of the room's light from everywhere is still on her when she is well out
Front.DARK_BY = 2.2;        // and how far out that is (metres)
