// Step 6 of the proof: frames from the page itself, in a real browser, for the critics; and the checks.
//
//   node scripts/proof/06-capture.mjs [frames|walk|check|fps|try] [chrome|webkit]
//
//   frames   docs/proof/*.png at 1920x1080 from real Chrome (the page's own canvas, with and without its pads):
//            the live pale woman at eight spots with the lamp on and cut, close crops at double scale, a sheet
//            of her walk, Jo live against his film, the frames at the size the full game shows the room
//   walk     only the sheets of her walk
//   moves    only the sheets of her turn on the spot and her reach toward Jo
//   check    serves proof/ under both locked-down policies (connect-src 'self', connect-src 'none'), opens it
//            in real Chrome and in WebKit at a desk's size and a phone's, and reports what loaded, what was
//            refused, console errors, and that she can be walked with the keys and by a tap, and that Jo
//            reacts when he can see her
//   fps      frames a second at laptop and at phone size, she hidden, standing and walking
//   try      the frames into the scratch folder given as the third argument (for looking while building)
//
// It serves proof/ itself (scripts/serve-static.mjs) on a spare port, always under the policy below.
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, readdirSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [mode = 'frames', which = 'chrome', outArg, extra = ''] = process.argv.slice(2);
// The two policies a locked-down host has been seen to set: the page's own files may be fetched, or nothing may
// (then the page's sound, which is fetched, stays silent; everything that is seen comes as scripts and pictures).
const POLICIES = {
  self: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' data: blob:; font-src 'none'",
  none: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'",
};
const CSP = POLICIES.self;
const PORT = 5391 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
const server2 = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT + 1), '127.0.0.1', POLICIES.none], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
let URL = `http://127.0.0.1:${PORT}/`;
const OUT = mode === 'try' ? outArg : 'docs/proof';
mkdirSync(OUT, { recursive: true });

async function open(kind, viewport, query = '', scale = 1) {
  // (No window: Chrome's headless mode still draws on the graphics card with these flags, and WebKit's does too.
  // HEADED=1 opens windows, for the one measurement that might want them.)
  const browser = kind === 'webkit' ? await webkit.launch({ headless: !process.env.HEADED }) : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: Math.min(viewport.width, viewport.height) < 600, isMobile: kind !== 'webkit' && Math.min(viewport.width, viewport.height) < 600 });
  const page = await context.newPage();
  const log = { errors: [], refused: [], requests: 0, bytes: 0, failed: [] };
  page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? log.refused : log.errors).push(m.text().slice(0, 300));
  });
  page.on('requestfailed', (r) => log.failed.push(r.url().replace(URL, '')));
  // What the page asked for, weighed as the files on disk (a server that sends in chunks gives no length).
  page.on('response', (r) => {
    log.requests++;
    const path = decodeURIComponent(r.url().replace(URL, '').split('?')[0]) || 'index.html';
    if (r.status() >= 400) log.failed.push(`${r.status()} ${path}`);
    else {
      try {
        log.bytes += statSync(`proof/${path}`).size;
      } catch {
        // (Not a file of the page's.)
      }
    }
  });
  const t0 = Date.now();
  await page.goto(`${URL}${query}`);
  await page.waitForFunction(() => window.__proof && window.__proof.ready, null, { timeout: 60000 });
  log.loadMs = Date.now() - t0;
  return { browser, page, log };
}
const hold = (page, to) => page.evaluate((t) => window.__proof.hold(t), to);
const settle = (page) => page.waitForTimeout(350);

