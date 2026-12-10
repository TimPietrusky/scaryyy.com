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
  }

  /** One of the two modules: its sounds, as bytes. */
  async take(which) {
    try {
      const module = await (which === 'fx' ? import('./assets/audio/fx.js') : import('./assets/audio/beds.js'));
      for (const [name, b64] of Object.entries(module.default)) this.data[name] = bytesOf(b64);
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
    this.master.connect(ctx.destination);
    // The beds and the television's sound go through one more gain of their own: the scare's drop-out (`drop`)
    // and the ambient pre-tells' dips (`duck`) take them down, and nothing else (Jo's voice, the one-shots).
    this.amb = ctx.createGain();
    this.amb.connect(this.master);
    // Past the page's own level, at full: the jump scare's scream alone (scare()).
    this.loud = ctx.createGain();
    this.loud.gain.value = this.muted ? 0 : 1;
    this.loud.connect(ctx.destination);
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
    await this.decode(Object.keys(this.data).filter((name) => !(name in BEDS)));
    await this.decode(Object.keys(BEDS));
    this.startBeds();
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
  play(name, { gain = 0.5, delay = 0, over = 0.06 } = {}) {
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
    if (!buf) return null;
    const at = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    const voiced = VOICE.has(name);
    src.connect(g).connect(voiced ? (take !== name ? this.voiceDry : this.voice) : this.master);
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
    this.log.push({ call: 'play', name, take, gain, t: at, over, seconds: buf.duration });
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
  scare(at, hit, { scream = true, sting = true } = {}) {
    const ctx = this.ctx;
    const name = this.aired('scare');
    const buf = this.buffers[name];
    if (!ctx || !buf || this.muted) return false;
    if (!this.rendering && ctx.state !== 'running') {
      ctx.resume?.().catch(() => undefined);
      return false;
    }
    // `hit`: seconds from now to the moment it is for (her face's hit, scare3d.js): the scream begins there, as it
    // is heard (its onset, and the way to the loudspeaker as the browser says it). Too late for that: it is begun
    // at once, that much into it.
    const late = this.rendering ? 0 : (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    let when = at ?? ctx.currentTime;
    let into = 0;
    if (typeof hit === 'number') {
      const lead = hit - this.onsetOf(name) - late;
      if (lead >= 0) when += lead;
      else into = Math.min(-lead, this.onsetOf(name));
    }
    this.scareCut(0.004, when);
    if (scream) {
      this.layer(name, Sound.SCREAM_GAIN, 1, when, into);
      this.log.push({ call: 'scare', take: name, t: when, into, seconds: buf.duration });
    }
    // (`now`: when the start of the sound is, or would have been, heard)
    if (!this.rendering) this.scareAt = { ctx: when, now: performance.now() + (when - ctx.currentTime + late - into) * 1000, seconds: buf.duration, name, onset: this.onsetOf(name) };
    // The stinger, its layers' onsets on the scream's (`at` + `hit` on the context's clock, the way out counted)
    if (sting) this.sting(when - into + this.onsetOf(name));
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

  /** Which take of a sound is played as where she is now (`AIRED`): the one with the room in it, if it has come. */
  aired(name) {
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
   * twice the same. `much` (0 to 1): how big a jump it goes with.
   */
  crack(much = 0.5) {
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
    src.start();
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
Sound.SCREAM_GAIN = 1;          // her scream, past the page's own level (as it always was)
Sound.LEAD_IN = 576 / 44100;    // the mp3 encoder's lead-in, where a decoder leaves it in (WebKit, now and then)
Sound.STING = [0.28, 0.42, 0.22];   // the stinger's layers: each of its two cracks, the weight under it, the cluster
Sound.BUZZ = 0.3;               // the lamp's buzz as the scare is armed
