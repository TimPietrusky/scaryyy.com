// The scare at the glass, its transition as a strip: a frame every 1/30 s from the tap (the snap in to her face
// in a few jumps as the lamp flickers out, the room out of focus, the scream, the hold) to her being let go and the
// lamp back. Headless and muted, under the published page's policy, at 1440x900 and 390x844.
//   node scripts/proof/20-scare-transition-strip.mjs [--to 3.3] [--let-go 2.4] [--out docs/proof/scare3d] [--sizes desktop,phone]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/scare3d');
const TO = Number(arg('to', '3.3'));
const LET_GO = Number(arg('let-go', '2.4'));
const SIZES = arg('sizes', 'desktop,phone').split(',');
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7400 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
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
    await page.evaluate(async () => {
      const P = window.__proof;
      P.phase('prepare');
      P.hold({ lamp: true, ghost: true, her: { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0, hold: 9 } });
      for (let i = 0; i < 30; i++) P.tick(1 / 60);
    });
    const dir = mkdtempSync(join(tmpdir(), 'transition-'));
    const files = [];
    const log = [];
    let n = 0;
    for (let f = 0; f / 30 <= TO + 1e-6; f++) {
      const t = f / 30;
      const s = await page.evaluate(async ([t, letGo]) => {
        const P = window.__proof;
        for (let k = 1; k >= 0; k--) {
          const s = t - k / 60;
          if (s < 0) continue;
          // (once it has ended after being let go, it is not begun again: the page goes on, lit)
          if (!window.__stripOver) P.scare3d.frame(s, 'lens');
          if (s >= letGo && P.scare3d.state?.holding) P.scare3d.release();
          if (s >= letGo && !P.scare3d.state?.running) window.__stripOver = true;
          P.tick(1 / 60);
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const st = P.scare3d.state;
        return { t: +t.toFixed(3), running: st?.running, holding: st?.holding, lunge: +P.lunge().toFixed(3), lamp: +(P.state?.().lampLevel ?? -1).toFixed?.(3) ?? null, blur: document.getElementById('view').style.filter };
      }, [t, LET_GO]);
      log.push(s);
      const file = join(dir, `${String(n++).padStart(3, '0')}.png`);
      await page.screenshot({ path: file });
      files.push(file);
    }
    await page.evaluate(() => window.__proof.scare3d.frame(null));
    const per = phone ? 16 : 10;
    const [w, h] = phone ? [117, 253] : [288, 180];
    const rows = [];
    for (let i = 0; i < files.length; i += per) rows.push('(', ...files.slice(i, i + per).flatMap((f) => ['(', f, '-resize', `${w}x${h}!`, '-bordercolor', '#111', '-border', '1', ')']), '+append', ')');
    const strip = `${OUT}/transition-${size}.png`;
    execFileSync('magick', [...rows, '-background', '#111', '-append', `${strip}.tmp.png`]);
    renameSync(`${strip}.tmp.png`, strip);
    // (and a few frames at full size: the tap, the snap's jumps, the hit, the lamp's last flicker, held, let go, lit again)
    for (const at of [0, 0.033, 0.067, 0.1, 0.133, 1.5, 2.6, TO]) {
      const i = Math.min(files.length - 1, Math.round(at * 30));
      const key = `${OUT}/transition-${size}-${at.toFixed(2)}.png`;
      execFileSync('magick', [files[i], `${key}.tmp.png`]);
      renameSync(`${key}.tmp.png`, key);
    }
    console.log(size, strip, files.length, 'frames;', JSON.stringify(log.filter((_, i) => i % 6 === 0)));
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
console.log(errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 5))}` : 'no page errors');
process.exit(errors.length ? 1 : 0);
