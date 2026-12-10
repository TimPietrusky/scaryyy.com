// Step 24b of the proof: where the frames go in the three cases 24-perf-path.mjs fails (PERF-BUDGET.md). It
// measures and changes nothing in the page's files: the variants below are made in the page, for the run only.
//
//   node scripts/proof/24b-perf-why.mjs [--dir proof-checked] [--out docs/proof/perf]
//
//   held   Chrome 1440x900 and 390x844 DSF 3, her held at the glass (the 3D scare, lens mode), 3 s of frames each
//          in four variants: as served; the room's CSS blur off (#view filter: none); the front canvas not drawn
//          (Front.prototype.frame skipped); both. For each: avg fps, 1% low, worst frame, and the processor time a
//          frame spends in Front.frame, Scare3D.frame and Live.draw (the room canvas's live figures), and the size
//          in device pixels of each canvas on the page.
//   walk   the same two sizes, the walk to the glass (no scare): the same numbers as served, and with the front
//          canvas not drawn.
//   tap    Chrome 390x844 DSF 3 at 4x processor slowdown: the time from the tap on Scare to the first frame with
//          the scare running, and from there to her face full (lunge >= 0.95); at the glass, and in the room (where
//          the press is not held for her next jump).
//   trace  a Chrome performance trace of 2 s of the held glass at 1440x900, kept as <out>/held-glass-trace.json,
//          and the events that took the most time on the page's main thread and the GPU, a frame.
// Headless and muted; the strict policy.
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const DIR = arg('dir', 'proof-checked');
const OUT = arg('out', 'docs/proof/perf');
// (which parts: walk, held, trace, tap as above; first: the first glass Scare of a session against the second, with
// a trace of the first; begin: a trace of the first second after Begin. --rate: the slowdown for tap)
const ONLY = arg('only', 'walk,held,trace,tap').split(',');
const RATE = Number(arg('rate', '4'));
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 8500 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', DIR, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };
const errors = [];

// (in the page before its own code: silence on the way to the sound card, every frame drawn, taps on Scare)
const WATCH = () => {
  const real = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(to.context instanceof OfflineAudioContext)) {
      const g = to.context.createGain();
      g.gain.value = 0;
      real.call(g, to);
      return real.call(this, g, ...rest);
    }
    return real.call(this, to, ...rest);
  };
  window.__frames = [];
  window.__taps = [];
  addEventListener('pointerdown', (e) => e.target.closest?.('#pad-scare') && window.__taps.push(e.timeStamp), true);
  const loop = (now) => {
    const P = window.__proof;
    const s = P?.scare3d?.state;
    window.__frames.push([now, s?.running ? 1 : 0, P?.lunge ? +P.lunge() || 0 : 0]);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};
// (in the page once it is up: processor time in three methods, summed a frame; and the variants)
const INSTRUMENT = async () => {
  const [{ Front }, { Live }, { Scare3D }] = await Promise.all([import('/front.js'), import('/live.js'), import('/scare3d.js')]);
  window.__cpu = { front: 0, scare: 0, live: 0 };
  const wrap = (C, name, key) => {
    const was = C.prototype[name];
    C.prototype[`__${name}`] = was;
    C.prototype[name] = function (...a) {
      if (key === 'front' && window.__noFront) return undefined;
      const t = performance.now();
      try {
        return was.apply(this, a);
      } finally {
        window.__cpu[key] += performance.now() - t;
      }
    };
  };
  wrap(Front, 'frame', 'front');
  wrap(Scare3D, 'frame', 'scare');
  wrap(Live, 'draw', 'live');
  const style = document.createElement('style');
  style.id = 'no-blur';
  style.textContent = '#view { filter: none !important; }';
  window.__blur = (on) => (on ? style.remove() : document.head.append(style));
};

