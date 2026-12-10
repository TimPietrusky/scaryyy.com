// Step 16 of the proof: the room as it was rendered again (04-render.py, `room2` and `lamp`), packed for the page.
//
//   node scripts/proof/16-room-pack.mjs
//
// Its three light pictures (the lamp's, the television's as one white light on a plain screen, the rest), its two
// depths, the two patches for the kicked lamp (the lamp gone; the lamp lying where it fell) with their own exact
// depths, and the lamp itself for the second it is in the air. Writes assets/{full,half}/now_*.webp,
// patch_*.webp and assets/room2.js.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';

const OUT = 'proof/assets';
const TMP = 'assets-src/proof/pack-tmp';
mkdirSync(TMP, { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const size = (f) => statSync(f).size;
const now = {};
const what = 'room';

if (what === 'all' || what === 'room') {
  const SRC = 'assets-src/proof/frames2';
  const meta = JSON.parse(readFileSync(`${SRC}/meta.json`, 'utf8'));
  const [W, H] = meta.size;
  const bytes = { full: 0, half: 0 };
  const put = (set, name, args, src) => {
    run('cwebp', ['-quiet', ...args, src, '-o', `${OUT}/${set}/${name}.webp`]);
    bytes[set] += size(`${OUT}/${set}/${name}.webp`);
  };
  const room = {};
  for (const g of ['lamp', 'tv', 'rest']) {
    const name = `room_${g}`;
    // (Near-lossless at full size: these are the picture, and a dark room shows every block a lossy coder leaves.)
    put('full', `now_${name}_lo`, ['-near_lossless', '60', '-m', '6'], `${SRC}/${name}_lo.png`);
    put('half', `now_${name}_lo`, ['-q', '96', '-m', '6', '-sharp_yuv', '-resize', String(W / 2), String(H / 2)], `${SRC}/${name}_lo.png`);
    const hi = existsSync(`${SRC}/${name}_hi.png`) && meta.room[name].hi;
    if (hi) {
      put('full', `now_${name}_hi`, ['-q', '88', '-m', '6'], `${SRC}/${name}_hi.png`);
      put('half', `now_${name}_hi`, ['-q', '86', '-m', '6', '-resize', String(W / 4), String(H / 4)], `${SRC}/${name}_hi.png`);
    }
    room[name] = { k: meta.room[name].k, hi };
  }
  // the depths: the soft half-size one for the camera's drift, the exact one for who is before what
  run('magick', [`${SRC}/room_depth.png`, '-blur', '0x1.6', `${TMP}/now_depth.png`]);
  put('full', 'now_room_depth', ['-near_lossless', '40', '-z', '9'], `${TMP}/now_depth.png`);
  put('half', 'now_room_depth', ['-near_lossless', '40', '-z', '9', '-resize', String(W / 4), String(H / 4)], `${TMP}/now_depth.png`);
  put('full', 'now_room_depth16', ['-lossless', '-z', '9', '-exact'], `${SRC}/room_depth16.png`);
  run('magick', [`${SRC}/room_depth16.png`, '-filter', 'point', '-resize', `${W / 2}x${H / 2}!`, `${TMP}/now_depth16_half.png`]);
  put('half', 'now_room_depth16', ['-lossless', '-z', '9', '-exact'], `${TMP}/now_depth16_half.png`);
  // the lamp's two patches
  let lamp = null;
  if (meta.lamp) {
    const [x, y, w, h] = meta.lamp.rect;
    for (const state of ['gone', 'fallen']) {
      for (const g of ['tv', 'rest']) {
        const f = `${SRC}/patch_${state}_${g}_lo.png`;
        put('full', `patch_${state}_${g}`, ['-near_lossless', '60', '-m', '6'], f);
        put('half', `patch_${state}_${g}`, ['-q', '96', '-m', '6', '-sharp_yuv', '-resize', String(w / 2), String(h / 2)], f);
      }
      put('full', `patch_${state}_depth16`, ['-lossless', '-z', '9', '-exact'], `${SRC}/patch_${state}_depth16.png`);
      run('magick', [`${SRC}/patch_${state}_depth16.png`, '-filter', 'point', '-resize', `${w / 2}x${h / 2}!`, `${TMP}/patch_${state}_depth16_half.png`]);
      put('half', `patch_${state}_depth16`, ['-lossless', '-z', '9', '-exact'], `${TMP}/patch_${state}_depth16_half.png`);
    }
    lamp = { rect: [x / W, y / H, w / W, h / H], pixels: [w, h], ...meta.lamp.lamp, mesh: readFileSync(`${SRC}/lamp.bin`).toString('base64') };
  }
  now.room = { room, size: meta.size, hi: meta.hi, depth: meta.room.depth, depth16: meta.depth16, tvLight: meta.tvLight, lamp, bytes };
  console.log(`room: full ${(bytes.full / 1048576).toFixed(2)} MB, half ${(bytes.half / 1048576).toFixed(2)} MB${lamp ? `; the lamp's patch is ${meta.lamp.rect[2]} x ${meta.lamp.rect[3]}` : ''}`);
}


writeFileSync(`${OUT}/room2.js`, `// Written by scripts/proof/16-room-pack.mjs: do not edit. The room as it was rendered again (one white television\n// light on a plain screen; the couch mended), the lamp's two patches and the lamp itself.\nexport default ${JSON.stringify(now.room)};\n`);
console.log(`room2.js: ${(size(`${OUT}/room2.js`) / 1024).toFixed(0)} KB`);
