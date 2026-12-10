// Step 28 of the proof: the Voice pad (docs/proof/voice/PLAN.md), played by the page's own autopilot
// (window.__proof: no clicks, no taps, no keys).
//
//   node scripts/proof/28-voice-check.mjs [out dir=docs/proof/voice/play] [--chrome-only]
//
// proof/ is served under the locked-down policy (connect-src 'none'), opened without a window, muted, in Chrome and
// WebKit at 1440x900 and 390x844. In each:
//
//   pad      the Voice pad is there, on the right, between Scare and Start over, inside the page, over no other pad
//   load     assets/audio/voice.js is asked for and comes (200), and is decoded (her takes) within 15 s of Begin
//   prepare  five presses before the run: each sounds within one frame of the press (the sound's start on the
//            context's clock, and the press on the page's), Jo takes none of them (no step, no 'voice' on the meter)
//   variety  over all presses: no take again within three, the pitch never within half a semitone of the last
//   ladder   a run, she hidden behind the couch (out of his sight): presses, one each time he has settled again.
//            His steps in order: 1st the television hushed and no line; 2nd "Hello?"; 3rd "Mara?" (and he stands,
//            seated); then shaken lines, or a bolt. The meter takes 'voice' each time: by 1, 0.5, 0.3, 0.3 ...,
//            each landing (distress / repeat / the edge's amplification) 0.12, above a glimpse's 0.06, below a
//            heard scream's 0.22
//   gap      two presses 0.5 s apart: two takes said, one step taken
//   errors   0 page errors, 0 console errors, 0 refused, 0 trusted clicks or taps on the page
//
// Writes voice-play.json and a picture of the pads at each size to the out dir. Exit 1 if anything fails.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? 'docs/proof/voice/play';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7700 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 700));
const CHROME = { headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] };
const SIZES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};
const BEHIND = { x: 2.6, z: 3.75, yaw: 0 };
const GLIMPSE = 0.06;
const HEARD = 0.22;
const VOICE = 0.12;
const REPEAT = [1, 0.5, 0.3];
const SHAKEN = ['jo_okay', 'jo_laugh', 'jo_house', 'jo_breath', 'jo_whos', 'jo_stop', 'jo_no'];
const report = { made: new Date().toISOString(), policy: CSP, runs: [] };
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** One press of the Voice pad, from inside the page, timed against both clocks in the same task. */
const pressVoice = (page) => page.evaluate(() => {
  const P = window.__proof;
  const before = P.voice();
  const now0 = performance.now();
  const ctx0 = before.ctx?.now ?? null;
  P.press('pad-voice');
  const v = P.voice();
  const w = v.said.length > before.said.length ? v.said.at(-1) : null;
  return { said: w, now0, ctx0, step: v.step, lit: v.lit, ctxState: v.ctx?.state ?? null };
});
/** Waits until he is settled: sat (or gone), no look-round going on. */
const settled = (page, ms = 20000) => page.waitForFunction(() => {
  const man = window.__proof.man();
  return man.gone || (man.state === 'sit' && !man.alarm && man.t > 0.8);
}, null, { timeout: ms, polling: 100 }).then(() => true, () => false);

