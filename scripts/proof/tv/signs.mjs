// The signs on the television, mended. Some signs in the programme's shots came out of the picture model as
// writing, and were first only smudged (blurred) in pack.mjs. Here each such shot is sent back to fal's FLUX.2
// [pro] edit with the signs named, and what is drawn on them asked for as plain paper shapes. pack.mjs then lays
// only the parts of the mended picture where the signs are (EDIT[n].signs) over the shot as it was, so that
// nothing else in it changes, and the same over the mouth's other frame.
//
//   node scripts/proof/tv/signs.mjs           every picture below that is not there yet, then the mended shots
//   node scripts/proof/tv/signs.mjs 19        only shot 19's whole picture, made again (the one there is kept as shot_19_tN.jpg)
//   node scripts/proof/tv/signs.mjs 19c1      only shot 19's first part (CROPS), made again
//
// Where a sign is small, or the whole picture came back moved, only a part of the shot round it is sent (CROPS),
// brought up to the full size first, and the answer brought down again and put back in its place: whatever moved
// moves a fraction of a point. Writes assets-src/proof/show/signs/shot_NN.jpg (the whole picture as it came
// back), shot_NN_cK.jpg (the parts), and shot_NN.png: the shot with its parts put back, which pack.mjs reads.
// Every call is noted in docs/proof/spend.md.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { get, run } from '../fal.mjs';

