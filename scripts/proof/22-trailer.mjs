// Step 22 of the proof: a trailer of the living room, taken from the page itself, frame by frame, with the
// page's own sound.
//
//   node scripts/proof/22-trailer.mjs draft    [wide|tall]   no pictures: the shot list is played and its timeline printed (seconds)
//   node scripts/proof/22-trailer.mjs selftest [wide|tall]   proves that the picture taken of frame n is frame n (see below)
//   node scripts/proof/22-trailer.mjs rough    [wide|tall|both]   assets-src/proof/trailer/rough-<time>[-vertical].mp4
//   node scripts/proof/22-trailer.mjs final    [wide|tall|both]   assets-src/proof/trailer/scary-scary-game-trailer-1080p.mp4, -vertical.mp4
//   node scripts/proof/22-trailer.mjs again <rough|final> [wide|tall]   cuts and masters the last take again, without taking it again
//
// How (nothing is recorded off a screen; no window is opened; nothing goes to a loudspeaker):
//
//   1  proof/ is copied (rsync) to assets-src/proof/trailer/work/site and served from there: the page being
//      filmed does not change under the camera while other work goes on in proof/.
//   2  It is opened in real Chrome without a window. Before its own scripts run, 22-trailer-page.js takes its
//      clocks: the page moves a sixtieth of a second when the rig says so and not otherwise, its chance is a
//      seeded sequence, its CSS transitions are set to the rig's time. So a take is the same every time, and no
//      frame can be dropped or late: a frame takes as long as it takes.
//   3  The shot list (22-trailer-shots.mjs) is played: what is pressed, what is waited for (a state of the page,
//      never a number of frames), which stretches are kept. Each kept frame is a picture of the whole page
//      (Chrome's own, over the debugging protocol), piped to ffmpeg as it is taken, without loss.
//   4  The page's sound is the page's own graph (proof/sound.js, proof/tv.js) started into an
//      OfflineAudioContext that is let run one frame's length between two steps of the page. Whatever the page
//      starts, it starts where the picture has it.
//   5  The cut: the kept stretches end to end, the two cards (drawn here as small pages, system fonts), the
//      sound cut at the same places with a short cross-fade, one master (a gain and a limiter), H.264 and AAC.
//   6  The check: what ffprobe says of the file, its loudness (ebur128, astats), a contact sheet every half
//      second, every frame at each cut and through the scare: docs/proof/trailer/<name>/.
//
// Needs: Chrome, ffmpeg and ffprobe, rsync. One browser, and only while a take is made.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { CARDS, MASTER, SHOTS } from './22-trailer-shots.mjs';

const [MODE = 'rough', ...REST] = process.argv.slice(2);
const AGAIN = MODE === 'again';
const CUT = AGAIN ? REST.shift() ?? 'rough' : MODE;
const WHICH = REST[0] ?? 'wide';
const FPS = 60;
const RATE = 48000;
const SPF = RATE / FPS;
const OUT = 'assets-src/proof/trailer';
const WORK = `${OUT}/work`;
const SITE = `${WORK}/site`;
// What is filmed: the checked copy of the page (proof-checked/, the one published) where there is one, or proof/ (RIG_FROM=proof).
const FROM = process.env.RIG_FROM ?? (existsSync('proof-checked/index.html') ? 'proof-checked' : 'proof');
const FORMATS = {
  // (a laptop's window, 1280 by 720 points at one and a half pixels a point: the pads and the lines are half as
  // large again as on a 1920-point page, and can be read on a phone; the room's canvas is 1920 by 1080 either way)
  wide: { w: 1920, h: 1080, viewport: { width: 1280, height: 720 }, scale: 1.5, touch: false, suffix: '' },
  // (a large phone held upright: 432 by 768 points at two and a half pixels a point)
  tall: { w: 1080, h: 1920, viewport: { width: 432, height: 768 }, scale: 2.5, touch: true, suffix: '-vertical' },
};
const formats = WHICH === 'both' ? ['wide', 'tall'] : [WHICH];
for (const f of formats) if (!FORMATS[f]) throw new Error(`no such format: ${f}`);
mkdirSync(WORK, { recursive: true });

const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
// (the measuring filters write to stderr, which execFileSync gives only when it fails: ffmpeg goes through spawn)
const run = (cmd, args) =>
  new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', rej);
    p.on('close', (code) => (code === 0 ? res({ out, err }) : rej(new Error(`${cmd} ${args.join(' ').slice(0, 600)}\n${err.slice(-3000)}`))));
  });
const ff = (args) => run('ffmpeg', ['-hide_banner', '-nostats', '-y', ...args]);
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};
const r2 = (v) => Math.round(v * 100) / 100;

// ------------------------------------------------------------------ 1: the page, copied and served
/** What state of proof/ the copy is: a short mark of every file's name, size and time, and the newest of them. */
function fingerprint(dir) {
  const h = createHash('sha1');
  let newest = 0;
  let files = 0;
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const f = join(d, name);
      const s = statSync(f);
      if (s.isDirectory()) walk(f);
      else {
        files++;
        newest = Math.max(newest, s.mtimeMs);
        h.update(`${f.slice(dir.length)}:${s.size}:${Math.round(s.mtimeMs)}\n`);
      }
    }
  };
  walk(dir);
  return { mark: h.digest('hex').slice(0, 12), files, newest: new Date(newest).toISOString() };
}
function copySite() {
  sh('rsync', ['-a', '--delete', `${FROM}/`, `${SITE}/`]);
  return { from: FROM, ...fingerprint(SITE) };
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
/** The copy, served; and one more door: the page hands its rendered sound in at POST /__rig/sound. */
function serve() {
  const root = resolve(SITE);
  const state = { soundTo: null };
  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/__rig/sound') {
        if (!state.soundTo) throw new Error('nowhere to put it');
        const to = createWriteStream(state.soundTo);
        req.pipe(to);
        to.on('finish', () => res.writeHead(200).end('ok'));
        to.on('error', () => res.writeHead(500).end('no'));
        return;
      }
      const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      let file = join(root, p);
      if (!file.startsWith(root)) throw new Error('outside');
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(await readFile(file));
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((res) => server.listen(0, '127.0.0.1', () => res({ server, state, port: server.address().port })));
}
const launch = () => chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb', '--hide-scrollbars'] });

