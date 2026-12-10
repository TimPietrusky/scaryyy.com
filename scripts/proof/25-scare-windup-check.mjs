// The scare's start and end (docs/proof/scare-research.md, as built in scare3d.js), checked by many plays.
// Headless and muted (Chrome, the published page's policy). For each mode, N plays pressed on the Scare pad:
//   - tap -> first change (the beds cut, her head's twitch, the TV's hiccup): when the scare began after the tap,
//     and when the beds' cut was put on the sound's clock;
//   - tap -> hit: the windup drawn (`wind`): least, middle, most, spread, and how many came within 0.15 s of the one
//     before (none may);
//   - the scream's onset, as heard, against the frame the hit is drawn on (at most a frame at 60 fps);
//   - at the glass a share of the plays are struck early by a second tap in the windup: the hit then comes at once
//     (within a frame of that tap), in sync as well;
//   - page errors.
//   node scripts/proof/25-scare-windup-check.mjs [--plays 50] [--size desktop|phone] [--out docs/proof/scare3d/windup-check.json]
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const PLAYS = Number(arg('plays', '50'));
const SIZE = arg('size', 'desktop');
const MODES = arg('modes', 'glass,room').split(',');
const OUT = arg('out', `docs/proof/scare3d/windup-check-${SIZE}.json`);
mkdirSync(dirname(OUT), { recursive: true });
const FRAME = 1000 / 60;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7300 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const report = { size: SIZE, plays: PLAYS, modes: {} };
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length || 1));
  const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  return { n: s.length, min: s[0], median: at(0.5), p95: at(0.95), max: s[s.length - 1], mean, sd };
};
const f3 = (x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x);
try {
  const phone = SIZE === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await (phone ? page.tap('#begin') : page.click('#begin'));
  await page.waitForFunction(() => window.__proof.scare3d?.ready && window.__proofSound?.ctx && window.__proofSound.buffers.sting_crack_a, null, { timeout: 30000 });
  await page.evaluate(() => {
    window.__frames = [];
    window.__taps = [];
    addEventListener('pointerdown', (e) => e.target.closest?.('#pad-scare') && window.__taps.push(performance.now()), true);
    // (the tap's first four frames, from its click: how far her head is twitched, how dark the lamp is, the television's slip)
    addEventListener('click', (e) => {
      if (!e.target.closest?.('#pad-scare') || window.__first) return;
      const at = performance.now();
      const rows = (window.__first = []);
      const one = (now) => {
        const st = window.__proof.scare3d.state;
        const S = window.__proof.state();
        rows.push({ ms: +(now - at).toFixed(1), deg: +((Math.hypot(...(st?.twist ?? [0, 0, 0])) * 180) / Math.PI).toFixed(2), dark: +(S.scareDark ?? 0).toFixed(3), slip: +(S.tvSlip ?? 0).toFixed(3) });
        if (rows.length < 4) requestAnimationFrame(one);
      };
      requestAnimationFrame(one);
    }, true);
    const loop = (now) => {
      window.__frames.push(now);
      if (window.__frames.length > 8000) window.__frames.splice(0, 4000);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const press = () => (phone ? page.tap('#pad-scare') : page.click('#pad-scare'));
  for (const where of MODES) {
    const plays = [];
    for (let n = 0; n < PLAYS; n++) {
      await page.evaluate((where) => {
        const P = window.__proof;
        const her = where === 'glass' ? { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0 } : { x: 3.55, z: 1.6, yaw: -0.6 };
        P.hold({ lamp: true, ghost: true, her: { ...her, hold: 9 } });
        P.phase('run');
        P.release();
        window.__taps = [];
        window.__first = null;
      }, where);
      await page.waitForTimeout(250);
      // (at the glass, every fourth is struck by a second tap partway into its windup)
      const strike = where === 'glass' && n % 4 === 3;
      const count = await page.evaluate(() => window.__proof.scare3d.state?.count ?? 0);
      await press();
      // (this play's own: begun by this tap, or it is counted as not begun)
      const begun = await page.waitForFunction((c) => (window.__proof.scare3d.state?.count ?? 0) > c, count, { timeout: 2000, polling: 8 }).then(() => true, () => false);
      if (strike) {
        await page.waitForTimeout(120);
        if (await page.evaluate(() => !!window.__proof.scare3d.state?.winding)) await press();
      }
      await page.waitForFunction(() => {
        const st = window.__proof.scare3d.state;
        return !st?.running || (st.t0 && performance.now() > st.t0 + st.hitIn * 1000 + 250);
      }, null, { timeout: 8000 });
      const one = await page.evaluate(() => {
        const st = window.__proof.scare3d.state;
        const s = window.__proofSound;
        const heard = s.scareAt;
        const due = st.t0 + st.hitIn * 1000;
        const k = window.__frames.findIndex((f) => f >= due - 0.5);
        const hitFrame = window.__frames[k];
        const tap = window.__taps[0];
        const drop = s.log.filter((e) => e.call === 'drop' && e.level < 0.5).slice(-1)[0];
        return {
          mode: st.mode,
          wind: st.wind,
          struck: st.struck ?? null,
          tapToStart: st.t0 - tap,
          tapToHit: due - tap,
          secondTap: window.__taps[1] ?? null,
          hitAfterSecondTap: window.__taps[1] ? due - window.__taps[1] : null,
          gap: k > 0 ? hitFrame - window.__frames[k - 1] : null,
          onsetToHit: heard ? heard.now + heard.onset * 1000 - hitFrame : null,
          take: heard?.name ?? null,
          dropAfterTap: drop ? (drop.t - s.ctx.currentTime) * 1000 + performance.now() - tap : null,
          buzzAfterTap: (() => {
            const b = s.log.filter((e) => e.call === 'buzz').slice(-1)[0];
            return b ? (b.t - s.ctx.currentTime) * 1000 + performance.now() - tap : null;
          })(),
          first: window.__first,
        };
      });
      one.strike = strike;
      one.begun = begun;
      plays.push(one);
      // let her go (held at the glass) and let it end, the mini-scare after it included
      if (await page.evaluate(() => !!window.__proof.scare3d.state?.holding)) await press();
      await page.waitForFunction(() => !window.__proof.scare3d.state?.running, null, { timeout: 10000 });
    }
    const winds = plays.filter((p) => !p.strike).map((p) => p.wind);
    let near = 0;
    for (let i = 1; i < plays.length; i++) if (!plays[i].strike && !plays[i - 1].strike && Math.abs(plays[i].wind - plays[i - 1].wind) <= 0.15) near++;
    const sync = plays.map((p) => p.onsetToHit).filter((x) => x !== null);
    const r = {
      tapToStartMs: stats(plays.map((p) => p.tapToStart)),
      dropAfterTapMs: stats(plays.map((p) => p.dropAfterTap).filter((x) => x !== null)),
      windS: stats(winds),
      windRepeatsWithin015: near,
      tapToHitMs: stats(plays.filter((p) => !p.strike).map((p) => p.tapToHit)),
      onsetToHitMs: stats(sync.map(Math.abs)),
      outsideAFrame: plays.filter((p) => p.onsetToHit === null || Math.abs(p.onsetToHit) > FRAME).map((p) => ({ onsetToHit: f3(p.onsetToHit), gap: f3(p.gap) })),
      struck: plays.filter((p) => p.strike).map((p) => ({ secondTapToHitMs: f3(p.hitAfterSecondTap), onsetToHit: f3(p.onsetToHit) })),
      takes: [...new Set(plays.map((p) => p.take))],
      notBegun: plays.filter((p) => !p.begun).length,
      // (on the first frame after the tap: her head twitched (degrees), the lamp dark (at the glass), and the television slipped within the first four)
      firstFrame: {
        twitchDeg: stats(plays.map((p) => p.first?.[0]?.deg ?? 0)),
        lampDark: plays.filter((p) => (p.first?.[0]?.dark ?? 0) > 0).length,
        tvSlipWithin4: plays.filter((p) => (p.first ?? []).some((r) => r.slip > 0)).length,
        buzzAfterTapMs: stats(plays.map((p) => p.buzzAfterTap).filter((x) => x !== null && x > -1000)),
      },
      plays: plays.map((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, f3(v)]))),
    };
    report.modes[where] = r;
    const ms = (s) => `min ${s.min?.toFixed(1)} median ${s.median?.toFixed(1)} p95 ${s.p95?.toFixed(1)} max ${s.max?.toFixed(1)}`;
    console.log(`${SIZE} ${where}: ${plays.length} plays (${r.notBegun} not begun by their tap), takes ${r.takes.join(' ')}`);
    console.log(`  tap -> scare begun (ms): ${ms(r.tapToStartMs)}; beds cut on the clock (ms after the tap): ${ms(r.dropAfterTapMs)}`);
    console.log(`  first frame after the tap: twitch ${r.firstFrame.twitchDeg.min?.toFixed(2)}..${r.firstFrame.twitchDeg.max?.toFixed(2)} deg; lamp dark in ${r.firstFrame.lampDark}/${plays.length}; TV slipped within 4 frames in ${r.firstFrame.tvSlipWithin4}/${plays.length}; buzz on the clock (ms after the tap) ${ms(r.firstFrame.buzzAfterTapMs)}`);
    console.log(`  windup (s): min ${r.windS.min?.toFixed(3)} median ${r.windS.median?.toFixed(3)} max ${r.windS.max?.toFixed(3)} sd ${r.windS.sd?.toFixed(3)}; within 0.15 s of the one before: ${near}`);
    console.log(`  tap -> hit (ms): ${ms(r.tapToHitMs)}`);
    console.log(`  |onset - hit frame| (ms): ${ms(r.onsetToHitMs)}; outside a frame: ${r.outsideAFrame.length} ${JSON.stringify(r.outsideAFrame)}`);
    if (r.struck.length) console.log(`  struck by a second tap: ${r.struck.length}; second tap -> hit (ms) ${r.struck.map((s) => s.secondTapToHitMs).join(' ')}`);
  }
} finally {
  await browser.close();
  server.kill();
}
report.errors = errors;
writeFileSync(`${OUT}.tmp`, JSON.stringify(report, null, 1));
renameSync(`${OUT}.tmp`, OUT);
console.log(OUT, errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 5))}` : 'no page errors');
process.exit(errors.length ? 1 : 0);
