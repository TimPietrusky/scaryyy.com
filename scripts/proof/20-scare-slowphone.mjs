// The scare at the glass on a slow phone: Chrome's processor slowed (4x by default) at 390x844, three pixels to
// the point. How many frames a second the page draws before and while she is held, and how long from the tap on
// Scare to her face full on the page (the first frame drawn with her snapped in), and which frames there were
// between. Also the same in the room (tap to her head wrenched). Headless and muted.
//   node scripts/proof/20-scare-slowphone.mjs [--rate 4] [--plays 3] [--out docs/proof/scare3d/slowphone.json]
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const RATE = Number(arg('rate', '4'));
const PLAYS = Number(arg('plays', '3'));
const OUT = arg('out', 'docs/proof/scare3d/slowphone.json');
mkdirSync(dirname(OUT), { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7900 + Math.floor(Math.random() * 90);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const result = { rate: RATE, viewport: '390x844@3', glass: [], room: [] };
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await page.tap('#begin');
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  // (every frame the page draws: when, and how far she is brought in and how far her head is wrenched)
  await page.evaluate(() => {
    const P = window.__proof;
    window.__frames = [];
    window.__tapAt = null;
    addEventListener('pointerdown', (e) => e.target.closest?.('#pad-scare') && (window.__tapAt = performance.now()), true);
    const loop = (now) => {
      const tw = P.scare3d.state?.twist;
      window.__frames.push([now, P.lunge(), tw ? Math.abs(tw[0]) : 0]);
      if (window.__frames.length > 4000) window.__frames.splice(0, 2000);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const fps = (from, to) => page.evaluate(([a, b]) => {
    const f = window.__frames.filter((x) => x[0] >= a && x[0] <= b);
    return f.length > 1 ? +(((f.length - 1) * 1000) / (f[f.length - 1][0] - f[0][0])).toFixed(1) : 0;
  }, [from, to]);
  const clock = () => page.evaluate(() => performance.now());
  for (const mode of ['glass', 'room']) {
    for (let n = 0; n < PLAYS; n++) {
      await page.evaluate((mode) => {
        const P = window.__proof;
        const floor = P.her.floor();
        const her = mode === 'glass' ? { x: 2.4, z: floor.end + 2.9, yaw: 0 } : { x: 3.55, z: 1.6, yaw: -0.6 };
        P.hold({ lamp: true, ghost: true, her: { ...her, hold: 9 } });
        P.phase('run');
        P.release();
      }, mode);
      await page.waitForTimeout(1500);
      const a = await clock();
      await page.waitForTimeout(1500);
      const before = await fps(a, await clock());
      await page.evaluate(() => (window.__tapAt = null));
      await page.tap('#pad-scare');
      await page.waitForTimeout(2600);
      const r = await page.evaluate((mode) => {
        const tap = window.__tapAt;
        const f = window.__frames.filter((x) => x[0] >= tap - 1);
        const full = mode === 'glass' ? f.find((x) => x[1] >= 0.95) : f.find((x) => x[2] >= 0.3);
        const s = window.__proof.scare3d.state;
        return {
          mode: s.mode,
          tapToFullMs: full ? Math.round(full[0] - tap) : null,
          // (the frames drawn from the tap until then: how long after the tap, and how far in she was)
          snap: f.filter((x) => !full || x[0] <= full[0]).map((x) => [Math.round(x[0] - tap), +x[1].toFixed(2), Math.round((x[2] * 180) / Math.PI)]),
          heldFps: (() => {
            const h = f.filter((x) => x[0] >= tap + 1300 && x[0] <= tap + 2500);
            return h.length > 1 ? +(((h.length - 1) * 1000) / (h[h.length - 1][0] - h[0][0])).toFixed(1) : 0;
          })(),
          pose: s.pose && { roll: Math.round((s.pose.roll * 180) / Math.PI), yaw: Math.round((s.pose.yaw * 180) / Math.PI), pitch: Math.round((s.pose.pitch * 180) / Math.PI) },
        };
      }, mode);
      // let her go (at the glass she is held until then) and let it end
      if (await page.evaluate(() => !!window.__proof.scare3d.state?.holding)) await page.tap('#pad-scare');
      await page.waitForFunction(() => !window.__proof.scare3d.state?.running, null, { timeout: 8000 });
      const play = { ...r, fpsBefore: before };
      result[mode].push(play);
      console.log(mode, JSON.stringify(play));
    }
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await context.close();
} finally {
  await browser.close();
  server.kill();
}
result.errors = errors;
writeFileSync(`${OUT}.tmp`, JSON.stringify(result, null, 1));
renameSync(`${OUT}.tmp`, OUT);
console.log(OUT, errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 5))}` : 'no page errors');
process.exit(errors.length ? 1 : 0);
