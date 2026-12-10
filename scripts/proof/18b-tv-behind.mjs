// Step 18b of the proof: the television's picture is on its glass and nowhere else. Not on the sofa's back that
// rises before the screen, not through Jo who sits before it, not through her when she crosses it.
//
//   node scripts/proof/18b-tv-behind.mjs [dir=proof] [label=now]    docs/proof/tv-behind/check-<label>.json and
//                                                                   <label>-<device>-<scene>.png; exit 1 if it fails
//
// It serves a folder (the page, or a copy kept from before a change) under the locked-down policy and opens it in
// real Chrome without a window and without sound, the camera's sway off (`?drift=0`), at 1440x900 and at 390x844.
// The programme is stopped on two very different frames. For each, two frames are read straight off the canvas:
//
//   the page as it draws it                           (the programme's picture on)
//   the same with the picture black                   (the television's light on the room unchanged: the light is
//                                                      the shot's own, the picture is swapped for the page's own
//                                                      black one)
//
// Whatever differs between those two is the picture itself, shown. That may be on the glass where the glass is
// seen, and nowhere else. "Nowhere else" is
//
//   the room that stands before or beside the glass    (from the room's exact depth picture, by where each point of
//                                                      it is in the room: the glass is the points on the screen's
//                                                      own plane, inside its corners)
//   the figures                                        (where a frame with them differs from a frame without them,
//                                                      the screen white: Jo, and her when she is there)
//
// less a margin of EDGE pixels where either meets glass that is seen (an outline is soft by a pixel; and the glow
// the page lays round what is bright is let through by LEAK_BY). Glass in a slit no more than SLIT pixels high
// between a figure above it and the room below it does not count as seen: that is the line of picture there was
// between Jo's waist and the sofa's back, and it must not show the picture either. It fails a scene if more than LEAK_MOST of those
// points change by more than LEAK_BY levels of 255 with the picture; and it fails itself if the glass that is
// seen does NOT change with the picture (then nothing was measured).
//
// Scenes: Jo seated; her standing before the screen; Jo half risen (the lamp is cut, he gets up to see to it); Jo
// on his feet before the screen.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [dir = 'proof', label = 'now'] = process.argv.slice(2);
const OUT = 'docs/proof/tv-behind';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";

// What fails it.
const LIMITS = {
  LEAK_BY: 8, // levels of 255: more than this, with the picture against black, is the picture showing
  LEAK_MOST: 0.004, // of the points that must not show it (a few pixels are not a shape: the slit between his arm and his side is a pixel wide, and is glass)
  SLIT: 3, // pixels: glass no higher than this between a figure above it and the room below it is not glass that is seen (at 1440 across)
  EDGE: 2, // pixels left out where the room or a figure meets glass that is seen, at 1440 across (more on a finer canvas)
  GLASS_SHOWS: 0.5, // the check itself: at least this much of the glass that is seen changes with the picture
  FIGURE: 0.3, // a figure is where it takes this much of the white screen's brightness away, or changes the room this much
  COLUMN: process.env.COLUMN ? Number(process.env.COLUMN) : -1, // (to look into one column of the canvas)
};
const FRAMES = [5, 31.2]; // seconds of the programme: white paper and noodles; a dark room with a green screen
const HER = { x: 1.3, z: 1.2, yaw: 0.2 };
const DEVICES = [
  ['desktop', { width: 1440, height: 900 }, 1],
  ['phone', { width: 390, height: 844 }, 3],
];

const PORT = 6600 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', dir, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const browser = await engine.launch(engine === webkit ? { headless: !process.env.HEADED } : { headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });

/** In the page: everything that reads frames. */
async function inPage({ LIMITS, FRAMES, HER }) {
  const P = window.__proof;
  const tv = window.__tv;
  const canvas = document.getElementById('view');
  const gl = canvas.getContext('webgl2');
  const W = canvas.width;
  const H = canvas.height;
  const { LIVE } = await import(new URL('assets/live/live.js', location.href).href);
  const manifest = (await import(new URL('assets/manifest.js', location.href).href)).default;
  if (!tv || !tv.blank || !tv.texture) throw new Error('the television has no picture to swap for black (tv.texture, tv.blank)');

  // The room's exact depth, and from it which points of the picture are the glass.
  const img = new Image();
  img.src = `assets/${P.set}/now_room_depth16.webp`;
  await img.decode();
  const dc = document.createElement('canvas');
  dc.width = img.naturalWidth;
  dc.height = img.naturalHeight;
  const dx = dc.getContext('2d', { willReadFrequently: true });
  dx.drawImage(img, 0, 0);
  const depth = dx.getImageData(0, 0, dc.width, dc.height).data;
  const c = LIVE.camera;
  const cos = Math.cos(c.pitch);
  const sin = Math.sin(c.pitch);
  const T = LIVE.tv;
  const [FW, FH] = manifest.size;
  const xs = manifest.tv.map((p) => p[0] / FW);
  const ys = manifest.tv.map((p) => p[1] / FH);
  const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  // Where a point of the room's picture is on the canvas: from the page's own answer for two corners of the screen.
  const uvOf = (p) => [(p[0] - c.x0) / c.frameW, (c.vTop - (p[1] * cos - p[2] * sin)) / c.frameH];
  const A = [T.at[0] - T.w / 2, T.at[1] + T.h / 2, T.at[2]];
  const B = [T.at[0] + T.w / 2, T.at[1] - T.h / 2, T.at[2]];
  const [ua, ub, sa, sb] = [uvOf(A), uvOf(B), P.her.onScreen(A), P.her.onScreen(B)];
  const kx = (sb[0] - sa[0]) / (ub[0] - ua[0]);
  const ky = (sb[1] - sa[1]) / (ub[1] - ua[1]);
  const uv = (x, y) => [ua[0] + ((x + 0.5) / W - sa[0]) / kx, ua[1] + ((y + 0.5) / H - sa[1]) / ky];
  const glass = new Uint8Array(W * H); // 1: the glass itself is in the room's picture here
  const inRect = new Uint8Array(W * H); // 1: inside the screen's corners, or within a few pixels of them
  const pad = 6 / W;
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [u, v] = uv(x, y);
      if (u < rect[0] - pad || u > rect[2] + pad || v < rect[1] - pad || v > rect[3] + pad) continue;
      inRect[y * W + x] = 1;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (u < rect[0] || u > rect[2] || v < rect[1] || v > rect[3]) continue;
      const e = (Math.min(dc.height - 1, Math.floor(v * dc.height)) * dc.width + Math.min(dc.width - 1, Math.floor(u * dc.width))) * 4;
      const s = LIVE.depth16.near + ((depth[e] * 256 + depth[e + 1]) / 65535) * (LIVE.depth16.far - LIVE.depth16.near) + c.along;
      const z = -(c.vTop - v * c.frameH) * sin - s * cos;
      if (Math.abs(z - T.at[2]) < 0.08) glass[y * W + x] = 1;
    }
  }

  const grab = () => {
    P.tick(0);
    const px = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // (top row first)
    const out = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) out.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    return out;
  };
  const withPicture = (how, f) => {
    const was = tv.texture;
    if (how === 'black') tv.texture = tv.blank;
    if (how === 'white') tv.texture = null;
    try { return f(); } finally { tv.texture = was; }
  };
  const figuresOff = (f) => {
    const man = P.man?.();
    const st = P.state();
    const was = man ? man.gone : null;
    if (man) man.gone = true;
    const shown = !!st.ghost;
    const live = st.her ? { x: st.her.x, z: st.her.z, yaw: st.her.yaw } : null;
    if (shown) P.hold({ ghost: 0 });
    try { return f(); } finally {
      if (man) man.gone = was;
      if (shown) P.hold({ ghost: 1, her: live });
      P.tick(0);
    }
  };
  const grow = (mask, r) => {
    const t = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue;
      for (let i = Math.max(0, x - r); i <= Math.min(W - 1, x + r); i++) t[y * W + i] = 1;
    }
    const o = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!t[y * W + x]) continue;
      for (let j = Math.max(0, y - r); j <= Math.min(H - 1, y + r); j++) o[j * W + x] = 1;
    }
    return o;
  };
  const lum = (f, i) => f[i * 4] * 0.2126 + f[i * 4 + 1] * 0.7152 + f[i * 4 + 2] * 0.0722;

  /** One scene as the page stands now: measured on each of the programme's frames. `picture`: also a sheet. */
  const measure = (name) => {
    const edge = Math.max(LIMITS.EDGE, Math.round((LIMITS.EDGE * W) / 1440));
    // the figures: where they are
    tv.hold(FRAMES[0]);
    const whiteWith = withPicture('white', grab);
    const whiteBare = figuresOff(() => withPicture('white', grab));
    const figure = new Uint8Array(W * H);
    let figures = 0;
    for (let i = 0; i < W * H; i++) {
      if (!inRect[i]) continue;
      const a = lum(whiteBare, i);
      const d = Math.abs(a - lum(whiteWith, i));
      if (d > LIMITS.FIGURE * Math.max(a, 40)) { figure[i] = 1; figures++; }
    }
    // the glass that is seen, and a margin about it
    const seen = new Uint8Array(W * H);
    let seenN = 0;
    for (let i = 0; i < W * H; i++) if (glass[i] && !figure[i]) { seen[i] = 1; seenN++; }
    // A slit of glass between a figure above and the room below, a few pixels high, is not glass that is seen:
    // nobody sits a hand above the sofa's back. (That slit was there, all along Jo's waist, with the picture in it.)
    const slitHigh = Math.max(LIMITS.SLIT, Math.round((LIMITS.SLIT * W) / 1440));
    const slit = new Uint8Array(W * H);
    let slits = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (!seen[i]) continue;
      let above = false, below = false;
      for (let k = 1; k <= slitHigh && !above; k++) above = y - k >= 0 && !!figure[i - k * W];
      for (let k = 1; k <= slitHigh && !below; k++) below = y + k < H && !glass[i + k * W] && !figure[i + k * W];
      if (above && below) { slit[i] = 1; slits++; }
    }
    for (let i = 0; i < W * H; i++) if (slit[i]) seen[i] = 0;
    const near = grow(seen, edge);
    const rows = [];
    let sheet = null;
    for (const at of FRAMES) {
      tv.hold(at);
      const on = grab();
      const black = withPicture('black', grab);
      let must = 0, leak = 0, worst = 0, shows = 0, onFigure = 0, leakFigure = 0, onRoom = 0, leakRoom = 0;
      const map = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) {
        if (!inRect[i]) continue;
        const d = Math.max(Math.abs(on[i * 4] - black[i * 4]), Math.abs(on[i * 4 + 1] - black[i * 4 + 1]), Math.abs(on[i * 4 + 2] - black[i * 4 + 2]));
        if (seen[i]) { if (d > 20) shows++; continue; }
        if (near[i] && !slit[i]) continue;
        must++;
        if (figure[i]) onFigure++; else onRoom++;
        if (d > LIMITS.LEAK_BY) { leak++; if (figure[i]) leakFigure++; else leakRoom++; map[i] = 1; }
        if (d > worst) worst = d;
      }
      const st = tv.state();
      // (for looking into one column of the canvas: COLUMN=<x>)
      const column = [];
      if (LIMITS.COLUMN >= 0) for (let y = y0; y <= Math.min(H - 1, y1 + 12); y++) {
        const i = y * W + LIMITS.COLUMN;
        const d = Math.max(Math.abs(on[i * 4] - black[i * 4]), Math.abs(on[i * 4 + 1] - black[i * 4 + 1]), Math.abs(on[i * 4 + 2] - black[i * 4 + 2]));
        column.push(`${y}:${glass[i] ? 'g' : '-'}${figure[i] ? 'f' : '-'}${seen[i] ? 's' : '-'}${near[i] ? 'n' : '-'}:${d}`);
      }
      rows.push({
        column: column.length ? column.join(' ') : undefined,
        programme: at, shot: st.shot, light: st.light.map((v) => +v.toFixed(2)),
        mustNotShow: must, shows: leak, share: must ? leak / must : 0, worst,
        onFigures: onFigure, showsOnFigures: leakFigure, onRoom, showsOnRoom: leakRoom,
        glassSeen: seenN, glassShows: seenN ? shows / seenN : 0, slit: slits,
      });
      // a sheet: as drawn, and where it shows (red)
      const w = x1 - x0 + 1 + 40, h = Math.min(H - y0, y1 - y0 + 1 + 60);
      const ox = Math.max(0, x0 - 20), oy = Math.max(0, y0 - 10);
      if (!sheet) { sheet = document.createElement('canvas'); sheet.width = w * 2 * FRAMES.length; sheet.height = h; }
      const cx = sheet.getContext('2d');
      const a = cx.createImageData(w, h), b = cx.createImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (oy + y) * W + Math.min(W - 1, ox + x), o = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) { a.data[o + k] = on[i * 4 + k]; b.data[o + k] = map[i] ? (k === 0 ? 255 : 0) : seen[i] ? 40 : near[i] && inRect[i] ? 90 : on[i * 4 + k] * 0.5 + 60; }
        a.data[o + 3] = 255; b.data[o + 3] = 255;
      }
      const n = FRAMES.indexOf(at);
      cx.putImageData(a, n * 2 * w, 0);
      cx.putImageData(b, n * 2 * w + w, 0);
    }
    return { scene: name, figures, rows, sheet: sheet.toDataURL('image/png').split(',')[1] };
  };

  const out = { size: [W, H], set: P.set, glass: glass.reduce((a, b) => a + b, 0), scenes: [] };
  const hold = { time: 12.4, jo: 'idle', tv: 0 };
  // 1. Jo seated
  P.hold({ ...hold, lamp: 1, ghost: 0 });
  out.scenes.push(measure('Jo seated'));
  // 2. she stands before the screen
  P.hold({ ...hold, lamp: 1, ghost: 1, her: HER });
  out.scenes.push(measure('her before the screen'));
  P.hold({ ...hold, lamp: 1, ghost: 0 });
  // 3. the lamp is cut: he gets up
  const man = P.man?.();
  if (man && man.ready) {
    P.press('pad-lamp');
    let t = 0;
    for (; t < 40 && man.state !== 'rise'; t += 1 / 30) P.tick(1 / 30);
    for (let i = 0; i < 40 && man.state === 'rise' && man.clipT < 0.62; i++) P.tick(1 / 60);
    out.rise = { after: +t.toFixed(2), state: man.state, clipT: +(man.clipT ?? 0).toFixed(2) };
    if (man.state === 'rise') out.scenes.push(measure('Jo half risen'));
    for (let i = 0; i < 300 && man.state === 'rise'; i++) P.tick(1 / 60);
    for (let i = 0; i < 12; i++) P.tick(1 / 60);
    out.stood = { state: man.state, at: [+man.root.x.toFixed(2), +man.root.z.toFixed(2)] };
    out.scenes.push(measure('Jo on his feet'));
  } else out.noMan = true;
  return out;
}