function stats(frames) {
  const dt = [];
  for (let i = 1; i < frames.length; i++) dt.push(frames[i][0] - frames[i - 1][0]);
  if (!dt.length) return { avg: 0, low1: 0, worstMs: 0 };
  const sorted = [...dt].sort((a, b) => b - a);
  const worst = sorted.slice(0, Math.max(1, Math.round(dt.length / 100)));
  return { avg: +((dt.length * 1000) / (frames[frames.length - 1][0] - frames[0][0])).toFixed(1), low1: +(1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)).toFixed(1), worstMs: +sorted[0].toFixed(1), over25: dt.filter((x) => x > 25).length };
}
async function open(size) {
  const context = await browser.newContext(size);
  await context.addInitScript(WATCH);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 240)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 240)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 120000 });
  const touch = !!size.hasTouch;
  const press = (sel) => (touch ? page.tap(sel) : page.click(sel));
  await press('#begin');
  await page.waitForTimeout(800);
  if (!(await page.evaluate(() => window.__proof.state().ghost))) await press('#pad-ghost');
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  await page.evaluate(INSTRUMENT);
  return { context, page, press };
}
const toGlass = (page) => page.evaluate(() => {
  const P = window.__proof;
  P.her.walkTo(2.5, P.her.floor().end + 3.0 - 0.06);
});
const atGlass = (page) => page.waitForFunction(() => window.__proof.front()?.out > 2.8 && !window.__proof.state().her.moving, null, { timeout: 20000 });
const toRoom = (page) => page.evaluate(() => window.__proof.her.walkTo(2.9, 1.6));
const inRoom = (page) => page.waitForFunction(() => !window.__proof.state().her.moving && !window.__proof.front()?.outside, null, { timeout: 20000 });
// (frames and processor time from now for `ms`)
async function sample(page, ms) {
  await page.evaluate(() => {
    window.__from = performance.now();
    window.__cpu.front = window.__cpu.scare = window.__cpu.live = 0;
  });
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const f = window.__frames.filter((x) => x[0] >= window.__from);
    const n = Math.max(1, f.length);
    const canvases = [...document.querySelectorAll('canvas')].filter((c) => c.width * c.height > 0 && getComputedStyle(c).display !== 'none' && !c.hidden).map((c) => `${c.id || c.className || 'canvas'} ${c.width}x${c.height}`);
    return { f, cpuMsPerFrame: Object.fromEntries(Object.entries(window.__cpu).map(([k, v]) => [k, +(v / n).toFixed(2)])), canvases, blur: document.getElementById('view')?.style.filter || 'none' };
  });
}

