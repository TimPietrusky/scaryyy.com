// The pale woman, live. Everything else on this page was path-traced offline; she is drawn here, now, as a
// game draws a character: a skinned mesh that is walked about the room. What makes her belong to the pictures:
//
//   * she is drawn through the same camera the room was rendered through, into the same linear picture, before
//     the tone curve, the glow, the grain and the drift (which moves her by her own depth, point by point);
//   * she is hidden by the room point by point (the room's depth, exact), with a soft edge;
//   * her light is the room's own, measured in Cycles on a grid through the room (scripts/proof/09-probes.py):
//     the light that comes from everywhere as nine numbers a colour at five heights where she stands, for the
//     lamp's bounced light, the television's and everything else's, each given the weight its picture has at
//     this moment; and the lamp's straight light as a real light, with the lamp's measured shape, shadowed by a
//     light copy of the furniture and by herself;
//   * she takes the lamp's light away where her shadow falls (only the lamp's share of the room's picture), and
//     the television's, softer, and darkens the floor under her feet.
//
// No library: plain WebGL2. Her numbers come as a module (assets/live/live.js), her pictures as <img>.
import { LIVE, LIVE_DATA, PROBE_DATA, PROBES } from './assets/live/live.js';
import {sideTable} from './debris.js';
// Her hair's ribbons are AnyHair's (step 26, packed into assets/live/live.js). ?hair=old: step 8's instead (the film's
// own strands, assets/live/hair_old.js), loaded only then: without it nothing more is loaded.
const HAIR_OLD = typeof location !== 'undefined' && new URLSearchParams(location.search).get('hair') === 'old' ? await import('./assets/live/hair_old.js') : null;

const TYPES = { uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, int16: Int16Array, uint32: Uint32Array, float32: Float32Array };
// (`b64`: base64, or the bytes themselves: assets/live/live.js packed by 25-shrink.mjs has unpacked them already)
function unpack(b64, table) {
  let bytes = b64;
  if (typeof b64 === 'string') {
    const s = atob(b64);
    bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  }
  const out = {};
  for (const [name, a] of Object.entries(table)) out[name] = new TYPES[a.type](bytes.buffer, a.offset, a.count);
  return out;
}

// ------------------------------------------------------------------ small mathematics
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function qmul(a, b, out = [0, 0, 0, 1]) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}
function qrot(q, v, out = [0, 0, 0]) {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
  return out;
}
const qaxis = (x, y, z, angle) => {
  const s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};
function mul4(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function perspective(fovy, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const o = new Float32Array(16);
  o[0] = f;
  o[5] = f;
  o[10] = (far + near) / (near - far);
  o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}
function lookAt(eye, at, up) {
  const z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
  const x = norm(cross(up, z));
  const y = cross(z, x);
  const o = new Float32Array(16);
  o[0] = x[0];
  o[4] = x[1];
  o[8] = x[2];
  o[1] = y[0];
  o[5] = y[1];
  o[9] = y[2];
  o[2] = z[0];
  o[6] = z[1];
  o[10] = z[2];
  o[12] = -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]);
  o[13] = -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]);
  o[14] = -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]);
  o[15] = 1;
  return o;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** The least turn that takes one direction to another (both of length one). */
function turnBetween(a, b) {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    const o = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const x = norm(cross(a, o));
    return [x[0], x[1], x[2], 0];
  }
  const c = cross(a, b);
  const q = [c[0], c[1], c[2], 1 + d];
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/**
 * A limb of two bones reaching for a point: where its middle joint (knee, elbow) goes. `root` is the hip or the
 * shoulder, `to` where the ankle or wrist is wanted, `bend` any point on the side the joint bends to (where it
 * was before will do), `l1` and `l2` the two bones' lengths. If the point is too far the limb is straight
 * toward it; the end it reaches is returned too.
 */
export function twoBone(root, to, bend, l1, l2) {
  const line = sub(to, root);
  const far = Math.hypot(line[0], line[1], line[2]) || 1e-6;
  const d = clamp(far, Math.abs(l1 - l2) + 1e-4, (l1 + l2) * 0.9995);
  const dir = [line[0] / far, line[1] / far, line[2] / far];
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const b = sub(bend, root);
  const k = b[0] * dir[0] + b[1] * dir[1] + b[2] * dir[2];
  let side = [b[0] - dir[0] * k, b[1] - dir[1] * k, b[2] - dir[2] * k];
  if (Math.hypot(side[0], side[1], side[2]) < 1e-5) side = cross(dir, [1, 0, 0]);
  side = norm(side);
  const mid = [root[0] + dir[0] * along + side[0] * out, root[1] + dir[1] * along + side[1] * out, root[2] + dir[2] * along + side[2] * out];
  const end = [root[0] + dir[0] * d, root[1] + dir[1] * d, root[2] + dir[2] * d];
  return { mid, end };
}
/**
 * A move made in code: a small pull the other way first (the wind-up), then the move itself, slowly, then held
 * for as long as its reason lasts, then let go. `step` is given whether the reason holds and returns how much
 * of the move there is: a little under nothing in the wind-up, up to one. One of these for each thing a figure
 * does toward something (her head toward Jo, her arm toward him; a resident's start toward wherever she
 * stands): what it is aimed at is given each frame, so it follows what moves.
 */
export class Move {
  constructor(windUp = 0.2, rise = 1.0, fall = 0.8, back = 0.07) {
    Object.assign(this, { windUp, rise, fall, back, t: 0, value: 0, on: false, from: 0 });
  }
  step(dt, on) {
    if (on !== this.on) {
      this.on = on;
      this.t = 0;
      this.from = this.value;
    }
    this.t += dt;
    if (on) {
      if (this.t < this.windUp && this.from < 0.05) this.value = -this.back * Math.sin((Math.PI * this.t) / this.windUp);
      else this.value = this.from + (1 - this.from) * smooth(this.t - (this.from < 0.05 ? this.windUp : 0), 0, this.rise);
    } else this.value = this.from * (1 - smooth(this.t, 0, this.fall));
    return this.value;
  }
}
/** A noise with a seed: the same numbers, in the same order, every time (mulberry32). */
export function noise(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const angleTo = (from, to) => {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** What her first bone hangs on: the turn from her skeleton's axes to her own (up is y, she faces +z). */
const ROOT = { t: [0, 0, 0], q: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] };

// ------------------------------------------------------------------ shaders
// Her skin on her bones (their matrices in a small float picture), she in the room, the room's camera.
const SKIN = `
uniform sampler2D uBones;
uniform mat4 uPlace;
uniform vec3 uBoxLo, uBoxHi;
// Out past the room's open side she is seen as by a lens she walks up to (front.js): what is nearer it is larger.
uniform vec4 uLensAt;     // a point of the lens's axis, where the room's floor ends; how far from there the lens is (0: no lens)
uniform vec4 uLensDir;    // the way to the lens; how far out it begins to tell
uniform vec4 uLensPut;    // how she is put for it, across the axis (all of her as one); over how far it comes to tell in full
uniform float uClose;     // how near she is seen, out before the room: 0 in the room and at its open side, 1 from a metre out (what her hair does to be looked at closely comes with it)
vec3 lens(vec3 p) {
  if (uLensAt.w <= 0.0) return p;
  p += uLensPut.xyz;
  vec3 d = p - uLensAt.xyz;
  float o = dot(d, uLensDir.xyz);
  float g = mix(1.0, uLensAt.w / max(uLensAt.w - o, 0.12), smoothstep(uLensDir.w, uLensDir.w + uLensPut.w, o));
  return uLensAt.xyz + o * uLensDir.xyz + (d - o * uLensDir.xyz) * g;
}
// Her hair parted from over her face (live.hairPart; docs/proof/scare3d/CONTROLS.md). Her head is a closed shell
// of hair with ribbons over it, and her face is inside it: the front of both is turned round her head's upright axis,
// each half to its own side, as she stands at rest (before her bones move her). The nearer the front, the further it
// goes, so that her hair is gathered at the sides of her face and is not turned as a whole.
uniform vec3 uPart;      // how far open, on three springs: her quick locks, the middling, the slow (none above 0: closed, and nothing is done)
uniform float uPartT;    // her parted hair's own time (seconds): held open, it stirs
uniform float uPartBody; // how far hair that has gone round below her chin is put out onto her shoulders (0: it goes into them, and is hidden)
uniform vec2 uPartBones; // her chest's bone and her head's: what of her hair the parting has moved goes with the one or the other, by its height
uniform vec4 uPartHow;   // how far round the front goes at her face, and below her chin (radians); how unlike her locks are; how far gathered hair stands out (metres a radian)
float partHash(vec2 v) {
  return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453);
}
float partNoise(vec2 v) {
  vec2 i = floor(v), f = fract(v);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(partHash(i), partHash(i + vec2(1.0, 0.0)), f.x), mix(partHash(i + vec2(0.0, 1.0)), partHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 partTurn(vec3 v, float t) {
  float c = cos(t), s = sin(t);
  return vec3(v.x * c + v.z * s, v.y, v.z * c - v.x * s);
}
// (ribbon: 1 for a ribbon, of which some stay stuck across her face. cut: whether the point is of her left
// half, of her right, and how far open it is: a triangle of the shell that lies across the parting is not drawn.
// turn: how far round the point went, for its directions.)
vec3 parted(vec3 p, float ribbon, out vec3 cut, out float turn) {
  cut = vec3(1.0, 1.0, 0.0);
  turn = 0.0;
  if (uPart.x <= 0.0 && uPart.y <= 0.0 && uPart.z <= 0.0) return p;
  float s = p.x < 0.0 ? -1.0 : 1.0;
  float r = length(p.xz);
  float th = atan(abs(p.x), p.z);
  float u = 1.0 - th / 3.14159265;
  // Which lock this is of: they differ round her head, and little down it. Her hair's ends come after.
  float n1 = partNoise(vec2(s * th * 6.0 + 40.0, p.y * 2.5));
  // (A ribbon wanders round her head a little as it goes down, most on her neck: what it is told by where round it is,
  // it is told slowly, or each of its points goes its own way and it is a zig-zag once parted.)
  float n2 = partNoise(vec2(s * th * mix(19.0, 3.0, ribbon) + 9.0, p.y * mix(8.0, 1.5, ribbon) + 17.0));
  float n3 = partNoise(vec2(s * th * 8.0 + 71.0, 3.0));
  float slow = clamp(n1 * 0.8 + (1.5 - p.y) - 0.05, 0.0, 1.0);
  float a = mix(mix(uPart.x, uPart.y, clamp(slow * 2.0, 0.0, 1.0)), uPart.z, clamp(slow * 2.0 - 1.0, 0.0, 1.0));
  // (the shell's own points are too few to be as ragged as her ribbons are)
  float rag = (n2 - 0.5) * mix(0.35, 1.0, ribbon);
  a = clamp(a, 0.0, 1.4) * (1.0 + uPartHow.z * rag);
  // (held open it is not still: her locks stir a little, in a noise that goes on in time and is slow round her head)
  a *= 1.0 + (0.025 + 0.045 * ribbon) * 1.5 * (partNoise(vec2(s * th * 3.0 + 13.0, uPartT * 0.7)) + partNoise(vec2(s * th * 2.0 + 5.0, uPartT * 0.31 + 40.0)) - 1.0);
  // (it begins at her hairline: her crown stays closed)
  a *= smoothstep(1.545, 1.495, p.y + rag * 0.03);
  // (strands that stay stuck across her brow and cheeks, at the parting's edges)
  // (a whole ribbon is stuck or is not, by where round her head it is; below her jaw a stuck one ends: cut.x for a ribbon)
  // (stuck only above her jaw: below it a stuck ribbon is let go, cut.x)
  float stuck = ribbon * smoothstep(0.64, 0.76, n3);
  a *= mix(1.0, 0.5 + 0.4 * n1, stuck * smoothstep(1.27, 1.33, p.y));
  cut = ribbon > 0.5 ? vec3(stuck, 0.0, a) : vec3(p.x < 0.0 || p.z < 0.0 ? 1.0 : 0.0, p.x >= 0.0 || p.z < 0.0 ? 1.0 : 0.0, a);
  float open = mix(uPartHow.y, uPartHow.x, smoothstep(1.2, 1.33, p.y)) * a;
  // (Below her chin her hair's shell is the one surface her model has there: its front is her chest, its sides are in
  // her shoulders. It stays where it is; what parts of it is done where it is drawn, and her ribbons carry the sweep.)
  open *= mix(smoothstep(1.2, 1.3, p.y), 1.0, ribbon);
  float k = clamp(2.5 / max(open, 0.01), 1.0, 3.0);
  float moved = open * pow(u, k);
  float th2 = th + moved;
  // (her head is narrower across than from front to back: hair that goes round it stays on it)
  float e = mix(1.0, 0.74, smoothstep(1.34, 1.42, p.y));
  float f1 = inversesqrt(sin(th) * sin(th) / (e * e) + cos(th) * cos(th));
  float f2 = inversesqrt(sin(th2) * sin(th2) / (e * e) + cos(th2) * cos(th2));
  float r2 = r * f2 / f1 + uPartHow.w * moved;
  r2 = mix(r2, min(r2, 0.119 * f2), stuck * smoothstep(1.27, 1.33, p.y) * min(a * 3.0, 1.0));
  // (below her chin it lies on her shoulders, not in them)
  float bx = mix(0.2, 0.1, smoothstep(1.2, 1.31, p.y));
  float body = inversesqrt(sin(th2) * sin(th2) / (bx * bx) + cos(th2) * cos(th2) / (0.125 * 0.125)) + 0.008;
  r2 = mix(r2, max(r2, body), clamp(moved * 3.0, 0.0, 1.0) * smoothstep(1.34, 1.27, p.y) * uPartBody);
  turn = s * moved;
  return vec3(s * r2 * sin(th2), p.y, r2 * cos(th2));
}
mat4 boneAt(float j) {
  int i = int(j + 0.5);
  return mat4(texelFetch(uBones, ivec2(0, i), 0), texelFetch(uBones, ivec2(1, i), 0), texelFetch(uBones, ivec2(2, i), 0), texelFetch(uBones, ivec2(3, i), 0));
}
// (uDQ 1: a figure skinned by dual quaternions, which keeps the volume of a bent knee, hip or elbow where a linear
// blend of the bones' matrices pinches it by a quarter to a third: Jo rebuilt, scripts/proof/26-jo-rebuild.py. 0:
// the linear blend, as she has always been. His bones' matrices are rigid, so each is a turn and a move.)
uniform float uDQ;
vec4 quatOf(mat3 m) {
  float t = m[0][0] + m[1][1] + m[2][2];
  if (t > 0.0) {
    float s = sqrt(t + 1.0) * 2.0;
    return vec4((m[1][2] - m[2][1]) / s, (m[2][0] - m[0][2]) / s, (m[0][1] - m[1][0]) / s, 0.25 * s);
  }
  if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    float s = sqrt(1.0 + m[0][0] - m[1][1] - m[2][2]) * 2.0;
    return vec4(0.25 * s, (m[1][0] + m[0][1]) / s, (m[2][0] + m[0][2]) / s, (m[1][2] - m[2][1]) / s);
  }
  if (m[1][1] > m[2][2]) {
    float s = sqrt(1.0 + m[1][1] - m[0][0] - m[2][2]) * 2.0;
    return vec4((m[1][0] + m[0][1]) / s, 0.25 * s, (m[2][1] + m[1][2]) / s, (m[2][0] - m[0][2]) / s);
  }
  float s = sqrt(1.0 + m[2][2] - m[0][0] - m[1][1]) * 2.0;
  return vec4((m[2][0] + m[0][2]) / s, (m[2][1] + m[1][2]) / s, 0.25 * s, (m[0][1] - m[1][0]) / s);
}
void dualAdd(mat4 b, float w, vec4 q0, inout vec4 real, inout vec4 dual) {
  vec4 q = quatOf(mat3(b));
  vec3 t = b[3].xyz;
  vec4 d = 0.5 * vec4(q.w * t + cross(t, q.xyz), -dot(t, q.xyz));
  float s = dot(q, q0) < 0.0 ? -w : w;
  real += q * s;
  dual += d * s;
}
mat4 skinOf(vec4 joints, vec4 weights) {
  if (uDQ < 0.5) return boneAt(joints.x) * weights.x + boneAt(joints.y) * weights.y + boneAt(joints.z) * weights.z + boneAt(joints.w) * weights.w;
  mat4 b0 = boneAt(joints.x);
  vec4 q0 = quatOf(mat3(b0));
  vec4 real = vec4(0.0);
  vec4 dual = vec4(0.0);
  dualAdd(b0, weights.x, q0, real, dual);
  if (weights.y > 0.0) dualAdd(boneAt(joints.y), weights.y, q0, real, dual);
  if (weights.z > 0.0) dualAdd(boneAt(joints.z), weights.z, q0, real, dual);
  if (weights.w > 0.0) dualAdd(boneAt(joints.w), weights.w, q0, real, dual);
  float l = length(real);
  real /= l;
  dual /= l;
  float x = real.x, y = real.y, z = real.z, w = real.w;
  vec3 t = 2.0 * (w * dual.xyz - dual.w * real.xyz + cross(real.xyz, dual.xyz));
  return mat4(vec4(1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + z * w), 2.0 * (x * z - y * w), 0.0),
              vec4(2.0 * (x * y - z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + x * w), 0.0),
              vec4(2.0 * (x * z + y * w), 2.0 * (y * z - x * w), 1.0 - 2.0 * (x * x + y * y), 0.0),
              vec4(t, 1.0));
}`;

// The light from everywhere on a surface: what was measured arriving on each of fourteen sides, at the two
// heights it lies between, by how squarely the surface faces each side.
const EVERYWHERE = `
vec3 everywhere(int i, float t, vec3 n) {
  const float c = 0.57735;
  float w[14];
  w[0] = n.x; w[1] = -n.x; w[2] = n.y; w[3] = -n.y; w[4] = n.z; w[5] = -n.z;
  w[6] = (-n.x - n.y - n.z) * c; w[7] = (-n.x - n.y + n.z) * c; w[8] = (-n.x + n.y - n.z) * c; w[9] = (-n.x + n.y + n.z) * c;
  w[10] = (n.x - n.y - n.z) * c; w[11] = (n.x - n.y + n.z) * c; w[12] = (n.x + n.y - n.z) * c; w[13] = (n.x + n.y + n.z) * c;
  vec3 sum = vec3(0.0);
  float all = 0.0;
  for (int k = 0; k < 14; k++) {
    float f = max(w[k], 0.0);
    f = f * f * f;
    sum += mix(uSH[i * 14 + k], uSH[i * 14 + 14 + k], t) * f;
    all += f;
  }
  return sum / max(all, 1e-5);
}`;

// Offsets are measured in metres. Use the bind pose for the roots and groups:
// lowering her head during a lunge must never move the hairline off her face.
// The same field moves the shell, fine ribbons and both shadow maps.
const DRAPE = `
uniform vec3 uLagHair;
uniform vec3 uLagGown;  // hem spring in xz, motion strength in y (0 for Jo)
uniform vec4 uLoose;    // head spring in xz, twist in radians, time in seconds
uniform float uCrown;
vec3 lockFall(vec3 rest, float swing, float strip, float freedom) {
  float lengthK = 1.0 - smoothstep(uCrown - 0.60, uCrown - 0.12, rest.y);
  vec3 d = uLagHair * swing;
  if (uLagGown.y == 0.0 || lengthK <= 0.0) return d;
  // Neighbouring strands move in locks, with more freedom at the ends of
  // loose ribbons. The phase travels down a lock after the scalp moves.
  float group = dot(rest.xz, vec2(47.0, 29.0));
  float wave = sin(group + 1.8 * uLoose.w - 3.3 * lengthK + strip);
  float fine = sin(2.6 * group - 3.1 * uLoose.w + 4.0 * lengthK + strip);
  float tip = lengthK * (0.85 + 0.15 * wave) * freedom;
  d.xz += uLoose.xy * tip;
  vec3 local = vec3(rest.z, 0.0, -rest.x) * (uLoose.z * tip);
  local.xz += vec2(wave, fine * 0.66) * (0.0035 + strip * 0.001) * tip * uLagGown.y;
  // The ceiling transform reverses local up. Draw the ends away from her
  // neck and down in world space, keeping the parting clear of the eyes.
  float fall = max(-uPlace[1].y, 0.0) * lengthK * lengthK * freedom;
  local.xz += rest.xz * (0.32 * fall);
  d.y -= fall * (0.118 + 0.015 * wave);
  return d + mat3(uPlace) * local;
}
vec3 drape(vec3 rest, vec3 world, float kind) {
  if (kind > 0.5 && kind < 1.5) {
    float swing = 1.0 - smoothstep(uCrown - 0.60, uCrown - 0.12, rest.y);
    // At the shoulders the shell shares triangles with the dress. Keep
    // these anchored and let the separate ribbons fall past them.
    world += lockFall(rest, swing, 0.0, smoothstep(1.13, 1.34, rest.y));
  } else if (kind > 1.5 && kind < 2.5 && uLagGown.y > 0.0 && rest.y < 0.78) {
    // Fine folds over the eight chains already in contact with her legs.
    // Restrict the extra motion to the bottom, away from her knees.
    float hem = 1.0 - smoothstep(0.09, 0.66, rest.y);
    float wave = sin(dot(rest.xz, vec2(35.0, -27.0)) + 6.0 * hem - uLoose.w * 2.4);
    float gather = max(-uPlace[1].y, 0.0) * hem;
    vec3 fold = vec3(rest.z, 0.0, -rest.x) * (0.54 * uLoose.z);
    fold.xz += rest.xz * (0.024 * uLagGown.y * wave + 0.17 * gather);
    world.xz += uLagGown.xz * hem;
    world += mat3(uPlace) * fold * hem;
    world.y -= gather * (0.060 + 0.015 * wave);
  }
  return world;
}`;

const BODY_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aJoints;
layout(location = 4) in vec4 aWeights;
layout(location = 5) in vec2 aShade;
${SKIN}
uniform mat4 uVP;
uniform vec4 uDepthOf;     // the view's forward (xyz) and the camera's own place along it
uniform vec2 uD16;         // the exact depth's near and far
uniform vec3 uSH[70];      // the light from everywhere: five heights, fourteen sides
${DRAPE}
out vec3 vWorld, vNormal, vAmbient, vParts, vRest, vPartCut;
out vec2 vUv;
out float vShade, vKind, vDepth;
${EVERYWHERE}
void main() {
  vec3 p = mix(uBoxLo, uBoxHi, aPos);
  // (where this point of her is as she stands at rest: what her dirt is laid by, so it stays put on her as she moves)
  vRest = p;
  // (her hair, parted from over her face: live.hairPart)
  float turn = 0.0;
  vPartCut = vec3(1.0, 1.0, 0.0);
  if (aShade.y * 255.0 > 0.5 && aShade.y * 255.0 < 1.5) p = parted(p, 0.0, vPartCut, turn);
  mat4 sk = skinOf(aJoints, aWeights);
  vec3 pm = (sk * vec4(p, 1.0)).xyz;
  vec3 nm = mat3(sk) * partTurn(aNor, turn);
  vec4 pw = uPlace * vec4(pm, 1.0);
  // What hangs goes a moment after her: her hair below her crown, her gown below her hips.
  float kind = aShade.y * 255.0;
  float hair = step(0.5, kind) * step(kind, 1.5);
  float cloth = step(1.5, kind) * step(kind, 2.5);
  pw.xyz = drape(vRest, pw.xyz, kind);
  // Keep the hem on her side of the surface, even upside down on the ceiling.
  float up = sign(uPlace[1].y);
  pw.y += up * cloth * max(0.0, 0.006 - up * (pw.y - uPlace[3].y));
  vec3 n = normalize(mat3(uPlace) * nm);
  vWorld = pw.xyz;
  vNormal = n;
  vUv = aUv;
  vShade = aShade.x;
  vKind = kind;
  // (What she is made of there: skin, hair, cloth. From her points, not from a picture: her picture is cut into
  // hundreds of small pieces, and a picture of parts read across their edges put specks of hair on her gown.)
  vParts = vec3(step(kind, 0.5) + step(2.5, kind), hair, cloth);
  float h = clamp((pw.y - 0.1) / 0.4, 0.0, 3.999);
  int i = int(floor(h));
  vAmbient = everywhere(i, fract(h), n);
  // (where she is put for the lens: brought toward it, she is before what she stood behind)
  vDepth = (dot(pw.xyz + uLensPut.xyz, uDepthOf.xyz) - uDepthOf.w - uD16.x) / (uD16.y - uD16.x);
  gl_Position = uVP * vec4(lens(pw.xyz), 1.0);
}`;

// What both of her shaders share: how the room hides her, and the lamp.
const LIT = `
uniform sampler2D uDepth, uDepth16, uLut;
uniform highp sampler2DShadow uShadow;
uniform vec2 uShear, uPan, uTarget, uD16Size;
uniform vec4 uFrame;      // the room's picture within what is drawn on: how much of it, and where its top left corner is (1, 1, 0, 0: all of it)
uniform float uPivot, uZoom, uShow, uEnc, uSoftEdge;
uniform vec3 uLampAt, uLampTint, uToEye;
uniform mat4 uLampVP;
uniform vec2 uShadowPx;    // a texel of the shadow map, and how wide its edge is in texels
uniform float uClose;      // (as her points are told: how near she is seen, 0 in the room)
uniform vec4 uNear;        // out before the room, where none of its light is on her front: a little cold light from this side (rgb), and how much more of it her hair's sheen takes (0 in the room)
const float SEEN_OVER = 2.0;   // how far over the edge of what hides it a figure is drawn, in its own pixels
float roomDepth(vec2 uv) {
  vec3 e = texelFetch(uDepth16, ivec2(clamp(uv, 0.0, 0.99999) * uD16Size), 0).rgb;
  return (e.r * 65280.0 + e.g * 255.0) / 65535.0;
}
// How much of this point the room leaves to be seen: 1 before everything, 0 behind something, soft between.
float seen(float mine) {
  vec2 s = (vec2(gl_FragCoord.x / uTarget.x, 1.0 - gl_FragCoord.y / uTarget.y) - uFrame.zw) / uFrame.xy;
  vec2 base = (s - 0.5) / uZoom + 0.5 + uPan;
  float d = texture(uDepth, base).r;
  vec2 uv = base + uShear * (d - uPivot);
  d = texture(uDepth, uv).r;
  uv = base + uShear * (d - uPivot);
  // (The figure is whole up to the edge of what hides it and a pixel over it, and fades there: its soft edge
  // lies on the thing in front. Fading before that edge, it let what is far behind it through: the television's
  // picture along the sofa's top, under Jo.)
  vec2 px = uSoftEdge * SEEN_OVER / uD16Size;
  float v = 0.0;
  v += smoothstep(-0.0006, 0.0012, roomDepth(uv + px * vec2(0.9, 0.35)) - mine);
  v += smoothstep(-0.0006, 0.0012, roomDepth(uv + px * vec2(-0.35, 0.9)) - mine);
  v += smoothstep(-0.0006, 0.0012, roomDepth(uv + px * vec2(-0.9, -0.35)) - mine);
  v += smoothstep(-0.0006, 0.0012, roomDepth(uv + px * vec2(0.35, -0.9)) - mine);
  // Skip the centre texel so an isolated hole surrounded by closer
  // upholstery stays covered. Preserve coverage at the silhouette.
  return min(1.0, v);
}
// The lamp's straight light on a point: its strength there (by the angle it leaves the lamp at, and how far),
// the way it comes, and how much of it the furniture and she herself let through.
vec3 lampLight(vec3 P, vec3 N, out vec3 l) {
  vec3 to = uLampAt - P;
  float r2 = dot(to, to);
  l = to * inversesqrt(r2);
  // (The lamp is a shade half a metre across, not a point: within arm's length of it its light does not go on
  // growing as a point's would. It did, and her hair beside the lamp shone like a pale hood.)
  vec3 strength = texture(uLut, vec2(acos(clamp(l.y, -1.0, 1.0)) / 3.14159265, 0.5)).rgb / max(r2, 0.3);
  vec4 q = uLampVP * vec4(P + N * 0.014 + l * 0.01, 1.0);
  vec3 c = q.xyz / q.w * 0.5 + 0.5;
  float lit = 1.0;
  if (q.w > 0.0 && c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0 && c.z < 1.0) {
    float w = uShadowPx.x * uShadowPx.y;
    lit = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) lit += texture(uShadow, vec3(c.xy + vec2(float(i), float(j)) * w, c.z - 0.0009));
    lit /= 9.0;
  }
  return strength * lit * uLampTint;
}
// The television's straight light on a point: its glass as six points, each by how squarely it faces the point
// and the point it, less what the furniture keeps of it at that height (measured).
uniform vec3 uTvPts[6];
uniform vec3 uTvL;
uniform float uTvSee[5];
vec3 tvLight(vec3 P, vec3 N, float wrap) {
  float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    vec3 to = uTvPts[i] - P;
    float r2 = dot(to, to);
    vec3 l = to * inversesqrt(r2);
    sum += max(0.0, (dot(N, l) + wrap) / (1.0 + wrap)) * max(0.0, -l.z) / max(r2, 0.06);
  }
  float h = clamp((P.y - 0.1) / 0.4, 0.0, 3.999);
  int i = int(floor(h));
  return uTvL * sum * mix(uTvSee[i], uTvSee[i + 1], fract(h));
}
// Out before the room its lamp and its television are behind her: their light comes round her edges (front.js
// says how much: view.rim; 0 in the room).
uniform float uRim;
vec3 rimLight(vec3 P, vec3 N, vec3 lamp, vec3 l) {
  if (uRim <= 0.0) return vec3(0.0);
  float edge = pow(1.0 - abs(dot(N, uToEye)), 1.7);
  return uRim * edge * (lamp * smoothstep(-0.75, 0.15, dot(N, l)) + tvLight(P, N, 1.0));
}
vec4 put(vec3 c, float a) {
  c *= a;
  return vec4(uEnc > 0.5 ? sqrt(min(c / 8.0, 1.0)) : c, a);
}`;

const BODY_FRAG = `#version 300 es
precision highp float;
in vec3 vWorld, vNormal, vAmbient, vParts, vRest, vPartCut;
in vec2 vUv;
in float vShade, vKind, vDepth;
out vec4 o;
uniform sampler2D uColour, uNormal, uDirt;
uniform vec3 uPart;        // (as her points are told: how far her hair is parted)
uniform vec4 uChest;       // (her hair parted, on her chest: how far out from the middle it is her gown again at full, and how much further by the lock; where her neckline is cut (y at the middle, and how it rises to the sides))
uniform float uPartShow;   // (for a capture: the inside of her head's shell in a pale colour, to see what her parted hair bares)
uniform float uFaced;      // 1: her face is drawn on her (scare3d.js): what her model has of a jaw and a throat under her hair is left out
uniform float uHer;        // 1: she as she is (a dead woman: bloodless skin, filthy hands and feet, a ruined gown); 0: Jo, or her as she was
uniform float uRoomTone;   // the TV portrait has its own lighting
uniform float uDirtOn;     // how much of her gown's dirt picture is laid on it
uniform vec3 uSkin;        // her dead skin
uniform vec3 uSkinGlow;    // what living skin adds where the light turns away from it (a red), and hers does not
uniform vec3 uHand;
uniform sampler2D uHairMap;  // Jo: where his hair is, a picture laid out as his skin's is (red: how much, green: its streaks)
uniform float uHairMapOn;
uniform float uCold, uBump, uHairDark, uDebug, uClothFloor;
uniform float uBlood;      // Finish it (main.js): how much of Jo's blood is on her, 0..1 (it stays for the session)

