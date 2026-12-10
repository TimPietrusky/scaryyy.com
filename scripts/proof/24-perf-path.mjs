// Step 24 of the proof: the fixed performance path (PERF-BUDGET.md), measured on the snapshot as it is served.
//
//   node scripts/proof/24-perf-path.mjs [--dir proof-checked] [--runs 2] [--out docs/proof/perf]
//                                       [--only chrome-desk,chrome-phone,chrome-slow,webkit-desk,webkit-phone,trailer]
//                                       [--taps 15] [--wait 15]
//
// The snapshot folder is served under the strict policy (connect-src 'none') and played headless and muted. Each
// case plays the same path:
//   load the page and Begin; 20 s of her walking the room; a room Scare; the walk to the glass; a held glass Scare;
//   release.
// Cases: Chrome 1440x900; Chrome 390x844 at three pixels to the point; the same phone with the processor slowed 4x
// (Begin, the walk to the glass, then the held glass Scare three times, tap to full face); WebKit at both sizes.
// Nothing reaches the loudspeakers: Chrome runs with --mute-audio, and in both engines everything bound for the
// sound card goes through a gain of 0 after a meter (as 19b-scare-probe.mjs), so the scream can be measured.
//
// It prints every PERF-BUDGET.md line with its measured number and PASS or FAIL, once per run, and with two runs
// or more how far the runs are apart on each number (they agree when every number is within 5%). The numbers go
// to <out>/perf-path.json, one screenshot per case to <out>/perf-<case>-run<n>.png. Exit code 1 if a line fails
// or the runs do not agree. It measures; it fixes nothing.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const DIR = arg('dir', 'proof-checked');
const RUNS = Number(arg('runs', '2'));
const OUT = arg('out', 'docs/proof/perf');
const ONLY = arg('only', 'chrome-desk,chrome-phone,chrome-slow,webkit-desk,webkit-phone,trailer').split(',');
const AGREE = 0.05;
const TAPS = Number(arg('taps', '15'));
// (PERF-BUDGET.md: numbers that move in whole frames agree within one frame; fps numbers by their frame time)
const FRAME = 1000 / 60;
const BY_FRAME = { low1: 'fps', firstMean: 'ms', mean: 'ms' };
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 8100 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', DIR, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 800));
const CHROME_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'];
const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true };

// ---- in the page, before anything of its own: the meter and silence on the way to the sound card, refused
// requests, and every frame drawn (when, whether a scare is running, how far her face is brought in)
const WATCH = () => {
  const real = AudioNode.prototype.connect;
  const taps = new WeakMap();
  window.__peaks = [];
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(to.context instanceof OfflineAudioContext)) {
      const ctx = to.context;
      let tap = taps.get(ctx);
      if (!tap) {
        tap = ctx.createGain();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 8192;
        const nothing = ctx.createGain();
        nothing.gain.value = 0;
        real.call(tap, analyser);
        real.call(analyser, nothing);
        real.call(nothing, to);
        taps.set(ctx, tap);
        const buf = new Float32Array(analyser.fftSize);
        setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
          window.__peaks.push([performance.now(), peak]);
        }, 100);
      }
      return real.call(this, tap, ...rest);
    }
    return real.call(this, to, ...rest);
  };
  const A = window.Audio;
  window.Audio = function (...a) {
    const el = new A(...a);
    el.muted = true;
    return el;
  };
  window.Audio.prototype = A.prototype;
  window.__refused = [];
  addEventListener('securitypolicyviolation', (e) => window.__refused.push(`${e.violatedDirective} ${e.blockedURI}`));
  window.__frames = [];
  window.__taps = [];
  addEventListener('pointerdown', (e) => e.target.closest?.('#pad-scare') && window.__taps.push([e.timeStamp, performance.now()]), true);
  const loop = (now) => {
    const P = window.__proof;
    const s = P?.scare3d?.state;
    window.__frames.push([now, s?.running ? 1 : 0, P?.lunge ? +P.lunge() || 0 : 0]);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
};

