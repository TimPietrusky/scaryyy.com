// A stand-in head for the scare, today: `head_relief`. Her face from the scare's own picture
// (assets-src/jumpscare/scream_3.png, the one that became proof/assets/scare/scream.webp), as a relief on a
// head-shaped mesh, packed to docs/proof/scare3d/FORMAT.md. It is for rehearsing the sequence until the real head
// (a modelled one, with an inside to its mouth and eyes that turn) is there: it has strands of hair painted across
// it, its mouth is a picture of a mouth pushed back into a hollow, and its eyes do not turn.
//
//   node scripts/proof/20-scare-head-relief.mjs            (asks fal for the depth once, then keeps it)
//
// The depth is a depth-estimation model's guess from the one picture (fal, logged in docs/proof/spend.md). It is
// not trusted for the head's shape: the shape is an ellipsoid; the estimate only adds the features (nose, brows,
// sockets, lips) as what is left of it when its own blur is taken away.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/jumpscare/scream_3.png';
const DEPTH = 'assets-src/jumpscare/scream_3_depth.png';
const OUT = 'proof/assets/scare3d';
const NAME = 'head_relief';
const MODEL = 'fal-ai/image-preprocessors/depth-anything/v2';
mkdirSync(OUT, { recursive: true });

if (!existsSync(DEPTH)) {
  const { run, get } = await import('./fal.mjs');
  const jpg = execFileSync('magick', [SRC, '-resize', '1024x1024', '-quality', '90', 'jpg:-'], { maxBuffer: 1 << 26 });
  const res = await run(MODEL, { image_url: `data:image/jpeg;base64,${jpg.toString('base64')}` }, { note: 'scare head stand-in: depth of the scream picture', cost: 0.01 });
  const png = await get(res.image.url);
  writeFileSync(`${DEPTH}.tmp`, png);
  renameSync(`${DEPTH}.tmp`, DEPTH);
  console.log('depth from fal:', png.length, 'bytes');
}

