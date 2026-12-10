/** True under automation (navigator.webdriver): the page plays nothing through the speakers. `?audible=1` overrides. */
export const SILENT = typeof navigator !== 'undefined' && !!navigator.webdriver && !/[?&]audible=1\b/.test(typeof location !== 'undefined' ? location.search : '');
// The proof's sound. Every sound is an mp3 held as base64 in one of two modules beside the page
// (scripts/proof/18-sound-pack.mjs): a module arrives wherever the page's own scripts do, also where the page
// may fetch nothing (connect-src 'none'). assets/audio/fx.js holds every one-shot and is waited for before the
// first tap; assets/audio/beds.js holds the two long beds and is not: they start when they have come.
// Nothing plays before the first tap. Two beds loop under everything (the room, a sparse music bed that thins
// out when the lamp is cut; the television brings its own sound, tv.js); everything else is a one-shot on an
// event. Jo's voice has a channel of its own.
const BEDS = {
  room: 0.5,
  music: 0.2,
};
/** Jo's voice. He has one mouth: a sound of his takes over from the one before it, and all of it is in the room. */
const VOICE = new Set(['hm', 'sigh', 'grunt', 'rage', 'gasp', 'jo_scream', 'jo_scream_b', 'jo_yelp', 'jo_panic']);
/**
 * Jo's spoken lines (assets/audio/voice.js, docs/proof/voice/PLAN.md), by name: each has a take `_room` (in the
 * room, played as it is) and `_dry` (close, given the room's answer here). His one mouth, as the sounds above.
 */
