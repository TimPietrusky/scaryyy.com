// Scare B, the clip (docs/proof/scare-b/PLAN.md): three scares at the glass as 60 fps frame strips, headless and
// muted, under the published page's policy. Stepped by hand (`__proof.scare3d.frame`), a frame every 1/60 s, each
// scare pinned (`FIX_ENTRY`, `FIX_WIND`, `FIX_LIE`, `FIX_SEED`) so that the three differ and can be looked at again:
//   the tap (-0.1 s to +0.2 s: she vanishes), and the hit (W - 0.1 s to W + clip + 0.3 s: the fast-forward in from
//   the edge, the hold, the rewind out, then the room back with her gone).
// Each scare is a sheet of all its frames (a row a tenth of a second) and a JSON of what each frame had. Flashes:
// from each frame's mean luminance (linear), a flash is a rise and a fall of 0.1 or more each; most in any 1 s.
//   node scripts/proof/27-scare-b-strip.mjs [--dir proof] [--size desktop|phone] [--entries left,bottom,right] [--seeds 101,202,303] [--wind 1.0] [--out docs/proof/scare-b]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/scare-b');
const WIND = Number(arg('wind', '1.0'));
const SIZE = arg('size', 'desktop');
const ENTRIES = arg('entries', 'left,bottom,right').split(',');
const SEEDS = arg('seeds', '101,202,303').split(',').map(Number);
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7750 + Math.floor(Math.random() * 150);
const server = spawn('node', ['scripts/serve-static.mjs', arg('dir', 'proof'), String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const summary = { size: SIZE, wind: WIND, scares: {} };
try {
  const phone = SIZE === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await (phone ? page.tap('#begin') : page.click('#begin'));
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  for (const [i, entry] of ENTRIES.entries()) {
    const seed = SEEDS[i % SEEDS.length];
    await page.evaluate(async ([entry, wind, lie, seed]) => {
      const P = window.__proof;
      P.scare3d.frame(null);
      P.scare3d.tune('FIX_WIND', wind);
      P.scare3d.tune('FIX_ENTRY', entry);
      P.scare3d.tune('FIX_LIE', lie);
      P.scare3d.tune('FIX_SEED', seed);
      P.phase('prepare');
      P.hold({ lamp: true, ghost: true, her: { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0, hold: 9 } });
      for (let k = 0; k < 30; k++) P.tick(1 / 60);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__step = (s) => {
        if (s >= 0 && !window.__done) {
          const on = P.scare3d.frame(s, 'lens');
          if (!on && window.__begun) window.__done = true;
          window.__begun = true;
        }
        P.tick(1 / 60);
      };
      window.__done = false;
      window.__begun = false;
    }, [entry, WIND, i % 2 === 1, seed]);
    let clip = null;
    const length = Number(arg('length', '1.4'));
    const windows = [[-0.1, 0.2], [WIND - 0.1, WIND + length + 0.3]];
    const dir = mkdtempSync(join(tmpdir(), `scare-b-${entry}-`));
    const files = [];
    const log = [];
    let f = Math.round(windows[0][0] * 60);
    let n = 0;
    for (const [a, b] of windows) {
      const first = Math.round(a * 60);
      const last = Math.round(b * 60);
      // (run up to the window without pictures)
      await page.evaluate(([from, to]) => {
        for (let k = from; k < to; k++) window.__step(k / 60);
      }, [f, first]);
      for (f = first; f <= last; f++) {
        const s = f / 60;
        const row = await page.evaluate(async (s) => {
          const P = window.__proof;
          window.__step(s);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const st = P.scare3d.state;
          const S = P.state();
          return { t: +s.toFixed(4), hidden: !!st?.hidden, running: !!st?.running, lunge: +P.lunge().toFixed(3), lamp: +(S.lampLevel ?? -1).toFixed(3), dark: +(S.scareDark ?? 0).toFixed(3), jaw: +(st?.face?.jaw ?? 0).toFixed(3), phase: st?.phase ?? null, sigma: +(st?.sigma ?? 0).toFixed(3), ghost: !!S.ghost, entry: st?.hunt?.entry ?? null, faceBox: st?.faceBox ?? null, facingLens: st?.facingLens ?? null, front: document.getElementById('front')?.style.transform ?? '' };
        }, s);
        log.push(row);
        const file = join(dir, `${String(n++).padStart(3, '0')}.png`);
        await page.screenshot({ path: file });
        files.push(file);
        // mean luminance, linear (the frame's grey mean is close enough for a full-frame flash)
        const g = Number(execFileSync('magick', [file, '-colorspace', 'LinearGray', '-format', '%[fx:mean]', 'info:']).toString());
        row.luma = +g.toFixed(4);
        if (!clip && row.running) clip = await page.evaluate(() => window.__proof.scare3d.state?.clip ?? null);
      }
    }
    await page.evaluate(() => {
      const P = window.__proof;
      P.scare3d.frame(null);
      for (const k of ['FIX_WIND', 'FIX_ENTRY', 'FIX_LIE', 'FIX_SEED']) P.scare3d.tune(k, null);
      P.release();
    });
    // the sheet: every frame, small, six to a row (a tenth of a second)
    const rows = [];
    for (let k = 0; k < files.length; k += 6) {
      const row = join(dir, `row-${String(k).padStart(3, '0')}.png`);
      execFileSync('magick', [...files.slice(k, k + 6).map((x) => [x, '-resize', phone ? '160x' : '320x']).flat(), '+append', row]);
      rows.push(row);
    }
    const sheet = `${OUT}/strip-${SIZE}-${i + 1}-${entry}.jpg`;
    execFileSync('magick', [...rows, '-background', '#111', '-append', '-quality', '85', `${sheet}.tmp.jpg`]);
    renameSync(`${sheet}.tmp.jpg`, sheet);
    writeFileSync(`${OUT}/strip-${SIZE}-${i + 1}-${entry}.json.tmp`, JSON.stringify({ entry, seed, wind: WIND, clip, windows, frames: log }, null, 0));
    renameSync(`${OUT}/strip-${SIZE}-${i + 1}-${entry}.json.tmp`, `${OUT}/strip-${SIZE}-${i + 1}-${entry}.json`);
    const vanish = log.findIndex((r) => r.t >= 0 && r.hidden);
    const jumps = [];
    for (let k = 1; k < log.length; k++) if (Math.abs(log[k].lunge - log[k - 1].lunge) > 0.05) jumps.push([log[k].t, log[k - 1].lunge, log[k].lunge]);
    // flashes: turns of 0.1 or more in mean luminance (up then down is one flash), most in any 1 s of the hit window
    const turns = [];
    let base = null;
    for (const r of log) {
      if (base === null) base = r;
      const d = r.luma - base.luma;
      if (Math.abs(d) >= 0.1) {
        const sign = Math.sign(d);
        if (!turns.length || turns[turns.length - 1].sign !== sign) turns.push({ t: r.t, sign });
        base = r;
      } else if (turns.length && Math.sign(d) === turns[turns.length - 1].sign) base = r;
    }
    let flashes = 0;
    for (const a of turns) flashes = Math.max(flashes, Math.floor(turns.filter((b) => b.t >= a.t && b.t < a.t + 1).length / 2));
    const phases = {};
    for (const r of log) if (r.phase) phases[r.phase] = (phases[r.phase] ?? 0) + 1;
    const last = log[log.length - 1];
    summary.scares[entry] = { seed, frames: log.length, vanishAtT: vanish < 0 ? null : log[vanish].t, phases, flashesPerSecond: flashes, lumaRange: [Math.min(...log.map((r) => r.luma)), Math.max(...log.map((r) => r.luma))], ghostAfter: last.ghost, clip: clip && { inT: clip.inT, holdT: clip.holdT, outT: clip.outT, tears: clip.tears, semis: clip.semis } };
    console.log(`${sheet}: ${log.length} frames; seed ${seed}; hidden from t=${summary.scares[entry].vanishAtT}; frames per part ${JSON.stringify(phases)}; flashes in 1 s at most ${flashes}; luma ${summary.scares[entry].lumaRange.join('..')}; ghost after ${last.ghost}; lunge jumps ${jumps.length}`);
  }
} finally {
  await browser.close();
  server.kill();
}
summary.errors = errors;
writeFileSync(`${OUT}/strip-${SIZE}.json.tmp`, JSON.stringify(summary, null, 1));
renameSync(`${OUT}/strip-${SIZE}.json.tmp`, `${OUT}/strip-${SIZE}.json`);
console.log(errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 3))}` : 'no page errors');
