import {latch,brace,DOOR_SHIFT} from './stage.js';
import {standoff, WHISPERS_REQUIRED} from './progression.js';
import {skinHands,curlHands,PALM,CONTACT} from './grip.js';
// Jo, live. He is the game's own figure on the game's own skeleton (scripts/proof/11-live-jo.py), drawn and lit
// as she is (live.js draws him: this file gives it his bones). What he does is here: he sits with his programme;
// when the lamp goes out he wonders, and if it stays out he gets up, walks over and switches it on, walks back and
// sits down; each time it goes out again he has less patience, and the third time he kicks it over. If she shows
// herself where he can see her, that takes over: he starts, and leaves the room. If he only hears her scream
// (the Scare pad out of his sight, or at the glass behind him), he jolts, turns to it, stares and looks round the
// room, and goes back to what he was doing (`hear`); if he sees her while he looks, that is the start.
//
// What moves him is captured where a capture exists (getting up and sitting down, the walk, the kick,
// the start: CMU, see scripts/proof/README.md). On top of that, here: his head and chest turn to what he looks at
// (head first, chest a few frames after, a little past and back), a foot that is down stays where it is (two-bone
// IK), and an arm reaches for the lamp's switch.
import { DIAL, KNOB } from './radio.js';
// Stop on the last walkable row in front of the recessed radio.
const RADIO_STOP = [3.26,.67];
import { twoBone } from './live.js';

// ------------------------------------------------------------------ small mathematics
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x, a = 0, b = 1) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
const qaxis = (ax, angle) => {
  const s = Math.sin(angle / 2);
  return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(angle / 2)];
};
const qyaw = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qnorm = (q) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
const qmix = (a, b, t) => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qnorm([a[0] + (b[0] * s - a[0]) * t, a[1] + (b[1] * s - a[1]) * t, a[2] + (b[2] * s - a[2]) * t, a[3] + (b[3] * s - a[3]) * t]);
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The shortest turn that takes one direction to another. */
function between(a, b) {
  a = unit(a);
  b = unit(b);
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) {
    const o = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    return qaxis(unit(cross(a, o)), Math.PI);
  }
  const c = cross(a, b);
  return qnorm([c[0], c[1], c[2], 1 + d]);
}
const angleTo = (from, to) => {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
};
const TYPES = { float32: Float32Array, uint16: Uint16Array, uint32: Uint32Array, uint8: Uint8Array, int8: Int8Array, int16: Int16Array };
function unpack(b64, table) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  const out = {};
  for (const [name, a] of Object.entries(table)) out[name] = new TYPES[a.type](bytes.buffer, a.offset, a.count);
  return out;
}

/** A value that goes to where it is sent like a weight on a spring: a little past, and back (for where he looks). */
class Spring {
  constructor(stiff = 13, damp = 0.55) {
    this.x = 0;
    this.v = 0;
    this.stiff = stiff;
    this.damp = damp;
  }
  step(dt, to) {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((to - this.x) * this.stiff * this.stiff - 2 * this.damp * this.stiff * this.v) * h;
      this.x += clamp(this.v, -4.6, 4.6) * h;
    }
    return this.x;
  }
}

let current = null;
/** Jo back to how a run starts: seated, his patience whole, the lamp standing and on. (The page's flow calls this.) */
export function resetJo() {
  if (current) current.reset();
}

/** How long he wonders before he does something about it, by how many times the lamp has gone out on him (seconds). */
const WAIT = [4.0, 4.0, 2.0, 0.9];
/** How fast he walks, by the same (times his captured stride's own speed). */
const HASTE = [0.82, 0.82, 0.98, 1.2];
/** The cut at which he has had enough. */
const ENOUGH = 3;
// Tucked between the right cushion and the arm. The reach clears the
// arm first, then dips below the back cushion's silhouette.
const CUSHION = [2.765,.604,2.74];
// The far jamb in the fixed cutaway, beyond even the widest scare crop.
const EXIT_EDGE = 5.28 + DOOR_SHIFT;
const overCushion = t => [CUSHION[0],CUSHION[1]+.29*(1-smooth(t,.46,.72)),CUSHION[2]];
const REST_ANGLE = Math.PI-.54;
const propOffset = (a,[x,y,z]) => [x*Math.cos(a)-z*Math.sin(a),y,x*Math.sin(a)+z*Math.cos(a)];

// Name, seconds moving and seconds settling back into the programme.
const FIDGETS = [
  ['shift', 3.2, 1.8], ['scratch', 2.45, 3.1], ['lean', 3.1, 2.1],
  ['doze', 3.05, 2.4], ['stretch', 2.7, 3.8],
];
// Occasional shifts of focus across the TV, as offsets from the centre
// of the physical screen and seconds spent there.
const FOCUS = [[.08,.12,2.4], [.47,.08,1.3], [-.36,-.09,2.1],
  [.25,.14,3.8], [-.25,.04,1.8], [.02,-.13,3.1]];

export class Man {
  /**
   * `live`: the page's live figure (her), which draws him and knows the room. `hooks`: what he can do to the page
   * and what it tells him: lamp(on) switches the lamp, kick() sends it over, sound(name, gain), caption(text).
   */
  constructor(gl, live, hooks) {
    this.gl = gl;
    this.live = live;
    this.hooks = hooks;
    this.ready = false;
    current = this;
  }

  finishImpact() {
    const neck=this.wp[this.B.neck_01];
    this.impactAt=this.head.map((v,i)=>v+(v-neck[i])*1.44);
    this.impactAge=0;
    this.dead=this.killed=true;
    for(const part of this.drawn.parts)part.count=part.below;
    this.drawn.hair.count=0;
  }

