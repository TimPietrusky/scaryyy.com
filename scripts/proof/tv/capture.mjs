// The television, looked at: frames of the set and the wall beside it from the page itself, and the checks.
//
//   node scripts/proof/tv/capture.mjs frames            docs/proof/tv/: the set and the wall at moments across the
//                                                       programme, at 1440 x 900 and at 390 x 844; the loop point;
//                                                       the cuts as light on the wall
//   node scripts/proof/tv/capture.mjs check [webkit]    proof/ under both locked-down policies, at both sizes: what
//                                                       loaded, what was refused, and that the programme runs
//   node scripts/proof/tv/capture.mjs look <dir> [t..]  whole-page frames at the given seconds into a folder
//
// No window is ever opened (headless Chrome on the graphics card; HEADED is not read here).
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [mode = 'frames', ...rest] = process.argv.slice(2);
const POLICIES = {
  none: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'",
  self: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' data: blob:; font-src 'none'",
};
const PORT = 5700 + Math.floor(Math.random() * 200);
const servers = Object.values(POLICIES).map((csp, i) => spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT + i), '127.0.0.1', csp], { stdio: 'ignore' }));
const URLS = { none: `http://127.0.0.1:${PORT}/`, self: `http://127.0.0.1:${PORT + 1}/` };
await new Promise((r) => setTimeout(r, 700));
const SIZES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

async function open(kind, size, policy = 'none', query = '?ui=0&drift=0') {
  const browser = kind === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
  const phone = size.width < 600;
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: phone ? 3 : 2, hasTouch: phone, isMobile: kind !== 'webkit' && phone });
  const page = await context.newPage();
  const log = { errors: [], refused: [], failed: [], requests: 0 };
  page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? log.refused : log.errors).push(m.text().slice(0, 300));
  });
  page.on('requestfailed', (r) => log.failed.push(r.url().replace(URLS[policy], '')));
  page.on('response', (r) => {
    log.requests++;
    if (r.status() >= 400) log.failed.push(`${r.status()} ${r.url().replace(URLS[policy], '')}`);
  });
  await page.goto(`${URLS[policy]}${query}`);
  await page.waitForFunction(() => window.__proof && window.__proof.ready, null, { timeout: 60000 });
  return { browser, page, log };
}
/** The set and the wall beside it, as a clip of the page: from the screen's place in the room's picture. */
async function clipOf(page, wide = 1) {
  return page.evaluate((wide) => {
    const box = document.getElementById('view').getBoundingClientRect();
    // (the screen is at 0.18..0.39 across and 0.36..0.57 down the room's picture; the wall round it is lit by it)
    const x0 = 0.03;
    const x1 = 0.03 + 0.5 * wide;
    const y0 = 0.14;
    const y1 = 0.74;
    return { x: box.left + box.width * x0, y: box.top + box.height * y0, width: box.width * (x1 - x0), height: box.height * (y1 - y0) };
  }, wide);
}
const holdAt = async (page, t) => {
  await page.evaluate((t) => window.__tv.hold(t), t);
  await page.waitForTimeout(140);
};
const done = async () => {
  for (const s of servers) s.kill();
};

