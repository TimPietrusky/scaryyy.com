import {Haunting,basics,replies} from './progression.js';
import {dropBook} from './books.js';
import {Stage,DOOR_SHIFT} from './stage.js';
// The living room, pre-rendered, played back, with a live figure in it. The room and Jo were path-traced offline
// (scripts/proof/): the room once per light, Jo per light with his own shadows. This page adds the passes up in
// linear light, lays Jo in, tone-maps, and lets the game's own disturbances switch the lights and send Jo out
// of the room. The pale woman is not a film: she is drawn here, live, and walked about the room (live.js).
//
// No build step, no libraries, nothing fetched but files beside the page: pictures as <img>, her numbers as a
// module, sound by fetch.
import { MovingProps } from './props.js';
import { ROOM_VERT, WALL, galleryMesh, drawGallery, drawLooseFrames } from './gallery.js';
import { RoomEffects, PROPS } from './room-effects.js';
import manifest from './assets/manifest.js';
import room2 from './assets/room2.js';
import { Live, ROOM_SHADOWS } from './live.js';
import { Man, resetJo } from './jo.js';
import { Lamp } from './lamp.js';
import { Sound } from './sound.js';
import { JumpScare } from './scare.js';
import { Front } from './front.js';
import { Television, TV_GLSL } from './tv.js';
import { TvFlash } from './tvflash.js';
import { JoMeter, addMonitor } from './meter.js';
import { Radio, RADIO_GLSL, DIAL } from './radio.js';
import { House } from './house.js';

const params = new URLSearchParams(location.search);
const app = document.getElementById('app');
const canvas = document.getElementById('view');
const $ = (id) => document.getElementById(id);
if (params.get('ui') === '0') app.dataset.ui = '0';
// (`?debug`: the build line under the game's name, which is ours and not a visitor's.)
if (params.has('debug')) app.dataset.debug = '1';
/** `?ghost=film`: the film of her at her one spot, as before, instead of the live figure (to compare). */
const FILM_GHOST = params.get('ghost') === 'film';
let live = null;
/** The J key (or `?jo=live`): Jo as the game's own live figure, lit as she is, instead of his film. To compare. */
let joLive = false;
/** Jo, live (jo.js), and the lamp he can kick over (lamp.js). */
let man = null;
let lamp = null;
let joWanted = params.get('jo') === 'live';
app.dataset.begun = 'false';

// ------------------------------------------------------------------ which pictures: full size, or half for phones
const conn = navigator.connection;
// (Half size when the picture will be drawn no wider than about 1400 pixels anyway, on a phone, or on a slow or
// metered connection.)
const drawn = Math.min(innerWidth, (innerHeight * 16) / 9) * Math.min(devicePixelRatio || 1, 2.5);
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
const slow = !!conn && (conn.saveData || /2g|3g/.test(conn.effectiveType || ''));
const SET = params.get('set') === 'half' || (params.get('set') !== 'full' && (drawn < 1400 || phone || slow)) ? 'half' : 'full';
const [FW, FH] = manifest.size;

const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('keep') });
/** Something did not load or cannot run: said plainly to a visitor, with what it was, small, for us. A tap loads the page again. */
function fail(text, say = 'Part of the room did not load. Tap here to try again.') {
  const el = $('failed');
  el.hidden = false;
  el.textContent = say;
  el.append(Object.assign(document.createElement('small'), { textContent: text }));
  app.dataset.failed = 'true';
}
$('failed').addEventListener('click', () => location.reload());
if (!gl) fail('no WebGL2', 'This browser cannot draw the room. Try another browser, or a newer one.');

// ------------------------------------------------------------------ loading
const loads = { total: 0, done: 0, failed: [] };
const loader = $('room-load');
let loadedShown = 0;
const progress = () => {
  // The lamp and other dependent assets join the queue during loading.
  // Never run the display backwards or report completion while work remains.
  if (!loads.total || app.dataset.loading !== 'true') return;
  const percent = Math.min(99, Math.round(100 * loads.done / loads.total));
  if (percent <= loadedShown) return;
  loadedShown = percent;
  loader.setAttribute('aria-valuenow', String(percent));
  $('room-percent').textContent = percent + '%';
};
function loadImage(file) {
  loads.total++;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      loads.done++;
      progress();
      resolve(img);
    };
    img.onerror = () => {
      loads.failed.push(file);
      loads.done++;
      progress();
      resolve(null);
    };
    img.src = `assets/${SET}/${file}`;
  });
}
const FORMATS = gl ? { rgb: [gl.RGB8, gl.RGB], rgba: [gl.RGBA8, gl.RGBA], r: [gl.R8, gl.RED] } : {};
function texture(img, kind = 'rgb') {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const [internal, format] = FORMATS[kind];
  if (img) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, gl.UNSIGNED_BYTE, img);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
const tex = {};
/** The depth pass once more, as numbers the page can read: dust that is behind the couch is not drawn in front of it. */
let depthMap = null;
async function loadTexture(name, file, kind) {
  const img = await loadImage(file);
  tex[name] = texture(img, kind);
  if (name === 'depth' && img) {
    try {
      const cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 90;
      const c = cv.getContext('2d', { willReadFrequently: true });
      c.drawImage(img, 0, 0, 160, 90);
      depthMap = c.getImageData(0, 0, 160, 90).data;
    } catch {
      depthMap = null;
    }
  }
}
function depthAt(u, v) {
  if (!depthMap) return 1;
  const x = Math.max(0, Math.min(159, Math.round(u * 160)));
  const y = Math.max(0, Math.min(89, Math.round(v * 90)));
  return depthMap[(y * 160 + x) * 4] / 255;
}

// ------------------------------------------------------------------ shaders
// (The same, for a pass that reads a render target: those are stored bottom row first.)
const VERT_TARGET = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// The room: the light passes added up, each with its own strength, then the people's shadows laid over.
// (Stored as the square root of linear light; \`hi\` is what was brighter than the first picture could hold.)
const ROOM_FRAG = `#version 300 es
precision highp int;
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uDepth, uLampLo, uLampHi, uTv0Lo, uTv0Hi, uRestLo, uRestHi, uJoShadow, uGhostShadow;
uniform vec2 uShear, uPan;
uniform float uPivot, uZoom, uHi, uEnc, uCutHold;
uniform vec3 uLampW;
uniform vec4 uTvW;       // (x, y: not used) 1/k of the television's pass, how much the screen itself is held back
uniform vec3 uTvLight;   // the television's light at this moment: the room has it once, white (S.tvLight)
uniform vec4 uSub;       // a patch (the lamp gone, the lamp fallen): where its pictures lie in the room's, as offset and scale
uniform vec3 uPatch;     // a patch: how wide its soft edge is (x, y, of itself), how much of it shows; 0 for the room
uniform float uRestW;
uniform vec4 uTvRect;    // the screen, in the picture: x, y, w, h
uniform float uRoll;
uniform float uLampLevel;
uniform float uDoorOpen;
uniform vec4 uCut;       // the fill cut: the lamp's bounce far from it, the TV's bounce near the set, far from it, the rest
uniform vec4 uCutD;      // over what distance (m): the lamp's bounce from and to, the TV's from and to
uniform vec4 uJoAt0, uJoRect0, uJoAt1, uJoRect1, uGhostAt, uGhostRect;
uniform vec3 uShadow;    // how much of Jo's shadow shows, how far between its two frames, how much of hers
${ROOM_SHADOWS}
${TV_GLSL}
${RADIO_GLSL}
uniform vec3 uPresence; // her position on the floor, and how much she shows
// Jo is live too, and throws a shadow as she does (jo.js).
uniform sampler2D uJoLamp, uJoTv;
uniform mat4 uJoLampVP, uJoTvVP;
uniform vec4 uJoL, uJoT, uJoFoot0, uJoFoot1, uJoUnder;
// Finish it: his blood on the floor (S.pool). Where it comes from (x, z), how far it has run (m), how much shows
// (0: none); the way it runs (x, z) and how much longer it is that way than across.
${PROPS}
${WALL}
uniform vec4 uPool;
uniform vec3 uPoolTo;
vec3 pool(vec3 c, vec3 at) {
  if (uPool.w <= 0.0 || at.y > 0.05) return c;
  vec2 d = at.xz - uPool.xy;
  float along = dot(d, uPoolTo.xy);
  float across = dot(d, vec2(-uPoolTo.y, uPoolTo.x));
  float ang = atan(across, along);
  // (a pool, not a disc: an uneven edge that runs out further in some places, more toward where it flows)
  float lobe = 1.0 + 0.16 * sin(ang * 3.0 + 1.3) + 0.1 * sin(ang * 5.0 + 0.4) + 0.05 * sin(ang * 11.0 + 2.1);
  float r = length(vec2(along / uPoolTo.z, across)) / lobe;
  float m = (1.0 - smoothstep(uPool.z * 0.9, uPool.z, r)) * uPool.w;
  if (m <= 0.0) return c;
  // (thick and almost black where it is deep, a thinner red at its edge; the room's light still on it)
  float deep = 1.0 - smoothstep(uPool.z * 0.10, uPool.z * 0.89, r);
  vec3 k = mix(vec3(0.62, 0.12, 0.075), vec3(0.29, 0.032, 0.023), deep);
  return mix(c, c * k, m);
}
vec3 light(sampler2D lo, sampler2D hi, vec2 uv) {
  vec3 a = texture(lo, uv * uSub.zw + uSub.xy).rgb;
  vec3 b = texture(hi, uv * uSub.zw + uSub.xy).rgb;
  return a * a + b * b * uHi;
}
float shade(sampler2D t, vec4 at, vec4 rect, vec2 p) {
  if (at.z <= 0.0) return 1.0;
  vec2 q = (p - at.xy) / at.zw;
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 1.0;
  vec3 s = textureLod(t, rect.xy + q * rect.zw, 0.0).rgb;
  return mix(s.g, s.r, uLampLevel);
}
void main() {
  vec2 base = (vUv - 0.5) / uZoom + 0.5 + uPan;
  float d = texture(uDepth, base).r;
  vec2 uv = base + uShear * (d - uPivot);
  d = texture(uDepth, uv).r;
  uv = base + uShear * (d - uPivot);
  uv = uPrint==0 ? disturbed(uv) : vUv;
  // Extend the wood texture only. Keep the actual floor coordinate for
  // lighting, contact shadows and stains on the boards by the door.
  vec2 roomUv=uv;
  // The tabletop ends at .869 and the baked wall starts at .89.
  // Ease into the clear strip beyond its rim with a continuous slope,
  // keeping each board and its contact shadow on the same scanline.
  if(uPrint==0 && uv.x>.873 && uv.y>.739)
    uv.x=.873+.012*(1.-exp(-83.3333*(uv.x-.873)));
  // The television's picture can slip (a vertical roll): only inside its screen.
  vec2 tuv = uv;
  vec2 in01 = (uv - uTvRect.xy) / uTvRect.zw;
  float onScreen = step(0.0, in01.x) * step(in01.x, 1.0) * step(0.0, in01.y) * step(in01.y, 1.0);
  // (Only where the glass itself is in the picture, not what stands before it in this rectangle: glassAt, live.js.)
  float screenBounds = onScreen;
  if (onScreen > 0.5) onScreen = glassAt(uv);
  if (onScreen > 0.5 && uRoll != 0.0) tuv.y = uTvRect.y + fract(in01.y + uRoll) * uTvRect.w;
  if (tuv.y != uv.y && glassAt(tuv) < 0.5) tuv.y = uv.y;
  vec3 lamp = light(uLampLo, uLampHi, uv) * uLampW;
  vec3 tvPass = light(uTv0Lo, uTv0Hi, tuv) * uTvW.z;
  // The baked emitter is white. When a foreground object blocks the
  // programme, also exclude the emitter bleeding from adjacent texels.
  if (screenBounds > onScreen) tvPass = min(tvPass, vec3(.035));
  vec3 rest = light(uRestLo, uRestHi, uv) * uRestW;
  if(uPrint==0 && uv.y<.71 && uv.x>.19 && uv.x<.87) wall(uv,lamp,tvPass,rest);
  vec3 tv = tvPass * uTvLight;
  // (Eyes that have opened up for a dark room still see the picture on the screen, not a white rectangle.)
  vec2 soft = smoothstep(vec2(0.0), vec2(0.03), in01) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - in01);
  tv *= mix(1.0, uTvW.w, onScreen * soft.x * soft.y);
  // TELEVISION: the picture on the screen goes here. in01 is 0..1 across the screen (x right, y down), onScreen
  // is 1 inside it; the room's own picture has a blank lit screen there, in tv.
  tv = tvPicture(tv, uTvLight, in01, onScreen, uRoll);
  // The white emitter in the bake bleeds through the filtered edge of the glass.
  // Keep the programme inside a dark, antialiased bezel, even during a camera push.
  vec2 tvEdge = min(in01, 1.0-in01) * uTvRect.zw * uD16.zw;
  float rim = min(tvEdge.x, tvEdge.y);
  tv *= 1.0 - smoothstep(-4.0, -1.0, rim) * (1.0 - smoothstep(0.65, 2.0, rim));
  // She is live, and in the room: where her shadow falls the lamp's light is taken away (the lamp's alone), the
  // television's too, more softly, and the floor is dark where her feet are.
  vec3 at = worldAt(uv);
  at.x=uCam.x+roomUv.x*uCam.y;
  lamp *= lampShade(uHerLamp, uLampVP, uHerL, at);
  tv *= mix(1.0, tvShade(uHerTv, uTvVP, uHerT, at), 1.0 - onScreen);
  lamp *= lampShade(uJoLamp, uJoLampVP, uJoL, at);
  tv *= mix(1.0, tvShade(uJoTv, uJoTvVP, uJoT, at), 1.0 - onScreen);
  // The fill is cut, the key kept (QUEUE 16, docs/proof/atmosphere/PLAN.md 5). The lamp's bounce goes down with the
  // distance from it. The TV keeps a strong pool of light near the screen.
  // gStraight is measured in worldAt.
  float lampOn = clamp(uLampLevel, 0.0, 1.0);
  float bLamp = mix(1.0, uCut.x, smoothstep(uCutD.x, uCutD.y, distance(at, uLampAt)));
  lamp *= gStraight.x + (1.0 - gStraight.x) * bLamp;
  float bTv = mix(uCut.y, uCut.z, smoothstep(uCutD.z, uCutD.w, distance(at, uTvAt)));
  tv *= mix(1.0, gStraight.y + (1.0 - gStraight.y) * bTv, 1.0 - onScreen);
  // Cool light raking across the near side of the furniture.
  float front = smoothstep(1.7, 3.65, at.z);
  float pane = at.x + 0.62 * at.z - 0.42 * at.y;
  float windowLight = smoothstep(2.4, 3.35, pane) * (1.0 - smoothstep(4.75, 5.55, pane));
  rest *= uCut.w * (vec3(0.63, 1.0, 1.65)
    + front * (0.65 + windowLight) * vec3(0.90, 2.45, 4.65));
  // The indirect TV pass retains the fabric and leaf detail even when the
  // screen is between shots. Keep direct specular highlights out of the fill.
  vec3 bounce = min(tvPass, vec3(0.012)) * (1.0 - gStraight.y);
  rest += bounce * front * (0.59 + 0.8 * windowLight + 0.62 * smoothstep(3.75, 4.35, at.z)) * vec3(0.43, 0.85, 1.65) * (0.44 + lampOn * 0.56);
  // The door is edge-on. Its opening lets a wedge of moonlight fall
  // across the boards without exposing a second room.
  float fromDoor = max(0.0, ${4.92+DOOR_SHIFT} - at.x);
  float gap = abs(at.z - 1.48 - 0.19 * fromDoor);
  float edge = 0.45 * uDoorOpen + 0.08 * fromDoor;
  float shaft = 1.0 - smoothstep(edge, edge + 0.04 + 0.15 * fromDoor, gap);
  rest += vec3(.049,.064,.082) * shaft * exp(-fromDoor) * smoothstep(.08,.95,uDoorOpen) * (1.0 - smoothstep(0.0,0.15,at.y));
  vec3 c = lamp + tv + rest;
  c *= footShade(uFoot0, at, 0.085) * footShade(uFoot1, at, 0.085) * footShade(uUnder, at, 0.27);
  c *= footShade(uJoFoot0, at, 0.1) * footShade(uJoFoot1, at, 0.1) * footShade(uJoUnder, at, 0.3);
  // Colour drains from the objects close to her. The TV glass stays emissive.
  vec2 rel = at.xz - uPresence.xy;
  float cold = (1.0 - smoothstep(0.0, 2.7, dot(rel,rel))) * uPresence.z * (1.0 - onScreen);
  c = mix(c, dot(c, vec3(0.21, 0.72, 0.07)) * vec3(0.39, 0.74, 1.0), cold * 0.85);
  c = radioLight(at, c);
  c = glassAndWood(c,roomUv,in01,onScreen);
  c = pool(c, at);
  // The cut through the building is outside, under the night: it is not what the eye opens up for when the lamp
  // goes, and it is held at the exposure it had.
  c *= mix(1.0, uCutHold, texture(uDepth, uv).g);
  float jo = mix(shade(uJoShadow, uJoAt0, uJoRect0, uv), shade(uJoShadow, uJoAt1, uJoRect1, uv), uShadow.y);
  c *= mix(1.0, jo, uShadow.x) * mix(1.0, shade(uGhostShadow, uGhostAt, uGhostRect, uv), uShadow.z);
  if(uPrint!=0) {
    o = vec4(uEnc > 0.5 ? sqrt(min(c / 8.0, 1.0)) : c, frameCoverage());
    return;
  }
  // (A patch is laid over the room with a soft edge.)
  vec2 pin = uv * uSub.zw + uSub.xy;
  vec2 pe = smoothstep(vec2(0.0), uPatch.xy, pin) * smoothstep(vec2(0.0), uPatch.xy, 1.0 - pin);
  o = vec4(uEnc > 0.5 ? sqrt(min(c / 8.0, 1.0)) : c, uPatch.z > 0.0 ? pe.x * pe.y * uPatch.z : 1.0);
}`;