// ---- numbers from the frames
// (the moments the script itself took a screenshot: the frames then are the capture's, not the page's, and are left
// out; a screenshot at three pixels to the point holds a frame for over 250 ms)
let SKIP = [];
const skipped = (t0, t) => SKIP.some(([a, b]) => t > a && t0 < b + 100);
function frameStats(frames, from, to) {
  const f = frames.filter((x) => x[0] >= from && x[0] <= to);
  if (f.length < 3) return { frames: f.length, avg: 0, low1: 0, worstMs: 0, over50: 0 };
  const dt = [];
  for (let i = 1; i < f.length; i++) if (!skipped(f[i - 1][0], f[i][0])) dt.push(f[i][0] - f[i - 1][0]);
  if (!dt.length) return { frames: f.length, avg: 0, low1: 0, worstMs: 0, over50: 0 };
  const sorted = [...dt].sort((a, b) => b - a);
  const worst = sorted.slice(0, Math.max(1, Math.round(dt.length / 100)));
  const mean = worst.reduce((a, b) => a + b, 0) / worst.length;
  return { frames: f.length, avg: +((dt.length * 1000) / dt.reduce((a, b) => a + b, 0)).toFixed(1), low1: +(1000 / mean).toFixed(1), worstMs: +sorted[0].toFixed(1), over50: dt.filter((x) => x > 50).length };
}
// (frames per second over the frames drawn while a scare runs: only the gaps between two such frames)
function scaringFps(frames, from, to) {
  let n = 0;
  let ms = 0;
  for (let i = 1; i < frames.length; i++) {
    const [t, on] = frames[i];
    const [t0, on0] = frames[i - 1];
    if (t0 < from || t > to || !on || !on0 || skipped(t0, t)) continue;
    n++;
    ms += t - t0;
  }
  return n ? +((n * 1000) / ms).toFixed(1) : 0;
}

