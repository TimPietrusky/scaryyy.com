// The intro: twelve seconds of the living room, path-traced offline (scripts/proof/27-intro.py), played full
// frame when the page starts, before play. Four shots cut as a film is; the last one backs out of the room onto the
// game's own camera, and its last frame is the game's first, so the clip resolves into the live room.
//
// What the page (main.js) does with it, two lines:
//
//   import { Intro } from './intro.js';
//   Intro.start(params);              // at the top, once `params` is made: plays it unless it is not wanted
//
// It needs nothing else from the page. It watches the page for the moment the room is loaded and drawn
// (#app[data-loading] goes 'false'), and hands over then: while the room is still loading when the clip ends, the
// clip holds its last frame (which is the room) under the page's own card. It is not played for the captures
// (?ui=0, ?auto), with ?intro=0, or when the visitor asks for less motion (?intro=1 plays it anyway).
//
// The clip is an H.264 mp4 held as base64 in a module (assets/intro/clip.js, scripts/proof/27-intro-pack.mjs):
// a module arrives wherever the page's own scripts do, and a blob: URL needs no byte ranges from the host (a
// file host that does not answer them stops WebKit playing a video). media-src must allow blob: (it does).
//
// It opens on black and the game's name (TITLE), then the clip, as she sees it: the hall, creeping to the room; Jo's
// face in the set's light; the lamp dipping, and for those frames she is in the door behind him; the room settling
// into the game's frame.
//
// One tap, a click or any key skips it. Its sound: the room's bed (its clock) and the television, from the page's own
// sound modules; a low drone made here, rising from the hall; all of it dead for the dip, a sub thump as she goes,
// and a beat of silence before the room is handed over. It plays only where the browser lets a page make sound before
// a tap; elsewhere the intro is silent.
//
// For the checks: window.__intro.state(), .skip(); with ?introhold the last frame waits for __intro.release().