uniform float uSplit;      // for a check only (Live.SPLIT): Jo flat red above this height of his (his knee), green below; she flat blue
uniform vec3 uClothTint;
// Her face's own light in the scare (scare3d.js uGlass, uKey, uKeyDir, uBounce, uWide, uNearOn), on her skin as on her face:
// without it her face is lit white and her hands, feet and neck stay the lamp's colour. (All 0, uNearOn 1: no scare.)
uniform vec3 uGlass, uKey, uKeyDir, uBounce;
uniform float uWide, uNearOn;
uniform vec3 uSkinBody;   // her body's skin, by her face's measured colour while her face shows (docs/proof/ghost-skin)
uniform vec4 uHairFlat;    // a colour for hair that has no picture of its own (Jo's scalp; her hair, which is black), and whether to use it
uniform vec3 uSheen;       // the sheen along hair: its colour before the light's own (hers is cold, so that the warm lamp leaves it grey and not brown)
${LIT}
// Her dirt has no picture cut to her: it is made from where a point of her is as she stands at rest.
float hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.103, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) {
  return noise3(p) * 0.5 + noise3(p * 2.03 + 7.1) * 0.3 + noise3(p * 4.1 + 3.7) * 0.2;
}
// Her skin: white and bloodless, mottled grey-blue in patches; and filth on it: her soles, her toes and the
// sides of her feet black with it, her fingers darker toward their ends and black at the nails.
vec3 deadSkin(vec3 seenAs, float hand) {
  vec3 p = vRest;
  // (her feet keep the light and dark of their picture, none of its pink; her hands have no picture)
  float lum = dot(seenAs, vec3(0.3, 0.5, 0.2));
  vec3 c = uSkin * uSkinBody * mix(clamp(lum / 0.42, 0.55, 1.12), 1.0, hand);
  float blotch = fbm3(p * vec3(34.0, 26.0, 34.0) + 3.1);
  c *= mix(vec3(1.0), vec3(0.66, 0.7, 0.84), smoothstep(0.5, 0.74, blotch) * 0.6);
  float n = fbm3(p * 70.0 + 11.0);
  float coarse = noise3(p * 23.0 + 5.0);
  // feet: from the boards up, and the toes; hands: from the knuckles down
  float foot = max(smoothstep(0.034, 0.008, p.y), smoothstep(0.1, 0.0, p.y) * 0.62 + smoothstep(0.085, 0.146, p.z) * smoothstep(0.1, 0.03, p.y) * 0.6);
  float down = (0.94 - p.y) / 0.17;
  float fingers = 0.2 + smoothstep(0.35, 1.0, down) * 0.6 + smoothstep(0.8, 1.0, down) * 0.6;
  float g = mix(foot, fingers, hand);
  g = clamp(g * (0.35 + 1.3 * n) + smoothstep(0.55, 0.8, coarse) * 0.4, 0.0, 1.0);
  // (a little of it is a grey-brown film on white skin; a lot of it is black)
  c = mix(c, vec3(0.17, 0.15, 0.13), smoothstep(0.0, 0.55, g) * 0.8);
  return mix(c, vec3(0.02, 0.018, 0.016), smoothstep(0.45, 0.95, g) * 0.96);
}
// Her gown's dirt: a picture of it laid round her as round a post (across: the way round her from her front;
// down: her height), so no seam of her own picture shows in it and nothing in it repeats.
vec3 gownDirt(vec3 seenAs) {
  vec3 p = vRest;
  float r2 = max(dot(p.xz, p.xz), 1e-4);
  vec2 uv = vec2(atan(p.x, p.z) / 6.2831853 + 0.5, 1.0 - p.y / 1.44);
  // (how fast that goes across the screen, told without the jump where the picture's two ends meet behind her)
  vec3 px = dFdx(p), py = dFdy(p);
  vec2 gx = vec2((p.z * px.x - p.x * px.z) / r2 / 6.2831853, -px.y / 1.44);
  vec2 gy = vec2((p.z * py.x - p.x * py.z) / r2 / 6.2831853, -py.y / 1.44);
  vec3 d = pow(textureGrad(uDirt, uv, gx, gy).rgb, vec3(2.2));
  // (and more of it where the cloth hangs in a fold: her picture has the folds' shade painted in)
  float fold = smoothstep(0.42, 0.16, dot(seenAs, vec3(0.3, 0.5, 0.2)));
  d *= mix(vec3(1.0), vec3(0.6, 0.57, 0.52), fold * 0.7);
  return mix(vec3(1.0), d, uDirtOn);
}
// The grain of her hair at a point (0..1), k strands to the turn: her strands go down round her head, and over her
// crown they go from her parting to each side (round her head there they would all meet in one point, a star).
float hairGrain(vec3 p, float k, float along, float add) {
  float over = smoothstep(1.46, 1.53, p.y);
  vec2 a = normalize(p.xz + vec2(1e-5, 0.0));
  float g = noise3(vec3(a.x * k, p.y * along + add, a.y * k));
  if (over > 0.0) g = mix(g, noise3(vec3(p.x < 0.0 ? -k : k, abs(p.x) * along * 4.0 + add, (p.z - 0.01) / 0.085 * k)), over);
  return g;
}
void main() {
  // Beyond the bookcase the live door replaces the old side wall.
  // Its own depth test keeps the handle, fingers and jamb in order.
  float vis = vWorld.x > 4.81 ? 1.0 : seen(vDepth);
  if (vis * uShow < 0.004) discard;
  // (the check's split, Live.SPLIT: what of Jo is seen above his knee, and below it, and where she covers him)
  if (uSplit > 0.0) {
    vec3 k = uHer > 0.5 ? vec3(0.0, 0.0, 1.0) : vRest.y > uSplit ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    o = vec4(k, 1.0) * vis * uShow;
    return;
  }
  // (her model's own jaw and throat, which her hair hid: her face has its own, and these would stand in its mouth)
  // (her-look: cut as a round neckline, not along the model's triangles: what is left of her gown ends in a collar)
  if (uFaced > 0.5 && vParts.b > 0.5 && vRest.y > 1.24 && length(vec2(vRest.x / 0.082, (vRest.z - 0.012) / 0.092)) < 1.0) discard;
  // (scare3d: and the front of her gown from her chin down to her collarbones: her face's head brings its own neck, throat and collarbones, which lie inside it)
  if (uFaced > 0.5 && vParts.b > 0.5 && vRest.y > 1.23 && vRest.y < 1.36 && abs(vRest.x) < 0.11 && vRest.z > -0.03) discard;
  // (and the hair her model has lying on that jaw and throat, under the hair that parts: it does not part, and would lie across her mouth)
  if (uFaced > 0.5 && vParts.g > 0.5 && vShade < 0.3 && vRest.z > 0.015 && abs(vRest.x) < 0.092 && vRest.y > 1.2 && vRest.y < 1.5) discard;
  // (her hair parted: what of its shell lay across the parting is of neither half)
  if (vPartCut.z > 0.02) {
    if (max(vPartCut.x, vPartCut.y) < 0.999 && vRest.y > 1.2) discard;
    // (nor is what of it was pulled long between two locks that went unlike ways: there her hair has come apart)
    vec3 rx = dFdx(vRest), ry = dFdy(vRest), wx = dFdx(vWorld), wy = dFdy(vWorld);
    if (dot(wx, wx) + dot(wy, wy) > 3.0 * (dot(rx, rx) + dot(ry, ry))) discard;
    // (And the layer of hair her model has under the hair that parts, on what it has of a jaw, does not go round: it
    // lay across her mouth.)
    if (vPartCut.z > 0.3 && vShade < 0.3 && vRest.z > 0.015 && abs(vRest.x) < 0.092 && vRest.y > 1.2 && vRest.y < 1.5) discard;
  }
  float hand = step(2.5, vKind);
  float skin = vParts.r;
  float hair = vParts.g;
  // (Jo's hair: read per pixel from its picture, so that it ends on his neck as hair does, thinning out, and not
  // along the edges of his head's triangles.)
  float streak = 1.0;
  if (uHairMapOn > 0.5) {
    vec3 hm = texture(uHairMap, vUv).rgb;
    float h = hm.r * skin * (1.0 - hand);
    hair = max(hair, h);
    skin *= 1.0 - h;
    streak = mix(1.0, 0.62 + 0.76 * hm.g, h);
  }
  // (Her hair ends in a fringe that her picture paints on her gown, white between the strands: it is all hair.)
  if (uHer > 0.5) {
    hair = smoothstep(0.04, 0.3, hair);
    // (and a ring of points round each of her ankles is marked as gown: it is ankle, or the hem's mud is a black strap on it)
    if (vRest.y < 0.13 && length(vec2(abs(vRest.x) - 0.057, vRest.z + 0.02)) < 0.05) skin = 1.0;
    // (Her hair parted: below her chin the front of its shell is her chest's own surface, her model has no gown under
    // it, and cut out it left a hole into her. So there it parts where it is drawn: from the middle out, lock by lock,
    // it is her gown again. In front of her neck, where it hung from her chin, it is gone: her collar is behind it.)
    float pa = max(uPart.x, max(uPart.y, uPart.z));
    if (pa > 0.0 && vRest.y < 1.32) {
      float lock = hairGrain(vRest, 7.0, 1.3, 0.0);
      float to = mix(uPart.x, uPart.z, lock) * (uChest.x + uChest.y * lock);
      float w = abs(vRest.x) / 0.115 + 0.1 * (hairGrain(vRest, 46.0, 3.0, 5.0) - 0.5);
      float gone = (1.0 - smoothstep(to - 0.06, to, w)) * smoothstep(-0.02, 0.01, vRest.z) * smoothstep(0.0, 0.05, pa);
      if (gone > 0.5 && hair > 0.5 && vRest.y > uChest.z + uChest.w * vRest.x * vRest.x) discard;
      hair *= 1.0 - gone;
    }
  }
  // (seen from near, her hair's outline is of strands: where its shell turns away from the eye, some go on and some do not)
  if (uClose > 0.0 && hair > 0.5) {
    float strand = hairGrain(vRest, 46.0, 3.0, 0.0);
    if (abs(dot(normalize(vNormal), uToEye)) < 0.3 * strand * strand * uClose) discard;
  }
  vec3 seenAs = pow(texture(uColour, vUv).rgb, vec3(2.2));
  vec3 base = mix(seenAs, uHand, hand);
  // (Hair takes most of the light that falls on it and keeps it: the game's picture of it is a good deal too
  // light and too red for a path-traced room. Her gown is a cold white.)
  base = mix(base, mix(mix(vec3(dot(base, vec3(0.3, 0.5, 0.2))), base, 0.55) * uHairDark, uHairFlat.rgb * streak, uHairFlat.a), hair);
  base *= mix(vec3(1.0), uClothTint, (1.0 - skin) * (1.0 - hair));
  // (Her gown's picture has its folds' shade painted into it, and specks darker than any fold: the light does
  // the folds here, and the cloth is not let darker than a shaded fold of white cotton is.)
  base = mix(base, max(base, vec3(uClothFloor)), (1.0 - skin) * (1.0 - hair));
  if (uHer > 0.5) {
    base = mix(base, deadSkin(seenAs, hand), skin * (1.0 - hair));
    // (Under her hair her picture paints her gown brown with her hair's shade, and her hair parted bares it: there her
    // gown is the cloth it is elsewhere, and up under her chin it is in her chin's shade.)
    // (only while it is parted: shut, the fringe her picture paints there is her hair's ends)
    float bib = (1.0 - skin) * (1.0 - hair) * smoothstep(-0.03, 0.02, vRest.z) * smoothstep(0.17, 0.12, abs(vRest.x)) * smoothstep(0.9, 1.0, vRest.y) * smoothstep(0.0, 0.5, max(uPart.x, max(uPart.y, uPart.z)));
    base = mix(base, vec3(0.6, 0.6, 0.58) * (0.86 + 0.28 * fbm3(vRest * 28.0)), bib);
    base *= mix(vec3(1.0), gownDirt(mix(seenAs, vec3(0.5), bib)), (1.0 - skin) * (1.0 - hair));
    base *= 1.0 - 0.88 * (1.0 - skin) * (1.0 - hair) * smoothstep(1.19, 1.27, vRest.y) * smoothstep(0.18, 0.09, length(vRest.xz - vec2(0.0, 0.02)));
    // (her gown's collar: a hem round her neck, a seam under it)
    float neck = length(vec2(vRest.x / 0.082, (vRest.z - 0.012) / 0.092));
    float collar = (1.0 - skin) * (1.0 - hair) * smoothstep(1.2, 1.24, vRest.y);
    base *= 1.0 + collar * (0.16 * smoothstep(1.22, 1.12, neck) - 0.4 * smoothstep(1.17, 1.2, neck) * smoothstep(1.26, 1.22, neck));
    // (her face drawn, her gown's front is cut lower and square (scare3d's cut, above): its edge a hem, not a slice)
    float hem = uFaced * (1.0 - skin) * (1.0 - hair) * smoothstep(-0.04, -0.02, vRest.z) * smoothstep(0.13, 0.1, abs(vRest.x)) * smoothstep(1.19, 1.215, vRest.y) * smoothstep(1.236, 1.226, vRest.y);
    base *= 1.0 + hem * (0.3 * smoothstep(1.222, 1.23, vRest.y) - 0.75 * smoothstep(1.228, 1.218, vRest.y));
    // (Finish it, main.js, live.blood: Jo's blood, for the rest of the session. Her gown soaked down its front,
    // most at her chest and belly, ragged, with runs from it; and from her mouth: her chin, a run down her throat
    // to her collar, and the front of her hair that hangs before her mouth wet with it.)
    if (uBlood > 0.0) {
      float front = smoothstep(-0.03, 0.05, vRest.z);
      float n = fbm3(vRest * vec3(16.0, 7.0, 16.0) + 2.0);
      float cloth = (1.0 - skin) * (1.0 - hair);
      // Dye travels down the weave. Keep the edges in the rest pose so they
      // flex with the cloth, even between the room and close cameras.
      float grain = noise3(vRest * vec3(115.0, 62.0, 90.0));
      float warp = vRest.x + 0.035 * (n - 0.5) + 0.023 * (vRest.y - 1.05);
      float y = vRest.y + 0.16 * (n - 0.5) + 0.026 * (grain - 0.5);
      float spread = length(vec2(warp / 0.129, (y - 1.073) / 0.235));
      float soak = 1.0 - smoothstep(0.61, 1.04, spread + 0.60*(0.5-n) + 0.2*(0.5-grain));
      float threads = noise3(vec3(warp * 101.0, vRest.y * 2.8, vRest.z * 13.0));
      float runs = smoothstep(0.5, 0.76, threads) * (1.0-smoothstep(0.065,0.12,abs(warp)))
                 * smoothstep(0.48,0.96,y + 0.3*(threads-0.5)) * (1.0-smoothstep(0.95,1.08,y));
      float mouth = smoothstep(0.03, 0.065, vRest.z) * smoothstep(1.27, 1.31, vRest.y) * smoothstep(1.42, 1.38, vRest.y) * smoothstep(0.05, 0.025, abs(vRest.x + 0.01 * sin(vRest.y * 90.0)));
      float throat = smoothstep(0.0, 0.04, vRest.z) * smoothstep(1.16, 1.2, vRest.y) * smoothstep(1.36, 1.3, vRest.y) * smoothstep(0.022, 0.008, abs(vRest.x - 0.006 + 0.012 * n));
      float wetHair = hair * smoothstep(0.05, 0.1, vRest.z) * smoothstep(1.2, 1.28, vRest.y) * smoothstep(1.42, 1.36, vRest.y) * smoothstep(0.08, 0.03, abs(vRest.x));
      // Splash from her palms to her cuffs, streaks across one sleeve,
      // and spots of spray with small, uneven edges in the cotton.
      float contact = hand * smoothstep(.16,.53,n+.21*grain);
      float cuff = smoothstep(.129,.177,abs(warp)) * (1.-smoothstep(.76,.97,y-.11*n));
      float side = smoothstep(-.072,.022,vRest.z) * (1.-smoothstep(.16,.30,abs(warp)));
      float spray = smoothstep(.67,.81,grain+.24*(n-.5)) * smoothstep(.35,.76,y);
      float splash = max(max(soak,runs)*front,max(cuff,side*max(.92*spray,
        smoothstep(.55,.79,n+.08*grain)*smoothstep(.51,.91,y))));
      float b = clamp(max(max(splash*cloth,contact),max(max(mouth,throat)*(1.-hair),wetHair*.7)),0.,1.) * uBlood;
      // Absorb light in the existing fabric and skin before shading. Thin
      // edges go rusty, leaving the folds, seams and contact shadows intact.
      vec3 pigment = mix(vec3(0.46,0.077,0.041),vec3(0.19,0.012,0.009),smoothstep(0.24,0.90,b));
      base *= mix(vec3(1.0), pigment * (0.72 + 0.47*n + 0.17*grain), 1.0-pow(1.0-b,2.4));
    }
  }
  // (Between two points of her that face opposite ways the normal passes through nothing: such a point is given
  // the way to the eye, or it takes no light at all and is a black speck.)
  float nn = dot(vNormal, vNormal);
  vec3 N = nn > 1e-5 ? vNormal * inversesqrt(nn) : uToEye;
  if (!gl_FrontFacing) N = -N;
  // The folds the game's own normal picture has.
  vec3 dp1 = dFdx(vWorld), dp2 = dFdy(vWorld);
  vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);
  vec3 dp2p = cross(dp2, N), dp1p = cross(N, dp1);
  vec3 T = dp2p * du1.x + dp1p * du2.x, B = dp2p * du1.y + dp1p * du2.y;
  float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
  vec3 nm = texture(uNormal, vUv).xyz * 2.0 - 1.0;
  nm.xy *= uBump * (1.0 - hand);
  nm.y = -nm.y;
  vec3 Nb = mat3(T * inv, B * inv, N) * nm;
  float nb = dot(Nb, Nb);
  Nb = nb > 1e-5 && nb < 1e5 ? Nb * inversesqrt(nb) : N;
  vec3 l;
  vec3 lamp = lampLight(vWorld, N, l);
  float nl = dot(Nb, l);
  // Skin lets the light a little way round the turn, and goes red there; cloth less; hair not.
  float wrap = mix(0.16, 0.36, skin) * (1.0 - hair);
  vec3 direct = lamp * max(0.0, (nl + wrap) / (1.0 + wrap));
  direct += lamp * skin * uSkinGlow * smoothstep(-0.4, 0.0, nl) * smoothstep(0.5, 0.0, nl);
  vec3 fromTV = tvLight(vWorld, Nb, wrap * 0.6);
  direct += fromTV;
  // (out before the room, a little cold light from this side: or she is one black shape there and nothing of her reads)
  vec3 nearTo = normalize(uToEye + vec3(0.0, 0.3, 0.0));
  float bare = skin * (1.0 - hair) * uHer;
  direct += uNear.rgb * max(0.0, (dot(Nb, nearTo) + 0.4) / 1.4) * mix(1.0, uNearOn, bare);
  direct += rimLight(vWorld, N, lamp, l);
  // Keep the pale response of her bare skin between scares. Neutralise
  // the lamp's amber cast in the incident light, before applying grime
  // or stains. Keep the face light, hair and Jo's light separate.
  vec3 around = vAmbient * mix(0.35, 1.0, vShade) * (0.82 + 0.18 * dot(Nb, N) + 0.25 * (dot(Nb, vec3(0.0, 1.0, 0.0)) - N.y));
  vec3 lit = around + direct;
  if (uHer*uRoomTone > 0.0 && hair < 1.) {
    float intensity = max(0.,dot(lit,vec3(.2126,.7152,.0722)));
    vec3 pearl = vec3(.89,.99,1.15) * (intensity + .14 * sqrt(intensity));
    // Let more of the amber bounce fall on her cotton sleeves.
    lit = mix(lit,pearl,(1.-hair)*mix(.44,.91,skin));
  }
  if (bare > 0.0) {
    float ne = max(0.0, dot(Nb, uToEye));
    lit += bare * (uKey * max(0.0, (dot(Nb, uKeyDir) + 0.25) / 1.25) + uBounce + uGlass * mix(0.12 + 0.88 * ne * sqrt(ne), 0.62 + 0.38 * ne, uWide));
  }
  vec3 c = base / 3.14159265 * lit;
  // Grazing light picks out loose fibres and the warmer, translucent edge
  // of ears and hands. Modulate by the real sources so the silhouette still
  // goes dark with the room. Keep the separately keyed lens portrait intact.
  float grazing = 1. - clamp(dot(Nb,uToEye),0.,1.);
  float fibre = grazing*grazing*grazing;
  vec3 edgeLight = min(vec3(.74),lamp*.34 + fromTV + .15*vAmbient);
  float porous = clamp(1.-hair-skin,0.,1.);
  c += fibre * edgeLight * (.033*porous + .023*hair + skin*vec3(.067,.029,.018)) * (1.-.86*bare);
  c *= .82+.18*smoothstep(.00,.095,vWorld.y);
  // Hair: a dark thing with a sheen along it, where a strand lies square between the light and the eye.
  vec3 down = normalize(vec3(0.0, -1.0, 0.0) - N * dot(vec3(0.0, -1.0, 0.0), N) + N * 0.001);
  vec3 H = normalize(l + uToEye);
  float along = dot(down, H);
  c += hair * min(lamp, vec3(1.2)) * uSheen * pow(max(0.0, 1.0 - along * along), 28.0) * smoothstep(-0.2, 0.3, dot(N, l));
  if (uNear.w > 0.0) {
    // (her hair seen from near: locks, and strands in them, each taking the cold light a little higher or lower along it)
    float lock = hairGrain(vRest, 7.0, 1.3, 0.0);
    float fine = hairGrain(vRest, 46.0, 3.0, lock * 2.0);
    float nearAlong = dot(down, normalize(nearTo + uToEye)) + (lock - 0.5) * 0.7 + (fine - 0.5) * 0.3;
    c += hair * dot(uNear.rgb, vec3(0.3, 0.5, 0.2)) * vec3(0.019, 0.022, 0.027) * uNear.w * (0.07 + 1.7 * fine * fine) * (0.5 + lock) * pow(max(0.0, 1.0 - nearAlong * nearAlong), 9.0) * smoothstep(-0.1, 0.5, dot(N, nearTo));
  }
  // Cloth: a soft brightening toward its edge, where the nap stands across the view.
  float edge = 1.0 - abs(dot(N, uToEye));
  c += base / 3.14159265 * around * 0.22 * pow(edge, 3.0) * (1.0 - skin) * (1.0 - hair);
  // The one cold thing in the house: lit by the room like everything in it, then drawn a very little toward grey-blue.
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, grey * vec3(0.86, 0.98, 1.2), uCold);
  if (any(isnan(c)) || any(isinf(c))) c = base / 3.14159265 * vAmbient;
  if (uPartShow > 0.5 && !gl_FrontFacing && vParts.g > 0.5) c = vec3(0.3, 0.27, 0.25);
  // (for measuring her skin against her face's, scare3d.js: 9 her skin's own colour and nothing else of her, no light;
  // 11 all of her black; 10 which part of her it is: red her arms, green the backs of her hands, blue the tops of her feet, cyan the rest)
  if (uDebug > 8.5) {
    vec3 part = hand > 0.5 ? (vRest.y > 0.84 ? vec3(0.0, 1.0, 0.0) : vec3(0.0)) : vRest.y < 0.16 ? (vRest.y > 0.06 ? vec3(0.0, 0.0, 1.0) : vec3(0.0)) : vRest.y < 1.2 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 1.0);
    o = put((uDebug < 9.5 ? base * 0.06 : uDebug < 10.5 ? part : vec3(0.0)) * 2.0 * step(0.5, skin * (1.0 - hair) * uHer), vis * uShow);
    return;
  }
  if (uDebug > 5.5) c = uDebug < 6.5 ? vec3(0.2) : uDebug < 7.5 ? pow(texture(uColour, vUv).rgb, vec3(2.2)) : uDebug < 8.5 ? lamp * 0.1 : vec3(vis) * 0.2;
  else if (uDebug > 0.5) c = uDebug < 1.5 ? base * 0.3 : uDebug < 2.5 ? around * 0.1 : uDebug < 3.5 ? direct * 0.1 : uDebug < 4.5 ? (N * 0.5 + 0.5) * 0.3 : vec3(skin, hair, vShade) * 0.3;
  o = put(c, vis * uShow);
}`;

// Her hair's ribbons: each turned to face the camera, strands cut out of it.
const HAIR_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aTan;
layout(location = 2) in vec3 aNor;
layout(location = 3) in vec4 aJoints;
layout(location = 4) in vec4 aWeights;
layout(location = 5) in vec4 aParB;      // a byte each: side, how far along, which strip, half width
layout(location = 6) in float aSwing;
${SKIN}
uniform mat4 uVP;
uniform vec4 uDepthOf;
uniform vec2 uD16;
uniform vec3 uSH[70];
uniform vec3 uToEye;
${DRAPE}
out vec3 vWorld, vNormal, vTangent, vAmbient;
out vec2 vUv;
out float vDepth, vFly;
out vec3 vHalf;
${EVERYWHERE}
void main() {
  vec4 aPar = vec4(aParB.x / 127.5 - 1.0, aParB.y / 255.0, aParB.z, aParB.w * 0.00005);
  vec3 p = mix(uBoxLo, uBoxHi, aPos);
  // (Seen through the near lens, a ribbon that stands a centimetre or more off the shell of her head is a kinked wire
  // against the lamp: it is let go. The shell, as measured: its radius from the middle of her head, by the way out.)
  vFly = 0.0;
  if (uClose > 0.0) {
    vec3 d = vec3(p.x, max(p.y - 1.4, 0.0), p.z - 0.012);
    float r = length(d);
    float t = smoothstep(1.28, 1.4, p.y);
    vec2 f = normalize(d.xz + vec2(0.0, 1e-5));
    float across = mix(0.115, 0.097, t), along = f.y > 0.0 ? mix(0.106, 0.118, t) : mix(0.131, 0.118, t);
    float low = inversesqrt(f.x * f.x / (across * across) + f.y * f.y / (along * along));
    vFly = smoothstep(0.008, 0.016, r - mix(low, 0.15, pow(d.y / max(r, 1e-4), 1.6))) * smoothstep(1.15, 1.25, p.y);
    // (and over her crown none is kept: its shell has strands of its own there, and a ribbon over it is all wire)
    vFly = max(vFly, smoothstep(1.45, 1.5, p.y)) * uClose;
  }
  // (her hair, parted from over her face: live.hairPart)
  vec3 cut;
  float turn;
  // (a ribbon that lies across her parting belongs to neither half: pulled between the two it was a straight line across her face)
  vHalf = vec3(p.x < 0.0 || p.z < 0.0 ? 1.0 : 0.0, p.x >= 0.0 || p.z < 0.0 ? 1.0 : 0.0, 0.0);
  vec3 p0 = p;
  p = parted(p, 1.0, cut, turn);
  vHalf.z = cut.z;
  // (the way the strand runs once parted: taken from the parted place of a point a centimetre along it. Turned only,
  // a strand swept round below her chin ran across its own width, and was drawn as a zig-zag thread.)
  vec3 cut2;
  float turn2;
  vec3 along = parted(p0 + aTan * 0.01, 1.0, cut2, turn2) - p;
  vFly = max(vFly, cut.x * smoothstep(1.35, 1.29, p.y) * min(cut.z * 4.0, 1.0));
  mat4 sk = skinOf(aJoints, aWeights);
  // (What the parting moved, it moved away from her neck, and there a strand's own blend of her bones, which changes
  // down it, bent it into a zig-zag once her head was turned from her chest (at the lens). So the move goes with her
  // head above her chin and her chest below it, eased between, and the strand's own blend carries only where it was.)
  float carryK = smoothstep(1.24, 1.38, p0.y);
  mat3 carry = mat3(boneAt(uPartBones.x) * (1.0 - carryK) + boneAt(uPartBones.y) * carryK);
  vec4 pw = uPlace * vec4((sk * vec4(p0, 1.0)).xyz + carry * (p - p0), 1.0);
  // (never a direction of no length: a point so made is nowhere, and is drawn as a white speck)
  vec3 t = mat3(uPlace) * (mat3(sk) * aTan * 0.01 + carry * (along - aTan * 0.01));
  t = dot(t, t) > 1e-8 ? normalize(t) : vec3(0.0, -1.0, 0.0);
  vec3 n = mat3(uPlace) * (mat3(sk) * partTurn(aNor, turn));
  n = dot(n, n) > 1e-8 ? normalize(n) : vec3(0.0, 1.0, 0.0);
  pw.xyz += lockFall(p0, aSwing * 1.25, aPar.z, 1.0);
  vec3 side = cross(t, uToEye);
  side = side / max(length(side), 1e-4);
  // (A ribbon is turned to face the eye, so at her outline half its width stands out past her head: seen through the
  // near lens those are kinked wires against the lamp. There a ribbon is narrow, and what stands out is a strand.)
  float thin = mix(1.0, mix(0.16, 1.0, smoothstep(0.05, 0.6, dot(n, uToEye))), uClose);
  pw.xyz += side * aPar.x * aPar.w * thin + uToEye * 0.004;
  vWorld = pw.xyz;
  vNormal = n;
  vTangent = t;
  vUv = vec2((aPar.z + aPar.x * 0.5 + 0.5) * 0.25, aPar.y);
  float h = clamp((pw.y - 0.1) / 0.4, 0.0, 3.999);
  int i = int(floor(h));
  vAmbient = everywhere(i, fract(h), n);
  // (where she is put for the lens: brought toward it, she is before what she stood behind)
  vDepth = (dot(pw.xyz + uLensPut.xyz, uDepthOf.xyz) - uDepthOf.w - uD16.x) / (uD16.y - uD16.x);
  gl_Position = uVP * vec4(lens(pw.xyz), 1.0);
}`;
const HAIR_FRAG = `#version 300 es
precision highp float;
in vec3 vWorld, vNormal, vTangent, vAmbient;
in vec2 vUv;
in float vDepth, vFly;
in vec3 vHalf;
out vec4 o;
uniform sampler2D uStrands;
uniform vec3 uHairColour, uSheen;
uniform float uCold;
${LIT}
void main() {
  if (vHalf.z > 0.02 && max(vHalf.x, vHalf.y) < 0.999) discard;
  float a = texture(uStrands, vUv).a * (1.0 - vFly);
  // Beyond the bookcase the live door replaces the old side wall.
  // Its own depth test keeps the handle, fingers and jamb in order.
  float vis = vWorld.x > 4.81 ? 1.0 : seen(vDepth);
  vec3 N = dot(vNormal, vNormal) > 1e-5 ? normalize(vNormal) : uToEye;
  // (seen from near: a ribbon that lies on a part of her head turned edge-on to the eye is at her outline, and there
  // her hair's shell makes its own strands; of the ribbon no more is drawn than a thread)
  a *= mix(1.0, mix(0.12, 1.0, smoothstep(0.02, 0.4, dot(N, uToEye))), uClose);
  if (a * vis * uShow < 0.01) discard;
  vec3 T = dot(vTangent, vTangent) > 1e-5 ? normalize(vTangent) : vec3(0.0, -1.0, 0.0);
  vec3 l;
  vec3 lamp = lampLight(vWorld, N, l);
  float tl = dot(T, l);
  vec3 c = uHairColour / 3.14159265 * (vAmbient * 0.8 + lamp * sqrt(max(0.0, 1.0 - tl * tl)) * smoothstep(-0.5, 0.4, dot(N, l)) + tvLight(vWorld, N, 0.3));
  vec3 H = normalize(l + uToEye);
  float th = dot(T, H);
  c += min(lamp, vec3(1.2)) * uSheen * pow(max(0.0, 1.0 - th * th), 32.0) * smoothstep(-0.3, 0.3, dot(N, l));
  // (out before the room: the little cold light from this side, along her strands)
  vec3 nearTo = normalize(uToEye + vec3(0.0, 0.3, 0.0));
  float tn = dot(T, normalize(nearTo + uToEye));
  c += uNear.rgb * uHairColour / 3.14159265 * 0.7 + dot(uNear.rgb, vec3(0.3, 0.5, 0.2)) * vec3(0.019, 0.022, 0.027) * uNear.w * 0.8 * pow(max(0.0, 1.0 - tn * tn), 9.0);
  // (and the room's lights, behind her, in the edge of her hair)
  c += rimLight(vWorld, N, lamp, l) * 0.012;
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, grey * vec3(0.86, 0.98, 1.2), uCold);
  if (any(isnan(c)) || any(isinf(c))) discard;
  o = put(c, a * vis * uShow);
}`;

