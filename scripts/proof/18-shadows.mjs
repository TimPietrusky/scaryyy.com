// Step 18 of the proof: the shadows the two live figures lay on the room, checked in the page.
//
//   node scripts/proof/18-shadows.mjs check [dir=proof] [label=now]     docs/proof/shadows/check-<label>.json; exit 1 if it fails
//   node scripts/proof/18-shadows.mjs sheets <label> [dir=proof]        docs/proof/shadows/<label>-*.png: stills of the two faults
//   node scripts/proof/18-shadows.mjs pairs <before> <after>            <before>-vs-<after>-*.png: the two side by side
//
// `check` serves a folder (the page, or a copy of it kept from before a change) under the locked-down policy and
// opens it in real Chrome without a window, with the camera's sway off (`?drift=0`), the television stopped and
// the page's own time held, so that two frames differ only by what is asked. She is put at a grid of places
// (beside the lamp on both sides, before the television, behind and beside the couch, by the bookcase, the
// corners, the open floor, the door), with the lamp on and with it cut. At each place three frames are read
// straight off the canvas:
//
//   the room with her hidden                    (the empty room)
//   her there, the figures' room shadows off    (what she covers, and what she changes that is not a shadow on the room)
//   her there, as the page draws it
//
// Her outline is where the second differs from the first (grown by a few pixels). Outside it, the third is set
// against the second: that difference is her shadow on the room and nothing else. (Against the empty room itself
// only with the lamp on: with the lamp cut the page cools the whole picture while she shows, so every point of
// an empty frame differs.) Jo is checked the same way, sitting, with his room shadows off and on.
//
// It fails a place if
//   (a) the shadow has a long, hard, straight edge: a step in how much darker the room is, taken within about five
//       pixels (no light in this room casts one so narrow a pace behind her), running straight for more than
//       EDGE_LONG of the picture's width over a part of the room that does not itself break there (where one
//       thing ends before another or two faces meet, a shadow rightly stops; and at her feet it is rightly sharp);
//   (b) a surface that faces away from the lamp and from every part of the television's screen gets darker
//       (its facing from the room's exact depth; the dark on the boards right at her feet is left out);
//   (c) more than SHARE_MOST of the picture changes by more than SHARE_BY levels of 255.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [mode = 'check', a = 'proof', b = 'now'] = process.argv.slice(2);
const OUT = 'docs/proof/shadows';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";

// What fails it.
const LIMITS = {
  EDGE_STEP: 0.03, // a step: this much of the room's own brightness, over four pixels
  EDGE_LEVELS: 2.0, // and at least this many levels of 255
  EDGE_HARD: 0.75, // and hard: this much of what the step is over eight pixels (an edge narrower than five or so)
  EDGE_LONG: 0.05, // (a) of the picture's width, running straight
  AWAY_BY: 2.5, // (b) levels darker
  AWAY_MOST: 0.0004, // (b) of the picture, at most (a few pixels at an edge are not a surface)
  SHARE_BY: 10, // (c) levels
  SHARE_MOST: 0.06, // (c) of the picture
};

// Where she is put (x across the room, z toward the camera; snapped to the nearest floor she can stand on).
const PLACES = [
  ['right of the lamp', 3.2, 0.9, 0.6],
  ['right of the lamp, close', 3.0, 0.65, 0.3],
  ['right of the lamp, a pace on', 3.45, 1.15, 0.6],
  ['left of the lamp', 2.2, 0.95, -0.5],
  ['left of the lamp, close', 2.3, 0.75, -0.3],
  ['before the lamp', 2.6, 1.15, 0.0],
  ['before the television', 1.45, 1.2, 0.2],
  ['before the television, left', 1.0, 1.05, 0.4],
  ['before the television, right', 1.9, 1.3, -0.2],
  ['behind the couch', 1.9, 3.35, 3.1],
  ['behind the couch, left', 1.2, 3.4, 2.8],
  ['behind the couch, right', 2.7, 3.4, -2.8],
  ['beside the couch, right', 3.05, 2.3, -1.2],
  ['beside the couch, left', 0.85, 2.5, 1.2],
  ['by the bookcase', 3.9, 0.95, -0.852],
  ['by the bookcase, far end', 4.45, 1.0, -0.4],
  ['corner, back left', 0.4, 0.5, 0.8],
  ['corner, back right', 4.6, 0.5, -0.8],
  ['corner, front left', 0.4, 4.2, 2.4],
  ['corner, front right', 4.6, 4.2, -2.4],
  ['open floor', 3.6, 2.4, 0.3],
  ['open floor, front', 3.3, 3.9, 0.0],
  ['at the door', 4.7, 2.9, -1.4],
];
// (and a walk past the lamp along the bookcase's side of the room, a hand's width at a time: where the published
// page's blocks were first seen)
for (let x = 3.3; x > 1.95; x -= 0.1) PLACES.push([`past the lamp, x ${x.toFixed(1)}`, x, 0.95, -1.57]);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const HOLD = { time: 12.4, jo: 'idle', tv: 0 };

