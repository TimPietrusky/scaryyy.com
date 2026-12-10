// Step 5 of the proof: the encoded renders (assets-src/proof/frames/, step 4) into what the page loads.
//
//   node scripts/proof/05-pack.mjs [images|audio|manifest]      (default: all three)
//
// Writes into proof/assets/:
//   full/   room passes at 2560x1440, people and their shadows at the size they were rendered
//   half/   the same at half size, for phones and slow connections (the page chooses at load)
//   audio/  the sounds, as two modules (made by scripts/proof/18-sound-pack.mjs, which the audio step runs)
//   manifest.js   where everything is, as a module (so the page needs no fetch for it)
//
// Pictures are WebP holding square-root-encoded linear light (see 04-render.py). At full size the room's five
// light passes, the depth and the people's alphas are near-lossless and the people's colours lossy at 96; the
// half-size set is lossy throughout but for the alphas. People are packed into atlases: one
// layout per person, shared by their three lights, so one set of rectangles serves all three.
// Needs ImageMagick (`magick`), `cwebp` and `ffmpeg` on the PATH.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';

const what = process.argv[2] ?? 'all';
const SRC = 'assets-src/proof/frames';
const OUT = 'proof/assets';
const TMP = 'assets-src/proof/pack-tmp';
for (const d of [`${OUT}/full`, `${OUT}/half`, `${OUT}/audio`, TMP]) mkdirSync(d, { recursive: true });
const meta = JSON.parse(readFileSync(`${SRC}/meta.json`, 'utf8'));
const exp = JSON.parse(readFileSync('assets-src/proof/export/manifest.json', 'utf8'));
// (What 03-people.py found when it laid captured motion on Jo: the reaction's beats and where it ends.)
if (existsSync('assets-src/proof/export/motion.json')) {
  const motion = JSON.parse(readFileSync('assets-src/proof/export/motion.json', 'utf8'));
  for (const [k, v] of Object.entries(motion.beats)) if (v !== null) exp.beats[k] = v;
  exp.clips.jo.react.to = motion.react_to;
}
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 1 << 26 });
const webp = (png, out, q, extra = []) => run('cwebp', ['-quiet', '-q', String(q), '-m', '6', ...extra, png, '-o', out]);
const [W, H] = meta.size ?? [2560, 1440];

// ------------------------------------------------------------------ the room
const ROOM = ['room_lamp', 'room_tv_a', 'room_tv_b', 'room_tv_c', 'room_rest'];
function packRoom() {
  for (const name of ROOM) {
    // (Near-lossless at full size: these five are the picture, and a dark room shows every block a lossy
    // coder leaves in a smooth wall.)
    run('cwebp', ['-quiet', '-near_lossless', '60', '-m', '6', `${SRC}/${name}_lo.png`, '-o', `${OUT}/full/${name}_lo.webp`]);
    webp(`${SRC}/${name}_lo.png`, `${OUT}/half/${name}_lo.webp`, 96, ['-sharp_yuv', '-resize', String(W / 2), String(H / 2)]);
    if (existsSync(`${SRC}/${name}_hi.png`)) {
      webp(`${SRC}/${name}_hi.png`, `${OUT}/full/${name}_hi.webp`, 88);
      webp(`${SRC}/${name}_hi.png`, `${OUT}/half/${name}_hi.webp`, 86, ['-resize', String(W / 4), String(H / 4)]);
    }
  }
  // (Softened a little: the page shifts the picture by its depth, and a hard step in the depth is a hard step
  // in the shift, which shows as teeth along the edge of the couch.)
  run('magick', [`${SRC}/room_depth.png`, '-blur', '0x1.6', `${TMP}/room_depth.png`]);
  run('cwebp', ['-quiet', '-near_lossless', '40', '-z', '9', `${TMP}/room_depth.png`, '-o', `${OUT}/full/room_depth.webp`]);
  run('cwebp', ['-quiet', '-near_lossless', '40', '-z', '9', '-resize', String(W / 4), String(H / 4), `${TMP}/room_depth.png`, '-o', `${OUT}/half/room_depth.webp`]);
}

// ------------------------------------------------------------------ atlases
/** Lays rectangles (w, h even) on pages no bigger than `max` square, tallest first, in rows. Everything stays on even pixels. */
function shelves(items, max, pad = 4) {
  const order = [...items].sort((a, b) => b.h - a.h || b.w - a.w);
  const pages = [];
  let page = null;
  let x = 0;
  let y = 0;
  let row = 0;
  for (const it of order) {
    if (!page || x + it.w + pad > max) {
      if (page) {
        y += row + pad;
        x = 0;
        row = 0;
      }
      if (!page || y + it.h + pad > max) {
        page = { w: 0, h: 0, items: [] };
        pages.push(page);
        x = 0;
        y = 0;
        row = 0;
      }
    }
    if (y + it.h + pad > max) {
      page = { w: 0, h: 0, items: [] };
      pages.push(page);
      x = 0;
      y = 0;
      row = 0;
    }
    it.page = pages.length - 1;
    it.ax = x;
    it.ay = y;
    page.items.push(it);
    page.w = Math.max(page.w, x + it.w + pad);
    page.h = Math.max(page.h, y + it.h + pad);
    x += it.w + pad;
    row = Math.max(row, it.h);
  }
  // (Sizes a multiple of four, so the half-size page is whole and even.)
  for (const p of pages) {
    p.w = Math.ceil(p.w / 4) * 4;
    p.h = Math.ceil(p.h / 4) * 4;
  }
  return pages;
}

