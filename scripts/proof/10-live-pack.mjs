// Step 10 of the proof: the live pale woman's files, packed for the page.
//
//   node scripts/proof/10-live-pack.mjs
//
// Reads assets-src/proof/live/ (scripts/proof/08-live.py: her mesh, skeleton, walk, hair, the room's furniture
// and where she can walk; 09-probes.py: the room's light, measured, and its depth to the millimetre) and writes
//
//   proof/assets/live/live.js          everything that is numbers, as one module: what it is (JSON) and the
//                                      numbers themselves in base64. A module, not a file to fetch: a host that
//                                      lets a page load its own scripts and pictures and nothing else still
//                                      gets her (the proof runs under connect-src 'none').
//   proof/assets/<set>/ghost_colour.webp, ghost_normal.webp   her pictures (the game's own)
//   proof/assets/<set>/room_depth16.webp   the room's depth, exact: two bytes a point (red coarse, green fine)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/proof/live';
const OUT = 'proof/assets';
mkdirSync(`${OUT}/live`, { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
const live = JSON.parse(readFileSync(`${SRC}/live.json`, 'utf8'));
const probes = JSON.parse(readFileSync(`${SRC}/probes.json`, 'utf8'));
const depth = JSON.parse(readFileSync(`${SRC}/depth16.json`, 'utf8'));
const b64 = (file) => readFileSync(file).toString('base64');

const folder = 'public/people/ghost';
const colour = readdirSync(folder).find((f) => f.startsWith('Color_'));
const normal = readdirSync(folder).find((f) => f.startsWith('NormalGL_'));
const sizes = { full: 1024, half: 512 };
const bytes = { full: 0, half: 0 };
// Jo as a live figure too (scripts/proof/11-live-jo.py): packed by 10b-jo-pack.mjs, called at the end of this.
const jo = existsSync(`${SRC}/jo.json`);
for (const set of ['full', 'half']) {
  const n = String(sizes[set]);
  const put = (name, args, src) => {
    const out = `${OUT}/${set}/${name}.webp`;
    run('cwebp', ['-quiet', ...args, src, '-o', out]);
    bytes[set] += statSync(out).size;
  };
  put('ghost_colour', ['-q', '90', '-m', '6', '-sharp_yuv', '-resize', n, n], `${folder}/${colour}`);
  put('ghost_normal', ['-q', '88', '-m', '6', '-resize', n, n], `${folder}/${normal}`);
  if (set === 'full') put('room_depth16', ['-lossless', '-z', '9', '-exact'], `${SRC}/room_depth16.png`);
  else {
    // (Every other point, not an average: a depth half-way between a chair and the wall behind it is nothing's.)
    run('magick', [`${SRC}/room_depth16.png`, '-filter', 'point', '-resize', `${depth.size[0] / 2}x${depth.size[1] / 2}!`, `${SRC}/room_depth16_half.png`]);
    put('room_depth16', ['-lossless', '-z', '9', '-exact'], `${SRC}/room_depth16_half.png`);
  }
}

const module = `// Written by scripts/proof/10-live-pack.mjs: do not edit. The live pale woman: her mesh, skeleton, walk and hair,
// the room's furniture and floor for her, and the room's light as it was measured (scripts/proof/08-live.py,
// 09-probes.py). Numbers are little-endian, in base64.
export const LIVE = ${JSON.stringify({ ...live, depth16: depth, pictures: bytes })};
export const PROBES = ${JSON.stringify(probes)};
export const LIVE_DATA = '${b64(`${SRC}/live.bin`)}';
export const PROBE_DATA = '${b64(`${SRC}/probes.bin`)}';
`;
writeFileSync(`${OUT}/live/live.js`, module);
const mb = (n) => (n / 1048576).toFixed(2);
// Jo (his numbers, his pictures, his hair) is packed by a step of his own, which writes each file whole.
if (jo) execFileSync('node', ['scripts/proof/10b-jo-pack.mjs'], { stdio: 'inherit' });
console.log(`live: module ${mb(module.length)} MB; her pictures and the exact depth: full ${mb(bytes.full)} MB, half ${mb(bytes.half)} MB`);
