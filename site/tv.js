// The television: what is on, and what it does to the room.
//
// A made-up cartoon, "The Last Hot Bowl": forty-eight generated shots, cut like television, about 110 seconds,
// then round again (scripts/proof/13-show.mjs makes the shots, scripts/proof/tv/pack.mjs packs them and measures
// the light each one throws, scripts/proof/tv/sound.mjs makes its sound). This file plays it:
//
//   the clock      the programme runs on the wall clock from the moment the page is made. Nothing restarts it:
//                  not "start over", not the countdown, not the run.
//   the picture    which shot is on, which part of it (a slow push or slide in every shot, a tremble when they
//                  ride, a jolt when something lands), and which of a talking shot's two frames (the mouth)
//   the light      S.tvLight for the room, for her and for Jo: the shot's own colour and strength, measured from
//                  the shot. It jumps at a cut and stirs a little inside a shot, as the picture does.
//   the sound      one piece as long as the programme, kept in step with the picture
//
// What the page (main.js) does with it:
//
//   const telly = new Television();                 // once
//   jobs.push(telly.load(gl, loadImage, SET));      // with the page's other pictures
//   ROOM_FRAG: ${TV_GLSL} among its uniforms, and at the marked place
//              tv = tvPicture(tv, uTvLight, in01, onScreen, uRoll);
//   S.tvLight = telly.light();                      // every frame, before the room is drawn
//   telly.bind(gl, pr.u, 5);                        // with the room program's other uniforms
//   telly.sound(ctx, node);                         // once sound may start (sound.js calls it)
//
// Everything arrives as a script or a picture (the sound is base64 in a module), so it plays where nothing may
// be fetched.
import show from './assets/tv/show.js';

/** For the room's fragment shader: the programme's picture on the glass. */
export const TV_GLSL = `
uniform sampler2D uShow;
uniform vec4 uShowAt;    // the part of the programme's sheet that is on the screen: x, y, w, h (w = 0: nothing is on)
uniform vec4 uShowK;     // how bright the picture is on the glass; 1 / the level of the light the page was given
uniform vec2 uSnow;      // the set dropped to static (QUEUE 16, house.js): how much of it, and a seed that moves on each frame
float tvSnowHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// tv: the room's television pass at this point, which on the screen is the blank lit glass. lightNow: the light
// the room has from the set at this moment (the shot's light, with whatever the page does to it: it dims as she
// arrives). The picture takes the glass (its shading, its soft edge, how far the eye holds it back) and the
// dimming, but not the light's colour: that came from this picture.
vec3 tvPicture(vec3 tv, vec3 lightNow, vec2 in01, float onScreen, float roll) {
  vec2 dx = dFdx(in01) * uShowAt.zw * 0.8;
  vec2 dy = dFdy(in01) * uShowAt.zw * 0.8;
  if (onScreen < 0.5 || uShowAt.z <= 0.0) return tv;
  if (isnan(roll) || isinf(roll)) roll = 0.0;
  vec2 q = vec2(in01.x, roll != 0.0 ? fract(in01.y + roll) : in01.y);
  vec3 pic = textureGrad(uShow, uShowAt.xy + q * uShowAt.zw, dx, dy).rgb;
  pic = pow(pic, vec3(2.2));
  if (uSnow.x > 0.0) {
    // static: grain the size of a broadcast line, and the slow bar of a picture that has lost its hold
    float g = tvSnowHash(floor(q * vec2(180.0, 120.0)) + uSnow.y);
    float bar = 0.78 + 0.22 * sin(6.2832 * (q.y * 1.3 + uSnow.y * 0.0021));
    pic = mix(pic, vec3(g * g * bar), uSnow.x);
  }
  vec3 glass = tv / max(lightNow, vec3(1e-4));
  float level = dot(lightNow, vec3(0.2126, 0.7152, 0.0722)) * uShowK.y;
  return glass * pic * (uShowK.x * level);
}`;

