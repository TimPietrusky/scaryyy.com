// Step 10b of the proof: Jo's files for the page, and his hair.
//
//   node scripts/proof/10b-jo-pack.mjs            (PROOF_JO_LOOK=<dir> also writes pictures to look at)
//   PROOF_JO_NAME=jo-next node scripts/proof/10b-jo-pack.mjs   (a rebuilt Jo, scripts/proof/26-jo-rebuild.py: reads
//   <name>.json and <name>.bin, writes only proof/assets/live/<name>.js; his pictures are the ones already packed)
//
// Reads assets-src/proof/live/jo.json, jo.bin and jo_face.png (scripts/proof/11-live-jo.py) and writes
//
//   proof/assets/live/jo.js              his numbers, as a module
//   proof/assets/<set>/jo_face.webp      his skin's picture, the back of his neck painted clean
//   proof/assets/<set>/jo_hair.webp      where hair is on his head (red: how much; green: its streaks)
//   proof/assets/<set>/jo_colour.webp, jo_normal.webp   his clothes' pictures (the game's own)
//
// Every file is written under another name and renamed into place: the page is copied out to be published at
// any moment, and must never be caught with half a file.
//
// His hair is made here, not in Blender. He is seen from behind, fifty pixels wide, in front of a bright
// television: what has to be right is the line where hair ends on his neck. A line drawn from point to point
// of his head's mesh (two centimetres apart back there) is a hard, ragged one. So where his hair is, is a
// picture: laid out as his skin's picture is, worked out for every point of it from where that point is on his
// head. The hair thins out over three centimetres toward a line at the nape that rises behind each ear and goes
// over it; his ears are skin. In front (forehead, temples, sideburns) it is where the film grew it. The page
// reads the picture per pixel, on his skin and on a shell lifted off it (the hair's own thickness, for his
// outline). The film's paint of hair on the back of his neck (dark streaks from his profile's picture) is painted
// over with his skin's own tone.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/proof/live';
const OUT = process.env.PROOF_OUT ?? 'proof/assets';
const LOOK = process.env.PROOF_JO_LOOK;
const K = { ...{ nape: 1.596, rise: 0.03, x0: 0.046, x1: 0.08, taper: 0.045, taperSide: 0.02, taperFront: 0.02, overEar: 0.012, behind: -0.038, thickSide: 0.004, thickTop: 0.017, tufts: 0 }, ...(process.env.PROOF_JO_HAIR ? JSON.parse(process.env.PROOF_JO_HAIR) : {}) };
const run = (cmd, args, input) => execFileSync(cmd, args, { input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const NAME = process.env.PROOF_JO_NAME ?? 'jo';
const J = JSON.parse(readFileSync(`${SRC}/${NAME}.json`, 'utf8'));
const bin = readFileSync(`${SRC}/${NAME}.bin`);
const TYPES = { float32: Float32Array, uint16: Uint16Array, uint32: Uint32Array, uint8: Uint8Array, int8: Int8Array, int16: Int16Array };
const A = {};
for (const [name, a] of Object.entries(J.arrays)) A[name] = new TYPES[a.type](bin.buffer.slice(bin.byteOffset + a.offset, bin.byteOffset + a.offset + a.count * TYPES[a.type].BYTES_PER_ELEMENT));

// ------------------------------------------------------------------ small mathematics
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a + (b - a) * t;
const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1640531535);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise, 0 to 1, the same every time. */
const noise = (x, y, z) => {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const at = (a, b, c) => hash(ix + a, iy + b, iz + c);
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), sx), mix(at(0, 1, 0), at(1, 1, 0), sx), sy), mix(mix(at(0, 0, 1), at(1, 0, 1), sx), mix(at(0, 1, 1), at(1, 1, 1), sx), sy), sz);
};

