// Step 26 (Jo rebuild), part 3: Jo in the page, in the game's own camera, for the look gate. Headless, muted,
// under the locked-down policy (connect-src 'none'); no window is opened.
//
//   node scripts/proof/26-jo-look.mjs load                      the page loads (as it is: the rebuilt Jo; and with ?jobody=old): no "did not load", no errors
//   node scripts/proof/26-jo-look.mjs shots <outdir> [old|next] stills and strips
//
// shots: at 1440x900 and 390x844, Jo standing (from the front and the side), and one loop of his run and of his walk,
// a frame every 1/30 s, seen from the side (he goes across the room) and from the front (he comes toward the
// camera), cropped about him; each strip also as one picture (<what>-strip.png). `old` is Jo as the page has him
// now; `next` is the rebuilt Jo (proof/assets/live/jo-next.js). The run and the walk are set going at full pace
// (no run-up: the room is not long enough for one), so the strip is a stride at speed. The ways are the open
// floor nearest the camera (z 3.85, across) and right of the couch (x 4.0, toward the camera).
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [mode = 'load', out = 'docs/proof/jo-rebuild/look', which = 'next'] = process.argv.slice(2);
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7300 + 60 + Math.floor(Math.random() * 30);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
// (ENGINE=webkit: the same in WebKit, Safari's engine)
const WEBKIT = process.env.ENGINE === 'webkit';
const browser = WEBKIT ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const SCREENS = { desk: { w: 1440, h: 900, dsf: 1, crop: [340, 540] }, phone: { w: 390, h: 844, dsf: 3, crop: [140, 200] } };
const errors = [];
let failed = 0;

