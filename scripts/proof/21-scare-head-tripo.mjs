// Packs head_tripo for the page: her face under her hair (docs/proof/scare3d/FORMAT.md, version 3).
//
//   node scripts/proof/21-scare-head-tripo.mjs [take] [name]  (take: the pack to use, default "a"; name: default head_tripo)
//   node scripts/proof/21-scare-head-tripo.mjs a_bust head_tripo_bust      (the version 3 bust, built with BUST=1)
//
// Reads what the Blender step left in assets-src/proof/scare3d/pack/<take>/ (head.json: counts, named points, the
// jaw, the eyes, the fit; head.<array>.bin: the numbers; head.png: the colour picture) and writes
//
//   proof/assets/scare3d/head_tripo.js          the module: geometry, parts, jaw weights, named points
//   proof/assets/scare3d/head_tripo.webp        the colour picture, 2048 px
//   proof/assets/scare3d/head_tripo.half.webp   the same at 1024 px
//   proof/assets/scare3d/head_tripo.normal.webp        the normal picture (tangent space, green up), 2048 px
//   proof/assets/scare3d/head_tripo.normal.half.webp   the same at 1024 px
//
// each whole under a temporary name and then renamed (the page is published while this runs). The steps before it:
//   node scripts/proof/21-scare-head-refs.mjs                 the reference busts (google/nano-banana-3/edit)
//   node scripts/proof/21-scare-head-scan.mjs <take>          the scan (tripo3d/h3.5/multiview-to-3d)
//   blender -b -P scripts/proof/21-scare-head-tripo.py -- <take>      clean, cut, mouth, eyes, weights, fit
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

const take = process.argv[2] || 'a';
const SRC = `assets-src/proof/scare3d/pack/${take}`;
const OUT = 'proof/assets/scare3d';
const NAME = process.argv[3] || 'head_tripo';
mkdirSync(OUT, { recursive: true });
const meta = JSON.parse(readFileSync(`${SRC}/head.json`, 'utf8'));
const b64 = (name) => readFileSync(`${SRC}/head.${name}.bin`).toString('base64');
const streams = ['chest', 'fade'].filter((n) => existsSync(`${SRC}/head.${n}.bin`));  // version 3, optional
const size = { pos: 12, nor: 12, uv: 8, part: 1, jaw: 1, ...Object.fromEntries(streams.map((n) => [n, 1])) };
for (const [name, bytes] of Object.entries(size)) {
  const have = statSync(`${SRC}/head.${name}.bin`).size;
  if (have !== bytes * meta.count) throw new Error(`${name}: ${have} bytes for ${meta.count} points`);
}
if (statSync(`${SRC}/head.index.bin`).size !== meta.triangles * 12) throw new Error('index: not three to a triangle');

const whole = (file, make) => { const tmp = `${file}.part`; make(tmp); renameSync(tmp, file); return statSync(file).size; };
const full = whole(`${OUT}/${NAME}.webp`, (tmp) => execFileSync('cwebp', ['-quiet', '-q', String(meta.quality?.full ?? 84), '-m', '6', '-sharp_yuv', '-resize', '2048', '2048', `${SRC}/head.png`, '-o', tmp]));
const half = whole(`${OUT}/${NAME}.half.webp`, (tmp) => execFileSync('cwebp', ['-quiet', '-q', String(meta.quality?.half ?? 86), '-m', '6', '-sharp_yuv', '-resize', '1024', '1024', `${SRC}/head.png`, '-o', tmp]));

// The normal picture: numbers, not colour. Lossless if the whole set stays inside the budget (2.5 MB full, 1.2 MB
// half), else lossy at quality 92 with sharp YUV (plain lossy WebP halves the colour resolution a normal is made of).
const BUDGET = { full: 2.5 * 1024 * 1024, half: 1.2 * 1024 * 1024 };
const modGuess = Math.ceil((meta.count * 34 + meta.triangles * 12) * 4 / 3) + 4096;
const normal = (file, px, room) => {
  let how = 'lossless';
  let n = whole(file, (tmp) => execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', '-resize', String(px), String(px), `${SRC}/head.normal.png`, '-o', tmp]));
  if (n > room) {
    how = 'quality 92, sharp YUV';
    n = whole(file, (tmp) => execFileSync('cwebp', ['-quiet', '-q', '92', '-m', '6', '-sharp_yuv', '-resize', String(px), String(px), `${SRC}/head.normal.png`, '-o', tmp]));
  }
  return [n, how];
};
const hasNormal = existsSync(`${SRC}/head.normal.png`);
const [nFull, howFull] = hasNormal ? normal(`${OUT}/${NAME}.normal.webp`, 2048, BUDGET.full - modGuess - full) : [0, ''];
const [nHalf, howHalf] = hasNormal ? normal(`${OUT}/${NAME}.normal.half.webp`, 1024, BUDGET.half - modGuess - half) : [0, ''];

const { quality, ...keep } = meta;
const HEAD = {
  name: NAME,
  version: 3,
  count: meta.count,
  triangles: meta.triangles,
  pos: b64('pos'), nor: b64('nor'), uv: b64('uv'), index: b64('index'), part: b64('part'), jaw: b64('jaw'),
  ...Object.fromEntries(streams.map((n) => [n, b64(n)])),
  ...Object.fromEntries(Object.entries(keep).filter(([k]) => !['count', 'triangles'].includes(k))),
  pictures: { full: `${NAME}.webp`, half: `${NAME}.half.webp`, ...(hasNormal ? { normal: `${NAME}.normal.webp`, normalHalf: `${NAME}.normal.half.webp` } : {}) },
};
const text = `// Written by scripts/proof/21-scare-head-tripo.mjs: do not edit. Her face under her hair, from a 3D scan of\n// reference pictures of our own scare face (docs/proof/scare3d/FORMAT.md, version 3; docs/proof/scare3d/tripo/).\nexport const HEAD = ${JSON.stringify(HEAD)};\n`;
const mod = whole(`${OUT}/${NAME}.js`, (tmp) => writeFileSync(tmp, text));
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`${NAME}: ${meta.count} points, ${meta.triangles} triangles; module ${kb(mod)}; colour ${kb(full)} / ${kb(half)}; normal ${kb(nFull)} (${howFull}) / ${kb(nHalf)} (${howHalf}); the full set ${kb(mod + full + nFull)}, the half set ${kb(mod + half + nHalf)}`);
writeFileSync(`${SRC}/packed.json`, JSON.stringify({ module: mod, full, half, normal: nFull, normalHalf: nHalf, normalHow: [howFull, howHalf] }, null, 1));