// The moments the critics are shown. `reactT` is seconds into Jo's reaction, on a rendered frame (twenty-four a
// second) so that a still is one frame and not two half-blended. `her`: where the live pale woman stands (x
// across the room, z toward the camera, yaw; `walked` and `speed` put her mid-stride).
const SPOTS = {
  'by-the-bookcase': { x: 3.9, z: 0.95, yaw: -0.852 },
  'beside-the-lamp': { x: 3.2, z: 0.9, yaw: 0.6 },
  'behind-the-couch-mid-stride': { x: 2.3, z: 1.05, yaw: 1.5708, walked: 0.3, speed: 0.6 },
  'in-front-of-the-television': { x: 1.0, z: 1.05, yaw: 0.4 },
  'at-the-door': { x: 4.72, z: 2.95, yaw: -1.5708 },
  'before-the-couch-mid-stride': { x: 2.2, z: 3.9, yaw: 1.5708, walked: 0.75, speed: 0.6 },
  'behind-the-plant': { x: 4.45, z: 3.05, yaw: -2.4 },
  'behind-the-armchair': { x: 0.72, z: 1.85, yaw: 2.6 },
};
const MOMENTS = {
  'lamp-on-jo-watching': { time: 12.4, lamp: 1, ghost: 0, jo: 'idle', tv: 0, her: SPOTS['by-the-bookcase'] },
  'lamp-cut-tv-only': { time: 12.4, lamp: 0, ghost: 0, jo: 'idle', tv: 0, her: SPOTS['by-the-bookcase'] },
  'she-shows-jo-recoils': { time: 30.2, lamp: 1, ghost: 1, jo: 'react', reactT: 32 / 24, tv: 0, her: SPOTS['by-the-bookcase'] },
  // His recoil was filmed for her at the bookcase: here she is at the television, and he starts back from the bookcase.
  'she-is-elsewhere-jo-recoils-at-the-bookcase': { time: 30.2, lamp: 1, ghost: 1, jo: 'react', reactT: 32 / 24, tv: 0, her: SPOTS['in-front-of-the-television'] },
  'jo-walking-to-the-door': { time: 32.4, lamp: 1, ghost: 1, jo: 'react', reactT: 87 / 24, tv: 2, her: SPOTS['by-the-bookcase'] },
  'empty-room-she-stays': { time: 41.0, lamp: 1, ghost: 1, jo: 'gone', tv: 0, her: SPOTS['beside-the-lamp'] },
};
for (const [name, her] of Object.entries(SPOTS)) {
  MOMENTS[`her-${name}`] = { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her };
  MOMENTS[`her-${name}-lamp-cut`] = { time: 12.4, lamp: 0, ghost: 1, jo: 'idle', tv: 0, her };
}
// A walk across the front of the room, frame by frame: where she is and how far she has gone at each.
const WALK = Array.from({ length: 8 }, (_, i) => ({ x: 3.85 - i * 0.36, z: 3.92, yaw: -1.5708, walked: 0.2 + i * 0.36, speed: 0.6 }));