async function open(screen, query) {
  const sc = SCREENS[screen];
  const context = await browser.newContext({ viewport: { width: sc.w, height: sc.h }, deviceScaleFactor: sc.dsf, hasTouch: screen === 'phone', isMobile: screen === 'phone' && !WEBKIT });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${screen}${query}: ${String(e.stack ?? e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${screen}${query} console: ${m.text().slice(0, 300)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/${query}`);
  await page.waitForFunction(() => (window.__proof && window.__proof.ready && window.__proof.man()?.ready) || /did not load|cannot run/i.test(document.body.innerText), null, { timeout: 60000 });
  const bad = await page.evaluate(() => /did not load|cannot run/i.test(document.body.innerText));
  if (bad) failed++;
  return { context, page, bad };
}

if (mode === 'load') {
  for (const q of ['?drift=0', '?drift=0&jobody=old']) {
    for (const screen of Object.keys(SCREENS)) {
      const { context, page, bad } = await open(screen, q);
      const info = await page.evaluate(() => { const m = window.__proof.man(); return { asset: m?.meta?.rebuilt ? 'rebuilt' : 'as was', dqs: !!m?.meta?.dqs, run: !!m?.clips?.run }; });
      // a few frames drawn, with him on screen
      await page.evaluate(() => { for (let i = 0; i < 30; i++) window.__proof.tick(1 / 60); });
      console.log('load', WEBKIT ? 'webkit' : 'chrome', q, screen, bad ? 'DID NOT LOAD' : 'loaded', JSON.stringify(info));
      await context.close();
    }
  }
} else {
  mkdirSync(out, { recursive: true });
  const query = `?ui=0&drift=0&set=full${which === 'old' ? '&jobody=old' : ''}`;
  const made = [];
  for (const screen of Object.keys(SCREENS)) {
    const sc = SCREENS[screen];
    const { context, page, bad } = await open(screen, query);
    if (bad) { console.log(screen, 'DID NOT LOAD'); await context.close(); continue; }
    await page.evaluate(() => {
      window.__proof.phase('prepare');
      window.__proof.hold({ time: 12.4, lamp: 1, ghost: 0, tv: 0 });
    });
    const at = (p) => page.evaluate((p) => { const P = window.__proof; const q = P.her.onScreen(p); const box = document.getElementById('view').getBoundingClientRect(); return [box.left + q[0] * box.width, box.top + q[1] * box.height]; }, p);
    const shot = async (file, centre) => {
      const [cw, ch] = sc.crop;
      const [x, y] = await at(centre);
      const clip = { x: Math.max(0, Math.min(sc.w - cw, x - cw / 2)), y: Math.max(0, Math.min(sc.h - ch, y - ch / 2)), width: cw, height: ch };
      await page.screenshot({ path: file, clip });
      made.push(file);
      return file;
    };
    // standing, from the front and the side, in the middle of the room's floor
    for (const [name, yaw] of [['front', 0], ['side', Math.PI / 2], ['back', Math.PI]]) {
      await page.evaluate((yaw) => { const m = window.__proof.man(); m.walk = null; m.turn = null; m.state = 'halt'; m.t = 0; m.from = null; m.blend = 1; m.rebase(3.9, 2.2, yaw); for (const l of m.legs) Object.assign(l, { lock: null, w: 0, step: null, pivot: null }); m.look.to = null; for (let i = 0; i < 20; i++) window.__proof.tick(1 / 60); }, yaw);
      await shot(`${out}/${which}-${screen}-stand-${name}.png`, [3.9, 0.95, 2.2]);
    }
    if (screen === 'desk') await page.screenshot({ path: `${out}/${which}-${screen}-stand-full.png` }).then(() => made.push(`${out}/${which}-${screen}-stand-full.png`));
    // a stride at full pace, from the side (across the room) and from the front (toward the camera)
    for (const gait of ['run', 'walk']) {
      for (const [view, from, to] of [['side', [1.0, 3.85], [5.2, 3.85]], ['front', [4.0, 0.3], [4.0, 4.4]]]) {
        const info = await page.evaluate(([gait, from, to]) => {
          const m = window.__proof.man();
          const yaw = Math.atan2(to[0] - from[0], to[1] - from[1]);
          m.turn = null; m.state = 'halt'; m.from = null; m.blend = 1; m.rebase(from[0], from[1], yaw);
          for (const l of m.legs) Object.assign(l, { lock: null, w: 0, step: null, pivot: null });
          m.look.to = null;
          const run = gait === 'run';
          const speed = run && m.clips.run ? m.clips.run.speed * m.constructor.RUN_PACE : run ? m.clips.walk.speed * 1.35 : m.clips.walk.speed * (m.clips.run ? Math.min(0.82 * m.constructor.WALK_PACE, m.constructor.WALK_MOST) : 0.82);
          m.walk = { way: [to], speed, dist: 0, then: 'halt', face: null, stopping: false, ...(run ? { haste: 1.35 } : {}) };
          m.anger = run ? 3 : 0;
          m.state = 'walk'; m.t = 0;
          // (settle into the stride: a fifth of a second; the open floor in front of everything is short)
          for (let i = 0; i < 12; i++) window.__proof.tick(1 / 60);
          const c = run && m.clips.run ? m.clips.run : m.clips.walk;
          return { speed: m.walk.speed, seconds: c.stride / m.walk.speed, x: m.root.x, z: m.root.z };
        }, [gait, from, to]);
        const n = Math.round(info.seconds * 30) + 1;
        const files = [];
        for (let k = 0; k < n; k++) {
          const p = await page.evaluate(() => { const m = window.__proof.man(); return [...m.wp[m.pelvis]]; });
          files.push(await shot(`${out}/${which}-${screen}-${gait}-${view}-${String(k).padStart(2, '0')}.png`, [p[0], 0.95, p[2]]));
          await page.evaluate(() => { window.__proof.tick(1 / 60); window.__proof.tick(1 / 60); });
        }
        const strip = `${out}/${which}-${screen}-${gait}-${view}-strip.png`;
        // (two rows when long, so it can be looked at)
        const half = Math.ceil(files.length / 2);
        execFileSync('magick', [...files.slice(0, half), '+append', `${strip}.a.png`]);
        execFileSync('magick', [...files.slice(half), '+append', `${strip}.b.png`]);
        execFileSync('magick', [`${strip}.a.png`, `${strip}.b.png`, '-background', '#202020', '-append', strip]);
        execFileSync('rm', [`${strip}.a.png`, `${strip}.b.png`]);
        made.push(strip);
        console.log(screen, gait, view, `${info.speed.toFixed(2)} m/s, ${n} frames over ${info.seconds.toFixed(3)} s`, strip);
      }
    }
    await context.close();
  }
  writeFileSync(`${out}/${which}-files.json`, JSON.stringify(made, null, 1));
}
console.log('did not load:', failed, '| page and console errors:', errors.length, JSON.stringify(errors, null, 1));
await browser.close();
server.kill();
process.exit(failed || errors.length ? 1 : 0);
