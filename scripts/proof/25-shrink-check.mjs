// Step 25 of the proof: the head and her body made smaller (25-shrink.mjs), checked against the frames before.
//
//   node scripts/proof/25-shrink-check.mjs shots <label> [dir=proof]    docs/proof/shrink/<label>-<frame>-<size>.png
//   node scripts/proof/25-shrink-check.mjs diff <a> <b>                 how unlike two sets are, frame by frame
//
// The page (or a copy of it: `dir`) is served under the locked-down policy and opened in real Chrome without a
// window, muted. Three moments, each stepped by hand on the page's own held clock so a run gives the same frame:
// her walking in the room, the room scare 1.2 s in, and the scare held at the glass 3 s in. At 1440x900 (the full
// pictures) and on a 390x844 phone (the half ones). `diff` gives per frame the mean difference (0..255), the share
// of pixels more than 8 apart, the most, and a picture of where (`<a>-vs-<b>-…-diff.png`, made brighter by 8).
// Also used by step 26 (her AnyHair hair): OUT=<folder> to write elsewhere, QUERY=&hair=old added to the page's
// address, and ONLY=stand,glass-hold,room-scare (`stand`: her standing still in the room, three quarters to us).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [mode = 'shots', a = 'now', b = 'proof'] = process.argv.slice(2);
const OUT = process.env.OUT ?? 'docs/proof/shrink';
const QUERY = process.env.QUERY ?? '';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const SIZES = [['1440', { width: 1440, height: 900 }, 1, false], ['390', { width: 390, height: 844 }, 3, true]];
const FRAMES = ['walk', 'stand', 'room-scare', 'glass-hold'].filter((f) => f !== 'stand' || process.env.ONLY).filter((f) => !process.env.ONLY || process.env.ONLY.split(',').includes(f));

if (mode === 'diff') {
  const rows = [];
  for (const f of readdirSync(OUT).filter((n) => n.startsWith(`${a}-`) && n.endsWith('.png') && !n.includes('-vs-'))) {
    const rest = f.slice(a.length + 1);
    if (!existsSync(`${OUT}/${b}-${rest}`)) continue;
    const A = `${OUT}/${f}`;
    const B = `${OUT}/${b}-${rest}`;
    const mean = Number(execFileSync('magick', [A, B, '-compose', 'difference', '-composite', '-colorspace', 'gray', '-format', '%[fx:mean*255]', 'info:']).toString());
    const most = Number(execFileSync('magick', [A, B, '-compose', 'difference', '-composite', '-colorspace', 'gray', '-format', '%[fx:maxima*255]', 'info:']).toString());
    const over = Number(execFileSync('magick', [A, B, '-compose', 'difference', '-composite', '-colorspace', 'gray', '-threshold', `${(8.5 / 255) * 100}%`, '-format', '%[fx:mean*100]', 'info:']).toString());
    execFileSync('magick', [A, B, '-compose', 'difference', '-composite', '-evaluate', 'multiply', '8', `${OUT}/${a}-vs-${b}-${rest.replace(/\.png$/, '')}-diff.png`]);
    rows.push({ frame: rest.replace(/\.png$/, ''), mean: Math.round(mean * 1000) / 1000, over8pct: Math.round(over * 1000) / 1000, most: Math.round(most) });
  }
  console.log(JSON.stringify(rows, null, 1));
  process.exit(0);
}

// (not 6566 or 6665 and up: Chrome will not open those)
const PORT = 6250 + Math.floor(Math.random() * 140);
const server = spawn('node', ['scripts/serve-static.mjs', b, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const told = {};
try {
  for (const [size, viewport, scale, phone] of SIZES) {
    for (const frame of FRAMES) {
      // (a page of its own for each moment: what one scare leaves would be in the next)
      const context = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone });
      // (the page's chance (her jerks, the scare's shake) the same every run: or two runs of one build differ more
      // than any two builds could)
      await context.addInitScript(() => {
        // (and the page's clocks stopped: only __proof.tick moves it, so nothing is a frame early or late)
        const t0 = 5000;
        performance.now = () => t0;
        Date.now = () => 1.7e12;
        const raf = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (f) => raf(() => f(t0));
        let s = 1234567;
        Math.random = () => {
          s = (s + 0x6d2b79f5) | 0;
          let t = Math.imul(s ^ (s >>> 15), 1 | s);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(`${frame}-${size}: ${String(e).slice(0, 300)}`));
      page.on('console', (m) => m.type() === 'error' && errors.push(`${frame}-${size}: ${m.text().slice(0, 300)}`));
      await page.goto(`http://127.0.0.1:${PORT}/?drift=0${QUERY}`);
      await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
      const text = await page.evaluate(() => document.body.innerText);
      if (/did not load/i.test(text)) errors.push(`${frame}-${size}: did not load`);
      await (phone ? page.tap('#begin') : page.click('#begin'));
      await page.waitForFunction(() => window.__proof.scare3d?.ready && window.__proof.front?.()?.ready, null, { timeout: 30000 });
      told[`${frame}-${size}`] = await page.evaluate(async (frame) => {
        const P = window.__proof;
        P.phase('prepare');
        if (frame === 'stand') {
          P.hold({ time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: 3.3, z: 2.2, yaw: -0.5, hold: 9 } });
          for (let i = 0; i < 30; i++) P.tick(1 / 60);
        } else if (frame === 'walk') {
          P.hold({ time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: 3.4, z: 1.6, yaw: -0.9, hold: 9 } });
          P.her.walkTo(2.4, 2.3);
          for (let i = 0; i < 70; i++) P.tick(1 / 60);
        } else {
          const glass = frame === 'glass-hold';
          const z = glass ? P.her.floor().end + 2.9 : 1.6;
          P.hold({ time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: glass ? 2.4 : 3.55, z, yaw: glass ? 0 : -0.6, hold: 9 } });
          const t = glass ? 3.0 : 1.2;
          for (let s = 0; s <= t + 1e-6; s += 1 / 60) {
            P.scare3d.frame(s);
            P.tick(1 / 60);
          }
          P.scare3d.frame(t);
        }
        P.tick(0);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const s = P.state();
        return { her: [s.her.x, s.her.z].map((v) => Math.round(v * 1000) / 1000), hairOld: performance.getEntriesByType('resource').some((r) => r.name.includes('hair_old')) };
      }, frame);
      await page.screenshot({ path: `${OUT}/${a}-${frame}-${size}.png` });
      await context.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
console.log(JSON.stringify({ label: a, served: b, told, errors }, null, 1));
