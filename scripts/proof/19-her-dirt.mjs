// Step 19 of the proof: the dirt on her gown, as a picture.
//
//   node scripts/proof/19-her-dirt.mjs            assets-src/proof/live/her_dirt.png, and packed for the page:
//                                                 proof/assets/full/ghost_dirt.webp, proof/assets/half/ghost_dirt.webp
//   node scripts/proof/19-her-dirt.mjs look       only the PNG (for looking while building)
//
// Her gown is a white gown that has been through wet earth. Its own picture (the game's) is cut into hundreds of
// small pieces, so nothing can be painted across it: the dirt is a picture of its own, laid round her in the
// page as round a post (proof/live.js, `gownDirt`): across is the way round her (the middle of the picture is
// her front, its two ends meet at her back), down is her height (the top row is 1.44 m from the floor, the
// bottom row the floor). What is kept is what the cloth gives back of the light, as a share of clean cloth:
// white is clean.
//
// It starts from a photograph of ruined cloth (`19-her-cloth.mjs`, take a: mud along its bottom edge, splashes,
// runs, the prints of dirty hands), taken as a share of its own clean cloth, its two ends faded into each other
// so that they meet behind her without a seam, its browns held back (the floor lamp is orange: a brown stain
// under it is an orange one, and reads as paint) and its stains deepened. Over that, placed by a seed and the
// same every time: old blood, dried dark, in a patch at her hip with runs down from it and another low at her
// back; soot across her shoulders and her back, where the photograph is nearly clean; her cuffs and her
// collar; the hem black all the way round; and the yellow-grey of cloth long unwashed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';

const W = 512;
const H = 768;
const LAP = 56;      // how many columns of the photograph's two ends are faded into each other
const TALL = 1.44;   // metres the picture is tall (as `gownDirt` in live.js has it)
const ROUND = 0.95;  // metres round her, about (for the size of things; her gown is 0.9 m round at the hem)
const LOW = -0.09;   // the photograph's bottom edge is this far under the floor: its mud stands a hand high over her hem (at 0.07 to 0.1), not to her knees
const SRC = 'assets-src/proof/live';
const OUT = 'proof/assets';

// ---------------------------------------------------------------- noise that meets itself round her
const hash = (ix, iy, seed) => {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
};
const ease = (t) => t * t * (3 - 2 * t);
/** `x` in cells, `period` cells round her. */
const noise = (x, y, period, seed) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = ease(x - ix);
  const fy = ease(y - iy);
  const a = ((ix % period) + period) % period;
  const b = (a + 1) % period;
  const top = hash(a, iy, seed) + (hash(b, iy, seed) - hash(a, iy, seed)) * fx;
  const bot = hash(a, iy + 1, seed) + (hash(b, iy + 1, seed) - hash(a, iy + 1, seed)) * fx;
  return top + (bot - top) * fy;
};
/** `u` round her (0..1), `v` down the picture (0..1); `fx` cells round, `fy` cells down, at the coarsest. */
const fbm = (u, v, fx, fy, octaves, seed) => {
  let sum = 0;
  let amp = 0.5;
  let all = 0;
  for (let k = 0; k < octaves; k++) {
    const m = 1 << k;
    sum += noise(u * fx * m, v * fy * m, fx * m, seed + k * 17) * amp;
    all += amp;
    amp *= 0.5;
  }
  return sum / all;
};
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** How far round her two places are, in metres (the short way). */
const round = (u, u0) => ((((u - u0 + 0.5) % 1) + 1) % 1 - 0.5) * ROUND;
let seed = 20261209;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const between = (a, b) => a + (b - a) * rnd();