const result = { dir: DIR, held: {}, walk: {}, tap: {}, trace: null, first: {}, begin: {} };
// (a trace of `ms` from now: the events on the page's main thread and the GPU's that took longest, and the frames)
async function traced(context, page, ms, during) {
  const cdp = await context.newCDPSession(page);
  const events = [];
  cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,v8.execute,gpu,blink,disabled-by-default-devtools.timeline.frame', transferMode: 'ReportEvents' });
  const from = await page.evaluate(() => performance.now());
  await during();
  await page.waitForTimeout(ms);
  await cdp.send('Tracing.end');
  await done;
  const names = {};
  for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names[`${e.pid}:${e.tid}`] = e.args.name;
  const long = events.filter((e) => e.ph === 'X' && e.dur > 20000 && /CrRendererMain|CrGpuMain/.test(names[`${e.pid}:${e.tid}`] ?? '')).sort((a, b) => b.dur - a.dur).slice(0, 14).map((e) => {
    const d = e.args?.data ?? {};
    return `${names[`${e.pid}:${e.tid}`]} ${e.name}${d.functionName ? ` ${d.functionName}` : ''}${d.url ? ` ${String(d.url).replace(/^.*\//, '')}:${d.lineNumber ?? ''}` : ''} ${(e.dur / 1000).toFixed(1)} ms`;
  });
  const f = await page.evaluate((from) => window.__frames.filter((x) => x[0] >= from), from);
  const gaps = [];
  for (let i = 1; i < f.length; i++) gaps.push(Math.round(f[i][0] - f[i - 1][0]));
  return { longest: long, worstFrames: [...gaps].sort((a, b) => b - a).slice(0, 5), stats: stats(f) };
}
for (const [name, size] of ONLY.some((x) => ['walk', 'held', 'trace'].includes(x)) ? [['desk', DESK], ['phone', PHONE]] : []) {
  const { context, page, press } = await open(size);
  // the walk to the glass, as served and without the front canvas
  result.walk[name] = {};
  for (const variant of ONLY.includes('walk') ? ['served', 'no front canvas'] : []) {
    await toRoom(page);
    await inRoom(page);
    await page.waitForTimeout(500);
    await page.evaluate((v) => (window.__noFront = v === 'no front canvas'), variant);
    await toGlass(page);
    const s = await sample(page, 2600);
    await atGlass(page).catch(() => {});
    await page.evaluate(() => (window.__noFront = false));
    result.walk[name][variant] = { ...stats(s.f), cpuMsPerFrame: s.cpuMsPerFrame, canvases: s.canvases };
    console.log('walk', name, variant, JSON.stringify(result.walk[name][variant]));
  }
  // held at the glass, four variants
  await atGlass(page).catch(() => {});
  result.held[name] = {};
  for (const variant of ONLY.includes('held') ? ['served', 'no room blur', 'no front canvas', 'neither', 'served again'] : []) {
    await page.evaluate((v) => {
      window.__blur(!(v === 'no room blur' || v === 'neither'));
      window.__noFront = v === 'no front canvas' || v === 'neither';
    }, variant);
    await press('#pad-scare');
    await page.waitForFunction(() => window.__proof.scare3d?.state?.holding, null, { timeout: 4000 }).catch(() => {});
    // (past the windup, at most 0.9 s, and the hit)
    await page.waitForTimeout(1700);
    const s = await sample(page, 3000);
    result.held[name][variant] = { ...stats(s.f), cpuMsPerFrame: s.cpuMsPerFrame, canvases: s.canvases, roomBlur: s.blur };
    console.log('held', name, variant, JSON.stringify(result.held[name][variant]));
    if (variant === 'served') await page.screenshot({ path: join(OUT, `why-held-${name}.png`) });
    await press('#pad-scare');
    await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => {
      window.__blur(true);
      window.__noFront = false;
    });
    await page.waitForTimeout(1200);
  }
  // a trace of the held glass on the desktop
  if (name === 'desk' && ONLY.includes('trace')) {
    await press('#pad-scare');
    await page.waitForFunction(() => window.__proof.scare3d?.state?.holding, null, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(1300);
    const cdp = await context.newCDPSession(page);
    const events = [];
    cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
    const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,gpu,viz,cc,blink', transferMode: 'ReportEvents' });
    const t0 = Date.now();
    await page.waitForTimeout(2000);
    await cdp.send('Tracing.end');
    await done;
    const seconds = (Date.now() - t0) / 1000;
    const tmp = join(OUT, 'held-glass-trace.json.tmp');
    writeFileSync(tmp, JSON.stringify({ traceEvents: events }));
    renameSync(tmp, join(OUT, 'held-glass-trace.json'));
    // (the threads: the page's main thread, and the GPU process's main thread)
    const names = {};
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names[`${e.pid}:${e.tid}`] = e.args.name;
    const frames = Math.max(1, Math.round(seconds * 60));
    const sum = {};
    for (const e of events) {
      if (e.ph !== 'X' || !e.dur) continue;
      const th = names[`${e.pid}:${e.tid}`] ?? '?';
      if (!/CrRendererMain|CrGpuMain|VizCompositorThread|Compositor/.test(th)) continue;
      const k = `${th} ${e.name}`;
      sum[k] = (sum[k] ?? 0) + e.dur / 1000;
    }
    const top = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, ms]) => [k, +(ms / seconds / 60).toFixed(2)]);
    const rafFrames = stats((await page.evaluate((s) => window.__frames.filter((x) => x[0] >= performance.now() - s * 1000), seconds)));
    result.trace = { seconds: +seconds.toFixed(2), fps: rafFrames, msPerFrameAt60: top, frames };
    console.log('trace', JSON.stringify(result.trace));
    await press('#pad-scare');
    await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 8000 }).catch(() => {});
  }
  await context.close();
}