const results = [];
const errors = [];
for (const [device, viewport, scale] of DEVICES) {
  const phone = device === 'phone';
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone && engine !== webkit })).newPage();
  page.on('pageerror', (e) => errors.push(`${device}: ${String(e.stack ?? e).slice(0, 400)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${device}: ${m.text().slice(0, 300)}`); });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0&ui=0`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 40000 });
  await page.evaluate(() => window.__proof.begin?.());
  await page.waitForTimeout(900);
  let r;
  try {
    r = await page.evaluate(inPage, { LIMITS, FRAMES, HER });
  } catch (e) {
    errors.push(`${device}: ${String(e).slice(0, 600)}`);
    await page.close();
    continue;
  }
  for (const s of r.scenes) {
    const file = `${OUT}/${label}-${device}-${s.scene.replace(/[^a-z]+/gi, '-').toLowerCase()}.png`;
    writeFileSync(`${file}.tmp`, Buffer.from(s.sheet, 'base64'));
    renameSync(`${file}.tmp`, file);
    delete s.sheet;
    s.sheetFile = file;
  }
  results.push({ device, ...r });
  await page.close();
}
await browser.close();
server.kill();

// ---- the verdict
const failed = [];
const self = [];
const pct = (v) => `${(v * 100).toFixed(3)}%`;
for (const r of results) {
  console.log(`\n${r.device}  canvas ${r.size.join('x')}  pictures "${r.set}"${r.rise ? `  (he rose after ${r.rise.after} s; on his feet at ${r.stood.at.join(', ')}, ${r.stood.state})` : ''}`);
  if (r.noMan) self.push(`${r.device}: no live Jo to get up`);
  if (!r.scenes.some((s) => s.scene === 'Jo half risen') && !r.noMan) self.push(`${r.device}: he did not get up`);
  for (const s of r.scenes) {
    for (const row of s.rows) {
      const bad = row.share > LIMITS.LEAK_MOST;
      if (bad) failed.push(`${r.device}, ${s.scene}, programme at ${row.programme} s`);
      if (row.glassShows < LIMITS.GLASS_SHOWS) self.push(`${r.device}, ${s.scene}, programme at ${row.programme} s: only ${pct(row.glassShows)} of the glass that is seen changes with the picture`);
      if (row.column) console.log(`    column ${LIMITS.COLUMN}: ${row.column}`);
      console.log(`  ${bad ? 'FAIL' : 'ok  '} ${s.scene.padEnd(22)} programme ${String(row.programme).padStart(5)} s  shows on ${pct(row.share).padStart(8)} of ${row.mustNotShow} points before the glass (figures ${row.showsOnFigures}/${row.onFigures}, room ${row.showsOnRoom}/${row.onRoom}), worst ${row.worst} levels; the glass that is seen changes on ${pct(row.glassShows)}`);
    }
    if (s.scene !== 'Jo seated' && s.figures < 200) self.push(`${r.device}, ${s.scene}: no figure found before the screen (${s.figures} points)`);
  }
}
if (!results.length) self.push('no device was measured');
for (const e of errors) console.log(`page error: ${e}`);
for (const e of self) console.log(`FAIL the check itself: ${e}`);
const summary = { dir, label, engine: engine === webkit ? 'webkit' : 'chrome', limits: LIMITS, frames: FRAMES, failed, self, errors };
const tmp = `${OUT}/.check-${label}.json.tmp`;
writeFileSync(tmp, JSON.stringify({ summary, results }, null, 1));
renameSync(tmp, `${OUT}/check-${label}.json`);
console.log(`\n${failed.length ? `FAILED: the television shows where it must not in ${failed.length} of ${results.reduce((n, r) => n + r.scenes.reduce((m, s) => m + s.rows.length, 0), 0)}` : 'passed: the television shows on its glass only'}  (${OUT}/check-${label}.json)`);
process.exit(failed.length || errors.length || self.length ? 1 : 0);