async function open(browser, engine, size) {
  const context = await browser.newContext({ ...size, ...(engine === 'chrome' && size.hasTouch ? { isMobile: true } : {}) });
  await context.addInitScript(WATCH);
  const page = await context.newPage();
  const seen = { errors: [], failed: [], status: [], bytes: 0, biggest: [0, ''] };
  page.on('pageerror', (e) => seen.errors.push(`pageerror ${String(e).slice(0, 240)}`));
  page.on('console', (m) => m.type() === 'error' && seen.errors.push(`console ${m.text().slice(0, 240)}`));
  page.on('requestfailed', (r) => seen.failed.push(`${r.url().replace(/^.*?\/\/[^/]+/, '')} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => r.status() >= 400 && seen.status.push(`${r.status()} ${r.url().replace(/^.*?\/\/[^/]+/, '')}`));
  if (engine === 'chrome') {
    const cdp = await context.newCDPSession(page);
    const urls = new Map();
    cdp.on('Network.responseReceived', (e) => urls.set(e.requestId, e.response.url.replace(/^.*?\/\/[^/]+/, '')));
    cdp.on('Network.loadingFinished', (e) => {
      seen.bytes += e.encodedDataLength;
      if (e.encodedDataLength > seen.biggest[0]) seen.biggest = [e.encodedDataLength, urls.get(e.requestId) ?? '?'];
    });
    await cdp.send('Network.enable');
    seen.cdp = cdp;
  }
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 120000 });
  const failed = await page.evaluate(() => document.getElementById('failed')?.textContent || '');
  if (failed) seen.errors.push(`did not load: ${failed.slice(0, 240)}`);
  return { context, page, seen, touch: !!size.hasTouch };
}
const press = (t, sel) => (t.touch ? t.page.tap(sel) : t.page.click(sel));
const now = (page) => page.evaluate(() => performance.now());
const wait = (page, fn, arg, ms) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
// (what sound.js started and what the meter read from a moment on: did the scream sound?)
const heard = (page, from) => page.evaluate((from) => {
  const s = window.__proofSound;
  let peak = 0;
  for (const [t, p] of window.__peaks) if (t >= from && t <= from + 2500) peak = Math.max(peak, p);
  const ctxAt = s?.ctx ? s.ctx.currentTime - (performance.now() - from) / 1000 : 0;
  const started = !!s?.log?.some((e) => e.call === 'scare' && e.t >= ctxAt - 0.1);
  return { started, peakDb: peak > 0 ? +(20 * Math.log10(peak)).toFixed(1) : null };
}, from);

// Begin; she is shown. Then the path; marks at each part.
async function begin(t) {
  await press(t, '#begin');
  const at = await now(t.page);
  await t.page.waitForTimeout(800);
  if (!(await t.page.evaluate(() => window.__proof.state().ghost))) await press(t, '#pad-ghost');
  return at;
}
async function toTheGlass(t) {
  await t.page.evaluate(() => {
    const P = window.__proof;
    const f = P.her.floor();
    P.her.walkTo(2.5, f.end + 3.0 - 0.06);
  });
  const there = await wait(t.page, () => {
    const P = window.__proof;
    return P.front()?.out > 2.8 && !P.state().her.moving;
  }, null, 20000);
  await t.page.waitForTimeout(400);
  return there;
}
async function path(t) {
  const { page } = t;
  const marks = {};
  const notes = [];
  marks.begin = await begin(t);
  // 20 s of her walking the room, one place after another
  marks.walk = await now(page);
  await page.evaluate(() => {
    const P = window.__proof;
    const places = [[4.3, 3.6], [1.0, 3.6], [1.2, 1.1], [4.4, 1.2], [2.9, 1.6], [3.9, 3.9]];
    let i = 0;
    window.__walking = setInterval(() => {
      if (!P.state().her.moving) P.her.walkTo(...places[i++ % places.length]);
    }, 120);
  });
  await page.waitForTimeout(20000);
  await page.evaluate(() => clearInterval(window.__walking));
  await wait(page, () => !window.__proof.state().her.moving, null, 4000);
  // a room Scare
  if (!(await wait(page, () => window.__proof.scare3d?.ready, null, 30000))) notes.push('the 3D scare was not ready 30 s after Begin');
  marks.roomScare = await now(page);
  await press(t, '#pad-scare');
  const roomRan = await wait(page, () => window.__proof.scare3d?.state?.running, null, 2000);
  const roomMode = await page.evaluate(() => window.__proof.scare3d?.state?.mode ?? null);
  await wait(page, () => !window.__proof.scare3d?.state?.running, null, 10000);
  const roomSound = await heard(page, marks.roomScare);
  if (!roomRan) notes.push('the room Scare did not start');
  if (roomMode !== 'room') notes.push(`the room Scare ran as "${roomMode}"`);
  await page.waitForTimeout(800);
  // the walk to the glass
  marks.toGlass = await now(page);
  if (!(await toTheGlass(t))) notes.push('she did not reach the glass in 20 s');
  // a held glass Scare
  marks.glassScare = await now(page);
  await press(t, '#pad-scare');
  const held = await wait(page, () => window.__proof.scare3d?.state?.holding, null, 3000);
  if (!held) notes.push('the glass Scare did not hold');
  await page.waitForTimeout(3000);
  const glassSound = await heard(page, marks.glassScare);
  const shotFrom = await now(page);
  await page.screenshot({ path: t.shot });
  marks.shot = [shotFrom, await now(page)];
  // release
  marks.release = await now(page);
  await press(t, '#pad-scare');
  if (!(await wait(page, () => !window.__proof.scare3d?.state?.running, null, 8000))) notes.push('the glass Scare did not end after the release');
  await page.waitForTimeout(1500);
  marks.end = await now(page);
  const frames = await page.evaluate(() => window.__frames);
  return { marks, frames, notes, roomSound, glassSound };
}

async function finish(t) {
  const [refused] = await Promise.all([t.page.evaluate(() => window.__refused)]);
  const s = t.seen;
  await t.context.close();
  return { errors: s.errors, refused: [...refused, ...s.failed], status: s.status, bytes: s.bytes, biggest: s.biggest };
}

// ---- the cases
async function chromePath(browser, size, shot) {
  const t = await open(browser, 'chrome', size);
  t.shot = shot;
  const p = await path(t);
  SKIP = [p.marks.shot];
  const all = frameStats(p.frames, p.marks.begin, p.marks.end);
  const parts = {};
  const keys = ['begin', 'walk', 'roomScare', 'toGlass', 'glassScare', 'release', 'end'];
  for (let i = 0; i < keys.length - 1; i++) parts[keys[i]] = frameStats(p.frames, p.marks[keys[i]], p.marks[keys[i + 1]]);
  return { ...all, parts, scaring: scaringFps(p.frames, p.marks.begin, p.marks.end), sound: { room: p.roomSound, glass: p.glassSound }, notes: p.notes, ...(await finish(t)) };
}
async function chromeSlow(browser, shot) {
  const t = await open(browser, 'chrome', PHONE);
  t.shot = shot;
  const notes = [];
  await begin(t);
  if (!(await wait(t.page, () => window.__proof.scare3d?.ready, null, 30000))) notes.push('the 3D scare was not ready 30 s after Begin');
  // (the windup pinned at its longest, 0.9 s, with the scare's own hook for strips, so that the second tap always
  // lands in it: what is measured, the first response and the second tap to full face, does not depend on it)
  await t.page.evaluate(async () => {
    (await import('/scare3d.js')).Scare3D.FIX_WIND = 0.9;
  });
  await t.seen.cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  if (!(await toTheGlass(t))) notes.push('she did not reach the glass in 20 s');
  // (v30 on: the tap answers at once (her head twitches, the lamp cuts) and the hit comes after a windup of 0.25 to
  // 0.9 s; a second tap in the windup strikes at once. So: the first tap to the first frame of the scare running,
  // the first response; then a second tap 80 ms after that, and from it to her face full.)
  const taps = [];
  for (let n = 0; n < TAPS; n++) {
    await t.page.evaluate(() => (window.__taps = []));
    await t.page.tap('#pad-scare');
    await wait(t.page, () => window.__proof.scare3d?.state?.running, null, 4000);
    await t.page.waitForTimeout(80);
    const winding = await t.page.evaluate(() => !!window.__proof.scare3d?.state?.winding);
    await t.page.tap('#pad-scare');
    await wait(t.page, () => window.__proof.scare3d?.state?.holding, null, 4000);
    await t.page.waitForTimeout(1800);
    const r = await t.page.evaluate((winding) => {
      const [a, b] = window.__taps;
      const s = window.__proof.scare3d.state;
      const first = a && window.__frames.find((x) => x[0] >= a[0] && x[1]);
      const full = b && window.__frames.find((x) => x[0] >= b[0] && x[2] >= 0.95);
      // (the frames between the second tap and her face full: how long each took, and how far in she was)
      const between = b ? window.__frames.filter((x) => x[0] >= b[0] && (!full || x[0] <= full[0])).slice(0, 40) : [];
      const gaps = between.map((x, i) => (i ? Math.round(x[0] - between[i - 1][0]) : Math.round(x[0] - b[0])));
      return { first: first ? Math.round(first[0] - a[0]) : null, ms: full ? Math.round(full[0] - b[0]) : null, secondInWindup: winding, struck: !!s?.struck, wind: s ? +(+s.wind).toFixed(3) : null, gaps, lunge: between.map((x) => +x[2].toFixed(2)) };
    }, winding);
    if (n === 0) await t.page.screenshot({ path: shot });
    taps.push(r);
    await t.page.tap('#pad-scare');
    await wait(t.page, () => !window.__proof.scare3d?.state?.running, null, 10000);
    await t.page.waitForTimeout(1200);
  }
  await t.seen.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const sorted = (k) => taps.filter((x) => x.struck).map((x) => x[k]).filter((x) => x !== null).sort((a, b) => a - b);
  const ms = sorted('ms');
  const first = taps.map((x) => x.first).filter((x) => x !== null).sort((a, b) => a - b);
  const missed = taps.filter((x) => !x.struck).length;
  if (missed) notes.push(`${missed} of ${taps.length} second taps came after the windup (not struck)`);
  if (ms.length < taps.length - missed) notes.push(`${taps.length - missed - ms.length} struck taps never reached full face`);
  const mid = (v) => (v.length ? v[Math.floor(v.length / 2)] : null);
  const mean = (v) => (v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null);
  return { taps, mean: mean(ms), median: mid(ms), worst: ms.length ? ms[ms.length - 1] : null, firstMean: mean(first), firstMedian: mid(first), firstWorst: first.length ? first[first.length - 1] : null, notes, ...(await finish(t)) };
}
async function webkitPath(browser, size, shot) {
  const t = await open(browser, 'webkit', size);
  t.shot = shot;
  const p = await path(t);
  SKIP = [p.marks.shot];
  const all = frameStats(p.frames, p.marks.begin, p.marks.end);
  return { ...all, scaring: scaringFps(p.frames, p.marks.begin, p.marks.end), scaringRoom: scaringFps(p.frames, p.marks.roomScare, p.marks.toGlass), scaringGlass: scaringFps(p.frames, p.marks.glassScare, p.marks.end), sound: { room: p.roomSound, glass: p.glassSound }, notes: p.notes, ...(await finish(t)) };
}
// (the trailer: the newest finished 1080p cut, loudness, true peak, and samples at full scale)
function trailer() {
  const dir = 'assets-src/proof/trailer';
  const files = readdirSync(dir).filter((f) => /^scary-scary-game-trailer-1080p.*\.mp4$/.test(f) && !/telegram/.test(f)).map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  if (!files.length) return { file: null };
  const file = join(dir, files[0].f);
  const err = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${file}" -af ebur128=peak=true -f null - 2>&1 | tail -14`], { encoding: 'utf8' });
  const I = Number(/I:\s+(-?[\d.]+) LUFS/.exec(err)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(err)?.[1]);
  const raw = execFileSync('ffmpeg', ['-hide_banner', '-nostats', '-loglevel', 'error', '-i', file, '-vn', '-f', 'f32le', '-acodec', 'pcm_f32le', '-'], { maxBuffer: 1 << 30 });
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  let clipped = 0;
  for (let i = 0; i < pcm.length; i++) if (Math.abs(pcm[i]) >= 0.99997) clipped++;
  return { file, lufs: I, truePeak: peak, clipped };
}
// (bytes in the snapshot itself: the largest single file)
function largestFile(dir) {
  let best = [0, ''];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const s = statSync(p).size;
        if (s > best[0]) best = [s, p];
      }
    }
  };
  walk(dir);
  return best;
}