// the first glass Scare of a session against the second (and a trace of the first); a trace of the first second after Begin
for (const [name, size] of ONLY.includes('first') || ONLY.includes('begin') ? [['desk', DESK], ['phone', PHONE]] : []) {
  const context = await browser.newContext(size);
  await context.addInitScript(WATCH);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 240)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 120000 });
  const press = (sel) => (size.hasTouch ? page.tap(sel) : page.click(sel));
  if (ONLY.includes('begin')) result.begin[name] = await traced(context, page, 1500, () => press('#begin'));
  else await press('#begin');
  console.log('begin', name, JSON.stringify(result.begin[name] ?? null));
  await page.waitForTimeout(800);
  if (!(await page.evaluate(() => window.__proof.state().ghost))) await press('#pad-ghost');
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  if (ONLY.includes('first')) {
    await toGlass(page);
    await atGlass(page);
    await page.waitForTimeout(800);
    result.first[name] = {};
    for (const which of ['first', 'second', 'third']) {
      const r = which === 'first' ? await traced(context, page, 2500, () => press('#pad-scare')) : await (async () => {
        const from = await page.evaluate(() => performance.now());
        await press('#pad-scare');
        await page.waitForTimeout(2500);
        const f = await page.evaluate((from) => window.__frames.filter((x) => x[0] >= from), from);
        const gaps = [];
        for (let i = 1; i < f.length; i++) gaps.push(Math.round(f[i][0] - f[i - 1][0]));
        return { worstFrames: [...gaps].sort((a, b) => b - a).slice(0, 5), stats: stats(f) };
      })();
      result.first[name][which] = r;
      console.log('glass scare', name, which, JSON.stringify(r));
      await press('#pad-scare');
      await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
  }
  await context.close();
}