if (mode === 'pairs') {
  const files = execFileSync('ls', [OUT]).toString().split('\n').filter((f) => f.startsWith(`${a}-`) && f.endsWith('.png') && !f.includes('-vs-'));
  for (const f of files) {
    const rest = f.slice(a.length + 1);
    if (!existsSync(`${OUT}/${b}-${rest}`)) continue;
    const tmp = `${OUT}/.tmp-${a}-vs-${b}-${rest}`;
    execFileSync('magick', [`${OUT}/${f}`, `${OUT}/${b}-${rest}`, '-background', '#202020', '-gravity', 'north', rest.includes('phone') ? '+smush' : '-smush', '10', `png:${tmp}`]);
    renameSync(tmp, `${OUT}/${a}-vs-${b}-${rest}`);
  }
  process.exit(0);
}

const dir = mode === 'check' ? a : b || 'proof';
const label = mode === 'check' ? b : a;
const PORT = 6500 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', dir, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const engine = process.env.ENGINE === 'webkit' ? webkit : chromium;
const browser = await engine.launch(engine === webkit ? { headless: !process.env.HEADED } : { headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
async function open(viewport, scale = 1, phone = false) {
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone && engine !== webkit })).newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 400)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Content Security Policy|Refused to connect|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 400));
  });
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
  await page.evaluate(() => window.__proof.begin?.());
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__tv?.hold?.(20));
  await page.evaluate(inPage, LIMITS);
  await page.evaluate(() => window.__sh.ready);
  return page;
}