// The walk, as a sheet: eight frames of her crossing before the couch, the lamp on, then cut.
async function walkSheets(page) {
  for (const lamp of [1, 0]) {
    const strips = [];
    for (const [i, her] of WALK.entries()) {
      await hold(page, { time: 12.4, lamp, ghost: 1, jo: 'idle', tv: 0, her });
      await settle(page);
      const file = `${OUT}/_walk_${i}.png`;
      await page.screenshot({ path: file, clip: { x: 330, y: 300, width: 1260, height: 720 } });
      strips.push(file);
    }
    execFileSync('magick', [...strips.slice(0, 4), '+append', `${OUT}/_walk_a.png`]);
    execFileSync('magick', [...strips.slice(4), '+append', `${OUT}/_walk_b.png`]);
    execFileSync('magick', [`${OUT}/_walk_a.png`, `${OUT}/_walk_b.png`, '-append', '-resize', '50%', `${OUT}/walk-across-the-room${lamp ? '' : '-lamp-cut'}.png`]);
    for (const f of [...strips, `${OUT}/_walk_a.png`, `${OUT}/_walk_b.png`]) execFileSync('mv', [f, `/tmp/${f.split('/').pop()}`]);
  }
}
// Two more sheets: her turn on the spot (as it happens: eight frames a quarter of a second apart, her feet
// stepping round), and her head and arm going to Jo (how far each move has got, frame by frame; held).
async function moveSheets(page) {
  const strip = async (name, shots) => {
    const files = [];
    let clip = null;
    for (const [i, shot] of shots.entries()) {
      await shot();
      if (!clip) {
        const r = await page.evaluate(() => window.__proof.where('ghost'));
        clip = { x: Math.max(0, r[0] - 110), y: Math.max(0, r[1] - 40), width: r[2] + 220, height: Math.min(1080 - Math.max(0, r[1] - 40), r[3] + 80) };
      }
      const file = `${OUT}/_${name}_${i}.png`;
      await page.screenshot({ path: file, clip });
      files.push(file);
    }
    execFileSync('magick', [...files, '+append', `${OUT}/${name}.png`]);
    for (const f of files) execFileSync('mv', [f, `/tmp/${f.split('/').pop()}`]);
  };
  // the turn
  await hold(page, { time: 12.4, lamp: 1, ghost: 1, jo: 'gone', tv: 0, her: { x: 3.55, z: 3.0, yaw: 0.2 } });
  await settle(page);
  await page.evaluate(() => {
    window.__proof.release();
    window.__proof.her.face(0.2 + Math.PI * 0.97);
  });
  await strip('turn-on-the-spot', Array.from({ length: 8 }, (_, i) => () => page.waitForTimeout(i ? 330 : 60)));
  // the reach
  const moves = [[0, 0], [0.35, -0.1], [0.75, 0.08], [1, 0.3], [1, 0.55], [1, 0.8], [1, 1], [1, 1]];
  await strip('reach-toward-jo', moves.map(([look, reach]) => async () => {
    await hold(page, { time: 12.4, lamp: 1, ghost: 1, jo: 'idle', tv: 0, her: { x: 3.0, z: 2.05, yaw: -1.35 }, moves: { look, reach } });
    await settle(page);
  }));
}
if (mode === 'moves') {
  const { browser, page } = await open(which, { width: 1920, height: 1080 }, '?ui=0&set=full');
  await moveSheets(page);
  await browser.close();
}
if (mode === 'walk') {
  const { browser, page } = await open(which, { width: 1920, height: 1080 }, '?ui=0&set=full');
  await walkSheets(page);
  await browser.close();
}