/** How bright the picture is on the glass, against the blank white screen the room was rendered with. */
const GLASS = 1.9;
/** The room's light from the set, over what was measured (one number for the whole programme). */
const ROOM = 1.0;
/** The sound's level into the page's television filter. */
const LOUD = 0.3;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeOut = (x) => 1 - (1 - x) * (1 - x);
/** A number from 0 to 1 for a whole number: the same one every time. */
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export class Television {
  constructor() {
    this.show = show;
    this.t0 = performance.now();
    this.held = null;
    this.at = 0;
    this.texture = null;
    this.blank = null;
    this.set = 'full';
    this.last = null;
    this.calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // A talking shot's mouth: open and shut on a grid of tenths of a second, in runs as syllables come: one or
    // two open, one shut, now and then a breath.
    for (const s of show.shots) {
      if (s.b < 0) continue;
      const slots = [];
      let k = s.n * 17;
      for (let open = true; slots.length < s.seconds * 10 + 2; open = !open) {
        const r = hash(k++);
        const n = open ? (r < 0.55 ? 1 : 2) : r < 0.72 ? 1 : r < 0.9 ? 2 : 4;
        for (let i = 0; i < n; i++) slots.push(open);
      }
      s.slots = slots;
    }
    this.ctx = null;
    this.playing = null;
    this.checked = 0;
    this.sounds = import('./assets/tv/sound.js').then((m) => m.default).catch(() => null);
    // (for the captures, and for looking: __tv.hold(31.2), __tv.release(), __tv.state())
    if (typeof window !== 'undefined') window.__tv = this;
  }

  /** Where the programme is, in seconds from its start. */
  get time() {
    if (this.held !== null) return this.held;
    return (((performance.now() - this.t0) / 1000) % show.seconds + show.seconds) % show.seconds;
  }

  /** Stops the programme at a moment (seconds, or `{ shot: n, at: 0..1 }`): for a still. */
  hold(to) {
    if (typeof to === 'object' && to !== null) {
      const s = show.shots.find((x) => x.n === to.shot) ?? show.shots[0];
      this.held = s.at + s.seconds * clamp01(to.at ?? 0.5);
    } else this.held = ((Number(to) % show.seconds) + show.seconds) % show.seconds;
    this.last = null;
  }

  /** Lets it run again, from where it was stopped. */
  release() {
    if (this.held === null) return;
    this.t0 = performance.now() - this.held * 1000;
    this.held = null;
    this.last = null;
  }

  /** The shot that is on, what part of it, which frame, and its light: once for each moment. */
  frame() {
    const t = this.time;
    if (this.last && this.last.t === t) return this.last;
    const shots = show.shots;
    let i = this.at;
    if (t < shots[i].at) i = 0;
    while (i < shots.length - 1 && t >= shots[i + 1].at) i++;
    this.at = i;
    const s = shots[i];
    const local = t - s.at;
    const u = clamp01(local / s.seconds);
    // The frame's move: a push eases to its end as a camera does; a slide keeps its pace.
    const [from, to] = show.moves[s.move] ?? show.moves.still;
    const e = from[2] !== to[2] ? easeOut(u) : u;
    let cx = lerp(from[0], to[0], e);
    let cy = lerp(from[1], to[1], e);
    let size = lerp(from[2], to[2], e);
    // (A cartoon is drawn twelve times a second: what trembles and flaps does so on that beat.)
    const beat = Math.floor(t * 12);
    let flash = 1;
    if (!this.calm) {
      if (s.fx === 'shake') {
        // they are riding: the frame trembles
        size = Math.min(size, 0.975);
        cx += (hash(beat * 3 + s.n) - 0.5) * 0.012;
        cy += (hash(beat * 5 + s.n + 9) - 0.5) * 0.018;
      } else if (s.fx === 'thud') {
        // something lands: one jolt, and it settles
        size = Math.min(size, 0.94);
        cy += Math.exp(-local * 7) * Math.cos(local * 34) * 0.028;
      } else if (s.fx === 'flash') {
        // lightning: two strokes
        for (const at of [0.22, 0.5, 0.62]) flash += 1.5 * Math.exp(-Math.max(0, local - at) * 16) * (local >= at ? 1 : 0);
      }
    }
    const half = size / 2;
    cx = Math.min(1 - half, Math.max(half, cx));
    cy = Math.min(1 - half, Math.max(half, cy));
    // The mouth: the shot's other frame, while a syllable is open.
    const flap = s.b >= 0 && local > 0.1 && local < s.seconds - 0.12 && s.slots[Math.floor(local * 10)];
    const cell = flap ? s.b : s.a;
    const [cw, ch] = show.cell;
    const g = show.gutter;
    const W = show.cols * cw;
    const H = show.rows * ch;
    const x = (cell % show.cols) * cw + g + (cx - half) * (cw - 2 * g);
    const y = Math.floor(cell / show.cols) * ch + g + (cy - half) * (ch - 2 * g);
    const rect = [x / W, y / H, (size * (cw - 2 * g)) / W, (size * (ch - 2 * g)) / H];
    // The light: the shot's, from what is on the screen at the start of its move to what is on at the end; a
    // shade different with the mouth open; the lightning; and the small unevenness of a picture that is being
    // shown, in steps.
    const k = ROOM * (flap ? s.flap ?? 1 : 1) * flash * (1 + (hash(beat * 7 + 3) - 0.5) * 0.03);
    const light = [0, 1, 2].map((c) => lerp(s.light[c], s.light[c + 3], e) * k);
    this.last = { t, shot: s, index: i, local, u, cell, flap: !!flap, rect, light, flash };
    this.resync();
    return this.last;
  }

  /** What the page gives the room as S.tvLight: linear RGB, [1, 1, 1] the white the room was rendered under. */
  light() {
    // (her, for one frame: tvflash.js. The light she throws instead of the programme's.)
    if (this.flashing) return this.flashing.light;
    const l = this.frame().light;
    // (static: a flickering grey; the two black frames of a channel change: nearly nothing)
    if (this.black > performance.now()) return [0.02, 0.02, 0.025];
    const s = this.snowLevel;
    if (s <= 0) return l;
    const g = 0.55 * (0.75 + 0.5 * hash(Math.floor(performance.now() / 33)));
    return l.map((c) => c + (g - c) * s);
  }

  /** How much of the glass is static now (0..1): `snow`. */
  get snowLevel() {
    const left = (this.snowUntil ?? 0) - performance.now();
    if (left <= 0) return 0;
    return Math.min(1, left / 120, (performance.now() - this.snowFrom) / 40);
  }

  /** The set drops to static for a while (QUEUE 16, house.js): picture, light and sound. */
  snow(seconds = 0.5) {
    this.snowFrom = performance.now();
    this.snowUntil = this.snowFrom + seconds * 1000;
    if (this.gain && this.ctx) {
      const now = this.ctx.currentTime;
      this.gain.gain.cancelScheduledValues(now);
      this.gain.gain.setTargetAtTime(LOUD * 0.1, now, 0.01);
      this.gain.gain.setTargetAtTime(LOUD, now + seconds, 0.05);
    }
  }

  /** The set changes channel by itself (QUEUE 16, house.js): two black frames, then 7 to 20 shots further on. */
  channel() {
    const shots = show.shots;
    const to = shots[(this.at + 7 + Math.floor(Math.random() * 14)) % shots.length];
    const t = to.at + 0.05;
    if (this.held !== null) this.held = t;
    else this.t0 = performance.now() - t * 1000;
    this.last = null;
    this.black = performance.now() + 70;
    this.rollFrom = performance.now() + 70;
    if (this.ctx) this.play();
    return to.n;
  }

  /** The picture's roll just after a channel change (0..1 of the screen, 0: none), for the room pass's uRoll. */
  get roll() {
    const u = (performance.now() - (this.rollFrom ?? -1e9)) / 300;
    return u > 0 && u < 1 ? (1 - u) * (1 - u) * 0.6 : 0;
  }

  /** Loads the sheet with the page's own picture loader (so it counts toward the page's loading, and a failure is named). */
  async load(gl, loadImage, set = 'full') {
    this.set = set === 'half' ? 'half' : 'full';
    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    // (the page's loader looks in assets/<set>/: the programme's sheets are beside it, in assets/tv/)
    const img = await loadImage(`../tv/${show.files[this.set]}`);
    if (!img) return;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
    // The screen is a few hundred points wide, a shot on the sheet up to five hundred: smaller copies, so that a
    // slow push does not crawl. No further down than the gutter between two shots covers.
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, this.set === 'half' ? 2 : 3);
    this.texture = t;
  }

  /** The room program's uniforms for the picture (`u`: its uniform locations by name), on a texture unit. */
  bind(gl, u, unit) {
    const f = this.frame();
    if (this.flashing) {
      // Her, for one frame (tvflash.js `flash`): her picture on the whole glass, through the same glass as the
      // programme's; no static, no roll. The programme's clock runs on under it.
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.flashing.texture);
      gl.uniform1i(u.uShow, unit);
      gl.uniform4f(u.uShowAt, 0, 0, 1, 1);
      gl.uniform4f(u.uShowK, GLASS, 1 / Math.max(luma(this.flashing.light), 1e-4), 0, 0);
      gl.uniform2f(u.uSnow, 0, 0);
      this.flashing.bound = (this.flashing.bound ?? 0) + 1;
      return;
    }
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.texture ?? this.blank);
    gl.uniform1i(u.uShow, unit);
    if (this.texture) gl.uniform4fv(u.uShowAt, f.rect);
    else gl.uniform4f(u.uShowAt, 0, 0, 0, 0);
    gl.uniform4f(u.uShowK, this.black > performance.now() ? 0 : GLASS * f.flash, 1 / Math.max(luma(f.light), 1e-4), 0, 0);
    gl.uniform2f(u.uSnow, this.snowLevel, Math.floor(performance.now() / 33) % 997);
  }

  // ---------------------------------------------------------------- sound
  /** Once sound may start: the programme's sound, into `out` (the page's filter for the set across the room). */
  async sound(ctx, out) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = LOUD;
    this.gain.connect(out);
    const data = await this.sounds;
    if (!data) return;
    try {
      const raw = atob(data.mp3);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      this.buffer = await new Promise((res, rej) => ctx.decodeAudioData(bytes.buffer, res, rej));
    } catch {
      // Not decoded: the set is silent.
      return;
    }
    this.play();
  }

  /** Starts the sound where the picture is. It ends with the programme, and is started again. */
  play() {
    const ctx = this.ctx;
    if (!ctx || !this.buffer) return;
    const now = ctx.currentTime;
    const old = this.playing;
    if (old) {
      old.src.onended = null;
      old.g.gain.setValueAtTime(old.g.gain.value, now);
      old.g.gain.linearRampToValueAtTime(0, now + 0.04);
      old.src.stop(now + 0.06);
    }
    const at = Math.min(this.time, Math.max(0, this.buffer.duration - 0.05));
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + 0.04);
    src.connect(g).connect(this.gain);
    src.start(now, at);
    this.playing = { src, g, from: now - at };
    src.onended = () => {
      if (this.playing && this.playing.src === src) this.play();
    };
  }

  /** Now and then: is the sound where the picture is? (A tab that was put away comes back with the two apart.) */
  resync() {
    const p = this.playing;
    if (!p || this.held !== null || this.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - this.checked < 1500) return;
    this.checked = now;
    const len = show.seconds;
    let apart = (this.ctx.currentTime - p.from - this.time) % len;
    if (apart > len / 2) apart -= len;
    if (apart < -len / 2) apart += len;
    if (Math.abs(apart) > 0.3) this.play();
  }

  /** For the checks: where it is and what it is showing. */
  state() {
    const f = this.frame();
    return { time: f.t, shot: f.shot.n, move: f.shot.move, fx: f.shot.fx ?? null, flap: f.flap, cell: f.cell, rect: f.rect, light: f.light, held: this.held !== null, picture: !!this.texture, sound: !!this.buffer, playing: !!this.playing, seconds: show.seconds, shots: show.shots.length };
  }
}