// ------------------------------------------------------------------ his head
const { lo, hi } = J.box;
const pos = A.jo_skin_pos, nor = A.jo_skin_nor, uvs = A.jo_skin_uv, shade = A.jo_skin_shade, index = A.jo_skin_index;
const NV = pos.length / 3;
const P = new Float64Array(NV * 3);
for (let i = 0; i < NV * 3; i++) P[i] = lo[i % 3] + ((hi[i % 3] - lo[i % 3]) * pos[i]) / 65535;
const film = new Float32Array(NV);       // where the film grew hair (11-live-jo.py marks it on his points)
for (let i = 0; i < NV; i++) film[i] = shade[i * 2 + 1] === 1 ? 1 : 0;
// Landmarks, found on his head and not assumed: his ears (the points farthest out to either side above his
// neck), his crown, the back of his skull.
let crown = -9, earOut = 0;
for (let i = 0; i < NV; i++) {
  const x = P[i * 3], y = P[i * 3 + 1];
  if (y < 1.5 || Math.abs(x) > 0.15) continue;
  crown = Math.max(crown, y);
  if (y > 1.58 && y < 1.74) earOut = Math.max(earOut, Math.abs(x));
}
let earLo = 9, earHi = -9, earZ0 = 9, earZ1 = -9;
for (let i = 0; i < NV; i++) {
  const x = Math.abs(P[i * 3]), y = P[i * 3 + 1], z = P[i * 3 + 2];
  if (y < 1.58 || y > 1.74 || x < earOut - 0.014 || x > 0.15) continue;
  earLo = Math.min(earLo, y);
  earHi = Math.max(earHi, y);
  earZ0 = Math.min(earZ0, z);
  earZ1 = Math.max(earZ1, z);
}
const EAR = { lo: earLo, hi: earHi + 0.016, z0: earZ0 - 0.012, z1: earZ1 + 0.014, in: earOut - 0.0195 };
console.log(`jo: crown ${crown.toFixed(3)}; ears out ${earOut.toFixed(3)}, y ${earLo.toFixed(3)} to ${earHi.toFixed(3)}, z ${earZ0.toFixed(3)} to ${earZ1.toFixed(3)}`);

const HEAD = (i) => P[i * 3 + 1] > 1.47 && Math.abs(P[i * 3]) < 0.16;
// (his points are doubled along the seams of his picture: one for each place, to measure across them)
const weld = new Map();
const one = new Int32Array(NV);
for (let i = 0; i < NV; i++) {
  const key = `${pos[i * 3]},${pos[i * 3 + 1]},${pos[i * 3 + 2]}`;
  if (!weld.has(key)) weld.set(key, i);
  one[i] = weld.get(key);
}
const near = new Map();
const link = (a, b) => {
  if (a === b) return;
  const d = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  if (!near.has(a)) near.set(a, []);
  near.get(a).push([b, d]);
};
for (let t = 0; t < index.length; t += 3) {
  const v = [one[index[t]], one[index[t + 1]], one[index[t + 2]]];
  if (!HEAD(v[0]) || !HEAD(v[1]) || !HEAD(v[2])) continue;
  for (let k = 0; k < 3; k++) {
    link(v[k], v[(k + 1) % 3]);
    link(v[(k + 1) % 3], v[k]);
  }
}
/** How far every point of his head is from the nearest of some of them, going over his head (metres). */
function farFrom(isSource) {
  const d = new Float32Array(NV).fill(Infinity);
  const todo = [];
  for (const i of near.keys()) {
    if (isSource(i)) {
      d[i] = 0;
      todo.push(i);
    }
  }
  while (todo.length) {
    let best = 0;
    for (let k = 1; k < todo.length; k++) if (d[todo[k]] < d[todo[best]]) best = k;
    const i = todo.splice(best, 1)[0];
    for (const [j, w] of near.get(i) ?? []) {
      if (d[i] + w < d[j] - 1e-6) {
        if (d[j] === Infinity) todo.push(j);
        d[j] = d[i] + w;
      }
    }
  }
  return d;
}
// How far inside the film's hair each point is: the film's hair ends at a line from point to point of his head,
// and this makes a slope of it, for hair that thins out toward its edge in front as it does behind.
const inFilm = farFrom((i) => !film[i]);
for (let i = 0; i < NV; i++) inFilm[i] = Math.min(inFilm[one[i]], 0.2);

