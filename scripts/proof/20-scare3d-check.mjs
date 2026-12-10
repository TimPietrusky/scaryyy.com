// Step 20 of the proof: the scare as her (proof/scare3d.js), played and looked at. No window, no sound.
//
//   node scripts/proof/20-scare3d-check.mjs [--head <name>] [--only <case>] [--quick] [--webkit] [--out <dir>]
//
// A copy of proof/ (it is being worked on) is served under the published page's policy (connect-src 'none') and
// opened, as a visitor opens it (no `?scare=`: the scare as her is the default), in real Chrome without a window,
// muted, at 1440x900 and at 390x844:
//   * strips: the scare stepped by hand, a frame every 50 ms (the page's own clock is held and stepped a sixtieth
//     at a time, so a strip is the same every run), as one picture, for she in the room, behind the couch, hidden,
//     with the lamp cut (all 'room': she screams where she stands) and out at the glass ('lens': held, then let go
//     by hand at 2 s);
//   * the two modes played as a visitor plays them, from the pads, in a run with Jo live, three of each in a row:
//     in the room, hidden, turned away from Jo (he takes no fright) and turned to him (he takes fright on the
//     first); at the glass (the hit one clip of a fixed length, scare3d.js SCARE_CLIP): played to its end, a second
//     press in the clip doing nothing, after which she is hidden; and called off in its wait by Escape, by the Ghost
//     pad hiding her, and by Start over. Each: it starts, it is the right mode, the Scare pad says so (aria-pressed),
//     it ends, and the page is as it was after;
//   * no page error and nothing refused by the policy.
// With --webkit the played part runs in WebKit as well. Results: <out>/check.json, strips <out>/strip-*.png.
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const arg = (name, or = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const has = (name) => process.argv.includes(`--${name}`);
const OUT = arg('out', 'docs/proof/scare3d');
const HEAD = arg('head');
const ONLY = arg('only');
const QUICK = has('quick');
const SIZES = (arg('sizes') ?? 'desktop,phone').split(',');
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";

// A copy of the page as it is now: what is served does not change under the check.
const work = mkdtempSync(join(tmpdir(), 'scare3d-'));
cpSync('proof', join(work, 'proof'), { recursive: true });
const PORT = 7700 + Math.floor(Math.random() * 250);
const server = spawn('node', ['scripts/serve-static.mjs', join(work, 'proof'), String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

/** Where she is put, and what is done to the room, before the scare. */
const CASES = {
  room: { what: 'she in the room, by the bookcase', her: { x: 3.55, z: 1.6, yaw: -0.6 }, ghost: true },
  couch: { what: 'she behind the couch, her back half turned', her: { x: 1.3, z: 3.2, yaw: 2.4 }, ghost: true },
  glass: { what: 'she out at the glass', her: { x: 2.4, z: 'glass', yaw: 0 }, ghost: true },
  hidden: { what: 'she hidden', her: { x: 2.9, z: 2.6, yaw: 0.3 }, ghost: false },
  dark: { what: 'the lamp cut', her: { x: 3.55, z: 1.6, yaw: -0.6 }, ghost: true, lamp: false },
};
const cases = Object.keys(CASES).filter((c) => (ONLY ? ONLY.split(',').includes(c) : QUICK ? c === 'room' : true));
const report = { when: new Date().toISOString(), head: HEAD, runs: [] };
/** Which of the two each case is. */
const MODE = { room: 'room', couch: 'room', glass: 'lens', hidden: 'room', dark: 'room' };
/** How long a case's strip runs, and when (if) she is let go by hand: held at the glass she stays until then. */
const SPAN = { glass: [1.7, null] };

async function open(browser, size, engine, calm = false) {
  const phone = size === 'phone';
  const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone && engine === 'chrome', reducedMotion: calm ? 'reduce' : 'no-preference' });
  const page = await context.newPage();
  const log = { engine, size: calm ? `${size}, less motion` : size, errors: [], refused: [], warnings: [] };
  page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? log.refused : log.errors).push(m.text().slice(0, 240));
    else if (m.type() === 'warning' && /scare3d|face|front/i.test(m.text())) log.warnings.push(m.text().slice(0, 240));
  });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0${HEAD ? `&head=${HEAD}` : ''}`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 90000 });
  await page.waitForTimeout(300);
  await (phone && engine === 'chrome' ? page.tap('#begin') : page.click('#begin'));
  const ready = await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 20000 }).then(() => true, () => false);
  log.ready = ready;
  log.head = await page.evaluate(() => window.__proof.scare3d?.head ?? null);
  if (!ready) log.errors.push(`her face was not ready: ${await page.evaluate(() => window.__proof.scare3d?.failed ?? 'no reason given')}`);
  return { page, context, log, phone, viewport };
}

/** The room and her, as a case has them; nothing moving. */
const put = (page, c) => page.evaluate(async (c) => {
  const P = window.__proof;
  P.phase('prepare');
  const floor = P.her.floor();
  const z = c.her.z === 'glass' ? floor.end + 2.9 : c.her.z;
  P.hold({ lamp: c.lamp !== false, ghost: !!c.ghost, her: { x: c.her.x, z, yaw: c.her.yaw, hold: 9 } });
  for (let i = 0; i < 4; i++) P.tick(1 / 60);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
}, c);

const idle = (page) => page.evaluate(() => {
  const P = window.__proof;
  const f = document.getElementById('front');
  const d = document.getElementById('scare3d-dim');
  const s = P.scare3d.state;
  return {
    scaring: P.scaring(),
    stare: P.stare(),
    lunge: P.lunge(),
    frontStyle: f ? `${f.style.zIndex}|${f.style.transform}` : '',
    appTransform: document.getElementById('app').style.transform,
    dim: d ? getComputedStyle(d).display : 'none',
    flatShown: getComputedStyle(document.getElementById('scare')).display,
    face: s?.face,
    shows: s?.shows,
  };
});
const clean = (s) => !s.scaring && !s.stare && !s.lunge && s.frontStyle === '|' && !s.appTransform && s.dim === 'none' && s.flatShown === 'none' && !s.shows && !s.face.jaw && !s.pressed && !s.holding;

/** Where she is put for the played part. Hidden in the room (Jo only sees her by the scare), or shown out at the glass. */
const SPOTS = {
  toJo: { her: { x: 1.9, z: 1.25, yaw: 0 }, ghost: false },
  away: { her: { x: 1.9, z: 1.25, yaw: Math.PI }, ghost: false },
  glass: { her: { x: 2.4, z: 'glass', yaw: 0 }, ghost: true },
};
const putLive = (page, spot) => page.evaluate(async (c) => {
  const P = window.__proof;
  const floor = P.her.floor();
  P.hold({ lamp: true, ghost: c.ghost, her: { x: c.her.x, z: c.her.z === 'glass' ? floor.end + 2.9 : c.her.z, yaw: c.her.yaw, hold: 9 } });
  P.phase('run');
  P.release();
  await new Promise((r) => setTimeout(r, 350));
}, spot);
const now = (page) => page.evaluate(() => {
  const P = window.__proof;
  const s = P.scare3d.state;
  const man = P.man();
  return { scaring: P.scaring(), mode: s?.mode, phase: s?.phase ?? null, ghost: !!P.state().ghost, holding: !!s?.holding, count: s?.count, lunge: P.lunge(), stare: P.stare(), pressed: document.getElementById('pad-scare').getAttribute('aria-pressed'), caption: document.getElementById('caption').textContent, flat: getComputedStyle(document.getElementById('scare')).display, drawn: s?.drawn, fright: !!man?.fright, at: P.scare3d.at };
});

/** The two modes, played from the pads: see the head of this file. `tap`: a tap on a phone, else a click. */
async function modes(page, tap, size, engine) {
  const press = (id) => (tap ? page.tap(id) : page.click(id));
  const out = { room: [], lens: [] };
  const over = () => page.waitForFunction(() => !window.__proof.scare3d.state?.running, null, { timeout: 6000 }).catch(() => undefined);
  const settle = async (ms = 1500) => {
    await page.waitForTimeout(ms);
    return { ...(await idle(page)), ...(await page.evaluate(() => ({ pressed: document.getElementById('pad-scare').getAttribute('aria-pressed'), holding: !!window.__proof.scare3d.state?.holding }))) };
  };
  // ---- in the room: turned away from Jo first (nothing he sees), then to him
  for (const [spot, want] of [['away', false], ['toJo', true]]) {
    await page.waitForTimeout(300);
    for (let i = 0; i < 3; i++) {
      await putLive(page, SPOTS[spot]);
      const frightBefore = (await now(page)).fright;
      await press('#pad-scare');
      await page.waitForTimeout(400);
      const mid = await now(page);
      if (i === 0) await page.screenshot({ path: `${OUT}/played-${engine}-${size}-room-${spot}.png` });
      // (the hit is up to 0.29 s after the tap; the end (her stare, the slide back) is over up to 3.6 s after it: waited for, then settled)
      await over();
      const after = await settle(600);
      const fright = (await now(page)).fright;
      const r = { spot, i, mid, frightBefore, fright, clean: clean(after), after };
      // (turned to him, the first press frightens him; turned away, none does)
      r.ok = mid.scaring && mid.mode === 'room' && !mid.holding && mid.flat === 'none' && r.clean && (want ? i > 0 || (!frightBefore && fright) : !fright);
      out.room.push(r);
    }
  }
  // ---- at the glass: the clip played to its end (a second press in it does nothing), and called off in its wait
  // three ways (Start over last: it takes the page back to Prepare)
  for (const how of ['played', 'escape', 'ghost', 'startover']) {
    for (let i = 0; i < 3; i++) {
      await putLive(page, SPOTS.glass);
      if (how === 'startover') await page.waitForTimeout(1800);
      await press('#pad-scare');
      await page.waitForTimeout(150);
      const wait = await now(page);
      let mid = wait;
      let fps = null;
      if (how === 'played') {
        // (the wait is 0.8-4 s; her face is waited for, the pose, and looked at there)
        await page.waitForFunction(() => window.__proof.scare3d.state?.phase === 'hold' || !window.__proof.scare3d.state?.running, null, { timeout: 6000, polling: 'raf' }).catch(() => undefined);
        mid = await now(page);
        if (i === 0) await page.screenshot({ path: `${OUT}/played-${engine}-${size}-pose.png` });
        await press('#pad-scare');
        if (i === 0) fps = page.evaluate(() => window.__proof.fps(1500));
      } else if (how === 'escape') await page.keyboard.press('Escape');
      else if (how === 'ghost') await press('#pad-ghost');
      else await press('#pad-again');
      await page.waitForTimeout(150);
      const letGo = await now(page);
      await over();
      const after = await settle(how === 'startover' ? 2600 : 900);
      const r = { how, i, wait, mid, letGo, fps: fps ? (await fps).fps : null, clean: clean(after), after, ghostAfter: (await now(page)).ghost };
      r.ok = wait.scaring && wait.mode === 'lens' && wait.phase === 'wait' && wait.pressed === 'true' && r.clean && (how === 'played' ? mid.phase === 'hold' && mid.lunge > 0.8 && letGo.scaring && !r.ghostAfter : !letGo.scaring);
      out.lens.push(r);
    }
  }
  out.ok = [...out.room, ...out.lens].every((r) => r.ok);
  out.fps = out.lens.find((r) => r.fps)?.fps ?? null;
  return out;
}

const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
try {
  for (const size of SIZES) {
    const { page, context, log, phone } = await open(browser, size, 'chrome');
    log.cases = {};
    if (log.ready) for (const name of cases) {
      const c = CASES[name];
      const res = (log.cases[name] = { what: c.what });
      // ---- the strip, stepped by hand (with no windup: the hit at the tap, as the strips always had it; the windup's own are 25-scare-startend-strip.mjs)
      await page.evaluate(() => window.__proof.scare3d.tune('FIX_WIND', 0));
      await put(page, c);
      const dir = mkdtempSync(join(tmpdir(), 'strip-'));
      const files = [];
      const step = QUICK ? 0.1 : 0.05;
      const [span, letGo] = SPAN[name] ?? [1.7, null];
      for (let t = 0, n = 0; t <= span + 1e-4; t += step, n++) {
        await page.evaluate(async ([t, step, mode, letGo]) => {
          const P = window.__proof;
          // (the page's time goes a sixtieth at a time, the scare with it: what springs there are see every frame)
          const from = Math.max(0, t - step);
          for (let s = from + 1 / 60; s <= t + 1e-6; s += 1 / 60) {
            P.scare3d.frame(s, mode);
            if (letGo !== null && s >= letGo && P.scare3d.state.holding) P.scare3d.release();
            P.tick(1 / 60);
          }
          P.scare3d.frame(t, mode);
          P.tick(t === 0 ? 1 / 60 : 0);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, [t, step, MODE[name], letGo]);
        const f = join(dir, `${String(n).padStart(2, '0')}.png`);
        await page.screenshot({ path: f });
        files.push(f);
        if (Math.abs(t - 0.5) < 1e-6) {
          res.at05 = await page.evaluate(() => ({ ...window.__proof.scare3d.state, stare: window.__proof.stare(), lunge: window.__proof.lunge(), front: window.__proof.front() }));
          res.mode = res.at05.mode;
          const still = `${OUT}/still-${size}-${name}${HEAD ? `-${HEAD}` : ''}.png`;
          await page.screenshot({ path: `${still}.tmp.png` });
          renameSync(`${still}.tmp.png`, still);
          res.still = still;
        }
      }
      await page.evaluate(() => {
        window.__proof.scare3d.frame(null);
        window.__proof.release();
        window.__proof.scare3d.tune('FIX_WIND', null);
      });
      const strip = `${OUT}/strip-${size}-${name}${HEAD ? `-${HEAD}` : ''}.png`;
      // (side by side in rows, without `montage`: it wants a font for labels nobody asked for)
      const per = phone ? (files.length > 36 ? 14 : 12) : files.length > 36 ? 8 : 6;
      const [w, h] = phone ? [195, 422] : [480, 300];
      const rows = [];
      for (let i = 0; i < files.length; i += per) rows.push('(', ...files.slice(i, i + per).flatMap((f) => ['(', f, '-resize', `${w}x${h}!`, '-bordercolor', '#111', '-border', '2', ')']), '+append', ')');
      execFileSync('magick', [...rows, '-background', '#111', '-append', `${strip}.tmp.png`]);
      renameSync(`${strip}.tmp.png`, strip);
      res.strip = strip;
      res.frames = files.length;
      res.faceDrawn = res.at05 ? res.at05.drawn : null;
      await page.waitForTimeout(150);
      res.afterStrip = await idle(page);
      res.afterStrip = { ...res.afterStrip, pressed: null, holding: false };
      res.cleanAfterStrip = clean(res.afterStrip);
    }
    // ---- played, as a visitor plays it: the two modes from the pads
    if (log.ready && !QUICK) {
      log.fpsBefore = (await page.evaluate(() => window.__proof.fps(1500))).fps;
      log.modes = await modes(page, phone, size, 'chrome');
      log.fps = log.modes.fps;
    }
    log.ok = log.ready && !log.errors.length && !log.refused.length && Object.entries(log.cases).every(([name, c]) => c.cleanAfterStrip && c.mode === MODE[name] && (c.mode === 'lens' ? c.faceDrawn?.[1] > 0 : c.faceDrawn?.[0] > 0)) && (QUICK || log.modes.ok);
    report.runs.push(log);
    console.log(`chrome ${size}: ${log.ok ? 'ok' : 'NOT OK'}; head ${log.head}; held fps ${log.fps ?? '-'} (before: ${log.fpsBefore ?? '-'}); errors ${log.errors.length}, refused ${log.refused.length}`, log.errors.slice(0, 3), log.refused.slice(0, 2));
    for (const [name, c] of Object.entries(log.cases)) if (!c.cleanAfterStrip || !c.mode) console.log('  strip', name, JSON.stringify({ mode: c.mode, drawn: c.faceDrawn, after: c.afterStrip }).slice(0, 400));
    if (log.modes) for (const r of [...log.modes.room, ...log.modes.lens].filter((r) => !r.ok)) console.log('  NOT OK', JSON.stringify(r).slice(0, 700));
    await context.close();
  }
  // ---- for someone who asked for less motion: no rush, no flash, no shake (one strip, the wide page)
  if (!QUICK && !ONLY) {
    const { page, context, log } = await open(browser, 'desktop', 'chrome', true);
    if (log.ready) {
      // (with no windup, as the other strips: the moments below are from the hit; a windup drawn near its longest
      // (0.9 s) left her still coming at 1.1 s)
      await page.evaluate(() => window.__proof.scare3d.tune('FIX_WIND', 0));
      await put(page, CASES.glass);
      const seen = [];
      for (const t of [0, 0.05, 0.1, 0.5, 1.1, 1.3, 1.7, 3.0]) {
        await page.evaluate(async (t) => {
          const P = window.__proof;
          P.scare3d.frame(t, 'lens');
          P.tick(1 / 60);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        }, t);
        seen.push(await page.evaluate(() => ({ app: document.getElementById('app').style.transform, front: document.getElementById('front')?.style.transform ?? '', flash: getComputedStyle(document.getElementById('scare3d-flash')).opacity, lunge: window.__proof.lunge() })));
        if (t === 0.5) await page.screenshot({ path: `${OUT}/still-desktop-less-motion.png` });
      }
      await page.evaluate(() => {
        window.__proof.scare3d.frame(null);
        window.__proof.release();
        window.__proof.scare3d.tune('FIX_WIND', null);
      });
      log.calm = seen;
      log.still = seen.every((s) => !s.app && !s.front && Number(s.flash) === 0) && seen[4].lunge > 0.9;
    }
    log.ok = log.ready && !log.errors.length && !log.refused.length && !!log.still;
    report.runs.push(log);
    console.log(`chrome desktop, less motion: ${log.ok ? 'ok' : 'NOT OK'}`, log.errors.slice(0, 2));
    await context.close();
  }
} finally {
  await browser.close();
}

if (has('webkit')) {
  const wk = await webkit.launch({ headless: true });
  try {
    for (const size of SIZES) {
      const { page, context, log } = await open(wk, size, 'webkit');
      if (log.ready) {
        log.modes = await modes(page, false, size, 'webkit');
        log.fps = log.modes.fps;
      }
      log.ok = log.ready && !log.errors.length && !log.refused.length && !!log.modes?.ok;
      report.runs.push(log);
      console.log(`webkit ${size}: ${log.ok ? 'ok' : 'NOT OK'}; held fps ${log.fps ?? '-'}; errors ${log.errors.length}, refused ${log.refused.length}`, log.errors.slice(0, 3));
      if (log.modes) for (const r of [...log.modes.room, ...log.modes.lens].filter((r) => !r.ok)) console.log('  NOT OK', JSON.stringify(r).slice(0, 700));
      await context.close();
    }
  } finally {
    await wk.close();
  }
}
server.kill();
report.ok = report.runs.every((r) => r.ok);
const file = `${OUT}/check${QUICK ? '-quick' : ''}.json`;
writeFileSync(`${file}.tmp`, JSON.stringify(report, null, 1));
renameSync(`${file}.tmp`, file);
console.log(report.ok ? 'ALL OK' : 'NOT ALL OK', file);
void existsSync;
process.exit(report.ok ? 0 : 1);