const JO_LINES = ['jo_hello', 'jo_hello_b', 'jo_mara', 'jo_mara_b', 'jo_whos', 'jo_laugh', 'jo_okay', 'jo_breath', 'jo_no', 'jo_house', 'jo_stop', 'jo_bolt'];
for (const line of JO_LINES) VOICE.add(line);
/** Her takes (the Voice pad), by name: each `_room` (near, or across the room) and `_far` (the back of it). */
const HER = ['her_jo', 'her_jo_long', 'her_jo_rev', 'her_turn', 'her_never', 'her_never_rev', 'her_sit', 'her_dont', 'her_dont_dbl', 'her_cold', 'her_shh', 'her_laugh', 'her_inhale', 'her_hum', 'her_hum_broken'];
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
    this.timers = [];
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
    /** Her screams backwards, made as they are decoded (the clip's rewind, `renderClip`): by name, each channel. */
    this.reversed = {};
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
    await this.take('fx');
    onProgress?.(1, 1);
    this.late = this.take('beds').then(() => (this.ctx ? this.decode(Object.keys(BEDS)).then(() => this.startBeds()) : undefined));
    // (her voice and Jo's lines, after the beds, waited for by nobody: assets/audio/voice.js)
    this.voiced = this.late.then(() => this.take('voice')).then(() => (this.ctx ? this.decodeVoice() : undefined));
    // (the house's own tone and its one-shots, QUEUE 16: after the voice, waited for by nobody: assets/audio/atmos-*.js)
    this.housed = this.voiced.then(() => Promise.all([this.take('atmos'), this.take('atmosfx')])).then(() => (this.ctx ? this.house() : undefined));
  }

  /** One of the two modules: its sounds, as bytes. */
  async take(which) {
    try {
      const module = await (which === 'fx'
        ? import('./assets/audio/fx.js')
        : which === 'voice'
          ? import('./assets/audio/voice.js')
          : which === 'atmos'
            ? import('./assets/audio/atmos-beds.js')
            : which === 'atmosfx'
              ? import('./assets/audio/atmos-fx.js')
              : import('./assets/audio/beds.js'));
      if (module.BROWNOUT) this.brownout = module.BROWNOUT;
      // (the voice's takes are kept apart: decoded a few at a time, `decodeVoice`, not all with the one-shots)
      const into = which === 'voice' ? (this.voiceData ??= {}) : this.data;
      for (const [name, b64] of Object.entries(module.default)) into[name] = bytesOf(b64);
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
            if (/^scare/.test(name)) this.reversed[name] = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).slice().reverse());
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
    // The beds and the television's sound go through one more gain of their own: the scare's drop-out (`drop`)
    // and the ambient pre-tells' dips (`duck`) take them down, and nothing else (Jo's voice, the one-shots).
    this.amb = ctx.createGain();
    // (and then the house's silence: as she comes near, all of it falls away, `setNear`)
    this.quiet = ctx.createGain();
    this.amb.connect(this.quiet).connect(this.master);
    // Past the page's own level, at full: the jump scare's scream alone (scare()).
    this.loud = ctx.createGain();
    this.loud.gain.value = this.muted ? 0 : 1;
    this.loud.connect(this.speaker);
    this.rendering = !!given;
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
    this.oneShots = this.decode(Object.keys(this.data).filter((name) => !(name in BEDS)));
    await this.oneShots;
    this.shotsIn = true;
    await this.decode(Object.keys(BEDS));
    this.startBeds();
    // (the voice, if it came before sound could start)
    if (this.voiceData) this.decodeVoice();
    // (the house, if it came before sound could start)
    if (this.arrived.atmos || this.arrived.atmosfx) this.house();
  }

  /**
   * The house's tone (QUEUE 16, docs/proof/atmosphere/PLAN.md 1): rain on the window, the fridge, a clock, the
   * room's air (the `room` bed), and the house settling now and then. One value drives them all, `near` (setNear):
   * as she comes near the camera or Jo, the rain goes first and muffles, the fridge stops, the clock stops mid-beat,
   * and the room's air and the television fall away. The silence is the warning.
   */
  house() {
    if (!this.ctx || this.housing) return;
    this.housing = true;
    const ctx = this.ctx;
    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = 'lowpass';
    this.rainFilter.frequency.value = 14000;
    this.rainGain = ctx.createGain();
    this.rainFilter.connect(this.rainGain).connect(this.amb);
    this.fridgeGain = ctx.createGain();
    this.fridgeGain.connect(this.amb);
    // (the house's one-shots: the clock, the settling, the fridge's click; in the room, so a scare's drop takes them too)
    this.houseFx = ctx.createGain();
    this.houseFx.connect(this.amb);
    this.hs = { near: 0, fridge: true, fridgeBack: 0, clock: true, tick: 0, nextTick: 0, settleAt: 0, settleLast: '', set: {} };
    this.decode(['fridge', 'clock_tick', 'clock_tock', 'settle_a', 'settle_b', 'settle_c', 'fridge_off', 'fridge_on', 'tv_static', 'tv_channel', 'lamp_brownout', 'frame_slip', 'door_creak_short', 'door_creak_med', 'door_creak_long']).then(() => {
      for (const [name, gain] of Object.entries(Sound.HOUSE_BEDS)) {
        if (!this.buffers[name] || this.bedOn[name]) continue;
        this.bedOn[name] = true;
        this.bed(name, gain);
      }
      this.hs.nextTick = Math.ceil(ctx.currentTime + 0.5);
      this.hs.settleAt = ctx.currentTime + 9 + Math.random() * 16;
    });
  }

  /** Sets a gain or a frequency toward `v`, only when it has moved (no writes a frame for nothing). */
  houseSet(key, param, v, tc = 0.06) {
    const was = this.hs.set[key];
    if (was !== undefined && Math.abs(was - v) < 1e-3 * Math.max(1, Math.abs(v))) return;
    this.hs.set[key] = v;
    param.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  /**
   * How near she is, 0 to 1 (the page, every frame: near the camera or near Jo, main.js `nearOf`), smoothed here
   * (0.6 s coming, 2.5 s going); and the house's tone follows it. `dt`: seconds since the last frame.
   */
  setNear(n, dt) {
    if (!this.ctx || !this.hs || this.rendering) return;
    const hs = this.hs;
    const k = 1 - Math.exp(-dt / (n > hs.near ? 0.6 : 2.5));
    hs.near += (Math.max(0, Math.min(1, n)) - hs.near) * k;
    const v = hs.near;
    const ss = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const now = this.ctx.currentTime;
    this.houseSet('rain', this.rainGain.gain, 1 - ss(0.12, 0.5, v));
    this.houseSet('rainF', this.rainFilter.frequency, 14000 * Math.pow(1500 / 14000, ss(0.05, 0.45, v)));
    this.houseSet('quiet', this.quiet.gain, 1 - 0.985 * ss(0.5, 0.92, v));
    if (this.bedGain?.room) this.houseSet('air', this.bedGain.room.gain, BEDS.room * (1 - ss(0.45, 0.9, v)));
    // The fridge: it stops with its click when she is near, and comes on again a while after she has gone.
    if (hs.fridge && v > 0.6) {
      hs.fridge = false;
      hs.fridgeBack = 0;
      this.play('fridge_off', { gain: 0.45, into: this.houseFx });
      this.fridgeGain.gain.setTargetAtTime(0, now + 0.05, 0.03);
      this.hs.set.fridge = 0;
    } else if (!hs.fridge && v < 0.2) {
      if (!hs.fridgeBack) hs.fridgeBack = now + 6 + Math.random() * 6;
      else if (now >= hs.fridgeBack) {
        hs.fridge = true;
        this.play('fridge_on', { gain: 0.4, into: this.houseFx });
        this.fridgeGain.gain.setTargetAtTime(1, now + 0.3, 0.4);
        this.hs.set.fridge = 1;
      }
    } else if (!hs.fridge && v >= 0.2) hs.fridgeBack = 0;
    // The clock: ticks laid a little ahead on the context's clock; it stops mid-beat, and starts on a whole second.
    if (hs.clock && v >= 0.85) {
      hs.clock = false;
      this.log.push({ call: 'clock', on: false, t: now });
    } else if (!hs.clock && v < 0.3) {
      hs.clock = true;
      hs.nextTick = Math.ceil(now + 0.05);
      this.log.push({ call: 'clock', on: true, t: hs.nextTick });
    }
    if (hs.clock && hs.nextTick) {
      while (hs.nextTick < now + 0.2) {
        if (hs.nextTick >= now) this.play(hs.tick % 2 ? 'clock_tock' : 'clock_tick', { gain: 0.16, delay: hs.nextTick - now, into: this.houseFx, quietLog: true });
        hs.tick++;
        hs.nextTick += 1;
      }
    }
    // The house settling, now and then, only while she is far.
    if (hs.settleAt && now >= hs.settleAt) {
      if (v < 0.2) {
        const pick = ['settle_a', 'settle_b', 'settle_c'].filter((s) => s !== hs.settleLast);
        hs.settleLast = pick[Math.floor(Math.random() * pick.length)];
        this.play(hs.settleLast, { gain: 0.3 + Math.random() * 0.2, pan: Math.random() * 1.2 - 0.6, into: this.houseFx });
      }
      hs.settleAt = now + 9 + Math.random() * 16;
    }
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
    out.connect(name === 'tv' ? this.tvFilter : name === 'music' ? this.musicFilter : name === 'rain' ? this.rainFilter : name === 'fridge' ? this.fridgeGain : this.amb);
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
      } else this.timers.push(setTimeout(() => one(next), Math.max(0, (next - ctx.currentTime - 1) * 1000)));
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
  play(name, { gain = 0.5, delay = 0, over = 0.06, pan = 0, into = null, quietLog = false } = {}) {
    const ctx = this.ctx;
    if (!ctx) return null;
    // (a tab that was put away can come back with its sound held: any sound asked for lets it go on)
    if (!this.rendering && ctx.state !== 'running') ctx.resume?.().catch(() => undefined);
    if (CUES[name]) {
      const parts = CUES[name](this).map(([part, g, after, o]) => this.play(part, { gain: g * gain, delay: delay + after, over: o }));
      return { fade: (seconds, when) => parts.forEach((p) => p?.fade(seconds, when)), stop: (when) => parts.forEach((p) => p?.stop(when)) };
    }
    const take = this.aired(name);
    const buf = this.buffers[take];
    if (!buf) {
      // (The first press is also what lets sound start, so it comes before the one-shots are decoded: it sounds as
      // soon as they are, a few frames late, rather than not at all.)
      if (this.oneShots && !this.shotsIn && !this.rendering) this.oneShots.then(() => this.play(name, { gain, delay, over, pan, into, quietLog }));
      return null;
    }
    const at = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    const voiced = VOICE.has(name);
    // (a take with its room in it goes out as it is; one of Jo's dry lines gets the room's answer: `aired`)
    // (`pan`: -1 hard left to 1 hard right, where the browser can: the scare's one sound in its wait)
    const panner = pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(g);
    (panner ? g.connect(panner) : g).connect(into ?? (voiced ? (take !== name && !take.endsWith('_dry') ? this.voiceDry : this.voice) : this.master));
    src.start(at);
    const n = this.log.length;
    const one = { g, src, gain, end: at + buf.duration };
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
    if (!quietLog) this.log.push({ call: 'play', name, take, gain, t: at, over, seconds: buf.duration, ...(pan ? { pan } : {}) });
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
    return { fade: (seconds = 1, when) => letGo(seconds, when), stop: (when) => letGo(0.06, when) };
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

  /**
   * The clip's sound (scare3d.js `clipPlan`), made here, sample by sample, from the same remap as its picture: every
   * frame of 60 a second plays the take from where the frame shown has it to where the next has it (spun up
   * through IN, as it is in the pose, backwards through OUT from its reversed copy), so a frame held is a stutter,
   * a frame run ahead is a zip, a frame twitched back is heard backwards, and a tear is a dropout or a stutter. Its
   * level and its heat as drawn; the stinger under its start; cut dead at the end of OUT; no sample over the
   * ceiling. An AudioBuffer (`peak`: its highest sample), or null.
   */
  renderClip(plan) {
    const ctx = this.ctx;
    const take = this.buffers[plan.take] ? plan.take : this.aired('scare');
    const src = this.buffers[take];
    if (!ctx || !src) return null;
    const S = plan.sound;
    const sr = ctx.sampleRate;
    const n = Math.ceil((plan.outEnd / 60 + 0.01) * sr);
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const fwd = [src.getChannelData(0), src.getChannelData(Math.min(1, src.numberOfChannels - 1))];
    const rv = this.reversed[take] ?? (this.reversed[take] = fwd.map((c) => c.slice().reverse()));
    const back = [rv[0], rv[Math.min(1, rv.length - 1)]];
    const len = src.length;
    const onset = this.onsetOf(take);
    const g = Math.pow(10, plan.gainDb / 20);
    const drive = plan.hot ? plan.drive : 0;
    const norm = drive ? Math.tanh(drive) : 1;
    const per = sr / 60;
    const fadeN = Math.max(1, Math.round(S.fade * sr));
    const drops = [];
    let was = null;
    let chunk = null;
    // (the clip's first frame is the picture as it was, nothing new in it yet: its sound comes `lead` frames in, on
    // the first frame that is (the trailer's measure: the scream had led it by 1.3-1.4 frames). The cut stays on the
    // frame she is gone.)
    const lead = Math.max(0, Math.round(S.lead ?? 0));
    for (let k = lead; k < plan.outEnd; k++) {
      const x0 = plan.d[k - lead];
      const x1 = plan.d[k - lead + 1];
      let a0 = plan.audioAt(x0);
      let a1 = x1 === x0 ? a0 + (plan.audioAt(x0 + 1) - a0) : plan.audioAt(x1);
      const tear = plan.tears.find((q) => q[0] === k - lead);
      const i0 = Math.round(k * per);
      const i1 = Math.min(n, Math.round((k + 1) * per));
      if (tear && tear[4] === 'drop') {
        drops.push([i0, i1]);
        was = null;
        continue;
      }
      if (tear && chunk) [a0, a1] = chunk;
      // (a jump: the frame before faded out at its end, this one faded in)
      const jump = was !== null && Math.abs(a0 - was) * sr > 2;
      if (jump) for (let i = Math.max(0, i0 - fadeN); i < i0; i++) {
        const e = (i0 - i) / fadeN;
        L[i] *= e;
        R[i] *= e;
      }
      const rev = a1 < a0;
      const [cl, cr] = rev ? back : fwd;
      for (let i = i0; i < i1; i++) {
        const u = (i - i0) / (i1 - i0);
        const p = (a0 + (a1 - a0) * u + onset) * sr;
        if (p < 0 || p >= len - 1) continue;
        const q = rev ? len - 1 - p : p;
        const j = Math.floor(q);
        const fr = q - j;
        let l = (cl[j] + (cl[j + 1] - cl[j]) * fr) * g;
        let r = (cr[j] + (cr[j + 1] - cr[j]) * fr) * g;
        if (drive) {
          l = Math.tanh(drive * l) / norm;
          r = Math.tanh(drive * r) / norm;
        }
        const e = jump ? Math.min(1, (i - i0) / fadeN) : 1;
        L[i] = l * e;
        R[i] = r * e;
      }
      was = a1;
      chunk = [a0, a1];
    }
    // the stinger, every layer's onset on the hit
    for (const [name, gain, rate] of this.stingDraw()) {
      const b = this.buffers[name];
      if (!b) continue;
      const cl = b.getChannelData(0);
      const cr = b.getChannelData(Math.min(1, b.numberOfChannels - 1));
      const from = this.onsetOf(name) * b.sampleRate;
      const i00 = Math.round(lead * per);
      for (let i = i00; i < n; i++) {
        const p = from + (i - i00) * rate * (b.sampleRate / sr);
        const j = Math.floor(p);
        if (j >= b.length - 1) break;
        const fr = p - j;
        L[i] += (cl[j] + (cl[j + 1] - cl[j]) * fr) * gain;
        R[i] += (cr[j] + (cr[j + 1] - cr[j]) * fr) * gain;
      }
    }
    // dropouts (all of it), and the hard cut at the end of OUT
    for (const [i0, i1] of drops) for (let i = Math.max(0, i0 - fadeN); i < Math.min(n, i1 + fadeN); i++) {
      const e = i < i0 ? (i0 - i) / fadeN : i >= i1 ? (i - i1) / fadeN : 0;
      L[i] *= e;
      R[i] *= e;
    }
    const cut = Math.round((plan.outEnd / 60) * sr);
    for (let i = Math.max(0, cut - fadeN); i < n; i++) {
      const e = i < cut ? (cut - i) / fadeN : 0;
      L[i] *= e;
      R[i] *= e;
    }
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    // (and its true peak: between the samples a hot, pitched-up take can go some 3 dB over them. 4x over-sampled
    // by a windowed sinc, 12 taps each side, about every sample near the top: under `S.truePeak` dBTP)
    const KT = (Sound.TP_KERNEL ??= [0.25, 0.5, 0.75].map((fr) => Array.from({ length: 24 }, (_, j) => {
      const u = fr - (j - 11);
      return (Math.sin(Math.PI * u) / (Math.PI * u)) * (0.5 + 0.5 * Math.cos((Math.PI * u) / 12.5));
    })));
    let tp = peak;
    for (const X of [L, R]) {
      for (let i = 11; i < n - 13; i++) {
        if (Math.abs(X[i]) < 0.6 * peak && Math.abs(X[i + 1]) < 0.6 * peak) continue;
        for (const ker of KT) {
          let v = 0;
          for (let j = 0; j < 24; j++) v += X[i + j - 11] * ker[j];
          if (Math.abs(v) > tp) tp = Math.abs(v);
        }
      }
    }
    const ceiling = Math.pow(10, S.ceiling / 20);
    const tpCeiling = Math.pow(10, (S.truePeak ?? -2.2) / 20);
    const k = Math.min(1, ceiling / Math.max(peak, 1e-9), tpCeiling / Math.max(tp, 1e-9));
    if (k < 1) {
      for (let i = 0; i < n; i++) {
        L[i] *= k;
        R[i] *= k;
      }
    }
    const out = ctx.createBuffer(2, n, sr);
    out.copyToChannel(L, 0);
    out.copyToChannel(R, 1);
    out.peak = peak * k;
    out.truePeak = tp * k;
    out.peakBefore = peak;
    return out;
  }

  /**
   * The clip played, its first sample heard `hit` seconds from now (from `at` on the context's clock, if given).
   * Made a frame later than asked (`renderClip` takes a few milliseconds, kept off the tap's own frame); made too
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
    const go = () => {
      if (token !== this.clipToken || (this.clipNext !== plan && !this.rendering)) return;
      const made = performance.now();
      const buf = this.renderClip(plan);
      if (!buf) return;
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
      this.log.push({ call: 'clip', take: plan.take, t: when, semis: plan.semis, gainDb: plan.gainDb, hot: plan.hot, drive: plan.drive, start: plan.start, peak: buf.peak, peakBefore: buf.peakBefore, ms: performance.now() - made, into });
      if (!this.rendering) this.scareAt = { ctx: when, now: performance.now() + (when - now + late) * 1000, seconds: buf.duration, name: plan.take, onset: Math.max(0, Math.round(plan.sound?.lead ?? 0)) / 60, rate: plan.rate, clip: true, cut: plan.outEnd / 60 };
    };
    if (this.rendering) go();
    else requestAnimationFrame(() => setTimeout(go, 0));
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
    src.connect(g).connect(this.master);
    const t = Math.max(at ?? ctx.currentTime, ctx.currentTime);
    src.start(t);
    this.log.push({ call: 'buzz', t, gain });
  }

  /**
   * The voice's takes decoded, each once: `names`, or (none given) every `_room` take, hers and Jo's, the ones
   * played most (about 56 s of sound). The rest are decoded the first time they are asked for.
   */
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
    const pool = last.length ? HER.filter((t) => !last.includes(t)) : HER.slice(0, 3);
    const name = pool[Math.floor(Math.random() * pool.length)];
    last.push(name);
    if (last.length > 3) last.shift();
    let semis;
    do semis = (Math.random() * 2 - 1) * 1.5;
    while (this.herSemis !== undefined && Math.abs(semis - this.herSemis) < 0.5);
    this.herSemis = semis;
    const rate = Math.pow(2, semis / 12);
    const pan = Math.max(-1, Math.min(1, (at.pan ?? 0) * (at.glass ? 0.3 : 0.8) + (Math.random() * 2 - 1) * 0.15));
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
    this.session(!on);
    this.master.gain.setTargetAtTime(on ? 0 : 0.8, this.ctx.currentTime, 0.04);
    this.loud.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.04);
  }
}
Sound.DROP = 0.01;              // the beds in a scare's drop-out: -40 dB
Sound.HOUSE_BEDS = { fridge: 0.35 };   // (rain cut, Tim 2026-12-10: "totally distracting") the house's loop (assets/audio/atmos-beds.js), under `near` (setNear)
Sound.SCREAM_GAIN = 1;          // her scream, past the page's own level (as it always was)
Sound.LEAD_IN = 576 / 44100;    // the mp3 encoder's lead-in, where a decoder leaves it in (WebKit, now and then)
Sound.STING = [0.28, 0.42, 0.22];   // the stinger's layers: each of its two cracks, the weight under it, the cluster
Sound.BUZZ = 0.3;               // the lamp's buzz as the scare is armed
Sound.SCREAM_VARY = [2, 0.5, 0.3, 0.3];   // her scream: most semitones faster or slower, at least this far from the one before, how often begun at its onset, and at most how far past it when not (seconds)
Sound.HER_GAIN = 0.85;          // her voice (the Voice pad): -21 LUFS takes, a little over the beds (docs/proof/voice/README.md)
Sound.NEAR = [2.5, 4.5];        // metres from the camera: nearer, her `_room` take at full; to the second, 4 dB down and 6 kHz; past it, `_far`