if (mode === 'frames' || mode === 'try') {
  // Clean frames (the canvas alone fills the window), then the same page as it is played, pads and all.
  const { browser, page, log } = await open(which, { width: 1920, height: 1080 }, `?ui=0&set=full${extra}`);
  for (const [name, to] of Object.entries(MOMENTS)) {
    await hold(page, to);
    await settle(page);
    await page.screenshot({ path: `${OUT}/${name}.png` });
  }
  await walkSheets(page);
  await moveSheets(page);
  console.log('clean frames', JSON.stringify({ errors: log.errors, refused: log.refused, failed: log.failed, state: await page.evaluate(() => ({ float: window.__proof.state().float, size: window.__proof.state().size, failedImages: window.__proof.loads.failed })) }));
  await browser.close();
  // Close crops at double scale: the same page at twice the pixels, cut to the person.
  const close = await open(which, { width: 1920, height: 1080 }, `?ui=0&set=full${extra}`, 2);
  // (Each crop is found from where the page itself drew the person, with room round them.)
  const crops = {
    'close-jo-watching': [MOMENTS['lamp-on-jo-watching'], 'jo', 150],
    'close-jo-recoil': [MOMENTS['she-shows-jo-recoils'], 'jo', 150],
  };
  for (const name of Object.keys(SPOTS)) {
    crops[`close-her-${name}`] = [MOMENTS[`her-${name}`], 'ghost', 55];
    if (/bookcase|television|before-the-couch|lamp/.test(name)) crops[`close-her-${name}-lamp-cut`] = [MOMENTS[`her-${name}-lamp-cut`], 'ghost', 55];
  }
  for (const [name, [to, who, pad]] of Object.entries(crops)) {
    await hold(close.page, to);
    await settle(close.page);
    const r = await close.page.evaluate((id) => window.__proof.where(id), who);
    if (!r) {
      console.log('nobody to crop for', name);
      continue;
    }
    const x = Math.max(0, r[0] - pad);
    const y = Math.max(0, r[1] - pad);
    await close.page.screenshot({ path: `${OUT}/${name}.png`, clip: { x, y, width: Math.min(1920 - x, r[2] + pad * 2), height: Math.min(1080 - y, r[3] + pad * 2) } });
  }
  await close.browser.close();
  if (mode === 'frames') {
    // The film of her at her one spot, as it was (`?ghost=film`), beside the live figure at the same spot.
    const film = await open(which, { width: 1920, height: 1080 }, '?ui=0&set=full&ghost=film', 2);
    for (const [name, lamp] of [['film-of-her-by-the-bookcase', 1], ['film-of-her-by-the-bookcase-lamp-cut', 0]]) {
      await hold(film.page, { time: 12.4, lamp, ghost: 1, jo: 'idle', tv: 0 });
      await settle(film.page);
      const r = await film.page.evaluate(() => window.__proof.where('ghost'));
      await film.page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: r[0] - 55, y: r[1] - 55, width: r[2] + 110, height: r[3] + 110 } });
    }
    await film.browser.close();
  }
  if (mode === 'frames') {
    // The J key: Jo as the game's own live figure, lit as she is, in the same three moments as his film; and close.
    const jo = await open(which, { width: 1920, height: 1080 }, '?ui=0&set=full&jo=live', 2);
    for (const [name, moment, lamp] of [['jo-live-watching', 'lamp-on-jo-watching', 1], ['jo-live-watching-lamp-cut', 'lamp-cut-tv-only', 0], ['jo-live-recoils', 'she-shows-jo-recoils', 1], ['jo-live-walking-to-the-door', 'jo-walking-to-the-door', 1]]) {
      await hold(jo.page, MOMENTS[moment]);
      await settle(jo.page);
      await jo.page.screenshot({ path: `${OUT}/${name}.png`, scale: 'css' });
      const r = await jo.page.evaluate(() => window.__proof.where('jo'));
      const x = Math.max(0, r[0] - 90);
      const y = Math.max(0, r[1] - 60);
      await jo.page.screenshot({ path: `${OUT}/close-${name}.png`, clip: { x, y, width: Math.min(1920 - x, r[2] + 180), height: Math.min(1080 - y, r[3] + 120) } });
      // the film of him at the same moment, cut the same
      await jo.page.evaluate(() => window.__proof.jo(false));
      await settle(jo.page);
      await jo.page.screenshot({ path: `${OUT}/close-${name.replace('jo-live', 'jo-film')}.png`, clip: { x, y, width: Math.min(1920 - x, r[2] + 180), height: Math.min(1080 - y, r[3] + 120) } });
      await jo.page.evaluate(() => window.__proof.jo(true));
      await settle(jo.page);
    }
    console.log('jo live', JSON.stringify({ errors: jo.log.errors, live: await jo.page.evaluate(() => window.__proof.joIsLive()) }));
    await jo.browser.close();
  }
  // As played: with the label and the pads, after a tap; she is walked a few steps with the keys.
  const played = await open(which, { width: 1920, height: 1080 }, '?set=full');
  await played.page.click('#begin');
  await played.page.waitForTimeout(600);
  await played.page.keyboard.press('2');
  await played.page.keyboard.down('ArrowLeft');
  await played.page.waitForTimeout(1800);
  await played.page.screenshot({ path: `${OUT}/page-as-played.png` });
  await played.page.keyboard.up('ArrowLeft');
  await played.page.click('#pad-lamp');
  await played.page.waitForTimeout(2600);
  await played.page.screenshot({ path: `${OUT}/page-as-played-lamp-cut.png` });
  await played.browser.close();
  // A phone, upright and on its side (the half-size pictures).
  for (const [name, viewport] of [['phone-upright', { width: 390, height: 844 }], ['phone-on-its-side', { width: 844, height: 390 }]]) {
    const phone = await open(which, viewport, '', 3);
    await phone.page.click('#begin');
    await phone.page.waitForTimeout(500);
    await hold(phone.page, MOMENTS['she-shows-jo-recoils']);
    await settle(phone.page);
    await phone.page.screenshot({ path: `${OUT}/${name}.png` });
    if (name === 'phone-upright') console.log('phone', JSON.stringify(await phone.page.evaluate(() => ({ set: window.__proof.set, size: window.__proof.state().size }))));
    await phone.browser.close();
  }
  if (mode === 'frames') {
    // At the size the full game shows this room: about a third of a 1920x1080 cutaway (the game draws the house
    // at 155 pixels a metre there; the proof's frame is 5.74 m wide).
    const small = Math.round(5.742 * 155);
    for (const name of ['lamp-on-jo-watching', 'she-shows-jo-recoils', 'jo-walking-to-the-door', 'lamp-cut-tv-only', 'her-before-the-couch-mid-stride', 'her-in-front-of-the-television-lamp-cut']) {
      execFileSync('magick', [`${OUT}/${name}.png`, '-filter', 'Lanczos', '-resize', `${small}x`, `${OUT}/game-scale-${name}.png`]);
    }
    // And set into the game's own cutaway frame (docs/nine/round3/r3-hero.png, 1440x900, 106.7 pixels a metre):
    // the same camera, so the proof's frame has an exact place in it. Everything round it is the live build.
    for (const name of ['lamp-on-jo-watching', 'she-shows-jo-recoils', 'her-before-the-couch-mid-stride']) {
      execFileSync('magick', ['docs/nine/round3/r3-hero.png', '(', `${OUT}/${name}.png`, '-filter', 'Lanczos', '-resize', '613x345!', ')', '-geometry', '+56+546', '-composite', `${OUT}/in-the-game-frame-${name}.png`]);
    }
  }
}