/** How much a point is his ear (1), and not his head. */
const ear = (x, y, z) => smooth(EAR.in - 0.002, EAR.in + 0.002, Math.abs(x)) * smooth(EAR.lo - 0.008, EAR.lo - 0.002, y) * smooth(EAR.hi + 0.004, EAR.hi - 0.002, y) * smooth(EAR.z0 - 0.004, EAR.z0 + 0.002, z) * smooth(EAR.z1 + 0.004, EAR.z1 - 0.002, z);
/**
 * How much hair is at a point of the back and sides of his head (0 to 1): all of it above a line, none under it,
 * thinning out between. The line is level across the nape, rises toward each ear and goes over it.
 */
function behind(x, y, z, rough) {
  const ax = Math.abs(x);
  const back = K.nape + K.rise * smooth(K.x0, K.x1, ax);
  const over = EAR.hi - 0.016 + K.overEar;
  const t = smooth(K.behind - 0.016, K.behind, z);
  const line = mix(back, over, t);
  const taper = mix(K.taper, K.taperSide, t);
  return smooth(line - taper * 0.25, line + taper * 0.75, y + (rough - 0.5) * taper * 0.3);
}
/** Which of the two a point's hair is taken from: the film's (in front of his ears) or the cut above (behind them). */
const inFront = (z) => smooth(0.0, 0.03, z);
const roughAt = (x, y, z) => 0.6 * noise(x * 420, y * 420, z * 420) + 0.4 * noise(x * 1100 + 7, y * 1100, z * 1100);
const hairAt = (x, y, z, inside) => {
  const rough = roughAt(x, y, z);
  // (in front: short at the sides, where it thins out over two centimetres to its edge; across his forehead the
  // edge is a closer one)
  const forehead = smooth(0.04, 0.075, z) * smooth(0.075, 0.05, Math.abs(x));
  const taper = mix(K.taperFront, 0.009, forehead);
  const front = smooth(0.0, taper, inside + (rough - 0.5) * taper * 0.45);
  return mix(behind(x, y, z, rough), front, inFront(z)) * (1 - ear(x, y, z));
};