// ------------------------------------------------------------------ in the page
function inPage(LIMITS) {
  const P = window.__proof;
  const canvas = document.getElementById('view');
  const gl = canvas.getContext('webgl2');
  const TAKES = ['LAMP_TAKES', 'TV_TAKES', 'FOOT_DARK', 'UNDER_DARK'];
  const sh = (window.__sh = { kept: {} });
  let Live = null;
  let LIVE = null;
  let PROBES = null;
  let depth = null;
  sh.ready = (async () => {
    ({ Live } = await import(new URL('live.js', location.href).href));
    ({ LIVE, PROBES } = await import(new URL('assets/live/live.js', location.href).href));
    // the room's exact depth, as the page has it
    const img = new Image();
    img.src = `assets/${P.set}/now_room_depth16.webp`;
    await img.decode();
    const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    depth = { w: c.width, h: c.height, px: g.getImageData(0, 0, c.width, c.height).data };
    return true;
  })();

  /** The figures' shadows on the room, on or off (her: 'her', Jo: 'jo'). */
  sh.shadows = (who, on) => {
    const C = who === 'jo' ? P.man()?.constructor : Live;
    if (!C) return;
    const kept = sh.kept[who] ?? (sh.kept[who] = Object.fromEntries(TAKES.map((k) => [k, C[k]])));
    for (const k of TAKES) C[k] = on ? kept[k] : 0;
  };
  /** One frame, read off the canvas: its brightness (levels of 255) and its colours, top row first. */
  sh.grab = () => {
    P.tick(0);
    const w = canvas.width;
    const h = canvas.height;
    const raw = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) px.set(raw.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const lum = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) lum[i] = 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
    return { w, h, px, lum };
  };
  /** Where she can stand nearest a place. */
  sh.snap = (x, z) => {
    const fl = P.her.floor();
    if (!fl || !fl.shut(x, z)) return [x, z];
    let best = null;
    for (let r = 0.05; r < 1.2 && !best; r += 0.05) {
      for (let k = 0; k < 48; k++) {
        const px = x + r * Math.cos((k / 48) * 6.2832);
        const pz = z + r * Math.sin((k / 48) * 6.2832);
        if (!fl.shut(px, pz)) {
          best = [px, pz];
          break;
        }
      }
    }
    return best ?? [x, z];
  };

  // The room's points and the way each surface faces, for a frame's size (from the exact depth).
  let geo = null;
  const geometry = (w, h) => {
    if (geo && geo.w === w && geo.h === h) return geo;
    const c = LIVE.camera;
    const cos = Math.cos(c.pitch);
    const sin = Math.sin(c.pitch);
    const st = P.state();
    const zoom = 1.042 + st.nudge * 0.09;
    const pan = [0, -0.002];
    const pos = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const u = ((x + 0.5) / w - 0.5) / zoom + 0.5 + pan[0];
        const v = ((y + 0.5) / h - 0.5) / zoom + 0.5 + pan[1];
        const tx = Math.min(depth.w - 1, Math.max(0, Math.floor(u * depth.w)));
        const ty = Math.min(depth.h - 1, Math.max(0, Math.floor(v * depth.h)));
        const e = (ty * depth.w + tx) * 4;
        const s = LIVE.depth16.near + ((depth.px[e] * 256 + depth.px[e + 1]) / 65535) * (LIVE.depth16.far - LIVE.depth16.near) + c.along;
        const vv = c.vTop - v * c.frameH;
        const i = (y * w + x) * 3;
        pos[i] = c.x0 + u * c.frameW;
        pos[i + 1] = vv * cos - s * sin;
        pos[i + 2] = -vv * sin - s * cos;
      }
    }
    // which way each point's surface faces: from its neighbours on each side, kept only where both sides agree
    const nor = new Float32Array(w * h * 3);
    const sure = new Uint8Array(w * h);
    const breaks = new Uint8Array(w * h);
    const D = 2;
    const f = c.forward;
    const cross = (i, ax, ay, out) => {
      const a = i + ax * 3;
      const bq = i + ay * w * 3;
      const ux = pos[a] - pos[i];
      const uy = pos[a + 1] - pos[i + 1];
      const uz = pos[a + 2] - pos[i + 2];
      const vx = pos[bq] - pos[i];
      const vy = pos[bq + 1] - pos[i + 1];
      const vz = pos[bq + 2] - pos[i + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      const flip = nx * f[0] + ny * f[1] + nz * f[2] > 0 ? -1 : 1;
      out[0] = (nx / l) * flip;
      out[1] = (ny / l) * flip;
      out[2] = (nz / l) * flip;
    };
    const n1 = [0, 0, 0];
    const n2 = [0, 0, 0];
    for (let y = D; y < h - D; y++) {
      for (let x = D; x < w - D; x++) {
        const i = (y * w + x) * 3;
        cross(i, D, D, n1);
        cross(i, -D, -D, n2);
        const agree = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2];
        nor[i] = n1[0] + n2[0];
        nor[i + 1] = n1[1] + n2[1];
        nor[i + 2] = n1[2] + n2[2];
        const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1;
        nor[i] /= l;
        nor[i + 1] /= l;
        nor[i + 2] /= l;
        sure[y * w + x] = agree > 0.985 ? 1 : 0;
        // (where the room itself breaks: one thing ends before another, or two faces meet)
        const a = i + D * 3;
        const b = i - D * 3;
        const c2 = i + D * w * 3;
        const d2 = i - D * w * 3;
        const jump = Math.max(Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]), Math.hypot(pos[c2] - pos[d2], pos[c2 + 1] - pos[d2 + 1], pos[c2 + 2] - pos[d2 + 2]));
        breaks[y * w + x] = agree < 0.94 || jump > 0.25 ? 1 : 0;
      }
    }
    // a surface that faces away from the lamp and from every part of the television's screen
    const lights = [LIVE.lamp.at, ...PROBES.tv.points];
    const away = new Uint8Array(w * h);
    let n = 0;
    for (let p = 0; p < w * h; p++) {
      if (!sure[p]) continue;
      const i = p * 3;
      let all = true;
      for (const L of lights) {
        const dx = L[0] - pos[i];
        const dy = L[1] - pos[i + 1];
        const dz = L[2] - pos[i + 2];
        if (nor[i] * dx + nor[i + 1] * dy + nor[i + 2] * dz > -0.2 * Math.hypot(dx, dy, dz)) {
          all = false;
          break;
        }
      }
      if (all) {
        away[p] = 1;
        n++;
      }
    }
    geo = { w, h, pos, nor, sure, breaks, away, awayShare: n / (w * h) };
    return geo;
  };
  sh.geometry = () => {
    const g = geometry(canvas.width, canvas.height);
    return { awayShare: g.awayShare };
  };

  const grow = (mask, w, h, r) => {
    // (a box, in two passes)
    const t = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let run = 0;
      for (let x = 0; x < w + r; x++) {
        if (x < w && mask[y * w + x]) run = 2 * r + 1;
        if (run > 0 && x - r >= 0) t[y * w + x - r] = 1;
        if (run > 0) run--;
      }
    }
    const o = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) {
      let run = 0;
      for (let y = 0; y < h + r; y++) {
        if (y < h && t[y * w + x]) run = 2 * r + 1;
        if (run > 0 && y - r >= 0) o[(y - r) * w + x] = 1;
        if (run > 0) run--;
      }
    }
    return o;
  };

  /**
   * A shadow, measured: `ref` the frame without it, `got` the frame with it, `skip` where not to look (her
   * outline), `feet` a place on the floor about which the dark at her feet is left out of (b).
   */
  sh.measure = (ref, got, skip, feet, picture) => {
    const { w, h } = ref;
    const N = w * h;
    const g = geometry(w, h);
    const dark = new Float32Array(N); // levels darker
    const rel = new Float32Array(N); // as a share of what was there
    let changed = 0;
    let looked = 0;
    let most = 0;
    let sum = 0;
    for (let i = 0; i < N; i++) {
      if (skip && skip[i]) continue;
      looked++;
      const d = ref.lum[i] - got.lum[i];
      dark[i] = d;
      rel[i] = d / Math.max(ref.lum[i], 20);
      const c = Math.max(Math.abs(ref.px[i * 4] - got.px[i * 4]), Math.abs(ref.px[i * 4 + 1] - got.px[i * 4 + 1]), Math.abs(ref.px[i * 4 + 2] - got.px[i * 4 + 2]));
      if (c > LIMITS.SHARE_BY) changed++;
      if (d > most) most = d;
      sum += Math.abs(d);
    }
    // (b) away from both lights, and darker
    let awayDark = 0;
    let awayMost = 0;
    const awayAt = [];
    for (let i = 0; i < N; i++) {
      if (!g.away[i] || (skip && skip[i])) continue;
      if (feet) {
        const q = i * 3;
        if (g.pos[q + 1] < 0.16 && Math.hypot(g.pos[q] - feet[0], g.pos[q + 2] - feet[1]) < 0.45) continue;
      }
      // (taken over a little patch: the grain differs by a level here and there)
      const x = i % w;
      const y = (i - x) / w;
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const d = (dark[i] + dark[i - 1] + dark[i + 1] + dark[i - w] + dark[i + w]) / 5;
      if (d > LIMITS.AWAY_BY) {
        awayDark++;
        if (awayAt.length < 2000) awayAt.push(i);
      }
      if (d > awayMost) awayMost = d;
    }
    // (a) a long straight edge. The room's own edges are left out: a shadow rightly stops at the edge of a thing.
    const own = new Uint8Array(N);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        // (and where the room's own picture has a sharp edge of colour, the rug's border on the boards: the same
        // shadow is more levels on the paler side of it)
        if (g.breaks[i] || Math.abs(ref.lum[i + 1] - ref.lum[i - 1]) > 18 || Math.abs(ref.lum[i + w] - ref.lum[i - w]) > 18) own[i] = 1;
      }
    }
    const no = grow(own, w, h, 3);
    if (skip) for (let i = 0; i < N; i++) if (skip[i]) no[i] = 1;
    // (smoothed a little: three by three)
    const soft = new Float32Array(N);
    const softL = new Float32Array(N);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        let s = 0;
        let l = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
          s += rel[i + j * w + k];
          l += dark[i + j * w + k];
        }
        soft[i] = s / 9;
        softL[i] = l / 9;
      }
    }
    const ex = [];
    const ey = [];
    const ea = [];
    const edge = new Uint8Array(N);
    for (let y = 5; y < h - 5; y++) {
      for (let x = 5; x < w - 5; x++) {
        const i = y * w + x;
        if (no[i] || no[i - 2] || no[i + 2] || no[i - 2 * w] || no[i + 2 * w]) continue;
        const gx = soft[i + 2] - soft[i - 2];
        const gy = soft[i + 2 * w] - soft[i - 2 * w];
        const m = Math.hypot(gx, gy);
        if (m < LIMITS.EDGE_STEP) continue;
        // (Hard: most of the step is taken within four pixels. A shadow's own edge, as wide as the light that casts
        // it is, goes on over more; where she stands on the boards it is rightly sharp, and that is left out.)
        if (!no[i - 4] && !no[i + 4] && !no[i - 4 * w] && !no[i + 4 * w] && m < LIMITS.EDGE_HARD * Math.hypot(soft[i + 4] - soft[i - 4], soft[i + 4 * w] - soft[i - 4 * w])) continue;
        if (feet && Math.hypot(g.pos[i * 3] - feet[0], g.pos[i * 3 + 2] - feet[1]) < 0.45 && g.pos[i * 3 + 1] < 0.16) continue;
        // (nor where the room's own picture steps by itself across these four pixels, a fainter edge of colour)
        if (Math.hypot(ref.lum[i + 2] - ref.lum[i - 2], ref.lum[i + 2 * w] - ref.lum[i - 2 * w]) > 8) continue;
        if (Math.hypot(softL[i + 2] - softL[i - 2], softL[i + 2 * w] - softL[i - 2 * w]) < LIMITS.EDGE_LEVELS) continue;
        ex.push(x);
        ey.push(y);
        ea.push(Math.atan2(gy, gx));
        edge[i] = 1;
      }
    }
    // lines through the edge points: each votes for the lines across its own gradient
    const TH = 180;
    const diag = Math.ceil(Math.hypot(w, h));
    const votes = new Uint16Array(TH * (2 * diag + 1));
    const cosT = new Float32Array(TH);
    const sinT = new Float32Array(TH);
    for (let t = 0; t < TH; t++) {
      cosT[t] = Math.cos((t * Math.PI) / TH);
      sinT[t] = Math.sin((t * Math.PI) / TH);
    }
    for (let k = 0; k < ex.length; k++) {
      const t0 = Math.round(((((ea[k] % Math.PI) + Math.PI) % Math.PI) / Math.PI) * TH);
      for (let dt = -3; dt <= 3; dt++) {
        const t = (((t0 + dt) % TH) + TH) % TH;
        const rho = Math.round(ex[k] * cosT[t] + ey[k] * sinT[t]) + diag;
        const q = t * (2 * diag + 1) + rho;
        if (votes[q] < 65535) votes[q]++;
      }
    }
    const need = Math.max(24, Math.round(w * LIMITS.EDGE_LONG * 0.5));
    const tops = [];
    for (let q = 0; q < votes.length; q++) if (votes[q] >= need) tops.push(q);
    tops.sort((p, q) => votes[q] - votes[p]);
    let longest = 0;
    let line = null;
    for (const q of tops.slice(0, 400)) {
      const t = Math.floor(q / (2 * diag + 1));
      const rho = (q % (2 * diag + 1)) - diag;
      // walk the line, and find its longest run of edge points (a gap of a few pixels does not end it)
      const c = cosT[t];
      const s = sinT[t];
      let run = 0;
      let gap = 0;
      let start = null;
      let bestRun = 0;
      let bestFrom = null;
      let bestTo = null;
      for (let u = -diag; u <= diag; u++) {
        const x = Math.round(rho * c - u * s);
        const y = Math.round(rho * s + u * c);
        if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
        const i = y * w + x;
        const on = edge[i] || edge[i + 1] || edge[i - 1] || edge[i + w] || edge[i - w];
        if (on) {
          if (run === 0) start = [x, y];
          run += 1 + gap;
          gap = 0;
          if (run > bestRun) {
            bestRun = run;
            bestFrom = start;
            bestTo = [x, y];
          }
        } else if (run > 0 && ++gap > 4) {
          run = 0;
          gap = 0;
        }
      }
      if (bestRun > longest) {
        longest = bestRun;
        line = [...bestFrom, ...bestTo];
      }
    }
    const out = {
      changedShare: changed / N,
      darkestLevels: Math.round(most * 10) / 10,
      meanLevels: Math.round((sum / Math.max(1, looked)) * 1000) / 1000,
      awayDarkShare: awayDark / N,
      awayDarkestLevels: Math.round(awayMost * 10) / 10,
      edgePoints: ex.length,
      notLookedAt: no.reduce((n, v) => n + v, 0) / N,
      lines: tops.length,
      longestEdge: longest / w,
      line,
    };
    out.fails = [];
    if (out.longestEdge > LIMITS.EDGE_LONG) out.fails.push('a');
    if (out.awayDarkShare > LIMITS.AWAY_MOST) out.fails.push('b');
    if (out.changedShare > LIMITS.SHARE_MOST) out.fails.push('c');
    if (picture) {
      // the difference, eight times over, on grey; edge points green, away-and-darker red, the longest line white
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const c2 = cv.getContext('2d');
      const im = c2.createImageData(w, h);
      for (let i = 0; i < N; i++) {
        const v = Math.max(0, Math.min(255, 40 + dark[i] * 8));
        im.data[i * 4] = skip && skip[i] ? 30 : v;
        im.data[i * 4 + 1] = skip && skip[i] ? 30 : v;
        im.data[i * 4 + 2] = skip && skip[i] ? 60 : v;
        im.data[i * 4 + 3] = 255;
        if (edge[i]) im.data[i * 4 + 1] = 255;
      }
      for (const i of awayAt) {
        im.data[i * 4] = 255;
        im.data[i * 4 + 1] = 0;
        im.data[i * 4 + 2] = 0;
      }
      c2.putImageData(im, 0, 0);
      if (line) {
        c2.strokeStyle = '#fff';
        c2.lineWidth = 1;
        c2.beginPath();
        c2.moveTo(line[0] + 6, line[1] + 6);
        c2.lineTo(line[2] + 6, line[3] + 6);
        c2.stroke();
      }
      out.picture = cv.toDataURL('image/png').split(',')[1];
    }
    return out;
  };
  /** The frame as a PNG (base64). */
  sh.png = (f) => {
    const cv = document.createElement('canvas');
    cv.width = f.w;
    cv.height = f.h;
    const c2 = cv.getContext('2d');
    const im = c2.createImageData(f.w, f.h);
    im.data.set(f.px);
    for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
    c2.putImageData(im, 0, 0);
    return cv.toDataURL('image/png').split(',')[1];
  };
  /** Her, at a place: the three frames, and what her shadow does to the room. */
  sh.her = (hold, name, x, z, yaw, lampOn, picture) => {
    const [sx, sz] = sh.snap(x, z);
    P.hold({ ...hold, lamp: 1, ghost: 0 });
    const empty = sh.grab();
    const again = sh.grab();
    let same = 0;
    for (let i = 0; i < empty.lum.length; i++) if (empty.lum[i] !== again.lum[i]) same++;
    const her = { x: sx, z: sz, yaw };
    sh.shadows('her', false);
    P.hold({ ...hold, lamp: 1, ghost: 1, her });
    const bare = sh.grab();
    const N = empty.w * empty.h;
    const cover = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (Math.abs(empty.px[i * 4] - bare.px[i * 4]) > 2 || Math.abs(empty.px[i * 4 + 1] - bare.px[i * 4 + 1]) > 2 || Math.abs(empty.px[i * 4 + 2] - bare.px[i * 4 + 2]) > 2) cover[i] = 1;
    }
    const skip = grow(cover, empty.w, empty.h, 3);
    let covered = 0;
    for (let i = 0; i < N; i++) covered += skip[i];
    let ref = bare;
    if (!lampOn) {
      P.hold({ ...hold, lamp: 0, ghost: 1, her });
      ref = sh.grab();
    }
    sh.shadows('her', true);
    P.hold({ ...hold, lamp: lampOn ? 1 : 0, ghost: 1, her });
    const got = sh.grab();
    const m = sh.measure(ref, got, skip, [sx, sz], picture);
    // (and, with the lamp on, against the empty room itself)
    if (lampOn) m.againstTheEmptyRoom = { changedShare: sh.measure(empty, got, skip, [sx, sz], false).changedShare };
    P.hold({ ...hold, lamp: 1, ghost: 0 });
    return { name, lamp: lampOn ? 'on' : 'cut', x: Math.round(sx * 100) / 100, z: Math.round(sz * 100) / 100, outlineShare: covered / N, frameNotSteady: same, ...m };
  };
  /**
   * The check, checked: a frame of the empty room against the same frame with a block of its wall made darker (a
   * slanted rectangle with hard edges, or the same with edges a hand wide). The first must fail (a), the second pass.
   */
  sh.self = (hold, soft) => {
    P.hold({ ...hold, lamp: 1, ghost: 0 });
    const ref = sh.grab();
    const { w, h } = ref;
    const px = new Uint8Array(ref.px);
    const lum = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // a block on the open wall at the upper left of the picture, turned a little
        const u = (x - w * 0.25) * 0.966 + (y - h * 0.2) * 0.259;
        const v = -(x - w * 0.25) * 0.259 + (y - h * 0.2) * 0.966;
        const e = soft ? w * 0.04 : 0.5;
        const k = Math.min(1, Math.max(0, (w * 0.14 - Math.abs(u)) / e)) * Math.min(1, Math.max(0, (h * 0.13 - Math.abs(v)) / e));
        const i = y * w + x;
        for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(ref.px[i * 4 + c] * (1 - 0.2 * k * k * (3 - 2 * k)));
        lum[i] = 0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2];
      }
    }
    const m = sh.measure(ref, { w, h, px, lum }, null, null, false);
    return { longestEdge: m.longestEdge, edgePoints: m.edgePoints, notLookedAt: m.notLookedAt, lines: m.lines, changedShare: m.changedShare, fails: m.fails };
  };
  /** Jo, sitting: his shadows on the room off and on. */
  sh.jo = (hold, lampOn, picture) => {
    P.hold({ ...hold, lamp: lampOn ? 1 : 0, ghost: 0 });
    sh.shadows('jo', false);
    const ref = sh.grab();
    sh.shadows('jo', true);
    const got = sh.grab();
    return { name: 'Jo, sitting', lamp: lampOn ? 'on' : 'cut', live: P.joIsLive(), ...sh.measure(ref, got, null, null, picture) };
  };
}

