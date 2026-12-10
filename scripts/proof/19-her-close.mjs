// Step 19 of the proof: her look up close, where she is walked out of the room's open side to the glass (front.js).
//
//   node scripts/proof/19-her-close.mjs shots <label> [dir=proof] [only] [was]   docs/proof/her-look/close/<label>-*.png
//   node scripts/proof/19-her-close.mjs pairs <before> <after>                   <before>-vs-<after>-*.png: the two side by side
//
// The page is served under the locked-down policy and opened in real Chrome without a window, muted. She is put
// out before the room (`__proof.her.place`, held): at the glass facing the camera with the lamp on and cut, turned
// to each side and away (her hair has to stay closed over a head that has no face), half-way out, mid-stride; and
// once in the room, where she must be as she was. 1440 by 900 and a 390 by 844 phone. `was`: `Live.CLOSE = 0`,
// her hair as it was before it was made to be looked at closely.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [mode = 'shots', a = 'now', b = 'proof', only = '', was = ''] = process.argv.slice(2);
const OUT = 'docs/proof/her-look/close';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";

// (`out`: metres past the end of the room's floor; 3 is the glass)
const at = (out, yaw, more = {}) => ({ x: 2.5, out, yaw, ...more });
const MOMENTS = {
  glass: { lamp: 1, tv: 0, her: at(3, 0) },
  'glass-lamp-cut': { lamp: 0, tv: 0, her: at(3, 0) },
  'glass-lamp-cut-shot-c': { lamp: 0, tv: 2, her: at(3, 0) },
  'glass-turned-left': { lamp: 1, tv: 0, her: at(3, -0.9) },
  'glass-turned-right': { lamp: 1, tv: 0, her: at(3, 0.9) },
  'glass-side': { lamp: 1, tv: 0, her: at(3, 1.5708) },
  'glass-away': { lamp: 1, tv: 0, her: at(3, 3.1) },
  'glass-head-thrown': { lamp: 1, tv: 0, her: at(3, 0.2, { head: [0.5, -0.25, 0.3] }) },
  'half-way': { lamp: 1, tv: 0, her: at(1.6, 0) },
  'walking-out': { lamp: 1, tv: 0, her: at(2.3, 0, { walked: 0.4, speed: 0.6 }) },
  'in-the-room': { lamp: 1, tv: 0, her: { x: 3.9, z: 0.95, yaw: -0.852 } },
};

if (mode === 'pairs') {
  const files = execFileSync('ls', [OUT]).toString().split('\n').filter((f) => f.startsWith(`${a}-`) && f.endsWith('.png') && !f.includes('-vs-'));
  for (const f of files) {
    const rest = f.slice(a.length + 1);
    if (!existsSync(`${OUT}/${b}-${rest}`)) continue;
    execFileSync('magick', [`${OUT}/${f}`, `${OUT}/${b}-${rest}`, '-background', '#202020', '-gravity', 'north', '+smush', '12', `${OUT}/${a}-vs-${b}-${rest}`]);
  }
  process.exit(0);
}

// (not 6566 or 6665 and up: Chrome will not open those)
const PORT = 6400 + Math.floor(Math.random() * 150);
const server = spawn('node', ['scripts/serve-static.mjs', b, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const names = Object.keys(MOMENTS).filter((n) => !only || only.split(',').includes(n));
const told = {};
for (const [size, viewport, scale, phone] of [['1440', { width: 1440, height: 900 }, 1, false], ['1440x2', { width: 1440, height: 900 }, 2, false], ['390', { width: 390, height: 844 }, 3, true]]) {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone })).newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 400));
  });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
  await page.evaluate(() => window.__proof.begin?.());
  await page.waitForFunction(() => window.__proof.front?.()?.ready, null, { timeout: 30000 }).catch(() => errors.push('front never ready'));
  if (was === 'was') await page.evaluate(() => window.__proof.her.tune('CLOSE', 0));
  // (TUNE=NAME=value,NAME=value: any of Live's switches, for looking at one thing)
  for (const t of (process.env.TUNE ?? '').split(',').filter(Boolean)) await page.evaluate(([n, v]) => window.__proof.her.tune(n, Number(v)), t.split('='));
  await page.waitForTimeout(500);
  for (const name of names) {
    const m = MOMENTS[name];
    told[`${name}-${size}`] = await page.evaluate((t) => {
      const P = window.__proof;
      const her = { ...t.her };
      if (her.out !== undefined) {
        her.z = P.her.floor().end + her.out;
        delete her.out;
      }
      P.hold({ time: 12.4, lamp: t.lamp, ghost: 1, jo: 'idle', tv: t.tv, her });
      P.tick(0);
      P.tick(0);
      const f = P.front();
      return { her: [P.state().her.x, P.state().her.z].map((v) => Math.round(v * 100) / 100), out: f && Math.round(f.out * 100) / 100, on: f?.on, canvas: f?.size };
    }, m);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT}/${a}-${name}-${size}.png` });
  }
  await page.context().close();
}
await browser.close();
server.kill();
console.log(JSON.stringify({ label: a, served: b, told, errors }, null, 1));