// A person: two frames of their sequence, each lit by each light, blended; laid over the room where their own
// alpha says. They shift with the camera by their own depth.
const PERSON_VERT = `#version 300 es
in vec2 aPos;
out vec2 vSrc;
uniform vec4 uQuad;      // the part of the picture both frames lie in: x, y, w, h
uniform vec2 uShift, uPan;
uniform float uZoom;
void main() {
  vec2 c = aPos * 0.5 + 0.5;
  vSrc = uQuad.xy + c * uQuad.zw;
  vec2 p = ((vSrc - uShift) - uPan - 0.5) * uZoom + 0.5;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;
const PERSON_FRAG = `#version 300 es
precision highp float;
in vec2 vSrc;
out vec4 o;
uniform sampler2D uLamp0, uTv0, uRest0, uAlpha0, uLamp1, uTv1, uRest1, uAlpha1;
uniform vec4 uAt0, uRect0, uAt1, uRect1;
uniform vec3 uLampW;
uniform vec2 uOther;     // television and the rest, with their 1/k in
uniform vec3 uMix;       // how far between the two frames, how much of them shows, how cold
uniform float uEnc;
vec4 frame(sampler2D lamp, sampler2D tv, sampler2D rest, sampler2D alpha, vec4 at, vec4 rect) {
  if (at.z <= 0.0) return vec4(0.0);
  vec2 q = (vSrc - at.xy) / at.zw;
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return vec4(0.0);
  vec2 a = rect.xy + q * rect.zw;
  vec3 l = textureLod(lamp, a, 0.0).rgb;
  vec3 t = textureLod(tv, a, 0.0).rgb;
  vec3 r = textureLod(rest, a, 0.0).rgb;
  return vec4(l * l * uLampW + t * t * uOther.x + r * r * uOther.y, textureLod(alpha, a, 0.0).r);
}
void main() {
  vec4 c = mix(frame(uLamp0, uTv0, uRest0, uAlpha0, uAt0, uRect0), frame(uLamp1, uTv1, uRest1, uAlpha1, uAt1, uRect1), uMix.x);
  // The one cold thing in the house: lit by the room like everything in it, and then drawn a very little toward
  // grey-blue. (A small shift after the light, not instead of it.)
  float grey = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  c.rgb = mix(c.rgb, grey * vec3(0.86, 0.98, 1.2), uMix.z);
  c *= uMix.y;
  o = uEnc > 0.5 ? vec4(sqrt(min(c.rgb / 8.0, 1.0)), c.a) : c;
}`;

// Dust in the lamp's light: points, added.
const DUST_VERT = `#version 300 es
in vec4 aDust;           // where in the picture (x, y), size in pixels, brightness
out float vGlow;
uniform vec2 uPan;
uniform float uZoom, uScale;
void main() {
  vec2 p = (aDust.xy - uPan - 0.5) * uZoom + 0.5;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  gl_PointSize = aDust.z * uScale;
  vGlow = aDust.w;
}`;
const DUST_FRAG = `#version 300 es
precision highp float;
in float vGlow;
out vec4 o;
uniform vec3 uColour;
uniform float uEnc;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.05, length(d)) * vGlow;
  vec3 c = uColour * a;
  o = vec4(uEnc > 0.5 ? sqrt(min(c / 8.0, 1.0)) : c, 0.0);
}`;

const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uStep;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 0.227;
  c += (texture(uSrc, vUv + uStep * 1.385).rgb + texture(uSrc, vUv - uStep * 1.385).rgb) * 0.316;
  c += (texture(uSrc, vUv + uStep * 3.231).rgb + texture(uSrc, vUv - uStep * 3.231).rgb) * 0.0703;
  o = vec4(c, 1.0);
}`;

// The scare's one-frame tear (scare3d.js `SCARE_CLIP`), in whichever pass is last to the screen: `uTear` kind 1 a
// scanline offset (bands of the picture pushed across), 2 the colours split, 3 a hard pop of light; how much; seed.
const TEAR = `uniform vec4 uTear;
float tearHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 tearUv(vec2 uv) {
  if (uTear.x < 0.5 || uTear.x > 1.5) return uv;
  float band = floor(uv.y * (12.0 + 18.0 * fract(uTear.z * 0.618)));
  float h = tearHash(vec2(band, uTear.z));
  return vec2(uv.x + (h - 0.5) * 0.16 * uTear.y * step(0.4, h), uv.y);
}
vec3 tearPop(vec3 c) {
  return uTear.x > 2.5 ? min(c * (1.0 + 0.9 * uTear.y) + 0.08 * uTear.y, vec3(1.0)) : c;
}`;

