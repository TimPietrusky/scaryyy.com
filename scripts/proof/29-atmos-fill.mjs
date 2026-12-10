// Step 29 of the proof (QUEUE item 16), the fill-light test: the room's "rest" light group (everything but the lamp
// and the television: the hall, the window, the world) turned down in the page itself, with nothing in proof/ changed.
// A script set before the page's own wraps WebGL2's uniform1f and scales the value given to `uRestW` (ROOM_FRAG's
// weight of the rest pass) by window.__fill. The lamp and the television stay as they are.
//
//   node scripts/proof/29-atmos-fill.mjs [dir=proof-checked] [stops=-2,-1.5,-2.5]
//
// Serves <dir> under the locked-down policy, headless and muted, 1440x900 at DSF 2, lamp on, Jo watching, the
// frame held; captures the room's canvas once at the page's own fill and once per stop. Out (docs/proof/atmosphere/):
// fill-0.png, fill-<stops>.png, fill.json (the uniform values seen, errors).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const DIR = args.dir ?? 'proof-checked';
const STOPS = (args.stops ?? '-2').split(',').map(Number);
const OUT = 'docs/proof/atmosphere';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7600 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', DIR, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const log = { dir: DIR, stops: STOPS, errors: [], refused: [], seen: {} };
page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && log.errors.push(m.text().slice(0, 240)));
page.on('requestfailed', (r) => log.refused.push(r.url()));
await page.addInitScript(() => {
  window.__fill = 1;
  window.__seen = {};
  const P = WebGL2RenderingContext.prototype;
  const get = P.getUniformLocation;
  P.getUniformLocation = function (prog, name) {
    const loc = get.call(this, prog, name);
    if (loc) loc.__name = name;
    return loc;
  };
  const u1 = P.uniform1f;
  P.uniform1f = function (loc, v) {
    if (loc && loc.__name === 'uRestW') {
      window.__seen.uRestW = v;
      v *= window.__fill;
    }
    return u1.call(this, loc, v);
  };
});
await page.goto(`http://127.0.0.1:${PORT}/?drift=0`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 120000 });
log.didNotLoad = await page.evaluate(() => document.getElementById('failed')?.textContent || '');
if (log.didNotLoad) throw new Error(`did not load: ${log.didNotLoad}`);
await page.click('#begin');
await page.waitForTimeout(2500);
// the interface out of the picture (the canvas alone is captured, but pads overlap it)
await page.addStyleTag({ content: '#deck, #stage, #caption, #label, #built, #spot, #countdown, #phase, #ready, #jo-meter { visibility: hidden !important; }' });
await page.evaluate(() => window.__proof.hold({ lamp: true, ghost: false, tv: { shot: 22, at: 0.5 } }));
await page.waitForTimeout(600);
const canvas = page.locator('#view canvas, canvas').first();
const shot = async (name) => {
  await page.waitForTimeout(250);
  await canvas.screenshot({ path: `${OUT}/${name}.png` });
};
await shot('fill-0');
for (const s of STOPS) {
  await page.evaluate((k) => (window.__fill = k), Math.pow(2, s));
  await shot(`fill${s}`);
}
log.seen = await page.evaluate(() => window.__seen);
log.canvas = await canvas.boundingBox();
writeFileSync(`${OUT}/fill.json`, JSON.stringify(log, null, 1));
console.log(JSON.stringify(log));
await browser.close();
process.exit(0);
