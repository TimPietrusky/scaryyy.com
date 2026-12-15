import { Foley } from './foley.js';
import { Plasma } from './plasma.js';
import { mixClip } from './clip-mix.js';
import { replies } from './progression.js';
/** True under automation (navigator.webdriver): the page plays nothing through the speakers. `?audible=1` overrides. */
export const SILENT = typeof navigator !== 'undefined' && !!navigator.webdriver && !/[?&]audible=1\b/.test(typeof location !== 'undefined' ? location.search : '');
// The proof's sound. Every sound is an mp3 held as base64 in a module beside the page
// (scripts/proof/18-sound-pack.mjs): a module arrives wherever the page's own scripts do, also where the page
// may fetch nothing (connect-src 'none'). assets/audio/fx.js and radio.js are waited for before the
// first tap; assets/audio/beds.js holds the two long beds and is not: they start when they have come.
// Nothing plays before the first tap. Two beds loop under everything (the room, a sparse music bed that thins
// out when the lamp is cut; the television brings its own sound, tv.js); everything else is a one-shot on an
// event. Jo's voice has a channel of its own.
const BEDS = {
  room: 0.5,
  music: 0.2,
};
// The shared effects pack also contains the hall clock, stairs and kitchen. Only load visible sources here.
const ROOM_FX = ['tv_static', 'tv_channel', 'lamp_brownout', 'door_creak_short'];
/** Jo's voice. He has one mouth: a sound of his takes over from the one before it, and all of it is in the room. */
const VOICE = new Set(['hm', 'sigh', 'grunt', 'rage', 'gasp', 'jo_scream', 'jo_scream_b', 'jo_yelp', 'jo_panic']);
/**
 * Jo's spoken lines (assets/audio/voice.js, docs/proof/voice/PLAN.md), by name: each has a take `_room` (in the
 * room, played as it is) and `_dry` (close, given the room's answer here). His one mouth, as the sounds above.
 */
const JO_LINES = ['jo_hello', 'jo_hello_b', 'jo_whos', 'jo_okay', 'jo_breath', 'jo_no', 'jo_house', 'jo_stop', 'jo_bolt', ...Object.keys(replies)];
for (const line of JO_LINES) VOICE.add(line);
/** Her takes (the Voice pad), by name: each `_room` (near, or across the room) and `_far` (the back of it). */
const HER = ['her_jo', 'her_jo_long', 'her_turn', 'her_never', 'her_sit', 'her_dont', 'her_cold', 'her_shh'];
/**
 * How loud his two screams are played: both to the same loudness (the second take is the denser one). They are
 * the loudest thing in the room; only the jump scare (scare.js, its own <audio> at full) is louder. Measured, not
 * heard: scripts/proof/19-sound-check.mjs, docs/proof/sound/.
 */
const SCREAM = { jo_scream: 0.88, jo_scream_b: 0.72 };
/**
 * The screams that are heard as where she is (PLAN.md queue item 4): each has two takes made offline with the
 * room in them (scripts/proof/24-scream-bake.py): `_room`, the living room's short echo; `_far`, muffled, from
 * out before the room, when she is outside it or at the glass (`outside`, which the page sets). A take with its
 * room in it is not given the room's answer again here.
 */
const AIRED = new Set(['scare', 'jo_scream', 'jo_scream_b']);
const PANIC = 0.5;
/**
 * What Jo does with his voice when he is frightened, each as parts: [sound, gain, seconds after the cue starts,
 * seconds over which it takes over from the part before]. `s.screams` counts his frights: the two takes of the
 * scream take turns, so the second fright does not sound like the first.
 */
const CUES = {
  // Seated (or half up): the gasp in, the scream out as he recoils, and panic under his getting up and out,
  // coming in under the scream's tail.
  jo_fright: (s) => {
    const cry = s.screams++ % 2 ? 'jo_scream_b' : 'jo_scream';
    return [['gasp', 0.55, 0], [cry, SCREAM[cry], 0.28], ['jo_panic', PANIC, 0.28 + s.seconds(cry) - 0.35, 0.35]];
  },
  // On his feet already (at the lamp, on his way): the gasp, one short sharp shout, and the same panic.
  jo_shock: (s) => [['gasp', 0.55, 0], ['jo_yelp', 0.66, 0.28], ['jo_panic', PANIC, 0.28 + s.seconds('jo_yelp') - 0.08, 0.1]],
  // Seated, having heard her voice twice or more (jo.js `startle`): the gasp, the scream, then "...no. No no no"
  // before the panic takes him out.
  jo_fright_no: (s) => {
    const cry = s.screams++ % 2 ? 'jo_scream_b' : 'jo_scream';
    const no = 0.28 + s.seconds(cry) - 0.15;
    return [['gasp', 0.55, 0], [cry, SCREAM[cry], 0.28], ['jo_no', 0.7, no, 0.15], ['jo_panic', PANIC, no + s.seconds(s.aired('jo_no')) - 0.3, 0.3]];
  },
  // He bolts without having seen her (her voice, jo.js `bolt`): the shout, and the panic under it out of the door.
  jo_bolt_run: (s) => [['jo_bolt', 0.75, 0], ['jo_panic', PANIC, s.seconds(s.aired('jo_bolt')) - 0.2, 0.2]],
};