// ---- the budget lines, from one run's numbers
const MB = (b) => +(b / 1e6).toFixed(2);
function lines(r) {
  const L = [];
  const add = (line, measured, pass, numbers) => L.push({ line, measured, pass, numbers });
  const d = r['chrome-desk'];
  if (d) add('Chrome desktop 1440x900: avg >= 58 fps, 1% low >= 45 fps, no frame > 50 ms', `avg ${d.avg} fps, 1% low ${d.low1} fps, ${d.over50} frames over 50 ms (worst ${d.worstMs} ms${d.over50 ? `, in: ${Object.entries(d.parts).filter(([, x]) => x.over50).map(([k, x]) => `${k} ${x.over50}`).join(', ')}` : ''})`, d.avg >= 58 && d.low1 >= 45 && d.over50 === 0, { avg: d.avg, low1: d.low1, over50: d.over50 });
  const p = r['chrome-phone'];
  if (p) add('Chrome phone 390x844 DSF 3: avg >= 50 fps, 1% low >= 30 fps', `avg ${p.avg} fps, 1% low ${p.low1} fps`, p.avg >= 50 && p.low1 >= 30, { avg: p.avg, low1: p.low1 });
  const s = r['chrome-slow'];
  if (s) add('Chrome phone, 4x CPU throttle: tap -> full face at glass <= 200 ms (the mean of 15 taps; from the second tap, the windup apart)', `tap -> first response (twitch, lamp cut): mean ${s.firstMean} ms, median ${s.firstMedian}, worst ${s.firstWorst} (${s.taps.map((x) => x.first).join(', ')}); second tap in the windup -> full face: mean ${s.mean} ms, median ${s.median}, worst ${s.worst} (${s.taps.map((x) => (x.struck ? x.ms : 'late')).join(', ')}); struck at ${s.taps.map((x) => x.wind).join(', ')} s into the windup (pinned at 0.9 s)`, s.mean !== null && s.mean <= 200 && s.firstMean !== null && s.firstMean <= 200 && s.taps.every((x) => x.struck && x.ms !== null), { firstMean: s.firstMean, mean: s.mean });
  const wd = r['webkit-desk'];
  const wp = r['webkit-phone'];
  if (wd || wp) {
    const both = [wd, wp].filter(Boolean);
    add('WebKit desktop and phone: avg >= 30 fps while scaring', both.map((w) => `${w === wd ? 'desktop' : 'phone'} ${w.scaring} fps (room ${w.scaringRoom}, glass ${w.scaringGlass})`).join('; '), both.every((w) => w.scaring >= 30), Object.fromEntries(both.map((w) => [w === wd ? 'desk' : 'phone', w.scaring])));
  }
  const pages = ['chrome-desk', 'chrome-phone', 'chrome-slow', 'webkit-desk', 'webkit-phone'].filter((k) => r[k]);
  if (pages.length) {
    const sum = (k) => pages.reduce((a, c) => a + r[c][k].length, 0);
    const notes = pages.flatMap((c) => r[c].notes.map((n) => `${c}: ${n}`));
    add('Page and console errors, refused requests, 404s: 0', `errors ${sum('errors')}, refused ${sum('refused')}, 4xx/5xx ${sum('status')}${notes.length ? `; path notes ${notes.length}` : ''}`, sum('errors') + sum('refused') + sum('status') === 0, { errors: sum('errors'), refused: sum('refused'), status: sum('status') });
  }
  if (d) add('Bytes needed at first load <= 22 MB; no single file > 14.5 MB', `${MB(d.bytes)} MB fetched over the path; largest fetched ${MB(d.biggest[0])} MB (${d.biggest[1]}); largest in ${DIR} ${MB(r.largest[0])} MB (${r.largest[1]})`, d.bytes <= 22e6 && d.biggest[0] <= 14.5e6 && r.largest[0] <= 14.5e6, { mb: MB(d.bytes), largest: MB(Math.max(d.biggest[0], r.largest[0])) });
  if (d || p) {
    const both = [['desktop', d], ['phone', p]].filter((x) => x[1]);
    const ok = (snd) => snd.started && snd.peakDb !== null && snd.peakDb > -12;
    const sounded = both.reduce((a, [, x]) => a + ok(x.sound.room) + ok(x.sound.glass), 0);
    add('Scare sound: sounds on the tap, on desktop and phone', `${sounded} of ${both.length * 2} taps sounded; ${both.map(([n, x]) => `${n} room ${x.sound.room.started ? 'started' : 'NOT started'} ${x.sound.room.peakDb} dB, glass ${x.sound.glass.started ? 'started' : 'NOT started'} ${x.sound.glass.peakDb} dB`).join('; ')}`, sounded === both.length * 2, { sounded });
  }
  const tr = r.trailer;
  if (tr) add('Trailer: -14 LUFS +-1, true peak <= -1 dBFS, no clipped samples', tr.file ? `${tr.lufs} LUFS, true peak ${tr.truePeak} dBFS, clipped ${tr.clipped} (${tr.file})` : 'no finished trailer file', !!tr.file && Math.abs(tr.lufs + 14) <= 1 && tr.truePeak <= -1 && tr.clipped === 0, tr.file ? { lufs: tr.lufs, truePeak: tr.truePeak, clipped: tr.clipped } : {});
  return L;
}

