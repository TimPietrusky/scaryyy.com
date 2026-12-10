// Queue item 7 (the perf fixes), measured quickly on `proof/` as served (strict policy, headless, muted), one size
// at a time. Not the budget's own run (that is 24-perf-path.mjs); this one says where the time goes:
//   begin   the frames of the first 1.5 s after Begin: worst, and every one over 25 ms
//   held    she held at the glass (windup pinned at 0.3 s): 3 s of frames (avg, 1% low, worst, over 25 ms), then let
//           go and 2 s more
//   tap     at 4x CPU (`--throttle`), as 24-perf-path: first tap, a second 80 ms after the scare runs (windup pinned
//           at 0.9 s), and from the second tap's pointerdown to the first frame with her lunge >= 0.95; each frame
//           in between, and the scare's own clock (strike to hit)
//   shots   stills of the held glass, stepped by hand with Math.random seeded (`frame(t)` at 0.3, 0.6, 1.0, 1.6, 2.4 s),
//           to <out>/<label>-<size>-<t>.png, for a frame diff before and after (`diff <a> <b>`: RMSE of each pair)
//   node scripts/proof/25-perf-probe.mjs [--size desktop|phone] [--what begin,held,tap,shots] [--throttle 4] [--taps 7] [--label now] [--out docs/proof/perf/item7]
//   node scripts/proof/25-perf-probe.mjs diff <labelA> <labelB> [--out docs/proof/perf/item7]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/perf/item7');
mkdirSync(OUT, { recursive: true });
const MOMENTS = [0.3, 0.6, 1.0, 1.6, 2.4];