// The room out of focus (the scare at the glass: `defocus`): the finished picture, and a copy of it blurred at half
// size, mixed. It was a CSS blur on this canvas; the compositor worked that out anew every frame, the room under it
// being a new picture every frame, and frames ran to 33 ms.
const MIX_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uSharp, uSoft;
uniform float uMix;
${TEAR}
void main() {
  vec2 uv = tearUv(vUv);
  vec3 c = mix(texture(uSharp, uv).rgb, texture(uSoft, uv).rgb, uMix);
  if (uTear.x > 1.5 && uTear.x < 2.5) {
    vec2 s = vec2(0.014 * uTear.y, 0.0);
    c = vec3(mix(texture(uSharp, uv + s).r, texture(uSoft, uv + s).r, uMix), c.g, mix(texture(uSharp, uv - s).b, texture(uSoft, uv - s).b, uMix));
  }
  o = vec4(tearPop(c), 1.0);
}`;

// The last pass: a gentle loss of focus toward the edges, the glow of what is bright, exposure, one filmic curve
// for every state, a breath of grain.
const POST_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene, uSoft, uBloom;
uniform float uExposure, uEnc, uTime, uFade, uCool, uAspect;
uniform vec2 uFocus, uGrain;
uniform float uStress;
// xy is the projected glass centre, z the wave radius in room metres,
// w the width of one metre in picture heights. Zero bypasses the pass.
uniform vec4 uTvWave;
uniform vec4 uFin;       // the finish (scripts/proof/finish.py): mid power, toe from, toe to, corners (< 0: as before)
uniform vec4 uFin2;      // the darks' cool pull with the lamp on, out; how much of their own hue they keep, on, out
uniform vec2 uFin3;      // grain, how far out the lamp is
${TEAR}
vec3 lin(vec3 t) { return uEnc > 0.5 ? t * t * 8.0 : t; }
// The curve: AgX (the base curve Blender's own view uses, in Benjamin Wrensch's compact form). It keeps the
// shadows open and lets what is bright roll off to a pale tone of its own colour instead of clipping to white.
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
  // (A little more depth and colour than the bare curve gives: it is a quiet one.)
  v = pow(v, vec3(1.07));
  float grey = dot(v, vec3(0.2126, 0.7152, 0.0722));
  return clamp(mix(vec3(grey), v, 1.12), 0.0, 1.0);
}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 uv = tearUv(vUv);
  if(uTvWave.w>0. && uTvWave.z<1.6){
    vec2 scale=vec2(uAspect,1.)/uTvWave.w;
    vec2 p=(uv-uTvWave.xy)*scale;
    // A pressure change at the edges of the glass, fading into the room.
    // The ghost stays sharp. Outside the set the props carry the motion.
    vec2 q=max(abs(p)-vec2(.48,.21),vec2(0.));
    float r=length(q);
    vec2 normal=sign(p)*q/max(.04,r);
    // Adapted from Gökay Aydoğan's GLSL Studies, liquids/lib/02_expanding_capillary_wave_packet.glsl
    // (MIT, vendor/glsl-studies-LICENSE.txt). Sample the packet slope in
    // room metres. Its group speed drives the hinges and loose objects.
    float age=max(0.,uTvWave.z-.24);
    float d=r-age;
    if(abs(d)<.52){
      float chirp=.52*age, inv=1./(1.+chirp*chirp);
      float env=exp(-24.*d*d*inv)*sqrt(sqrt(inv));
      float phase=13.*d-2.*age-.5*atan(chirp)+24.*d*d*chirp*inv;
      float amp=env*smoothstep(0.,.20,age)*(1.-smoothstep(.28,1.3,age));
      float slope=-48.*d*inv*cos(phase)-(13.+48.*d*chirp*inv)*sin(phase);
      uv+=normal/scale*(.0011*amp*slope);
    }
  }
  vec4 scene = texture(uScene, uv);
  vec3 sharp = lin(scene.rgb);
  if (uTear.x > 1.5 && uTear.x < 2.5) sharp = vec3(lin(texture(uScene, uv + vec2(0.014 * uTear.y, 0.0)).rgb).r, sharp.g, lin(texture(uScene, uv - vec2(0.014 * uTear.y, 0.0)).rgb).b);
  vec3 soft = lin(texture(uSoft, uv).rgb);
  vec3 bloom = lin(texture(uBloom, uv).rgb);
  vec2 at = vec2(vUv.x, 1.0 - vUv.y);
  vec2 away = (at - uFocus) * vec2(uAspect, 1.0);
  float edge = smoothstep(0.42, 1.05, length(away));
  vec3 c = mix(sharp, soft, edge * 0.22 * scene.a) * uExposure;
  // (The glow of what is bright: of the shade and the screen, not a veil over everyone who stands in front of them.)
  // (What is over the mark keeps its own colour: cut colour by colour, the glow of a warm white wall was red, and
  // lay as a red cap on the dark hair of whoever stood before it.)
  float over = dot(bloom, vec3(0.2126, 0.7152, 0.0722)) * uExposure;
  // (scene.a: how much of the room shows here, and not somebody who stands in it. A dark head in front of the lit
  // shade keeps most of its dark: with all the shade's glow over it, his hair went pale and his face went.)
  c += bloom * uExposure * max(1.0 - 1.6 / max(over, 1e-4), 0.0) * 0.1 * scene.a;
  // When she is in the room, its light goes a little cold.
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, mix(vec3(grey), c, 0.9) * vec3(0.93, 0.99, 1.09), uCool);
  // The periphery loses warmth gradually as Jo panics. Preserve exposure,
  // lamp highlights, skin and the legibility of the near-black furniture.
  float peripheral = smoothstep(.1,.82,length(away));
  vec3 tone = c / (1. + c);
  float low = 1. - smoothstep(.025,.35,grey);
  c += tone * (vec3(-.06,.035,.092)*low + vec3(.04,.003,-.035)*(1.-low));
  c = mix(c, mix(vec3(grey),c,.76)*vec3(.75,.955,1.14),uStress*peripheral*.68);
  c = filmic(c);
  if (uFin.w < 0.0) {
    c *= 1.0 - 0.2 * smoothstep(0.6, 1.25, length((at - 0.5) * vec2(uAspect, 1.0)));
  } else {
    // The finish, as scripts/proof/finish.py steps 2 to 5 (its step 1, the key fall-off, is done with light now,
    // in the room's pass): depth in the middle, the toe (true black), the darks a little cool (with the lamp out
    // they keep the TV's colour), the corners.
    const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
    float l = dot(c, LW);
    float deep = 0.5 * pow(max(l, 0.0) / 0.5, uFin.x);
    float l2 = mix(deep, l, smoothstep(0.25, 0.75, l));
    float l3 = l2 * smoothstep(uFin.y, uFin.z, l2);
    c *= l3 / max(l, 1e-6);
    float s = (1.0 - smoothstep(0.04, 0.35, l3)) * smoothstep(uFin.y, 0.03, l3) * mix(uFin2.x, uFin2.y, uFin3.y);
    vec3 cool = vec3(0.78, 0.95, 1.30) / dot(vec3(0.78, 0.95, 1.30), LW);
    vec3 keepHue = c * (cool / max(dot(c * cool, LW) / max(l3, 1e-6), 1e-6));
    c = mix(c, mix(l3 * cool, keepHue, mix(uFin2.z, uFin2.w, uFin3.y)), s);
    c *= 1.0 - uFin.w * smoothstep(0.5, 1.3, length((at - 0.5) * vec2(uAspect, 1.0)));
  }
  // (What is outside under the open sky, at the foot of the frame, is held down: the room is the picture.)
  // One grain over everything, room and people alike: clumps a pixel and a half across with a finer one in them,
  // strongest in the middle tones, as film's is.
  float n = (hash(floor(gl_FragCoord.xy / 1.6) + uGrain) + hash(gl_FragCoord.xy + uGrain.yx) - 1.0) * 0.5;
  // (true black stays black under the finish)
  c += n * (uFin3.x * (1.0 - 0.6 * dot(c, vec3(0.333))) + 1.0 / 255.0) * (uFin.w < 0.0 ? 1.0 : step(1e-5, max(c.r, max(c.g, c.b))));
  o = vec4(tearPop(c) * uFade, 1.0);
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').slice(0, 12).join('\n'));
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, vs.includes('aDust') ? 'aDust' : 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

let P = null;
let stage, movingProps, gallery, quad = null;
let dustBuf = null;
let floatTargets = false;
const targets = {};
function makeTarget(w, h, hdr = floatTargets) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return { t, f, w, h };
}
function setup() {
  floatTargets = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
  if (params.get('float') === '0') floatTargets = false;
  P = {
    room: program(ROOM_VERT, ROOM_FRAG),
    person: program(PERSON_VERT, PERSON_FRAG),
    dust: program(DUST_VERT, DUST_FRAG),
    blur: program(VERT_TARGET, BLUR_FRAG),
    post: program(VERT_TARGET, POST_FRAG),
    mix: program(VERT_TARGET, MIX_FRAG),
  };
  gallery = galleryMesh(gl,program);
  stage = new Stage(gl,program);
  movingProps = new MovingProps(gl,program);
  quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  dustBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf);
  gl.bufferData(gl.ARRAY_BUFFER, DUST_N * 16, gl.DYNAMIC_DRAW);
  live = new Live(gl, manifest, { set: SET, float: floatTargets });
}
// The page's boxes, measured only when they change (a ResizeObserver, or the window's size), never in a frame:
// a box read in a frame, after the scare has written its styles (the blur, the dark round her face, her layer's
// transform), has the browser work out the whole page's style and layout again first, every frame. Where the
// room's canvas is, is kept as its place within #app; the narrow screen's pan (`follow`, which moves it by a
// transform) is put back on from `pan.px`. Scare effects never move the cabinet.
const layout = { dirty: true, app: { w: 0, h: 0, left: 0, top: 0 }, canvas: { w: 0, h: 0, x: 0, y: 0 } };
function measure() {
  if (!layout.dirty) return layout;
  layout.dirty = false;
  const a = app.getBoundingClientRect();
  const c = canvas.getBoundingClientRect();
  layout.app = { w: app.clientWidth, h: app.clientHeight, left: a.left, top: a.top, width: a.width, height: a.height };
  layout.canvas = { w: canvas.offsetWidth, h: canvas.offsetHeight, x: c.left - a.left - (pan.on ? pan.px : 0), y: c.top - a.top };
  return layout;
}
{
  const dirty = () => (layout.dirty = true);
  if (typeof ResizeObserver === 'function') {
    const watch = new ResizeObserver(dirty);
    watch.observe(app);
    watch.observe(canvas);
  }
  addEventListener('resize', dirty);
}
/** Where #app and the room's canvas are on the page, as boxes (left, top, width, height), from the measures above. */
function boxes() {
  const L = measure();
  const page = { left: L.app.left, top: L.app.top, width: L.app.width, height: L.app.height, right: L.app.left + L.app.width, bottom: L.app.top + L.app.height };
  const left = L.app.left + L.canvas.x + (pan.on ? pan.px : 0);
  const top = L.app.top + L.canvas.y;
  return { page, box: { left, top, width: L.canvas.w, height: L.canvas.h, right: left + L.canvas.w, bottom: top + L.canvas.h }, app: L.app };
}
function resize() {
  const css = { width: measure().canvas.w, height: layout.canvas.h };
  const dpr = Math.min(devicePixelRatio || 1, SET === 'half' ? 2 : 2.5);
  // The cutaway is also the size of the 4x MSAA figure buffers. Bound it on Retina displays.
  const cap = SET === 'half' ? 1600 : params.has('keep') ? 2560 : 1536;
  const w = Math.max(16, Math.min(cap, Math.round(css.width * dpr)));
  const h = Math.max(9, Math.round((w * css.height) / Math.max(1, css.width)));
  if (canvas.width === w && canvas.height === h && targets.scene) return;
  canvas.width = w;
  canvas.height = h;
  for (const t of Object.values(targets)) {
    gl.deleteTexture(t.t);
    gl.deleteFramebuffer(t.f);
  }
  targets.scene = makeTarget(w, h);
  targets.halfA = makeTarget(w >> 1, h >> 1);
  targets.halfB = makeTarget(w >> 1, h >> 1);
  targets.quarterA = makeTarget(w >> 2, h >> 2);
  targets.quarterB = makeTarget(w >> 2, h >> 2);
  // The post pass is already tone-mapped. Its blur can reuse the two finished bloom buffers.
  targets.post = makeTarget(w, h, false);
}

// ------------------------------------------------------------------ the people's sequences
const FPS = manifest.fps;
function sequence(id, clip) {
  const spec = manifest.clips[id][clip];
  const frames = manifest.people[id]?.frames ?? {};
  const first = Math.round(spec.from * FPS);
  const last = Math.round(spec.to * FPS);
  const list = [];
  for (let f = first; f <= last; f += spec.step) list.push(frames[f] && frames[f].clip === clip ? { ...frames[f], f } : null);
  // (A loop's last frame is its first again.)
  if (clip !== 'react') list.pop();
  return { list, step: spec.step / FPS, length: spec.to - spec.from };
}
const SEQ = {
  idle: sequence('jo', 'idle'),
  react: sequence('jo', 'react'),
  sway: sequence('ghost', 'sway'),
};
// (He is gone when the last frame he is in has played.)
let reactEnd = 0;
SEQ.react.list.forEach((fr, i) => {
  if (fr) reactEnd = (i + 1) * SEQ.react.step;
});
const B = manifest.beats;

// ------------------------------------------------------------------ what is going on
const S = {
  time: 0,
  lampOn: true,
  lampLevel: 1,
  lampAt: -10,
  ghost: false,
  ghostOpacity: 0,
  ghostAt: -10,
  jo: 'idle',          // idle, turning (the idle frame he was in gives way to the reaction), react, gone
  joAt: 0,
  joIdleHeld: 0,
  reactT: 0,
  fired: {},
  exposure: 1,
  cool: 0,
  roll: 0,
  tvDim: 1,
  tvShot: 0,
  tvNext: 0,
  tvMix: 0,
  tvCutAt: 2.5,
  /** The television's light on the room at this moment (linear; 1, 1, 1 is white at its usual strength): what the programme drives. */
  tvLight: [0.75, 0.88, 0.95],
  nudge: 0,
  nudgeV: 0,
  fade: 0,
  fadeTo: 1,
  again: -1,
  held: false,
  stir: 0,
  /**
   * Where the page is. 'prepare': everything can be tried and she can be put anywhere, and nobody reacts.
   * 'count': Ready was pressed, the countdown can be called off. 'run': it has started, Jo reacts.
   * (The captures, which have no pads to press, begin in a run; `?phase=` says otherwise.)
   */
  phase: ['prepare', 'run'].includes(params.get('phase')) ? params.get('phase') : params.get('ui') === '0' || params.has('auto') ? 'run' : 'prepare',
  countAt: 0,
  countLeft: 0,
  againTo: 'prepare',
};
/** The count before a run, in seconds. */
const COUNT = 3;
const EXPOSURE = Number(params.get('exposure')) || 2.1;
const LAMP = Number(params.get('lamp')) || 1.0;
/** How far the eyes open when the lamp goes. */
const DARK_GAIN = 1.6;
// The night's light (QUEUE 16, docs/proof/atmosphere/PLAN.md 3 and 5; mock 3, accepted): the fill cut and the film
// finish. ?finish=0 shows the room as it was before. k: the lamp's bounce far from it, the TV's bounce near the set,
// far from it, the rest group (window, hall, world). d: metres, the lamp's cut from and to, the TV's from and to.
// The house getting worse can move them (CUT is not frozen).
const FINISH_ON = params.get('finish') !== '0';
// (The TV's bounce is the same with the lamp on or out: its light does not care about the lamp. Switching the lamp
// off never brightens anything: scripts/proof/29-atmos-lampcheck.py.) ?cut=a,b,c,d and ?cutd=... try other numbers.
const numbersOf = (name, n) => {
  const v = (params.get(name) ?? '').split(',').map(Number);
  return v.length === n && v.every(Number.isFinite) ? v : null;
};
const CUT = FINISH_ON
  ? { k: numbersOf('cut', 4) ?? [0.66, 0.82, 0.6, 0.85], d: numbersOf('cutd', 4) ?? [1.0, 3.2, 0.6, 2.2], figTv: 0.67 }
  : { k: [1, 1, 1, 1], d: [0.9, 2.4, 0.9, 2.6], figTv: 1 };
// finish.py's steps 2 to 6 in the post pass: mid power, toe from and to, cool pull with the lamp on and out, hue kept
// on and out, the corners, grain.
const FINISH = FINISH_ON
  ? { mid: 1.11, toe: [0.001, 0.022], cool: [0.53, 0.84], keep: [0.66, 0.48], vig: 0.21, grain: 0.045, lift: Number(params.get('eyelift') ?? 0) }
  : { mid: 1, toe: [0, 0], cool: [0, 0], keep: [0, 0], vig: -1, grain: 0.05, lift: 1 };
// The eyes open for the dark, but under the finish only this much (0: not at all): the lamp going out must leave the
// room darker, not lift it past where it was (Tim, piece 1).
const EYES_DARK = 1 + (DARK_GAIN - 1) * FINISH.lift;
// (her and Jo are lit by the measured bounce, worked out once at the start: the same cut on it)
Live.BOUNCE_CUT = [CUT.k[0], CUT.figTv];
const sound = new Sound(manifest.audio);
// The television's programme (tv.js): its picture, its light on the room, its sound. It runs on its own clock.
const telly = new Television();
// The house gets worse as a run goes on (house.js): the set's static, the lamp's brownout, a channel change.
const effects = new RoomEffects();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const house = new House(sound, telly);
const radio = new Radio($('pad-radio'), sound, caption);
sound.television = telly;
// The TV pad (tvflash.js): her close-up on his television. `tvFlashed`: what it does to Jo.
const tvFlash = gl ? new TvFlash(gl, telly, { start: () => sound.play('tv_static', { gain: 0.32, into: sound.tvFilter, quietLog: true }), pulse: rec => tvFlashed(rec) }) : null;
// Jo's meter (meter.js): the whole game's resident card, over the pads. It reads Jo; it changes nothing.
const meter = new JoMeter(addMonitor('jo', 'Jo', 'ui/jo.png'));
const game = meter.progress = new Haunting();
meter.render();
const rateLabel = meter.el.querySelector('.rate strong');
rateLabel.id = 'bpm';
meter.el.append($('fear-hint'));
// Jo's own sounds (scripts/proof/14-sounds.mjs, packed by 15-now-pack.mjs).
for (const name of ['hm', 'sigh', 'grunt', 'rage', 'couch_sit', 'step_a', 'step_b', 'step_c', 'kick', 'crash', 'bulb']) sound.files[name] = { file: `audio/${name}.mp3`, loop: false };
window.__proofSound = sound;
// What just happened, for a screen reader only (#caption is visually hidden: Tim, Dec 2026, the game is explored,
// not narrated). Nothing is shown on the page.
function caption(text) {
  $('caption').textContent = text;
}

function cutLamp(cut, by) {
  // (Kicked over, it stays out for the rest of the run.)
  if (S.lampBroken) return caption('The lamp is on the floor. Start over stands it up again.');
  if (S.lampOn === !cut) return;
  S.lampOn = !cut;
  S.lampAt = S.time;
  $('pad-lamp').classList.toggle('is-on', cut);
  $('pad-lamp').setAttribute('aria-pressed', String(cut));
  sound.play('click', { gain: 0.5, pan:-.68, reflect:true });
  if (cut) sound.play('tick', { gain: 0.4, delay: 0.5, pan:-.68, reflect:true });
  sound.lamp(!cut);
  caption(cut ? 'The lamp is cut. Only the television lights the room.' : by === 'jo' ? 'Jo switches the lamp back on.' : 'The lamp is back.');
}
function showGhost(on) {
  if (S.ghost === on) return;
  S.ghost = on;
  S.ghostAt = S.time;
  $('pad-ghost').classList.toggle('is-on', on);
  $('pad-ghost').setAttribute('aria-pressed', String(on));
  if (on) {
    sound.play('sting', { gain: 0.55 });
    sound.play('breath', { gain: 0.4, delay: 0.25 });
    sound.play('static', { gain: 0.22, delay: 0.05 });
    S.stir = 1;
    caption(S.phase !== 'run' ? 'She shows herself. Nobody reacts while you prepare.' : S.jo === 'gone' ? 'She shows herself. Nobody is here to see.' : inSight() || FILM_GHOST ? 'She shows herself.' : 'She shows herself. Jo has his back to her.');
    if (FILM_GHOST && S.phase === 'run') joSees();
  } else caption('She is hidden again.');
}
/** Jo sits facing the television: what is before him, to either side, he can see; what is behind the couch he cannot. */
function inSight() {
  if (!live || FILM_GHOST) return false;
  if (man?.ready) return man.sees(live.at.x, live.at.z);
  const jo = live.meta.jo.at;
  const dx = live.at.x - jo[0];
  const dz = live.at.z - jo[2];
  return dz < -0.2 && Math.abs(Math.atan2(dx, -dz)) < 1.3;
}
function joHead() {
  if (!live || S.jo === 'gone') return null;
  if (man?.ready) return man.gone ? null : [...man.head];
  if (joLive && live.jo) return [live.jo.centre[0], live.jo.centre[1] + 0.62, live.jo.centre[2]];
  const at = live.meta.jo.at;
  if (S.jo === 'react' && S.reactT > B.walk) {
    const u = Math.min(1, (S.reactT - B.walk) / Math.max(0.5, B.gone - B.walk));
    return [at[0] + (5.6 - at[0]) * u, 1.6, 2.45 + 0.5 * u];
  }
  return [at[0], S.jo === 'react' && S.reactT > B.up ? 1.6 : 1.2, at[2] - 0.05];
}
function joSees() {
  if (S.jo !== 'idle') return;
  S.jo = 'turning';
  S.joAt = S.time;
  S.joIdleHeld = idlePhase();
  S.reactT = 0;
  S.fired = {};
}
/** Start over: back to Prepare (through black). She keeps her spot. */
function startOver() {
  if (S.again >= 0) return;
  clearLines();
  // (her voice, said before: Jo does not hear it after the start over)
  clearTimeout(voiceTimer);
  cancelPendingScare();
  S.again = S.time;
  S.againTo = 'prepare';
  S.fadeTo = 0;
  $('countdown').hidden = true;
}
// ---- Prepare, Ready, the count, the run
const PHASES = {
  prepare: ['Prepare', 'Try the lamp, TV and radio and put her where you want her. Nobody reacts yet.', 'Begin'],
  count: ['Starting', 'She starts hidden, where she is. You can still move her.', 'Cancel'],
  run: ['Started', 'Jo reacts now. Start over goes back to Prepare.', ''],
};
function showPhase() {
  const [name, line, button] = PHASES[S.phase];
  app.dataset.phase = S.phase;
  $('phase-name').textContent = name;
  $('phase-line').textContent = line;
  $('ready-name').textContent = button;
  $('ready').setAttribute('aria-label', S.phase === 'count' ? 'Cancel the count' : `Begin: a count from ${COUNT}, then it starts`);
}
/** Ready starts the count. The same key or Escape cancels it. */
function ready() {
  if (app.dataset.loading === 'true' || S.again >= 0) return;
  begin();
  if (S.phase === 'count') {
    cancelCount();
    return;
  }
  if (S.phase !== 'prepare') return;
  scare.release();
  reset('count');
  S.countAt = S.time;
  S.countLeft = COUNT + 1;
  showPhase();
  caption(`It starts in ${COUNT}, with her hidden where she is.`);
}
/** Calls the count off, back to preparing, with nothing lost. True if there was one. */
function cancelCount() {
  if (S.phase !== 'count' || S.again >= 0) return false;
  S.phase = 'prepare';
  $('countdown').hidden = true;
  showPhase();
  caption('Called off. Still preparing.');
  return true;
}
function countStep() {
  if (S.phase !== 'count' || S.again >= 0) return;
  const left = Math.max(0, Math.ceil(COUNT - (S.time - S.countAt) - 1e-6));
  if (left === S.countLeft) return;
  S.countLeft = left;
  if (left === 0) {
    // Start on the beat after 1, with no extra zero or restart fade.
    sound.tock(true);
    reset('run');
    return;
  }
  const el = $('countdown');
  el.firstElementChild.textContent = String(left);
  el.setAttribute('aria-label', String(left));
  el.hidden = false;
  // (the number's little swell, again)
  el.classList.remove('beat');
  void el.offsetWidth;
  el.classList.add('beat');
  sound.tock(false);
}
function reset(to = 'prepare') {
  clearLines();
  cancelPendingScare();
  // (Finish it, cut off or done: Jo comes back below (resetJo); her blood goes with it, she is clean again (Tim,
  // 2026-12-10: fresh blood only after the kill); the house's sound comes back)
  if (live) live.blood = 0;
  if (kill) {
    for (const c of kill.cries) c.stop();
    kill = null;
    if (live) Object.assign(live, { hunch: 0, kneel: 0, jumpHeight: 0, force: null, hands: null });
    $('pad-finish').classList.remove('is-on');
  }
  if (man) man.kicking = 0;
  if (S.quietAt != null || S.killedAt != null) {
    sound.drop(false, undefined, 1);
    sound.hushTv(false, 1);
  }
  S.quietAt = S.killedAt = null;
  // (his blood on the floor goes with him: he is back; hers stays on her)
  S.pool = null;
  game.reset();
  tvFlash?.reset();
  $('action-symbol').replaceChildren();
  $('action-text').textContent='';
  clearTimeout(voiceTimer);
  clearTimeout(voiceLit);
  clearTimeout(hearTimer);
  $('pad-voice').classList.remove('is-on');
  notice = null;
  S.doorFocus=0;
  house.reset();
  effects.reset();
  if (scare.three) scare.three.constructor.lensHits = 0;
  radio.reset();
  S.lampOn = true;
  S.lampLevel = 1;
  S.lampAt = -10;
  S.ghost = false;
  S.ghostOpacity = 0;
  S.ghostAt = -10;
  S.jo = 'idle';
  S.reactT = 0;
  S.fired = {};
  S.cool = 0;
  S.exposure = 1;
  S.roll = 0;
  S.nudge = 0;
  S.nudgeV = 0;
  S.sight = 0;
  S.lampBroken = false;
  resetJo();
  meter.reset();
  explainUntil = 0;
  bpm = 68;
  panelAt = -1;
  if (lamp) lamp.reset();
  $('pad-lamp').classList.remove('is-broken');
  $('pad-lamp').removeAttribute('aria-disabled');
  // (She keeps her spot: where she was left is where she is, hidden, when a run starts, and when it is started over.)
  for (const id of ['pad-lamp', 'pad-ghost']) {
    $(id).classList.remove('is-on');
    $(id).setAttribute('aria-pressed', 'false');
  }
  sound.lamp(true);
  S.phase = to;
  $('goal-status').textContent = '';
  $('countdown').hidden = true;
  showPhase();
  caption(to === 'run' ? 'It has started. She is hidden, where you left her. Jo reacts now.' : 'Prepare again: she is where you left her. Nobody reacts yet.');
}
function toggleHud() {
  const show = app.dataset.hud === 'off';
  app.dataset.hud = show ? 'on' : 'off';
  $('pad-hud').setAttribute('aria-pressed', String(show));
  try {
    localStorage.setItem('proof.hud', app.dataset.hud);
  } catch {
    // Keep the switch usable when storage is disabled.
  }
}
function toggleSound() {
  const on = !sound.muted;
  sound.mute(on);
  $('pad-sound').setAttribute('aria-pressed', String(!on));
  try {
    localStorage.setItem('proof.muted', on ? '1' : '0');
  } catch {
    // (No storage: the choice lasts as long as the page.)
  }
}
function toggleJo(to = !joWanted) {
  // (Jo is live always now: jo.js. There is no film of him to go back to.)
  if (man) return Promise.resolve(true);
  joWanted = to;
  if (!live || FILM_GHOST) return Promise.resolve(false);
  if (!to) {
    joLive = false;
    caption('Jo: his film (path-traced, frame by frame). J for the live figure.');
    return Promise.resolve(false);
  }
  caption('Jo: loading the live figure.');
  return live
    .loadJo()
    .then(() => {
      joLive = joWanted;
      if (joLive) caption("Jo: the game's own figure, drawn live and lit as she is. J for his film.");
      return joLive;
    })
    .catch((e) => {
      joWanted = false;
      fail(`Jo, live, did not load: ${String(e.message || e).slice(0, 200)}`);
      return false;
    });
}
// The Scare pad: her face at the glass, screaming (scare.js). It is for whoever is watching: nobody in the room
// reacts to it, and nothing in the room changes.
const scare = new JumpScare({ base: 'assets/scare/', muted: () => sound.muted, play: (hit) => sound.scare(undefined, hit), still: () => matchMedia('(prefers-reduced-motion: reduce)').matches && !params.has('motion'), her: () => ({ direct: mode => effects.direct(mode,man,live,meter.distress), live: FILM_GHOST ? null : live, front, sound, set: SET, jo: man?.ready ? man : null, shown: S.ghost, again: S.again >= 0, lamp: scareLamp, tv: tvHiccup, boxes, defocus: (px) => (S.defocus = px), tear: (v) => (S.tear = v), hide: () => showGhost(false), push: scarePush }) });
let scareLit = false;
let scareHeld = false;
/**
 * The scare at the glass puts the lamp out and gives it back (scare3d.js): `v` 0..1, how far it is out on top of
 * what the Lamp pad says (1: out). The pad, `S.lampOn` and Jo are not told: it is the picture's and nobody's in
 * the room. With no `v`: is the lamp on (and standing) at all.
 */
function scareLamp(v) {
  if (v === undefined) return S.lampOn && !S.lampBroken;
  S.scareDark = Math.max(0, Math.min(1, v));
}
// She, walked out of the room's open side toward the camera: drawn on a canvas of its own over the page (front.js).
let front = null;
let scareDue = null;
let herWait = 0;
function cancelPendingScare() {
  if (herWait) cancelAnimationFrame(herWait);
  herWait = 0;
  scareDue = null;
  clearTimeout(hearTimer);
  hearTimer = 0;
  if (scare.three?.running) {
    scare.three.end();
    sound.scareCut();
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelPendingScare();
});
/** A cold start needs the model. The scare has its own visibility (scare.shows)
 * and must never operate the player's Ghost switch while waiting for it. */
function waitForHer() {
  if (herWait) return;
  void scare.loadHer?.();
  const t0 = performance.now();
  const tick = () => {
    herWait = 0;
    if (scare.three?.ready) return jumpScare();
    if (performance.now() - t0 < 15000) herWait = requestAnimationFrame(tick);
  };
  herWait = requestAnimationFrame(tick);
}
/**
 * The television's picture, for the scare's start and the ambient pre-tells (scare3d.js): 'hiccup', held for two
 * frames and then on where it would have been, with one frame slipped; 'drop', one frame held. Its sound goes on.
 */
let tvGlitch = null;
let tvFrozen = false;
/**
 * The room scare's push-in toward her (scare3d.js `atRoom`): `k` the camera's zoom on top of its own (1: none),
 * about where her head is on the frame as it begins (view()).
 */
function scarePush(k) {
  if (!(k > 1.0001) || !live) {
    S.scarePush = 1;
    S.scarePushAt = null;
    return;
  }
  if (!S.scarePushAt) {
    S.scarePush = 1;
    const mount = live.ceiling;
    S.scarePushAt = live.onScreen(mount ? [mount.x, mount.y, mount.z] : [live.at.x, (live.at.y ?? 0) + 1.5, live.at.z], view());
  }
  S.scarePush = k;
}
function tvHiccup(kind) {
  // ('freeze': the picture stopped where it is until 'free': the scare at the glass, while she is gone)
  if (kind === 'freeze') {
    if (telly.held === null && !tvGlitch) {
      telly.hold(telly.time);
      tvFrozen = true;
    }
    return;
  }
  if (kind === 'free') {
    if (tvFrozen) telly.release();
    tvFrozen = false;
    return;
  }
  if (tvGlitch || telly.held !== null) return;
  tvGlitch = { t0: telly.t0, frames: kind === 'drop' ? 1 : 2, slip: kind === 'drop' ? 0 : 0.15 + Math.random() * 0.5 };
  telly.hold(telly.time);
}
function tvGlitchStep() {
  if (!tvGlitch) return;
  if (tvGlitch.frames > 0) tvGlitch.frames--;
  else if (telly.held !== null && tvGlitch.t0 !== null) {
    telly.held = null;
    telly.t0 = tvGlitch.t0;
    telly.last = null;
    tvGlitch.t0 = null;
    S.tvSlip = tvGlitch.slip;
    if (!tvGlitch.slip) tvGlitch = null;
  } else {
    S.tvSlip = 0;
    tvGlitch = null;
  }
}
function fireScare() {
  scareDue = null;
  // (held at the glass, the press lets her go: scare.js; in the windup it strikes instead)
  const letGo = scare.held && !scare.winding;
  const striking = scare.winding;
  if (!scare.fire()) {
    if (letGo) caption('She lets go.');
    // (struck in the windup: the scream comes now, and he hears it now)
    else if (striking && hearTimer) hearScream();
    return;
  }
  // The hit, not the wind-up or a second tap to release a held pose,
  // counts as one scare. A hidden ghost stays hidden between strikes.
  hearScream();
}
let hearTimer = 0;
function hearScream() {
  clearTimeout(hearTimer);
  const clip=scare.three;
  const left=clip?.running && clip.held===null ? Math.max(0,clip.t0+clip.hitIn*1000-performance.now()) : 0;
  hearTimer=setTimeout(()=>{
    hearTimer=0;
    if(!man?.ready || man.dead || man.gone || S.phase!=='run' || S.again>=0 || game.fleeing) return;
    game.scares=Math.min(2,game.scares+1);
    const at=clip?.ceiling ?? live.at;
    if(!man.fright) man.startle(at);
    else {
      man.remember('sight',[at.x,1.35,at.z]);
      man.jolt={t:0,size:.8,side:-1,shudder:32};
    }
  },left);
}
/**
 * She is turned to his head (scare3d.js `TO_JO`), and (`body`) before his body: not his head, that may be looking
 * round. Without `body`: only turned to him (her face is there to be seen if he looks).
 */
function screamsAtHim(body = true) {
  if (!man?.ready || !live) return false;
  const h = man.head;
  const dx = h[0] - live.at.x;
  const dz = h[2] - live.at.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.25) return false;
  const toward = (Math.sin(live.at.yaw) * dx + Math.cos(live.at.yaw) * dz) / d;
  const off = Math.atan2(Math.sin(Math.atan2(-dx, -dz) - man.root.yaw), Math.cos(Math.atan2(-dx, -dz) - man.root.yaw));
  return toward > (scare.three?.constructor?.TO_JO ?? 0.6) && (!body || Math.abs(off) < 1.3);
}
function jumpScare() {
  if (S.again >= 0 || herWait) return;
  // Only the 3D model can play this, including the first press after a reload.
  if (!FILM_GHOST && !scare.three?.ready) return waitForHer();
  // (With her out before the room and to be seen, the cut lands on a jump of hers: she jumps now, and her face
  // comes with the jump: `step`. With a windup before the hit (scare3d.js) the tap is answered at once instead:
  // the hit lands in its own time after it.)
  if (live && live.twinned && live.outside && S.ghostOpacity > 0.5 && !scare.showing && !S.held && !scare.windup) {
    if (!scareDue) scareDue = { n: live.glitch.count, at: S.time };
    live.glitch.hold = 0;
    return;
  }
  fireScare();
}
/** She, out before the room: once a frame, after the room is drawn. */
function drawFront() {
  if (front && live) front.frame(live, { crossing: !scare.showing && !kill && S.ghost && S.again < 0 && !S.held, view: view(), show: FILM_GHOST || scare.hiding ? 0 : Math.max(S.ghostOpacity, scare.shows), exposure: EXPOSURE * S.exposure, cool: S.cool * 0.5 * (1 - S.lampLevel), fade: S.fade, time: S.time, fin: FINISH.vig < 0 ? null : FINISH, lampOut: Math.min(1, Math.max(0, 1 - S.lampLevel)) });
}
/**
 * A click or a tap: on the floor, she goes there. Below where the floor ends, she comes out toward the camera, all
 * the way. And so she does when she already stands at the front of the floor and the floor just before her is
 * tapped again: on a phone held upright what is below the floor is a finger's breadth and no more, so "toward me,
 * and again" is the way out there.
 */
function sendHer(px, py) {
  if (!live || !live.ready || FILM_GHOST) return;
  const box = canvas.getBoundingClientRect();
  if (py < box.top) return;
  let [x, z] = live.floorAt((px - box.left) / box.width, (py - box.top) / box.height, view());
  const edge = live.floor.inside;
  const again = !live.outside && !live.moving && live.go.z > edge - 0.3 && z > edge - 0.5 && Math.abs(x - live.go.x) < 0.8;
  if (py >= box.bottom - 8 || z > live.floor.end || again) z = live.twinned ? live.floor.end + Live.REACH - 0.06 : edge - 0.03;
  live.walkTo(x, z);
}
/** Said once each: at the front of the floor, that she can come out of it; out at the last, what to press. */
const said = { front: false, glass: false };
function sayTheWayOut() {
  if (!live || !live.twinned || S.ghostOpacity < 0.9 || live.moving || scare.showing || app.dataset.loading === 'true') return;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!said.front && !live.outside && live.at.z > live.floor.inside - 0.3) {
    said.front = true;
    caption(touch ? 'Tap the floor before her once more: she comes out of the room, to you.' : 'The down arrow again, or a click below the floor: she comes out of the room, to you.');
  } else if (!said.glass && live.out > Live.REACH - 0.3) {
    said.glass = true;
    said.front = true;
    caption(touch ? 'She is at the glass. Scare. A tap on the room sends her back in.' : 'She is at the glass. Scare (6). The up arrow or a click on the room sends her back in.');
  }
}
// The Voice pad: her voice (sound.js `whisper`: a whispered line or a hush; never the same twice running; as near
// and as far across as she is). In a run Jo hears it once it has been said (jo.js `hearVoice`), if he is there and
// not frightened already; in Prepare nobody reacts. (docs/proof/voice/PLAN.md)
let voiceTimer = 0;
let voiceLit = 0;
function speak() {
  const at = live?.at;
  const glass = !!live?.outside;
  const p = at ? [at.x, 1.5, at.z] : null;
  const said = sound.whisper(p ? { pan: live.onScreen(p, view())[0] * 2 - 1, metres: live.depthOf(p), glass } : {});
  // (lit while she speaks, as Scare is while her face shows)
  clearTimeout(voiceLit);
  $('pad-voice').classList.add('is-on');
  voiceLit = setTimeout(() => $('pad-voice').classList.remove('is-on'), said.seconds * 1000);
  caption(said.line ? `She whispers: ${said.line}` : 'She whispers.');
  clearTimeout(voiceTimer);
  if (S.phase !== 'run' || !p || !man?.ready || man.gone || man.fright) return;
  game.listening = true;
  const from = { x: at.x, y: 1.45, z: glass ? Math.max(at.z, 4.8) : at.z };
  voiceTimer = setTimeout(() => {
    voiceTimer = 0;
    game.listening = false;
    if (S.phase === 'run' && man?.ready && !man.gone && !man.fright && S.again < 0) {
      man.hearVoice(from);
      if (game.lines < 2) line(++game.lines === 1 ? 'jo_who' : 'jo_hell');
    }
  }, (said.seconds + 0.25) * 1000);
}
// ---- Finish it (Tim, Dec 2026): she kills Jo. Implied: the sofa hides it. She lunges at him on the couch and
// takes him down onto the floor before it; from the camera only his legs show, from the knee down, past the
// couch's end, toward the door, and she over him, hunched, jerking, rising and falling. His legs kick and go
// still. She stands, with his blood on her gown and from her mouth for the rest of the session (Start over
// brings him back; it stays on her). The sound carries it, and then the house goes quiet. No hard stop.
// The pad unlocks when his fear is near the top and he is still in the room (and in a run); locked, it is greyed.
const KILL = {
  open: JoMeter.scaredAt,
  // where his feet lie (x, z): he lies along x, his feet to the door, his head away from it. (Measured at 1440x900,
  // live.js Live.SPLIT: 3.3 shows 0 points of him above the knee, lying still and kicking, and his shins; 3.62
  // showed his thighs past the couch's end.)
  feet: [3.45, 2.25],
  her: [-1.2, 0, -Math.PI / 2], // where she kneels from his feet (x, z): astride him, over his chest, facing his head
  contact: 0.24,            // seconds from the tap: she has him (the lunge is over)
  kill: 0.62,               // she is down over him
  still: 3.9,               // his legs have stopped
  rise: 4.75,               // she stands
  end: 5.35,                // and is the player's again
  quiet: 9,                 // the house's sound comes back this long after
  // his blood on the floor (S.pool): where it starts from his feet (x, z: by his knees, behind the couch's end), how
  // far it runs out along him and across (m: across is toward the camera, where this low view sees the floor at all),
  // how long it takes to spread (s, slowing as it goes)
  pool: [-0.45, 0.35, 0.85, 0.8, 4.5],
};
let kill = null;
let finishOpen = null;
let finishReady = null;
let explainUntil = 0;
const fearHint = $('fear-hint').textContent.trim().replace(/\s+/g, ' ') + '.';
const finishHints = {
  gone: { key: 'Jo is\noutside', message: 'Jo is already outside.' },
  dead: { key: 'Start\nover', message: 'Restart to try again.' },
  prepare: { key: 'Begin\nfirst', message: 'Press Begin first. ' + fearHint, fear: true },
  count: { key: 'Wait for\nstart', message: 'Wait for the countdown. ' + fearHint, fear: true },
  outside: { key: 'Return\ninside', message: 'Bring her back inside.' },
  scare: { key: 'Scare in\nprogress', message: 'Wait for the scare to end.' },
  fear: { key: 'Scare Jo\nmore', message: fearHint, fear: true },
};
function finishHint() {
  if (man?.gone) return finishHints.gone;
  if (man?.dead) return finishHints.dead;
  if (S.phase !== 'run') return finishHints[S.phase];
  if (live?.outside) return finishHints.outside;
  return scare.showing ? finishHints.scare : finishHints.fear;
}
const qa = (x, y, z, a) => [x * Math.sin(a / 2), y * Math.sin(a / 2), z * Math.sin(a / 2), Math.cos(a / 2)];
const qm = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
/** Can it be done now: his fear near the top, he in the room and alive, a run on, she in the room and no scare up. */
function finishable() {
  if (S.phase==='prepare') return !!man?.ready && !kill && !man.dead && !man.gone && !scare.showing;
  if (kill || !man?.ready || man.gone || man.dead || S.phase !== 'run' || S.again >= 0 || !live?.ready || FILM_GHOST) return false;
  if (!game.fleeing || scare.showing || live.outside) return false;
  return (S.fearHold ?? meter.distress) >= KILL.open;
}
/** The pad as it is now: locked (greyed, a lock) or open. Each frame; the page is touched only when it changes. */
function finishPad() {
  syncKeys();
  // (while she is at him the pad is lit, not locked)
  const open = finishable() || !!kill;
  const ready = open && !kill && S.phase==='run';
  if (ready !== finishReady) {
    finishReady = ready;
    $('deck').dataset.ready = String(ready);
  }
  // The door can still be stuck while he is fleeing.
  const steps = $('steps');
  const complete = S.phase === 'run' && !!man?.gone;
  if (steps.dataset.complete !== String(complete)) {
    steps.dataset.complete = String(complete);
    steps.setAttribute('aria-label', complete ? 'Goal complete' : 'Goal');
  }
  const hint = !open && S.time < explainUntil ? finishHint() : null;
  const goal = ready ? 'Finish It is ready.' : hint ? hint.message :
    man?.gone ? 'Jo is outside.' : man?.dead ? '' : man?.fright ? 'Jo is trying to flee.' : '';
  if ($('goal-status').textContent !== goal) $('goal-status').textContent = goal;
  const el = $('pad-finish');
  if (!!hint !== el.classList.contains('explain')) el.classList.toggle('explain', !!hint);
  const hideFear = !hint?.fear;
  if ($('fear-hint').hidden !== hideFear) $('fear-hint').hidden = hideFear;
  if (hint && $('finish-hint').textContent !== hint.key) $('finish-hint').textContent = hint.key;
  if (open === finishOpen) return;
  finishOpen = open;
  if(!open)el.classList.remove('is-hit');
  el.classList.toggle('is-locked', !open);
  el.setAttribute('aria-disabled', String(!open));
  el.setAttribute('aria-label', open ? 'Finish It' : 'Finish It. ' + fearHint);
  if (ready) {
    explainUntil = 0;
    caption('Finish It is ready. Use it before Jo gets outside.');
  }
}
/** One of the kill's sounds through a low-pass (a cry into the floor, a blow through a body): `hz` how muffled. */
function muffled(name, hz, opts = {}) {
  if (!sound.ctx) return null;
  const into = (kill.muff ??= {})[hz] ?? (kill.muff[hz] = (() => {
    const f = sound.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = hz;
    f.Q.value = 0.8;
    f.connect(sound.master);
    return f;
  })());
  return sound.play(name, { ...opts, into });
}
function explainFinish() {
  if (finishable() || kill) return;
  explainUntil = S.time + 3.5;
  finishPad();
}
function finishIt() {
  if (!finishable()) {
    explainFinish();
    return;
  }
  clearLines();
  const rnd = Math.random;
  const [fx, fz] = KILL.feet;
  const to = { x: fx + KILL.her[0], z: fz + KILL.her[1], yaw: KILL.her[2] };
  const from = { x: live.at.x, z: live.at.z, yaw: live.at.yaw };
  const atDoor = man.state === 'door' || man.walk?.then === 'gone' || (man.next?.state === 'door');
  const drag = atDoor ? { start:man.capturePose(), door:man.doorOpen, duration:.59, lift:.52 } : null;
  const catchAt = drag ? {x:drag.start.pp[0]-.35, z:drag.start.pp[2], yaw:Math.PI/2} : to;
  const far = Math.hypot(catchAt.x - from.x, catchAt.z - from.z);
  // The lunge: three to five of her jumps, over a quarter of a second, each a little to one side of the line,
  // her head thrown each time, her body square to him at the last.
  const n = Math.max(3, Math.min(5, Math.ceil(far / 0.7) + 1));
  const jumps = [];
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const side = i < n ? (rnd() * 2 - 1) * 0.12 : 0;
    const dir = Math.atan2(catchAt.x - from.x, catchAt.z - from.z);
    jumps.push({
      t: (KILL.contact * (i - 0.6)) / n,
      x: from.x + (catchAt.x - from.x) * u + Math.cos(dir) * side,
      z: from.z + (catchAt.z - from.z) * u - Math.sin(dir) * side,
      yaw: i < n ? dir + (rnd() * 2 - 1) * 0.3 : catchAt.yaw,
      head: qm(qa(0, 1, 0, (rnd() * 2 - 1) * 0.5), qa(0, 0, 1, (rnd() * 2 - 1) * 0.6)),
      far: far / n,
    });
  }
  // (how long his fall takes: longer the farther he is from where he goes down, so that he is not thrown there)
  const joFrom = man.root;
  const over = Math.max(0.42, Math.min(1.1, 0.42 + 0.22 * Math.max(0, Math.hypot(joFrom.x - (fx - 1), joFrom.z - fz) - 1.2)));
  kill = { t: 0, from, to, jumps, over, next: KILL.kill, want: { hunch: 0.5, kneel: 0 }, held: 0, cries: [], fired: {}, muff: null, blood0: live.blood ?? 0 };
  if (drag) Object.assign(kill, {drag, over:.27});
  // she is shown for it, at once
  if (!S.ghost) {
    S.ghost = true;
    S.ghostAt = S.time - 0.5;
    $('pad-ghost').classList.add('is-on');
    $('pad-ghost').setAttribute('aria-pressed', 'true');
  }
  live.force = { reach: 0.6 };
  sound.play('sting_cluster', { gain: 0.55 });
  // (her breath at the end, decoded now if it is not yet: sound.js decodes her voice a few takes at a time)
  sound.decodeVoice?.(['her_inhale_room']);
  sound.play('breath', { gain: 0.35, delay: 0.05 });
  $('pad-finish').classList.add('is-on');
  finishPad();
  radio.reset();
  caption('She has him.');
}
/** The kill, one step: her pose, his legs, the sounds, in real seconds. */
function killStep(dt) {
  const K = kill;
  K.t += dt;
  // The door adds a pull between the approach and the fall. All subsequent
  // sounds, contact poses and the stain keep their timing relative to release.
  const D = K.drag;
  const t = K.t - (D ? Math.min(D.duration, Math.max(0,K.t-KILL.contact)) : 0);
  const rnd = Math.random;
  const G = live.glitch;
  // (each thing once, at its moment; a cry of his is kept, to be cut short)
  const at = (key, when, fn) => {
    if (K.fired[key] || t < when) return;
    K.fired[key] = true;
    const h = fn();
    if (h?.stop) K.cries.push(h);
  };
  const cut = (fade) => {
    for (const c of K.cries) fade ? c.fade(fade) : c.stop();
    K.cries = [];
  };
  // (nothing of her own: no walking, no jumps but these)
  live.path = [];
  live.keys.x = live.keys.z = 0;
  G.snap = null;
  G.echo = [];
  G.twitch = -1;
  G.hold = 1;
  while (K.jumps.length && t >= K.jumps[0].t) {
    const j = K.jumps.shift();
    Object.assign(live.at, { x: j.x, z: j.z, yaw: j.yaw });
    G.head = G.headTo = j.head;
    G.limbs = G.limbsTo = {};
    live.blend = K.jumps.length ? 1 : 0;
    live.at.walked += j.far * 1.6;
    G.count++;
    G.last = { n: G.count, far: j.far, dur: 0, how: 'go' };
  }
  if (D && K.t >= KILL.contact && !D.release) {
    const u = Math.min(1,(K.t-KILL.contact)/D.duration);
    at('grab', KILL.contact, () => {
      S.nudgeV += .05;
      sound.play('couch_sit', {gain:.55});
      return sound.play('jo_yelp', {gain:.85});
    });
    man.doorOpen = D.door*(1-ease(u*2));
    man.pullFromDoor(D.start,u,KILL.feet[0]+.13,KILL.feet[1]);
    live.hands = [man.wp[man.B.upperarm_l], man.wp[man.B.upperarm_r]];
    const [left,right] = live.hands;
    // Stay a forearm behind the shoulders as he leans back, even if he was
    // looking over one shoulder when the player hit the key.
    live.at.x = (left[0]+right[0])/2 - .36 - .06*(1-u);
    live.at.z = (left[2]+right[2])/2;
    live.at.yaw = Math.PI/2;
    live.hunch = .32*(1-u);
    live.kneel = .34*u*u;
    live.force = {reach:0};
    if (u===1) {
      D.release = {...live.at};
      live.hands = null;
    }
  }
  if (D?.release && t < KILL.kill) {
    const u = ease((t-KILL.contact)/(KILL.kill-KILL.contact));
    live.at.x = D.release.x + (K.to.x-D.release.x)*u*u;
    live.at.z = D.release.z + (K.to.z-D.release.z)*u - .38*Math.sin(Math.PI*u);
    live.at.yaw = D.release.yaw + (K.to.yaw-D.release.yaw)*ease(u*1.35);
  }
  if (D && t >= KILL.kill) Object.assign(live.at, K.to);
  Object.assign(live.go, { x: live.at.x, z: live.at.z, yaw: live.at.yaw, speed: 0 });
  if (D && K.t >= KILL.contact && !D.release) return;
  // ---- she has him: he goes down, a cry, the couch, the floor; "No! Get away!" cut off; then into the floor
  const down = KILL.contact + K.over;
  at('contact', KILL.contact, () => {
    man.fell({ x: KILL.feet[0], z: KILL.feet[1] }, K.over, !!D);
    S.nudgeV += 0.07;
    live.force = { reach: 1 };
    sound.play('kick', { gain: 0.75 });
    sound.play('couch', { gain: 0.6, delay: 0.03 });
    if (!D) return sound.play('jo_yelp', { gain: 0.85 });
  });
  at('floor', down, () => {
    if (D) S.nudgeV += .095;
    muffled('kick', 900, { gain: 0.95 });
  });
  if (D) at('land', KILL.kill, () => {
    S.nudgeV += .07;
    sound.play('couch_sit', {gain:.65});
  });
  at('no', down + 0.05, () => sound.play('jo_bolt', { gain: 0.8 }));
  at('noCut', down + 0.5, () => cut());
  at('panic', 1.25, () => muffled('jo_panic', 850, { gain: 0.85 }));
  at('creak1', 1.4, () => void sound.play('couch_sit', { gain: 0.55 }));
  at('panicCut', 2.05, () => cut(0.05));
  at('scream', 2.25, () => muffled('jo_scream_b', 520, { gain: 0.75 }));
  at('screamCut', 2.6, () => cut());
  at('last', 3.15, () => muffled('jo_yelp', 450, { gain: 0.6 }));
  at('breath', 3.45, () => muffled('jo_breath', 700, { gain: 0.45 }));
  at('breathOut', 4.1, () => cut(0.7));
  // ---- the house goes quiet
  at('quiet', 4.4, () => {
    sound.drop(true);
    sound.hushTv(true);
    S.quietAt = S.time;
  });
  // ---- her: down onto him, then at him (hunched, jerking, rising and falling), then up
  const W = K.want;
  if (D && t >= KILL.contact) live.jumpHeight = 0;
  if (t < KILL.contact) Object.assign(W, { hunch: 0.45, kneel: 0 });
  else if (D && t < KILL.kill) {
    // Let him clear her before the leap. Tuck, then drop the last few frames.
    const u = (t-KILL.contact)/(KILL.kill-KILL.contact);
    const flight = Math.max(0,(u-.21)/.79);
    live.jumpHeight = D.lift * 4*flight*(1-flight);
    Object.assign(W, {hunch:.15+.9*ease(flight), kneel:.34+.66*ease(flight)});
  }
  else if (t < KILL.kill) {
    const u = Math.min(1, (t - KILL.contact) / (KILL.kill - KILL.contact));
    // (in three steps, not eased: she drops)
    const s = Math.ceil(u * 3) / 3;
    Object.assign(W, { hunch: 0.5 + 0.5 * s, kneel: s });
  } else if (t < KILL.rise) {
    if (t >= K.next) {
      const late = (t - KILL.kill) / (KILL.rise - KILL.kill);
      const r = rnd();
      // (at least twice: by a third of the way, and by two thirds)
      const rises = K.rises ?? 0;
      if ((r < 0.2 || (rises === 0 && late > 0.3) || (rises === 1 && late > 0.65)) && late < 0.85) {
        K.rises = rises + 1;
        // she rises off him, and comes down again
        // (her torso up off him, on her knees still)
        Object.assign(W, { hunch: 0.2 + 0.2 * rnd(), kneel: 0.85 + 0.1 * rnd() });
        K.next = t + 0.22 + 0.25 * rnd();
        G.head = G.headTo = qm(qa(1, 0, 0, -0.35 - 0.3 * rnd()), qa(0, 0, 1, (rnd() * 2 - 1) * 0.5));
      } else {
        // a blow: down hard, her head with it, a thud through him
        Object.assign(W, { hunch: 1.25 + 0.35 * rnd(), kneel: 1 });
        K.held = 0.06 + 0.05 * rnd();
        K.next = t + (0.16 + 0.3 * rnd()) * (1 + late * 1.2);
        G.head = G.headTo = qm(qa(1, 0, 0, 0.35 + 0.45 * rnd()), qm(qa(0, 1, 0, (rnd() * 2 - 1) * 0.4), qa(0, 0, 1, (rnd() * 2 - 1) * 0.7)));
        muffled(`step_${'abc'[Math.floor(rnd() * 3)]}`, 700, { gain: (0.55 + 0.35 * rnd()) * (1 - 0.5 * late) });
      }
      G.count++;
      G.last = { n: G.count, far: 0, dur: 0, how: 'stir' };
    } else if (K.held > 0 && (K.held -= dt) <= 0) Object.assign(W, { hunch: 0.85 + 0.25 * rnd(), kneel: 0.95 + 0.05 * rnd() });
  } else {
    // she stands: in three steps, her head up last
    const u = Math.min(1, (t - KILL.rise) / (KILL.end - KILL.rise));
    const s = Math.ceil(u * 3) / 3;
    Object.assign(W, { hunch: 0.85 * (1 - s), kneel: 0.95 * (1 - s) });
    at('up', KILL.rise, () => {
      G.head = G.headTo = qm(qa(1, 0, 0, -0.12), qa(0, 0, 1, 0.35));
      live.force = null;
      live.hands = null;
      // (her voice's takes are named with where they were aired: assets/audio/voice.js)
      sound.play(sound.buffers[`her_inhale_${live.outside ? 'far' : 'room'}`] ? `her_inhale_${live.outside ? 'far' : 'room'}` : 'her_inhale_room', { gain: 0.5, delay: 0.1 });
    });
  }
  // (fast, never eased: in a frame or two)
  const k = 1 - Math.exp(-dt / 0.03);
  live.hunch = (live.hunch ?? 0) + (W.hunch - (live.hunch ?? 0)) * k;
  live.kneel = (live.kneel ?? 0) + (W.kneel - (live.kneel ?? 0)) * k;
  // (down on him, her hands on him: on his shoulders, pressing them to the boards, by his throat)
  if (man.dead && t >= KILL.kill && t < KILL.rise) {
    const on = (p, up) => [p[0], Math.max(0.06, p[1] + up), p[2]];
    live.hands = [on(man.wp[man.B.upperarm_l], 0.03), on(man.wp[man.B.upperarm_r], 0.03)];
  }
  // ---- his legs: kicking hard, then less, then twitches, then still
  if (man.dead) {
    let kk = 0;
    const from = KILL.contact + K.over * 0.6;
    if (t > from && t < 2.9) kk = 0.75 + 0.25 * Math.sin(t * 13.7) * Math.sin(t * 5.3);
    else if (t >= 2.9 && t < KILL.still) kk = 0.75 * (1 - (t - 2.9) / (KILL.still - 2.9));
    else if (t >= 4.05 && t < 4.2) kk = 0.45;
    else if (t >= 4.45 && t < 4.55) kk = 0.25;
    man.kicking = kk;
  }
  // ---- his blood on her, as it goes on (she is hidden for most of it)
  live.blood = Math.max(K.blood0, Math.min(1, (t - 1.0) / 3.2));
  // ---- and on the floor, once he is still: it runs out from behind the couch (the room's shader: `pool`)
  if (t >= KILL.still && !S.pool) S.pool = { t0: S.time, x: KILL.feet[0] + KILL.pool[0], z: KILL.feet[1] + KILL.pool[1] };
  if (t >= KILL.end) {
    kill = null;
    live.hunch = 0;
    live.kneel = 0;
    live.force = null;
    live.hands = null;
    live.blood = Math.max(live.blood, 1);
    man.kicking = 0;
    // (the meter's card: dead, meter.js; Start over takes it back, jo.js `reset`)
    man.killed = true;
    S.killedAt = S.time;
    $('pad-finish').classList.remove('is-on');
    caption('Jo is still. She stands.');
  }
}
/** His blood on the floor now (S.pool): where it starts, how far across it has run (m), whether it shows. */
function poolNow() {
  const p = S.pool;
  if (!p) return { x: 0, z: 0, r: 0, on: 0, k: 0 };
  const k = Math.min(1, Math.max(0, (S.time - p.t0) / KILL.pool[4]));
  const g = 1 - (1 - k) * (1 - k);
  return { x: p.x, z: p.z, r: 0.04 + (KILL.pool[3] - 0.04) * g, on: 1, k };
}
function flashTv() {
  if (!tvFlash) return;
  void scare.loadHer();
  tvFlash.press();
}
// Run once on the first frame with her face visible, never on a queued press.
function tvFlashed(rec) {
  const tv=live.meta.tv.at;
  effects.tvHit(tv);
  rec.jo='none';
  if (!man?.ready || man.gone || man.dead || kill || game.fleeing) return;
  const before=game.fear;
  game.tv=Math.min(2,game.tv+1);
  rec.bump=(game.fear-before)/100;
  meter.stim('tv');
  meter.render();
  const [x,y,z]=tv;
  if(!man.fright && !game.listening) man.hear({x,y,z},true);
  man.jolt={t:0,size:rec.bump?1.65:1.04,side:rec.n%2?1:-1,shudder:38};
  man.tvShock=man.elapsed;
  rec.jo='take';
  caption('Jo recoils from the television.');
  if(S.phase==='run' && !game.listening && !game.fighting && rec.bump)
    line(game.tv===1?'jo_tv':'jo_channel');
}
let notice = null;
// Keep at most one waiting response. A quicker succession of events
// replaces the waiting line, so he never narrates a backlog of old cues.
let speaking = null;
let pendingLine = null;
function clearLines() {
  pendingLine = null;
  speaking?.audio?.stop();
  speaking = null;
  $('jo-line').hidden = true;
}
function line(key) {
  if (S.phase !== 'run' || S.again >= 0 || game.fleeing || kill || man?.dead || man?.gone) return;
  const urgent = key === 'jo_challenge' || key === 'jo_out' || key === 'jo_away';
  if (urgent && speaking && !speaking.urgent) clearLines();
  if (!urgent && (speaking?.urgent || pendingLine?.urgent)) return;
  pendingLine = {key, urgent, at:S.time};
  updateLines();
}
function updateLines() {
  if (!speaking && !pendingLine) return;
  if (game.fleeing || man?.dead || man?.gone || kill) return clearLines();
  if (speaking) {
    const finished = speaking.audio ? sound.ctx.currentTime >= speaking.audio.end : S.time >= speaking.end;
    if (!finished) return;
    speaking = null;
  }
  if (!pendingLine) return;
  const {key, urgent, at} = pendingLine;
  // Give an unusually slow voice pack a moment to arrive. Captions
  // work independently if audio is unavailable.
  if (sound.ctx && !sound.buffers[key+'_room'] && S.time-at < .45) return;
  pendingLine = null;
  if (!urgent && S.time-at > 2.45) return;
  const audio = sound.foley?.resident(sound,man,key,1,0);
  const duration = audio ? audio.end-sound.ctx.currentTime : sound.length[key+'_room'] || 2.3;
  speaking = {audio, urgent, end:S.time+duration};
  $('jo-line').textContent = replies[key];
  $('jo-line').hidden = false;
  S.lineUntil = S.time + Math.max(1.6,duration);
}
function throwBlocked() {
  if (!man?.ready) return 'Waiting for Jo';
  if (man.gone) return 'Jo is outside';
  if (kill || man.dead || man.killed) return 'Jo is down';
  return '';
}
function lockReason(key) {
  if (key==='throw') {
    const reason=throwBlocked();
    if (reason) return reason;
  }
  if (key==='lamp' && S.lampBroken) return 'Lamp broken';
  if (S.phase!=='prepare') {
    if (basics.includes(key)) return '';
    if (S.phase!=='run') return 'Begin first';
    const reason=game.lock(key);
    if(reason) return reason;
  }
  if(key==='books' && effects.books.every(b=>b.age!==null)) return 'Shelf empty';
  if(key==='frame' && effects.frames.every(f=>f.age!==null)) return 'Wall empty';
  if(key==='throw'){
    if(effects.books.some(b=>b.flight)) return 'Book in flight';
    if(effects.books.every(b=>b.spent)) return 'No books left';
    if(!effects.books.some(b=>b.rest && b.landed && !b.spent)) return 'Drop a book and let it land first';
  }
  return '';
}
const powerKeys = [...basics,'books','frame','voice','tv','ghost','scare','throw'];
function syncKeys() {
  for (const key of powerKeys) {
    const pad=$('pad-'+key);
    const reason=lockReason(key);
    if(pad.dataset.reason===reason) continue;
    pad.dataset.reason=reason;
    if(reason)pad.classList.remove('is-hit');
    pad.classList.toggle('is-locked',!!reason);
    pad.classList.toggle('spent',reason==='Shelf empty'||reason==='Wall empty'||reason==='No books left');

    pad.setAttribute('aria-disabled',String(!!reason));
    pad.setAttribute('aria-label',pad.querySelector('.pad-name').textContent+(reason?'. '+reason:''));
  }
}
function landed(key, from) {
  if(game.landed.has(key)) return;
  game.landed.add(key);
  man.hear(from,true);
  caption(key==='books'?'A book hits the floor.':'The photograph hits the floor.');
  line(game.landed.size===1 ? 'jo_cut' : 'jo_off');
}
effects.onHit=()=>{
  if (throwBlocked()) return;
  if(S.phase==='run') game.hits=Math.min(3,game.hits+1);
  man.jolt={t:0,size:1.12,side:game.hits%2?1:-1,shudder:34};
  sound.play('grunt',{gain:.7});
  caption(S.phase==='run'?'A book hits Jo. '+game.hits+' of 3.':'A book hits Jo.');
};
const ACTIONS = {
  'pad-books':()=>dropBook(effects.books),
  'pad-frame':()=>{
    const frame=effects.frames.find(f=>f.age===null);
    if(frame) frame.age=0;
  },
  'pad-throw':()=>{
    effects.debris.throwBook(throwBlocked);
  },
  'pad-radio': () => radio.toggle(), 'pad-lamp': () => cutLamp(S.lampOn), 'pad-ghost': () => showGhost(!S.ghost), 'pad-scare': jumpScare, 'pad-voice': speak, 'pad-finish': finishIt, 'pad-tv': flashTv, 'pad-hud': toggleHud, 'pad-again': startOver, 'pad-sound': toggleSound };
const keyHelp={
  lamp:()=>S.lampOn?'switch the lamp off':'switch the lamp on',
  tv:()=>'shock jo through the tv',
  radio:()=>radio.on?'turn the radio off':'turn the radio on',
  books:()=>'drop one book from the shelf',
  frame:()=>'knock one photo off the wall',
  voice:()=>'whisper in jo’s ear',
  ghost:()=>S.ghost?'hide the ghost':'reveal the ghost where you placed her',
  scare:()=>'make her jump at jo',
  throw:()=>effects.books.some(b=>b.rest&&!b.spent)?'throw one fallen book at jo':'drop a book and let it land first',
  finish:() => finishable()?'stop jo from escaping':finishHint()?.fear?'wait until jo runs for the door':finishHint()?.key.replace(/\s+/g,' '),
};
function describeAction(key,pad,reason) {
  const icon=pad.querySelector('.pad-glyph svg').cloneNode(true);
  icon.removeAttribute('class');
  $('action-symbol').replaceChildren(icon);
  $('action-text').textContent=(reason || keyHelp[key]() || 'wait for jo').toLowerCase();
}
function press(id, byKey) {
  const pad = $(id);
  if (kill && pad.closest('#deck')) return;
  if (S.again>=0 && pad.closest('#keys')) return;
  const key=id.slice(4);
  const why=powerKeys.includes(key)?lockReason(key):'';
  if(keyHelp[key])describeAction(key,pad,why);
  if(powerKeys.includes(key)) {
    if (why) {
      notice={text:why,until:S.time+1.6};
      caption(why);

      return;
    }
    notice=null;
    if (S.phase==='run' && basics.includes(key) && !game.used.has(key)) {
      game.used.add(key);
      if (game.used.size===1) line('jo_night');
    }
  }
  if (byKey) {
    pad.classList.remove('is-hit');
    void pad.offsetWidth;
    pad.classList.add('is-hit');
  }
  // (no pad's click in a scare: Scare itself never clicks, and nothing does while one runs)
  if ((id !== 'pad-sound' || sound.muted) && id !== 'pad-scare' && id !== 'pad-hud' && !scare.showing) {
    const ivory = id === 'pad-lamp' || id === 'pad-tv' || id === 'pad-radio';
    const rate = ivory ? 1.14 : id === 'pad-finish' ? .74 : id === 'pad-voice' || id === 'pad-ghost' ? .91 : 1;
    sound.play('press', { gain:.3, rate, hz:ivory ? 7900 : 4300 });
  }
  ACTIONS[id]();
  syncKeys();
}
const padByKey = new Map();
for (const id of Object.keys(ACTIONS)) {
  const pad = $(id);
  padByKey.set(pad.dataset.key, id);
  pad.setAttribute('aria-keyshortcuts', pad.dataset.key);
  pad.addEventListener('click', () => press(id, false));
}
// While she is hidden, a ring on the floor where she stands (and a small outline of her over it): she is put
// somewhere before she is shown, and without it that is done blind.
let spotShown = false;
function placeSpot() {
  sayTheWayOut();
  const show = app.dataset.hud !== 'off' && app.dataset.loading !== 'true' && !!live && live.ready && !FILM_GHOST && S.ghostOpacity < 0.5 && S.fade > 0.6 && !scare.showing;
  const el = $('spot');
  if (show !== spotShown) el.classList.toggle('is-shown', (spotShown = show));
  if (!show) return;
  const v = view();
  const { box, app: A } = boxes();
  const a = live.at;
  // (out before the room she is where the near lens has her: front.js)
  const out = !!front && live.twinned && live.outside;
  const on = (p) => {
    if (out) return front.onPage(live, v, p);
    const s = live.onScreen(p, v);
    return [box.left + s[0] * box.width, box.top + s[1] * box.height];
  };
  const foot = on([a.x, a.y, a.z]);
  const head = on([a.x, a.y + 1.5, a.z]);
  const side = on([a.x + 0.5, a.y, a.z]);
  // (out there her feet are soon off the page and she is very large: the mark stays at the foot of the room's
  // picture, no larger than she is at the end of its floor)
  const low = Math.min(foot[1], box.bottom - 13, A.h - 8);
  el.style.transform = `translate(${Math.max(24, Math.min(A.w - 24, foot[0])).toFixed(1)}px, ${low.toFixed(1)}px)`;
  el.style.setProperty('--w', `${Math.max(30, Math.min(side[0] - foot[0], out ? box.height * 0.09 : 1e9)).toFixed(1)}px`);
  el.style.setProperty('--h', `${Math.min(foot[1] - head[1], out ? box.height * 0.5 : 1e9).toFixed(1)}px`);
}
$('ready').addEventListener('click', () => {
  sound.play('press', { gain: 0.3 });
  ready();
});
showPhase();
// Walking her: the arrow keys or W A S D (across the room, and into it and out toward the camera), or a click or
// a tap on the floor, which sends her there round the furniture.
const WALK = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] };
const walking = new Set();
function steer() {
  let x = 0;
  let z = 0;
  for (const k of walking) {
    x += WALK[k][0];
    z += WALK[k][1];
  }
  if (live) live.steer(Math.sign(x), Math.sign(z));
}
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (WALK[key] && app.dataset.loading !== 'true') {
    e.preventDefault();
    walking.add(key);
    steer();
    return;
  }
  if (e.repeat) return;
  if (app.dataset.loading === 'true') return;
  // Enter: Ready (and Cancel while it counts). Escape calls the count off. (Not left to whichever button was
  // clicked last, which Enter would press again.)
  if (key === 'enter') {
    e.preventDefault();
    if (S.phase !== 'run') sound.play('press', { gain: 0.3 });
    ready();
    return;
  }
  if (key === 'escape') {
    cancelCount();
    return;
  }
  if (padByKey.has(key)) press(padByKey.get(key), true);
});
addEventListener('keyup', (e) => {
  walking.delete(e.key.toLowerCase());
  steer();
});
addEventListener('blur', () => {
  walking.clear();
  steer();
});
function begin() {
  if (app.dataset.loading === 'true' || app.dataset.begun === 'true') return;
  app.dataset.begun = 'true';
  sound.start();
  caption('Jo is on the couch with the television on. She is yours to walk.');
}
// There is no step before Prepare: the first press, tap, click or key anywhere on the page is what lets sound start
// (a browser allows it only then; an iPhone's session with it, sound.start). `begun` says it has been made.
addEventListener('click', begin, true);
addEventListener('touchend', begin, true);
addEventListener('keydown', begin, true);
// The pads and the things in the room are the same controls. Project the
// props through today's view, including the phone's crop and camera sway.
function propAt(e) {
  if (!live?.ready || live.outside || kill || scare.showing || app.dataset.loading === 'true') return null;
  const { box } = boxes();
  const v = view();
  const hit = (point, w, h) => {
    const [x, y] = live.onScreen(point, v);
    const scale = box.width * v.zoom * manifest.pxPerMetre / FW;
    return Math.abs(e.clientX - box.left - x * box.width) < Math.max(19, w * scale / 2)
      && Math.abs(e.clientY - box.top - y * box.height) < Math.max(19, h * scale / 2);
  };
  if (!S.lampBroken && hit(live.meta.lamp.at, 0.49, 0.39)) return 'pad-lamp';
  if (hit([DIAL[0], DIAL[1] + 0.08, DIAL[2]], 0.52, 0.33)) return 'pad-radio';
  if (effects.frames.some(f=>f.age===null && hit([f.x/445.82-.2,(2.316-f.y/445.82)/.988,.1],f.width,f.height))) return 'pad-frame';
  if (effects.books.some(b=>b.age===null && hit([b.x,b.y,b.z],.22,.3))) return 'pad-books';
  if (hit(live.meta.tv.at, live.meta.tv.w - .02, live.meta.tv.h - .02)) return 'pad-tv';
  return null;
}
let hovered = null;
function hoverProp(id) {
  if (hovered === id) return;
  if (hovered) $(hovered).classList.remove('targeted');
  hovered = id;
  canvas.style.cursor = id ? 'pointer' : '';
  if (id) $(id).classList.add('targeted');
}
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') hoverProp(propAt(e)); });
canvas.addEventListener('pointerleave', () => hoverProp(null));
canvas.addEventListener('click', (e) => {
  if (app.dataset.loading === 'true' || kill) return;
  const prop = propAt(e);
  if (prop) return press(prop, true);
  sendHer(e.clientX, e.clientY);
});
// (and on the page beside the picture, where there is any: below the room is out before it)
app.addEventListener('click', (e) => {
  if (e.target === app && !kill && app.dataset.loading !== 'true') sendHer(e.clientX, e.clientY);
});

// ------------------------------------------------------------------ a narrow screen: part of the room, going with her
// Held upright, a phone would show the wide picture as a strip. style.css makes the canvas as tall as the room
// the screen has left, which is wider than the screen; here the canvas is moved sideways so that the part seen
// holds Jo and his television for as long as she is within it, and goes with her when she walks out of it (and
// with Jo, as far as she lets it, when he is up). Nothing is drawn differently: a tap on the floor is measured
// against the canvas's own box, wherever it is.
const pan = { at: null, on: false, px: 0 };
function follow(dt) {
  // (the boxes as last measured: `measure`)
  const wide = measure().canvas.w;
  const screen = layout.app.w;
  if (!(wide > screen + 1)) {
    if (pan.on) canvas.style.transform = '';
    pan.on = false;
    pan.at = null;
    pan.px = 0;
    return;
  }
  // (everything here is a share of the picture's width: 0 its left edge, 1 its right)
  const part = screen / wide;
  let to = 0.5;
  if (live && live.ready && !FILM_GHOST) {
    const v = view();
    const her = live.onScreen([live.at.x, 0.9, live.at.z], v)[0];
    const head = joHead();
    const seated = !man?.ready || ['sit', 'wonder', 'recoil'].includes(man.state);
    // Keep the new lamp and TV together when the screen can fit both.
    to = head ? (seated ? live.onScreen(live.meta.lamp.at, v)[0] - 0.07 + part / 2 : live.onScreen(head, v)[0]) : her;
    // She is never nearer the screen's edge than this. (Behind the card that starts it, it is Jo and his television.)
    const edge = Math.min(0.082, part * 0.2);
    if (app.dataset.loading !== 'true') to = Math.max(her - part / 2 + edge, Math.min(her + part / 2 - edge, to));
    // (Out before the room she is drawn over the page, not in the picture: the room stays where it was when she
    // left it, so that the same place on the screen is the same place for a tap.)
    if (radio.on && radio.age < 2.4 && !S.ghost) to = (live.onScreen(DIAL, v)[0] + (head ? live.onScreen(head, v)[0] : her)) / 2;
    if ((live.outside || live.ceiling) && pan.at !== null) to = pan.at;
    const falling=effects.frames.find(f=>f.age!==null && !f.down);
    if(falling)to=live.onScreen([falling.pose[0],1,1],v)[0];
    if (game.fleeing && !kill) to=1-part/2;
  }
  to = Math.max(part / 2, Math.min(1 - part / 2, to));
  pan.at = pan.at === null || app.dataset.loading === 'true' ? to : pan.at + (to - pan.at) * (1 - Math.exp(-dt * 3.2));
  pan.on = true;
  pan.px = +((0.5 - pan.at) * wide).toFixed(2);
  canvas.style.transform = `translateX(${pan.px}px)`;
}

// ------------------------------------------------------------------ dust
const DUST_N = SET === 'half' ? 46 : 90;
const dust = [];
const dustData = new Float32Array(DUST_N * 4);
{
  let seed = 9;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < DUST_N; i++) {
    // Under the shade (most of them) or over it: where the lamp's two cones are. In metres from the bulb.
    const up = rnd() < 0.22;
    const h = up ? 0.2 + rnd() * 0.45 : 0.18 + rnd() * 1.15;
    const r = (rnd() * 2 - 1) * (up ? 0.12 + h * 0.5 : 0.16 + h * 0.62);
    dust.push({ x: r, y: up ? -h : h, vx: 0, vy: 0, size: 1.6 + rnd() * 2.6, glow: 0.25 + rnd() * 0.75, phase: rnd() * 6.283, rate: 0.15 + rnd() * 0.3, depth: rnd() });
  }
}
function moveDust(dt) {
  const ppm = manifest.pxPerMetre;
  const [x, y, z] = live.meta.lamp.at;
  const cam = live.meta.camera;
  const lx = (x - cam.x0) * ppm;
  const ly = (cam.vTop - y * Math.cos(cam.pitch) + z * Math.sin(cam.pitch)) * ppm;
  const kick = S.stir;
  for (let i = 0; i < DUST_N; i++) {
    const d = dust[i];
    // It hangs and wanders; when she comes it is pushed outward and up, and settles again.
    const wx = Math.sin(S.time * d.rate + d.phase) * 0.012 + Math.sin(S.time * d.rate * 2.3 + d.phase * 1.7) * 0.006;
    const wy = -0.006 + Math.cos(S.time * d.rate * 0.8 + d.phase) * 0.008;
    if (kick > 0.01) {
      d.vx += (d.x * 0.9 + Math.sin(d.phase * 3.1) * 0.25) * kick * dt * 3.2;
      d.vy += (-0.22 + Math.cos(d.phase * 2.3) * 0.18) * kick * dt * 3.2;
    }
    d.vx *= Math.exp(-dt * 1.4);
    d.vy *= Math.exp(-dt * 1.4);
    d.x += (wx + d.vx) * dt;
    d.y += (wy + d.vy) * dt;
    // It stays in the light: what drifts out comes back in at the other side.
    const below = d.y > 0;
    const h = Math.abs(d.y);
    const wide = below ? 0.16 + h * 0.62 : 0.12 + h * 0.5;
    if (d.x > wide) d.x = -wide;
    if (d.x < -wide) d.x = wide;
    if (below && d.y > 1.36) d.y = 0.2;
    if (below && d.y < 0.16) d.y = 1.3;
    if (!below && d.y < -0.68) d.y = -0.22;
    if (!below && d.y > -0.18) d.y = -0.64;
    const twinkle = 0.6 + 0.4 * Math.sin(S.time * (0.7 + d.rate * 3) + d.phase * 5.0);
    const nearEdge = 1 - Math.min(1, Math.abs(d.x) / wide) ** 3;
    const u = (lx + d.x * ppm) / FW;
    const v = (ly + d.y * ppm * 0.99) / FH;
    // Each mote hangs somewhere in the cone, nearer or farther than the lamp by up to half a metre; whatever
    // of the room stands nearer than that hides it.
    const metres = manifest.lampDepth + (d.depth - 0.5) * (0.3 + Math.abs(d.y) * 0.9);
    const mine = (metres - manifest.depth.near) / (manifest.depth.far - manifest.depth.near);
    const seen = Math.max(0, Math.min(1, (depthAt(u, v) - mine) * 60 + 0.5));
    dustData[i * 4] = u;
    dustData[i * 4 + 1] = v;
    dustData[i * 4 + 2] = d.size;
    dustData[i * 4 + 3] = d.glow * twinkle * nearEdge * (below ? 1 : 0.7) * seen;
  }
}

// A pulse for this fictional resident. Use his actual distress, movement and
// startle response, independently of the TV audio or the player's mute setting.
let bpm = 68;
let panelAt = -1;
const activities = {
  routine: 'Watching TV', notice: 'Listening', radio: 'Checking the radio',
  investigate: 'Going to the lamp', inspect: 'Checking the lamp',
  startled: 'Startled', leave: 'Running for the door', door: 'Door stuck', out: 'Outside', dead: '',
};
function readPanel(dt) {
  const absent = man?.gone || man?.killed;
  const surge=man?.tvShock==null?0:34*Math.exp(-(man.elapsed-man.tvShock)/1.1);
  const target = 68 + surge + 2 * Math.sin(S.time * 0.88) + meter.distress * 46
    + (man?.fright ? 52 : man?.state === 'walk' ? 22 : meter.curiosity * 14);
  bpm += (target - bpm) * (1 - Math.exp(-dt * (target > bpm ? 2 : 0.55)));
  if (S.time >= panelAt && S.time < panelAt + 0.2 && !!absent === (meter.el.dataset.signal === 'lost')) return;
  panelAt = S.time;
  const rate = absent ? '—' : String(Math.round(bpm));
  if (rateLabel.textContent !== rate) {
    rateLabel.textContent = rate;
    meter.el.dataset.signal = absent ? 'lost' : bpm > 106 ? 'alarm' : 'on';
    // Change speed without jumping to a different phase of the trace.
    const trace = meter.el.querySelector('.trace svg').getAnimations?.()[0];
    trace?.updatePlaybackRate?.(bpm / 60);
  }
  if (S.phase !== 'run') return;
  const activity = !man?.gone && !man?.dead && !game.fleeing ?
    (notice && S.time<notice.until ? notice.text : game.next()) :
    man?.dead && !man.killed ? 'Struggling' : meter.activity === 'routine' && man?.state !== 'sit' ? 'Returning to the couch' : activities[meter.activity];
  if ($('activity').textContent !== activity) $('activity').textContent = activity;

}

// ------------------------------------------------------------------ one step of time
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const idlePhase = () => (S.time % SEQ.idle.length) / SEQ.idle.step;
function step(dt) {
  S.time += dt;
  const t = S.time;
  if (t>=S.lineUntil) $('jo-line').hidden=true;
  const focus=game.fleeing && !kill && (man?.state==='door'||man?.walk?.then==='gone');
  S.doorFocus=(S.doorFocus||0)+((focus?1:0)-(S.doorFocus||0))*(1-Math.exp(-dt*2.7));
  // The lamp: its filament dies over a few frames (and comes up almost at once).
  const since = t - S.lampAt;
  S.lampLevel = S.lampOn ? Math.min(1, 1 - Math.exp(-since / 0.035) * (1 - 0.0)) : Math.exp(-since / 0.07) * Math.max(0, 1 - since / 0.6);
  if (since > 0.6 && !S.lampOn) S.lampLevel = 0;
  // (the scare at the glass has it out: `scareLamp`)
  if (S.scareDark > 0) S.lampLevel *= 1 - S.scareDark;
  // (the house: its lamp browns out once, and stays a little dimmer: house.js)
  house.step(dt, { run: S.phase === 'run', level: man?.ready && !man.gone ? meter.mood().level : 0, scaring: !!scare.at || scare.showing, fright: meter.activity === 'startled', lampOn: S.lampOn });
  S.lampLevel *= house.brown;
  radio.step(dt);
  // The eyes: they open slowly for the dark (after a beat of seeing nothing much), and close fast for the light.
  // (not for the scare's: there is no time for the eyes to open, and the room is to go dark)
  const want = S.lampOn ? 1 : EYES_DARK;
  const lag = want > S.exposure ? (since < 0.25 ? 1e9 : 0.85) : 0.22;
  S.exposure += (want - S.exposure) * (1 - Math.exp(-dt / lag));
  // The film: a run of shots, a second or four long, each with its own brightness; within a shot it shimmers.
  if (t > S.tvCutAt) {
    S.tvShot = S.tvNext;
    S.tvNext = (S.tvShot + 1 + Math.floor(Math.random() * 2)) % 3;
    S.tvMix = 0;
    S.tvCutAt = t + 1.5 + Math.random() * 3.2;
  }
  if (S.tvCutAt - t < 0.09) S.tvMix = ease(1 - (S.tvCutAt - t) / 0.09);
  // Her: half a second to be there. The picture on the set slips and dims while she comes; the room cools.
  const g = t - S.ghostAt;
  S.ghostOpacity = S.ghost ? ease(g / 0.5) : 1 - ease(g / 0.45);
  if (!S.ghost && S.ghostAt < 0) S.ghostOpacity = 0;
  const arriving = S.ghost && g < 0.8;
  tvGlitchStep();
  S.roll = arriving ? ease(g / 0.75) : S.tvSlip || 0;
  S.tvDim = arriving ? 1 - 0.55 * Math.sin(Math.PI * Math.min(1, g / 0.8)) : 1;
  S.cool += ((S.ghost ? 1 : 0) - S.cool) * (1 - Math.exp(-dt / (S.ghost ? 0.5 : 1.2)));
  S.stir *= Math.exp(-dt / 0.35);
  // She walks. Jo reacts when she is to be seen and he can see her: a third of a second of her in his sight.
  if (live) {
    // (Where Jo's head is, for what she does toward him: her head turns to it, her arm rises to it.)
    live.joAt = joHead();
    live.shown = S.ghostOpacity > 0.5 && !FILM_GHOST;
    // (the screams are heard as where she is: in the room, or out before it: sound.js `aired`)
    sound.outside = !!live.outside;
    // (Jo's lines dry when his head is near the camera, else with the room in them: sound.js `aired`)
    sound.joNear = !!man?.ready && !man.gone && !!man.head && live.depthOf(man.head) < Sound.NEAR[0];
    // (the scare's ambient pre-tells: only in a run)
    scare.ambient(dt, S.phase === 'run' && !kill);
    // (Finish it: while she is at him, she is the kill's: killStep)
    if (kill) killStep(dt);
    // (the house's sound back, a while after it went quiet)
    if (S.quietAt != null && S.time - S.quietAt > KILL.quiet) {
      S.quietAt = null;
      sound.drop(false, undefined, 6);
      sound.hushTv(false, 6);
    }
    live.step(dt);
    // (a small dry crack with each of her jumps, when she is to be seen)
    const jumped = live.glitch.last;
    if (jumped && jumped.n !== S.cracked) {
      S.cracked = jumped.n;
      if (live.shown && (jumped.how !== 'stir' || Math.random() < 0.5)) sound.crack(Math.min(1, jumped.far / 0.6));
    }
    // (the Scare pad, pressed with her out before the room: her face comes with her next jump, which is now)
    if (scareDue && (live.glitch.count !== scareDue.n || S.time - scareDue.at > 0.12)) fireScare();
  }
  if (man?.ready) {
    // Jo, live: he reacts to the lamp and to her only in a run (the page's flow keeps S.phase).
    // (her scream in the room shows her face, turned to him: if he turns to it, he sees it)
    const at = live?.renderAt;
    const herFace = scare.at?.mode === 'room' && scare.shows > 0.6 && (live?.ceiling || screamsAtHim(false));
    if (!kill || man.dead) man.step(dt, { radio: radio.on && radio.age > 0.35, lampOn: S.lampOn, run: (S.phase ?? 'run') === 'run', her: live && (S.ghostOpacity > 0.6 || herFace) && !FILM_GHOST ? { shown: true, x: at.x, z: at.z } : null });
    updateLines();
    S.jo = man.gone ? 'gone' : 'idle';
    meter.step(dt, man, { run: S.phase === 'run', lampOn: S.lampOn, showing: S.ghost, her: live && (S.ghostOpacity > 0.6 || (scare.at?.mode === 'room' && scare.shows > 0.6)) && !FILM_GHOST ? { x: at.x, z: at.z } : null, scare: scare.at });
  } else {
    S.sight = S.ghostOpacity > 0.6 && inSight() ? (S.sight || 0) + dt : 0;
    if (S.sight > 0.35 && S.phase === 'run') joSees();
  }
  if (lamp) lamp.step(dt);
  sound.foley?.step(man, S.phase==='run' && man?.ready && !man.gone && !man.dead && !kill && !sound.muted);
  effects.step(dt, man, live, scare, radio, meter.distress, reduced.matches && !params.has('motion'), sound.muted ? null : sound.foley);
  if (S.phase==='run' && man?.ready && !man.gone && !kill) {
    if(effects.frames.some(f=>f.down)) landed('frame',{x:1,y:.15,z:1.7});
    if(effects.books.some(b=>b.landed)) landed('books',{x:3.7,y:.15,z:1.7});
    if(!man.fright && S.ghost && S.ghostOpacity>.9 && !live.outside && g>.9)
      man.startle(live.at);
  }
  // Jo.
  if (S.jo === 'turning' && t - S.joAt > 0.3) {
    S.jo = 'react';
    S.joAt = t;
  }
  if (S.jo === 'react') {
    S.reactT = t - S.joAt;
    const at = (beat, name, fn) => {
      if (S.reactT >= beat && !S.fired[name]) {
        S.fired[name] = true;
        fn();
      }
    };
    at(B.seen, 'seen', () => caption('Jo has seen her.'));
    at(B.recoil - 0.08, 'gasp', () => {
      sound.play('gasp', { gain: 0.55 });
      // The camera flinches with him: a small push, eased, and back.
      S.nudgeV += 0.055;
    });
    at(B.rise + 0.05, 'couch', () => sound.play('couch', { gain: 0.45 }));
    at(B.walk - 0.1, 'steps', () => sound.play('steps', { gain: 0.5 }));
    if (S.reactT >= reactEnd) {
      S.jo = 'gone';
      caption('Jo has left the room.');
    }
  }
  // (A spring, a little under-damped: the nudge goes out and comes back once.)
  S.nudgeV += (-S.nudge * 60 - S.nudgeV * 11) * dt;
  S.nudge += S.nudgeV * dt;
  // Jo's fear, slowly (4 s coming, 8 s going): the camera pushes in with it (view()). Calm is nothing.
  {
    const lv = S.fearHold ?? (man?.ready && !man.gone ? meter.mood().level : 0);
    const want = Math.max(0, Math.min(1, (lv - 0.3) / 0.7));
    S.fear = (S.fear ?? 0) + (want - (S.fear ?? 0)) * (1 - Math.exp(-dt / (want > (S.fear ?? 0) ? 4 : 8)));
  }
  // Start over: down to black, everything back, up again.
  S.fade += (S.fadeTo - S.fade) * (1 - Math.exp(-dt / 0.09));
  countStep();
  if (S.again >= 0 && t - S.again > 0.32) {
    reset(S.againTo);
    S.again = -1;
    S.fadeTo = 1;
  }
  // Refresh after either reset so the trace and mood return together.
  readPanel(dt);
  moveDust(dt);
}

// ------------------------------------------------------------------ drawing
function bind(prog, name, unit, t) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t ?? tex.none);
  gl.uniform1i(prog.u[name], unit);
}
function drawQuad() {
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
const NONE = [0, 0, 0, 0];
/** Where a frame sits in the picture, and in its atlas, as fractions (a hair inside the atlas rectangle, so nothing bleeds in from its neighbour). */
function placed(entry, pages, key = 'rect') {
  if (!entry) return { at: NONE, rect: NONE, page: 0 };
  const [px, py] = pages[entry.page];
  const [x, y, w, h] = entry[key];
  const [ax, ay, aw, ah] = entry.at;
  const inset = SET === 'half' ? 1.0 : 0.5;
  return { at: [ax / FW, ay / FH, aw / FW, ah / FH], rect: [(x + inset) / px, (y + inset) / py, (w - inset * 2) / px, (h - inset * 2) / py], page: entry.page };
}
function shadowOf(entry, id) {
  return entry?.shadow ? placed(entry.shadow, manifest.people[id].shadowPages) : { at: NONE, rect: NONE, page: 0 };
}
/** The two frames of a sequence either side of a moment, and how far between them. */
function around(seq, pos, loop) {
  const n = seq.list.length;
  const i = Math.floor(pos);
  const a = loop ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i));
  const b = loop ? (a + 1) % n : Math.min(n - 1, a + 1);
  return [seq.list[a], seq.list[b], pos - i];
}
function view() {
  const t = S.time;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches && !params.has('motion');
  // The camera is held by hand: a few centimetres of sway, turned into parallax by the depth pass, never still, never
  // fast. Smoothed noise in two octaves (a slow drift, and a quicker unsteadiness), and a breath (QUEUE 16, PLAN.md 4):
  // a slow sine reads as a screensaver. With Jo's fear it pushes in toward him, slowly (S.fear, step()).
  const k = still || params.get('drift') === '0' ? 0 : 1;
  const breath = Math.sin(t * 2 * Math.PI * 0.22 + 0.4 * handNoise(t * 0.22, 7)) * (1 + 0.025 * handNoise(t * 0.22, 8));
  const ax = (0.0042 * handNoise(t * 0.07, 1) + 0.0016 * handNoise(t * 0.31, 2)) * k + S.nudge * 0.035;
  const ay = (0.002 * handNoise(t * 0.07, 3) + 0.0008 * handNoise(t * 0.31, 4) + 0.0005 * breath) * k + S.nudge * 0.012;
  const fear = (S.fear ?? 0) * k;
  const range = (manifest.depth.far - manifest.depth.near) * manifest.pxPerMetre;
  // (A little inside the rendered frame all round: room for the drift, and the frame's last centimetres, which
  // are the upper floor above and the ground below, stay out of the picture.)
  // (the room scare's push-in toward her, scare3d.js atRoom: on top of it all, about where her head was on the frame)
  const push = S.scarePush ?? 1;
  const zoom = (1.181 + (0.004 * handNoise(t * 0.05, 5) + 0.0012 * breath) * k + 0.06 * fear + S.nudge * 0.09) * push + (S.doorFocus||0)*.62*k;
  const pivot = (manifest.joDepth - manifest.depth.near) / (manifest.depth.far - manifest.depth.near);
  // (the push-in eases the frame's middle about 30 % of the way toward Jo on the sofa)
  const pan = [.028 + 0.0015 * handNoise(t * 0.05, 6) * k + 0.3 * fear * (JO_FRAME[0] - 0.5) * (1 - 1 / zoom), -0.005 + 0.0008 * handNoise(t * 0.043, 9) * k + 0.3 * fear * (JO_FRAME[1] - 0.5) * (1 - 1 / zoom)];
  pan[0] += .26*(S.doorFocus||0)*k;
  if (push > 1 && S.scarePushAt) for (const i of [0, 1]) pan[i] += 1.15 * (S.scarePushAt[i] - 0.5) * (1 - 1 / push);
  // There is no hall in this demo. Keep even a scare at the right edge
  // inside the living-room plate, with a little room for camera parallax.
  const half = 0.5 / zoom;
  pan[0] = Math.max(0.055 + half - 0.5, Math.min(0.978 - half - 0.5, pan[0]));
  pan[1] = Math.max(0.068 + half - 0.5, Math.min(0.917 - half - 0.5, pan[1]));
  return { shear: [(ax * range) / FW, (ay * range) / FH], pan, zoom, pivot, range };
}
/** Where Jo sits in the frame (0..1 across, down): the push-in eases toward it. */
const JO_FRAME = [0.4, 0.5];
/** Smoothed value noise, -1..1, one octave: `seed` picks the run. Pure: view() is asked for more than once a frame. */
function handNoise(x, seed) {
  const h = (i) => {
    const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * f * (f * (f * 6 - 15) + 10);
  return h(i) + (h(i + 1) - h(i)) * u;
}
const where = {};
const depth01 = (metres) => (metres - manifest.depth.near) / (manifest.depth.far - manifest.depth.near);
/** The colour of the television's light when the light on her and on Jo was measured (scripts/proof/02-scene.py). */
const TV_MEASURED = [0.62, 0.8, 1.0];

function draw() {
  const v = view();
  const enc = floatTargets ? 0 : 1;
  const shimmer = 1 + 0.015 * Math.sin(S.time * 9.1) + 0.01 * Math.sin(S.time * 23.7 + 1.0) + 0.007 * Math.sin(S.time * 3.3 + 2.0);
  // The television's light: the room has it once, as a white light on a plain screen; what is on (S.tvLight) gives
  // it its colour and strength, and it shimmers a little as a picture does.
  // (the TV pad: if a flash of her is due, this frame is it, and the set throws its light: tvflash.js)
  const flashRec = scare.three?.ready || scare.three?.failed ? tvFlash?.begin() : null;
  S.tvLight = telly.light();
  const tvL = S.tvLight.map((c) => c * shimmer * S.tvDim);
  const tvLevel = 0.2126 * tvL[0] + 0.7152 * tvL[1] + 0.0722 * tvL[2];
  // A filament going out goes red on the way.
  const warm = Math.pow(S.lampLevel, 0.55);
  // (The lamp as the bulb was rendered is a strong one; LAMP is how much of it the room is given.)
  const lampTint = [LAMP * S.lampLevel, LAMP * S.lampLevel * (0.42 + 0.58 * warm), LAMP * S.lampLevel * (0.14 + 0.86 * warm)];
  const kRoom = (n) => 1 / room2.room[n].k;
  const kP = manifest.peopleK;

  // Who is where.
  let jo0 = null;
  let jo1 = null;
  let joMix = 0;
  let joShadows = [null, null, 0];
  if (S.jo === 'idle' || S.jo === 'turning') {
    const pos = S.jo === 'turning' ? S.joIdleHeld : idlePhase();
    [jo0, jo1, joMix] = around(SEQ.idle, pos, true);
    joShadows = [jo0, jo0, 0];
    if (S.jo === 'turning') {
      // The idle frame he was in gives way to the reaction's first.
      const x = ease((S.time - S.joAt) / 0.3);
      jo0 = joMix < 0.5 ? jo0 : jo1;
      jo1 = SEQ.react.list[0];
      joMix = x;
    }
  } else if (S.jo === 'react') {
    [jo0, jo1, joMix] = around(SEQ.react, S.reactT / SEQ.react.step, false);
    // (A moving figure half-way between two frames is two figures: each frame is held until the next. Fifteen
    // sharp frames a second, not sixty smeared ones.)
    joMix = 0;
    // His shadow was rendered every other frame: the nearest two, and the way between them.
    const list = SEQ.react.list;
    const i = Math.min(list.length - 1, Math.floor(S.reactT / SEQ.react.step));
    let a = i;
    while (a > 0 && !list[a]?.shadow) a--;
    let b = i + 1;
    while (b < list.length - 1 && !list[b]?.shadow) b++;
    b = Math.min(list.length - 1, b);
    // (Held too: whichever of the two is nearer in time.)
    const near = b > a && S.reactT / SEQ.react.step - a > (b - a) / 2 ? list[b] ?? list[a] : list[a];
    joShadows = [near, near, 0];
  }
  const [g0, g1, gMix] = around(SEQ.sway, (S.time % SEQ.sway.length) / SEQ.sway.step, true);

  // What she is lit by at this moment: each of the room's pictures has a weight, and her light has the same.
  // (`scare.shows`: hidden, she is drawn all the same for as long as the scare as her runs)
  const showHer = FILM_GHOST || !live || scare.hiding ? 0 : Math.max(S.ghostOpacity, scare.shows);
  // (Her light from the television was measured under the scene's own bluish one: TV_MEASURED.)
  const herLight = live ? { lamp: lampTint, tv: tvL.map((c, ch) => c / TV_MEASURED[ch]), rest: 1 } : null;
  // Jo, when he is the live figure: the frame of his film he is at, as bones.
  const joNow = !!man && man.ready && !man.gone;
  if (joNow) live.jo = man.drawn;
  // 0. the shadow maps (the lamp's on her and on a live Jo; her outline from the lamp and from the television)
  if (live && (showHer > 0.003 || joNow)) live.maps(showHer > 0.003, joNow, S.time);
  if (joNow) man.maps(S.lampLevel > 0.01);
  // (her, through the set's camera, for its one frame: before the room, whose glass shows it)
  if (flashRec) tvFlash.render(live, v, herLight, 0.1 * (1 - S.lampLevel), enc, targets.scene, () => live && showHer <= 0.003 && live.maps(true, joNow, S.time));

  // 1. the room
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene.f);
  gl.viewport(0, 0, targets.scene.w, targets.scene.h);
  gl.disable(gl.BLEND);
  let pr = P.room;
  gl.useProgram(pr.p);
  bind(pr, 'uDepth', 0, tex.depth);
  bind(pr, 'uWallpaper', 6, tex.wall);
  bind(pr, 'uLampLo', 1, tex.room_lamp_lo);
  bind(pr, 'uLampHi', 2, tex.room_lamp_hi);
  bind(pr, 'uTv0Lo', 3, tex.room_tv_lo);
  bind(pr, 'uTv0Hi', 4, tex.room_tv_hi);
  bind(pr, 'uRestLo', 7, tex.room_rest_lo);
  bind(pr, 'uRestHi', 8, tex.room_rest_hi);
  const js0 = shadowOf(joShadows[0], 'jo');
  const js1 = shadowOf(joShadows[1], 'jo');
  const gs = shadowOf(g0, 'ghost');
  bind(pr, 'uJoShadow', 9, tex[`jo_shadow_${js0.page}`]);
  bind(pr, 'uGhostShadow', 10, tex[`ghost_shadow_${gs.page}`]);
  gl.uniform2fv(pr.u.uShear, v.shear);
  gl.uniform2fv(pr.u.uPan, v.pan);
  gl.uniform1f(pr.u.uPivot, v.pivot);
  gl.uniform1f(pr.u.uZoom, v.zoom);
  gl.uniform1f(pr.u.uHi, manifest.hi);
  gl.uniform1f(pr.u.uCutHold, 1 / S.exposure);
  gl.uniform1f(pr.u.uEnc, enc);
  gl.uniform3f(pr.u.uLampW, lampTint[0] * kRoom('room_lamp'), lampTint[1] * kRoom('room_lamp'), lampTint[2] * kRoom('room_lamp'));
  // (The picture on the screen is held where the eye had it with the lamp on, most of the way.)
  // (And a shot that is nearly all white is brought down on the glass itself, so that it is still a picture.)
  const hold = Math.min(1, 1.25 / Math.max(tvLevel, 1e-3)) / (1 + (S.exposure - 1) * 0.8);
  gl.uniform4f(pr.u.uTvW, 0, 0, kRoom('room_tv'), hold);
  gl.uniform3fv(pr.u.uTvLight, tvL);
  telly.bind(gl, pr.u, 5);
  gl.uniform4f(pr.u.uSub, 0, 0, 1, 1);
  gl.uniform3f(pr.u.uPatch, 1, 1, 0);
  gl.uniform1f(pr.u.uRestW, kRoom('room_rest'));
  gl.uniform4fv(pr.u.uCut, CUT.k);
  radio.bind(gl, pr.u);
  effects.bind(gl,pr.u);
  gl.uniform3f(pr.u.uPresence, live.renderAt.x, live.renderAt.z, showHer);
  gl.uniform4fv(pr.u.uCutD, CUT.d);
  gl.uniform1f(pr.u.uDoorOpen, man?.doorOpen ?? 0);
  gl.uniform4fv(pr.u.uTvRect, live.meta.tv.rect);
  // (a number, always: a tv.js kept from before, without `roll`, gave undefined here, NaN on the glass, and the
  // programme smeared into vertical bars: Tim, 2026-12-10)
  const rollNow = S.roll >= 1 || S.roll <= 0 ? telly.roll : S.roll;
  gl.uniform1f(pr.u.uRoll, Number.isFinite(rollNow) ? rollNow : 0);
  gl.uniform1f(pr.u.uLampLevel, S.lampLevel);
  gl.uniform4fv(pr.u.uJoAt0, js0.at);
  gl.uniform4fv(pr.u.uJoRect0, js0.rect);
  gl.uniform4fv(pr.u.uJoAt1, js1.page === js0.page ? js1.at : js0.at);
  gl.uniform4fv(pr.u.uJoRect1, js1.page === js0.page ? js1.rect : js0.rect);
  gl.uniform4fv(pr.u.uGhostAt, gs.at);
  gl.uniform4fv(pr.u.uGhostRect, gs.rect);
  // (She throws a shadow like anyone: she is in the room's light.)
  gl.uniform3f(pr.u.uShadow, man || S.jo === 'gone' ? 0 : 1, joShadows[2], FILM_GHOST ? S.ghostOpacity : 0);
  live.roomUniforms(pr, 11, showHer);
  if (man?.ready) man.roomUniforms(pr, 14, joNow);
  const pl = poolNow();
  gl.uniform4f(pr.u.uPool, pl.x, pl.z, pl.r, pl.on);
  gl.uniform3f(pr.u.uPoolTo, 1, 0, KILL.pool[2] / KILL.pool[3]);
  drawQuad();
  drawGallery(gl,pr.u,gallery,effects.frames);
  // 1b. the lamp kicked over: that part of the room again, from the pictures of it with the lamp gone and with the
  // lamp lying where it fell (the same light, the same shadows; a soft edge)
  if (lamp?.ready) {
    const [gone, fallen] = lamp.patches;
    const R = room2.lamp.rect;
    for (const [name, a] of [['gone', fallen >= 0.999 ? 0 : gone], ['fallen', fallen]]) {
      if (a <= 0.003) continue;
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      bind(pr, 'uLampLo', 1, tex.none);
      bind(pr, 'uLampHi', 2, tex.none);
      bind(pr, 'uTv0Lo', 3, lamp.tex[name].tv);
      bind(pr, 'uTv0Hi', 4, tex.none);
      bind(pr, 'uRestLo', 7, lamp.tex[name].rest);
      bind(pr, 'uRestHi', 8, tex.none);
      gl.uniform4f(pr.u.uSub, -R[0] / R[2], -R[1] / R[3], 1 / R[2], 1 / R[3]);
      gl.uniform3f(pr.u.uPatch, 44 / room2.lamp.pixels[0], 44 / room2.lamp.pixels[1], a);
      drawQuad();
    }
    gl.disable(gl.BLEND);
  }

  // 2. dust in the lamp's light (and, faintly, in the television's when the lamp is out). Before the people:
  // the cones are at the back of the room, behind anyone who walks through it.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  pr = P.dust;
  gl.useProgram(pr.p);
  gl.bindBuffer(gl.ARRAY_BUFFER, dustBuf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, dustData);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.uniform2fv(pr.u.uPan, v.pan);
  gl.uniform1f(pr.u.uZoom, v.zoom);
  gl.uniform1f(pr.u.uScale, targets.scene.w / 1920);
  gl.uniform1f(pr.u.uEnc, enc);
  const dustGlow = 0.85 * LAMP * S.lampLevel + 0.012 * tvLevel;
  gl.uniform3f(pr.u.uColour, dustGlow * (0.3 + 0.7 * warm + 0.0), dustGlow * 0.78 * warm + 0.01 * tvLevel, dustGlow * 0.5 * warm + 0.014 * tvLevel);
  gl.drawArrays(gl.POINTS, 0, DUST_N);

  // 3. the people, back to front. Jo is his film; she is live, and is before him or behind him by where she stands.
  const person = (id, a, b, mix, show, cold, depth) => {
    if (show <= 0.002 || (!a && !b)) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    pr = P.person;
    gl.useProgram(pr.p);
    gl.uniform2fv(pr.u.uPan, v.pan);
    gl.uniform1f(pr.u.uZoom, v.zoom);
    gl.uniform1f(pr.u.uEnc, enc);
    gl.uniform3f(pr.u.uLampW, lampTint[0] / kP.lamp, lampTint[1] / kP.lamp, lampTint[2] / kP.lamp);
    gl.uniform2f(pr.u.uOther, tvLevel / kP.tv, 1 / kP.rest);
    const pages = manifest.people[id].pages;
    const pa = placed(a, pages);
    const pb = placed(b, pages);
    const boxes = [pa.at, pb.at].filter((r) => r[2] > 0);
    const x0 = Math.min(...boxes.map((r) => r[0]));
    const y0 = Math.min(...boxes.map((r) => r[1]));
    const x1 = Math.max(...boxes.map((r) => r[0] + r[2]));
    const y1 = Math.max(...boxes.map((r) => r[1] + r[3]));
    ['Lamp', 'Tv', 'Rest', 'Alpha'].forEach((n, i) => {
      bind(pr, `u${n}0`, i, tex[`${id}_${n.toLowerCase()}_${pa.page}`]);
      bind(pr, `u${n}1`, 4 + i, tex[`${id}_${n.toLowerCase()}_${pb.page}`]);
    });
    gl.uniform4f(pr.u.uQuad, x0, y0, x1 - x0, y1 - y0);
    const s = depth01(depth) - v.pivot;
    // (Where they are on screen, for the capture's close crops.)
    const on = (px, py) => [((px - v.shear[0] * s - v.pan[0] - 0.5) * v.zoom + 0.5), ((py - v.shear[1] * s - v.pan[1] - 0.5) * v.zoom + 0.5)];
    where[id] = [...on(x0, y0), ...on(x1, y1)];
    gl.uniform2f(pr.u.uShift, v.shear[0] * s, v.shear[1] * s);
    gl.uniform4fv(pr.u.uAt0, pa.at);
    gl.uniform4fv(pr.u.uRect0, pa.rect);
    gl.uniform4fv(pr.u.uAt1, pb.at);
    gl.uniform4fv(pr.u.uRect1, pb.rect);
    gl.uniform3f(pr.u.uMix, a && b ? mix : a ? 0 : 1, show, cold);
    drawQuad();
  };
  const drawJo = () => {
    // (A live Jo is drawn with her, in one layer: each hides the other point by point.)
    if (S.jo !== 'gone' && !joNow) person('jo', jo0, jo1, joMix, 1, 0, manifest.joDepth);
  };
  const drawHer = () => {
    const flying = !!lamp && lamp.flying;
    // The plant, ship and mug are always visible, even after Jo leaves.
    const scene = { f: targets.scene.f, w: targets.scene.w, h: targets.scene.h, depth: tex.depth };
    // (The lamp, while it is in the air, is drawn with them: each hides the other point by point.)
    live.draw(v, scene, herLight, showHer, 0.1 * (1 - S.lampLevel), enc, joNow, (vp, layer) => {
      if(flying) lamp.draw(vp, layer, v, scene, herLight, enc);
      drawLooseFrames(gl,gallery,effects.frames,vp,live,v,enc,tex,lampTint,tvL,kRoom);
      movingProps.draw(vp,tex.props,lampTint,tvL,effects,enc,live,v);
      stage.draw(vp,lampTint,tvL,man,enc,live,v);
    });
    if (joNow) {
      const c = live.jo.centre;
      const top = live.onScreen([c[0], c[1] + 0.8, c[2]], v);
      const foot = live.onScreen([c[0], c[1] - 0.75, c[2]], v);
      where.jo = [top[0] - 0.1, top[1], top[0] + 0.1, foot[1]];
    }
    if (showHer <= 0.003) return;
    // (Where she is on the canvas, for the capture's close crops.)
    const a = live.at;
    const top = live.onScreen([a.x, 1.62, a.z], v);
    const foot = live.onScreen([a.x, -0.04, a.z], v);
    where.ghost = [top[0] - 0.075, top[1], top[0] + 0.075, foot[1]];
  };
  if (FILM_GHOST) person('ghost', g0, g1, gMix, S.ghostOpacity, 0.1 * (1 - S.lampLevel), manifest.ghostDepth);
  // (Jo's film has one depth: where he sits, and then the way he walks out along the front of the couch.)
  const joZ = S.jo === 'react' && S.reactT > B.walk ? 2.45 + 0.5 * Math.min(1, (S.reactT - B.walk) / 1.5) : live ? live.meta.jo.at[2] : 2.3;
  if (live && live.at.z > joZ) {
    drawJo();
    drawHer();
  } else {
    drawHer();
    drawJo();
  }
  gl.disable(gl.BLEND);

  // 4. a softer copy (for the edges of the frame) and a much softer one (for the glow of what is bright)
  pr = P.blur;
  gl.useProgram(pr.p);
  const blur = (src, dst, sx, sy) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f);
    gl.viewport(0, 0, dst.w, dst.h);
    bind(pr, 'uSrc', 0, src.t);
    gl.uniform2f(pr.u.uStep, sx / dst.w, sy / dst.h);
    drawQuad();
  };
  blur(targets.scene, targets.halfA, 0.6, 0);
  blur(targets.halfA, targets.halfB, 0, 0.6);
  blur(targets.halfB, targets.quarterA, 1.6, 0);
  blur(targets.quarterA, targets.quarterB, 0, 1.6);
  blur(targets.quarterB, targets.quarterA, 2.4, 0);
  blur(targets.quarterA, targets.quarterB, 0, 2.4);

  // 5. to the screen (or, with the room out of focus, to a picture that is blurred on its way there: 6.)
  // (`S.defocus`: how far, as the standard deviation of a blur in CSS pixels; in this canvas's own pixels here)
  const defocus = S.defocus > 0.05 ? (S.defocus * canvas.width) / Math.max(1, layout.canvas.w || canvas.width) : 0;
  gl.bindFramebuffer(gl.FRAMEBUFFER, defocus ? targets.post.f : null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  pr = P.post;
  gl.useProgram(pr.p);
  bind(pr, 'uScene', 0, targets.scene.t);
  bind(pr, 'uSoft', 1, targets.halfB.t);
  bind(pr, 'uBloom', 2, targets.quarterB.t);
  gl.uniform1f(pr.u.uExposure, EXPOSURE * S.exposure);
  gl.uniform1f(pr.u.uEnc, enc);
  gl.uniform1f(pr.u.uTime, S.time);
  gl.uniform1f(pr.u.uFade, S.fade);
  // (Only with the lamp cut: under the lamp she is lit by the lamp, and so is the room.)
  gl.uniform1f(pr.u.uCool, S.cool * 0.5 * (1 - S.lampLevel));
  gl.uniform1f(pr.u.uAspect, canvas.width / canvas.height);
  // (Focus is on the couch and the set: the middle of the room, a little left.)
  gl.uniform1f(pr.u.uStress, effects.stress);
  const wave=effects.wave;
  if(wave && !effects.still){
    const [x,y]=live.onScreen(live.meta.tv.at,v);
    const [right]=live.onScreen([wave.x+1,wave.y,wave.z],v);
    gl.uniform4f(pr.u.uTvWave,x,1-y,wave.age*wave.speed,(right-x)*canvas.width/canvas.height);
  }else gl.uniform4f(pr.u.uTvWave,0,0,0,0);
  gl.uniform2f(pr.u.uFocus, 0.44, 0.52);
  gl.uniform2f(pr.u.uGrain, Math.floor(S.time * 24) * 17.0, Math.floor(S.time * 24) * 29.0);
  gl.uniform4f(pr.u.uFin, FINISH.mid, FINISH.toe[0], FINISH.toe[1], FINISH.vig);
  gl.uniform4f(pr.u.uFin2, FINISH.cool[0], FINISH.cool[1], FINISH.keep[0], FINISH.keep[1]);
  gl.uniform2f(pr.u.uFin3, FINISH.grain, Math.min(1, Math.max(0, 1 - S.lampLevel)));
  // (the scare's tear, in this pass when it is the last to the screen, else in the mix below)
  const tear = S.tear ?? null;
  gl.uniform4f(pr.u.uTear, defocus ? 0 : tear?.[0] ?? 0, tear?.[1] ?? 0, tear?.[2] ?? 0, 0);
  drawQuad();
  if (!defocus) return;
  // 6. the room out of focus: the finished picture blurred twice at half size, across and down (the kernel above is
  // a Gaussian of 1.64 of its steps; twice, of 2.32), to the deviation asked for, and mixed in over the sharp one
  // (fully from 2 pixels on: under that the half-size copy is softer than asked)
  pr = P.blur;
  gl.useProgram(pr.p);
  const stepOf = defocus / 2 / 2.315;
  blur(targets.post, targets.halfA, stepOf, 0);
  blur(targets.halfA, targets.halfB, 0, stepOf);
  blur(targets.halfB, targets.halfA, stepOf, 0);
  blur(targets.halfA, targets.halfB, 0, stepOf);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  pr = P.mix;
  gl.useProgram(pr.p);
  bind(pr, 'uSharp', 0, targets.post.t);
  bind(pr, 'uSoft', 1, targets.halfB.t);
  gl.uniform1f(pr.u.uMix, Math.min(1, defocus / 2));
  gl.uniform4f(pr.u.uTear, tear?.[0] ?? 0, tear?.[1] ?? 0, tear?.[2] ?? 0, 0);
  drawQuad();
}

// ------------------------------------------------------------------ the loop
let last = 0;
let frames = 0;
let fpsFrom = 0;
let fpsNow = 0;
let worst = 0;
function tick(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0);
  last = now;
  frames++;
  worst = Math.max(worst, dt);
  if (now - fpsFrom > 1000) {
    fpsNow = Math.round((frames * 1000) / (now - fpsFrom));
    frames = 0;
    fpsFrom = now;
  }
  resize();
  follow(dt);
  if (!S.held) step(dt);
  draw();
  drawFront();
  placeSpot();
  finishPad();
  // (the Scare pad is lit for as long as her face is on the screen)
  if (scare.showing !== scareLit) $('pad-scare').classList.toggle('is-on', (scareLit = scare.showing));
  // (held at the glass, the Scare pad is a pad that is down: the next press lets her go)
  if (scare.held !== scareHeld) (scareHeld = scare.held) ? $('pad-scare').setAttribute('aria-pressed', 'true') : $('pad-scare').removeAttribute('aria-pressed');
  requestAnimationFrame(tick);
}

async function main() {
  if (!gl) return;
  setup();
  resize();
  tex.none = texture(null);
  // (The room as it was rendered again: scripts/proof/16-room-pack.mjs.)
  const jobs = [loadTexture('depth', 'now_room_depth.webp', 'rgb'),loadTexture('wall','gallery_wall.webp','rgb'),loadTexture('props','moving.webp','rgb')];
  for (const [name, info] of Object.entries(room2.room)) {
    jobs.push(loadTexture(`${name}_lo`, `now_${name}_lo.webp`, 'rgb'));
    if (info.hi) jobs.push(loadTexture(`${name}_hi`, `now_${name}_hi.webp`, 'rgb'));
  }
  const loaded = live.load(loadImage, { file: 'now_room_depth16.webp', near: room2.depth16.near, far: room2.depth16.far });
  jobs.push(loaded);
  // Jo, live, and the lamp he can kick over.
  man = new Man(gl, live, {
    game, line,
    pulse: (x)=>{if(!sound.muted)sound.foley?.burst('wood',Math.min(.86,(x-2.4)*.36),1160,.27,.078);},
    sound: (name, gain, delay = 0, foot) => {
      if (game.fleeing && (speaking || pendingLine)) clearLines();
      return sound.foley?.resident(sound, man, name, gain, delay, foot);
    },
    caption,
    // (her voice: he mutes the television, and how frightened he is, as the meter has it)
    tv: (on) => sound.hushTv(on),
    distress: () => meter.distress,
    lamp: (on) => cutLamp(!on, 'jo'),
    radio: () => { if (radio.on) radio.toggle(true); },
    heardRadio: () => meter.stim('radio'),
    stuck: () => meter.stim('latch'),
    flinch: () => {
      S.nudgeV += 0.055;
    },
    falls: room2.lamp && [room2.lamp.way[0], room2.lamp.way[2]],
    kick: () => {
      S.lampBroken = true;
      if (lamp) lamp.kick();
      sound.play('kick', { gain: 0.6 });
      S.nudgeV += 0.04;
      $('pad-lamp').classList.add('is-broken');
      $('pad-lamp').setAttribute('aria-disabled', 'true');
      // (It reads as plainly off, and not to be had: no amber, not pressed.)
      $('pad-lamp').classList.remove('is-on');
      $('pad-lamp').setAttribute('aria-pressed', 'false');
      caption('Jo kicks the lamp over. It stays out.');
    },
  });
  jobs.push(man.load().catch((e) => {
    man = null;
    fail(`Jo did not load: ${String(e.message || e).slice(0, 200)}`);
  }));
  if (room2.lamp) {
    lamp = new Lamp(gl, live, room2.lamp, loadImage);
    lamp.onLand = () => {
      sound.play('crash', { gain: 0.6 });
      sound.play('bulb', { gain: 0.35, delay: 0.14 });
      S.nudgeV += 0.03;
    };
    jobs.push(loaded.then(() => lamp.load()).catch((e) => {
      lamp = null;
      fail(`The lamp did not load: ${String(e.message || e).slice(0, 200)}`);
    }));
  }
  for (const [id, who] of Object.entries(manifest.people)) {
    // (The film of her is loaded only when it is asked for: she is live. Jo is live too: his film is not loaded.)
    if (id === 'ghost' && !FILM_GHOST) continue;
    if (id === 'jo') continue;
    who.pages.forEach((_, i) => {
      for (const part of ['lamp', 'tv', 'rest']) jobs.push(loadTexture(`${id}_${part}_${i}`, `${id}_${part}_${i}.webp`, 'rgb'));
      jobs.push(loadTexture(`${id}_alpha_${i}`, `${id}_alpha_${i}.webp`, 'r'));
    });
    who.shadowPages.forEach((_, i) => jobs.push(loadTexture(`${id}_shadow_${i}`, `${id}_shadow_${i}.webp`, 'rgb')));
  }
  jobs.push(telly.load(gl, loadImage, SET));
  jobs.push(sound.fetchAll((n, of) => {
    loads.total += n === 0 ? of : 0;
    loads.done += n === 0 ? 0 : 1;
    progress();
  }));
  await Promise.all(jobs);
  // (What is loaded, as measured by the check on the built page: docs/proof/check.json.)
  $('built').textContent = `room and Jo built ${manifest.built} · ${SET} pictures, ${SET === 'full' ? '20.3' : '6.4'} MB · arrows or a tap walk her, J: Jo live`;
  if (loads.failed.length) fail(`Did not load: ${loads.failed.join(', ')}`);
  if (app.dataset.failed === 'true') return;
  try {
    if (localStorage.getItem('proof.muted') === '1') toggleSound();
    if (localStorage.getItem('proof.hud') === 'off') toggleHud();
  } catch {
    // (No storage.)
  }
  app.dataset.loading = 'false';
  for (const button of app.querySelectorAll('#transport button, #keys button')) button.disabled = false;
  S.fadeTo = 1;
  if (params.get('ui') === '0' || params.has('auto')) app.dataset.begun = 'true';
  requestAnimationFrame((now) => {
    last = now;
    fpsFrom = now;
    requestAnimationFrame(tick);
  });
  scare.preload();
  // She, out before the room (front.js): a second canvas and a second copy of her. Not waited for by the door;
  // until it is there the floor ends where the room's does.
  front = new Front(canvas, manifest, { boxes, set: SET, float: floatTargets, base: `assets/${SET}/`, depth16: { file: 'now_room_depth16.webp', near: room2.depth16.near, far: room2.depth16.far }, keep: params.has('keep') });
  await front.load(live).catch((e) => {
    console.warn(`front: ${String(e.message || e).slice(0, 200)}`);
    front = null;
  });
  window.__proof.ready = true;
}

// For the capture and the checks (scripts/proof/06-capture.mjs): the same page, driven.
window.__proof = {
  effects: () => ({...effects}),
  ready: false,
  set: SET,
  loads,
  state: () => ({ ...S, fps: fpsNow, worst, set: SET, float: floatTargets, size: [canvas.width, canvas.height], reactEnd, her: live ? { ...live.at, moving: live.moving, blend: live.blend, inSight: inSight(), ready: live.ready } : null }),
  /** Jo as the live figure (true) or as his film (false). */
  jo: (to) => toggleJo(to),
  joIsLive: () => !!man || joLive,
  /** Jo, live (jo.js), and the lamp (lamp.js): for the capture's stills, strips and measurements. */
  man: () => man,
  lamp: () => lamp,
  resetJo,
  /** One step of the page's time, of a given length, and one frame drawn: for frames that follow one another exactly. */
  tick(dt = 1 / 60) {
    const held = S.held;
    S.held = true;
    step(dt);
    draw();
    drawFront();
    finishPad();
    S.held = held;
  },
  /** Finish it: the pad (open or locked), the kill as it goes, his legs, her blood, and the split's count (Live.SPLIT, `split`). */
  finish: () => ({ open: finishable(), locked: $('pad-finish').classList.contains('is-locked'), ariaDisabled: $('pad-finish').getAttribute('aria-disabled'), running: !!kill, t: kill?.t ?? null, dead: !!man?.dead, jo: man?.state ?? null, kicking: man?.kicking ?? 0, blood: live?.blood ?? 0, hunch: live?.hunch ?? 0, kneel: live?.kneel ?? 0, grounded: live?.grounded ?? null, legs: man?.dead && man.state === 'down' ? man.legLow().map((l) => ({ calf: l.calf, heel: l.heel, calfAt: l.calfAt, heelAt: l.heelAt })) : null, pool: poolNow(), meter: (() => { const r = meter.read(); const el = document.getElementById('jo-meter'); return { word: r.word, mood: r.mood, level: r.level, activity: r.activity, shown: el?.querySelector('.mood')?.textContent ?? null, data: el?.dataset.mood ?? null, bpm: rateLabel.textContent, label: el?.getAttribute('aria-label') ?? null }; })(), her: live ? { x: live.at.x, z: live.at.z, yaw: live.at.yaw } : null, split: live?.split ?? null, level: S.fearHold ?? (man?.ready && !man.gone ? meter.distress : 0), KILL }),
  /** For the check: Jo drawn flat above and below his knee, and counted (live.js Live.SPLIT); 0 to stop. */
  split: (v) => {
    Live.SPLIT = v;
    if (live) live.split = null;
  },
  /** Her: put somewhere ({x, z, yaw, walked, speed}), or sent somewhere on foot, or steered as the keys steer. */
  her: {
    place: (to) => live.place(to),
    walkTo: (x, z) => live.walkTo(x, z),
    steer: (x, z) => live.steer(x, z),
    /** Turns her on the spot to face a way (an angle about the vertical, from +z toward +x). */
    face: (yaw) => {
      live.faceTo = yaw;
    },
    floor: () => live.floor,
    measure: (seconds, walk) => live.measure(seconds, walk),
    /** How she travels, in numbers (and, with `trace`, every frame's joints): see `measureJumps` in live.js. */
    measureJumps: (seconds, seed, trace) => live.measureJumps(seconds, seed, trace),
    /** Her jumps so far: how many, and the last one. */
    jumps: () => ({ count: live.glitch.count, last: live.glitch.last, jumping: !!live.glitch.snap }),
    feet: () => live.feet.map((f) => [...f]),
    onScreen: (p) => live.onScreen(p, view()),
    /** One of her bones in the room (metres), and her facing: for Finish it's check (where her blood is on her). */
    bone: (name) => {
      const t = live.world[live.bone[name]].t;
      const m = live.placeMatrix();
      return [0, 1, 2].map((r) => m[r] * t[0] + m[4 + r] * t[1] + m[8 + r] * t[2] + m[12 + r]);
    },
    /** Her feet in the room (metres), and how far out of its open side she is. */
    feet: () => live.feet.map((f) => [...f]),
    tune: (name, value) => {
      Live[name] = value;
    },
    /** How far her hair is parted from over her face, 0..1 (docs/proof/scare3d/CONTROLS.md); with no value, what it is and where her hair's springs are. */
    hairPart: (v) => (v === undefined ? { to: live.hairPart, at: [...live.parting.p] } : (live.hairPart = v)),
    /** The scare's whole-body poses (live.js `scareHit`, `scarePose`): start one, force one ({name, t, len, a, force}), or read it; her joints (her space) and root, for scripts/proof/33-scare-poses.mjs. */
    scareHit: (len, name) => live.scareHit(len, name),
    scarePose: (v) => (v === undefined ? (live.scarePose ? { ...live.scarePose } : null) : (live.scarePose = v)),
    /** Her live object itself and the front's, for checks that compare every state on her (scripts/proof/34-gown-after-scares.mjs). */
    self: () => ({ live, front }),
    joints: () => ({ at: { ...live.at }, world: live.world.slice(0, live.nBody).map((w) => ({ t: [...w.t], q: [...w.q] })) }),
  },
  press: (id) => press(id, true),
  /** Jo's meter (meter.js): his three numbers, what he is doing, and what the card shows. */
  meter: () => meter.read(),
  progress: () => ({...game,used:[...game.used],landed:[...game.landed],fear:game.fear,
    books:effects.books.map(b=>[b.x,b.y,b.z,b.rest,!!b.spent,b.age,b.body?.sleepState,b.landed,b.w,...b.q]),frames:effects.frames.map(f=>[f.age,f.down,...f.pose,f.body?.sleepState,...f.q])}),
  /** Holds Jo's fear level for the camera's push-in (0..1; null lets it go back to the meter's): for the checks. */
  fear: (level) => (S.fearHold = level),
  /** The house (house.js): holds its dread at `x` (null lets it go), fires an event now (`fire`), or reads it. */
  house: () => house.state(),
  dread: (x) => (house.held = x),
  fire: (name) => house.fire(name),
  /** The Voice pad: what she said (the sound's log), Jo's ladder, the television. For scripts/proof/28-voice-check.mjs. */
  voice: () => ({
    ready: sound.voicesReady,
    said: sound.log.filter((l) => l.call === 'whisper'),
    tv: sound.log.filter((l) => l.call === 'hushTv'),
    hushed: !!sound.tvHushed,
    lines: sound.log.filter((l) => l.call === 'play' && /^jo_(hello|whos|okay|breath|no|house|stop|bolt)/.test(l.name ?? '')).map((l) => ({ name: l.name, take: l.take, t: l.t })),
    ladder: man?.heardVoice ?? [],
    step: man?.voiceStep ?? 0,
    n: man?.voiceN ?? 0,
    lit: $('pad-voice').classList.contains('is-on'),
    ctx: sound.ctx ? { now: sound.ctx.currentTime, state: sound.ctx.state } : null,
  }),
  /** The TV pad (tvflash.js): presses waiting, frames drawn, and every flash (its frame, and what it did to Jo). */
  tvFlash: () => tvFlash?.state() ?? null,
  /** True while the jump scare's face is on the screen. */
  scaring: () => scare.showing,
  /** The room out of focus, as the scare at the glass asks for it (CSS pixels of blur; drawn in the last pass): with a value, set. */
  defocus: (px) => (px === undefined ? S.defocus ?? 0 : (S.defocus = px)),
  /** She, out before the room: whether the second canvas has her, how far out she is, what the near lens is. */
  front: () => (front ? { lead: front.lead?.weight ?? 0, ready: front.ready, on: front.on, size: [front.el.width, front.el.height], out: live.out, outside: live.outside, most: front.told?.most, far: front.told?.far, f: front.told?.f } : null),
  /** The scare's two controls (docs/proof/scare3d/CONTROLS.md): her stare and her lunge, 0..1 each. */
  stare: (v) => (v === undefined ? live.stare ?? 0 : (live.stare = v)),
  lunge: (v) => (v === undefined ? front?.lunge ?? 0 : front && (front.lunge = v)),
  /** Where the middle of her mouth is in the room at this moment. */
  mouth: () => (front?.ready ? front.mouth(live) : null),
  /** Which way her face points in the room (a unit vector: x across, y up, z toward the camera). */
  facing: () => (front?.ready ? front.facing(live) : null),
  /** Where a point of the room is on the page with the near lens (pixels). */
  onPage: (p) => (front?.ready ? front.onPage(live, view(), p) : null),
  /** Where a person was last drawn, in CSS pixels of the page: x, y, width, height. */
  where(id) {
    const r = where[id];
    if (!r) return null;
    const box = canvas.getBoundingClientRect();
    return [box.left + r[0] * box.width, box.top + r[1] * box.height, (r[2] - r[0]) * box.width, (r[3] - r[1]) * box.height];
  },
  begin,
  /** The page's flow: Ready (or Cancel, while it counts), calling the count off, and where it is put outright (for a capture). */
  readyUp: ready,
  cancel: cancelCount,
  phase(to) {
    if (to) {
      S.phase = to;
      $('countdown').hidden = true;
      showPhase();
    }
    return S.phase;
  },
  /** Puts the scene in one moment and holds it there: for a still. Anything not given stays as it is. */
  hold(to) {
    S.held = true;
    if (to.time !== undefined) S.time = to.time;
    if (to.lamp !== undefined) {
      S.lampOn = !!to.lamp;
      S.lampLevel = to.lamp ? 1 : 0;
      S.exposure = to.lamp ? 1 : EYES_DARK;
      S.lampAt = -10;
    }
    if (to.ghost !== undefined) {
      S.ghost = !!to.ghost;
      S.ghostOpacity = to.ghost ? 1 : 0;
      S.cool = to.ghost ? 1 : 0;
      S.ghostAt = -10;
    }
    if (to.jo !== undefined) {
      S.jo = to.jo;
      S.reactT = to.reactT ?? 0;
      S.joAt = S.time - S.reactT;
    }
    if (live) {
      live.joAt = joHead();
      live.shown = !!S.ghost;
      // (`moves`: how far her head's turn and her reach toward Jo have got, for a still)
      live.force = to.moves ?? null;
      if (to.her) live.place(to.her);
      else live.pose(0);
      if (man?.ready) man.pose(0);
    }
    if (to.tv !== undefined) {
      S.tvShot = to.tv;
      S.tvNext = to.tv;
      S.tvMix = 0;
      S.tvCutAt = 1e9;
    }
    S.roll = 0;
    S.tvDim = 1;
    S.fade = 1;
    S.fadeTo = 1;
    S.stir = 0;
    moveDust(0);
  },
  release() {
    S.held = false;
    if (live) live.force = null;
    S.tvCutAt = S.time + 2;
  },
  fps: (ms = 3000) =>
    new Promise((res) => {
      let n = 0;
      let longest = 0;
      let prev = performance.now();
      const t0 = prev;
      const f = (now) => {
        n++;
        longest = Math.max(longest, now - prev);
        prev = now;
        if (now - t0 < ms) requestAnimationFrame(f);
        else res({ fps: Math.round((n / (now - t0)) * 1000), longest: Math.round(longest) });
      };
      requestAnimationFrame(f);
    }),
};

main().catch((e) => fail(String(e.message || e).slice(0, 400)));