// ---- one heavy job at a time (CLAUDE.md): before each case, wait until no other proof script, render or
// capture is running on this machine (at most --wait minutes), and note the load it started under
const WAIT_MIN = Number(arg('wait', '3'));
// (2026-12-10: a paused Blender, and shell wrappers whose command line merely mentioned "blender", counted as busy,
// so every case waited its full limit. Now: stopped processes (stat T) and shell wrappers don't count, and Blender
// is matched on its executable only.)
function others() {
  const ps = execFileSync('ps', ['-Ao', 'pid=,ppid=,stat=,command='], { encoding: 'utf8' });
  return ps.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
    .filter(([, pid, ppid, stat, cmd]) => +pid !== process.pid && +pid !== process.ppid && +ppid !== process.pid
      && !stat.startsWith('T') && !/^\S*\/(zsh|bash|sh)\s/.test(cmd) && !/24-perf-path/.test(cmd)
      && (/^\S*node\s+\S*scripts\/proof\/\S+\.mjs/.test(cmd) || /^\S*\/Blender(\.app\/Contents\/MacOS\/Blender)?(\s|$)/.test(cmd) || /^\S*blender\s/.test(cmd)
        || /ms-playwright\/webkit.*--headless/.test(cmd) || /Google Chrome.*--headless/.test(cmd) && !/--type=/.test(cmd)))
    .map(([, pid, , , cmd]) => `${pid} ${cmd.slice(0, 90)}`);
}
async function quiet(name) {
  const t0 = Date.now();
  let busy = others();
  while (busy.length && Date.now() - t0 < WAIT_MIN * 60000) {
    await new Promise((r) => setTimeout(r, 5000));
    busy = others();
  }
  const load = execFileSync('sysctl', ['-n', 'vm.loadavg'], { encoding: 'utf8' }).trim();
  const waited = Math.round((Date.now() - t0) / 1000);
  if (waited > 5 || busy.length) console.log(`  (${name}: waited ${waited} s for other runs${busy.length ? `; still running: ${busy.join(' | ')}` : ''})`);
  return { load, waited, busy };
}

