// The jump scare: her face, screaming.
//
//   const scare = new JumpScare({ base: 'assets/scare/', muted: () => false, still: () => false, her: () => ({ live, front, sound }) });
//   scare.preload();   // once, at load: the two pictures and the sound
//   scare.fire();      // from a tap or a key; false if one is already running (or if this press let her go)
//   scare.at           // the last press: { mode: 'room' | 'lens', time, facingJo }, or null before the first
//   scare.held         // is she held at the glass at this moment (until the next press, or `scare.release()`)
//
// There are two of it.
//   * As her (scare3d.js): the woman in the room has a face under her hair. In the room ('room') she screams where
//     she stands, at what is before her: if that is Jo and he can see her, it is for him (`at.facingJo`; the page
//     frightens him). Walked out to the glass ('lens') she turns to the lens, comes through it until her face
//     nearly fills the page, screams, and stays there until the pad is pressed again: that one is for whoever is
//     watching, and nobody in the room reacts to it. No cut, no picture. It is loaded after the first tap on the
//     page, never before (the page's first load is what it was), and it plays when her face is there (`?scare=3d`;
//     `?head=<name>` picks the head).
//   * The flat one, below: a picture cut in over the whole page, for whoever is watching ('lens', never held). It
//     plays when her face is not there (not loaded yet, her film in place of her), and with `?scare=2d`. With her
//     already large at the glass there is no rush up to it: it begins at the flash. In seconds from the tap:
//       0.00  the screen cuts to black and she is there, mouth shut, rushing up to the glass
//       0.09  one cold flash; the scream: her face shaking, still coming closer
//       1.15  black
//       1.25  the page comes back over 0.45 s
// With `still()` true (reduced motion) there is no rush, no flash and no shake.
// The flat one, typed, is src/ui/jumpscare.ts in the game; scripts/jumpscare/ makes the pictures and the sound.

/** Is the scare her, in the room, unless the page says otherwise (`?scare=2d`: the flat one)? */
const AS_HER = true;

const T_SCREAM = 0.09;
const T_BLACK = 1.15;
const T_BACK = 1.25;
const T_END = 1.7;

const css = (el, s) => Object.assign(el.style, s);

export class JumpScare {
  constructor({ base = 'assets/scare/', muted = () => false, still = () => false, picture, play, her } = {}) {
    this.base = base;
    // `her()`: `{ live, front, sound, set }` as the page has them now: what the scare as her drives (scare3d.js).
    this.her = her;
    const asked = new URLSearchParams(location.search);
    this.asHer = !!her && (asked.get('scare') === '3d' || (asked.get('scare') !== '2d' && AS_HER));
    this.headAsked = asked.get('head');
    this.three = null;
    this.loading = null;
    /** The last press that began one: which of the two it was, when (seconds, the page's clock), and whether she was turned to Jo where he could see her. */
    this.at = null;
    this.muted = muted;
    // `play()`: the page's own way of sounding the scream (sound.js, from a module); true if it did. Without
    // it, or if it could not, the <audio> element below is played (which needs byte ranges of the server to
    // play a second time in WebKit).
    this.play = play;
    this.still = still;
    this.picture = picture;
    this.running = false;
    this.root = null;
    this.sound = null;
  }

