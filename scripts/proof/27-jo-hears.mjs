// Step 27 of the proof: Jo hears her scream when he does not see her (proof/jo.js `hear`, proof/meter.js 'heard'),
// and the commentary captions are gone from the page.
//
//   node scripts/proof/27-jo-hears.mjs [out dir=docs/proof/jo-hears] [--webkit] [--no-loads]
//
// proof/ is served under the locked-down policy (connect-src 'none') and opened without a window, muted.
//
//   loads   Chrome and WebKit, 1440x900 and 390x844: loaded, begun, two seconds of it: 0 page errors, 0 refused;
//           the caption is visually hidden (1x1, clipped) and nothing is drawn where it was (bottom left on a
//           desktop, top middle on a phone): what is on top there is named
//   room    a run, the lamp on, she hidden behind the couch (out of his sight). The Scare pad, four times, each
//           once he is back on his couch: each time he hears it. Asserted: his jolt starts within 300 ms of the
//           scream's onset (scare3d.js t0 + hitIn), he turns his head toward it (by more than 0.3 rad within 1.2 s),
//           he does not take fright (he never saw her), the meter takes 'heard' with a distress rise above a cut's
//           (0.08) and below a sighting's (0.38) the first time, the repeats land by 1, 0.5, 0.3, and the way he
//           takes it is never the same twice in a row
//   glass   the same, with her at the glass (she is hidden: he cannot see her there, only hear her). Twice
//   seen    she shown, behind him: he hears, turns, sees her, and it is the full fright ('heard' then 'ghost')
//
// Strips of the first room scream and the first glass scream (his reaction, cropped to him) go to the out dir,
// with hears.json. Exit code 1 if anything fails.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'docs/proof/jo-hears';
const has = (f) => args.includes(f);
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7300 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 700));
const CHROME = { headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] };
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};
const report = { made: new Date().toISOString(), policy: CSP, loads: [], plays: [] };
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, size, engine) {
  const context = await browser.newContext(SIZES[size]);
  const page = await context.newPage();
  const log = { engine, size, errors: [], refused: [], checks: {} };
  page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? log.refused : log.errors).push(m.text().slice(0, 240));
  });
  page.on('requestfailed', (r) => log.refused.push(`${r.url().replace(/^http:\/\/[^/]+/, '')} ${r.failure()?.errorText ?? ''}`));
  const ok = (what, pass, detail) => {
    log.checks[what] = { ok: !!pass, ...(detail ?? {}) };
    console.log(`  ${pass ? 'ok    ' : 'NOT OK'} ${engine} ${size} | ${what} ${detail ? JSON.stringify(detail).slice(0, 400) : ''}`);
    if (!pass) failed++;
  };
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 120000 });
  const didNotLoad = await page.evaluate(() => document.getElementById('failed')?.textContent || '');
  ok('loaded (no "did not load")', !didNotLoad, didNotLoad ? { failed: didNotLoad.slice(0, 200) } : undefined);
  await page.waitForTimeout(300);
  await (SIZES[size].hasTouch ? page.tap('#begin') : page.click('#begin'));
  await page.waitForTimeout(900);
  return { context, page, log, ok };
}