  async load() {
    const gl = this.gl;
    const live = this.live;
    // (Meshy Jo v5 on the game's skeleton, jo-meshy.js: scripts/proof/35-jo-meshy-pack.mjs. `?jobody=next` for the
    // rebuilt Jo of scripts/proof/26-jo-rebuild.py, jo-next.js, `?jobody=old` for step 11's, jo.js, to compare;
    // Man.ASSET overrides all three)
    const asked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('jobody') : null;
    const { JO, JO_DATA } = await import(Man.ASSET ?? (asked === 'old' ? './assets/live/jo.js' : asked === 'next' ? './assets/live/jo-next.js' : './assets/live/jo-meshy.js'));
    const D = unpack(JO_DATA, JO.arrays);
    this.meta = JO;
    this.D = D;
    if (JO.rebuilt?.mesh && JO.parts.includes('jo_body')) this.fingers=skinHands(JO,D);
    // (a Jo with `maps` is one piece in one picture of its own, and no picture of its folds: Meshy's)
    const own = JO.maps ?? null;
    await Promise.all(own ? [live.picture('jo_own_colour', own.colour, true)] : [live.picture('jo_colour', 'jo_colour.webp', true), live.picture('jo_normal', 'jo_normal.webp', true), live.picture('jo_face', 'jo_face.webp', true), JO.hairMap ? live.picture('jo_hair', 'jo_hair.webp', true) : null]);
    const flat = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, flat);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const attr = (loc, data, size, type, normalised, stride = 0, offset = 0) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, normalised, stride, offset);
    };
    const parts = JO.parts.map((name) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      attr(0, D[`${name}_pos`], 3, gl.UNSIGNED_SHORT, true);
      attr(1, D[`${name}_nor`], 3, gl.BYTE, true);
      attr(2, D[`${name}_uv`], 2, gl.UNSIGNED_SHORT, true);
      attr(3, D[`${name}_joints`], 4, gl.UNSIGNED_BYTE, false);
      attr(4, D[`${name}_weights`], 4, gl.UNSIGNED_BYTE, true);
      attr(5, D[`${name}_shade`], 2, gl.UNSIGNED_BYTE, true);
      // Split once in bind space. Leave all actor matrices rigid during
      // the effect, since dual quaternion skinning discards scale.
      const source = D[`${name}_index`];
      const index = new source.constructor(source.length);
      const positions=D[`${name}_pos`], {lo,hi}=JO.box;
      const collar=(1.519-lo[1])*65535/(hi[1]-lo[1]);
      let below=0, above=source.length;
      for(let i=0;i<source.length;i+=3){
        const trim=positions[source[i]*3+1]>collar || positions[source[i+1]*3+1]>collar || positions[source[i+2]*3+1]>collar;
        const at=trim ? (above-=3) : below;
        if(!trim) below+=3;
        index[at]=source[i];index[at+1]=source[i+1];index[at+2]=source[i+2];
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
      const body = name === 'jo_body';
      if (own) return { vao, count: index.length, fullCount:index.length, below, type: index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, colour: live.pictures.jo_own_colour, normal: flat, bump: 0, hairMap: null };
      return { vao, count: index.length, fullCount:index.length, below, type: index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, colour: body ? live.pictures.jo_colour : live.pictures.jo_face, normal: body ? live.pictures.jo_normal : flat, bump: body ? 1 : 0, hairMap: !body && JO.hairMap ? live.pictures.jo_hair : null };
    });
    // his hair's tufts: all on his head's bone
    const hairVao = gl.createVertexArray();
    gl.bindVertexArray(hairVao);
    attr(0, D.hair_pos, 3, gl.UNSIGNED_SHORT, true);
    attr(1, D.hair_tan, 3, gl.BYTE, true);
    attr(2, D.hair_nor, 3, gl.BYTE, true);
    attr(5, D.hair_par, 4, gl.UNSIGNED_BYTE, false, 5, 0);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 1, gl.UNSIGNED_BYTE, true, 5, 4);
    gl.disableVertexAttribArray(3);
    gl.vertexAttrib4f(3, JO.headBone, 0, 0, 0);
    gl.disableVertexAttribArray(4);
    gl.vertexAttrib4f(4, 1, 0, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, D.hair_index, gl.STATIC_DRAW);
    const hair = { vao: hairVao, count: D.hair_index.length, type: D.hair_index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    gl.bindVertexArray(null);
    const nb = (this.nb = JO.bones.length);
    const bones = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, bones);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, nb, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const shadow = live.shadowTarget();
    // His outline from the lamp and from the television, for his shadow on the room (as hers).
    const mask = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, live.maskSize, live.maskSize, 0, gl.RG, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.generateMipmap(gl.TEXTURE_2D);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f };
    };
    this.lampMask = mask();
    this.tvMask = mask();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // (What live.js draws him from: the same shape its own first Jo had.)
    this.drawn = { meta: JO, hair, parts, nb, bones, boneData: new Float32Array(nb * 16), shadowTex: shadow.t, shadowFbo: shadow.f, frame: null, centre: [JO.seat.x, 0.6, JO.seat.z + 0.5], sh: new Float32Array(70 * 3) };

    // His skeleton.
    this.parents = JO.parents;
    this.B = Object.fromEntries(JO.bones.map((n, i) => [n, i]));
    this.restT = [];
    this.restQ = [];
    for (let i = 0; i < nb; i++) {
      this.restT.push([D.rest_t[i * 3], D.rest_t[i * 3 + 1], D.rest_t[i * 3 + 2]]);
      this.restQ.push([D.rest_q[i * 4], D.rest_q[i * 4 + 1], D.rest_q[i * 4 + 2], D.rest_q[i * 4 + 3]]);
    }
    this.below = JO.bones.map(() => []);
    for (let i = 0; i < nb; i++) for (let p = this.parents[i]; p >= 0; p = this.parents[p]) this.below[p].push(i);
    this.pelvis = this.B.pelvis;
    this.underPelvis = new Uint8Array(nb);
    for (const i of this.below[this.pelvis]) this.underPelvis[i] = 1;
    this.wp = JO.bones.map(() => [0, 0, 0]);
    this.wr = JO.bones.map(() => [0, 0, 0, 1]);
    this.clips = JO.clips;
    this.seat = { x: JO.seat.x, y: JO.seat.y ?? 0, z: JO.seat.z, yaw: JO.seat.yaw };
    this.legs = ['l', 'r'].map((s) => ({ s, thigh: this.B[`thigh_${s}`], calf: this.B[`calf_${s}`], foot: this.B[`foot_${s}`], ball: this.B[`ball_${s}`], lock: null, w: 0, step: null, down: true, pivot: null }));
    this.pivoting = !!JO.clips.run;
    // The retargeted socks sit closer to the ankle than the rig's old
    // heel and toe markers. Offsets measured on the dressed mesh.
    this.sock = JO.rebuilt?.mesh ? .06 : 0;
    if(this.sock)for(const leg of this.legs)leg.samples=this.soleSamples(leg);
    this.look = { yaw: new Spring(11, 0.9), pitch: new Spring(13, 0.6), chest: 0, to: null, much: 0 };
    this.trace = [];
    this.traceMax = new URLSearchParams(globalThis.location?.search).has('trace') ? 4000 : 0;
    // (his knee's height as he stands: Finish it's check counts what of him is seen above it, live.js Live.SPLIT)
    this.drawn.knee = (this.restAt(this.B.calf_l)[1] + this.restAt(this.B.calf_r)[1]) / 2;
    this.reset();
    this.ready = true;
    return this;
  }

  // ---------------------------------------------------------------- what he is doing
  reset() {
    this.state = 'sit';
    this.t = 0;                 // seconds in this state
    this.root = { x: this.seat.x, y: this.seat.y, z: this.seat.z, yaw: this.seat.yaw };
    this.anger = 0;             // how many times the lamp has gone out on him
    this.lampWas = true;
    this.radioHeard = false;
    this.doorOpen = this.pull = this.grip = 0;
    this.defiance = null;
    this.practice = false;
    this.cancelBookResponse(true);
    this.hasProp = false;
    this.pendingReveal = null;
    this.paces = 0;
    this.watchBeat = 0;
    this.broken = false;        // the lamp, kicked over
    this.gone = false;
    // (Finish it, main.js: `fell`. Start over brings him back.)
    this.dead = false;
    if(this.drawn){
      for(const part of this.drawn.parts)part.count=part.fullCount;
      this.drawn.hair.count=this.D.hair_index.length;
    }
    this.impactAt = null;
    this.impactAge = 0;
    this.killed = false;  // (Finish it is over: main.js sets it; the meter shows him dead)
    this.downSpot = null;
    this.thrown = false;
    this.kicking = 0;
    this.kickT = 0;
    this.wait = 0;
    this.tvShock=null;
    this.from = null;           // the pose a change of what he does started from, and how far the change has got
    this.blend = 1;
    this.blendFor = 0.3;
    this.walk = null;
    this.steering = 0;
    this.next = null;
    this.sitFrom = null;
    this.restored = false;
    this.sight = 0;
    this.clipT = 0;
    this.sitT = 0;
    this.idleT = 0;
    this.ground = 0;
    this.neckYaw = null;
    this.reachSide = null;
    this.grip = this.pull = 0;
    this.lastReach = 0;
    this.releaseArm = null;
    this.reach = 0;
    this.reachTo = null;
    this.fright = null;
    this.alarm = null;
    this.alert = false;
    this.watch = null;
    this.jolt = null;
    // (her voice: the ladder starts again and the television he muted comes back; `voiceN` is never reset, as `heardN`)
    if (this.tvHushed) this.hooks.tv?.(false);
    this.tvHushed = false;
    this.voiceStep = 0;
    this.voiceAt = -1e9;
    this.lastLines = [];
    this.heardVoice = [];
    this.voice?.stop?.(); // (a scream does not go on over a start over)
    this.voice = null;
    this.elapsed = 0;
    this.armEase = 0;
    this.respiration = { phase:0, stress:0 };
    this.memory = {};
    this.idle = { action:null, age:0, next:6+Math.random()*9, index:0, check:null, side:-1,
      focus:0, watching:0 };
    this.sounded = {};
    for (const leg of this.legs) Object.assign(leg, { lock: null, w: 0, step: null, down: true, pivot: null });
    this.look.to = null;
    this.look.much = 0;
    this.look.chest = this.look.twist = 0;
    this.look.yaw.x = this.look.yaw.v = this.look.pitch.x = this.look.pitch.v = 0;
    this.cur = null;
    this.pose(0);
  }

  /** Goes on to something else: the pose he is in is kept, and what comes is blended in over `over` seconds. */
  go(state, over = 0.3) {
    this.from = this.cur ? { q: this.cur.q.slice(), pp: [...this.cur.pp], pr: [...this.cur.pr] } : null;
    this.blend = this.from ? 0 : 1;
    this.blendFor = over;
    // If a sound or sight interrupts a reach, let the same arm retract
    // instead of dropping the switch constraint on the next frame.
    if (this.reachSide && this.lastReach > .001 && state !== 'down') {
      this.releaseArm = { side:this.reachSide, to:this.reachTo, weight:this.lastReach, age:0 };
    }
    this.reachSide = null;
    this.grip = this.pull = 0;
    this.lastReach = 0;
    this.steering = 0;
    this.state = state;
    this.watch = state === 'watch' ? { next:0, target:null } : null;
    if (state === 'settle') {
      // The switch or dial is behind him as soon as he pivots. Release that
      // target now, before the angle wraps to the other side of his neck.
      this.look.to = null;
      const delta = angleTo(this.root.yaw, this.next.face ?? this.root.yaw);
      this.next.pivot = this.planPivot(delta);
    }
    this.t = 0;
    this.clipT = 0;
    this.sounded = {};
  }

  /** Where the lamp's switch is (on its stem, under the shade), and where he stands to reach it or to kick it. */
  get lamp() {
    const L = this.live.meta.lamp.at;
    return { foot: [L[0], 0, L[2]], bulb: L, switch: [L[0] - 0.03, 1.22, L[2] + 0.04], stand: [L[0] + .38, L[2] + .46] };
  }
  /** Where he is on his feet in front of the couch when he has got up, and which way he faces there. */
  get up() {
    const e = this.clips.rise.end;
    const c = Math.cos(this.seat.yaw);
    const s = Math.sin(this.seat.yaw);
    return { x: this.seat.x + e.x * c + e.z * s, z: this.seat.z - e.x * s + e.z * c, yaw: this.seat.yaw + e.yaw };
  }
  get head() {
    return this.wp[this.B.head];
  }
  get propRest() {
    return CUSHION;
  }
  get propAngle() {
    // Let the wrist rest diagonally across his body as he lifts it. He turns the palm outward as he squares up to her.
    if(!this.hasProp || this.state==='pickup') return REST_ANGLE;
    const turn=Math.PI/2-this.root.yaw-this.bookTurn;
    const start=this.defiance?.enter;
    if(start && this.state==='defy' && this.t<.29) return start.angle+angleTo(start.angle,turn)*smooth(this.t,0,.29);
    return this.defiance ? turn : turn-.54;
  }
  get propOrigin() {
    // Sample the final skinning matrix, including breathing and recoil.
    // The prop, its light, and the first frame after release all use it.
    const a=this.drawn.boneData, b=this.B.hand_r*16;
    const palm=PALM.map((_,i)=>a[b+i]*PALM[0]+a[b+i+4]*PALM[1]+a[b+i+8]*PALM[2]+a[b+i+12]);
    return sub(palm,propOffset(this.propAngle,CONTACT));
  }
  /**
   * Finish it (main.js): she has him. He goes down on his back on the floor, over `over` seconds, his feet at
   * `at` (x, z) and pointing +x (to the door), his head away from it. From then on he does nothing of his own:
   * `kicking` (0..1, the page sets it each frame) is how hard his legs kick; 0, they lie still. Start over
   * (`reset`) brings him back. False if he is not there to be had.
   */
  fell(at, over = 0.45, thrown = false) {
    if (!this.ready || this.gone || this.dead) return false;
    this.cancelBookResponse(true);
    const start = this.capturePose();
    this.releaseArm = null;
    this.thrown = thrown;
    this.idle.action = null;
    this.voice?.stop?.();
    this.voice = null;
    Object.assign(this, { walk: null, next: null, turn: null, alarm: null, jolt: null, fright: null, reach: 0, reachTo: null, dead: true, kicking: 0, kickT: 0 });
    this.downSpot = { x: at.x, z: at.z };
    this.root = { x: at.x, y: this.seat.y, z: at.z, yaw: Math.PI / 2 };
    for (const leg of this.legs) Object.assign(leg, { lock: null, w: 0, step: null, down: true, pivot: null });
    this.look.to = null;
    this.look.much = 0;
    this.go('down', over);
    this.from = start;
    return true;
  }

  // Capture the actual door pose, including the hand on the handle and
  // a possible glance back. Convert the solved joints back to local axes.
  capturePose() {
    const q = this.cur.q.slice();
    for (let n=0; n<this.nb; n++) {
      const p = this.parents[n];
      if (p<0 || n===this.pelvis) continue;
      const [x,y,z,w] = qmul(this.wr[p],this.restQ[n]);
      q.set(qmul([-x,-y,-z,w],this.wr[n]),4*n);
    }
    return { q, pp:[...this.wp[this.pelvis]], pr:[...this.wr[this.pelvis]] };
  }

  pullFromDoor(start, u, x, z) {
    const lean = smooth(u,0,.4);
    const slide = smooth(u,.10,1);
    const tilt = qaxis([0,0,1], .33*lean + .21*smooth(u,.72,1));
    const pp = mix3(start.pp,[x,start.pp[1],z],slide);
    pp[1] -= .045*lean;
    this.from = null;
    this.pose(0, {q:start.q, pp, pr:qmul(tilt,start.pr), lean, u});
    if (u>=1) this.cur = this.capturePose();
  }
  /** Can he see a place on the floor? What is before him and to either side, not what is behind him. */
  sees(x, z) {
    if (this.gone || this.dead) return false;
    const h = this.head;
    const d = angleTo(this.headYaw ?? this.root.yaw, Math.atan2(x - h[0], z - h[2]));
    return Math.abs(d) < 1.3 && Math.hypot(x - h[0], z - h[2]) > 0.25;
  }
  get seated() {
    return this.state === 'sit' || this.state === 'wonder' || this.state === 'recoil' || this.state === 'heard';
  }
  get standing() {
    return ['stand', 'watch', 'pickup', 'ponder', 'reach', 'fume', 'halt', 'listen', 'radio', 'door'].includes(this.state);
  }

  /** A way across the floor, as points to walk to; the last is the place itself. */
  wayTo(x, z) {
    const way = this.live.floor ? this.live.floor.way(this.root.x, this.root.z, x, z) : [];
    if (!way.length) return [[x, z]];
    way[way.length - 1] = [x, z];
    return way;
  }
  walkTo(x, z, then, faceYaw = null) {
    this.walk = { way: this.wayTo(x, z), speed: 0, dist: this.walk?.dist ?? 0, then, face: faceYaw, stopping: false };
    this.go('walk', 0.32);
    const [tx,tz]=this.walk.way[0];
    const off=angleTo(this.root.yaw,Math.atan2(tx-this.root.x,tz-this.root.z));
    if(Math.abs(off)>1.05 && Math.hypot(tx-this.root.x,tz-this.root.z)>.15)
      this.walk.pivot=this.planPivot(off);
  }
  toLamp() {
    if (Man.KICKS && this.anger >= ENOUGH) {
      const k = this.kickFrom();
      if (k) return this.walkTo(k.x, k.z, 'kick', k.yaw);
    }
    const s = this.lamp.stand;
    this.walkTo(s[0], s[1], 'reach', Math.atan2(this.lamp.foot[0] - s[0], this.lamp.foot[2] - s[1]));
  }
  /** Every bone's place for a sample of a clip, in his own space (at the origin, facing +z): nothing of him is changed. */
  fkOwn(s) {
    const nb = this.nb;
    const P = this.pelvis;
    const wp = new Array(nb);
    const wr = new Array(nb);
    const q = (n) => [s.q[n * 4], s.q[n * 4 + 1], s.q[n * 4 + 2], s.q[n * 4 + 3]];
    let pr = this.meta.root;
    let pp = [0, 0, 0];
    const chain = [];
    for (let p = this.parents[P]; p >= 0; p = this.parents[p]) chain.unshift(p);
    for (const n of chain) {
      pp = add(pp, qrot(pr, this.restT[n]));
      pr = qmul(qmul(pr, this.restQ[n]), q(n));
    }
    const base = qmul(pr, this.restQ[P]);
    for (let n = 0; n < nb; n++) {
      if (n === P) {
        wp[n] = add(add(pp, qrot(pr, this.restT[P])), qrot(base, s.move));
        wr[n] = qmul(base, q(P));
        continue;
      }
      const p = this.parents[n];
      const prt = p < 0 ? this.meta.root : wr[p];
      const ppos = p < 0 ? [0, 0, 0] : wp[p];
      if (!prt) continue;
      wp[n] = add(ppos, qrot(prt, this.restT[n]));
      wr[n] = qmul(qmul(prt, this.restQ[n]), q(n));
    }
    return wp;
  }
  /**
   * The captured kick, read once, in his own space from where he stood when he began: which leg kicks, the moment
   * its foot is farthest out in front of him (that is where it meets the lamp: by then his body is 70 cm from it,
   * and his head half a metre from where the shade is), and the way his hips go through the whole of it.
   */
  get kickPlan() {
    if (this.kickRead) return this.kickRead;
    const c = this.clips.kick;
    const frames = [];
    for (let f = 0; f < c.frames; f++) {
      const wp = this.fkOwn(this.sample('kick', f / c.fps));
      frames.push({ hips: [wp[this.pelvis][0], wp[this.pelvis][2]], feet: this.legs.map((l) => wp[l.foot]) });
    }
    let fast = { v: 0, f: 0, leg: 0 };
    for (let f = 1; f < c.frames; f++) {
      for (let i = 0; i < 2; i++) {
        const v = len(sub(frames[f].feet[i], frames[f - 1].feet[i])) * c.fps;
        if (v > fast.v) fast = { v, f, leg: i };
      }
    }
    let reach = { d: 0, f: fast.f };
    for (let f = fast.f; f < c.frames; f++) {
      const k = frames[f].feet[fast.leg];
      const d = Math.hypot(k[0] - frames[f].hips[0], k[2] - frames[f].hips[1]);
      if (d > reach.d) reach = { d, f };
    }
    const k = frames[reach.f].feet[fast.leg];
    this.kickRead = { leg: fast.leg, speed: fast.v, f: reach.f, t: reach.f / c.fps, x: k[0], y: k[1], z: k[2], path: frames.map((fr) => fr.hips) };
    return this.kickRead;
  }
  /**
   * Where he stands to kick the lamp and which way he faces, so that his foot at its farthest is at the lamp's
   * pole. The capture strides a metre on through the kick, and the lamp goes over the way it was rendered going
   * over: so every way of standing is tried, and the one kept has every step of his hips on the open floor and
   * the lamp falling most nearly away from him. None such: no kick (null).
   */
  kickFrom() {
    if (this.kickAt !== undefined) return this.kickAt;
    const k = this.kickPlan;
    const L = this.lamp.foot;
    const fl = this.live.floor;
    const falls = this.hooks.falls ?? Man.LAMP_FALLS;
    let best = null;
    for (let deg = 0; deg < 360 && fl; deg += 2.5) {
      const yaw = (deg * Math.PI) / 180;
      const c = Math.cos(yaw);
      const sn = Math.sin(yaw);
      const at = (x, z) => [x * c + z * sn, -x * sn + z * c];
      const o = at(k.x, k.z);
      const from = [L[0] - o[0], L[2] - o[1]];
      let open = true;
      for (let f = 0; f < k.path.length && open; f++) {
        const p = at(k.path[f][0], k.path[f][1]);
        const w = [from[0] + p[0], from[1] + p[1]];
        // (once the lamp is kicked, where it stood is floor)
        if (f > k.f && Math.hypot(w[0] - L[0], w[1] - L[2]) < 0.5) continue;
        const n = fl.nearest(w[0], w[1]);
        if (Math.hypot(n[0] - w[0], n[1] - w[1]) > (f > k.f ? 0.1 : 0.02)) open = false;
      }
      if (!open) continue;
      const h = at(k.path[k.f][0], k.path[k.f][1]);
      const rel = [from[0] + h[0] - L[0], from[1] + h[1] - L[2]];
      const away = -(rel[0] * falls[0] + rel[1] * falls[1]) / (Math.hypot(rel[0], rel[1]) * Math.hypot(falls[0], falls[1]));
      // In a corner the kick can only glance off the pole. Leave enough clearance
      // beside the falling shade, and recover over the planted foot after contact.
      const side = Math.abs(rel[0] * falls[1] - rel[1] * falls[0]);
      const glance = away <= 0.15;
      if (glance && (side < .55 || away < -.45)) continue;
      if (!best || away > best.away) best = { x: from[0], z: from[1], yaw, away, glance };
    }
    this.kickAt = best;
    return this.kickAt;
  }
  toCouch() {
    if (this.alert) return this.go('watch');
    const u = this.up;
    if (Math.hypot(u.x-this.root.x, u.z-this.root.z) < .1) {
      this.next = {state:'sitdown',face:u.yaw};
      this.go('settle',.25);
    } else this.walkTo(u.x, u.z, 'sitdown', u.yaw);
  }

  /**
   * A step of his time. `world`: lampOn, run (he reacts only in a run), her: { shown, x, z } or null.
   */
  step(dt, world) {
    if (!this.ready || this.gone) return;
    // (down on the floor: nothing of his own any more; the page moves his legs: `kicking`)
    if (this.dead) {
      this.t += dt;
      this.pose(dt);
      return;
    }
    this.t += dt;
    this.elapsed += dt;
    const say = (name, gain = 0.5, delay = 0) => this.hooks.sound?.(name, gain, delay);
    const once = (key, fn) => {
      if (!this.sounded[key]) {
        this.sounded[key] = true;
        fn();
      }
    };
    const run = world.run !== false;
    // Physics can still move a practice book through the room. Clear any
    // leftover contact before it can influence this frame's gaze or stance.
    if (!run && !this.practice) this.cancelBookResponse(true);
    this.practice = !run;
    // ---- she shows herself where he can see her: that takes over everything
    if (run && !this.fright && world.her?.shown && this.sees(world.her.x, world.her.z)) {
      this.sight = (this.sight ?? 0) + dt;
      if (this.sight > 0.35) this.startle(world.her);
    } else this.sight = 0;
    // At the door look back at the last place he actually saw her. A
    // hidden move or one behind his back cannot update that position.
    if (run && this.fright && world.her?.shown && this.sees(world.her.x, world.her.z)) {
      const last = this.memory.sight ?? this.remember('sight', [world.her.x,1.45,world.her.z]);
      last.at[0] = world.her.x;
      last.at[2] = world.her.z;
      last.time = this.elapsed;
    }
    // ---- the lamp
    const lampOn = !!world.lampOn;
    if (!world.radio) this.radioHeard = false;
    if (run && !this.fright && !this.broken && lampOn !== this.lampWas) {
      if (!lampOn) {
        this.remember('lamp', this.live.meta.lamp.at);
        this.anger++;
        this.wait = WAIT[Math.min(this.anger, WAIT.length - 1)];
        this.noticed = 0;
      } else this.restored = true;
    }
    this.lampWas = lampOn;
    // ---- the television he muted at her voice: back once he is sat, calm, and nothing has been said for a while
    if (this.tvHushed && this.state === 'sit' && !this.alarm && performance.now() - this.voiceAt > (this.voiceStep >= 2 ? 9000 : 6500) && (this.hooks.distress?.() ?? 0) < 0.3) {
      this.tvHushed = false;
      this.hooks.tv?.(false);
    }
    const lamp = this.lamp;
    const lookLamp = [lamp.bulb[0], lamp.bulb[1] - 0.05, lamp.bulb[2]];
    this.look.over = 1;
    this.look.body = 0.22;

    // A real impact after Begin puts him on guard. This does not
    // start the ghost confrontation or advance the whisper sequence.
    const game = this.hooks.game;
    const guarding=run && this.bookGuard && !this.fright && !game?.fleeing && !this.hasProp;
    this.alert = !!(guarding || (run && game && !this.fright && !game.fleeing && (game.tv || game.fear >= 65 || this.pendingReveal)));
    if (this.alert) {
      if (guarding && (this.state==='wonder' || this.state==='heard')) {
        this.alarm=null;
        this.go('rise',.22);
        say('couch',.4,.1);
      }
      // Interrupt the return wherever he is. Reverse the lowering clip
      // at its current frame rather than snapping him back to the seat.
      if (this.state === 'sitdown') {
        const c = this.clips.rise;
        const reverse = (c.frames-1)/c.fps - this.clipT;
        this.sitFrom = null;
        this.root = {...this.seat};
        this.go('rise', .17);
        this.clipT = Math.max(0,reverse);
      } else if (this.state === 'settle' && this.next?.state === 'sitdown') {
        this.next.state = 'watch';
      } else if (this.state === 'walk' && this.walk?.then === 'sitdown') {
        this.walk.stopping = true;
        this.walk.then = 'watch';
      } else if (this.state === 'sit' || (this.state === 'wonder' && this.t >= .4) ||
                 (this.state === 'heard' && this.alarm?.way !== 'radio' && this.t >= .5)) {
        this.go('rise', .24);
        say('couch', .4, .1);
      }
    }

    switch (this.state) {
      case 'watch': {
        if (!this.alert) this.back();
        else if (run && (this.pendingReveal || game?.lines>=WHISPERS_REQUIRED) && !this.hasProp) {
          if (this.paces) this.fetchProp();
          else this.keepWatch(dt);
        }
        else if (guarding) this.watchBooks(dt);
        else if (!lampOn && !this.broken) this.go('ponder', .22);
        else if (world.radio && !this.radioHeard) {
          this.radioHeard = true;
          this.hooks.heardRadio?.();
          this.remember('radio', DIAL);
          this.look.to = DIAL;
          const direction = Math.atan2(RADIO_STOP[0]-this.root.x, RADIO_STOP[1]-this.root.z);
          this.turnThen(()=>this.walkTo(...RADIO_STOP,'radio',Math.PI),direction);
        } else this.keepWatch(dt);
        break;
      }
      case 'pickup': {
        const t = this.t;
        this.look.to = t<.94 ? CUSHION : this.pendingReveal?.at ?? this.memory.voice?.at ?? DIAL;
        this.look.much = .78;
        this.reachSide = 'r';
        this.reachTo = overCushion(t);
        this.reach = smooth(t,.08,.72)*(1-smooth(t,.87,1.52));
        this.grip = smooth(t,.65,.82);
        if (t>=.79 && !this.hasProp) {
          this.hasProp = true;
          this.hooks.line?.('jo_challenge');
        }
        // Let the challenge and its short room echo finish even if
        // she appeared before he reached the cushion.
        if (t>3.22) {
          const reveal = this.pendingReveal;
          this.pendingReveal = null;
          this.go('watch');
          if (reveal) this.startle(reveal);
        }
        break;
      }
      case 'sit': {
        this.look.to = null;
        if (run && !lampOn && !this.broken && !this.fright) {
          this.go('wonder', 0.25);
          this.hooks.caption?.(this.anger <= 1 ? 'Jo looks up at the lamp.' : this.anger === 2 || !Man.KICKS ? 'Again? Jo looks at the lamp.' : 'Jo has had enough of that lamp.');
        } else if (run && world.radio && !this.radioHeard && !this.fright) {
          this.radioHeard = true;
          this.hooks.heardRadio?.();
          const radio = this.remember('radio', DIAL);
          // A familiar fault earns a quicker response. Eventually he lets
          // the set play out, unless he heard someone by it recently.
          const voice = this.memory.voice;
          const nearby = voice && this.elapsed - voice.time < 20 && len(sub(voice.at, DIAL)) < 1;
          const ignore = radio.repeats >= 2 && !nearby;
          this.hooks.caption?.(ignore ? 'Jo eyes the radio but stays put.' : 'Jo turns towards the radio.');
          this.alarm = { at: DIAL, way: ignore ? 'stare' : 'radio', i: 0, t: 0,
            beats: [{ to: DIAL, for: nearby ? 1.65 : radio.repeats ? .68 : 1.15, over: 1.8, body: ignore ? .19 : .5 }] };
          this.go('heard', 0.22);
          say(radio.repeats ? 'sigh' : 'hm', ignore ? .27 : .42, .2);
        }
        break;
      }
      case 'wonder': {
        // Seated: his head goes to the lamp (then back to the screen, then to the lamp again), and he waits.
        const first = this.anger <= 1;
        const voice = this.memory.voice;
        const wary = voice && this.elapsed - voice.time < 15;
        const glance = (first || wary) && this.t > this.wait * .375 && this.t < this.wait * .575;
        this.look.to = glance ? (wary ? voice.at : null) : lookLamp;
        this.look.much = 1;
        this.look.over = 1.9;
        this.look.body = 0.34;
        // (shaken by her voice, he asks the room instead: `hearVoice`)
        once('hm', () => (this.shaken() ? say(Math.random() < 0.5 ? 'jo_whos' : 'jo_okay', 0.6, 0.35) : say(this.anger <= 1 ? 'hm' : this.anger === 2 ? 'sigh' : 'grunt', this.anger <= 1 ? 0.5 : 0.6, 0.35)));
        if (lampOn) {
          this.restored = false;
          if (this.t > 0.5) this.go('sit', 0.4);
        } else if (this.t > this.wait) {
          this.go('rise', 0.2);
          say('couch', 0.4, 0.15);
        }
        break;
      }
      case 'rise': {
        const c = this.clips.rise;
        const rate = this.fright ? 1.5 : guarding ? 1.35 : this.alarm ? 1.25 : 1 + 0.18 * Math.max(0, this.anger - 1);
        this.clipT += dt * rate;
        this.look.to = this.fright ? this.fright.at : this.alarm ? this.alarm.at :
          this.alert && lampOn ? this.idle.check?.at ?? this.live.meta.tv.at : this.clipT > 0.5 ? lookLamp : null;
        if (this.alarm && !this.fright) {
          this.look.much = 1;
          this.look.over = 1.6;
        }
        if (this.clipT >= (c.frames - 1) / c.fps) {
          // on his feet: from here he stands where the capture left him
          const u = this.up;
          this.rebase(u.x, u.z, u.yaw);
          if (this.fright) this.flee();
          else if (this.pendingReveal || guarding) {
            this.alarm = null;
            this.go('watch');
          } else if (this.alarm?.way === 'radio') {
            this.alarm = null;
            if (world.radio) this.walkTo(...RADIO_STOP, 'radio', Math.PI);
            else this.back();
          } else if (this.alarm) {
            // (up to see where the scream came from)
            if (!this.alarm.beats.length || this.alarm.i > 0) this.alarm.beats = this.lookRound(this.alarm.at, 0.8 + Math.random() * 0.9);
            this.alarm.i = 0;
            this.alarm.t = 0;
            this.go('listen', 0.25);
          } else if (this.alert && (lampOn || this.broken)) {
            this.restored = false;
            this.go('watch');
          } else if (lampOn && this.restored) {
            this.restored = false;
            this.go('halt', 0.3);
          } else this.toLamp();
        }
        break;
      }
      case 'walk': {
        if (!this.walk) {
          // (a walk with nowhere to go cannot be: he stands, and goes back to his seat)
          this.go('halt', 0.2);
          break;
        }
        this.look.to = this.walk.then === 'pickup' ? CUSHION : this.walk.then === 'radio' ? DIAL :
          this.walk.then === 'reach' || this.walk.then === 'kick' ? lookLamp :
          this.walk.then === 'watch' ? this.memory.voice?.at ?? DIAL : null;
        this.look.much = 0.5;
        const to = this.walk.then;
        if (!this.fright && run) {
          if ((to === 'reach' || to === 'kick') && lampOn && this.restored) {
            // the lamp came back on by itself before he got there: he stops and looks at it
            this.restored = false;
            this.walk.stopping = true;
            this.walk.then = 'halt';
          } else if (to === 'sitdown' && !lampOn && !this.broken) {
            // it has gone out again behind him
            this.walk.stopping = true;
            this.walk.then = 'ponder';
          }
        }
        if (this.advance(dt)) this.arrive();
        break;
      }
      case 'halt': {
        // He stands and looks at the lamp that has come back on, then goes back to his seat.
        this.look.to = lookLamp;
        this.look.much = 1;
        if (!lampOn && run) this.go('ponder', 0.2);
        else if (this.t > 1.3) this.back();
        break;
      }
      case 'ponder': {
        // On his feet, the lamp out again: he looks round at it over his shoulder, and then goes to it.
        this.look.to = lookLamp;
        this.look.much = 1;
        once('hm', () => {
          say(this.anger >= ENOUGH ? 'grunt' : 'sigh', 0.6, 0.25);
          this.hooks.caption?.(Man.KICKS && this.anger >= ENOUGH ? 'Jo has had enough of that lamp.' : 'Again? Jo turns back to the lamp.');
        });
        if (lampOn && this.restored) {
          this.restored = false;
          this.go('halt', 0.2);
        } else if (this.t > Math.min(this.wait, 1.6)) this.turnThen(() => this.toLamp(), Math.atan2(lamp.stand[0] - this.root.x, lamp.stand[1] - this.root.z));
        break;
      }
      case 'defy': {
        this.standOff(dt, world.her);
        break;
      }
      case 'door': {
        const t = this.t;
        // Two failed pulls, a glance over his shoulder, then the latch gives.
        const pull = (at) => smooth(t, at - 0.12, at) * (1 - smooth(t, at, at + 0.24));
        const effort = pull(0.68) + pull(1.38) + pull(4.12);
        const glance = smooth(t, 1.72, 2.12) * (1 - smooth(t, 2.92, 3.32));
        this.pull=effort;
        this.doorOpen = smooth(t, 4.12, 4.67);
        this.grip = smooth(t,.28,.5)*(1-.24*glance)*(1-smooth(t,4.13,4.38));
        this.reachSide='r';
        this.reachTo = latch(Math.min(.08,this.doorOpen),effort);
        this.reach = smooth(t, 0, 0.46) * (1 - 0.08 * glance) * (1 - smooth(t, 4.2, 4.65));
        this.look.to = glance > 0.35 ? (this.memory.sight?.at ?? this.fright.at) : this.reachTo;
        this.look.much = 1;
        this.look.body = 0.45;
        for (const at of [0.68, 1.38]) if (t >= at) once('pull' + at, () => {
          say('click', 0.68);
          this.hooks.stuck?.();
          this.hooks.caption?.('The door is stuck. Jo pulls at the handle.');
        });
        if (t >= 4.12) once('open', () => say('door_creak_short', 0.64));
        if (this.doorOpen >= 1) {
          // Run through the doorway without braking or turning at the sill.
          const dx=EXIT_EDGE-this.root.x, dz=1.51-this.root.z;
          this.walk = { way: [[EXIT_EDGE+2*dx, 1.51+2*dz]], speed: 0, dist: 0, then: 'gone', face: null, stopping: false, haste: 1.35 };
          this.go('walk', 0.22);
        }
        break;
      }
      case 'radio': {
        // If the player silences it early he finds the set already off.
        this.look.to = DIAL;
        this.look.much = 1;
        this.reachTo = KNOB;
        if (world.radio || this.sounded.switch) {
          this.reach = smooth(this.t, 0.22, 0.75) * (1 - smooth(this.t, 1.0, 1.5));
          if (this.t >= 0.82) once('switch', () => this.hooks.radio?.());
        } else this.reach = Math.max(0, this.reach - dt * 4);
        if (this.t >= 1.85) {
          if (!lampOn && !this.broken) this.go('ponder', 0.25);
          else this.back();
        }
        break;
      }
      case 'reach': {
        // His arm goes up to the switch under the shade; a click; the lamp is on; his arm comes down.
        this.look.to = lamp.switch;
        this.look.much = 1;
        const quick = 1 + 0.25 * Math.max(0, this.anger - 1);
        const t = this.t * quick;
        this.reachTo = lamp.switch;
        this.reach = t < 0.75 ? smooth(t, 0.12, 0.62) : 1 - smooth(t, 0.9, 1.45);
        if (t > 0.72) {
          once('click', () => {
            this.lampWas = true;
            this.restored = false;
            this.hooks.lamp?.(true);
          });
        }
        if (t > 1.5) {
          this.reach = 0;
          this.back();
        }
        break;
      }
      case 'kick': {
        const c = this.clips.kick;
        this.clipT += dt * 1.08;
        this.look.to = lamp.foot;
        this.look.much = 0.7;
        const meets = this.kickPlan.t;
        if (this.clipT > meets - 0.45) once('effort', () => say('grunt', 0.55));
        if (this.clipT > meets - 0.03) {
          once('kick', () => {
            this.broken = true;
            this.hooks.kick?.();
          });
        }
        if (this.clipT >= (c.frames - 1) / c.fps) {
          const e = this.clipEnd('kick');
          this.rebase(e.x, e.z, e.yaw);
          this.go('fume', 0.3);
        }
        break;
      }
      case 'fume': {
        const [dx, dz] = this.hooks.falls ?? Man.LAMP_FALLS;
        this.look.to = [lamp.foot[0] + dx, 0.3, lamp.foot[2] + dz];
        this.look.much = 1;
        once('rage', () => say('rage', 0.55, 0.15));
        if (this.t > 1.5) this.back();
        break;
      }
      case 'sitdown': {
        const c = this.clips.rise;
        this.clipT += dt * 0.95;
        this.look.to = null;
        const all = (c.frames - 1) / c.fps;
        // (the last of the way to exactly where his seat is, while he lowers himself)
        const k = smooth(this.clipT / all, 0, 0.45);
        if (this.sitFrom) {
          this.root.x = this.sitFrom.x + (this.seat.x - this.sitFrom.x) * k;
          this.root.z = this.sitFrom.z + (this.seat.z - this.sitFrom.z) * k;
          this.root.yaw = this.sitFrom.yaw + angleTo(this.sitFrom.yaw, this.seat.yaw) * k;
        }
        if (this.clipT > all - 0.55) once('couch', () => say('couch_sit', 0.45));
        if (this.clipT >= all) {
          this.root = { ...this.seat };
          this.sitFrom = null;
          this.go('sit', 0.35);
        }
        break;
      }
      case 'heard': {
        // On the couch, a scream behind him: he stares at where it came from, then looks round, then back to his
        // programme. 'shrink': part of the way into his start, pulled back into the couch, held, and let go.
        const A = this.alarm;
        if (A?.way === 'shrink') this.clipT = Math.min(this.clipT + dt * 1.15, A.hold * ((this.clips.recoil.frames - 1) / this.clips.recoil.fps));
        if (this.alarmLook(dt)) {
          if (A?.way === 'radio' && world.radio) {
            this.go('rise', 0.2);
            say('couch', 0.4, 0.1);
          } else if (A?.way === 'stand') {
            // (he gets up to see)
            A.beats = this.lookRound(A.at, 0.9 + Math.random() * 0.9);
            A.i = 0;
            A.t = 0;
            this.go('rise', 0.2);
            say('couch', 0.4, 0.1);
          } else if (this.alert) {
            this.alarm = null;
            this.go('rise', .22);
            say('couch', .4, .1);
          } else {
            this.calmLine(A);
            this.alarm = null;
            this.go('sit', A?.way === 'shrink' ? 0.9 : 0.5);
          }
        }
        break;
      }
      case 'listen': {
        // On his feet, a scream: he comes round toward it (part of the way, or all of it), looks, looks round, and
        // goes back to what he was about: the lamp, if it is still out; else his seat.
        const A = this.alarm;
        if (A) {
          // (the way he ends up facing is fixed once: that share of the turn to the sound)
          A.face ??= this.root.yaw + angleTo(this.root.yaw, Math.atan2(A.at[0] - this.root.x, A.at[2] - this.root.z)) * A.turn;
          const off = angleTo(this.root.yaw, A.face);
          if (Math.abs(off) > 0.02) this.steerBy(off,dt,3.2);
        }
        if (this.pendingReveal || (this.alert && this.t>.98) || this.alarmLook(dt)) {
          this.alarm = null;
          if (this.pendingReveal || guarding) this.go('watch');
          else if (!lampOn && !this.broken && run) this.go('ponder', 0.25);
          else {
            this.calmLine(A);
            this.back();
          }
        }
        break;
      }
      case 'recoil': {
        const c = this.clips.recoil;
        this.clipT += dt;
        this.look.to = this.fright.at;
        this.look.much = 1;
        if (this.clipT >= (c.frames - 1) / c.fps) {
          this.go('rise', 0.23);
          say('couch', 0.45, 0.05);
        }
        break;
      }
      case 'scared': {
        const c = this.clips.scared;
        this.clipT += dt * 1.1;
        this.look.to = this.fright.at;
        this.look.much = 1;
        // (his body comes round to her as he starts: his feet step to keep under him)
        const want = Math.atan2(this.fright.at[0] - this.root.x, this.fright.at[2] - this.root.z);
        if (this.clipT < 0.45) this.steerBy(angleTo(this.root.yaw, want),dt,3);
        if (this.clipT >= Math.min((c.frames - 1) / c.fps, 1.25)) {
          const e = this.clipEnd('scared');
          const enter=this.hasProp && {origin:this.propOrigin,angle:this.propAngle};
          this.rebase(e.x, e.z, e.yaw);
          this.flee();
          if (enter && this.defiance) this.defiance.enter=enter;
        }
        break;
      }
      default:
        break;
    }
    if (this.gone) return;
    if (this.hasProp && this.defiance?.wind==null) this.grip=1;
    this.life(dt);
    this.guardWeight+=clamp((guarding && (this.state==='watch' || this.walk?.then==='watch' ||
      this.state==='rise' && this.clipT>.75) ? 1 : 0)-this.guardWeight,-dt*4,dt*3);
    this.trackBook();
    this.pose(dt);
    if (this.state==='walk' && this.walk?.then==='gone' && this.pastJamb()) this.arrive();
  }

  // Screen-right is +x in the cutaway. Leave 5 cm around each joint,
  // and test the actual socks against the jamb after foot planting.
  pastJamb() {
    for (const p of this.wp) if (p[0] < EXIT_EDGE+.05) return false;
    for (const leg of this.legs) {
      if (!leg.samples) continue;
      for (const p of leg.samples) {
        const [x,y,z,w]=this.wr[p.n];
        const offset=(1-2*(y*y+z*z))*p.x+2*(x*y-z*w)*p.y+2*(x*z+y*w)*p.z;
        if (this.wp[p.n][0]+offset < EXIT_EDGE) return false;
      }
    }
    return true;
  }

  /** She is there, where he can see her. */
  startle(her) {
    if (this.dead || this.fright) return;
    // Keep an early reveal through the return to the couch, including a
    // one-frame scare. Successive sightings do not restart the pickup.
    if (this.hooks.game && (!this.hasProp || this.state==='pickup')) {
      this.pendingReveal ??= {x:her.x, z:her.z, at:[her.x,1.45,her.z]};
      return;
    }
    if (this.state === 'kick') {
      // The kick travels almost a metre away from its starting mark.
      const hips = this.wp[this.pelvis];
      this.rebase(hips[0], hips[2], this.root.yaw);
    }
    this.fright = { at: [her.x, 1.45, her.z] };
    this.remember('sight', this.fright.at);
    this.reach = 0;
    // (pulled back into the couch at a scream already: his start goes on from there)
    const shrunk = this.state === 'heard' && this.alarm?.way === 'shrink' ? this.clipT : 0;
    this.alarm = null;
    this.hooks.caption?.('Jo has seen her.');
    this.voice?.stop?.();
    this.voice=this.hooks.sound?.('grunt',.65);
    this.hooks.line?.('jo_out');
    this.hooks.flinch?.();
    if (this.state === 'sit' || this.state === 'wonder' || this.state === 'heard') {
      this.go('recoil', 0.12);
      this.clipT = shrunk;
    } else if (this.state === 'rise' || this.state === 'recoil') {
      // (he goes on getting up, faster)
    } else if (this.state === 'sitdown') {
      // (he was lowering himself: he comes up again from where he had got to)
      const c = this.clips.rise;
      const at = (c.frames - 1) / c.fps - this.clipT;
      this.root = { ...this.seat };
      this.sitFrom = null;
      this.go('rise', 0.15);
      this.clipT = Math.max(0, at);
    } else {
      this.walk = null;
      this.go('scared', 0.26);
    }
  }
  /**
   * A scream he hears without seeing her face (main.js: the Scare pad with her out of his sight, or at the glass,
   * which is behind him). `from`: { x, z, y } where it came from. He jolts, turns to it and stares, and looks round
   * the room, uneasy: on the couch he stays sat ('stare'), pulls back into it ('shrink') or gets up ('stand'); on
   * his feet he stops and comes round to it ('listen'). Never the way he took the one before. If he sees her while
   * he looks, that is `startle`, from the sight check in `step`. True if he took it (not gone, not in a fright).
   * `soft`: her face for one frame on the television (main.js, the TV pad): a double take, not a scream. A small
   * jolt and a catch of breath; seated he stares at the screen and looks round ('stare'), on his feet he stops and
   * looks ('listen'). Counted in `tvN`, not `heardN` (the meter's bump for it is main.js's).
   */
  hear(from, soft = false) {
    if (!this.ready || this.gone || this.fright || this.dead || this.state==='pickup' || this.pendingReveal) return false;
    const at = [from.x, from.y ?? 1.35, from.z];
    const rnd = (a, b) => a + Math.random() * (b - a);
    if (soft) this.tvN = (this.tvN ?? 0) + 1;
    else {
      this.heardN = (this.heardN ?? 0) + 1;
      this.heardAt = typeof performance !== 'undefined' ? performance.now() : 0;
    }
    // (the jolt: how hard, and which shoulder comes up first)
    const familiar = this.remember(soft ? 'tv' : 'scream', at).repeats;
    const surprise = 1 / (1 + familiar * (soft ? .5 : .16));
    this.jolt = { t: 0, size: surprise * (soft ? rnd(0.3, 0.5) : rnd(0.75, 1.25)), side: Math.random() < 0.5 ? -1 : 1, shudder: rnd(30, 44) };
    this.hooks.flinch?.();
    this.voice = this.hooks.sound?.('gasp', surprise * (soft ? rnd(0.14, 0.24) : rnd(0.36, 0.56)), rnd(0.02, 0.09));
    const seatedNow = this.state === 'sit' || this.state === 'wonder' || this.state === 'heard';
    let way = 'listen';
    if (this.state === 'kick') {
      // (in the kick he cannot stop: the jolt, and the kick goes on)
      return true;
    }
    if (seatedNow && soft) way = 'stare';
    else if (seatedNow) {
      const ways = ['stare', 'shrink', 'stand'].filter((w) => w !== Man.lastHeard);
      way = ways[Math.floor(Math.random() * ways.length)];
    }
    if (!soft) Man.lastHeard = way;
    this.alarm = { at, way, beats: [], i: 0, t: 0, n: this.heardN ?? 0, soft, turn: soft ? rnd(0.2, 0.45) : rnd(0.45, 1), hold: rnd(0.38, 0.62), sigh: Math.random() < 0.5 };
    const A = this.alarm;
    // what he looks at, and how long: first the sound, then about the room (the screen: a short stare)
    if (way === 'stand') A.beats = [{ to: at, for: rnd(0.45, 0.9), over: 1.8, body: 0.5 }];
    else A.beats = this.lookRound(at, soft ? rnd(0.5, 0.9) : way === 'listen' ? rnd(1.0, 1.7) : rnd(1.3, 2.4));
    if (soft && familiar) A.beats = [{to: at, for: .62, over: 1, body:.15}];
    this.reach = 0;
    if (seatedNow) {
      const clip = this.state === 'heard' ? this.clipT : 0;
      this.go('heard', way === 'shrink' ? 0.1 : 0.2);
      this.clipT = way === 'shrink' ? Math.min(clip, 0.2) : 0;
    } else if (this.state === 'rise') {
      // (he was getting up already: he goes on, and stands and looks)
      A.way = 'stand';
      A.beats = [];
    } else if (this.state === 'sitdown') {
      // (he was lowering himself: up again from where he had got to)
      const c = this.clips.rise;
      const back = (c.frames - 1) / c.fps - this.clipT;
      this.root = { ...this.seat };
      this.sitFrom = null;
      this.go('rise', 0.15);
      this.clipT = Math.max(0, back);
      A.way = 'stand';
      A.beats = [];
    } else {
      this.walk = null;
      this.next = null;
      this.go('listen', 0.22);
    }
    return true;
  }
  /**
   * Her voice (the Voice pad), heard (docs/proof/voice/PLAN.md). Quiet: no jolt, no gasp. Each one he takes is a
   * step up a ladder: the 1st, he stops and listens, and mutes the television; the 2nd, "Hello?", and he turns to
   * it; the 3rd, he stands, "Who’s there?"; after that he is shaken, talks to himself, and may bolt, the likelier the more
   * frightened he is (`hooks.distress`, the meter's). One less than `Man.VOICE_GAP` s after the last he took is no
   * new step. `from`: { x, z, y }, where she is. Gives back the step he took (1, 2, ...), or 0.
   */
  hearVoice(from) {
    if (!this.ready || this.gone || this.fright || this.dead || this.state === 'kick' || this.state==='pickup' || this.pendingReveal) return 0;
    const now = performance.now();
    if (!this.hooks.game && now - (this.voiceAt ?? -1e9) < Man.VOICE_GAP * 1000) return 0;
    this.voiceAt = now;
    this.voiceN = (this.voiceN ?? 0) + 1;
    const n = (this.voiceStep = (this.voiceStep ?? 0) + 1);
    const rnd = (a, b) => a + Math.random() * (b - a);
    const at = [from.x, from.y ?? 1.4, from.z];
    const prior = this.memory.voice;
    const voice = this.remember('voice', at);
    const distress = this.hooks.distress?.() ?? 0;
    const seatedNow = this.state === 'sit' || this.state === 'wonder' || this.state === 'heard';
    const note = { n, at: Math.round(now), state: this.state, way: null, line: null, bolt: false, distress: Math.round(distress * 1000) / 1000 };
    (this.heardVoice ??= []).push(note);
    this.tvHushed = true;
    this.hooks.tv?.(true);
    // (from the 4th, he may bolt)
    if (!this.hooks.game && n >= 4 && Math.random() < clamp(0.15 + (0.6 * (distress - 0.35)) / 0.35 + 0.1 * (n - 4), 0, 0.85)) {
      note.bolt = true;
      note.line = 'jo_bolt';
      this.bolt(at);
      return n;
    }
    if (!this.hooks.game) note.line = n === 2 ? (Math.random() < 0.5 ? 'jo_hello' : 'jo_hello_b') : n === 3 ? this.shakenLine(['jo_whos']) : n >= 4 ? this.shakenLine() : null;
    if (note.line) this.voice = this.hooks.sound?.(note.line, 0.6, rnd(0.2, 0.45));
    // how he takes it: seated, he stares (1st, 2nd), stands (3rd), either after that; on his feet, he listens
    let way = 'listen';
    if (seatedNow) way = n === 3 ? 'stand' : n < 3 ? 'stare' : Math.random() < 0.5 ? 'stand' : 'stare';
    note.way = way;
    this.alarm = { at, way, beats: [], i: 0, t: 0, n: this.heardN ?? 0, voice: n, turn: n === 1 ? rnd(0.3, 0.6) : rnd(0.65, 1), hold: 0, sigh: false };
    const A = this.alarm;
    if (way === 'stand') A.beats = [{ to: at, for: rnd(0.45, 0.9), over: 1.8, body: 0.5 }];
    else A.beats = this.lookRound(at, n === 1 ? rnd(1.3, 2.4) : n === 2 ? rnd(1.4, 2.2) : rnd(2, 3));
    // Two whispers in different places: check the old source, then
    // confirm the new one. Repeated whispers keep his eyes on one spot.
    if (prior && !voice.repeats && this.elapsed - prior.time < 24) {
      A.beats.splice(1, 2, {to:prior.at,for:.74,over:1.35,body:.38}, {to:at,for:.88,over:1.4,body:.45});
    } else if (voice.repeats) A.beats[0].for += .42;
    // (the first: his head goes to it, hardly his body; from the second his body comes round too)
    if (n === 1) for (const b of A.beats) b.body = Math.min(b.body, 0.15);
    this.reach = 0;
    if (seatedNow) {
      this.go('heard', 0.3);
      this.clipT = 0;
    } else if (this.state === 'rise') {
      A.way = 'stand';
      A.beats = [];
    } else if (this.state === 'sitdown') {
      const c = this.clips.rise;
      const back = (c.frames - 1) / c.fps - this.clipT;
      this.root = { ...this.seat };
      this.sitFrom = null;
      this.go('rise', 0.15);
      this.clipT = Math.max(0, back);
      A.way = 'stand';
      A.beats = [];
    } else {
      this.walk = null;
      this.next = null;
      this.go('listen', 0.25);
    }
    return n;
  }
  /** He bolts at her voice: out of the room without having seen her, with a shout and the panic under it. */
  bolt(at) {
    if (this.dead) return;
    this.fright = { at, bolt: true };
    this.alarm = null;
    this.reach = 0;
    this.hooks.flinch?.();
    this.voice = this.hooks.sound?.('jo_bolt_run', 1, 0.05);
    if (this.state === 'sit' || this.state === 'wonder' || this.state === 'heard') this.go('rise', 0.15);
    else if (this.state === 'rise') {
      // (he goes on getting up, faster, and out)
    } else if (this.state === 'sitdown') {
      const c = this.clips.rise;
      const back = (c.frames - 1) / c.fps - this.clipT;
      this.root = { ...this.seat };
      this.sitFrom = null;
      this.go('rise', 0.15);
      this.clipT = Math.max(0, back);
    } else {
      this.walk = null;
      this.next = null;
      this.flee();
    }
  }
  /** Is he shaken by her voice (heard twice, or the meter's distress past `shaken`)? Then his words change. */
  shaken() {
    return (this.voiceStep ?? 0) >= 2 || (this.hooks.distress?.() ?? 0) >= 0.35;
  }
  /** One of his shaken lines, not one of the last two he said. */
  shakenLine(from) {
    // At the door or in panic he no longer tries to explain it away.
    from ??= (this.hooks.distress?.() ?? 0) >= 0.35
      ? ['jo_whos', 'jo_stop', 'jo_no'] : ['jo_okay', 'jo_house', 'jo_whos', 'jo_stop'];
    const last = (this.lastLines ??= []);
    const pool = from.filter((l) => !last.includes(l));
    const list = pool.length ? pool : from;
    const line = list[Math.floor(Math.random() * list.length)];
    last.push(line);
    if (last.length > 2) last.shift();
    return line;
  }
  /** A look-round over: a sigh (as before), or, uneasy, a word to himself ("Okay...", "It's just the house"). */
  calmLine(A) {
    const fear = this.hooks.distress?.() ?? 0;
    if (fear >= 0.35) return null;
    if (fear >= 0.2 && Math.random() < 1 / 3) {
      const quiet = ['jo_okay', 'jo_house'].filter(name => !this.lastLines?.includes(name));
      if (quiet.length) return this.hooks.sound?.(this.shakenLine(quiet), 0.55, 0.15);
    }
    if (A?.sigh) return this.hooks.sound?.('sigh', 0.4, 0.1);
    return null;
  }
  /** Where his eyes go after a sound: `at` for `stare` seconds, then two or three places about the room, and maybe back to it. */
  lookRound(at, stare) {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const h = this.head ?? [this.root.x, 1.2, this.root.z];
    const toward = Math.atan2(at[0] - h[0], at[2] - h[2]);
    const beats = [{ to: at, for: stare, over: 1.8, body: 0.5 }];
    let side = Math.random() < 0.5 ? -1 : 1;
    const n = Math.random() < 0.5 ? 2 : 3;
    for (let i = 0; i < n; i++) {
      // (away from the sound, one side and then the other: the corners, the door, the dark over the couch)
      const a = toward + side * rnd(0.7, 2.0);
      const d = rnd(1.6, 3.0);
      beats.push({ to: [h[0] + Math.sin(a) * d, rnd(0.7, 2.3), h[2] + Math.cos(a) * d], for: rnd(0.5, 1.15), over: 1.5, body: 0.35 });
      side = -side;
    }
    if (Math.random() < 0.55) beats.push({ to: at, for: rnd(0.5, 1.0), over: 1.8, body: 0.45 });
    return beats;
  }
  /** The look of the beat he is on; true when the last is over. */
  alarmLook(dt) {
    const A = this.alarm;
    if (!A) return true;
    A.t += dt;
    while (A.i < A.beats.length && A.t >= A.beats[A.i].for) {
      A.t -= A.beats[A.i].for;
      A.i++;
    }
    const b = A.beats[A.i];
    if (!b) return true;
    this.look.to = b.to;
    this.look.much = 1;
    this.look.over = b.over;
    this.look.body = b.body;
    return false;
  }
  // The confrontation clock keeps running while he searches. A new
  // appearance gives him a direction, but the light waits for the turn.
  standOff(dt, her) {
    const f=this.defiance, game=this.hooks.game, t=this.t;
    const visible=!!her?.shown && her.present!==false;
    if(t>=5 && !f.pleaded) {
      f.pleaded=true;
      this.hooks.line?.('jo_away');
    }
    if(f.wind===null && (t>=standoff.timeout || (t>=6 && game.broken))) {
      f.wind=t;
      this.hooks.caption?.('Jo gives up. He’s heading for the door.');
    }
    const winding=f.wind!==null;
    const wind=winding?t-f.wind:0;
    let at;
    if(visible && !winding) {
      at=[her.x,her.y??1.32,her.z];
      f.search=null;
    } else {
      // The scan starts from his last facing, independent of any hidden
      // movement. Lead with the eyes, then lower the empty beam hand.
      f.search??={yaw:this.root.yaw,since:t};
      const u=t-f.search.since;
      const sweep=f.search.yaw+Math.sin(u*2.7)*1.44*smooth(u,.12,.75);
      at=[this.root.x+2*Math.sin(sweep),1.26+.2*Math.sin(3*u),this.root.z+2*Math.cos(sweep)];
    }
    const yaw=Math.atan2(at[0]-this.root.x,at[2]-this.root.z);
    const turn=angleTo(this.root.yaw,yaw);
    const speed=visible?4.4:1.75;
    if(!winding)this.steerBy(turn,dt,speed);
    const aligned=visible && !winding && Math.abs(angleTo(this.root.yaw,yaw))<(f.beam ? .45 : .16);
    f.focus=aligned?f.focus+dt:0;
    if(t>=.8 && aligned && f.focus>=.10) {
      if(!f.beam)f.litAt=this.elapsed;
      f.beam=at;
    } else f.beam=null;
    this.look.to=at;
    this.look.much=.88;
    this.reachSide='r';
    const swing=smooth(wind,0,.26)-smooth(wind,.26,.45);
    f.lower+=((visible?0:1)-f.lower)*(1-Math.exp(-dt*9));
    const arm=.7-.17*f.lower-.57*swing;
    const h=1.27+.014*Math.sin(t*7)-.29*f.lower+.52*swing;
    const x=Math.sin(this.root.yaw),z=Math.cos(this.root.yaw);
    this.reachTo=[this.root.x+arm*x-.16*z,h,this.root.z+arm*z+.16*x];
    this.reach=smooth(t,.14,.8)*(1-smooth(wind,.47,.77));
    this.grip=1-smooth(wind,.35,.45);
    if(wind>.44 && !f.cast) {
      const last=this.memory.sight.at;
      f.cast={time:this.elapsed,origin:this.propOrigin,angle:this.propAngle,end:[last[0],.066,last[2]]};
      this.hooks.sound?.('grunt',.56);
    }
    if(wind>standoff.surrender) {
      game.fighting=false;
      game.fleeing=true;
      this.hooks.sound?.('crash',.32);
      this.reach=0;
      this.flee();
    }
  }

  /** The outside door is shut. He must stop on the room side and work the latch. */
  flee() {
    const game=this.hooks.game;
    if(game && !game.fleeing) {
      this.go('defy',.29);
      this.defiance={start:this.elapsed,beam:null,focus:0,lower:0,search:null,wind:null,cast:null};
      game.fighting=true;
      this.hooks.caption?.('Jo gives up in 20 seconds. Three book hits and two scares speed it up.');
      return;
    }
    this.anger = Math.max(this.anger, 3);
    this.voice=this.hooks.sound?.('jo_fright',1);
    this.walkTo(4.52+DOOR_SHIFT, 1.26, 'door', Math.PI*.49);
    this.walk.haste = 1.35;
  }
  /** Back to the couch: round on the spot first, if it is behind him. */
  back() {
    const u = this.up;
    this.reach = 0;
    if (this.alert) return this.go('watch');
    if (Math.hypot(u.x-this.root.x, u.z-this.root.z) < .1) return this.toCouch();
    this.turnThen(() => this.toCouch(), Math.atan2(u.x - this.root.x, u.z - this.root.z));
  }
  fetchProp() {
    // The side table occupies the old approach. Come to the front of
    // the right cushion from the aisle and turn to face the sofa.
    const x=2.94,z=2.22,face=Math.atan2(CUSHION[0]-x,CUSHION[2]-z);
    if (Math.hypot(this.root.x-x,this.root.z-z)<.07) {
      this.next = {state:'pickup',face};
      this.go('settle',.26);
    } else this.walkTo(x,z,'pickup',face);
  }
  // Step out from behind the couch once, then face the last approach.
  // Keep the planted turn bounded and hold his base during a parry.
  watchBooks(dt) {
    if (this.root.x < 3.32 || this.root.z < 1.20) {
      this.paces++;
      this.walkTo(3.54,1.96,'watch');
      return;
    }
    const at=this.bookSource ?? DIAL;
    // Glance down at a lifting book, then look back up for the next one.
    const lifted=smooth(this.elapsed-this.incomingAt,.38,.90);
    this.look.to=[at[0],at[1]+(1.34-at[1])*lifted,at[2]];
    this.look.much=1;
    this.look.body=.36;
    const yaw=Math.atan2(at[0]-this.root.x,at[2]-this.root.z);
    if(!this.response || this.response.weight<.12)
      this.steerBy(angleTo(this.root.yaw,yaw)*.6,dt,3.4);
  }
  // Follow the last disturbance, then check the way out and the space
  // behind the couch. Eyes lead the shoulders and feet; an unseen ghost
  // is never a target. New sights and sounds still interrupt this state.
  keepWatch(dt) {
    const w = this.watch;
    if (this.t > (this.paces ? 1.65 : .46)) {
      // Pace the open aisle beside the couch. Walking uses the same floor
      // navigation and planted feet as an investigation.
      const outward = this.root.z > 2.26;
      this.paces++;
      this.walkTo(outward ? 3.64 : 4.10, outward ? 1.54 : 2.96, 'watch');
      return;
    }
    if (this.t >= w.next) {
      const source = this.idle.check?.at ?? this.live.meta.tv.at;
      const door = [4.52+DOOR_SHIFT,1.35,1.26];
      const corner = [this.root.x>2.3 ? .65 : 3.95,1.52,3.8];
      const other = this.memory.voice?.at ?? DIAL;
      const choices = [source,door,corner,other,this.lamp.bulb,corner,door];
      do {
        w.target = choices[this.watchBeat++ % choices.length];
      } while (w.target === this.look.to || Math.hypot(w.target[0]-this.root.x,w.target[2]-this.root.z)<.35);
      w.next = this.t + 1.65 + .5*Math.sin(this.watchBeat*2.7);
      w.turnAt = this.t + .24;
    }
    this.look.to = w.target;
    this.look.much = 1;
    this.look.body = .38;
    if (this.t > w.turnAt) {
      const yaw = Math.atan2(w.target[0]-this.root.x,w.target[2]-this.root.z);
      const delta = angleTo(this.root.yaw,yaw);
      const step = Math.sign(delta)*Math.max(0,Math.abs(delta)-.46);
      this.steerBy(step*.4,dt,2);
    }
  }
  // The old capture always turned the same way, even with a shorter
  // route over the other shoulder. Use the same stepping turn at the
  // wall, in open space and when reversing a walk.
  turnThen(then, toYaw) {
    if (Math.abs(angleTo(this.root.yaw,toYaw)) < 1.05) return then();
    this.next={then,face:toYaw};
    this.go('settle',.22);
  }
  planPivot(delta) {
    const size=Math.abs(delta);
    const steps=size<.32 ? 0 : size<1.6 ? 2 : size<2.55 ? 3 : 4;
    const duration=(.25+size*.355)*(this.fright ? .75 : 1);
    const start=this.root.yaw;
    const feet=this.legs.map(leg=>[...this.wp[leg.foot]]);
    return {start,delta,duration,steps,feet,phase:0,shift:0};
  }
  get pivot(){
    return this.state==='settle'?this.next.pivot:this.state==='walk'?this.walk?.pivot:null;
  }
  // Lead with a glance, unload the inside foot, then trade support.
  // On large reversals the middle step takes him through profile.
  pivotPhase(plan){
    const u=clamp(this.t/plan.duration,0,1);
    const t=clamp((u-.085)/.88,0,1);
    const ease=t<.22 ? t*t/.3432 : t>.78 ? 1-(1-t)*(1-t)/.3432 : (t-.11)/.78;
    this.root.yaw=plan.start+plan.delta*ease;
    const phase=t*plan.steps;
    plan.phase=phase;
    const lead=plan.delta>0 ? 1:-1;
    plan.shift=-lead*Math.sin(Math.PI*phase);
    return u;
  }
  // Angular acceleration keeps a new observation or waypoint from
  // reversing his momentum in a single frame.
  steerBy(delta,dt,speed){
    if(dt<=0)return 0;
    const aim=clamp(delta*10,-speed,speed);
    this.steering+=clamp(aim-this.steering,-dt*speed*8,dt*speed*8);
    const travel=this.steering*dt;
    const step=travel*delta>=0 && Math.abs(travel)>Math.abs(delta)?delta:travel;
    this.root.yaw+=step;
    return step;
  }
  /** World position at the end of a one-off capture. */
  clipEnd(name) {
    const p=this.wp[this.pelvis];
    return {x:p[0],z:p[2],yaw:this.root.yaw+this.clips[name].end.yaw};
  }
  /** He is henceforth reckoned from here: where his feet are under him, and the way he faces. */
  rebase(x, z, yaw) {
    this.root.x = x;
    this.root.z = z;
    this.root.yaw = yaw;
    this.root.y = this.seat.y;
  }

  /** A step along his way. True when he is there (and has stopped, if he was to stop). */
  advance(dt) {
    const W = this.walk;
    const c = this.clips.walk;
    const haste = W.haste ?? HASTE[Math.min(this.anger, HASTE.length - 1)];
    // (a rebuilt Jo walks at his walk's own pace times the same haste, and runs from her at his run's)
    const run = W.haste && this.clips.run;
    const top = run ? this.clips.run.speed * (this.meta.runPace ?? Man.RUN_PACE) : this.clips.run ? Math.min(c.speed * haste * Man.WALK_PACE, c.speed * Man.WALK_MOST) : c.speed * haste;
    let [tx, tz] = W.way[0];
    let dx = tx - this.root.x;
    let dz = tz - this.root.z;
    let far = Math.hypot(dx, dz);
    // (he makes for a point of his way a hand's breadth on: farther on, he cut the corners of the furniture)
    while (W.way.length > 1 && far < 0.16) {
      W.way.shift();
      [tx, tz] = W.way[0];
      dx = tx - this.root.x;
      dz = tz - this.root.z;
      far = Math.hypot(dx, dz);
    }
    const last = W.way.length === 1;
    // (he slows into the place he is going to, and for a tight corner)
    const want = Math.atan2(dx, dz);
    const off = angleTo(this.root.yaw, want);
    if(W.pivot){
      if(this.pivotPhase(W.pivot)<1)return false;
      W.pivot=null;
      return false;
    }
    // (running, he turns before he gets up speed: at a run's pace the same turn would swing him wide, off the floor)
    let goal = top * (W.stopping ? 0 : 1) * (run ? clamp(1.25 - Math.abs(off) * Man.RUN_TURN, 0.25, 1) : clamp(1.25 - Math.abs(off) * 0.7, 0.35, 1));
    if (last && W.then !== 'gone') goal = Math.min(goal, Math.max(0.25, far * 2.6));
    W.speed += clamp(goal - W.speed, -dt * 3.2, dt * (run && Math.abs(off) < 0.35 ? Man.RUN_PUSH : 2.6));
    // A close waypoint can be inside his turning circle. Turn in place
    // when it is behind him and shorten the stride as he comes around.
    const turn=this.steerBy(off,dt,3.4);
    const facing = Math.max(0, Math.cos(off - turn));
    const move = Math.min(far, W.speed * dt * facing);
    W.pace = dt > 0 ? move / dt : 0;
    this.root.x += Math.sin(this.root.yaw) * move;
    this.root.z += Math.cos(this.root.yaw) * move;
    W.dist += move;
    if (W.stopping) return W.speed < 0.06;
    if (last && far < 0.07 + move) return true;
    return false;
  }
  arrive() {
    const W = this.walk;
    const then = W.then;
    if (then === 'gone') {
      // (out of the door: nothing more is asked of him until the run starts over; his walk is kept as it was, so
      // that anything that still asks for his pose finds one)
      this.gone = true;
      this.voice?.fade?.(1.6); // (his voice recedes outside)
      this.hooks.escaped?.();
      return;
    }
    this.walk = null;
    if (then === 'reach' || then === 'kick' || then === 'radio' || then === 'door' || then === 'sitdown' || then === 'pickup') {
      this.next = { state: then, face: W.face };
      this.go('settle', 0.3);
      return;
    }
    this.go(then, 0.3);
  }

  // ---------------------------------------------------------------- his pose
  /** A clip's pose at a time: every bone's own turn, and how his hips are moved (in their rest's axes). */
  sample(name, t, loop = false) {
    const c = this.clips[name];
    const nb = this.nb;
    let f = t * c.fps;
    if (loop) f = ((f % c.frames) + c.frames) % c.frames;
    else f = clamp(f, 0, c.frames - 1);
    const i = Math.floor(f);
    const k = f - i;
    const a = (c.at + i) * nb * 4;
    const b = (c.at + (loop ? (i + 1) % c.frames : Math.min(c.frames - 1, i + 1))) * nb * 4;
    const Q = this.D.clip_q;
    const q = new Float32Array(nb * 4);
    for (let n = 0; n < nb; n++) {
      const o = n * 4;
      const s = Q[a + o] * Q[b + o] + Q[a + o + 1] * Q[b + o + 1] + Q[a + o + 2] * Q[b + o + 2] + Q[a + o + 3] * Q[b + o + 3] < 0 ? -1 : 1;
      let x = Q[a + o] + (Q[b + o] * s - Q[a + o]) * k;
      let y = Q[a + o + 1] + (Q[b + o + 1] * s - Q[a + o + 1]) * k;
      let z = Q[a + o + 2] + (Q[b + o + 2] * s - Q[a + o + 2]) * k;
      let w = Q[a + o + 3] + (Q[b + o + 3] * s - Q[a + o + 3]) * k;
      const l = Math.hypot(x, y, z, w) || 1;
      q[o] = x / l;
      q[o + 1] = y / l;
      q[o + 2] = z / l;
      q[o + 3] = w / l;
    }
    const P = this.D.clip_p;
    const pa = (c.at + i) * 3;
    const pb = (c.at + (loop ? (i + 1) % c.frames : Math.min(c.frames - 1, i + 1))) * 3;
    return { q, move: [P[pa] + (P[pb] - P[pa]) * k, P[pa + 1] + (P[pb + 1] - P[pa + 1]) * k, P[pa + 2] + (P[pb + 2] - P[pa + 2]) * k], frame: f };
  }
  /** Which of his feet a clip has on the floor at a frame (left, right). */
  downAt(name, frame) {
    const table = this.D[`${name}_down`];
    if (!table) return [true, true];
    const n = table.length / 2;
    const i = clamp(Math.round(frame), 0, n - 1) % n;
    return [table[i * 2] === 1, table[i * 2 + 1] === 1];
  }

  /** What he is doing, as a pose: bones' own turns, his hips' place and turn in the room, which feet are down. */
  target(dt) {
    const rootRot = qmul(qyaw(this.root.yaw), this.meta.root);
    const rootPos = [this.root.x, this.root.y, this.root.z];
    let s;
    let down = [true, true];
    // (standing: his idle, where his asset has one (Meshy's, jo-meshy.js), going on all the time; or the end of getting up)
    this.idleT = (this.idleT ?? 0) + dt;
    const stand = () => this.standPose();
    switch (this.state) {
      case 'sit':
      case 'wonder':
        this.sitT += dt*.35;
        s = this.sample('sit', this.sitT, true);
        break;
      case 'recoil':
        s = this.sample('recoil', this.clipT);
        break;
      case 'heard':
        // (stared or stood up from: seated as ever; pulled back: as far into his start as he has got)
        if (this.alarm?.way === 'shrink') s = this.sample('recoil', this.clipT);
        else {
          this.sitT += dt*.35;
          s = this.sample('sit', this.sitT, true);
        }
        break;
      case 'rise':
        s = this.sample('rise', this.clipT);
        if (this.clips.idle) this.riseArms(s);
        break;
      case 'sitdown': {
        const c = this.clips.rise;
        s = this.sample('rise', (c.frames - 1) / c.fps - this.clipT);
        break;
      }
      case 'walk': {
        if (this.clips.run) {
          ({ s, down } = this.striding());
          break;
        }
        const c = this.clips.walk;
        // (How far he has gone says where in his stride he is, evenly: a stride of the capture to a stride of
        // floor. Read off the capture's own table of how far its planted foot had gone, his stride stood still
        // wherever both feet were down and then leapt on by frames at once: his hips jumped two centimetres. The
        // foot that is down is held where it came down, below, so nothing is lost by the even reading.)
        const n = c.frames;
        const W = this.walk ?? { dist: 0, speed: 0 };
        const f = ((((W.dist / c.stride) % 1) + 1) % 1) * n;
        s = this.sample('walk', f / c.fps, true);
        down = this.downAt('walk', f);
        // (slow, he is nearly standing: the stride is taken out of him by how slow)
        const slow = 1 - smooth(W.speed, 0.0, 0.45);
        if (slow > 0.001) {
          const st = stand();
          for (let i = 0; i < s.q.length; i += 4) {
            const m = qmix([s.q[i], s.q[i + 1], s.q[i + 2], s.q[i + 3]], [st.q[i], st.q[i + 1], st.q[i + 2], st.q[i + 3]], slow);
            s.q.set(m, i);
          }
          s.move = mix3(s.move, this.standMove(), slow);
          if (slow > 0.6) down = [true, true];
        }
        break;
      }
      case 'kick':
        s = this.sample('kick', this.clipT);
        down = this.downAt('kick', s.frame);
        break;
      case 'scared':
        s = this.sample('scared', this.clipT);
        down = this.downAt('scared', s.frame);
        break;
      default:
        s = stand();
        s.move = this.standMove();
        break;
    }
    // (which clip this is, for the checks: `playing`)
    this.playing = this.state === 'walk' ? (this.running > 0.5 ? 'run' : (this.walk?.speed ?? 0) < 0.2 ? 'idle' : 'walk') : { sit: 'sit', wonder: 'sit', heard: this.alarm?.way === 'shrink' ? 'recoil' : 'sit', recoil: 'recoil', rise: 'rise', sitdown: 'rise', turn: 'turn', kick: 'kick', scared: 'scared', down: 'down' }[this.state] ?? (this.clips.idle ? 'idle' : 'stand');
    // his hips in the room
    const P = this.pelvis;
    let pr = rootRot;
    let pp = rootPos;
    const chain = [];
    for (let p = this.parents[P]; p >= 0; p = this.parents[p]) chain.unshift(p);
    for (const n of chain) {
      pp = add(pp, qrot(pr, this.restT[n]));
      pr = qmul(qmul(pr, this.restQ[n]), [s.q[n * 4], s.q[n * 4 + 1], s.q[n * 4 + 2], s.q[n * 4 + 3]]);
    }
    const base = qmul(pr, this.restQ[P]);
    let at = add(add(pp, qrot(pr, this.restT[P])), qrot(base, s.move));
    let rot = qmul(base, [s.q[P * 4], s.q[P * 4 + 1], s.q[P * 4 + 2], s.q[P * 4 + 3]]);
    const pivot=this.pivot;
    if(pivot?.steps){
      // A slight knee bend and side shift put his weight over the
      // supporting ankle. Never change his navigation coordinates.
      const shift=.033*pivot.shift;
      at[0]+=shift*Math.cos(this.root.yaw);
      at[2]-=shift*Math.sin(this.root.yaw);
      at[1]-=.028*Math.sin(Math.PI*clamp(this.t/pivot.duration,0,1));
    }
    if (this.state === 'kick' && this.kickAt?.glance) {
      // The captured stride carries on through the base. Draw the kicking leg back
      // into the aisle as it comes down, leaving the shade a clear path to the floor.
      const k = smooth(this.clipT - this.kickPlan.t, 0, .28);
      at[0] += .35 * k;
      at[2] += .34 * k;
    }
    // (down, Finish it: stood at his feet facing +x, then laid back about them, up to -x, his face to the ceiling,
    // his back on the boards: `fell`)
    if (this.state === 'down') {
      const L = qaxis([0, 0, 1], Math.PI / 2);
      at = add(add(rootPos, qrot(L, sub(at, rootPos))), [0, Man.DOWN_LIFT, 0]);
      rot = qmul(L, rot);
    }
    // Take up the difference in sole height with the pelvis before
    // solving the knees. Ease back to the authored couch and fall poses.
    const mobile = this.playing === 'idle' || this.state === 'walk' || this.state === 'turn';
    // Give the knee just enough travel to hold the support foot through
    // mid-stride, even when the retargeted leg is fully extended.
    const drop=this.sock && this.playing==='walk' ? .083 : mobile ? this.sock : 0;
    this.ground += (drop-this.ground)*(1-Math.exp(-dt/.1));
    if (this.state !== 'down') at[1] -= this.ground;
    return { q: s.q, pp: at, pr: rot, down };
  }
  // The retargeted rise shrugs both shoulders up to the ears and holds
  // them there. Retain the little push at lift-off, then let the arms
  // settle into the standing pose before the first step.
  riseArms(s) {
    const sit=this.seatedArms ??= this.sample('sit',0).q;
    const idle=this.standingArms ??= this.sample('idle',0).q;
    const u=s.frame/(this.clips.rise.frames-1);
    const stand=smooth(u,.14,.95);
    for (const side of ['l','r']) {
      for (const name of ['clavicle','upperarm','lowerarm','hand']) {
        const i=4*this.B[name+'_'+side];
        const neutral=qmix(sit.subarray(i,i+4),idle.subarray(i,i+4),stand);
        const captured=name==='clavicle'?.13:name==='upperarm'?.22:.65;
        s.q.set(qmix(neutral,s.q.subarray(i,i+4),captured*(1-stand)),i);
      }
    }
  }
  /** How he stands: his idle at this moment of it, or the last of getting up. */
  standPose() {
    // (down, Finish it: laid back from the end of getting up, legs straight, as always; the idle bends a knee)
    if (!this.clips.idle || this.state === 'down') return this.sample('rise', 1e9);
    // The full idle clip contains a 245° search from side to side. During
    // interactions use its quiet weight shift across the loop seam instead.
    const s=this.sample('idle', .12 * Math.sin((this.idleT ?? 0) * 1.8), true);
    // The relaxed take has a 43° open hip and a compensating spine
    // twist. Square the stance to the stride without turning his gaze.
    if(this.sock){
      this.neutralAxes??=['pelvis','spine_01','neck_01'].map((name,i)=>{
        const n=this.B[name];
        return [4*n,qaxis(this.axisOf(n,[0,1,0]),[.70,-.42,-.28][i])];
      });
      for(const [i,rotation] of this.neutralAxes)s.q.set(qmul(rotation,s.q.subarray(i,i+4)),i);
    }
    return s;
  }
  /** How his hips are moved when he stands (in their rest's axes): over his feet. */
  standMove() {
    if (this.clips.idle && this.state !== 'down') return this.standPose().move;
    if (!this.standAt) {
      const c = this.clips.rise;
      const e = this.sample('rise', 1e9);
      // (the end of getting up has his hips forward of the seat: taken back to over where he is reckoned from)
      this.standAt = sub(e.move, this.axisOf(this.pelvis, [c.end.x, 0, c.end.z]));
    }
    return this.standAt;
  }

  /**
   * The walk and the run (a rebuilt Jo has both): where he is in his stride goes on by how far he has gone, one
   * stride of floor to a stride of the clip, the stride's length the walk's or the run's by how fast he goes, both
   * clips read at the same moment of the stride (from his left heel coming down), blended by speed. Slow, he is
   * nearly standing, as before.
   */
  striding() {
    const W = this.walk ?? { dist: 0, speed: 0 };
    const cw = this.clips.walk;
    const cr = this.clips.run;
    if (!this.strikeAt) {
      // (where in each clip his left heel comes down, as a share of the stride)
      const at = (name, n) => {
        for (let i = 0; i < n; i++) if (this.downAt(name, i)[0] && !this.downAt(name, (i + n - 1) % n)[0]) return i / n;
        return 0;
      };
      this.strikeAt = { walk: at('walk', cw.frames), run: at('run', cr.frames) };
    }
    // (only running from her: an angry walk to the lamp stays a walk)
    const pace = W.pace ?? W.speed;
    const k = W.haste ? smooth(pace, Man.RUN_FROM, Man.RUN_AT) : 0;
    const stride = cw.stride + (cr.stride - cw.stride) * k;
    if (W.phase === undefined) W.phase = (W.dist ?? 0) / cw.stride;
    W.phase += (W.dist - (W.phaseDist ?? W.dist)) / stride;
    W.phaseDist = W.dist;
    const u = ((W.phase % 1) + 1) % 1;
    const fw = ((u + this.strikeAt.walk) % 1) * cw.frames;
    const fr = ((u + this.strikeAt.run) % 1) * cr.frames;
    const s = this.sample('walk', fw / cw.fps, true);
    let down = this.downAt('walk', fw);
    if (k > 0.001) {
      const r = this.sample('run', fr / cr.fps, true);
      for (let i = 0; i < s.q.length; i += 4) s.q.set(qmix([s.q[i], s.q[i + 1], s.q[i + 2], s.q[i + 3]], [r.q[i], r.q[i + 1], r.q[i + 2], r.q[i + 3]], k), i);
      s.move = mix3(s.move, r.move, k);
      if (k > 0.5) down = this.downAt('run', fr);
    }
    const slow = 1 - smooth(pace, 0.0, 0.58);
    if (slow > 0.001) {
      const st = this.standPose();
      for (let i = 0; i < s.q.length; i += 4) s.q.set(qmix([s.q[i], s.q[i + 1], s.q[i + 2], s.q[i + 3]], [st.q[i], st.q[i + 1], st.q[i + 2], st.q[i + 3]], slow), i);
      s.move = mix3(s.move, this.standMove(), slow);
      if (slow > 0.6) down = [true, true];
    }
    this.running = k;
    return { s, down };
  }

  /** His bones for this moment, into the picture live.js skins him from. */
  pose(dt, pull = null) {
    if (!this.meta || this.gone) return;
    const nb = this.nb;
    // 'settle': on his feet where he has arrived, he comes round to face what he has come for, and then does it.
    if (this.state === 'settle') {
      const u=this.pivotPhase(this.next.pivot);
      if (u >= 1 && this.t > 0.3 && !this.legs.some((l) => l.step)) {
        const n = this.next;
        this.next = null;
        if (n.then) n.then();
        else {
          if (n.state === 'sitdown') {
            // The reversed rise already includes the full seat-to-standing
            // translation. Carry just the small navigation error into the clip.
            const up = this.up;
            this.sitFrom = this.root = { ...this.seat,
              x:this.seat.x + this.root.x - up.x, z:this.seat.z + this.root.z - up.z };
          }
          this.go(n.state, n.state === 'sitdown' ? 0.3 : 0.22);
        }
      }
    }
    const T = pull ?? this.target(dt);
    // from what he was doing into what he is doing
    this.blend = Math.min(1, this.blend + dt / Math.max(0.01, this.blendFor));
    const k = this.from ? smooth(this.blend) : 1;
    let q = T.q;
    let pp = T.pp;
    let pr = T.pr;
    if (k < 1) {
      const F = this.from;
      q = new Float32Array(nb * 4);
      for (let i = 0; i < nb * 4; i += 4) q.set(qmix([F.q[i], F.q[i + 1], F.q[i + 2], F.q[i + 3]], [T.q[i], T.q[i + 1], T.q[i + 2], T.q[i + 3]], k), i);
      pp = mix3(F.pp, T.pp, k);
      if (this.state==='down' && this.thrown) pp[1] += .23 * Math.sin(Math.PI*this.blend);
      pr = qmix(F.pr, T.pr, k);
    } else this.from = null;
    this.cur = { q, pp, pr };

    // every bone in the room
    const rootRot = qmul(qyaw(this.root.yaw), this.meta.root);
    const rootPos = [this.root.x, this.root.y, this.root.z];
    const wp = this.wp;
    const wr = this.wr;
    for (let n = 0; n < nb; n++) {
      if (n === this.pelvis) {
        wp[n] = [...pp];
        wr[n] = [...pr];
        continue;
      }
      const p = this.parents[n];
      const prt = p < 0 ? rootRot : wr[p];
      const ppos = p < 0 ? rootPos : wp[p];
      wp[n] = add(ppos, qrot(prt, this.restT[n]));
      wr[n] = qmul(qmul(prt, this.restQ[n]), [q[n * 4], q[n * 4 + 1], q[n * 4 + 2], q[n * 4 + 3]]);
    }
    if (pull) {
      // His shoes trail his hips. One comes off the boards as he loses
      // balance. The arm at the handle lets go a little after his shoulder.
      const Z = [0,0,1];
      const {lean,u} = pull;
      this.legs.forEach((leg,i) => {
        const bend = lean * (.2 + .19 * Math.sin(9*u + i*Math.PI));
        this.turnAt(leg.thigh, qaxis(Z,bend));
        this.turnAt(leg.calf, qaxis(Z,-1.55*bend));
        this.turnAt(leg.foot, qaxis(Z,-.28*lean));
        this.turnAt(this.B['upperarm_'+leg.s], qaxis(Z, .42*lean*Math.sin(6*u+i)));
      });
      const low = Math.min(...this.legs.map(l=>this.wp[l.foot][1]));
      for (const point of this.wp) point[1] += (.085-low)*lean;
    } else if (this.state === 'down') this.lying(dt);
    else {
      this.looking(dt);
      this.breathing();
      this.relaxArms(dt);
      for(const leg of this.legs)leg.cushion=0;
      if (this.idle.action) this.fidget();
      this.jolting(dt);
      this.reaching(dt);
      // Check the last forward arm swing before it crosses the closed
      // door. Release the shoulder as he squares up to the latch.
      if (this.walk?.then==='door' || this.next?.state==='door') {
        const distance=Math.hypot(this.root.x-4.52-DOOR_SHIFT,this.root.z-1.26);
        const near=1-smooth(distance,.09,.46);
        const turning=this.state==='settle' ? smooth(this.t,0,.24) : 0;
        this.turnAt(this.B.upperarm_r,qaxis([0,0,1],-.36*near*(1-turning)));
      }
      if(this.state==='door' || (this.state==='settle' && this.next?.state==='door') ||
         (this.state==='walk' && this.walk?.then==='gone')) this.braceDoor();
      this.feet(dt, T.down);
      if(this.guardWeight>0)this.guardPose();
      this.bookPose(this.returning);
      this.bookPose(this.response);
    }

    // to the picture
    const out = this.drawn.boneData;
    const IB = this.D.inv_bind;
    for (let n = 0; n < nb; n++) {
      const [x, y, z, w] = wr[n];
      // the bone in the room, as a matrix
      const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - z * w), r02 = 2 * (x * z + y * w);
      const r10 = 2 * (x * y + z * w), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - x * w);
      const r20 = 2 * (x * z - y * w), r21 = 2 * (y * z + x * w), r22 = 1 - 2 * (x * x + y * y);
      const o = n * 12;
      const b = n * 16;
      for (let c = 0; c < 4; c++) {
        const b0 = IB[o + c], b1 = IB[o + 4 + c], b2 = IB[o + 8 + c];
        out[b + c * 4] = r00 * b0 + r01 * b1 + r02 * b2 + (c === 3 ? wp[n][0] : 0);
        out[b + c * 4 + 1] = r10 * b0 + r11 * b1 + r12 * b2 + (c === 3 ? wp[n][1] : 0);
        out[b + c * 4 + 2] = r20 * b0 + r21 * b1 + r22 * b2 + (c === 3 ? wp[n][2] : 0);
        out[b + c * 4 + 3] = c === 3 ? 1 : 0;
      }
    }
    if(this.fingers) {
      if(this.guardWeight>0 && !this.hasProp) {
        this.guardFingers??=[this.B.hand_l,this.B.hand_r].map(hand=>this.fingers.filter(f=>f.hand===hand));
        for(const chains of this.guardFingers) {
          const hand=chains[0].hand;
          const curl=this.fist?.hand===hand?this.fist.curl:0;
          curlHands(out,chains,hand,Math.max(curl,.94*this.guardWeight),true);
        }
      } else if(this.fist)curlHands(out,this.fingers,this.fist.hand,this.fist.curl,true);
      else curlHands(out,this.fingers,this.B.hand_r,this.grip,this.state==='pickup'||(this.hasProp&&!this.defiance?.cast));
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.drawn.bones);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, nb, gl.RGBA, gl.FLOAT, out);
    const c = wp[this.B.spine_02 ?? this.pelvis];
    this.drawn.centre = [c[0], c[1], c[2]];
    const hf = qrot(wr[this.B.head], this.headAxis ?? (this.headAxis = this.axisOf(this.B.head, [0, 0, 1])));
    this.headYaw = Math.atan2(hf[0], hf[2]);
    if (dt > 0 && this.traceMax) this.record(dt);
  }
  /**
   * Down on his back (`fell`): his legs lie on the boards, a little apart, turned out from the hip, his feet fallen
   * toward the door. As hard as `kicking` says they kick, each on its own uneven beat, and the kicks stay on the
   * floor: the heel dragged up and back (the knee bent a little), the leg scraped to the side, the foot jerked.
   * Then each leg is laid down about its hip until the lowest of its calf and heel is on the boards (`legLow`).
   */
  lying(dt) {
    // During the throw the knees and heels are free until the landing.
    const contact = smooth(this.blend, this.thrown ? .68 : .43, 1);
    if (!contact) return;
    const k = clamp(this.kicking ?? 0, 0, 1);
    this.kickT = (this.kickT ?? 0) + dt * (7 + 6 * k);
    const Y = [0, 1, 0];
    const Z = [0, 0, 1];
    const pz = this.wp[this.pelvis][2];
    this.legs.forEach((leg, i) => {
      const s = Math.sign(this.wp[leg.thigh][2] - pz) || (i ? -1 : 1);
      const along = unit(sub(this.wp[leg.foot], this.wp[leg.thigh]));
      // lying: turned out from the hip, the foot to its own side, the foot fallen forward
      this.turnAt(leg.thigh, qaxis(along, contact * s * Man.LIE_ROLL));
      this.turnAt(leg.thigh, qaxis(Y, -contact * s * Man.LIE_SPLAY));
      this.turnAt(leg.foot, qaxis(Z, -contact * Man.LIE_FOOT));
      // (the knee a little bent, as a leg lies when it is let go: the calf down on the boards with the heel)
      // (an asset's own `lieKnee`, for legs of other lengths: Meshy Jo's)
      const knee = contact * (this.meta.lieKnee ?? Man.LIE_KNEE);
      this.turnAt(leg.thigh, qaxis(Z, knee));
      this.turnAt(leg.calf, qaxis(Z, -2 * knee));
      if (k > 1e-3) {
        const p = this.kickT * (i ? 1.13 : 0.91) + i * 2.1;
        const beat = Math.max(0, Math.sin(p) + 0.45 * Math.sin(p * 2.7 + 1.3) - 0.1);
        const a = k * Man.KICK_DRAG * Math.min(1, beat);
        this.turnAt(leg.thigh, qaxis(Y, -s * k * Man.KICK_SCRAPE * Math.sin(p * 0.8 + i)));
        this.turnAt(leg.thigh, qaxis(Z, a));
        this.turnAt(leg.calf, qaxis(Z, -2 * a));
        this.turnAt(leg.foot, qaxis(Z, -k * (this.meta.kickFoot ?? 0.35) * Math.max(0, Math.sin(p * 1.9))));
      }
    });
    // on the boards: each leg turned down (or up) about its hip until its lowest point lies on the floor
    for (let pass = 0; pass < 2; pass++) {
      const low = this.legLow();
      this.legs.forEach((leg, i) => {
        const l = low[i];
        const y = Math.min(l.calf, l.heel);
        const at = y === l.calf ? l.calfAt : l.heelAt;
        const r = Math.max(0.2, at[0] - this.wp[leg.thigh][0]);
        this.turnAt(leg.thigh, qaxis(Z, contact * clamp(-(y - Man.LIE_FLOOR) / r, -0.35, 0.35)));
      });
    }
  }
  /**
   * The lowest points of his legs in the room, as the card draws them (each point by its bones, blended): for each
   * leg, of his calf (the points his calf bone carries most) and of his heel (his foot's), their height and where.
   * For lying on the boards (`lying`) and Finish it's check.
   */
  legLow() {
    const D = this.D;
    if (!this.legPts) {
      const w = D.jo_body_weights;
      const j = D.jo_body_joints;
      const sets = this.legs.map(() => ({ calf: [], heel: [] }));
      for (let v = 0, n = D.jo_body_pos.length / 3; v < n; v++) {
        let b = 0;
        for (let c = 1; c < 4; c++) if (w[v * 4 + c] > w[v * 4 + b]) b = c;
        const bone = j[v * 4 + b];
        this.legs.forEach((l, i) => {
          if (bone === l.calf) sets[i].calf.push(v);
          else if (bone === l.foot) sets[i].heel.push(v);
        });
      }
      this.legPts = sets;
    }
    const lo = this.meta.box.lo;
    const hi = this.meta.box.hi;
    const P = D.jo_body_pos;
    const J = D.jo_body_joints;
    const W = D.jo_body_weights;
    const IB = D.inv_bind;
    const at = (v) => {
      const p = [0, 1, 2].map((c) => lo[c] + ((hi[c] - lo[c]) * P[v * 3 + c]) / 65535);
      const out = [0, 0, 0];
      let ws = 0;
      for (let c = 0; c < 4; c++) {
        const wt = W[v * 4 + c] / 255;
        if (wt <= 0) continue;
        const b = J[v * 4 + c];
        const o = b * 12;
        const q = [0, 1, 2].map((r) => IB[o + r * 4] * p[0] + IB[o + r * 4 + 1] * p[1] + IB[o + r * 4 + 2] * p[2] + IB[o + r * 4 + 3]);
        const e = add(qrot(this.wr[b], q), this.wp[b]);
        out[0] += e[0] * wt;
        out[1] += e[1] * wt;
        out[2] += e[2] * wt;
        ws += wt;
      }
      return mul(out, 1 / Math.max(ws, 1e-6));
    };
    return this.legPts.map((set) => {
      const r = { calf: Infinity, heel: Infinity, calfAt: null, heelAt: null };
      for (const part of ['calf', 'heel']) {
        for (const v of set[part]) {
          const e = at(v);
          if (e[1] < r[part]) {
            r[part] = e[1];
            r[`${part}At`] = e;
          }
        }
      }
      return r;
    });
  }
  /** A direction of his own space (he faces +z, up is y), in a bone's own axes at rest. */
  axisOf(bone, dir) {
    // the bone's turn at rest, in his own space
    let r = this.meta.root;
    const chain = [];
    for (let p = bone; p >= 0; p = this.parents[p]) chain.unshift(p);
    for (const n of chain) r = qmul(r, this.restQ[n]);
    return qrot([-r[0], -r[1], -r[2], r[3]], dir);
  }
  /** Where a bone's head is at rest in his own space (feet on the floor at y = 0). */
  restAt(bone) {
    let p = [0, 0, 0];
    let r = this.meta.root;
    const chain = [];
    for (let b = bone; b >= 0; b = this.parents[b]) chain.unshift(b);
    for (const n of chain) {
      p = add(p, qrot(r, this.restT[n]));
      r = qmul(r, this.restQ[n]);
    }
    return p;
  }
  /** Turns a bone, and everything that hangs on it, about the bone's own place. */
  turnAt(n, q) {
    const at = this.wp[n];
    this.wr[n] = qnorm(qmul(q, this.wr[n]));
    for (const d of this.below[n]) {
      this.wr[d] = qnorm(qmul(q, this.wr[d]));
      this.wp[d] = add(at, qrot(q, sub(this.wp[d], at)));
    }
  }

  /** His head and chest go to what he looks at: head first and most, his chest a few frames after and less. */
  looking(dt) {
    const L = this.look;
    const B = this.B;
    const chestQ = this.wr[B.spine_03 ?? this.pelvis];
    const fwd = qrot(chestQ, this.chestAxis ?? (this.chestAxis = this.axisOf(B.spine_03 ?? this.pelvis, [0, 0, 1])));
    const chestYaw = Math.atan2(fwd[0], fwd[2]);
    this.chestFacing = chestYaw;
    let yaw = 0;
    let pitch = 0;
    if (L.to) {
      const h = this.wp[B.head];
      const d = sub(L.to, h);
      // (`over`: seen from behind, a look of twenty degrees is no look at all: seated, he turns farther than his
      // eyes need, as a man does who wants to know what a lamp is playing at)
      let side = angleTo(chestYaw, Math.atan2(d[0], d[2]));
      // Don't swap shoulders when a target behind him crosses ±pi.
      if (Math.abs(side) > 2.65 && Math.abs(L.yaw.x) > .3) side = Math.sign(L.yaw.x)*Math.abs(side);
      yaw = clamp(side * (L.over ?? 1), -1.65, 1.65) * (L.much || 1);
      pitch = clamp(Math.atan2(d[1], Math.hypot(d[0], d[2])) * (L.over ?? 1), -0.6, 0.5) * (L.much || 1);
    }
    if (this.pivot) {
      const {delta,duration}=this.pivot;
      yaw=clamp(delta*.52,-.96,.96)*(1-smooth(this.t/duration,.18,.72));
      L.body=.34;
    }else if(this.state==='walk'){
      const steer=this.steering/3.4;
      yaw+=clamp(steer*.6,-.6,.6);
    }
    const y = dt > 0 ? L.yaw.step(dt, yaw) : L.yaw.x;
    const p = dt > 0 ? L.pitch.step(dt, pitch) : L.pitch.x;
    // (his chest follows his head a tenth of a second behind, and takes more of the turn the farther it is)
    if (dt > 0) L.chest += (y - L.chest) * (1 - Math.exp(-dt / 0.11));
    const want = clamp(L.chest * ((L.body ?? 0.22) + 0.15 * smooth(Math.abs(L.chest), 0.6, 1.6)), -.83, .83);
    // Each look beat can change the chest share. Ease the final rotation,
    // not just its input, so switching clips cannot snap both shoulders.
    L.twist += clamp((want - L.twist) * (1 - Math.exp(-dt / .065)), -3*dt, 3*dt);
    const body = L.twist;
    this.chestFacing = chestYaw + body;

    const up = [0, 1, 0];
    if (B.spine_02 !== undefined) this.turnAt(B.spine_02, qaxis(up, body * 0.5));
    if (B.spine_03 !== undefined) this.turnAt(B.spine_03, qaxis(up, body * 0.5));
    // Bound the *combined* twist of the captured pose and procedural gaze.
    const head = qrot(this.wr[B.head], this.headAxis ??= this.axisOf(B.head, [0, 0, 1]));
    const twist = angleTo(this.chestFacing, Math.atan2(head[0], head[2]));
    // A rapid glance in the capture may coincide with a scripted
    // glance. Limit their combined turn relative to the moving rib cage.
    const desired = clamp(twist + y - body, -.97, .97);
    this.neckYaw ??= desired;
    this.neckYaw += clamp(desired-this.neckYaw, -5.2*dt, 5.2*dt);
    const rest = this.neckYaw - twist;
    const side = unit(cross(up, [Math.sin(chestYaw + y), 0, Math.cos(chestYaw + y)]));
    if (B.neck_01 !== undefined) this.turnAt(B.neck_01, qmul(qaxis(up, rest * 0.4), qaxis(side, -p * 0.35)));
    this.turnAt(B.head, qmul(qaxis(up, rest * 0.6), qaxis(side, -p * 0.65)));
  }

  /**
   * The jolt at a scream: his chest snaps back and his head ducks in 60 ms, one shoulder first, and it lets go
   * over half a second with a shudder in it. On top of whatever he is doing.
   */
  jolting(dt) {
    const J = this.jolt;
    const B = this.B;
    if (!J || B.spine_03 === undefined) return;
    if (dt > 0) J.t += dt;
    const t = J.t;
    if (t > 1.4) {
      this.jolt = null;
      return;
    }
    const k = J.size * (t < 0.06 ? smooth(t / 0.06) : Math.exp(-(t - 0.06) / 0.24) * (1 + 0.22 * Math.sin((t - 0.06) * J.shudder)));
    const f = this.chestFacing ?? this.root.yaw;
    const up = [0, 1, 0];
    const side = [Math.cos(f), 0, -Math.sin(f)];
    if (B.spine_02 !== undefined) this.turnAt(B.spine_02, qaxis(side, -0.07 * k));
    this.turnAt(B.spine_03, qmul(qaxis(side, -0.06 * k), qaxis(up, 0.05 * J.side * k)));
    if (B.neck_01 !== undefined) this.turnAt(B.neck_01, qaxis(side, 0.05 * k));
    this.turnAt(B.head, qaxis(side, 0.08 * k));
    // (his shoulders come up)
    for (const s of ['l', 'r']) {
      const c = B[`clavicle_${s}`];
      if (c === undefined) continue;
      const out = sub(this.wp[B[`upperarm_${s}`]], this.wp[c]);
      const lift = unit(cross(out, up));
      // (a turn about out × up takes the shoulder's end up, on either side)
      this.turnAt(c, qaxis(lift, 0.12 * k * (J.side === (s === 'l' ? 1 : -1) ? 1.2 : 0.8)));
    }
  }
  // The flying book and this pose share the same world-space contact point.
  // Keep the response additive so it cannot interrupt a path, line or exit.
  get canBookBeam() {
    return !this.practice && this.state==='defy' && this.hasProp && this.t>.32 &&
      this.defiance?.wind===null && !this.dead && !this.killed && !this.gone;
  }
  get bookBeam() {
    return this.canBookBeam && this.elapsed<this.bookFlashUntil ? this.bookFlash : null;
  }
  fireBookBeam(point) {
    if(!this.canBookBeam)return false;
    this.bookFlash=[...point];
    this.bookFlashUntil=this.elapsed+.085;
    return true;
  }
  cancelBookResponse(immediate=false) {
    if(!immediate) {
      if(this.response)this.response.cancel??=this.elapsed;
      return;
    }
    this.response=this.returning=this.fist=this.bookFlash=null;
    this.bookFlashUntil=this.bookTurn=0;
    this.bookGuard=false;
    this.guardWeight=0;
    this.bookSource=null;
    this.incomingAt=-Infinity;
  }
  trackIncoming(point) {
    if(this.practice || this.gone || this.dead || this.killed || this.fright || this.hooks.game?.fleeing)return;
    this.bookSource=[point[0],clamp(point[1],.68,1.75),point[2]];
    this.incomingAt=this.elapsed;
  }
  bookResponse(kind,point,incoming) {
    if(this.practice || !this.ready || this.gone || this.dead || this.killed || this.state==='down' || this.hooks.game?.fleeing)return false;
    if(kind==='beam' && !this.canBookBeam)return false;
    const kick=kind==='kick',hit=kind==='hit';
    if(hit && !this.fright && !this.hasProp)this.bookGuard=true;
    if((kick || kind==='punch') && (this.hasProp || this.state==='pickup' || this.state==='door' ||
        this.state==='kick' || this.idle.action==='recline'))return false;
    if(kick && (this.seated || this.state==='rise' || this.state==='sitdown'))return false;
    if(this.response && this.elapsed-this.response.start<.32 && !(hit && this.response.cancel!==undefined))return false;
    if(this.bookGuard && this.elapsed-this.incomingAt>.7)
      this.trackIncoming(sub(point,mul(unit(incoming),.9)));
    // A book that catches him mid-swing should still register. Let his
    // arm or leg recover from its current extension under the new hit.
    if(this.response?.weight && ['punch','kick'].includes(this.response.kind))
      this.returning={...this.response,from:this.response.weight,since:this.elapsed};
    const anchor=this.wp[kick ? this.pelvis : this.B.spine_03];
    const delta=sub(point,anchor);
    const yaw=this.root.yaw;
    const lateral=delta[0]*Math.cos(yaw)-delta[2]*Math.sin(yaw);
    const side=lateral>=0?'l':'r';
    const dir=unit(delta);
    // When a book lands vertically, the struck shoulder still folds inward.
    const impact=unit(add(unit(incoming),mul(dir,-.48)));
    const turn=clamp(angleTo(yaw,Math.atan2(delta[0],delta[2])),-1.36,1.36);
    this.response={kind,start:this.elapsed,point:[...point],side,dir,impact,turn,
      strength:clamp(len(incoming)/9,.62,1.15)};
    return true;
  }
  trackBook() {
    this.bookTurn=0;
    this.fist=null;
    if(this.bookGuard && this.bookSource && !this.fright && !this.hasProp &&
        (this.state==='rise' || this.walk?.then==='watch')) {
      this.look.to=this.bookSource;
      this.look.much=.92;
    }
    const back=this.returning;
    if(back){
      back.weight=back.from*(1-smooth(this.elapsed-back.since,0,.13));
      if(!back.weight)this.returning=null;
    }
    const r=this.response;
    if(!r)return;
    const t=this.elapsed-r.start, hit=r.kind==='hit', beam=r.kind==='beam';
    const release=r.cancel===undefined?1:1-smooth(this.elapsed-r.cancel,0,.13);
    const end=hit?.57:r.kind==='kick'?.45:.40;
    if(t>=end || !release || (beam && !this.canBookBeam)) {
      this.response=null;
      return;
    }
    // Lead with a glance, follow through for a few frames after contact.
    r.weight=release*smooth(t,0,.114)*(1-smooth(t,.16,end));
    if(!beam)return;
    this.bookTurn=r.turn*r.weight;
    const angle=this.root.yaw+this.bookTurn;
    const offset=[Math.sin(angle),0,Math.cos(angle)];
    const to=add([this.root.x,clamp(1.25+.46*(r.point[1]-1.25),.86,1.65),this.root.z],mul(offset,.66));
    this.reachTo=mix3(this.reachTo,to,r.weight);
  }
  // Solve the limb in room space. Blend rotations rather than dragging the
  // wrist through his body as he returns to the underlying performance.
  bookLimb(root,joint,tip,target,pole,w) {
    const p=this.wp, a=p[root], b=p[joint], c=p[tip];
    const {mid,end}=twoBone(a,target,pole,len(sub(b,a)),len(sub(c,b)));
    const blend=q=>qmix([0,0,0,1],q,w);
    const upper=between(sub(b,a),sub(mid,a));
    const lower=between(qrot(upper,sub(c,b)),sub(end,mid));
    this.turnAt(root,blend(upper));
    this.turnAt(joint,blend(lower));
  }
  guardPose() {
    const yaw=this.chestFacing, f=[Math.sin(yaw),0,Math.cos(yaw)], side=[f[2],0,-f[0]];
    const torso=this.wp[this.B.spine_03];
    for (const s of ['l','r']) {
      const sign=s==='l'?1:-1;
      const target=add(torso,add(mul(f,.245+.045*sign),mul(side,.159*sign)));
      const raised=1-smooth(this.elapsed-this.incomingAt,.52,1.3);
      target[1]+=-.085-.034*sign+.085*raised+.016*Math.sin(this.elapsed*4+sign);
      const pole=add(add(torso,mul(side,.32*sign)),[0,-.55,0]);
      this.bookLimb(this.B['upperarm_'+s],this.B['lowerarm_'+s],this.B['hand_'+s],target,pole,this.guardWeight);
    }
  }
  bookPose(r) {
    if(!r || !r.weight)return;
    const {kind,point,side,dir,impact,turn,weight:w}=r;
    const {wp:p,B}=this, t=this.elapsed-r.start;
    const up=[0,1,0],yaw=this.root.yaw;
    const outward=[Math.cos(yaw),0,-Math.sin(yaw)];
    const forward=[Math.sin(yaw),0,Math.cos(yaw)];
    const sign=side==='l'?1:-1;
    const hit=kind==='hit',kick=kind==='kick',punch=kind==='punch';
    const recoil=hit?r.strength*smooth(t,0,.055)*Math.exp(-Math.max(0,t-.055)*8):0;
    // The part close to the book takes the load first. Roll away from
    // impact, then glance back towards the spot. A kick counterbalances
    // through the opposite shoulder and the free arm.
    const lean=hit?mul(impact,.37*recoil):mul(dir,(kick?-.22:punch?.24:0)*w);
    const bend=qaxis(unit(cross(up,lean)),Math.hypot(lean[0],lean[2]));
    const twist=turn*w*(punch?.61:kick?.25:.35)-sign*(hit?.17*recoil:punch?.22*w:0);
    const torso=qmul(qyaw(twist),bend);
    for(const n of [B.spine_01,B.spine_02])this.turnAt(n,qmix([0,0,0,1],torso,.5));
    const face=this.chestFacing+twist;
    const neck=clamp(turn+angleTo(this.chestFacing,yaw)-twist,-.91,.91);
    const look=clamp(neck-(this.neckYaw??0),-1.1,1.1)*(hit?smooth(t,.07,.17):1)*w;
    const pitch=(hit?.36:kick?.48:clamp((1.42-point[1])*.52,-.32,.42))*w;
    const glance=qmul(qyaw(look),qaxis([Math.cos(face),0,-Math.sin(face)],pitch));
    for(const n of [B.neck_01,B.head])this.turnAt(n,qmix([0,0,0,1],glance,.5));
    if(hit) {
      const shoulder=B['clavicle_'+side];
      this.turnAt(shoulder,qaxis(mul(forward,sign),.42*recoil));
      this.turnAt(B['upperarm_'+side],qaxis(outward,-.48*w));
      this.turnAt(B['lowerarm_'+side],qaxis(outward,-.76*w));
    } else if(punch) {
      const arm=B['upperarm_'+side],elbow=B['lowerarm_'+side],hand=B['hand_'+side];
      const aim=unit(sub(point,p[arm]));
      const target=add(point,mul(aim,-.076+.067*smooth(t,.13,.19)));
      const pole=add(add(p[arm],mul(outward,sign*.28)),[0,-.45,0]);
      this.bookLimb(arm,elbow,hand,target,pole,w);
      // Keep knuckles in the line of the forearm and roll the fist
      // inward as it closes, even when the underlying arm is mid-swing.
      const bind=this.D.inv_bind, i=hand*12;
      const palm=qrot(this.wr[hand],[sign*bind[i],sign*bind[i+4],sign*bind[i+8]]);
      const align=between(palm,aim);
      const roll=qaxis(aim,sign*1.30);
      this.turnAt(hand,qmix([0,0,0,1],qmul(roll,align),w));
      this.fist={hand,curl:1.28*smooth(w,0,.65)};
    } else if(kick) {
      const leg=this.legs[side==='l'?0:1];
      const foot=leg.foot, ball=leg.ball, before=this.wr[foot];
      const toward=unit([dir[0],-.15,dir[2]]);
      const toe=sub(p[ball],p[foot]);
      const target=add(point,mul(toward,-len(toe)+.045*smooth(t,.13,.20)));
      target[1]=Math.max(.15,target[1]);
      // Fold the knee on the way out and let it drop with the returning foot.
      const pole=add(p[leg.thigh],add(toward,[0,1,0]));
      this.bookLimb(leg.thigh,leg.calf,foot,target,pole,w);
      const turnFoot=qmul(qmix([0,0,0,1],between(toe,toward),w),before);
      const now=this.wr[foot];
      this.turnAt(foot,qmul(turnFoot,[-now[0],-now[1],-now[2],now[3]]));
    }
    if(kick || punch){
      const other=B['upperarm_'+(side==='l'?'r':'l')];
      this.turnAt(other,qmul(qaxis(outward,.62*w),qaxis(forward,-.38*w*sign)));
    }
  }

  /** An arm up to something (the lamp's switch): the nearer arm, by how far the reach has got. */
  reaching(dt) {
    const B = this.B;
    let to = this.reachTo;
    let w = this.reach;
    let s = this.reachSide;
    const pickup=this.state==='pickup';
    const carrying=this.hasProp && !this.defiance?.cast;
    const cradle=pickup || carrying || this.state==='defy';
    if (carrying) {
      // Lift out of the cushion, keep it in front of his
      // body while he turns, and extend the same arm in the standoff.
      // The old cushion reach must not resume when he opens his palm.
      this.lastReach=0;
      this.releaseArm=null;
      const carry=add([this.root.x,1.12,this.root.z],propOffset(Math.PI/2-this.root.yaw,[.41,0,.18]));
      if(pickup) {
        // Lift vertically out of the gap before pulling back to his chest.
        to=mix3(CUSHION,carry,smooth(this.t,1.08,1.52));
        to[1]=CUSHION[1]+(carry[1]-CUSHION[1])*(1-w);
      } else to=this.state==='defy'&&to?mix3(carry,to,w):carry;
      if(this.defiance?.enter && this.t<.29) to=mix3(this.defiance.enter.origin,to,smooth(this.t,0,.29));
      w=1;
      s='r';
    } else if (this.releaseArm) {
      const arm = this.releaseArm;
      arm.age += dt;
      w = arm.weight * (1-smooth(arm.age,0,.24));
      s = arm.side;
      to = arm.to;
      if (w <= .001) this.releaseArm = null;
    } else {
      this.lastReach = w;
      if (w <= .001 || !to) return;
      // Commit to one hand for the entire action, including the backward
      // glance while he is still holding the door handle.
      s = this.reachSide ??= len(sub(this.wp[B.upperarm_l], to)) < len(sub(this.wp[B.upperarm_r], to)) ? 'l' : 'r';
    }
    if (!to || w <= .001) return;
    const up = B[`upperarm_${s}`];
    const low = B[`lowerarm_${s}`];
    const hand = B[`hand_${s}`];
    // (he leans to it a little from the hips up)
    const lean = unit(cross([0, 1, 0], [to[0] - this.wp[this.pelvis][0], 0, to[2] - this.wp[this.pelvis][2]]));
    if (pickup) for (const point of this.wp) {
      point[0]-=.085*this.reach;
      point[1]-=.225*this.reach;
    }
    const bendAtWaist = cradle ? .12+(pickup?.83*this.reach:0) : to === KNOB ? .54 : .21;
    if (B.spine_01 !== undefined) this.turnAt(B.spine_01, qaxis(lean, bendAtWaist * w));
    if (pickup) {
      // The torso is already looking down into the cushion. Ease the
      // anatomical gaze back up so his face stays clear of the fabric.
      this.turnAt(B.neck_01,qaxis(lean,-.45*this.reach));
      this.turnAt(B.head,qaxis(lean,-.14*this.reach));
    }
    const root = this.wp[up];
    const l1 = len(sub(this.wp[low], root));
    const l2 = len(sub(this.wp[hand], this.wp[low]));
    // The target is touched by his fingertips, not the wrist joint.
    let wrist;
    if(cradle) {
      // T-pose -X follows his fingers, +Z follows the thumb. Bring the
      // palm to the side of the prop and keep the thumb uppermost.
      if(!this.palmOffset) {
        const m=this.D.inv_bind, i=12*hand;
        const d=PALM.map((v,k)=>v+m[i+k]*m[i+3]+m[i+k+4]*m[i+7]+m[i+k+8]*m[i+11]);
        this.palmOffset=sub(CONTACT,[-d[0],d[2],d[1]]);
      }
      wrist=add(to,propOffset(this.propAngle,this.palmOffset));
    } else wrist=this.state==='door' ? add(to,[-.112,.048,.018]) : add(to,mul(unit(sub(root,to)),.095));
    const aim = mix3(this.wp[hand], wrist, w);
    const reachable = add(root, mul(unit(sub(aim, root)), Math.min(len(sub(aim, root)), (l1 + l2) * 0.985)));
    // (his elbow out and down from the line, as an arm lifts)
    const out = s === 'l' ? 1 : -1;
    const bend = add(this.wp[low], [out * .16 * Math.cos(this.root.yaw), -.25, -out * .16 * Math.sin(this.root.yaw)]);
    if (pickup) bend[0]+=.23*this.reach;
    const { mid, end } = twoBone(root, reachable, bend, l1, l2);
    const blend = smooth(w,0,.36);
    const relax = q => qmix([0,0,0,1],q,blend);
    this.turnAt(up, relax(between(sub(this.wp[low], root), sub(mid, root))));
    this.turnAt(low, relax(between(sub(this.wp[hand], this.wp[low]), sub(end, this.wp[low]))));
    if(cradle || this.state==='door'){
      // The mesh uses a T-pose, unlike the captured rest pose. Recover
      // its actual knuckle axis from the inverse bind transformation.
      const m=this.D.inv_bind, i=12*hand;
      const axis=k=>qrot(this.wr[hand],[m[i+k],m[i+4+k],m[i+8+k]]);
      const direction=cradle ? propOffset(this.propAngle,[1,0,0]) : unit([1,-.12,-.16]);
      const align=between(mul(axis(0),-1),direction);
      const up=qrot(align,axis(1));
      const flat=cradle?propOffset(this.propAngle,[0,0,1]):unit(cross(direction,cross([0,1,0],direction)));
      const twist=Math.atan2(dot(direction,cross(up,flat)),dot(up,flat));
      const handPose=qmul(qaxis(direction,twist),align);
      this.turnAt(hand,qmix([0,0,0,1],handPose,smooth(w,.25,.96)));
    }
  }

  // His free palm stays above the latch, even through the look back.
  braceDoor(){
    const t=this.t;
    const w=this.state==='settle' ? smooth(t,0,.75*this.next.pivot.duration)
      : this.state==='walk' ? 1-smooth(t,.06,.22) : 1;
    if(w<=0)return;
    const {upperarm_l:up,lowerarm_l:lo,hand_l:hand}=this.B;
    const root=this.wp[up],elbow=this.wp[lo],palm=this.wp[hand];
    // Draw the palm back before lowering the arm. Blending straight
    // into the idle swing swept his fingertips through the jamb.
    const press=this.state==='door' ? smooth(t,0,.49)*(1-smooth(t,4.12,4.49)) : 0;
    const target=mix3([this.root.x+.024,1.02,this.root.z-.082],add(brace(0),[-.052,-.066,.008]),press);
    const pole=add(root,[-.09,-.33,-.23]);
    const {mid,end}=twoBone(root,target,pole,len(sub(elbow,root)),len(sub(palm,elbow)));
    const aim=(a,b,v)=>this.turnAt(a,qmix([0,0,0,1],between(sub(this.wp[b],this.wp[a]),v),w));
    aim(up,lo,sub(mid,root));
    aim(lo,hand,sub(end,mid));
    const ib=this.D.inv_bind, i=12*hand;
    const axis=qrot(this.wr[hand],[ib[i],ib[i+4],ib[i+8]]);
    this.turnAt(hand,qmix([0,0,0,1],between(axis,[.15,.98,.12]),w*press));
  }

  // Convert the underside of each dressed foot into heel and toe contact
  // samples once. The capture's ankle markers belong to a different mesh.
  soleSamples(leg) {
    const {jo_body_pos:pos,jo_body_joints:joints,inv_bind:bind}=this.D;
    const {lo,hi}=this.meta.box, samples=[];
    for(let i=0;i<pos.length/3;i++){
      const n=joints[4*i];
      if(n!==leg.foot && n!==leg.ball)continue;
      const y=lo[1]+(hi[1]-lo[1])*pos[3*i+1]/65535;
      if(y>.10)continue;
      const x=lo[0]+(hi[0]-lo[0])*pos[3*i]/65535;
      const z=lo[2]+(hi[2]-lo[2])*pos[3*i+2]/65535;
      const local=o=>bind[o]*x+bind[o+1]*y+bind[o+2]*z+bind[o+3];
      samples.push({n,x:local(12*n),y:local(12*n+4),z:local(12*n+8)});
    }
    return samples;
  }
  soleHeight(leg) {
    let low=Infinity;
    for(const p of leg.samples){
      const q=this.wr[p.n], x=q[0], y=q[1], z=q[2], w=q[3];
      low=Math.min(low,this.wp[p.n][1]+2*(x*y+z*w)*p.x+(1-2*(x*x+z*z))*p.y+2*(y*z-x*w)*p.z);
    }
    return low;
  }
  // An ankle moves only on its own step. Land already pointing into
  // the next stride while the other foot takes the body's weight.
  pivotFoot(plan,i,leg,fk,footRot){
    const side=i===0?1:-1;
    const first=plan.delta*side>0?0:1;
    let pos=plan.feet[i],lift=0,yaw=plan.start;
    for(let n=first;n<plan.steps;n+=2){
      const f=smooth(plan.phase-n,.03,.97);
      if(f<=0)break;
      const a=plan.start+plan.delta*Math.min(1,(n+1)/(plan.steps-1));
      const target=add([this.root.x,0,this.root.z],qrot(qyaw(a),[side*.116,0,-.06-side*.038]));
      pos=mix3(pos,target,f);
      yaw+=(a-yaw)*f;
      if(f<1)lift=.052*Math.sin(Math.PI*f);
    }
    // The toe leads while stepping and trails the hips during support.
    // Limit the twist so a quick reversal can still roll on the ball.
    const offset=clamp(yaw-this.root.yaw,-.66,.66);
    const pointing=qmul(qyaw(offset),footRot);
    for(let n=0;n<4;n++)footRot[n]=pointing[n];
    leg.lock=[pos[0],fk[1]+lift,pos[2]];
    leg.step=leg.pivot=null;
    leg.w=1;
    if(leg.swing && !lift)this.hooks.sound?.('step_b',.12,0,fk);
    leg.swing=lift>0;
    return lift;
  }
  /** Hold a planted foot in place until the other leg can take its weight. */
  feet(dt, down) {
    const floor = this.root.y + this.meta.footHeight;
    const ground=this.sock && (this.playing==='idle' || this.playing==='walk' || this.state==='turn');
    const action=this.returning ?? this.response;
    const kick=action?.kind==='kick' && action.weight>.01 ? action.side:null;
    const seated = this.state === 'sit' || this.state === 'wonder' || this.state === 'recoil' || this.state === 'heard';
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i];
      const fk = this.wp[leg.foot];
      const footRot = [...this.wr[leg.foot]];
      const isDown = kick ? leg.s!==kick : down[i];
      const pivot=!kick && this.pivot?.steps ? this.pivot:null;
      const lift=pivot ? this.pivotFoot(pivot,i,leg,fk,footRot) : 0;
      if(!pivot)leg.swing=false;
      const support=ground && isDown && (pivot ? !lift : kick || !down[1-i] || this.legs[1-i].step);
      const sole=ground ? fk[1]-this.soleHeight(leg) : this.sock ? .142 : this.meta.footHeight;
      const planted=this.root.y+sole;
      // a step sound when a foot comes down on its way somewhere
      if (isDown && !leg.down && dt > 0 && !seated && (this.state === 'walk' || this.state === 'turn')) this.hooks.sound?.(`step_${'abc'[Math.floor(Math.random() * 3)]}`, 0.16 + 0.07 * Math.min(3, this.anger) + (this.walk?.haste ? 0.08 : 0), 0, fk);
      const landing = !leg.down && isDown;
      leg.down = isDown;
      if (pivot) {
        leg.lock[1]=planted+lift;
      } else if (isDown) {
        if (this.pivoting && !leg.step) {
          // (a rebuilt Jo: what stays where it came down is the part of the foot on the floor, the heel and then the
          // ball once the heel is up, and the ankle rolls over it as the capture rolls it)
          const heel = add(fk, qrot(footRot, leg.heel ?? (leg.heel = this.axisOf(leg.foot, [0, -this.meta.footHeight, -Man.HEEL_BACK]))));
          const ball = this.wp[leg.ball];
          const ballFloor = this.root.y + (leg.ballY ?? (leg.ballY = this.restAt(leg.ball)[1]));
          const onBall = ball[1] - ballFloor < heel[1] - this.root.y;
          const P = onBall ? ball : heel;
          if (!leg.pivot) {
            leg.pivot = [P[0], onBall ? ballFloor : this.root.y, P[2]];
            leg.on = onBall;
          } else if (leg.on !== onBall) {
            leg.pivot = add(leg.pivot, sub(P, leg.on ? ball : heel));
            leg.on = onBall;
          }
          leg.lock = add(fk, sub(leg.pivot, P));
          if (this.sock) {
            // Use the sole, not the height of the rolling toe joint, for
            // standing contacts. Retain the heel lift at push-off.
            const push = ground ? 0 : Math.max(0, fk[1] - ball[1] - .115);
            leg.lock[1] = planted + push;
          }
        } else if (!leg.lock) leg.lock = [fk[0], Math.min(fk[1], floor + 0.02), fk[2]];
        // (held from the moment it is down, wholly: eased in, it went on with the capture's foot for a few frames
        // and then came back to where it had landed)
        // An airborne foot landing during a crossfade should ease onto
        // the boards, not teleport to the contact marker in a single frame.
        if (landing) leg.w = 0;
        leg.w = dt > 0 ? Math.min(1, leg.w + dt/.095) : leg.w;
        // (left behind by more than a short step while he stands: it steps to where it should be)
        const off = Math.hypot(fk[0] - leg.lock[0], fk[2] - leg.lock[2]);
        const other = this.legs[1 - i];
        if (!support && !leg.cushion && !leg.step && !other.step && off > (this.state === 'walk' ? 0.3 : 0.11) && dt > 0) {
          leg.step = { from: [...leg.lock], t: 0, over: 0.26 };
          leg.pivot = null;
        }
      } else {
        leg.w = Math.max(0, leg.w - dt / 0.1);
        if (leg.w <= 0) leg.lock = null;
        leg.step = null;
        leg.pivot = null;
      }
      if (leg.step && leg.lock) {
        const st = leg.step;
        st.t += dt / st.over;
        const u = smooth(st.t);
        leg.lock = [st.from[0] + (fk[0] - st.from[0]) * u, st.from[1] + (planted-st.from[1])*u + .055 * Math.sin(Math.PI * clamp(st.t, 0, 1)), st.from[2] + (fk[2] - st.from[2]) * u];
        if (st.t >= 1) {
          leg.lock = [fk[0], planted, fk[2]];
          leg.step = null;
          if (dt > 0 && !seated) this.hooks.sound?.(`step_${'abc'[Math.floor(Math.random() * 3)]}`, 0.14, 0, fk);
        }
      }
      const locked=leg.lock && leg.w>.001;
      if(!locked && (!ground || fk[1]>=planted+.0265))continue;
      // two bones to where the foot is held
      const hip = this.wp[leg.thigh];
      const knee = this.wp[leg.calf];
      const l1 = len(sub(knee, hip));
      const l2 = len(sub(fk, knee));
      const want = locked ? mix3(fk, leg.lock, leg.w*(1-leg.cushion)) : [...fk];
      if(ground){
        // Match the wool pile in debris.js. Ease onto it across the width
        // of a sock, without sampling the table in the navigation mesh.
        const edge=Math.min(1.025-Math.abs(want[0]-2.175),.9-Math.abs(want[2]-2.15));
        const surface=planted+.0265*smooth(edge,-.05,.05);
        want[1]=pivot ? surface+lift : support ? surface : Math.max(surface,want[1]);
        // A straightening leg runs out of reach at the end of a stride.
        // Release the horizontal lock first so the planted sock stays down.
        const span=Math.hypot(want[0]-hip[0],want[2]-hip[2]);
        const limit=Math.sqrt(Math.max(0,((l1+l2)*.9995)**2-(want[1]-hip[1])**2));
        if(span>limit){
          want[0]=hip[0]+(want[0]-hip[0])*limit/span;
          want[2]=hip[2]+(want[2]-hip[2])*limit/span;
        }
      }
      if (leg.cushion) {
        // Draw in each heel while it travels over the seat edge. The far
        // foot has to clear the rounded arm before the legs can stack.
        const far=leg.s==='l';
        want[0]+=far ? .11*leg.clearance+.044*leg.cushion : .035*leg.clearance;
        want[1]+=(far?.155:.115)*leg.clearance+(far?.015:.048)*leg.cushion;
      }
      const reach = sub(want, hip);
      // (a rebuilt Jo's knee may come nearly straight, as a walking man's does: held to 0.995 of the leg it never
      // came straighter than 11 degrees, a crouch in every step)
      const aim = add(hip, mul(unit(reach), Math.min(len(reach), (l1 + l2) * (this.pivoting ? 0.9995 : 0.995))));
      // With an almost straight leg the old knee can cross the new
      // hip-to-ankle line. Use its anatomical hinge as the bend reference.
      const hinge = leg.hinge ??= this.axisOf(leg.thigh,[1,0,0]);
      const forward = unit(cross(unit(reach),qrot(this.wr[leg.thigh],hinge)));
      const pole = add(hip,mix3(forward,[0,.15,-1],leg.cushion**3));
      const { mid, end } = twoBone(hip, aim, pole, l1, l2);
      this.turnAt(leg.thigh, between(sub(knee, hip), sub(mid, hip)));
      this.turnAt(leg.calf, between(sub(this.wp[leg.foot], this.wp[leg.calf]), sub(end, this.wp[leg.calf])));
      // (the foot itself keeps the way it lay)
      const now = this.wr[leg.foot];
      this.turnAt(leg.foot, qmul(footRot, [-now[0], -now[1], -now[2], now[3]]));
    }
  }
  // Bounded by source, with one location per sound. The count survives
  // for the run, but familiarity wears off or breaks when a source moves.
  remember(kind, at) {
    const old = this.memory[kind];
    const same = old && this.elapsed - old.time < 35 && len(sub(old.at, at)) < .72;
    const note = { at:[...at], time:this.elapsed, count:(old?.count ?? 0)+1,
      repeats:same ? Math.min(4, old.repeats + 1) : 0 };
    this.memory[kind] = note;
    if (kind !== 'sight') this.idle.check = note;
    return note;
  }

  // Separate time from pose sampling. Drawing a held frame cannot start a
  // gesture, change a memory or advance the breath heard in the room.
  life(dt) {
    if (dt <= 0) return;
    const r = this.respiration;
    const pressure = this.fright ? 1 : Math.max(this.state === 'fume' ? .74 : 0,
      this.alarm ? .24 : 0, clamp(this.hooks.distress?.() ?? 0, 0, 1));
    r.stress += (pressure-r.stress)*(1-Math.exp(-dt/(pressure > r.stress ? .48 : 3.8)));
    const bpm = 14 + 23*r.stress + 1.1*Math.sin(this.elapsed*.43);
    r.phase = (r.phase + dt*bpm*Math.PI/30) % (Math.PI*2);

    const a = this.idle;
    if (this.state !== 'sit' || (a.action && a.release > 0)) {
      // Bring the hand back down progressively on an interruption.
      if (a.action) {
        a.release = (a.release ?? 0) + dt;
        if (a.release >= .58) a.action = null;
      }
      a.next = a.check ? 2.8 : 8;
      return;
    }
    // Let his head follow his eyes. The gaze controller eases him into
    // each new direction. A remembered sound takes priority below.
    const tv = this.live.meta.tv?.at;
    if (tv && this.t > .85) {
      if (a.watching <= 0) {
        const [x,y,seconds] = FOCUS[a.focus++ % FOCUS.length];
        a.screen = [tv[0]+x,tv[1]+y,tv[2]];
        a.watching = seconds*(2+Math.random()*3);
      }
      a.watching -= dt;
      this.look.to = a.screen;
      this.look.much = .68;
      this.look.body = .17;
    }
    if (!a.action) {
      a.next -= dt;
      if (a.next > 0) return;
      if (a.check && this.elapsed-a.check.time < 20) {
        a.action = 'check';
        a.target = a.check.at;
        a.duration = 1.8 + .6*r.stress;
        a.next = 2.8;
      } else {
        const options=FIDGETS.filter(([name])=>name!==a.last);
        const lounge=r.stress<.13 && a.last!=='recline' && (!a.index || Math.random()<.24);
        [a.action,a.duration]=lounge ? ['recline',24+Math.random()*17] :
          options[Math.floor(Math.random()*options.length)];
        a.index++;
        a.last=a.action;
        a.next=9+Math.random()*16;
        a.side=Math.random()<.5?-1:1;
        if (r.stress > .28 && (a.action==='doze' || a.action==='stretch')) a.action='lean';
      }
      a.check = null;
      a.release = 0;
      a.age = 0;
    }
    a.age += dt;
    if (a.age >= a.duration) a.action = null;
    if (a.action === 'check') {
      this.look.to = a.target;
      this.look.much = (.5 + .35*r.stress) * smooth(a.age,0,.42) * (1-smooth(a.age,a.duration-.7,a.duration));
      this.look.body = .34;
    }
  }

  // Keep the cadence of the walk while bringing the elbows alongside the
  // ribs. Apply before reaching and contact poses so those have final say.
  relaxArms(dt) {
    if (!this.sock) return;
    const moving=this.state==='walk' && !this.walk?.haste;
    const casual=moving || ['watch','listen','settle','halt','ponder','reach','radio','fume','turn'].includes(this.state);
    const target=this.state==='rise' ? smooth(this.clipT,.42,1.1) :
      casual && !this.fright && !this.hasProp ? 1 : 0;
    this.armEase+=clamp(target-this.armEase,-dt*5,dt*5);
    if (!this.armEase) return;
    const sn=Math.sin(this.chestFacing), cs=Math.cos(this.chestFacing);
    const ahead=[sn,0,cs], lateral=[cs,0,-sn], torso=this.wp[this.B.spine_03];
    for (const side of ['l','r']) {
      const shoulder=this.B['upperarm_'+side], elbow=this.B['lowerarm_'+side], wrist=this.B['hand_'+side];
      const out=side==='l'?1:-1;
      const a=this.wp[shoulder], b=this.wp[elbow], c=this.wp[wrist];
      // The wrist trails the elbow by the delay already in the capture.
      const swing=dot(sub(c,a),ahead);
      const upper=clamp(.65*dot(sub(b,a),ahead)-.026,-.115,.06);
      const lower=clamp(swing*.72-upper,upper+.028,upper+.093);
      const guide=(joint,tip,forward,width)=>{
        const from=this.wp[joint], segment=sub(this.wp[tip],from);
        const x=out*width-dot(sub(from,torso),lateral);
        const y=-Math.sqrt(Math.max(.001,dot(segment,segment)-forward*forward-x*x));
        const dir=add(add(mul(ahead,forward),mul(lateral,x)),[0,y,0]);
        this.turnAt(joint,qmix([0,0,0,1],between(segment,dir),this.armEase));
      };
      const drift=out*dot(sub(b,torso),lateral)-.26;
      guide(shoulder,elbow,upper,.228+clamp(.24*drift,-.008,.022));
      guide(elbow,wrist,lower,.228+clamp(.21*drift,-.008,.022));
      // Let the fingers hang instead of keeping the splayed wrist of
      // the original capture. The bind mesh has both arms out to the sides.
      const bind=this.D.inv_bind, i=wrist*12;
      const palm=qrot(this.wr[wrist],[out*bind[i],out*bind[i+4],out*bind[i+8]]);
      const hang=add(sub(this.wp[wrist],this.wp[elbow]),[0,-.075,0]);
      this.turnAt(wrist,qmix([0,0,0,1],between(palm,hang),.82*this.armEase));
    }
  }

  // A small rise of the shoulders reads from behind even when he is sitting.
  // Drive it and the chest from the same breath, before hand constraints.
  breathing() {
    const B = this.B;
    if (B.spine_03 === undefined) return;
    const {phase,stress} = this.respiration;
    const inhale = .5-.5*Math.cos(phase+.25*(1-Math.cos(phase)));
    const lift = (.065+.11*stress)*inhale;
    const side = qrot(this.wr[B.spine_03], this.sideAxis ?? (this.sideAxis = this.axisOf(B.spine_03, [1, 0, 0])));
    this.turnAt(B.spine_03, qaxis(unit(side), -.18*lift));
    for (const s of ['l','r']) {
      const shoulder = B['clavicle_'+s];
      if (shoulder === undefined) continue;
      const out = sub(this.wp[B['upperarm_'+s]], this.wp[shoulder]);
      this.turnAt(shoulder, qaxis(unit(cross(out,[0,1,0])),lift));
    }
  }

  // Seated accents on top of the original motion capture. His hips and
  // feet stay planted. Look targets remain the gaze controller's job.
  fidget() {
    const {age:t, duration, action, side, release} = this.idle;
    const B = this.B;
    const fade = 1-smooth(release,0,.58);
    const w = fade*smooth(t,0,.82)*(1-smooth(t,duration-.86,duration));
    const forward = [Math.sin(this.seat.yaw),0,Math.cos(this.seat.yaw)];
    const across = [forward[2],0,-forward[0]];
    let lean = 0, roll = 0, nod = 0, tilt = 0;
    switch (action) {
      case 'recline': {
        // Lead with his right hand. While the hand braces him, shift his
        // weight along the seat, tuck one leg after the other, then settle
        // his shoulder. On waking his elbow pushes him upright first.
        const settle=(a,b)=>fade*smooth(t,a,b)*(1-smooth(t,duration-b,duration-a));
        const slide=settle(.32,2.38), u=settle(1.05,3.8);
        const wp=this.wp;
        const align=(root,tip,direction,mix)=>{
          const turn=between(sub(wp[tip],wp[root]),direction);
          this.turnAt(root,qmix([0,0,0,1],turn,mix));
        };
        const axis=(bone,direction,mix)=>{
          const i=bone*12, inv=this.D.inv_bind;
          const sign=bone===B.hand_r?-1:1;
          const fingers=qrot(this.wr[bone],[sign*inv[i],sign*inv[i+4],sign*inv[i+8]]);
          this.turnAt(bone,qmix([0,0,0,1],between(fingers,direction),mix));
        };
        this.turnAt(this.pelvis,qaxis(forward,1.10*u));
        this.turnAt(B.spine_01,qaxis(forward,.255*u));
        this.turnAt(B.spine_02,qaxis(forward,.139*u));
        this.turnAt(B.neck_01,qaxis(forward,-.055*u));
        this.turnAt(B.head,qyaw(.15*u));
        for(const point of wp) {
          point[0]+=.355*slide;
          point[1]+=.086*u+.033*Math.sin(Math.PI*slide);
          point[2]-=.017*slide;
        }
        for(const leg of this.legs) {
          const left=leg.s==='l', lag=left?0:.35;
          const lift=settle(.97+lag,2.15+lag), fold=settle(1.55+lag,3.08+lag);
          leg.cushion=lift;
          leg.clearance=settle(1.38+lag,2.1+lag)*(1-settle(2.42+lag,3.8));
          // Knees come forward as the feet clear the front lip, then
          // shins sweep back onto the seat, one resting above the other.
          align(leg.thigh,leg.calf,[-.29,.68,-.82],lift);
          align(leg.calf,leg.foot,[-.72,-.48,-.38],lift);
          align(leg.thigh,leg.calf,[-.84,left?-.08:.13,left?-.65:-.53],fold);
          align(leg.calf,leg.foot,[-.71,left?-.1:.02,left?.94:.87],fold);
          // Both socks turn with the shins, rather than holding the
          // planted pose once the ankles have cleared the lip.
          const i=leg.foot*12, inv=this.D.inv_bind;
          const local=k=>qrot(this.wr[leg.foot],[inv[i+k],inv[i+k+4],inv[i+k+8]]);
          const toes=unit([left?-.31:-.28,-.03,-1]);
          const facing=between(local(2),toes);
          const up=qrot(facing,local(1));
          const roll=Math.atan2(dot(toes,cross(up,[1,0,0])),up[0]);
          this.turnAt(leg.foot,qmix([0,0,0,1],qmul(qaxis(toes,roll),facing),fold));
        }
        const brace=settle(0,1.14), rest=settle(1.52,3.6);
        align(B.upperarm_r,B.lowerarm_r,[.7,-.65,-.25],brace);
        align(B.lowerarm_r,B.hand_r,[.42,-.45,-.66],brace);
        axis(B.hand_r,[.87,-.2,-.25],brace);
        align(B.upperarm_r,B.lowerarm_r,[.08,-.08,-.96],rest);
        align(B.lowerarm_r,B.hand_r,[.61,.48,.62],rest);
        axis(B.hand_r,[.54,.48,.65],rest);
        align(B.upperarm_l,B.lowerarm_l,[-.54,-.27,-.88],u);
        align(B.lowerarm_l,B.hand_l,[.24,-.91,-.36],u);
        axis(B.hand_l,[.38,-.6,-.32],u);
        break;
      }
      case 'shift':
        roll = side*.16*w;
        lean = .085*w;
        tilt = -.14*w*side;
        break;
      case 'lean':
        lean = .26*w;
        nod = -.18*w;
        break;
      case 'doze': {
        const droop = smooth(t,0,2.1)*(1-smooth(t,2.12,2.52));
        nod = fade*(.41*droop-.07*smooth(t,2.32,2.55)*(1-smooth(t,2.56,3)));
        tilt = -.17*side*fade*droop;
        lean = .09*fade*droop;
        break;
      }
      case 'stretch':
        lean = -.085*w;
        tilt = .25*w*side;
        nod = -.18*w;
        break;
      case 'scratch':
        lean = .16*w;
        tilt = -.2*side*w;
        nod = .08*w;
        break;
      case 'check': lean = .11*w; break;
    }
    if (B.spine_01 !== undefined) this.turnAt(B.spine_01,qmul(qaxis(across,lean),qaxis(forward,roll)));
    this.turnAt(B.neck_01 ?? B.head,qmul(qaxis(across,nod),qaxis(forward,tilt)));
    if (action === 'scratch') this.scratch(side,w, t);
  }

  // The wrist arcs around the shoulder on its way from lap to nape.
  // The outside elbow pole keeps the forearm clear of the face.
  scratch(side, w, t) {
    if (w < .0001) return;
    const s = side < 0 ? 'l' : 'r';
    const B = this.B, wp = this.wp;
    const up = B['upperarm_'+s], low = B['lowerarm_'+s], hand = B['hand_'+s];
    const root = wp[up], neck = wp[B.neck_01 ?? B.head];
    const wrist = add(neck,[side*.23,.094+.014*Math.sin(t*16),.026]);
    const pole = add(root,[side*.42,-.19,-.13]);
    const {mid,end} = twoBone(root,wrist,pole,len(sub(wp[low],root)),len(sub(wp[hand],wp[low])));
    // Interpolate rotations to a solved pose. Solving each intermediate
    // wrist position would pass close to the elbow's singularity.
    const ease = q => qmix([0,0,0,1],q,w);
    const undo = q => [-q[0],-q[1],-q[2],q[3]];
    const upper = ease(between(sub(wp[low],root),sub(mid,root)));
    // Swing around the ribs before reaching inward.
    const arc = qyaw(-side * .82 * Math.sin(w*Math.PI));
    const lower = qmul(arc,ease(between(sub(wp[hand],wp[low]),sub(end,mid))));
    const knuckle = B['middle_01_'+s];
    if (knuckle !== undefined) {
      const toward = sub(add(neck,[side*.084,.05,.029]),end);
      const palm = qmul(arc,ease(between(sub(wp[knuckle],wp[hand]),toward)));
      this.turnAt(hand,qmul(undo(lower),palm));
    }
    this.turnAt(low,qmul(undo(upper),lower));
    this.turnAt(up,upper);
  }

  // ---------------------------------------------------------------- for the page
  /** His outline from the lamp and from the television, for his shadow on the room. After live.maps(). */
  maps(lampOn) {
    const live = this.live;
    const gl = this.gl;
    const J = this.drawn;
    const L = live.meta.lamp.at;
    const T = live.meta.tv.at;
    // what bounds him: his head, his hips, his hands and his feet, with room about each
    const pts = [];
    for (const b of [this.B.head, this.pelvis, this.legs[0].foot, this.legs[1].foot, this.B.hand_l, this.B.hand_r]) {
      const p = b === undefined ? null : this.wp[b];
      if (!p) continue;
      for (const [x, y, z] of Man.ABOUT) pts.push([p[0] + x * 0.3, p[1] + y * 0.3, p[2] + z * 0.3]);
    }
    if (!pts.length) pts.push([J.centre[0], J.centre[1] - 0.1, J.centre[2]]);
    this.castL = live.castFrame(L, pts);
    this.castT = live.castFrame([T[0], T[1], T[2] - 0.45], pts);
    // (his outline, and how near the light he is in it: kept as the greater of what is drawn)
    const pr = live.prog.cast;
    gl.disable(gl.DEPTH_TEST);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(pr.p);
    gl.uniformMatrix4fv(pr.u.uPlace, false, Man.IDENTITY);
    gl.uniform3fv(pr.u.uBoxLo, J.meta.box.lo);
    gl.uniform3fv(pr.u.uBoxHi, J.meta.box.hi);
    gl.uniform3f(pr.u.uLagHair, 0, 0, 0);
    gl.uniform3f(pr.u.uLagGown, 0, 0, 0);
    if (pr.u.uDQ) gl.uniform1f(pr.u.uDQ, J.meta.dqs ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, J.bones);
    gl.uniform1i(pr.u.uBones, 0);
    for (const [mask, frame, on] of [[this.lampMask, this.castL, lampOn], [this.tvMask, this.castT, true]]) {
      if (!on) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, mask.f);
      gl.viewport(0, 0, live.maskSize, live.maskSize);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniformMatrix4fv(pr.u.uVP, false, frame.vp);
      gl.uniform3fv(pr.u.uCastFrom, frame.at);
      gl.uniform2f(pr.u.uCastRange, frame.mid - frame.span / 2, 1 / frame.span);
      for (const part of J.parts) {
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, part.type, 0);
      }
      gl.bindTexture(gl.TEXTURE_2D, mask.t);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindTexture(gl.TEXTURE_2D, J.bones);
    }
    if (pr.u.uDQ) gl.uniform1f(pr.u.uDQ, 0);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** What the room's shader is told, so that it takes his shadow. `unit`: the first texture unit that is free. */
  roomUniforms(pr, unit, show) {
    const gl = this.gl;
    const live = this.live;
    const bind = (name, t) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(pr.u[name], unit++);
    };
    bind('uJoLamp', this.lampMask.t);
    bind('uJoTv', this.tvMask.t);
    // (No shadow on the room until it is known where the lights' straight light is in it: live.js, `seenOf`.)
    const seen = !!live.seen?.get(live.pictures.depth16);
    if (!show || !this.castL) {
      gl.uniform4f(pr.u.uJoL, 1, 0, 0, 0);
      gl.uniform4f(pr.u.uJoT, 1, 0, 0, 0);
      gl.uniform4f(pr.u.uJoFoot0, 0, 0, 0, 0);
      gl.uniform4f(pr.u.uJoFoot1, 0, 0, 0, 0);
      gl.uniform4f(pr.u.uJoUnder, 0, 0, 0, 0);
      return unit;
    }
    gl.uniformMatrix4fv(pr.u.uJoLampVP, false, this.castL.vp);
    gl.uniformMatrix4fv(pr.u.uJoTvVP, false, this.castT.vp);
    // (from each light: how far the middle of him is, how deep he is, texels of his outline's map across a slope of one, how much his shadow takes)
    gl.uniform4f(pr.u.uJoL, this.castL.mid, this.castL.span, this.castL.perSlope, seen ? Man.LAMP_TAKES : 0);
    gl.uniform4f(pr.u.uJoT, this.castT.mid, this.castT.span, this.castT.perSlope, seen ? Man.TV_TAKES : 0);
    // (his feet on the boards, when he is on them; seated, his feet are under the couch's edge from here)
    const fh = this.root.y + this.meta.footHeight;
    const foot = (i) => {
      const f = this.wp[this.legs[i].foot];
      return [f[0], 0, f[2] + 0.05, clamp(1 - (f[1] - fh - 0.02) / 0.07, 0, 1) * Man.FOOT_DARK];
    };
    gl.uniform4fv(pr.u.uJoFoot0, foot(0));
    gl.uniform4fv(pr.u.uJoFoot1, foot(1));
    const p = this.wp[this.pelvis];
    gl.uniform4f(pr.u.uJoUnder, p[0], 0, p[2], Man.UNDER_DARK * clamp((p[1] - 0.7) / 0.2, 0, 1));
    return unit;
  }

  /** What he has been doing, moment by moment (for measuring him): the last minute of it. */
  record(dt) {
    const f = (i) => [...this.wp[this.legs[i].foot]];
    this.clock = (this.clock ?? 0) + dt;
    this.trace.push({ t: this.clock, state: this.state, pelvis: [...this.wp[this.pelvis]], l: f(0), r: f(1), down: this.legs.map((l) => l.down && !l.step), head: this.headYaw, chest: this.chestFacing, root: [this.root.x, this.root.z, this.root.yaw], anger: this.anger });
    const keep = this.traceMax ?? 4000;
    if (this.trace.length > keep) this.trace.splice(0, this.trace.length - keep);
  }
}
Man.IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
Man.VOICE_GAP = 2.5;            // seconds: her voice again sooner than this after the one he took is no new step (`hearVoice`)
// (The kick: false, and he goes on switching the lamp on. scripts/proof/17-jo-room.mjs shows he stays in the room through it.)
Man.KICKS = true;
Man.LAMP_FALLS = [0.777, 0.629];      // the way the lamp goes over (x, z), as it was rendered going over
// (How wide the lights are is the room's: Live.LAMP_WIDE, SHADE_WIDE, TV_WIDE.)
Man.LAMP_TAKES = 1.0;     // how much of the lamp's straight light his shadow takes away at its darkest
Man.TV_TAKES = 0.9;
Man.ABOUT = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
Man.FOOT_DARK = 0.6;
// (A rebuilt Jo, with a run: scripts/proof/26-jo-rebuild.py.)
Man.ASSET = null;       // which of his packed numbers to load (null: ./assets/live/jo-meshy.js, or jo-next.js with ?jobody=next, jo.js with ?jobody=old)
Man.WALK_PACE = 1.0;    // his walk's pace against the captured walk's (times HASTE; the capture is a brisk walk, 1.95 m/s)
Man.WALK_MOST = 0.97;   // and never faster than this share of it: faster than that, a walk is a race
Man.RUN_PACE = 1.0;     // fleeing, his run's pace against the captured run's
Man.RUN_PUSH = 4.2;     // how fast he gets up to it (m/s each second), once he faces the way he runs (turning: 2.6, as walking)
Man.RUN_TURN = 1.2;     // running, how much a turn still to make holds his speed back (walking: 0.7)
Man.RUN_FROM = 1.7;     // from this speed (m/s) his walk turns into his run,
Man.RUN_AT = 2.6;       // and from this it is all run
Man.HEEL_BACK = 0.045;  // how far behind his ankle his heel meets the floor (m)
Man.UNDER_DARK = 0.3;
Man.DOWN_LIFT = 0.13;
// Down (Finish it, `lying`): his legs turned out from the hip about their own length, apart (about the vertical),
// his feet fallen toward the door (rad); how high their lowest point lies over the boards (m); his kicks: the knee
// drawn up (rad at full), the leg scraped to the side (rad).
Man.LIE_ROLL = 0.35;
Man.LIE_SPLAY = 0.07;
Man.LIE_FOOT = 0.55;
Man.LIE_FLOOR = -0.004;
Man.LIE_KNEE = -0.07;
Man.KICK_DRAG = 0.03;
Man.KICK_SCRAPE = 0.22;   // Finish it: how far his hips' middle is above the boards as he lies on his back (m)
