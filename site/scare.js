// Only the live 3D ghost can play a scare. The page waits for her rig on a
// cold first press. One press owns one timeline, including any gaps between shots.
export class JumpScare {
  constructor({ base = 'assets/scare/', muted = () => false, still = () => false, play, her } = {}) {
    this.base = base;
    // `her()`: `{ live, front, sound, set }` as the page has them now: what the scare as her drives (scare3d.js).
    this.her = her;
    const asked = new URLSearchParams(location.search);
    this.asHer = !!her;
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
    this.running = false;
    this.preloaded = false;
    this.sound = null;
  }

  preload() {
    if (this.preloaded) return;
    this.preloaded = true;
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
          return self.three ? { count: self.three.count, running: self.three.running, mode: self.three.mode, holding: self.three.holding, shows: self.three.shows, pose: self.three.pose ?? null, t0: self.three.t0, hitIn: self.three.hitIn, wind: self.three.lead, winding: self.three.winding, back: self.three.back ?? null, ends: self.three.running ? self.three.ends() : null, struck: self.three.struck, tells: (self.three.tells ?? []).map((x) => x.kind), tellAt: (self.three.tells ?? []).map((x) => x.at), hunt: self.three.hunt ?? null, hidden: !!self.three.hidden, leave: self.three.leave ? { ...self.three.leave } : null, leaving: self.three.leaving ?? null, ceiling: h.live?.ceiling ?? null, phase: self.three.phase ?? null, sigma: self.three.sigma ?? 0, clip: self.three.clip ? (({ d, sigma, phaseOf, audioAt, exitOf, sound, ...c }) => c)(self.three.clip) : null, faceBox: self.three.faceBox ?? null, facingLens: self.three.facingLens, twist: h.live?.twist ? [...h.live.twist] : null, face: { ...self.three.state }, drawn: [h.live?.face?.drawn ?? 0, h.front?.twin?.face?.drawn ?? 0] } : null;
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
      this.at = { mode: this.three.mode, time, facingJo: this.three.mode === 'room' && !this.three.ceiling && this.three.facing(), hitIn: this.three.hitIn };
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
    return false;
  }
}
