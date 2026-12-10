// The flat scare (?scare=2d, the fallback), in the room and with her already at the glass (no rush up there). Headless, muted.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 8111;
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const b = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
try {
  const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0&scare=2d`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await page.click('#begin');
  await page.waitForTimeout(1500);
  const out = [];
  for (const glass of [false, true]) {
    await page.evaluate((glass) => { const P = window.__proof; const f = P.her.floor(); P.hold({ ghost: true, her: { x: 2.4, z: glass ? f.end + 2.9 : 2.0, yaw: 0 } }); P.release(); }, glass);
    await page.waitForTimeout(600);
    await page.click('#pad-scare');
    await page.waitForTimeout(60);
    const m = await page.evaluate(() => ({ three: !!window.__proof.scare3d?.ready, shown: getComputedStyle(document.getElementById('scare')).display, stare: document.querySelectorAll('#scare img')[0].style.visibility, scream: document.querySelectorAll('#scare img')[1].style.visibility, at: window.__proof.scare3d?.at ?? null }));
    await page.waitForTimeout(2200);
    m.after = await page.evaluate(() => getComputedStyle(document.getElementById("scare")).display);
    out.push({ glass, ...m });
  }
  console.log(JSON.stringify(out), 'errors', errors.length, errors.slice(0, 2));
} finally {
  await b.close();
  server.kill();
}