// ------------------------------------------------------------------ the pictures
const W = 1024;
const facePng = `${SRC}/jo_face.png`;
const face = new Uint8Array(run('magick', [facePng, '-alpha', 'off', '-resize', `${W}x${W}!`, '-depth', '8', 'rgb:-']));
// Every point of his skin's picture that is on his head or neck: where it is on him.
const at = new Float32Array(W * W * 4).fill(NaN);
const raster = (slack) => {
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if (!HEAD(a) || !HEAD(b) || !HEAD(c)) continue;
    const ax = (uvs[a * 2] / 65535) * W, ay = (uvs[a * 2 + 1] / 65535) * W;
    const bx = (uvs[b * 2] / 65535) * W, by = (uvs[b * 2 + 1] / 65535) * W;
    const cx = (uvs[c * 2] / 65535) * W, cy = (uvs[c * 2 + 1] / 65535) * W;
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - slack)), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx) + slack));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - slack)), y1 = Math.min(W - 1, Math.ceil(Math.max(ay, by, cy) + slack));
    // (how far outside a triangle a point may be, as a share of the triangle, for the picture's margins)
    const eps = slack ? slack / Math.sqrt(Math.abs(det)) : 0;
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const o = (py * W + px) * 4;
        if (!Number.isNaN(at[o])) continue;
        const qx = px + 0.5, qy = py + 0.5;
        const wb = ((qx - ax) * (cy - ay) - (cx - ax) * (qy - ay)) / det;
        const wc = ((bx - ax) * (qy - ay) - (qx - ax) * (by - ay)) / det;
        const wa = 1 - wb - wc;
        if (wa < -eps || wb < -eps || wc < -eps) continue;
        at[o] = wa * P[a * 3] + wb * P[b * 3] + wc * P[c * 3];
        at[o + 1] = wa * P[a * 3 + 1] + wb * P[b * 3 + 1] + wc * P[c * 3 + 1];
        at[o + 2] = wa * P[a * 3 + 2] + wb * P[b * 3 + 2] + wc * P[c * 3 + 2];
        at[o + 3] = wa * inFilm[a] + wb * inFilm[b] + wc * inFilm[c];
      }
    }
  }
};
raster(0);
raster(6);
// His skin's own tone on his neck: from the back of his neck above his collar, where the film painted no hair.
let tone = [0, 0, 0], tones = 0;
for (let o = 0; o < W * W; o++) {
  const y = at[o * 4 + 1];
  if (Number.isNaN(y) || y < 1.525 || y > 1.555 || at[o * 4 + 2] > -0.05 || Math.abs(at[o * 4]) > 0.03) continue;
  for (let k = 0; k < 3; k++) tone[k] += face[o * 3 + k];
  tones++;
}
tone = tone.map((v) => v / Math.max(1, tones));
console.log(`jo: his neck's tone ${tone.map((v) => Math.round(v)).join(' ')} (from ${tones} points of his skin's picture)`);
const hairMap = new Uint8Array(W * W * 3);
const clean = new Uint8Array(face);
for (let o = 0; o < W * W; o++) {
  const x = at[o * 4], y = at[o * 4 + 1], z = at[o * 4 + 2];
  hairMap[o * 3 + 1] = 128;
  if (Number.isNaN(x)) continue;
  const h = hairAt(x, y, z, at[o * 4 + 3]);
  // (streaks: fine round his head, long down it, from the crown)
  const round = Math.atan2(x, z + 0.02);
  const down = Math.hypot(x, z + 0.02) + (crown - y) * 0.8;
  const streak = 0.4 * noise(round * 23, down * 30, 3.1) + 0.3 * noise(round * 61 + 11, down * 55, 9.7) + 0.3 * noise(x * 700, y * 700, z * 700);
  hairMap[o * 3] = Math.round(h * 255);
  hairMap[o * 3 + 1] = Math.round(clamp(streak) * 255);
  // The back and sides of his neck and head, behind his ears: his skin's own tone, a very little uneven.
  const e = ear(x, y, z);
  const w = smooth(0.012, -0.018, z) * smooth(crown, crown - 0.06, y) * (1 - e * 0.65);
  const v = 0.97 + 0.06 * noise(x * 150, y * 150, z * 150);
  for (let k = 0; k < 3; k++) clean[o * 3 + k] = Math.round(clamp(mix(face[o * 3 + k], tone[k] * v, w), 0, 255));
}

