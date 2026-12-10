// Step 26b of the proof: step 8's hair kept for ?hair=old. Since step 26 her hair's ribbons are AnyHair's, packed
// into her body (proof/assets/live/live.js) by `25-shrink.mjs body triangles hair`; step 8's go to their own module,
// proof/assets/live/hair_old.js, which the page loads with ?hair=old only (never at first load).
//
//   node scripts/proof/26-hair-pack.mjs
//
// Read from assets-src/proof/live/live.json, .bin (step 8, as step 10 packs them): the same arrays, names, types and
// numbers (positions in her body's box). Written whole to a temporary name and renamed.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/proof/live';
const OUT = 'proof/assets/live/hair_old.js';
const L = JSON.parse(readFileSync(`${SRC}/live.json`, 'utf8'));
const bin = readFileSync(`${SRC}/live.bin`);
const W = { uint8: 1, int8: 1, uint16: 2, uint32: 4 };
const arrays = {};
const parts = [];
let at = 0;
for (const [k, a] of Object.entries(L.arrays)) {
  if (!k.startsWith('hair_')) continue;
  at = Math.ceil(at / 4) * 4;
  arrays[k] = { ...a, offset: at };
  parts.push([at, bin.subarray(a.offset, a.offset + a.count * W[a.type])]);
  at += a.count * W[a.type];
}
const blob = Buffer.alloc(Math.ceil(at / 4) * 4);
for (const [o, b] of parts) b.copy(blob, o);
const verts = arrays.hair_pos.count / 3;
const module = `// Written by scripts/proof/26-hair-pack.mjs: do not edit. Step 8's ribbons of her hair (the film's own strands),
// as they were before step 26 made them AnyHair's: loaded by the page with ?hair=old only.
// ${verts} vertices, ${arrays.hair_index.count / 3} triangles.
export const HAIR = ${JSON.stringify({ arrays })};
export const HAIR_DATA = '${blob.toString('base64')}';
`;
writeFileSync(`${OUT}.tmp-pack`, module);
renameSync(`${OUT}.tmp-pack`, OUT);
console.log(OUT, module.length, 'bytes;', verts, 'vertices');
