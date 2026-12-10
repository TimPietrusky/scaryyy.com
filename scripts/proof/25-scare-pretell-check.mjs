// The ambient pre-tells between scares (scare3d.js `ambient`, docs/proof/scare-research.md), counted in real time:
// headless and muted, the published page's policy, the wide page. Her hidden, the lamp on, Jo seated:
//   - a run of `--run` seconds (default 120): how many, how far apart (4..12 s), of which kinds, how many false calm
//     (about a third); Jo's state and the Lamp pad sampled ten times a second (he must not react to any of them);
//   - then Prepare for `--prepare` seconds (default 40): none.
//   node scripts/proof/25-scare-pretell-check.mjs [--run 120] [--prepare 40] [--out docs/proof/scare3d/pretell-check.json]
import { spawn } from 'node:child_process';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const RUN = Number(arg('run', '120'));
const PREPARE = Number(arg('prepare', '40'));
const OUT = arg('out', 'docs/proof/scare3d/pretell-check.json');
mkdirSync(dirname(OUT), { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7500 + Math.floor(Math.random() * 100);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
let report;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await page.click('#begin');
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  const watch = async (phase, seconds) => {
    await page.evaluate((phase) => {
      const P = window.__proof;
      P.hold({ lamp: true, ghost: false, her: { x: 3.55, z: 1.6, yaw: -0.6, hold: 9 } });
      P.phase(phase);
      // (placed, then let go: under a hold the page's world stands still, the pre-tells with it)
      P.release();
      window.__from = performance.now();
      window.__jo = [];
      clearInterval(window.__sampler);
      window.__sampler = setInterval(() => {
        const S = P.state();
        window.__jo.push([S.jo, S.lampOn]);
      }, 100);
    }, phase);
    await page.waitForTimeout(seconds * 1000);
    return page.evaluate(() => {
      clearInterval(window.__sampler);
      const st = window.__proof.scare3d.state;
      return { tells: st.tells, tellAt: st.tellAt, from: window.__from, sound: window.__proofSound.log.filter((e) => e.call === 'duck').length, jo: [...new Set(window.__jo.map((x) => x[0]))], lampOn: [...new Set(window.__jo.map((x) => x[1]))], samples: window.__jo.length };
    });
  };
  const before = await page.evaluate(() => (window.__proof.scare3d.state.tells ?? []).length);
  const run = await watch('run', RUN);
  const runTells = run.tells.slice(before);
  // (how far apart, seconds: the first from the run's start)
  const at = run.tellAt.slice(before);
  const gaps = at.map((t, i) => +((t - (i ? at[i - 1] : run.from)) / 1000).toFixed(2));
  const mid = run.tells.length;
  const prep = await watch('prepare', PREPARE);
  const prepTells = prep.tells.slice(mid);
  const kinds = runTells.reduce((o, k) => ((o[k] = (o[k] ?? 0) + 1), o), {});
  report = {
    run: { seconds: RUN, count: runTells.length, perMinute: +(runTells.length / (RUN / 60)).toFixed(2), kinds, calmShare: +((kinds.calm ?? 0) / (runTells.length || 1)).toFixed(2), joStates: run.jo, lampOn: run.lampOn, samples: run.samples, ducks: run.sound, gaps, gapMin: Math.min(...gaps), gapMax: Math.max(...gaps) },
    prepare: { seconds: PREPARE, count: prepTells.length, joStates: prep.jo },
    errors,
  };
  report.ok = report.run.count >= Math.floor(RUN / 12) && report.run.count <= Math.ceil(RUN / 4) && gaps.every((g) => g >= 3.9 && g <= 12.3) && report.run.joStates.every((s) => s === 'idle') && report.run.lampOn.length === 1 && report.run.lampOn[0] === true && report.prepare.count === 0 && !errors.length;
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(`${OUT}.tmp`, JSON.stringify(report, null, 1));
renameSync(`${OUT}.tmp`, OUT);
console.log(`run ${RUN} s: ${report.run.count} pre-tells (${report.run.perMinute}/min; 4..12 s apart gives ${(RUN / 12).toFixed(0)}..${(RUN / 4).toFixed(0)}): ${JSON.stringify(report.run.kinds)}, false calm ${Math.round(report.run.calmShare * 100)} %; apart ${report.run.gapMin}..${report.run.gapMax} s; Jo ${report.run.joStates.join('/')} over ${report.run.samples} samples, Lamp pad on: ${report.run.lampOn.join('/')}`);
console.log(`prepare ${PREPARE} s: ${report.prepare.count} pre-tells; ${errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 3))}` : 'no page errors'}`);
console.log(report.ok ? `ALL OK ${OUT}` : `NOT OK ${OUT}`);
process.exit(report.ok ? 0 : 1);
