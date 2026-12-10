// PLAN.md queue item 4, checked: the screams heard as where she is, and her scream's onset on the hit frame.
// Headless and muted (Chrome, the published page's policy), at 1440x900 and 390x844:
//   - every sound decoded: as many as before (fx.js 25, beds.js 2) and the six new takes;
//   - each scream take as the browser decodes it: its peak (at most -1 dBFS) and where it first rises, against
//     the same measured on the file by librosa (the onsets in fx.js are librosa's: they hold only if the
//     browser decodes the file as librosa did);
//   - Scare pressed in the room and at the glass, three times each: which take sounds (`_room` in the room,
//     `_far` at the glass), and how far its onset, as heard, is from the frame the hit is drawn on (at most one
//     frame at 60 fps; sound.js aims it half a frame after the hit's moment, the middle of the frame it is drawn on: Scare3D.SHOWN);
//   - Jo's fright with her in the room and with her out before it: which take of his scream sounds;
//   - page errors.
//   node scripts/proof/24-scream-check.mjs [--sizes desktop,phone] [--out docs/proof/sound/scream-check.json]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const SIZES = arg('sizes', 'desktop,phone').split(',');
const OUT = arg('out', 'docs/proof/sound/scream-check.json');
mkdirSync(dirname(OUT), { recursive: true });
const FRAME = 1000 / 60;
const TAKES = ['scare', 'scare_room', 'scare_far', 'jo_scream', 'jo_scream_room', 'jo_scream_far', 'jo_scream_b', 'jo_scream_b_room', 'jo_scream_b_far'];
const BEFORE = 27;
const NEW = 6;
// (and the scare's stinger and the lamp's buzz since: scripts/proof/25-stinger-bake.py)
const LATER = 6;

