// Step 16 of the proof: how she travels (in bursts), measured and looked at.
//
//   node scripts/proof/16-glitch.mjs measure          docs/proof/glitch.json (the numbers), glitch-joints.json (her joints, every frame)
//   node scripts/proof/16-glitch.mjs strips           docs/proof/glitch-*.png: consecutive frames of her bursts, a sixtieth of a second apart
//   node scripts/proof/16-glitch.mjs strips <dir>     the same into a scratch folder (for looking while building)
//
// The page is served under the locked-down policy and opened in real Chrome without a window. Frames are stepped
// by hand (`__proof.tick`), so a strip is the same every time: her jumps come from a seed.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [mode = 'measure', outArg] = process.argv.slice(2);
const OUT = outArg ?? 'docs/proof';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 5900 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
async function open(query = '?ui=0&set=full&drift=0') {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 500)));
  await page.goto(`http://127.0.0.1:${PORT}/${query}`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
  const failed = await page.evaluate(() => document.getElementById('failed')?.textContent);
  if (failed) console.log('FAILED:', failed);
  return page;
}

if (mode === 'measure') {
  const page = await open();
  const all = await page.evaluate(() => window.__proof.her.measureJumps(45, undefined, true));
  const { trace, ...numbers } = all;
  // (a second seed: the same route, other jumps; and the same seed again: the same numbers)
  const other = await page.evaluate(() => window.__proof.her.measureJumps(45, 7));
  const again = await page.evaluate(() => window.__proof.her.measureJumps(45));
  numbers.theSameSeedAgainGivesTheSame = JSON.stringify(again) === JSON.stringify(numbers);
  const gown = await page.evaluate(() => window.__proof.her.measure(6, true));
  writeFileSync(`${OUT}/glitch.json`, JSON.stringify({ when: new Date().toISOString(), how: 'node scripts/proof/16-glitch.mjs measure: measureJumps() in proof/live.js, 45 s at 60 steps a second', numbers, anotherSeed: other, gownStretchWhileTravelling: gown }, null, 1));
  writeFileSync(`${OUT}/glitch-joints.json`, JSON.stringify({ what: 'her joints in the room (metres; x across, y up, z toward the camera) at every sixtieth of a second of the measured route; `still`: she has not moved since the frame before; sole_*: how high the lowest point of that foot is over where it is when she stands', frames: trace }));
  console.log(JSON.stringify(numbers, null, 1));
}

// Consecutive frames. `setup` is run once in the page (she is put somewhere and sent off); then `lead` frames
// are stepped unseen and `frames` are kept. `clip`: the part of the 1920x1080 page that is kept.
async function strip(page, name, { moment, setup, lead = 0, burst = 0, frames = 16, rows = 2, clip, scale = 100, follow = false }) {
  const begin = () => page.evaluate(({ moment, code }) => {
    window.__proof.hold(moment);
    return new Function(code)();
  }, { moment, code: setup });
  await begin();
  if (burst) {
    // (once through unseen, to find where her `burst`-th jump over ground begins: the strip starts three frames before it)
    lead = await page.evaluate((nth) => {
      let n = 0;
      let was = window.__proof.state().her;
      for (let i = 0; i < 600; i++) {
        window.__proof.tick(1 / 60);
        const h = window.__proof.state().her;
        const moved = Math.hypot(h.x - was.x, h.z - was.z) > 0.03;
        if (moved && !was.moved && ++n === nth) return Math.max(0, i - 3);
        was = { x: h.x, z: h.z, moved };
      }
      return 0;
    }, burst);
    await begin();
  }
  for (let i = 0; i < lead; i++) await page.evaluate(() => window.__proof.tick(1 / 60));
  const dir = mkdtempSync(join(tmpdir(), 'glitch-'));
  const shots = [];
  const log = [];
  for (let i = 0; i < frames; i++) {
    const st = await page.evaluate(() => {
      window.__proof.tick(1 / 60);
      const h = window.__proof.state().her;
      return { x: h.x, z: h.z, box: window.__proof.where('ghost'), j: window.__proof.her.jumps() };
    });
    log.push(st);
    const full = `${dir}/${String(i).padStart(3, '0')}.png`;
    await page.screenshot({ path: full });
    shots.push(full);
  }
  // (close on her: the part of the page she is in over these frames, with room about it)
  let c = clip;
  if (follow) {
    const xs = log.flatMap((s) => [s.box[0], s.box[0] + s.box[2]]);
    const ys = log.flatMap((s) => [s.box[1], s.box[1] + s.box[3]]);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - 90));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - 50));
    c = [x0, y0, Math.min(1920 - x0, Math.ceil(Math.max(...xs) + 90 - x0)), Math.min(1080 - y0, Math.ceil(Math.max(...ys) + 40 - y0))];
  }
  const cut = shots.map((f, i) => {
    const o = f.replace('.png', '_c.png');
    execFileSync('magick', [f, '-crop', `${c[2]}x${c[3]}+${c[0]}+${c[1]}`, '+repage', '-bordercolor', '#05070c', '-border', '2', o]);
    return o;
  });
  const per = Math.ceil(cut.length / rows);
  const lines = [];
  for (let r = 0; r < rows; r++) {
    const f = `${dir}/row${r}.png`;
    execFileSync('magick', [...cut.slice(r * per, (r + 1) * per), '+append', f]);
    lines.push(f);
  }
  execFileSync('magick', [...lines, '-append', '-resize', `${scale}%`, `${OUT}/${name}.png`]);
  const moved = log.map((s, i) => (i ? Math.round(Math.hypot(s.x - log[i - 1].x, s.z - log[i - 1].z) * 100) : 0));
  console.log(name, 'cm moved, frame by frame:', moved.join(' '));
  return { name, centimetresMovedFrameByFrame: moved };
}

