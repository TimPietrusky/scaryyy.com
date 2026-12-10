// Step 19b of the proof: the jump scare's scream, checked where it is hardest: a server that answers no byte
// ranges (scripts/serve-static.mjs; an <audio> element then plays once in WebKit and never again, and Chrome's
// fails if the first press comes a minute after the page loaded). The scream is the page's own sound now
// (sound.js, from the module), and the <audio> element only what is tried if that cannot play.
//
//   node scripts/proof/19b-scare-probe.mjs [out=docs/proof/sound/scare.json] [engines=chrome,webkit] [policies=none,self] [plain|ranges]
//
// Without a window, nothing to the loudspeakers (as 19-sound-check.mjs). In each engine under each policy:
//   A  the first tap; the Scare pad three times in a row; muted, once more (silence); unmuted; and once more when
//      a minute has gone by since the page loaded
//   B  the page again, "Begin without sound"; the Scare pad (silence); the Sound pad; the Scare pad (it sounds)
// For every press: did sound.js start the scream, what the live meter on the way to the sound card read in the
// two seconds after it, and whether the <audio> element was touched.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const [OUT = 'docs/proof/sound/scare.json', ENGINES = 'chrome,webkit', WHICH = 'none,self', HOW = 'plain'] = process.argv.slice(2);
mkdirSync(dirname(OUT), { recursive: true });
const POLICIES = {
  none: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'",
  self: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' data: blob:; font-src 'none'",
};
const PORT = 6200 + Math.floor(Math.random() * 150);
const servers = Object.values(POLICIES).map((csp, i) => spawn('node', [HOW === 'ranges' ? 'scripts/proof/serve-ranges.mjs' : 'scripts/serve-static.mjs', 'proof', String(PORT + i), '127.0.0.1', csp], { stdio: 'ignore' }));
process.on('exit', () => servers.forEach((s) => s.kill()));
await new Promise((r) => setTimeout(r, 700));

const SILENCE = () => {
  const real = AudioNode.prototype.connect;
  const taps = new WeakMap();
  window.__peaks = [];
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(to.context instanceof OfflineAudioContext)) {
      const ctx = to.context;
      let tap = taps.get(ctx);
      if (!tap) {
        tap = ctx.createGain();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 16384;
        const nothing = ctx.createGain();
        nothing.gain.value = 0;
        real.call(tap, analyser);
        real.call(analyser, nothing);
        real.call(nothing, to);
        taps.set(ctx, tap);
        const buf = new Float32Array(analyser.fftSize);
        setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
          window.__peaks.push([performance.now(), peak]);
        }, 100);
      }
      return real.call(this, tap, ...rest);
    }
    return real.call(this, to, ...rest);
  };
  const A = window.Audio;
  window.__audio = [];
  window.Audio = function (...a) {
    const el = new A(...a);
    el.muted = true;
    for (const type of ['playing', 'ended', 'error']) el.addEventListener(type, () => window.__audio.push([type, performance.now()]));
    return el;
  };
  window.Audio.prototype = A.prototype;
};

const report = [];
let bad = 0;
for (const engine of ENGINES.split(',')) {
  const browser = engine === 'webkit' ? await webkit.launch({ headless: !process.env.HEADED }) : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  for (const policy of WHICH.split(',')) {
    const run = { run: `${engine}-${policy}`, server: HOW === 'ranges' ? 'answers byte ranges' : 'answers no byte ranges', presses: [], errors: [] };
    const open = async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addInitScript(SILENCE);
      const page = await context.newPage();
      page.on('pageerror', (e) => run.errors.push(String(e).slice(0, 200)));
      const t0 = Date.now();
      await page.goto(`http://127.0.0.1:${PORT + Object.keys(POLICIES).indexOf(policy)}/?drift=0`);
      await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 90000 });
      return { context, page, t0 };
    };
    const press = async ({ page, t0 }, what, sounds) => {
      const before = await page.evaluate(() => ({ now: performance.now(), scares: window.__proofSound.log.filter((e) => e.call === 'scare').length, audio: window.__audio.length }));
      await page.click('#pad-scare');
      // (the hit comes after the windup: up to 0.2 s in the room, 0.9 s at the glass; her face is looked for until 1.2 s)
      const pressed = Date.now();
      const face = await page.waitForFunction(() => window.__proof.scaring(), null, { timeout: 1200, polling: 16 }).then(() => true, () => false);
      await page.waitForTimeout(Math.max(0, 2200 - (Date.now() - pressed)));
      const after = await page.evaluate((from) => {
        let peak = 0;
        for (const [t, p] of window.__peaks) if (t >= from) peak = Math.max(peak, p);
        return { scares: window.__proofSound.log.filter((e) => e.call === 'scare').length, audio: window.__audio.slice(), peak, context: window.__proofSound.ctx?.state ?? 'none' };
      }, before.now);
      const one = {
        what,
        afterLoad: Math.round((Date.now() - t0) / 100) / 10 - 2.2,
        face,
        startedBySoundJs: after.scares - before.scares === 1,
        audioElement: after.audio.slice(before.audio).map((e) => e[0]),
        livePeakDb: after.peak > 0 ? Math.round(200 * Math.log10(after.peak)) / 10 : null,
        context: after.context,
      };
      // (it sounds: started by sound.js and the meter read the scream, which peaks at -3.4 dBFS; silence: nothing started and nothing over the room's own level)
      one.ok = sounds ? one.face && one.startedBySoundJs && one.livePeakDb !== null && one.livePeakDb > -6 && one.audioElement.length === 0 : one.face && !one.startedBySoundJs && one.audioElement.length === 0 && (one.livePeakDb === null || one.livePeakDb < -40);
      if (!one.ok) bad++;
      run.presses.push(one);
      // (the scare's end now has its own length (a stare, then the slide or the glitch-out): the next press waits for it to be over)
      await page.waitForFunction(() => !window.__proof.scare3d?.state?.running, null, { timeout: 6000 }).catch(() => undefined);
      console.log(`  ${run.run}  ${what}: ${one.ok ? 'ok' : 'NOT OK'}  ${JSON.stringify({ ...one, what: undefined, ok: undefined })}`);
    };
    // ---- A
    let tab = await open();
    await tab.page.click('#begin');
    await tab.page.waitForFunction(() => window.__proofSound.buffers.scare, null, { timeout: 10000 });
    await tab.page.waitForTimeout(600);
    for (const n of ['first', 'second', 'third']) await press(tab, `the ${n} press in a row`, true);
    await tab.page.click('#pad-sound');
    // (the meter looks a third of a second back: the room must have gone quiet before the press)
    await tab.page.waitForTimeout(1000);
    await press(tab, 'muted with the Sound pad', false);
    await tab.page.click('#pad-sound');
    await tab.page.waitForTimeout(Math.max(0, 61000 - (Date.now() - tab.t0)));
    await press(tab, 'a minute after the page loaded', true);
    await tab.context.close();
    // ---- B
    tab = await open();
    await tab.page.click('#begin-quiet');
    await tab.page.waitForTimeout(1200);
    await press(tab, 'begun without sound', false);
    await tab.page.click('#pad-sound');
    await tab.page.waitForTimeout(500);
    await press(tab, 'begun without sound, then the Sound pad', true);
    await tab.context.close();
    report.push(run);
  }
  await browser.close();
}
writeFileSync(OUT, JSON.stringify({ made: new Date().toISOString(), server: HOW, allOk: bad === 0, runs: report }, null, 1));
console.log(bad ? `${bad} NOT OK` : 'all ok');
process.exit(bad ? 1 : 0);