// ------------------------------------------------------------------ the shell: his hair's own thickness
// The faces of his scalp where hair is, lifted off it: nothing at the hair's edge, most on top. It is drawn with
// his skin's pictures (the same layout), so the line where hair ends is the picture's on it too.
const dens = new Float32Array(NV);
for (let i = 0; i < NV; i++) dens[i] = HEAD(i) ? hairAt(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], inFilm[i]) : 0;
// How far each point of his scalp is from where hair ends, over his head (metres).
const deep = farFrom((i) => dens[i] < 0.5);
const cap = { nor: [], uv: [], joints: [], weights: [], shade: [], index: [] };
const lifted = [];
const capOf = new Map();
const unit3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const N3 = (i) => unit3([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]]);
/** A point of the shell: in a face of his scalp (its three corners, and how much of each), lifted. */
function capPoint(v, w) {
  const key = v.map((i, k) => [i, Math.round(w[k] * SPLIT)]).filter((e) => e[1] > 0).sort((a, b) => a[0] - b[0]).join(';');
  if (capOf.has(key)) return capOf.get(key);
  const p = [0, 0, 0], n = [0, 0, 0];
  let d = 0, u = 0, t = 0;
  for (let k = 0; k < 3; k++) {
    const i = v[k];
    const nk = N3(i);
    for (let e = 0; e < 3; e++) {
      p[e] += w[k] * P[i * 3 + e];
      n[e] += w[k] * nk[e];
    }
    d += w[k] * Math.min(deep[one[i]], 1);
    u += w[k] * uvs[i * 2];
    t += w[k] * uvs[i * 2 + 1];
  }
  // (rounded, as his head is and its flat faces are not: the point is drawn toward the plane each corner lies in)
  const q = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const i = v[k];
    const nk = N3(i);
    const off = (p[0] - P[i * 3]) * nk[0] + (p[1] - P[i * 3 + 1]) * nk[1] + (p[2] - P[i * 3 + 2]) * nk[2];
    for (let e = 0; e < 3; e++) q[e] += w[k] * (p[e] - off * nk[e]);
  }
  const nn = unit3(n);
  const [x, y, z] = [0, 1, 2].map((e) => mix(p[e], q[e], 0.7));
  const far = smooth(0.004, 0.05, d);
  const high = smooth(1.68, crown - 0.01, y);
  // (uneven, as hair lies, in locks a couple of centimetres across and finer: by where the point is, so that it
  // is the same every time)
  const rough = 0.62 + 0.5 * noise(x * 52, y * 52, z * 52) + 0.26 * noise(x * 150 + 5, y * 150, z * 150);
  const lift = far * mix(K.thickSide, K.thickTop, high) * rough + 0.0008;
  const at = lifted.length;
  lifted.push([x + nn[0] * lift, y + nn[1] * lift, z + nn[2] * lift]);
  cap.nor.push(...nn.map((e) => Math.round(e * 127)));
  cap.uv.push(Math.round(u), Math.round(t));
  const lead = v[w.indexOf(Math.max(...w))];
  for (let k = 0; k < 4; k++) {
    cap.joints.push(A.jo_skin_joints[lead * 4 + k]);
    cap.weights.push(A.jo_skin_weights[lead * 4 + k]);
  }
  // (its own shade: darker toward its edge, where it lies close on his head; and it is skin as his skin is, for
  // the page: the picture says where it is hair)
  cap.shade.push(Math.round((0.62 + 0.38 * far) * 255), 0);
  capOf.set(key, at);
  return at;
}
const SPLIT = 4;      // each face of his scalp, as this many faces along each side
for (let t = 0; t < index.length; t += 3) {
  const v = [index[t], index[t + 1], index[t + 2]];
  if (!v.every((i) => HEAD(i) && dens[one[i]] >= 0.5 && P[i * 3 + 1] > 1.57)) continue;
  const grid = (a, b) => capPoint(v, [(SPLIT - a - b) / SPLIT, a / SPLIT, b / SPLIT]);
  for (let a = 0; a < SPLIT; a++) {
    for (let b = 0; b < SPLIT - a; b++) {
      cap.index.push(grid(a, b), grid(a + 1, b), grid(a, b + 1));
      if (a + b < SPLIT - 1) cap.index.push(grid(a + 1, b), grid(a + 1, b + 1), grid(a, b + 1));
    }
  }
}
console.log(`jo: hair on ${[...near.keys()].filter((i) => dens[i] >= 0.5).length} points of his head; the shell: ${lifted.length} points, ${cap.index.length / 3} triangles, ${Math.round(K.thickSide * 1000)} to ${Math.round(K.thickTop * 1000)} mm`);

