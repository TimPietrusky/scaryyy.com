// Step 27 of the proof, part 4: the intro's checks, headless and muted, on a served copy of the page.
//
//   node scripts/proof/27-intro-check.mjs first <url> <out.png> [w=1280] [h=720]
//        the game's own first frame: the page's canvas once it is ready (no intro), as a PNG of the canvas alone
//   node scripts/proof/27-intro-check.mjs play <url> <outDir> [chrome|webkit] [w] [h] [skip=none|tap|key]
//        the intro played (or skipped) to the hand-off, with stills along it, and what the page said
//   node scripts/proof/27-intro-check.mjs sound <url> <out.json> [chrome|webkit] [w] [h]
//        the intro's sound level (dB) against the clip's time, and its beats: the drone rising, the dip, the thump, the hush
//
// No window is opened (headless), nothing is played to the speakers (--mute-audio, and WebKit headless has none).
import { chromium, webkit } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const [mode, url, out, ...rest] = process.argv.slice(2);
const CHROME_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'];

async function open(which, w, h) {
  const browser = which === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, channel: 'chrome', args: CHROME_ARGS });
  const touch = +w < 600;
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: touch ? 3 : 1, hasTouch: touch, isMobile: touch && which !== 'webkit' ? true : undefined });
  const page = await ctx.newPage();
  const log = { errors: [], bad: [], console: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror ' + String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') log.errors.push('console ' + m.text().slice(0, 300));
    else if (/intro/i.test(m.text())) log.console.push(m.text().slice(0, 200));
  });
  page.on('requestfailed', (r) => log.bad.push(r.url().replace(/^.*?\/\/[^/]+/, '') + ' ' + (r.failure()?.errorText || '')));
  page.on('response', (r) => {
    if (r.status() >= 400) log.bad.push(r.status() + ' ' + r.url().replace(/^.*?\/\/[^/]+/, ''));
  });
  return { browser, page, log };
}