const save = (file, base64) => {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, Buffer.from(base64, 'base64'));
  renameSync(tmp, file);
};

if (mode === 'check') {
  const page = await open({ width: 1440, height: 900 });
  const pictures = !!process.env.PICTURES;
  const rows = [];
  const info = await page.evaluate(() => ({ ...window.__sh.geometry(), size: window.__proof.state().size, set: window.__proof.set, jo: window.__proof.joIsLive() }));
  // (the check itself: it must see a hard-edged block, and let a soft-edged one be)
  const self = { hardBlock: await page.evaluate((h) => window.__sh.self(h, false), HOLD), softBlock: await page.evaluate((h) => window.__sh.self(h, true), HOLD) };
  const selfOk = self.hardBlock.fails.includes('a') && !self.softBlock.fails.includes('a');
  console.log(`${selfOk ? 'ok    ' : 'FAIL  '} the check itself: a hard-edged block has an edge ${(self.hardBlock.longestEdge * 100).toFixed(1)}% of the width long, a soft-edged one ${(self.softBlock.longestEdge * 100).toFixed(1)}%`);
  for (const lampOn of [true, false]) {
    for (const [name, x, z, yaw] of PLACES) {
      if (ONLY && !ONLY.test(name)) continue;
      const r = await page.evaluate(([h, n, px, pz, py, on, pic]) => window.__sh.her(h, n, px, pz, py, on, pic), [HOLD, name, x, z, yaw, lampOn, pictures]);
      if (r.picture) save(`${process.env.PICTURES}/${label}-${lampOn ? 'on' : 'cut'}-${name.replace(/[ ,]+/g, '-')}.png`, r.picture);
      delete r.picture;
      rows.push(r);
    }
    const r = await page.evaluate(([h, on, pic]) => window.__sh.jo(h, on, pic), [HOLD, lampOn, pictures]);
    if (r.picture) save(`${process.env.PICTURES}/${label}-${lampOn ? 'on' : 'cut'}-jo.png`, r.picture);
    delete r.picture;
    rows.push(r);
  }
  const failed = rows.filter((r) => r.fails.length);
  const most = (k) => rows.reduce((m, r) => (r[k] > m[k] ? r : m));
  const pc = (v) => `${(v * 100).toFixed(2)}%`;
  const summary = {
    dir,
    label,
    engine: engine === webkit ? 'webkit' : 'chrome',
    ...info,
    theCheckItself: { ok: selfOk, ...self },
    limits: LIMITS,
    places: rows.length,
    failed: failed.length,
    failedA: rows.filter((r) => r.fails.includes('a')).length,
    failedB: rows.filter((r) => r.fails.includes('b')).length,
    failedC: rows.filter((r) => r.fails.includes('c')).length,
    longestEdge: { ofTheWidth: pc(most('longestEdge').longestEdge), at: `${most('longestEdge').name}, lamp ${most('longestEdge').lamp}` },
    awayDarker: { ofThePicture: pc(most('awayDarkShare').awayDarkShare), levels: most('awayDarkestLevels').awayDarkestLevels, at: `${most('awayDarkShare').name}, lamp ${most('awayDarkShare').lamp}` },
    changed: { ofThePicture: pc(most('changedShare').changedShare), at: `${most('changedShare').name}, lamp ${most('changedShare').lamp}` },
    pageErrors: errors,
  };
  const tmp = `${OUT}/.check-${label}.json.tmp`;
  writeFileSync(tmp, JSON.stringify({ summary, rows }, null, 1));
  renameSync(tmp, `${OUT}/check-${label}.json`);
  for (const r of rows) console.log(`${r.fails.length ? `FAIL ${r.fails.join('')}` : 'ok     '.slice(0, 6 + 0)} ${`${r.name}, lamp ${r.lamp}`.padEnd(44)} edge ${pc(r.longestEdge).padStart(7)}  away ${pc(r.awayDarkShare).padStart(6)} (${String(r.awayDarkestLevels).padStart(5)})  changed ${pc(r.changedShare).padStart(7)}  darkest ${String(r.darkestLevels).padStart(6)}`);
  console.log(JSON.stringify(summary, null, 1));
  await browser.close();
  server.kill();
  process.exit(failed.length || errors.length || !selfOk ? 1 : 0);
}