if (mode === 'strips') {
  const page = await open();
  const lampOn = { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0 };
  const lampCut = { time: 12.4, lamp: 0, ghost: 1, jo: 'idle', tv: 0 };
  const front = 'window.__proof.her.place({x:4.3,z:3.9,yaw:-1.5708,seed:5,hold:0.05});window.__proof.her.walkTo(0.9,3.9);';
  const behind = 'window.__proof.her.place({x:3.9,z:0.95,yaw:-0.85,seed:11,hold:0.05});window.__proof.her.walkTo(1.0,1.05);';
  const stand = 'window.__proof.her.place({x:3.3,z:3.3,yaw:0.4,seed:3,hold:0.05});';
  const out = [];
  // across the front of the room: sixteen frames in a row, close on her, and the whole crossing wide
  out.push(await strip(page, 'glitch-burst-front', { moment: lampOn, setup: front, burst: 1, frames: 16, rows: 2, follow: true, scale: 70 }));
  out.push(await strip(page, 'glitch-burst-front-later', { moment: lampOn, setup: front, burst: 3, frames: 16, rows: 2, follow: true, scale: 70 }));
  out.push(await strip(page, 'glitch-crossing-wide', { moment: lampOn, setup: front, lead: 0, frames: 96, rows: 8, clip: [130, 330, 1680, 750], scale: 20 }));
  // behind the couch, from the bookcase to the television: the couch and Jo before her
  out.push(await strip(page, 'glitch-burst-behind-the-couch', { moment: lampOn, setup: behind, burst: 2, frames: 16, rows: 2, follow: true, scale: 70 }));
  // the lamp cut: only the television lights her
  out.push(await strip(page, 'glitch-burst-front-lamp-cut', { moment: lampCut, setup: front, burst: 2, frames: 16, rows: 2, follow: true, scale: 70 }));
  // standing: twelve holds one after another (each frame is the one after she has stirred)
  {
    await page.evaluate(({ moment, code }) => {
      window.__proof.hold(moment);
      return new Function(code)();
    }, { moment: lampOn, code: stand });
    const dir = mkdtempSync(join(tmpdir(), 'glitch-'));
    const files = [];
    let box = null;
    for (let k = 0; k < 12; k++) {
      // on to her next stir, and a few frames past it (her gown and hair still going)
      const n0 = await page.evaluate(() => window.__proof.her.jumps().count);
      for (let i = 0; i < 400; i++) {
        const j = await page.evaluate(() => {
          window.__proof.tick(1 / 60);
          return window.__proof.her.jumps();
        });
        if (j.count > n0 && !j.jumping) break;
      }
      for (let i = 0; i < 3; i++) await page.evaluate(() => window.__proof.tick(1 / 60));
      box ??= await page.evaluate(() => window.__proof.where('ghost'));
      const f = `${dir}/${k}.png`;
      await page.screenshot({ path: f, clip: { x: Math.max(0, box[0] - 110), y: Math.max(0, box[1] - 50), width: box[2] + 220, height: box[3] + 90 } });
      files.push(f);
    }
    execFileSync('magick', [...files.slice(0, 6), '+append', `${dir}/a.png`]);
    execFileSync('magick', [...files.slice(6), '+append', `${dir}/b.png`]);
    execFileSync('magick', [`${dir}/a.png`, `${dir}/b.png`, '-append', '-resize', '70%', `${OUT}/glitch-holds-standing.png`]);
  }
  writeFileSync(`${OUT}/glitch-strips.json`, JSON.stringify({ when: new Date().toISOString(), what: 'each strip: consecutive frames of the page, a sixtieth of a second apart, read left to right, top row first', strips: out }, null, 1));
}
console.log('errors', JSON.stringify(errors));
await browser.close();
server.kill();
