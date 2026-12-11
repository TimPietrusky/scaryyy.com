// The jump scare, as her. She has a face under her hair (`Face`: a head asset drawn on her head bone, inside her own
// layer, in her own light), and on Scare the page does not cut to a picture. There are two of it, by where she is:
//   * in the room ('room'): she screams where she stands, at what is before her. Her hair is thrown aside, her
//     head comes square to the way her body faces, she is thrown forward at it (`live.jolt`), her jaw goes with the
//     scream's loudness; then her hair falls shut. Nothing of the page dims and she does not come to the lens.
//   * at the glass ('lens': she has been walked out of the room, all the way to the camera): her head turns square
//     to the lens, she is brought through it until her face nearly fills the page, and she screams. And she STAYS
//     there, alive (her breath, her jaw working, a jerk of her head, her hair stirring), until the pad is pressed
//     again (`release()`); hiding her, Start over, Escape, sending her away and losing the tab let go as well.
//
// Two things in this file:
//   * `Face`: draws the head (docs/proof/scare3d/FORMAT.md) for one copy of her. `Live.draw` calls
//     `live.face.draw(live, common, her)` after her body and before her hair's ribbons; that is the whole hook.
//   * `Scare3D`: the choreographer. It owns no drawing of its own: once a frame while a scare runs it writes the
//     controls (docs/proof/scare3d/CONTROLS.md): `live.face` (its jaw, gaze and how much of it shows),
//     `live.hairPart`, and `live.jolt` in the room, or `live.stare` and `front.lunge` at the glass; and it shakes
//     the page. At the glass it puts the lamp out first (main.js `scareLamp`: the picture's lamp, not the pad's),
//     lets the room behind her go out of focus, and lights her face by the television. Back at 0, nothing of it is
//     left and the lamp is as the pad has it.
//
// No library: plain WebGL2, in the contexts she is already drawn in. The page may not fetch() its own files
// (connect-src 'none'), so the head's numbers are a module and its picture an <img>.
import { LIVE } from './assets/live/live.js';
import { SHADER } from './live.js';
import { HEADS } from './assets/scare3d/index.js';
import { unpack } from './unpack.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const out3 = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);

// ------------------------------------------------------------------ her face
const FACE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aPart;
layout(location = 4) in float aJaw;
layout(location = 5) in float aChest;   // how much of the point rides her chest and not her head (her neck, her collar)
layout(location = 6) in float aFade;    // how much of it is drawn (the asset's soft lower edge)
${SHADER.SKIN}
uniform mat4 uVP;
uniform vec4 uDepthOf;
uniform vec2 uD16;
uniform vec3 uSH[70];
uniform float uHead;       // which of her bones her head is
uniform float uChest;      // and which her chest
uniform mat4 uFit;         // the head's own space to her space as she stands at rest
uniform vec4 uJawAt;       // where her jaw hinges (the head's space), and the angle it is turned by (under 0: shut)
uniform vec3 uGaze;        // the way to what her eyes are on, in the head's space (no length: straight ahead)
uniform vec3 uEyeL, uEyeR; // the middles of her eyeballs
uniform float uEyeMost;    // the most an eye turns
uniform vec3 uToEye;
uniform float uPull;       // (while her hair cannot part: how far toward the lens her face is drawn, through it)
out vec3 vWorld, vNormal, vAmbient, vHead;
out vec2 vUv;
out float vDepth, vPart, vFade;
${SHADER.EVERYWHERE}
void turnEye(inout vec3 p, inout vec3 n, vec3 c) {
  vec3 ax = cross(vec3(0.0, 0.0, 1.0), uGaze);
  float s = length(ax);
  if (s < 1e-4) return;
  ax /= s;
  float a = min(atan(s, uGaze.z), uEyeMost);
  float ca = cos(a), sa = sin(a);
  vec3 d = p - c;
  p = c + d * ca + cross(ax, d) * sa + ax * dot(ax, d) * (1.0 - ca);
  n = n * ca + cross(ax, n) * sa + ax * dot(ax, n) * (1.0 - ca);
}
void main() {
  vec3 p = aPos;
  vec3 n = aNor;
  // her jaw: every point that goes with it, turned about the line through its two joints
  float a = uJawAt.w * aJaw;
  float ca = cos(a), sa = sin(a);
  vec3 d = p - uJawAt.xyz;
  p = uJawAt.xyz + vec3(d.x, ca * d.y - sa * d.z, sa * d.y + ca * d.z);
  n = vec3(n.x, ca * n.y - sa * n.z, sa * n.y + ca * n.z);
  if (aPart > 4.5 && aPart < 5.5) turnEye(p, n, uEyeL);
  else if (aPart > 5.5) turnEye(p, n, uEyeR);
  vHead = p;
  mat4 sk = boneAt(uHead);
  // (her neck twists between her head and her chest; what is on her chest stays there)
  if (aChest > 0.0) sk = sk * (1.0 - aChest) + boneAt(uChest) * aChest;
  vFade = aFade;
  vec3 pm = (sk * (uFit * vec4(p, 1.0))).xyz;
  vec3 nm = mat3(sk) * (mat3(uFit) * n);
  vec4 pw = uPlace * vec4(pm, 1.0);
  vec3 nw = normalize(mat3(uPlace) * nm);
  vWorld = pw.xyz;
  vNormal = nw;
  vUv = aUv;
  vPart = aPart;
  float h = clamp((pw.y - 0.1) / 0.4, 0.0, 3.999);
  int i = int(floor(h));
  vAmbient = everywhere(i, fract(h), nw);
  // (what hides her is asked where she is put for the lens, as for the rest of her: live.js)
  vDepth = (dot(pw.xyz + uLensPut.xyz, uDepthOf.xyz) - uDepthOf.w - uD16.x) / (uD16.y - uD16.x);
  gl_Position = uVP * vec4(lens(pw.xyz), 1.0);
  if (uPull > 0.0) gl_Position.z = (uVP * vec4(lens(pw.xyz + uToEye * uPull), 1.0)).z;
}`;

const FACE_FRAG = `#version 300 es
precision highp float;
in vec3 vWorld, vNormal, vAmbient, vHead;
in vec2 vUv;
in float vDepth, vPart, vFade;
out vec4 o;
uniform sampler2D uColour;
uniform sampler2D uNormal; // the head's normal picture (tangent space, green up the picture), if it has one
uniform float uBump;       // how much of it (0: none, the head's own normals alone)
uniform float uWide;       // the scare's light: 0 from the lens alone, 1 from all round her (in the room, where she may be seen from any side)
uniform vec3 uThroat;      // the shade under her jaw: how dark at the back, how dark at the front, and how far down it reaches (0: all the way)
uniform vec3 uSkin;        // her dead skin, as on her hands and feet
uniform vec2 uSkinAs;      // how far her face's picture is drawn to it, and the picture's own skin (its brightness)
uniform vec3 uGlass;       // the scare's own light on her: cold, from where the lens is (in the room only now)
uniform vec3 uKey;         // at the glass, the lamp out: the television's light on her face, its colour of the moment
uniform vec3 uKeyDir;      // the way to it (the room's space): from the television's side of the picture
uniform vec3 uBounce;      // and the little the room gives back, warm, from everywhere
uniform float uNearOn;     // how much of the little cold light out before the room is on her (0 once the lamp is out: it has no source)
uniform vec3 uMouthAt;     // the middle of her mouth (the head's space): the dark of it is deepest behind there
uniform vec3 uChinAt;      // her chin: under it her throat is in her jaw's shade
uniform float uCold, uEyeGlow, uWet, uGain;
uniform float uDebug;     // (live.js Live.DEBUG: 9 and 10 are read here too)
uniform float uBlood;     // Jo's blood (Finish it, live.js Live.BLOOD): at her mouth and down her chin
uniform vec4 uBloodRef;   // its red, the same on every copy of her (live.js Live.bloodRef)
uniform vec2 uEyeCloud;    // her eyes: how far the cloud is over them, and how much it lifts what is darkest in them
uniform vec4 uHairShade;   // where her hair's shade on her face begins and is full: across (metres from the middle), and up (the head's space)
uniform vec4 uScalp;       // her hairline: where the dark of her hair begins and is full (up, the head's space), how much lower it comes at her temples, how dark
uniform vec2 uNeckEnd;     // her neck: where it begins to thin out into her gown, and where it is gone (up, the head's space)
${SHADER.LIT}
// The lamp's straight light, without her own shadow: her shadow from the lamp is her hair's, which has parted.
vec3 lampOpen(vec3 P, out vec3 l) {
  vec3 to = uLampAt - P;
  float r2 = dot(to, to);
  l = to * inversesqrt(r2);
  return texture(uLut, vec2(acos(clamp(l.y, -1.0, 1.0)) / 3.14159265, 0.5)).rgb / max(r2, 0.3) * uLampTint;
}
float is(float k) {
  return max(0.0, 1.0 - abs(vPart - k));
}
// The normal picture has no tangents of its own: the frame it is in is found here, from how the surface and its
// place in the picture change across the screen. (v runs down the picture and its green is up it: so the minus.)
vec3 bump(vec3 N) {
  vec3 t = texture(uNormal, vUv).rgb * 2.0 - 1.0;
  t.xy *= uBump;
  vec3 dp1 = dFdx(vWorld), dp2 = dFdy(vWorld);
  vec2 d1 = dFdx(vUv), d2 = dFdy(vUv);
  vec3 p2 = cross(dp2, N), p1 = cross(N, dp1);
  vec3 T = p2 * d1.x + p1 * d2.x;
  vec3 B = p2 * d1.y + p1 * d2.y;
  float m = max(dot(T, T), dot(B, B));
  if (m < 1e-20) return N;
  float inv = inversesqrt(m);
  vec3 n = T * inv * t.x - B * inv * t.y + N * t.z;
  float nn = dot(n, n);
  return nn > 1e-8 ? n * inversesqrt(nn) : N;
}
void main() {
  float vis = seen(vDepth);
  if (vis * uShow < 0.004) discard;
  // (the asset's lower edge is no edge: it thins out into her own gown, point by point)
  // (and her neck thins out where her gown takes over: no edge of it is ever seen)
  // (behind, under her hair, it is gone sooner: the back of her neck meets her gown higher than its front)
  float behind = 0.05 * smoothstep(0.02, -0.02, vHead.z);
  float fade = vFade * smoothstep(uNeckEnd.y + behind, uNeckEnd.x + behind, vHead.y);
  if (fade < 0.996) {
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (fade <= grain) discard;
  }
  vec3 pic = pow(texture(uColour, vUv).rgb, vec3(2.2)) * uGain;
  float skin = is(0.0), inner = is(1.0), teeth = is(2.0) + is(3.0), tongue = is(4.0), eye = is(5.0) + is(6.0);
  float lum = dot(pic, vec3(0.3, 0.5, 0.2));
  // (a head whose teeth are not told apart from the inside of its mouth: what is pale and not red in there is teeth)
  float pale = inner * smoothstep(0.1, 0.24, lum) * (1.0 - smoothstep(0.06, 0.18, pic.r - pic.b));
  inner -= pale;
  teeth += pale;
  // Her eyes are dead: no colour left in them, clouded over, the pupil a grey smudge under the cloud.
  if (eye > 0.0) pic = mix(pic, max(mix(vec3(lum), uSkin * 0.62, uEyeCloud.x), vec3(uEyeCloud.y)), eye);
  vec3 base = mix(pic, mix(pic, uSkin * lum / uSkinAs.y, uSkinAs.x), skin);
  float bloodK = uBlood <= 0.0 ? 0.0 : uBlood * 0.95 * max(inner * 0.5, (skin + 0.6 * tongue + 0.35 * teeth) * step(uMouthAt.z - 0.03, vHead.z) * smoothstep(0.034, 0.02, abs(vHead.x - uMouthAt.x) - 0.006 * sin(vHead.y * 160.0)) * smoothstep(uChinAt.y - 0.03, uChinAt.y - 0.005, vHead.y) * smoothstep(uMouthAt.y + 0.02, uMouthAt.y + 0.008, vHead.y));
  base = mix(base, vec3(0.06, 0.0025, 0.002), bloodK);
  float nn = dot(vNormal, vNormal);
  vec3 N = nn > 1e-5 ? vNormal * inversesqrt(nn) : uToEye;
  if (!gl_FrontFacing) N = -N;
  if (uBump > 0.0) N = bump(N);
  vec3 l;
  vec3 lamp = lampOpen(vWorld, l);
  float wrap = 0.36;
  vec3 direct = lamp * max(0.0, (dot(N, l) + wrap) / (1.0 + wrap));
  direct += tvLight(vWorld, N, wrap * 0.6);
  // (out before the room: the little cold light she has there from this side, as on the rest of her)
  direct += uNearOn * uNear.rgb * max(0.0, (dot(N, normalize(uToEye + vec3(0.0, 0.3, 0.0))) + 0.4) / 1.4);
  direct += uKey * max(0.0, (dot(N, uKeyDir) + 0.25) / 1.25) + uBounce;
  // The scare's light comes from the lens: full on what faces it, falling away round the turn of her head.
  float ne = max(0.0, dot(N, uToEye));
  vec3 glass = uGlass * mix(0.12 + 0.88 * ne * sqrt(ne), 0.62 + 0.38 * ne, uWide);
  // (the scare's light is her face's: under her jaw it is lost, and her neck goes down into the dark of her gown)
  glass *= mix(0.15, 1.0, smoothstep(uChinAt.y - 0.05, uChinAt.y + 0.01, vHead.y));
  vec3 c = base / 3.14159265 * (vAmbient + direct + glass);
  // (her blood held to the room's red, as on her body (live.js Live.bloodRef); the shade of her jaw, her hair and the
  // inside of her mouth below still go over it)
  if (bloodK > 0.0) c = mix(c, uBloodRef.rgb * (0.8 + 0.35 * max(0.0, dot(N, uToEye))), bloodK * uBloodRef.w);
  // (her throat: in the shade of her jaw, darker the farther back under it)
  float under = 1.0 - smoothstep(uChinAt.y - 0.022, uChinAt.y + 0.006, vHead.y);
  if (uThroat.z > 0.0) under *= smoothstep(uChinAt.y - uThroat.z, uChinAt.y - 0.03, vHead.y);
  c *= mix(1.0, mix(uThroat.x, uThroat.y, smoothstep(-0.05, 0.05, vHead.z)), skin * under);
  // Her hair hangs at both sides of her face and over her brow: its shade is on her temples and the sides of her jaw.
  // (under her jaw it is her throat, not the side of her face: no hair's shade across it)
  float hung = max(smoothstep(uHairShade.x, uHairShade.y, abs(vHead.x)) * smoothstep(uChinAt.y - 0.03, uChinAt.y + 0.02, vHead.y), smoothstep(uHairShade.z, uHairShade.w, vHead.y));
  c *= 1.0 - 0.8 * hung * skin;
  // Her hairline. The head is bald under her hair, and where her hair has parted what shows above her brow is the
  // dark at the roots of it, not a pale skull: lower at her temples, and over her ears.
  float line = uScalp.x - uScalp.z * smoothstep(0.035, 0.075, abs(vHead.x));
  float cap = max(smoothstep(line, line + (uScalp.y - uScalp.x), vHead.y), smoothstep(0.066, 0.078, abs(vHead.x)) * smoothstep(-0.06, -0.02, vHead.y) * step(vHead.z, 0.06));
  c *= 1.0 - uScalp.w * cap * skin;
  // (and her neck darkens as it goes down into her gown)
  c *= mix(1.0, 0.35, skin * (1.0 - smoothstep(uNeckEnd.y, uChinAt.y - 0.02, vHead.y)));
  // The inside of her mouth takes little light, and less the farther in.
  float deep = smoothstep(0.0, 0.05, uMouthAt.z - vHead.z);
  c *= mix(1.0, mix(0.5, 0.04, deep), inner);
  c *= mix(1.0, mix(1.0, 0.35, deep), teeth + tongue);
  // What is wet gives the light back in a point: her eyes, her teeth, her tongue.
  // (a point of light, not a smear: teeth and the inside of a mouth from a scan are too rough for more than a little)
  float wet = eye + 0.2 * teeth + 0.35 * tongue + 0.03 * inner;
  c += (uGlass + direct) * pow(ne, 70.0) * wet * uWet;
  // Her eyes are seen in the dark a little: they are the last thing the room lets go of.
  c += pic * eye * uEyeGlow;
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, grey * vec3(0.86, 0.98, 1.2), uCold);
  if (any(isnan(c)) || any(isinf(c))) c = base / 3.14159265 * vAmbient;
  // (live.js Live.DEBUG 9: her face's skin, its own colour and no light; 10: yellow her face, magenta her neck: to measure her body's skin against)
  if (uDebug > 8.5) c = (uDebug < 9.5 ? base * 0.06 : uDebug > 10.5 ? vec3(0.0) : vHead.y > uChinAt.y ? vec3(1.0, 1.0, 0.0) : vec3(1.0, 0.0, 1.0)) * 2.0 * step(0.5, skin);
  o = put(c, vis * uShow);
}`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`her face: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`her face: ${gl.getProgramInfoLog(p)}`);
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

const TYPES = { f: Float32Array, u: Uint32Array, b: Uint8Array };
function bytes(b64, kind) {
  // (a packed head (25-shrink.mjs) is unpacked by load() into the arrays themselves)
  if (typeof b64 !== 'string') return b64;
  const s = atob(b64);
  const raw = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) raw[i] = s.charCodeAt(i);
  return new TYPES[kind](raw.buffer, 0, raw.length / TYPES[kind].BYTES_PER_ELEMENT);
}

/** The head's space to hers as she stands at rest: turned (degrees about x, y, z), scaled, moved. Columns first. */
function fitMatrix(fit) {
  const [rx, ry, rz] = (fit.turn ?? [0, 0, 0]).map((d) => (d * Math.PI) / 180);
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  const k = fit.scale ?? 1;
  // R = Rz * Ry * Rx
  const r = [cy * cz, cy * sz, -sy, sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy, cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy];
  const at = fit.at ?? Face.FIT.at;
  return new Float32Array([r[0] * k, r[1] * k, r[2] * k, 0, r[3] * k, r[4] * k, r[5] * k, 0, r[6] * k, r[7] * k, r[8] * k, 0, at[0], at[1], at[2], 1]);
}

/**
 * What the choreographer writes and every copy of her face reads: `jaw` 0..1 (0 shut, 1 as wide as the head was
 * modelled), `gaze` (a direction in the room her eyes are turned to, or null), `show` 0..1, `glass` (the scare's
 * own light on her face, a colour), `wide` (0: that light comes from the lens; 1: from all round her), `pull`
 * (metres toward the lens, while her hair cannot part), `key` (the television's light on her at the glass, a
 * colour), `bounce` (the room's, from everywhere), `nearOn` (how much of the cold light out before the room is on her).
 */
export const faceState = () => ({ jaw: 0, gaze: null, show: 0, glass: [0, 0, 0], wide: 0, pull: 0, key: [0, 0, 0], bounce: [0, 0, 0], nearOn: 1 });

