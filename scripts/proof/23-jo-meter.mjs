// Step 23 of the proof: Jo's meter (proof/meter.js), played and checked.
//
//   node scripts/proof/23-jo-meter.mjs [out dir=docs/proof/jo-meter] [only: rules|look|lamp|show|scare|calm|webkit|game]
//
// proof/ is served under the locked-down policy (connect-src 'none') and opened without a window, muted: real
// Chrome at 1440x900 (mouse and keys), at 390x844 and at 844x390 (touch), and WebKit at 1440x900.
//
//   rules   the Scare pad's two modes by meter.js alone, with a stand-in for Jo: in the room, at him and seen, it
//           is the strongest fright; unseen, aimed elsewhere, or at the camera, it is nothing
//   look    at each of the three sizes: the card is whole and on the page, over the pads, off the Prepare strip,
//           off the room on a phone held upright; its words are dark on its cream; pictures of it calm, uneasy,
//           scared, leaving and gone
//   lamp    a run with the lamp cut three times: he wonders, gets up and switches it on, twice; the third time he
//           kicks it over. Before it, in Prepare and through the count, the same things are done and nothing moves
//   show    a run where she shows herself where he can see her: he starts, leaves, is gone. Then Start over
//   scare   a run with only the Scare pad, he on the couch with his back to her (she hidden, then shown behind him)
//   calm    a run with one cut that is put right at once: the bar comes back down to where it rests
//   webkit  the show run again, in WebKit
//   game    the whole game's own card (dist/, as built), calm, curious, uneasy and scared, to set beside it
//
// In every run the meter's numbers are read four times a second against what Jo is doing (printed, and kept in
// meter.json). Pictures and meter.json go to the out dir.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [OUT = 'docs/proof/jo-meter', only = ''] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const want = (what) => !only || only.split(',').includes(what);
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7700 + Math.floor(Math.random() * 200);
const servers = [spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' })];
if (want('game') && existsSync('dist/index.html')) servers.push(spawn('node', ['scripts/serve-static.mjs', 'dist', String(PORT + 1)], { stdio: 'ignore' }));
// (whatever happens, the servers do not outlive this)
process.on('exit', () => servers.forEach((s) => s.kill()));
await new Promise((r) => setTimeout(r, 700));
const CHROME = { headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] };
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
  side: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};
const report = { made: new Date().toISOString(), policy: CSP, runs: [] };
let failed = 0;