// (librosa, on the files as packed: where each first rises past -40 dBFS, and its peak)
const PY = 'assets-src/proof/pack-tmp/venv-audio/bin/python';
const onFiles = JSON.parse(
  execFileSync(PY, ['-c', `
import json, librosa, numpy as np
out = {}
for n in ${JSON.stringify(TAKES)}:
    f = 'proof/assets/scare/scream.mp3' if n == 'scare' else f'assets-src/proof/pack-tmp/audio/{n}.mp3'
    y, sr = librosa.load(f, sr=44100, mono=False)
    a = np.abs(y).max(0) if y.ndim > 1 else np.abs(y)
    out[n] = {'rise': float(np.argmax(a > 10 ** (-40 / 20)) / sr), 'peak': float(20 * np.log10(a.max())), 'seconds': float(a.size / sr)}
print(json.dumps(out))
`], { encoding: 'utf8' }),
);

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7500 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const report = { files: onFiles, sizes: {} };
const fails = [];
try {
  for (const size of SIZES) {
    const phone = size === 'phone';
    const errors = [];
    const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
    await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
    await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
    await (phone ? page.tap('#begin') : page.click('#begin'));
    await page.waitForFunction(() => window.__proof.scare3d?.ready && window.__proofSound?.ctx && window.__proofSound.buffers.music && window.__proofSound.buffers.scare_far, null, { timeout: 30000 });
    const r = { errors };
    // ---- decoded: how many, and each take as the browser has it
    r.decoded = await page.evaluate((takes) => {
      const s = window.__proofSound;
      const each = {};
      for (const n of takes) {
        const b = s.buffers[n];
        if (!b) {
          each[n] = null;
          continue;
        }
        let peak = 0;
        let rise = -1;
        for (let c = 0; c < b.numberOfChannels; c++) {
          const d = b.getChannelData(c);
          for (let i = 0; i < d.length; i++) {
            const v = Math.abs(d[i]);
            if (v > peak) peak = v;
            if (v > 0.01 && (rise < 0 || i < rise)) {
              rise = i;
              break;
            }
          }
          for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        }
        each[n] = { peak: 20 * Math.log10(peak), rise: rise / b.sampleRate, seconds: b.duration };
      }
      return { count: Object.keys(s.buffers).length, names: Object.keys(s.buffers), onset: { ...s.onset }, each, latency: (s.ctx.outputLatency || 0) + (s.ctx.baseLatency || 0), state: s.ctx.state };
    }, TAKES);
    // ---- every frame drawn, by its timestamp
    await page.evaluate(() => {
      window.__long = [];
      try {
        new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => [e.startTime, e.duration]))).observe({ type: 'longtask', buffered: false });
      } catch {
        // (no long tasks told here)
      }
      window.__frames = [];
      const loop = (now) => {
        window.__frames.push(now);
        if (window.__frames.length > 6000) window.__frames.splice(0, 3000);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    r.plays = [];
    for (const where of ['room', 'glass']) {
      for (let n = 0; n < 3; n++) {
        await page.evaluate((where) => {
          const P = window.__proof;
          const her = where === 'glass' ? { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0 } : { x: 3.55, z: 1.6, yaw: -0.6 };
          P.hold({ lamp: true, ghost: true, her: { ...her, hold: 9 } });
          P.phase('run');
          P.release();
        }, where);
        await page.waitForTimeout(900);
        await (phone ? page.tap('#pad-scare') : page.click('#pad-scare'));
        // (the hit now comes after a windup, up to 0.9 s at the glass: waited for, and a quarter second more)
        await page.waitForFunction(() => {
          const st = window.__proof.scare3d.state;
          return st?.t0 && !st.winding && performance.now() > st.t0 + st.hitIn * 1000 + 250;
        }, null, { timeout: 3000 });
        const one = await page.evaluate(() => {
          const st = window.__proof.scare3d.state;
          const heard = window.__proofSound.scareAt;
          const due = st.t0 + st.hitIn * 1000;
          const k = window.__frames.findIndex((f) => f >= due - 0.5);
          const hitFrame = window.__frames[k];
          const gap = k > 0 ? hitFrame - window.__frames[k - 1] : null;
          const onsetHeard = heard ? heard.now + heard.onset * 1000 : null;
          return { long: window.__long.filter(([at, d]) => at + d > st.t0 - 50 && at < st.t0 + 400).map(([at, d]) => [Math.round(at - st.t0), Math.round(d)]), gap, mode: st.mode, take: heard?.name ?? null, onset: heard?.onset ?? null, hitIn: st.hitIn, hitFrameAfterTap: hitFrame - st.t0, onsetAfterTap: onsetHeard - st.t0, onsetToHitMs: onsetHeard !== null && hitFrame ? onsetHeard - hitFrame : null, log: window.__proofSound.log.filter((e) => e.call === 'scare').slice(-1)[0] };
        });
        if (await page.evaluate(() => !!window.__proof.scare3d.state?.holding)) await (phone ? page.tap('#pad-scare') : page.click('#pad-scare'));
        await page.waitForFunction(() => !window.__proof.scare3d.state?.running, null, { timeout: 8000 });
        one.where = where;
        one.ok = one.take === (where === 'glass' ? 'scare_far' : 'scare_room') && one.onsetToHitMs !== null && Math.abs(one.onsetToHitMs) <= FRAME;
        r.plays.push(one);
      }
    }
    // ---- Jo's fright: his scream's take, with her in the room and out before it
    r.jo = [];
    for (const where of ['room', 'glass', 'room', 'glass']) {
      const take = await page.evaluate(async (where) => {
        const P = window.__proof;
        const her = where === 'glass' ? { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0 } : { x: 3.55, z: 1.6, yaw: -0.6 };
        P.hold({ lamp: true, ghost: true, her: { ...her, hold: 9 } });
        for (let i = 0; i < 3; i++) P.tick(1 / 60);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const s = window.__proofSound;
        const n = s.log.length;
        s.play('jo_fright', { gain: 1 });
        const e = s.log.slice(n).find((e) => e.name === 'jo_scream' || e.name === 'jo_scream_b');
        return { outside: s.outside, take: e?.take ?? null };
      }, where);
      take.where = where;
      take.ok = !!take.take && take.take.endsWith(where === 'glass' ? '_far' : '_room');
      r.jo.push(take);
      await page.waitForTimeout(3500);
    }
    await context.close();
    // ---- the verdicts
    const d = r.decoded;
    const checks = {
      count: d.count === BEFORE + NEW + LATER,
      allTakes: TAKES.every((n) => d.each[n]),
      peaks: TAKES.every((n) => d.each[n] && d.each[n].peak <= -1),
      decodedAsLibrosa: TAKES.every((n) => d.each[n] && Math.abs(d.each[n].rise - onFiles[n].rise) <= 0.002),
      onsetToHit: r.plays.every((p) => p.ok),
      jo: r.jo.every((j) => j.ok),
      errors: errors.length === 0,
    };
    r.checks = checks;
    report.sizes[size] = r;
    const worst = Math.max(...r.plays.map((p) => Math.abs(p.onsetToHitMs ?? 1e9)));
    console.log(`${size}: decoded ${d.count} (before ${BEFORE}, +${d.count - BEFORE}); context ${d.state}, latency ${(d.latency * 1000).toFixed(1)} ms`);
    for (const n of TAKES) if (d.each[n]) console.log(`  ${n.padEnd(17)} peak ${d.each[n].peak.toFixed(2).padStart(6)} dBFS  rises ${(d.each[n].rise * 1000).toFixed(1).padStart(5)} ms (librosa file ${(onFiles[n].rise * 1000).toFixed(1)})  onset ${((d.onset[n] ?? 0) * 1000).toFixed(1)} ms`);
    for (const p of r.plays) console.log(`  Scare ${p.where.padEnd(5)} ${p.mode} take ${p.take}  hit frame ${p.hitFrameAfterTap.toFixed(1)} ms, onset heard ${p.onsetAfterTap.toFixed(1)} ms after the tap: ${p.onsetToHitMs.toFixed(1)} ms (the frame before it ${p.gap?.toFixed(1)} ms earlier${p.long.length ? `; long tasks [from the tap, ms] ${JSON.stringify(p.long)}` : ''}) ${p.ok ? 'ok' : 'FAIL'}`);
    for (const j of r.jo) console.log(`  Jo's fright, she ${j.where.padEnd(5)}: ${j.take} ${j.ok ? 'ok' : 'FAIL'}`);
    console.log(`  worst onset-to-hit ${worst.toFixed(1)} ms (a frame: ${FRAME.toFixed(1)}); errors ${errors.length}; ${Object.entries(checks).map(([k, v]) => `${k} ${v ? 'ok' : 'FAIL'}`).join(', ')}`);
    for (const [k, v] of Object.entries(checks)) if (!v) fails.push(`${size} ${k}`);
  }
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(`${OUT}.tmp`, JSON.stringify(report, null, 1));
renameSync(`${OUT}.tmp`, OUT);
console.log(fails.length ? `FAIL ${fails.join('; ')}` : `ALL OK ${OUT}`);
process.exit(fails.length ? 1 : 0);