// ------------------------------------------------------------------ 2, 3, 4: a take
/** What of a frame's state is worth a line in the timeline when it changes. */
const WATCH = ['phase', 'lampOn', 'lampBroken', 'ghost', 'jo', 'joThen', 'joFright', 'outside', 'frontOn', 'scaring', 'caption'];

/**
 * Plays a shot list in the page and keeps what it says to keep.
 * `pictures`: false for a draft (the timeline only).
 */
async function take(browser, site, format, list, { pictures = true, dir } = {}) {
  const F = FORMATS[format];
  const spec = { ...list, ...(list[format] ?? {}) };
  const context = await browser.newContext({ viewport: F.viewport, deviceScaleFactor: F.scale, hasTouch: F.touch, isMobile: F.touch, colorScheme: 'dark' });
  await context.addInitScript({ content: readFileSync(new URL('./22-trailer-page.js', import.meta.url), 'utf8') });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  // The screen, said once more over the protocol itself. With only the context's own setting, a picture taken over
  // the protocol comes in points and not in pixels (and, asked for pixels by a clip's scale, leaves the page at
  // one pixel a point afterwards). Said this way the picture is the screen's pixels, and the take stops if the
  // room's canvas or the screen's scale ever changes under it.
  const screen = { ...F.viewport, deviceScaleFactor: F.scale, mobile: F.touch, screenWidth: F.viewport.width, screenHeight: F.viewport.height };
  if (F.scale !== 1) await cdp.send('Emulation.setDeviceMetricsOverride', screen);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page: ${String(e).slice(0, 400)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 400)}`);
  });
  page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
  const query = new URLSearchParams({ set: 'full', keep: '', ...(spec.url ?? {}), ...Object.fromEntries(new URLSearchParams(process.env.RIG_URL ?? '')) }).toString().replace(/=(&|$)/g, '$1');
  const url = `http://127.0.0.1:${site.port}/?${query}`;
  await page.goto(url);
  // (not waitForFunction: no frame of the page runs while it loads, and that waits on frames)
  for (let i = 0; ; i++) {
    const s = await page.evaluate(() => ({ ready: !!window.__proof?.ready, failed: document.getElementById('failed')?.hidden === false ? document.getElementById('failed').textContent : '' }));
    if (s.failed) throw new Error(`the page says: ${s.failed}`);
    if (s.ready) break;
    if (i > 900) throw new Error('the page was not ready after 90 seconds');
    await new Promise((r) => setTimeout(r, 100));
  }
  const taken = await page.evaluate((o) => window.__rig.take(o), { seed: spec.seed ?? 1, tv: spec.tv ?? 0 });
  const sound = await page.evaluate((s) => window.__rig.soundBegin(s), spec.most ?? 150);
  if (!sound.tv) errors.push('the television has no sound');
  if (!sound.rendering) errors.push('the page is not rendering its sound');
  await page.evaluate(() => window.__proof.begin());
  if (spec.css) await page.addStyleTag({ content: spec.css });

  let writer = null;
  const videoFile = `${dir}/take.mkv`;
  if (pictures) {
    writer = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', 'pipe:0', '-c:v', 'libx264rgb', '-preset', 'ultrafast', '-qp', '0', '-g', '30', videoFile], { stdio: ['pipe', 'ignore', 'pipe'] });
    writer.err = '';
    writer.stderr.on('data', (d) => (writer.err += d));
    writer.done = new Promise((res) => writer.on('close', res));
  }
  const write = (buf) => new Promise((res, rej) => (writer.stdin.write(buf, (e) => (e ? rej(e) : res()))));

  const segments = [];
  const timeline = [];
  const marks = {};
  const got = {};
  let keeping = null;
  let growing = false;
  let n = 0;
  let last = null;
  const began = Date.now();
  const note = (what) => {
    timeline.push({ frame: n, t: r2(n / FPS), kept: keeping ? segments.reduce((a, s) => a + (s.to ?? n) - s.from, 0) : null, what });
    console.log(`  ${(n / FPS).toFixed(2).padStart(7)}  ${keeping ? `[${keeping.name}]`.padEnd(12) : ''.padEnd(12)} ${what}`);
  };
  /** One frame of the page; kept, if a stretch is being kept. */
  const frame = async () => {
    const s = await page.evaluate((k) => window.__rig.frame(k), n);
    if (keeping && pictures) {
      // (the protocol's own picture of the page, in the screen's pixels: see `screen` above)
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
      const png = Buffer.from(data, 'base64');
      if (png.readUInt32BE(16) !== F.w || png.readUInt32BE(20) !== F.h) throw new Error(`the picture of the page is ${png.readUInt32BE(16)} by ${png.readUInt32BE(20)}, not ${F.w} by ${F.h}`);
      await write(png);
    }
    if (last) {
      for (const k of WATCH) if (s[k] !== last[k]) note(`${k}: ${JSON.stringify(s[k])}`);
      if (s.jumps !== last.jumps) note(`she jumps (${s.jumps}) to ${s.her.x}, ${s.her.z}${s.outside ? `, ${s.out} m out` : ''}`);
    }
    if (last && ((s.canvas !== last.canvas && !growing) || s.dpr !== F.scale)) throw new Error(`the room's canvas or the screen changed under the take at frame ${n}: ${last.canvas} then ${s.canvas}, ${s.dpr} pixels a point`);
    if (s.errors || errors.length) throw new Error(`the page failed at frame ${n}: ${[...errors, ...(await page.evaluate(() => window.__rig.errors))].join(' | ')}`);
    last = s;
    n++;
    if (n / FPS > (spec.most ?? 150) - 8) throw new Error(`the take is longer than it may be (${spec.most ?? 150} s less the tail)`);
    return s;
  };
  const stop = () => {
    if (keeping) keeping.to = n;
    keeping = null;
  };
  try {
    for (const step of spec.steps) {
      if (step.only && step.only !== format) continue;
      if (step.keep !== undefined) {
        stop();
        keeping = { name: step.keep, from: n, to: null, ...step };
        delete keeping.keep;
        segments.push(keeping);
        note(`keep: ${step.keep}`);
      }
      if (step.drop) {
        stop();
        note('drop');
      }
      // (a step that lets the room's canvas change size from here on: the upright film's room growing to fill it)
      if (step.grow) growing = true;
      if (step.mark) {
        marks[step.mark] = n;
        note(`mark: ${step.mark}`);
      }
      if (step.css !== undefined) await page.evaluate((css) => {
        let el = document.getElementById('rig-style');
        if (!el) document.head.append((el = Object.assign(document.createElement('style'), { id: 'rig-style' })));
        el.textContent = css;
      }, step.css);
      if (step.press) {
        await page.evaluate((id) => window.__proof.press(id), step.press);
        note(`press: ${step.press}`);
      }
      if (step.place) await page.evaluate((to) => window.__proof.her.place(to), step.place);
      if (step.tapFloor || step.tapOut !== undefined) {
        // (a tap as a visitor's: a click on the room's picture, which the page's own handler takes)
        await page.evaluate(({ at, out }) => {
          const c = document.getElementById('view');
          const b = c.getBoundingClientRect();
          const [u, v] = at ? window.__proof.her.onScreen([at[0], 0, at[1]]) : [out, 0];
          const y = at ? b.top + v * b.height : Math.min(b.bottom - 5, innerHeight - 5);
          c.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: b.left + u * b.width, clientY: y }));
        }, { at: step.tapFloor ?? null, out: step.tapOut ?? 0.5 });
        note(step.tapFloor ? `tap the floor at ${step.tapFloor.join(', ')}` : `tap below the floor (${step.tapOut})`);
      }
      if (step.do) {
        // (anything else, done in the page; `into`: its answer is kept under that name)
        const answer = await page.evaluate(step.do, step.with ?? null);
        if (step.into) got[step.into] = answer;
      }
      if (step.hold) for (let i = Math.round(step.hold * FPS); i > 0; i--) await frame();
      if (step.until) {
        const most = Math.round((step.most ?? 20) * FPS);
        let i = 0;
        // (the state as it is before any frame of this wait: a thing may be so already)
        let s = last ?? (await frame());
        while (!step.until(s, { marks, n, FPS })) {
          if (i++ >= most) throw new Error(`never, in ${step.most ?? 20} s: ${step.say ?? step.until.toString()}\n  the page then: ${JSON.stringify(s)}`);
          s = await frame();
        }
        if (step.say) note(`now: ${step.say}`);
      }
    }
    stop();
  } finally {
    if (writer) {
      writer.stdin.end();
      await writer.done;
      if (writer.err.trim()) console.log(`  ffmpeg, taking: ${writer.err.trim().slice(0, 500)}`);
    }
  }
  const soundFile = `${dir}/take.f32`;
  site.state.soundTo = soundFile;
  const rendered = await page.evaluate(([frames, tail, to]) => window.__rig.soundEnd(frames, tail, to), [n, spec.tail ?? 8, '/__rig/sound']);
  site.state.soundTo = null;
  const more = await page.evaluate(() => window.__rig.errors);
  await context.close();
  if (more.length || errors.length) throw new Error(`the page failed: ${[...errors, ...more].join(' | ')}`);
  const kept = segments.reduce((a, s) => a + s.to - s.from, 0);
  const spent = (Date.now() - began) / 1000;
  console.log(`  ${n} frames of the page (${(n / FPS).toFixed(1)} s), ${kept} kept (${(kept / FPS).toFixed(1)} s), in ${spent.toFixed(0)} s; sound ${rendered.seconds.toFixed(1)} s, peak ${(20 * Math.log10(rendered.peak || 1e-9)).toFixed(1)} dBFS, ${rendered.over} samples over full`);
  const { log, ...soundFacts } = rendered;
  const result = { format, url: url.replace(/:\d+\//, ':PORT/'), taken, frames: n, kept, spent: r2(spent), segments, marks, timeline, sound: { ...sound, ...soundFacts, file: soundFile, started: log.filter((e) => e.call !== 'fade').map((e) => ({ t: r2(e.t), what: e.call === 'play' ? e.name : e.call, gain: e.gain === undefined ? undefined : r2(e.gain) })) }, video: pictures ? videoFile : null, got };
  writeFileSync(`${dir}/take.json`, JSON.stringify({ ...result, got: undefined }, (k, v) => (typeof v === 'function' ? undefined : v), 1));
  return result;
}

// ------------------------------------------------------------------ 5: the cards, the cut, the master
const CARD_CSS = (F) => `
  html, body { margin: 0; height: 100%; background: #05070c; }
  body { display: grid; place-items: center; font-family: ui-rounded, 'Arial Rounded MT Bold', 'Trebuchet MS', system-ui, sans-serif; color: #f3ead6; text-align: center; -webkit-font-smoothing: antialiased; }
  main { width: 88vw; display: grid; gap: ${F.w > F.h ? 3.6 : 3.2}vmin; justify-items: center; }
  .tag { font-size: ${F.w > F.h ? 4 : 5.4}vmin; font-weight: 800; letter-spacing: 0.22em; text-transform: uppercase; color: #05070c; background: #f6c46a; padding: 0.35em 0.9em 0.3em 1.1em; border-radius: 99em; }
  h1 { margin: 0; font-size: ${F.w > F.h ? 13.5 : 13.5}vmin; line-height: 1.06; font-weight: 800; letter-spacing: -0.005em; text-wrap: balance; }
  h1.name { font-style: italic; font-size: ${F.w > F.h ? 15 : 15.5}vmin; }
  p { margin: 0; font-size: ${F.w > F.h ? 6.3 : 7.2}vmin; line-height: 1.22; font-weight: 700; color: #f3ead6; text-wrap: balance; }
  p.small { font-size: ${F.w > F.h ? 4.4 : 5.4}vmin; letter-spacing: 0.08em; text-transform: uppercase; color: #cfc9e6; }
`;
/** The two cards, each a small page of its own, taken as a picture at the film's size. */
async function cards(browser, format, dir) {
  const F = FORMATS[format];
  const context = await browser.newContext({ viewport: { width: F.w, height: F.h }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const files = {};
  for (const [name, card] of Object.entries(CARDS)) {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${CARD_CSS(F)}</style><main>${card.html}</main>`);
    files[name] = `${dir}/card-${name}.png`;
    await page.screenshot({ path: files[name] });
  }
  await context.close();
  return files;
}

/** Two bytes at a time is not enough to cut and add up in: the take's sound as floats, left and right by turns. */
const readSound = (file) => {
  const b = readFileSync(file);
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4));
};
function wav(file, f32) {
  const head = Buffer.alloc(44);
  const bytes = f32.length * 4;
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + bytes, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20); // 32-bit float
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 8, 28);
  head.writeUInt16LE(8, 32);
  head.writeUInt16LE(32, 34);
  head.write('data', 36);
  head.writeUInt32LE(bytes, 40);
  writeFileSync(file, Buffer.concat([head, Buffer.from(f32.buffer, f32.byteOffset, bytes)]));
}
/**
 * The film's plan: what is on the screen from which frame to which, and which stretch of the take's sound goes
 * under it. Stretches that follow one another in the page's time without a gap are one stretch of sound.
 */
function plan(T) {
  const open = Math.round(CARDS.warning.seconds * FPS);
  const close = Math.round(CARDS.end.seconds * FPS);
  const parts = [];
  let at = open;
  for (const s of T.segments) {
    parts.push({ name: s.name, at, from: s.from, to: s.to, fadeIn: s.fadeIn ?? 0, fadeOut: s.fadeOut ?? 0, sound: s.sound ?? {} });
    at += s.to - s.from;
  }
  const runs = [];
  for (const p of parts) {
    const was = runs.at(-1);
    if (was && was.to === p.from) {
      was.to = p.to;
      was.sound = { ...was.sound, after: p.sound.after, ring: p.sound.ring, ringFade: p.sound.ringFade };
    } else runs.push({ at: p.at, from: p.from, to: p.to, sound: { ...p.sound } });
  }
  return { open, close, parts, runs, frames: at + close, cuts: runs.slice(1).map((r) => r.at) };
}
/**
 * The sound, cut as the picture is. Each run of the take comes in over a short cross-fade centred on its cut
 * (`sound.before`, seconds: it starts that much before its picture, for a sound that leads the picture in) and
 * goes out the same way (`sound.ring`: it goes on that long after its picture, and fades over `ringFade`).
 */
function cutSound(T, P) {
  const src = readSound(T.sound.file);
  const total = P.frames * SPF;
  const out = new Float32Array(total * 2);
  const X = Math.round((MASTER.cross ?? 0.06) * RATE);
  P.runs.forEach((r, i) => {
    const first = i === 0;
    const final = i === P.runs.length - 1;
    const a = r.at * SPF;
    const b = a + (r.to - r.from) * SPF;
    const lead = Math.round((r.sound.before ?? (first ? 1.2 : 0)) * RATE);
    const ring = Math.round((r.sound.ring ?? (final ? 3 : 0)) * RATE);
    const ringFade = Math.round((r.sound.ringFade ?? 1.2) * RATE);
    // in: from nothing at a - lead - X/2 to full at a + X/2; out: full until b + ring - ringFade, nothing at b + ring + X/2
    const in0 = a - lead - X / 2;
    const in1 = a + X / 2;
    const out0 = ring ? b + ring - ringFade : b - X / 2;
    const out1 = ring ? b + ring : b + X / 2;
    const shift = r.from * SPF - a;
    for (let k = Math.max(0, Math.floor(in0)); k < Math.min(total, Math.ceil(out1)); k++) {
      const j = k + shift;
      if (j < 0 || j * 2 + 1 >= src.length) continue;
      let g = 1;
      if (k < in1) g *= Math.sin((Math.PI / 2) * Math.max(0, (k - in0) / (in1 - in0)));
      if (k > out0) g *= Math.cos((Math.PI / 2) * Math.min(1, (k - out0) / (out1 - out0)));
      out[2 * k] += src[2 * j] * g;
      out[2 * k + 1] += src[2 * j + 1] * g;
    }
  });
  return out;
}
/** Loudness of a sound file as ffmpeg's ebur128 has it: the whole (LUFS), its true peak, and the three-second loudness along it. */
async function loudness(file) {
  const { err } = await ff(['-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=info', '-f', 'null', '-']);
  const series = [...err.matchAll(/t:\s*([\d.]+)\s+TARGET.*?M:\s*(-?[\d.]+|-?inf|nan)\s+S:\s*(-?[\d.]+|-?inf|nan)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
  const sum = err.slice(err.lastIndexOf('Summary:'));
  const num = (re) => Number((sum.match(re) ?? [])[1]);
  return { integrated: num(/I:\s*(-?[\d.]+) LUFS/), range: num(/LRA:\s*(-?[\d.]+) LU/), truePeak: num(/Peak:\s*(-?[\d.]+) dBFS/), series };
}
async function levels(file) {
  const { err } = await ff(['-i', file, '-map', '0:a:0', '-af', 'astats=measure_perchannel=none', '-f', 'null', '-']);
  const num = (name) => Number((err.match(new RegExp(`${name}:\\s*(-?[\\d.e+-]+|-?inf)`)) ?? [])[1]);
  return { peak: num('Peak level dB'), rms: num('RMS level dB'), max: num('Max level'), min: num('Min level'), samples: num('Number of samples'), flat: num('Flat factor'), peakCount: num('Peak count') };
}
/** One master for the whole film: a gain, then a limiter under full scale; the gain found so that the whole is as loud as asked. */
async function master(pre, dir) {
  const out = `${dir}/master.wav`;
  let gain = MASTER.gain ?? 0;
  let got = null;
  const tries = [];
  const want = MASTER.lufs ?? -14;
  for (let i = 0; i < 7; i++) {
    await ff(['-i', pre, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${(10 ** ((MASTER.ceiling ?? -1.2) / 20)).toFixed(4)}:attack=${MASTER.attack ?? 3}:release=${MASTER.release ?? 60}:level=false:asc=true,aresample=${RATE}`, '-c:a', 'pcm_s24le', out]);
    got = await loudness(out);
    tries.push({ gain: r2(gain), integrated: got.integrated, truePeak: got.truePeak });
    if (MASTER.gain !== undefined || Math.abs(got.integrated - want) < 0.15) break;
    gain += (want - got.integrated) * (i < 2 ? 1 : 0.8);
    if (gain > (MASTER.mostGain ?? 30)) {
      gain = MASTER.mostGain ?? 30;
      MASTER.gain = gain;
    }
  }
  // how much the limiter had to hold down: the share of samples that the gain alone puts over the ceiling, and by how much at most
  const src = readSound(pre);
  const k = 10 ** (gain / 20);
  const top = 10 ** ((MASTER.ceiling ?? -1.2) / 20);
  let overCeiling = 0;
  let most = 0;
  for (let i = 44 / 4; i < src.length; i++) {
    const v = Math.abs(src[i]) * k;
    if (v > top) overCeiling++;
    if (v > most) most = v;
  }
  return { file: out, gain: r2(gain), tries, limiter: { ceilingDBFS: MASTER.ceiling ?? -1.2, shareOfSamplesHeldDown: Math.round((overCeiling / src.length) * 1e5) / 1e5, mostHeldDownDB: r2(Math.max(0, 20 * Math.log10(most / top))) } };
}

/** The film: cards, the kept stretches, the mastered sound; H.264 high, yuv420p, BT.709, AAC, the index at the front. */
async function film(T, format, dir, to) {
  const F = FORMATS[format];
  const P = plan(T);
  const pre = `${dir}/premaster.wav`;
  wav(pre, cutSound(T, P));
  const before = { loudness: await loudness(pre), levels: await levels(pre) };
  const M = await master(pre, dir);
  // the picture: fades inside the take are by frame number, each only where it applies
  const fades = [];
  for (const p of P.parts) {
    const a = p.at - P.open;
    const b = a + (p.to - p.from);
    if (p.fadeIn) fades.push(`fade=t=in:s=${a}:n=${Math.round(p.fadeIn * FPS)}:enable='between(n,${a},${a + Math.round(p.fadeIn * FPS) - 1})'`);
    if (p.fadeOut) fades.push(`fade=t=out:s=${b - Math.round(p.fadeOut * FPS)}:n=${Math.round(p.fadeOut * FPS)}:enable='between(n,${b - Math.round(p.fadeOut * FPS)},${b - 1})'`);
  }
  const W = CARDS.warning;
  const E = CARDS.end;
  const graph = [
    `[0:v]format=gbrp,fade=t=in:st=0:d=${W.fadeIn ?? 0.25},fade=t=out:st=${W.seconds - (W.fadeOut ?? 0.4)}:d=${W.fadeOut ?? 0.4},setsar=1[a]`,
    `[1:v]format=gbrp${fades.length ? `,${fades.join(',')}` : ''},setsar=1[b]`,
    `[2:v]format=gbrp,fade=t=in:st=0:d=${E.fadeIn ?? 0.5},fade=t=out:st=${E.seconds - (E.fadeOut ?? 0.5)}:d=${E.fadeOut ?? 0.5},setsar=1[c]`,
    `[a][b][c]concat=n=3:v=1:a=0,scale=${F.w}:${F.h}:in_range=pc:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int+full_chroma_inp+bicubic,format=yuv420p[v]`,
  ].join(';');
  const inputs = ['-loop', '1', '-framerate', String(FPS), '-t', String(W.seconds), '-i', T.cards.warning, '-i', T.video, '-loop', '1', '-framerate', String(FPS), '-t', String(E.seconds), '-i', T.cards.end, '-i', M.file];
  const video = ['-map', '[v]', '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.2', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-b:v', MASTER.video ?? '12M', '-maxrate', '18M', '-bufsize', '24M', '-g', String(FPS), '-bf', '2', '-flags', '+cgop', '-r', String(FPS), '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-passlogfile', `${dir}/pass`];
  await ff([...inputs, '-filter_complex', graph, ...video, '-pass', '1', '-an', '-f', 'null', '/dev/null']);
  await ff([...inputs, '-filter_complex', graph, ...video, '-pass', '2', '-map', '3:a', '-c:a', 'aac', '-b:a', '256k', '-ar', String(RATE), '-ac', '2', '-t', String(P.frames / FPS), '-movflags', '+faststart', to]);
  return { plan: P, premaster: before, master: M };
}

// ------------------------------------------------------------------ 6: the check
/** A sheet of frames of the film, `cols` across: the frames numbered in `list` (each as it is in the file). */
async function sheet(file, list, to, { cols = 5, width = 480, quality = 3 } = {}) {
  if (!list.length) return;
  const pick = list.map((n) => `eq(n\\,${n})`).join('+');
  await ff(['-i', file, '-vf', `select='${pick}',scale=${width}:-2,tile=${cols}x${Math.ceil(list.length / cols)}:padding=4:margin=4:color=0x202020`, '-frames:v', '1', '-fps_mode', 'vfr', '-q:v', String(quality), to]);
}
async function check(file, format, T, made, name) {
  const dir = `docs/proof/trailer/${name}`;
  mkdirSync(dir, { recursive: true });
  const F = FORMATS[format];
  const P = made.plan;
  const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])).out);
  const v = probe.streams.find((s) => s.codec_type === 'video');
  const a = probe.streams.find((s) => s.codec_type === 'audio');
  const head = readFileSync(file).subarray(0, 4096);
  const facts = {
    file,
    megabytes: r2(statSync(file).size / 1e6),
    seconds: r2(Number(probe.format.duration)),
    megabitsASecond: r2(Number(probe.format.bit_rate) / 1e6),
    video: { codec: v.codec_name, profile: v.profile, level: v.level, size: `${v.width}x${v.height}`, pixels: v.pix_fmt, rate: v.r_frame_rate, frames: Number(v.nb_frames), megabitsASecond: r2(Number(v.bit_rate) / 1e6), colour: [v.color_range, v.color_space, v.color_primaries, v.color_transfer].join(' ') },
    sound: { codec: a.codec_name, profile: a.profile, rate: Number(a.sample_rate), channels: a.channels, kilobitsASecond: Math.round(Number(a.bit_rate) / 1000) },
    indexAtTheFront: head.indexOf('moov') > 0 && head.indexOf('moov') < (head.indexOf('mdat') < 0 ? 1e9 : head.indexOf('mdat')),
  };
  // the sound, as it is in the file (decoded again)
  const L = await loudness(file);
  const lv = await levels(file);
  const at = (frame) => {
    const t = frame / FPS;
    const near = L.series.filter((s) => Math.abs(s[0] - t) < 0.06)[0] ?? L.series.at(-1);
    return near ? near[2] : null;
  };
  const among = (a0, b0) => {
    const xs = L.series.filter((s) => s[0] >= a0 / FPS && s[0] <= b0 / FPS && Number.isFinite(s[1]));
    return xs.length ? { momentaryMost: Math.max(...xs.map((s) => s[1])), shortTermMost: Math.max(...xs.map((s) => s[2]).filter(Number.isFinite)) } : null;
  };
  const sound = {
    integratedLUFS: L.integrated,
    loudnessRangeLU: L.range,
    truePeakDBFS: L.truePeak,
    samplePeakDBFS: lv.peak,
    rmsDBFS: lv.rms,
    largestSample: Math.max(Math.abs(lv.max), Math.abs(lv.min)),
    overFullScale: Math.max(Math.abs(lv.max), Math.abs(lv.min)) > 1,
    master: made.master,
    beforeTheMaster: { integratedLUFS: made.premaster.loudness.integrated, truePeakDBFS: made.premaster.loudness.truePeak, samplePeakDBFS: made.premaster.levels.peak, samplesOverFullInTheTake: T.sound.over },
    byStretch: Object.fromEntries(P.parts.map((p) => [p.name, { from: r2(p.at / FPS), to: r2((p.at + p.to - p.from) / FPS), ...among(p.at, p.at + p.to - p.from) }])),
    shortTermAtTheEndOfTheWarning: at(P.open),
  };
  // the pictures: every half second; every frame about each cut; every frame through the scare
  const sheets = {};
  const half = [];
  for (let n = 0; n < P.frames; n += FPS / 2) half.push(n);
  const per = F.w > F.h ? 20 : 24;
  for (let i = 0; i * per < half.length; i++) {
    const to = `${dir}/sheet-${String(i + 1).padStart(2, '0')}.jpg`;
    await sheet(file, half.slice(i * per, (i + 1) * per), to, { cols: F.w > F.h ? 5 : 8, width: F.w > F.h ? 480 : 300 });
    (sheets.everyHalfSecond ??= []).push(to);
  }
  const cuts = [P.open, ...P.cuts, P.frames - P.close];
  sheets.cuts = [];
  for (const [i, c] of cuts.entries()) {
    const to = `${dir}/cut-${String(i + 1).padStart(2, '0')}-at-${(c / FPS).toFixed(2)}s.jpg`;
    const list = [];
    for (let n = c - 5; n < c + 5; n++) if (n >= 0 && n < P.frames) list.push(n);
    await sheet(file, list, to, { cols: F.w > F.h ? 5 : 10, width: F.w > F.h ? 480 : 240 });
    sheets.cuts.push(to);
  }
  const scare = T.marks.scare;
  if (scare !== undefined) {
    // (where that frame of the take is in the film)
    const part = P.parts.find((p) => scare >= p.from && scare < p.to) ?? P.parts.at(-1);
    const first = Math.max(0, part.at + (scare - part.from) - 12);
    const lastFrame = Math.min(P.frames - 1, P.frames - P.close + 12);
    sheets.scare = [];
    const each = F.w > F.h ? 24 : 30;
    for (let i = 0; first + i * each <= lastFrame; i++) {
      const list = [];
      for (let n = first + i * each; n < Math.min(lastFrame + 1, first + (i + 1) * each); n++) list.push(n);
      const to = `${dir}/scare-${String(i + 1).padStart(2, '0')}-from-${(list[0] / FPS).toFixed(2)}s.jpg`;
      await sheet(file, list, to, { cols: F.w > F.h ? 6 : 10, width: F.w > F.h ? 400 : 240 });
      sheets.scare.push(to);
    }
  }
  const report = { made: new Date().toISOString(), name, format, page: T.site, facts, sound, plan: { frames: P.frames, seconds: r2(P.frames / FPS), parts: P.parts.map((p) => ({ name: p.name, at: r2(p.at / FPS), seconds: r2((p.to - p.from) / FPS), pageFrom: r2(p.from / FPS) })), cutsAt: P.cuts.map((c) => r2(c / FPS)) }, take: { url: T.url, framesOfThePage: T.frames, secondsToTake: T.spent, soundsStarted: T.sound.started, timeline: T.timeline }, sheets };
  writeFileSync(`${dir}/report.json`, JSON.stringify(report, null, 1));
  const asked = { size: `${F.w}x${F.h}`, ok: facts.video.size === `${F.w}x${F.h}` && facts.video.rate === '60/1' && facts.video.codec === 'h264' && facts.video.profile === 'High' && facts.video.pixels === 'yuv420p' && facts.sound.codec === 'aac' && facts.sound.rate === RATE && facts.sound.channels === 2 && facts.indexAtTheFront && facts.seconds <= 140 && facts.megabytes <= 512 && !sound.overFullScale };
  console.log(`  ${file}`);
  console.log(`    ${facts.seconds} s, ${facts.megabytes} MB, ${facts.megabitsASecond} Mbit/s; ${facts.video.codec} ${facts.video.profile} ${facts.video.size} ${facts.video.pixels} ${facts.video.rate}; ${facts.sound.codec} ${facts.sound.rate} Hz ${facts.sound.channels} ch; index at the front: ${facts.indexAtTheFront}`);
  console.log(`    sound: ${sound.integratedLUFS} LUFS, range ${sound.loudnessRangeLU} LU, true peak ${sound.truePeakDBFS} dBFS, sample peak ${sound.samplePeakDBFS} dBFS, gain ${made.master.gain} dB; before the master ${sound.beforeTheMaster.integratedLUFS} LUFS, peak ${sound.beforeTheMaster.samplePeakDBFS} dBFS`);
  console.log(`    as asked: ${asked.ok}; sheets in ${dir}/`);
  return report;
}