if (process.argv[2] === 'diff') {
  const [a, b] = [process.argv[3], process.argv[4]];
  const rows = [];
  for (const size of ['desktop', 'phone'])
    for (const t of MOMENTS) {
      const fa = `${OUT}/${a}-${size}-${t}.png`;
      const fb = `${OUT}/${b}-${size}-${t}.png`;
      if (!existsSync(fa) || !existsSync(fb)) continue;
      let out = '';
      try {
        out = execFileSync('magick', ['compare', '-metric', 'RMSE', fa, fb, 'null:'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        out = String(e.stderr || e.stdout || '');
      }
      const m = out.match(/\(([\d.e-]+)\)/);
      rows.push({ size, t, rmse: m ? +(+m[1]).toFixed(4) : null });
    }
  console.log(`${a} vs ${b}: ${rows.map((r) => `${r.size} ${r.t}s ${r.rmse}`).join('; ')}`);
  writeFileSync(`${OUT}/diff-${a}-${b}.json`, JSON.stringify(rows, null, 1));
  process.exit(0);
}

const SIZE = arg('size', 'desktop');
const WHAT = arg('what', 'begin,held,tap').split(',');
const THROTTLE = Number(arg('throttle', '4'));
const TAPS = Number(arg('taps', '7'));
const LABEL = arg('label', 'now');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7700 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', arg('dir', 'proof'), String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 700));
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1440, height: 900 } };
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const result = { size: SIZE, label: LABEL };
const stats = (dts) => {
  const s = [...dts].sort((a, b) => b - a);
  const n = Math.max(1, Math.floor(s.length / 100));
  const low = s.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const total = dts.reduce((a, b) => a + b, 0);
  return { frames: dts.length, avg: +((1000 * dts.length) / total).toFixed(1), low1: +(1000 / low).toFixed(1), worstMs: +s[0].toFixed(1), over25: dts.filter((d) => d > 25).length };
};
try {
  const context = await browser.newContext(SIZE === 'phone' ? PHONE : DESK);
  await context.addInitScript(() => {
    window.__frames = [];
    window.__taps = [];
    addEventListener('pointerdown', (e) => e.target.closest?.('#pad-scare') && window.__taps.push(e.timeStamp), true);
    const loop = (now) => {
      const P = window.__proof;
      window.__frames.push([now, P?.lunge ? +P.lunge() || 0 : 0, document.getElementById('view')?.style.filter || '', document.getElementById('front')?.style.transform || '']);
      if (window.__frames.length > 20000) window.__frames.splice(0, 10000);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  // (`--gltime`: every GL call that takes 1 ms or more on the page's thread, to find what a long frame is made of)
  if (process.argv.includes('--gltime'))
    await context.addInitScript(() => {
      window.__gl = [];
      for (const C of [WebGL2RenderingContext])
        for (const name of ['texImage2D', 'texSubImage2D', 'generateMipmap', 'compileShader', 'linkProgram', 'getProgramParameter', 'getShaderParameter', 'getActiveUniform', 'getUniformLocation', 'bufferData', 'drawElements', 'drawArrays', 'readPixels', 'getParameter']) {
          const f = C.prototype[name];
          C.prototype[name] = function (...a) {
            const t = performance.now();
            const r = f.apply(this, a);
            const ms = performance.now() - t;
            if (ms >= 1) window.__gl.push([t, name, +ms.toFixed(1), this.canvas?.id || '']);
            return r;
          };
        }
    });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  const cdp = await context.newCDPSession(page);
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 120000 });
  await page.waitForTimeout(500);
  const tap = (sel) => (SIZE === 'phone' ? page.tap(sel) : page.click(sel));
  const now = () => page.evaluate(() => performance.now());
  const frames = (a, b) => page.evaluate(([a, b]) => window.__frames.filter((f) => f[0] >= a && f[0] <= b), [a, b]);
  const dts = (f) => f.slice(1).map((x, i) => x[0] - f[i][0]);
  // ---- Begin
  // (`--profile`: where the page's thread spends the 1.5 s after Begin, by function, self time)
  const profiling = process.argv.includes('--profile');
  if (profiling) {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    await cdp.send('Profiler.start');
  }
  const b0 = await now();
  await tap('#begin');
  await page.waitForTimeout(1500);
  if (profiling) {
    const { profile } = await cdp.send('Profiler.stop');
    const self = new Map();
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    profile.samples.forEach((id, i) => {
      const n = byId.get(id).callFrame;
      const k = `${n.functionName || '(anon)'} ${n.url.split('/').pop()}:${n.lineNumber + 1}`;
      self.set(k, (self.get(k) ?? 0) + (profile.timeDeltas[i + 1] ?? 0) / 1000);
    });
    result.profile = [...self].filter(([k]) => !k.startsWith('(idle)') && !k.startsWith('(program)')).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, ms]) => [k, +ms.toFixed(1)]);
  }
  if (WHAT.includes('begin')) {
    const f = await frames(b0, b0 + 1500);
    const d = dts(f);
    result.begin = { ...stats(d), long: d.map((x, i) => [Math.round(f[i + 1][0] - b0), Math.round(x)]).filter(([, x]) => x > 25) };
    if (process.argv.includes('--gltime')) result.beginGl = await page.evaluate((b0) => window.__gl.filter((x) => x[0] >= b0 && x[0] <= b0 + 1500).map(([t, n, ms, c]) => [Math.round(t - b0), n, ms, c]), b0);
  }
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  // (`--tune NAME=json`: a Scare3D static set for this run, to see what a part costs)
  if (arg('tune', null)) {
    const [k, v] = arg('tune', null).split('=');
    await page.evaluate(([k, v]) => window.__proof.scare3d.tune(k, JSON.parse(v)), [k, v]);
    result.tune = arg('tune', null);
  }
  // (`--eval js`: run in the page before the path, for an experiment)
  if (arg('eval', null)) {
    await page.evaluate(arg('eval', null));
    result.eval = arg('eval', null);
  }
  if (!(await page.evaluate(() => window.__proof.state().ghost))) await tap('#pad-ghost');
  const toGlass = async () => {
    await page.evaluate(() => {
      const P = window.__proof;
      P.her.walkTo(2.5, P.her.floor().end + 3.0 - 0.06);
    });
    await page.waitForFunction(() => window.__proof.front()?.out > 2.8 && !window.__proof.state().her.moving, null, { timeout: 20000 });
    await page.waitForTimeout(400);
  };
  // ---- held at the glass, and let go
  if (WHAT.includes('held')) {
    await toGlass();
    await page.evaluate(() => window.__proof.scare3d.tune('FIX_WIND', 0.3));
    const s0 = await now();
    await tap('#pad-scare');
    await page.waitForFunction(() => window.__proof.scare3d.state?.holding && window.__proof.lunge() > 0.9, null, { timeout: 5000 });
    await page.waitForTimeout(1500);
    const h0 = await now();
    // (the first glass Scare of the page, from its tap to the hold: its long frames, when, and how far in she was)
    const fs = await frames(s0, h0);
    result.strike = stats(dts(fs));
    result.strikeLong = fs.slice(1).map((x, i) => [Math.round(x[0] - s0), Math.round(x[0] - fs[i][0]), +x[1].toFixed(2)]).filter((r) => r[1] > 25);
    await page.waitForTimeout(3000);
    const fh = await frames(h0, h0 + 3000);
    await tap('#pad-scare');
    const r0 = await now();
    await page.waitForTimeout(2000);
    const fr = await frames(r0, r0 + 2000);
    result.held = stats(dts(fh));
    // (the frames over 25 ms while held, with what changed into them: the blur, her layer's transform)
    result.heldLong = fh.slice(1).map((x, i) => [Math.round(x[0] - h0), Math.round(x[0] - fh[i][0]), x[2] !== fh[i][2] ? `blur ${fh[i][2]} -> ${x[2]}` : '', x[3] !== fh[i][3] ? 'layer moved' : '']).filter((r) => r[1] > 25);
    result.heldBlurChanges = fh.slice(1).filter((x, i) => x[2] !== fh[i][2]).length;
    result.release = stats(dts(fr));
    result.releaseLong = fr.slice(1).map((x, i) => [Math.round(x[0] - r0), Math.round(x[0] - fr[i][0]), +x[1].toFixed(2)]).filter((r) => r[1] > 25);
    await page.waitForFunction(() => !window.__proof.scare3d.state?.running, null, { timeout: 8000 });
    await page.evaluate(() => window.__proof.scare3d.tune('FIX_WIND', null));
  }
  // ---- stills of the held glass, stepped
  if (WHAT.includes('shots')) {
    for (const t of MOMENTS) {
      await page.evaluate(async ([t]) => {
        const P = window.__proof;
        let seed = 12345;
        const real = Math.random;
        Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        P.scare3d.frame(null);
        P.scare3d.tune('FIX_WIND', 0);
        P.hold({ lamp: true, ghost: true, her: { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0, hold: 9 } });
        for (let i = 0; i < 20; i++) P.tick(1 / 60);
        for (let s = 1 / 60; s <= t + 1e-6; s += 1 / 60) {
          P.scare3d.frame(s, 'lens');
          P.tick(1 / 60);
        }
        Math.random = real;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, [t]);
      const file = `${OUT}/${LABEL}-${SIZE}-${t}.png`;
      await page.screenshot({ path: `${file}.tmp.png` });
      renameSync(`${file}.tmp.png`, file);
      // (the same frame, the world held still, with the room blurred as it was before (a CSS blur on its canvas, the
      // same radius) in place of the page's own: the look of the two, compared)
      const px = await page.evaluate(async () => {
        const P = window.__proof;
        const px = P.defocus?.() ?? 0;
        if (!px) return 0;
        P.defocus(0);
        document.getElementById('view').style.filter = `blur(${(Math.round(px * 2) / 2).toFixed(1)}px)`;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return px;
      });
      if (px) {
        const css = `${OUT}/${LABEL}-${SIZE}-${t}-css.png`;
        await page.screenshot({ path: `${css}.tmp.png` });
        renameSync(`${css}.tmp.png`, css);
        await page.evaluate((px) => {
          document.getElementById('view').style.filter = '';
          window.__proof.defocus(px);
        }, px);
        let out = '';
        try {
          out = execFileSync('magick', ['compare', '-metric', 'RMSE', file, css, 'null:'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
          out = String(e.stderr || e.stdout || '');
        }
        const m = out.match(/\(([\d.e-]+)\)/);
        (result.glVsCss ??= []).push({ t, px: +px.toFixed(2), rmse: m ? +(+m[1]).toFixed(4) : null });
      }
      await page.evaluate(() => {
        window.__proof.scare3d.frame(null);
        window.__proof.scare3d.tune('FIX_WIND', null);
        window.__proof.release();
      });
    }
    result.shots = MOMENTS.map((t) => `${OUT}/${LABEL}-${SIZE}-${t}.png`);
  }
  // ---- the tap, at 4x CPU
  if (WHAT.includes('tap')) {
    await toGlass();
    await page.evaluate(() => window.__proof.scare3d.tune('FIX_WIND', 0.9));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
    const taps = [];
    for (let n = 0; n < TAPS; n++) {
      await page.evaluate(() => (window.__taps = []));
      await tap('#pad-scare');
      await page.waitForFunction(() => window.__proof.scare3d?.state?.running, null, { timeout: 4000 });
      await page.waitForTimeout(80);
      await tap('#pad-scare');
      await page.waitForFunction(() => window.__proof.scare3d?.state?.holding && window.__proof.lunge() > 0.95, null, { timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(600);
      taps.push(
        await page.evaluate(() => {
          const [, b] = window.__taps;
          const s = window.__proof.scare3d.state;
          const f = window.__frames.filter((x) => x[0] >= b - 20 && x[0] <= b + 400);
          const full = f.find((x) => x[0] >= b && x[1] >= 0.95);
          // (the scare's own clock: the strike (the hit's moment less the snap) and the hit, from the second tap)
          const hitAt = s.t0 + s.hitIn * 1000;
          return {
            ms: full ? Math.round(full[0] - b) : null,
            struck: !!s.struck,
            strikeAfterTap: Math.round(hitAt - 80 - b),
            hitAfterTap: Math.round(hitAt - b),
            frames: f.filter((x) => x[0] <= (full ? full[0] : b + 400)).map((x) => [Math.round(x[0] - b), +x[1].toFixed(2)]),
          };
        }),
      );
      await tap('#pad-scare');
      await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 10000 });
      await page.waitForTimeout(800);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const ok = taps.filter((x) => x.ms !== null);
    result.tap = { throttle: THROTTLE, mean: Math.round(ok.reduce((a, b) => a + b.ms, 0) / (ok.length || 1)), each: taps.map((x) => x.ms), strikeAfterTap: taps.map((x) => x.strikeAfterTap), hitAfterTap: taps.map((x) => x.hitAfterTap), first: taps[0]?.frames, second: taps[1]?.frames };
  }
} finally {
  await browser.close();
  server.kill();
}
result.errors = errors;
const file = `${OUT}/probe-${LABEL}-${SIZE}.json`;
writeFileSync(`${file}.tmp`, JSON.stringify(result, null, 1));
renameSync(`${file}.tmp`, file);
if (result.begin) console.log(`${SIZE} begin: ${JSON.stringify({ ...result.begin })}`);
if (result.profile) console.log(`${SIZE} self time after Begin, ms: ${JSON.stringify(result.profile)}`);
if (result.beginGl) console.log(`${SIZE} GL calls of 1 ms or more after Begin [ms after, call, ms, canvas]: ${JSON.stringify(result.beginGl)}`);
if (result.strike) console.log(`${SIZE} first glass Scare, tap to hold: ${JSON.stringify(result.strike)}; long [ms after tap, ms, lunge]: ${JSON.stringify(result.strikeLong)}; release long [ms after, ms, lunge]: ${JSON.stringify(result.releaseLong)}`);
if (result.held) console.log(`${SIZE} held: ${JSON.stringify(result.held)}; release: ${JSON.stringify(result.release)}; blur changed in ${result.heldBlurChanges} frames; long: ${JSON.stringify(result.heldLong)}`);
if (result.tap) console.log(`${SIZE} tap at ${THROTTLE}x: mean ${result.tap.mean} ms (${result.tap.each.join(', ')}); strike after the 2nd tap ${result.tap.strikeAfterTap.join(', ')} ms; hit by the clock ${result.tap.hitAfterTap.join(', ')} ms\n  frames of tap 1 [ms after 2nd tap, lunge]: ${JSON.stringify(result.tap.first)}\n  tap 2: ${JSON.stringify(result.tap.second)}`);
if (result.shots) console.log(`${SIZE} shots: ${result.shots.length} in ${OUT}; the page's blur against the CSS one, same frame (RMSE): ${JSON.stringify(result.glVsCss ?? [])}`);
console.log(errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 3))}` : 'no page errors');