const FADE = 0.45; // the clip's last frame into the live room, seconds
const SKIP_FADE = 0.25;
/** Black, and the game's name over it, before the clip's first frame (seconds; the clip's television counts it). */
const TITLE = 1.8;
/** When the last shot starts and lands (seconds of the clip): through it the picture glides to where the canvas is. */
const LAST_SHOT = 6.25;
const LAND = 9.2;
/** The lamp's dip in the clip (seconds, frames 126 to 134 at 24): she is in the door, and the sound is gone. */
const DIP = [5.25, 5.583];
/** Silence before the room is handed over (seconds before the clip's end). */
const HUSH = 0.55;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Intro {
  /** The atmosphere's modules, beside the page (e.g. './assets/atmosphere/house.js'): see sound(). */
  static LAYERS = [];
  /** Their levels by name, into the intro's master (the room's bed is 0.5). */
  static LAYER_GAIN = {};

  /** Plays it if it is wanted here. Returns the Intro, or null. */
  static start(params = new URLSearchParams(location.search)) {
    if (!Intro.wanted(params)) return null;
    const intro = new Intro();
    intro.play();
    return intro;
  }

  static wanted(params) {
    Intro.HOLD = params.has("introhold");
    if (
      params.get("intro") === "0" ||
      params.get("ui") === "0" ||
      params.has("auto")
    )
      return false;
    if (params.get("intro") === "1") return true;
    return !(
      typeof matchMedia === "function" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  constructor({
    app = document.getElementById("app"),
    canvas = document.getElementById("view"),
  } = {}) {
    this.app = app;
    this.canvas = canvas;
    this.playing = false;
    this.done = false;
    this.skipped = false;
    this.endedAt = null;
    this.held = false;
    this.error = null;
    this.audio = null;
    this.t0 = performance.now();
    this.finished = new Promise((r) => (this.resolve = r));
    if (typeof window !== "undefined") window.__intro = this;
  }

  async play() {
    const layer = (this.layer = document.createElement("div"));
    layer.id = "intro";
    layer.setAttribute("role", "img");
    layer.setAttribute(
      "aria-label",
      "Night. The living room, from the hall, along the bookcase, over Jo’s shoulder, and out.",
    );
    Object.assign(layer.style, {
      position: "fixed",
      inset: "0",
      zIndex: "20",
      background: "#05070c",
      overflow: "hidden",
      cursor: "pointer",
      transition: "opacity 0.3s linear",
      touchAction: "manipulation",
    });
    const video = (this.video = document.createElement("video"));
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.disablePictureInPicture = true;
    for (const a of ["muted", "playsinline", "webkit-playsinline"])
      video.setAttribute(a, "");
    Object.assign(video.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: "100%",
      height: "100%",
      objectFit: "fill",
      background: "#05070c",
      pointerEvents: "none",
      visibility: "hidden",
    });
    const hint = (this.hint = document.createElement("p"));
    hint.textContent = matchMedia("(pointer: coarse)").matches
      ? "Tap to skip"
      : "Click or any key to skip";
    Object.assign(hint.style, {
      position: "absolute",
      right: "max(14px, env(safe-area-inset-right))",
      bottom: "max(12px, env(safe-area-inset-bottom))",
      margin: "0",
      padding: "5px 10px 6px",
      borderRadius: "9px",
      background: "rgba(5, 7, 12, 0.72)",
      color: "#f3ead6",
      font: '600 12px/1.2 ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif',
      letterSpacing: "0.02em",
      opacity: "0",
      transition: "opacity 0.6s ease",
      pointerEvents: "none",
    });
    const title = (this.title = document.createElement("p"));
    title.textContent = "scaryyy";
    Object.assign(title.style, {
      position: "absolute",
      left: "0",
      right: "0",
      top: "50%",
      margin: "0",
      transform: "translateY(-50%)",
      textAlign: "center",
      color: "#f3ead6",
      font: 'italic 800 clamp(30px, 6.2vw, 68px)/1.1 ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif',
      letterSpacing: "0.01em",
      opacity: "0",
      transition: "opacity 0.55s ease",
      pointerEvents: "none",
    });
    layer.append(video, title, hint);
    // (in the page's own layer, just over the canvas: over everything while it plays, under the card and the pads
    // once it is over; the page's #app is a stacking context of its own, so a layer outside it could not be between)
    if (this.canvas?.parentNode) this.canvas.after(layer);
    else document.body.append(layer);
    // Skipping: one tap or click anywhere, or any key. Nothing of it reaches the page under it (Enter would begin).
    this.onKey = (e) => {
      if (this.done || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !this.held) this.skip();
    };
    this.onPointer = (e) => {
      if (this.done || this.held) return;
      e.preventDefault();
      e.stopPropagation();
      this.skip();
    };
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", this.onKey, true);
    layer.addEventListener("pointerdown", this.onPointer);
    // (the click that follows a skipping tap is the intro's too: it would land on the canvas, and a click there
    // begins the game, past its card)
    layer.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (this.held) this.letGo();
    });
    this.place();
    this.onResize = () => this.place();
    addEventListener("resize", this.onResize);
    // the page's room loaded and drawn: watched, not told
    this.roomReady = new Promise((resolve) => {
      const check = () => this.app?.dataset.loading === "false";
      if (check()) return resolve();
      const mo = new MutationObserver(() => {
        if (check()) {
          mo.disconnect();
          resolve();
        }
      });
      mo.observe(this.app, {
        attributes: true,
        attributeFilter: ["data-loading"],
      });
    }).then(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    );
    try {
      const { default: clip } = await import("./assets/intro/clip.js");
      if (this.done) return;
      const raw = atob(clip.mp4);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      this.url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
      this.length = clip.seconds;
      video.src = this.url;
      // Black and the name first; the room's bed under it where sound may start.
      this.sound();
      requestAnimationFrame(() => (title.style.opacity = "1"));
      await new Promise((r) => setTimeout(r, (TITLE - 0.6) * 1000));
      title.style.opacity = "0";
      await new Promise((r) => setTimeout(r, 600));
      if (this.done || this.held) return;
      video.addEventListener("ended", () => this.end(false), { once: true });
      video.addEventListener(
        "error",
        () => this.fail(`the clip did not play (${video.error?.code ?? "?"})`),
        { once: true },
      );
      await video.play();
      video.style.visibility = "visible";
      if (this.done) return;
      this.playing = true;
      this.playedAt = performance.now();
      hint.style.opacity = "0.85";
      setTimeout(() => (hint.style.opacity = "0"), 3200);
      this.audio?.clip(video.currentTime);
      const loop = () => {
        if (this.done) return;
        this.place();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    } catch (e) {
      this.fail(String(e?.message || e));
    }
    return this.finished;
  }

  /**
   * Where the picture goes: the page's canvas is the frame (its box, as moved: on a narrow screen the page slides
   * the canvas to keep Jo and his set in view). Until the last shot the picture is centred on the screen; through
   * the last shot it glides to where the canvas is, so that it lands on the live room.
   */
  place() {
    const v = this.video;
    if (!v || !this.canvas) return;
    const r = this.canvas.getBoundingClientRect();
    const w =
      r.width > 0 ? r.width : Math.min(innerWidth, (innerHeight * 16) / 9);
    const h = r.height > 0 ? r.height : (w * 9) / 16;
    const top = r.height > 0 ? r.top : (innerHeight - h) / 2;
    const centred = (innerWidth - w) / 2;
    const k =
      this.held || this.done ? 1 : smooth(LAST_SHOT, LAND, v.currentTime || 0);
    const left = centred + ((r.width > 0 ? r.left : centred) - centred) * k;
    Object.assign(v.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${w}px`,
      height: `${h}px`,
    });
  }

  skip() {
    if (this.done || this.held) return;
    this.skipped = true;
    this.skippedAt = this.video ? this.video.currentTime : 0;
    this.end(true);
  }

  /** The clip is over (or skipped): into the live room, now or as soon as the room is drawn. */
  async end(skipped) {
    if (this.held || this.done) return;
    this.endedAt = this.video ? +this.video.currentTime.toFixed(3) : 0;
    this.held = true;
    this.audio?.fade(skipped ? SKIP_FADE : FADE + 0.3);
    const v = this.video;
    // (skipped: straight to the last frame, which is the room the game opens on)
    if (skipped && v && v.duration > 0) {
      v.pause();
      try {
        v.currentTime = Math.max(0, v.duration - 0.02);
      } catch {
        // (not seekable yet: it goes as it is)
      }
    }
    this.place();
    this.hint.style.opacity = "0";
    this.title.style.opacity = "0";
    this.layer.style.cursor = "default";
    // (taps go to the page again once the skipping tap's click has come, or a moment after: see the click above)
    if (skipped && !this.error) setTimeout(() => this.letGo(), 700);
    else this.letGo();
    // Under the page's card and pads from here (they are what the visitor needs next), over the canvas.
    this.layer.style.zIndex = "0";
    this.layer.style.background = "transparent";
    removeEventListener("keydown", this.onKey, true);
    removeEventListener("keyup", this.onKey, true);
    await this.roomReady;
    // (?introhold, for the checks only: the last frame stays until __intro.release(), to be measured against the room)
    if (Intro.HOLD) await new Promise((r) => (this.release = r));
    this.layer.style.transition = `opacity ${skipped ? SKIP_FADE : FADE}s linear`;
    this.layer.style.opacity = "0";
    setTimeout(() => this.finish(), (skipped ? SKIP_FADE : FADE) * 1000 + 50);
  }

  letGo() {
    if (this.layer) this.layer.style.pointerEvents = "none";
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.playing = false;
    this.doneAt = (performance.now() - this.t0) / 1000;
    removeEventListener("resize", this.onResize);
    this.video?.pause();
    this.layer?.remove();
    // (the clip's memory is let go a moment later: dropped while the video still reads it, WebKit counts a
    // cancelled request)
    const url = this.url;
    if (url) setTimeout(() => URL.revokeObjectURL(url), 2000);
    this.resolve(this.state());
  }

  fail(why) {
    this.error = why;
    console.warn(`intro: ${why}`);
    // (no intro is no harm: the page goes on as it would have without it)
    this.held = false;
    this.end(true);
  }

  /** The room's bed and the television's sound under the clip, where sound may start without a tap. */
  async sound() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (localStorage.getItem("proof.muted") === "1") return;
    } catch {
      // (no storage)
    }
    let ctx;
    try {
      ctx = new Ctx();
      if (ctx.state !== "running")
        await Promise.race([
          ctx.resume(),
          new Promise((r) => setTimeout(r, 250)),
        ]);
    } catch {
      return;
    }
    if (ctx.state !== "running" || this.held || this.done) {
      ctx.close?.().catch(() => undefined);
      return;
    }
    const master = ctx.createGain();
    master.gain.value = 0;
    // (silent under automation, navigator.webdriver, like sound.js SILENT: headless checks never reach the speakers)
    master.connect(navigator.webdriver && !/[?&]audible=1\b/.test(location.search) ? ctx.createGain() : ctx.destination);
    // (the room, the television and the atmosphere go through `bed`; the drone and the thump are beside it)
    const bed = ctx.createGain();
    bed.connect(master);
    this.audio = {
      ctx,
      clip: () => undefined,
      fade: (s) => {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(master.gain.value, now);
        master.gain.linearRampToValueAtTime(0, now + s);
        setTimeout(() => ctx.close?.().catch(() => undefined), s * 1000 + 100);
      },
    };
    const decode = (b64) => {
      const raw = atob(b64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return new Promise((res, rej) =>
        ctx.decodeAudioData(bytes.buffer, res, rej),
      );
    };
    try {
      const [beds, tv] = await Promise.all([
        import("./assets/audio/beds.js"),
        import("./assets/tv/sound.js"),
      ]);
      const [room, show] = await Promise.all([
        decode(beds.default.room),
        decode(tv.default.mp3),
      ]);
      if (this.held || this.done) return;
      const at = 0;
      // the room: as sound.js plays its bed (0.5 into 0.8)
      const r = ctx.createBufferSource();
      r.buffer = room;
      r.loop = true;
      const rg = ctx.createGain();
      rg.gain.value = 0.5;
      r.connect(rg).connect(bed);
      // the television: across the room and low (sound.js's filter, tv.js's level), where its programme is: the
      // programme's clock started with the page, as the clip did
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2400;
      const tg = ctx.createGain();
      tg.gain.value = 0.3;
      const s = ctx.createBufferSource();
      s.buffer = show;
      s.connect(tg).connect(lp).connect(bed);
      const now = ctx.currentTime;
      r.start(now, at % room.duration);
      s.start(
        now,
        Math.min(show.duration - 0.05, (performance.now() - this.t0) / 1000),
      );
      master.gain.setValueAtTime(0, now);
      master.gain.linearRampToValueAtTime(0.8, now + 0.6);
      this.audio.started = true;
      // The house's own atmosphere (QUEUE 16: assets-src/proof/atmosphere/, rain on the window among it), once it is
      // packed: Intro.LAYERS lists its modules. Each is a module like assets/audio/beds.js, `export default
      // { name: base64 mp3, ... }`, every entry looped under the clip at Intro.LAYER_GAIN[name] ?? 0.5. Empty until
      // then: no module is asked for that is not there.
      for (const path of Intro.LAYERS) {
        import(path)
          .then(async (m) => {
            for (const [name, b64] of Object.entries(m.default)) {
              if (typeof b64 !== "string" || this.held || this.done) continue;
              const buf = await decode(b64);
              const src = ctx.createBufferSource();
              src.buffer = buf;
              src.loop = true;
              const g = ctx.createGain();
              g.gain.value = Intro.LAYER_GAIN[name] ?? 0.5;
              src.connect(g).connect(bed);
              src.start(
                ctx.currentTime,
                ((performance.now() - this.t0) / 1000) % buf.duration,
              );
            }
          })
          .catch((e) =>
            console.warn(
              `intro: atmosphere ${path} (${String(e?.message || e).slice(0, 120)})`,
            ),
          );
      }
      // The drone: two low sines a fifth apart (38 and 57 Hz), slowly beating, under a lowpass; it rises from the hall.
      const drone = ctx.createGain();
      drone.gain.value = 0;
      const dl = ctx.createBiquadFilter();
      dl.type = "lowpass";
      dl.frequency.value = 140;
      drone.connect(dl).connect(master);
      for (const [hz, lvl] of [
        [38, 1],
        [38.35, 0.7],
        [57, 0.45],
      ]) {
        const o = ctx.createOscillator();
        o.frequency.value = hz;
        const g = ctx.createGain();
        g.gain.value = lvl;
        o.connect(g).connect(drone);
        o.start(now);
      }
      // The thump as she goes: a sine falling from 62 to 28 Hz, hit and let ring, with a dull knock of noise.
      const thump = (when) => {
        const o = ctx.createOscillator();
        o.frequency.setValueAtTime(62, when);
        o.frequency.exponentialRampToValueAtTime(28, when + 0.45);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, when);
        g.gain.linearRampToValueAtTime(1.1, when + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, when + 1.1);
        o.connect(g).connect(master);
        o.start(when);
        o.stop(when + 1.2);
        const n = ctx.createBufferSource();
        const buf = ctx.createBuffer(
          1,
          Math.round(ctx.sampleRate * 0.25),
          ctx.sampleRate,
        );
        const d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++)
          d[i] =
            (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.04));
        n.buffer = buf;
        const nl = ctx.createBiquadFilter();
        nl.type = "lowpass";
        nl.frequency.value = 180;
        const ng = ctx.createGain();
        ng.gain.value = 0.6;
        n.connect(nl).connect(ng).connect(master);
        n.start(when);
      };
      // The clip's sound, from where the clip is (t, its seconds), against the clip's own clock:
      this.audio.clip = (t) => {
        const c = ctx.currentTime;
        const at = (x) => c + Math.max(0, x - t);
        const end = this.length || 10;
        // the drone: from nothing at the clip's start to its height at the dip
        drone.gain.cancelScheduledValues(c);
        drone.gain.setValueAtTime(drone.gain.value, c);
        drone.gain.linearRampToValueAtTime(0.12, at(DIP[0]));
        // (sound that starts after the dip, where a browser was slow to allow it, has the room and the last thread)
        if (t < DIP[0]) {
          // the dip: dead. Everything at once, nothing under it
          bed.gain.setValueAtTime(1, at(DIP[0]));
          bed.gain.linearRampToValueAtTime(0, at(DIP[0]) + 0.012);
          drone.gain.setValueAtTime(0.12, at(DIP[0]));
          drone.gain.linearRampToValueAtTime(0, at(DIP[0]) + 0.012);
          // she is gone: the thump, then the room comes back, and a thread of the drone under the last shot
          if (t < DIP[1]) thump(at(DIP[1]));
          bed.gain.setValueAtTime(0, at(DIP[1]) + 0.25);
          bed.gain.linearRampToValueAtTime(1, at(DIP[1]) + 0.9);
        }
        drone.gain.setValueAtTime(0, at(DIP[1]) + 0.6);
        drone.gain.linearRampToValueAtTime(0.05, at(DIP[1]) + 1.6);
        drone.gain.linearRampToValueAtTime(0.0, at(end - HUSH));
        // and a beat of silence before the room is the game's
        bed.gain.setValueAtTime(1, at(end - HUSH - 0.35));
        bed.gain.linearRampToValueAtTime(0, at(end - HUSH));
        this.audio.marks = {
          dip: DIP[0],
          gone: DIP[1],
          hush: +(end - HUSH).toFixed(3),
        };
      };
      if (this.playing && !this.held) this.audio.clip(this.video.currentTime);
    } catch (e) {
      console.warn(
        `intro: no sound (${String(e?.message || e).slice(0, 120)})`,
      );
    }
  }

  state() {
    return {
      playing: this.playing && !this.held,
      t: this.video ? +this.video.currentTime.toFixed(3) : 0,
      length: this.length ?? null,
      done: this.done,
      held: this.held,
      skipped: this.skipped,
      skippedAt: this.skippedAt ?? null,
      marks: this.audio?.marks ?? null,
      endedAt: this.endedAt,
      doneAt: this.doneAt ?? null,
      sound: !!this.audio?.started,
      error: this.error,
    };
  }
}
