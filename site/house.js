// The house gets worse (QUEUE 16, docs/proof/atmosphere/PLAN.md 2): small things go wrong in the room as a run goes
// on, each once, each with its own sound. Tonight's are the ones with no new pictures: the set drops to static, the
// lamp browns out (and stays dimmer), the set changes channel by itself. (The crooked frame and the hall door need
// their rendered plates: not yet.)
//
// One value says how far it has gone, `dread`: the run's time (all of it by four minutes) and the most frightened
// Jo has been. Each event waits for its dread, then for a few seconds more (4 to 15), never within 20 s of the last
// one, never in a scare or within 6 s of one, never while Jo is in a fright. Start over (`reset`) puts it all back.
// There is no end: after the last one, the static comes back now and then, rarely.

const EVENTS = [
  { at: 0.15, name: 'static' },
  { at: 0.5, name: 'brownout' },
  { at: 0.7, name: 'channel' },
];

export class House {
  /** `sound`: the page's Sound (sound.js); `telly`: its Television (tv.js). */
  constructor(sound, telly) {
    this.sound = sound;
    this.telly = telly;
    this.reset();
  }

  /** Back to how the house was at the start (Start over). */
  reset() {
    this.t = 0;
    this.runT = 0;
    this.most = 0;
    this.dread = 0;
    this.held = null;
    this.fired = {};
    this.due = {};
    this.last = -1e9;
    this.lastScare = -1e9;
    this.again = 0;
    this.brownAt = null;
    this.brown = 1;
    this.log = [];
  }

  /**
   * Each frame. `run`: is a run on; `level`: Jo's fear now (0..1, meter.js); `scaring`: is a scare on;
   * `fright`: is Jo in a fright of his own; `lampOn`: is the lamp on. Sets `this.brown`, the lamp's level to keep.
   */
  step(dt, { run, level, scaring, fright, lampOn }) {
    this.t += dt;
    const t = this.t;
    if (run) this.runT += dt;
    this.most = Math.max(this.most, level ?? 0);
    this.dread = this.held ?? Math.min(1, 0.55 * Math.min(1, this.runT / 240) + 0.45 * this.most);
    if (scaring) this.lastScare = t;
    // the lamp's brownout: its envelope, then dimmer for good
    const env = this.sound.brownout;
    if (this.brownAt !== null) {
      const i = Math.floor((t - this.brownAt) * 60);
      this.brown = env && i < env.length ? env[Math.max(0, i)] : 0.82;
    }
    const free = (run || this.held !== null) && !scaring && !fright && t - this.lastScare > 6 && t - this.last > 20;
    for (const e of EVENTS) {
      if (this.fired[e.name] || this.dread < e.at) continue;
      this.due[e.name] ??= t + 4 + Math.random() * 11;
      if (t < this.due[e.name] || !free) continue;
      if (e.name === 'brownout' && !lampOn) continue;
      this.fire(e.name);
      return;
    }
    // (after the last: the static now and then, rarely)
    if (EVENTS.every((e) => this.fired[e.name]) && free) {
      this.again ||= t + 60 + Math.random() * 60;
      if (t >= this.again) {
        this.again = 0;
        this.fire('static');
      }
    }
  }

  /** One event, now. */
  fire(name) {
    this.fired[name] = true;
    this.last = this.t;
    const s = this.sound;
    if (name === 'static') {
      const seconds = 0.5 + Math.random() * 0.25;
      this.telly.snow?.(seconds);
      s.play('tv_static', { gain: 0.35, into: s.tvFilter });
    } else if (name === 'channel') {
      this.telly.channel?.();
      s.play('tv_channel', { gain: 0.3, into: s.tvFilter });
    } else if (name === 'brownout') {
      this.brownAt = this.t;
      s.play('lamp_brownout', { gain: 0.32 });
    }
    this.log.push({ name, t: +this.t.toFixed(2), dread: +this.dread.toFixed(3) });
  }

  /** For the checks: holds dread at `x` (null lets it go), and what has happened. */
  state() {
    return { dread: +this.dread.toFixed(3), runT: +this.runT.toFixed(1), most: this.most, fired: { ...this.fired }, brown: this.brown, log: this.log.map((e) => ({ ...e })) };
  }
}