/** A page of the proof, begun (the first tap made), with what went wrong on it collected. */
async function open(browser, size, name) {
  const context = await browser.newContext(SIZES[size]);
  const page = await context.newPage();
  const log = { run: name, size, errors: [], refused: [], checks: {}, samples: [] };
  report.runs.push(log);
  page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? log.refused : log.errors).push(m.text().slice(0, 240));
  });
  page.on('requestfailed', (r) => log.refused.push(`${r.url().replace(/^http:\/\/[^/]+/, '')} ${r.failure()?.errorText ?? ''}`));
  const touch = !!SIZES[size].hasTouch;
  const tap = (sel) => (touch ? page.tap(sel) : page.click(sel));
  const ok = (what, pass, detail) => {
    log.checks[what] = detail === undefined ? !!pass : { ok: !!pass, ...detail };
    if (!pass) {
      failed++;
      console.log('  NOT OK', name, '|', what, JSON.stringify(detail ?? ''));
    }
  };
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 120000 });
  ok('loaded', !(await page.evaluate(() => document.getElementById('failed')?.textContent)), { failed: await page.evaluate(() => window.__proof.loads.failed) });
  await page.waitForTimeout(300);
  await tap('#begin');
  await page.waitForTimeout(900);
  return { context, page, log, tap, ok, size, name };
}
/** What the meter holds and shows at this moment, against what Jo is doing. */
const read = (page) => page.evaluate(() => {
  const P = window.__proof;
  const s = P.state();
  const man = P.man();
  const m = P.meter();
  const el = document.getElementById('jo-meter');
  const shown = (sel) => getComputedStyle(el.querySelector(sel)).display !== 'none';
  return {
    t: +s.time.toFixed(2), phase: s.phase, jo: man.gone ? 'gone' : man.state, then: man.state === 'walk' ? man.walk?.then ?? null : null, anger: man.anger, fright: !!man.fright, broken: !!man.broken,
    lampOn: s.lampOn, ghost: s.ghost, inSight: !!s.her?.inSight, scaring: !!P.scaring?.(),
    activity: m.activity, mood: m.mood, word: m.word, level: m.level, suspicion: +m.suspicion.toFixed(4), curiosity: +m.curiosity.toFixed(4), distress: +m.distress.toFixed(4), wantsOut: m.wantsOut,
    events: m.events.map((e) => `${e.kind}x${e.rep}`),
    card: { mood: el.dataset.mood, word: el.querySelector('.mood').textContent, bar: el.querySelector('.mood-bar i').style.width, barShown: shown('.mood-bar'), goneShown: shown('.gone'), label: el.getAttribute('aria-label') },
  };
});
const line = (r) => `${String(r.t).padStart(7)} ${r.phase.padEnd(7)} jo ${(r.jo + (r.then ? `>${r.then}` : '')).padEnd(13)} lamp ${r.lampOn ? 'on ' : 'out'} | ${r.activity.padEnd(11)} ${(r.word + ' ' + Math.round(r.level * 100) + '%').padEnd(14)} s ${r.suspicion.toFixed(3)} c ${r.curiosity.toFixed(3)} d ${r.distress.toFixed(3)} | ${r.events.join(' ')}`;
/** Reads four times a second until `until(reading)` says so (or `most` seconds are up). All readings are kept. */
async function watch(run, until, most, quiet = false) {
  const got = [];
  const t0 = Date.now();
  let last = '';
  for (;;) {
    const r = await read(run.page);
    got.push(r);
    run.log.samples.push(r);
    const now = `${r.jo}|${r.then}|${r.word}|${r.level}|${r.events.length}|${r.lampOn}`;
    // (printed when something has changed, and once a second anyway)
    if (!quiet && (now !== last || got.length % 4 === 0)) console.log('   ', line(r));
    last = now;
    if (until(r, got)) return got;
    if ((Date.now() - t0) / 1000 > most) return got;
    await run.page.waitForTimeout(250);
  }
}
/** The card agrees with the numbers: the word, the colour, the bar's length. */
const agrees = (r) => r.card.word === r.word && r.card.mood === r.mood && r.card.bar === `${Math.round(r.level * 100)}%` && r.card.barShown === (r.mood !== 'gone') && r.card.goneShown === (r.mood === 'gone');
const untouched = (r) => r.word === 'calm' && r.level === 0.12 && r.suspicion === 0 && r.curiosity === 0 && r.distress === 0 && r.events.length === 0 && r.card.bar === '12%' && r.card.mood === 'calm';
/** Where she is put: before Jo, between the couch and the television; and behind the couch, at his back. */
const BEFORE = { x: 2.7, z: 1.15 };
async function behind(page) {
  return page.evaluate(() => {
    const P = window.__proof;
    const man = P.man();
    const floor = P.her.floor();
    // (the open floor behind the couch, nearest his back, that he cannot see)
    let best = null;
    for (let z = man.seat.z + 0.6; z < man.seat.z + 2.4; z += 0.1) {
      for (let x = man.seat.x - 1; x < man.seat.x + 1.5; x += 0.1) {
        if (man.sees(x, z)) continue;
        if (floor.clear && !floor.clear(x, z, x + 0.01, z + 0.01)) continue;
        const d = Math.hypot(x - man.seat.x, z - (man.seat.z + 1.2));
        if (!best || d < best.d) best = { x, z, d };
      }
    }
    return best ?? { x: man.seat.x, z: man.seat.z + 1.2 };
  });
}
const place = (page, to) => page.evaluate((p) => window.__proof.her.place({ x: p.x, z: p.z }), to);
/** Ready, the count, the run. Returns what was read while it counted. */
async function start(run) {
  await run.tap('#ready');
  const counted = await watch(run, (r) => r.phase === 'run', 12, true);
  await run.page.waitForTimeout(700);
  return counted;
}
const finish = (run) => {
  run.ok('the card always agrees with the numbers', run.log.samples.every(agrees), { off: run.log.samples.filter((r) => !agrees(r)).slice(0, 3) });
  run.ok('no page error', run.log.errors.length === 0, { errors: run.log.errors });
  // (Under connect-src 'none' the page's sound files are refused, as the proof's own check says: docs/proof/README.md.
  // Anything else refused is a fault, and so is anything of the meter's.)
  const other = run.log.refused.filter((t) => !/audio\/|\.mp3|\.ogg|\.wav|connect-src/i.test(t) || /meter|ui\/jo/i.test(t));
  run.ok('nothing of the meter refused', other.length === 0, { refused: other, sound: run.log.refused.length - other.length });
  console.log(`  ${run.name}: ${Object.values(run.log.checks).filter((c) => c === true || c?.ok).length} of ${Object.keys(run.log.checks).length} ok`);
};