// ---------------------------------------------------------------- the photograph, as a share of its clean cloth
const WIDE = W + LAP;
const raw = execFileSync('magick', [`${SRC}/cloth/a.png`, '-resize', `${WIDE}x${H}!`, '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 26 });
const lin = new Float32Array(WIDE * H * 3);
for (let i = 0; i < lin.length; i++) lin[i] = Math.pow(raw[i] / 255, 2.2);
// (its clean cloth: what nine points in ten of its upper half are darker than, colour by colour)
const white = [0, 1, 2].map((e) => {
  const all = [];
  for (let row = 0; row < H * 0.5; row += 2) for (let col = 0; col < WIDE; col += 2) all.push(lin[(row * WIDE + col) * 3 + e]);
  all.sort((p, q) => p - q);
  return all[Math.floor(all.length * 0.9)];
});
const photo = (col, row, e) => {
  // (its two ends, faded into each other over `LAP` columns: column 0 is behind her)
  const at = (c) => lin[(row * WIDE + c) * 3 + e] / white[e];
  return col < LAP ? at(W + col) + (at(col) - at(W + col)) * ease(col / LAP) : at(col);
};

// ---------------------------------------------------------------- what is laid over it, placed once
// (u: 0.5 is her front, 0.25 and 0.75 her sides where her arms hang, 0 and 1 her back; y: metres from the floor)
const MUD = [0.085, 0.074, 0.064];
const BLOOD = [0.15, 0.078, 0.064];
const BLOOD_EDGE = [0.085, 0.045, 0.04];
const SOOT = [0.17, 0.17, 0.185];
const GRIME = [0.4, 0.375, 0.34];
const HANDS = [0.24, 0.215, 0.19];
const AGE = [0.82, 0.775, 0.68];

// Old blood: a patch (pulled long down the cloth, its edge anything but round), and runs down from it.
const blood = [
  { u: 0.6, y: 0.8, r: 0.085, tall: 1.5, s: 31, much: 0.92, runs: 4 },
  { u: 0.065, y: 0.76, r: 0.075, tall: 1.25, s: 41, much: 0.88, runs: 3 },
  { u: 0.83, y: 1.1, r: 0.04, tall: 1.3, s: 43, much: 0.7, runs: 1 },
];
const runs = [];
for (const b of blood) {
  for (let i = 0; i < b.runs; i++) {
    const du = between(-0.6, 0.6) * b.r;
    runs.push({ u: b.u + du / ROUND, top: b.y - between(0.2, 0.9) * b.r * b.tall, long: between(0.1, 0.5) * (i === 0 ? 1.4 : 1), wide: between(0.003, 0.0075), lean: between(-0.05, 0.05), wob: between(0.003, 0.01), ph: between(0, 6), much: b.much * between(0.55, 1), s: Math.floor(between(50, 500)) });
  }
}
// Soot: big soft patches, behind her and on her shoulders.
const soot = [
  { u: 0.94, y: 1.16, r: 0.17, s: 71, much: 0.62 },
  { u: 0.14, y: 0.98, r: 0.13, s: 73, much: 0.5 },
  { u: 0.7, y: 1.2, r: 0.09, s: 79, much: 0.5 },
  { u: 0.98, y: 0.5, r: 0.15, s: 89, much: 0.5 },
  { u: 0.2, y: 0.58, r: 0.1, s: 83, much: 0.4 },
];

// ---------------------------------------------------------------- the picture
const px = new Uint8Array(W * H * 3);
for (let row = 0; row < H; row++) {
  const v = (row + 0.5) / H;
  const y = (1 - v) * TALL;
  // (the photograph's row for this height: its bottom edge a little over the floor, its top at the picture's top)
  const from = Math.min(H - 1, Math.max(0, Math.round((1 - (y - LOW) / (TALL - LOW)) * H - 0.5)));
  for (let col = 0; col < W; col++) {
    const u = (col + 0.5) / W;
    const M = [0, 1, 2].map((e) => Math.min(1, photo(col, from, e)));
    // (its browns held back toward grey, and what is stained in it stained deeper; its creases, which are not hers, flattened)
    const grey = 0.3 * M[0] + 0.5 * M[1] + 0.2 * M[2];
    for (let e = 0; e < 3; e++) {
      const c = Math.min(1, (grey + (M[e] - grey) * 0.5) / 0.96);
      const deep = Math.pow(c, 1.18);
      const flat = 1 - (1 - c) * 0.42;
      M[e] = deep + (flat - deep) * smooth(0.45, 0.85, c);
    }
    const stain = (colour, much) => {
      const m = clamp01(much);
      for (let e = 0; e < 3; e++) M[e] *= 1 + (colour[e] - 1) * m;
    };
    // (everything is pulled about a little, so no edge is a ruled one)
    const wu = u + (fbm(u, v, 7, 10, 3, 11) - 0.5) * 0.04;
    const wy = y + (fbm(u, v, 8, 12, 3, 12) - 0.5) * 0.08;

    // cloth long unwashed: yellowed and greyed unevenly, and grey in streaks down the way it hangs
    stain(AGE, 0.2 + smooth(0.3, 0.75, fbm(u, v, 3, 4, 5, 1)) * 0.55);
    stain(GRIME, smooth(0.5, 0.76, fbm(wu, v, 44, 2, 3, 2)) * smooth(0.32, 0.62, fbm(u, v, 4, 3, 3, 3)) * 0.5);
    // soot
    for (const s of soot) {
      const d = Math.hypot(round(wu, s.u), wy - s.y) / s.r + (fbm(u, v, 10, 14, 4, s.s) - 0.5) * 1.3;
      stain(SOOT, smooth(1.05, 0.3, d) * s.much * (0.5 + 1.0 * fbm(u, v, 34, 46, 3, s.s + 5)));
    }
    // the cuffs, and the collar: handled, never washed
    const cuff = Math.min(Math.abs(round(u, 0.25)), Math.abs(round(u, 0.75)));
    stain(HANDS, smooth(0.085, 0.03, cuff) * smooth(1.08, 0.98, wy) * smooth(0.86, 0.93, wy) * (0.35 + 0.6 * fbm(u, v, 26, 34, 3, 131)));
    stain(GRIME, smooth(1.26, 1.36, wy) * 0.6 * (0.4 + fbm(u, v, 18, 24, 3, 137)));
    // old blood: dark, darker at its dried edge; and its runs
    for (const b of blood) {
      const d = Math.hypot(round(wu, b.u), (wy - b.y) / b.tall) / b.r + (fbm(u, v, 9, 13, 5, b.s) - 0.5) * 2.1;
      stain(BLOOD, smooth(1.0, 0.7, d) * b.much * (0.66 + 0.5 * fbm(u, v, 36, 50, 3, b.s + 3)));
      stain(BLOOD_EDGE, Math.exp(-(((d - 0.93) / 0.08) ** 2)) * 0.4 * b.much * smooth(0.3, 0.6, fbm(u, v, 20, 28, 2, b.s + 9)));
      stain(BLOOD, smooth(1.9, 0.9, d) * 0.2 * b.much);
    }
    for (const r of runs) {
      const t = (r.top - y) / r.long;
      if (t < 0 || t > 1.04) continue;
      const dx = Math.abs(round(u, r.u) - (r.top - y) * r.lean - Math.sin(t * 7 + r.ph) * r.wob * t);
      // (a run thins as it goes, and ends in a bead)
      const wide = r.wide * (1 - 0.6 * t) + smooth(0.93, 1.0, t) * r.wide * 0.9;
      const a = smooth(wide, wide * 0.3, dx) * r.much * (1 - 0.45 * t) * smooth(1.04, 1.0, t) * (0.6 + 0.6 * fbm(u, v, 6, 60, 2, r.s));
      stain(BLOOD, a);
      stain(BLOOD_EDGE, a * smooth(wide * 0.35, wide * 0.85, dx) * 0.5);
    }
    // the hem: black all the way round, whatever the photograph has there
    stain(MUD, smooth(0.17, 0.08, y + (fbm(u, v, 22, 30, 4, 7) - 0.5) * 0.08) * 0.88);

    const o = (row * W + col) * 3;
    for (let e = 0; e < 3; e++) px[o + e] = Math.round(255 * Math.pow(Math.min(1, Math.max(0.025, M[e])), 1 / 2.2));
  }
}

mkdirSync(SRC, { recursive: true });
writeFileSync(`${SRC}/her_dirt.rgb`, px);
execFileSync('magick', ['-size', `${W}x${H}`, '-depth', '8', `rgb:${SRC}/her_dirt.rgb`, `${SRC}/her_dirt.png`]);
execFileSync('rm', [`${SRC}/her_dirt.rgb`]);
if (process.argv[2] !== 'look') {
  // (Written beside each picture and renamed into its place: the page's folder is copied for publishing at any moment.)
  for (const [set, w, h] of [['full', W, H], ['half', W * 0.75, H * 0.75]]) {
    const tmp = `${OUT}/${set}/ghost_dirt.webp.tmp`;
    execFileSync('cwebp', ['-quiet', '-q', '84', '-m', '6', '-sharp_yuv', '-resize', String(w), String(h), `${SRC}/her_dirt.png`, '-o', tmp]);
    renameSync(tmp, `${OUT}/${set}/ghost_dirt.webp`);
    console.log(`${set}: ghost_dirt.webp ${(statSync(`${OUT}/${set}/ghost_dirt.webp`).size / 1024).toFixed(1)} KB`);
  }
}
console.log(`${SRC}/her_dirt.png`);