// ---- the runs
const runs = [];
for (let n = 1; n <= RUNS; n++) {
  const r = { when: new Date().toISOString(), largest: largestFile(DIR) };
  const shot = (c) => join(OUT, `perf-${c}-run${n}.png`);
  if (ONLY.some((c) => c.startsWith('chrome'))) {
    const browser = await chromium.launch({ headless: true, channel: 'chrome', args: CHROME_ARGS });
    try {
      if (ONLY.includes('chrome-desk')) r['chrome-desk'] = { machine: await quiet('chrome-desk'), ...(await chromePath(browser, DESK, shot('chrome-desk'))) };
      if (ONLY.includes('chrome-phone')) r['chrome-phone'] = { machine: await quiet('chrome-phone'), ...(await chromePath(browser, PHONE, shot('chrome-phone'))) };
      if (ONLY.includes('chrome-slow')) r['chrome-slow'] = { machine: await quiet('chrome-slow'), ...(await chromeSlow(browser, shot('chrome-slow'))) };
    } finally {
      await browser.close();
    }
  }
  if (ONLY.some((c) => c.startsWith('webkit'))) {
    const browser = await webkit.launch({ headless: true });
    try {
      if (ONLY.includes('webkit-desk')) r['webkit-desk'] = { machine: await quiet('webkit-desk'), ...(await webkitPath(browser, DESK, shot('webkit-desk'))) };
      if (ONLY.includes('webkit-phone')) r['webkit-phone'] = { machine: await quiet('webkit-phone'), ...(await webkitPath(browser, PHONE, shot('webkit-phone'))) };
    } finally {
      await browser.close();
    }
  }
  if (ONLY.includes('trailer')) r.trailer = trailer();
  r.lines = lines(r);
  runs.push(r);
  console.log(`\nrun ${n} of ${RUNS} (${DIR}, strict policy, headless, muted)`);
  for (const l of r.lines) console.log(`  ${l.pass ? 'PASS' : 'FAIL'}  ${l.line}\n        ${l.measured}`);
  console.log(`  load average at the start of each case: ${['chrome-desk', 'chrome-phone', 'chrome-slow', 'webkit-desk', 'webkit-phone'].filter((c) => r[c]).map((c) => `${c} ${r[c].machine.load}`).join('; ')}`);
  for (const c of ['chrome-desk', 'chrome-phone', 'chrome-slow', 'webkit-desk', 'webkit-phone']) {
    const x = r[c];
    if (!x) continue;
    for (const e of [...x.errors, ...x.refused, ...x.status, ...x.notes]) console.log(`  ${c}: ${e}`);
  }
}