/** One atlas page: the files copied (not blended) onto a clear or black sheet. */
function compose(out, w, h, placed) {
  const args = ['-size', `${w}x${h}`, 'xc:black', '-compose', 'Copy'];
  for (const [file, x, y] of placed) args.push(file, '-geometry', `+${x}+${y}`, '-composite');
  args.push('-alpha', 'off', '-define', 'png:compression-level=1', out);
  run('magick', args);
}

function packPerson(id) {
  const frames = Object.entries(meta[id] ?? {})
    .map(([f, v]) => ({ f: Number(f), ...v }))
    .sort((a, b) => a.f - b.f);
  const sprites = frames.filter((fr) => fr.sprite).map((fr) => ({ f: fr.f, w: fr.sprite.pw, h: fr.sprite.ph }));
  const pages = shelves(sprites, 4096);
  const where = new Map(sprites.map((s) => [s.f, s]));
  pages.forEach((p, i) => {
    for (const [size, tag, k] of [['full', '', 1], ['half', '_h', 2]]) {
      const at = (light) => p.items.map((it) => [`${SRC}/${id}/${String(it.f).padStart(3, '0')}_${light}${tag}.png`, it.ax / k, it.ay / k]);
      for (const light of ['lamp', 'tv', 'rest']) {
        const png = `${TMP}/${id}_${light}_${i}_${size}.png`;
        compose(png, p.w / k, p.h / k, at(light));
        webp(png, `${OUT}/${size}/${id}_${light}_${i}.webp`, size === 'full' ? 96 : 93, ['-sharp_yuv']);
      }
      const png = `${TMP}/${id}_alpha_${i}_${size}.png`;
      compose(png, p.w / k, p.h / k, at('alpha'));
      // (An edge is all an alpha is: it is kept as good as lossless.)
      run('cwebp', ['-quiet', '-near_lossless', '60', '-m', '6', png, '-o', `${OUT}/${size}/${id}_alpha_${i}.webp`]);
    }
  });
  // Shadows: at the size they were rendered (what matters in them is a thin dark line under a foot), half for phones.
  const shadows = frames.filter((fr) => fr.shadow).map((fr) => ({ f: fr.f, w: fr.shadow.pw, h: fr.shadow.ph }));
  for (const s of shadows) {
    s.w += s.w % 2;
    s.h += s.h % 2;
  }
  const spages = shelves(shadows, 4096);
  const swhere = new Map(shadows.map((s) => [s.f, s]));
  spages.forEach((p, i) => {
    const png = `${TMP}/${id}_shadow_${i}.png`;
    const args = ['-size', `${p.w}x${p.h}`, 'xc:white', '-compose', 'Copy'];
    for (const it of p.items) args.push(`${SRC}/${id}/${String(it.f).padStart(3, '0')}_shadow.png`, '-geometry', `+${it.ax}+${it.ay}`, '-composite');
    args.push('-alpha', 'off', '-define', 'png:compression-level=1', png);
    run('magick', args);
    webp(png, `${OUT}/full/${id}_shadow_${i}.webp`, 92);
    webp(png, `${OUT}/half/${id}_shadow_${i}.webp`, 90, ['-resize', String(p.w / 2), String(p.h / 2)]);
  });
  const out = { pages: pages.map((p) => [p.w, p.h]), shadowPages: spages.map((p) => [p.w, p.h]), frames: {} };
  for (const fr of frames) {
    if (!fr.sprite) continue;
    const s = where.get(fr.f);
    const r = (v) => Math.round(v * 100) / 100;
    const entry = { clip: fr.clip, page: s.page, rect: [s.ax, s.ay, s.w, s.h], at: [r(fr.sprite.x), r(fr.sprite.y), r(fr.sprite.w), r(fr.sprite.h)] };
    const sf = fr.shadow ? fr.f : fr.shadow_of;
    const sh = sf !== undefined ? meta[id][String(sf)]?.shadow : null;
    if (sh && swhere.has(sf)) {
      const a = swhere.get(sf);
      entry.shadow = { page: a.page, rect: [a.ax, a.ay, a.w, a.h], at: [r(sh.x), r(sh.y), r(sh.w), r(sh.h)] };
    }
    out.frames[fr.f] = entry;
  }
  return out;
}