export class Face {
  /**
   * `gl`: the context this copy of her is drawn in. `head`: a HEAD. `picture`: its colour picture, loaded.
   * `state`: see `faceState`. `normal`: its normal picture, loaded, if it has one.
   */
  constructor(gl, head, picture, state, normal = null) {
    this.gl = gl;
    this.head = head;
    this.state = state;
    this.prog = compile(gl, FACE_VERT, FACE_FRAG);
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
    const n = head.count;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    attr(0, bytes(head.pos, 'f'), 3, gl.FLOAT, false);
    attr(1, bytes(head.nor, 'f'), 3, gl.FLOAT, false);
    attr(2, bytes(head.uv, 'f'), 2, gl.FLOAT, false);
    attr(3, head.part ? bytes(head.part, 'b') : new Uint8Array(n), 1, gl.UNSIGNED_BYTE, false);
    attr(4, head.jaw ? bytes(head.jaw, 'b') : new Uint8Array(n), 1, gl.UNSIGNED_BYTE, true);
    attr(5, head.chest ? bytes(head.chest, 'b') : new Uint8Array(n), 1, gl.UNSIGNED_BYTE, true);
    attr(6, head.fade ? bytes(head.fade, 'b') : new Uint8Array(n).fill(255), 1, gl.UNSIGNED_BYTE, true);
    /** Does it go down to her collar (and so is her throat to be seen, not lost in shade)? */
    // (version 3 and on: the head's neck is the scan's own, to be seen down to its collarbones; before, a plain stub lost in shade)
    this.bust = !!head.chest || (head.version ?? 1) >= 3;
    const index = bytes(head.index, 'u');
    buffer(gl.ELEMENT_ARRAY_BUFFER, index);
    this.count = index.length;
    gl.bindVertexArray(null);
    // (its pictures go up later, one a frame, by `lay()`: four of them in one frame, with both copies' programs, were a
    // 100 ms frame 0.4 s after Begin. It is not drawn till they are all up.)
    this.colour = null;
    this.normal = null;
    this.toLay = [['colour', picture, false], ...(normal ? [['normal', normal, true]] : [])];
    this.fit = fitMatrix(head.fit ?? Face.FIT);
    this.jawAt = head.jawPivot ?? [0, -0.03, -0.01];
    this.jawAngle = ((head.jawAngle ?? 22) * Math.PI) / 180;
    this.jawOpen = clamp(head.jawOpen ?? 0, 0, 1);
    this.eyes = [head.eyeballL ?? head.eyeL ?? [0.032, 0.03, 0.07], head.eyeballR ?? head.eyeR ?? [-0.032, 0.03, 0.07]];
    this.mouth = head.mouth ?? [0, -0.06, 0.08];
    this.chin = head.chin ?? [0, -0.11, 0.07];
    this.drawn = 0;
  }

  /** Are all its pictures up? */
  get laid() {
    return this.toLay.length === 0;
  }

  /** Puts the next of its pictures up. True if there was one. */
  lay() {
    const next = this.toLay.shift();
    if (!next) return false;
    const [key, img, plain] = next;
    const gl = this.gl;
    // (the pictures are laid as they are: the top row is v = 0; the normal picture's numbers are not colours. A picture
    // decoded beforehand (an ImageBitmap) was decoded so: these settings are for one that is not.)
    const unit = gl.getParameter(gl.ACTIVE_TEXTURE);
    const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    const pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
    const space = gl.getParameter(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL);
    gl.activeTexture(gl.TEXTURE0 + 15);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, plain ? gl.NONE : space);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, space);
    gl.activeTexture(unit);
    this[key] = tex;
    return true;
  }

  /** The way to something in the room, as the head sees it (its own space), for her eyes. */
  gazeIn(live, dir) {
    if (!dir) return [0, 0, 0];
    const b = live.bone.head * 16;
    const m = live.boneData;
    const c = Math.cos(live.at.yaw);
    const s = Math.sin(live.at.yaw);
    // the room to her (her place is a turn about the vertical), her to her head's bone, the bone to the head
    const her = [c * dir[0] - s * dir[2], dir[1], s * dir[0] + c * dir[2]];
    const bone = [0, 1, 2].map((k) => m[b + k * 4] * her[0] + m[b + k * 4 + 1] * her[1] + m[b + k * 4 + 2] * her[2]);
    const f = this.fit;
    const g = [0, 1, 2].map((k) => f[k * 4] * bone[0] + f[k * 4 + 1] * bone[1] + f[k * 4 + 2] * bone[2]);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  }

  /**
   * Called by `Live.draw`, with her layer bound, after her body. `common(pr, who)`: what her own shaders are
   * told (the bones, the room, the light). `her`: what she is at this moment (`Live.draw`'s own).
   */
  draw(live, common, her) {
    const st = this.state;
    const show = her.show * st.show;
    if (show <= 0.003 || !this.laid) return;
    const gl = this.gl;
    const pr = this.prog;
    const bind = common(pr, { ...her, show });
    bind('uColour', this.colour);
    // (a sampler is never left on a unit that is another's: without a normal picture it is given the colour one, and not read)
    bind('uNormal', this.normal ?? this.colour);
    gl.uniform1f(pr.u.uBump, this.normal ? Face.BUMP : 0);
    gl.uniform1f(pr.u.uWide, st.wide ?? 0);
    gl.uniform3fv(pr.u.uThroat, this.bust ? Face.THROAT_SEEN : Face.THROAT);
    gl.uniform1f(pr.u.uHead, live.bone.head);
    gl.uniform1f(pr.u.uChest, live.bone.spine_03 ?? live.bone.head);
    gl.uniformMatrix4fv(pr.u.uFit, false, this.fit);
    // (a head modelled open is shut by turning its jaw up; one modelled shut is opened by turning it down)
    const angle = this.jawAngle * (st.jaw * (1 - this.jawOpen) - (1 - st.jaw) * this.jawOpen);
    gl.uniform4f(pr.u.uJawAt, this.jawAt[0], this.jawAt[1], this.jawAt[2], angle);
    gl.uniform3fv(pr.u.uGaze, this.gazeIn(live, st.gaze));
    gl.uniform3fv(pr.u.uEyeL, this.eyes[0]);
    gl.uniform3fv(pr.u.uEyeR, this.eyes[1]);
    gl.uniform1f(pr.u.uEyeMost, Face.EYE_MOST);
    gl.uniform3fv(pr.u.uMouthAt, this.mouth);
    gl.uniform1f(pr.u.uBlood, live.constructor.BLOOD ?? 0);
    // (her face has its own light in the scare, the lamp or none: its blood is the room's red with the lamp on)
    gl.uniform4fv(pr.u.uBloodRef, live.constructor.bloodRef ? live.constructor.bloodRef(1) : [0, 0, 0, 0]);
    gl.uniform3fv(pr.u.uChinAt, this.chin);
    gl.uniform3fv(pr.u.uSkin, live.constructor.SKIN ?? [0.7, 0.72, 0.71]);
    gl.uniform2f(pr.u.uSkinAs, Face.SKIN_AS[0], Face.SKIN_AS[1]);
    gl.uniform3fv(pr.u.uGlass, st.glass);
    gl.uniform3fv(pr.u.uKey, st.key ?? [0, 0, 0]);
    gl.uniform3fv(pr.u.uKeyDir, Face.KEY_FROM);
    gl.uniform3fv(pr.u.uBounce, st.bounce ?? [0, 0, 0]);
    gl.uniform1f(pr.u.uNearOn, st.nearOn ?? 1);
    gl.uniform1f(pr.u.uEyeGlow, Face.EYE_GLOW);
    gl.uniform2fv(pr.u.uEyeCloud, Face.EYE_CLOUD);
    gl.uniform1f(pr.u.uWet, Face.WET);
    gl.uniform1f(pr.u.uGain, Face.GAIN);
    gl.uniform1f(pr.u.uDebug, live.constructor.DEBUG ?? 0);
    gl.uniform1f(pr.u.uPull, st.pull);
    gl.uniform4fv(pr.u.uHairShade, Face.HAIR_SHADE);
    gl.uniform4fv(pr.u.uScalp, Face.SCALP);
    // (a head that comes down onto her chest has its own soft edge, `fade`)
    gl.uniform2fv(pr.u.uNeckEnd, this.head.chest ? [-1, -2] : Face.NECK_END);
    // (through her hair, while it cannot part: laid over it by how much of her face shows)
    if (st.pull > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_INT, 0);
    if (st.pull > 0) gl.disable(gl.BLEND);
    this.drawn++;
  }
}
Face.FIT = { at: [0, 1.43, 0.005], scale: 1, turn: [0, 0, 0] };   // where a head goes on her if it does not say
Face.SKIN_AS = [0.55, 0.5];      // how far the picture's skin is drawn to her dead skin, and how bright the picture's skin is
Face.GAIN = 1.0;                 // the picture's colours, as a surface's (1: as they are)
Face.EYE_GLOW = 0.03;            // how much of her eyes is seen with no light on them at all
Face.EYE_MOST = (30 * Math.PI) / 180;
Face.WET = 0.5;
Face.HAIR_SHADE = [0.05, 0.088, 0.062, 0.108];
Face.SCALP = [0.04, 0.054, 0.02, 0.96];   // her hairline: dark begins just over her brows, at y 0.04 (eyes at 0.01), and is full by 0.054, 2 cm lower at her temples, and how dark (0.96: near black)
Face.NECK_END = [-0.125, -0.18];          // her neck thins out from here (her rest y 1.305) and is gone by here (1.25): her gown is in front of it below that
Face.KEY_FROM = (() => {
  // (the television is at the left of the picture: its light comes from there, a little from above, and from this side of her)
  const d = [-0.7, 0.2, 0.68];
  const l = Math.hypot(...d);
  return d.map((v) => v / l);
})();
Face.EYE_CLOUD = [0.45, 0.2];    // her eyes: how far they are clouded over toward her dead skin's grey, and how much the cloud lifts the pupil
Face.BUMP = 1.0;                 // how much of the head's normal picture is taken (1: as it was baked)
Face.THROAT = [0.008, 0.05, 0];  // the shade under her jaw, for a head that ends in a plain neck: all of the neck is lost in it
Face.THROAT_SEEN = [0.4, 0.78, 0.07];   // and for one that goes down to her collar: her jaw's shade on her throat, and no further

// ------------------------------------------------------------------ the scare
/**
 * The moments of it, in seconds from the tap (docs/proof/scare3d/CONTROLS.md). `HOLD` is where the scream is
 * over: in the room she goes back from there; at the glass she stays from there on, until she is let go. Going
 * back takes `BACK - HOLD`, and all is as it was `END - HOLD` after it began. `LEAST`: let go sooner than this,
 * she goes back at this. At the glass she is snapped in to her face in `HIT` (a few frames, from the tap), the
 * lamp dying in a flicker all through it (`Scare3D.FLICKER`); the scream is sounded at the tap.
 */
export const T = { PART: 0.12, STARE: 0.1, RUSH: 0.16, SCREAM: 0.09, HOLD: 1.15, BACK: 1.5, END: 1.7, LEAST: 0.6, HIT: 0.08 };
/**
 * The hit at the glass, as one clip of a fixed length played through a time-remap (`Scare3D.clipPlan`): IN, her
 * lunge from out past the page's edge to her face too close, played fast and eased into the pose; HOLD, a beat
 * in the pose, not still; OUT, the same played backwards, faster; then she is gone and the room is back. Frames
 * are held, skipped, run ahead and twitched back, a new way every time; one or two frames tear. Its sound is
 * made from the same remap (sound.js `renderClip`). All of it data, to be tuned here.
 */