// For the shadow maps: she, and the furniture, from a light.
const SHADOW_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 3) in vec4 aJoints;
layout(location = 4) in vec4 aWeights;
layout(location = 5) in vec2 aShade;
${SKIN}
uniform mat4 uVP;
${DRAPE}
out vec3 vAt;
void main() {
  vec3 p = mix(uBoxLo, uBoxHi, aPos);
  vec3 pm = (skinOf(aJoints, aWeights) * vec4(p, 1.0)).xyz;
  vec4 pw = uPlace * vec4(pm, 1.0);
  float kind = aShade.y * 255.0;
  pw.xyz = drape(p, pw.xyz, kind);
  vAt = pw.xyz;
  gl_Position = uVP * vec4(pw.xyz, 1.0);
}`;
const STILL_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uVP;
uniform vec3 uBoxLo, uBoxHi;
void main() {
  gl_Position = uVP * vec4(mix(uBoxLo, uBoxHi, aPos), 1.0);
}`;
const ONE_FRAG = `#version 300 es
precision highp float;
out vec4 o;
void main() {
  o = vec4(1.0);
}`;
// A figure's outline from a light, for the shadow it lays on the room: where it is, and how near the light the
// nearest of it is there (kept as the greater of what is drawn: gl.MAX).
const CAST_FRAG = `#version 300 es
precision highp float;
in vec3 vAt;
out vec4 o;
uniform vec3 uCastFrom;
uniform vec2 uCastRange;   // the nearest it can be to the light, and one over how deep it is
void main() {
  o = vec4(1.0, 1.0 - clamp((distance(vAt, uCastFrom) - uCastRange.x) * uCastRange.y, 0.0, 1.0), 0.0, 1.0);
}`;

// Where the lights' straight light is, in the room's picture. A figure's shadow takes away the light that came
// straight from a lamp and that she stands in the way of: not what came off the ceiling and the walls, not what
// the furniture already kept, and nothing from a surface turned away. So, once, for every point of the picture
// (its place from the exact depth, the way it faces from its neighbours): can the lamp be seen from there (the
// furniture's copy, drawn from the lamp, from several points of its bulb), how strong is its straight light
// (the lamp's measured shape, the angle it arrives at, the distance), and how strong is the lamp's light that
// came by a bounce (the measured grid). The same for the television's screen. Kept beside the exact depth, in
// the two channels it leaves free: how much of the lamp's picture is straight light there, and of the
// television's.
const SEEN_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;
const SEEN_COMMON = `#version 300 es
precision highp float;
uniform sampler2D uDepth16;
uniform vec4 uCam, uCam2, uD16;
uniform int uStep;
vec3 posAt(ivec2 t) {
  t = clamp(t, ivec2(0), ivec2(uD16.zw) - 1);
  vec3 e = texelFetch(uDepth16, t, 0).rgb;
  vec2 uv = (vec2(t) + 0.5) / uD16.zw;
  float s = uD16.x + (e.r * 65280.0 + e.g * 255.0) / 65535.0 * (uD16.y - uD16.x) + uCam2.z;
  float vv = uCam.z - uv.y * uCam.w;
  return vec3(uCam.x + uv.x * uCam.y, vv * uCam2.x - s * uCam2.y, -vv * uCam2.y - s * uCam2.x);
}
// (The way a point faces: from its neighbours on the side where the depth does not break.)
vec3 normalAt(ivec2 t, vec3 P) {
  vec3 f = vec3(0.0, -uCam2.y, -uCam2.x);
  vec3 xa = posAt(t + ivec2(uStep, 0)) - P;
  vec3 xb = P - posAt(t - ivec2(uStep, 0));
  vec3 ya = posAt(t + ivec2(0, uStep)) - P;
  vec3 yb = P - posAt(t - ivec2(0, uStep));
  float a = dot(xa, f);
  float b = dot(xb, f);
  vec3 dx = abs(a - b) < 0.012 ? xa + xb : (abs(a) < abs(b) ? xa : xb);
  a = dot(ya, f);
  b = dot(yb, f);
  vec3 dy = abs(a - b) < 0.012 ? ya + yb : (abs(a) < abs(b) ? ya : yb);
  vec3 n = cross(dx, dy);
  float l = length(n);
  if (l < 1e-9) return -f;
  n /= l;
  return dot(n, f) > 0.0 ? -n : n;
}
`;
const SEEN_VIS_FRAG = `${SEEN_COMMON}
uniform highp sampler2DShadow uMap;
uniform mat4 uVP;
uniform vec3 uFrom;
uniform vec3 uK;       // which face of a cube this map is (-1: one map, and what is outside it is lit), a texel of the map, this sample's share
out vec4 o;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec3 P = posAt(t);
  vec3 d = P - uFrom;
  if (uK.x >= 0.0) {
    vec3 a = abs(d);
    float face = a.x >= a.y && a.x >= a.z ? (d.x > 0.0 ? 0.0 : 1.0) : a.y >= a.z ? (d.y > 0.0 ? 2.0 : 3.0) : (d.z > 0.0 ? 4.0 : 5.0);
    if (face != uK.x) discard;
  }
  vec3 n = normalAt(t, P);
  vec3 l = -normalize(d);
  if (dot(n, l) <= 0.0) discard;
  vec4 q = uVP * vec4(P + n * 0.03 + l * 0.03, 1.0);
  float lit = 1.0;
  if (q.w > 0.0) {
    vec3 c = q.xyz / q.w * 0.5 + 0.5;
    if (c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0 && c.z < 1.0) {
      lit = 0.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) lit += texture(uMap, vec3(c.xy + vec2(float(i), float(j)) * uK.y, c.z));
      lit /= 9.0;
    }
  }
  o = vec4(lit * uK.z);
}`;
const SEEN_MIX_FRAG = `${SEEN_COMMON}
uniform sampler2D uVis, uBounce, uLut;
uniform vec2 uBounceCut;  // the night's fill cut on the bounce, the lamp's and the TV's (main.js CUT)
uniform vec3 uLampAt;
uniform vec3 uTvPts[6];
uniform vec4 uGrid;     // the measured grid: x and z of its first place, its places a metre across and deep
uniform vec4 uGridN;    // how many places across and deep, and the size of the picture they are kept in
uniform float uTvK;
out vec4 o;
vec2 bounceAt(float side, float h, vec2 g) {
  return uBounceCut * texture(uBounce, vec2((side * uGridN.x + g.x + 0.5) / uGridN.z, (h * uGridN.y + g.y + 0.5) / uGridN.w)).rg;
}
// The lamp's and the television's light after a bounce, arriving on a surface (measured: scripts/proof/09-probes.py).
vec2 bounce(vec3 P, vec3 n) {
  vec2 g = clamp((P.xz - uGrid.xy) * uGrid.zw, vec2(0.0), uGridN.xy - 1.0);
  float h = clamp((P.y - 0.1) / 0.4, 0.0, 3.999);
  float i = floor(h);
  vec3 w = n * n;
  vec3 s = vec3(n.x > 0.0 ? 0.0 : 1.0, n.y > 0.0 ? 2.0 : 3.0, n.z > 0.0 ? 4.0 : 5.0);
  vec2 lo = w.x * bounceAt(s.x, i, g) + w.y * bounceAt(s.y, i, g) + w.z * bounceAt(s.z, i, g);
  vec2 hi = w.x * bounceAt(s.x, i + 1.0, g) + w.y * bounceAt(s.y, i + 1.0, g) + w.z * bounceAt(s.z, i + 1.0, g);
  return mix(lo, hi, h - i);
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec3 e = texelFetch(uDepth16, t, 0).rgb;
  vec3 P = posAt(t);
  vec3 n = normalAt(t, P);
  vec2 vis = texelFetch(uVis, t, 0).rg;
  vec3 to = uLampAt - P;
  float r2 = dot(to, to);
  vec3 l = to * inversesqrt(r2);
  float lamp = texture(uLut, vec2(acos(clamp(l.y, -1.0, 1.0)) / 3.14159265, 0.5)).g * max(dot(n, l), 0.0) / max(r2, 0.3) * vis.r;
  float tv = 0.0;
  for (int k = 0; k < 6; k++) {
    to = uTvPts[k] - P;
    r2 = dot(to, to);
    l = to * inversesqrt(r2);
    tv += max(dot(n, l), 0.0) * max(0.0, -l.z) / max(r2, 0.06);
  }
  tv *= uTvK * vis.g;
  vec2 b = bounce(P, n);
  o = vec4(e.r, e.g, lamp / (lamp + b.x + 1e-4), tv / (tv + b.y + 1e-4));
}`;

// Her layer laid over the room: with the softness a rendered edge has.
const OVER_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;
const OVER_FRAG = floatLayer=>`#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uLayer;
uniform vec2 uPx;
void main() {
  // (As soft as the room is: the room's pictures were rendered with a filter a pixel and a half wide and are
  // drawn smaller than they are; she is drawn at the canvas's own size, and is given the same softness here.)
  vec4 centre = texture(uLayer, vUv);
  vec4 ring = (texture(uLayer, vUv + uPx * vec2(1.15, 0.45)) + texture(uLayer, vUv + uPx * vec2(-0.45, 1.15)) + texture(uLayer, vUv + uPx * vec2(-1.15, -0.45)) + texture(uLayer, vUv + uPx * vec2(0.45, -1.15))) * 0.25;
  // Photo and book textures already have their own filtering. Keep
  // their covered interiors crisp, leaving partial MSAA edges alone.
  // Float layers reserve a value just above one, RGBA8 the adjacent byte.
  const float paper = ${floatLayer?'1.00390625':'254./255.'};
  if (abs(centre.a-paper)<.0006 ${floatLayer?'':'&& ring.a>.20'}) {
    o = vec4(centre.rgb,1.);
    return;
  }
  vec4 c = mix(centre, ring, .72);
  // Fill subpixel cracks surrounded by opaque hair. Keep premultiplied
  // colour and leave deliberate fades and the outer silhouette alone.
  if (ring.a > .95 && centre.a < ring.a) c = ring;
  if (c.a > .9 && max(centre.a, ring.a) > .995) c /= c.a;
  o = c;
}`;

/**
 * What the room's own shader needs to take a figure's shadow (hers, and Jo's: jo.js): declarations, and the
 * functions it calls. `uDepth16` is the exact depth with, beside it, how much of each light's picture is that
 * light's straight light at each point (`seenOf`, below): a shadow takes that share and no more.
 */
export const ROOM_SHADOWS = `
uniform sampler2D uDepth16, uHerLamp, uHerTv;
uniform vec4 uCam;       // the picture in the world: x at its left edge, its width, v at its top, its height (metres)
uniform vec4 uCam2;      // cos and sin of the camera's tilt, the camera's place along its view, how much of her shows
uniform vec4 uD16;       // the exact depth: near, far, and the picture's size
uniform mat4 uLampVP, uTvVP;
uniform vec4 uHerL, uHerT;   // from each light: how far the middle of her is, how deep she is, texels of her outline's map across a slope of one, how much her shadow takes
uniform vec3 uLampAt, uTvAt;
uniform vec3 uWide;      // how wide each light is (metres): the lamp's bulb, its shade, the television
uniform vec4 uFoot0, uFoot1, uUnder;
vec2 gStraight;          // at the point worldAt was last asked for: how much of the lamp's picture is its straight light, and of the television's
vec3 worldAt(vec2 uv) {
  vec4 e = texelFetch(uDepth16, ivec2(clamp(uv, 0.0, 0.99999) * uD16.zw), 0);
  gStraight = e.ba;
  float s = uD16.x + (e.r * 65280.0 + e.g * 255.0) / 65535.0 * (uD16.y - uD16.x) + uCam2.z;
  float vv = uCam.z - uv.y * uCam.w;
  return vec3(uCam.x + uv.x * uCam.y, vv * uCam2.x - s * uCam2.y, -vv * uCam2.y - s * uCam2.x);
}
// How much of the television's own glass is at this point of the room's picture: 1 on it, 0 where something of
// the room stands before it. (The sofa's back reaches up into the screen's rectangle, and the programme lay on its
// top as on glass, under Jo; so does the lamp where it lies.) By the room's exact depth, and a texel wider than
// the glass, for the picture's own soft edges.
uniform float uGlassZ;   // how far the glass is from the back of the room, metres (0: not known)
float glassAt(vec2 uv) {
  if (uGlassZ <= 0.0 || uD16.z < 2.0) return 1.0;
  // Test the nearest surface under the filter footprint. One sample of
  // distant glass cannot make a foreground cushion into a display.
  float z = -1e9;
  for (int i = 0; i < 5; i++) {
    vec2 q = uv + vec2(i == 1 ? 1.0 : i == 2 ? -1.0 : 0.0, i == 3 ? 1.0 : i == 4 ? -1.0 : 0.0) * 1.65 / uD16.zw;
    vec3 e = texelFetch(uDepth16, ivec2(clamp(q, 0.0, 0.99999) * uD16.zw), 0).rgb;
    float s = uD16.x + (e.r * 65280.0 + e.g * 255.0) / 65535.0 * (uD16.y - uD16.x) + uCam2.z;
    z = max(z, -(uCam.z - q.y * uCam.w) * uCam2.y - s * uCam2.x);
  }
  return step(z, uGlassZ + 0.08);
}
// A figure's shadow on a point of the room, from one light: 1 where there is none. m: the figure's outline
// from the light and how near the light it is; wide: how wide the light is, as this point sees it;
// straight: how much of the light's picture here is its straight light.
float figureShade(sampler2D m, mat4 vp, vec3 at, vec4 k, float wide, float straight, vec3 P) {
  float take = k.w * straight;
  if (take <= 0.003) return 1.0;
  vec4 q = vp * vec4(P, 1.0);
  if (q.w <= 0.0) return 1.0;
  vec2 c = q.xy / q.w;
  // (The map is a round window about the figure, with room to spare: the shadow is gone before the window's rim.)
  float rim = length(c);
  if (rim >= 0.98) return 1.0;
  vec2 uv = c * 0.5 + 0.5;
  float far = distance(P, at);
  float size = float(textureSize(m, 0).x);
  float top = log2(size) - 3.0;
  // How near the light the figure is, on the way to this point (first by a look as wide as her middle would make it).
  vec2 s = textureLod(m, uv, clamp(log2(max(1.0, wide * max(far - k.x, 0.0) / k.x * k.z / far)), 0.0, top)).rg;
  // (Where little of her is on the way, that is taken for her middle, and by degrees: taken at once, the edge's
  // width changed at a stroke there, and the faint far end of her shadow stopped at a line across the boards.)
  float her = max(0.2, k.x + (0.5 - s.g / max(s.r, 0.004)) * k.y * smoothstep(0.02, 0.3, s.r));
  // The edge is as wide as the light is, and widens with the way from her to where it falls: sharp at her feet,
  // wide far behind her.
  float b = max(1.0, wide * max(far - her, 0.0) / her * k.z / far);
  float lod = clamp(log2(b), 0.0, top);
  float r = exp2(lod) * 0.75 / size;
  vec2 v = textureLod(m, uv, lod).rg * 0.3;
  v += (textureLod(m, uv + vec2(r, r * 0.4), lod).rg + textureLod(m, uv + vec2(-r * 0.4, r), lod).rg + textureLod(m, uv + vec2(-r, -r * 0.4), lod).rg + textureLod(m, uv + vec2(r * 0.4, -r), lod).rg) * 0.175;
  // (Only what is behind her from the light.)
  float d = k.x + (0.5 - v.g / max(v.r, 0.002)) * k.y * smoothstep(0.004, 0.06, v.r);
  float behind = smoothstep(d + 0.01, d + 0.12, far);
  // (Where the edge would be wider than the map can blur, she hides that much less of the light: fainter, not wider.)
  float thin = min(1.0, exp2(top) / b);
  // (Gone before the window's rim, by the angle off its middle and not by how far across the map: a window as
  // wide as hers is when she stands at the lamp has most of its angle in the map's last tenth, and what was left of
  // the shadow there ended in a line across the boards.)
  float half_ = size / (2.0 * k.z);
  float off = atan(rim * half_) / atan(half_);
  return 1.0 - take * v.r * behind * thin * thin * (1.0 - smoothstep(0.66, 0.97, off));
}
// The lamp is a bulb in a shade: from below (and above) a point sees the bulb, a small light with a sharp shadow;
// from the side it sees the lit shade, half a metre of it.
float lampShade(sampler2D m, mat4 vp, vec4 k, vec3 P) {
  vec3 d = uLampAt - P;
  float down = abs(d.y) * inversesqrt(dot(d, d));
  return figureShade(m, vp, uLampAt, k, mix(uWide.y, uWide.x, smoothstep(0.45, 0.62, down)), gStraight.x, P);
}
float tvShade(sampler2D m, mat4 vp, vec4 k, vec3 P) {
  return figureShade(m, vp, uTvAt, k, uWide.z, gStraight.y, P);
}
// (as the room's shader called it before)
float herShade(sampler2D m, mat4 vp, vec3 at, vec4 k, vec3 P) {
  return at == uLampAt ? lampShade(m, vp, k, P) : tvShade(m, vp, k, P);
}
float footShade(vec4 f, vec3 P, float r) {
  vec2 d = P.xz - f.xz;
  return 1.0 - f.w * exp(-dot(d, d) / (r * r)) * exp(-max(P.y - 0.03, 0.0) / 0.05) * step(-0.05, P.y);
}
`;

function compile(gl, vs, fs, name) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

// ------------------------------------------------------------------ where she can walk
// The reverse shot and the room omit the low table between Jo and the TV.
// Older room packs still include it in the height grid, the 21cm navigation
// margin, and the simplified lamp occluders. Retire only that object.
function clearRug(data, meta) {
  const {nav, occluders: {lo, hi}} = meta;
  const row = Math.floor((1.7-nav.z0)/nav.cell);
  const col = Math.floor((2.1-nav.x0)/nav.cell);
  if (data.nav_floor[row*nav.w+col] < 75) return;
  const bits = data.nav = data.nav.slice();
  const heights = data.nav_floor = data.nav_floor.slice();
  for (let j=0; j<nav.h; j++) {
    const z=nav.z0+(j+.5)*nav.cell;
    if (z<1.35-nav.radius || z>2.05+nav.radius) continue;
    for (let i=0; i<nav.w; i++) {
      const x=nav.x0+(i+.5)*nav.cell;
      if (x<1.60-nav.radius || x>2.50+nav.radius) continue;
      const n=j*nav.w+i;
      bits[n>>3]&=~(1<<(7-(n&7)));
      if (heights[n]>75) heights[n]=26;
    }
  }
  // The simplified meshes are disjoint here. No other vertices share the
  // table's footprint. Remove whole triangles without touching the pack.
  const p=data.occ_pos, indices=data.occ_index, keep=indices.slice();
  let end=0;
  for(let n=0;n<indices.length;n+=3) {
    const i=indices[n]*3;
    const x=lo[0]+(hi[0]-lo[0])*p[i]/65535, z=lo[2]+(hi[2]-lo[2])*p[i+2]/65535;
    if (x>1.59 && x<2.51 && z>1.34 && z<2.06) continue;
    keep[end++]=indices[n]; keep[end++]=indices[n+1]; keep[end++]=indices[n+2];
  }
  data.occ_index=keep.subarray(0,end);
}
// The lighting pack still has the walnut table at the front of the room.
// Move just its shadow mesh and walk mask, preserving the outer walls.
function moveSideTable(data,meta) {
  const {nav,occluders:{lo,hi}}=meta;
  const {x,z,r}=sideTable,oldX=4.444,oldZ=4.08;
  const index=Math.floor((oldZ-nav.z0)/nav.cell)*nav.w+Math.floor((oldX-nav.x0)/nav.cell);
  if(data.nav_floor[index]<255)return; // a newer bake already has the move
  const bits=data.nav=data.nav.slice(),height=data.nav_floor=data.nav_floor.slice();
  for(let j=0;j<nav.h;j++)for(let i=0;i<nav.w;i++){
    const u=nav.x0+(i+.5)*nav.cell,v=nav.z0+(j+.5)*nav.cell;
    const n=j*nav.w+i,bit=1<<(7-(n&7));
    if(u< nav.room.x1-nav.radius+nav.cell/2 && v<nav.room.z1-nav.radius &&
       Math.hypot(u-oldX,v-oldZ)<r+nav.radius+nav.cell){
      bits[n>>3]&=~bit;
      height[n]=0;
    }
    const d=Math.hypot(u-x,v-z);
    // Leave room for a planted leg when rounding the tabletop.
    if(d<r+nav.radius+.15)bits[n>>3]|=bit;
    if(d<r)height[n]=255; // baked height field saturates at 255 mm
  }
  const p=data.occ_pos=data.occ_pos.slice();
  const scale=lo.map((a,i)=>(hi[i]-a)/65535);
  const dx=Math.round((x-oldX)/scale[0]),dz=Math.round((z-oldZ)/scale[2]);
  for(let i=0;i<p.length;i+=3){
    const u=lo[0]+scale[0]*p[i],v=lo[2]+scale[2]*p[i+2],h=lo[1]+scale[1]*p[i+1];
    if(h<-.001 || h>.69 || Math.hypot(u-oldX,v-oldZ)>r+.001)continue;
    p[i]+=dx;
    p[i+2]+=dz;
  }
}
class Floor {
  constructor(nav, bits, floor, out = 0) {
    this.x0 = nav.x0;
    this.z0 = nav.z0;
    this.cell_ = nav.cell;
    this.w = nav.w;
    this.h = nav.h;
    this.bits = bits;
    this.floor = floor;
    // (`out`: the floor goes on out of the room's open side, toward the camera, that many metres past where it
    // ends: a strip as wide as the way out between the furniture at the front, for her to come out on.)
    if (out > 0) {
      const W = nav.w;
      const shutAt = (i, j) => ((bits[(j * W + i) >> 3] >> (7 - ((j * W + i) & 7))) & 1) === 1;
      let last = nav.h - 1;
      const open = (j) => {
        for (let i = 0; i < W; i++) if (!shutAt(i, j)) return true;
        return false;
      };
      while (last > 0 && !open(last)) last--;
      const h = Math.ceil((nav.room.z1 + out - nav.z0) / nav.cell);
      const more = new Uint8Array(Math.ceil((W * h) / 8)).fill(255);
      more.set(bits);
      const high = new floor.constructor(W * h);
      // Extend the floor at ground level. The closed rows in the bake
      // still contain the old side table's height at the monitor edge.
      high.set(floor.subarray(0,(last+1)*W));
      for (let i = 0; i < W; i++) {
        if (shutAt(i, last)) continue;
        for (let j = last + 1; j < h; j++) more[(j * W + i) >> 3] &= ~(1 << (7 - ((j * W + i) & 7)));
      }
      this.h = h;
      this.bits = more;
      this.floor = high;
      /** Where the room's own floor stops being walked on, and where it ends (z). */
      this.inside = nav.z0 + (last + 1) * nav.cell;
      this.end = nav.room.z1;
      /** The first row of the strip, and whether it may be walked on (not until there is something to draw her out there). */
      this.rows = last + 1;
      this.open = false;
    }
  }
  cell(x, z) {
    return [Math.floor((x - this.x0) / this.cell_), Math.floor((z - this.z0) / this.cell_)];
  }
  shutCell(i, j) {
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return true;
    if (j >= this.rows && !this.open) return true;
    const n = j * this.w + i;
    return ((this.bits[n >> 3] >> (7 - (n & 7))) & 1) === 1;
  }
  shut(x, z) {
    return this.shutCell(Math.floor((x - this.x0) / this.cell_), Math.floor((z - this.z0) / this.cell_));
  }
  /** How high the floor is there (a rug's thickness). */
  height(x, z) {
    const i = clamp(Math.floor((x - this.x0) / this.cell_), 0, this.w - 1);
    const j = clamp(Math.floor((z - this.z0) / this.cell_), 0, this.h - 1);
    return this.floor[j * this.w + i] / 1000;
  }
  centre(i, j) {
    return [this.x0 + (i + 0.5) * this.cell_, this.z0 + (j + 0.5) * this.cell_];
  }
  /** The open place nearest a point. */
  nearest(x, z) {
    const [ci, cj] = this.cell(x, z);
    if (!this.shutCell(ci, cj)) return [x, z];
    let best = null;
    for (let r = 1; r < Math.max(this.w, this.h) && !best; r++) {
      let d = 1e9;
      for (let j = cj - r; j <= cj + r; j++) {
        for (let i = ci - r; i <= ci + r; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || this.shutCell(i, j)) continue;
          const c = this.centre(i, j);
          const dd = Math.hypot(c[0] - x, c[1] - z);
          if (dd < d) {
            d = dd;
            best = c;
          }
        }
      }
    }
    return best ?? [x, z];
  }
  clear(ax, az, bx, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (this.cell_ * 0.5));
    for (let k = 0; k <= n; k++) if (this.shut(ax + ((bx - ax) * k) / Math.max(1, n), az + ((bz - az) * k) / Math.max(1, n))) return false;
    return true;
  }
  /** A way from one point to another round the furniture: the points to walk to, in order. */
  way(ax, az, bx, bz) {
    [bx, bz] = this.nearest(bx, bz);
    [ax, az] = this.nearest(ax, az);
    if (this.clear(ax, az, bx, bz)) return [[bx, bz]];
    const [si, sj] = this.cell(ax, az);
    const [ti, tj] = this.cell(bx, bz);
    const W = this.w;
    const N = W * this.h;
    const cost = new Float32Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    const open = [[0, sj * W + si]];
    cost[sj * W + si] = 0;
    const h = (i, j) => {
      const dx = Math.abs(i - ti);
      const dz = Math.abs(j - tj);
      return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
    };
    let found = false;
    while (open.length) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, n] = open.splice(bi, 1)[0];
      if (done[n]) continue;
      done[n] = 1;
      const i = n % W;
      const j = (n - i) / W;
      if (i === ti && j === tj) {
        found = true;
        break;
      }
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = i + di;
          const nj = j + dj;
          if (this.shutCell(ni, nj)) continue;
          // (not across a corner)
          if (di && dj && (this.shutCell(i + di, j) || this.shutCell(i, j + dj))) continue;
          const m = nj * W + ni;
          const c = cost[n] + (di && dj ? 1.4142 : 1);
          if (c < cost[m]) {
            cost[m] = c;
            from[m] = n;
            open.push([c + h(ni, nj), m]);
          }
        }
      }
    }
    if (!found) return [];
    const cells = [];
    for (let n = tj * W + ti; n >= 0; n = from[n]) cells.push(n);
    cells.reverse();
    const pts = cells.map((n) => this.centre(n % W, Math.floor(n / W)));
    pts[0] = [ax, az];
    pts[pts.length - 1] = [bx, bz];
    // Straightened: from each point, on to the farthest one that can be walked to in a line.
    const out = [];
    let a = 0;
    while (a < pts.length - 1) {
      let b = pts.length - 1;
      while (b > a + 1 && !this.clear(pts[a][0], pts[a][1], pts[b][0], pts[b][1])) b--;
      out.push(pts[b]);
      a = b;
    }
    return out;
  }
}

// ------------------------------------------------------------------ her
export class Live {
  /** Jo's blood on her (Finish it, main.js), 0..1: one for every copy of her (the room's, front.js's twin out before
   * the room, her face in the scare: scare3d.js), for the whole session. */
  get blood() {
    return Live.BLOOD;
  }
  set blood(v) {
    Live.BLOOD = v;
  }
  constructor(gl, manifest, options) {
    this.gl = gl;
    this.manifest = manifest;
    this.set = options.set;
    this.float = options.float;
    this.meta = LIVE;
    const D = (this.data = unpack(LIVE_DATA, LIVE.arrays));
    if (HAIR_OLD) Object.assign(D, unpack(HAIR_OLD.HAIR_DATA, HAIR_OLD.HAIR.arrays));
    const P = unpack(PROBE_DATA, PROBES.arrays);
    this.sides = P.sides;
    this.lut = P.lut;
    this.tvSee = P.tvsee;
    this.tvPts = new Float32Array(PROBES.tv.points.flat());
    /** Each of the television's three shots: its light against the light that was measured (a colour). */
    this.tvShots = PROBES.tvShots ?? [[1, 1, 1], [1, 1, 1], [1, 1, 1]];
    clearRug(D,LIVE);
    moveSideTable(D,LIVE);
    this.floor = new Floor(LIVE.nav, D.nav, D.nav_floor, options.out ?? Live.REACH);
    this.nb = LIVE.bones.length;
    this.bone = Object.fromEntries(LIVE.bones.map((n, i) => [n, i]));
    this.boneData = new Float32Array(this.nb * 16);
    this.world = Array.from({ length: this.nb }, () => ({ t: [0, 0, 0], q: [0, 0, 0, 1] }));
    const s = LIVE.start;
    // Where she is, which way she faces (about the vertical, from +z toward +x), how fast she goes.
    this.at = { x: s.x, z: s.z, yaw: s.yaw, speed: 0, walked: 0, turn: 0, y: 0 };
    this.path = [];
    this.keys = { x: 0, z: 0 };
    this.blend = 0;
    this.time = 0;
    this.lagHair = { p: [0, 0, 0], v: [0, 0, 0] };
    // (The scare's: how far her hair is parted from over her face, 0..1: docs/proof/scare3d/CONTROLS.md. It is where
    // the parting should be; `parting` is where her hair is on its way there: three springs, her quick locks to her slow.)
    this.hairPart = 0;
    this.parting = { p: [0, 0, 0], v: [0, 0, 0], was: 0, t: 0 };
    this.lagGown = { p: [0, 0, 0], v: [0, 0, 0] };
    this.locks = { p: new Float32Array(4), v: new Float32Array(3), x: 0, z: 0 };
    this.quietFabric = new URLSearchParams(globalThis.location?.search).has('motion')
      ? null : globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.vel = [0, 0];
    this.feet = [[s.x, 0, s.z], [s.x, 0, s.z]];
    this.nBody = LIVE.body;
    this.local = Array.from({ length: this.nb }, () => ({ t: [0, 0, 0], q: [0, 0, 0, 1] }));
    // Her feet on the floor: each is where it was put until it is lifted.
    this.plant = [0, 1].map(() => ({ down: false, x: 0, z: 0, yaw: 0, off: [0, 0, 0], turn: 0, step: null }));
    this.stepped = 0;
    // Her gown's chains: where each joint of each is in the room, and was a moment ago.
    const K = LIVE.skirt;
    this.skirt = { p: new Float32Array(K.chains * K.bones * 3), was: new Float32Array(K.chains * K.bones * 3), set: false };
    // What she does toward Jo: her head turns to him; within reach her arm rises to him.
    // Her feet as they lie when she stands (for putting them flat on the floor).
    this.restFoot = ['l', 'r'].map((side) => {
      let q = ROOT.q;
      const chain = [];
      for (let b = this.bone[`foot_${side}`]; b >= 0; b = LIVE.parents[b]) chain.unshift(b);
      for (const b of chain) q = qmul(q, [D.rest_q[b * 4], D.rest_q[b * 4 + 1], D.rest_q[b * 4 + 2], D.rest_q[b * 4 + 3]]);
      return { q, dir: qrot(q, [0, 1, 0]) };
    });
    // How she travels: in bursts. `go` is where she is going (smooth, quick); `at` is where she is seen.
    this.go = { x: s.x, z: s.z, yaw: s.yaw, speed: 0 };
    this.glitch = { rnd: noise(Live.SEED), hold: 0.6, twitch: -1, snap: null, echo: [], went: false, head: [0, 0, 0, 1], headTo: [0, 0, 0, 1], limbs: {}, limbsTo: {}, count: 0, last: null };
    this.was = { x: s.x, z: s.z, yaw: s.yaw };
    this.look = new Move(0.25, 1.4, 1.0, 0.06);
    this.reach = new Move(0.35, 1.3, 1.0, 0.1);
    this.joAt = null;
    // (The scare's: how far her head and shoulders are turned square to the camera, and how far front.js has
    // brought her through its lens, 0..1 each: docs/proof/scare3d/CONTROLS.md.)
    this.stare = 0;
    this.lunge = 0;
    // (The scare's, in the room: how far she is thrown forward at what is before her, 0..1: `pose`.)
    this.jolt = 0;
    // (The scare's, both of its kinds: her head wrenched on her neck, [roll, yaw, pitch] in radians, about her
    // face's own way, whatever it was turned to: `pose`.)
    this.twist = [0, 0, 0];
    // (The scare's, in the room: one of her whole-body poses, `scareHit`; `{ name, t, len }`, t 0..1 over the hit.)
    this.scarePose = null;
    this.scareLast = null;
    this.shown = false;
    this.force = null;
    this.faceTo = null;
    this.mapSize = this.set === 'half' ? 512 : 1024;
    this.maskSize = this.set === 'half' ? 256 : 512;
    this.lampFrame = null;
    this.tvFrame = null;
    this.sh = new Float32Array(70 * 3);
    this.ready = false;
    this.setup();
  }