// ------------------------------------------------------------------ the Scare pad's two modes, by the rules alone
// (meter.js with no page: a stand-in for Jo, and the scare told as scare.js is to tell it: { mode, time, facingJo }.)
if (want('rules')) {
  console.log('rules: the Scare pad in the room and at the camera');
  const { JoMeter } = await import(new URL('../../proof/meter.js', import.meta.url).href);
  const log = { run: 'rules', size: 'none', errors: [], refused: [], checks: {}, samples: [] };
  report.runs.push(log);
  const ok = (what, pass, detail) => {
    log.checks[what] = { ok: !!pass, ...detail };
    if (!pass) {
      failed++;
      console.log('  NOT OK rules |', what, JSON.stringify(detail ?? ''));
    }
  };
  const jo = (over = {}) => ({ state: 'sit', gone: false, fright: null, broken: false, walk: null, next: null, sees: () => true, ...over });
  const world = (over = {}) => ({ run: true, lampOn: true, showing: false, her: null, scare: null, ...over });
  const steps = (m, man, w, seconds = 0.5) => {
    for (let i = 0; i < seconds * 60; i++) m.step(1 / 60, man, w);
    return m.read();
  };
  const her = { x: 2.7, z: 1.15 };
  // at the camera: nothing, seen or not, frightened already or not
  let m = new JoMeter(null);
  let r = steps(m, jo(), world({ her, showing: true, scare: { mode: 'lens', time: 1, facingJo: true } }));
  ok('a scare at the camera, he calm: nothing', r.events.length === 0 && r.level === 0.12 && r.word === 'calm', { events: r.events.length });
  // in the room, unseen (his back to her), or not aimed at him: nothing
  m = new JoMeter(null);
  r = steps(m, jo({ sees: () => false }), world({ her, showing: true, scare: { mode: 'room', time: 1, facingJo: true } }), 2);
  ok('a scream in the room he cannot see: nothing', r.events.length === 0 && r.word === 'calm', { events: r.events.length });
  m = new JoMeter(null);
  r = steps(m, jo(), world({ her, showing: true, scare: { mode: 'room', time: 1, facingJo: false } }), 2);
  ok('a scream in the room aimed elsewhere: nothing of its own', r.events.length === 0, { events: r.events.length });
  // in the room, at him, seen, and it is what makes him start (jo.js sets his fright): the ghost, once, whole
  m = new JoMeter(null);
  steps(m, jo(), world({ her, showing: true, scare: { mode: 'room', time: 1, facingJo: true } }), 0.1);
  r = steps(m, jo({ state: 'recoil', fright: { at: [0, 0, 0] } }), world({ her, showing: true, scare: { mode: 'room', time: 1, facingJo: true } }), 0.5);
  ok('a scream at him that makes him start: the ghost, once, whole', r.events.length === 1 && r.events[0].kind === 'ghost' && r.events[0].rep === 1 && r.word === 'scared' && r.level >= 0.7 && Math.abs(r.distress - 0.38) < 1e-9, { events: r.events.map((e) => `${e.kind}x${e.rep}`), distress: r.distress });
  // he has started at her already; she screams at him again, in his sight: the ghost again (a second showing: half)
  const frightened = jo({ state: 'recoil', fright: { at: [0, 0, 0] } });
  m = new JoMeter(null);
  steps(m, frightened, world({ her, showing: true }), 0.5);
  const before = m.read();
  r = steps(m, frightened, world({ her, showing: true, scare: { mode: 'room', time: 2, facingJo: true } }), 0.5);
  ok('a scream at him when he has seen her already: the ghost again, at half, on top', r.events.length === 2 && r.events[1].kind === 'ghost' && r.events[1].rep === 0.5 && r.distress > before.distress + 0.25 && r.suspicion >= before.suspicion, { events: r.events.map((e) => `${e.kind}x${e.rep}`), distress: [before.distress, r.distress] });
  // the same press goes on being told for as long as scare.js tells it: it is one scream, not many
  r = steps(m, frightened, world({ her, showing: true, scare: { mode: 'room', time: 2, facingJo: true } }), 3);
  ok('one press is one scream, however long it is told', r.events.length === 2, { events: r.events.length });
  // she hidden, drawn only for the scream (her given for those frames, a few frames after the press)
  m = new JoMeter(null);
  steps(m, frightened, world({ her, showing: true }), 0.5);
  steps(m, frightened, world({ her: null, showing: false, scare: { mode: 'room', time: 3, facingJo: true } }), 0.2);
  r = steps(m, frightened, world({ her, showing: false, scare: { mode: 'room', time: 3, facingJo: true } }), 0.5);
  ok('she hidden, drawn for the scream a moment after the press: counted', r.events.length === 2 && r.events[1].kind === 'ghost', { events: r.events.map((e) => `${e.kind}x${e.rep}`) });
  // at the camera after he has started: still nothing
  m = new JoMeter(null);
  steps(m, frightened, world({ her, showing: true }), 0.5);
  r = steps(m, frightened, world({ her, showing: true, scare: { mode: 'lens', time: 4, facingJo: true } }), 2);
  ok('a scare at the camera after he has started: nothing more', r.events.length === 1, { events: r.events.length });
  // Prepare: nothing at all
  m = new JoMeter(null);
  r = steps(m, jo({ state: 'recoil', fright: { at: [0, 0, 0] } }), world({ run: false, her, showing: true, lampOn: false, scare: { mode: 'room', time: 5, facingJo: true } }), 2);
  ok('outside a run nothing moves, whatever is told', r.events.length === 0 && r.level === 0.12 && r.suspicion === 0, { events: r.events.length });
  console.log(`  rules: ${Object.values(log.checks).filter((c) => c.ok).length} of ${Object.keys(log.checks).length} ok`);
}

