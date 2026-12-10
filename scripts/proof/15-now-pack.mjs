// Step 15 of the proof: what the live round added, packed for the page.
//
//   node scripts/proof/15-now-pack.mjs [show|sound]      (default: both)
//
//   show    the television's programme (scripts/proof/13-show.mjs): every shot at 512 x 288 on one sheet
//           (assets/full/show.webp; half size for phones), and for each shot how long it runs, how its frame
//           moves, its mouth's other frame if someone talks, and the colour of the light it throws
//   sound   every sound of the page, by scripts/proof/18-sound-pack.mjs (which this step runs)
// (The room rendered again, and the lamp's patches: 16-room-pack.mjs.)
// and writes assets/now.js: what the page needs to know about all of it.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const what = process.argv[2] || 'all';
const OUT = 'proof/assets';
const TMP = 'assets-src/proof/pack-tmp';
mkdirSync(TMP, { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const size = (f) => statSync(f).size;
const keep = `${TMP}/now.json`;
const now = existsSync(keep) ? JSON.parse(readFileSync(keep, 'utf8')) : {};

if (what === 'all' || what === 'show') {
  const SRC = 'assets-src/proof/show';
  const shots = JSON.parse(readFileSync(`${SRC}/shots.json`, 'utf8'));
  const CW = 512;
  const CH = 288;
  const COLS = 8;
  // (A shot whose signs came out as real writing is cut closer, to what it is of.)
  const CUT = { 12: '620x349+200+200' };
  const cells = [];
  const pad = (n) => String(n).padStart(2, '0');
  const cell = (file, n) => {
    const out = `${TMP}/show_${cells.length}.png`;
    run('magick', [file, ...(CUT[n] ? ['-crop', CUT[n], '+repage'] : []), '-resize', `${CW}x${CH}!`, out]);
    // the colour of its light: its mean, in linear light
    const mean = run('magick', [out, '-colorspace', 'RGB', '-resize', '1x1!', '-depth', '16', 'txt:-']).toString().match(/\(([\d.]+),([\d.]+),([\d.]+)/).slice(1, 4).map((v) => Number(v) / 65535);
    cells.push(out);
    return { at: cells.length - 1, mean };
  };
  const list = shots.map((s) => {
    const a = cell(`${SRC}/shot_${pad(s.n)}.jpg`, s.n);
    const bFile = `${SRC}/shot_${pad(s.n)}_b.jpg`;
    const b = s.talks && existsSync(bFile) ? cell(bFile, s.n) : null;
    return { n: s.n, seconds: s.seconds, move: s.move, a: a.at, b: b ? b.at : -1, mean: a.mean };
  });
  // The light each shot throws: its own colour, and brighter or darker than the programme's middle by how much
  // brighter or darker the shot is (a good deal less than in proportion: a room's light does not swing as a
  // picture does). The programme's middle is as bright as the old film's first shot was.
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const middle = list.reduce((n, s) => n + lum(s.mean) * s.seconds, 0) / list.reduce((n, s) => n + s.seconds, 0);
  for (const s of list) {
    const l = Math.max(lum(s.mean), 1e-4);
    const level = Math.min(1.9, Math.max(0.35, 0.9 * (l / middle) ** 0.6));
    // (a little toward white: a screen's light in a room is never as coloured as its picture)
    s.light = s.mean.map((v) => Math.round(((v / l) * 0.75 + 0.25) * level * 1000) / 1000);
    delete s.mean;
  }
  const rows = Math.ceil(cells.length / COLS);
  // (rows put side by side, then one under the other: `montage` wants a font even when it writes no words)
  const strips = [];
  for (let r = 0; r < rows; r++) {
    const strip = `${TMP}/show_row_${r}.png`;
    run('magick', [...cells.slice(r * COLS, (r + 1) * COLS), '+append', '-background', 'black', '-extent', `${COLS * CW}x${CH}`, strip]);
    strips.push(strip);
  }
  run('magick', [...strips, '-append', `${TMP}/show.png`]);
  run('cwebp', ['-quiet', '-q', '84', '-m', '6', '-sharp_yuv', `${TMP}/show.png`, '-o', `${OUT}/full/show.webp`]);
  run('cwebp', ['-quiet', '-q', '82', '-m', '6', '-sharp_yuv', '-resize', String((COLS * CW) / 2), String((rows * CH) / 2), `${TMP}/show.png`, '-o', `${OUT}/half/show.webp`]);
  now.show = { cols: COLS, rows, cell: [CW, CH], seconds: Math.round(list.reduce((n, s) => n + s.seconds, 0) * 10) / 10, shots: list, bytes: { full: size(`${OUT}/full/show.webp`), half: size(`${OUT}/half/show.webp`) } };
  console.log(`show: ${list.length} shots, ${cells.length} pictures, ${now.show.seconds} s; sheet ${COLS * CW} x ${rows * CH}: full ${(now.show.bytes.full / 1048576).toFixed(2)} MB, half ${(now.show.bytes.half / 1048576).toFixed(2)} MB`);
}

if (what === 'all' || what === 'sound') {
  // All of the page's sound is packed in one place now, scripts/proof/18-sound-pack.mjs (two modules beside the
  // page, which sound.js reads; the round's numbers that stood here are there). This step runs it.
  run('node', ['scripts/proof/18-sound-pack.mjs']);
  delete now.audio;
  delete now.audioBytes;
  console.log('sound: packed by 18-sound-pack.mjs');
}

writeFileSync(keep, JSON.stringify(now));
writeFileSync(`${OUT}/now.js`, `// Written by scripts/proof/15-now-pack.mjs: do not edit. The live round: the television's programme, the round's\n// sounds, the room as it was rendered again, the lamp's two patches and the lamp itself.\nexport default ${JSON.stringify(now)};\n`);
console.log(`now.js: ${(size(`${OUT}/now.js`) / 1024).toFixed(0)} KB`);
