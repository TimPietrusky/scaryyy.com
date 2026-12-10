// Frames a second of the page at a phone's size held upright, as the page itself counts them, she shown and walking.
//   node scripts/proof/first-fps.mjs [chrome|webkit] [width] [height] [dpr] [css to add]
import { spawn } from 'node:child_process';
import { chromium, webkit } from '@playwright/test';
const [which = 'chrome', w = '390', h = '844', dpr = '3', css = ''] = process.argv.slice(2);
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 6900 + Math.floor(Math.random() * 90);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = which === 'webkit' ? await webkit.launch({ headless: !process.env.HEADED }) : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const context = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, hasTouch: true, ...(which === 'webkit' ? {} : { isMobile: true }) });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 60000 });
  if (css) await page.addStyleTag({ content: css }).catch(() => console.log('(the policy refused the added style)'));
  await page.tap('#begin-quiet');
  await page.waitForTimeout(800);
  await page.tap('#pad-ghost');
  await page.waitForTimeout(1500);
  const standing = await page.evaluate(() => window.__proof.fps(3000));
  await page.evaluate(() => window.__proof.her.steer(-1, 0));
  const walking = await page.evaluate(() => window.__proof.fps(3000));
  await page.evaluate(() => window.__proof.her.steer(0, 0));
  const size = await page.evaluate(() => ({ canvas: window.__proof.state().size, css: [document.getElementById('view').offsetWidth, document.getElementById('view').offsetHeight], front: window.__proof.front?.()?.size }));
  console.log(which, `${w}x${h}@${dpr}`, JSON.stringify({ standing, walking, ...size }));
} finally {
  await browser.close();
  server.kill();
}