export const SCARE_CLIP = {
  length: 1.4,              // seconds from the hit to the end, every time
  source: 1.2,              // her lunge, from out past the edge to the pose, as long as it would take at its own speed (seconds)
  inSpeed: [3, 6],          // IN: played at this many times its speed (drawn each time)
  ease: 2.2,                // and eased into the pose (the power of its slowing)
  inRate: [0.9, 1.25],      // and that again times this, drawn each time (Tim: up to 25 % faster, 10 % slower)
  inBudget: 0.45,           // IN reaches the pose within this (seconds)
  hold: [0.25, 0.4],        // HOLD: seconds in the pose
  outSpeed: [5, 8],         // OUT, the rewind: played backwards at this many times its speed
  // OUT is one of these, drawn each time, never the same twice running (Tim: a glitchy outro, <= about 0.35 s):
  // the rewind (back out the way she came, the scream reversed); a crouch (she drops down out of the frame, the
  // scream slowing like a tape stopped); a stutter (a few frames repeated, one torn, then cut dead); a smear (she
  // snaps sideways, colours split, the scream spinning up)
  exits: ['rewind', 'crouch', 'stutter', 'smear'],
  crouch: [0.13, 0.22, 1.3, 0.25],   // seconds, least and most; how far down (her face's heights); the tape's speed at the end
  smear: [0.1, 0.18, 1.5, 2.2],      // seconds, least and most; how far sideways (her face's widths); the tape's speed at the end
  stutter: [2, 4, 2, 3],             // frames repeated, least and most; each shown for least and most frames (and now and then one again)
  from: [0.42, 1.3],        // where her lunge begins: how near (the lens's lunge, 0..1) and how far past her place toward the edge (her face's widths)
  to: 0.957,                // and where it ends (the lunge of her face full on the page, a hair past 0.95)
  jitter: [0.012, 2.2],     // HOLD: her tremor, a new one every frame: of her lunge, and of her head (degrees)
  glitch: {
    freeze: [1, 2, 2, 3],   // frames held: least and most of them, each held least and most frames, then skipped back onto the clock
    burst: [1, 2, 3, 5, 1.6, 2.4],   // frames run ahead: least and most, how many frames long, how much faster; then held until the clock comes up
    reverse: [1, 2, 2, 3],  // twitches back: least and most, how many frames back (then forward again, three frames a frame)
    tears: [1, 2],          // one-frame tears: least and most
    kinds: ['scan', 'rgb', 'pop'],   // a scanline offset, the colours split, a hard pop of light
    pops: 1,                // at most this many pops (a pop is a flash: no more than 3 flashes a second, with the lamp's)
    clear: [2, 3],          // no glitch in the first frames of IN, nor in the last of OUT
  },
  sound: {
    semis: 3.5,             // the scream played faster or slower by up to this many semitones
    apart: 0.8,             // and at least this far from the one before
    gain: [-4, 0],          // its level (dB), drawn each time
    hot: 0.35,              // how often it is a hot one, driven into a little saturation
    drive: [1.8, 3.2],      // and how hard
    start: [0, 0.1],        // begun this far past the take's onset (seconds)
    spin: [0.3, 1.25, 0.5],     // IN: a tape spinning up, from this speed to this, by this share of IN; then down to its own as she lands
    rewind: 0.08,           // OUT: rewound fast to this share of what was heard
    ceiling: -3,            // no sample over this (dBFS)
    truePeak: -2.2,         // and no true peak over this (dBTP, 4x over-sampled; the limit is -1.5)
    lead: 1,                // frames from the clip's first frame (the picture as it was) to its sound's start: on the first frame that shows anything new
    fade: 0.0015,           // a jump in it, faded out and in over this (seconds): a stutter, not a click
    tearDrop: 0.5,          // how often a tear's sound is a dropout (else a stutter)
  },
  lampIn: [[0.03, 0.55], [0.07, 0]],   // the lamp dying as she comes: until when (seconds from the hit) how much of it is lit; out after the last
  lampBack: [[0.1, 0], [0.18, 0.75], [0.27, 0.15], [0.42, 1]],   // and back once she has gone: one pulse, then on
  calm: 0.6,                // with reduced motion: no IN, no OUT, no glitches; her face for this long, cut in and out
  // In the room (Tim: the same language on her where she stands, `atRoom`): what differs from the glass's
  room: {
    length: 1.2,            // seconds from the hit to the end, every time (the way out, a blink, the crack, her hair shut)
    source: 0.64,           // IN: her throw at what is before her, as long as it took before (0.16 s at 4x)
    inSpeed: [4, 4],        // (the speed is then drawn by inRate only)
    hold: [0.3, 0.45],      // HOLD: shaking with the scream (her pose at its peak)
    windup: [0.25, 0.8],    // the wait from the tap, least and most seconds: the lamp buzzes or the television glitches in it
    tellAt: [0.15, 0.7],    // when, as shares of the wait
    blink: [0.06, 0.1],     // gone after the way out (not after the rewind), least and most seconds; then where she stood
    crackWait: [0.04, 0.08],    // then her head cracks back after this long
    fall: 0.12,             // and her hair falls shut over this long
    push: [1.15, 1.3, 0.12, 0.45],   // the camera pushed in toward her to this, least and most; in over IN and this; back over this from OUT
    crouch: [1.1, 0.55],    // the crouch: how far down to her knees (live.js kneel), how far bent over (hunch, radians)
    smear: [1.7, 0.6],      // the smear: how far her head is whipped round (radians, yaw) and rolled with it
  },
};
const Z = 2147483000;
// (a style is written only when it changes: Chrome takes every write, the same value again included, as a change of
// the page's style, and works it out anew for the next frame; the scare writes its layers every frame. What was
// written is kept by element; every write of the scare's to these elements goes through here.)
const written = new WeakMap();
const css = (el, s) => {
  let was = written.get(el);
  if (!was) written.set(el, (was = {}));
  for (const k in s) {
    if (was[k] === s[k]) continue;
    was[k] = s[k];
    el.style[k] = s[k];
  }
};
/** A number 0..1 that is always the same for the same `n` (what she does while she is held is no dice thrown per frame: a moment of it can be asked for again). */
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class Scare3D {
  /**
   * `her()`: `{ live, front, sound, jo, shown, again }` as they are now (the page's own; any of them may not be
   * there yet. `jo`: jo.js's man, for where he is and what he sees; `shown`: is the Ghost pad on; `again`: is the
   * page starting over). `still()`: true for someone who asked for less motion. `base`: where the heads are.
   */
  constructor({ her, still = () => false, base = 'assets/scare3d/' }) {
    this.her = her;
    this.still = still;
    this.base = base;
    this.head = null;
    this.picture = null;
    this.normal = null;
    this.state = faceState();
    this.running = false;
    this.held = null;
    /** Which of the two this one is: 'room' (where she stands, at what is before her) or 'lens' (at the glass, and held). */
    this.mode = 'room';
    /** When she goes back, seconds in (at the glass: not until she is let go). */
    this.back = T.HOLD;
    /** How much of her has to be drawn for the scare although she is hidden, 0..1 (main.js draws her by at least this). */
    this.shows = 0;
    this.failed = null;
    this.dom = null;
    this.t0 = 0;
    this.seed = 1;
    this.count = 0;
    this.last = { lunge: 1, jaw: 0.3, jolt: 1 };
    this.onKey = (e) => {
      if (e.key === 'Escape') this.release();
    };
    // (a tab that is not seen is drawn no more frames: it is over at once, not by the clock)
    this.onHide = (e) => {
      if (document.hidden || e.type === 'pagehide') this.end();
    };
    // (anything the player does calls off a second fright that is waiting: `mini`)
    this.onAct = () => this.cancelMini();
  }

  /** The head (the first of `names` there is) and its pictures; then her face, on her. False if there is none. */
  async load(names, set = 'full') {
    try {
      const name = (names ?? []).find((n) => HEADS.includes(n)) ?? HEADS[0];
      if (!name) throw new Error('no head');
      const { HEAD } = await import(`./assets/scare3d/${name}.js`);
      // (packed by scripts/proof/25-shrink.mjs: its numbers come back as the arrays FORMAT.md describes)
      if (HEAD.packed && !HEAD.pos) Object.assign(HEAD, (await unpack(HEAD.packed)).arrays);
      const half = set === 'half';
      const picture = (file) => {
        const img = new Image();
        img.decoding = 'async';
        return new Promise((resolve, reject) => {
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`${file} did not load`));
          img.src = new URL(`${this.base}${file}`, document.baseURI).href;
        });
      };
      const bumps = (half && HEAD.pictures.normalHalf) || HEAD.pictures.normal;
      const [img, normal] = await Promise.all([
        picture((half && HEAD.pictures.half) || HEAD.pictures.full),
        // (a head without its normal picture is still a head)
        bumps ? picture(bumps).catch((e) => (console.warn(`scare3d: ${e.message}`), null)) : null,
      ]);
      // (decoded once, here, before they go up: a picture not yet decoded is decoded again in each frame it goes up in, for
      // each copy of her (20-27 ms a 2048 picture); decoded, one goes up in 3-6 ms. The colour one as a picture, the normal
      // one's numbers as they are (these pictures carry no colour profile: the same numbers either way). Where it cannot
      // be done, the picture itself.)
      const decoded = (pic, plain) =>
        pic && typeof createImageBitmap === 'function'
          ? createImageBitmap(pic, plain ? { colorSpaceConversion: 'none' } : undefined).catch(() => pic)
          : pic;
      const [bitmap, bumpsMap] = await Promise.all([decoded(img, false), decoded(normal, true)]);
      this.head = HEAD;
      this.picture = bitmap;
      this.normal = bumpsMap;
      this.attach();
      return this.ready;
    } catch (e) {
      this.failed = String(e.message || e).slice(0, 200);
      console.warn(`scare3d: ${this.failed}`);
      return false;
    }
  }

  /**
   * Her face on every copy of her there is by now (the one out before the room comes later than the one in it), a piece
   * a frame: her face on a copy (its programs), then each of its pictures. Called as often as is liked; the work is
   * done in frames of its own (`piece()`), never in the call.
   */
  attach() {
    if (!this.head || this.failed || this.attaching) return;
    this.attaching = requestAnimationFrame(() => {
      this.attaching = 0;
      if (this.piece()) this.attach();
    });
  }

  /** The next piece of `attach()`'s work. True if one was done (there may be more). */
  piece() {
    if (!this.head || this.failed) return false;
    const { live, front } = this.her();
    try {
      if (live && live.ready && !live.face) return !!(live.face = new Face(live.gl, this.head, this.picture, this.state, this.normal));
      if (live?.face && live.face.lay()) return true;
      const twin = front?.ready ? front.twin : null;
      if (twin && !twin.face) {
        twin.face = new Face(twin.gl, this.head, this.picture, this.state, this.normal);
        // (front.js aims its lens at a point of her face and fills the page with her face from brow to chin: it is
        // told this head's. A head that screams is longer than one with its mouth shut, and its mouth is lower in
        // it: the point given is the one that puts the middle of this face in the middle of the page.)
        const F = front.constructor;
        const h = this.head;
        if (F.MOUTH && F.BROW_CHIN && h.chin && h.eyeL && h.eyeR) {
          const brow = (h.eyeL[1] + h.eyeR[1]) / 2 + 0.026;
          const tall = brow - h.chin[1];
          const aim = [0, (brow + h.chin[1]) / 2 - 0.047 * tall, h.mouth ? Math.max(h.mouth[2], h.chin[2]) : h.chin[2]];
          const m = twin.face.fit;
          F.MOUTH = [0, 1, 2].map((k) => m[k] * aim[0] + m[4 + k] * aim[1] + m[8 + k] * aim[2] + m[12 + k]);
          F.BROW_CHIN = tall * Math.hypot(m[4], m[5], m[6]);
        }
        return true;
      }
      return !!twin?.face?.lay();
    } catch (e) {
      this.failed = String(e.message || e).slice(0, 300);
      console.warn(`scare3d: ${this.failed}`);
      if (live?.face) live.face = null;
      if (front?.twin?.face) front.twin.face = null;
      return false;
    }
  }

  /** Can it play now? (Her face is on her. What the one at the glass needs besides: `lensReady`.) */
  get ready() {
    if (this.failed || !this.head) return false;
    this.attach();
    const { live } = this.her();
    return !!(live && live.ready && live.face?.laid);
  }

  /** Is there the second copy of her, with her face, and the lens she is brought through? */
  get lensReady() {
    if (!this.ready) return false;
    const { front } = this.her();
    return !!(front && front.ready && front.twin?.face?.laid && typeof front.lunge === 'number');
  }

  /** Which of the two it would be now: at the glass only when she has arrived there; on her way out she is still the room's. */
  pick() {
    const { live } = this.her();
    if (!live || !this.lensReady) return 'room';
    const reach = live.constructor.REACH ?? 3;
    return live.twinned && live.outside && live.out > reach - Scare3D.AT_GLASS ? 'lens' : 'room';
  }

  /** Is she turned to Jo, where he can see her? (Then the one in the room is for him.) */
  facing() {
    const { live, jo } = this.her();
    const h = jo && !jo.gone ? jo.head : null;
    if (!live || !h) return false;
    const dx = h[0] - live.at.x;
    const dz = h[2] - live.at.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.2) return false;
    // (she faces +z turned by her yaw: live.js)
    const toward = (Math.sin(live.at.yaw) * dx + Math.cos(live.at.yaw) * dz) / d;
    return toward > Scare3D.TO_JO && !!jo.sees(live.at.x, live.at.z);
  }

  /** Is she held at the glass at this moment (from the tap until she is let go)? */
  get holding() {
    return this.running && this.mode === 'lens' && this.back === Infinity && !this.clip;
  }

  /** The layers over the page that are the scare's own: what dims the room behind her, the dark round her face, and the flash. */
  layers() {
    if (this.dom) return this.dom;
    const app = document.getElementById('app') ?? document.body;
    const { front } = this.her();
    const dim = document.createElement('div');
    dim.id = 'scare3d-dim';
    dim.setAttribute('aria-hidden', 'true');
    css(dim, { position: 'fixed', inset: '-6vmax', pointerEvents: 'none', opacity: '0', display: 'none', background: 'radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.9) 70%, #000 100%)' });
    const flash = document.createElement('i');
    flash.id = 'scare3d-flash';
    flash.setAttribute('aria-hidden', 'true');
    css(flash, { position: 'fixed', inset: '-6vmax', zIndex: String(Z + 2), pointerEvents: 'none', opacity: '0', display: 'none', background: '#dfe9ff', mixBlendMode: 'screen' });
    // (over her: the dark her face comes out of. What is round her face so near, her shoulders and the hair on them, was never made to be seen from here.)
    const shade = document.createElement('div');
    shade.id = 'scare3d-shade';
    shade.setAttribute('aria-hidden', 'true');
    css(shade, { position: 'fixed', inset: '-6vmax', pointerEvents: 'none', opacity: '0', display: 'none' });
    // Where they are in the page: the dim under her canvas and the dark round her face over it, both under the
    // page's pads and words. While she comes and screams all three are lifted over everything (`lift`); held at
    // the glass they are let down again, so that the pad that lets her go is seen and is hers to be pressed.
    if (front?.el?.parentNode) {
      front.el.before(dim);
      front.el.after(shade);
      app.append(flash);
    } else app.append(dim, shade, flash);
    return (this.dom = { app, dim, shade, flash });
  }

  /** How loud the scream is `t` seconds into it, 0..1 (a little smoothed: a jaw is not a loudspeaker). */
  loud(t) {
    const { sound } = this.her();
    let e = null;
    try {
      e = sound?.envelope?.(sound.scareAt?.name ?? 'scare', 60) ?? null;
    } catch {
      e = null;
    }
    if (!e || !e.length) {
      // (no sound here: a scream's shape all the same)
      return t < 0 ? 0 : t < 0.08 ? t / 0.08 : t < 0.75 ? 0.75 + 0.2 * Math.sin(t * 23) : Math.max(0, 0.9 - (t - 0.75) * 5);
    }
    let sum = 0;
    let n = 0;
    for (let k = -3; k <= 0; k++) {
      const i = Math.floor(t * 60) + k;
      sum += i >= 0 && i < e.length ? e[i] : 0;
      n++;
    }
    return sum / n;
  }

  /** The next of the bag `name` of `list`: all of a bag is drawn before any of it comes again. */
  static draw(name, list) {
    const bags = (Scare3D.bags ??= {});
    if (!bags[name]?.length) {
      const b = [...list];
      for (let i = b.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [b[i], b[j]] = [b[j], b[i]];
      }
      bags[name] = b;
    }
    return bags[name].pop();
  }

  /**
   * At the glass, "where is she": for a wait of `W` seconds, where she comes in from, the one sound in the wait (a
   * breath or a step, hard to one side; when it lies, to the other side than hers), when it is heard, where her
   * mouth ends on the page and how her layer is rolled. `Scare3D.FIX_ENTRY` / `FIX_LIE`: those (for the strips).
   */
  huntFor(W) {
    const list = Scare3D.ABOVE ? Scare3D.ENTRY : Scare3D.ENTRY.filter((e) => e !== 'above');
    const entry = typeof Scare3D.FIX_ENTRY === 'string' && Scare3D.AIM[Scare3D.FIX_ENTRY] ? Scare3D.FIX_ENTRY : Scare3D.draw(Scare3D.ABOVE ? 'entry' : 'entry3', list);
    const lie = typeof Scare3D.FIX_LIE === 'boolean' ? Scare3D.FIX_LIE : Scare3D.draw('lie', Scare3D.LIE);
    const truth = entry === 'left' ? -1 : entry === 'right' ? 1 : Math.random() < 0.5 ? -1 : 1;
    const [a, b, before, after] = Scare3D.CUE;
    const cueAt = Math.max(after, Math.min(W - before, W * (a + Math.random() * (b - a))));
    const [xs, ys, rs] = Scare3D.AIM[entry];
    const pick = ([lo, hi]) => lo + Math.random() * (hi - lo);
    return { wait: W, entry, lie, cue: Math.random() < 0.5 ? 'breath' : 'step', cueSide: lie ? -truth : truth, cueAt, at: [pick(xs), pick(ys)], roll: pick(rs) };
  }

  /**
   * The clip of one hit (`SCARE_CLIP`), drawn from `seed`: how many frames (of 60 a second) IN, HOLD and OUT take,
   * the frame shown at every frame (`d`, in frames, glitched), the glitches and tears, and the scream's draws
   * (take, pitch, level, heat, start) with where in the take it is at every frame shown (`audioAt`). `calm`:
   * reduced motion, cut in and out. The same plan makes the picture (`atClip`) and the sound (sound.js `renderClip`).
   */
  static clipPlan(seed, calm = false, takes = ['scare'], kind = 'lens') {
    const C = kind === 'room' ? { ...SCARE_CLIP, ...SCARE_CLIP.room, crouch: SCARE_CLIP.crouch, smear: SCARE_CLIP.smear } : SCARE_CLIP;
    const G = C.glitch;
    const S = C.sound;
    let s = (seed >>> 0) % 2147483647 || 1;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const pick = ([a, b]) => a + rnd() * (b - a);
    const count = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const frames = (x) => Math.max(1, Math.round(x * 60));
    const N = Math.round(C.length * 60);
    const inSpeed = pick(C.inSpeed);
    const outSpeed = pick(C.outSpeed);
    const inRate = calm ? 1 : pick(C.inRate);
    const inT = calm ? 0 : frames(C.source / (inSpeed * inRate));
    const holdT = calm ? frames(C.calm) : frames(pick(C.hold));
    // (the way out: drawn, never the one before; `Scare3D.FIX_EXIT`, a name: that one, for the strips and the film)
    let exit = 'cut';
    if (!calm) {
      const fix = typeof Scare3D.FIX_EXIT === 'string' && C.exits.includes(Scare3D.FIX_EXIT) ? Scare3D.FIX_EXIT : null;
      exit = fix ?? C.exits[Math.floor(rnd() * C.exits.length)];
      if (!fix && exit === Scare3D.lastExit) exit = C.exits[(C.exits.indexOf(exit) + 1) % C.exits.length];
      Scare3D.lastExit = exit;
    }
    const seq = [];
    if (exit === 'stutter') {
      for (let i = 0, m = count(C.stutter[0], C.stutter[1]); i < m; i++) {
        for (let j = 0, k = count(C.stutter[2], C.stutter[3]); j < k; j++) seq.push(i);
        if (i > 0 && rnd() < 0.5) seq.push(i - 1);
      }
    }
    const outT = calm ? 0 : exit === 'rewind' ? frames(C.source / outSpeed) : exit === 'stutter' ? seq.length : frames(pick(C[exit]));
    const outStart = inT + holdT;
    const outEnd = outStart + outT;
    const d = Array.from({ length: N + 2 }, (_, n) => n);
    const marks = [];
    const tears = [];
    if (!calm) {
      const used = new Uint8Array(N + 4);
      const parts = [[G.clear[0], inT], [inT, outStart], ...(exit === 'rewind' ? [[outStart, outEnd - G.clear[1]]] : [])];
      // (a place for a glitch `len` frames long, wholly inside one of IN, HOLD and OUT, and `before` frames clear before it)
      const place = (len, before = 0) => {
        for (let i = 0; i < 40; i++) {
          const [a, b] = parts[Math.floor(rnd() * parts.length)];
          const lo = a + before;
          const span = b - len - lo;
          if (span < 0) continue;
          const at = lo + Math.floor(rnd() * (span + 1));
          let ok = true;
          for (let j = at - before; j <= at + len && ok; j++) ok = !used[j];
          if (!ok) continue;
          for (let j = at - before; j <= at + len; j++) used[j] = 1;
          return at;
        }
        return -1;
      };
      for (let i = 0, n = count(G.freeze[0], G.freeze[1]); i < n; i++) {
        const k = count(G.freeze[2], G.freeze[3]);
        const at = place(k);
        if (at < 0) continue;
        for (let j = 1; j < k; j++) d[at + j] = at;
        marks.push(['freeze', at, k]);
      }
      for (let i = 0, n = count(G.burst[0], G.burst[1]); i < n; i++) {
        const m = count(G.burst[2], G.burst[3]);
        const v = pick([G.burst[4], G.burst[5]]);
        const e = (m - 1) * v;
        const len = Math.ceil(e) + 1;
        const at = place(len);
        if (at < 0) continue;
        for (let j = 0; j < len; j++) d[at + j] = at + Math.min(j * v, e);
        marks.push(['burst', at, len]);
      }
      for (let i = 0, n = count(G.reverse[0], G.reverse[1]); i < n; i++) {
        const r = count(G.reverse[2], G.reverse[3]);
        const len = 2 * r + 1;
        const at = place(len, r);
        if (at < 0) continue;
        for (let j = 1; j <= r; j++) d[at + j] = at - j;
        for (let j = 1; j <= r; j++) d[at + r + j] = Math.min(at + r + j, at - r + 3 * j);
        marks.push(['reverse', at, len]);
      }
      const want = count(G.tears[0], G.tears[1]);
      let pops = 0;
      for (let i = 0; i < 30 && tears.length < want; i++) {
        const lo = G.clear[0];
        const at = lo + Math.floor(rnd() * Math.max(1, outEnd - G.clear[1] - lo));
        if (tears.some((q) => Math.abs(q[0] - at) < 6)) continue;
        let kind = G.kinds[Math.floor(rnd() * G.kinds.length)];
        if (kind === 'pop' && pops >= G.pops) kind = 'scan';
        if (kind === 'pop') pops++;
        tears.push([at, kind, 0.6 + 0.4 * rnd(), Math.floor(rnd() * 997), rnd() < S.tearDrop ? 'drop' : 'stutter']);
      }
      // (the stutter: its frames shown again and again, the last but one torn, its sound stuttering with it)
      if (exit === 'stutter') {
        seq.forEach((v, j) => (d[outStart + j] = outStart + v));
        const at = outStart + seq.length - 2;
        for (let i = tears.length - 1; i >= 0; i--) if (tears[i][0] >= outStart || Math.abs(tears[i][0] - at) < 6) tears.splice(i, 1);
        while (tears.length > G.tears[1] - 1) tears.shift();
        tears.push([at, rnd() < 0.5 ? 'scan' : 'rgb', 0.8 + 0.2 * rnd(), Math.floor(rnd() * 997), 'stutter']);
      }
    }
    const sigma = (x) => (x < inT ? 1 - Math.pow(1 - x / inT, C.ease) : x < outStart ? 1 : x < outEnd ? (exit === 'rewind' ? 1 - (x - outStart) / outT : 1) : 0);
    const phaseOf = (x) => (x < inT ? 'in' : x < outStart ? 'hold' : x < outEnd ? 'out' : 'gone');
    // The scream: never the same pitch twice, nor the same take
    let semis = 0;
    const was = Scare3D.lastSemis;
    for (let i = 0; i < 30; i++) {
      semis = (rnd() * 2 - 1) * S.semis;
      if (was === undefined || Math.abs(semis - was) >= S.apart) break;
    }
    Scare3D.lastSemis = semis;
    const list = takes.length ? takes : ['scare'];
    let take = list[Math.floor(rnd() * list.length)];
    if (list.length > 1 && take === Scare3D.lastTake) take = list[(list.indexOf(take) + 1) % list.length];
    Scare3D.lastTake = take;
    const gainDb = calm ? S.gain[1] - 2 : pick(S.gain);
    const hot = !calm && rnd() < S.hot;
    const drive = hot ? pick(S.drive) : 0;
    const start = pick(S.start);
    const rate = Math.pow(2, semis / 12);
    // where in the take (seconds past its onset) at every frame shown: spun up through IN, at its own speed in
    // HOLD, rewound fast through OUT (faster as it goes)
    const [s0, s1, sm] = S.spin;
    const spin = (u) => (u < sm ? s0 + (s1 - s0) * Math.pow(u / sm, 1.5) : s1 + (1 - s1) * smooth(u, sm, 1));
    const STEP = 0.05;
    const table = [start];
    for (let x = 0; x < outStart + 1; x += STEP) table.push(table[table.length - 1] + (rate * (x < inT ? spin((x + STEP / 2) / inT) : 1) * STEP) / 60);
    const along = (x) => {
      const i = Math.max(0, x) / STEP;
      const k = Math.min(Math.floor(i), table.length - 2);
      return table[k] + (table[k + 1] - table[k]) * (i - k);
    };
    const top = along(outStart);
    const home = start + (top - start) * S.rewind;
    // (OUT, by the way out: rewound; slowed like a tape stopped, or spun up (the crouch, the smear); the stutter's frames each its own sound)
    const sp = exit === 'crouch' || exit === 'smear' ? C[exit][3] : 1;
    const outA = (u) => top + ((rate * outT) / 60) * (u + ((sp - 1) * u * u) / 2);
    const most = seq.length ? Math.max(...seq) + 1 : 0;
    const audioAt = (x) =>
      x <= outStart ? along(x) : exit === 'rewind' ? (x < outEnd ? top - (top - home) * Math.pow((x - outStart) / outT, 1.3) : home) : exit === 'stutter' ? top + (rate * Math.min(x - outStart, most)) / 60 : outA(outT ? Math.min(1, (x - outStart) / outT) : 1);
    const exitOf = (x) => (x >= outStart && x < outEnd && outT ? { kind: exit, u: (x - outStart) / outT } : null);
    // (the room's own draws, after all the rest: a glass plan from the same seed is as it was)
    const R = SCARE_CLIP.room;
    const blink = pick(R.blink);
    const crackWait = pick(R.crackWait);
    const push = pick(R.push);
    const whip = rnd() < 0.5 ? -1 : 1;
    return { seed, kind, blink, crackWait, push, whip, calm, length: C.length, N, inSpeed, inRate, exit, seq, exitOf, outSpeed, inT, holdT, outT, outStart, outEnd, d, marks, tears, take, semis, rate, gainDb, hot, drive, start, sigma, phaseOf, audioAt, sound: S };
  }

  /** The clip's frame `t` seconds after its hit: which frame it is, the frame shown (frames, glitched), how far into her pose, which part, where in the take, a tear. */
  clipFrame(t) {
    const C = this.clip;
    const n = clamp(Math.floor(t * 60 + 1e-6), 0, C.N);
    const x = C.d[n];
    return { n, x, sigma: C.sigma(x), phase: C.phaseOf(x), a: C.audioAt(x), tear: C.tears.find((q) => q[0] === n) ?? null };
  }

  /** How loud take `name` is `a` seconds past its onset, 0..1 (its envelope, a little smoothed), or a scream's shape without sound. */
  loudAt(name, a) {
    const { sound } = this.her();
    let e = null;
    try {
      e = sound?.envelope?.(name, 60) ?? null;
    } catch {
      e = null;
    }
    if (!e || !e.length) return a < 0 ? 0 : a < 0.08 ? a / 0.08 : a < 0.75 ? 0.75 + 0.2 * Math.sin(a * 23) : Math.max(0, 0.9 - (a - 0.75) * 5);
    const t = a + (sound?.onsetOf?.(name) ?? 0);
    let sum = 0;
    for (let k = -2; k <= 0; k++) {
      const i = Math.floor(t * 60) + k;
      sum += i >= 0 && i < e.length ? e[i] : 0;
    }
    return sum / 3;
  }

  /** Is she turned to the lens (after a scare at the glass she stays so, until she is moved)? */
  get facingLens() {
    const { live } = this.her();
    if (!live) return null;
    const f = LIVE.camera.forward;
    const d = Math.atan2(Math.sin(live.at.yaw - Math.atan2(-f[0], -f[2])), Math.cos(live.at.yaw - Math.atan2(-f[0], -f[2])));
    return Math.abs(d) < 0.3;
  }

  /** What of the page's pads and words may come over her face: where each is (measured at the tap, when nothing is to be laid out again). */
  measureUi() {
    this.ui = [...document.querySelectorAll('#deck .pad, #stage, #caption, #label')].map((el) => {
      const r = el.getBoundingClientRect();
      return { el, r: [r.left, r.top, r.right, r.bottom] };
    });
  }

  /** What every one of them begins with. `mode`: 'room' or 'lens', or nothing: by where she is. */
  begin(mode) {
    this.mode = mode === 'lens' && this.lensReady ? 'lens' : mode === 'room' ? 'room' : this.pick();
    this.running = true;
    this.calm = !!this.still();
    this.last = { lunge: 1, jaw: 0.3, jolt: 1, twist: 1 };
    const h = this.her();
    this.wasShown = h.shown !== false;
    this.twitched = -1;
    // At the glass the lamp dies (if it is on) as she is snapped in, not before.
    this.lampWas = (this.mode === 'lens' || this.mode === 'room') && typeof h.lamp === 'function' && !!h.lamp();
    /**
     * The windup (docs/proof/scare-research.md): seconds from the tap to the start of the hit. The tap answers at
     * once (the beds cut, her head twitches; at the glass the television's picture hiccups and the lamp buzzes),
     * and the hit lands after it, at no time the player can learn. A second tap in it strikes at once (`strike`).
     * `?windup=0`: none (the hit at the tap, as it was).
     */
    this.lead = this.windup();
    this.hunt = this.mode === 'lens' ? this.huntFor(this.lead) : null;
    // (at the glass she is not just gone at the tap: she leaves, one of four ways, then is gone: `leaveAt`)
    this.leave = this.hunt && !this.calm ? Scare3D.leaveFor() : null;
    this.hidden = !!this.hunt && !this.leave;
    // (at the glass the hit is one clip, drawn now; its sound is made from it too: sound.js `scare` takes `clipNext`)
    const takes = ['scare', 'scare_room', 'scare_far'].filter((n) => h.sound?.buffers?.[n]);
    // (in the room too, its own kind of clip: `atRoom`)
    this.clip = this.hunt || this.mode === 'room' ? Scare3D.clipPlan(typeof Scare3D.FIX_SEED === 'number' ? Scare3D.FIX_SEED : (performance.now() * 1000) | 0, this.calm, takes, this.hunt ? 'lens' : 'room') : null;
    const RW = SCARE_CLIP.room.tellAt;
    // (`Scare3D.FIX_TELL`, {kind, at}: one held, for the film)
    this.tell = this.mode === 'room' ? (Scare3D.FIX_TELL ? { ...Scare3D.FIX_TELL } : { kind: Math.random() < 0.5 ? 'buzz' : 'tv', at: this.lead * (RW[0] + Math.random() * (RW[1] - RW[0])) }) : null;
    if (h.sound) h.sound.clipNext = this.clip;
    // (at the glass, each hit of this page load a step closer: `Scare3D.ZOOM_STEPS`; `?zoom=` holds one for tests)
    this.zoom = this.hunt ? Scare3D.ZOOM ?? Scare3D.ZOOM_STEPS[Math.min(Scare3D.lensHits, Scare3D.ZOOM_STEPS.length - 1)] : 1;
    if (this.hunt) Scare3D.lensHits++;
    this.hitSeen = false;
    this.phase = null;
    this.ticks = 0;
    this.faceBox = null;
    this.struck = false;
    this.fromLeave = false;
    /** Seconds from the tap to the scream (scare.js sounds it so that its onset is on the hit: `hitIn`). */
    this.screamIn = 0;
    /** Seconds from the tap to the hit (her face at the lens; in the room, her scream thrown out): the scream's onset is put there (sound.js `scare(at, hit)`). */
    this.hitIn = this.lead + (this.clip ? 0 : this.mode === 'lens' ? T.HIT : T.SCREAM);
    this.pose = this.wrench();
    // (the twitch of her head on the tap: 3 to 6 degrees in all, any way, most of it a roll)
    const deg = Math.PI / 180;
    const way = [(Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.4), (Math.random() * 2 - 1) * 0.6, (Math.random() * 2 - 1) * 0.5];
    const size = (Scare3D.ARM_TWITCH[0] + Math.random() * (Scare3D.ARM_TWITCH[1] - Scare3D.ARM_TWITCH[0])) * deg / Math.hypot(...way);
    this.armTwist = way.map((x) => x * size);
    // (how the end goes: at the glass her silent stare; in the room her stare, and how far back she slides, in how many jumps)
    this.endStare = this.mode === 'lens' ? Scare3D.END_STARE[0] + Math.random() * (Scare3D.END_STARE[1] - Scare3D.END_STARE[0]) : Scare3D.ROOM_STARE[0] + Math.random() * (Scare3D.ROOM_STARE[1] - Scare3D.ROOM_STARE[0]);
    this.slideBy = Scare3D.SLIDE[0] + Math.random() * (Scare3D.SLIDE[1] - Scare3D.SLIDE[0]);
    this.slideN = Math.random() < 0.5 ? 3 : 4;
    this.slid = 0;
    this.joltWay = { roll: (Math.random() < 0.5 ? -1 : 1) * (Scare3D.JOLT[0] + Math.random() * (Scare3D.JOLT[1] - Scare3D.JOLT[0])), px: Scare3D.JOLT[2] + Math.random() * (Scare3D.JOLT[3] - Scare3D.JOLT[2]), dir: Math.random() * 2 * Math.PI };
    this.back = this.mode === 'lens' ? Infinity : this.lead + T.HOLD + this.endStare;
    this.done = new Set();
    this.cancelMini();
    const L = h.live?.constructor;
    if (this.mode === 'lens' && L?.NEAR && !this.nearWas) this.nearWas = [...L.NEAR];
    if (this.mode === 'lens') {
      addEventListener('keydown', this.onKey);
      document.addEventListener('visibilitychange', this.onHide);
      addEventListener('pagehide', this.onHide);
    }
  }

  /**
   * Her head as it is wrenched in this one: `roll`, `yaw`, `pitch` (radians, about her face's own way), and a
   * second wrench later on while she is held (`jerk`: when, seconds into it, and how much more), or none. Never
   * as it was in the one before: to the other side, or `Scare3D.TWIST[1]` farther round or less.
   */
  wrench() {
    const [least, most, apart, yaw, up, down, jerk] = Scare3D.TWIST;
    const deg = Math.PI / 180;
    const was = Scare3D.lastRoll;
    let roll = 0;
    for (let i = 0; i < 40; i++) {
      roll = (Math.random() < 0.5 ? -1 : 1) * (least + Math.random() * (most - least));
      if (was === undefined || Math.abs(roll - was) > apart) break;
    }
    Scare3D.lastRoll = roll;
    const side = Math.sign(roll);
    return {
      roll: roll * deg,
      // (her face turned a little away from the way her head lolls, or toward it; and up or down)
      yaw: (Math.random() * 2 - 1) * yaw * deg,
      pitch: (down + Math.random() * (up - down)) * deg,
      jerk: Math.random() < jerk ? { at: 0.5 + Math.random() * 1.1, roll: side * (10 + Math.random() * 14) * deg, yaw: (Math.random() * 2 - 1) * 14 * deg } : null,
    };
  }

  /**
   * The windup of this one, seconds (`Scare3D.WINDUP`: at the glass, where she is gone for it, 0.8 to 4, drawn
   * evenly and never within 0.4 of the one before; in the room 0.08 to 0.2). `Scare3D.FIX_WIND`, a number: that (for the
   * strips); `?windup=0`: none.
   */
  windup() {
    if (typeof Scare3D.FIX_WIND === 'number') return Scare3D.FIX_WIND;
    if (Scare3D.NO_WINDUP) return 0;
    if (this.mode === 'room') return SCARE_CLIP.room.windup[0] + Math.random() * (SCARE_CLIP.room.windup[1] - SCARE_CLIP.room.windup[0]);
    const [least, most, skew, apart] = Scare3D.WINDUP;
    const was = Scare3D.lastWind;
    let w = least;
    for (let i = 0; i < 40; i++) {
      w = least + Math.pow(Math.random(), skew) * (most - least);
      if (was === undefined || Math.abs(w - was) > apart) break;
    }
    Scare3D.lastWind = w;
    return w;
  }

  /** In its windup (tapped, the hit not yet come)? */
  get winding() {
    if (!this.running) return false;
    const t = this.held !== null ? this.held : (performance.now() - this.t0) / 1000;
    return t < this.lead && t < this.back;
  }

  /** A second tap in the windup: the hit now. Seconds from now to the hit's moment (scare.js puts the scream on it), or null. */
  strike() {
    if (!this.winding) return null;
    const t = this.held !== null ? this.held : (performance.now() - this.t0) / 1000;
    const S0 = this.clip ? 0 : this.mode === 'lens' ? T.HIT : T.SCREAM;
    this.lead = t;
    this.struck = true;
    this.fromLeave = !!this.leaving;
    this.hitIn = t + S0;
    if (this.mode !== 'lens') this.back = this.lead + T.HOLD + this.endStare;
    return S0;
  }

  /** The end's moments, seconds after `back`: at the glass [stare over, head cracked back, glitched out, lamp back]; in the room [slid back, head cracked back, hair shut, over]. */
  ends() {
    const crack = Scare3D.CRACK_FRAMES / 60;
    if (this.mode === 'lens') {
      const a = this.endStare;
      return [a, a + crack, a + crack + Scare3D.OUT, a + crack + Scare3D.OUT + Scare3D.LAMP_BACK[Scare3D.LAMP_BACK.length - 1][0]];
    }
    const a = Scare3D.SLIDE[2];
    return [a, a + crack, a + crack + Scare3D.FALL, a + crack + Scare3D.FALL + 0.12];
  }

  /** When it is all over, seconds from the tap (held at the glass: not until she is let go). */
  over() {
    if (this.clip) return this.lead + this.clip.length;
    return this.back === Infinity ? Infinity : this.back + this.ends()[3];
  }

  /** Begins one, by where she is. False if one runs. */
  fire() {
    if (this.running || !this.ready) return false;
    this.held = null;
    this.begin();
    this.count++;
    this.t0 = performance.now();
    this.seed = (this.t0 * 1000) | 0 || 1;
    // The tap's answer, at once: the beds and the television's sound cut; at the glass the lamp buzzes and the
    // picture on the set hiccups, and now and then something faint is heard in the wait (else nothing at all).
    const h = this.her();
    // (at the glass she is gone, "where is she": the beds step down, the television's picture stops where it is,
    // and the pads that may come over her face are measured now, while nothing is to be laid out again)
    // (Tim, 2026-12-11: the scare plays on top; the beds, the music and the television's sound keep playing:
    // `Scare3D.KEEP_BEDS`. False brings back the drop-out.)
    const cut = !Scare3D.KEEP_BEDS;
    if (this.hunt) {
      if (cut) {
        if (h.sound?.steps) h.sound.steps(Scare3D.STEPS);
        else h.sound?.drop?.(true);
      }
      h.tv?.('freeze');
      this.frozen = true;
      this.measureUi();
    } else if (cut) h.sound?.drop?.(true);
    this.dropped = cut;
    const frame = (now) => {
      if (!this.running || this.held !== null) return;
      const t = (now - this.t0) / 1000;
      if (this.back === Infinity) this.watch();
      if (t >= this.over()) return this.end(true);
      this.at(t);
      requestAnimationFrame(frame);
    };
    this.at(0);
    requestAnimationFrame(frame);
    return true;
  }

  /**
   * Lets her go, held at the glass: her hair falls shut and she is back where she stood. (The one in the room
   * ends by itself.) False if there was nothing to let go.
   */
  release() {
    if (!this.holding && !(this.clip && this.winding)) return false;
    // (let go in the windup: it is called off, the beds come back)
    if (this.winding) {
      if (this.held === null && this.dropped) this.her().sound?.drop?.(false, undefined, 0.4);
      this.dropped = false;
      this.end();
      return true;
    }
    // (a clip, once its hit has come, runs to its end)
    if (this.clip) return false;
    const t = this.held !== null ? this.held : (performance.now() - this.t0) / 1000;
    this.back = Math.max(t, this.lead + T.HIT + T.LEAST - T.SCREAM);
    this.breath(false);
    // (her scream and the stinger cut dead: the silence of her stare)
    if (this.held === null) this.her().sound?.scareCut?.(0.008);
    return true;
  }

  /** Held at the glass: what lets her go besides the pad. She is hidden; the page starts over; she is sent away. */
  watch() {
    const h = this.her();
    const shown = h.shown !== false;
    const reach = h.live?.constructor.REACH ?? 3;
    if ((this.wasShown && !shown) || h.again || !h.live || h.live.out < reach - Scare3D.AT_GLASS - 0.3 || document.hidden) this.release();
    this.wasShown = shown;
  }

  /** The sound of her held there, if the page has one (sound.js `scareHold(on)`: her breath, looping, until it is told off). */
  breath(on) {
    if (!!this.breathing === on) return;
    this.breathing = on;
    try {
      this.her().sound?.scareHold?.(on);
    } catch {
      // (held in silence is still held)
    }
  }

  /**
   * Puts everything where it is `t` seconds into a scare and leaves it there (for a still, or stepping by hand);
   * `null` lets go of everything at once. `mode`: which of the two ('room', 'lens'), when it is the first of them;
   * without it, by where she is. Held at the glass it stays held however large `t` is, until `release()`.
   */
  frame(t, mode) {
    if (t === null || t === undefined) return this.end();
    if (!this.ready) return false;
    if (!this.running || this.held === null || (mode && mode !== this.mode)) {
      if (this.running) this.end();
      this.begin(mode);
      this.seed = 20241;
      // (stepped at the glass: what a tap does to the page, without its sounds: the television stopped, the pads measured)
      if (this.hunt) {
        this.her().tv?.('freeze');
        this.frozen = true;
        this.measureUi();
      }
    }
    this.held = t;
    if (t >= this.over()) {
      this.end();
      return false;
    }
    this.at(t);
    return true;
  }

  rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed / 2147483647) * 2 - 1;
  }

  /**
   * Held at the glass, `h` seconds: is she in one of her jerks, and how far into it (`a`, 0..1, sharp up and a
   * little slower down)? They come at no beat. Each has its own way: `x`, `y`, `r` (-1..1: where her head goes
   * and how it rolls), `bite` (her jaw: snapped wider, or shut), `head` (is it her head that jerks, or only her
   * face that twitches).
   */
  twitch(h) {
    const slot = Scare3D.TWITCH[0];
    const i = Math.floor(h / slot);
    const n = i * 7 + (this.seed % 97);
    if (h < 0.35 || hash(n) > Scare3D.TWITCH[1]) return null;
    const at = i * slot + hash(n + 1) * (slot - Scare3D.TWITCH[2]);
    const u = (h - at) / Scare3D.TWITCH[2];
    if (u < 0 || u > 1) return null;
    const a = u < 0.25 ? u / 0.25 : 1 - smooth(u, 0.25, 1);
    return { i, a, x: hash(n + 2) * 2 - 1, y: hash(n + 3) * 2 - 1, r: hash(n + 4) * 2 - 1, bite: hash(n + 5) * 1.5 - 0.5, head: hash(n + 6) < 0.6 };
  }

  /**
   * Held, `h` seconds: the small jerks of her wrenched head, [roll, yaw, pitch] radians or null. Each slot of
   * `Scare3D.TICK[0]` seconds or so (no two the same length) she is still, or her head is snapped a few degrees
   * and held so until the next: no swing between, no beat.
   */
  tick(h) {
    const [slot, likely, most] = Scare3D.TICK;
    // (slots of their own lengths: where the next begins is pushed about by a hash)
    const i = Math.floor(h / slot + 0.6 * hash(Math.floor(h / slot) * 3 + 11));
    const n = i * 13 + (this.seed % 89);
    if (hash(n) > likely) return null;
    const d = (most * Math.PI) / 180;
    return [(hash(n + 1) * 2 - 1) * d, (hash(n + 2) * 2 - 1) * d * 0.7, (hash(n + 3) * 2 - 1) * d * 0.5];
  }

  /** Everything, `t` seconds from the tap. */
  at(t) {
    const { live, front, sound } = this.her();
    if (!live) return this.end();
    const lens = this.mode === 'lens';
    if (lens && !front) return this.end();
    if (this.clip) return lens ? this.atClip(t) : this.atRoom(t);
    const calm = this.calm;
    const st = this.state;
    const back = this.back;
    // (`raw`: from the tap. `t`: from the start of the hit, after the windup (`lead`); under 0 she is armed and
    // waiting. Her scream is at `S0`; it is over, and she is held, from `HOLD`. `g`: since she was let go at the
    // glass, or since her stare in the room was over; the end's moments are `ends()`.)
    const raw = t;
    t = raw - this.lead;
    const played = this.held === null;
    const once = (key, fn) => {
      if (played && !this.done.has(key)) {
        this.done.add(key);
        fn();
      }
    };
    const P = this.pose ?? { roll: 0, yaw: 0, pitch: 0, jerk: null };
    const S0 = lens ? T.HIT : T.SCREAM;
    const HOLD = S0 + T.HOLD - T.SCREAM;
    const k = clamp((t - S0) / (HOLD - S0), 0, 1);   // how far through the scream
    const going = raw >= back;
    const armed = t < 0 && !going;
    const g = going ? raw - back : 0;
    const [e1, e2, e3] = this.ends();
    // (held at the glass: for how long, her breath as it comes and goes, and a jerk if she is in one)
    let held = lens && !going && t > HOLD ? t - HOLD : 0;
    // ("where is she": held, what she does steps at a few frames a second, against the smooth room)
    if (held > 0 && this.hunt && !calm) held = Math.floor(held * Scare3D.HELD_FPS) / Scare3D.HELD_FPS;
    const settled = smooth(held, 0, 0.45);
    const breath = held > 0 ? 0.5 - 0.5 * Math.cos((held * 2 * Math.PI) / Scare3D.BREATH) : 0;
    const tw = held > 0 && !calm ? this.twitch(held) : null;
    this.ticks++;
    const hunt = this.hunt;
    // ("where is she": gone from the tap until the hit; the one sound in the wait, hard to one side)
    this.hidden = !!hunt && armed;
    if (hunt && armed && raw >= hunt.cueAt)
      once('cue', () => sound?.play?.(hunt.cue === 'step' ? `step_${'abc'[Math.floor(Math.random() * 3)]}` : 'breath', { gain: Scare3D.CUE_GAIN[hunt.cue], pan: hunt.cueSide }));
    // ---- her hair, and where she is thrown or brought
    let part;
    if (armed) part = 0;
    else if (going) part = g < e2 ? 1 : lens ? 0 : 1 - smooth(g - e2, 0, Scare3D.FALL);
    else part = calm ? 1 : out3(t / (lens ? S0 : T.PART));
    if (tw) part -= 0.12 * tw.a;
    if (typeof live.hairPart === 'number') live.hairPart = part;
    let lunge = 0;
    if (lens) {
      let stare;
      if (armed) stare = 0;
      else if (going) {
        // (let go: she stays, silent, as she was; then glitches out in jumps away from the lens, not drawn between)
        if (g < e2) lunge = this.last.lunge;
        else {
          const steps = Scare3D.OUT_STEPS;
          const i = Math.floor(((g - e2) / Scare3D.OUT) * steps.length);
          lunge = calm ? this.last.lunge * (1 - clamp((g - e2) / Scare3D.OUT, 0, 1)) : i >= steps.length ? 0 : steps[i] * this.last.lunge;
        }
        stare = lunge > 0 ? 1 : 0;
      } else {
        stare = calm ? 1 : out3(t / S0);
        // (a jerk of her head: it is let off the lens a little way, and snaps back to it)
        if (tw && tw.head) stare = 1 - Scare3D.JERK * tw.a;
        // (one snap from her standing at the glass to her face: in a few jumps, `Scare3D.SNAP`, each held for a
        // frame or so by the clock, not drawn between; she goes on coming a little all through the scream; held,
        // she hangs there a breath back from it, nearer and farther as she breathes)
        if (calm) lunge = 0.94 * smooth(t, 0, 0.3);
        else {
          const steps = hunt ? Scare3D.IN.map((x) => x[0]) : Scare3D.SNAP;
          const i = Math.min(steps.length - 1, Math.floor((t / S0) * steps.length));
          // (landed a hair past 0.95, so that her quiver about it never takes her back under: at 0.95 + 0.05 k, the
          // quiver's first half wave held her just under her full face for 50-70 ms after the hit)
          lunge = t < S0 ? steps[i] : 0.957 + 0.043 * k;
          // (from the edge: each jump nearer her place on the page, too)
          this.inOut = hunt && t < S0 ? Scare3D.IN[i][1] : 0;
          if (t > S0 && held <= 0) lunge += 0.006 * Math.sin(t * 41) * (1 - k);
          lunge -= settled * (0.034 - 0.016 * breath);
          if (tw) lunge += 0.022 * tw.a * tw.y;
          lunge = clamp(lunge, 0, 1);
        }
        this.last.lunge = lunge;
      }
      if (typeof live.stare === 'number') live.stare = stare;
      front.lunge = lunge;
    } else if (typeof live.jolt === 'number') {
      // (in the room: she is thrown at what is before her as the scream begins, a little past where she stays,
      // shaking with it; she holds it, staring, when the scream is over; she comes up again after she has slid back)
      let jolt = 0;
      if (armed) jolt = 0;
      else if (going) jolt = g < e2 ? this.last.jolt : this.last.jolt * (1 - smooth(g - e2, 0, Scare3D.FALL));
      else if (calm) jolt = 0.7 * smooth(t, 0, 0.3);
      else if (t >= T.SCREAM) {
        const u = (t - T.SCREAM) / 0.07;
        jolt = out3(u) * (0.84 + 0.16 * Math.exp(-Math.pow((u - 1) / 0.8, 2))) + (t < HOLD ? this.rnd() * 0.035 * (1 - 0.6 * k) : 0);
      }
      jolt = clamp(jolt, 0, 1);
      if (!going) this.last.jolt = jolt;
      live.jolt = jolt;
      // (the slide back: `slideN` jumps, feet still, over the first `SLIDE[2]` seconds after her stare)
      if (going && !Scare3D.STAY && g < e1 + 0.2) {
        const n = this.slideN;
        const want = Math.min(n, Math.floor((g / e1) * n + 0.5));
        if (want > this.slid && typeof live.slide === 'function') {
          const by = (this.slideBy * (want - this.slid)) / n;
          live.slide(-Math.sin(live.at.yaw) * by, -Math.cos(live.at.yaw) * by);
          this.slid = want;
        }
      }
    }
    // ---- her head, wrenched on her neck: snapped to it with the hit (a little past it, and back), and so it
    // stays; held at the glass, it ticks with small jerks at no beat, and may be wrenched farther once. Armed, it
    // has only twitched. At the end it cracks back to where it was, in two frames.
    if (Array.isArray(live.twist)) {
      if (armed) live.twist = lens || raw < Scare3D.ROOM_TWITCH ? [...this.armTwist] : [0, 0, 0];
      else {
        let by = 0;
        if (going) {
          by = g < e1 ? this.last.twist : g < e2 && !calm ? 0.45 * this.last.twist : 0;
          if (g >= e1) once('crack', () => sound?.crack?.(1));
        } else if (calm) by = t >= S0 ? 1 : 0;
        else if (t >= S0 * 0.5) by = 1 + Scare3D.TWIST_OVER * Math.exp(-(t - S0 * 0.5) / 0.06) + 0.06 * this.rnd() * (1 - k) * (held > 0 || t > HOLD ? 0 : 1);
        if (!going) this.last.twist = by;
        let [r, y, p] = [P.roll * by, P.yaw * by, P.pitch * by];
        const now = held > 0 ? held : 0;
        if (P.jerk && !going && !calm && now >= P.jerk.at) {
          const j = Math.min(1, (now - P.jerk.at) / 0.03);
          r += P.jerk.roll * j;
          y += P.jerk.yaw * j;
        }
        if (going && g < e1 && this.lastJerk) [r, y] = [r + this.lastJerk[0] * by, y + this.lastJerk[1] * by];
        if (!going) this.lastJerk = P.jerk && now >= P.jerk.at && !calm ? [P.jerk.roll, P.jerk.yaw] : null;
        const tick = now > 0 && !going && !calm ? this.tick(now) : null;
        if (tick) {
          r += tick[0];
          y += tick[1];
          p += tick[2];
        }
        if (tw && tw.head) {
          r += 0.22 * tw.a * tw.r;
          p += 0.1 * tw.a * tw.y;
        }
        live.twist = [r, y, p];
      }
    }
    // ---- her face (not yet while she is armed: until the hit she is as she was)
    st.show = armed || (lens && going && lunge <= 0) ? 0 : 1;
    const lensWay = [-LIVE.camera.forward[0], -LIVE.camera.forward[1], -LIVE.camera.forward[2]];
    // (at the glass her eyes are on the lens, and off it for an instant in a jerk; in the room on what is before her)
    st.gaze = lens ? (tw ? [lensWay[0] + 0.22 * tw.a * tw.x, lensWay[1] + 0.14 * tw.a * tw.y, lensWay[2]] : lensWay) : null;
    // (while her hair cannot part, her face comes through it)
    st.pull = typeof live.hairPart === 'number' ? 0 : 0.06 * part;
    if (st.pull > 0) st.show = Math.min(st.show, part);
    // her jaw: nearly shut as she comes, thrown open with the scream, then as loud as the scream is; held, it
    // works with her breath, and snaps wider or shut in a jerk; let go, it shuts in two jerks as she stares
    let since = t - S0;
    const heard = sound?.scareAt;
    if (played && heard && Math.abs(heard.now + (heard.onset ?? 0) * 1000 - (this.t0 + (this.lead + S0) * 1000)) < 300) since = (performance.now() - heard.now) / 1000 - (heard.onset ?? 0) - 0.02;
    let open = clamp(0.2 + 0.86 * Math.pow(this.loud((since + (heard?.onset ?? 0)) * (heard?.rate ?? 1)), 0.6), 0, 1);
    if (held > 0) {
      const rest = Scare3D.JAW_HELD[0] + Scare3D.JAW_HELD[1] * breath + (calm ? 0 : 0.03 * Math.sin(held * 31) * breath);
      open = open + (rest - open) * smooth(held, 0.05, 0.7);
      if (tw) open = clamp(open + 0.42 * tw.a * tw.bite, 0.04, 1);
    }
    let jaw;
    if (armed) jaw = 0;
    else if (going) {
      if (lens) jaw = g >= e2 ? 0 : g < e1 * 0.3 ? this.last.jaw : g < e1 * 0.65 ? this.last.jaw * 0.5 : 0.1;
      else jaw = this.last.jaw * (1 - smooth(g, 0, 0.4));
    } else {
      jaw = t < S0 ? 0.07 : 0.07 + (open - 0.07) * out3((t - S0) / 0.05);
      if (!calm && t > S0 && held <= 0) jaw = clamp(jaw + this.rnd() * 0.03, 0, 1);
      this.last.jaw = jaw;
    }
    st.jaw = jaw;
    // The scare's own light. At the glass there is none: see below. In the room it is her own: her face is as
    // pale as it is dead, from whatever side it is seen.
    const near = armed ? 0 : going ? (lens ? smooth(lunge, 0.15, 0.9) : 1 - smooth(g - e2, 0, Scare3D.FALL)) : lens ? smooth(lunge, 0.15, 0.9) : calm ? 1 : out3(t / T.PART);
    const spike = calm || t < S0 || going ? 0 : Math.max(0, 1 - (t - S0) / 0.16);
    const lit = live.lit?.light;
    const lamp = clamp(lit?.lamp?.[0] ?? 1, 0, 1);
    const tv = lit?.tv ?? [1, 1, 1];
    const tvMost = Math.max(tv[0], tv[1], tv[2], 1e-3);
    const [steady, burst] = lens ? [Scare3D.GLASS, Scare3D.FLASH] : [Scare3D.PALE, Scare3D.PALE_FLASH];
    const alive = held > 0 ? 1 - settled * (0.1 - 0.07 * breath) + (tw ? 0.12 * tw.a : 0) : 1;
    const gl = ((steady * near * (0.82 + 0.18 * lamp) + burst * spike) * alive) / (1 + 0.6 * (1 - lamp));
    st.glass = [0, 1, 2].map((i) => gl * (Scare3D.COLD[i] * (1 - Scare3D.ROOM) + Scare3D.ROOM * (lamp * Scare3D.WARM[i] + (1 - lamp) * 1.25 * (tv[i] / tvMost) * Scare3D.COLD[i])));
    st.wide = lens ? 0 : 1;
    if (lens) {
      // At the glass there is no light of the scare's own. Armed, the lamp buzzes (a few uneven dips); at the hit
      // it dies, flickering (unless it is out already), and the television is what lights her face: its colour
      // of the moment, from its side of the picture, flickering as a picture does; and the little the room gives
      // back. The cold light she has out there has no source once the lamp is out, and goes with it. Let go, it
      // is out until she has gone, then comes back in three uneven pulses (`LAMP_BACK`).
      const h = this.her();
      let dark = 0;
      const flickerEnd = Scare3D.FLICKER[Scare3D.FLICKER.length - 1][0];
      if (this.lampWas) {
        if (armed) dark = hunt ? (this.ticks <= 1 ? Scare3D.TAP_DIP : 0) : calm || raw > Scare3D.BUZZ ? 0 : Scare3D.BUZZ_DIP * hash(Math.floor(raw * 45) + this.count * 7);
        else if (going) {
          if (g < e3) dark = 1;
          else if (calm) dark = 1 - smooth(g - e3, 0, 0.5);
          else {
            dark = 0;
            for (const [until, on] of Scare3D.LAMP_BACK) {
              if (g - e3 < until) {
                dark = 1 - on;
                break;
              }
            }
          }
        } else if (calm) dark = smooth(t, 0, flickerEnd);
        else if (t < flickerEnd) {
          for (const [until, on] of Scare3D.FLICKER) {
            if (t < until) {
              dark = 1 - on;
              break;
            }
          }
        } else dark = 1;
        h.lamp(dark);
      }
      if (going && g >= e2) once('beds', () => (this.dropped && sound?.drop?.(false, undefined, Scare3D.BEDS_BACK[0]), (this.dropped = false)));
      if (going && this.frozen) once('tv', () => (h.tv?.('free'), (this.frozen = false)));
      const off = this.lampWas ? dark : 1;
      const flick = calm ? 1 : 0.86 + 0.14 * hash(Math.floor(raw * 20) + this.count * 13);
      const shown = armed || (going && lunge <= 0) ? 0 : 1;
      st.glass = [0, 0, 0];
      st.key = tv.map((c) => c * Scare3D.KEY * flick * (0.35 + 0.65 * off) * shown);
      st.bounce = Scare3D.BOUNCE.map((c) => c * shown);
      st.nearOn = 1 - off;
      if (this.nearWas) live.constructor.NEAR = this.nearWas.map((v, i) => (i < 3 ? v * (1 - off) : v));
    } else if (going && g >= e1) once('beds', () => (this.dropped && sound?.drop?.(false, undefined, Scare3D.BEDS_BACK[1]), (this.dropped = false)));
    // ---- she is drawn although hidden (from the hit)
    this.shows = armed ? 0 : going ? (lens ? (lunge > 0 ? 1 : 0) : 1 - smooth(g - e2, 0, Scare3D.FALL)) : clamp(t / 0.03, 0, 1);
    const app = this.dom?.app ?? document.getElementById('app') ?? document.body;
    // ---- the camera's jolt at the hit: one decaying impulse, a little roll and a few pixels, over a quarter of a
    // second by the clock, then still
    const ju = t - S0;
    const jd = calm || going || ju < 0 || ju > Scare3D.JOLT[4] ? 0 : Math.exp(-ju / 0.06) * Math.cos(2 * Math.PI * 11 * ju) * (1 - ju / Scare3D.JOLT[4]);
    const J = this.joltWay;
    css(app, { transform: Math.abs(jd) > 0.005 ? `translate(${(J.px * jd * Math.cos(J.dir)).toFixed(1)}px, ${(J.px * jd * Math.sin(J.dir)).toFixed(1)}px) rotate(${(J.roll * jd).toFixed(2)}deg)` : '' });
    if (!lens) return;
    // ---- at the glass: the room stays behind her, out of focus as she comes; held, a jerk of hers stirs her hair
    if (tw && tw.i !== this.twitched) {
      this.twitched = tw.i;
      if (played) live.hairWhip?.(0.3 + 0.3 * Math.abs(tw.r));
    }
    if (held > 0 && played) this.breath(true);
    const d = this.layers();
    // (lifted over the whole page while she comes and screams; let down under its pads and words once she is
    // held, and not lifted at all while armed: the pad that strikes, or calls it off, is to be pressed)
    const lift = !armed && (back - this.lead < HOLD || t <= HOLD + Scare3D.LET_DOWN) && !(going && lunge <= 0);
    const view = document.getElementById('view');
    // (the page's size as main.js last measured it (`boxes`): read here, after the styles just written, it would
    // have the browser lay out the whole page again, every frame)
    const A = this.her().boxes?.().app;
    const W = A?.w || d.app.clientWidth || innerWidth;
    const H = A?.h || d.app.clientHeight || innerHeight;
    // (drawn out of focus by the page itself when it can (main.js `defocus`, in its last pass); else a CSS blur, in
    // half pixels so that, held, it stays as it is)
    const blurPx = near > 0.01 ? Scare3D.BLUR * Math.min(W, H) * near : 0;
    const h = this.her();
    if (h.defocus) h.defocus(blurPx);
    else if (view) css(view, { filter: blurPx ? `blur(${(Math.round(blurPx * 2) / 2).toFixed(1)}px)` : '' });
    // ("where is she": her mouth's place on the page, from the edge she came in at; let go, back to the middle as the
    // camera jumps back. Her face that far too close, and its box on the page.)
    const fill = (front.constructor.FACE_FILL ?? 0.85) * (hunt ? Scare3D.CLOSE : 1);
    const face = Math.min(W, H) * fill;
    let mx = 0.5;
    let my = front.constructor.MOUTH_AT ?? 0.54;
    if (hunt) {
      const way = { left: [-1, 0], right: [1, 0], bottom: [0, 1], above: [0, -1] }[hunt.entry];
      const out = (this.inOut ?? 0) * face * 0.8;
      const w = going ? (this.last.lunge > 0 ? lunge / this.last.lunge : 0) : armed ? 0 : 1;
      mx = 0.5 + (hunt.at[0] + (way[0] * out) / W - 0.5) * w;
      // (from below: up from the room picture's lower edge, which on a phone held upright is over its pads)
      const B = this.her().boxes?.();
      const floor = hunt.entry === 'bottom' && B?.box && B?.page ? clamp((B.box.bottom - B.page.top) / H, 0.5, 1) - 1 : 0;
      my += (hunt.at[1] + floor + (way[1] * out) / H - my) * w;
      if ('aim' in front) front.aim = [mx - 0.5, my - (front.constructor.MOUTH_AT ?? 0.54)];
      // (the camera flinches back after the jolt: her face a little smaller, in two frames, and so it stays; drawn so,
      // not scaled on the page, where her layer's edge would show through her face)
      const flinch = calm || going ? 0 : clamp((t - S0 - Scare3D.FLINCH[2]) / Scare3D.FLINCH[1], 0, 1);
      if ('fill' in front) front.fill = armed ? null : fill * (1 - Scare3D.FLINCH[0] * flinch);
      // (her face from brow to below her chin about her mouth, turned with her layer: its box on the page)
      const up = hunt.entry === 'above' ? -1 : 1;
      const cy = my * H - up * 0.33 * face;
      this.faceBox = armed ? null : [Math.round(mx * W - 0.5 * face), Math.round(cy - 0.68 * face), Math.round(face), Math.round(1.36 * face)];
      // (what of the pads and words is over it: dimmed while she is there)
      const fb = this.faceBox;
      const dim = !fb || (going && lunge <= 0) ? '' : String(held > Scare3D.LET_DOWN ? Scare3D.DIM_UI[1] : Scare3D.DIM_UI[0]);
      for (const u of this.ui ?? []) {
        const over = fb && u.r[2] > fb[0] && u.r[0] < fb[0] + fb[2] && u.r[3] > fb[1] && u.r[1] < fb[1] + fb[3];
        // (at once: the page fades some of them by a transition, which would leave them over her face for its length)
        css(u.el, { opacity: over ? dim : '', transition: over && dim ? 'none' : '' });
      }
    }
    // (the dark round her face: an oval about it, as wide and as tall as front.js makes her face on this page)
    const rx = (face * Scare3D.SHADE[0]).toFixed(0);
    const ry = (face * Scare3D.SHADE[1]).toFixed(0);
    // (round her face where it is: the shade is larger than the page by 6vmax each way)
    const edge = 0.06 * Math.max(W, H);
    const at = hunt ? `${(mx * W + edge).toFixed(0)}px ${(my * H - (hunt.entry === 'above' ? -0.3 : 0.3) * face + edge).toFixed(0)}px` : '50% 50%';
    css(d.shade, { display: 'block', zIndex: lift ? String(Z + 1) : '', opacity: (Scare3D.SHADE[2] * smooth(lunge, 0.5, 0.95)).toFixed(3), background: `radial-gradient(${rx}px ${ry}px at ${at}, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%, rgba(0,0,0,0.75) 160%)` });
    if (front.el) {
      css(front.el, { zIndex: lift ? String(Z) : '' });
      if (calm || armed || lunge <= 0) css(front.el, { transform: '' });
      else {
        // her head, a little over its size as she arrives (the push goes past her face as it lands, and comes
        // back: the overshoot); held, the whole of her layer goes with her jerks
        const over = 1 + Scare3D.OVERSHOOT * Math.exp(-Math.pow((t - S0 - 0.02) / 0.05, 2)) + 0.02 * (going ? 1 : k);
        let roll = 0;
        let shift = '';
        if (held > 0 && tw) {
          roll = 2.6 * tw.a * tw.r;
          shift = ` translate(${(0.7 * tw.a * tw.x).toFixed(2)}vmax, ${(0.5 * tw.a * tw.y).toFixed(2)}vmax)`;
        }
        // ("where is she": rolled about her mouth, as she came in (from above, upside down); after the jolt the
        // camera flinches back a little, in two frames, and stays so)
        let scale = over;
        let origin = '50% 45%';
        if (hunt) {
          // (her face larger than the page and against its edge: her layer is only ever made larger, about her mouth,
          // never turned or moved, or its edge would show through her; her jerks are her head's own)
          origin = `${(mx * 100).toFixed(2)}% ${(my * 100).toFixed(2)}%`;
          roll = 0;
          shift = '';
          scale = Math.max(1, over);
        }
        css(front.el, { transformOrigin: origin, transform: `rotate(${roll.toFixed(2)}deg) scale(${scale.toFixed(3)})${shift}` });
      }
    }
  }

  /**
   * The clip in the room (Tim: the glass's language on her, where she stands): the same plan (`clipPlan(.., 'room')`)
   * on her body, the way she faces. Armed: her head twitched, and the lamp buzzes or the television glitches at a
   * moment drawn in the wait. IN: she is thrown at what is before her and her head wrenched, at the drawn speed;
   * HOLD: shaking with the scream; OUT, one of the ways out: rewound (pose and scream backwards); a crouch (down to
   * her knees, then gone); a stutter (her frames again and again, one torn, then gone); a smear (her head and body
   * whipped sideways, the room's colours split, then gone). Gone: a blink, then she is where she stood (she never
   * moved), her head still wrenched; it cracks back, and her hair falls shut. The camera pushes in toward her for
   * the hit and eases back (main.js `view`, `push`).
   */
  atRoom(raw) {
    const h = this.her();
    const { live, sound } = h;
    const C = this.clip;
    const R = SCARE_CLIP.room;
    const calm = this.calm;
    const st = this.state;
    const played = this.held === null;
    const once = (key, fn) => {
      if (played && !this.done.has(key)) {
        this.done.add(key);
        fn();
      }
    };
    const t = raw - this.lead;
    const armed = t < 0;
    const P = this.pose ?? { roll: 0, yaw: 0, pitch: 0 };
    this.ticks++;
    // the wind-up's tell: the lamp buzzes (dipping unevenly as it does) or the television's picture glitches
    const tell = this.tell;
    let dark = 0;
    // (and over before the hit: the lamp's dips stop TELL_CLEAR[0] frames before it, the television's glitch begins
    // no later than TELL_CLEAR[1] s before it, so the hit's first frame is hers alone)
    const [clearF, clearTv] = Scare3D.TELL_CLEAR;
    if (armed && tell && raw >= (tell.kind === 'buzz' ? tell.at : Math.min(tell.at, this.lead - clearTv))) {
      if (tell.kind === 'buzz') {
        once('tell', () => sound?.buzz?.());
        if (!calm && raw < tell.at + Scare3D.BUZZ && raw < this.lead - clearF / 60) dark = Scare3D.BUZZ_DIP * hash(Math.floor(raw * 45) + this.count * 7);
      } else once('tell', () => h.tv?.(Math.random() < 0.5 ? 'hiccup' : 'drop'));
    }
    if (this.lampWas) h.lamp(dark);
    const f = armed ? null : this.clipFrame(t);
    if (f) this.hitSeen = true;
    this.phase = f ? f.phase : 'wait';
    this.sigma = f ? f.sigma : 0;
    const ex = f && !calm ? C.exitOf(f.x) : null;
    const exitNow = ex?.kind ?? null;
    const eu = ex?.u ?? 0;
    const shown = !!f && f.phase !== 'gone';
    const sg = shown ? f.sigma : 0;
    // (after the way out: how long since; gone for a blink, unless it was rewound; then her head cracks back)
    const after = f && f.phase === 'gone' ? t - C.outEnd / 60 : -1;
    const blink = C.exit === 'rewind' || calm ? 0 : C.blink;
    this.hidden = after >= 0 && after < blink;
    const crackAt = blink + C.crackWait;
    const fell = after >= 0 ? smooth(after - crackAt - Scare3D.CRACK_FRAMES / 60, 0, R.fall) : 0;
    // her whole body's scare pose (live.js `scareHit`, docs/proof/scare-poses/README.md), one of five, never the one
    // before, played on the clip's clock (its frames held, run ahead, twitched back like the rest): snapped in and
    // held through IN and HOLD, let go through OUT, or for the rewind its snap-in run backwards
    if (!calm && typeof live.scareHit === 'function') {
      const len = C.outEnd / 60;
      if (shown && !this.poseName) this.poseName = live.scareHit(len, Scare3D.poseFor(live.constructor.SCARE_POSES));
      if (shown && this.poseName) {
        const SP = live.constructor.SCARE_POSE ?? { attack: 0.1, exitShare: 0.3, exit: [0.15, 0.35] };
        const ef = clamp(len * SP.exitShare, SP.exit[0], SP.exit[1]) / len;
        const A = Math.min(1 - ef, SP.attack / len);
        // (its first step on the clip's very first frame, x 0: the frame the scream is heard on, as she is drawn a
        // frame after she is set; at x 0 nothing else of her has moved yet)
        const pt = f.x < C.outStart ? (Math.max(f.x, Scare3D.POSE_FIRST) / Math.max(1, C.outStart)) * (1 - ef) : exitNow === 'rewind' ? A * (1 - eu) : 1 - ef + ef * eu;
        live.scarePose = { name: this.poseName, t: clamp(pt, 0, 0.999), len };
      } else if (this.poseName && live.scarePose) live.scarePose = null;
    }
    // her hair parted while she is there, shut again after the crack
    if (typeof live.hairPart === 'number') live.hairPart = armed ? 0 : shown ? (calm ? 1 : smooth(sg, 0, 0.35)) : 1 - fell;
    if (typeof live.stare === 'number') live.stare = 0;
    // (the stutter's frames each its own tremor, the same each time it is shown again, and larger)
    const jit = shown && !calm && (f.phase === 'hold' || exitNow === 'stutter') ? SCARE_CLIP.jitter : null;
    const jk = exitNow === 'stutter' ? 2.5 : 1;
    const jn = f ? (exitNow === 'stutter' ? Math.floor(f.x) * 13 + 5 : f.n * 7) + (C.seed % 1009) : 0;
    // thrown at what is before her, a little past it as she lands, shaking with the scream
    const ju = t - C.inT / 60;
    let jolt = shown ? sg * (1 + (calm ? 0 : 0.12 * Math.exp(-Math.pow((ju - 0.03) / 0.05, 2)))) : 0;
    if (jit) jolt += jk * 0.06 * (hash(jn + 9) * 2 - 1);
    if (typeof live.jolt === 'number') live.jolt = clamp(jolt, 0, 1);
    // the crouch: down to her knees and bent over, fast
    const kneel = exitNow === 'crouch' ? R.crouch[0] * Math.pow(eu, 1.3) : 0;
    if (exitNow === 'crouch' || this.knelt) {
      live.kneel = kneel;
      live.hunch = exitNow === 'crouch' ? R.crouch[1] * eu : 0;
      this.knelt = exitNow === 'crouch';
    }
    // her head: twitched in the wait; wrenched as she comes; whipped round in the smear; rewound to half of it;
    // after, still wrenched until it cracks back to where it was, in two frames
    if (Array.isArray(live.twist)) {
      if (armed) live.twist = [...this.armTwist];
      else {
        let by;
        if (shown) by = exitNow === 'rewind' ? 0.45 + 0.55 * sg : calm ? 1 : smooth(sg, 0.2, 0.85) + Scare3D.TWIST_OVER * Math.exp(-Math.max(0, ju) / 0.06) * (ju >= 0 ? 1 : 0);
        else by = after < crackAt ? (C.exit === 'rewind' ? 0.45 : 0.6) : after < crackAt + Scare3D.CRACK_FRAMES / 60 ? 0.25 : 0;
        if (!shown && after >= crackAt) once('crack', () => sound?.crack?.(1));
        let [r, y, p] = [P.roll * by, P.yaw * by, P.pitch * by];
        if (jit) {
          const dg = (jk * jit[1] * Math.PI) / 180;
          r += (hash(jn + 1) * 2 - 1) * dg;
          y += (hash(jn + 2) * 2 - 1) * dg * 0.7;
          p += (hash(jn + 3) * 2 - 1) * dg * 0.5;
        }
        if (exitNow === 'smear') {
          y += C.whip * R.smear[0] * Math.pow(eu, 1.2);
          r += C.whip * R.smear[1] * Math.pow(eu, 1.2);
        }
        live.twist = [r, y, p];
      }
    }
    // her face under her hair, her jaw as loud as the scream is where the clip has it; shut again after
    st.show = armed || this.hidden ? 0 : 1;
    st.gaze = null;
    st.pull = typeof live.hairPart === 'number' ? 0 : 0.06 * (shown ? 1 : 1 - fell);
    let jaw = 0;
    if (shown) {
      const open = clamp(0.2 + 0.86 * Math.pow(this.loudAt(C.take, f.a), 0.6), 0, 1);
      jaw = 0.07 + (open - 0.07) * smooth(sg, 0.3, 0.9);
      if (jit) jaw = clamp(jaw + 0.05 * (hash(jn + 4) * 2 - 1), 0, 1);
      this.last.jaw = jaw;
    } else if (after >= 0) jaw = this.last.jaw * (1 - smooth(after, 0, 0.3));
    st.jaw = jaw;
    // her own pale light, and a burst of it as she lands
    const near = armed ? 0 : shown ? 1 : 1 - fell;
    const spike = calm || !shown || ju < 0 ? 0 : Math.max(0, 1 - ju / 0.16);
    const lit = live.lit?.light;
    const lamp = clamp(lit?.lamp?.[0] ?? 1, 0, 1);
    const tv = lit?.tv ?? [1, 1, 1];
    const tvMost = Math.max(tv[0], tv[1], tv[2], 1e-3);
    const gl = (Scare3D.PALE * near * (0.82 + 0.18 * lamp) + Scare3D.PALE_FLASH * spike) / (1 + 0.6 * (1 - lamp));
    st.glass = [0, 1, 2].map((i) => gl * (Scare3D.COLD[i] * (1 - Scare3D.ROOM) + Scare3D.ROOM * (lamp * Scare3D.WARM[i] + (1 - lamp) * 1.25 * (tv[i] / tvMost) * Scare3D.COLD[i])));
    st.wide = 1;
    this.shows = armed || this.hidden ? 0 : shown ? 1 : 1 - fell;
    // the room back once she has gone out: the beds (the clip's sound is cut dead there), the television's picture
    if (after >= 0) {
      once('beds', () => (this.dropped && sound?.drop?.(false, undefined, Scare3D.BEDS_BACK[1]), (this.dropped = false)));
      if (this.frozen) once('tv', () => (h.tv?.('free'), (this.frozen = false)));
    }
    // no tear in the picture (Tim: "not the RGB glitch ... just a normal white flash"; the plan's tears are its
    // sound's only); a clean white flash as she blinks out, over her blink and back
    h.tear?.(null);
    this.whiteFlash(after >= 0 ? after : null);
    // the camera: pushed in toward her for the hit (in as she comes, held, eased back as she goes), and its jolt as she lands
    const pin = calm || armed ? 0 : out3(clamp(t / (C.inT / 60 + R.push[2]), 0, 1));
    const pout = calm || armed ? 0 : smooth(t - C.outStart / 60, 0, R.push[3]);
    h.push?.(1 + (C.push - 1) * pin * (1 - pout));
    const app = this.dom?.app ?? document.getElementById('app') ?? document.body;
    const jd = calm || !shown || ju < 0 || ju > Scare3D.JOLT[4] ? 0 : Math.exp(-ju / 0.06) * Math.cos(2 * Math.PI * 11 * ju) * (1 - ju / Scare3D.JOLT[4]);
    const J = this.joltWay;
    css(app, { transform: Math.abs(jd) > 0.005 ? `translate(${(J.px * jd * Math.cos(J.dir)).toFixed(1)}px, ${(J.px * jd * Math.sin(J.dir)).toFixed(1)}px) rotate(${(J.roll * jd).toFixed(2)}deg)` : '' });
  }

  /**
   * At the glass, the zoom of this one (`this.zoom`, from `Scare3D.ZOOM_STEPS`) and where her mouth is put for it
   * (shares of the page), for a page `W` x `H`, her face's fill at 1x `base`, her mouth's place at 1x `ax`, `ay`.
   * Her face is grown about its middle (brow to chin) as it is at 1x, then her screaming mouth's box
   * (`Scare3D.MOUTH_BOX`) is pulled inside the page; and the zoom is no more than lets that box fit.
   */
  zoomAt(W, H, base, ax, ay) {
    const S = Math.min(W, H);
    const f1 = S * base;
    const [bw, bh, m, dx, dy] = Scare3D.MOUTH_BOX;
    const mg = m * S;
    const most = Math.min((W - 2 * mg) / (bw * f1), (H - 2 * mg) / (bh * f1));
    const zoom = Math.max(1, Math.min(this.zoom ?? 1, most));
    const f = f1 * zoom;
    const hw = 0.5 * bw * f + mg;
    const hh = 0.5 * bh * f + mg;
    // (the box's middle is off her mouth's: lower, her jaw open, and toward the way her head is rolled)
    const ox = ((this.pose?.roll ?? 0) < 0 ? -1 : 1) * dx * f;
    const oy = dy * f;
    const x = (2 * hw <= W ? clamp(ax * W + ox, hw, W - hw) : W / 2) - ox;
    const y = (2 * hh <= H ? clamp(ay * H + 0.33 * (f - f1) + oy, hh, H - hh) : H / 2) - oy;
    this.zoomUsed = zoom;
    return { zoom, at: [x / W, y / H] };
  }

  /** The clip at the glass, `raw` seconds from the tap: gone in the wait; then IN, HOLD, OUT as `clipPlan` has them; then gone, the room back. */
  atClip(raw) {
    const h = this.her();
    const { live, front, sound } = h;
    const C = this.clip;
    const calm = this.calm;
    const st = this.state;
    const played = this.held === null;
    const once = (key, fn) => {
      if (played && !this.done.has(key)) {
        this.done.add(key);
        fn();
      }
    };
    const t = raw - this.lead;
    const armed = t < 0;
    const hunt = this.hunt;
    const P = this.pose ?? { roll: 0, yaw: 0, pitch: 0 };
    this.ticks++;
    // (she leaves first (`leaveAt`), then is gone until the hit)
    // (`raw` may be a little under 0: a frame's time is when it began, which may be before the tap that began this)
    const lv = armed && this.leave && raw < this.leave.len ? clamp(raw / this.leave.len, 0, 1) : null;
    this.hidden = armed && lv === null;
    this.leaving = lv !== null ? this.leave.kind : null;
    if (armed && raw >= hunt.cueAt)
      once('cue', () => sound?.play?.(hunt.cue === 'step' ? `step_${'abc'[Math.floor(Math.random() * 3)]}` : 'breath', { gain: Scare3D.CUE_GAIN[hunt.cue], pan: hunt.cueSide }));
    const f = armed ? null : this.clipFrame(t);
    if (f) this.hitSeen = true;
    // (the pads measured again as she comes: the page may have moved them a little since the tap)
    if (f) once('ui', () => this.measureUi());
    // (and once more a few frames on: the Scare pad's name changes back as she shows, and may move them again)
    if (f && f.n >= 3) once('ui2', () => this.measureUi());
    this.phase = f ? f.phase : 'wait';
    this.sigma = f ? f.sigma : 0;
    // (which way out, and how far along it, 0..1)
    const ex = f && !calm ? C.exitOf(f.x) : null;
    const exitNow = ex?.kind ?? null;
    const eu = ex?.u ?? 0;
    const shown = !!f && f.phase !== 'gone';
    const sg = shown ? f.sigma : 0;
    const [L0, E0] = SCARE_CLIP.from;
    // (her hair parted and her eyes on the lens while she is there; in the pose, a tremor, a new one every frame)
    if (typeof live.hairPart === 'number') live.hairPart = shown ? smooth(sg, 0, 0.2) : 0;
    if (typeof live.stare === 'number') live.stare = shown ? 1 : 0;
    // (the stutter's frames each its own tremor, the same each time it is shown again, and larger)
    const jit = shown && !calm && (f.phase === 'hold' || exitNow === 'stutter') ? SCARE_CLIP.jitter : null;
    const jk = exitNow === 'stutter' ? 2.5 : 1;
    const jn = f ? (exitNow === 'stutter' ? Math.floor(f.x) * 13 + 5 : f.n * 7) + (C.seed % 1009) : 0;
    let lunge = shown ? L0 + (SCARE_CLIP.to - L0) * Math.pow(sg, 0.8) : 0;
    if (jit) lunge += jk * jit[0] * (hash(jn) * 2 - 1);
    lunge = clamp(lunge, 0, 1);
    front.lunge = lunge;
    this.last.lunge = lunge;
    // (how far past her place toward the edge she still is: her face's widths)
    // (struck in her leave: she comes from where she is, not from past the edge, so that she is never not there)
    const edgeOut = shown && !this.fromLeave ? E0 * Math.pow(1 - sg, 1.5) : 0;
    // her head wrenched on her neck as she comes, so in the pose, and back as she goes
    if (Array.isArray(live.twist)) {
      if (armed) live.twist = [...this.armTwist];
      else {
        const by = shown ? smooth(sg, 0.2, 0.85) : 0;
        let [r, y, p] = [P.roll * by, P.yaw * by, P.pitch * by];
        if (jit) {
          const dg = (jk * jit[1] * Math.PI) / 180;
          r += (hash(jn + 1) * 2 - 1) * dg;
          y += (hash(jn + 2) * 2 - 1) * dg * 0.7;
          p += (hash(jn + 3) * 2 - 1) * dg * 0.5;
        }
        live.twist = [r, y, p];
      }
    }
    // her face; her jaw as loud as the scream is where the clip has it
    st.show = shown ? 1 : 0;
    st.gaze = [-LIVE.camera.forward[0], -LIVE.camera.forward[1], -LIVE.camera.forward[2]];
    st.pull = typeof live.hairPart === 'number' ? 0 : shown ? 0.06 : 0;
    let jaw = 0;
    if (shown) {
      const open = clamp(0.2 + 0.86 * Math.pow(this.loudAt(C.take, f.a), 0.6), 0, 1);
      jaw = 0.07 + (open - 0.07) * smooth(sg, 0.3, 0.9);
      if (jit) jaw = clamp(jaw + 0.05 * (hash(jn + 4) * 2 - 1), 0, 1);
    }
    st.jaw = jaw;
    this.last.jaw = jaw;
    // The light: the lamp dies as she comes and is out while she is there; once she is gone it comes back in one
    // pulse. The television lights her face.
    const outAt = C.outEnd / 60;
    const table = (list, x, after) => {
      for (const [until, on] of list) if (x < until) return on;
      return after;
    };
    let dark = 0;
    if (this.lampWas) {
      if (armed) dark = this.ticks <= 1 ? Scare3D.TAP_DIP : 0;
      else if (t < outAt) dark = calm ? 1 : 1 - table(SCARE_CLIP.lampIn, t, 0);
      else dark = calm ? 0 : 1 - table(SCARE_CLIP.lampBack, t - outAt, 1);
      h.lamp(dark);
    }
    // the room back once she is gone: the beds (the clip's sound is cut dead there), the television's picture
    if (!armed && t >= outAt) {
      once('beds', () => (this.dropped && sound?.drop?.(false, undefined, Scare3D.BEDS_BACK[0]), (this.dropped = false)));
      if (this.frozen) once('tv', () => (h.tv?.('free'), (this.frozen = false)));
    }
    const lit = live.lit?.light;
    const tv = lit?.tv ?? [1, 1, 1];
    const off = this.lampWas ? dark : 1;
    const flick = calm ? 1 : 0.86 + 0.14 * hash(Math.floor(raw * 20) + this.count * 13);
    const on = shown ? 1 : 0;
    st.glass = [0, 0, 0];
    st.wide = 0;
    st.key = tv.map((c) => c * Scare3D.KEY * flick * (0.35 + 0.65 * off) * on);
    st.bounce = Scare3D.BOUNCE.map((c) => c * on);
    st.nearOn = 1 - off;
    if (this.nearWas) live.constructor.NEAR = this.nearWas.map((v, i) => (i < 3 ? v * (1 - off) : v));
    this.shows = on;
    // no tear in the picture, hers or the room's (Tim: "not the RGB glitch ... just a normal white flash"; the plan's
    // tears are its sound's only)
    h.tear?.(null);
    if ('tear' in front) front.tear = null;
    // the camera's jolt as she lands in the pose
    const app = this.dom?.app ?? document.getElementById('app') ?? document.body;
    const ju = t - C.inT / 60;
    const jd = calm || !shown || ju < 0 || ju > Scare3D.JOLT[4] ? 0 : Math.exp(-ju / 0.06) * Math.cos(2 * Math.PI * 11 * ju) * (1 - ju / Scare3D.JOLT[4]);
    const J = this.joltWay;
    css(app, { transform: Math.abs(jd) > 0.005 ? `translate(${(J.px * jd * Math.cos(J.dir)).toFixed(1)}px, ${(J.px * jd * Math.sin(J.dir)).toFixed(1)}px) rotate(${(J.roll * jd).toFixed(2)}deg)` : '' });
    const d = this.layers();
    const A = h.boxes?.().app;
    const W = A?.w || d.app.clientWidth || innerWidth;
    const H = A?.h || d.app.clientHeight || innerHeight;
    const near = shown ? smooth(lunge, 0.15, 0.9) : 0;
    const blurPx = near > 0.01 ? Scare3D.BLUR * Math.min(W, H) * near : 0;
    const view = document.getElementById('view');
    if (h.defocus) h.defocus(blurPx);
    else if (view) css(view, { filter: blurPx ? `blur(${(Math.round(blurPx * 2) / 2).toFixed(1)}px)` : '' });
    // where her mouth is on the page: her place by the edge she comes in at, and past it toward the edge as far as she still is
    const way = { left: [-1, 0], right: [1, 0], bottom: [0, 1], above: [0, -1] }[hunt.entry];
    const B = h.boxes?.();
    const floor = hunt.entry === 'bottom' && B?.box && B?.page ? clamp((B.box.bottom - B.page.top) / H, 0.5, 1) - 1 : 0;
    // (this one's zoom, and her mouth's place for it: `zoomAt`)
    const Zm = this.zoomAt(W, H, (front.constructor.FACE_FILL ?? 0.85) * Scare3D.CLOSE, hunt.at[0], hunt.at[1] + floor);
    const fill = (front.constructor.FACE_FILL ?? 0.85) * Scare3D.CLOSE * Zm.zoom;
    const face = Math.min(W, H) * fill;
    const out = edgeOut * face * 0.8;
    let mx = Zm.at[0] + (way[0] * out) / W;
    let my = Zm.at[1] + (way[1] * out) / H;
    // (the crouch: down out of the frame; the smear: sideways, out the way she came, or to the nearer side)
    if (exitNow === 'crouch') my += (Math.pow(eu, 1.6) * SCARE_CLIP.crouch[2] * 1.36 * face) / H;
    if (exitNow === 'smear') mx += ((way[0] || (hunt.at[0] < 0.5 ? -1 : 1)) * Math.pow(eu, 1.4) * SCARE_CLIP.smear[2] * face) / W;
    const MOUTH = front.constructor.MOUTH_AT ?? 0.54;
    if ('aim' in front) front.aim = shown ? [mx - 0.5, my - MOUTH] : [0, 0];
    if ('fill' in front) front.fill = shown ? fill : null;
    this.faceBox = shown ? [Math.round(mx * W - 0.5 * face), Math.round(my * H - 0.33 * face - 0.68 * face), Math.round(face), Math.round(1.36 * face)] : null;
    const fb = this.faceBox;
    for (const u of this.ui ?? []) {
      const m = 4;
      const over = fb && u.r[2] > fb[0] - m && u.r[0] < fb[0] + fb[2] + m && u.r[3] > fb[1] - m && u.r[1] < fb[1] + fb[3] + m;
      css(u.el, { opacity: over ? String(Scare3D.DIM_UI[0]) : '', transition: over ? 'none' : '' });
    }
    const rx = (face * Scare3D.SHADE[0]).toFixed(0);
    const ry = (face * Scare3D.SHADE[1]).toFixed(0);
    const edge = 0.06 * Math.max(W, H);
    css(d.shade, { display: 'block', zIndex: shown ? String(Z + 1) : '', opacity: (Scare3D.SHADE[2] * smooth(lunge, 0.5, 0.95) * on).toFixed(3), background: `radial-gradient(${rx}px ${ry}px at ${(mx * W + edge).toFixed(0)}px ${(my * H - 0.3 * face + edge).toFixed(0)}px, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%, rgba(0,0,0,0.75) 160%)` });
    if (front.el) {
      css(front.el, { zIndex: shown ? String(Z) : '' });
      // (her layer only ever made larger about her mouth: a little past her face as she lands, and back)
      const over = 1 + (calm ? 0 : Scare3D.OVERSHOOT * Math.exp(-Math.pow((ju - 0.02) / 0.05, 2)));
      css(front.el, shown ? { transformOrigin: `${(mx * 100).toFixed(2)}% ${(my * 100).toFixed(2)}%`, transform: over > 1.0005 ? `scale(${over.toFixed(3)})` : '' } : { transform: '' });
    }
    // the way she leaves at the tap, over all of the above; nothing of it once she is gone
    if (lv !== null) this.leaveAt(lv);
    else this.unleave();
    // a clean white flash as she is gone: at the end of her leave, and at the end of her way out
    const Lv = this.leave;
    this.whiteFlash(armed ? (Lv && raw >= Lv.len ? raw - Lv.len : null) : t >= outAt ? t - outAt : null);
  }

  /**
   * A clean white flash over the page (Tim: "just a normal white flash"), `dt` seconds after it began, or null for
   * none: `Scare3D.WHITE` [most, falls by e every so many seconds, how long]. None in reduced motion. At most one at
   * the end of the leave and one at the end of the way out, a second or more apart.
   */
  whiteFlash(dt) {
    const W = Scare3D.WHITE;
    const on = dt !== null && dt >= 0 && dt < W[2] && !this.calm;
    if (!on && !this.flashing) return;
    const d = this.layers();
    if (!on) {
      css(d.flash, { display: 'none', opacity: '0', background: '#dfe9ff', mixBlendMode: 'screen' });
      this.flashing = false;
      return;
    }
    css(d.flash, { display: 'block', background: '#fff', mixBlendMode: 'normal', opacity: (W[0] * Math.exp(-dt / W[1])).toFixed(3) });
    this.flashing = true;
  }

  /**
   * The way she leaves at the tap, at the glass (Tim: "not just that she's gone"): `Scare3D.LEAVE`, one of
   * rush (backwards, deep into the room, very fast, in jumps), knees (a broken-puppet drop to her knees, then down
   * out of the frame), stutter (backwards in a few held jumps) and smear (whipped sideways: motion only). Each ends
   * in a clean white flash (`whiteFlash`, no tear: Tim), and she is gone for the rest of the wait. Only where she is drawn (front.js `away`): where she
   * stands does not change. `u`: 0..1 through it.
   */
  leaveAt(u) {
    u = clamp(u, 0, 1);
    const h = this.her();
    const { live, front } = h;
    const Lv = this.leave;
    const L = Scare3D.LEAVE;
    const r = (k) => hash(Lv.seed + k * 31);
    // (held frames: jumps, not a glide)
    const step = (x, steps) => Math.floor(x * steps) / steps;
    let away = [0, 0, 0];
    let twist = null;
    let kneel = 0;
    let hunch = 0;
    if (Lv.kind === 'rush') {
      const e = Math.pow(step(u, L.rush[1]), 2);
      away = [Lv.side * 0.35 * e, 0.05 * e, -L.rush[0] * e];
      twist = [Lv.roll * smooth(u, 0, 0.12), 0, -0.35 * smooth(u, 0, 0.12)];
    } else if (Lv.kind === 'knees') {
      // (down in held jerks, a puppet's strings cut one by one: so near the lens her head goes down through the frame)
      const a = clamp(u / L.knees[4], 0, 1);
      const drop = L.knees[3];
      kneel = L.knees[0] * drop[Math.min(drop.length - 1, Math.floor(a * drop.length))];
      hunch = L.knees[1] * smooth(a, 0, 0.6);
      twist = [Lv.roll * smooth(a, 0, 0.3), 0, 0.45 * smooth(a, 0.2, 0.7)];
      // (then the rest of her down out of the frame)
      away = [0, -L.knees[2] * Math.pow(step(clamp((u - L.knees[4]) / (L.torn - L.knees[4]), 0, 1), 3), 1.5), 0];
    } else if (Lv.kind === 'stutter') {
      const j = L.stutter;
      const i = Math.min(j.length - 1, Math.floor(u * (j.length + 1)) - 1);
      if (i >= 0) {
        away = [(r(i) * 2 - 1) * 0.18, 0, -j[i]];
        twist = [Lv.roll * (0.6 + 0.4 * r(i + 5)), (r(i + 7) * 2 - 1) * 0.3, 0];
      }
    } else {
      const e = Math.pow(u, 1.5);
      away = [Lv.side * L.smear * e, 0, -0.6 * e];
      twist = [Lv.roll * 0.5 * e, Lv.side * 0.9 * e, 0];
    }
    // (no tear: motion only; the white flash as she is gone covers the cut)
    front.away = away;
    if ('tear' in front) front.tear = null;
    h.tear?.(null);
    if (twist && Array.isArray(live.twist)) live.twist = twist;
    if (Lv.kind === 'knees') {
      live.kneel = kneel;
      live.hunch = hunch;
      this.knelt = true;
    }
  }

  /** Nothing of the leave: where she is drawn, her knees and back as they were. */
  unleave() {
    const { live, front } = this.her();
    if (front && front.away) front.away = null;
    if (this.knelt && live && this.mode === 'lens') {
      live.kneel = 0;
      live.hunch = 0;
      this.knelt = false;
    }
  }

  /**
   * Her whole-body pose for the next hit in the room (the slot `live.scarePose`, { name, t 0..1 }, played above): picked
   * here from the names live.js offers, never the one before (`Scare3D.FIX_POSE` holds one). None offered: nothing.
   */
  static poseFor(names) {
    const all = Array.isArray(names) ? names.filter((n) => typeof n === 'string') : [];
    if (!all.length) return undefined;
    if (typeof Scare3D.FIX_POSE === 'string' && all.includes(Scare3D.FIX_POSE)) return (Scare3D.lastPose = Scare3D.FIX_POSE);
    const from = all.length > 1 ? all.filter((n) => n !== Scare3D.lastPose) : all;
    return (Scare3D.lastPose = from[Math.floor(Math.random() * from.length)]);
  }

  /** The leave of the next one at the glass: its kind (never the one before; `Scare3D.FIX_LEAVE` holds one), how long, and its draws. */
  static leaveFor() {
    const L = Scare3D.LEAVE;
    const fix = typeof Scare3D.FIX_LEAVE === 'string' && L.kinds.includes(Scare3D.FIX_LEAVE) ? Scare3D.FIX_LEAVE : null;
    let kind = fix ?? L.kinds[Math.floor(Math.random() * L.kinds.length)];
    if (!fix && kind === Scare3D.lastLeave) kind = L.kinds[(L.kinds.indexOf(kind) + 1 + Math.floor(Math.random() * (L.kinds.length - 1))) % L.kinds.length];
    Scare3D.lastLeave = kind;
    const side = Math.random() < 0.5 ? -1 : 1;
    return { kind, len: L.length[0] + Math.random() * (L.length[1] - L.length[0]), side, roll: side * (0.5 + Math.random() * 0.6), seed: (Math.random() * 1e6) | 0 };
  }

  /**
   * Over: every control back at nothing, the page as it was. `natural`: it ran to its end (then, at the glass,
   * a second fright may follow, `mini`).
   */
  end(natural = false) {
    const { live, front, sound } = this.her();
    const was = { mode: this.mode, played: this.held === null && this.running };
    if (live) {
      if (typeof live.hairPart === 'number') live.hairPart = 0;
      if (typeof live.stare === 'number') live.stare = 0;
      if (typeof live.jolt === 'number') live.jolt = 0;
      if (Array.isArray(live.twist)) live.twist = [0, 0, 0];
    }
    if (front) {
      if (typeof front.lunge === 'number') front.lunge = 0;
      if ('away' in front) front.away = null;
      if (front.el) css(front.el, { zIndex: '', transform: '', transformOrigin: '' });
      if ('aim' in front) front.aim = [0, 0];
      if ('fill' in front) front.fill = null;
    }
    // (after the clip she stands where she stood before it, facing as she did (Tim: never moved by a scare); the
    // pads as they were; the television's picture running again; no tear left on the page)
    this.her().tear?.(null);
    // (the room's: the camera back, her knees and back as they were, the tell spent)
    this.her().push?.(1);
    if (this.knelt && live) {
      live.kneel = 0;
      live.hunch = 0;
    }
    this.knelt = false;
    this.tell = null;
    if (this.poseName && live) live.scareHit?.(false);
    this.poseName = null;
    if (front && 'tear' in front) front.tear = null;
    if (sound && sound.clipNext === this.clip) sound.clipNext = null;
    this.clip = null;
    this.phase = null;
    for (const u of this.ui ?? []) css(u.el, { opacity: '', transition: '' });
    this.ui = null;
    if (this.frozen) this.her().tv?.('free');
    this.frozen = false;
    this.hidden = false;
    this.inOut = 0;
    Object.assign(this.state, { jaw: 0, gaze: null, show: Scare3D.REST, glass: [0, 0, 0], wide: 0, pull: 0, key: [0, 0, 0], bounce: [0, 0, 0], nearOn: 1 });
    this.shows = 0;
    // (the lamp as the pad has it, the cold light out there as it was, the room in focus, the beds back)
    const h = this.her();
    if (this.lampWas) h.lamp?.(0);
    this.lampWas = false;
    if (this.nearWas && live) live.constructor.NEAR = this.nearWas;
    this.nearWas = null;
    if (this.dropped && was.played) sound?.drop?.(false, undefined, 0.6);
    this.dropped = false;
    const view = document.getElementById('view');
    if (view) css(view, { filter: '' });
    h.defocus?.(0);
    if (this.dom) {
      css(this.dom.dim, { display: 'none', opacity: '0', zIndex: '' });
      css(this.dom.flash, { display: 'none', opacity: '0', background: '#dfe9ff', mixBlendMode: 'screen' });
      this.flashing = false;
      css(this.dom.shade, { display: 'none', opacity: '0', zIndex: '' });
    }
    const app = this.dom?.app ?? document.getElementById('app');
    if (app) css(app, { transform: '' });
    removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onHide);
    removeEventListener('pagehide', this.onHide);
    this.breath(false);
    this.running = false;
    this.held = null;
    this.back = T.HOLD;
    // A second fright, now and then, at the glass: 2 to 6 s later, for two frames, unless the player does anything first.
    if (natural && was.played && (was.mode === 'lens' || was.mode === 'room') && !this.calm && Math.random() < Scare3D.MINI[0]) {
      this.miniMode = was.mode;
      const wait = Scare3D.MINI[1] + Math.random() * (Scare3D.MINI[2] - Scare3D.MINI[1]);
      this.miniDue = setTimeout(() => this.mini(), wait * 1000);
      this.miniAt = performance.now() + wait * 1000;
      addEventListener('pointerdown', this.onAct, true);
      addEventListener('keydown', this.onAct, true);
    }
    return true;
  }

  /** The second fright's wait called off (the player did something, or another scare began). */
  cancelMini() {
    if (this.miniDue) clearTimeout(this.miniDue);
    this.miniDue = null;
    this.miniAt = null;
    removeEventListener('pointerdown', this.onAct, true);
    removeEventListener('keydown', this.onAct, true);
  }

  /**
   * The second fright: her face at the glass for two frames (33 ms by the clock, a frame at least), in a dip of
   * the lamp, with a crack 12 dB under the stinger's and no scream. Not if she is no longer there, nor while
   * anything else runs.
   */
  mini() {
    this.cancelMini();
    const h = this.her();
    const { live, front, sound } = h;
    if (this.miniMode === 'room') return this.miniRoom();
    if (this.running || !this.lensReady || this.pick() !== 'lens' || document.hidden || !live || !front) return;
    this.minis = (this.minis ?? 0) + 1;
    const lampOn = typeof h.lamp === 'function' && !!h.lamp();
    const t0 = performance.now();
    let frames = 0;
    const P = this.pose ?? { roll: 0, yaw: 0, pitch: 0 };
    const off = () => {
      if (typeof live.hairPart === 'number') live.hairPart = 0;
      if (typeof live.stare === 'number') live.stare = 0;
      if (Array.isArray(live.twist)) live.twist = [0, 0, 0];
      front.lunge = 0;
      Object.assign(this.state, { jaw: 0, show: Scare3D.REST, key: [0, 0, 0], bounce: [0, 0, 0], nearOn: 1 });
      this.shows = 0;
      if (lampOn) h.lamp(0);
      this.miniOn = false;
    };
    const on = () => {
      if (this.running) return off();
      if (frames > 0 && performance.now() - t0 >= Scare3D.MINI[3] * 1000) return off();
      frames++;
      this.miniOn = true;
      if (typeof live.hairPart === 'number') live.hairPart = 1;
      if (typeof live.stare === 'number') live.stare = 1;
      if (Array.isArray(live.twist)) live.twist = [-P.roll * 0.8, P.yaw, P.pitch];
      front.lunge = 0.95;
      const tv = live.lit?.light?.tv ?? [1, 1, 1];
      Object.assign(this.state, { show: 1, jaw: 0.45, gaze: [-LIVE.camera.forward[0], -LIVE.camera.forward[1], -LIVE.camera.forward[2]], glass: [0, 0, 0], wide: 0, key: tv.map((c) => c * Scare3D.KEY), nearOn: 0 });
      this.shows = 1;
      if (lampOn) h.lamp(0.85);
      requestAnimationFrame(on);
    };
    const ctx = sound?.ctx;
    if (ctx) sound.layer?.(`sting_crack_${'abc'[Math.floor(Math.random() * 3)]}`, Scare3D.MINI[4], 1, ctx.currentTime);
    on();
  }

  /**
   * The second fright in the room: where she stands, for two frames, thrown at what is before her, her head
   * wrenched and her face bared, in a dip of the lamp, with a crack and no scream. Not if anything else runs.
   */
  miniRoom() {
    const h = this.her();
    const { live, sound } = h;
    if (this.running || document.hidden || !live || this.pick() !== 'room') return;
    this.minis = (this.minis ?? 0) + 1;
    const lampOn = typeof h.lamp === 'function' && !!h.lamp();
    const t0 = performance.now();
    let frames = 0;
    const P = this.pose ?? { roll: 0, yaw: 0, pitch: 0 };
    const off = () => {
      if (typeof live.hairPart === 'number') live.hairPart = 0;
      if (typeof live.jolt === 'number') live.jolt = 0;
      if (Array.isArray(live.twist)) live.twist = [0, 0, 0];
      Object.assign(this.state, { jaw: 0, show: Scare3D.REST, glass: [0, 0, 0], wide: 0 });
      this.shows = 0;
      if (lampOn) h.lamp(0);
      this.miniOn = false;
    };
    const on = () => {
      if (this.running) return off();
      if (frames > 0 && performance.now() - t0 >= Scare3D.MINI[3] * 1000) return off();
      frames++;
      this.miniOn = true;
      if (typeof live.hairPart === 'number') live.hairPart = 1;
      if (typeof live.jolt === 'number') live.jolt = 1;
      if (Array.isArray(live.twist)) live.twist = [-P.roll * 0.8, P.yaw, P.pitch];
      Object.assign(this.state, { show: 1, jaw: 0.45, gaze: null, glass: Scare3D.COLD.map((c) => c * Scare3D.PALE_FLASH), wide: 1 });
      this.shows = 1;
      if (lampOn) h.lamp(0.85);
      requestAnimationFrame(on);
    };
    const ctx = sound?.ctx;
    if (ctx) sound.layer?.(`sting_crack_${'abc'[Math.floor(Math.random() * 3)]}`, Scare3D.MINI[4], 1, ctx.currentTime);
    on();
  }

  /**
   * The ambient pre-tells, every frame of the page (`run`: a run is on, not Prepare or the count): every 4 to 12 s
   * at random, the lamp dips, a frame of the television's picture drops, or the beds dip and come back; a third
   * of the times nothing at all (false calm). Not while a scare runs. Jo is told of none of it (the lamp's dip is
   * the picture's only: main.js `scareLamp`).
   */
  ambient(dt, run) {
    const h = this.her();
    if (this.dipUntil && performance.now() >= this.dipUntil) {
      this.dipUntil = null;
      if (!this.running && !this.miniOn) h.lamp?.(0);
    }
    if (!run || this.running || this.calm || this.miniOn) {
      this.tell = null;
      return;
    }
    const [least, most, quiet] = Scare3D.PRETELL;
    if (this.tell === null || this.tell === undefined) this.tell = least + Math.random() * (most - least);
    this.tell -= dt;
    if (this.tell > 0) return;
    this.tell = null;
    let kind = 'calm';
    if (Math.random() >= quiet) {
      const kinds = ['lamp', 'tv', 'duck'].filter((k) => k !== this.lastTell && !(k === 'duck' && Scare3D.KEEP_BEDS));
      kind = kinds[Math.floor(Math.random() * kinds.length)];
    }
    if (kind === 'lamp' && !(typeof h.lamp === 'function' && h.lamp())) kind = Scare3D.KEEP_BEDS ? 'tv' : 'duck';
    this.lastTell = kind;
    (this.tells ??= []).push({ kind, at: performance.now() });
    if (this.tells.length > 200) this.tells.splice(0, 100);
    if (kind === 'lamp') {
      h.lamp(Scare3D.DIP[0]);
      this.dipUntil = performance.now() + Scare3D.DIP[1] * 1000;
    } else if (kind === 'tv') h.tv?.('drop');
    else if (kind === 'duck') h.sound?.duck?.(Scare3D.DUCK[0], Scare3D.DUCK[1]);
  }
}
Scare3D.SHOWN = 1 / 120;          // the hit is drawn on the first frame at or after its moment, half a frame after it on the average: the scream's onset is put there
Scare3D.FLICKER = [[0.03, 0.1], [0.06, 0.85], [0.1, 0], [0.12, 0.4], [0.14, 0]];   // at the glass, the lamp dying as she is snapped in: until when (seconds from the tap) how much of it is lit; out from the last on
Scare3D.SNAP = [0, 0.38, 0.74];  // at the glass: the jumps she is snapped in by, before her face (`T.HIT`, shared out evenly), each held until the next
Scare3D.TWIST = [25, 70, 25, 18, 16, -12, 0.6];   // her head wrenched: least and most roll (degrees, to either side), how far from the one before at least, most yaw either way, most pitch up and down, how likely a second wrench while held
Scare3D.TWIST_OVER = 0.25;       // and how far past it the hit throws it, back in a few hundredths of a second
Scare3D.TICK = [0.16, 0.45, 5];  // held: the small jerks of her head: about how long each stays (seconds), how likely one is in each, how far at most (degrees)
Scare3D.KEY = 1.6;               // the television's light on her face, by its colour of the moment as the room is lit by it
Scare3D.BOUNCE = [0.05, 0.034, 0.022];   // and the room's, given back, warm
Scare3D.BLUR = 0.007;            // the room behind her at the glass, out of focus: by the shorter side of the page, with her face full on it
Scare3D.OVERSHOOT = 0.07;        // the push goes this much past her face, and comes back
Scare3D.GLASS = 2.4;             // the lens's light on her face when she is at it (as the room's lights are measured)
Scare3D.FLASH = 5.0;             // and the flash, on top, as the scream begins
Scare3D.POSE_FIRST = 0.05;      // in the room: how far into her body's pose the clip's first frame is (frames; > 0: its first step shown there)
Scare3D.PALE = 1.5;              // in the room: how pale her bared face is of itself, in the same measure
Scare3D.PALE_FLASH = 2.2;        // and how much more as the scream begins
Scare3D.COLD = [0.84, 0.95, 1.12];
Scare3D.WARM = [1.12, 0.96, 0.8];   // the lamp's share of it
Scare3D.ROOM = 0.34;              // how much of the lens's light takes the room's colour of the moment
Scare3D.VEIL = 0.3;               // how much of the flash is laid over the whole page
Scare3D.SHADE = [0.78, 0.74, 1];  // the dark round her face: how wide and how tall its clear middle is (of her face's height on the page), and how dark
Scare3D.DIM = 0.86;              // how dark the page behind her goes
Scare3D.REST = 0;                // how much of her face is drawn when no scare runs (her hair hides it; 0 costs nothing)
Scare3D.AT_GLASS = 0.3;          // she has arrived at the glass when she is within this of as far out as she can be walked (metres; main.js says "She is at the glass" by the same)
Scare3D.TO_JO = 0.6;             // she is turned to Jo when he is within this of straight before her (a cosine: about 53 degrees to either side)
Scare3D.LET_DOWN = 0.1;          // held: how long after the scream her layers are let down under the page's pads (seconds)
Scare3D.BREATH = 2.3;            // held: one breath of hers, in and out (seconds)
Scare3D.JAW_HELD = [0.58, 0.24]; // held: how far open her jaw hangs, and how much farther at the top of a breath (a head modelled in the scream shuts far for little: she stays gaping)
Scare3D.TWITCH = [0.62, 0.5, 0.2];   // held: one jerk at most in every so many seconds, how likely one is in each, and how long one lasts
Scare3D.JERK = 0.56;             // held: how far a jerk of her head lets `stare` off the lens (her head goes a few degrees; live.js snaps it)
// ---- the start and the end (docs/proof/scare-research.md; docs/proof/scare3d/CONTROLS.md)
Scare3D.WHITE = [0.85, 0.035, 0.12];   // the white flash as she is gone (`whiteFlash`): most opacity, falls by e every this many seconds, gone after this long (about 7 frames)
Scare3D.LEAVE = {             // at the glass, the way she leaves at the tap before she is gone (`leaveAt`; Tim: "not just that she's gone")
  kinds: ['rush', 'knees', 'stutter', 'smear'],
  length: [0.22, 0.34],       // seconds, least and most
  torn: 0.82,                 // from this share of it on, torn
  rush: [3.8, 7],             // backwards: metres (short of Jo's couch: she is drawn over the room), in how many jumps
  knees: [1.2, 0.6, 0.3, [0.06, 0.16, 0.12, 0.3, 0.26, 0.4, 0.47, 0.53], 0.82],   // knees, back bent, metres down out of the frame after; the drop's held jerks (shares of the knees), over this share of it
  stutter: [0.6, 1.4, 2.4, 3.6],   // backwards in held jumps: metres at each
  smear: 5.5,                 // sideways, metres
};
Scare3D.WINDUP = [0.8, 4, 1, 0.4];   // at the glass, tap to hit (she is gone, "where is she"): least and most seconds, how far it leans to the short end (a power of the draw; 1: evenly), and how far from the one before at least
Scare3D.ROOM_WINDUP = [0, 0.11];           // in the room: the beds' drop-out before her face, least and most seconds (her scream, the hit, 0.09 s after: 0.09..0.20 s from the tap)
Scare3D.NO_WINDUP = typeof location !== 'undefined' && new URLSearchParams(location.search).get('windup') === '0';   // ?windup=0: the hit at the tap, as before
Scare3D.ARM_TWITCH = [3, 6];     // the twitch of her head on the tap, least and most degrees
Scare3D.ROOM_TWITCH = 1 / 60;    // in the room it lasts one frame (seconds)
Scare3D.TELL_CLEAR = [2, 0.1];   // in the room: the tell's lamp dips over this many frames before the hit; its television glitch begun this long (s) before it
Scare3D.BUZZ = 0.2;              // armed at the glass: the lamp buzzes for this long (seconds; sound.js `buzz` is as long)
Scare3D.BUZZ_DIP = 0.3;          // and dips by at most this much as it does
Scare3D.WAIT_SOUND = 0.4;        // how often something faint is heard in the wait (else nothing at all)
Scare3D.WAIT_GAIN = 0.032;       // and how faint (-30 dB)
Scare3D.JOLT = [0.6, 1.0, 6, 10, 0.25];   // the camera's jolt at the hit: least and most roll (degrees), least and most offset (px), how long (seconds)
Scare3D.END_STARE = [0.5, 1.0];  // let go at the glass: her silent stare, least and most seconds
Scare3D.ROOM_STARE = [0.6, 1.2]; // in the room: her stare when the scream is over
Scare3D.CRACK_FRAMES = 2;        // her head cracks back to where it was in this many frames (of 60 a second)
Scare3D.OUT = 0.12;              // at the glass she glitches out in this long (seconds)
Scare3D.OUT_STEPS = [0.62, 0.3, 0];   // in these jumps (of how near she was), each held until the next
Scare3D.LAMP_BACK = [[0.06, 0.8], [0.13, 0.1], [0.2, 0.95], [0.28, 0.25], [0.36, 1], [0.5, 1]];   // then the lamp comes back: until when (seconds) how much of it is lit; three uneven pulses
Scare3D.BEDS_BACK = [2.5, 1.5];  // the beds come back over this long: at the glass (from the glitch-out), in the room (from the crack)
// ---- at the glass, "where is she" (docs/proof/scare-b/PLAN.md): she is gone at the tap, and comes back from an edge
Scare3D.ENTRY = ['left', 'right', 'bottom', 'left', 'right', 'bottom', 'left', 'right', 'bottom', 'left', 'right', 'bottom', 'above', 'above', 'above'];   // where she comes in from: a bag, all of it drawn before any comes again (an even share, in no order to be learnt)
Scare3D.ABOVE = false;           // the one from above, upside down, in the bag at all: not yet (her layer turned over by CSS shows its edge through her face, and her hair, not hung by gravity, goes up the page)
Scare3D.AIM = { left: [[0.0, 0.06], [0.42, 0.6], [0, 0]], right: [[0.94, 1.0], [0.4, 0.58], [0, 0]], bottom: [[0.36, 0.64], [0.97, 1.04], [0, 0]], above: [[0.36, 0.64], [0.0, 0.06], [180, 180]] };   // where her mouth ends on the page (across, down: shares of it; at or past the edge, so the edge cuts her face about in half), each drawn between the two; and the roll (degrees) she would have from above
Scare3D.IN = [[0.62, 1.05], [0.82, 0.42]];   // the snap in from the edge: how near she is brought, and how far past her place toward the edge she still is (her face's widths), each held a third of the snap; then in place
Scare3D.ZOOM = (() => {          // ?zoom=<factor>, for tests only: every hit at the glass at this zoom (no param: the steps)
  const z = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('zoom')) : NaN;
  return Number.isFinite(z) && z > 0 ? z : null;
})();
Scare3D.ZOOM_STEPS = [1, 2, 2.5, 3];   // the hits at the glass of one page load, in turn: her face at the peak this many times as large; then the last, on
Scare3D.lensHits = 0;            // hits at the glass so far in this page load (Start over keeps it; a reload starts it over)
Scare3D.MOUTH_BOX = [0.34, 0.32, 0.045, 0.08, 0.05];   // her screaming mouth at the peak, lips and all: a box (her face's widths across, down) kept inside the page, this far in (of its shorter side), its middle this far toward the way her head rolls and down from her mouth's point (measured: docs/proof/scare-zoom); her face no larger than lets it fit
Scare3D.CLOSE = 1.05;            // too close: her face this much larger than a full face at the glass was
Scare3D.TAP_DIP = 0.3;           // the lamp dips by this much, on the frame she is gone
Scare3D.STEPS = [[0, -6], [0.3, -18], [0.6, -40]];   // the beds step down as she is gone: seconds after the tap, dB
Scare3D.CUE = [0.35, 0.75, 0.5, 0.25];   // the one sound in the wait: between these shares of it, at least this long before the hit, at least this long after the tap (seconds)
Scare3D.CUE_GAIN = { breath: 0.25, step: 0.2 };   // its gain: a breath, or one step
Scare3D.LIE = [true, false, true, false];   // whether it lies about her side: a bag
Scare3D.FLINCH = [0.03, 2 / 60, 0.04];   // the camera flinches back after the jolt: by this much, in this long, this long after the hit
Scare3D.HELD_FPS = 12;           // held, what she does steps at this many a second
Scare3D.DIM_UI = [0.15, 0.5];    // what of the page's pads and words is over her face: dimmed to this at the hit, and to this once she is held
Scare3D.STAY = true;             // Tim: a scare never moves her: she ends where she stood, facing as she did (so no slide back)
Scare3D.SLIDE = [0.3, 0.6, 0.5]; // in the room she slides back, feet still: least and most metres, over how long (in 3 or 4 jumps)
Scare3D.FALL = 0.35;             // and then her hair falls shut and she comes up, over this long
Scare3D.MINI = [0.25, 2, 6, 0.033, 0.105];   // the second fright at the glass: how likely, least and most seconds after, how long her face is there, its crack's gain (12 dB under the stinger's)
Scare3D.PRETELL = [4, 12, 1 / 3];   // the ambient pre-tells: least and most seconds apart, and how many are false calm
Scare3D.DIP = [0.15, 0.1];       // a pre-tell of the lamp: how far it dips, for how long (seconds)
Scare3D.KEEP_BEDS = true;        // Tim, 2026-12-11: a scare never pauses, cuts or dips the other sound; it plays on top
Scare3D.DUCK = [-6, 0.5];        // a pre-tell of the beds: how far they dip (dB), for how long (seconds)