// ------------------------------------------------------------------ his numbers
// (The box his points are counted in has to hold the shell too: every part's points are counted again in it.)
const box = { lo: [...lo], hi: [...hi] };
for (const p of lifted) {
  for (let k = 0; k < 3; k++) {
    box.lo[k] = Math.min(box.lo[k], p[k] - 1e-4);
    box.hi[k] = Math.max(box.hi[k], p[k] + 1e-4);
  }
}
const into = (p, k) => Math.round(clamp((p - box.lo[k]) / (box.hi[k] - box.lo[k])) * 65535);
for (const name of Object.keys(A)) {
  if (!name.endsWith('_pos') || name === 'jo_hair_pos') continue;
  const a = A[name];
  const b = new Uint16Array(a.length);
  for (let i = 0; i < a.length; i++) b[i] = into(lo[i % 3] + ((hi[i % 3] - lo[i % 3]) * a[i]) / 65535, i % 3);
  A[name] = b;
}
A.jo_hair_pos = Uint16Array.from(lifted.flatMap((p) => p.map((v, k) => into(v, k))));
A.jo_hair_nor = Int8Array.from(cap.nor);
A.jo_hair_uv = Uint16Array.from(cap.uv);
A.jo_hair_joints = Uint8Array.from(cap.joints);
A.jo_hair_weights = Uint8Array.from(cap.weights);
A.jo_hair_shade = Uint8Array.from(cap.shade);
A.jo_hair_index = Uint16Array.from(cap.index);
if (lifted.length > 65535) throw new Error('the shell has too many points for its index');
// His skin: skin everywhere (the picture says where hair is).
const skinShade = Uint8Array.from(shade);
for (let i = 0; i < NV; i++) skinShade[i * 2 + 1] = 0;
A.jo_skin_shade = skinShade;
// (No tufts: at his size they were soft knobs along his outline.)
if (!K.tufts) {
  A.hair_pos = new Uint16Array(0);
  A.hair_tan = new Int8Array(0);
  A.hair_nor = new Int8Array(0);
  A.hair_par = new Uint8Array(0);
  A.hair_index = new Uint16Array(0);
}
const chunks = [];
const arrays = {};
let length = 0;
for (const [name, a] of Object.entries(J.arrays)) {
  const data = A[name];
  const pad = (4 - (length % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  length += pad;
  arrays[name] = { type: a.type, offset: length, count: data.length, comps: a.comps };
  chunks.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  length += data.byteLength;
}
const blob = Buffer.concat(chunks);

// ------------------------------------------------------------------ writing it down
/** Writes a file under another name, then renames it into place. */
const place = (file, data) => {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
};
const png = (file, rgb) => NAME !== 'jo' ? null : run('magick', ['-size', `${W}x${W}`, '-depth', '8', 'rgb:-', file], Buffer.from(rgb.buffer, rgb.byteOffset, rgb.byteLength));
png(`${SRC}/jo_face_clean.png`, clean);
png(`${SRC}/jo_hair.png`, hairMap);
if (LOOK) {
  mkdirSync(LOOK, { recursive: true });
  run('magick', [`${SRC}/jo_face_clean.png`, '-crop', '420x840+620+180', '+repage', `${LOOK}/face-clean.png`]);
  run('magick', [`${SRC}/jo_hair.png`, '-crop', '420x840+620+180', '+repage', `${LOOK}/hair-map.png`]);
}
const sizes = { full: 1024, half: 512 };
const bytes = { full: 0, half: 0 };
const jf = 'public/people/jo';
for (const set of NAME === 'jo' ? ['full', 'half'] : []) {
  const n = String(sizes[set]);
  const put = (name, args, src) => {
    const out = `${OUT}/${set}/${name}.webp`;
    const tmp = `${out}.${process.pid}.tmp`;
    run('cwebp', ['-quiet', ...args, src, '-o', tmp]);
    renameSync(tmp, out);
    bytes[set] += statSync(out).size;
  };
  put('jo_colour', ['-q', '90', '-m', '6', '-sharp_yuv', '-resize', n, n], `${jf}/${readdirSync(jf).find((f) => f.startsWith('Color_'))}`);
  put('jo_normal', ['-q', '88', '-m', '6', '-resize', n, n], `${jf}/${readdirSync(jf).find((f) => f.startsWith('NormalGL_'))}`);
  put('jo_face', ['-q', '90', '-m', '6', '-sharp_yuv', '-resize', n, n], `${SRC}/jo_face_clean.png`);
  put('jo_hair', ['-q', '92', '-m', '6', '-sharp_yuv', '-resize', n, n], `${SRC}/jo_hair.png`);
}
if (process.env.PROOF_JO_PICTURES_ONLY) process.exit(0);
const module = `// Written by scripts/proof/10b-jo-pack.mjs: do not edit. Jo as a live figure (scripts/proof/11-live-jo.py; his
// hair, 10b-jo-pack.mjs). Numbers are little-endian, in base64.
export const JO = ${JSON.stringify({ ...J, arrays, box, hairMap: true, pictures: bytes })};
export const JO_DATA = '${blob.toString('base64')}';
`;
place(`${OUT}/live/${NAME}.js`, module);
console.log(`live Jo: module ${(module.length / 1048576).toFixed(2)} MB; his pictures: full ${(bytes.full / 1048576).toFixed(2)} MB, half ${(bytes.half / 1048576).toFixed(2)} MB`);
