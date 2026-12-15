// Resident monitor. The simulation keeps a continuous fear level for camera and sound.
// The player sees Jo’s mood as a word beside his pulse.
//
// It reads Jo. It does not steer him: nothing here writes to jo.js, the lamp or the page's state. What it reads:
// `man.state`, `man.walk.then`, `man.next.state`, `man.fright`, `man.broken`, `man.gone`, `man.sees(x, z)`,
// `man.heardN` (how many screams he has heard and taken, jo.js `hear`), and
// what main.js hands `step()`: whether a run is on, whether the lamp is on, whether she is shown and where.
//
// His three numbers (suspicion, curiosity, distress) are kept as the simulation keeps them (src/sim/sim.ts:
// `stim`, `decay`, `perceive`, `processPending`), fed by this room's events:
//
//   the lamp goes out in a run, he in the room     'lightcut'  processPending + stim (IMPACT.lightcut.jo; each
//                                                              further cut lands by TUNE.repeat: 1, 0.5, 0.3)
//   he has switched it on again and found nothing  'nothing'   updateResident, case 'inspect': curiosity = 0,
//     (also: it came back on by itself and he                  then stim 'nothing' (IMPACT.nothing.jo)
//     stood and looked; also: he kicks it over)
//   he starts at her (jo.js `startle()`)           'ghost'     perceive + stim (IMPACT.ghost.jo)
//   she is shown again, in his sight, after that   'ghost'     perceive: a new showing (`manifest`), by TUNE.repeat
//   she screams in the room, at him, in his sight  'ghost'     the same: taken as a new showing (the Scare pad with
//                                                              her in the room)
//   he hears her scream and has not seen her       'heard'     this room's own (Tim, Dec 2026): a scream out of his
//     (in the room out of his sight, or at the                 sight, or at the glass behind him, is loud and in his
//     glass: jo.js `hear`)                                     room. Less than seeing her, more than a cut; each
//                                                              further one lands by TUNE.repeat. If he then turns
//                                                              and sees her, that is 'ghost' as well
//   she speaks (the Voice pad) and he hears it     'voice'     this room's own (Tim, Dec 2026): quiet, but someone
//     (jo.js `hearVoice`)                                      is in his room. More than a glimpse, less than a
//                                                              scream he did not see; each further one lands by
//                                                              TUNE.repeat. Enough of them alone can make him want
//                                                              out. A bolt at it (jo.js `bolt`) is no sight of her
//   he loses sight of her two seconds and has it   'glimpse'   perceive (twice a showing at most): this is what
//     again (she jumps about, he turns away)                   her jumping about comes to; a jump is no rule itself
//   nothing happens                                decay       decay: distress 0.012 a second (half that in the
//                                                              dark, none while he sees her or is leaving),
//                                                              curiosity 0.03 (none while he checks the lamp),
//                                                              suspicion 0.003
//
// What he is doing, in the simulation's words (`activity`), is read off what jo.js has him do: see `activityOf`.
//
// Not here, because this room has nothing for them: Mara (the shout, being told, talking it down, settling,
// seeking her, leaving together), the speaker and any other sound, the mirror, the pendant, doors, "will not go
// past her". The television is no rule in the simulation (it is what he watches) and is none here.