try {
  if (mode === 'look') {
    const [dir, ...times] = rest;
    mkdirSync(dir, { recursive: true });
    for (const [name, size] of Object.entries(SIZES)) {
      const { browser, page, log } = await open('chrome', size);
      for (const t of times.length ? times.map(Number) : [1, 12.5, 30]) {
        await holdAt(page, t);
        await page.screenshot({ path: `${dir}/${name}-${String(t).replace('.', '_')}.png` });
        if (name === 'desk') await page.screenshot({ path: `${dir}/${name}-${String(t).replace('.', '_')}-set.png`, clip: await clipOf(page) });
      }
      console.log(name, JSON.stringify(await page.evaluate(() => window.__tv.state())), JSON.stringify(log));
      await browser.close();
    }
  }

  if (mode === 'frames') {
    const OUT = 'docs/proof/tv';
    mkdirSync(OUT, { recursive: true });
    const show = (await import('../../../proof/assets/tv/show.js')).default;
    const mid = (n, at = 0.5) => {
      const s = show.shots.find((x) => x.n === n);
      return s.at + s.seconds * at;
    };
    // Moments across the programme: the start, wide and close shots, dark and bright ones, the joke, the last shot.
    const MOMENTS = [1, 3, 6, 9, 12, 13, 17, 20, 24, 29, 34, 39, 42, 43, 45, 48];
    for (const [name, size] of Object.entries(SIZES)) {
      const { browser, page } = await open('chrome', size);
      const files = [];
      for (const n of MOMENTS) {
        await holdAt(page, mid(n));
        const f = `${OUT}/${name}-shot-${String(n).padStart(2, '0')}.png`;
        await page.screenshot({ path: f, clip: await clipOf(page) });
        files.push(f);
      }
      // (one sheet of them, to read at a glance)
      const rows = [];
      for (let r = 0; r * 4 < files.length; r++) {
        const row = `${OUT}/.row${r}.png`;
        execFileSync('magick', [...files.slice(r * 4, r * 4 + 4), '+append', row]);
        rows.push(row);
      }
      execFileSync('magick', [...rows, '-append', '-resize', '2880x>', '-quality', '90', `${OUT}/${name}-across-the-programme.jpg`]);
      // The whole page, once, lamp on and lamp cut: how large the set is at this size.
      await holdAt(page, mid(6));
      await page.screenshot({ path: `${OUT}/${name}-page.png` });
      await page.evaluate(() => window.__proof.hold({ lamp: false }));
      await holdAt(page, mid(6));
      await page.screenshot({ path: `${OUT}/${name}-page-lamp-cut.png` });
      await page.evaluate(() => window.__proof.hold({ lamp: true }));
      if (name === 'desk') {
        // The cuts as light on the wall: the last frame of a shot and the first of the next, three cuts, lamp cut
        // (only the set lights the room) and lamp on.
        for (const lamp of [false, true]) {
          await page.evaluate((lamp) => window.__proof.hold({ lamp }), lamp);
          const pair = [];
          for (const n of [12, 19, 42]) {
            const s = show.shots.find((x) => x.n === n);
            for (const t of [s.at + s.seconds - 0.03, s.at + s.seconds + 0.03]) {
              await holdAt(page, t);
              const f = `${OUT}/.cut-${n}-${pair.length}.png`;
              await page.screenshot({ path: f, clip: await clipOf(page, 1.5) });
              pair.push(f);
            }
          }
          execFileSync('magick', ['(', pair[0], pair[1], '+append', ')', '(', pair[2], pair[3], '+append', ')', '(', pair[4], pair[5], '+append', ')', '-append', '-resize', '2880x>', '-quality', '90', `${OUT}/cuts-on-the-wall-${lamp ? 'lamp-on' : 'lamp-cut'}.jpg`]);
        }
        await page.evaluate(() => window.__proof.hold({ lamp: true }));
        // The loop point: the last second and the first, six frames a third of a second apart.
        const loop = [];
        for (const t of [show.seconds - 0.85, show.seconds - 0.5, show.seconds - 0.15, 0.15, 0.5, 0.85]) {
          await holdAt(page, t);
          const f = `${OUT}/.loop-${loop.length}.png`;
          await page.screenshot({ path: f, clip: await clipOf(page) });
          loop.push(f);
        }
        execFileSync('magick', ['(', ...loop.slice(0, 3), '+append', ')', '(', ...loop.slice(3), '+append', ')', '-append', '-resize', '2880x>', '-quality', '90', `${OUT}/loop-point.jpg`]);
        // Movement inside a shot: one push, one slide, one talking shot, four frames each.
        const moving = [];
        for (const n of [3, 8, 6]) {
          for (const at of [0.04, 0.35, 0.65, 0.96]) {
            await holdAt(page, mid(n, at));
            const f = `${OUT}/.move-${moving.length}.png`;
            await page.screenshot({ path: f, clip: await clipOf(page, 0.62) });
            moving.push(f);
          }
        }
        execFileSync('magick', ['(', ...moving.slice(0, 4), '+append', ')', '(', ...moving.slice(4, 8), '+append', ')', '(', ...moving.slice(8), '+append', ')', '-append', '-resize', '2880x>', '-quality', '90', `${OUT}/inside-a-shot.jpg`]);
        // The lamp on the floor: that part of the room is drawn again from a patch, whose soft edge reaches the
        // right side of the screen. The same moment with the lamp standing and with it lying (its bulb is gone
        // by then, so the lamp is cut in both).
        const floor = [];
        for (const down of [false, true]) {
          await page.evaluate((down) => {
            window.__proof.hold({ lamp: false });
            window.__proof.lamp()?.hold(down ? 3 : null);
          }, down);
          await holdAt(page, mid(9));
          const f = `${OUT}/.floor-${floor.length}.png`;
          await page.screenshot({ path: f, clip: await clipOf(page, 1.5) });
          floor.push(f);
        }
        await page.evaluate(() => {
          window.__proof.lamp()?.hold(null);
          window.__proof.hold({ lamp: true });
        });
        execFileSync('magick', [floor[0], floor[1], '+append', '-resize', '2880x>', '-quality', '90', `${OUT}/lamp-on-the-floor.jpg`]);
      }
      await browser.close();
      console.log(name, 'frames written');
    }
    execFileSync('sh', ['-c', `rm -f ${OUT}/.row*.png ${OUT}/.cut-*.png ${OUT}/.loop-*.png ${OUT}/.move-*.png ${OUT}/.floor-*.png`]);
  }

  if (mode === 'check') {
    const kinds = rest[0] === 'webkit' ? ['webkit'] : rest[0] === 'both' ? ['chrome', 'webkit'] : ['chrome'];
    const report = [];
    for (const kind of kinds) {
      for (const policy of ['none', 'self']) {
        for (const [name, size] of Object.entries(SIZES)) {
          const { browser, page, log } = await open(kind, size, policy, '');
          // as a visitor: tap to begin (sound may start), let it play, and see that the programme moves on
          await page.click('#begin').catch(() => undefined);
          const a = await page.evaluate(() => window.__tv.state());
          await page.waitForTimeout(4200);
          const b = await page.evaluate(() => window.__tv.state());
          const proof = await page.evaluate(() => ({ failed: window.__proof.loads.failed, set: window.__proof.set, phase: window.__proof.state().phase ?? null, tvLight: window.__proof.state().tvLight }));
          // start over must not restart the programme
          await page.evaluate(() => window.__proof.press('pad-again')).catch(() => undefined);
          await page.waitForTimeout(900);
          const c = await page.evaluate(() => window.__tv.state());
          const line = {
            browser: kind,
            policy,
            size: name,
            set: proof.set,
            picture: b.picture,
            sound: b.sound,
            playing: b.playing,
            ran: Math.round((b.time - a.time) * 100) / 100,
            afterStartOver: Math.round((c.time - b.time) * 100) / 100,
            shot: [a.shot, b.shot, c.shot],
            light: b.light.map((v) => Math.round(v * 100) / 100),
            pageLight: proof.tvLight?.map((v) => Math.round(v * 100) / 100),
            didNotLoad: proof.failed,
            errors: log.errors,
            refused: log.refused.length,
            refusedWhat: [...new Set(log.refused.map((t) => (t.match(/'(http[^']+)'/) || [])[1]?.replace(URLS[policy], '') ?? t.slice(0, 80)))],
            failed: log.failed,
          };
          report.push(line);
          console.log(JSON.stringify(line));
          await browser.close();
        }
      }
    }
    mkdirSync('docs/proof/tv', { recursive: true });
    writeFileSync(`docs/proof/tv/check${kinds.length === 1 && kinds[0] === 'webkit' ? '-webkit' : ''}.json`, `${JSON.stringify(report, null, 1)}\n`);
  }
} finally {
  await done();
}
