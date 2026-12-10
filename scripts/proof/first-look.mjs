// The first thirty seconds, as a stranger gets them: the page opened at a phone's size held upright and on its
// side, a tablet's and a laptop's, and a picture taken at each moment.
//
//   node scripts/proof/first-look.mjs <tag> [chrome|webkit] [sizes, comma separated] [query]
//
// proof/ is served under the locked-down policy (connect-src 'none', or 'self' with POLICY=self) and opened
// without a window. Pictures go to docs/proof/first/<tag>-<browser>-<size>-<moment>.png; what was measured (where
// the pads are, whether a tap on the floor brought her under the finger) is printed and kept as <tag>-<browser>.json.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [tag = 'after', which = 'chrome', only = '', query = ''] = process.argv.slice(2);
const OUT = 'docs/proof/first';
mkdirSync(OUT, { recursive: true });
const CSP = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src '${process.env.POLICY === 'self' ? 'self' : 'none'}'; media-src 'self' data: blob:; font-src 'none'`;
const SIZES = {
  'phone-upright': { width: 390, height: 844, touch: true, dpr: 2 },
  'phone-side': { width: 844, height: 390, touch: true, dpr: 2 },
  tablet: { width: 820, height: 1180, touch: true, dpr: 1 },
  laptop: { width: 1440, height: 900, touch: false, dpr: 1 },
};
const PORT = 6400 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser =
  which === 'webkit'
    ? await webkit.launch({ headless: !process.env.HEADED })
    : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const report = [];
try {
  for (const [name, size] of Object.entries(SIZES)) {
    if (only && !only.split(',').includes(name)) continue;
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.dpr,
      hasTouch: size.touch,
      ...(which === 'webkit' ? {} : { isMobile: size.touch }),
    });
    const page = await context.newPage();
    const log = { size: name, browser: which, errors: [], refused: 0 };
    page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
    page.on('console', (m) => {
      // (under connect-src 'none' the sound is refused, and only the sound: counted, not listed)
      if (m.type() !== 'error') return;
      if (/(Content Security Policy|Refused)/i.test(m.text())) log.refused += /audio\//.test(m.text()) ? 1 : 0, /audio\//.test(m.text()) || log.errors.push(m.text().slice(0, 160));
      else log.errors.push(m.text().slice(0, 160));
    });
    const shot = (what) => page.screenshot({ path: `${OUT}/${tag}-${which}-${name}-${what}.png` });
    const tap = (sel) => (size.touch ? page.tap(sel) : page.click(sel));
    // (WebKit has no switch that mutes it: there the page is begun without sound, by its own second button.)
    const BEGIN = which === 'webkit' ? '#begin-quiet' : '#begin';
    const words = () =>
      page.evaluate(() => ({
        caption: document.getElementById('caption')?.classList.contains('is-shown') ? document.getElementById('caption').textContent : '',
        label: document.getElementById('label')?.innerText ?? '',
        built: document.getElementById('built')?.textContent ?? '',
        begin: document.getElementById('begin')?.innerText ?? '',
      }));
    await page.goto(`http://127.0.0.1:${PORT}/?drift=0${query ? `&${query}` : ''}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
    await page.waitForTimeout(500);
    log.begin = await words();
    await shot('0-begin');
    await tap(BEGIN);
    await page.waitForTimeout(1200);
    log.afterBegin = await words();
    await shot('1-after-begin');
    // The pads: on the page, whole, within a thumb's reach of the bottom or the right edge.
    log.pads = await page.evaluate(() =>
      [...document.querySelectorAll('#deck .pad, #ready')].map((b) => {
        const r = b.getBoundingClientRect();
        return { id: b.id, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), whole: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
      }),
    );
    // She is shown, then sent somewhere with a tap on the floor: is she under the finger when she gets there?
    await tap('#pad-ghost');
    await page.waitForTimeout(1500);
    log.shown = await words();
    await shot('2-she-shows');
    const target = await page.evaluate(() => {
      // A point of the floor before the couch, toward the right of the room, that is on the screen and under no pad.
      const box = document.getElementById('view').getBoundingClientRect();
      const spots = [
        [0.66, 0.9],
        [0.58, 0.9],
        [0.5, 0.92],
        [0.42, 0.92],
        [0.3, 0.92],
      ];
      for (const [u, v] of spots) {
        const x = box.left + u * box.width;
        const y = box.top + v * box.height;
        if (x < 12 || x > innerWidth - 12 || y < 12 || y > innerHeight - 12) continue;
        if (document.elementFromPoint(x, y)?.id !== 'view') continue;
        return { x, y, u, v };
      }
      return null;
    });
    log.target = target;
    if (target) {
      if (size.touch) await page.touchscreen.tap(target.x, target.y);
      else await page.mouse.click(target.x, target.y);
      await page.waitForTimeout(700);
      await shot('3-she-walks');
      await page.waitForTimeout(5300);
      // (her feet, where the page drew them, against where the finger was: both in the page's own pixels)
      log.arrived = await page.evaluate((t) => {
        const her = window.__proof.state().her;
        const box = document.getElementById('view').getBoundingClientRect();
        const at = window.__proof.her.onScreen([her.x, 0, her.z]);
        const px = at ? [box.left + at[0] * box.width, box.top + at[1] * box.height] : null;
        // (`off`: how far her feet are from the place in the room the finger was on, in the page's pixels. The
        // part of the room on the screen may have moved since the tap: the place is what counts. `seen`: her
        // feet are on the screen.)
        return { her: { x: +her.x.toFixed(2), z: +her.z.toFixed(2) }, feet: px && px.map((n) => Math.round(n)), finger: [Math.round(t.x), Math.round(t.y)], off: at && Math.round(Math.hypot((at[0] - t.u) * box.width, (at[1] - t.v) * box.height)), seen: !!px && px[0] > 0 && px[0] < innerWidth && px[1] > 0 && px[1] < innerHeight, view: { left: Math.round(box.left), top: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) } };
      }, target).catch((e) => ({ error: String(e).slice(0, 200) }));
      log.walked = await words();
      await shot('4-she-is-there');
    }
    await tap('#pad-lamp');
    await page.waitForTimeout(1400);
    log.lamp = await words();
    await shot('5-lamp-cut');
    // A slow connection (every picture held back; the card is looked at part of the way), and a picture that never comes.
    for (const what of ['slow', 'failed']) {
      const p2 = await context.newPage();
      let held = 0;
      await p2.route('**/assets/**/*.webp', async (route) => {
        if (what === 'failed') return /now_room_depth\.webp/.test(route.request().url()) ? route.abort() : route.continue();
        await new Promise((r) => setTimeout(r, 300 + 700 * held++));
        return route.continue().catch(() => undefined);
      });
      await p2.goto(`http://127.0.0.1:${PORT}/?drift=0`, { waitUntil: 'commit' });
      if (what === 'slow') await p2.waitForTimeout(5000);
      else await p2.waitForFunction(() => document.getElementById('app')?.dataset.loading !== 'true' || document.getElementById('failed')?.textContent, null, { timeout: 60000 });
      await p2.waitForTimeout(400);
      log[what] = await p2.evaluate(() => ({ begin: document.getElementById('begin')?.innerText ?? '', failed: document.getElementById('failed')?.hidden ? '' : document.getElementById('failed')?.innerText }));
      await p2.screenshot({ path: `${OUT}/${tag}-${which}-${name}-6-${what}.png` });
      await p2.close();
    }
    report.push(log);
    console.log(JSON.stringify(log));
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(`${OUT}/${tag}-${which}${only ? `-${only.replace(/,/g, '+')}` : ''}.json`, JSON.stringify(report, null, 1));