// gl: the whole fixed path (as 24-perf-path.mjs) with every WebGL call that took 3 ms or more timed, and where it
// was called from; then which of them fell in the frames that took 25 ms or more
const GL_WATCH = () => {
  window.__gl = [];
  window.__js = [];
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
    for (const name of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'readPixels', 'getError', 'finish', 'flush', 'bufferData', 'bufferSubData', 'generateMipmap', 'drawElements', 'drawArrays', 'clientWaitSync', 'getParameter', 'compressedTexImage2D', 'blitFramebuffer', 'checkFramebufferStatus']) {
      const was = C.prototype[name];
      if (!was) continue;
      C.prototype[name] = function (...a) {
        const t = performance.now();
        const r = was.apply(this, a);
        const ms = performance.now() - t;
        if (ms >= 3) {
          const at = (new Error().stack ?? '').split('\n').slice(2, 6).map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, '')).join(' < ');
          const size = a.find((x) => x && (x.width || x.naturalWidth)) ?? null;
          window.__gl.push([t, name, +ms.toFixed(1), at, size ? `${size.naturalWidth || size.width}x${size.naturalHeight || size.height}` : '']);
        }
        return r;
      };
    }
  }
  for (const [o, name] of [[window, 'createImageBitmap'], [HTMLImageElement.prototype, 'decode']]) {
    const was = o[name];
    if (!was) continue;
    o[name] = function (...a) {
      const t = performance.now();
      return was.apply(this, a).finally(() => window.__js.push([t, name, +(performance.now() - t).toFixed(1)]));
    };
  }
};
for (const [name, size] of ONLY.includes('gl') ? [['desk', DESK], ['phone', PHONE]] : []) {
  const context = await browser.newContext(size);
  await context.addInitScript(WATCH);
  await context.addInitScript(GL_WATCH);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 240)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 120000 });
  const press = (sel) => (size.hasTouch ? page.tap(sel) : page.click(sel));
  const marks = {};
  const mark = async (k) => (marks[k] = await page.evaluate(() => performance.now()));
  await mark('begin');
  await press('#begin');
  await page.waitForTimeout(800);
  if (!(await page.evaluate(() => window.__proof.state().ghost))) await press('#pad-ghost');
  await mark('walk');
  await page.evaluate(() => {
    const P = window.__proof;
    const places = [[4.3, 3.6], [1.0, 3.6], [1.2, 1.1], [4.4, 1.2], [2.9, 1.6], [3.9, 3.9]];
    let i = 0;
    window.__walking = setInterval(() => !P.state().her.moving && P.her.walkTo(...places[i++ % places.length]), 120);
  });
  await page.waitForTimeout(20000);
  await page.evaluate(() => clearInterval(window.__walking));
  await page.waitForFunction(() => !window.__proof.state().her.moving, null, { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  await mark('roomScare');
  await press('#pad-scare');
  await page.waitForTimeout(400);
  await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(800);
  await mark('toGlass');
  await toGlass(page);
  await atGlass(page).catch(() => {});
  await page.waitForTimeout(400);
  await mark('glassScare');
  await press('#pad-scare');
  await page.waitForTimeout(3000);
  await mark('release');
  await press('#pad-scare');
  await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await mark('end');
  const r = await page.evaluate((marks) => {
    const f = window.__frames;
    const part = (t) => Object.entries(marks).filter(([, v]) => v <= t).map(([k]) => k).pop() ?? 'load';
    const slow = [];
    for (let i = 1; i < f.length; i++) {
      const dt = f[i][0] - f[i - 1][0];
      if (dt < 25 || f[i][0] < marks.begin) continue;
      const calls = window.__gl.filter((g) => g[0] >= f[i - 1][0] && g[0] < f[i][0]);
      slow.push({ at: part(f[i][0]), ms: Math.round(dt), glMs: +calls.reduce((a, c) => a + c[2], 0).toFixed(1), calls: calls.sort((a, b) => b[2] - a[2]).slice(0, 4).map((c) => `${c[1]} ${c[2]} ms ${c[4]} (${c[3]})`) });
    }
    const byPart = {};
    for (const g of window.__gl.filter((g) => g[0] >= marks.begin)) {
      const k = `${part(g[0])}: ${g[1]} ${g[4]} (${g[3].split(' < ')[0]})`;
      byPart[k] = byPart[k] ?? [0, 0];
      byPart[k][0]++;
      byPart[k][1] = +(byPart[k][1] + g[2]).toFixed(1);
    }
    return { slowFrames: slow, glCallsOver3ms: Object.entries(byPart).sort((a, b) => b[1][1] - a[1][1]).slice(0, 20), decodes: window.__js.filter((j) => j[0] >= marks.begin).length };
  }, marks);
  result.gl = result.gl ?? {};
  result.gl[name] = r;
  console.log('gl', name, JSON.stringify(r, null, 1));
  await context.close();
}

// prof: the V8 sampling profiler over 3 s of a glass Scare at 1440x900 and 390x844 DSF 3: the functions with the most
// time of their own, and the frames over 25 ms in that time
for (const [name, size] of ONLY.includes('prof') ? [['desk', DESK], ['phone', PHONE]] : []) {
  const { context, page, press } = await open(size);
  await toGlass(page);
  await atGlass(page).catch(() => {});
  await page.waitForTimeout(800);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  const from = await page.evaluate(() => performance.now());
  await cdp.send('Profiler.start');
  await press('#pad-scare');
  await page.waitForTimeout(3000);
  const { profile } = await cdp.send('Profiler.stop');
  const f = await page.evaluate((from) => window.__frames.filter((x) => x[0] >= from), from);
  const self = new Map();
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  for (let i = 0; i < profile.samples.length; i++) {
    const n = byId.get(profile.samples[i]);
    const c = n.callFrame;
    const k = `${c.functionName || '(anonymous)'} ${c.url.replace(/^.*\//, '')}:${c.lineNumber + 1}`;
    self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
  }
  const seconds = (profile.endTime - profile.startTime) / 1e6;
  const top = [...self.entries()].filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, ms]) => `${k} ${(ms / seconds / 60).toFixed(2)} ms a frame (${ms.toFixed(0)} ms in all)`);
  const gc = [...self.entries()].filter(([k]) => /garbage collector/.test(k)).reduce((a, [, v]) => a + v, 0);
  const gaps = [];
  for (let i = 1; i < f.length; i++) gaps.push(Math.round(f[i][0] - f[i - 1][0]));
  result.prof = result.prof ?? {};
  result.prof[name] = { seconds: +seconds.toFixed(2), frames: stats(f), over25: gaps.filter((g) => g > 25).length, gcMs: +gc.toFixed(1), selfTime: top };
  console.log('prof', name, JSON.stringify(result.prof[name], null, 1));
  await press('#pad-scare');
  await context.close();
}