// ---- do the runs agree?
let agree = true;
if (runs.length > 1) {
  console.log(`\nruns 1 and ${runs.length} compared (agree within ${AGREE * 100}%; the 1% low and tap times within one frame, ${FRAME.toFixed(1)} ms):`);
  const [a, b] = [runs[0], runs[runs.length - 1]];
  for (let i = 0; i < a.lines.length; i++) {
    const la = a.lines[i];
    const lb = b.lines.find((x) => x.line === la.line);
    if (!lb) continue;
    const parts = [];
    for (const [k, va] of Object.entries(la.numbers)) {
      const vb = lb.numbers[k];
      if (typeof va !== 'number' || typeof vb !== 'number') {
        parts.push(`${k} ${va} / ${vb} ?`);
        agree = false;
        continue;
      }
      if (BY_FRAME[k]) {
        const ms = BY_FRAME[k] === 'fps' ? Math.abs(1000 / va - 1000 / vb) : Math.abs(va - vb);
        const ok = ms <= FRAME + 0.05;
        if (!ok) agree = false;
        parts.push(`${k} ${va} / ${vb} (${ms.toFixed(1)} ms apart${ok ? ', within a frame' : ', APART'})`);
        continue;
      }
      const off = va === vb ? 0 : Math.abs(va - vb) / Math.max(Math.abs(va), Math.abs(vb));
      const ok = off <= AGREE;
      if (!ok) agree = false;
      parts.push(`${k} ${va} / ${vb} (${(off * 100).toFixed(1)}%${ok ? '' : ' APART'})`);
    }
    console.log(`  ${la.line.split(':')[0]}: ${parts.join(', ')}`);
  }
  console.log(agree ? 'the runs agree' : 'the runs do NOT agree');
}
const allPass = runs.every((r) => r.lines.every((l) => l.pass));
const tmp = join(OUT, 'perf-path.json.tmp');
writeFileSync(tmp, JSON.stringify({ dir: DIR, policy: CSP, agree, allPass, runs: runs.map((r) => ({ ...r, ...Object.fromEntries(['chrome-desk', 'chrome-phone', 'webkit-desk', 'webkit-phone'].filter((c) => r[c]).map((c) => [c, { ...r[c], cdp: undefined }])) })) }, null, 1));
renameSync(tmp, join(OUT, 'perf-path.json'));
console.log(`\n${join(OUT, 'perf-path.json')}; ${allPass ? 'every line passes' : 'some lines FAIL'}`);
server.kill();
process.exit(allPass && agree ? 0 : 1);
