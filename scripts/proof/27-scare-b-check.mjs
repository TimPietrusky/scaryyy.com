// Scare B, piece 1 ("where is she", at the glass, the hit as one clip: scare3d.js SCARE_CLIP): docs/proof/scare-b/PLAN.md.
// Many plays, pressed on the Scare pad like a player would, headless and muted, under the published page's policy.
// For each play:
//   - tap -> vanish: how many frames after the tap's click she is first hidden (`state.hidden`); at most 1;
//   - tap -> hit (the wait W, and the hit as drawn): spread over the plays (sd >= 0.6 s) and repeats within 0.4 s
//     of the one before (none);
//   - where she came in from (`hunt.entry`): left, right and bottom each 25-40 % of the plays;
//   - the cue in the wait: panned hard to a side (`play` with `pan`), a lie in 50 +- 10 % of the plays, and for
//     the left and right entries on the wrong side exactly when it is a lie;
//   - the beds stepped down (-6, -18, -40 dB over 600 ms);
//   - UI clicks (`press`) from the tap until the scare is over, the second tap and the release included: none;
//   - her face's box at the hit against every pad, the stage card and the caption: none over it unless dimmed;
//   - the clip: from its first frame to the scare's end, SCARE_CLIP.length +- a frame; IN at the pose within its
//     budget; the scream's pitch and level spread (min and max), never the same pitch twice running; its true peak
//     (4x over-sampled, of the clip as made) <= -1.5 dBTP; how long it took to make;
//   - sound and picture: the clip's first sample heard against its first frame, and its cut against the first frame
//     she is gone, within a frame (a hit inside a frame the page dropped is counted apart);
//   - a share struck early by a second tap in the wait: the hit then within two frames of it;
//   - after: she is hidden (the Ghost pad off), by the bookcase (scare3d.js HIDE_AT);
//   - page errors.
//   node scripts/proof/27-scare-b-check.mjs [--dir proof] [--plays 50] [--struck 10] [--size desktop|phone] [--out docs/proof/scare-b/check-<size>.json]
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const PLAYS = Number(arg('plays', '50'));
const STRUCK = Number(arg('struck', '10'));
const SIZE = arg('size', 'desktop');
const OUT = arg('out', `docs/proof/scare-b/check-${SIZE}.json`);
mkdirSync(dirname(OUT), { recursive: true });
const FRAME = 1000 / 60;
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7500 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', arg('dir', 'proof'), String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (s.length || 1));
  const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  return { n: s.length, min: s[0], median: at(0.5), max: s[s.length - 1], mean: +mean.toFixed(3), sd: +sd.toFixed(3) };
};
const r3 = (x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x);
const report = { size: SIZE, plays: PLAYS, struck: STRUCK, lines: [] };
const line = (what, pass, got) => {
  report.lines.push({ what, pass: !!pass, got });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${what}\n        ${got}`);
};
try {
  const phone = SIZE === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await (phone ? page.tap('#begin') : page.click('#begin'));
  await page.waitForFunction(() => window.__proof.scare3d?.ready && window.__proof.scare3d.state && window.__proofSound?.ctx && window.__proofSound.buffers.sting_crack_a, null, { timeout: 30000 });
  // (every frame: when, and whether she is hidden for the wait; every click on the Scare pad: when)
  await page.evaluate(() => {
    window.__frames = [];
    window.__clicks = [];
    addEventListener('click', (e) => e.target.closest?.('#pad-scare') && window.__clicks.push(performance.now()), true);
    const loop = (now) => {
      const st = window.__proof.scare3d.state;
      window.__frames.push([now, st?.hidden ? 1 : 0, st?.phase ?? null, st?.running ? 1 : 0, st?.sigma ?? 0]);
      if (window.__frames.length > 12000) window.__frames.splice(0, 6000);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  const press = () => (phone ? page.tap('#pad-scare') : page.click('#pad-scare'));
  const plays = [];
  // (the struck ones are spread through the run: every so many plays, struck partway into the wait)
  const total = PLAYS + STRUCK;
  const struckAt = new Set(Array.from({ length: STRUCK }, (_, i) => Math.floor(((i + 0.5) * total) / STRUCK)));
  for (let n = 0; n < total; n++) {
    const strike = struckAt.has(n);
    const before = await page.evaluate(() => {
      const P = window.__proof;
      // (out at the glass, shown, the lamp on, Jo watching the television; the world let run)
      P.hold({ lamp: true, ghost: true, her: { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0, hold: 9 } });
      P.phase('run');
      P.release();
      window.__clicks = [];
      return { count: window.__proof.scare3d.state?.count ?? 0, log: window.__proofSound.log.length };
    });
    await page.waitForTimeout(300);
    await press();
    const begun = await page.waitForFunction((c) => (window.__proof.scare3d.state?.count ?? 0) > c, before.count, { timeout: 2000, polling: 8 }).then(() => true, () => false);
    if (strike) {
      // (a second tap at a random point in the wait)
      await page.waitForTimeout(150 + Math.random() * 500);
      if (await page.evaluate(() => !!window.__proof.scare3d.state?.winding)) await press();
    }
    // (at the clip's pose: what of the page is over her face is read then)
    await page.waitForFunction(() => {
      const st = window.__proof.scare3d.state;
      return !st?.running || st.phase === 'hold';
    }, null, { timeout: 9000, polling: 'raf' }).catch(() => undefined);
    const one = await page.evaluate((logFrom) => {
      const P = window.__proof;
      const st = P.scare3d.state;
      const s = window.__proofSound;
      const tap = window.__clicks[0];
      const due = st.t0 + st.hitIn * 1000;
      const after = window.__frames.filter((f) => f[0] > tap);
      const firstHidden = after.findIndex((f) => f[1]);
      const k = window.__frames.findIndex((f) => f[0] >= tap && f[2] && f[2] !== 'wait');
      const hitFrame = window.__frames[k]?.[0] ?? null;
      const log = s.log.slice(logFrom);
      const heard = s.scareAt;
      // (what of the page's interface is over her face's box at this moment, and how visible it is)
      const box = st.faceBox;
      const ui = [...document.querySelectorAll('#deck button, #stage, #caption, #label')]
        .map((el) => {
          const r = el.getBoundingClientRect();
          let o = 1;
          for (let e = el; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
          const vis = getComputedStyle(el).visibility !== 'hidden' && r.width > 1 && r.height > 1;
          const ix = box ? Math.max(0, Math.min(r.right, box[0] + box[2]) - Math.max(r.left, box[0])) : 0;
          const iy = box ? Math.max(0, Math.min(r.bottom, box[1] + box[3]) - Math.max(r.top, box[1])) : 0;
          return { id: el.id || el.className, over: Math.round(ix * iy), opacity: +o.toFixed(2), vis };
        })
        .filter((u) => u.vis && u.over > 0);
      return {
        hunt: st.hunt,
        struck: st.struck,
        wind: st.wind,
        tapToHit: due - tap,
        secondTap: window.__clicks[1] ?? null,
        hitAfterSecondTap: window.__clicks[1] ? due - window.__clicks[1] : null,
        vanishFrames: firstHidden < 0 ? null : firstHidden + 1,
        hiddenAtHit: k >= 0 ? window.__frames[k][1] : null,
        hitFrame,
        due,
        // (the longest gap between frames from 0.5 s before the hit to 0.2 s after it, and where it starts against the hit, ms)
        // (the gap between the last frame before the hit and the first at or after it, ms: a long frame there puts her late, while the scream, scheduled ahead, is not)
        straddle: k > 0 ? Math.round(window.__frames[k][0] - window.__frames[k - 1][0]) : k < 0 ? Math.round(performance.now() - (window.__frames.at(-1)?.[0] ?? 0)) : null,
        gap: (() => { const fr = window.__frames.filter((f) => f[0] > due - 500 && f[0] < due + 200); let g = [0, 0]; for (let i = 1; i < fr.length; i++) if (fr[i][0] - fr[i - 1][0] > g[0]) g = [Math.round(fr[i][0] - fr[i - 1][0]), Math.round(fr[i - 1][0] - due)]; return g; })(),
        presses: log.filter((e) => e.call === 'play' && e.name === 'press').length,
        cues: log.filter((e) => e.call === 'play' && typeof e.pan === 'number' && Math.abs(e.pan) > 0.5).map((e) => ({ name: e.name, pan: e.pan })),
        steps: log.filter((e) => e.call === 'step').map((e) => e.db),
        clip: st.clip,
        faceBox: box,
        uiOver: ui,
        her: P.state().her ? { x: P.state().her.x, z: P.state().her.z } : null,
      };
    }, before.log);
    // let it end; then the clip's frames, its sound, and where she is
    await page.waitForFunction(() => !window.__proof.scare3d.state?.running, null, { timeout: 12000 }).catch(() => undefined);
    await page.waitForTimeout(200);
    const end = await page.evaluate(([logFrom, hitFrame]) => {
      const P = window.__proof;
      const s = window.__proofSound;
      const log = s.log.slice(logFrom);
      const her = P.state().her;
      const fr = window.__frames.filter((f) => hitFrame !== null && f[0] >= hitFrame);
      const endFrame = fr.find((f) => !f[3])?.[0] ?? null;
      const gone = fr.find((f) => f[2] === 'gone' || !f[3]);
      const posed = fr.find((f) => f[4] >= 0.999)?.[0] ?? null;
      const clipLog = log.filter((e) => e.call === 'clip').pop() ?? null;
      const heard = s.scareAt?.clip ? s.scareAt : null;
      // (the clip's true peak: 4x over-sampled by a windowed sinc, 16 taps each side, about every sample over half the peak)
      let tp = null;
      const b = s.lastClip;
      if (b) {
        let top = 0;
        for (let c = 0; c < b.numberOfChannels; c++) {
          const x = b.getChannelData(c);
          let m = 0;
          for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
          for (let i = 16; i < x.length - 17; i++) {
            if (Math.abs(x[i]) < 0.5 * m) continue;
            top = Math.max(top, Math.abs(x[i]));
            for (const f of [0.25, 0.5, 0.75]) {
              let v = 0;
              for (let k = -15; k <= 16; k++) {
                const u = f - k;
                const w = 0.5 + 0.5 * Math.cos((Math.PI * u) / 16.5);
                v += x[i + k] * (Math.sin(Math.PI * u) / (Math.PI * u)) * w;
              }
              top = Math.max(top, Math.abs(v));
            }
          }
        }
        tp = 20 * Math.log10(Math.max(top, 1e-9));
      }
      // (the frame straddling the moment, ms: a frame the page dropped there puts the picture late, not the sound)
      const straddle = (t) => {
        const i = window.__frames.findIndex((f) => f[0] >= t);
        return i > 0 ? window.__frames[i][0] - window.__frames[i - 1][0] : null;
      };
      return {
        presses: log.filter((e) => e.call === 'play' && e.name === 'press').length,
        her: her ? { x: her.x, z: her.z } : null,
        ghost: !!P.state().ghost,
        length: hitFrame !== null && endFrame !== null ? endFrame - hitFrame : null,
        posedIn: posed !== null ? posed - hitFrame : null,
        heardStart: heard ? heard.now - hitFrame : null,
        heardCut: heard && gone ? heard.now + heard.cut * 1000 - gone[0] : null,
        straddleStart: hitFrame !== null ? straddle(hitFrame - 0.5) : null,
        straddleCut: gone ? straddle(gone[0] - 0.5) : null,
        clipLog,
        tp,
      };
    }, [before.log, one.hitFrame]);
    one.pressesAll = end.presses;
    Object.assign(one, { herAfter: end.her, ghostAfter: end.ghost, length: end.length, posedIn: end.posedIn, heardStart: end.heardStart, heardCut: end.heardCut, straddleStart: end.straddleStart, straddleCut: end.straddleCut, clipLog: end.clipLog, tp: end.tp });
    one.strike = strike;
    one.begun = begun;
    plays.push(one);
    if (n % 10 === 9) console.log(`  ${n + 1}/${total} plays`);
  }
  // ---- the lines
  const natural = plays.filter((p) => !p.strike && p.begun);
  const hits = natural.map((p) => p.tapToHit / 1000);
  const hs = stats(hits);
  // (every wait drawn, the struck ones' too, against the one drawn before it)
  const drawn = plays.filter((p) => p.hunt);
  let repeats = 0;
  for (let i = 1; i < drawn.length; i++) if (Math.abs(drawn[i].hunt.wait - drawn[i - 1].hunt.wait) <= 0.4) repeats++;
  const v = plays.map((p) => p.vanishFrames);
  line('tap -> vanish <= 1 frame', v.every((x) => x !== null && x <= 1), `frames after the tap's click to her first hidden frame: ${JSON.stringify(stats(v.map((x) => x ?? 99)))}; over 1: ${v.filter((x) => x === null || x > 1).length}`);
  line('tap -> hit: sd >= 0.6 s over the plays, none within 0.4 s of the one before', hs.sd >= 0.6 && repeats === 0, `${JSON.stringify(hs)} s; waits within 0.4 s of the one before: ${repeats}`);
  const entries = {};
  for (const p of plays) entries[p.hunt?.entry ?? 'none'] = (entries[p.hunt?.entry ?? 'none'] ?? 0) + 1;
  const share = (k) => (entries[k] ?? 0) / plays.length;
  line('entries: left, right and bottom each 25-40 %', ['left', 'right', 'bottom'].every((k) => share(k) >= 0.25 && share(k) <= 0.4), `${JSON.stringify(entries)} of ${plays.length}`);
  const lies = plays.filter((p) => p.hunt?.lie).length / plays.length;
  const sideWrong = plays.filter((p) => ['left', 'right'].includes(p.hunt?.entry) && (p.hunt.cueSide === (p.hunt.entry === 'left' ? -1 : 1)) === !!p.hunt.lie);
  const cued = plays.filter((p) => !p.strike && p.cues.length >= 1).length;
  line('the cue: panned hard, a lie 50 +- 10 %, on the wrong side exactly when it lies', Math.abs(lies - 0.5) <= 0.1 && sideWrong.length === 0 && cued === natural.length, `lies ${(lies * 100).toFixed(0)} %; cued ${cued}/${natural.length} unstruck plays; side against the lie flag: ${sideWrong.length}`);
  const stepped = plays.filter((p) => JSON.stringify(p.steps.slice(0, 3)) === JSON.stringify([-6, -18, -40])).length;
  line('beds stepped -6, -18, -40 dB', stepped === plays.length, `${stepped}/${plays.length}`);
  const clicks = plays.reduce((a, p) => a + p.pressesAll, 0);
  line('UI clicks during a scare: 0', clicks === 0, `${clicks} over ${plays.length} plays (taps, second taps and releases)`);
  const overUi = plays.filter((p) => !p.faceBox || p.uiOver.some((u) => u.opacity > 0.35));
  line('UI over her face at the hit: none that is not dimmed', overUi.length === 0, `${overUi.length} plays; e.g. ${JSON.stringify(overUi.slice(0, 2).map((p) => ({ entry: p.hunt?.entry, box: p.faceBox, ui: p.uiOver })))}`);
  const LENGTH = Number(arg('length', '1.4')) * 1000;
  const lens = plays.map((p) => p.length ?? 99999);
  const longOff = plays.filter((p) => p.length === null || Math.abs(p.length - LENGTH) > FRAME + 1);
  line(`the hit's length: ${LENGTH} ms +- a frame, from its first frame to the end`, longOff.length === 0, `${JSON.stringify(stats(lens))} ms; off ${longOff.length}`);
  const BUDGET = Number(arg('budget', '0.42')) * 1000;
  const posed = plays.map((p) => p.posedIn ?? 99999);
  line(`IN at the pose within its budget (${BUDGET} ms + a frame)`, posed.every((x) => x <= BUDGET + FRAME + 1), `${JSON.stringify(stats(posed))} ms; IN drawn ${JSON.stringify(stats(plays.map((p) => (p.clip?.inT ?? 0) / 60)))} s`);
  const cl = plays.map((p) => p.clipLog).filter(Boolean);
  let same = 0;
  for (let i = 1; i < cl.length; i++) if (Math.abs(cl[i].semis - cl[i - 1].semis) < 0.5) same++;
  const takes = {};
  for (const c of cl) takes[c.take] = (takes[c.take] ?? 0) + 1;
  line('the scream: pitch within +-4 semitones and spread, level spread, never the same pitch twice running', cl.length === plays.length && same === 0 && cl.every((c) => Math.abs(c.semis) <= 4), `semitones min ${r3(Math.min(...cl.map((c) => c.semis)))} max ${r3(Math.max(...cl.map((c) => c.semis)))} sd ${stats(cl.map((c) => c.semis)).sd}; level min ${r3(Math.min(...cl.map((c) => c.gainDb)))} max ${r3(Math.max(...cl.map((c) => c.gainDb)))} dB; hot ${cl.filter((c) => c.hot).length}; takes ${JSON.stringify(takes)}; within 0.5 st of the one before ${same}; made in ${JSON.stringify(stats(cl.map((c) => c.ms)))} ms`);
  const tps = plays.map((p) => p.tp ?? 0);
  line('true peak of the clip as made <= -1.5 dBTP', tps.every((x) => x <= -1.5), `${JSON.stringify(stats(tps))} dBTP; sample peak before the ceiling ${JSON.stringify(stats(cl.map((c) => 20 * Math.log10(Math.max(c.peakBefore, 1e-9)))))} dBFS`);
  // (a moment inside a frame the page dropped, over 1.5 frames long, is counted apart: the sound was on time)
  const syncLine = (what, key, sk) => {
    const xs = plays.map((p) => p[key]);
    const dropped = plays.filter((p) => p[key] !== null && Math.abs(p[key]) > FRAME && p[sk] >= 1.5 * FRAME && Math.abs(p[key]) <= p[sk] + 1);
    const off = plays.filter((p) => (p[key] === null || Math.abs(p[key]) > FRAME) && !dropped.includes(p));
    line(what, off.length === 0, `${JSON.stringify(stats(xs.filter((x) => x !== null).map(Math.abs)))} ms; within a frame ${plays.length - off.length - dropped.length}/${plays.length}; inside a dropped frame ${dropped.length} (${dropped.map((p) => Math.round(p[sk])).join(' ')} ms); off ${off.length}${off.length ? ` e.g. ${off.slice(0, 3).map((p) => r3(p[key])).join(' ')}` : ''}`);
  };
  syncLine('sound and picture at IN: the clip heard from its first frame, within a frame', 'heardStart', 'straddleStart');
  syncLine('sound and picture at the end of OUT: cut dead on the frame she is gone, within a frame', 'heardCut', 'straddleCut');
  const struck = plays.filter((p) => p.strike);
  const sOk = struck.filter((p) => p.hitAfterSecondTap !== null && p.hitFrame !== null && p.hitFrame - p.secondTap <= 2 * FRAME + 1);
  line('second tap in the wait: the hit within two frames', sOk.length === struck.length, `${sOk.length}/${struck.length}; second tap -> first frame of the clip ${struck.map((p) => r3(p.hitFrame - p.secondTap)).join(' ')} ms`);
  const HIDE = [3.55, 1.6];
  const hid = plays.filter((p) => p.ghostAfter === false && p.herAfter && Math.hypot(p.herAfter.x - HIDE[0], p.herAfter.z - HIDE[1]) < 0.35);
  line('after: she is hidden, by the bookcase', hid.length === plays.length, `${hid.length}/${plays.length}`);
  line('page errors: 0', errors.length === 0, errors.length ? JSON.stringify(errors.slice(0, 3)) : '0');
  report.entries = entries;
  report.plays_ = plays.map((p) => Object.fromEntries(Object.entries(p).map(([k, x]) => [k, r3(x)])));
} finally {
  await browser.close();
  server.kill();
}
report.errors = errors;
report.allPass = report.lines.length > 0 && report.lines.every((l) => l.pass);
writeFileSync(`${OUT}.tmp`, JSON.stringify(report, null, 1));
renameSync(`${OUT}.tmp`, OUT);
console.log(`${OUT}: ${report.allPass ? 'every line passes' : 'some lines FAIL'}`);
process.exit(report.allPass ? 0 : 1);