  preload() {
    if (this.root) return;
    const root = (this.root = document.createElement('div'));
    root.id = 'scare';
    root.setAttribute('aria-hidden', 'true');
    css(root, { position: 'fixed', inset: '0', zIndex: '2147483000', background: '#000', overflow: 'hidden', pointerEvents: 'none', display: 'none', contain: 'strict' });
    const face = (name) => {
      const img = this.picture ? this.picture(`${this.base}${name}.webp`) : Object.assign(document.createElement('img'), { alt: '', decoding: 'async', draggable: false, src: new URL(`${this.base}${name}.webp`, document.baseURI).href });
      // A square picture as wide as the longer side of the window, centred: on any shape of screen her face fills it.
      css(img, { position: 'absolute', left: '50%', top: '50%', width: '100vmax', height: '100vmax', maxWidth: 'none', marginLeft: '-50vmax', marginTop: '-50vmax', transformOrigin: '50% 50%', willChange: 'transform', visibility: 'hidden', userSelect: 'none' });
      img.decode?.().catch(() => undefined);
      root.append(img);
      return img;
    };
    this.stare = face('stare');
    this.scream = face('scream');
    this.flash = document.createElement('i');
    css(this.flash, { position: 'absolute', inset: '0', background: '#dfe9ff', opacity: '0', mixBlendMode: 'screen' });
    root.append(this.flash);
    document.body.append(root);
    // The sound is asked for once the page has loaded, never before: a browser may hold the page's
    // load back for a sound it is still fetching.
    if (document.readyState === 'complete') this.arm();
    else window.addEventListener('load', () => this.arm(), { once: true });
    // The scare as her: asked for after the first tap or key on the page (the door's), or at once where there is
    // no door (a capture). For a check: window.__proof.scare3d.
    if (this.asHer) {
      const begun = document.getElementById('app')?.dataset.begun === 'true';
      if (begun) void this.loadHer();
      else {
        const go = () => {
          removeEventListener('pointerdown', go, true);
          removeEventListener('keydown', go, true);
          setTimeout(() => void this.loadHer(), 250);
        };
        addEventListener('pointerdown', go, true);
        addEventListener('keydown', go, true);
      }
    }
    if (window.__proof) {
      const self = this;
      window.__proof.scare3d = {
        get ready() {
          return !!self.three?.ready;
        },
        get head() {
          return self.three?.head?.name ?? null;
        },
        get failed() {
          return self.three?.failed ?? null;
        },
        /** How many have played, what her face is told at this moment, how her head is wrenched in this one, and how often each copy of it has been drawn. */
        get state() {
          const h = self.her?.() ?? {};
          return self.three ? { count: self.three.count, running: self.three.running, mode: self.three.mode, holding: self.three.holding, shows: self.three.shows, pose: self.three.pose ?? null, t0: self.three.t0, hitIn: self.three.hitIn, wind: self.three.lead, winding: self.three.winding, back: self.three.back ?? null, ends: self.three.running ? self.three.ends() : null, struck: self.three.struck, tells: (self.three.tells ?? []).map((x) => x.kind), tellAt: (self.three.tells ?? []).map((x) => x.at), minis: self.three.minis ?? 0, miniDue: self.three.miniAt ?? null, hunt: self.three.hunt ?? null, hidden: !!self.three.hidden, leave: self.three.leave ? { kind: self.three.leave.kind, len: self.three.leave.len } : null, leaving: self.three.leaving ?? null, phase: self.three.phase ?? null, sigma: self.three.sigma ?? 0, clip: self.three.clip ? (({ d, sigma, phaseOf, audioAt, exitOf, sound, ...c }) => c)(self.three.clip) : null, faceBox: self.three.faceBox ?? null, facingLens: self.three.facingLens, twist: h.live?.twist ? [...h.live.twist] : null, face: { ...self.three.state }, drawn: [h.live?.face?.drawn ?? 0, h.front?.twin?.face?.drawn ?? 0] } : null;
        },
        /** The last press that began one (`JumpScare.at`). */
        get at() {
          return self.at;
        },
        /** Which of the two it would be at this moment ('room' or 'lens'), and whether she is turned to Jo where he can see her. */
        get would() {
          return self.three ? { mode: self.three.pick(), facingJo: self.three.facing() } : null;
        },
        load: () => self.loadHer(),
        fire: () => self.fire(),
        /** Everything as it is `t` seconds into a scare, held there (null: let go). `mode`: 'room' or 'lens'; without it, by where she is. */
        frame(t, mode) {
          if (!self.three) return false;
          const on = self.three.frame(t, mode) && t !== null && t !== undefined;
          return (self.running = on);
        },
        /** Held at the glass: lets her go (as the second press does). */
        release: () => self.release(),
        tune: (name, value) => self.three && (self.three.constructor[name] = value),
      };
    }
  }

  /** Her face and what plays it (scare3d.js), once. */
  loadHer() {
    if (!this.asHer) return Promise.resolve(false);
    return (this.loading ??= import('./scare3d.js')
      .then(async (m) => {
        this.three = new m.Scare3D({ her: this.her, still: this.still });
        return this.three.load(this.headAsked ? [this.headAsked] : null, this.her().set);
      })
      .catch((e) => {
        console.warn(`scare3d: ${String(e.message || e).slice(0, 200)}`);
        return false;
      }));
  }

  /** How much of her has to be drawn for the scare although she is hidden, 0..1. */
  get shows() {
    return this.three?.shows ?? 0;
  }

  arm() {
    if (this.sound) return;
    this.sound = new Audio(new URL(`${this.base}scream.mp3`, document.baseURI).href);
    this.sound.preload = 'auto';
    if (navigator.webdriver && !/[?&]audible=1\b/.test(location.search)) this.sound.volume = 0; // (headless checks: never through the speakers)
    this.sound.load();
  }

  /** At the glass, gone from the tap until she comes ("where is she"): she is not drawn. */
  get hiding() {
    return !!(this.three?.running && this.three.hidden);
  }

  /** True while her face is on the screen. */
  get showing() {
    return this.running;
  }

  /** Is she held at the glass (from the press until she is let go)? */
  get held() {
    return !!this.three?.holding;
  }

  /** Will the next one wind up before its hit (her face loaded, no `?windup=0`)? Then the tap is answered at once. */
  get windup() {
    const S3 = this.three?.ready ? this.three.constructor : null;
    return !!S3 && !S3.NO_WINDUP && S3.FIX_WIND !== 0;
  }

  /** In the windup of one (tapped, its hit not yet come)? */
  get winding() {
    return !!this.three?.winding;
  }

  /** The ambient pre-tells (scare3d.js `ambient`), every frame of the page: `run`, a run is on. */
  ambient(dt, run) {
    this.three?.ambient?.(dt, run && !this.running);
  }

  /** Held at the glass: lets her go, her hair falling shut. False if she was not held. */
  release() {
    return !!this.three?.release();
  }