const SRC = 'assets-src/proof/show';
const OUT = `${SRC}/signs`;
mkdirSync(OUT, { recursive: true });
const pad = (n) => String(n).padStart(2, '0');
const dataUri = (file) => `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;

const KEEP = 'Keep this picture exactly as it is: the same framing, the same paper cut-out figures, buildings, lanterns, rain and light, the same colours, nothing moved, nothing added.';
const PLAIN = 'Each of those signs keeps its size, its place, its colour and its glow; only what is drawn on it changes, to plain simple shapes cut out of paper, as described. No letters, no numbers, no words, no characters or symbols of any writing system, no logos, anywhere in the picture.';

// What to change in each shot. Where a shot's background is out of focus (27, 46), the signs stay as soft as the rest of it.
const SIGNS = {
  1: 'Change only three small glowing signs: the small orange sign hanging above the left end of the striped awning of the cart now shows a column of three plain round dots; the small green sign above the right end of the awning shows one plain five-pointed star; the tiny green sign just above the head of the lavender robot shows one plain round dot.',
  2: 'Change only four signs: the tall dark green vertical banner to the left of the woman now shows three plain glowing green circles stacked one above the other; the small pink panel at the far left, lower down, shows two plain wavy horizontal stripes; the tall dark green vertical banner to the right of the woman shows a column of three plain glowing green diamonds; the small orange panel at the right, lower down, shows three plain straight vertical stripes.',
  10: 'Change only four signs: the tall narrow pink vertical sign behind the flying cars, right of the middle, now shows a column of plain glowing pink rings, one above the other, from its top to its bottom; the pink sign at the upper left behind the first silver car shows one plain five-pointed star; the pink sign at the lower left by the lanterns shows one plain round dot and a single plain wave; the orange sign at the lower right shows a single plain long wavy line.',
  19: 'Change only four signs behind the pigeons: the tall glowing orange sign at the right now shows a column of three plain round dots; the narrow pale teal sign behind the second pigeon is a plain glowing panel with nothing on it; the green sign in the middle above the wire shows two plain circles one above the other; the small green sign below the wire, under the middle pigeon, shows one plain round dot.',
  27: 'Change only the four out-of-focus glowing signs far behind the robot, keeping them just as soft and out of focus as they are now: the pink sign at the top left shows one big plain round circle; the green sign at the left below it shows one plain half circle; the tall pink vertical sign at the top right shows two plain circles one above the other; the orange sign at the right shows one plain round circle. Nothing else on them.',
  36: 'One change only: the second, smaller scooter on the right of the tower, with a woman with green hair and a small girl riding it, is gone; where it was there is only the dark rainy sky, the falling rain and the edge of the cloud above, as in the rest of the sky. The scooter with the three small figures lower down, on the purple ribbon, stays exactly as it is.',
  39: 'Change only two glowing green square signs: the one on the wall at the left of the arched doorway now shows one plain round paper circle in its middle; the one at the top right corner shows three plain small round dots in a row. The pink sign with the orange swirl at the right stays exactly as it is.',
  45: 'Change only the three square glowing tiles stacked on the wall at the right: the pink tile at the top now shows one plain white paper circle; the green tile in the middle shows one plain five-pointed star; the orange tile at the bottom shows one plain round dot.',
  46: 'Change only the two tall vertical glowing signs far behind her, keeping them just as soft and out of focus as the rest of the background: the purple one at the left and the pink one at the right are now plain glowing panels with a few soft round dots of light on them, one above the other.',
  47: 'Change only the pink glowing sign on the building at the right edge, at the height of the robot\'s hand: it now shows one plain crescent moon. Everything else, including the pink sign with the spiral at the left and the green signs, stays exactly as it is.',
};

// The parts: [x, y, w, h] of the 1024 x 576 shot (16:9, so that it comes back the same shape), what to change in it,
// and, if need be: `use` [x, y, w, h], only this of it is put back (19: the part reaches into the orange sign,
// which comes from the whole picture); `gain`, its light brought to the shot's (36: the sky came back lighter).
const PART = 'This is a part of a larger picture, seen close.';
const CROPS = {
  1: [[296, 118, 448, 252, 'Change only three small glowing signs far behind, out of focus: the orange sign above the left end of the striped awning, the green sign above its right end, and the small green sign above the head of the lavender robot. Each keeps its size, place, colour and glow, and stays just as soft and out of focus as now; on each there is now only a column of two or three plain round dots of brighter light, nothing else.']],
  19: [[480, 160, 384, 216, 'Change only the tall green glowing sign in the middle, behind the wire with the orange lanterns: it stays the same green, the same size, in the same place, and as soft and out of focus as now; on it there are now only two plain round green circles one above the other, nothing else.', { use: [600, 160, 140, 216] }]],
  36: [[520, 212, 256, 144, 'One change only: the two small paper figures riding a pale blue scooter (one with green hair, one in a pink dress) are gone, scooter and all; where they were there is only the dark rainy sky with thin falling rain, as round it. The curved purple paper ribbon at the bottom left, the purple tower at the left, the cloud at the top and the grey building at the right stay exactly as they are.', { gain: 0.77 }]],
  39: [[150, 200, 288, 162, 'Change only the glowing green square sign on the dark wall: it stays the same bright green, the same size, in the same place, with the same dark frame; on it there is now only one plain round paper circle of a deeper green, nothing else.'],
    [800, 0, 224, 126, 'Change only the glowing green square sign at the top: it stays the same bright green, the same size, in the same place, with the same dark frame; on it there are now only three plain small round paper dots in a row, of a deeper green, nothing else. The orange paper lanterns stay exactly as they are.']],
  // (46: the whole picture's left sign came back with marks on it that still read as writing)
  46: [[0, 152, 432, 243, 'Change only the tall narrow purple glowing sign at the left, far behind, out of focus: it stays the same purple, the same size, in the same place, and just as soft and out of focus as now; on it there are now only three plain round dots of brighter light, one above the other, nothing else.']],
  47: [[704, 228, 320, 180, 'Change only the pink glowing sign on the dark building: it stays the same pink, the same size, in the same place; on it there is now only one plain crescent moon cut from pale pink paper, nothing else.']],
};

const arg = process.argv[2] ?? null;
const only = arg && /^\d+$/.test(arg) ? Number(arg) : null;
const onlyCrop = arg && /^\d+c\d+$/.test(arg) ? arg : null;
const todo = Object.keys(SIGNS).map(Number).filter((n) => (onlyCrop ? false : only ? n === only : !existsSync(`${OUT}/shot_${pad(n)}.jpg`)));
const crops = Object.entries(CROPS).flatMap(([n, cs]) => cs.map((c, i) => ({ n: Number(n), k: i + 1, c }))).filter(({ n, k }) => (onlyCrop ? `${n}c${k}` === onlyCrop : only ? false : !existsSync(`${OUT}/shot_${pad(n)}_c${k}.jpg`)));
const keep = (file) => {
  if (!existsSync(file)) return;
  const tries = readdirSync(OUT).filter((f) => f.startsWith(file.split('/').pop().replace('.jpg', '_t'))).length;
  renameSync(file, file.replace('.jpg', `_t${tries + 1}.jpg`));
};
if (only) keep(`${OUT}/shot_${pad(only)}.jpg`);
if (onlyCrop) keep(`${OUT}/shot_${onlyCrop.replace(/^(\d+)c/, (_, n) => `${pad(Number(n))}_c`)}.jpg`);
async function mend(n) {
  const prompt = `${KEEP} ${SIGNS[n]} ${n === 36 ? 'No writing anywhere.' : PLAIN} Same crude flat paper cut-out look.`;
  const res = await run('fal-ai/flux-2-pro/edit', { prompt, image_urls: [dataUri(`${SRC}/shot_${pad(n)}.jpg`)], image_size: { width: 1024, height: 576 }, output_format: 'jpeg', safety_tolerance: '5' }, { note: `television programme: shot ${n}, signs mended (plain shapes for writing)`, cost: 0.045 });
  writeFileSync(`${OUT}/shot_${pad(n)}.jpg`, await get(res.images[0].url));
  console.log('wrote', `${OUT}/shot_${pad(n)}.jpg`);
}
async function mendPart({ n, k, c: [x, y, w, h, text] }) {
  const part = `${OUT}/part_${pad(n)}_${k}.jpg`;
  execFileSync('magick', [`${SRC}/shot_${pad(n)}.jpg`, '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-filter', 'Lanczos', '-resize', '1024x576!', '-quality', '95', part]);
  const prompt = `${PART} ${KEEP} ${text} ${n === 36 ? 'No writing anywhere.' : PLAIN} Same crude flat paper cut-out look.`;
  const res = await run('fal-ai/flux-2-pro/edit', { prompt, image_urls: [dataUri(part)], image_size: { width: 1024, height: 576 }, output_format: 'jpeg', safety_tolerance: '5' }, { note: `television programme: shot ${n}, signs mended, part ${k} (${w}x${h} brought up to 1024x576)`, cost: 0.045 });
  writeFileSync(`${OUT}/shot_${pad(n)}_c${k}.jpg`, await get(res.images[0].url));
  console.log('wrote', `${OUT}/shot_${pad(n)}_c${k}.jpg`);
}
const queue = [...todo.map((n) => () => mend(n)), ...crops.map((c) => () => mendPart(c))];
let failed = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const job = queue.shift();
    try {
      await job();
    } catch (e) {
      failed++;
      console.log('a mend failed:', String(e.message || e).slice(0, 300));
    }
  }
}));
console.log(`${todo.length + crops.length - failed} mended, ${failed} failed`);
if (failed) process.exit(1);

// The mended shots, for pack.mjs: the whole picture as it came back, with each part brought down to its size and
// put back in its place over it. (pack.mjs takes only the signs from it, EDIT[n].signs, each inside a part where
// the shot has parts.)
for (const n of Object.keys(SIGNS).map(Number)) {
  const args = [`${OUT}/shot_${pad(n)}.jpg`];
  for (const [i, [x, y, w, h, , opts = {}]] of (CROPS[n] ?? []).entries()) {
    const part = `${OUT}/shot_${pad(n)}_c${i + 1}.jpg`;
    if (!existsSync(part)) throw new Error(`shot ${n}: part ${i + 1} is missing`);
    const [ux, uy, uw, uh] = opts.use ?? [x, y, w, h];
    args.push('(', part, '-filter', 'Lanczos', '-resize', `${w}x${h}!`, ...(opts.gain ? ['-evaluate', 'multiply', String(opts.gain)] : []), '-crop', `${uw}x${uh}+${ux - x}+${uy - y}`, '+repage', ')', '-geometry', `+${ux}+${uy}`, '-composite');
  }
  execFileSync('magick', [...args, `${OUT}/shot_${pad(n)}.png`]);
}
console.log(`mended shots: ${Object.keys(SIGNS).map((n) => `${OUT}/shot_${pad(Number(n))}.png`).join(' ')}`);