if (mode === 'sheets') {
  // Stills of the two faults, as the page draws them: her beside the lamp on either side (the whole picture), and
  // Jo on the couch with her out of the room (the couch, cut out); lamp on and lamp cut; a desktop and a phone.
  const SHOTS = [
    ['lamp-right', { x: 2.9, z: 0.95, yaw: -1.57 }, null],
    ['lamp-left', { x: 2.2, z: 0.95, yaw: -0.5 }, null],
    ['sofa', null, [0.17, 0.4, 0.5, 0.58]],
  ];
  for (const [device, viewport, scale, phone] of [['desktop', { width: 1440, height: 900 }, 1, false], ['phone', { width: 390, height: 844 }, 3, true]]) {
    const page = await open(viewport, scale, phone);
    for (const lamp of [1, 0]) {
      const parts = [];
      for (const [name, her, cut] of SHOTS) {
        const png = await page.evaluate(([h, to, on]) => {
          const P = window.__proof;
          const sh = window.__sh;
          P.hold({ ...h, lamp: on, ghost: to ? 1 : 0, ...(to ? { her: (([x, z]) => ({ ...to, x, z }))(sh.snap(to.x, to.z)) } : {}) });
          return sh.png(sh.grab());
        }, [HOLD, her, lamp]);
        const file = `${OUT}/.${label}-${name}-${device}-${lamp ? 'on' : 'cut'}.png`;
        save(file, png);
        if (cut) {
          const size = execFileSync('magick', ['identify', '-format', '%w %h', file]).toString().split(' ').map(Number);
          execFileSync('magick', [file, '-crop', `${Math.round(cut[2] * size[0])}x${Math.round(cut[3] * size[1])}+${Math.round(cut[0] * size[0])}+${Math.round(cut[1] * size[1])}`, '+repage', '-resize', `${size[0]}x`, file]);
        }
        parts.push(file);
      }
      // the lamp's two places one over the other; the couch on its own
      const lampSheet = `${OUT}/${label}-lamp-${device}-${lamp ? 'on' : 'cut'}.png`;
      execFileSync('magick', [parts[0], parts[1], '-background', '#202020', '-smush', '6', `png:${lampSheet}.tmp`]);
      renameSync(`${lampSheet}.tmp`, lampSheet);
      renameSync(parts[2], `${OUT}/${label}-sofa-${device}-${lamp ? 'on' : 'cut'}.png`);
      execFileSync('rm', ['-f', parts[0], parts[1]]);
    }
    await page.close();
  }
  if (errors.length) console.log('page errors:', errors);
}

await browser.close();
server.kill();