/** base64 to bytes, here (fetch('data:...') is refused where nothing may be fetched). */
function bytesOf(b64) {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * The living room's answer to a voice, made here: a third of a second of dying noise, the same every time.
 * (A scream recorded close and dry, played as it is, is in the listener's ear and not in the room.)
 */
function roomAnswer(ctx) {
  const len = Math.floor(ctx.sampleRate * 0.34);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 20261209;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    const first = Math.floor(ctx.sampleRate * (0.007 + 0.004 * c));
    let low = 0;
    for (let i = first; i < len; i++) {
      // (the walls give back less of the top than of the body: a soft low-pass on the noise)
      low += (rnd() - low) * 0.4;
      d[i] = low * Math.exp((-6.9 * (i - first)) / (len - first));
    }
  }
  return buf;
}

export class Sound {
  constructor(files) {
    // (`files`: the list the page used to fetch from. Kept for whoever passes it; the modules say what there is.)
    this.files = files ?? {};
    this.data = {};
    this.buffers = {};
    this.decoding = {};
    this.arrived = { fx: false, beds: false };
    this.bedOn = {};
    this.ctx = null;
    this.muted = false;
    this.lampOn = true;
    this.mouth = [];
    this.screams = 0;
    /** Is she out before the room (outside it, or at the glass)? The page says, every frame: it picks the screams' takes. */
    this.outside = false;
    /** Where each scream begins, seconds into it (fx.js `ONSET`, librosa): a scream is started so that this lands on its moment. */
    this.onset = {};
    // (seconds this browser's decoder put before a sound's start, by name: see `decode`)
    this.lag = {};
    this.length = {};
    /** What was played, and when (the context's clock): for the checks, and to render a run again. */
    this.log = [];
    /**
     * The jump scare's scream as it last started, for whoever moves a face to it (see envelope()): `ctx`, the
     * moment on the context's clock; `now`, the same moment as performance.now() would give it, and later by
     * the way to the loudspeaker where the browser says how long that is; `seconds`, how long the scream is.
     * null until one has sounded (and it does not sound while muted: the face then has only its own clock).
     */
    this.scareAt = null;
    this.envelopes = {};
    /** The clip the next scare at the glass is (scare3d.js `clipPlan`), set by the scare as it begins: `scare()` plays it. */
    this.clipNext = null;
    /** What of the scare is sounding (its scream and its stinger's layers): `scareCut()` cuts them dead. */
    this.screaming = [];
    /** The last stinger's draw: the next is not the same (`sting`). */
    this.lastSting = { cracks: '', shift: 99 };
  }

  /**
   * Brings the sounds in (before the tap, so the tap does not wait); they are decoded once sound may start.
   * The one-shots are waited for; the beds are asked for after them and waited for by nobody.
   */
  async fetchAll(onProgress) {
    onProgress?.(0, 1);
    await Promise.all([this.take('fx'), this.take('radio')]);
    onProgress?.(1, 1);
    this.late = this.take('beds').then(() => (this.ctx ? this.decode(Object.keys(BEDS)).then(() => this.startBeds()) : undefined));
    // (her voice and Jo's lines, after the beds, waited for by nobody: assets/audio/voice.js)
    this.voiced = this.late.then(() => this.take('voice')).then(() => (this.ctx ? this.decodeVoice() : undefined));
    this.housed = this.voiced.then(() => this.take('atmosfx')).then(() => this.ctx && this.decode(ROOM_FX));
  }

  /** One sound module, as bytes. */
  async take(which) {
    try {
      const module = await (which === 'radio' ? import('./assets/audio/radio.js') : which === 'fx'
        ? import('./assets/audio/fx.js')
        : which === 'voice'
          ? import('./assets/audio/voice.js')
          : which === 'atmosfx'
            ? import('./assets/audio/atmos-fx.js')
            : import('./assets/audio/beds.js'));
      if (module.BROWNOUT) this.brownout = module.BROWNOUT;
      // (the voice's takes are kept apart: decoded a few at a time, `decodeVoice`, not all with the one-shots)
      const into = which === 'voice' ? (this.voiceData ??= {}) : this.data;
      for (const [name, b64] of Object.entries(module.default)) {
        if (which === 'atmosfx' && !ROOM_FX.includes(name)) continue;
        into[name] = bytesOf(b64);
      }
      if (module.LINES) this.lines = module.LINES;
      if (module.ONSET) Object.assign(this.onset, module.ONSET);
      if (module.LENGTH) Object.assign(this.length, module.LENGTH);
      this.arrived[which] = true;
    } catch {
      // A sound that does not arrive is a sound that is not played.
    }
  }

  decode(names) {
    const ctx = this.ctx;
    return Promise.all(
      names.map((name) => {
        if (!this.data[name]) return undefined;
        return (this.decoding[name] ??= new Promise((res, rej) => ctx.decodeAudioData(this.data[name].buffer, res, rej)).then(
          (buf) => {
            this.buffers[name] = buf;
            delete this.data[name];
            // (how late this browser's decoder puts its start: WebKit sometimes keeps the mp3 encoder's lead-in,
            // 576 samples, 13 ms, where Chrome takes it off; then it is decoded longer than it is: `LENGTH`)
            if (this.length[name] && buf.duration > this.length[name] + 0.015) this.lag[name] = Sound.LEAD_IN;
          },
          () => undefined, // Not decoded: not played.
        ));
      }),
    );
  }

  /** `given`: a context to play into instead of the page's own (an OfflineAudioContext, to render a run). */
  async start(given) {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx && !given) return;
    // (begun with sound, not muted: an iPhone's side switch does not silence it; see session())
    if (!given && !this.muted) this.session(true);
    const ctx = (this.ctx = given ?? new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    // The last stop before the speakers. Silent under automation (Playwright and the like set navigator.webdriver),
    // so that headless checks never play the game through the Mac's speakers: everything up to here still runs and
    // can be measured. Offline renders (`given`) are never silenced. `?audible=1` lets a check hear it on purpose.
    this.speaker = ctx.createGain();
    this.speaker.gain.value = !given && SILENT ? 0 : 1;
    this.speaker.connect(ctx.destination);
    this.master.connect(this.speaker);
    this.foley = new Foley(ctx, this.master);
    this.plasma = new Plasma(ctx,this.master,this.foley.noise);
    // The beds and the television's sound go through one more gain of their own: the scare's drop-out (`drop`)
    // and the ambient pre-tells' dips (`duck`) take them down, and nothing else (Jo's voice, the one-shots).
    this.amb = ctx.createGain();
    // Crossing the glass changes her own sound only. Keep the room mix at unity.
    this.amb.connect(this.master);
    // Past the page's own level, at full: the jump scare's scream alone (scare()).
    this.loud = ctx.createGain();
    this.loud.gain.value = this.muted ? 0 : 1;
    this.loud.connect(this.speaker);
    this.rendering = !!given;
    if (!given) this.startMixer();
    // The television is across the room and turned low: what reaches the ear has lost its top.
    this.tvFilter = ctx.createBiquadFilter();
    this.tvFilter.type = 'lowpass';
    this.tvFilter.frequency.value = 2400;
    this.tvFilter.connect(this.amb);
    // The music bed: with the lamp cut it loses its body (a high-pass) and falls back.
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'highpass';
    this.musicFilter.frequency.value = 20;
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 1;
    this.musicFilter.connect(this.musicGain).connect(this.amb);
    // Jo's voice: as it is, and a little of the room's answer to it.
    this.voice = ctx.createGain();
    this.voice.connect(this.master);
    const room = ctx.createConvolver();
    room.buffer = roomAnswer(ctx);
    this.voiceRoom = ctx.createGain();
    this.voiceRoom.gain.value = 1; // (measured: the answer is 12 dB under the voice itself)
    this.voice.connect(room).connect(this.voiceRoom).connect(this.master);
    // (a take of his that has its room in it already: `AIRED`)
    this.voiceDry = ctx.createGain();
    this.voiceDry.connect(this.master);
    if (ctx.state === 'suspended') ctx.resume?.().catch(() => undefined);
    // The television's programme brings its own sound, in step with its picture (tv.js), through the same filter.
    this.television?.sound(ctx, this.tvFilter);
    this.lamp(this.lampOn);
    // The one-shots first (a pad may be pressed at once), then the beds, each started when it is there.
    // Radio joins its own dial clock. Its longer decode shouldn't delay the other keys.
    this.decode(['radio']);
    this.oneShots = this.decode(Object.keys(this.data).filter((name) => name !== 'radio' && !(name in BEDS)));
    await this.oneShots;
    this.shotsIn = true;
    await this.decode(Object.keys(BEDS));
    this.startBeds();
    // (the voice, if it came before sound could start)
    if (this.voiceData) this.decodeVoice();
  }

  startBeds() {
    for (const [name, gain] of Object.entries(BEDS)) {
      if (!this.buffers[name] || this.bedOn[name]) continue;
      this.bedOn[name] = true;
      this.bed(name, gain);
    }
  }

  /** A looping bed. An mp3 has a breath of silence at each end, so a plain loop clicks: each pass fades into the next. */
  bed(name, gain) {
    const buf = this.buffers[name];
    if (!buf) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = gain;
    out.connect(name === 'tv' ? this.tvFilter : name === 'music' ? this.musicFilter : this.amb);
    (this.bedGain ??= {})[name] = out;
    const cross = Math.min(1.5, buf.duration / 4);
    // (a render has no clock to wait on: all of its passes are laid out at once)
    const all = typeof ctx.length === 'number' ? ctx.length / ctx.sampleRate : 0;
    const one = (when) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(1, when + cross);
      g.gain.setValueAtTime(1, when + buf.duration - cross);
      g.gain.linearRampToValueAtTime(0, when + buf.duration);
      src.connect(g).connect(out);
      src.start(when);
      src.stop(when + buf.duration + 0.05);
      const next = when + buf.duration - cross;
      if (all) {
        if (next < all) one(next);
      } else setTimeout(() => one(next), Math.max(0, (next - ctx.currentTime - 1) * 1000));
    };
    one(ctx.currentTime + 0.05);
    this.log.push({ call: 'bed', name, gain, t: ctx.currentTime + 0.05 });
  }

  seconds(name) {
    return this.buffers[name]?.duration ?? 0;
  }

  /**
   * A one-shot: `gain`, `delay` seconds from now. A sound of Jo's voice takes over from whatever of his is still
   * sounding then, over `over` seconds. A cue (CUES) plays its parts. Gives back what can let it go again:
   * fade(seconds) (he is out of the door: his voice goes with him) and stop(); or null if there is no sound.
   */
  play(name, { gain = 0.5, delay = 0, over = 0.06, pan = 0, into = null, quietLog = false, rate = 1, hz = 0, reflect = false } = {}) {
    const ctx = this.ctx;
    if (!ctx) return null;
    // (a tab that was put away can come back with its sound held: any sound asked for lets it go on)
    if (!this.rendering && ctx.state !== 'running') ctx.resume?.().catch(() => undefined);
    if (CUES[name]) {
      const parts = CUES[name](this).map(([part, g, after, o]) => this.play(part, { gain: g * gain, delay: delay + after, over: o, pan }));
      return { fade: (seconds, when) => parts.forEach((p) => p?.fade(seconds, when)), stop: (when) => parts.forEach((p) => p?.stop(when)) };
    }
    // Jo cannot gasp or grunt over his own words. Check scheduled time
    // too, since the landing of a book can arrive mid-sentence.
    const voiced = VOICE.has(name);
    const reply = Object.hasOwn(replies, name);
    const at = ctx.currentTime + delay;
    if (voiced && !reply && this.mouth.some(w => w.reply && w.end > at)) return null;
    const take = this.aired(name);
    const buf = this.buffers[take];
    if (!buf) {
      // (The first press is also what lets sound start, so it comes before the one-shots are decoded: it sounds as
      // soon as they are, a few frames late, rather than not at all.)
      if (!reply && this.oneShots && !this.shotsIn && !this.rendering) this.oneShots.then(() => this.play(name, { gain, delay, over, pan, into, quietLog, rate, hz, reflect }));
      return null;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    // (a take with its room in it goes out as it is; one of Jo's dry lines gets the room's answer: `aired`)
    // (`pan`: -1 hard left to 1 hard right, where the browser can: the scare's one sound in its wait)
    const panner = pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = Math.max(-1, Math.min(1, pan));
    src.playbackRate.value = rate;
    if (hz) {
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = hz;
      src.connect(lp).connect(g);
    } else src.connect(g);
    const out = panner ? g.connect(panner) : g;
    out.connect(into ?? (voiced ? (take !== name && !take.endsWith('_dry') ? this.voiceDry : this.voice) : this.master));
    if (reflect && this.foley) out.connect(this.foley.send);
    src.start(at);
    const n = this.log.length;
    const one = { g, src, gain, reply, end: at + buf.duration / rate };
    if (voiced) {
      let took = false;
      for (const was of this.mouth) {
        if (was.end <= at) continue;
        took = true;
        was.g.gain.setValueAtTime(was.gain, at);
        was.g.gain.linearRampToValueAtTime(0, at + over);
        was.src.stop(at + over + 0.02);
        was.end = at + over;
      }
      if (took) {
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(gain, at + over);
      }
      this.mouth = this.mouth.filter((was) => was.end > ctx.currentTime);
      this.mouth.push(one);
    }
    // (the clock's ticks are not logged one by one: `clock` says when it stops and starts)
    if (!quietLog) this.log.push({ call: 'play', name, take, gain, t: at, over, seconds: buf.duration / rate, rate, hz, ...(pan ? { pan } : {}) });
    if (this.log.length > 4000) this.log.splice(0, 1000);
    const letGo = (seconds, when) => {
      const t = Math.max(when ?? ctx.currentTime, at);
      if (t >= one.end) return;
      if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(t);
      else g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, seconds / 4);
      src.stop(t + seconds);
      one.end = t + seconds;
      this.log.push({ call: 'fade', of: n, name, t, seconds });
    };
    return { end: one.end, fade: (seconds = 1, when) => letGo(seconds, when), stop: (when) => {
      one.reply = false;
      letGo(0.06, when);
    }};
  }

  /**
   * The jump scare's scream (scare.js), at full and past the page's own level, as its <audio> element played it:
   * from the module, so it needs nothing of the server (an <audio> element needs byte ranges to play twice in
   * WebKit). Mute silences it. True if it sounds; false if it cannot here (scare.js then tries its <audio>).
   * With it, the stinger (`sting`), all of it on the same onset; `scream`/`sting` false leave either out (for the
   * loudness checks). Whatever of an earlier one still sounds is cut first.
   */
  scare(at, hit, { scream = true, sting = true, clip = this.clipNext } = {}) {
    const ctx = this.ctx;
    const name = this.aired('scare');
    const buf = this.buffers[name];
    if (!ctx || !buf || this.muted) return false;
    if (!this.rendering && ctx.state !== 'running') {
      ctx.resume?.().catch(() => undefined);
      return false;
    }
    // (at the glass the hit is a clip: its sound made from its own remap)
    if (clip) return this.playClip(clip, at, hit);
    // `hit`: seconds from now to the moment it is for (her face's hit, scare3d.js): the scream begins there, as it
    // is heard (its onset, and the way to the loudspeaker as the browser says it). Too late for that: it is begun
    // at once, that much into it.
    const late = this.rendering ? 0 : (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    // Never the same scream twice: played faster or slower (up to two semitones, never as the one before), and
    // most times begun past its onset, in the middle of it (`Sound.SCREAM_VARY`). `pos`: the place in the take that
    // is heard on the hit. Rendered (the loudness checks): as it is.
    const [most, apart, plain, deepest] = Sound.SCREAM_VARY;
    let semis = 0;
    let start = 0;
    if (!this.rendering) {
      for (let i = 0; i < 20; i++) {
        semis = (Math.random() * 2 - 1) * most;
        if (this.lastSemis === undefined || Math.abs(semis - this.lastSemis) >= apart) break;
      }
      this.lastSemis = semis;
      start = Math.random() < plain ? 0 : 0.04 + Math.random() * (deepest - 0.04);
    }
    const rate = Math.pow(2, semis / 12);
    const pos = this.onsetOf(name) + start;
    let when = at ?? ctx.currentTime;
    let into = start > 0 ? pos : 0;
    if (typeof hit === 'number') {
      const lead = hit - (pos - into) / rate - late;
      if (lead >= 0) when += lead;
      else into = Math.min(into - lead * rate, pos);
    }
    this.scareCut(0.004, when);
    if (scream) {
      this.layer(name, Sound.SCREAM_GAIN, rate, when, into);
      this.log.push({ call: 'scare', take: name, t: when, into, rate, start, seconds: buf.duration });
    }
    // (`now`: when the start of the take is, or would have been, heard; `onset`: seconds after that, the place of
    // it heard on the hit; `rate`: how fast it is played)
    if (!this.rendering) this.scareAt = { ctx: when, now: performance.now() + (when - ctx.currentTime + late - into / rate) * 1000, seconds: buf.duration / rate, name, onset: pos / rate, rate };
    // The stinger, its layers' onsets on the scream's (`at` + `hit` on the context's clock, the way out counted)
    if (sting) this.sting(when + (pos - into) / rate);
    return true;
  }

  /** One layer of the scare into its own gain, to the loud way out, kept so it can be cut. */
  layer(name, gain, rate, when, into = 0) {
    const ctx = this.ctx;
    const buf = this.buffers[name];
    if (!ctx || !buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    // (begun in the middle of a sound: in 4 ms, not with a click)
    if (into > 0.01) {
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(gain, when + 0.004);
    }
    src.connect(g).connect(this.loud);
    src.start(when, into);
    const one = { src, g, end: when + (buf.duration - into) / rate };
    this.screaming.push(one);
    return one;
  }

  /** Where `name` begins to be heard, seconds into its buffer as this browser decoded it (`ONSET`, and the decoder's lag). */
  onsetOf(name) {
    return (this.onset[name] ?? 0) + (this.lag[name] ?? 0);
  }

  /**
   * The stinger, every layer's onset at `on` (the context's clock): two of the three cracks (not the two of the
   * last), the weight under it (a little faster or slower each time), the cluster transposed by up to two
   * semitones either way (not as the last). Never the same twice.
   */
  sting(on) {
    const ctx = this.ctx;
    if (!ctx || !this.buffers.sting_crack_a) return;
    const now = ctx.currentTime;
    const put = (name, gain, rate) => {
      const o = this.onsetOf(name) / rate;
      let when = on - o;
      let into = 0;
      if (when < now) {
        into = (now - when) * rate;
        when = now;
      }
      if (this.layer(name, gain, rate, when, into)) this.log.push({ call: 'sting', take: name, t: when, rate, gain });
    };
    const pairs = ['ab', 'ac', 'bc'].filter((p) => p !== this.lastSting.cracks);
    const pair = pairs[Math.floor(Math.random() * pairs.length)];
    for (const c of pair) put(`sting_crack_${c}`, Sound.STING[0], 0.92 + Math.random() * 0.16);
    put('sting_sub', Sound.STING[1], 0.96 + Math.random() * 0.08);
    const shifts = [-2, -1, 0, 1, 2].filter((k) => k !== this.lastSting.shift);
    const shift = shifts[Math.floor(Math.random() * shifts.length)];
    put('sting_cluster', Sound.STING[2], Math.pow(2, shift / 12));
    this.lastSting = { cracks: pair, shift };
  }

  /** The stinger's layers as `sting` would draw them (never the pair or the shift of the last): [name, gain, rate]. */
  stingDraw() {
    const pairs = ['ab', 'ac', 'bc'].filter((p) => p !== this.lastSting.cracks);
    const pair = pairs[Math.floor(Math.random() * pairs.length)];
    const shifts = [-2, -1, 0, 1, 2].filter((k) => k !== this.lastSting.shift);
    const shift = shifts[Math.floor(Math.random() * shifts.length)];
    this.lastSting = { cracks: pair, shift };
    return [...[...pair].map((c) => [`sting_crack_${c}`, Sound.STING[0], 0.92 + Math.random() * 0.16]), ['sting_sub', Sound.STING[1], 0.96 + Math.random() * 0.08], ['sting_cluster', Sound.STING[2], Math.pow(2, shift / 12)]];
  }

  // Keep the audio clock and random choices on the page. Only plain samples and frame
  // boundaries cross to the worker. Source buffers must stay available for repeated scares.
  clipInput(plan) {
    const name = this.buffers[plan.take] ? plan.take : this.aired('scare');
    if (!this.ctx || !this.buffers[name]) return null;
    const pair = b => [b.getChannelData(0), b.getChannelData(Math.min(1,b.numberOfChannels-1))];
    const layers = [];
    for (const [key, gain, rate] of this.stingDraw()) {
      const b = this.buffers[key];
      if (b) layers.push({ pair:pair(b), gain, rate, from:this.onsetOf(key)*b.sampleRate, sampleRate:b.sampleRate });
    }
    const { sound, outEnd, gainDb, hot, drive, tears, d, audioAt } = plan;
    const spans = [];
    for (let k = 0; k < outEnd - Math.max(0, Math.round(sound.lead ?? 0)); k++) {
      const x = d[k], y = d[k+1];
      spans.push([audioAt(x), audioAt(y === x ? x+1 : y)]);
    }
    return { sr:this.ctx.sampleRate, voice:pair(this.buffers[name]), onset:this.onsetOf(name),
      layers, spans, plan:{ sound, outEnd, gainDb, hot, drive, tears } };
  }

  clipBuffer({ L, R, sr, peak, truePeak, peakBefore }) {
    const out = this.ctx.createBuffer(2, L.length, sr);
    out.copyToChannel(L, 0);
    out.copyToChannel(R, 1);
    return Object.assign(out, { peak, truePeak, peakBefore });
  }

  renderClip(plan) {
    const input = this.clipInput(plan);
    return input && this.clipBuffer(mixClip(input));
  }

  // At most one outstanding hit. A second press replaces it, including during worker startup.
  startMixer() {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(new URL('./clip-mix.js', import.meta.url), { type:'module' });
      this.mixer = worker;
      worker.onmessage = ({data}) => {
        if (this.pendingMix?.id === data.id) this.pendingMix.finish(data.result);
      };
      worker.onerror = worker.onmessageerror = () => this.stopMixer();
    } catch { /* Offline and restricted contexts use the same local mixer. */ }
  }

  stopMixer() {
    this.mixer?.terminate();
    this.mixer = null;
    this.pendingMix?.finish(null);
  }

  /**
   * The clip played, its first sample heard `hit` seconds from now (from `at` on the context's clock, if given).
   * Mixed in parallel with the windup. If a clip arrives too
   * late, it is begun that much into itself. `scareAt` as for a scream: `now` when its start is heard, `cut` when
   * it is cut dead (seconds after that).
   */
  playClip(plan, at, hit) {
    const ctx = this.ctx;
    const late = this.rendering ? 0 : (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    // (may be in the past, asked with no time to spare (a second tap): then it is begun that far into itself, so
    // what is heard keeps time with what is seen)
    const when = (at ?? ctx.currentTime) + (hit ?? 0) - late;
    this.scareCut(0.004, ctx.currentTime);
    // (asked again before it was made, a second tap in the wait: only the last is made)
    const token = (this.clipToken = (this.clipToken ?? 0) + 1);
    clearTimeout(this.pendingMix?.timer);
    this.pendingMix = null;
    const valid = () => token === this.clipToken && (this.clipNext === plan || this.rendering);
    const made = performance.now();
    const play = (buf, worker = false) => {
      if (!buf || !valid()) return;
      const now = ctx.currentTime;
      const into = Math.max(0, now - when);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = Sound.SCREAM_GAIN;
      src.connect(g).connect(this.loud);
      src.start(Math.max(when, now), into);
      this.screaming.push({ src, g, end: when + buf.duration });
      this.lastClip = buf;
      this.log.push({ call: 'clip', worker, take: plan.take, t: when, semis: plan.semis, gainDb: plan.gainDb, hot: plan.hot, drive: plan.drive, start: plan.start, peak: buf.peak, peakBefore: buf.peakBefore, ms: performance.now() - made, into });
      if (!this.rendering) this.scareAt = { ctx: when, now: performance.now() + (when - now + late) * 1000, seconds: buf.duration, name: plan.take, onset: Math.max(0, Math.round(plan.sound?.lead ?? 0)) / 60, rate: plan.rate, clip: true, cut: plan.outEnd / 60 };
    };
    if (this.rendering) play(this.renderClip(plan));
    else if (!this.mixer) setTimeout(() => { if (valid()) play(this.renderClip(plan)); }, 0);
    else {
      const input = this.clipInput(plan);
      if (!input) return false;
      const finish = result => {
        clearTimeout(this.pendingMix.timer);
        this.pendingMix = null;
        if (valid()) play(this.clipBuffer(result || mixClip(input)), !!result);
      };
      // Also recover from a stalled worker, without scheduling the same hit twice.
      const timer = setTimeout(() => this.stopMixer(), Math.max(60, (when-ctx.currentTime)*1000-30));
      this.pendingMix = { id:token, timer, finish };
      try { this.mixer.postMessage({ id:token, input }); }
      catch { this.stopMixer(); }
    }
    return true;
  }

  /** The scare's scream and stinger cut dead, over `seconds` (let go at the glass), at `at`. */
  scareCut(seconds = 0.008, at) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = Math.max(at ?? ctx.currentTime, ctx.currentTime);
    for (const one of this.screaming) {
      if (one.end <= t) continue;
      const g = one.g.gain;
      if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
      else g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + seconds);
      try {
        one.src.stop(t + seconds + 0.01);
      } catch {
        // (stopped already)
      }
      one.end = t;
    }
    if (this.screaming.length) this.log.push({ call: 'scareCut', t, seconds });
    this.screaming = this.screaming.filter((one) => one.end > t);
  }

  /**
   * The beds and the television's sound cut (`on`: down to `Sound.DROP` in 15 ms, the scare's drop-out) or back
   * (`on` false: over `seconds`, evenly to the ear), at `at`.
   */
  drop(on, at, seconds = 2) {
    const ctx = this.ctx;
    if (!ctx || !this.amb) return;
    const t = Math.max(at ?? ctx.currentTime, ctx.currentTime);
    const g = this.amb.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t);
    else {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
    }
    if (on) g.linearRampToValueAtTime(Sound.DROP, t + 0.015);
    else {
      g.exponentialRampToValueAtTime(Math.max(Sound.DROP, 1e-4) * 1.0001, t + 0.001);
      g.exponentialRampToValueAtTime(1, t + seconds);
    }
    this.log.push({ call: 'drop', level: on ? Sound.DROP : 1, t, seconds: on ? 0.015 : seconds });
  }

  /** The beds dipped by `db` for `hold` seconds and back (an ambient pre-tell): in 30 ms, out over 0.25 s. Not while they are cut. */
  duck(db = -6, hold = 0.5) {
    const ctx = this.ctx;
    if (!ctx || !this.amb || this.amb.gain.value < 0.5) return;
    const t = ctx.currentTime;
    const g = this.amb.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(Math.pow(10, db / 20), t + 0.03);
    g.setValueAtTime(Math.pow(10, db / 20), t + 0.03 + hold);
    g.linearRampToValueAtTime(1, t + 0.28 + hold);
    this.log.push({ call: 'duck', db, t, hold });
  }

  /**
   * The beds stepped down (the scare at the glass, as she is gone): `list` of [seconds from `at`, dB], each step
   * taken in 15 ms. `drop(false)` brings them back.
   */
  steps(list, at) {
    const ctx = this.ctx;
    if (!ctx || !this.amb) return;
    const t0 = Math.max(at ?? ctx.currentTime, ctx.currentTime);
    const g = this.amb.gain;
    if (g.cancelAndHoldAtTime) g.cancelAndHoldAtTime(t0);
    else {
      g.cancelScheduledValues(t0);
      g.setValueAtTime(g.value, t0);
    }
    let level = null;
    for (const [s, db] of list) {
      const t = t0 + s;
      const v = Math.pow(10, db / 20);
      if (level !== null) g.setValueAtTime(level, t);
      g.linearRampToValueAtTime(v, t + 0.015);
      level = v;
      this.log.push({ call: 'step', db, t });
    }
  }

  /** The lamp's buzz (0.2 s), past the beds' cut, at `at`. */
  buzz(at, gain = Sound.BUZZ) {
    const ctx = this.ctx;
    const buf = this.buffers.buzz;
    if (!ctx || !buf || this.muted) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.97 + Math.random() * 0.06;
    const g = ctx.createGain();
    g.gain.value = gain;
    this.foley.output(src.connect(g), -.68);
    const t = Math.max(at ?? ctx.currentTime, ctx.currentTime);
    src.start(t);
    this.log.push({ call: 'buzz', t, gain });
  }

  /**
   * The voice's takes decoded, each once: `names`, or (none given) every `_room` take, hers and Jo's, the ones
   * played most (about 56 s of sound). The rest are decoded the first time they are asked for.
   */
  get voicesReady() {
    return HER.every(name => this.buffers[name + '_room']);
  }

  decodeVoice(names) {
    const ctx = this.ctx;
    const data = this.voiceData ?? {};
    if (!ctx) return Promise.resolve();
    names ??= Object.keys(data).filter((n) => n.endsWith('_room'));
    return Promise.all(
      names.map((name) => {
        if (this.buffers[name] || !data[name]) return this.decoding[name];
        return (this.decoding[name] ??= new Promise((res, rej) => ctx.decodeAudioData(data[name].buffer, res, rej)).then(
          (buf) => {
            this.buffers[name] = buf;
            delete data[name];
          },
          () => undefined, // Not decoded: not played.
        ));
      }),
    );
  }

  /**
   * Her voice: the Voice pad (docs/proof/voice/PLAN.md). One take, never one of the last three (the first of a
   * run: "Jo..."), a pitch of its own (±1.5 semitones, as a rate, at least half a semitone from the last), panned
   * where she is across the view, and as near as she is: `at` { pan -1..1, metres from the camera, glass (out
   * before the room, near the camera) }. She has one mouth: what of hers still sounds is let go (60 ms).
   * Gives back what she says: { take, line, seconds (as played), rate, pan, near, sounded }; with no sound (not
   * begun, muted, or the voice not come yet) `sounded` is false and the rest is as it would have been, so that Jo
   * can still hear her.
   */
  whisper(at = {}) {
    const ctx = this.ctx;
    const last = (this.herLast ??= []);
    // The short and long calls of his name count as the same line.
    const line = key => key === 'her_jo_long' ? 'her_jo' : key;
    const pool = last.length ? HER.filter(t => !last.includes(line(t))) : ['her_jo', 'her_jo_long'];
    const name = pool[Math.floor(Math.random() * pool.length)];
    last.push(line(name));
    if (last.length > 3) last.shift();
    let semis;
    do semis = (Math.random() * 2 - 1) * 1.5;
    while (this.herSemis !== undefined && Math.abs(semis - this.herSemis) < 0.5);
    this.herSemis = semis;
    const rate = Math.pow(2, semis / 12);
    const ear = Math.sign(at.pan || 0) || ((this.ear ?? 1) * -1);
    if (at.glass) this.ear = ear;
    const pan = at.glass ? ear * .65 : Math.max(-.86, Math.min(.86, (at.pan ?? 0) * .86));
    const m = at.metres ?? 3;
    const near = at.glass ? 'ear' : m < Sound.NEAR[0] ? 'near' : m < Sound.NEAR[1] ? 'mid' : 'far';
    let take = `${name}_${near === 'far' ? 'far' : 'room'}`;
    const out = { take, line: this.lines?.[name] ?? '', rate, pan, near, semis, sounded: false };
    const len = (t) => (this.buffers[t]?.duration ?? this.length[t] ?? 1.5) / rate;
    if (!ctx || this.muted) return { ...out, seconds: len(take) };
    if (!this.rendering && ctx.state !== 'running') ctx.resume?.().catch(() => undefined);
    // (a take not decoded yet: the room one in its place, muffled a little further off; it is decoded for next time)
    let far = false;
    if (!this.buffers[take]) {
      this.decodeVoice([take]);
      far = near === 'far';
      take = `${name}_room`;
    }
    const buf = this.buffers[take];
    if (!buf) return { ...out, seconds: len(take) };
    const t = ctx.currentTime;
    for (const was of this.herMouth ?? []) {
      if (was.end <= t) continue;
      was.g.gain.setValueAtTime(was.g.gain.value, t);
      was.g.gain.linearRampToValueAtTime(0, t + 0.06);
      was.src.stop(t + 0.08);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    const db = near === 'ear' ? 2 : near === 'mid' ? -4 : far ? -6 : 0;
    g.gain.value = Sound.HER_GAIN * Math.pow(10, db / 20);
    let node = src.connect(g);
    if (near === 'mid' || far) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = far ? 2600 : 6000;
      node = node.connect(lp);
    }
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node = node.connect(p);
    }
    node.connect(this.master);
    if (!at.glass) node.connect(this.foley.send);
    src.start(t);
    const seconds = buf.duration / rate;
    this.herMouth = [{ g, src, end: t + seconds }];
    this.log.push({ call: 'whisper', take, t, now: performance.now(), rate, pan, near, gain: g.gain.value, seconds });
    if (this.log.length > 4000) this.log.splice(0, 1000);
    return { ...out, take, seconds, sounded: true };
  }

  /** The television hushed (Jo has muted it: -24 dB in 0.25 s), or given back (over `seconds`). */
  hushTv(on, seconds = 1.5) {
    const ctx = this.ctx;
    this.tvHushed = on;
    if (!ctx || !this.tvFilter || !this.amb) return;
    if (!this.tvHush) {
      // (made the first time it is needed: between the television's filter and the beds' gain)
      this.tvHush = ctx.createGain();
      this.tvFilter.disconnect();
      this.tvFilter.connect(this.tvHush).connect(this.amb);
    }
    const g = this.tvHush.gain;
    const t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    if (on) g.linearRampToValueAtTime(Math.pow(10, -24 / 20), t + 0.25);
    else g.linearRampToValueAtTime(1, t + seconds);
    this.log.push({ call: 'hushTv', on, t, seconds: on ? 0.25 : seconds });
  }

  /** Which take of a sound is played as where she is now (`AIRED`): the one with the room in it, if it has come. */
  aired(name) {
    if (JO_LINES.includes(name)) {
      // Jo's lines: close to the camera, dry (the room's answer is added); else the take with the room in it.
      const want = `${name}_${this.joNear ? 'dry' : 'room'}`;
      if (this.buffers[want]) return want;
      this.decodeVoice([want]);
      return this.buffers[`${name}_room`] ? `${name}_room` : name;
    }
    if (!AIRED.has(name)) return name;
    const take = `${name}_${this.outside ? 'far' : 'room'}`;
    return this.buffers[take] ? take : name;
  }

  /**
   * How loud a sound is over its length, for moving something to it (her jaw to her scream): a Float32Array with
   * one number for every 1/hz of a second, 0 to 1, where 1 is the sound's loudest step (the root mean square of
   * each step, over all its channels; nothing is smoothed). null until the sound is decoded, which it is a moment
   * after the first tap, muted or not. The array is kept: the same one comes back every time, so do not write
   * into it. With `scareAt`: `envelope(scareAt.name)[Math.floor(((performance.now() - scareAt.now) / 1000) * 60)]`.
   */
  envelope(name, hz = 60) {
    const key = `${name}@${hz}`;
    if (this.envelopes[key]) return this.envelopes[key];
    const buf = this.buffers[name];
    if (!buf) return null;
    const step = buf.sampleRate / hz;
    const out = new Float32Array(Math.ceil(buf.length / step));
    const chans = [];
    for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
    let top = 0;
    for (let i = 0; i < out.length; i++) {
      const a = Math.floor(i * step);
      const b = Math.min(buf.length, Math.floor((i + 1) * step));
      let e = 0;
      for (const d of chans) for (let j = a; j < b; j++) e += d[j] * d[j];
      out[i] = Math.sqrt(e / Math.max(1, (b - a) * chans.length));
      top = Math.max(top, out[i]);
    }
    if (top > 0) for (let i = 0; i < out.length; i++) out[i] /= top;
    return (this.envelopes[key] = out);
  }

  /**
   * An iPhone has a switch on its side that silences a page's sound made this way (Web Audio) and not an
   * <audio> element's. Whoever taps "Begin" with sound has asked for sound: the page says so to the phone
   * (`playback`), and takes it back when it is muted (`auto`). Where this exists at all (Safari 16.4 and later)
   * it also stops whatever music the visitor had playing. It could not be tested on a device here.
   */
  session(loud) {
    try {
      const session = navigator.audioSession;
      if (session && 'type' in session) session.type = loud ? 'playback' : 'auto';
    } catch {
      // Not there, or not allowed: as before.
    }
  }

  // Two overlapping bell strikes in the console, over the undisturbed room.
  victory() {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = ctx.currentTime;
    this.log.push({call:'victory',t});
    const bus = this.victoryBus = ctx.createGain();
    bus.connect(this.master);
    for (const [offset,note] of [[0,392],[.15,587.33]]) {
      for (const [ratio,peak,tail] of [[1,.098,.84],[2.015,.026,.29],[3.86,.009,.14]]) {
        const start = t + offset;
        const bell = ctx.createOscillator(), envelope = ctx.createGain();
        bell.frequency.value = note * ratio;
        envelope.gain.setValueAtTime(0,start);
        envelope.gain.linearRampToValueAtTime(peak,start+.005);
        envelope.gain.exponentialRampToValueAtTime(.0001,start+tail);
        bell.connect(envelope).connect(bus);
        bell.start(start);
        bell.stop(start+tail+.01);
      }
    }
  }

  stopVictory() {
    if (!this.victoryBus) return;
    this.victoryBus.gain.setTargetAtTime(0,this.ctx.currentTime,.008);
    this.victoryBus = null;
  }

  /**
   * The count's tick, made here (no file, so it sounds where nothing may be fetched): one soft knock a second,
   * and a lower, longer one when the count runs out.
   */
  tock(last = false, at) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const t = at ?? ctx.currentTime;
    this.log.push({ call: 'tock', last, t });
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(last ? 300 : 620, t);
    osc.frequency.exponentialRampToValueAtTime(last ? 150 : 430, t + (last ? 0.3 : 0.07));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(last ? 0.22 : 0.13, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (last ? 0.45 : 0.13));
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + (last ? 0.5 : 0.16));
  }

  /**
   * A dry crack, made here (no file): a few thousandths of a second of noise through a narrow filter, never
   * twice the same. `much` (0 to 1): how big a jump it goes with. `at`: when (the context's time; now if not given).
   */
  crack(much = 0.5, at) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const len = Math.floor(ctx.sampleRate * (0.012 + Math.random() * 0.03));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * (4 + Math.random() * 5));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.6 + Math.random() * 1.1;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 900 + Math.random() * 3800;
    band.Q.value = 1.5 + Math.random() * 5;
    const g = ctx.createGain();
    g.gain.value = (0.05 + 0.1 * much) * (0.6 + Math.random() * 0.6);
    src.connect(band).connect(g).connect(this.master);
    src.start(Math.max(at ?? ctx.currentTime, ctx.currentTime));
    this.log.push({ call: 'crack', much, gain: g.gain.value, t: ctx.currentTime });
    // (now and then a second, duller one right behind it)
    if (Math.random() < 0.3) {
      const s2 = ctx.createBufferSource();
      s2.buffer = buf;
      s2.playbackRate.value = 0.3 + Math.random() * 0.3;
      const g2 = ctx.createGain();
      g2.gain.value = g.gain.value * 0.7;
      s2.connect(g2).connect(this.master);
      s2.start(ctx.currentTime + 0.03 + Math.random() * 0.05);
    }
  }

  /** The lamp on or cut: the music keeps its body, or thins. */
  lamp(on, at) {
    this.lampOn = on;
    if (!this.ctx) return;
    const t = at ?? this.ctx.currentTime;
    this.log.push({ call: 'lamp', on, t });
    this.musicFilter.frequency.cancelScheduledValues(t);
    this.musicFilter.frequency.setTargetAtTime(on ? 20 : 900, t, 0.5);
    this.musicGain.gain.cancelScheduledValues(t);
    this.musicGain.gain.setTargetAtTime(on ? 1 : 0.5, t, 0.6);
  }

  mute(on) {
    this.muted = on;
    if (!this.ctx) return;
    if (on) this.stopVictory();
    if (on) this.plasma.stop(true);
    this.session(!on);
    this.master.gain.setTargetAtTime(on ? 0 : 0.8, this.ctx.currentTime, 0.04);
    this.loud.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.04);
  }
}
Sound.DROP = 0.01;              // the beds in a scare's drop-out: -40 dB
Sound.SCREAM_GAIN = 1;          // her scream, past the page's own level (as it always was)
Sound.LEAD_IN = 576 / 44100;    // the mp3 encoder's lead-in, where a decoder leaves it in (WebKit, now and then)
Sound.STING = [0.28, 0.42, 0.22];   // the stinger's layers: each of its two cracks, the weight under it, the cluster
Sound.BUZZ = 0.3;               // the lamp's buzz as the scare is armed
Sound.SCREAM_VARY = [2, 0.5, 0.3, 0.3];   // her scream: most semitones faster or slower, at least this far from the one before, how often begun at its onset, and at most how far past it when not (seconds)
Sound.HER_GAIN = 1.51;          // her voice (the Voice pad): -21 LUFS takes, a little over the beds (docs/proof/voice/README.md)
Sound.NEAR = [2.5, 4.5];        // metres from the camera: nearer, her `_room` take at full; to the second, 4 dB down and 6 kHz; past it, `_far`