if (mode === 'check') {
  // Both policies, both browsers, a desk and a phone: that she is there, that the keys walk her, that a click or
  // a tap on the floor sends her there, that Jo starts when he can see her, and what was refused.
  const report = [];
  for (const [policy, port] of [['self', PORT], ['none', PORT + 1]]) {
    URL = `http://127.0.0.1:${port}/`;
    for (const kind of ['chrome', 'webkit']) {
      for (const [size, viewport, scale] of [['desktop 1440x900', { width: 1440, height: 900 }, 1], ['phone 390x844', { width: 390, height: 844 }, 3]]) {
        const { browser, page, log } = await open(kind, viewport, '', scale);
        const phone = size.startsWith('phone');
        await page.click('#begin');
        await page.waitForTimeout(1200);
        const state = () => page.evaluate(() => window.__proof.state());
        const before = await state();
        // the lamp
        await page.keyboard.press('1');
        await page.waitForTimeout(2200);
        const cut = await state();
        await page.keyboard.press('1');
        await page.waitForTimeout(500);
        // she is walked with the keys while she is hidden (Jo sees nothing)
        await page.keyboard.down('ArrowLeft');
        await page.waitForTimeout(1600);
        await page.keyboard.up('ArrowLeft');
        await page.waitForTimeout(700);
        const keyed = await state();
        // a click (a tap, on a phone) on the floor before the couch sends her there
        const at = await page.evaluate(() => {
          const box = document.getElementById('view').getBoundingClientRect();
          const p = window.__proof.her.onScreen([2.6, 0, 3.9]);
          return [box.left + p[0] * box.width, box.top + p[1] * box.height];
        });
        if (phone) await page.touchscreen.tap(at[0], at[1]);
        else await page.mouse.click(at[0], at[1]);
        await page.waitForTimeout(7500);
        const sent = await state();
        // she shows herself there: behind Jo's back
        await page.keyboard.press('2');
        await page.waitForTimeout(1500);
        const unseen = await state();
        await page.screenshot({ path: `${OUT}/check-${policy}-${kind}-${phone ? 'phone' : 'desktop'}.png` });
        // and walks round to where he can see her
        await page.evaluate(() => window.__proof.her.walkTo(3.9, 0.95));
        await page.waitForTimeout(9000);
        const seen = await state();
        await page.click('#pad-again');
        await page.waitForTimeout(1500);
        const again = await state();
        const audio = await page.evaluate(() => ({ files: Object.keys(window.__proofSound?.buffers ?? {}).length, state: window.__proofSound?.ctx?.state ?? 'none' }));
        const r2 = (v) => Math.round(v * 100) / 100;
        const row = {
          policy,
          browser: kind,
          size,
          ua: await page.evaluate(() => navigator.userAgent.replace(/^.*\) /, '')),
          loadMs: log.loadMs,
          requests: log.requests,
          megabytes: Math.round(log.bytes / 10485.76) / 100,
          set: before.set,
          float: before.float,
          canvas: before.size,
          imagesFailed: await page.evaluate(() => window.__proof.loads.failed),
          refused: log.refused.length,
          refusedWhat: [...new Set(log.refused.map((t) => (/audio|mp3/.test(t) ? 'sound (fetched)' : t.slice(0, 120))))],
          errors: log.errors,
          requestsFailed: log.failed.length,
          her: { ready: before.her.ready, start: [r2(before.her.x), r2(before.her.z)], afterKeys: [r2(keyed.her.x), r2(keyed.her.z)], afterTap: [r2(sent.her.x), r2(sent.her.z)], tapWanted: [2.6, 3.9] },
          lampCut: { level: cut.lampLevel, exposure: r2(cut.exposure) },
          joWhenSheShowsBehindHim: unseen.jo,
          joWhenSheWalksIntoHisSight: seen.jo,
          startOver: { jo: again.jo, ghost: again.ghost, lamp: again.lampOn, her: [r2(again.her.x), r2(again.her.z)] },
          audio,
          fps: sent.fps,
        };
        report.push(row);
        console.log(JSON.stringify(row));
        await browser.close();
      }
    }
  }
  writeFileSync(`${OUT}/check.json`, JSON.stringify({ policies: POLICIES, when: new Date().toISOString(), report }, null, 1));
}