  /** The scream: the page's own way of sounding it, or the <audio> element. `hit`: seconds from now to the moment its onset is to be heard on (the page's way only). */
  shriek(hit) {
    if (this.muted() || this.play?.(hit)) return;
    try {
      this.arm();
      this.sound.currentTime = 0;
      this.sound.volume = 1;
      void this.sound.play()?.catch(() => undefined);
    } catch {
      // No sound is still a scare.
    }
  }

  fire() {
    // (in the windup, a second press strikes at once: the hit now, the scream on it)
    if (this.three?.winding) {
      const hit = this.three.strike();
      if (hit !== null) this.shriek(hit + (this.three.constructor.SHOWN ?? 0));
      return false;
    }
    // (held at the glass, the press is the one that lets her go)
    if (this.held) {
      this.release();
      return false;
    }
    if (this.running) return false;
    this.preload();
    const time = performance.now() / 1000;
    // As her, when her face is there to play it.
    if (this.three?.ready && this.three.fire()) {
      this.at = { mode: this.three.mode, time, facingJo: this.three.mode === 'room' && this.three.facing(), hitIn: this.three.hitIn };
      this.running = true;
      // (at the glass the lamp dies first and she is pushed in: the scream is when she lands, not at the tap)
      const wait = this.three.screamIn ?? 0;
      clearTimeout(this.screamLater);
      if (wait > 0) this.screamLater = setTimeout(() => this.three.running && this.shriek(), wait * 1000);
      else this.shriek(this.three.hitIn + (this.three.constructor.SHOWN ?? 0));
      const watch = () => {
        if (this.three.running) requestAnimationFrame(watch);
        else this.running = false;
      };
      requestAnimationFrame(watch);
      return true;
    }
    // (Tim, 2026-12-11: never the old flat picture. Not ready as her yet, nothing here: the page shows her and
    // waits for her face (main.js `waitForHer`). `JumpScare.PICTURE` true brings the picture back.)
    if (!JumpScare.PICTURE) return false;
    this.at = { mode: 'lens', time, facingJo: false };
    this.running = true;
    const still = !!this.still();
    this.shriek();
    const { root, stare, scream, flash } = this;
    css(root, { display: 'block', opacity: '1' });
    // The picture is a square as wide as the window's longer side, so a wide (or tall) window cuts it. Her eyes
    // and her mouth span about half of it: `full` is the size at which that half just fills the shorter side.
    const full = Math.min(1.6, Math.max(1, (Math.min(innerWidth, innerHeight) / Math.max(innerWidth, innerHeight)) * 2));
    // (with her already at the glass and to be seen, large on the page, there is no rush up to it: it begins at the flash)
    const h = this.her?.() ?? {};
    const near = !still && !!h.live && h.live.twinned && h.live.outside && h.live.out > (h.live.constructor.REACH ?? 3) - 0.3 && h.shown !== false;
    const t0 = performance.now() - (near ? T_SCREAM * 1000 : 0);
    let seed = (t0 * 1000) | 0 || 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    const frame = (now) => {
      const t = (now - t0) / 1000;
      if (t >= T_END) {
        css(root, { display: 'none' });
        stare.style.visibility = scream.style.visibility = 'hidden';
        this.running = false;
        return;
      }
      if (t < T_SCREAM) {
        // She arrives: from half size to full in under a tenth of a second, fastest at the start.
        const k = 1 - Math.pow(1 - t / T_SCREAM, 3);
        stare.style.visibility = 'visible';
        scream.style.visibility = 'hidden';
        const z = full * (still ? 0.9 : 0.4 + 0.46 * k);
        stare.style.transform = `translateY(${(3.5 * z).toFixed(2)}vmax) scale(${z.toFixed(3)})`;
      } else if (t < T_BLACK) {
        const k = (t - T_SCREAM) / (T_BLACK - T_SCREAM);
        stare.style.visibility = 'hidden';
        scream.style.visibility = 'visible';
        if (still) scream.style.transform = `translateY(${(2 * full * 0.9).toFixed(2)}vmax) scale(${(full * 0.9).toFixed(3)})`;
        else {
          // Still coming: closer all the way through, and shaking, hardest at first.
          const amp = 2.0 - 1.1 * k;
          const z = full * (0.86 + 0.14 * (1 - Math.pow(1 - k, 2)));
          scream.style.transform = `translate(${(rnd() * amp).toFixed(2)}vmax, ${(2 * z + rnd() * amp).toFixed(2)}vmax) rotate(${(rnd() * (2.4 - k)).toFixed(2)}deg) scale(${z.toFixed(3)})`;
          flash.style.opacity = String(Math.max(0, 0.6 * (1 - (t - T_SCREAM) / 0.13)));
        }
      } else {
        stare.style.visibility = scream.style.visibility = 'hidden';
        flash.style.opacity = '0';
        root.style.opacity = String(t < T_BACK ? 1 : Math.max(0, 1 - (t - T_BACK) / (T_END - T_BACK)));
      }
      requestAnimationFrame(frame);
    };
    frame(near ? performance.now() : t0);
    requestAnimationFrame(frame);
    return true;
  }
}
JumpScare.PICTURE = false;   // Tim, 2026-12-11: the old flat picture scare is never shown