const chrome = await chromium.launch(CHROME);
try {
  // ------------------------------------------------------------------ how it sits on the page, at three sizes
  if (want('look')) {
    for (const size of Object.keys(SIZES)) {
      console.log(`look, ${size}`);
      const run = await open(chrome, size, `look-${size}`);
      const { page, ok } = run;
      const boxes = () => page.evaluate(() => {
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };
        };
        const el = document.getElementById('jo-meter');
        const lum = (c) => {
          const v = c.match(/[\d.]+/g).slice(0, 3).map((n) => Number(n) / 255).map((u) => (u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
          return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
        };
        const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
        const paper = getComputedStyle(el).backgroundColor;
        const who = el.querySelector('.who b');
        const gone = el.querySelector('.gone');
        return {
          meter: box(el), deck: box(document.getElementById('deck')), stage: box(document.getElementById('stage')), view: box(document.getElementById('view')),
          pads: [...document.querySelectorAll('#deck button')].map((b) => ({ id: b.id, ...box(b) })),
          portrait: { ...box(el.querySelector('.portrait')), loaded: el.querySelector('img').naturalWidth },
          // (every word the card can carry, each measured as written against the room the card has for it; put back at once)
          cut: (() => {
            const mood = el.querySelector('.mood');
            const was = mood.textContent;
            const cut = [];
            for (const word of ['calm', 'curious', 'uneasy', 'scared', 'wants out', 'leaving', 'gone']) {
              mood.textContent = word;
              const range = document.createRange();
              range.selectNodeContents(mood);
              if (range.getBoundingClientRect().width > mood.getBoundingClientRect().width + 0.05) cut.push(word);
            }
            mood.textContent = was;
            return cut.length ? cut : false;
          })(),
          goneCut: getComputedStyle(gone).display !== 'none' && gone.scrollWidth > gone.clientWidth + 1,
          contrast: { name: ratio(getComputedStyle(who).color, paper), word: ratio(getComputedStyle(el.querySelector('.mood')).color, paper), gone: ratio(getComputedStyle(gone).color, paper) },
          vw: innerWidth, vh: innerHeight,
        };
      });
      const check = async (when) => {
        const b = await boxes();
        const inside = (r) => r.x >= 0 && r.y >= 0 && r.r <= b.vw + 0.5 && r.b <= b.vh + 0.5;
        const apart = (p, q) => p.r <= q.x + 0.5 || q.r <= p.x + 0.5 || p.b <= q.y + 0.5 || q.b <= p.y + 0.5;
        ok(`${when}: the card is whole, on the page, in the pads' card`, inside(b.meter) && b.meter.w >= 100 && b.meter.h >= 34 && b.meter.x >= b.deck.x && b.meter.r <= b.deck.r && b.meter.y >= b.deck.y, { meter: [b.meter.x, b.meter.y, b.meter.w, b.meter.h].map(Math.round) });
        ok(`${when}: it is over the pads, and every pad is whole and on the page`, b.pads.every((p) => p.y >= b.meter.b && inside(p) && p.w >= 44 && p.h >= 36), { pads: b.pads.map((p) => `${p.id} ${Math.round(p.w)}x${Math.round(p.h)} at ${Math.round(p.x)},${Math.round(p.y)}`) });
        ok(`${when}: the Prepare strip and the pads' card do not touch`, apart(b.stage, b.deck) && inside(b.stage), { stage: [b.stage.x, b.stage.y, b.stage.w, b.stage.h].map(Math.round), deck: [b.deck.x, b.deck.y, b.deck.w, b.deck.h].map(Math.round) });
        if (size === 'phone') ok(`${when}: nothing of it lies on the room (the room ends over the strip)`, b.view.b <= b.stage.y + 0.5 && b.view.h >= 0.5625 * b.vw - 1, { roomBottom: Math.round(b.view.b), stripTop: Math.round(b.stage.y), roomHeight: Math.round(b.view.h) });
        else ok(`${when}: on the right, with the pads`, b.meter.x > b.vw * 0.6, { x: Math.round(b.meter.x) });
        ok(`${when}: his portrait is there, and no word is cut`, b.portrait.loaded > 0 && b.portrait.w >= 24 && !b.cut && !b.goneCut, { portrait: b.portrait.loaded, cut: b.cut, goneCut: b.goneCut });
        ok(`${when}: dark on cream (4.5 to 1 at least)`, b.contrast.name >= 4.5 && b.contrast.word >= 4.5 && b.contrast.gone >= 4.5, { name: +b.contrast.name.toFixed(1), word: +b.contrast.word.toFixed(1), gone: +b.contrast.gone.toFixed(1) });
        return b;
      };
      const shot = async (what) => {
        await page.screenshot({ path: `${OUT}/${size}-${what}.png` });
        await page.locator('#deck').screenshot({ path: `${OUT}/${size}-${what}-pads.png` });
        await page.locator('#jo-meter').screenshot({ path: `${OUT}/${size}-${what}-card.png` });
      };
      await check('prepare');
      await shot('1-prepare-calm');
      // ---- one run, for the pictures: a cut (curious, then uneasy), then she shows herself (scared, leaving, gone)
      await place(page, BEFORE);
      await start(run);
      await check('run');
      await run.tap('#pad-lamp');
      await watch(run, (r) => r.word === 'curious', 14, true);
      await page.waitForTimeout(500);
      await check('curious');
      await shot('2-run-curious');
      await watch(run, (r) => r.word === 'uneasy', 14, true);
      await page.waitForTimeout(500);
      await shot('3-run-uneasy');
      await watch(run, (r) => r.jo === 'sit', 20, true);
      await run.tap('#pad-ghost');
      await watch(run, (r) => r.word === 'scared', 6, true);
      await page.waitForTimeout(350);
      await check('scared');
      await shot('4-run-scared');
      await watch(run, (r) => r.word === 'leaving', 10, true);
      await page.waitForTimeout(350);
      await shot('5-run-leaving');
      const end = await watch(run, (r) => r.jo === 'gone', 14, true);
      await page.waitForTimeout(500);
      ok('gone at the end of it', end.at(-1).mood === 'gone', { last: end.at(-1).word });
      await check('gone');
      await shot('6-run-gone');
      finish(run);
      await run.context.close();
    }
  }

  // ------------------------------------------------------------------ the lamp, three times
  if (want('lamp')) {
    console.log('lamp: cut three times');
    const run = await open(chrome, 'desktop', 'lamp');
    const { page, ok } = run;
    // ---- Prepare: the lamp cut and she shown before his eyes, and the meter does not move
    const p0 = await read(page);
    ok('prepare: calm, at rest', untouched(p0), { word: p0.word, level: p0.level });
    await place(page, BEFORE);
    await run.tap('#pad-ghost');
    await run.tap('#pad-lamp');
    const prep = await watch(run, () => false, 2.5);
    ok('prepare: the lamp cut and she before him, and nothing moves', prep.every(untouched) && prep.at(-1).inSight && !prep.at(-1).lampOn && prep.at(-1).ghost, { inSight: prep.at(-1).inSight, lampOn: prep.at(-1).lampOn });
    // ---- the count: still nothing
    await place(page, await behind(page));
    const counted = await start(run);
    ok('the count: nothing moves', counted.filter((r) => r.phase === 'count').length >= 8 && counted.filter((r) => r.phase !== 'run').every(untouched), { read: counted.length });
    const r0 = await read(page);
    ok('the run begins calm', untouched(r0) && r0.phase === 'run' && r0.lampOn && !r0.ghost, { word: r0.word, level: r0.level });
    // ---- the cuts
    const cuts = [];
    for (let n = 1; n <= 3; n++) {
      console.log(`  cut ${n}`);
      const before = await read(page);
      await run.tap('#pad-lamp');
      // (until he is back on the couch with nothing more to do about it)
      const got = await watch(run, (r, all) => all.length > 8 && r.jo === 'sit' && (r.lampOn || r.broken), 45);
      cuts.push({ before, got });
      const first = got[1] ?? got[0];
      const after = got.at(-1);
      ok(`cut ${n}: it lands at once (lightcut, at ${[1, 0.5, 0.3][n - 1]})`, first.events.at(-1) === `lightcutx${[1, 0.5, 0.3][n - 1]}` && first.suspicion > before.suspicion && first.curiosity > before.curiosity && first.distress > before.distress && first.level > (n === 1 ? 0.12 : 0) && first.level >= before.level, { before: [before.word, before.level], first: [first.word, first.level], s: [before.suspicion, first.suspicion], d: [before.distress, first.distress] });
      ok(`cut ${n}: he wonders, and the card says nothing new of what he does (looking up)`, got.some((r) => (r.jo === 'wonder' || r.jo === 'ponder') && r.activity === 'notice'), {});
      ok(`cut ${n}: on his way to the lamp he is curious, gold, 40% or more`, got.filter((r) => r.jo === 'rise' || (r.jo === 'walk' && (r.then === 'reach' || r.then === 'kick'))).length > 2 && got.filter((r) => r.jo === 'rise' || (r.jo === 'walk' && (r.then === 'reach' || r.then === 'kick'))).every((r) => r.word === 'curious' && r.mood === 'uneasy' && r.level >= 0.4), {});
      if (n < 3) ok(`cut ${n}: he switches it on, has found nothing, and sits down uneasy at 45% or more`, got.some((r) => r.jo === 'reach') && after.lampOn && after.events.at(-1) === 'nothingx1' && after.word === 'uneasy' && after.level >= 0.45 && after.curiosity === 0, { after: [after.word, after.level, after.suspicion] });
      else ok('cut 3: he kicks it over, that ends it (nothing found), and he sits down uneasy at 65% or more', got.some((r) => r.jo === 'kick') && after.broken && !after.lampOn && after.events.at(-1) === 'nothingx1' && after.word === 'uneasy' && after.level >= 0.65, { after: [after.word, after.level, after.suspicion] });
    }
    ok('each cut leaves him further along than the one before', cuts[1].got.at(-1).level > cuts[0].got.at(-1).level && cuts[2].got.at(-1).level > cuts[1].got.at(-1).level && cuts[2].got.at(-1).suspicion > cuts[1].got.at(-1).suspicion, { levels: cuts.map((c) => c.got.at(-1).level) });
    ok('the lamp alone never frightens him', run.log.samples.every((r) => r.mood !== 'scared' && r.mood !== 'gone' && !r.fright), {});
    // ---- nothing happens: it wears off
    console.log('  nothing happens for 12 seconds');
    const a = await read(page);
    const rest = await watch(run, () => false, 12, true);
    const b = rest.at(-1);
    ok('left alone, no number rises, what is above nothing comes down, and the bar does not rise', b.suspicion < a.suspicion && b.distress <= a.distress && (a.distress === 0 || b.distress < a.distress) && b.curiosity <= a.curiosity && rest.every((r, i) => i === 0 || r.level <= rest[i - 1].level), { from: [a.suspicion, a.curiosity, a.distress], to: [b.suspicion, b.curiosity, b.distress] });
    await page.screenshot({ path: `${OUT}/lamp-after-three-cuts.png` });
    // ---- Start over
    await run.tap('#pad-again');
    await watch(run, (r) => r.phase === 'prepare', 5, true);
    await page.waitForTimeout(600);
    const again = await read(page);
    ok('Start over puts it back', untouched(again) && again.phase === 'prepare', { word: again.word, level: again.level, events: again.events });
    finish(run);
    await run.context.close();
  }

  // ------------------------------------------------------------------ she shows herself to him
  const show = async (browser, name) => {
    console.log(`${name}: she shows herself where he can see her`);
    const run = await open(browser, 'desktop', name);
    const { page, ok } = run;
    await place(page, BEFORE);
    await start(run);
    const r0 = await read(page);
    ok('the run begins calm, she hidden', untouched(r0) && !r0.ghost, { word: r0.word });
    await run.tap('#pad-ghost');
    const got = await watch(run, (r) => r.jo === 'gone', 20);
    await page.waitForTimeout(400);
    const end = await read(page);
    run.log.samples.push(end);
    const start1 = got.find((r) => r.fright);
    ok('it does not move before he starts at her', got.filter((r) => !r.fright).every(untouched), {});
    ok('he starts: the ghost lands whole (distress 0.38, suspicion 0.6), scared, vermilion, 70%', !!start1 && start1.events[0] === 'ghostx1' && start1.distress >= 0.36 && start1.suspicion >= 0.59 && start1.word === 'scared' && start1.mood === 'scared' && start1.level >= 0.7, { first: start1 && [start1.jo, start1.word, start1.level, start1.distress] });
    ok('while he recoils and gets up: scared', got.filter((r) => r.fright && r.jo !== 'walk' && r.jo !== 'gone').every((r) => r.word === 'scared' && r.level >= 0.7) && got.some((r) => r.jo === 'recoil'), {});
    ok('on his way out: leaving, the bar full', got.filter((r) => r.jo === 'walk' && r.then === 'gone').length > 2 && got.filter((r) => r.jo === 'walk' && r.then === 'gone').every((r) => r.word === 'leaving' && r.level === 1 && r.mood === 'scared'), {});
    ok('his distress does not wear off while he sees her or leaves', got.filter((r) => r.fright).every((r, i, all) => i === 0 || r.distress >= all[i - 1].distress - 0.012), {});
    ok('gone: the word, no bar, the door and "left the house"', end.mood === 'gone' && end.word === 'gone' && end.level === 0 && !end.card.barShown && end.card.goneShown && /left the house/.test(end.card.label), { card: end.card });
    await page.screenshot({ path: `${OUT}/${name}-gone.png` });
    // (gone, nothing moves it any more)
    await run.tap('#pad-lamp');
    await page.waitForTimeout(700);
    const dead = await read(page);
    ok('gone, the lamp cut moves nothing', dead.events.length === end.events.length && dead.mood === 'gone', { events: dead.events });
    await run.tap('#pad-again');
    await watch(run, (r) => r.phase === 'prepare', 5, true);
    await page.waitForTimeout(600);
    const again = await read(page);
    ok('Start over puts it back: calm, the bar at rest, he on the couch', untouched(again) && again.jo === 'sit' && again.card.barShown && !again.card.goneShown, { word: again.word, level: again.level });
    finish(run);
    await run.context.close();
  };
  if (want('show')) await show(chrome, 'show');

  // ------------------------------------------------------------------ only the Scare pad, his back to her
  if (want('scare')) {
    console.log('scare: only the Scare pad, he with his back to her');
    const run = await open(chrome, 'desktop', 'scare');
    const { page, ok } = run;
    const at = await behind(page);
    await place(page, at);
    await start(run);
    const r0 = await read(page);
    ok('the run begins calm; she is behind him, out of his sight', untouched(r0) && !r0.inSight, { her: at, inSight: r0.inSight });
    // ---- she hidden
    await run.tap('#pad-scare');
    const one = await watch(run, () => false, 3.2);
    ok('Scare, she hidden: her face showed', one.some((r) => r.scaring), {});
    ok('Scare, she hidden: the meter did not move', one.every(untouched) && one.every((r) => r.jo === 'sit'), { last: [one.at(-1).word, one.at(-1).level] });
    if ((await read(page)).scaring) await run.tap('#pad-scare');
    await page.waitForTimeout(600);
    // ---- she shown, behind him
    await run.tap('#pad-ghost');
    await page.waitForTimeout(1500);
    const shown = await read(page);
    ok('she is shown behind him: he sits on, and the meter has not moved', untouched(shown) && shown.ghost && !shown.inSight && shown.jo === 'sit', { inSight: shown.inSight, jo: shown.jo });
    await run.tap('#pad-scare');
    const two = await watch(run, () => false, 3.2);
    ok('Scare, she shown behind him: the meter did not move', two.every(untouched) && two.every((r) => r.jo === 'sit' && !r.fright), { last: [two.at(-1).word, two.at(-1).level], scaring: two.some((r) => r.scaring) });
    await page.screenshot({ path: `${OUT}/scare-only-untouched.png` });
    finish(run);
    await run.context.close();
  }

  // ------------------------------------------------------------------ calm comes back
  if (want('calm')) {
    console.log('calm: one cut, put right at once');
    const run = await open(chrome, 'desktop', 'calm');
    const { page, ok } = run;
    await place(page, await behind(page));
    await start(run);
    await run.tap('#pad-lamp');
    await page.waitForTimeout(1000);
    const up = await read(page);
    await run.tap('#pad-lamp');
    ok('the cut raised it (calm still, 20%)', up.level > 0.12 && up.events[0] === 'lightcutx1', { word: up.word, level: up.level });
    const got = await watch(run, (r) => r.level === 0.12, 40);
    const end = got.at(-1);
    ok('with the lamp back and nothing more, it comes down to where it rests (12%), calm', end.level === 0.12 && end.word === 'calm' && end.jo === 'sit' && got.every((r, i) => i === 0 || r.level <= got[i - 1].level), { seconds: +(end.t - up.t).toFixed(1), numbers: [end.suspicion, end.curiosity, end.distress] });
    finish(run);
    await run.context.close();
  }
} finally {
  await chrome.close();
}