/**
 * The copy for a messenger (Telegram takes 50 MB): the same film at 30 frames a second, the picture encoded again
 * (H.264 high, two passes at 8 Mbit/s), the sound copied as it is (so its loudness is the film's). Checked again.
 */
async function telegram(file, name, format) {
  const F = FORMATS[format];
  const to = file.replace(/\.mp4$/, '-telegram.mp4');
  const dir = `docs/proof/trailer/${name}`;
  const log = `${WORK}/${format}/telegram-pass`;
  const video = ['-i', file, '-map', '0:v', '-vf', 'fps=30', '-c:v', 'libx264', '-profile:v', 'high', '-level:v', '4.2', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-b:v', '8M', '-maxrate', '10M', '-bufsize', '16M', '-g', '30', '-bf', '2', '-flags', '+cgop', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-passlogfile', log];
  await ff([...video, '-pass', '1', '-an', '-f', 'mp4', '/dev/null']);
  await ff([...video, '-pass', '2', '-map', '0:a', '-c:a', 'copy', '-movflags', '+faststart', to]);
  const probe = JSON.parse((await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', to])).out);
  const v = probe.streams.find((s) => s.codec_type === 'video');
  const a = probe.streams.find((s) => s.codec_type === 'audio');
  const head = readFileSync(to).subarray(0, 4096);
  const L = await loudness(to);
  const lv = await levels(to);
  const facts = {
    file: to,
    megabytes: r2(statSync(to).size / 1e6),
    seconds: r2(Number(probe.format.duration)),
    video: { codec: v.codec_name, profile: v.profile, size: `${v.width}x${v.height}`, pixels: v.pix_fmt, rate: v.r_frame_rate, frames: Number(v.nb_frames), megabitsASecond: r2(Number(v.bit_rate) / 1e6) },
    sound: { codec: a.codec_name, rate: Number(a.sample_rate), channels: a.channels, kilobitsASecond: Math.round(Number(a.bit_rate) / 1000) },
    indexAtTheFront: head.indexOf('moov') > 0 && head.indexOf('moov') < (head.indexOf('mdat') < 0 ? 1e9 : head.indexOf('mdat')),
    integratedLUFS: L.integrated,
    truePeakDBFS: L.truePeak,
    samplePeakDBFS: lv.peak,
    overFullScale: Math.max(Math.abs(lv.max), Math.abs(lv.min)) > 1,
  };
  facts.asked = facts.video.size === `${F.w}x${F.h}` && facts.video.rate === '30/1' && facts.megabytes < 50 && facts.indexAtTheFront && !facts.overFullScale;
  await sheet(to, Array.from({ length: Math.floor(facts.seconds) }, (_, i) => i * 30), `${dir}/telegram-every-second.jpg`, { cols: F.w > F.h ? 6 : 12, width: F.w > F.h ? 384 : 216 });
  writeFileSync(`${dir}/telegram.json`, JSON.stringify(facts, null, 1));
  console.log(`  ${to}`);
  console.log(`    ${facts.seconds} s, ${facts.megabytes} MB; ${facts.video.size} ${facts.video.rate}; ${facts.integratedLUFS} LUFS, true peak ${facts.truePeakDBFS} dBFS, sample peak ${facts.samplePeakDBFS} dBFS; as asked: ${facts.asked}`);
  return facts;
}

// ------------------------------------------------------------------ the self-test
/**
 * Is the picture taken after frame n the picture of frame n? Each frame the page is asked what five points of its
 * canvas are (read straight from WebGL, in the same task as the draw), and a small square of the page is given a
 * colour that says the frame's number. Afterwards the lossless take is read back and both are looked up in it.
 */
async function selftest(browser, site, format) {
  const dir = `${WORK}/selftest-${format}`;
  mkdirSync(dir, { recursive: true });
  const F = FORMATS[format];
  const POINTS = [[0.31, 0.42], [0.45, 0.55], [0.52, 0.3], [0.62, 0.62], [0.4, 0.7]];
  const list = {
    ...SHOTS,
    most: 30,
    tail: 0.5,
    steps: [
      {},
      { hold: 1 },
      { keep: 'test' },
      { hold: 1.5 },
      { press: 'pad-ghost' },
      { hold: 1.5 },
      { press: 'pad-lamp' },
      { hold: 1 },
    ],
  };
  const install = (points) => {
    const m = Object.assign(document.createElement('i'), { id: 'rig-mark' });
    Object.assign(m.style, { position: 'fixed', left: '0', top: '0', width: '16px', height: '16px', zIndex: '2147483647', background: '#000' });
    document.body.append(m);
    const c = document.getElementById('view');
    const gl = c.getContext('webgl2');
    const px = new Uint8Array(4);
    window.__rig.probed = [];
    window.__rig.each = (n) => {
      m.style.background = `rgb(${n & 255}, ${(n >> 8) & 255}, ${(n * 7) & 255})`;
      const box = c.getBoundingClientRect();
      window.__rig.probed[n] = {
        n,
        box: [box.left, box.top, box.width, box.height, c.width, c.height],
        points: points.map(([u, v]) => {
          const x = Math.floor(u * c.width);
          const y = Math.floor(v * c.height);
          gl.readPixels(x, c.height - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return [x, y, px[0], px[1], px[2]];
        }),
      };
    };
  };
  list.steps = [{ do: install, with: POINTS }, ...list.steps.slice(1), { do: () => window.__rig.probed, into: 'probes' }];
  const T = await take(browser, site, format, list, { dir });
  T.probes = T.got.probes;
  const raw = `${dir}/take.rgb`;
  await ff(['-i', T.video, '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
  const data = readFileSync(raw);
  const size = F.w * F.h * 3;
  const frames = data.length / size;
  const first = T.segments[0].from;
  let markWrong = 0;
  let pointsWrong = 0;
  let worst = 0;
  let compared = 0;
  const px = (f, x, y) => {
    const o = f * size + (y * F.w + x) * 3;
    return [data[o], data[o + 1], data[o + 2]];
  };
  for (let f = 0; f < frames; f++) {
    const n = first + f;
    const pr = T.probes[n];
    const m = px(f, 8, 8);
    if (m[0] !== (n & 255) || m[1] !== ((n >> 8) & 255) || m[2] !== ((n * 7) & 255)) markWrong++;
    // (only where the canvas is one pixel of the film to one of its own, which it is in the wide film)
    const same = Math.abs(pr.box[2] * F.scale - pr.box[4]) < 0.5 && Math.abs(pr.box[0]) < 0.01;
    if (!same) continue;
    for (const [x, y, r, g, b] of pr.points) {
      const got = px(f, Math.round(pr.box[0] * F.scale) + x, Math.round(pr.box[1] * F.scale) + y);
      const d = Math.max(Math.abs(got[0] - r), Math.abs(got[1] - g), Math.abs(got[2] - b));
      compared++;
      worst = Math.max(worst, d);
      if (d > 2) pointsWrong++;
    }
  }
  // would a picture one frame late have been told from the right one? how many points differ between neighbours
  let differ = 0;
  for (let n = first + 1; n < first + frames; n++) for (let i = 0; i < POINTS.length; i++) if (Math.max(...[2, 3, 4].map((k) => Math.abs(T.probes[n].points[i][k] - T.probes[n - 1].points[i][k]))) > 2) differ++;
  const result = { format, frames, expected: T.kept, markWrong, pointsCompared: compared, pointsWrong, worstDifference: worst, pointsThatDifferFromTheFrameBefore: differ, ok: frames === T.kept && markWrong === 0 && pointsWrong === 0 && (compared === 0 || differ > compared / 10) };
  writeFileSync(`${dir}/selftest.json`, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result));
  return result;
}

// ------------------------------------------------------------------ run
const site = AGAIN ? null : await serve();
const mark = AGAIN ? null : copySite();
if (mark) console.log(`${FROM}/ copied: ${mark.files} files, mark ${mark.mark}, newest ${mark.newest}`);
const browser = await launch();
const made = [];
try {
  for (const format of formats) {
    const dir = `${WORK}/${format}`;
    mkdirSync(dir, { recursive: true });
    console.log(`---- ${CUT}, ${format}`);
    if (CUT === 'selftest') {
      const r = await selftest(browser, site, format);
      if (!r.ok) process.exitCode = 1;
      continue;
    }
    if (CUT === 'draft') {
      mkdirSync(`${WORK}/draft-${format}`, { recursive: true });
      await take(browser, site, format, SHOTS, { pictures: false, dir: `${WORK}/draft-${format}` });
      continue;
    }
    let T;
    if (AGAIN) {
      T = JSON.parse(readFileSync(`${dir}/take.json`, 'utf8'));
      // (how each stretch is cut and sounded comes from the shot list as it is now, by name)
      const now = { ...SHOTS, ...(SHOTS[format] ?? {}) }.steps.filter((s) => s.keep !== undefined);
      for (const s of T.segments) Object.assign(s, Object.fromEntries(Object.entries(now.find((k) => k.keep === s.name) ?? {}).filter(([k]) => ['fadeIn', 'fadeOut', 'sound'].includes(k))));
    } else {
      T = await take(browser, site, format, SHOTS, { dir });
      T.site = mark;
      writeFileSync(`${dir}/take.json`, JSON.stringify({ ...T, got: undefined }, (k, v) => (typeof v === 'function' ? undefined : v), 1));
    }
    T.cards = await cards(browser, format, dir);
    const F = FORMATS[format];
    const name = (CUT === 'final' ? `scary-scary-game-trailer${format === 'wide' ? '-1080p' : '-vertical'}` : `${CUT}-${stamp()}${F.suffix}`) + (process.env.RIG_SUFFIX ?? '');
    const to = `${OUT}/${name}.mp4`;
    const done = await film(T, format, dir, to);
    made.push(await check(to, format, T, done, name));
    if (CUT === 'final') made.push({ facts: await telegram(to, name, format) });
  }
} finally {
  await browser?.close();
  site?.server.close();
}
if (made.length) console.log(made.map((m) => resolve(m.facts.file)).join('\n'));
