// The upright phone's moving view, looked at: her walked to the ends of the room, and a run in which Jo sees her
// and leaves, a picture every so often. Pictures to docs/proof/first/<tag>-pan-*.png.
//   node scripts/proof/first-pan.mjs <tag> [chrome|webkit] [width] [height]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [tag = 'after', which = 'chrome', w = '390', h = '844'] = process.argv.slice(2);
const OUT = 'docs/proof/first';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 6700 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = which === 'webkit' ? await webkit.launch({ headless: !process.env.HEADED }) : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const context = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 2, hasTouch: true, ...(which === 'webkit' ? {} : { isMobile: true }) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  const shot = (what) => page.screenshot({ path: `${OUT}/${tag}-pan-${which}-${w}x${h}-${what}.png` });
  const where = () => page.evaluate(() => {
    const box = document.getElementById('view').getBoundingClientRect();
    const s = window.__proof.state();
    const man = window.__proof.man?.();
    const her = window.__proof.her.onScreen([s.her.x, 0.9, s.her.z]);
    return { left: Math.round(box.left), width: Math.round(box.width), part: +(innerWidth / box.width).toFixed(3), from: +(-box.left / box.width).toFixed(3), herAt: Math.round(box.left + her[0] * box.width), jo: man?.state, phase: s.phase, caption: document.getElementById('caption').classList.contains('is-shown') ? document.getElementById('caption').textContent : '' };
  });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 60000 });
  await page.tap(which === 'webkit' ? '#begin-quiet' : '#begin');
  await page.waitForTimeout(800);
  await page.tap('#pad-ghost');
  await page.waitForTimeout(1200);
  // to the left end of the floor, then the right end: taps at the screen's edge, again and again
  const box = async () => page.evaluate(() => { const b = document.getElementById('view').getBoundingClientRect(); return { top: b.top, height: b.height }; });
  for (const [name, x] of [['left', 14], ['right', +w - 14]]) {
    for (let i = 0; i < 4; i++) {
      const b = await box();
      await page.touchscreen.tap(x, b.top + b.height * 0.9);
      await page.waitForTimeout(2600);
      if (i === 0) await shot(`${name}-on-the-way`);
    }
    console.log(name, JSON.stringify(await where()));
    await shot(`${name}-end`);
  }
  // a run: Ready, the count, she is put before him and shown
  await page.evaluate(() => window.__proof.her.place({ x: 2.2, z: 2.0 }));
  await page.tap('#ready');
  await page.waitForTimeout(2500);
  await shot('run-count');
  await page.waitForFunction(() => window.__proof.state().phase === 'run' && window.__proof.state().fade > 0.9, null, { timeout: 15000 });
  await page.waitForTimeout(600);
  console.log('run', JSON.stringify(await where()));
  await shot('run-0-started');
  await page.tap('#pad-ghost');
  for (let i = 1; i <= 9; i++) {
    await page.waitForTimeout(1100);
    console.log('run', i, JSON.stringify(await where()));
    await shot(`run-${i}`);
  }
  console.log('errors', JSON.stringify(errors));
} finally {
  await browser.close();
  server.kill();
}