// ------------------------------------------------------------------ sound
// All of the page's sound is packed in one place now, scripts/proof/18-sound-pack.mjs (two modules,
// proof/assets/audio/fx.js and beds.js): the first sounds' numbers that stood here are there. This step runs it.
function packAudio() {
  run('node', ['scripts/proof/18-sound-pack.mjs']);
  return {};
}

// ------------------------------------------------------------------ the manifest
function project(x, y, z) {
  // The game's point as a pixel of the full frame (see scripts/proof/plib.py).
  const lib = readFileSync('scripts/proof/plib.py', 'utf8');
  const num = (re) => lib.match(re).slice(1).map(Number);
  const [vTop] = num(/V_TOP = (-?[\d.]+)/);
  const [vFoot] = num(/V_FOOT = (-?[\d.]+)/);
  const [x0] = num(/\nX0 = (-?[\d.]+)/);
  const x1 = x0 + ((vTop - vFoot) * 16) / 9;
  const pitch = (9 * Math.PI) / 180;
  const fw = x1 - x0;
  const fh = (fw * H) / W;
  const v = y * Math.cos(pitch) - z * Math.sin(pitch);
  // (The third number is how far from the camera along its view, as the depth pass measures it: the camera
  // stands 40 m back from the middle of the frame at z = 2.3, see plib.make_camera.)
  const along = (yy, zz) => -(yy * Math.sin(pitch) + zz * Math.cos(pitch));
  const vMid = vTop - fh / 2;
  const yMid = (vMid + 2.3 * Math.sin(pitch)) / Math.cos(pitch);
  return [((x - x0) / fw) * W, ((vTop - v) / fh) * H, along(y, z) - along(yMid, 2.3) + 40];
}

const sizes = (dir) => {
  let n = 0;
  for (const f of readdirSync(dir)) n += statSync(`${dir}/${f}`).size;
  return n;
};

let people = {};
let audio = {};
if (what === 'all' || what === 'images') {
  packRoom();
  for (const id of ['jo', 'ghost']) people[id] = packPerson(id);
  writeFileSync(`${TMP}/people.json`, JSON.stringify(people));
} else if (existsSync(`${TMP}/people.json`)) people = JSON.parse(readFileSync(`${TMP}/people.json`, 'utf8'));
if (what === 'all' || what === 'audio') {
  audio = packAudio();
  writeFileSync(`${TMP}/audio.json`, JSON.stringify(audio));
} else if (existsSync(`${TMP}/audio.json`)) audio = JSON.parse(readFileSync(`${TMP}/audio.json`, 'utf8'));

const tv = exp.tv;
const corners = [
  project(tv.x - tv.w / 2, tv.y + tv.h / 2, tv.z),
  project(tv.x + tv.w / 2, tv.y + tv.h / 2, tv.z),
  project(tv.x + tv.w / 2, tv.y - tv.h / 2, tv.z),
  project(tv.x - tv.w / 2, tv.y - tv.h / 2, tv.z),
];
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const manifest = {
  built: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  size: [W, H],
  pxPerMetre: project(1, 0, 0)[0] - project(0, 0, 0)[0],
  pitch: 9,
  hi: meta.hi,
  room: Object.fromEntries(ROOM.map((n) => [n, { k: meta.room[n].k, hi: meta.room[n].hi, mean: meta.room[n].mean }])),
  tvLevels: ['room_tv_a', 'room_tv_b', 'room_tv_c'].map((n) => lum(meta.room[n].mean) / lum(meta.room.room_tv_a.mean)),
  depth: meta.room.depth,
  peopleK: meta.range.people,
  fps: exp.fps,
  clips: exp.clips,
  beats: exp.beats,
  people,
  audio,
  tv: corners.map((c) => [Math.round(c[0] * 10) / 10, Math.round(c[1] * 10) / 10]),
  lamp: project(exp.lamp.x, 1.5, exp.lamp.z).map((v) => Math.round(v * 10) / 10),
  lampDepth: project(exp.lamp.x, 1.5, exp.lamp.z)[2],
  ghostDepth: project(exp.ghost.x, 0.9, exp.ghost.z)[2],
  joDepth: project(exp.couch.x, 0.9, exp.couch.z + 0.4)[2],
  bytes: { full: sizes(`${OUT}/full`), half: sizes(`${OUT}/half`), audio: sizes(`${OUT}/audio`) },
};
writeFileSync(`${OUT}/manifest.js`, `export default ${JSON.stringify(manifest)};\n`);
const mb = (n) => (n / 1048576).toFixed(2);
console.log(`full ${mb(manifest.bytes.full)} MB, half ${mb(manifest.bytes.half)} MB, audio ${mb(manifest.bytes.audio)} MB`);