if (mode === 'first') {
  const [w = '1280', h = '720'] = rest;
  const { browser, page, log } = await open('chrome', w, h);
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__proof?.ready === true, null, { timeout: 90000 });
  // (two frames drawn after it is ready: the first frame the game shows)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const box = await page.locator('#view').boundingBox();
  await page.screenshot({ path: out, clip: box });
  const st = await page.evaluate(() => ({ set: window.__proof.set, size: window.__proof.state().size, time: window.__proof.state().time }));
  console.log(JSON.stringify({ out, box, ...st, ...log }));
  await browser.close();
} else if (mode === 'title') {
  // the black and the name, as the page draws them, a moment after it starts
  const [which = 'chrome', w = '1280', h = '720', ms = '1000'] = rest;
  const { browser, page, log } = await open(which, w, h);
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__intro?.title?.style.opacity === '1', null, { timeout: 30000 });
  await page.waitForTimeout(+ms);
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ out, intro: await page.evaluate(() => window.__intro.state()), ...log }));
  await browser.close();
} else if (mode === 'handoff') {
  // the clip's last frame as the browser shows it, held (?introhold), then the live room the moment after
  const [which = 'chrome', w = '1280', h = '720'] = rest;
  mkdirSync(out, { recursive: true });
  const { browser, page, log } = await open(which, w, h);
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__intro?.state().held === true && typeof window.__intro.release === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(300);
  const box = await page.locator('#view').boundingBox();
  await page.screenshot({ path: `${out}/${which}-${w}x${h}-clip-last.png`, clip: box });
  const st = await page.evaluate(() => window.__intro.state());
  await page.evaluate(() => window.__intro.release());
  await page.waitForFunction(() => window.__intro.state().done === true, null, { timeout: 10000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: `${out}/${which}-${w}x${h}-game-live.png`, clip: box });
  const game = await page.evaluate(() => ({ time: window.__proof?.state().time, set: window.__proof?.set }));
  console.log(JSON.stringify({ which, box, intro: st, game, ...log }));
  await browser.close();
} else if (mode === 'sound') {
  // the intro's sound as numbers: every AudioContext's output passes an analyser (added before the page's scripts
  // run), read every 40 ms against the clip's own time. Muted at the speakers all the same (--mute-audio).
  const [which = 'chrome', w = '1280', h = '720'] = rest;
  const { browser, page, log } = await open(which, w, h);
  await page.addInitScript(() => {
    const desc = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
    const taps = new WeakMap();
    window.__taps = [];
    Object.defineProperty(BaseAudioContext.prototype, 'destination', {
      configurable: true,
      get() {
        const real = desc.get.call(this);
        if (this instanceof OfflineAudioContext) return real;
        if (!taps.has(this)) {
          const a = new AnalyserNode(this, { fftSize: 2048 });
          a.connect(real);
          taps.set(this, a);
          window.__taps.push(a);
        }
        return taps.get(this);
      },
    });
  });
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__intro?.state().playing === true, null, { timeout: 30000 });
  const rows = await page.evaluate(
    () =>
      new Promise((done) => {
        const rows = [];
        const buf = new Float32Array(2048);
        const read = () => {
          const st = window.__intro.state();
          let sum = 0;
          for (const a of window.__taps) {
            a.getFloatTimeDomainData(buf);
            for (const x of buf) sum += x * x;
          }
          rows.push([+st.t.toFixed(3), +(10 * Math.log10(sum / buf.length + 1e-12)).toFixed(1)]);
          if (st.held || st.done) return done(rows);
          setTimeout(read, 40);
        };
        read();
      }),
  );
  const st = await page.evaluate(() => window.__intro.state());
  // the beats: mean level (dB) in each window of the clip
  const span = (a, b) => {
    const r = rows.filter(([t]) => t >= a && t < b);
    return r.length ? +(r.reduce((s, [, d]) => s + d, 0) / r.length).toFixed(1) : null;
  };
  const m = st.marks || {};
  const peak = (a, b) => Math.max(...rows.filter(([t]) => t >= a && t < b).map(([, d]) => d));
  const beats = {
    hall_start: span(0.2, 1.0),
    before_dip: span(m.dip - 0.8, m.dip),
    dip: span(m.dip + 0.05, m.gone - 0.02),
    thump_peak: peak(m.gone, m.gone + 0.3),
    after: span(m.gone + 1.2, m.hush - 0.4),
    hush: span(m.hush + 0.05, (st.length || 10) - 0.05),
  };
  writeFileSync(out, JSON.stringify({ which, marks: m, beats, rows }, null, 0));
  console.log(JSON.stringify({ which, sound: st.sound, marks: m, beats, samples: rows.length, ...log }));
  await browser.close();
} else if (mode === 'play') {
  const [which = 'chrome', w = '1440', h = '900', skip = 'none'] = rest;
  mkdirSync(out, { recursive: true });
  const tag = `${which}-${w}x${h}-${skip}`;
  const { browser, page, log } = await open(which, w, h);
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  // the intro has started: its video is playing
  await page.waitForFunction(() => window.__intro?.state().playing === true, null, { timeout: 30000 }).catch(() => log.errors.push('intro did not start playing in 30 s'));
  const started = await page.evaluate(() => window.__intro?.state());
  const stills = [];
  const snap = async (name) => {
    const p = `${out}/${tag}-${name}.png`;
    await page.screenshot({ path: p });
    stills.push(p);
  };
  await page.waitForTimeout(1500);
  await snap('a-1.5s');
  const mid = await page.evaluate(() => window.__intro?.state());
  if (skip === 'tap') {
    if (+w < 600) await page.touchscreen.tap(+w / 2, +h / 2);
    else await page.mouse.click(+w / 2, +h / 2);
  } else if (skip === 'key') await page.keyboard.press('Escape');
  else {
    await page.waitForTimeout(4000);
    await snap('b-5.5s');
  }
  // the hand-off: the intro says it is done, and its layer is gone
  const handed = await page
    .waitForFunction(() => window.__intro?.state().done === true, null, { timeout: 30000 })
    .then(() => true)
    .catch(() => false);
  const tHand = (Date.now() - t0) / 1000;
  await page.waitForTimeout(800);
  await snap('c-after');
  const after = await page.evaluate(() => ({ intro: window.__intro?.state(), layer: !!document.getElementById('intro'), loading: document.getElementById('app')?.dataset.loading, begun: document.getElementById('app')?.dataset.begun, door: getComputedStyle(document.getElementById('door')).opacity, ready: window.__proof?.ready === true, failed: document.getElementById('failed')?.hidden === false ? document.getElementById('failed').textContent : null }));
  const rep = { which, size: `${w}x${h}`, skip, started, mid, handed, tHand, after, stills, ...log };
  writeFileSync(`${out}/${tag}.json`, JSON.stringify(rep, null, 1));
  console.log(JSON.stringify({ tag, handed, tHand, playing: started?.playing, skipped: after.intro?.skipped, endedAt: after.intro?.endedAt, layer: after.layer, ready: after.ready, begun: after.begun, door: after.door, sound: after.intro?.sound, errors: log.errors.length, bad: log.bad.length, errs: log.errors.slice(0, 4), bads: log.bad.slice(0, 4) }));
  await browser.close();
}
