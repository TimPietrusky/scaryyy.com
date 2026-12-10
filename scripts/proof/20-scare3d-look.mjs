// One moment of the scare as her, as a picture, for looking at while tuning (headless, muted).
//   node scripts/proof/20-scare3d-look.mjs <out.png> [t=0.5] [case: room|glass|hidden|dark|couch] [phone|desktop] [js to run in the page first] [query]
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const [out, t = '0.5', which = 'room', size = 'desktop', js = '', query = ''] = process.argv.slice(2);
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7960 + Math.floor(Math.random() * 30);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const CASES = { room: { her: { x: 3.55, z: 1.6, yaw: -0.6 }, ghost: true }, couch: { her: { x: 1.3, z: 3.2, yaw: 2.4 }, ghost: true }, glass: { her: { x: 2.4, z: 'glass', yaw: 0 }, ghost: true }, hidden: { her: { x: 2.9, z: 2.6, yaw: 0.3 }, ghost: false }, dark: { her: { x: 3.55, z: 1.6, yaw: -0.6 }, ghost: true, lamp: false } };
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const phone = size === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', String(e).slice(0, 300)));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.log(m.type(), m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0&scare=3d${query ? `&${query}` : ''}`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await (phone ? page.tap('#begin') : page.click('#begin'));
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 20000 });
  const told = await page.evaluate(async ([c, t, js]) => {
    const P = window.__proof;
    P.phase('prepare');
    const z = c.her.z === 'glass' ? P.her.floor().end + 2.9 : c.her.z;
    P.hold({ lamp: c.lamp !== false, ghost: !!c.ghost, her: { x: c.her.x, z, yaw: c.her.yaw, hold: 9 } });
    let said;
    if (js) said = await (0, eval)(js);
    for (let s = 0; s <= t + 1e-6; s += 1 / 60) {
      P.scare3d.frame(s);
      P.tick(1 / 60);
    }
    P.scare3d.frame(t);
    P.tick(0);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return said;
  }, [CASES[which], Number(t), js]).catch((e) => `failed: ${String(e).slice(0, 300)}`);
  if (told !== undefined && told !== null) console.log(JSON.stringify(told));
  await page.screenshot({ path: out });
} finally {
  await browser.close();
  server.kill();
}