// ------------------------------------------------------------------ loads, and where the caption was
if (!has('--no-loads')) {
  for (const engine of ['chrome', 'webkit']) {
    const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch(CHROME);
    for (const size of ['desktop', 'phone']) {
      const { context, page, log, ok } = await open(browser, size, engine);
      await page.waitForTimeout(2000);
      const look = await page.evaluate((phone) => {
        const cap = document.getElementById('caption');
        const r = cap.getBoundingClientRect();
        const cs = getComputedStyle(cap);
        // (where the caption was drawn: bottom left on a desktop; top middle, under the name, on a phone)
        const W = innerWidth;
        const H = innerHeight;
        const spots = phone ? [[W / 2, 62], [W / 2, 80], [W / 2 - 80, 70], [W / 2 + 80, 70]] : [[30, H - 30], [120, H - 28], [220, H - 24], [60, H - 50]];
        const at = spots.map(([x, y]) => {
          const el = document.elementFromPoint(x, y);
          return { x: Math.round(x), y: Math.round(y), top: el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.split(' ').join('.')}` : ''}` : null };
        });
        return { caption: { w: r.width, h: r.height, clip: cs.clipPath, text: cap.textContent, live: cap.getAttribute('aria-live') }, at, hintEls: document.querySelectorAll('.is-hint').length };
      }, size === 'phone');
      await page.screenshot({ path: `${OUT}/load-${engine}-${size}.png` });
      // (what may be on top there: the room's canvas, the page behind it; never the caption or any other piece of the interface)
      const ui = look.at.filter((a) => a.top && !/^(canvas|div#app|main|body|html|div#stage-room|div#room)/.test(a.top));
      ok('caption visually hidden (1x1, clipped) and still a live region', look.caption.w <= 1 && look.caption.h <= 1 && /inset\(50%\)/.test(look.caption.clip) && look.caption.live === 'polite', look.caption);
      ok('nothing of the interface where the caption was, and no hint', ui.length === 0 && look.hintEls === 0, { at: look.at });
      ok('0 page errors, 0 refused', log.errors.length === 0 && log.refused.length === 0, { errors: log.errors, refused: log.refused });
      report.loads.push(log);
      await context.close();
    }
    await browser.close();
  }
}

// ------------------------------------------------------------------ played: he hears her
/** Puts her somewhere and the page into a run (as 20-scare3d-check.mjs does). */
const put = (page, spot) => page.evaluate(async (c) => {
  const P = window.__proof;
  const floor = P.her.floor();
  let z = c.z === 'glass' ? floor.end + 2.9 : c.z;
  let x = c.x;
  if (c.z !== 'glass') [x, z] = floor.nearest(x, z);
  P.hold({ lamp: true, ghost: c.ghost, her: { x, z, yaw: c.yaw, hold: 9 } });
  P.phase('run');
  P.release();
  await new Promise((r) => setTimeout(r, 400));
  const man = P.man();
  return { x, z, sees: man.sees(x, z), state: man.state, would: P.scare3d.would };
}, spot);
/** Waits until he is back on his couch, settled, and no scare is running. */
const settled = (page, ms = 20000) => page.waitForFunction(() => {
  const P = window.__proof;
  const man = P.man();
  return man.state === 'sit' && !man.alarm && !man.jolt && !P.scare3d.state?.running && man.t > 0.8;
}, null, { timeout: ms, polling: 100 }).then(() => true, () => false);

/** A crop around him, in page pixels. */
const joBox = (page) => page.evaluate(() => {
  const P = window.__proof;
  const man = P.man();
  const c = document.querySelector('canvas').getBoundingClientRect();
  const pts = [[man.root.x, 0, man.root.z], [man.head[0], man.head[1] + 0.3, man.head[2]]].map((p) => P.her.onScreen(p));
  const ys = pts.map((p) => c.top + p[1] * c.height);
  const cx = c.left + ((pts[0][0] + pts[1][0]) / 2) * c.width;
  const h = Math.max(...ys) - Math.min(...ys);
  const H = Math.max(260, h * 1.6);
  const W = H * 1.1;
  return { x: Math.max(0, cx - W / 2), y: Math.max(0, Math.min(...ys) - h * 0.2), width: W, height: H };
});

/** One press of the Scare pad, measured: when he heard it against when it sounded, his jolt, his turn, the meter. */
async function scream(page, { strip = null, wait = true, release = false } = {}) {
  const before = await page.evaluate(() => {
    const P = window.__proof;
    const m = P.meter();
    const man = P.man();
    window.__tap = null;
    document.getElementById('pad-scare').addEventListener('click', () => (window.__tap = performance.now()), { capture: true, once: true });
    return { distress: m.distress, level: m.level, word: m.word, events: m.events.length, heardN: man.heardN ?? 0, state: man.state };
  });
  const box = strip ? await joBox(page) : null;
  const shots = [];
  if (strip) shots.push({ t: -0.1, buf: await page.screenshot({ clip: box }) });
  await page.click('#pad-scare');
  // (in the page, every frame for 1.4 s: when he took it, how his head moved and turned)
  const watched = page.evaluate((n0) => new Promise((res) => {
    const P = window.__proof;
    const man = P.man();
    const out = { heardAt: null, way: null, jolt: false, head0: null, yaw0: null, moved250: 0, toward0: null, toward: [], states: [] };
    const start = performance.now();
    const f = () => {
      const now = performance.now();
      if (out.heardAt === null && (man.heardN ?? 0) > n0) {
        out.heardAt = man.heardAt;
        out.way = man.alarm?.way ?? (man.state === 'kick' ? 'kick' : null);
        out.jolt = !!man.jolt;
        out.head0 = [...man.head];
        out.yaw0 = man.headYaw;
        out.from = man.alarm ? [...man.alarm.at] : null;
        out.beats = man.alarm ? man.alarm.beats.map((b) => ({ to: b.to.map((v) => Math.round(v * 100) / 100), for: Math.round(b.for * 100) / 100 })) : null;
      }
      if (out.heardAt !== null && out.from) {
        const h = man.head;
        if (now - out.heardAt <= 250) out.moved250 = Math.max(out.moved250, Math.hypot(h[0] - out.head0[0], h[1] - out.head0[1], h[2] - out.head0[2]));
        const want = Math.atan2(out.from[0] - h[0], out.from[2] - h[2]);
        let d = want - man.headYaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        if (out.toward0 === null) out.toward0 = Math.abs(d);
        out.toward.push([Math.round(now - out.heardAt), Math.abs(d)]);
      }
      if (!out.states.length || out.states.at(-1)[1] !== man.state) out.states.push([Math.round(now - start), man.state]);
      if (now - start < 1400) requestAnimationFrame(f);
      else {
        const s = P.scare3d.state;
        out.tap = window.__tap;
        out.t0 = s?.t0 ?? null;
        out.hitIn = s?.hitIn ?? null;
        out.mode = s?.mode ?? null;
        out.fright = !!man.fright;
        res(out);
      }
    };
    requestAnimationFrame(f);
  }), before.heardN);
  if (strip) {
    const t0 = Date.now();
    for (const t of [0.15, 0.35, 0.7, 1.2]) {
      await sleep(Math.max(0, t * 1000 - (Date.now() - t0)));
      shots.push({ t, buf: await page.screenshot({ clip: box }) });
    }
  }
  const w = await watched;
  // (at the glass her face fills the page while she is held: let go, so that he can be seen)
  if (release) await page.click('#pad-scare');
  if (strip) {
    const t0 = Date.now() - 1400;
    for (const t of [2.0, 3.0, 4.2, 5.5, 7.0]) {
      await sleep(Math.max(0, t * 1000 - (Date.now() - t0)));
      shots.push({ t, buf: await page.screenshot({ clip: box }) });
    }
  }
  await sleep(500);
  const after = await page.evaluate((n) => {
    const P = window.__proof;
    const m = P.meter();
    return { events: m.events.slice(n), distress: m.distress, level: m.level, word: m.word, activity: m.activity, fright: !!P.man().fright };
  }, before.events);
  const onset = w.t0 !== null && w.hitIn !== null ? w.t0 + w.hitIn * 1000 : null;
  const heard = after.events.find((e) => e.kind === 'heard') ?? null;
  const r = {
    mode: w.mode,
    way: w.way,
    latencyFromOnsetMs: w.heardAt !== null && onset !== null ? Math.round(w.heardAt - onset) : null,
    latencyFromTapMs: w.heardAt !== null && w.tap ? Math.round(w.heardAt - w.tap) : null,
    tapToOnsetMs: onset !== null && w.tap ? Math.round(onset - w.tap) : null,
    jolt: w.jolt,
    headMoved250ms: Math.round(w.moved250 * 1000) / 1000,
    turnedToward: w.toward0 !== null ? Math.round((w.toward0 - Math.min(...w.toward.map((x) => x[1]))) * 100) / 100 : null,
    stateFlow: w.states,
    beats: w.beats,
    meter: { before: { distress: +before.distress.toFixed(3), level: before.level, word: before.word }, heard: heard ? { rep: heard.rep, distress: +heard.distress.toFixed(3), rise: +(heard.distress - before.distress).toFixed(3) } : null, after: { level: after.level, word: after.word, activity: after.activity }, kinds: after.events.map((e) => e.kind) },
    fright: w.fright || after.fright,
  };
  if (strip) r.shots = shots;
  if (wait) r.backOnCouch = await settled(page);
  return r;
}

/** The pictures of one, side by side with their times, as one PNG (drawn by the browser: no image library here). */
async function saveStrip(browser, shots, file, title) {
  for (const [i, s] of shots.entries()) writeFileSync(`${file}-${i}-${s.t.toFixed(2)}s.png`, s.buf);
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 400 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const imgs = shots.map((s) => `<figure><img src="data:image/png;base64,${s.buf.toString('base64')}"><figcaption>${s.t < 0 ? 'before' : `+${s.t.toFixed(2)} s`}</figcaption></figure>`).join('');
  await p.setContent(`<!doctype html><style>body{margin:0;background:#15131c;color:#f3ead7;font:14px system-ui}h1{font-size:14px;margin:8px 10px}div{display:flex;gap:4px;padding:0 6px 8px}figure{margin:0}img{height:300px;display:block}figcaption{text-align:center;padding-top:3px}</style><h1>${title}</h1><div>${imgs}</div>`);
  await p.waitForTimeout(200);
  const size = await p.evaluate(() => ({ width: Math.ceil(document.body.scrollWidth), height: Math.ceil(document.body.scrollHeight) }));
  await p.setViewportSize(size);
  await p.screenshot({ path: `${file}.png`, fullPage: true });
  await ctx.close();
}

const BEHIND = { x: 2.6, z: 3.75, yaw: 0, ghost: false };
for (const engine of ['chrome', ...(has('--webkit') ? ['webkit'] : [])]) {
  const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch(CHROME);
  const { context, page, log, ok } = await open(browser, 'desktop', engine);
  log.room = [];
  log.glass = [];
  // ---- room, unseen, four times
  const where = await put(page, BEHIND);
  ok('she is behind him, out of his sight, and the scare would be in the room, not at him', !where.sees && where.would?.mode === 'room' && !where.would?.facingJo, where);
  await settled(page);
  for (let i = 0; i < 4; i++) {
    const r = await scream(page, { strip: engine === 'chrome' });
    if (r.shots) {
      await saveStrip(browser, r.shots, `${OUT}/strip-room-${i + 1}-${r.way}`, `Room scream ${i + 1}, behind him, she hidden: Jo takes it as '${r.way}' (meter +${r.meter.heard?.rise ?? '?'} distress)`);
      delete r.shots;
    }
    log.room.push(r);
    const rise = r.meter.heard?.rise ?? null;
    ok(`room ${i + 1}: he heard it, jolted, within 300 ms of the scream's onset`, r.mode === 'room' && r.jolt && r.latencyFromOnsetMs !== null && r.latencyFromOnsetMs >= -20 && r.latencyFromOnsetMs <= 300, { way: r.way, latencyFromOnsetMs: r.latencyFromOnsetMs, latencyFromTapMs: r.latencyFromTapMs, headMoved250ms: r.headMoved250ms });
    ok(`room ${i + 1}: he turned his head toward it (> 0.3 rad), and took no fright (he never saw her)`, r.turnedToward > 0.3 && !r.fright, { turnedToward: r.turnedToward, fright: r.fright });
    ok(`room ${i + 1}: the meter took 'heard' (repeat ${[1, 0.5, 0.3, 0.3][i]})`, r.meter.heard && r.meter.heard.rep === [1, 0.5, 0.3, 0.3][i] && rise > 0, r.meter);
    if (i === 0) ok('room 1: the rise is more than a cut (0.08) and less than seeing her (0.38)', rise > 0.08 && rise < 0.38, { rise });
    ok(`room ${i + 1}: back on his couch after it`, r.backOnCouch, {});
  }
  const ways = log.room.map((r) => r.way);
  ok('never the same way twice in a row', ways.every((w, i) => i === 0 || w !== ways[i - 1]), { ways });
  // ---- at the glass, twice
  for (let i = 0; i < 2; i++) {
    // (a fresh start, so that the glass's own numbers are read from calm)
    if (i === 0) {
      await page.evaluate(() => window.__proof.press('pad-again'));
      await page.waitForTimeout(1500);
    }
    const g = await put(page, { x: 2.4, z: 'glass', yaw: 0, ghost: false });
    if (i === 0) ok('she is at the glass, hidden from him', g.would?.mode === 'lens' && !g.sees, g);
    await settled(page);
    // (held at the glass until the pad is pressed again: let go as soon as he has heard her)
    const r = await scream(page, { strip: i === 0 && engine === 'chrome', wait: false, release: true });
    if (r.shots) {
      await saveStrip(browser, r.shots, `${OUT}/strip-glass-${r.way}`, `Glass scream, behind him: Jo takes it as '${r.way}' (her face fills the page until she is let go, at +1.4 s)`);
      delete r.shots;
    }
    r.backOnCouch = await settled(page);
    log.glass.push(r);
    ok(`glass ${i + 1}: he heard it, jolted, within 300 ms of the scream's onset`, r.mode === 'lens' && r.jolt && r.latencyFromOnsetMs !== null && r.latencyFromOnsetMs >= -20 && r.latencyFromOnsetMs <= 300, { way: r.way, latencyFromOnsetMs: r.latencyFromOnsetMs, latencyFromTapMs: r.latencyFromTapMs, tapToOnsetMs: r.tapToOnsetMs });
    ok(`glass ${i + 1}: he turned toward it, the meter took 'heard' (repeat ${[1, 0.5][i]}), no fright`, r.turnedToward > 0.3 && r.meter.heard?.rep === [1, 0.5][i] && r.meter.heard.rise > 0 && !r.fright, { turnedToward: r.turnedToward, meter: r.meter });
  }
  // ---- she shown, behind him: he hears, turns, sees her: the full fright
  await page.evaluate(() => window.__proof.press('pad-again'));
  await page.waitForTimeout(1500);
  await put(page, { ...BEHIND, ghost: true });
  await settled(page);
  const seen = await scream(page, { wait: false });
  await page.waitForTimeout(1500);
  seen.end = await page.evaluate(() => ({ fright: !!window.__proof.man().fright, kinds: window.__proof.meter().events.map((e) => e.kind), word: window.__proof.meter().word }));
  log.seen = seen;
  ok('shown behind him: he hears it, turns, sees her, and takes the full fright (heard, then ghost)', seen.jolt && seen.end.fright && seen.end.kinds.includes('heard') && seen.end.kinds.indexOf('ghost') > seen.end.kinds.indexOf('heard'), { kinds: seen.end.kinds, word: seen.end.word, latencyFromOnsetMs: seen.latencyFromOnsetMs });
  ok(`${engine}: 0 page errors, 0 refused, through the whole play`, log.errors.length === 0 && log.refused.length === 0, { errors: log.errors, refused: log.refused });
  await page.screenshot({ path: `${OUT}/after-play-${engine}.png` });
  report.plays.push(log);
  await context.close();
  await browser.close();
}

writeFileSync(`${OUT}/hears.json`, JSON.stringify({ ...report, allOk: failed === 0 }, null, 1));
console.log(failed ? `${failed} NOT OK` : 'all ok');
process.exit(failed ? 1 : 0);
