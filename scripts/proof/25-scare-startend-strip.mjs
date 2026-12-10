// The scare's start and end as 60 fps frame strips (docs/proof/scare-research.md "How to verify"), headless and
// muted, under the published page's policy, at 1440x900 and 390x844. Stepped by hand (`__proof.scare3d.frame`),
// a frame every 1/60 s, the windup fixed (`--wind`, default 0.5 s) so that the strips can be compared:
//   glass-start   the tap -0.2 s to the hit +1.0 s
//   glass-end     let go -0.1 s to +3.0 s
//   room-start    the tap -0.2 s to the hit +1.0 s
//   room-end      the end of her stare -0.1 s to +1.6 s
// Each strip is a sheet of all its frames, beside it a JSON of what each frame had (how near she was brought,
// how far her head was wrenched, how lit the lamp was, the television's picture held or slipped), and the counts
// asked for: the snap's jumps (3), the crack-back's frames (2), the lamp's pulses (3).
//   node scripts/proof/25-scare-startend-strip.mjs [--wind 0.5] [--sizes desktop,phone] [--out docs/proof/scare3d/startend]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/scare3d/startend');
const WIND = Number(arg('wind', '0.5'));
const SIZES = arg('sizes', 'desktop,phone').split(',');
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7600 + Math.floor(Math.random() * 150);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const summary = {};
const HIT = { lens: 0.08, room: 0.09 };
try {
  for (const size of SIZES) {
    const phone = size === 'phone';
    const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${size}: ${String(e).slice(0, 300)}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${size}: ${m.text().slice(0, 300)}`));
    await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
    await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
    await (phone ? page.tap('#begin') : page.click('#begin'));
    await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
    for (const [name, mode, letGo] of [
      ['room-start', 'room', null],
      ['room-end', 'room', null],
      ['glass-start', 'lens', null],
      ['glass-end', 'lens', WIND + 1.6],
    ]) {
      const dir = mkdtempSync(join(tmpdir(), `${name}-`));
      // (the room's: her where she is seen well, turned a little to the camera; the glass's: out at it)
      const back = await page.evaluate(async ([mode, wind]) => {
        const P = window.__proof;
        P.scare3d.frame(null);
        P.scare3d.tune('FIX_WIND', wind);
        P.phase('prepare');
        const her = mode === 'lens' ? { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0 } : { x: 3.55, z: 1.6, yaw: -0.6 };
        P.hold({ lamp: true, ghost: true, her: { ...her, hold: 9 } });
        for (let i = 0; i < 30; i++) P.tick(1 / 60);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        // (one step, stepped by hand: `frame(s)` until it says it is over, never again after that (it would begin anew))
        window.__step = (s, mode, release) => {
          if (s >= 0 && !window.__done) {
            const on = P.scare3d.frame(s, mode);
            if (!on && window.__begun) window.__done = true;
            window.__begun = true;
            if (release !== null && s >= release && P.scare3d.state?.holding) P.scare3d.release();
          }
          P.tick(1 / 60);
        };
        window.__done = false;
        window.__begun = false;
        // (the room's stare is drawn at the tap: when its end begins is known at once)
        if (mode === 'room') {
          window.__step(0, mode, null);
          return P.scare3d.state.back;
        }
        return null;
      }, [mode, WIND]);
      // (the window, seconds from the tap: the start from just before the tap; the end from just before it begins)
      const HITAT = WIND + HIT[mode];
      const [a, b] = name.endsWith('start') ? [-0.2, HITAT + 1.0] : mode === 'room' ? [back - 0.1, back + 1.6] : [letGo - 0.1, letGo + 3.0];
      const files = [];
      const log = [];
      let n = 0;
      const first = Math.round(a * 60);
      const last = Math.round(b * 60);
      // (run up to the window without pictures)
      await page.evaluate(([mode, from, first, release]) => {
        for (let f = from; f < first; f++) window.__step(f / 60, mode, release);
      }, [mode, back === null ? 0 : 1, first, letGo]);
      for (let f = first; f <= last; f++) {
        const s = f / 60;
        if (back !== null && f === 0) continue;
        const row = await page.evaluate(async ([mode, s, release]) => {
          const P = window.__proof;
          window.__step(s, mode, release);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const st = P.scare3d.state;
          const tw = st?.twist ?? [0, 0, 0];
          const S = P.state();
          return { t: +s.toFixed(4), running: !!st?.running, winding: !!st?.winding, lunge: +P.lunge().toFixed(3), stare: +P.stare().toFixed(3), wrench: Math.round((Math.hypot(...tw) * 1800) / Math.PI) / 10, lamp: +(S.lampLevel ?? -1).toFixed(3), dark: +(S.scareDark ?? 0).toFixed(3), slip: +(S.tvSlip ?? 0).toFixed(3), roll: +(S.roll ?? 0).toFixed(3), jaw: +(st?.face?.jaw ?? 0).toFixed(3), her: S.her ? [+S.her.x.toFixed(3), +S.her.z.toFixed(3)] : null };
        }, [mode, s, letGo]);
        log.push(row);
        const file = join(dir, `${String(n++).padStart(3, '0')}.png`);
        await page.screenshot({ path: file });
        files.push(file);
      }
      await page.evaluate(() => {
        window.__proof.scare3d.frame(null);
        window.__proof.scare3d.tune('FIX_WIND', null);
        window.__proof.release();
      });
      // the counts
      const jumps = [];
      for (let i = 1; i < log.length; i++) if (Math.abs(log[i].lunge - log[i - 1].lunge) > 0.05) jumps.push([log[i].t, log[i - 1].lunge, log[i].lunge]);
      let pulses = 0;
      for (let i = 1; i < log.length; i++) if (log[i].dark < log[i - 1].dark - 0.2) pulses++;
      const slides = [];
      for (let i = 1; i < log.length; i++) if (log[i].her && log[i - 1].her && Math.hypot(log[i].her[0] - log[i - 1].her[0], log[i].her[1] - log[i - 1].her[1]) > 0.04) slides.push([log[i].t, Math.round(1000 * Math.hypot(log[i].her[0] - log[i - 1].her[0], log[i].her[1] - log[i - 1].her[1])) / 1000]);
      const crack = [];
      for (let i = 1; i < log.length; i++) if (log[i].wrench < log[i - 1].wrench - 3) crack.push([log[i].t, log[i - 1].wrench, log[i].wrench]);
      summary[`${name}-${size}`] = { from: a, to: b, frames: log.length, lungeJumps: jumps, lampRises: pulses, wrenchDrops: crack, slideJumps: slides, slipFrames: log.filter((r) => r.slip > 0).length };
      // the sheet: every frame, small, a row a sixth of a second
      const per = 10;
      const [w, h] = phone ? [96, 208] : [216, 135];
      const rows = [];
      for (let i = 0; i < files.length; i += per) rows.push('(', ...files.slice(i, i + per).flatMap((f) => ['(', f, '-resize', `${w}x${h}!`, '-bordercolor', '#111', '-border', '1', ')']), '+append', ')');
      const sheet = `${OUT}/${name}-${size}.png`;
      execFileSync('magick', [...rows, '-background', '#111', '-append', `${sheet}.tmp.png`]);
      renameSync(`${sheet}.tmp.png`, sheet);
      writeFileSync(`${sheet}.json.tmp`, JSON.stringify({ from: a, to: b, wind: WIND, release: letGo, frames: log }, null, 0));
      renameSync(`${sheet}.json.tmp`, `${OUT}/${name}-${size}.json`);
      console.log(`${sheet}: ${log.length} frames; lunge jumps ${jumps.length} ${JSON.stringify(jumps)}; lamp rises ${pulses}; head cracks ${JSON.stringify(crack)}; slide jumps ${JSON.stringify(slides)}; TV slipped ${summary[`${name}-${size}`].slipFrames} frames`);
    }
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(`${OUT}/summary.json.tmp`, JSON.stringify(summary, null, 1));
renameSync(`${OUT}/summary.json.tmp`, `${OUT}/summary.json`);
console.log(errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 5))}` : 'no page errors');
process.exit(errors.length ? 1 : 0);
