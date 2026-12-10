// Step 19 of the proof: her look (her gown's dirt, her dead skin, her black hair), looked at in the page.
//
//   node scripts/proof/19-her-look.mjs shots <label> [dir=proof] [only] [was]   docs/proof/her-look/<label>-*.png
//                                          (`only`: some of the moments, comma-separated, or "" for all; `was`: her as she was, `Live.LOOK = 0`)
//   node scripts/proof/19-her-look.mjs pairs <before> <after>             <before>-vs-<after>-*.png: the two side by side
//
// `shots` serves a folder (the page, or a copy of it kept from before a change) under the locked-down policy and
// opens it in real Chrome without a window. She is put at four places: by the bookcase with the lamp on, in
// front of the television with the lamp cut (each of the television's three shots), beside the lamp, and in the
// middle of a jump. Each at 1440 by 900 and at a 390 by 844 phone, as the page is played (in Prepare); and her
// hands, her feet and her hem cut out at twice the pixels and enlarged to three times the page's.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [mode = 'shots', a = 'now', b = 'proof', only = ''] = process.argv.slice(2);
const OUT = 'docs/proof/her-look';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";

const BOOKCASE = { x: 3.9, z: 0.95, yaw: -0.852 };
const MOMENTS = {
  bookcase: { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: BOOKCASE },
  'tv-lamp-cut': { time: 12.4, lamp: 0, ghost: 1, jo: 'idle', tv: 0, her: { x: 1.0, z: 1.05, yaw: 0.4 } },
  'tv-lamp-cut-shot-b': { time: 12.4, lamp: 0, ghost: 1, jo: 'idle', tv: 1, her: { x: 1.0, z: 1.05, yaw: 0.4 } },
  'tv-lamp-cut-shot-c': { time: 12.4, lamp: 0, ghost: 1, jo: 'idle', tv: 2, her: { x: 1.0, z: 1.05, yaw: 0.4 } },
  lamp: { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: 3.2, z: 0.9, yaw: 0.6 } },
  front: { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: 3.3, z: 3.9, yaw: 0.0 } },
  back: { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: 3.3, z: 3.9, yaw: 3.1 } },
  'mid-jump': { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: BOOKCASE, jumpTo: [2.4, 3.8] },
};
// Parts of her, as shares of the box the page says she was drawn in (across from its middle in her heights, down from its top).
const PARTS = { hands: [-0.26, 0.26, 0.4, 0.64], feet: [-0.2, 0.2, 0.86, 1.04], hem: [-0.26, 0.26, 0.66, 1.03], head: [-0.24, 0.24, -0.04, 0.4] };

if (mode === 'pairs') {
  const files = execFileSync('ls', [OUT]).toString().split('\n').filter((f) => f.startsWith(`${a}-`) && f.endsWith('.png') && !f.includes('-vs-'));
  for (const f of files) {
    const rest = f.slice(a.length + 1);
    if (!existsSync(`${OUT}/${b}-${rest}`)) continue;
    execFileSync('magick', [`${OUT}/${f}`, `${OUT}/${b}-${rest}`, '-background', '#202020', '-gravity', 'north', '+smush', '12', `${OUT}/${a}-vs-${b}-${rest}`]);
  }
  process.exit(0);
}

const PORT = 6100 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', b, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
async function open(viewport, scale, phone) {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: !!phone, isMobile: !!phone })).newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 400));
  });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
  await page.evaluate(() => window.__proof.begin?.());
  // (a fifth word, `was`: her as she was before, in the same page, at the same moments)
  if (process.argv[6] === 'was') await page.evaluate(() => window.__proof.her.tune('LOOK', 0));
  if (process.argv[6] === 'dirt') await page.evaluate(() => window.__proof.her.tune('DIRT', 1));
  await page.waitForTimeout(600);
  return page;
}
async function put(page, to) {
  await page.evaluate((t) => {
    const P = window.__proof;
    P.hold(t);
    if (t.jumpTo) {
      // (walked from where she stands until a jump over ground is under way, and two frames on)
      P.her.walkTo(t.jumpTo[0], t.jumpTo[1]);
      let n = 0;
      let was = P.state().her;
      for (let i = 0; i < 600; i++) {
        P.tick(1 / 60);
        const h = P.state().her;
        if (Math.hypot(h.x - was.x, h.z - was.z) > 0.03 && ++n === 3) break;
        was = h;
      }
      P.tick(1 / 60);
    } else P.tick(0);
  }, to);
  await page.waitForTimeout(250);
}
const names = Object.keys(MOMENTS).filter((n) => !only || only.split(',').includes(n));
const box = (page) => page.evaluate(() => window.__proof.where('ghost'));
const within = (clip, vw, vh) => {
  const x = Math.max(0, clip.x);
  const y = Math.max(0, clip.y);
  return { x, y, width: Math.max(8, Math.min(vw - x, clip.x + clip.width - x)), height: Math.max(8, Math.min(vh - y, clip.y + clip.height - y)) };
};

// As the page is played, 1440 by 900: the whole page, and her as it shows her.
let page = await open({ width: 1440, height: 900 }, 1);
const state = await page.evaluate(() => ({ set: window.__proof.set, size: window.__proof.state().size, failed: window.__proof.loads.failed, phase: window.__proof.phase() }));
for (const name of names) {
  await put(page, MOMENTS[name]);
  await page.screenshot({ path: `${OUT}/${a}-${name}-1440.png` });
  const r = await box(page);
  if (r) await page.screenshot({ path: `${OUT}/${a}-${name}-1440-her.png`, clip: within({ x: r[0] - r[3] * 0.35, y: r[1] - 30, width: r[2] + r[3] * 0.7, height: r[3] + 60 }, 1440, 900) });
}
await page.context().close();
// Her parts: the same page at twice the pixels, enlarged by half again (three times the page's own pixels).
page = await open({ width: 1440, height: 900 }, 2);
for (const name of names) {
  await put(page, MOMENTS[name]);
  const r = await box(page);
  if (!r) continue;
  const mid = r[0] + r[2] / 2;
  for (const [part, [x0, x1, y0, y1]] of Object.entries(PARTS)) {
    const file = `${OUT}/${a}-${name}-${part}-x3.png`;
    await page.screenshot({ path: file, clip: within({ x: mid + x0 * r[3], y: r[1] + y0 * r[3], width: (x1 - x0) * r[3], height: (y1 - y0) * r[3] }, 1440, 900) });
    execFileSync('magick', [file, '-filter', 'Mitchell', '-resize', '150%', file]);
  }
  await page.screenshot({ path: `${OUT}/${a}-${name}-her-x2.png`, clip: within({ x: r[0] - r[3] * 0.3, y: r[1] - 30, width: r[2] + r[3] * 0.6, height: r[3] + 60 }, 1440, 900) });
}
await page.context().close();
// A phone, upright.
page = await open({ width: 390, height: 844 }, 3, true);
const phoneSet = await page.evaluate(() => window.__proof.set);
for (const name of names) {
  await put(page, MOMENTS[name]);
  await page.screenshot({ path: `${OUT}/${a}-${name}-390.png` });
  const r = await box(page);
  if (r) await page.screenshot({ path: `${OUT}/${a}-${name}-390-her.png`, clip: within({ x: r[0] - r[3] * 0.45, y: r[1] - 12, width: r[2] + r[3] * 0.9, height: r[3] + 24 }, 390, 844) });
}
await browser.close();
server.kill();
console.log(JSON.stringify({ label: a, served: b, state, phoneSet, errors }, null, 1));