for (const engine of args.includes('--webkit-only') ? ['webkit'] : ['chrome', ...(args.includes('--chrome-only') ? [] : ['webkit'])]) {
  const browser = engine === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch(CHROME);
  for (const size of ['desktop', 'phone']) {
    const context = await browser.newContext(SIZES[size]);
    const page = await context.newPage();
    const run = { engine, size, errors: [], refused: [], requests: {}, bytes: 0, checks: {} };
    const ok = (what, pass, detail) => {
      run.checks[what] = { ok: !!pass, ...(detail ?? {}) };
      console.log(`  ${pass ? 'ok    ' : 'NOT OK'} ${engine} ${size} | ${what} ${detail ? JSON.stringify(detail).slice(0, 420) : ''}`);
      if (!pass) failed++;
    };
    page.on('pageerror', (e) => run.errors.push(String(e).slice(0, 300)));
    page.on('console', (m) => {
      if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? run.refused : run.errors).push(m.text().slice(0, 240));
    });
    page.on('requestfailed', (r) => run.refused.push(`${r.url().replace(/^http:\/\/[^/]+/, '')} ${r.failure()?.errorText ?? ''}`));
    page.on('response', async (r) => {
      const path = r.url().replace(/^http:\/\/[^/]+/, '');
      run.requests[path] = r.status();
      if (r.status() === 404) run.refused.push(`${path} 404`);
      const len = Number(r.headers()['content-length'] ?? 0);
      run.bytes += len;
    });
    // (every trusted pointer or click on the page is counted: the autopilot makes none)
    await page.addInitScript(() => {
      window.__trusted = 0;
      for (const type of ['pointerdown', 'click', 'touchstart', 'keydown']) addEventListener(type, (e) => e.isTrusted && window.__trusted++, true);
    });
    await page.goto(`http://127.0.0.1:${PORT}/?drift=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 120000 });
    const didNotLoad = await page.evaluate(() => document.getElementById('failed')?.textContent || '');
    ok('loaded (no "did not load")', !didNotLoad, didNotLoad ? { failed: didNotLoad.slice(0, 200) } : undefined);
    await page.evaluate(() => window.__proof.begin());
    const t0 = Date.now();
    const ready = await page.waitForFunction(() => window.__proof.voice?.().ready, null, { timeout: 15000, polling: 100 }).then(() => true, () => false);
    ok('voice.js asked for (200), and her takes decoded within 15 s of Begin', ready && run.requests['/assets/audio/voice.js'] === 200, { status: run.requests['/assets/audio/voice.js'] ?? null, seconds: (Date.now() - t0) / 1000 });

    // ---- the pad
    const pad = await page.evaluate(() => {
      const r = (id) => document.getElementById(id)?.getBoundingClientRect();
      const ids = [...document.querySelectorAll('.pad')].map((p) => p.id);
      const v = r('pad-voice');
      const others = ids.filter((id) => id !== 'pad-voice').map((id) => [id, r(id)]);
      const overlap = others.filter(([, o]) => v && o.width && !(v.right <= o.left || o.right <= v.left || v.bottom <= o.top || o.bottom <= v.top)).map(([id]) => id);
      return { order: ids, rect: v && { x: Math.round(v.x), y: Math.round(v.y), w: Math.round(v.width), h: Math.round(v.height) }, inside: !!v && v.left >= 0 && v.top >= 0 && v.right <= innerWidth && v.bottom <= innerHeight, right: !!v && v.left + v.width / 2 > innerWidth / 2, overlap, label: document.querySelector('#pad-voice .pad-name')?.textContent, key: document.getElementById('pad-voice')?.dataset.key };
    });
    const i = pad.order.indexOf('pad-voice');
    ok('the Voice pad: on the right, between Scare and Start over, inside the page, over no other pad', i > 0 && pad.order[i - 1] === 'pad-scare' && pad.order[i + 1] === 'pad-again' && pad.inside && pad.right && pad.overlap.length === 0 && pad.label === 'Voice', pad);
    const padsBox = await page.evaluate(() => {
      const rs = [...document.querySelectorAll('.pad')].map((p) => p.getBoundingClientRect());
      const x = Math.min(...rs.map((r) => r.left)) - 8;
      const y = Math.min(...rs.map((r) => r.top)) - 8;
      return { x: Math.max(0, x), y: Math.max(0, y), width: Math.max(...rs.map((r) => r.right)) - x + 16, height: Math.max(...rs.map((r) => r.bottom)) - y + 16 };
    });
    await page.screenshot({ path: `${OUT}/pads-${engine}-${size}.png`, clip: padsBox });

    // ---- prepare: it sounds at once, nobody takes it
    await page.evaluate(() => window.__proof.phase('prepare'));
    run.presses = [];
    for (let k = 0; k < 5; k++) {
      const p = await pressVoice(page);
      run.presses.push(p);
      await sleep(900);
    }
    const late = run.presses.map((p) => (p.said ? { pageMs: +(p.said.now - p.now0).toFixed(2), ctxMs: p.ctx0 === null ? null : +((p.said.t - p.ctx0) * 1000).toFixed(2) } : null));
    ok('prepare: 5 presses, each sounded within one frame of the press (page clock and the sound\'s clock)', late.every((l) => l && l.pageMs <= 16.7 && l.ctxMs !== null && l.ctxMs <= 16.7), { late, ctx: run.presses[0].ctxState });
    const prep = await page.evaluate(() => ({ step: window.__proof.voice().step, kinds: window.__proof.meter().events.map((e) => e.kind) }));
    ok('prepare: Jo took none of them (no step, no \'voice\' on the meter)', prep.step === 0 && !prep.kinds.includes('voice'), prep);

    // ---- the run: she hidden behind the couch
    await page.evaluate(async (c) => {
      const P = window.__proof;
      const [x, z] = P.her.floor().nearest(c.x, c.z);
      P.hold({ lamp: true, ghost: false, her: { x, z, yaw: c.yaw, hold: 9 } });
      P.phase('run');
      P.release();
      await new Promise((r) => setTimeout(r, 400));
    }, BEHIND);
    await settled(page);
    run.ladder = [];
    let bolted = false;
    for (let k = 0; k < 10 && !bolted; k++) {
      const n0 = await page.evaluate(() => ({ step: window.__proof.voice().step, events: window.__proof.meter().events.length }));
      const p = await pressVoice(page);
      run.presses.push(p);
      const took = await page.waitForFunction((s) => window.__proof.voice().step > s, n0.step, { timeout: 8000, polling: 50 }).then(() => true, () => false);
      await sleep(400);
      const r = await page.evaluate((e0) => {
        const P = window.__proof;
        const v = P.voice();
        const m = P.meter();
        return { note: v.ladder.at(-1) ?? null, step: v.step, hushed: v.hushed, tv: v.tv.at(-1) ?? null, events: m.events.slice(e0), word: m.word, gone: P.man().gone, fright: !!P.man().fright, state: P.man().state };
      }, n0.events);
      r.took = took;
      run.ladder.push(r);
      bolted = !!r.note?.bolt;
      if (!bolted) await settled(page, 25000);
      else await page.waitForFunction(() => window.__proof.man().gone, null, { timeout: 20000, polling: 200 }).catch(() => undefined);
    }
    const L = run.ladder;
    ok('step 1: he took it, the television hushed, no line', L[0]?.took && L[0].note?.n === 1 && L[0].hushed && L[0].tv?.on === true && L[0].note.line === null, { note: L[0]?.note, tv: L[0]?.tv });
    ok('step 2: "Hello?"', L[1]?.took && L[1].note?.n === 2 && /^jo_hello/.test(L[1].note.line ?? ''), { note: L[1]?.note });
    ok('step 3: "Mara?" (and, seated, he stands)', L[2]?.took && L[2].note?.n === 3 && /^jo_mara/.test(L[2].note.line ?? '') && (L[2].note.state !== 'sit' || L[2].note.way === 'stand'), { note: L[2]?.note });
    const later = L.slice(3);
    ok('steps 4 on: shaken lines (never one of the last two) or a bolt, in order', later.every((r, j) => r.took && r.note?.n === 4 + j && (r.note.bolt || SHAKEN.includes(r.note.line))), { notes: later.map((r) => r.note) });
    const amp = (before) => 1 + 0.6 * Math.min(1, before / 0.35);
    const lands = L.flatMap((r) => r.events.filter((e) => e.kind === 'voice')).map((e, j) => ({ rep: e.rep, want: REPEAT[Math.min(j, 2)], before: +e.before.toFixed(3), after: +e.distress.toFixed(3), rise: +(e.distress - e.before).toFixed(4), impact: e.distress >= 0.999 ? null : +((e.distress - e.before) / (e.rep * amp(e.before))).toFixed(4) }));
    ok('meter: one \'voice\' a step, by 1, 0.5, 0.3, 0.3 ...', lands.length === L.filter((r) => r.took).length && lands.every((l) => l.rep === l.want), { lands: lands.map((l) => [l.rep, l.rise]) });
    ok('meter: each lands at 0.12 (more than a glimpse\'s 0.06, less than a heard scream\'s 0.22)', lands.every((l) => l.impact === null || (Math.abs(l.impact - VOICE) < 0.004 && l.impact > GLIMPSE && l.impact < HEARD)), { lands });
    ok('meter: she was never seen (no \'ghost\')', !L.some((r) => r.events.some((e) => e.kind === 'ghost')), {});
    run.bolted = bolted ? L.at(-1).note.n : null;

    // ---- the gap: two presses 0.5 s apart, one step
    await page.evaluate(() => window.__proof.press('pad-again'));
    await sleep(1500);
    await page.evaluate(async (c) => {
      const P = window.__proof;
      const [x, z] = P.her.floor().nearest(c.x, c.z);
      P.hold({ lamp: true, ghost: false, her: { x, z, yaw: c.yaw, hold: 9 } });
      P.phase('run');
      P.release();
      await new Promise((r) => setTimeout(r, 400));
    }, BEHIND);
    await settled(page);
    const g0 = await page.evaluate(() => ({ step: window.__proof.voice().step, said: window.__proof.voice().said.length }));
    await pressVoice(page);
    await sleep(500);
    await pressVoice(page);
    await sleep(5500);
    const g1 = await page.evaluate(() => ({ step: window.__proof.voice().step, said: window.__proof.voice().said.length, hushed: window.__proof.voice().hushed }));
    ok('two presses 0.5 s apart: two takes said, one step taken (Start over begins the ladder again)', g0.step === 0 && g1.said - g0.said === 2 && g1.step === 1, { before: g0, after: g1 });

    // ---- variety over every press
    const said = run.presses.map((p) => p.said).filter(Boolean);
    const takes = said.map((s) => s.take.replace(/_(room|far)$/, ''));
    const semis = said.map((s) => 12 * Math.log2(s.rate));
    const again = takes.filter((t, j) => takes.slice(Math.max(0, j - 3), j).includes(t)).length;
    const close = semis.filter((s, j) => j && Math.abs(s - semis[j - 1]) < 0.5).length;
    ok('variety: no take again within three, no pitch within half a semitone of the last', again === 0 && close === 0, { presses: said.length, takes: new Set(takes).size, again, close, semis: [Math.min(...semis), Math.max(...semis)].map((x) => +x.toFixed(2)), pans: [Math.min(...said.map((s) => s.pan)), Math.max(...said.map((s) => s.pan))].map((x) => +x.toFixed(2)), near: [...new Set(said.map((s) => s.near))] });

    const trusted = await page.evaluate(() => window.__trusted);
    ok('0 page errors, 0 refused, 0 trusted clicks/taps/keys', run.errors.length === 0 && run.refused.length === 0 && trusted === 0, { errors: run.errors, refused: run.refused, trusted });
    run.firstLoadBytes = run.bytes;
    await page.screenshot({ path: `${OUT}/after-${engine}-${size}.png` });
    report.runs.push(run);
    await context.close();
  }
  await browser.close();
}
writeFileSync(`${OUT}/voice-play.json`, JSON.stringify({ ...report, allOk: failed === 0 }, null, 1));
console.log(failed ? `${failed} NOT OK` : 'all ok');
process.exit(failed ? 1 : 0);