  // ---------------------------------------------------------------- what the graphics card is given, once
  setup() {
    const gl = this.gl;
    const D = this.data;
    this.prog = {
      body: compile(gl, BODY_VERT, BODY_FRAG, 'her'),
      hair: compile(gl, HAIR_VERT, HAIR_FRAG, 'her hair'),
      shadow: compile(gl, SHADOW_VERT, ONE_FRAG, 'her shadow'),
      still: compile(gl, STILL_VERT, ONE_FRAG, 'the furniture'),
      cast: compile(gl, SHADOW_VERT, CAST_FRAG, 'a shadow on the room'),
      seenVis: compile(gl, SEEN_VERT, SEEN_VIS_FRAG, 'where the light reaches'),
      seenMix: compile(gl, SEEN_VERT, SEEN_MIX_FRAG, 'how much of the light is straight'),
      over: compile(gl, OVER_VERT, OVER_FRAG(this.float), 'her layer'),
    };
    const buffer = (target, data) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    };
    const attr = (loc, data, size, type, normalised) => {
      buffer(gl.ARRAY_BUFFER, data);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, normalised, 0, 0);
    };
    const indexType = (a) => (a instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT);
    // Her body and hands.
    this.body = gl.createVertexArray();
    gl.bindVertexArray(this.body);
    attr(0, D.pos, 3, gl.UNSIGNED_SHORT, true);
    attr(1, D.nor, 3, gl.BYTE, true);
    attr(2, D.uv, 2, gl.UNSIGNED_SHORT, true);
    attr(3, D.joints, 4, gl.UNSIGNED_BYTE, false);
    attr(4, D.weights, 4, gl.UNSIGNED_BYTE, true);
    attr(5, D.shade, 2, gl.UNSIGNED_BYTE, true);
    buffer(gl.ELEMENT_ARRAY_BUFFER, D.index);
    this.bodyCount = D.index.length;
    this.bodyType = indexType(D.index);
    // Her hair's ribbons.
    this.hair = gl.createVertexArray();
    gl.bindVertexArray(this.hair);
    attr(0, D.hair_pos, 3, gl.UNSIGNED_SHORT, true);
    attr(1, D.hair_tan, 3, gl.BYTE, true);
    attr(2, D.hair_nor, 3, gl.BYTE, true);
    attr(3, D.hair_joints, 4, gl.UNSIGNED_BYTE, false);
    attr(4, D.hair_weights, 4, gl.UNSIGNED_BYTE, true);
    const par = buffer(gl.ARRAY_BUFFER, D.hair_par);
    gl.bindBuffer(gl.ARRAY_BUFFER, par);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, false, 5, 0);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.UNSIGNED_BYTE, true, 5, 4);
    buffer(gl.ELEMENT_ARRAY_BUFFER, D.hair_index);
    this.hairCount = D.hair_index.length;
    this.hairType = indexType(D.hair_index);
    // The furniture, for the lamp's shadow on her.
    this.still = gl.createVertexArray();
    gl.bindVertexArray(this.still);
    attr(0, D.occ_pos, 3, gl.UNSIGNED_SHORT, true);
    buffer(gl.ELEMENT_ARRAY_BUFFER, D.occ_index);
    this.stillCount = D.occ_index.length;
    this.stillType = indexType(D.occ_index);
    gl.bindVertexArray(null);

    const tex = (internal, w, h, format, type, data, filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.bones = tex(gl.RGBA32F, 4, this.nb, gl.RGBA, gl.FLOAT, null, gl.NEAREST);
    const bins = PROBES.lut.bins;
    const lut = new Float32Array(bins * 4);
    for (let i = 0; i < bins; i++) lut.set([this.lut[i * 3], this.lut[i * 3 + 1], this.lut[i * 3 + 2], 1], i * 4);
    this.lutTex = tex(gl.RGBA16F, bins, 1, gl.RGBA, gl.FLOAT, lut, gl.LINEAR);
    // The lamp's shadow on her: a depth map, compared as it is read.
    this.shadowTex = tex(gl.DEPTH_COMPONENT24, this.mapSize, this.mapSize, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    // Her outline from the lamp and from the television, for her shadow on the room.
    const mask = () => {
      const t = tex(gl.RG8, this.maskSize, this.maskSize, gl.RG, gl.UNSIGNED_BYTE, null, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f };
    };
    this.lampMask = mask();
    this.tvMask = mask();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.strands = this.strandPicture();
    this.quad = buffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    this.layer = null;
    this.pictures = {};
  }

  /** Strands for the ribbons: four strips side by side; in each, locks that end at different lengths. */
  strandPicture() {
    const gl = this.gl;
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 512;
    const c = cv.getContext('2d');
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    c.lineCap = 'round';
    for (let strip = 0; strip < 4; strip++) {
      const n = strip === 3 ? 2 : 9;
      for (let k = 0; k < n; k++) {
        const x0 = strip * 64 + (strip === 3 ? 28 + k * 7 : 6 + (k + rnd() * 0.8) * (52 / n));
        const end = strip === 3 ? 500 : 512 * (0.5 + 0.5 * rnd());
        const drift = (rnd() - 0.5) * 9;
        const wave = 1.5 + rnd() * 2.5;
        const g = c.createLinearGradient(0, 0, 0, end);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.05, 'rgba(255,255,255,0.95)');
        g.addColorStop(0.8, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        c.strokeStyle = g;
        c.lineWidth = strip === 3 ? 2.2 : 1.6 + rnd() * 2.2;
        c.beginPath();
        for (let y = 0; y <= end; y += 16) {
          const x = clamp(x0 + drift * (y / 512) + Math.sin(y / 70 + k) * wave, strip * 64 + 3, strip * 64 + 61);
          if (y === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Her pictures (the page's own loader counts them on its bar). */
  async load(loadImage, depth16 = { file: 'room_depth16.webp' }) {
    this.loadImage = loadImage;
    // (`depth16`: the room's exact depth, when the room has been rendered again: its file, and its near and far.)
    if (depth16.near !== undefined) Object.assign(LIVE.depth16, { near: depth16.near, far: depth16.far });
    const one = (name, file, mips, nearest) => this.picture(name, file, mips, nearest);
    await Promise.all([one('colour', 'ghost_colour.webp', true), one('normal', 'ghost_normal.webp', true), one('dirt', 'ghost_dirt.webp', true), one('depth16', depth16.file, false, true)]);
    this.ready = !!this.depthSize;
    this.pose(0);
  }
  async picture(name, file, mips, nearest) {
    const gl = this.gl;
    {
      const loadImage = this.loadImage;
      const img = await loadImage(file);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      if (img) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255]));
      if (mips && img) gl.generateMipmap(gl.TEXTURE_2D);
      const f = nearest ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips && img ? gl.LINEAR_MIPMAP_LINEAR : f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.pictures[name] = t;
      if (name === 'depth16' && img) this.depthSize = [img.naturalWidth, img.naturalHeight];
      // (her gown's dirt goes round her: its two ends meet behind her. Without the picture her gown is clean.)
      if (name === 'dirt') {
        this.dirt = !!img;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      }
    }
  }

  // ---------------------------------------------------------------- Jo, live (the J key)
  /** The game's own Jo as a live figure, to set beside his film: loaded when first asked for. */
  async loadJo() {
    if (this.jo) return this.jo;
    const gl = this.gl;
    const { JO, JO_DATA } = await import('./assets/live/jo.js');
    const D = unpack(JO_DATA, JO.arrays);
    await Promise.all([this.picture('jo_colour', 'jo_colour.webp', true), this.picture('jo_normal', 'jo_normal.webp', true), this.picture('jo_face', 'jo_face.webp', true)]);
    const flat = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, flat);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const parts = JO.parts.map((name) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const attr = (loc, data, size, type, normalised) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, type, normalised, 0, 0);
      };
      attr(0, D[`${name}_pos`], 3, gl.UNSIGNED_SHORT, true);
      attr(1, D[`${name}_nor`], 3, gl.BYTE, true);
      attr(2, D[`${name}_uv`], 2, gl.UNSIGNED_SHORT, true);
      attr(3, D[`${name}_joints`], 4, gl.UNSIGNED_BYTE, false);
      attr(4, D[`${name}_weights`], 4, gl.UNSIGNED_BYTE, true);
      attr(5, D[`${name}_shade`], 2, gl.UNSIGNED_BYTE, true);
      const index = D[`${name}_index`];
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      const body = name === 'jo_body';
      return { vao, count: index.length, type: index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, colour: body ? this.pictures.jo_colour : this.pictures.jo_face, normal: body ? this.pictures.jo_normal : flat, bump: body ? 1 : 0 };
    });
    // his hair's ribbons: all on his head's bone
    const hairVao = gl.createVertexArray();
    gl.bindVertexArray(hairVao);
    {
      const attr = (loc, data, size, type, normalised, stride = 0, offset = 0) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, type, normalised, stride, offset);
      };
      attr(0, D.hair_pos, 3, gl.UNSIGNED_SHORT, true);
      attr(1, D.hair_tan, 3, gl.BYTE, true);
      attr(2, D.hair_nor, 3, gl.BYTE, true);
      attr(5, D.hair_par, 4, gl.UNSIGNED_BYTE, false, 5, 0);
      gl.enableVertexAttribArray(6);
      gl.vertexAttribPointer(6, 1, gl.UNSIGNED_BYTE, true, 5, 4);
      // (every point of them rides the one bone: given as a constant, not a column)
      gl.disableVertexAttribArray(3);
      gl.vertexAttrib4f(3, JO.headBone, 0, 0, 0);
      gl.disableVertexAttribArray(4);
      gl.vertexAttrib4f(4, 1, 0, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, D.hair_index, gl.STATIC_DRAW);
    }
    const hair = { vao: hairVao, count: D.hair_index.length, type: D.hair_index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    gl.bindVertexArray(null);
    const nb = JO.bones.length;
    const bones = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, bones);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, nb, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const shadow = this.shadowTarget();
    this.jo = { meta: JO, hair, mats: D.mats, centres: D.centres, parts, nb, bones, boneData: new Float32Array(nb * 16), shadowTex: shadow.t, shadowFbo: shadow.f, frame: null, centre: [1.9, 0.5, 2.3], sh: new Float32Array(70 * 3) };
    this.joPose('idle', 0);
    return this.jo;
  }
  /** Jo's bones at a frame of what he does (`idle`: sitting; `react`: his start, getting up, walking out), as his film has them. */
  joPose(clip, frame) {
    const J = this.jo;
    const c = J.meta[clip];
    const at = clamp((frame - c.first) / c.step, 0, c.count - 1);
    const i = Math.floor(at);
    const t = at - i;
    const a = c.at + i;
    const b = c.at + Math.min(c.count - 1, i + 1);
    const nb = J.nb;
    const out = J.boneData;
    const M = J.mats;
    for (let bone = 0; bone < nb; bone++) {
      const oa = (a * nb + bone) * 12;
      const ob = (b * nb + bone) * 12;
      for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 3; row++) out[bone * 16 + col * 4 + row] = M[oa + row * 4 + col] * (1 - t) + M[ob + row * 4 + col] * t;
        out[bone * 16 + col * 4 + 3] = col === 3 ? 1 : 0;
      }
    }
    for (let k = 0; k < 3; k++) J.centre[k] = J.centres[a * 3 + k] * (1 - t) + J.centres[b * 3 + k] * t;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, J.bones);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, nb, gl.RGBA, gl.FLOAT, out);
  }
  shadowTarget() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.mapSize, this.mapSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, f };
  }

  // ---------------------------------------------------------------- the room's camera
  /** The picture's matrix for a view: a point of the world to where it is drawn, the drift in it (by its own depth). */
  camera(view) {
    const c = LIVE.camera;
    const m = this.manifest;
    const cos = Math.cos(c.pitch);
    const sin = Math.sin(c.pitch);
    const f = c.forward;
    // u, v (the picture, 0..1), d (the film's depth, 0..1) and e (the exact depth, 0..1) as rows over (x, y, z, 1)
    const U = [1 / c.frameW, 0, 0, -c.x0 / c.frameW];
    const V = [0, -cos / c.frameH, sin / c.frameH, c.vTop / c.frameH];
    const span = m.depth.far - m.depth.near;
    const Dm = [f[0] / span, f[1] / span, f[2] / span, (-c.along - m.depth.near) / span - view.pivot];
    // (`view.before`: how far before the room's nearest thing something may be drawn, metres: she, out past the
    // room's open side, front.js. Only the order of what is drawn here is kept by it.)
    const near16 = LIVE.depth16.near - (view.before ?? 0);
    const span16 = LIVE.depth16.far - near16;
    const E = [f[0] / span16, f[1] / span16, f[2] / span16, (-c.along - near16) / span16];
    const row = (a, b, k) => a.map((v, i) => v - b[i] * k);
    const sx = row(U, Dm, view.shear[0]);
    const sy = row(V, Dm, view.shear[1]);
    // screen = ((p - pan - 0.5) * zoom + 0.5): to clip space, y up
    // (`view.frame`: the room's picture is a part of what is drawn on: how much of it across and down, and where
    // its middle is, in clip space)
    const F = view.frame ?? [1, 1, 0, 0];
    const X = sx.map((v, i) => 2 * view.zoom * (v - (i === 3 ? view.pan[0] + 0.5 : 0)) * F[0] + (i === 3 ? F[2] : 0));
    const Y = sy.map((v, i) => -2 * view.zoom * (v - (i === 3 ? view.pan[1] + 0.5 : 0)) * F[1] + (i === 3 ? F[3] : 0));
    const Z = E.map((v, i) => 2 * v - (i === 3 ? 1 : 0));
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
      o[i * 4] = X[i];
      o[i * 4 + 1] = Y[i];
      o[i * 4 + 2] = Z[i];
      o[i * 4 + 3] = i === 3 ? 1 : 0;
    }
    return o;
  }
  /** A point of the picture (0..1 across and down the canvas) as a point of the floor. */
  floorAt(sx, sy, view) {
    const c = LIVE.camera;
    const bx = (sx - 0.5) / view.zoom + 0.5 + view.pan[0];
    const by = (sy - 0.5) / view.zoom + 0.5 + view.pan[1];
    const vv = c.vTop - by * c.frameH;
    return [c.x0 + bx * c.frameW, -vv / Math.sin(c.pitch)];
  }
  /** Where a point of the world is on the canvas (0..1 across and down), for a view. */
  onScreen(p, view) {
    const m = this.camera(view);
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    return [x * 0.5 + 0.5, 0.5 - y * 0.5];
  }
  /** How far along the view a point is, as the film's depth pass measures it (metres from the camera). */
  depthOf(p) {
    const c = LIVE.camera;
    return p[0] * c.forward[0] + p[1] * c.forward[1] + p[2] * c.forward[2] - c.along;
  }

  // ---------------------------------------------------------------- walking her
  /** Arrow keys or WASD: which way, in the room (x across, z toward the camera). */
  steer(x, z) {
    this.keys.x = x;
    this.keys.z = z;
    if (x || z) this.path = [];
  }
  walkTo(x, z) {
    this.path = this.floor.way(this.go.x, this.go.z, x, z);
    return this.path.length > 0;
  }
  place(to) {
    Object.assign(this.at, to);
    [this.at.x, this.at.z] = this.floor.nearest(this.at.x, this.at.z);
    this.path = [];
    this.at.speed = to.speed ?? 0;
    this.blend = to.blend ?? (this.at.speed > 0 ? 1 : 0);
    for (const l of [this.lagHair, this.lagGown]) {
      l.p = [0, 0, 0];
      l.v = [0, 0, 0];
    }
    this.locks.p.fill(0);
    this.locks.v.fill(0);
    this.vel = [Math.sin(this.at.yaw) * this.at.speed, Math.cos(this.at.yaw) * this.at.speed];
    this.skirt.set = false;
    this.faceTo = null;
    Object.assign(this.go, { x: this.at.x, z: this.at.z, yaw: this.at.yaw, speed: 0 });
    this.was = { x: this.at.x, z: this.at.z, yaw: this.at.yaw };
    // (`seed`: her jumps from here on, from the start of the noise; `head`: which way her head is thrown, as
    // turns about up, across and forward; `hold`: how long she now stands)
    const G = this.glitch;
    if (to.seed !== undefined) G.rnd = noise(to.seed);
    const hd = to.head ?? [0, 0, 0];
    Object.assign(G, { snap: null, echo: [], went: false, hold: to.hold ?? 0.5, twitch: -1, head: qmul(qaxis(0, 1, 0, hd[0]), qmul(qaxis(1, 0, 0, hd[1]), qaxis(0, 0, 1, hd[2]))), limbs: to.limbs ?? {} });
    G.headTo = G.head;
    this.pose(0);
  }
  /**
   * Moved by (dx, dz) where she stands, at once, nothing of her pose changed: the scare's retreat in the room
   * (scare3d.js), her feet still. Kept to the floor.
   */
  slide(dx, dz) {
    const [x, z] = this.floor.nearest(this.at.x + dx, this.at.z + dz);
    const mx = x - this.at.x;
    const mz = z - this.at.z;
    this.at.x = x;
    this.at.z = z;
    this.go.x += mx;
    this.go.z += mz;
    if (this.was) {
      this.was.x += mx;
      this.was.z += mz;
    }
    this.path = [];
  }
  get moving() {
    return this.go.speed > 0.02 || this.path.length > 0 || !!(this.keys.x || this.keys.z) || !!this.glitch.snap;
  }

  step(dt) {
    if (!this.ready) return;
    this.time += dt;
    const a = this.at;
    const go = this.go;
    // Where she is going, and how fast: this is not what is seen. It is where she "is", moving quickly and
    // smoothly; what is seen catches up with it in bursts (below).
    let want = 0, limit = Infinity;
    let heading = this.faceTo ?? go.yaw;
    if (this.faceTo !== null && Math.abs(angleTo(a.yaw, this.faceTo)) < 0.05) this.faceTo = null;
    if (this.keys.x || this.keys.z) {
      heading = Math.atan2(this.keys.x, this.keys.z);
      want = Live.PACE;
    } else if (this.path.length) {
      let [tx, tz] = this.path[0];
      let left = Math.hypot(tx - go.x, tz - go.z);
      // Do not round a tight corner into a blocked cell beside the plant.
      while (this.path.length > 1 && left < .15 &&
          (left < .001 || this.floor.clear(go.x, go.z, ...this.path[1]))) {
        this.path.shift();
        [tx, tz] = this.path[0];
        left = Math.hypot(tx - go.x, tz - go.z);
      }
      limit = left;
      if (this.path.length === 1 && left < .04) {
        this.path.shift();
      } else {
        heading = Math.atan2(tx - go.x, tz - go.z);
        let rest = left;
        for (let i = 1; i < this.path.length; i++) rest += Math.hypot(this.path[i][0] - this.path[i - 1][0], this.path[i][1] - this.path[i - 1][1]);
        want = Math.min(Live.PACE, Math.sqrt(2 * 5 * rest) + 0.08);
      }
    }
    go.yaw = heading;
    go.speed += clamp(want - go.speed, -14 * dt, 9 * dt);
    if (go.speed < 0.01 && want === 0) go.speed = 0;
    const travel = Math.min(go.speed*dt, limit);
    const dx = Math.sin(go.yaw) * travel;
    const dz = Math.cos(go.yaw) * travel;
    // (Should she ever be somewhere she cannot stand, she may go out of it.)
    if (!this.floor.shut(go.x + dx, go.z + dz) || this.floor.shut(go.x, go.z)) {
      go.x += dx;
      go.z += dz;
    } else if (!this.floor.shut(go.x + dx, go.z)) go.x += dx;
    else if (!this.floor.shut(go.x, go.z + dz)) go.z += dz;
    else {
      go.speed = 0;
      this.path = [];
    }
    a.speed = go.speed;

    // What is seen. She holds dead still, then is somewhere else: over a few frames, or over none. How long she
    // holds, how the jump is made, which way her head is thrown and what her arms do with it never settle into
    // a beat (a noise with a seed: the same every run, so that a capture can be made again).
    const G = this.glitch;
    const rnd = G.rnd;
    const gap = Math.hypot(go.x - a.x, go.z - a.z);
    const turned = Math.abs(angleTo(a.yaw, go.yaw));
    const travelling = go.speed > 0.05 || this.path.length > 0 || !!(this.keys.x || this.keys.z);
    // Jo: is he before her, and near? (For where her head goes when she stands, and for her arm.)
    let sees = false;
    let near = false;
    let joYaw = 0;
    let joPitch = 0;
    if (this.joAt && this.shown) {
      const jx = this.joAt[0] - a.x;
      const jz = this.joAt[2] - a.z;
      const far = Math.hypot(jx, jz);
      joYaw = angleTo(a.yaw, Math.atan2(jx, jz));
      joPitch = Math.atan2(this.joAt[1] - (a.y + 1.42), far);
      sees = far < 4.5 && Math.abs(joYaw) < 2.2;
      near = far < 1.5 && Math.abs(joYaw) < 1.5 && !travelling;
    }
    const throwHead = (most) => {
      // any way at all: round past where a neck stops, tipped, rolled onto a shoulder
      const yaw = (rnd() * 2 - 1) * Math.PI * most;
      const pitch = (rnd() * 2 - 1) * 0.95 * most;
      const roll = (rnd() * 2 - 1) * 0.85 * most;
      return qmul(qaxis(0, 1, 0, yaw), qmul(qaxis(1, 0, 0, pitch), qaxis(0, 0, 1, roll)));
    };
    const throwLimbs = (much) => {
      const r = () => (rnd() * 2 - 1) * much;
      return {
        spine_02: qmul(qaxis(1, 0, 0, r() * 0.16), qaxis(0, 0, 1, r() * 0.14)),
        spine_03: qmul(qaxis(0, 1, 0, r() * 0.3), qaxis(0, 0, 1, r() * 0.12)),
        upperarm_l: qmul(qaxis(1, 0, 0, r() * 0.9), qaxis(0, 0, 1, r() * r() * 1.0)),
        upperarm_r: qmul(qaxis(1, 0, 0, r() * 0.9), qaxis(0, 0, 1, -r() * r() * 1.0)),
        lowerarm_l: qaxis(1, 0, 0, -Math.abs(r()) * 0.9),
        lowerarm_r: qaxis(1, 0, 0, -Math.abs(r()) * 0.9),
      };
    };
    const jump = (to, how) => {
      // how: 'go' (she covers ground), 'stop' (she arrives and stands), 'stir' (she stays, and something of her
      // moves), 'flick' (she is, for a few frames, back where and as she was a moment ago: `to` has all of her)
      const far = Math.hypot(to.x - a.x, to.z - a.z);
      const was = { x: a.x, z: a.z, yaw: a.yaw, head: G.head, limbs: G.limbs, blend: this.blend, walked: a.walked };
      if (how === 'flick') {
        G.snap = { t: 0, dur: 0, how, far, from: was, to, headFrom: G.head, holdAfter: to.hold };
        G.headTo = to.head;
        G.limbsTo = to.limbs;
        this.blend = to.blend;
        a.walked = to.walked;
      } else {
        const r = rnd();
        // over no frames at all (a skip), or two, three, five; and over none where the straight way there is
        // through the furniture
        let dur = how === 'stir' ? (r < 0.6 ? 0 : 2 / 60) : far < 0.75 && r < 0.3 ? 0 : r < 0.62 ? 2 / 60 : r < 0.87 ? 3 / 60 : 5 / 60;
        if (far > 0.1 && !this.floor.clear(a.x, a.z, to.x, to.z)) dur = 0;
        G.snap = { t: 0, dur, how, far, from: was, to, headFrom: G.head };
        if (how === 'stir' && sees && rnd() < 0.6) G.headTo = qmul(qaxis(0, 1, 0, joYaw), qaxis(1, 0, 0, -joPitch));
        else {
          // (with a jump her head is never left nearly as it was: thrown again until it is somewhere else)
          for (let tries = 0; tries < 6; tries++) {
            G.headTo = throwHead(how === 'stir' ? 0.55 + 0.45 * rnd() : 1);
            // (by where her face points: a head only rolled about its own nose has not gone anywhere)
            const f0 = qrot(G.head, [0, 0, 1]);
            const f1 = qrot(G.headTo, [0, 0, 1]);
            if (how === 'stir' || f0[0] * f1[0] + f0[1] * f1[1] + f0[2] * f1[2] < 0.76) break;
          }
        }
        G.limbsTo = throwLimbs(how === 'go' ? 1 : how === 'stop' ? 0.35 : 0.5 * rnd());
        if (how !== 'stir') {
          // her legs: somewhere in a stride while she travels (never the same step twice running), together when she stops
          this.blend = how === 'go' ? 1 : 0;
          a.walked += far * (1.2 + rnd() * 1.6) + rnd() * 0.2;
        }
      }
      G.count++;
      G.last = { n: G.count, far, dur: G.snap.dur, how };
    };
    const advance = () => {
      const sn = G.snap;
      sn.t += dt;
      const u = sn.dur > 0 ? Math.min(1, sn.t / sn.dur) : 1;
      const e = u * u * (3 - 2 * u);
      a.x = sn.from.x + (sn.to.x - sn.from.x) * e;
      a.z = sn.from.z + (sn.to.z - sn.from.z) * e;
      a.yaw = sn.from.yaw + angleTo(sn.from.yaw, sn.to.yaw) * e;
      // (her head is there before the rest of her)
      const h = Math.min(1, u * 2);
      const d = sn.headFrom[0] * G.headTo[0] + sn.headFrom[1] * G.headTo[1] + sn.headFrom[2] * G.headTo[2] + sn.headFrom[3] * G.headTo[3];
      const hq = sn.headFrom.map((v, i) => v * (1 - h) + G.headTo[i] * (d < 0 ? -h : h));
      const hl = Math.hypot(hq[0], hq[1], hq[2], hq[3]) || 1;
      G.head = hq.map((v) => v / hl);
      G.limbs = G.limbsTo;
      if (u >= 1) {
        G.snap = null;
        G.head = G.headTo;
        // how long she now holds: mostly a blink, sometimes long enough to be looked at
        const r = rnd();
        G.hold = travelling ? 0.07 + r * r * 0.5 : 0.45 + rnd() * 2.1;
        G.twitch = rnd() < 0.5 ? G.hold * (0.2 + 0.6 * rnd()) : -1;
        if (sn.how === 'flick') {
          if (sn.holdAfter) G.hold = sn.holdAfter;
          if (G.echo.length) G.twitch = -1;
        } else if (sn.how === 'go' && sn.far > 0.2 && rnd() < Live.FLICKS) {
          // Now and then a frame comes out of its turn: two or three frames after she has arrived she is back
          // where she was, as she was, for two to four frames, and then here again.
          const here = { x: a.x, z: a.z, yaw: a.yaw, head: G.headTo, limbs: G.limbsTo, blend: this.blend, walked: a.walked };
          G.echo = [{ ...sn.from, hold: (2 + Math.floor(rnd() * 3)) / 60 }, { ...here, hold: 0 }];
          G.hold = (2 + Math.floor(rnd() * 2)) / 60;
          G.twitch = -1;
        }
      }
    };
    // (She is told to go while she stands: she does not finish standing first. And she is never left far behind
    // where she is going: a jump is a pace or two, not the room.)
    if (travelling && !G.went && G.hold > 0.12) G.hold = 0.02 + rnd() * 0.1;
    G.went = travelling;
    if (travelling && gap > Live.JUMP_MOST && !G.echo.length) G.hold = 0;
    if (G.snap) advance();
    else {
      G.hold -= dt;
      if (G.twitch >= 0 && (G.twitch -= dt) < 0) {
        // between two jumps: one thing of her jerks, once
        G.twitch = -1;
        if (rnd() < 0.5) G.head = qmul(throwHead(0.22), G.head);
        else G.limbs = { ...G.limbs, ...Object.fromEntries(Object.entries(throwLimbs(0.6)).filter(() => rnd() < 0.34)) };
        G.count++;
        G.last = { n: G.count, far: 0, dur: 0, how: 'twitch' };
      }
      if (G.hold <= 0) {
        if (G.echo.length) jump(G.echo.shift(), 'flick');
        else if (gap > 0.04 || turned > 0.1) {
          // (while she travels her body is not always square to the way she goes, and she does not land on the
          // line she is going along but a little to one side of it or the other)
          const to = { x: go.x, z: go.z, yaw: go.yaw + (travelling ? (rnd() * 2 - 1) * 0.35 : 0) };
          if (travelling) {
            const side = (rnd() * 2 - 1) * Live.SCATTER;
            const sx = go.x + Math.cos(go.yaw) * side;
            const sz = go.z - Math.sin(go.yaw) * side;
            if (!this.floor.shut(sx, sz)) [to.x, to.z] = [sx, sz];
          }
          jump(to, travelling ? 'go' : 'stop');
        } else jump({ x: a.x, z: a.z, yaw: a.yaw }, 'stir');
      }
      // (a jump begins in the frame it is decided in: her legs and her place change together, and a jump over
      // no frames is over none)
      if (G.snap) advance();
    }
    // `stare` (the scare's, 0..1; docs/proof/scare3d/CONTROLS.md): her head and shoulders go square to the
    // camera (in `pose`), whatever she was doing: a jump in progress is over at once, and no other begins (nor
    // a twitch) while it is held. Her feet stay where they are.
    const st = this.staring;
    if (st > 0) {
      if (G.snap) {
        const sn = G.snap;
        a.x = sn.to.x;
        a.z = sn.to.z;
        a.yaw = sn.to.yaw;
        G.head = G.headTo;
        G.limbs = G.limbsTo;
        G.snap = null;
      }
      G.echo = [];
      G.twitch = -1;
      G.hold = Math.max(G.hold, 0.1);
    }
    a.y = this.floor.height(a.x, a.z) + (this.jumpHeight ?? 0);
    // Her hair's own weight: thrown back by a jump (in `pose`), and let hang again here.
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      for (let e = 0; e < 3; e++) {
        this.lagHair.v[e] += (-46 * this.lagHair.p[e] - 5.5 * this.lagHair.v[e]) * h;
        this.lagHair.p[e] = clamp(this.lagHair.p[e] + this.lagHair.v[e] * h, -0.11, 0.11);
      }
    }
    this.partStep(dt);
    this.reach.step(dt, near);
    this.pose(dt);
  }

  // ---------------------------------------------------------------- the scare's poses (in the room)
  /**
   * One of her whole-body scare poses, played on her own clock over `len` seconds (the whole hit: snapped in within
   * Live.SCARE_POSE.attack, held, let go by the end). `name`: one of Live.SCARE_POSES, or nothing: one at random,
   * never the one before. `false` stops any at once. Returns the pose's name. Her root (`at`) is never touched: what
   * moves her (the spider's drop and skitter, the hang's lift) moves her bones, and is gone when the pose is.
   */
  scareHit(len = 1, name) {
    if (len === false) return (this.scarePose = null);
    const all = Live.SCARE_POSES;
    if (!all.includes(name)) {
      const from = all.filter((n) => n !== this.scareLast);
      name = from[Math.floor(Math.random() * from.length)];
    }
    this.scareLast = name;
    this.scarePose = { name, t: 0, len: Math.max(0.3, len), run: true, seed: (Math.random() * 2 ** 31) >>> 0 };
    return name;
  }

  /** The pose at this moment (advancing its clock by `dt` when it runs on its own): its amount `a` and what it needs. */
  scareNow(dt) {
    const p = this.scarePose;
    if (!p || !Live.SCARE_POSES.includes(p.name)) return null;
    const len = p.len ?? 1;
    if (p.run && dt > 0) p.t += dt / len;
    if (p.t >= 1) {
      if (p.run) this.scarePose = null;
      else p.a = 0;
      return null;
    }
    const P = Live.SCARE_POSE;
    const age = clamp(p.t, 0, 1) * len;
    const exit = clamp(len * P.exitShare, P.exit[0], P.exit[1]);
    const out = len - exit;
    let a;
    if (age <= 0) a = 0;
    else if (age < P.attack) a = 1 - Math.pow(1 - Math.min(1, Math.ceil((age / P.attack) * P.steps - 1e-9) / P.steps), 3);
    else if (age < out) a = 1;
    else a = P.exitSteps[Math.min(P.exitSteps.length - 1, Math.floor(((age - out) / exit) * P.exitSteps.length))];
    if (typeof p.amount === 'number') a = clamp(p.amount, 0, 1);
    p.a = a;
    const seed = p.seed ?? 1;
    return { name: p.name, a, age, len, out, hold: age >= P.attack && age < out, side: seed & 1 ? 1 : -1, seed, step: Math.floor(age * P.hz) };
  }

  /** The pose's turns of her spine, neck, head and shoulders, put on `extra` (her own space: she faces +z, +x her left, y up). */
  scareTurns(s, extra) {
    const a = s.a;
    if (a <= 0) return;
    const put = (name, q) => (extra[name] = qmul(q, extra[name] ?? [0, 0, 0, 1]));
    const about = (name, ax, by) => put(name, qaxis(ax[0], ax[1], ax[2], by * a));
    const X = [1, 0, 0];
    const Y = [0, 1, 0];
    const Z = [0, 0, 1];
    const sd = s.side;
    // (a small stepped tremor while it is held: the joints jump a little, a few times a second, like dropped frames)
    const r = noise(s.seed + s.step * 7919);
    const j = (most) => (s.hold ? (r() * 2 - 1) * most : 0);
    if (s.name === 'snap') {
      // arms thrown up and out at wrong angles (`scareLimbs`); her shoulders jerked up, her head knocked to one side
      about('clavicle_l', Z, 0.26);
      about('clavicle_r', Z, -0.26);
      about('spine_02', Z, -sd * 0.12);
      about('neck_01', Z, sd * 0.22 + j(0.05));
      about('head', Z, sd * 0.42 + j(0.08));
      about('head', X, 0.14);
    } else if (s.name === 'arch') {
      // thrown backwards: her spine bent back joint by joint, her head after it, her arms flung back (`scareLimbs`)
      about('spine_01', X, -0.3);
      about('spine_02', X, -0.4);
      about('spine_03', X, -0.36 + j(0.04));
      about('neck_01', X, -0.38);
      about('head', X, -0.46 + j(0.06));
      about('head', Z, sd * 0.18);
    } else if (s.name === 'stutter') {
      // every joint of her top half jumps to a new wrong angle at once, `hz` times a second, and holds there
      const q = noise(s.seed + Math.floor(s.age * Live.SCARE_POSE.hz) * 104729);
      const n = (most) => (q() * 2 - 1) * most;
      about('clavicle_l', Z, 0.1 + q() * 0.26);
      about('clavicle_r', Z, -0.1 - q() * 0.26);
      about('spine_03', Y, n(0.22));
      for (const side of ['l', 'r']) {
        // (her arms jerked out from her sides by different amounts, forward or back, forearms knocked about)
        about(`upperarm_${side}`, Z, (side === 'l' ? 1 : -1) * (0.2 + q() * 0.8));
        about(`upperarm_${side}`, X, n(0.6));
        about(`lowerarm_${side}`, X, n(0.8));
        about(`hand_${side}`, X, n(0.9));
        about(`hand_${side}`, Z, n(0.5));
      }
      about('neck_01', Z, n(0.38));
      about('neck_01', Y, n(0.3));
      about('head', Z, n(0.48));
      about('head', Y, n(0.65));
      about('head', X, n(0.28));
    } else if (s.name === 'spider') {
      // down on all fours, backwards: turned so her back is to Jo, her hips tipped back, her spine after them, her
      // head hanging upside down (`scareLimbs` puts her down and her hands and feet on the boards)
      const Yaw = s.yaw;
      const ax = [Math.cos(Yaw), 0, -Math.sin(Yaw)];
      put('pelvis', qmul(qaxis(0, 1, 0, Yaw), qaxis(1, 0, 0, -1.15 * a)));
      about('spine_01', ax, -0.18);
      about('spine_02', ax, -0.22);
      about('spine_03', ax, -0.2);
      about('neck_01', ax, -0.36);
      about('head', ax, -0.46 + j(0.06));
    } else if (s.name === 'hang') {
      // hung up by her neck: lifted off the boards, slumped, shoulders up to her ears, head dropped to one side,
      // arms dead at her sides with the elbows out the wrong way, toes pointed down (`scareLimbs`, the feet)
      about('pelvis', Y, j(0.07));
      about('spine_01', Z, -sd * 0.07);
      about('spine_03', X, 0.16);
      about('clavicle_l', Z, 0.32);
      about('clavicle_r', Z, -0.32);
      about('neck_01', Z, sd * 0.4);
      about('head', Z, sd * 0.5 + j(0.05));
      about('head', X, 0.3);
    }
  }

  /**
   * The pose's whole-body moves and arms, after her bones are put: `world` her bones (her own space), `limb` and
   * `from` as in `pose`, `jo` Jo in her space (or null). Lowers, lifts or skitters all of her body's bones (never her
   * root), then reaches her arms.
   */
  scareLimbs(s, world, limb, jo) {
    const a = s.a;
    if (a <= 0) return;
    const B = this.bone;
    const nBody = this.nBody;
    const L = Live.SCARE_LIMITS;
    const shift = (dx, dy, dz) => {
      for (let b = 0; b < nBody; b++) {
        world[b].t[0] += dx;
        world[b].t[1] += dy;
        world[b].t[2] += dz;
      }
    };
    if (s.name === 'spider') {
      const hip = world[B.pelvis].t;
      shift(0, -Math.max(0, hip[1] - L.spiderHip) * a, 0);
      // (the skitter: toward Jo in two jerks while it is held, snapped back as it lets go)
      const held = s.age - Live.SCARE_POSE.attack;
      const by = s.hold ? (held >= 0.2 ? L.skitter[1] : held >= 0.06 ? L.skitter[0] : 0) : 0;
      if (by > 0) shift(s.toJo[0] * by, 0, s.toJo[1] * by);
    } else if (s.name === 'hang') shift(0, L.hangUp * a, 0);
    const sd = s.side;
    const Yaw = s.yaw ?? 0;
    const ax = [Math.cos(Yaw), 0, -Math.sin(Yaw)];
    const fw = [Math.sin(Yaw), 0, Math.cos(Yaw)];
    ['l', 'r'].forEach((side) => {
      const sg = side === 'l' ? 1 : -1;
      const [b1, b2, b3] = [B[`upperarm_${side}`], B[`lowerarm_${side}`], B[`hand_${side}`]];
      const S = world[b1].t;
      const wrist = [...world[b3].t];
      const mid0 = [...world[b2].t];
      const l1 = Math.hypot(...sub(mid0, S));
      const l2 = Math.hypot(...sub(wrist, mid0));
      const arm = l1 + l2;
      let dir = null;
      let hint = null;
      let bent = L.bent;
      let through = true;
      let wristBy = L.wrist;
      if (s.name === 'snap') {
        // one arm thrown up, the other out before her and down; each elbow bent the way an elbow does not go
        if (sg === sd) {
          dir = norm([0.45 * sg, 0.85, 0.18]);
          hint = [S[0] - 0.25 * sg, S[1] + 0.1, S[2] + 0.4];
        } else {
          dir = norm([0.8 * sg, -0.22, 0.5]);
          hint = [S[0] + 0.1 * sg, S[1] + 0.45, S[2] + 0.05];
        }
      } else if (s.name === 'arch') {
        dir = norm([0.6 * sg, -0.5, -0.62]);
        hint = [S[0] + 0.15 * sg, S[1] - 0.2, S[2] + 0.35];
        bent = 0.93;
      } else if (s.name === 'spider') {
        // hands flat down on the boards by her shoulders, elbows splayed out and up
        const want = [S[0] + ax[0] * sg * 0.12 + fw[0] * 0.06, 0.05, S[2] + ax[2] * sg * 0.12 + fw[2] * 0.06];
        const to = mix3(wrist, want, a);
        const bend = mix3(mid0, [S[0] + ax[0] * sg * 0.45, S[1] + 0.35, S[2] + ax[2] * sg * 0.45], a);
        this.scareArm(world, limb, b1, b2, b3, to, bend);
        this.scareWrist(world, b1, b2, b3, 0.7 * a);
        return;
      } else if (s.name === 'hang') {
        dir = norm([-0.08 * sg, -1, 0.1]);
        hint = [S[0] + 0.35 * sg, S[1] - 0.15, S[2] - 0.12];
        bent = 0.94;
        through = false;
        wristBy = 0.7;
      } else return;
      let to;
      let bend;
      if (through) {
        // (snapped through straight: out to its full length first, then on past it the wrong way)
        if (a < 0.5) {
          // (swung round her shoulder, not drawn across it: the hand on an arc, the arm opening out as it goes)
          const d0 = sub(wrist, S);
          const r0 = Math.hypot(...d0) || 1e-6;
          const way = norm(mix3(norm(d0), dir, a * 2));
          const k = r0 + (arm * 0.995 - r0) * a * 2;
          to = [S[0] + way[0] * k, S[1] + way[1] * k, S[2] + way[2] * k];
          bend = mid0;
        } else {
          const k = arm * (0.995 + (bent - 0.995) * (a - 0.5) * 2);
          to = [S[0] + dir[0] * k, S[1] + dir[1] * k, S[2] + dir[2] * k];
          bend = hint;
        }
      } else {
        to = mix3(wrist, [S[0] + dir[0] * arm * bent, S[1] + dir[1] * arm * bent, S[2] + dir[2] * arm * bent], a);
        bend = mix3(mid0, hint, a);
      }
      this.scareArm(world, limb, b1, b2, b3, to, bend);
      this.scareWrist(world, b1, b2, b3, wristBy * Math.max(0, a * 2 - 1));
    });
  }

  /**
   * An arm reached by `limb`, then its forearm and hand put back on it without any roll of their own: each is carried
   * by the bone above as it was on it, then swung (the least turn) down its new line. (`limb` alone turns the forearm
   * from where it was, and a big swing of the upper arm leaves it rolled on its elbow: a wrung skin.)
   */
  scareArm(world, limb, b1, b2, b3, to, bend) {
    const inv = (q) => [-q[0], -q[1], -q[2], q[3]];
    const onUpper = qmul(inv(world[b1].q), world[b2].q);
    const onFore = qmul(inv(world[b2].q), world[b3].q);
    limb(b1, b2, b3, to, null, bend);
    const carried = qmul(world[b1].q, onUpper);
    world[b2].q = qmul(turnBetween(norm(qrot(carried, [0, 1, 0])), norm(sub(world[b3].t, world[b2].t))), carried);
    world[b3].q = qmul(world[b2].q, onFore);
  }

  /** Her hand bent on at her wrist the way her elbow is bent (as far as `by`, radians): cocked back, fingers spread out of it. */
  scareWrist(world, b1, b2, b3, by) {
    if (by <= 0) return;
    const u = norm(sub(world[b2].t, world[b1].t));
    const f = norm(sub(world[b3].t, world[b2].t));
    const c = cross(u, f);
    const l = Math.hypot(...c);
    if (l < 0.05) return;
    world[b3].q = qmul(qaxis(c[0] / l, c[1] / l, c[2] / l, Math.min(by, Live.SCARE_LIMITS.wrist)), world[b3].q);
  }

  /** Where the pose wants her feet (`want`, her space), the knees' sides, the toes' point; returns what is left of `drop`. */
  scareFeet(s, world, want, drop) {
    const a = s.a;
    if (a <= 0 || (s.name !== 'spider' && s.name !== 'hang')) return drop;
    const B = this.bone;
    const Yaw = s.yaw ?? 0;
    const ax = [Math.cos(Yaw), 0, -Math.sin(Yaw)];
    const fw = [Math.sin(Yaw), 0, Math.cos(Yaw)];
    s.knee = [null, null];
    ['l', 'r'].forEach((side, i) => {
      const sg = side === 'l' ? 1 : -1;
      const hip = world[B[`thigh_${side}`]].t;
      if (s.name === 'spider') {
        // feet flat on the boards before her hips, knees up and out
        const to = [hip[0] + fw[0] * 0.3 + ax[0] * sg * 0.14, want[i][1], hip[2] + fw[2] * 0.3 + ax[2] * sg * 0.14];
        want[i] = mix3(want[i], to, a);
        s.knee[i] = [hip[0] + fw[0] * 0.18 + ax[0] * sg * 0.32, hip[1] + 0.5, hip[2] + fw[2] * 0.18 + ax[2] * sg * 0.32];
      } else {
        // hanging: her feet where her legs hang them, drawn in under her, a little bent
        const ankle = world[B[`foot_${side}`]].t;
        want[i] = mix3(want[i], [ankle[0] - sg * 0.035, ankle[1] + 0.03, ankle[2] - 0.02], a);
      }
    });
    if (s.name === 'hang') s.toe = Live.SCARE_LIMITS.hangToe * a;
    return drop * (1 - a);
  }

  /**
   * Her bones for this moment. The captured walk as far as she has gone, as much of it as she is walking, on
   * top of how she stands, gives her hips, spine and arms. Her head and an arm are then turned to Jo as far as
   * those moves have got. Her legs are solved to her feet, which stay where they were put while they are down.
   * Her gown's chains swing and are pushed out by her legs.
   */
  pose(dt = 0) {
    // (a moment that is held, no time passing: her hair's parting is where `hairPart` says, settled)
    if (dt === 0) this.partSettle();
    const D = this.data;
    const W = LIVE.walk;
    const N = W.frames;
    const a = this.at;
    const nBody = this.nBody;
    // Which frame of the stride: by how far she has gone (not by the clock).
    const went = D.walk_went;
    const d = ((a.walked % W.stride) + W.stride) % W.stride;
    let lo = 0;
    let hi = N;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (went[mid] <= d) lo = mid;
      else hi = mid;
    }
    const k = lo;
    const span = went[k + 1] - went[k];
    const f = span > 1e-6 ? clamp((d - went[k]) / span, 0, 1) : 0;
    const k2 = (k + 1) % N;
    const w = this.blend;
    const t = this.time;
    const nb = this.nb;
    const q = [0, 0, 0, 1];
    // Between her jumps she is dead still: no breath, no sway. What her head and her arms are doing was thrown
    // with the last jump (or jerked since).
    const still = 0;
    const reach = this.force?.reach ?? this.reach.value;
    const G = this.glitch;
    const extra = { ...G.limbs, head: G.head };
    // The scare's whole-body pose in the room (`scareHit`): it takes her body over from `jolt` and `twist` for as
    // long as it lasts. (The spider turns her back to Jo, her head first toward him: Jo's way, in her own space.)
    const sp = this.staring > 0 ? null : this.scareNow(dt);
    if (sp?.name === 'spider') {
      const cy0 = Math.cos(a.yaw);
      const sy0 = Math.sin(a.yaw);
      const jx = this.joAt ? (this.joAt[0] - a.x) * cy0 - (this.joAt[2] - a.z) * sy0 : 0;
      const jz = this.joAt ? (this.joAt[0] - a.x) * sy0 + (this.joAt[2] - a.z) * cy0 : 1;
      const jl = Math.hypot(jx, jz);
      sp.toJo = jl > 0.05 ? [jx / jl, jz / jl] : [0, 1];
      sp.yaw = Math.atan2(-sp.toJo[0], -sp.toJo[1]) * sp.a;
    }
    // `stare`: her face straight down the lens, level, no roll, whatever her head was thrown to; her shoulders
    // squared to it as far as a body turns (her spine takes that much of the turn, her neck the rest: she is no
    // living woman). The camera is up the room's open side (+z) and looks a little down on her. Her arms stay
    // as they were thrown; her feet stay where they are.
    const st = this.staring;
    if (st > 0) {
      const to = (q, want) => {
        const d = q[0] * want[0] + q[1] * want[1] + q[2] * want[2] + q[3] * want[3];
        const o = q.map((v, i) => v * (1 - st) + want[i] * (d < 0 ? -st : st));
        const l = Math.hypot(o[0], o[1], o[2], o[3]) || 1;
        return o.map((v) => v / l);
      };
      const round = angleTo(a.yaw, 0);
      const body = clamp(round, -Live.STARE_BODY, Live.STARE_BODY);
      const up = -(LIVE.camera.pitch - Live.STARE_CHIN);
      extra.spine_02 = to(extra.spine_02 ?? [0, 0, 0, 1], qaxis(0, 1, 0, body * 0.4));
      extra.spine_03 = to(extra.spine_03 ?? [0, 0, 0, 1], qaxis(0, 1, 0, body * 0.6));
      extra.head = to(G.head, qmul(qaxis(0, 1, 0, round), qmul(qaxis(1, 0, 0, up), qaxis(0, 1, 0, -body))));
    }
    // `jolt` (the scare's, in the room, 0..1; docs/proof/scare3d/CONTROLS.md; scare3d.js writes it): she is thrown
    // at what is before her. Her spine bends her forward to it; her head comes square to the way her body faces,
    // whatever it was thrown to, chin up, and goes out before her. Her arms stay as they were thrown; her feet
    // stay where they are. Not with `stare` (that one is the camera's).
    const jt = st > 0 ? 0 : clamp(this.jolt ?? 0, 0, 1) * (1 - (sp?.a ?? 0));
    if (jt > 0) {
      const [low, mid, high, chin] = Live.JOLT;
      const bend = (name, by) => (extra[name] = qmul(qaxis(1, 0, 0, by * jt), extra[name] ?? [0, 0, 0, 1]));
      bend('spine_01', low);
      bend('spine_02', mid);
      bend('spine_03', high);
      // (her head: what her spine bends it down by, taken off again, and her chin up a little more)
      const want = qaxis(1, 0, 0, -(low + mid + high) * jt - chin);
      const sn = smooth(jt, 0, 0.3);
      const dot = G.head[0] * want[0] + G.head[1] * want[1] + G.head[2] * want[2] + G.head[3] * want[3];
      const o = G.head.map((v, i) => v * (1 - sn) + want[i] * (dot < 0 ? -sn : sn));
      const ol = Math.hypot(o[0], o[1], o[2], o[3]) || 1;
      extra.head = o.map((v) => v / ol);
    }
    // `hunch` (Finish it, main.js; radians, the whole of her spine's bend): she is bent down over what is below
    // her, her spine taking it low to high, her head with it. On top of whatever was thrown.
    const hu = st > 0 ? 0 : this.hunch ?? 0;
    if (hu) {
      const bend = (name, by) => (extra[name] = qmul(qaxis(1, 0, 0, by * hu), extra[name] ?? [0, 0, 0, 1]));
      // In flight she extends from the waist instead of folding at the chest.
      const air=this.finishDive||0;
      bend('spine_01', 0.3+.68*air);
      bend('spine_02', 0.33-.15*air);
      bend('spine_03', 0.37-.53*air);
    }
    if (sp) this.scareTurns(sp, extra);
    // `twist` (the scare's): her head wrenched on her neck past where a neck goes, about her face's own way as
    // it is at that moment (after `stare` or `jolt` have turned it: put on her head bone below, in the frame her
    // face has on it); the top of her spine goes a little with it, her shoulder up to her ear.
    const tw = sp ? this.twist.map((v) => v * (1 - sp.a)) : this.twist;
    let wrench = null;
    if (tw && (tw[0] || tw[1] || tw[2])) {
      extra.spine_03 = qmul(qaxis(0, 0, 1, tw[0] * Live.TWIST_BODY), extra.spine_03 ?? [0, 0, 0, 1]);
      const hb = LIVE.bones.indexOf('head');
      // (her face's frame on the head bone: the rotation of the head's inverse bind, as a quaternion)
      const I = D.inv_bind;
      const o = hb * 12;
      const m = (r, c) => I[o + r * 4 + c];
      const tr = m(0, 0) + m(1, 1) + m(2, 2);
      let bq;
      if (tr > 0) {
        const k = 0.5 / Math.sqrt(tr + 1);
        bq = [(m(2, 1) - m(1, 2)) * k, (m(0, 2) - m(2, 0)) * k, (m(1, 0) - m(0, 1)) * k, 0.25 / k];
      } else if (m(0, 0) > m(1, 1) && m(0, 0) > m(2, 2)) {
        const k = 2 * Math.sqrt(1 + m(0, 0) - m(1, 1) - m(2, 2));
        bq = [0.25 * k, (m(0, 1) + m(1, 0)) / k, (m(0, 2) + m(2, 0)) / k, (m(2, 1) - m(1, 2)) / k];
      } else if (m(1, 1) > m(2, 2)) {
        const k = 2 * Math.sqrt(1 + m(1, 1) - m(0, 0) - m(2, 2));
        bq = [(m(0, 1) + m(1, 0)) / k, 0.25 * k, (m(1, 2) + m(2, 1)) / k, (m(0, 2) - m(2, 0)) / k];
      } else {
        const k = 2 * Math.sqrt(1 + m(2, 2) - m(0, 0) - m(1, 1));
        bq = [(m(0, 2) + m(2, 0)) / k, (m(1, 2) + m(2, 1)) / k, 0.25 * k, (m(1, 0) - m(0, 1)) / k];
      }
      const bl = Math.hypot(...bq) || 1;
      bq = bq.map((v) => v / bl);
      const T = qmul(qaxis(0, 1, 0, tw[1]), qmul(qaxis(1, 0, 0, tw[2]), qaxis(0, 0, 1, tw[0])));
      wrench = { bone: hb, q: qmul(bq, qmul(T, [-bq[0], -bq[1], -bq[2], bq[3]])) };
    }
    // Jo, in her own space (she faces +z there).
    const cy = Math.cos(a.yaw);
    const sy = Math.sin(a.yaw);
    const toModel = (p) => [(p[0] - a.x) * cy - (p[2] - a.z) * sy, p[1] - a.y, (p[0] - a.x) * sy + (p[2] - a.z) * cy];
    const toRoom = (p) => [a.x + p[0] * cy + p[2] * sy, a.y + p[1], a.z - p[0] * sy + p[2] * cy];
    const jo = this.joAt ? toModel(this.joAt) : null;
    const world = this.world;
    const from = (b) => {
      const p = LIVE.parents[b];
      const pw = p < 0 ? ROOT : world[p];
      const l = this.local[b];
      const wb = world[b];
      const moved = qrot(pw.q, l.t);
      wb.t[0] = pw.t[0] + moved[0];
      wb.t[1] = pw.t[1] + moved[1];
      wb.t[2] = pw.t[2] + moved[2];
      qmul(pw.q, l.q, wb.q);
    };
    for (let b = 0; b < nBody; b++) {
      // the walk's turn of this bone at this frame, as much of it as she is walking
      for (let i = 0; i < 4; i++) q[i] = D.walk_q[(k * nb + b) * 4 + i];
      let dot = 0;
      for (let i = 0; i < 4; i++) dot += q[i] * D.walk_q[(k2 * nb + b) * 4 + i];
      const s2 = dot < 0 ? -f : f;
      for (let i = 0; i < 4; i++) q[i] = q[i] * (1 - f) + D.walk_q[(k2 * nb + b) * 4 + i] * s2;
      const sign = q[3] < 0 ? -1 : 1;
      q[0] *= w * sign;
      q[1] *= w * sign;
      q[2] *= w * sign;
      q[3] = q[3] * sign * w + (1 - w);
      const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
      for (let i = 0; i < 4; i++) q[i] /= l;
      const rq = [D.rest_q[b * 4], D.rest_q[b * 4 + 1], D.rest_q[b * 4 + 2], D.rest_q[b * 4 + 3]];
      const loc = this.local[b];
      qmul(rq, q, loc.q);
      loc.t[0] = D.rest_t[b * 3];
      loc.t[1] = D.rest_t[b * 3 + 1];
      loc.t[2] = D.rest_t[b * 3 + 2];
      if (b === 0) {
        const p = [0, 0, 0];
        for (let i = 0; i < 3; i++) p[i] = (D.walk_p[k * 3 + i] * (1 - f) + D.walk_p[k2 * 3 + i] * f) * w;
        // (standing, she sways a few millimetres from foot to foot)
        p[0] += 0.004 * Math.sin(t * 0.63) * still;
        const r = qrot(rq, p);
        loc.t[0] += r[0];
        loc.t[1] += r[1];
        loc.t[2] += r[2];
      }
      from(b);
      const e = extra[LIVE.bones[b]];
      if (e) world[b].q = qmul(e, world[b].q);
      if (wrench && b === wrench.bone) world[b].q = qmul(world[b].q, wrench.q);
    }
    const B = this.bone;
    /** A limb put where two-bone reaching says: its three bones (and what hangs on the last) turned and moved. */
    const limb = (b1, b2, b3, to, tail, bend = null) => {
      const root = world[b1].t;
      const mid0 = [...world[b2].t];
      const end0 = [...world[b3].t];
      const l1 = Math.hypot(...sub(mid0, root));
      const l2 = Math.hypot(...sub(end0, mid0));
      const { mid, end } = twoBone(root, to, bend ?? mid0, l1, l2);
      world[b1].q = qmul(turnBetween(norm(sub(mid0, root)), norm(sub(mid, root))), world[b1].q);
      const turn2 = turnBetween(norm(sub(end0, mid0)), norm(sub(end, mid)));
      world[b2].t = mid;
      world[b2].q = qmul(turn2, world[b2].q);
      world[b3].t = end;
      return { turn2, end };
    };
    // `kneel` (Finish it, main.js; 0..1): she is down on him, on her knees, her hips brought down toward
    // Live.KNEEL_HIP over the floor (1: all the way). Her legs are put on the floor below: knees and shins on the
    // boards; `hands` (room points) puts her hands down on him.
    const kn = clamp(this.kneel ?? 0, 0, 1.2);
    if (kn > 0) {
      const hipY = (world[B.thigh_l].t[1] + world[B.thigh_r].t[1]) / 2;
      const by = kn * Math.max(0, hipY - Live.KNEEL_HIP);
      for (let b = 0; b < nBody; b++) world[b].t[1] -= by;
    }
    if (this.hands) {
      // (each hand to the nearer of the two points on its own side: her left to the one more to her left)
      const pts = this.hands.map(toModel).sort((p, q) => q[0] - p[0]);
      ['l', 'r'].forEach((side, i) => {
        const [b1, b2, b3] = [B[`upperarm_${side}`], B[`lowerarm_${side}`], B[`hand_${side}`]];
        const { turn2 } = limb(b1, b2, b3, pts[i], null);
        world[b3].q = qmul(turn2, world[b3].q);
      });
    }
    // Her arm to him, when he is within reach: the arm on his side, raised along the line from her shoulder to
    // his head, a little short of straight. As far as the move has got (it draws back a little first).
    if (jo && Math.abs(reach) > 1e-3 && !this.hands) {
      const side = jo[0] >= 0 ? 'l' : 'r';
      const [b1, b2, b3] = [B[`upperarm_${side}`], B[`lowerarm_${side}`], B[`hand_${side}`]];
      const shoulder = world[b1].t;
      const wrist = [...world[b3].t];
      const arm = Math.hypot(...sub(world[b2].t, shoulder)) + Math.hypot(...sub(wrist, world[b2].t));
      const aim = norm(sub([jo[0], jo[1] - 0.12, jo[2]], shoulder));
      const want = [shoulder[0] + aim[0] * arm * 0.94, shoulder[1] + aim[1] * arm * 0.94, shoulder[2] + aim[2] * arm * 0.94];
      const { turn2 } = limb(b1, b2, b3, mix3(wrist, want, reach), null);
      // (her hand goes with her forearm, and opens toward him as it comes up)
      world[b3].q = qmul(turn2, world[b3].q);
    }
    if (sp) this.scareLimbs(sp, world, limb, jo);

    // Her feet: both on the floor, at every hold, under where her legs have them (a stride caught mid-step is
    // put down: both feet flat, her hips brought down to them). While she holds nothing of her moves, so
    // neither foot does. In the two or three frames of a jump they go with her.
    const rest = 0.07;
    let drop = 0;
    const want = [null, null];
    ['l', 'r'].forEach((side, i) => {
      const ankle = toRoom(world[B[`foot_${side}`]].t);
      want[i] = toModel([ankle[0], a.y + rest, ankle[2]]);
      const hip = world[B[`thigh_${side}`]].t;
      const leg = Math.hypot(...sub(world[B[`calf_${side}`]].t, hip)) + Math.hypot(...sub(world[B[`foot_${side}`]].t, world[B[`calf_${side}`]].t));
      const far = Math.hypot(...sub(want[i], hip));
      if (far > leg * 0.998) drop = Math.max(drop, Math.min(0.12, (far - leg * 0.998) * 1.15));
    });
    if (sp) drop = this.scareFeet(sp, world, want, drop);
    if (drop > 0) for (let b = 0; b < nBody; b++) world[b].t[1] -= drop;
    ['l', 'r'].forEach((side, i) => {
      const [b1, b2, b3, b4] = [B[`thigh_${side}`], B[`calf_${side}`], B[`foot_${side}`], B[`ball_${side}`]];
      const knee = world[b2].t;
      // (down on him, `kneel`: her hips low enough, her knee is on the boards a little before her hip and out to
      // its side, her shin flat on the boards behind it, her foot at its end; else crouched, her feet down)
      const hip = world[b1].t;
      const l1 = Math.hypot(...sub(knee, hip));
      const l2 = Math.hypot(...sub(world[b3].t, knee));
      const kneeY = Live.KNEE_FLOOR;
      const spread = (i ? -1 : 1) * Live.KNEEL_SPREAD;
      const reach2 = l1 * l1 - (hip[1] - kneeY) ** 2 - spread * spread;
      if (kn > 0 && reach2 > 0.0025) {
        const k = [hip[0] + spread, kneeY, hip[2] + Math.sqrt(reach2)];
        const back = Math.sqrt(Math.max(0, l2 * l2 - (kneeY - Live.SHIN_FOOT) ** 2));
        const { turn2 } = limb(b1, b2, b3, [k[0], Live.SHIN_FOOT, k[2] - back], null, k);
        // (her foot goes with her shin, and lies along the boards behind it, its top down: as a kneeling foot does)
        world[b3].q = qmul(qaxis(1, 0, 0, Math.PI / 2), qmul(turn2, world[b3].q));
        for (let e = 0; e < 4; e++) this.local[b4].q[e] = D.rest_q[b4 * 4 + e];
        from(b4);
        this.feet[i] = toRoom(world[b3].t);
        return;
      }
      limb(b1, b2, b3, want[i], null, kn > 0 ? [knee[0], knee[1], knee[2] + Live.KNEEL_BEND] : sp?.knee?.[i] ?? null);
      // (flat on the boards, whatever the stride had it doing: as it lies when she stands, turned the way it points)
      const lies = qrot(world[b3].q, [0, 1, 0]);
      const flat = this.restFoot[i];
      world[b3].q = qmul(qaxis(0, 1, 0, Math.atan2(lies[0], lies[2]) - Math.atan2(flat.dir[0], flat.dir[2])), flat.q);
      // (the scare's hang: her toes pointed down, about the foot's own side-to-side)
      if (sp?.toe) world[b3].q = qmul(qaxis(Math.cos(Math.atan2(lies[0], lies[2])), 0, -Math.sin(Math.atan2(lies[0], lies[2])), sp.toe), world[b3].q);
      // (and her toes with it: as they lie when she stands, not as the stride had them bent)
      for (let e = 0; e < 4; e++) this.local[b4].q[e] = D.rest_q[b4 * 4 + e];
      from(b4);
      this.feet[i] = toRoom(world[b3].t);
    });

    // Ease between the crouch and planted shins before skinning the gown.
    this.finishLegs?.(dt);
    // In flight release each ankle from its floor constraint. The legs
    // trail the pelvis at slightly different heights, toes pointed back.
    if (this.finishDive > 0) {
      const u=this.finishDive;
      for (const [i,side] of ['l','r'].entries()) {
        const [thigh,calf,foot,ball]=[B['thigh_'+side],B['calf_'+side],B['foot_'+side],B['ball_'+side]];
        const [x,y,z]=world[thigh].t, sign=i?-1:1;
        const trail=this.finishTrail+.056*sign;
        const ankle=mix3(world[foot].t,[x+.04*sign,y+trail,z-.63+.15*this.finishTrail+.018*sign],u);
        const hint=mix3(world[calf].t,[x+.07*sign,y-.35,z-.26],u);
        const {turn2}=limb(thigh,calf,foot,ankle,null,hint);
        world[foot].q=qmul(qaxis(1,0,0,1.12*u),qmul(turn2,world[foot].q));
        from(ball);
        this.feet[i]=toRoom(world[foot].t);
      }
    }
    // (for Finish it's check: her lowest joint and her hips, over the boards, in the room)
    if (kn > 0 || this.hands) {
      let lowest = Infinity;
      for (let b = 0; b < nBody; b++) lowest = Math.min(lowest, world[b].t[1]);
      this.grounded = { lowest: lowest + a.y, pelvis: world[B.pelvis].t[1] + a.y, root: a.y, floor: this.floor.height(a.x, a.z), knees: [world[B.calf_l].t[1] + a.y, world[B.calf_r].t[1] + a.y], hands: [world[B.hand_l].t[1] + a.y, world[B.hand_r].t[1] + a.y] };
    } else this.grounded = null;
    // Skin: for each bone of her body, world times inverse bind (3 x 4, row by row), as a matrix's columns.
    const out = this.boneData;
    const I = D.inv_bind;
    for (let b = 0; b < nBody; b++) {
      const wb = world[b];
      const [x, y, z, ww] = wb.q;
      const R = [1 - 2 * (y * y + z * z), 2 * (x * y - z * ww), 2 * (x * z + y * ww), 2 * (x * y + z * ww), 1 - 2 * (x * x + z * z), 2 * (y * z - x * ww), 2 * (x * z - y * ww), 2 * (y * z + x * ww), 1 - 2 * (x * x + y * y)];
      const o = b * 12;
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 3; r++) out[b * 16 + c * 4 + r] = R[r * 3] * I[o + c] + R[r * 3 + 1] * I[o + 4 + c] + R[r * 3 + 2] * I[o + 8 + c] + (c === 3 ? wb.t[r] : 0);
        out[b * 16 + c * 4 + 3] = c === 3 ? 1 : 0;
      }
    }

    // Her gown: eight chains of three bones hung from her hips. Each joint is a weight on a thread: it keeps
    // going as it went, falls, is held at its bone's length from the joint above, is drawn back toward where
    // it hangs when she stands, and is pushed out of her legs' way. Then each bone is aimed down its thread.
    const K = LIVE.skirt;
    const S = this.skirt;
    const hipsAt = (p) => [out[0] * p[0] + out[4] * p[1] + out[8] * p[2] + out[12], out[1] * p[0] + out[5] * p[1] + out[9] * p[2] + out[13], out[2] * p[0] + out[6] * p[1] + out[10] * p[2] + out[14]];
    // A jump takes her gown and her hair most of the way with it at once (or a jump of a metre would leave the
    // gown a metre behind and wind it round her): what is left over is theirs to swing out and settle.
    {
      const mx = a.x - this.was.x;
      const mz = a.z - this.was.z;
      const far = Math.hypot(mx, mz);
      const turn = angleTo(this.was.yaw, a.yaw);
      this.fabricStep(dt, mx, mz, turn, cy, sy);
      if (S.set && dt > 0 && (far > 0.03 || Math.abs(turn) > 0.12)) {
        const keep = far > 0.03 ? 1 - 0.03 / far : 0;
        const ang = Math.abs(turn) > 0.12 ? turn * (1 - 0.12 / Math.abs(turn)) : 0;
        const c = Math.cos(ang);
        const sn = Math.sin(ang);
        for (const arr of [S.p, S.was]) {
          for (let i = 0; i < arr.length; i += 3) {
            // (about where she was, then along with her)
            const rx = arr[i] - this.was.x;
            const rz = arr[i + 2] - this.was.z;
            arr[i] = this.was.x + rx * c + rz * sn + mx * keep;
            arr[i + 2] = this.was.z - rx * sn + rz * c + mz * keep;
          }
        }
        // her hair: thrown back against the way she went, and round against the way she turned
        const kick = Math.min(0.1, far * 0.3);
        if (far > 1e-4) {
          this.lagHair.p[0] = clamp(this.lagHair.p[0] - (mx / far) * kick, -0.11, 0.11);
          this.lagHair.p[2] = clamp(this.lagHair.p[2] - (mz / far) * kick, -0.11, 0.11);
        }
        this.lagHair.p[0] = clamp(this.lagHair.p[0] + Math.cos(a.yaw) * clamp(turn, -1, 1) * 0.05, -0.11, 0.11);
        this.lagHair.p[2] = clamp(this.lagHair.p[2] - Math.sin(a.yaw) * clamp(turn, -1, 1) * 0.05, -0.11, 0.11);
      }
      this.was = { x: a.x, z: a.z, yaw: a.yaw };
    }
    // (When she is put somewhere, as for a still, the chains hang, and are then let settle against her legs.)
    const fresh = !S.set || dt <= 0;
    const steps = fresh ? 24 : Math.max(1, Math.ceil(dt / 0.009));
    const h = fresh ? 0.011 : dt / steps;
    const tops = [];
    const hangs = [];
    for (let c = 0; c < K.chains; c++) {
      tops.push(toRoom(hipsAt(K.joints[c][0])));
      hangs.push([1, 2, 3].map((j) => toRoom(hipsAt(K.joints[c][j]))));
      if (fresh) for (let j = 0; j < K.bones; j++) for (let e = 0; e < 3; e++) S.p[(c * K.bones + j) * 3 + e] = S.was[(c * K.bones + j) * 3 + e] = hangs[c][j][e];
    }
    const held = (c, j) => {
      // a joint is its bone's length from the joint above
      const at = (c * K.bones + j) * 3;
      const up = j === 0 ? tops[c] : [S.p[at - 3], S.p[at - 2], S.p[at - 1]];
      const len = Math.hypot(...sub(K.joints[c][j + 1], K.joints[c][j]));
      const line = [S.p[at] - up[0], S.p[at + 1] - up[1], S.p[at + 2] - up[2]];
      const far = Math.hypot(line[0], line[1], line[2]) || 1e-6;
      for (let e = 0; e < 3; e++) S.p[at + e] = up[e] + (line[e] / far) * len;
      // (never turned up over the joint above it, against the way it hangs: her hips dropped to the boards and
      // snapped back up (the glass's knees leave, Finish it) left the gown turned up inside her like an umbrella
      // blown out, a resting place of its own (each pull toward where it hangs only shortened the line, and this
      // gave the length back): her dress short and her legs bare for good. Such a joint is put back where it hangs.)
      const from = j === 0 ? tops[c] : hangs[c][j - 1];
      const way = sub(hangs[c][j], from);
      const wl = Math.hypot(way[0], way[1], way[2]) || 1e-6;
      if ((line[0] * way[0] + line[1] * way[1] + line[2] * way[2]) / (far * wl) < Live.GOWN_TURNED) {
        for (let e = 0; e < 3; e++) S.p[at + e] = S.was[at + e] = up[e] + (way[e] / wl) * len;
      }
      if (S.p[at + 1] < a.y + 0.035) S.p[at + 1] = a.y + 0.035;
    };
    // Her legs push her gown out, each chain along its own way out from her middle and no other way: the
    // cloth before a knee goes forward with it, the cloth behind a heel goes back. (Pushed straight away from
    // a leg's own line, the chain between her legs was squeezed through to the other side and the gown wound
    // itself into a rope.)
    const middle = toRoom(hipsAt([0, 0.8, 0]));
    const limbs = ['l', 'r'].map((side) => [toRoom(world[B[`thigh_${side}`]].t), toRoom(world[B[`calf_${side}`]].t), toRoom(world[B[`foot_${side}`]].t)]);
    const ways = K.joints.map((chain) => {
      const l = Math.hypot(chain[1][0], chain[1][2]) || 1;
      const m = [chain[1][0] / l, chain[1][2] / l];
      return [m[0] * cy + m[1] * sy, -m[0] * sy + m[1] * cy];
    });
    const offLegs = (at, c) => {
      const u = ways[c];
      const y = S.p[at + 1];
      let need = -1e9;
      for (const [hip, knee, ankle] of limbs) {
        const [p0, p1] = y > knee[1] ? [hip, knee] : [knee, ankle];
        const tt = clamp((p0[1] - y) / Math.max(1e-4, p0[1] - p1[1]), 0, 1);
        need = Math.max(need, (p0[0] + (p1[0] - p0[0]) * tt - middle[0]) * u[0] + (p0[2] + (p1[2] - p0[2]) * tt - middle[2]) * u[1] + Live.GOWN_OFF_LEG);
      }
      const have = (S.p[at] - middle[0]) * u[0] + (S.p[at + 2] - middle[2]) * u[1];
      if (have < need) {
        S.p[at] += u[0] * (need - have);
        S.p[at + 2] += u[1] * (need - have);
      }
    };
    for (let n = 0; n < steps; n++) {
      for (let c = 0; c < K.chains; c++) {
        for (let j = 0; j < K.bones; j++) {
          const at = (c * K.bones + j) * 3;
          const p = [S.p[at], S.p[at + 1], S.p[at + 2]];
          const keep = Math.exp(-h * 4.5);
          const pull = 1 - Math.exp(-h * (9 - j * 2.2));
          for (let e = 0; e < 3; e++) {
            const v = (p[e] - S.was[at + e]) * keep;
            S.was[at + e] = p[e];
            p[e] += v + (hangs[c][j][e] - p[e]) * pull;
          }
          // The simulation stays in floor coordinates when the figure is
          // hung from the ceiling. Reverse the pull, keeping the leg constraints.
          p[1] += (this.ceiling ? 3.0 : -3.0) * h * h;
          S.p[at] = p[0];
          S.p[at + 1] = p[1];
          S.p[at + 2] = p[2];
          held(c, j);
          offLegs(at, c);
        }
      }
      // It is one cloth: a joint pushed out takes the joints beside it some of the way (no chain is farther from
      // the next, at the same height, than the cloth between them is wide).
      for (let pass = 0; pass < 3; pass++) {
        for (let j = 0; j < K.bones; j++) {
          for (let c = 0; c < K.chains; c++) {
            const c2 = (c + 1) % K.chains;
            const a1 = (c * K.bones + j) * 3;
            const a2 = (c2 * K.bones + j) * 3;
            const wide = Math.hypot(...sub(K.joints[c][j + 1], K.joints[c2][j + 1]));
            const line = [S.p[a2] - S.p[a1], S.p[a2 + 1] - S.p[a1 + 1], S.p[a2 + 2] - S.p[a1 + 2]];
            const far = Math.hypot(line[0], line[1], line[2]) || 1e-6;
            const over = far > wide * 1.05 ? far - wide * 1.05 : 0;
            if (over) {
              for (let e = 0; e < 3; e++) {
                S.p[a1 + e] += (line[e] / far) * over * 0.5;
                S.p[a2 + e] -= (line[e] / far) * over * 0.5;
              }
            }
          }
        }
        for (let c = 0; c < K.chains; c++) {
          for (let j = 0; j < K.bones; j++) {
            held(c, j);
            // (and last of all, whatever else pulls at it: no joint of her gown is inside a leg)
            offLegs((c * K.bones + j) * 3, c);
          }
        }
      }
    }
    for (let c = 0; c < K.chains; c++) {
      const joints = K.joints[c];
      const o = c * K.bones * 3;
      // The bones: each from the joint above to its own. A bone here does not turn what hangs on it, it leans
      // it: every point keeps its place across the gown and goes with the thread by how far down the bone it is.
      // (Turned bones, each about its own joint on the ring, pulled the cloth between two chains apart whenever
      // the whole gown swung one way.) A thread keeps its length, so the cloth along it does.
      let head = hipsAt(joints[0]);
      for (let j = 0; j < K.bones; j++) {
        const at = o + j * 3;
        const tail = toModel([S.p[at], S.p[at + 1], S.p[at + 2]]);
        // The airborne train curves around her trailing legs. Keep the
        // waist fixed and hand the hem back to gravity before contact.
        if (this.finishDive > 0) {
          const u=this.finishDive, k=(j+1)/K.bones;
          const [x,,z]=joints[j+1];
          const lift=this.finishAir*k;
          tail[0]+=u*(x*(1+.2*k)-tail[0]);
          tail[1]+=u*(world[B.pelvis].t[1]-.21*Math.sin(Math.PI*k)-z+.04*lift+this.finishTrail*k-tail[1]);
          tail[2]+=u*(-.53*k+.14*z-.028*lift-tail[2]);
        }
        const r0 = joints[j];
        const hung = sub(joints[j + 1], r0);
        const len2 = hung[0] * hung[0] + hung[1] * hung[1] + hung[2] * hung[2];
        const lean = sub(sub(tail, head), hung);
        const b = K.first + c * K.bones + j;
        for (let r = 0; r < 3; r++) {
          for (let cc = 0; cc < 3; cc++) out[b * 16 + cc * 4 + r] = (r === cc ? 1 : 0) + (lean[r] * hung[cc]) / len2;
          const along = (hung[0] * r0[0] + hung[1] * r0[1] + hung[2] * r0[2]) / len2;
          out[b * 16 + 12 + r] = head[r] - r0[r] - lean[r] * along;
        }
        out[b * 16 + 3] = out[b * 16 + 7] = out[b * 16 + 11] = 0;
        out[b * 16 + 15] = 1;
        head = tail;
      }
    }
    S.set = true;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.bones);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, nb, gl.RGBA, gl.FLOAT, this.boneData);
  }

  // Follow a point on the moving hairline. This catches a sudden tilt or
  // twist even when the feet never move. Lag from a change of position is
  // already carried by lagHair, so this spring only takes head motion.
  fabricStep(dt, mx, mz, turn, cy, sy) {
    const L = this.locks, G = this.lagGown;
    const b = this.bone.head * 16;
    const m = this.boneData;
    const x = m[b + 4] * 1.48 + m[b + 8] * .10 + m[b + 12];
    const z = m[b + 6] * 1.48 + m[b + 10] * .10 + m[b + 14];
    const dx = x - L.x, dz = z - L.z;
    L.x = x;
    L.z = z;
    if (this.quietFabric?.matches) {
      L.p.fill(0);
      L.v.fill(0);
      G.p.fill(0);
      G.v.fill(0);
      return;
    }
    // At the glass a millimetre can occupy several pixels.
    const near = clamp(this.out / 2.2, 0, 1);
    G.p[1] = 1 - 0.52 * near;
    L.p[3] = this.time;
    if (!this.skirt.set || dt <= 0) return;
    L.p[0] = clamp(L.p[0] - (dx * cy + dz * sy) * .28, -.034, .034);
    L.p[1] = clamp(L.p[1] - (dz * cy - dx * sy) * .28, -.034, .034);
    L.p[2] = clamp(L.p[2] - turn * .21, -.16, .16);
    G.p[0] = clamp(G.p[0] - mx * .09, -.013, .013);
    G.p[2] = clamp(G.p[2] - mz * .09, -.013, .013);
    // The hem is heavier. Both springs coast after a stop. A small fixed
    // upper bound on the integration step keeps dropped frames stable.
    const steps = Math.ceil(dt / .008), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      for (let e = 0; e < 3; e++) {
        L.v[e] -= (114 * L.p[e] + 9 * L.v[e]) * h;
        L.p[e] += L.v[e] * h;
        if (e === 1) continue;
        G.v[e] -= (55 * G.p[e] + 6.5 * G.v[e]) * h;
        G.p[e] += G.v[e] * h;
      }
    }
  }

  fabricUniforms(pr) {
    this.gl.uniform3fv(pr.u.uLagGown, this.lagGown.p);
    this.gl.uniform4fv(pr.u.uLoose, this.locks.p);
    this.gl.uniform1f(pr.u.uCrown, LIVE.height);
  }

  /**
   * Her hair's parting on its way to `hairPart`: each of three springs chases it (her quick locks, the middling, the
   * slow), goes past it and settles; it falls shut without going past. By the time it is given, never by the clock.
   * A sudden opening whips her hair back as well (`hairWhip`).
   */
  partStep(dt) {
    const P = this.parting;
    const to = Number.isFinite(this.hairPart) ? clamp(this.hairPart, 0, 1) : 0;
    if (!(dt > 0)) return;
    if (to - P.was > 3 * dt) this.hairWhip(to - P.was);
    P.was = to;
    P.t = (P.t ?? 0) + dt;
    // (held open, her hair is not still: it sways a little as it hangs)
    if (to > 0) {
      this.lagHair.v[0] += Math.sin(P.t * 1.3) * to * Live.PART_SWAY * dt;
      this.lagHair.v[2] += Math.sin(P.t * 0.9 + 1) * 0.7 * to * Live.PART_SWAY * dt;
    }
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    let still = to === 0;
    for (let e = 0; e < 3; e++) {
      const [w, z] = Live.PART_SPRING[e];
      for (let i = 0; i < n; i++) {
        const damp = to < P.p[e] ? Math.max(z, 0.8) : z;
        P.v[e] += (w * w * (to - P.p[e]) - 2 * damp * w * P.v[e]) * h;
        P.p[e] += P.v[e] * h;
      }
      if (Math.abs(P.p[e]) > 0.002 || Math.abs(P.v[e]) > 0.02) still = false;
    }
    // (shut is shut: her hair is then exactly as it is without any of this)
    if (still) P.p = [0, 0, 0], (P.v = [0, 0, 0]);
  }
  /** Her hair's parting put where `hairPart` says, settled (for a held moment, and when she is put somewhere). */
  partSettle() {
    const to = Number.isFinite(this.hairPart) ? clamp(this.hairPart, 0, 1) : 0;
    this.parting = { p: [to, to, to], v: [0, 0, 0], was: to, t: this.parting?.t ?? 0 };
  }
  /** A kick to her hair, back from the way she faces (1: as a full parting throws it): it swings and hangs again. */
  hairWhip(strength = 1) {
    const k = Live.PART_WHIP * strength;
    this.lagHair.v[0] -= Math.sin(this.at.yaw) * k;
    this.lagHair.v[2] -= Math.cos(this.at.yaw) * k;
  }
  // Fit one arm on the front copy only, after copying from the untouched
  // rig. Each delta rotates about its joint. Carry the elbow and wrist on
  // their parent's turn so even a partial reach keeps both bone lengths.
  leadArm(from, {side, amount, angle}) {
    const upper = this.bone['upperarm_' + side];
    const lower = this.bone['lowerarm_' + side];
    const hand = this.bone['hand_' + side];
    const shoulder = from.world[upper].t;
    const elbow = from.world[lower].t;
    const wrist = from.world[hand].t;
    const u = sub(elbow, shoulder), f = sub(wrist, elbow);
    const sign = side === 'l' ? 1 : -1;
    const to = [shoulder[0] + .11 * sign, shoulder[1] - .266 * Math.cos(angle), shoulder[2] + .266 * Math.sin(angle)];
    const pole = [shoulder[0] + .18 * sign, shoulder[1] - .19, shoulder[2] - .09];
    const {mid, end} = twoBone(shoulder, to, pole, Math.hypot(...u), Math.hypot(...f));
    const armTurn = turnBetween(norm(u), norm(sub(mid, shoulder)));
    const carry = (parent, old, target) => qmul(turnBetween(norm(qrot(parent, old)), norm(target)), parent);
    const elbowTurn = carry(armTurn, f, sub(end, mid));
    const m = this.boneData, b = 16 * hand;
    const handTurn = carry(elbowTurn, [-m[b+4], -m[b+5], -m[b+6]], [0, -Math.cos(angle - .46), Math.sin(angle - .46)]);
    const apply = (bone, delta, pivot, at, next) => {
      const t = delta[3] < 0 ? -amount : amount;
      const q = [delta[0]*t, delta[1]*t, delta[2]*t, 1 - amount + delta[3]*t];
      const len = Math.hypot(...q);
      for (let i = 0; i < 4; i++) q[i] /= len;
      const offset = sub(at, qrot(q, pivot));
      for (let j = 16 * bone; j < 16 * (bone+1); j += 4) {
        const col = qrot(q, [m[j], m[j+1], m[j+2]]);
        for (let i = 0; i < 3; i++) m[j+i] = col[i] + offset[i] * m[j+3];
      }
      if (next) return qrot(q, sub(next, pivot)).map((v, i) => at[i] + v);
    };
    const movedElbow = apply(upper, armTurn, shoulder, shoulder, elbow);
    const movedWrist = apply(lower, elbowTurn, elbow, movedElbow, wrist);
    apply(hand, handTurn, wrist, movedWrist);
  }
  /** As another of her is at this moment (front.js draws her a second time, on its own canvas): where, and how she is posed. */
  mirror(from, lead = null) {
    this.hairPart = from.hairPart;
    this.parting.p = [...from.parting.p];
    this.parting.t = from.parting.t;
    Object.assign(this.at, from.at);
    this.stare = from.stare;
    this.lunge = from.lunge;
    this.boneData.set(from.boneData);
    if (lead) this.leadArm(from, lead);
    this.lagHair.p = [...from.lagHair.p];
    this.locks.p.set(from.locks.p);
    for (let i = 0; i < 3; i++) this.lagGown.p[i] = from.lagGown.p[i];
    this.feet = from.feet.map((f) => [...f]);
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.bones);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, this.nb, gl.RGBA, gl.FLOAT, this.boneData);
  }
  /** How far out of the room's open side she is seen (metres past where its floor ends; under 0: in the room). */
  get out() {
    return this.at.z - this.floor.end;
  }
  /** Is she past where the room's own floor is walked on? (From there on front.js draws her.) */
  get outside() {
    return this.at.z > this.floor.inside + 0.005;
  }
  /** Is she drawn by front.js at this moment, and not here? (Out there, or brought through its lens: `lunge`.) */
  get fronted() {
    return !!this.twinned && (this.outside || (this.lunge ?? 0) > 0);
  }
  /** How far `stare` has her turned to the camera, 0..1: all of the turn is in a narrow part of it (a snap). */
  get staring() {
    return smooth(this.stare ?? 0, 0.12, 0.5);
  }

  /**
   * Numbers, as she walks a straight line for a few seconds (sixty steps a second, no drawing): the most any
   * edge of her gown below the waist is stretched (against its length as she stands), how fast a foot that is
   * down moves over the floor, and how far under the floor any point of her goes.
   */
  measure(seconds = 4.5, walk = true) {
    const D = this.data;
    const { lo, hi } = LIVE.box;
    const n = D.pos.length / 3;
    const rest = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) rest[i] = lo[i % 3] + (D.pos[i] / 65535) * (hi[i % 3] - lo[i % 3]);
    const skirt = new Uint8Array(n);
    for (let i = 0; i < n; i++) skirt[i] = D.shade[i * 2 + 1] === 2 && rest[i * 3 + 1] < 0.84 && rest[i * 3 + 1] > 0.1 ? 1 : 0;
    const seen = new Set();
    const edges = [];
    for (let t = 0; t < D.index.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = D.index[t + k];
        const b = D.index[t + ((k + 1) % 3)];
        if (!skirt[a] || !skirt[b]) continue;
        const key = a < b ? a * 65536 + b : b * 65536 + a;
        if (seen.has(key)) continue;
        seen.add(key);
        const l = Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
        if (l > 0.004) edges.push([a, b, l]);
      }
    }
    const now = new Float32Array(n * 3);
    const skin = () => {
      const B = this.boneData;
      for (let i = 0; i < n; i++) {
        let x = 0;
        let y = 0;
        let z = 0;
        const px = rest[i * 3];
        const py = rest[i * 3 + 1];
        const pz = rest[i * 3 + 2];
        for (let k = 0; k < 4; k++) {
          const w = D.weights[i * 4 + k] / 255;
          if (!w) continue;
          const o = D.joints[i * 4 + k] * 16;
          x += w * (B[o] * px + B[o + 4] * py + B[o + 8] * pz + B[o + 12]);
          y += w * (B[o + 1] * px + B[o + 5] * py + B[o + 9] * pz + B[o + 13]);
          z += w * (B[o + 2] * px + B[o + 6] * py + B[o + 10] * pz + B[o + 14]);
        }
        now[i * 3] = x;
        now[i * 3 + 1] = y;
        now[i * 3 + 2] = z;
      }
    };
    const was = { ...this.at };
    this.place({ x: 1.25, z: 3.92, yaw: Math.PI / 2, walked: 0 });
    if (walk) this.steer(1, 0);
    const dt = 1 / 60;
    let most = 0;
    let under = 0;
    const edgeMost = new Float32Array(edges.length).fill(1);
    const slips = [];
    let prev = null;
    for (let f = 0; f < seconds * 60; f++) {
      this.step(dt);
      if (f < 100 || (walk && this.at.speed < LIVE.walk.speed * 0.8)) {
        prev = null;
        continue;
      }
      skin();
      for (let e = 0; e < edges.length; e++) {
        const [a, b, l] = edges[e];
        const d = Math.hypot(now[a * 3] - now[b * 3], now[a * 3 + 1] - now[b * 3 + 1], now[a * 3 + 2] - now[b * 3 + 2]) / l;
        if (d > edgeMost[e]) edgeMost[e] = d;
      }
      // (as the page draws her: a point of her gown that would be under the boards lies on them)
      for (let i = 0; i < n; i++) under = Math.min(under, (D.shade[i * 2 + 1] === 2 ? Math.max(now[i * 3 + 1], 0.006) : now[i * 3 + 1]));
      const feet = this.feet.map((p) => [...p]);
      if (prev) {
        const low = feet[0][1] < feet[1][1] ? 0 : 1;
        if (feet[1 - low][1] - feet[low][1] > 0.012 && prev[1 - low][1] - prev[low][1] > 0.012) slips.push(Math.hypot(feet[low][0] - prev[low][0], feet[low][2] - prev[low][2]) / dt);
      }
      prev = feet;
    }
    this.steer(0, 0);
    this.place(was);
    slips.sort((a, b) => a - b);
    const r = (v) => Math.round(v * 10) / 10;
    const sorted = Float32Array.from(edgeMost).sort();
    most = sorted[sorted.length - 1];
    return {
      edges: edges.length,
      mostStretchPercent: r((most - 1) * 100),
      // (of all her gown's edges, each at its longest in the stride: the one in a hundred that stretches most, and how many go past half as long again)
      ninetyNinthStretchPercent: r((sorted[Math.floor(sorted.length * 0.99)] - 1) * 100),
      medianStretchPercent: r((sorted[sorted.length >> 1] - 1) * 100),
      edgesPastHalfAgain: sorted.filter((v) => v > 1.5).length,
      // (where the stretch is: the mean of each edge's most, by the height of its middle, every ten centimetres up from the floor)
      byHeight: Array.from({ length: 9 }, (_, band) => {
        let sum = 0;
        let count = 0;
        edges.forEach(([a, b], e) => {
          if (Math.floor(((rest[a * 3 + 1] + rest[b * 3 + 1]) / 2) * 10) === band) {
            sum += edgeMost[e] - 1;
            count++;
          }
        });
        return count ? Math.round((sum / count) * 100) : 0;
      }),
      slipCmPerSecond: { median: r((slips[slips.length >> 1] ?? 0) * 100), ninetieth: r((slips[Math.floor(slips.length * 0.9)] ?? 0) * 100), most: r((slips[slips.length - 1] ?? 0) * 100), samples: slips.length },
      deepestUnderTheFloorMm: r(-under * 1000),
    };
  }

  /**
   * Numbers for how she travels now, in bursts: she is sent about the room for a while (across the front, round
   * the couch to the bookcase, steered as the keys steer, to the door, to the television, standing between),
   * sixty steps a second, nothing drawn, her jumps from a seed, so the same every time. What comes back: how
   * long she holds and whether that ever settles into a beat, how far and over how many frames she jumps, how
   * fast she gets across the room, how far her head is thrown with each jump, whether anything of a foot moves
   * while she holds and how high over the boards (or under them) her feet are then, and how her gown and her
   * hair go on moving after a jump and come to rest. `trace`: every frame's joints, in the room, as well.
   */
  measureJumps(seconds = 45, seed = Live.SEED, trace = false) {
    const D = this.data;
    const B = this.bone;
    const G = this.glitch;
    const K = LIVE.skirt;
    const { lo, hi } = LIVE.box;
    const n = D.pos.length / 3;
    // the points of her two feet (those that hang mostly on a foot's two bones), as she is modelled
    const feet = [[], []];
    for (let i = 0; i < n; i++) {
      const w = [0, 0];
      for (let k = 0; k < 4; k++) {
        const j = D.joints[i * 4 + k];
        if (j === B.foot_l || j === B.ball_l) w[0] += D.weights[i * 4 + k];
        if (j === B.foot_r || j === B.ball_r) w[1] += D.weights[i * 4 + k];
      }
      if (w[0] > 128) feet[0].push(i);
      else if (w[1] > 128) feet[1].push(i);
    }
    const restAt = (i, e) => lo[e] + (D.pos[i * 3 + e] / 65535) * (hi[e] - lo[e]);
    /** A point of her as her bones have it now: in her own space (y is its height over the floor she stands on). */
    const skinned = (i) => {
      const M = this.boneData;
      const p = [restAt(i, 0), restAt(i, 1), restAt(i, 2)];
      const out = [0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = D.weights[i * 4 + k] / 255;
        if (!w) continue;
        const o = D.joints[i * 4 + k] * 16;
        for (let e = 0; e < 3; e++) out[e] += w * (M[o + e] * p[0] + M[o + 4 + e] * p[1] + M[o + 8 + e] * p[2] + M[o + 12 + e]);
      }
      return out;
    };
    const inRoom = (p) => {
      const a = this.at;
      const c = Math.cos(a.yaw);
      const s = Math.sin(a.yaw);
      return [a.x + p[0] * c + p[2] * s, a.y + p[1], a.z - p[0] * s + p[2] * c];
    };
    const kept = { at: { ...this.at }, joAt: this.joAt, shown: this.shown };
    this.joAt = null;
    this.shown = false;
    this.steer(0, 0);
    this.place({ x: 4.3, z: 3.9, yaw: -Math.PI / 2, walked: 0, seed, hold: 0.3 });
    // (as low as her soles are when she simply stands: what "on the floor" is for these feet)
    const sole = (f) => Math.min(...feet[f].map((i) => skinned(i)[1]));
    const standing = [sole(0), sole(1)];
    const legs = [['to', 0.9, 3.9], ['stand', 3], ['to', 3.9, 0.95], ['stand', 3], ['keys', -1, 0, 1.3], ['keys', 0, 1, 0.5], ['stand', 2.5], ['to', 4.72, 2.95], ['stand', 4], ['to', 1.0, 1.05], ['stand', 3], ['to', 4.3, 3.9], ['stand', 2]];
    const dt = 1 / 60;
    let leg = -1;
    let legLeft = 0;
    let legFrom = null;
    const trips = [];
    const holds = [];
    const jumps = [];
    const rows = [];
    let prev = null;
    let prevFeet = null;
    let prevHem = null;
    let run = 0;           // frames she has now held
    let since = 1e9;       // frames since she last arrived somewhere
    let lastFar = 0;
    let jumping = null;
    let slip = 0;
    let slipSum = 0;
    let slipN = 0;
    let high = -1e9;
    let deep = 1e9;
    let heldFrames = 0;
    const hem = { first: [0, 0], soon: [0, 0], later: [0, 0], rest: [0, 0] };
    const hair = { first: [0, 0], later: [0, 0] };
    const faceOf = (q) => qrot(q, [0, 0, 1]);
    const angle = (u, v) => Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1));
    let headWas = [...G.head];
    let travelled = 0;
    let travelTime = 0;
    for (let f = 0; f < seconds * 60; f++) {
      // what she is told to do
      const arrived = () => !this.path.length && this.go.speed === 0 && !G.snap && Math.hypot(this.go.x - this.at.x, this.go.z - this.at.z) < 0.02;
      if (leg < 0 || (legs[leg][0] === 'to' ? arrived() : (legLeft -= dt) <= 0)) {
        if (leg >= 0 && legs[leg][0] === 'to') {
          const tr = legFrom;
          trips.push({ from: tr.from, to: [legs[leg][1], legs[leg][2]], metres: tr.metres, seconds: (f - tr.f) / 60 });
        }
        leg = (leg + 1) % legs.length;
        const [what, x, z, t] = legs[leg];
        this.steer(0, 0);
        if (what === 'to') {
          this.walkTo(x, z);
          legFrom = { f, from: [this.at.x, this.at.z], metres: 0 };
        } else if (what === 'keys') {
          this.steer(x, z);
          legLeft = t;
        } else legLeft = x;
      }
      const goWas = [this.go.x, this.go.z];
      const countWas = G.count;
      this.step(dt);
      const went = Math.hypot(this.go.x - goWas[0], this.go.z - goWas[1]);
      if (legs[leg][0] === 'to' && legFrom) legFrom.metres += went;
      const a = this.at;
      const still = !!prev && a.x === prev.x && a.z === prev.z && a.yaw === prev.yaw;
      const moved = prev ? Math.hypot(a.x - prev.x, a.z - prev.z) : 0;
      if (this.moving || moved > 0) travelTime += dt;
      travelled += moved;
      // her feet, every point of them, in the room
      const now = feet.map((list) => list.map((i) => inRoom(skinned(i))));
      const hemNow = [];
      for (let c = 0; c < K.chains; c++) {
        const at = (c * K.bones + K.bones - 1) * 3;
        hemNow.push([this.skirt.p[at], this.skirt.p[at + 1], this.skirt.p[at + 2]]);
      }
      // a jump: begun in this frame, going on, or begun and done in this one frame
      const began = G.count !== countWas && G.last.how !== 'twitch';
      if (began) jumping = { from: prev ?? { x: a.x, z: a.z, yaw: a.yaw }, frames: 0, head: headWas, how: G.last.how };
      if (jumping) jumping.frames++;
      const mid = !!jumping;
      if (jumping && !G.snap) {
        const j = jumping;
        const far = Math.hypot(a.x - j.from.x, a.z - j.from.z);
        jumps.push({ metres: far, frames: j.frames, turn: Math.abs(angleTo(j.from.yaw, a.yaw)), head: angle(faceOf(j.head), faceOf(G.head)), headOff: angle([0, 0, 1], faceOf(G.head)), how: j.how });
        jumping = null;
        headWas = [...G.head];
        holds.push({ frames: 0, kind: G.echo.length ? 'flick' : this.moving ? 'travelling' : 'standing' });
        since = 0;
        lastFar = j.how === 'flick' ? 0 : far;
      }
      if (!mid) {
        if (holds.length) holds[holds.length - 1].frames++;
        run++;
        since++;
        heldFrames++;
        if (prevFeet) {
          // does anything of a foot move while she holds?
          let most = 0;
          for (let s = 0; s < 2; s++) for (let i = 0; i < now[s].length; i++) most = Math.max(most, Math.hypot(now[s][i][0] - prevFeet[s][i][0], now[s][i][1] - prevFeet[s][i][1], now[s][i][2] - prevFeet[s][i][2]));
          slip = Math.max(slip, most);
          slipSum += most;
          slipN++;
        }
        for (let s = 0; s < 2; s++) {
          const y = Math.min(...now[s].map((p) => p[1])) - a.y - standing[s];
          high = Math.max(high, y);
          deep = Math.min(deep, y);
        }
        // her gown's hem and her hair after a jump of some length: still going, and coming to rest
        if (prevHem && lastFar > 0.25) {
          let v = 0;
          for (let c = 0; c < K.chains; c++) v += Math.hypot(hemNow[c][0] - prevHem[c][0], hemNow[c][1] - prevHem[c][1], hemNow[c][2] - prevHem[c][2]) / dt / K.chains;
          const band = since <= 6 ? hem.first : since <= 18 ? hem.soon : since <= 40 ? hem.later : since >= 70 ? hem.rest : null;
          if (band) {
            band[0] += v;
            band[1]++;
          }
          const lag = Math.hypot(...this.lagHair.p);
          const hb = since <= 3 ? hair.first : since >= 30 && since <= 40 ? hair.later : null;
          if (hb) {
            hb[0] += lag;
            hb[1]++;
          }
        }
      } else run = 0;
      if (G.count !== countWas && G.last.how === 'twitch') jumps.push({ metres: 0, frames: 0, turn: 0, head: angle(faceOf(headWas), faceOf(G.head)), headOff: angle([0, 0, 1], faceOf(G.head)), how: 'twitch' }), (headWas = [...G.head]);
      if (trace) {
        const r3 = (p) => p.map((v) => Math.round(v * 1000) / 1000);
        const joint = (name) => r3(inRoom(this.world[B[name]].t));
        rows.push({ t: Math.round((f + 1) * dt * 1000) / 1000, at: r3([a.x, a.z, a.yaw]), still, pelvis: joint('pelvis'), head: joint('head'), face: r3(faceOf(G.head)), hand_l: joint('hand_l'), hand_r: joint('hand_r'), ankle_l: joint('foot_l'), ankle_r: joint('foot_r'), ball_l: joint('ball_l'), ball_r: joint('ball_r'), sole_l: Math.round((Math.min(...now[0].map((p) => p[1])) - a.y - standing[0]) * 10000) / 10000, sole_r: Math.round((Math.min(...now[1].map((p) => p[1])) - a.y - standing[1]) * 10000) / 10000 });
      }
      prev = { x: a.x, z: a.z, yaw: a.yaw };
      prevFeet = now;
      prevHem = hemNow;
    }
    this.steer(0, 0);
    this.joAt = kept.joAt;
    this.shown = kept.shown;
    this.place({ ...kept.at, seed: Live.SEED });
    const r = (v, k = 100) => Math.round(v * k) / k;
    const spread = (list) => {
      const s = [...list].sort((x, y) => x - y);
      return s.length ? { least: r(s[0], 1000), median: r(s[s.length >> 1], 1000), most: r(s[s.length - 1], 1000), mean: r(s.reduce((x, y) => x + y, 0) / s.length, 1000) } : null;
    };
    /** Does a run of numbers come round again? How like the one before each is (1: a beat; 0: none), and the longest run of the same one. */
    const beat = (list) => {
      const m = list.reduce((x, y) => x + y, 0) / Math.max(1, list.length);
      let num = 0;
      let den = 0;
      let same = 1;
      let sameMost = 1;
      for (let i = 0; i < list.length; i++) {
        den += (list[i] - m) ** 2;
        if (i) {
          num += (list[i] - m) * (list[i - 1] - m);
          same = list[i] === list[i - 1] ? same + 1 : 1;
          sameMost = Math.max(sameMost, same);
        }
      }
      return { likeTheOneBefore: r(den ? num / den : 0), longestRunOfOneLength: sameMost, differentLengths: new Set(list).size };
    };
    // (a hold of no frames: the jump after it began in the frame after she arrived)
    const going = holds.filter((h) => h.kind === 'travelling').map((h) => h.frames + 1);
    const stood = holds.filter((h) => h.kind === 'standing').map((h) => h.frames + 1);
    const flicked = holds.filter((h) => h.kind === 'flick').map((h) => h.frames + 1);
    const moves = jumps.filter((j) => j.how === 'go' || j.how === 'stop');
    const stirs = jumps.filter((j) => j.how === 'stir');
    const flicks = jumps.filter((j) => j.how === 'flick');
    const twitches = jumps.filter((j) => j.how === 'twitch');
    const deg = (list) => {
      const s = spread(list);
      return s ? Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.round((v * 180) / Math.PI)])) : null;
    };
    const frames = {};
    for (const j of moves) frames[j.frames] = (frames[j.frames] ?? 0) + 1;
    const mean = (b, k = 1000) => (b[1] ? r((b[0] / b[1]) * 100, k) : null);
    const out = {
      seconds,
      seed,
      holdsWhileTravelling: { count: going.length, seconds: spread(going.map((x) => x / 60)), ...beat(going), frames: going.slice(0, 60) },
      holdsStanding: { count: stood.length, seconds: spread(stood.map((x) => x / 60)), ...beat(stood) },
      framesOutOfTheirTurn: { count: flicks.length / 2, framesEachIsHeld: spread(flicked) },
      jumps: { count: moves.length, metres: spread(moves.map((j) => j.metres)), framesEachTook: frames, bodyTurnDegrees: deg(moves.map((j) => j.turn)) },
      travel: {
        trips: trips.map((t) => ({ from: t.from.map((v) => r(v)), to: t.to, metres: r(t.metres), seconds: r(t.seconds), metresASecond: r(t.metres / t.seconds) })),
        metresASecondOverAllTrips: r(trips.reduce((x, t) => x + t.metres, 0) / Math.max(1e-6, trips.reduce((x, t) => x + t.seconds, 0))),
        theWalkBefore: r(LIVE.walk.speed),
      },
      head: {
        withAJump: { count: moves.length, degreesThrown: deg(moves.map((j) => j.head)), shareThrownOver30: r(moves.filter((j) => j.head > Math.PI / 6).length / Math.max(1, moves.length)) },
        standing: { count: stirs.length, degreesThrown: deg(stirs.map((j) => j.head)) },
        twitches: twitches.length,
        degreesOffStraightAhead: deg(jumps.filter((j) => j.how !== 'flick').map((j) => j.headOff)),
        sharePastWhereANeckStops: r(jumps.filter((j) => j.how !== 'flick' && j.headOff > (80 * Math.PI) / 180).length / Math.max(1, jumps.filter((j) => j.how !== 'flick').length)),
      },
      feetWhileSheHolds: { framesHeld: heldFrames, mostAnyPointOfAFootMovesInAFrameMm: r(slip * 1000, 1000), meanMm: r((slipSum / Math.max(1, slipN)) * 1000, 1000), solesHighestOverTheFloorMm: r(high * 1000), solesDeepestUnderItMm: r(-deep * 1000) },
      gownHemAfterAJumpCmASecond: { firstTenthOfASecond: mean(hem.first), toThreeTenths: mean(hem.soon), toTwoThirds: mean(hem.later), afterMoreThanASecond: mean(hem.rest) },
      hairOffItsRestCm: { rightAfterAJump: mean(hair.first), halfASecondOn: mean(hair.later) },
    };
    if (trace) out.trace = rows;
    return out;
  }

  // A ceiling scare has a temporary world transform. Movement, navigation,
  // the saved floor position and the walking rig continue in floor space.
  get renderAt() { return this.ceiling ?? this.at; }

  placeMatrix() {
    const a = this.renderAt;
    const c = Math.cos(a.yaw);
    const s = Math.sin(a.yaw);
    if (this.ceiling) {
      // Rz(roll) Ry(yaw), a proper rotation shared by skin, hair, face and shadow passes.
      const r = Math.cos(a.roll), t = Math.sin(a.roll);
      return new Float32Array([r*c, t*c, -s, 0, -t, r, 0, 0, r*s, t*s, c, 0, a.x, a.y, a.z, 1]);
    }
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, a.x, a.y, a.z, 1]);
  }

  // ---------------------------------------------------------------- her light
  /** The light from everywhere where she stands: the measured grid read at her place, each group by its weight now. */
  ambient(weights, x = this.renderAt.x, z = this.renderAt.z, into = this.sh) {
    const xs = PROBES.xs;
    const zs = PROBES.zs;
    const nx = xs.length;
    const nz = zs.length;
    const fx = clamp((x - xs[0]) / (xs[1] - xs[0]), 0, nx - 1.001);
    const fz = clamp((z - zs[0]) / (zs[1] - zs[0]), 0, nz - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const C = this.sides;
    const top = PROBES.top / (65535 * 65535);
    const out = into;
    out.fill(0);
    for (let h = 0; h < 5; h++) {
      for (const [jz, jx, wt] of [[iz, ix, (1 - tx) * (1 - tz)], [iz, ix + 1, tx * (1 - tz)], [iz + 1, ix, (1 - tx) * tz], [iz + 1, ix + 1, tx * tz]]) {
        const base = ((h * nz + jz) * nx + jx) * 126;
        for (let g = 0; g < 3; g++) {
          const wg = weights[g];
          for (let k = 0; k < 14; k++) {
            const o = base + (g * 14 + k) * 3;
            const t = (h * 14 + k) * 3;
            // (kept as square roots)
            out[t] += C[o] * C[o] * top * wt * wg[0];
            out[t + 1] += C[o + 1] * C[o + 1] * top * wt * wg[1];
            out[t + 2] += C[o + 2] * C[o + 2] * top * wt * wg[2];
          }
        }
      }
    }
    return out;
  }

  /** How much of the television's straight light the furniture leaves, at five heights, at a place. */
  tvSeen(x = this.renderAt.x, z = this.renderAt.z, into = new Float32Array(5)) {
    const xs = PROBES.xs;
    const zs = PROBES.zs;
    const nx = xs.length;
    const nz = zs.length;
    const fx = clamp((x - xs[0]) / (xs[1] - xs[0]), 0, nx - 1.001);
    const fz = clamp((z - zs[0]) / (zs[1] - zs[0]), 0, nz - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    for (let h = 0; h < 5; h++) {
      const at = (jz, jx) => this.tvSee[(h * nz + jz) * nx + jx] / 255;
      into[h] = at(iz, ix) * (1 - tx) * (1 - tz) + at(iz, ix + 1) * tx * (1 - tz) + at(iz + 1, ix) * (1 - tx) * tz + at(iz + 1, ix + 1) * tx * tz;
    }
    return into;
  }

  /** A light's view of her: a frustum from the light, about her. */
  frameFrom(at, far, centre = [this.renderAt.x, this.renderAt.y + (this.ceiling ? -.78 : .78), this.renderAt.z]) {
    const dist = Math.hypot(centre[0] - at[0], centre[1] - at[1], centre[2] - at[2]);
    const R = 1.02;
    const fov = dist > R * 1.02 ? 2 * Math.asin(R / dist) : 2.9;
    const up = Math.abs(centre[1] - at[1]) > dist * 0.97 ? [0, 0, 1] : [0, 1, 0];
    const near = 0.27;
    const vp = mul4(perspective(Math.min(fov, 2.9), near, dist + far), lookAt(at, centre, up));
    return { vp, dist, fov: Math.min(fov, 2.9) };
  }

  /**
   * Before the room is drawn: the lamp's shadow map about her (the furniture, she, and Jo if he is live), her
   * outline from each light, and, if Jo is live, the lamp's shadow map about him.
   */
  maps(herShown = true, joLive = false, time) {
    if (!this.ready) return;
    const gl = this.gl;
    // (where the lights' straight light is in the room: made once, and again if the room's depth is another)
    this.seenOf(this.pictures.depth16);
    const L = LIVE.lamp.at;
    const T = LIVE.tv.at;
    const J = joLive ? this.jo : null;
    this.lampFrame = this.frameFrom(L, 1.6);
    // (The television is a wide light: its shadow is thrown from a little behind its glass, so that the shadow
    // of someone close to it does not swell to fill the room.)
    this.tvFrame = this.frameFrom([T[0], T[1], T[2] - 0.45], 1.6);
    if (J) J.frame = this.frameFrom(L, 1.6, [J.centre[0], J.centre[1] - 0.1, J.centre[2]]);
    const place = this.placeMatrix();
    const box = LIVE.box;
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.colorMask(true, true, true, true);
    let pr;
    const furniture = (vp) => {
      pr = this.prog.still;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniform3fv(pr.u.uBoxLo, LIVE.occluders.lo);
      gl.uniform3fv(pr.u.uBoxHi, LIVE.occluders.hi);
      gl.bindVertexArray(this.still);
      gl.drawElements(gl.TRIANGLES, this.stillCount, this.stillType, 0);
    };
    const her = (vp) => {
      pr = this.prog.shadow;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniformMatrix4fv(pr.u.uPlace, false, place);
      gl.uniform3fv(pr.u.uBoxLo, box.lo);
      gl.uniform3fv(pr.u.uBoxHi, box.hi);
      gl.uniform3fv(pr.u.uLagHair, this.lagHair.p);
      this.fabricUniforms(pr);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.bones);
      gl.uniform1i(pr.u.uBones, 0);
      if (pr.u.uDQ) gl.uniform1f(pr.u.uDQ, 0);
      gl.bindVertexArray(this.body);
      gl.drawElements(gl.TRIANGLES, this.bodyCount, this.bodyType, 0);
    };
    const jo = (vp) => {
      pr = this.prog.shadow;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniformMatrix4fv(pr.u.uPlace, false, IDENTITY);
      gl.uniform3fv(pr.u.uBoxLo, J.meta.box.lo);
      gl.uniform3fv(pr.u.uBoxHi, J.meta.box.hi);
      gl.uniform3f(pr.u.uLagHair, 0, 0, 0);
      gl.uniform3f(pr.u.uLagGown, 0, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, J.bones);
      gl.uniform1i(pr.u.uBones, 0);
      if (pr.u.uDQ) gl.uniform1f(pr.u.uDQ, J.meta.dqs ? 1 : 0);
      for (const part of J.parts) {
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, part.type, 0);
      }
    };
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    for (const [fbo, frame, on] of [[this.shadowFbo, this.lampFrame, herShown], [J?.shadowFbo, J?.frame, !!J]]) {
      if (!on) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, this.mapSize, this.mapSize);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      furniture(frame.vp);
      if (herShown) her(frame.vp);
      if (J) jo(frame.vp);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.castMaps(herShown, time);
  }

  // ---------------------------------------------------------------- the figures' shadows on the room
  /**
   * A light's view of a figure, for the shadow it lays on the room: a cone from the light about the points that
   * bound the figure, half as wide again as the figure (the shadow fades out inside that spare room, so it has
   * no edge where the map ends). `at`: the light; `pts`: points of the room that bound the figure.
   */
  castFrame(at, pts) {
    const ax = [0, 0, 0];
    const dirs = [];
    let d0 = 1e9;
    let d1 = 0;
    for (const p of pts) {
      const v = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
      const d = Math.hypot(v[0], v[1], v[2]) || 1e-6;
      const u = [v[0] / d, v[1] / d, v[2] / d];
      dirs.push(u);
      for (let k = 0; k < 3; k++) ax[k] += u[k];
      d0 = Math.min(d0, d);
      d1 = Math.max(d1, d);
    }
    const al = Math.hypot(ax[0], ax[1], ax[2]);
    const to = al > 1e-4 ? [ax[0] / al, ax[1] / al, ax[2] / al] : [0, -1, 0];
    let cos = 1;
    for (const u of dirs) cos = Math.min(cos, u[0] * to[0] + u[1] * to[1] + u[2] * to[2]);
    // (a figure that all but surrounds the light is not followed all the way round: what is past the window's rim lays no shadow)
    const tan = Math.min(Math.tan(Math.min(Math.acos(clamp(cos, -1, 1)), 1.3)) * Live.CAST_ROOM, 6);
    const up = Math.abs(to[1]) > 0.97 ? [0, 0, 1] : [0, 1, 0];
    const vp = mul4(perspective(2 * Math.atan(tan), 0.03, d1 + 2), lookAt(at, [at[0] + to[0], at[1] + to[1], at[2] + to[2]], up));
    const span = d1 - d0 + 0.3;
    return { vp, at, mid: (d0 + d1) / 2, span, perSlope: this.maskSize / (2 * tan) };
  }

  /** Her outline from the lamp and from the television, for her shadow on the room (the end of `maps`). */
  castMaps(herShown, time) {
    const gl = this.gl;
    const a = this.renderAt;
    // Where her shadow is thrown from. She travels in jumps; a shadow that jumped with her switched a part of
    // the room dark and light again several times a second. It follows her instead: most of the way in a
    // tenth of a second (by the page's own time; put somewhere, or shown, it is there at once).
    const c = this.cast ?? (this.cast = { x: a.x, z: a.z, t: null, shown: false, off: 0 });
    const dt = c.t === null || time === undefined ? 0 : time - c.t;
    c.t = time ?? null;
    if (c.inverted !== !!this.ceiling) {
      c.inverted = !!this.ceiling;
      c.shown = false;
    }
    if (!herShown || !c.shown || !(dt > 0 && dt < 0.2) || !(Live.CAST_EASE > 0)) {
      c.x = a.x;
      c.z = a.z;
      c.up = 1;
    } else if (Math.hypot(a.x - c.x, a.z - c.z) > Live.CAST_FAR) {
      // (too far to follow, a shadow would sweep the room: it is gone, and comes up again where she now is)
      c.x = a.x;
      c.z = a.z;
      c.up = 0;
    } else {
      const k = 1 - Math.exp(-dt / Live.CAST_EASE);
      c.x += (a.x - c.x) * k;
      c.z += (a.z - c.z) * k;
    }
    if (dt > 0) c.up = Math.min(1, (c.up ?? 1) + dt / Live.CAST_UP);
    c.shown = herShown;
    c.off = Math.hypot(a.x - c.x, a.z - c.z);
    // what bounds her: a drum about where she stands, as wide as her arms reach
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const x = c.x + Live.CAST_REACH * Math.cos((i * Math.PI) / 4);
      const z = c.z + Live.CAST_REACH * Math.sin((i * Math.PI) / 4);
      const up = this.ceiling ? -1 : 1;
      pts.push([x, a.y - up * .02, z], [x, a.y + up * (LIVE.height + .1), z]);
    }
    const L = LIVE.lamp.at;
    const T = LIVE.tv.at;
    this.castL = this.castFrame(L, pts);
    // (The television is a wide light: its shadow is thrown from a little behind its glass, so that the shadow
    // of someone close to it does not swell to fill the room.)
    this.castT = this.castFrame([T[0], T[1], T[2] - 0.45], pts);
    const place = this.placeMatrix();
    place[12] = c.x;
    place[14] = c.z;
    const pr = this.prog.cast;
    gl.useProgram(pr.p);
    gl.disable(gl.DEPTH_TEST);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniformMatrix4fv(pr.u.uPlace, false, place);
    gl.uniform3fv(pr.u.uBoxLo, LIVE.box.lo);
    gl.uniform3fv(pr.u.uBoxHi, LIVE.box.hi);
    gl.uniform3fv(pr.u.uLagHair, this.lagHair.p);
    this.fabricUniforms(pr);
    gl.uniform1i(pr.u.uBones, 0);
    if (pr.u.uDQ) gl.uniform1f(pr.u.uDQ, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const [mask, frame] of [[this.lampMask, this.castL], [this.tvMask, this.castT]]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, mask.f);
      gl.viewport(0, 0, this.maskSize, this.maskSize);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (herShown) {
        gl.bindTexture(gl.TEXTURE_2D, this.bones);
        gl.uniformMatrix4fv(pr.u.uVP, false, frame.vp);
        gl.uniform3fv(pr.u.uCastFrom, frame.at);
        gl.uniform2f(pr.u.uCastRange, frame.mid - frame.span / 2, 1 / frame.span);
        gl.bindVertexArray(this.body);
        gl.drawElements(gl.TRIANGLES, this.bodyCount, this.bodyType, 0);
      }
      gl.bindTexture(gl.TEXTURE_2D, mask.t);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * The room's exact depth with, beside it, how much of the lamp's picture is the lamp's straight light at each
   * point, and of the television's (see SEEN_COMMON, above): what a figure's shadow can take away. Made once for
   * each depth the room has (the lamp standing; gone; lying where it fell), when it is first drawn with.
   */
  seenOf(depth) {
    if (!depth || !this.depthSize) return null;
    const made = this.seen ?? (this.seen = new Map());
    const patch = this.depthPatch;
    this.depthPatch = null;
    if (made.has(depth) && !patch) return made.get(depth);
    let out = null;
    try {
      // (What can be seen from the lights is found once, with the first depth: the others differ from it only
      // where the lamp stood and where it lies, and the lamp is out by then.)
      out = this.seenMake(depth, made.size === 0, made.get(depth), patch);
    } catch (e) {
      console.warn('The figures lay no shadows on the room:', e);
    }
    made.set(depth, out);
    return out;
  }
  seenMake(depth, first, existing, patch) {
    const gl = this.gl;
    const [w, h] = this.depthSize;
    const c = LIVE.camera;
    const target = (filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f };
    };
    const K = this.seenKit ?? (this.seenKit = { map: this.shadowTarget(), vis: target(gl.NEAREST), bounce: this.bouncePicture() });
    // Refresh only the changed area of the existing texture after a kick or a reset.
    const out = existing ? { t:existing, f:gl.createFramebuffer() } : target(gl.NEAREST);
    if (existing) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, existing, 0);
    }
    const common = (pr) => {
      gl.useProgram(pr.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, depth);
      gl.uniform1i(pr.u.uDepth16, 0);
      gl.uniform4f(pr.u.uCam, c.x0, c.frameW, c.vTop, c.frameH);
      gl.uniform4f(pr.u.uCam2, Math.cos(c.pitch), Math.sin(c.pitch), c.along, 0);
      gl.uniform4f(pr.u.uD16, LIVE.depth16.near, LIVE.depth16.far, w, h);
      gl.uniform1i(pr.u.uStep, Math.max(2, Math.round(w / 850)));
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    };
    // from where each light is looked: the lamp from eight points of its bulb, in the six ways of a cube; the
    // television from the six points of its screen her light is taken from, into the room
    const looks = [];
    const L = LIVE.lamp.at;
    const WAYS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    if (first) {
      for (let i = 0; i < 8; i++) {
        // (as wide apart as the lamp is a light from below, Live.LAMP_WIDE: where the furniture's own shadows end
        // is as soft in this map as it is in the room's pictures, or her shadow would stop there at a line)
        const r = Live.LAMP_WIDE * 0.33;
        const from = [L[0] + (i & 1 ? r : -r), L[1] + (i & 2 ? r * 0.6 : -r * 0.6), L[2] + (i & 4 ? r : -r)];
        WAYS.forEach((d, face) => {
          const vp = mul4(perspective(2 * Math.atan(1.08), 0.06, 12), lookAt(from, [from[0] + d[0], from[1] + d[1], from[2] + d[2]], d[1] ? [0, 0, 1] : [0, 1, 0]));
          looks.push({ from, vp, face, share: 1 / 8, lamp: true });
        });
      }
      for (let i = 0; i < 6; i++) {
        const from = [this.tvPts[i * 3], this.tvPts[i * 3 + 1], this.tvPts[i * 3 + 2] + 0.02];
        looks.push({ from, vp: mul4(perspective(2.6, 0.05, 12), lookAt(from, [from[0], from[1], from[2] + 1], [0, 1, 0])), face: -1, share: 1 / 6, lamp: false });
      }
      gl.disable(gl.BLEND);
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, K.vis.f);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    for (const look of looks) {
      // the furniture, from there
      gl.bindFramebuffer(gl.FRAMEBUFFER, K.map.f);
      gl.viewport(0, 0, this.mapSize, this.mapSize);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.clearDepth(1);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 3);
      let pr = this.prog.still;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, look.vp);
      gl.uniform3fv(pr.u.uBoxLo, LIVE.occluders.lo);
      gl.uniform3fv(pr.u.uBoxHi, LIVE.occluders.hi);
      gl.bindVertexArray(this.still);
      gl.drawElements(gl.TRIANGLES, this.stillCount, this.stillType, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.disable(gl.DEPTH_TEST);
      // every point of the picture: is it lit from there
      gl.bindFramebuffer(gl.FRAMEBUFFER, K.vis.f);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.colorMask(look.lamp, !look.lamp, false, false);
      pr = this.prog.seenVis;
      common(pr);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, K.map.t);
      gl.uniform1i(pr.u.uMap, 1);
      gl.uniformMatrix4fv(pr.u.uVP, false, look.vp);
      gl.uniform3fv(pr.u.uFrom, look.from);
      gl.uniform3f(pr.u.uK, look.face, 1 / this.mapSize, look.share);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // and how much of each light's picture is its straight light, beside the depth
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
    gl.viewport(0, 0, w, h);
    const pr = this.prog.seenMix;
    common(pr);
    const bindTo = (name, unit, t) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(pr.u[name], unit);
    };
    bindTo('uVis', 1, K.vis.t);
    bindTo('uBounce', 2, K.bounce.t);
    gl.uniform2fv(pr.u.uBounceCut, this.bounceCut ?? Live.BOUNCE_CUT ?? [1, 1]);
    bindTo('uLut', 3, this.lutTex);
    gl.uniform3fv(pr.u.uLampAt, L);
    gl.uniform3fv(pr.u.uTvPts, this.tvPts);
    gl.uniform4f(pr.u.uGrid, PROBES.xs[0], PROBES.zs[0], 1 / (PROBES.xs[1] - PROBES.xs[0]), 1 / (PROBES.zs[1] - PROBES.zs[0]));
    gl.uniform4f(pr.u.uGridN, PROBES.xs.length, PROBES.zs.length, K.bounce.w, K.bounce.h);
    gl.uniform1f(pr.u.uTvK, (PROBES.tv.brightness[1] * PROBES.tv.area) / 6);
    if (existing && patch) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(patch.x, patch.y, patch.width, patch.height);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (existing && patch) gl.disable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(out.f);
    return out.t;
  }
  /**
   * The lamp's and the television's light after a bounce, as it was measured on the grid: for each of six ways a
   * surface can face and each of five heights, a small picture of the room from above (red the lamp's, green the
   * television's), side by side.
   */
  bouncePicture() {
    const gl = this.gl;
    const nx = PROBES.xs.length;
    const nz = PROBES.zs.length;
    const w = nx * 6;
    const h = nz * 5;
    const px = new Float32Array(w * h * 4);
    const top = PROBES.top / (65535 * 65535);
    const C = this.sides;
    for (let hh = 0; hh < 5; hh++) {
      for (let jz = 0; jz < nz; jz++) {
        for (let jx = 0; jx < nx; jx++) {
          const base = ((hh * nz + jz) * nx + jx) * 126;
          for (let side = 0; side < 6; side++) {
            const o = ((hh * nz + jz) * w + side * nx + jx) * 4;
            for (let g = 0; g < 2; g++) {
              // (green of the three colours; kept as square roots)
              const v = C[base + (g * 14 + side) * 3 + 1];
              px[o + g] = v * v * top;
            }
            px[o + 3] = 1;
          }
        }
      }
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, px);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { t, w, h };
  }
  /** How far out of the room she is: 0 on its floor, 1 well off it (her shadow on the room goes as she does). */
  leftRoom() {
    const r = LIVE.nav.room;
    const a = this.at;
    return smooth(Math.max(r.x0 - a.x, a.x - r.x1, r.z0 - a.z, a.z - r.z1, 0), 0.1, 0.8);
  }

  /** What the room's shader is told, so that it takes her shadow. `unit`: the first texture unit that is free. */
  roomUniforms(pr, unit, show) {
    const gl = this.gl;
    const c = LIVE.camera;
    const bind = (name, t) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(pr.u[name], unit++);
    };
    const seen = this.seen?.get(this.pictures.depth16) ?? null;
    bind('uDepth16', seen ?? this.pictures.depth16);
    bind('uHerLamp', this.lampMask.t);
    bind('uHerTv', this.tvMask.t);
    gl.uniform4f(pr.u.uCam, c.x0, c.frameW, c.vTop, c.frameH);
    gl.uniform4f(pr.u.uCam2, Math.cos(c.pitch), Math.sin(c.pitch), c.along, show);
    const size = this.depthSize ?? [1, 1];
    gl.uniform4f(pr.u.uD16, LIVE.depth16.near, LIVE.depth16.far, size[0], size[1]);
    gl.uniform1f(pr.u.uGlassZ, LIVE.tv.at[2]);
    const T = LIVE.tv.at;
    gl.uniform3fv(pr.u.uLampAt, LIVE.lamp.at);
    gl.uniform3f(pr.u.uTvAt, T[0], T[1], T[2] - 0.45);
    gl.uniform3f(pr.u.uWide, Live.LAMP_WIDE, Live.SHADE_WIDE, Live.TV_WIDE);
    if (!this.ready || !this.castL) {
      gl.uniform4f(pr.u.uHerL, 1, 0, 0, 0);
      gl.uniform4f(pr.u.uHerT, 1, 0, 0, 0);
      gl.uniform4f(pr.u.uFoot0, 0, 0, 0, 0);
      gl.uniform4f(pr.u.uFoot1, 0, 0, 0, 0);
      gl.uniform4f(pr.u.uUnder, 0, 0, 0, 0);
      return;
    }
    gl.uniformMatrix4fv(pr.u.uLampVP, false, this.castL.vp);
    gl.uniformMatrix4fv(pr.u.uTvVP, false, this.castT.vp);
    // (Off the room's floor her shadow on the room goes; while it is still on its way after a jump it is fainter.)
    const here = show * (1 - this.leftRoom());
    const thrown = seen ? here * (1 - Live.CAST_DIP * smooth(this.cast.off, 0.04, 0.5)) * (this.cast.up ?? 1) : 0;
    gl.uniform4f(pr.u.uHerL, this.castL.mid, this.castL.span, this.castL.perSlope, Live.LAMP_TAKES * thrown);
    gl.uniform4f(pr.u.uHerT, this.castT.mid, this.castT.span, this.castT.perSlope, Live.TV_TAKES * thrown);
    const foot = (f) => this.ceiling ? 0 : clamp(1 - (f[1] - this.at.y - 0.075) / 0.07, 0, 1) * Live.FOOT_DARK * here;
    gl.uniform4f(pr.u.uFoot0, this.feet[0][0], this.feet[0][1], this.feet[0][2] + 0.04, foot(this.feet[0]));
    gl.uniform4f(pr.u.uFoot1, this.feet[1][0], this.feet[1][1], this.feet[1][2] + 0.04, foot(this.feet[1]));
    gl.uniform4f(pr.u.uUnder, this.at.x, 0, this.at.z, this.ceiling ? 0 : Live.UNDER_DARK * here);
  }

  /** Her layer's buffers: several samples a point (a rendered edge is a soft one), as wide as the picture is drawn. */
  /** For a check only (Live.SPLIT): the layer as drawn in the split's flat colours, its points counted. */
  countSplit(layer) {
    const gl = this.gl;
    const n = layer.w * layer.h;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.one);
    let px;
    let one = 1;
    if (this.float) {
      px = this.splitBuf?.length === n * 4 && this.splitBuf instanceof Float32Array ? this.splitBuf : (this.splitBuf = new Float32Array(n * 4));
      gl.readPixels(0, 0, layer.w, layer.h, gl.RGBA, gl.FLOAT, px);
    } else {
      px = this.splitBuf?.length === n * 4 && this.splitBuf instanceof Uint8Array ? this.splitBuf : (this.splitBuf = new Uint8Array(n * 4));
      gl.readPixels(0, 0, layer.w, layer.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      one = 255;
    }
    const out = { above: 0, below: 0, her: 0, w: layer.w, h: layer.h, err: gl.getError() };
    const hi = 0.5 * one;
    const lo = 0.2 * one;
    for (let i = 0; i < n * 4; i += 4) {
      if (px[i + 3] < hi) continue;
      if (px[i] > hi && px[i + 1] < lo && px[i + 2] < lo) out.above++;
      else if (px[i + 1] > hi && px[i] < lo && px[i + 2] < lo) out.below++;
      else if (px[i + 2] > hi && px[i] < lo && px[i + 1] < lo) out.her++;
    }
    return out;
  }

  target(w, h) {
    const gl = this.gl;
    if (this.layer && this.layer.w === w && this.layer.h === h) return this.layer;
    if (this.layer) {
      gl.deleteFramebuffer(this.layer.many);
      gl.deleteFramebuffer(this.layer.one);
      gl.deleteRenderbuffer(this.layer.colour);
      gl.deleteRenderbuffer(this.layer.depth);
      gl.deleteTexture(this.layer.t);
    }
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const format = this.float ? gl.RGBA16F : gl.RGBA8;
    const colour = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    const many = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, many);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (this.float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const one = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, one);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    this.layer = { many, one, colour, depth, t, w, h, ok, samples };
    return this.layer;
  }

  /**
   * She (and Jo, when he is live), over the room: drawn into a layer of their own and laid on `scene` (a target
   * of the page's). `light`: the weights the room's pictures have at this moment: lamp (a colour), tv (a
   * colour), rest. `joLive`: true when Jo is to be drawn here and not from his film.
   */
  draw(view, scene, light, show, cold, enc, joLive = false, extra = null, over = null) {
    const J = joLive ? this.jo : null;
    // (Out past the room's open side she is drawn by front.js, on its own canvas over the page, with the light
    // she was last given here: `twinned` says that canvas is there. `over`: what lays the layer on, when it is
    // not laid on `scene`.)
    // (`view.vp`: another camera's matrix, for her alone: the television's, tvflash.js. Then nothing of the room
    // hides her (`view.open`: a depth that is far everywhere), and she is drawn out past the room's side too.)
    if (!view.vp) this.lit = { light, cold };
    if (this.fronted && !view.vp) show = 0;
    if (!this.ready || (show <= 0.003 && !J && !extra)) return;
    const gl = this.gl;
    const layer = this.target(scene.w, scene.h);
    if (!layer.ok) return;
    const vp = view.vp ?? this.camera(view);
    const c = LIVE.camera;
    // (The lamp's light on her, straight and bounced, is held to what the film of her shows at the bookcase.)
    const weights = [light.lamp.map((v, i) => v * Live.LAMP_ON_HER[i]), light.tv, [light.rest, light.rest, light.rest]];
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.many);
    gl.viewport(0, 0, layer.w, layer.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    // What a figure's shader is told: `who` is she or Jo.
    const common = (pr, who) => {
      gl.useProgram(pr.p);
      let unit = 0;
      const bind = (name, t) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.uniform1i(pr.u[name], unit++);
      };
      bind('uBones', who.bones);
      if (pr.u.uDQ) gl.uniform1f(pr.u.uDQ, who.dq ?? 0);
      bind('uDepth', scene.depth);
      bind('uDepth16', view.open ?? this.pictures.depth16);
      bind('uLut', this.lutTex);
      bind('uShadow', who.shadowTex);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniformMatrix4fv(pr.u.uPlace, false, who.place);
      gl.uniform3fv(pr.u.uBoxLo, who.box.lo);
      gl.uniform3fv(pr.u.uBoxHi, who.box.hi);
      gl.uniform4f(pr.u.uDepthOf, c.forward[0], c.forward[1], c.forward[2], c.along);
      gl.uniform2f(pr.u.uD16, LIVE.depth16.near, LIVE.depth16.far);
      gl.uniform2f(pr.u.uD16Size, view.open ? 1 : this.depthSize[0], view.open ? 1 : this.depthSize[1]);
      gl.uniform3fv(pr.u.uSH, who.sh);
      gl.uniform3fv(pr.u.uLagHair, who.lagHair);
      gl.uniform3fv(pr.u.uPart, who.part ?? [0, 0, 0]);
      gl.uniform4fv(pr.u.uPartHow, Live.PART);
      // The near boards are in the sofa's shadow. A little reflected
      // window light keeps both moving silhouettes legible there.
      if(view.finish && !view.lens){
        const k=view.finish;
        if(who.bones===this.bones)gl.uniform4f(pr.u.uNear,.30*k,.39*k,.53*k,.36*k);
        else gl.uniform4f(pr.u.uNear,.34*k,.30*k,.26*k,0);
      }else gl.uniform4fv(pr.u.uNear, who.near ?? [0, 0, 0, 0]);
      gl.uniform1f(pr.u.uClose, who.close ?? 0);
      gl.uniform1f(pr.u.uPartBody, Live.PART_BODY);
      gl.uniform1f(pr.u.uPartT, (who.partT ?? 0) % 1000);
      gl.uniform2f(pr.u.uPartBones, LIVE.bones.indexOf('spine_03'), LIVE.bones.indexOf('head'));
      gl.uniform2fv(pr.u.uShear, view.shear);
      gl.uniform2fv(pr.u.uPan, view.pan);
      gl.uniform2f(pr.u.uTarget, layer.w, layer.h);
      gl.uniform4fv(pr.u.uFrame, view.room ?? [1, 1, 0, 0]);
      gl.uniform4fv(pr.u.uLensAt, view.lens?.at ?? [0, 0, 0, 0]);
      gl.uniform4fv(pr.u.uLensDir, view.lens?.dir ?? [0, 0, 1, 0]);
      gl.uniform4fv(pr.u.uLensPut, view.lens?.put ?? [0, 0, 0, 1]);
      gl.uniform1f(pr.u.uRim, view.rim ?? 0);
      gl.uniform1f(pr.u.uPivot, view.pivot);
      gl.uniform1f(pr.u.uZoom, view.zoom);
      gl.uniform1f(pr.u.uShow, who.show);
      gl.uniform1f(pr.u.uEnc, enc);
      // (how many points of the exact depth the edge of what hides her is spread over: as soft as she is drawn)
      gl.uniform1f(pr.u.uSoftEdge, Math.max(1, (this.depthSize[0] / layer.w) * 1.1));
      gl.uniform3fv(pr.u.uLampAt, LIVE.lamp.at);
      gl.uniform3f(pr.u.uLampTint, light.lamp[0] * Live.LAMP_ON_HER[0], light.lamp[1] * Live.LAMP_ON_HER[1], light.lamp[2] * Live.LAMP_ON_HER[2]);
      gl.uniform3fv(pr.u.uTvPts, this.tvPts);
      const k = PROBES.tv.area / 6;
      gl.uniform3f(pr.u.uTvL, PROBES.tv.brightness[0] * light.tv[0] * k, PROBES.tv.brightness[1] * light.tv[1] * k, PROBES.tv.brightness[2] * light.tv[2] * k);
      gl.uniform1fv(pr.u.uTvSee, who.tvSee);
      if (view.toEye) gl.uniform3fv(pr.u.uToEye, view.toEye);
      else gl.uniform3f(pr.u.uToEye, -c.forward[0], -c.forward[1], -c.forward[2]);
      gl.uniformMatrix4fv(pr.u.uLampVP, false, who.frame.vp);
      gl.uniform2f(pr.u.uShadowPx, 1 / this.mapSize, Live.SHADOW_SOFT);
      gl.uniform1f(pr.u.uCold, who.cold);
      return bind;
    };
    let pr;
    if (show > 0.003) {
      const her = { bones: this.bones, shadowTex: this.shadowTex, place: this.placeMatrix(), box: LIVE.box, sh: this.ambient(weights), tvSee: this.tvSeen(), lagHair: this.lagHair.p, close: view.lens ? Live.CLOSE * clamp((this.out - 0.1) / 0.9, 0, 1) : 0, near: view.lens ? Live.NEAR.map((v, i) => (i < 3 ? v * Live.CLOSE * clamp(this.out / 2.2, 0, 1) : v * Live.CLOSE)) : null, part: Live.PART_HOLD >= 0 ? [Live.PART_HOLD, Live.PART_HOLD, Live.PART_HOLD] : this.parting.p, partT: this.parting.t, show, frame: this.lampFrame, cold };
      pr = this.prog.body;
      let bind = common(pr, her);
      bind('uColour', this.pictures.colour);
      bind('uNormal', this.pictures.normal);
      bind('uDirt', this.pictures.dirt ?? this.pictures.colour);
      // (`Live.LOOK` 0: her as she was before she was made a dead woman, to set the two side by side in a capture)
      const look = Live.LOOK ? Live : Live.WAS;
      gl.uniform1f(pr.u.uHer, Live.LOOK ? 1 : 0);
      gl.uniform1f(pr.u.uRoomTone,view.vp ? 0 : 1);
      gl.uniform1f(pr.u.uDirtOn, Live.LOOK && this.dirt ? Live.DIRT : 0);
      gl.uniform1f(pr.u.uPartShow, Live.PART_SHOW);
      gl.uniform4fv(pr.u.uChest, Live.PART_CHEST);
      gl.uniform3fv(pr.u.uSkin, Live.SKIN);
      gl.uniform3fv(pr.u.uSkinGlow, look.SKIN_GLOW);
      this.fabricUniforms(pr);
      gl.uniform3fv(pr.u.uHand, look.HAND);
      gl.uniform1f(pr.u.uBump, Live.BUMP);
      gl.uniform1f(pr.u.uHairDark, Live.HAIR_DARK);
      gl.uniform1f(pr.u.uDebug, Live.DEBUG);
      gl.uniform1f(pr.u.uBlood, Live.LOOK ? Live.BLOOD : 0);

      gl.uniform1f(pr.u.uSplit, Live.SPLIT);
      gl.uniform3fv(pr.u.uClothTint, Live.CLOTH);
      gl.uniform4f(pr.u.uHairFlat, look.HAIR[0], look.HAIR[1], look.HAIR[2], Live.LOOK ? 1 : 0);
      gl.uniform3fv(pr.u.uSheen, look.SHEEN);
      gl.uniform1f(pr.u.uClothFloor, Live.CLOTH_FLOOR);
      gl.uniform1f(pr.u.uHairMapOn, 0);
      gl.uniform1f(pr.u.uFaced, this.face && this.face.state.show > 0.003 ? 1 : 0);
      // (her face's light in the scare, on her bare skin too: scare3d.js Face.draw)
      const fs = this.face && this.face.state.show > 0.003 ? this.face.state : null;
      const fk = fs ? fs.show * Live.SKIN_SCARE : 0;
      gl.uniform3fv(pr.u.uGlass, fs ? fs.glass.map((v) => v * fk) : [0, 0, 0]);
      gl.uniform3fv(pr.u.uKey, fs ? (fs.key ?? [0, 0, 0]).map((v) => v * fk) : [0, 0, 0]);
      gl.uniform3fv(pr.u.uBounce, fs ? (fs.bounce ?? [0, 0, 0]).map((v) => v * fk) : [0, 0, 0]);
      gl.uniform3fv(pr.u.uKeyDir, this.face?.constructor.KEY_FROM ?? [0, 0, 1]);
      gl.uniform1f(pr.u.uWide, fs ? fs.wide ?? 0 : 0);
      gl.uniform1f(pr.u.uNearOn, fs ? 1 + ((fs.nearOn ?? 1) - 1) * fk : 1);
      // (and her body's skin by her face's colour while her face is there to be matched: under her hair, as she was)
      gl.uniform3fv(pr.u.uSkinBody, Live.LOOK ? Live.SKIN_BODY.map((v) => 1 + (v - 1) * fk) : [1, 1, 1]);
      gl.bindVertexArray(this.body);
      gl.drawElements(gl.TRIANGLES, this.bodyCount, this.bodyType, 0);
      // her face, under her hair: a head on her head's bone, in this light (scare3d.js, docs/proof/scare3d/CONTROLS.md)
      if (this.face) this.face.draw(this, common, her);
      // her hair's ribbons, over her: they are all one dark colour, so the order they are laid in does not show
      pr = this.prog.hair;
      if (!Live.RIBBONS) gl.colorMask(false, false, false, false);
      bind = common(pr, her);
      bind('uStrands', this.strands);
      this.fabricUniforms(pr);
      gl.uniform3fv(pr.u.uHairColour, look.HAIR);
      gl.uniform3fv(pr.u.uSheen, look.SHEEN);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.bindVertexArray(this.hair);
      gl.drawElements(gl.TRIANGLES, this.hairCount, this.hairType, 0);
      gl.depthMask(true);
      gl.colorMask(true, true, true, true);
      gl.disable(gl.BLEND);
    }
    if (J) {
      // Jo, the game's own figure: the same light, read where he is.
      const him = { dq: J.meta.dqs ? 1 : 0, bones: J.bones, shadowTex: J.shadowTex, place: IDENTITY, box: J.meta.box, sh: this.ambient(weights, J.centre[0], J.centre[2], J.sh), tvSee: this.tvSeen(J.centre[0], J.centre[2]), lagHair: [0, 0, 0], show: 1, frame: J.frame, cold: 0 };
      pr = this.prog.body;
      const bind = common(pr, him);
      const u0 = 5;
      gl.uniform3f(pr.u.uLagGown, 0, 0, 0);
      gl.uniform1f(pr.u.uCrown, 9);
      gl.uniform3fv(pr.u.uHand, Live.JO_EYE);
      gl.uniform1f(pr.u.uHairDark, Live.JO_HAIR_DARK);
      gl.uniform1f(pr.u.uDebug, Live.DEBUG);
      gl.uniform1f(pr.u.uBlood, 0);
      gl.uniform1f(pr.u.uSplit, Live.SPLIT > 0 ? J.knee ?? Live.SPLIT : 0);
      gl.uniform3f(pr.u.uClothTint, 1, 1, 1);
      gl.uniform4f(pr.u.uHairFlat, Live.JO_HAIR[0], Live.JO_HAIR[1], Live.JO_HAIR[2], 1);
      gl.uniform3f(pr.u.uSheen, 0.03, 0.024, 0.019);
      gl.uniform1f(pr.u.uHer, 0);
      gl.uniform1f(pr.u.uFaced, 0);
      gl.uniform1f(pr.u.uDirtOn, 0);
      gl.uniform3f(pr.u.uGlass, 0, 0, 0);
      gl.uniform3f(pr.u.uKey, 0, 0, 0);
      gl.uniform3f(pr.u.uBounce, 0, 0, 0);
      gl.uniform1f(pr.u.uNearOn, 1);
      gl.uniform3f(pr.u.uSkinBody, 1, 1, 1);
      gl.uniform3f(pr.u.uSkinGlow, 0.3, 0.07, 0.03);
      gl.uniform1f(pr.u.uClothFloor, 0);
      for (const part of J.parts) {
        gl.activeTexture(gl.TEXTURE0 + u0);
        gl.bindTexture(gl.TEXTURE_2D, part.colour);
        gl.uniform1i(pr.u.uColour, u0);
        gl.activeTexture(gl.TEXTURE0 + u0 + 1);
        gl.bindTexture(gl.TEXTURE_2D, part.normal);
        gl.uniform1i(pr.u.uNormal, u0 + 1);
        gl.uniform1f(pr.u.uBump, part.bump);
        // (his hair's picture, for the parts that are laid out as his skin is)
        gl.uniform1f(pr.u.uHairMapOn, part.hairMap ? 1 : 0);
        if (part.hairMap) {
          gl.activeTexture(gl.TEXTURE0 + u0 + 3);
          gl.bindTexture(gl.TEXTURE_2D, part.hairMap);
          gl.uniform1i(pr.u.uHairMap, u0 + 3);
        }
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, part.type, 0);
      }
      void bind;
      // his hair's ribbons
      pr = this.prog.hair;
      const bindHair = common(pr, him);
      bindHair('uStrands', this.strands);
      gl.uniform3fv(pr.u.uHairColour, Live.JO_HAIR);
      gl.uniform3f(pr.u.uSheen, 0.03, 0.024, 0.018);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.bindVertexArray(J.hair.vao);
      gl.drawElements(gl.TRIANGLES, J.hair.count, J.hair.type, 0);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    // (`extra`: something else that is in the room with them for a moment, drawn into the same layer: the lamp
    // as it goes over, lamp.js)
    if (extra) extra(vp, layer);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    // to one sample a point, and over the room
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, layer.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, layer.one);
    gl.blitFramebuffer(0, 0, layer.w, layer.h, 0, 0, layer.w, layer.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // (the check's split, Live.SPLIT: Jo's points seen above his knee and below it, counted, and hers)
    if (Live.SPLIT > 0) this.split = this.countSplit(layer);
    if (over) return over(layer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.f);
    gl.viewport(0, 0, scene.w, scene.h);
    pr = this.prog.over;
    gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.t);
    gl.uniform1i(pr.u.uLayer, 0);
    gl.uniform2f(pr.u.uPx, Live.EDGE / layer.w, Live.EDGE / layer.h);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    // (The scene's fourth number is left saying how much of the room still shows at each point: the last pass
    // keeps the glow of the lamp's shade off whoever stands in front of it.)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
  }
}
// What was set by eye against the film's own pictures of her (docs/proof/round5).
// Her look: a dead woman (the face of the jump scare, assets/scare). Set by eye in the page's own captures (docs/proof/her-look).
Live.BLOOD = 0;                       // Jo's blood on her, 0..1 (Finish it: main.js sets it as `live.blood`)
Live.LOOK = 1;                        // (0: as she was, a living woman in a clean gown; for a capture of before and after)
Live.HAND = [0.7, 0.72, 0.71];        // her hands, before their dirt: as white as her feet
Live.SKIN = [0.7, 0.72, 0.71];        // her dead skin: bloodless, a breath toward grey-green, never pink
Live.SKIN_BODY = [0.6, 0.6, 0.6];        // her body's skin against her face's (docs/proof/ghost-skin): what Live.SKIN is taken by on her body
Live.SKIN_SCARE = 1;                  // her face's light in the scare on her bare skin too (0: on her face alone, as before: for a capture)
Live.SKIN_GLOW = [0, 0, 0];           // (living skin glows red where the light turns away from it; hers does not)
Live.DIRT = 1;                        // how much of her gown's dirt is on it
Live.HAIR = [0.0035, 0.004, 0.005];   // her hair: black (what little it gives back is cold, so the lamp does not make it brown)
Live.SHEEN = [0.012, 0.02, 0.036];    // and its sheen, cold too: grey under the lamp, blue-grey under the television
Live.WAS = { HAND: [0.5, 0.36, 0.3], HAIR: [0.03, 0.021, 0.016], SHEEN: [0.03, 0.024, 0.019], SKIN_GLOW: [0.3, 0.07, 0.03] };
Live.HAIR_DARK = 0.34;
Live.SPLIT = 0;           // (a check only, scripts/proof/31-finish-it.mjs: >0, Jo is drawn flat red above his knee and green below, she blue, and counted: `split`)
Live.KNEEL_BEND = 0.35;
Live.KNEEL_HIP = 0.34;    // Finish it: how high her hips are over the floor at `kneel` 1, astride him (metres)
Live.KNEE_FLOOR = 0.055;  // her knee joint's height over the boards when she kneels (the kneecap on the floor)
Live.SHIN_FOOT = 0.045;   // and her ankle's, her shin flat behind it
Live.KNEEL_SPREAD = 0.17; // how far out to each side of her hip her knee goes (astride him)   // Finish it: how far forward of her her knees are pushed as she crouches (metres before her, for the bend)
Live.DEBUG = 0;           // (for looking at one part of her light at a time: 1 her colour, 2 the light from everywhere, 3 the lamp's, 4 normals, 5 parts)
Live.RIBBONS = 1;
// Her hair's parting (`live.hairPart`): how far round her head the front of it goes at her face and below her chin
// (radians), how unlike her locks are, how far gathered hair stands out (metres a radian); its three springs (how
// quick, how damped); how hard a full parting whips her hair back; and for a capture, a parting held outright
// (0..1.4; under 0: her springs') and the inside of her head shown pale.
// Out before the room (front.js), where none of its light is on her front: a little cold light on her from this
// side, come to in full 2.2 m out (its colour and strength; how much more of it her hair's sheen takes), and
// `CLOSE` 0 for her as she was there before, a black shape (for a capture).
Live.NEAR = [0.28, 0.35, 0.48, 1.6];
Live.CLOSE = 1;
Live.PART = [0.66, 1.75, 0.3, 0.014];
Live.PART_BODY = 0;
Live.PART_CHEST = [0.85, 0.5, 1.185, 2.5];   // (see uChest)
Live.PART_SPRING = [[38, 0.55], [25, 0.42], [15, 0.36]];
Live.PART_WHIP = 0.8;
Live.PART_SWAY = 0.25;     // (how hard her hair is swayed while it is held parted: metres a second, a second)
Live.PART_HOLD = -1;
Live.PART_SHOW = 0;
Live.JO_EYE = [0.05, 0.035, 0.028];
Live.JO_HAIR_DARK = 0.5;
Live.JO_HAIR = [0.035, 0.021, 0.014];
Live.CLOTH = [1, 1, 1];
Live.CLOTH_FLOOR = 0.34;
Live.LAMP_ON_HER = [0.68, 0.6, 0.55];
Live.EDGE = 1.0;          // how soft her outline is laid over the room (1: as the room's)
Live.STARE_CHIN = 0.05;   // how far her chin is down when she stares, from square to the lens (radians)
Live.STARE_BODY = 1.15;   // how far round her shoulders go for it (radians): her neck turns the rest
Live.JOLT = [0.1, 0.2, 0.24, 0.1];   // thrown forward by the scare in the room (`jolt` at 1): how far her spine bends at each of its three joints, and how far her chin is up (radians)
Live.TWIST_BODY = 0.18;   // the scare's `twist`: how much of her head's roll the top of her spine takes with it
// The scare's whole-body poses in the room (`scareHit`, `scarePose`; docs/proof/scare-poses/README.md): their names,
// and their timing: snapped in over `attack` seconds in `steps` jerks, held, let go in the exit (`exitShare` of the
// hit, within `exit` seconds) by the `exitSteps` levels in turn; `hz`: how often a stutter's joints jump.
Live.SCARE_POSES = ['snap', 'arch', 'stutter', 'spider', 'hang'];
Live.SCARE_POSE = { attack: 0.1, steps: 3, exitShare: 0.3, exit: [0.15, 0.35], exitSteps: [0.55, 0.85, 0.2, 0], hz: 14, hold: 0.03 };
// how far each pose goes (radians, metres): most rotations are kept under what her skin holds without folding
Live.SCARE_LIMITS = { bent: 0.9, wrist: 0.9, spiderHip: 0.3, skitter: [0.13, 0.26], hangUp: 0.16, hangToe: 0.9 };
Live.REACH = 3.0;         // how far out of the room's open side she can be walked, toward the camera (metres past where the floor ends)
Live.PACE = 2.2;          // how fast she travels, metres a second (what is seen catches up with it in bursts)
Live.SEED = 20261209;     // the seed of her jumps
Live.JUMP_MOST = 0.85;    // she is never left farther behind where she is going than this (metres): the most one jump covers
Live.SCATTER = 0.13;      // how far to one side of her way a jump may land (metres)
Live.FLICKS = 0.14;       // how many of her jumps are followed by a frame out of its turn (she is back where she was, then here again)
Live.GOWN_OFF_LEG = 0.078; // how far out from a leg's middle her gown is kept (metres)
Live.GOWN_TURNED = -0.2;   // a joint of her gown turned further than this from the way it hangs (the cosine: -0.2, 102 degrees) is put back where it hangs
Live.FOOT_DARK = 0.72;    // the dark where a foot is down
Live.UNDER_DARK = 0.38;   // and the wider one under her
Live.BUMP = 1.0;
Live.SHADOW_SOFT = 2.2;   // the edge of the lamp's shadow on her, in texels of its map
Live.LAMP_WIDE = 0.26;    // how wide a light the lamp is from below, for the edge of a shadow on the room (metres): the bulb and the lit inside of the shade about it
Live.SHADE_WIDE = 0.48;   // and its shade, which is all of the lamp a point off to the side sees
Live.LAMP_TAKES = 1.0;    // how much of the lamp's straight light her shadow takes away at its darkest
Live.TV_WIDE = 0.75;
Live.TV_TAKES = 0.9;
Live.CAST_ROOM = 1.5;     // how much wider than the figure the map of its outline is (the shadow fades out in the spare)
Live.CAST_REACH = 0.42;   // how far from her middle her outline can reach (metres)
Live.CAST_EASE = 0.06;    // how long her shadow takes to follow a jump (seconds to cover two thirds of the way; 0: at once)
Live.CAST_DIP = 0.6;      // how much fainter her shadow is while it is half a metre and more behind her
Live.CAST_FAR = 0.9;      // a jump longer than this (metres) it does not follow: it comes up again where she is,
Live.CAST_UP = 0.18;      // in this long (seconds)
/** What her shaders share, for what is drawn on her by another file (her face: scare3d.js). */
export const SHADER = { SKIN, EVERYWHERE, LIT };
