// Step 18 of the proof: she is walked out of the room's open side, toward the camera, until her head fills the
// screen (proof/front.js), looked at and measured.
//
//   node scripts/proof/18-approach.mjs look <dir>      stills of the way out at both sizes, into a scratch folder
//   node scripts/proof/18-approach.mjs strips [dir]    docs/proof/approach-*.png: consecutive frames, and approach.json
//
// The page is served under the locked-down policy and opened in real Chrome without a window. Frames are stepped
// by hand (`__proof.tick`), so a strip is the same every time: her jumps come from a seed.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const [mode = 'look', outArg] = process.argv.slice(2);
const OUT = outArg ?? 'docs/proof';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7300 + Math.floor(Math.random() * 400);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const SIZES = { desk: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } };
async function open(size, query = '?drift=0&phase=prepare') {
  const page = await (await browser.newContext(SIZES[size])).newPage();
  page.on('pageerror', (e) => errors.push(`${size}: ${String(e).slice(0, 500)}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`${size} console: ${m.text().slice(0, 300)}`);
  });
  await page.goto(`http://127.0.0.1:${PORT}/${query}`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
  const failed = await page.evaluate(() => document.getElementById('failed')?.textContent);
  if (failed) console.log('FAILED:', failed);
  if (size === 'phone') await page.tap('#begin');
  else await page.click('#begin');
  await page.waitForTimeout(600);
  return page;
}
const tick = (page, n = 1) => page.evaluate((n) => {
  for (let i = 0; i < n; i++) window.__proof.tick(1 / 60);
}, n);
// (rows of `cols` pictures, side by side; no font is needed for it)
const montage = (shots, to, cols, scale = '100%') => {
  const dir = mkdtempSync(join(tmpdir(), 'rows-'));
  const rows = [];
  for (let i = 0; i < shots.length; i += cols) {
    const row = join(dir, `row-${i}.png`);
    execFileSync('magick', [...shots.slice(i, i + cols).flatMap((f) => [f, '-bordercolor', '#101010', '-border', '3']), '+append', row]);
    rows.push(row);
  }
  const tmp = `${to}.tmp.png`;
  execFileSync('magick', [...rows, '-background', '#101010', '-append', '-resize', scale, tmp]);
  renameSync(tmp, to);
};

if (mode === 'look') {
  for (const size of ['desk', 'phone']) {
    const page = await open(size);
    await page.evaluate(() => {
      window.__proof.hold({ time: 12, lamp: true, ghost: true, her: { x: 2.5, z: 3.4, yaw: 0, seed: 5 } });
      window.__proof.her.steer(0, 1);
    });
    const dir = mkdtempSync(join(tmpdir(), 'approach-'));
    const shots = [];
    const log = [];
    for (let i = 0; i < 12; i++) {
      await tick(page, i === 0 ? 1 : 14);
      const file = join(dir, `${String(i).padStart(2, '0')}.png`);
      await page.screenshot({ path: file });
      shots.push(file);
      log.push(await page.evaluate(() => ({ z: +window.__proof.state().her.z.toFixed(2), ...window.__proof.front() })));
    }
    montage(shots, `${OUT}/look-${size}.png`, size === 'desk' ? 4 : 6, size === 'desk' ? '50%' : '50%');
    console.log(size, JSON.stringify(log.map((l) => [l.z, l.on, l.most && +l.most.toFixed(2), l.size.join('x')])));
    await page.context().close();
  }
}
// The scare's two controls (docs/proof/scare3d/CONTROLS.md): `live.stare` and `front.lunge`, each at a few values,
// from three places (behind the couch at the far side of the room, the middle of the room, out at the glass).
if (mode === 'controls') {
  const PLACES = { 'behind-the-couch': { x: 1.0, z: 3.3, yaw: 2.4, seed: 3 }, 'middle': { x: 2.9, z: 1.6, yaw: -1.9, seed: 4 }, 'at-the-glass': { x: 2.5, z: 7.4, yaw: 0.2, seed: 5 } };
  const numbers = {};
  for (const size of ['desk', 'phone']) {
    const page = await open(size);
    const dir = mkdtempSync(join(tmpdir(), 'controls-'));
    for (const [name, her] of Object.entries(PLACES)) {
      const shots = [];
      const set = async (stare, lunge, tag) => {
        await page.evaluate(({ her, stare, lunge }) => {
          window.__proof.hold({ time: 12, lamp: true, ghost: true, her: { ...her, head: [1.9, 0.5, 0.4], hold: 9 } });
          window.__proof.stare(stare);
          window.__proof.lunge(lunge);
        }, { her, stare, lunge });
        // (a few frames: the page on phones follows her; her gown settles)
        await tick(page, size === 'phone' ? 40 : 4);
        const file = join(dir, `${name}-${tag}.png`);
        await page.screenshot({ path: file });
        shots.push(file);
        return page.evaluate(() => {
          const m = window.__proof.mouth?.();
          const P = (p) => window.__proof.onPage(p);
          const f = window.__proof.front();
          if (!m) return f;
          const [a, b, c] = [P(m), P([m[0], m[1] + 0.095, m[2]]), P([m[0], m[1] - 0.045, m[2]])];
          return { on: f.on, mouthAt: [+(a[0] / innerWidth).toFixed(3), +(a[1] / innerHeight).toFixed(3)], browToChinOfTheShorterSide: +((c[1] - b[1]) / Math.min(innerWidth, innerHeight)).toFixed(3), her: [window.__proof.state().her.x, window.__proof.state().her.z] };
        });
      };
      numbers[`${size} ${name}`] = { stare0: await set(0, 0, 's0'), stare1: await set(1, 0, 's1'), lunge03: await set(1, 0.3, 'l3'), lunge06: await set(1, 0.6, 'l6'), lunge1: await set(1, 1, 'l10'), back: await set(0, 0, 'back') };
      montage(shots, `${OUT}/controls-${size}-${name}.png`, 6, size === 'desk' ? '40%' : '45%');
    }
    await page.context().close();
  }
  console.log(JSON.stringify(numbers, null, 1));
}
// The strips for docs/proof: the whole way out from the middle of the room in fourteen pictures, fourteen frames
// one after another across the room's front edge (where the page's canvas takes her over from the room's), and
// Scare pressed with her at three distances. The way out is stepped by hand (the same every time); the scare
// runs by the clock, so its frames are taken as fast as a picture can be taken, and each one's time is noted.
if (mode === 'strips') {
  const numbers = { when: new Date().toISOString(), policy: CSP, sizes: {} };
  const facts = (page) => page.evaluate(() => {
    const p = window.__proof;
    const h = p.state().her;
    const P = (dx, y) => p.onPage([h.x + dx, y, h.z]);
    const [l, r, top, low, foot] = [P(-0.22, 1.36), P(0.22, 1.36), P(0, 1.56), P(0, 1.0), P(0, 0)];
    const f = p.front();
    return { z: +h.z.toFixed(3), out: +f.out.toFixed(3), page: f.on, canvas: f.size.join('x'), shoulders: +(Math.abs(r[0] - l[0]) / innerWidth).toFixed(3), headToWaist: +((low[1] - top[1]) / innerHeight).toFixed(3), tall: Math.round(foot[1] - top[1]), feet: p.her.feet().map((q) => +q[1].toFixed(3)), jumps: p.her.jumps().count };
  });
  for (const size of ['desk', 'phone']) {
    const N = { errorsBefore: errors.length };
    const dir = mkdtempSync(join(tmpdir(), 'approach-'));
    const snap = async (page, name) => {
      const file = join(dir, `${name}.png`);
      await page.screenshot({ path: file });
      return file;
    };
    // ---- the whole way out: first counted, then pictured at fourteen moments of it
    // (from the middle of the room, before the couch: round it, and out of the front)
    const START = { time: 12, lamp: true, ghost: true, her: { x: 2.9, z: 1.6, yaw: 0, seed: 5 } };
    const setOut = (page) => page.evaluate((to) => {
      window.__proof.hold(to);
      const f = window.__proof.her.floor();
      window.__proof.her.walkTo(2.5, f.end + 3.0 - 0.06);
    }, START);
    let page = await open(size);
    await setOut(page);
    let frames = 0;
    for (let stood = 0; frames < 1500 && stood < 40; frames++) {
      await tick(page);
      const f = await page.evaluate(() => ({ out: window.__proof.front().out, snap: window.__proof.her.jumps().jumping, n: window.__proof.her.jumps().count }));
      stood = f.out > 2.85 && !f.snap ? stood + 1 : 0;
    }
    await page.context().close();
    page = await open(size);
    await setOut(page);
    const shots = [];
    N.way = { frames, seconds: +(frames / 60).toFixed(2), at: [] };
    for (let i = 0, done = 0; i < 14; i++) {
      const to = Math.max(1, Math.round((frames * i) / 13));
      await tick(page, to - done);
      done = to;
      shots.push(await snap(page, `way-${i}`));
      N.way.at.push({ frame: to, ...(await facts(page)) });
    }
    montage(shots, `${OUT}/approach-${size}.png`, 7, size === 'desk' ? '34%' : '50%');
    // ---- across the front edge, frame after frame (she is carried by the same walk; the frames before her first
    // jump that lands outside, and after it)
    await page.context().close();
    page = await open(size);
    await setOut(page);
    let n = 0;
    const seen = [];
    for (; n < 600; n++) {
      await tick(page);
      seen.push(await page.evaluate(() => window.__proof.front().on));
      if (seen[n]) break;
    }
    await page.context().close();
    page = await open(size);
    await setOut(page);
    await tick(page, Math.max(1, n - 6));
    const across = [];
    N.join = { firstFrameOnThePage: n + 1, at: [] };
    for (let i = 0; i < 14; i++) {
      await tick(page);
      across.push(await snap(page, `join-${i}`));
      N.join.at.push({ frame: n - 6 + i + 1, ...(await facts(page)) });
    }
    montage(across, `${OUT}/approach-join-${size}.png`, 7, size === 'desk' ? '34%' : '50%');
    // (and the same figure on either side of the edge, 2 cm apart: how tall she is on the page there)
    N.edge = [];
    for (const z of [4.0, 4.2, 4.28, 4.3, 4.4, 4.6, 4.8, 5.0, 5.4, 5.9, 6.4, 6.9, 7.41]) {
      await page.evaluate((z) => window.__proof.hold({ her: { x: 2.5, z, yaw: 0, seed: 5 } }), z);
      await tick(page);
      const f = await facts(page);
      N.edge.push({ z, page: f.page, tall: f.tall });
    }
    await page.context().close();
    // ---- Scare pressed with her in the room, half-way out, and at the glass (by the clock)
    N.scare = {};
    for (const [name, z] of [['in-the-room', 3.6], ['half-way', 5.9], ['at-the-glass', 7.41]]) {
      page = await open(size);
      await page.evaluate((z) => {
        if (!window.__proof.state().ghost) document.getElementById('pad-ghost').click();
        window.__proof.her.place({ x: 2.5, z, yaw: 0, seed: 5 });
      }, z);
      await page.waitForTimeout(1200);
      const before = await facts(page);
      // (what the page shows, as it shows it: every picture it puts out, with its time; and beside it what the
      // scare says of itself, every frame)
      const cdp = await page.context().newCDPSession(page);
      const cast = [];
      cdp.on('Page.screencastFrame', (f) => {
        cast.push({ t: f.metadata.timestamp * 1000, data: f.data });
        cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });
      await page.evaluate(() => {
        const p = window.__proof;
        const log = (window.__told = []);
        const until = Date.now() + 4000;
        const note = () => {
          log.push([Date.now(), p.scaring() ? 1 : 0, +(+p.stare()).toFixed(2), +(+p.lunge()).toFixed(2), +p.state().her.z.toFixed(2)]);
          if (Date.now() < until) requestAnimationFrame(note);
        };
        note();
      });
      await page.waitForTimeout(250);
      const t0 = Date.now();
      if (size === 'phone') await page.tap('#pad-scare');
      else await page.keyboard.press('3');
      await page.waitForTimeout(300);
      for (let i = 0; i < 80 && (await page.evaluate(() => window.__proof.scaring())); i++) await page.waitForTimeout(50);
      await page.waitForTimeout(500);
      await cdp.send('Page.stopScreencast');
      const told = await page.evaluate(() => window.__told);
      const on = told.filter((r) => r[1]);
      const [from, to] = on.length ? [on[0][0], on[on.length - 1][0]] : [t0, t0 + 1000];
      // fourteen of them: the last before the press, and thirteen from the scare's first moment to just after its last
      const row = [];
      const ms = [];
      for (let i = 0; i < 14; i++) {
        const want = i === 0 ? t0 - 30 : from + ((to + 150 - from) * (i - 1)) / 12;
        const f = cast.reduce((best, c) => (c.t <= want + 8 && (!best || c.t > best.t) ? c : best), null) ?? cast[0];
        const file = join(dir, `scare-${name}-${i}.jpg`);
        writeFileSync(file, Buffer.from(f.data, 'base64'));
        row.push(file);
        ms.push(Math.round(f.t - t0));
      }
      const after = await facts(page);
      N.scare[name] = { before, pressedToFirstFrame: from - t0, lasted: to - from, pictures: cast.length, ms, stareMost: Math.max(...told.map((r) => r[2])), lungeMost: Math.max(...told.map((r) => r[3])), after: { z: after.z, out: after.out, feet: after.feet, stare: await page.evaluate(() => [window.__proof.stare(), window.__proof.lunge()]) } };
      montage(row, `${OUT}/approach-scare-${name}-${size}.png`, 7, size === 'desk' ? '34%' : '50%');
      await page.context().close();
    }
    N.errors = errors.slice(N.errorsBefore);
    delete N.errorsBefore;
    numbers.sizes[size] = N;
    console.log(size, 'way', N.way.frames, 'frames;', 'on the page from frame', N.join.firstFrameOnThePage, '; edge', JSON.stringify(N.edge.map((e) => e.tall)), '; errors', N.errors.length);
  }
  writeFileSync(`${OUT}/approach.json.tmp`, JSON.stringify(numbers, null, 1));
  renameSync(`${OUT}/approach.json.tmp`, `${OUT}/approach.json`);
}
console.log('errors', JSON.stringify(errors));
await browser.close();
server.kill();