// ------------------------------------------------------------------ the two pictures, as numbers
const N = 640; // both read at this size: finer than the mesh
const raw = (file, kind, extra = []) => new Uint8Array(execFileSync('magick', [file, '-resize', `${N}x${N}!`, ...extra, '-depth', '8', `${kind}:-`], { maxBuffer: 1 << 26 }));
const rgb = raw(SRC, 'rgb');
const depthFine = raw(DEPTH, 'gray', ['-colorspace', 'Gray', '-blur', '0x3']);
const depthWide = raw(DEPTH, 'gray', ['-colorspace', 'Gray', '-blur', '0x34']);
const lum = new Float32Array(N * N);
for (let i = 0; i < N * N; i++) lum[i] = (0.3 * rgb[i * 3] + 0.5 * rgb[i * 3 + 1] + 0.2 * rgb[i * 3 + 2]) / 255;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** A picture's value at (u, v), 0..1 each, v down. */
const at = (a, u, v) => {
  const x = clamp(u, 0, 1) * (N - 1);
  const y = clamp(v, 0, 1) * (N - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(N - 1, x0 + 1);
  const y1 = Math.min(N - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  return (a[y0 * N + x0] * (1 - fx) + a[y0 * N + x1] * fx) * (1 - fy) + (a[y1 * N + x0] * (1 - fx) + a[y1 * N + x1] * fx) * fy;
};

// ------------------------------------------------------------------ where her face is in the picture (by eye, in the 1280 px picture)
const PX = 1280;
const S = 0.14 / 670;            // metres a pixel: her face is 670 px across the cheeks, 0.14 m
const CX = 640;                  // the middle of her head across
const CY = 450;                  // the height of the middle of her head (between the ears): the bridge of her nose
const EYES = [[840, 350], [430, 350]];   // the one at +X (the viewer's right), then the other
const MOUTH = [648, 850];
const CHIN = [648, 1068];
const MOUTH_BOX = [470, 690, 830, 1000]; // what is dark in here is the inside of her mouth
const uvOf = (x, y) => [clamp((CX + x / S) / PX, 0.002, 0.998), clamp((CY - y / S) / PX, 0.002, 0.998)];

// ------------------------------------------------------------------ the head: an ellipsoid, the relief on its front
const E = { a: 0.079, top: 0.105, bottom: -0.136, front: 0.086, back: 0.094 };
const EY = (E.top + E.bottom) / 2;
const EB = (E.top - E.bottom) / 2;
const RELIEF = 0.085;            // metres of relief for the whole range of the estimate's features
const inMouth = (u, v) => {
  const px = u * PX;
  const py = v * PX;
  if (px < MOUTH_BOX[0] || px > MOUTH_BOX[2] || py < MOUTH_BOX[1] || py > MOUTH_BOX[3]) return 0;
  const edge = Math.min(px - MOUTH_BOX[0], MOUTH_BOX[2] - px, py - MOUTH_BOX[1], MOUTH_BOX[3] - py) / 24;
  return smooth(at(lum, u, v), 0.16, 0.04) * clamp(edge, 0, 1);
};
/** The front of her head at (x, y): how far forward, and what it is. */
function front(x, y) {
  const ex = x / E.a;
  const ey = (y - EY) / EB;
  const r2 = Math.min(1, ex * ex + ey * ey);
  const base = E.front * Math.pow(1 - r2, 0.42);
  const [u, v] = uvOf(x, y);
  // (the features only where the picture has her face, and none at the rim, where the head turns away)
  const w = smooth(Math.sqrt(r2), 0.97, 0.6) * smooth(v, 0.0, 0.04);
  let z = base + ((at(depthFine, u, v) - at(depthWide, u, v)) / 255) * RELIEF * w;
  const m = inMouth(u, v);
  z -= m * 0.03;
  return { z: Math.min(z, 0.105), mouth: m, u, v };
}

const pos = [];
const uv = [];
const part = [];
const jaw = [];
const index = [];
const JAW_PIVOT = [0, -0.012, 0.012];
const jawOf = (x, y, z) => {
  // below the line of her upper teeth, more toward the chin and the middle; none at the sides near the ears
  const my = (CY - 700) * S;       // her upper teeth
  const down = smooth(y, my + 0.004, my - 0.03);
  const side = smooth(Math.abs(x), 0.078, 0.03);
  const neck = smooth(y, (CY - CHIN[1]) * S - 0.05, (CY - CHIN[1]) * S - 0.005);
  return down * side * neck * smooth(z, 0.0, 0.03);
};
const add = (p, t, what) => {
  pos.push(...p);
  uv.push(...t);
  part.push(what);
  jaw.push(Math.round(255 * jawOf(...p)));
  return pos.length / 3 - 1;
};
const RINGS = 46;
const SPOKES = 96;
// the front: rings out from the middle of her face
const centre = (() => {
  const f = front(0, EY);
  return add([0, EY, f.z], [f.u, f.v], 0);
})();
const ring = [];
for (let i = 1; i <= RINGS; i++) {
  // (closer together toward the rim, where the surface turns away)
  const r = Math.sin(((i / RINGS) * Math.PI) / 2);
  const row = [];
  for (let j = 0; j < SPOKES; j++) {
    const a = (j / SPOKES) * Math.PI * 2;
    const x = Math.cos(a) * r * E.a;
    const y = EY + Math.sin(a) * r * EB;
    const f = front(x, y);
    row.push(add([x, y, i === RINGS ? 0 : f.z], [f.u, f.v], f.mouth > 0.5 ? 1 : 0));
  }
  ring.push(row);
}
for (let j = 0; j < SPOKES; j++) index.push(centre, ring[0][j], ring[0][(j + 1) % SPOKES]);
for (let i = 0; i + 1 < RINGS; i++) for (let j = 0; j < SPOKES; j++) {
  const a = ring[i][j];
  const b = ring[i][(j + 1) % SPOKES];
  const c = ring[i + 1][j];
  const d = ring[i + 1][(j + 1) % SPOKES];
  index.push(a, c, d, a, d, b);
}
// the back of her skull: bald, and painted as dark as her hair (a dark point of the picture: its top left corner)
const DARK = [0.012, 0.012];
const BACK = 14;
const back = [];
for (let i = 0; i <= BACK; i++) {
  const r = Math.cos(((i / BACK) * Math.PI) / 2);
  const row = [];
  for (let j = 0; j < SPOKES; j++) {
    const a = (j / SPOKES) * Math.PI * 2;
    row.push(add([Math.cos(a) * r * E.a, EY + Math.sin(a) * r * EB, -E.back * Math.sqrt(Math.max(0, 1 - r * r))], DARK, 0));
  }
  back.push(row);
}
for (let i = 0; i < BACK; i++) for (let j = 0; j < SPOKES; j++) {
  const a = back[i][j];
  const b = back[i][(j + 1) % SPOKES];
  const c = back[i + 1][j];
  const d = back[i + 1][(j + 1) % SPOKES];
  index.push(a, c, d, a, d, b);
}
// her neck: a stub down into the collar of her gown, the colour of the skin under her jaw
const NECK = uvOf(0.02, (CY - 1050) * S);
const SEG = 28;
const neck = [];
for (const y of [-0.085, -0.15, -0.215]) {
  const row = [];
  for (let j = 0; j < SEG; j++) {
    const a = (j / SEG) * Math.PI * 2;
    row.push(add([Math.cos(a) * 0.05, y, -0.012 + Math.sin(a) * 0.052], NECK, 0));
  }
  neck.push(row);
}
for (let i = 0; i + 1 < neck.length; i++) for (let j = 0; j < SEG; j++) {
  const a = neck[i][j];
  const b = neck[i][(j + 1) % SEG];
  const c = neck[i + 1][j];
  const d = neck[i + 1][(j + 1) % SEG];
  index.push(a, b, d, a, d, c);
}

// normals: by area, from the triangles
const count = pos.length / 3;
const nor = new Float32Array(count * 3);
for (let t = 0; t < index.length; t += 3) {
  const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
  const e1 = [0, 1, 2].map((k) => pos[b * 3 + k] - pos[a * 3 + k]);
  const e2 = [0, 1, 2].map((k) => pos[c * 3 + k] - pos[a * 3 + k]);
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  for (const v of [a, b, c]) for (let k = 0; k < 3; k++) nor[v * 3 + k] += n[k];
}
// (the front's rim and the back's first ring are the same points twice: they share a normal, or a seam shows)
for (let j = 0; j < SPOKES; j++) {
  const a = ring[RINGS - 1][j];
  const b = back[0][j];
  for (let k = 0; k < 3; k++) nor[a * 3 + k] = nor[b * 3 + k] = nor[a * 3 + k] + nor[b * 3 + k];
}
let outward = 0;
for (let v = 0; v < count; v++) {
  const l = Math.hypot(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]) || 1;
  for (let k = 0; k < 3; k++) nor[v * 3 + k] /= l;
  outward += nor[v * 3] * pos[v * 3] + nor[v * 3 + 1] * (pos[v * 3 + 1] - EY) + nor[v * 3 + 2] * pos[v * 3 + 2] > 0 ? 1 : 0;
}
if (outward < count * 0.9) throw new Error(`normals: only ${outward} of ${count} point out`);

// ------------------------------------------------------------------ packed
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const onFace = (px, py) => {
  const x = (px - CX) * S;
  const y = (CY - py) * S;
  return [x, y, front(x, y).z].map((v) => Math.round(v * 1e4) / 1e4);
};
const head = {
  name: NAME,
  version: 2,
  count,
  triangles: index.length / 3,
  pos: b64(new Float32Array(pos)),
  nor: b64(nor),
  uv: b64(new Float32Array(uv)),
  index: b64(new Uint32Array(index)),
  part: b64(new Uint8Array(part)),
  jaw: b64(new Uint8Array(jaw)),
  eyeL: onFace(...EYES[0]),
  eyeR: onFace(...EYES[1]),
  mouth: onFace(...MOUTH),
  chin: onFace(...CHIN),
  crown: [0, E.top, 0],
  pictures: { full: `${NAME}.webp`, half: `${NAME}.half.webp` },
  jawPivot: JAW_PIVOT,
  jawOpen: 1,
  jawAngle: 17,
  fit: { at: [0, 1.43, 0.008], scale: 1, turn: [0, 0, 0] },
  doubleSided: false,
  notes: 'A stand-in: a relief from the scare picture (scripts/proof/20-scare-head-relief.mjs). The picture is a flash photograph: its light is in it. Strands of hair are painted across the face. No eyeballs, no teeth of their own: the mouth is the picture pushed back into a hollow.',
};
const put = (file, data) => {
  writeFileSync(`${file}.tmp`, data);
  renameSync(`${file}.tmp`, file);
  return statSync(file).size;
};
const module = put(`${OUT}/${NAME}.js`, `// Made by scripts/proof/20-scare-head-relief.mjs. The format: docs/proof/scare3d/FORMAT.md.\nexport const HEAD = ${JSON.stringify(head)};\n`);
const pic = (size, q, to) => {
  const tmp = `${OUT}/.${to}.tmp.webp`;
  execFileSync('magick', [SRC, '-resize', `${size}x${size}`, '-quality', String(q), '-define', 'webp:method=6', tmp]);
  renameSync(tmp, `${OUT}/${to}`);
  return statSync(`${OUT}/${to}`).size;
};
const full = pic(1280, 80, `${NAME}.webp`);
const half = pic(768, 78, `${NAME}.half.webp`);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`${NAME}: ${count} points, ${index.length / 3} triangles; module ${kb(module)}, picture ${kb(full)} (half ${kb(half)}); with the full picture ${kb(module + full)}, with the half ${kb(module + half)}`);
void readFileSync;