// ------------------------------------------------------------------ WebKit
if (want('webkit')) {
  const wk = await webkit.launch({ headless: true });
  try {
    // (the show run again, as defined above for Chrome)
    console.log('webkit: she shows herself where he can see her');
    const run = await open(wk, 'desktop', 'webkit-show');
    const { page, ok } = run;
    await place(page, BEFORE);
    await start(run);
    ok('the run begins calm', untouched(await read(page)), {});
    await run.tap('#pad-lamp');
    const lampGot = await watch(run, (r, all) => all.length > 8 && r.jo === 'sit' && r.lampOn, 45);
    ok('one cut: curious on the way, uneasy after', lampGot.some((r) => r.word === 'curious') && lampGot.at(-1).word === 'uneasy' && lampGot.at(-1).events.join() === 'lightcutx1,nothingx1', { events: lampGot.at(-1).events });
    await run.tap('#pad-ghost');
    const got = await watch(run, (r) => r.jo === 'gone', 20);
    ok('scared, leaving, gone', got.some((r) => r.word === 'scared') && got.some((r) => r.word === 'leaving') && got.at(-1).mood === 'gone' && !got.at(-1).card.barShown, { last: got.at(-1).card });
    await page.screenshot({ path: `${OUT}/webkit-gone.png` });
    await run.tap('#pad-again');
    await watch(run, (r) => r.phase === 'prepare', 5, true);
    await page.waitForTimeout(600);
    ok('Start over puts it back', untouched(await read(page)), {});
    finish(run);
    await run.context.close();
  } finally {
    await wk.close();
  }
}