// ---- the numbers (src/sim/sim.ts, TUNE and IMPACT, Jo's column)
const TUNE = {
  shaken: 0.35,
  panic: 0.7, // TUNE.panic.jo
  calm: 0.3,
  edgeAmp: 0.6,
  repeat: [1, 0.5, 0.3],
  decay: { distress: 0.012, curiosity: 0.03, suspicion: 0.003 },
  /** perceive: out of sight this long (sec(2)) before seeing her again counts, and how many times a showing. */
  glimpseAfter: 2,
  glimpses: 2,
};
const IMPACT = {
  ghost: { d: 0.38, s: 0.6, c: 0.1 },
  lightcut: { d: 0.08, s: 0.25, c: 0.45 },
  // (between the two: a real fright, but no face)
  heard: { d: 0.22, s: 0.4, c: 0.25 },
  // (between a glimpse and a scream he did not see: a voice in his room; he wants to know where it came from)
  latch: { d: 0.16, s: 0, c: 0 },
  radio: { d: 0.04, s: 0.24, c: 0.6 },
  voice: { d: 0.12, s: 0.3, c: 0.3 },
  nothing: { d: 0, s: 0.2, c: 0 },
  // (her, for one frame on the television, the TV pad: less than her voice; each one in TV_RECENT s after
  // others lands by 1 / (1 + half how many there were), so mashing the pad is worth less than spacing it)
  tv: { d: 0.1, s: 0.1, c: 0.12 },
  glimpse: { d: 0.06, s: 0.05, c: 0 },
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
/** The TV flashes that still count against the next one (seconds of the run). */
const TV_RECENT = 10;

/** What the card says he is doing, for a screen reader (the simulation's `doing` lines for the same activities). */
const DOING = {
  seized:'Lifted off the ground',
  routine: 'On the couch, watching a film with the sound low',
  notice: 'Looking up',
  investigate: 'Going to check the lamp',
  inspect: 'Checking the lamp',
  radio: 'Checking the radio',
  startled: 'Frozen',
  leave: 'Heading for the door',
  door: 'Trying the stuck door handle',
  out: 'Outside, not looking back',
};
/** The words under a resident who has gone (src/ui/hud.ts, the `.gone` line and the card's aria-label). */
const GONE_LINE = 'left the house';
// One presentation row per resident, independent of the action switches.
let monitorTemplate;
export function addMonitor(id, name, portrait) {
  // Keep the first row in place. Copy it before adding live IDs and trails.
  const first = document.getElementById('monitor-row');
  if (first) monitorTemplate = first.cloneNode(true);
  const row = first ?? monitorTemplate.cloneNode(true);
  row.id = id + '-meter';
  row.setAttribute('aria-label', name);
  row.querySelector('.portrait img').src = portrait;
  row.querySelector('.who b').textContent = name;
  // The trace moves to the left. Faint copies behind the beam stay on
  // the same SVG clock when the pulse speeds up or slows down.
  const beam = row.querySelector('.trace path');
  for (const offset of [2.4, 1.2]) {
    const trail = beam.cloneNode(false);
    trail.setAttribute('transform', `translate(${offset} 0)`);
    trail.setAttribute('opacity', offset > 2 ? '.12' : '.25');
    beam.before(trail);
  }
  if (!first) document.getElementById('residents').append(row);
  return row;
}

export class JoMeter {
  /** `el`: the resident monitor (index.html: #jo-meter). Without one it only keeps the numbers. */
  constructor(el) {
    this.el = el ?? null;
    this.shown = {};
    this.moodLabel = el?.querySelector('.mood');
    this.reset();
  }

  /** As a run starts, and as Start over leaves it: nothing has happened to him. (src/sim/sim.ts, the new resident.) */
  reset() {
    this.suspicion = 0;
    this.curiosity = 0;
    this.distress = 0;
    this.wantsOut = false;
    this.activity = 'routine';
    this.saw = { ghost: 0, lightcut: 0, heard: 0, voice: 0, radio: 0, latch: 0 };
    this.mem = { foundNothing: 0, shaken: 0, panicked: 0, calmed: 0 };
    this.lampWas = true;
    this.showingWas = false;
    this.manifest = 0;        // how many times she has been shown (sim: ghost.manifest)
    this.seenManifest = -1;   // the showing he last reacted to
    this.frightWas = false;
    this.scareWas = this.scareWas ?? null; // (a scare that is over is not a new one after Start over)
    this.scareDue = 0;
    this.heardWas = this.heardWas ?? null; // (as with a scare: one heard before Start over is not a new one)
    this.voiceWas = this.voiceWas ?? null; // (the same for her voice: jo.js `voiceN`)
    this.seesGhost = false;
    this.lostSight = 0;       // seconds since he last had her in sight
    this.glimpses = 0;
    this.time = 0;
    /** What has moved the numbers, in order: for the check (scripts/proof/23-jo-meter.mjs). */
    this.events = [];
    this.render();
  }

  /**
   * Something lands on him. (src/sim/sim.ts `stim`, the part that moves the numbers; what it has him do next is
   * jo.js's business, not this file's.)
   */
  stim(kind) {
    if (this.activity === 'out' || this.activity === 'dead') return;
    const imp = IMPACT[kind];
    const seenBefore = kind in this.saw ? this.saw[kind] : 0;
    const rep = kind === 'tv' ? 1 / (1 + 0.5 * this.events.filter((e) => e.kind === 'tv' && (this.time || 0) - e.t < TV_RECENT).length) : TUNE.repeat[Math.min(seenBefore, TUNE.repeat.length - 1)];
    const before = this.distress;
    // The more on edge he already is, the harder the next thing lands.
    const amp = 1 + TUNE.edgeAmp * Math.min(1, before / TUNE.shaken);
    if (!this.progress) this.distress = clamp01(this.distress + imp.d * rep * amp);
    this.suspicion = clamp01(this.suspicion + imp.s * rep);
    this.curiosity = clamp01(this.curiosity + imp.c);
    if (kind in this.saw) this.saw[kind] += 1;
    if (kind === 'nothing') this.mem.foundNothing += 1;
    if (before < TUNE.shaken && this.distress >= TUNE.shaken) this.mem.shaken += 1;
    if (!this.wantsOut && this.distress >= TUNE.panic && this.saw.ghost + this.saw.lightcut + this.saw.heard + this.saw.voice > 0) {
      this.wantsOut = true;
      this.mem.panicked += 1;
    }
    this.events.push({ t: Math.round(this.time * 100) / 100, kind, rep, before, distress: this.distress, suspicion: this.suspicion, curiosity: this.curiosity });
  }

  /**
   * What he is doing, in the simulation's words, read off jo.js. The simulation's Jo and this room's Jo do the same
   * things about a lamp by different clocks: here jo.js is followed, state by state.
   *
   *   sit, sitdown, walking back to the couch, fume          routine      ("On the couch", "Going back to the couch")
   *   wonder, ponder (he looks at the lamp that went out)    notice       ("Looking up")
   *   rise, the walk to the lamp, the turn toward it         investigate  ("Going to check the lamp")
   *   reach (the switch), halt (it came back by itself and   inspect      ("Checking the lamp")
   *     he stands and looks), the kick up to the blow
   *   recoil, scared, getting up in a fright                 startled     ("Frozen")
   *   out by the door in a fright                            leave        ("Heading for the front door")
   *   gone                                                   out
   *
   * The kick is this room's own: the simulation's Jo switches the lamp on every time. It is taken as the third
   * check of the lamp, ended by the blow instead of the switch. And the simulation's Jo, frightened once, goes to
   * find Mara ('seek'); this room's Jo leaves the room, and the simulation's word for someone on the way out is 'leave'.
   */
  activityOf(man) {
    if (man.gone) return 'out';
    // (Finish it: down under her, jo.js `fell`, he is in a fright; once it is over (main.js sets `killed`), dead.
    // Start over brings him back)
    if (man.dead) return man.killed ? 'dead' : 'startled';
    const st = man.state;
    const then = st === 'walk' ? man.walk?.then : st === 'settle' ? man.next?.state : null;
    if (st === 'door') return 'door';
    if (man.fright) return then === 'gone' || then === 'door' ? 'leave' : 'startled';
    if (then === 'watch' || then === 'pickup') return 'notice';
    if (st === 'radio' || then === 'radio' || man.alarm?.way === 'radio') return 'radio';
    switch (st) {
      case 'wonder':
      case 'ponder':
      case 'heard':
      case 'watch':
      case 'pickup':
      case 'listen':
        return 'notice';
      case 'rise':
        // (up to see where a scream came from: that is still looking, not the lamp)
        return man.alarm ? 'notice' : 'investigate';
      case 'reach':
      case 'halt':
        return 'inspect';
      case 'kick':
        return man.broken ? 'routine' : 'inspect';
      case 'walk':
      case 'settle':
        return then === 'reach' || then === 'kick' || then === 'halt' ? 'investigate' : then === 'ponder' ? 'notice' : 'routine';
      case 'turn':
        // (a turn has no aim of its own in jo.js: toward the lamp after he looked round at it, else back to the couch)
        return this.activity === 'notice' || this.activity === 'investigate' ? 'investigate' : 'routine';
      default:
        return 'routine';
    }
  }

  /**
   * A step of the page's time. `man`: jo.js's Man, or null while there is none. `world`: run (he reacts only in a
   * run: outside one nothing here moves), lampOn, showing (the Ghost pad is on), her: { x, z } while she is to be
   * seen, else null (the same thing main.js hands `man.step`), scare: the last press of the Scare pad as scare.js
   * tells it ({ mode: 'room' | 'lens', time, facingJo }), or nothing.
   */
  step(dt, man, world) {
    if (this.progress) this.distress = this.progress.fear / 100;
    const lampOn = !!world.lampOn;
    const showing = !!world.showing;
    // (a showing is counted whenever it begins, so that one begun before the run is not taken for a new one in it)
    if (showing && !this.showingWas) this.manifest += 1;
    this.showingWas = showing;
    const cut = this.lampWas && !lampOn;
    this.lampWas = lampOn;
    // The Scare pad. At the camera it is for whoever plays, and nobody in the room sees it: nothing. In the room,
    // she screams where she stands: if it is aimed at him and he can see her, it is her showing herself to him
    // afresh, the strongest thing the simulation has ('ghost'): counted as a new showing, which the lines below
    // then land on him (once: if it is what makes him start, the start is that landing).
    const sc = world.scare ?? null;
    const scareAt = sc ? sc.time ?? null : null;
    // (She may be drawn a few frames after the press: the press waits that long, and no longer, to be seen.)
    if (sc && scareAt !== this.scareWas) this.scareDue = sc.mode === 'room' && sc.facingJo ? 1.5 : 0;
    this.scareWas = scareAt;
    if (this.scareDue > 0) {
      this.scareDue -= dt;
      if (world.run && man && !man.gone && world.her && man.sees(world.her.x, world.her.z)) {
        this.manifest += 1;
        this.scareDue = 0;
      }
    }
    // (a scream he heard: jo.js counts the ones he took; one taken outside a run is not kept for later)
    const heard = !!man && (man.heardN ?? 0) !== this.heardWas && this.heardWas !== null;
    if (man) this.heardWas = man.heardN ?? 0;
    // (her voice, heard: jo.js counts the ones he took, as it does the screams)
    const voiced = !!man && (man.voiceN ?? 0) !== this.voiceWas && this.voiceWas !== null;
    if (man) this.voiceWas = man.voiceN ?? 0;
    // Keep the final reading until Start over.
    if (man?.killed) {
      this.activity = 'dead';
      this.render();
      return;
    }
    if (man?.state === 'seized') {
      this.activity = 'seized';
      this.distress = 1;
      this.render();
      return;
    }
    if (!man || !world.run) {
      this.frightWas = !!man?.fright;
      return;
    }
    this.time += dt;

    // ---- what happens to him (sim: processPending, perceive)
    if (cut && !man.gone) this.stim('lightcut');
    if (heard && !man.gone && !man.fright) this.stim('heard');
    if (voiced && !man.gone && !(man.fright && !man.fright.bolt)) this.stim('voice');
    const fright = !!man.fright;
    // (He has her in sight only once he has started at her: until jo.js says so, he has not taken her in.)
    const sees = fright && !man.gone && !!world.her && man.sees(world.her.x, world.her.z);
    if (fright && !this.frightWas && !man.fright.bolt) {
      this.seenManifest = this.manifest;
      this.glimpses = 0;
      this.stim('ghost');
    } else if (sees && this.seenManifest !== this.manifest) {
      this.seenManifest = this.manifest;
      this.glimpses = 0;
      this.stim('ghost');
    } else if (sees && !this.seesGhost && this.lostSight >= TUNE.glimpseAfter && this.glimpses < TUNE.glimpses) {
      this.glimpses += 1;
      this.stim('glimpse');
    }
    this.frightWas = fright;
    this.lostSight = sees ? 0 : this.lostSight + dt;
    this.seesGhost = sees;

    // ---- what he is doing (sim: updateResident), and the check of the lamp that has just ended
    const was = this.activity;
    this.activity = this.activityOf(man);
    if ((was === 'inspect' || was === 'radio') && this.activity === 'routine') {
      this.curiosity = 0;
      this.stim('nothing');
    }

    // ---- it wears off (sim: decay)
    if (this.activity !== 'out') {
      let rate = man.fright || this.seesGhost ? 0 : TUNE.decay.distress;
      if (!lampOn) rate *= 0.5;
      if (!this.progress) this.distress = Math.max(0, this.distress - rate * dt);
      if (this.activity !== 'investigate' && this.activity !== 'inspect') this.curiosity = Math.max(0, this.curiosity - TUNE.decay.curiosity * dt);
      this.suspicion = Math.max(0, this.suspicion - TUNE.decay.suspicion * dt);
      if (this.wantsOut && !man.fright && this.distress < TUNE.calm) {
        this.wantsOut = false;
        this.mem.calmed += 1;
      }
    }
    this.render();
  }

  // Curiosity can draw him across the room, but only distress unlocks
  // Finish It. A decision to leave never sets fear to a fixed value.
  static scaredAt = TUNE.shaken;
  mood() {
    const a = this.activity;
    if (a === 'out') return { mood: 'gone', word: 'gone', level: 0 };
    if (a === 'dead') return { mood: 'dead', word: 'dead', level: 0 };
    if (a === 'seized') return {mood:'scared',word:'terrified',level:1};
    if (this.progress) return this.progress.mood();
    const level = Math.round(Math.min(1, Math.max(this.distress, this.suspicion * 0.7, this.curiosity * 0.45)) * 20) / 20;
    if (this.distress >= TUNE.panic) return { mood: 'scared', word: 'terrified', level: Math.max(0.9, level) };
    if (this.distress >= JoMeter.scaredAt) return { mood: 'scared', word: 'scared', level: Math.max(0.7, level) };
    if (this.distress >= 0.2) return { mood: 'uneasy', word: 'nervous', level: Math.max(0.5, level) };
    if (a === 'investigate' || a === 'inspect' || a === 'radio' || a === 'help') return { mood: 'uneasy', word: 'curious', level: Math.max(0.4, level) };
    if (this.suspicion >= 0.25) return { mood: 'uneasy', word: 'uneasy', level: Math.max(0.45, level) };
    return { mood: 'calm', word: 'calm', level: Math.min(0.3, Math.max(0.12, level)) };
  }

  /** Writes to the page only what has changed. (src/ui/hud.ts `put`, and the residents' cards in `refresh`.) */
  render() {
    if (!this.el) return;
    const m = this.mood();
    const put = (key, value, write) => {
      if (this.shown[key] === value) return;
      this.shown[key] = value;
      write(value);
    };
    const score = this.activity !== 'seized' && this.progress && !['gone','dead'].includes(m.mood) ? ' '+this.progress.fear+'%' : '';
    put('mood', `${m.mood}|${m.word}|${score}`, () => {
      this.moodLabel.textContent = m.word + score;
      this.el.dataset.mood = m.mood;
    });
    put('about', `${m.word}|${this.activity}`, () => this.el.setAttribute('aria-label',
      m.mood === 'dead' ? 'Jo is dead.' : `Jo: ${m.mood === 'gone' ? GONE_LINE : m.word}. ${DOING[this.activity] ?? DOING.routine}.`));
  }

  /** Everything, as numbers: for the check. */
  read() {
    return { ...this.mood(), activity: this.activity, suspicion: this.suspicion, curiosity: this.curiosity, distress: this.distress, wantsOut: this.wantsOut, seesGhost: this.seesGhost, saw: { ...this.saw }, mem: { ...this.mem }, events: this.events.map((e) => ({ ...e })), shown: { ...this.shown } };
  }
}