// tap to face at 4x slowdown: the glass and the room
if (ONLY.includes('tap')) {
  const { context, page } = await open(PHONE);
  const cdp = await context.newCDPSession(page);
  await page.evaluate(async () => {
    (await import('/scare3d.js')).Scare3D.FIX_WIND = 0.9;
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  result.tapRate = RATE;
  for (const where of ['glass', 'room']) {
    if (where === 'glass') {
      await toGlass(page);
      await atGlass(page);
    } else {
      await toRoom(page);
      await inRoom(page);
    }
    await page.waitForTimeout(800);
    const taps = [];
    for (let n = 0; n < 7; n++) {
      await page.evaluate(() => (window.__taps = []));
      await page.tap('#pad-scare');
      // (at the glass, a second tap in the windup: it strikes at once)
      if (where === 'glass') {
        await page.waitForFunction(() => window.__proof.scare3d?.state?.running, null, { timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(80);
        await page.tap('#pad-scare');
      }
      await page.waitForTimeout(where === 'glass' ? 2000 : 2600);
      const r = await page.evaluate((where) => {
        const t = window.__taps[0];
        const t2 = window.__taps[1];
        const f = window.__frames.filter((x) => x[0] >= t);
        const ran = f.find((x) => x[1]);
        const full = where === 'glass' && t2 ? f.find((x) => x[0] >= t2 && x[2] >= 0.95) : null;
        const gaps = f.slice(0, 30).map((x, i) => (i ? Math.round(x[0] - f[i - 1][0]) : 0));
        // (how long the page's own work for the tap took: the frame gaps right after it)
        return { tapToRunning: ran ? Math.round(ran[0] - t) : null, secondTapToFull: full ? Math.round(full[0] - t2) : null, struck: !!window.__proof.scare3d.state?.struck, wind: window.__proof.scare3d.state?.wind, frameGapsAfterTap: gaps.slice(1, 14) };
      }, where);
      taps.push(r);
      if (await page.evaluate(() => !!window.__proof.scare3d?.state?.holding)) await page.tap('#pad-scare');
      await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1000);
    }
    const med = (k) => {
      const v = taps.map((x) => x[k]).filter((x) => x !== null).sort((a, b) => a - b);
      return v.length ? v[Math.floor(v.length / 2)] : null;
    };
    result.tap[where] = { median: { tapToRunning: med('tapToRunning'), secondTapToFull: med('secondTapToFull') }, taps };
    console.log('tap', where, JSON.stringify(result.tap[where]));
  }
  await context.close();
}
result.errors = errors;
const name = arg('name', 'perf-why');
const tmp = join(OUT, `${name}.json.tmp`);
writeFileSync(tmp, JSON.stringify(result, null, 1));
renameSync(tmp, join(OUT, `${name}.json`));
console.log(join(OUT, `${name}.json`), errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 5))}` : 'no page errors');
await browser.close();
server.kill();
