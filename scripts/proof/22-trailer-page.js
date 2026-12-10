// Step 22 of the proof, the part that runs inside the page (scripts/proof/22-trailer.mjs puts it there before
// the page's own scripts): the page's clocks, taken over, so that a run can be stepped a sixtieth of a second
// at a time and comes out the same every time.
//
//   the clock        performance.now(), Date, requestAnimationFrame, setTimeout and setInterval all read one
//                    number, which moves only when the rig moves it. While the page loads it follows the real
//                    clock (timers only: no frame of the page is run, so nothing of the room has moved yet).
//   chance           Math.random is a seeded sequence, started again when the rig takes over.
//   styles           every CSS transition and animation is paused and set to the rig's time each frame (the
//                    browser runs those on a clock of its own that nothing else can hold).
//   sound            the page's own Sound is started into an OfflineAudioContext, which is let run exactly one
//                    frame's length between two steps of the page: every sound the page starts lands where the
//                    picture has it, through the page's own graph and gains. Nothing goes to a loudspeaker.
//
// What is NOT stepped, because nothing in the page uses it: <video>, smooth scrolling, the caret.
(() => {
  const real = {
    now: performance.now.bind(performance),
    raf: window.requestAnimationFrame.bind(window),
    setTimeout: window.setTimeout.bind(window),
    setInterval: window.setInterval.bind(window),
    clearInterval: window.clearInterval.bind(window),
    Date: window.Date,
  };
  const FPS = 60;
  const RATE = 48000;
  const EPOCH = real.Date.UTC(2026, 11, 9, 21, 0, 0);
  let now = 0;            // the page's clock, in milliseconds
  let held = false;       // true once the rig steps it
  let seq = 1;
  let rafs = [];
  const timers = new Map();
  const errors = [];
  const fail = (e) => errors.push(String(e?.stack || e).slice(0, 600));

  // ---------------------------------------------------------------- the clock
  performance.now = () => now;
  class FakeDate extends real.Date {
    constructor(...a) {
      if (a.length) super(...a);
      else super(EPOCH + now);
    }
    static now() {
      return EPOCH + now;
    }
  }
  window.Date = FakeDate;
  window.requestAnimationFrame = (cb) => {
    const id = seq++;
    rafs.push({ id, cb });
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    rafs = rafs.filter((r) => r.id !== id);
  };
  const timer = (every) => (cb, ms = 0, ...args) => {
    const id = seq++;
    const wait = Math.max(every ? 1 : 0, Number(ms) || 0);
    timers.set(id, { at: now + wait, cb, args, every: every ? wait : 0, n: id });
    return id;
  };
  window.setTimeout = timer(false);
  window.setInterval = timer(true);
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id);

  /** Every timer that is due by `to`, in order, the clock at each one's own moment. */
  function runTimers(to) {
    for (let guard = 0; guard < 100000; guard++) {
      let next = null;
      for (const t of timers.values()) if (t.at <= to && (!next || t.at < next.at || (t.at === next.at && t.n < next.n))) next = t;
      if (!next) break;
      now = Math.max(now, next.at);
      if (next.every) next.at += next.every;
      else timers.delete(next.n);
      try {
        if (typeof next.cb === 'function') next.cb(...next.args);
      } catch (e) {
        fail(e);
      }
    }
    now = to;
  }
  /** One frame of the page: whatever asked for the next frame gets it, at the clock's time. */
  function runFrame() {
    const due = rafs;
    rafs = [];
    for (const r of due) {
      try {
        r.cb(now);
      } catch (e) {
        fail(e);
      }
    }
  }
  // While the page loads: timers on the real clock, and no frame of the page at all.
  let lastReal = real.now();
  const loading = real.setInterval(() => {
    const r = real.now();
    runTimers(now + Math.min(100, r - lastReal));
    lastReal = r;
  }, 16);

  // ---------------------------------------------------------------- chance
  let seed = 1;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ---------------------------------------------------------------- styles
  const born = new WeakMap();
  function styles() {
    for (const a of document.getAnimations()) {
      if (a.playState === 'finished' || a.playState === 'idle') continue;
      if (!born.has(a)) {
        // (one that was already running when the rig took over keeps how far it had got)
        born.set(a, now - (Number(a.currentTime) || 0));
        a.pause();
      }
      const t = now - born.get(a);
      const end = a.effect?.getComputedTiming?.().endTime;
      if (Number.isFinite(Number(end)) && t >= Number(end)) {
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      } else a.currentTime = t;
    }
  }

  // ---------------------------------------------------------------- sound
  const audio = { ctx: null, done: null, frames: 0, started: false, at: 0 };
  // (whatever else might make a sound: an <audio> element is made mute)
  const A = window.Audio;
  window.Audio = function (...a) {
    const el = new A(...a);
    el.muted = true;
    return el;
  };
  window.Audio.prototype = A.prototype;

  /** The page's sound, started into a context that renders: `seconds` is the most a take can last. */
  async function soundBegin(seconds) {
    const s = window.__proofSound;
    if (!s) throw new Error('the page has no __proofSound');
    if (s.ctx) throw new Error('the page has started its sound already');
    await s.late;
    const ctx = (audio.ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE));
    await s.start(ctx);
    // the television brings its own, a moment later (tv.js decodes it and starts it where the picture is)
    const tv = window.__tv;
    for (let i = 0; i < 400 && tv && !tv.playing; i++) await new Promise((r) => real.setTimeout(r, 25));
    return { rate: ctx.sampleRate, decoded: Object.keys(s.buffers).sort(), beds: Object.keys(s.bedOn), tv: !!tv?.playing, tvAt: tv?.time ?? null, rendering: s.rendering };
  }
  /** Lets the sound run on to where frame `n` begins, and stops it there. */
  async function soundTo(n) {
    const ctx = audio.ctx;
    if (!ctx || n === 0) return;
    const stopped = ctx.suspend(n / FPS);
    if (!audio.started) {
      audio.started = true;
      audio.done = ctx.startRendering();
    } else void ctx.resume();
    await stopped;
    audio.at = ctx.currentTime;
  }
  /** The rest of it, and all of it sent to the rig's own server as raw 32-bit floats, left and right by turns. */
  async function soundEnd(frames, tail, url) {
    const ctx = audio.ctx;
    if (!ctx) return null;
    if (!audio.started) audio.done = ctx.startRendering();
    else void ctx.resume();
    const buf = await audio.done;
    const n = Math.min(buf.length, Math.ceil((frames / FPS + tail) * RATE));
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const out = new Float32Array(n * 2);
    let peak = 0;
    let over = 0;
    for (let i = 0; i < n; i++) {
      out[2 * i] = L[i];
      out[2 * i + 1] = R[i];
      const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (p > peak) peak = p;
      if (p > 1) over++;
    }
    const res = await fetch(url, { method: 'POST', body: out.buffer });
    if (!res.ok) throw new Error(`the sound was not taken: ${res.status}`);
    return { samples: n, seconds: n / RATE, rate: RATE, peak, over, log: window.__proofSound.log };
  }

  // ---------------------------------------------------------------- what the rig calls
  let frame = -1;
  let t0 = 0;
  const round = (v, n = 3) => (typeof v === 'number' ? Math.round(v * 10 ** n) / 10 ** n : v);
  function scareFace() {
    const root = document.getElementById('scare');
    if (!root || root.style.display === 'none' || root.style.display === '') return '';
    const up = [...root.querySelectorAll('img')].findIndex((i) => i.style.visibility === 'visible');
    return up === 0 ? 'stare' : up === 1 ? 'scream' : Number(root.style.opacity) >= 1 ? 'black' : 'back';
  }
  /** What the shot list waits on, each frame. */
  function look() {
    const P = window.__proof;
    const s = P.state();
    const man = P.man?.();
    const front = P.front?.();
    const jumps = P.her.jumps?.();
    const cap = document.getElementById('caption');
    return {
      frame,
      t: round(frame / FPS, 4),
      time: round(s.time, 4),
      phase: s.phase,
      fade: round(s.fade),
      lampOn: s.lampOn,
      lampLevel: round(s.lampLevel),
      lampBroken: !!s.lampBroken,
      ghost: s.ghost,
      shown: round(s.ghostOpacity),
      jo: man?.ready ? (man.gone ? 'gone' : man.state) : s.jo,
      joThen: man?.walk?.then ?? null,
      joFright: !!man?.fright,
      joAnger: man?.anger ?? 0,
      joAt: man?.root ? [round(man.root.x), round(man.root.z)] : null,
      her: s.her ? { x: round(s.her.x), z: round(s.her.z), moving: !!s.her.moving, inSight: !!s.her.inSight } : null,
      jumps: jumps?.count ?? 0,
      jumping: !!jumps?.jumping,
      out: round(front?.out ?? 0),
      outside: !!front?.outside,
      frontOn: !!front?.on,
      scaring: !!P.scaring?.(),
      // (the flat scare's overlay: which of its pictures is up, or 'black' when it is up with neither)
      scareFace: scareFace(),
      // (the scare that is her, scare3d.js: is it there, which it would be now, which it is, is she held at the glass)
      her3d: P.scare3d ? { ready: !!P.scare3d.ready, would: P.scare3d.would, mode: P.scare3d.state?.mode ?? null, running: !!P.scare3d.state?.running, held: !!P.scare3d.state?.holding, at: P.scare3d.at?.mode ?? null, facingJo: !!P.scare3d.at?.facingJo } : null,
      caption: cap?.classList.contains('is-shown') ? cap.textContent : '',
      tv: round(window.__tv?.time ?? 0, 2),
      sound: round(audio.at, 4),
      canvas: `${document.getElementById('view').width}x${document.getElementById('view').height}`,
      dpr: devicePixelRatio,
      errors: errors.length,
    };
  }
  window.__rig = {
    errors,
    real,
    /** The rig takes the clock: from here it moves only by frame(). */
    take({ seed: s = 1, tv = null } = {}) {
      real.clearInterval(loading);
      held = true;
      // (the clock at a round number, the same in every run, and the repeating timers in step with it)
      const was = now;
      now = Math.ceil((now + 1) / 100000) * 100000;
      for (const t of timers.values()) t.at = t.every ? now + t.every : t.at + (now - was);
      seed = s | 0;
      // the page's first frame only notes the time: run it, so that the next one is a frame of no length
      runFrame();
      if (tv !== null && window.__tv) {
        window.__tv.hold(tv);
        window.__tv.release();
      }
      t0 = now;
      return { now, tv: window.__tv?.time ?? null };
    },
    soundBegin,
    soundEnd,
    /** Frame `n` of the take (0, 1, 2, ... without a gap): the sound up to it, the page's step, its styles, and a real frame of the browser so that what was drawn is what a picture of the page shows. */
    async frame(n) {
      if (!held) throw new Error('take() first');
      if (n !== frame + 1) throw new Error(`frame ${n} after ${frame}`);
      frame = n;
      await soundTo(n);
      runTimers(t0 + (n * 1000) / FPS);
      runFrame();
      styles();
      // (for the self-test: something of its own, done where the page does its drawing)
      window.__rig.each?.(n);
      // (a real frame of the browser; if none comes, as in a page that is not shown, a moment)
      await new Promise((r) => {
        let done = false;
        const go = () => done || ((done = true), r());
        real.raf(go);
        real.setTimeout(go, 250);
      });
      return look();
    },
    look,
  };
})();