// ------------------------------------------------------------------ the whole game's card, to set beside it
if (want('game') && servers.length > 1) {
  console.log("game: the whole game's card");
  const browser = await chromium.launch(CHROME);
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
    await page.goto(`http://127.0.0.1:${PORT + 1}/?intro=0&count=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.__rts, null, { timeout: 120000 });
    await page.waitForTimeout(7000);
    const jo = () => page.evaluate(() => {
      const p = document.querySelector('.person[data-id="jo"]');
      return { word: p.querySelector('.mood').textContent, mood: p.dataset.mood, bar: p.querySelector('.mood-bar i').style.width, activity: window.__rts.state().jo.activity };
    });
    const shot = async (what) => {
      await page.screenshot({ path: `${OUT}/game-${what}.png` });
      await page.locator('.person[data-id="jo"]').screenshot({ path: `${OUT}/game-${what}-card.png` });
      console.log('   ', what, JSON.stringify(await jo()));
    };
    const until = async (fn, most) => {
      for (let i = 0; i < most * 4; i++) {
        if (fn(await jo())) return true;
        await page.waitForTimeout(250);
      }
      return false;
    };
    await page.click('#btn-pause');
    await page.waitForTimeout(1200);
    await shot('1-calm');
    await page.click('#pads .pad[data-act="lamp"]');
    await until((j) => j.word === 'curious', 8);
    await page.waitForTimeout(400);
    await shot('2-curious');
    await until((j) => j.word === 'uneasy', 10);
    await page.waitForTimeout(400);
    await shot('3-uneasy');
    await page.click('#pads .pad[data-act="ghost"]');
    await until((j) => j.word === 'scared', 20);
    await page.waitForTimeout(400);
    await shot('4-scared');
    report.game = await jo();
    // ---- the two side by side: the whole game's card over this page's, moment by moment (compare.png)
    const pic = (f) => (f && existsSync(`${OUT}/${f}`) ? `data:image/png;base64,${readFileSync(`${OUT}/${f}`).toString('base64')}` : '');
    const rows = [['calm', 'game-1-calm-card.png', 'desktop-1-prepare-calm-card.png', 'phone-1-prepare-calm-card.png', 'side-1-prepare-calm-card.png'], ['curious', 'game-2-curious-card.png', 'desktop-2-run-curious-card.png', 'phone-2-run-curious-card.png', 'side-2-run-curious-card.png'], ['uneasy', 'game-3-uneasy-card.png', 'desktop-3-run-uneasy-card.png', 'phone-3-run-uneasy-card.png', 'side-3-run-uneasy-card.png'], ['scared', 'game-4-scared-card.png', 'desktop-4-run-scared-card.png', 'phone-4-run-scared-card.png', 'side-4-run-scared-card.png'], ['leaving', '', 'desktop-5-run-leaving-card.png', 'phone-5-run-leaving-card.png', 'side-5-run-leaving-card.png'], ['gone', '', 'desktop-6-run-gone-card.png', 'phone-6-run-gone-card.png', 'side-6-run-gone-card.png']];
    const sheet = await (await browser.newContext({ viewport: { width: 1180, height: 620 }, deviceScaleFactor: 2 })).newPage();
    const cell = (f, w) => (pic(f) ? `<td><img src="${pic(f)}" style="width:${w}px"></td>` : '<td class="none">not reached in this capture</td>');
    await sheet.setContent(`<style>body{margin:0;padding:18px;background:#17153f;color:#f3ead6;font:600 13px system-ui}table{border-collapse:collapse}td,th{padding:8px 12px;text-align:left;vertical-align:middle}th{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#cfc9e6}.none{color:#cfc9e6;font-weight:400}</style><table><tr><th></th><th>the whole game, 1440x900</th><th>this room, 1440x900</th><th>this room, phone upright 390x844</th><th>this room, phone on its side 844x390</th></tr>${rows.map(([name, g, d, p2, s2]) => `<tr><td>${name}</td>${cell(g, 170)}${cell(d, 156)}${cell(p2, 362)}${cell(s2, 114)}</tr>`).join('')}</table>`);
    await sheet.locator('table').screenshot({ path: `${OUT}/compare.png` });
  } finally {
    await browser.close();
  }
}

for (const s of servers) s.kill();
writeFileSync(`${OUT}/meter.json`, JSON.stringify(report, null, 1));
const all = report.runs.flatMap((r) => Object.values(r.checks));
console.log(`\n${all.filter((c) => c === true || c?.ok).length} of ${all.length} checks ok${failed ? `, ${failed} NOT OK` : ''}. ${OUT}/meter.json`);
process.exit(failed ? 1 : 0);
