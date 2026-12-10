// Step 19 of the proof: her hair parted from over her face (`live.hairPart`, docs/proof/scare3d/CONTROLS.md).
//
//   node scripts/proof/19-her-part.mjs stills <label> [dir=proof] [show]   docs/proof/her-look/part/<label>-<where>-<size>.png
//   node scripts/proof/19-her-part.mjs run <label> [dir=proof] [show]      docs/proof/her-look/part/<label>-run-<where>-<size>.png
//
// `stills`: one sheet a place, her hair held at 0, 0.15, 0.35, 0.6 and 1, settled. `run`: one sheet a place of the
// scare's own ramp (0 to 1 in 0.12 s, held, back to 0 from 1.15 s to 1.55 s) stepped a sixtieth of a second at a
// time with `__proof.tick`, so that every frame follows the one before: her locks at their own speeds, past and back.
// `show`: the inside of her head in a pale colour (`Live.PART_SHOW`), to see what is bared while she has no face.
// The page is served under the locked-down policy and opened in real Chrome without a window, muted.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [mode = 'stills', label = 'now', dir = 'proof', show = ''] = process.argv.slice(2);
const OUT = 'docs/proof/her-look/part';
mkdirSync(OUT, { recursive: true });
const TMP = mkdtempSync(join(tmpdir(), 'her-part-'));
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";

// (`out`: metres past the end of the room's floor; 3 is the glass)
const WHERE = {
  glass: { lamp: 1, her: { x: 2.5, out: 3, yaw: 0 } },
  'glass-lamp-cut': { lamp: 0, her: { x: 2.5, out: 3, yaw: 0 } },
  'glass-turned': { lamp: 1, her: { x: 2.5, out: 3, yaw: 0.7 } },
  'glass-side': { lamp: 1, her: { x: 2.5, out: 3, yaw: 1.5708 } },
  'half-way': { lamp: 1, her: { x: 2.5, out: 1.6, yaw: 0 } },
  room: { lamp: 1, her: { x: 3.9, z: 0.95, yaw: -0.852 } },
  'room-front': { lamp: 1, her: { x: 2.6, out: -0.35, yaw: 0 } },
  'room-front-turned': { lamp: 1, her: { x: 2.6, out: -0.35, yaw: 0.8 } },
  'room-side': { lamp: 1, her: { x: 2.6, out: -0.35, yaw: 1.5708 } },
  'room-far-turned': { lamp: 1, her: { x: 3.4, z: 1.6, yaw: -0.9 } },
};
const VALUES = [0, 0.15, 0.35, 0.6, 1];
const TIMES = [0, 0.033, 0.067, 0.1, 0.133, 0.167, 0.217, 0.283, 0.4, 0.6, 1.1, 1.2, 1.283, 1.367, 1.45, 1.55, 1.7, 2.0];
const ramp = (t) => (t < 0.12 ? t / 0.12 : t < 1.15 ? 1 : t < 1.55 ? 1 - (t - 1.15) / 0.4 : 0);

// (not 6566 or 6665 and up: Chrome will not open those)
const PORT = 6400 + Math.floor(Math.random() * 150);
const server = spawn('node', ['scripts/serve-static.mjs', dir, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const told = {};
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
for (const [size, viewport, scale, phone] of [['1440', { width: 1440, height: 900 }, 2, false], ['390', { width: 390, height: 844 }, 2, true]]) {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone })).newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 400));
  });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0&debug`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
  await page.evaluate(() => window.__proof.begin?.());
  await page.waitForFunction(() => window.__proof.front?.()?.ready, null, { timeout: 30000 }).catch(() => errors.push('front never ready'));
  if (show === 'show') await page.evaluate(() => window.__proof.her.tune('PART_SHOW', 1));
  // (TUNE=NAME=value,NAME=value: any of Live's switches, for looking at one thing)
  for (const t of (process.env.TUNE ?? '').split(',').filter(Boolean)) await page.evaluate(([n, v]) => window.__proof.her.tune(n, Number(v)), t.split('='));
  await page.waitForTimeout(500);
  for (const [name, w] of Object.entries(WHERE)) {
    if (only && !only.includes(name)) continue;
    const put = (part) =>
      page.evaluate(
        ([t, v]) => {
          const P = window.__proof;
          const her = { ...t.her };
          if (her.out !== undefined) {
            her.z = P.her.floor().end + her.out;
            delete her.out;
          }
          P.her.hairPart(v);
          P.hold({ time: 12.4, lamp: t.lamp, ghost: 1, jo: 'idle', tv: 0, her });
          P.tick(0);
          P.tick(0);
          return P.her.hairPart();
        },
        [w, part],
      );
    const files = [];
    const shot = async (tag) => {
      const f = join(TMP, `${name}-${size}-${files.length}.png`);
      await page.waitForTimeout(120);
      await page.screenshot({ path: f });
      files.push([f, tag]);
    };
    if (mode === 'stills') {
      for (const v of VALUES) {
        told[`${name}-${size}-${v}`] = await put(v);
        await shot(`hairPart ${v}`);
      }
    } else {
      await put(0);
      let t = 0;
      for (const upTo of TIMES) {
        while (t < upTo - 1e-6) {
          t += 1 / 60;
          await page.evaluate((v) => {
            window.__proof.her.hairPart(v);
            window.__proof.tick(1 / 60);
          }, ramp(t));
        }
        const now = await page.evaluate(() => window.__proof.her.hairPart());
        told[`${name}-${size}-${upTo}`] = [now.to, ...now.at].map((x) => Math.round(x * 100) / 100).join(' ');
        await shot(`${upTo.toFixed(2)} s  to ${now.to.toFixed(2)}`);
      }
      await page.evaluate(() => window.__proof.her.hairPart(0));
    }
    // (the room: her head only, enlarged; out before it: all of the page)
    const box = name.startsWith('room') ? await page.evaluate(() => window.__proof.where('ghost')) : null;
    const dsf = scale;
    const tiles = [];
    for (const [f] of files) {
      const args = [f];
      if (box) args.push('-crop', `${Math.round(box[2] * 1.5 * dsf)}x${Math.round(box[3] * 0.5 * dsf)}+${Math.round((box[0] - box[2] * 0.25) * dsf)}+${Math.round((box[1] - box[3] * 0.04) * dsf)}`, '+repage', '-resize', name === 'room' || name === 'room-far-turned' ? '200%' : '100%');
      else args.push('-resize', phone ? '50%' : '33%');
      execFileSync('magick', [...args, `${f}.tile.png`]);
      tiles.push(`${f}.tile.png`);
    }
    const outFile = `${OUT}/${label}${mode === 'run' ? '-run' : ''}-${name}-${size}.png`;
    // (a sheet: the frames in order, left to right, six to a row for a run)
    const per = mode === 'run' ? 6 : 5;
    const rows = [];
    for (let i = 0; i < tiles.length; i += per) rows.push('(', ...tiles.slice(i, i + per), '-background', '#202020', '+smush', '6', ')');
    execFileSync('magick', [...rows, '-background', '#202020', '-smush', '6', `${outFile}.tmp.png`]);
    execFileSync('mv', [`${outFile}.tmp.png`, outFile]);
  }
  await page.context().close();
}
await browser.close();
server.kill();
console.log(JSON.stringify({ label, mode, served: dir, told, errors }, null, 1));