if (mode === 'fps') {
  const rows = [];
  for (const [name, viewport, scale, query] of [
    ['laptop 1440x900 at 2x, full pictures', { width: 1440, height: 900 }, 2, '?set=full'],
    ['desktop 1920x1080 at 1x, full pictures', { width: 1920, height: 1080 }, 1, '?set=full'],
    ['phone 390x844 at 3x, half pictures', { width: 390, height: 844 }, 3, ''],
  ]) {
    const { browser, page } = await open(which, viewport, query, scale);
    await page.click('#begin');
    await page.waitForTimeout(800);
    const hidden = await page.evaluate(() => window.__proof.fps(3000));
    await page.evaluate(() => {
      window.__proof.her.place({ x: 3.85, z: 3.92, yaw: -1.57 });
      window.__proof.press('pad-ghost');
    });
    await page.waitForTimeout(700);
    const standing = await page.evaluate(() => window.__proof.fps(3000));
    await page.evaluate(() => window.__proof.her.walkTo(1.2, 3.9));
    const walking = await page.evaluate(() => window.__proof.fps(3500));
    const st = await page.evaluate(() => window.__proof.state());
    rows.push({ name, canvas: st.size, set: st.set, sheIsHidden: hidden, sheStands: standing, sheWalks: walking });
    console.log(JSON.stringify(rows[rows.length - 1]));
    await browser.close();
  }
  writeFileSync(`${OUT}/fps-${which}.json`, JSON.stringify(rows, null, 1));
}

server.kill();
server2.kill();
// What the page weighs, on disk.
const size = (dir) => readdirSync(dir).reduce((n, f) => n + statSync(`${dir}/${f}`).size, 0);
const page = ['index.html', 'main.js', 'live.js', 'sound.js', 'style.css', 'assets/manifest.js', 'ui/paper.png', 'ui/wash.png'].reduce((n, f) => n + statSync(`proof/${f}`).size, 0);
console.log(`on disk: page ${(page / 1024).toFixed(0)} KB, her numbers ${(size('proof/assets/live') / 1048576).toFixed(2)} MB, full pictures ${(size('proof/assets/full') / 1048576).toFixed(2)} MB, half ${(size('proof/assets/half') / 1048576).toFixed(2)} MB, audio ${(size('proof/assets/audio') / 1048576).toFixed(2)} MB`);
