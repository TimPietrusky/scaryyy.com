// Step 25 of the proof: her body's numbers and the scare's head made smaller, the same to the eye.
//
//   node scripts/proof/25-shrink.mjs [body] [head] [pictures] [triangles] [hair]     (none of the first three named: all three)
//
// What it does (and the page's side of it: proof/unpack.js):
//   * body (proof/assets/live/live.js, as 10-live-pack.mjs wrote it): nothing of her numbers is changed but their
//     order. Her body's vertices, and the room's occluders', are put in the order her triangles first use them
//     (meshoptimizer's vertex fetch order; the triangles keep their own order, so she is drawn the same, pixel for
//     pixel). Then each array is written in whichever lossless codec makes it smallest once deflated, and all of
//     them as one deflate-raw stream, in base64. `LIVE_DATA` and `PROBE_DATA` are then awaited bytes (top-level
//     await in the module): the same layout, offsets and types as before, so `LIVE.arrays` is unchanged.
//   * head (proof/assets/scare3d/head_tripo.js, FORMAT.md version 3): its float32 numbers are made 16-bit (places
//     to 1/65535 of the head's box, about 6 micrometres; normals to 1/32767; its picture's places to 1/65535 of a
//     side, 0.03 of a pixel of 2048), its vertices put in fetch order, its triangles kept in theirs, and packed as
//     above under `packed`; the loader (scare3d.js) unpacks it before it makes the face.
//   * pictures: the head's normal pictures, which were lossless, re-encoded lossy (cwebp -q 92 -sharp_yuv).
// The files as they were are kept in assets-src/proof/shrink/ the first time, and every later run starts from
// those (a module or picture in proof/ that is no longer packed is taken as the new original). Each written file
// is read back and checked: the body's bytes against its source's (remapped) exactly; the head's numbers within
// their quantisation. Files are written whole to a temporary name and renamed.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import { MeshoptEncoder } from 'meshoptimizer';
import { unpack } from '../../proof/unpack.js';

await MeshoptEncoder.ready;
const which = process.argv.slice(2);
const want = (k) => which.filter((w) => w !== 'triangles' && w !== 'hair').length === 0 || which.includes(k);
// (`hair`: her hair's ribbons in the body are AnyHair's (step 26, assets-src/proof/hair-next/hair.json, .bin) and
// not step 8's: every other number of hers as it was; LIVE.arrays then says where the new ones lie)
const HAIR = which.includes('hair');
// (`triangles`: her body's triangles, and the occluders', in vertex cache order too: the index codec then packs
// them four times smaller, but she is drawn in another order, which only depth ties could show)
const TRIS = which.includes('triangles');
const KEEP = 'assets-src/proof/shrink';
mkdirSync(KEEP, { recursive: true });
const W = { uint8: 1, int8: 1, uint16: 2, int16: 2, uint32: 4, float32: 4 };
const TYPES = { uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, int16: Int16Array, uint32: Uint32Array, float32: Float32Array };
const UNS = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };
const defl = (b) => zlib.deflateRawSync(b, { level: 9, memLevel: 9 });
const gz = (file) => zlib.gzipSync(readFileSync(file), { level: 9 }).length;
const write = (file, data) => {
  const tmp = `${file}.tmp-shrink`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
};
const u8 = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

/** The original of a file in proof/: kept the first time, and taken anew if the one in proof/ is not packed. */
function original(file, packed) {
  const keep = `${KEEP}/${file.split('/').pop()}`;
  if (!packed(readFileSync(file)) || !existsSync(keep)) copyFileSync(file, keep);
  if (packed(readFileSync(keep))) throw new Error(`${keep} is itself packed: put the unpacked one there`);
  return keep;
}

// ---- the codecs (each the inverse of proof/unpack.js's)
function encT(arr, c, delta) {
  const w = arr.BYTES_PER_ELEMENT;
  const U = UNS[w];
  const v = new U(arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength));
  const per = v.length / c;
  const out = new Uint8Array(arr.byteLength);
  const d = new U(per);
  let o = 0;
  for (let k = 0; k < c; k++) {
    for (let i = 0; i < per; i++) d[i] = delta ? v[i * c + k] - (i ? v[(i - 1) * c + k] : 0) : v[i * c + k];
    for (let b = 0; b < w; b++) for (let i = 0; i < per; i++) out[o++] = Math.floor(d[i] / 2 ** (8 * b)) & 255;
  }
  return out;
}
function encMV(arr, c) {
  const w = arr.BYTES_PER_ELEMENT;
  const per = arr.length / c;
  const stride = Math.ceil((w * c) / 4) * 4;
  const pad = new Uint8Array(per * stride);
  const s = u8(arr);
  for (let i = 0; i < per; i++) pad.set(s.subarray(i * w * c, (i + 1) * w * c), i * stride);
  return { bytes: MeshoptEncoder.encodeVertexBufferLevel(pad, per, stride, 3, 0), stride };
}
/** The smallest (once deflated) of the codecs for one array. */
function best(name, arr, type, c, index) {
  const tries = [
    { codec: 'raw', bytes: u8(arr).slice() },
    { codec: 't', bytes: encT(arr, c, false) },
    { codec: 'td', bytes: encT(arr, c, true) },
  ];
  if (arr.length % c === 0 && arr.length / c >= 16) tries.push({ codec: 'mv', ...encMV(arr, c) });
  if (index && arr.length % 3 === 0) {
    const i32 = new Uint32Array(arr);
    const size = arr.BYTES_PER_ELEMENT;
    const src = size === 2 ? u8(new Uint16Array(i32)) : u8(i32);
    tries.push({ codec: 'mi', bytes: MeshoptEncoder.encodeIndexBuffer(src, arr.length, size) });
  }
  for (const t of tries) t.size = defl(t.bytes).length;
  tries.sort((a, b) => a.size - b.size);
  const t = tries[0];
  return { name, type, comps: c, count: arr.length, codec: t.codec, stride: t.stride, len: t.bytes.length, bytes: t.bytes, deflated: t.size };
}
function packStreams(streams, size) {
  const all = Buffer.concat(streams.map((s) => Buffer.from(s.bytes)));
  const data = defl(all).toString('base64');
  const plan = { size, streams: streams.map(({ bytes, deflated, ...s }) => s) };
  if (!size) delete plan.size;
  return { data, ...plan };
}

/** Vertices in the order the triangles first use them (triangles kept as they are, or with `tris` put in
 * meshoptimizer's vertex cache order first); the unused after. */
function fetchOrder(index, n, tris = false) {
  const idx = new Uint32Array(index);
  const [remap, unique] = MeshoptEncoder.reorderMesh(idx, tris, false);
  let next = unique;
  for (let i = 0; i < n; i++) if (remap[i] === 0xffffffff || remap[i] >= n) remap[i] = next++;
  if (next !== n) throw new Error('fetch order: count');
  return { remap, index: idx };
}
const permute = (arr, remap, c) => {
  const out = new arr.constructor(arr.length);
  for (let i = 0; i < remap.length; i++) for (let k = 0; k < c; k++) out[remap[i] * c + k] = arr[i * c + k];
  return out;
};

const report = [];
const sizes = (label, before, after) => {
  const r = { file: after, before: { raw: statSync(before).size, gzip: gz(before) }, after: { raw: statSync(after).size, gzip: gz(after) } };
  r.down = { raw: Math.round((1 - r.after.raw / r.before.raw) * 1000) / 10, gzip: Math.round((1 - r.after.gzip / r.before.gzip) * 1000) / 10 };
  report.push({ label, ...r });
};

// ---------------------------------------------------------------- body
if (want('body')) {
  const FILE = 'proof/assets/live/live.js';
  const isPacked = (b) => b.includes('await unpack(');
  const src0 = original(FILE, isPacked);
  const src = readFileSync(src0, 'utf8');
  const grab = (k) => src.match(new RegExp(`export const ${k} = (\\{.*?\\});\\n`, 's'))[1];
  let LIVE = JSON.parse(grab('LIVE'));
  const PROBES = JSON.parse(grab('PROBES'));
  const b64 = (k) => Buffer.from(src.match(new RegExp(`export const ${k} = '([^']*)'`))[1], 'base64');
  const head = src.slice(0, src.indexOf('export const LIVE ='));
  let data = b64('LIVE_DATA');
  const pdata = b64('PROBE_DATA');
  const get = (T, buf, k) => {
    const a = T.arrays[k];
    return new TYPES[a.type](buf.buffer.slice(buf.byteOffset + a.offset, buf.byteOffset + a.offset + a.count * W[a.type]));
  };
  if (HAIR) {
    // (every array laid again, in the same order, each at a multiple of 4; the hair ones from step 26)
    const meta = JSON.parse(readFileSync('assets-src/proof/hair-next/hair.json', 'utf8'));
    const hbin = readFileSync('assets-src/proof/hair-next/hair.bin');
    const parts = {};
    for (const k of Object.keys(LIVE.arrays)) {
      const from = k.startsWith('hair_') ? meta.arrays[k] : null;
      if (k.startsWith('hair_') && !from) throw new Error(`hair: step 26 has no ${k}`);
      if (from && from.type !== LIVE.arrays[k].type && !(k === 'hair_index' && /uint(16|32)/.test(from.type))) throw new Error(`hair: ${k} is ${from.type}, not ${LIVE.arrays[k].type}`);
      parts[k] = from ? { a: { ...LIVE.arrays[k], type: from.type, count: from.count }, bytes: hbin.subarray(from.offset, from.offset + from.count * W[from.type]) } : { a: LIVE.arrays[k], bytes: data.subarray(LIVE.arrays[k].offset, LIVE.arrays[k].offset + LIVE.arrays[k].count * W[LIVE.arrays[k].type]) };
    }
    const arrays = {};
    let at = 0;
    for (const [k, { a, bytes }] of Object.entries(parts)) {
      at = Math.ceil(at / 4) * 4;
      arrays[k] = { ...a, offset: at };
      at += bytes.length;
    }
    const laid = Buffer.alloc(Math.ceil(at / 4) * 4);
    for (const [k, { bytes }] of Object.entries(parts)) bytes.copy(laid, arrays[k].offset);
    LIVE = { ...LIVE, arrays };
    data = laid;
    console.log('body: her hair is step 26\'s:', meta.ribbons, 'ribbons,', meta.vertices, 'vertices,', meta.triangles, 'triangles');
  }
  const liveText = HAIR ? JSON.stringify(LIVE) : grab('LIVE');
  const A = {};
  for (const k of Object.keys(LIVE.arrays)) A[k] = get(LIVE, data, k);
  // (Her picture's places, 16 bits a side, to 13: a step of 8/65535 of the picture, a sixteenth of a pixel of her
  // 1024 colour picture, so at most a thirty-second off. The one change to her numbers that is not their order.)
  const UV_STEP = 8;
  const uvRound = (a) => a.map((v) => Math.min(65535, Math.round(v / UV_STEP) * UV_STEP));
  A.uv = uvRound(A.uv);
  // (her body, and the room's occluders: vertices in fetch order)
  const groups = [
    ['index', { pos: 3, nor: 3, uv: 2, joints: 4, weights: 4, shade: 2 }],
    ['occ_index', { occ_pos: 3 }],
  ];
  for (const [ix, attrs] of groups) {
    const first = Object.keys(attrs)[0];
    const n = A[first].length / attrs[first];
    for (const [k, c] of Object.entries(attrs)) if (A[k].length / c !== n) throw new Error(`${k}: ${A[k].length / c} vertices, not ${n}`);
    const { remap, index } = fetchOrder(A[ix], n, TRIS);
    const before = Array.from({ length: 8 }, (_, t) => [...A[ix].slice(t * 3, t * 3 + 3)].map((v) => [...A[first].slice(v * 3, v * 3 + 3)].join()).join('|'));
    for (const [k, c] of Object.entries(attrs)) A[k] = permute(A[k], remap, c);
    A[ix] = new A[ix].constructor(index);
    const after = Array.from({ length: 8 }, (_, t) => [...A[ix].slice(t * 3, t * 3 + 3)].map((v) => [...A[first].slice(v * 3, v * 3 + 3)].join()).join('|'));
    if (!TRIS && before.join() !== after.join()) throw new Error(`${ix}: triangles changed`);
  }
  // (every triangle's corners, before and after: the same points, the same order)
  const layout = new Uint8Array(data.length);
  const streams = [];
  for (const [k, a] of Object.entries(LIVE.arrays)) {
    layout.set(u8(A[k]), a.offset);
    const s = best(k, A[k], a.type, a.comps ?? 1, /index/.test(k));
    s.at = a.offset;
    streams.push(s);
  }
  const pstreams = Object.entries(PROBES.arrays).map(([k, a]) => ({ ...best(k, get(PROBES, pdata, k), a.type, a.comps ?? 1, false), at: a.offset }));
  const packed = packStreams(streams, data.length);
  const ppacked = packStreams(pstreams, pdata.length);
  const out =
    `${head.trimEnd()}\n// (Packed by scripts/proof/25-shrink.mjs: the same numbers, her vertices in the order her triangles use them;\n// proof/unpack.js gives back the bytes, laid as LIVE.arrays says.${HAIR ? ' Her hair\'s ribbons are AnyHair\'s, from step 26 (scripts/proof/26-hair-next.py);\n// step 8\'s are in assets/live/hair_old.js, for ?hair=old.' : ''})\nimport { unpack } from '../../unpack.js';\n` +
    `export const LIVE = ${liveText};\nexport const PROBES = ${grab('PROBES')};\n` +
    `export const LIVE_DATA = (await unpack(${JSON.stringify(packed)})).bytes;\n` +
    `export const PROBE_DATA = (await unpack(${JSON.stringify(ppacked)})).bytes;\n`;
  const rest = src.slice(src.indexOf('export const PROBE_DATA')).split('\n').slice(1).join('\n').trim();
  if (rest) throw new Error(`body: something after PROBE_DATA that would be lost: ${rest.slice(0, 80)}`);
  // (checked before it is put in place: what it unpacks to, byte for byte; but meshoptimizer's index codec may
  // start a triangle at another of its corners, the same triangle the same way round)
  const back = await unpack(packed);
  const pback = await unpack(ppacked);
  if (Buffer.compare(Buffer.from(pback.bytes), pdata)) throw new Error('probes: unpack to other bytes');
  for (const s of streams) {
    const a = back.arrays[s.name];
    if (s.codec !== 'mi') {
      if (Buffer.compare(Buffer.from(u8(a)), Buffer.from(u8(A[s.name])))) throw new Error(`body: ${s.name} unpacks to other bytes`);
    }
  }
  // (and every triangle of her, every corner of it with all it carries, the same as in the source, in turn)
  for (const [ix, attrs] of groups) {
    const I0 = get(LIVE, data, ix);
    const I1 = back.arrays[ix];
    if (I0.length !== I1.length) throw new Error(`${ix}: count`);
    const src = Object.fromEntries(Object.keys(attrs).map((k) => [k, k === 'uv' ? uvRound(get(LIVE, data, k)) : get(LIVE, data, k)]));
    const same = (t, r) => {
      for (let e = 0; e < 3; e++) {
        const a = I0[t * 3 + e];
        const b = I1[t * 3 + ((e + r) % 3)];
        for (const [k, c] of Object.entries(attrs)) for (let j = 0; j < c; j++) if (src[k][a * c + j] !== back.arrays[k][b * c + j]) return false;
      }
      return true;
    };
    if (!TRIS) {
      for (let t = 0; t < I0.length / 3; t++) if (!same(t, 0) && !same(t, 1) && !same(t, 2)) throw new Error(`${ix}: triangle ${t} changed`);
    } else {
      // (in another order: the same triangles, each the same way round, as a set)
      const key = (I, arrs, t) => {
        const c3 = [0, 1, 2].map((e) => Object.entries(attrs).map(([k, c]) => [...arrs[k].slice(I[t * 3 + e] * c, I[t * 3 + e] * c + c)].join(',')).join(';'));
        const r = c3.indexOf([...c3].sort()[0]);
        return [0, 1, 2].map((e) => c3[(e + r) % 3]).join('|');
      };
      const k0 = Array.from({ length: I0.length / 3 }, (_, t) => key(I0, src, t)).sort();
      const k1 = Array.from({ length: I1.length / 3 }, (_, t) => key(I1, back.arrays, t)).sort();
      for (let t = 0; t < k0.length; t++) if (k0[t] !== k1[t]) throw new Error(`${ix}: the triangles are not the same set`);
    }
  }
  write(FILE, out);
  sizes('body', src0, FILE);
  console.log('body streams', streams.map((s) => `${s.name}:${s.codec}:${s.deflated}`).join(' '));
}

// ---------------------------------------------------------------- head
if (want('head')) {
  const FILE = 'proof/assets/scare3d/head_tripo.js';
  const isPacked = (b) => b.includes('"packed"') || b.includes('packed:');
  const src0 = original(FILE, isPacked);
  const text = readFileSync(src0, 'utf8');
  const at = text.indexOf('export const HEAD');
  const brace = text.indexOf('{', at);
  const H = (0, eval)(`(${text.slice(brace).replace(/;\s*$/, '')})`);
  const f32 = (k) => new Float32Array(Buffer.from(H[k], 'base64').buffer.slice(0));
  const n = H.count;
  const pos = f32('pos');
  const nor = f32('nor');
  const uv = f32('uv');
  const index = new Uint32Array(Buffer.from(H.index, 'base64').buffer.slice(0));
  const per = {};
  for (const k of ['part', 'jaw', 'chest', 'fade', 'hair']) if (H[k]) per[k] = new Uint8Array(Buffer.from(H[k], 'base64'));
  if (pos.length !== n * 3 || nor.length !== n * 3 || uv.length !== n * 2) throw new Error('head: counts');
  const { remap, index: idx } = fetchOrder(index, n);
  const P = permute(pos, remap, 3);
  const N = permute(nor, remap, 3);
  const T = permute(uv, remap, 2);
  for (const k of Object.keys(per)) per[k] = permute(per[k], remap, 1);
  const box = (a, c) => {
    const lo = Array(c).fill(Infinity);
    const hi = Array(c).fill(-Infinity);
    for (let i = 0; i < a.length; i++) {
      lo[i % c] = Math.min(lo[i % c], a[i]);
      hi[i % c] = Math.max(hi[i % c], a[i]);
    }
    return { lo, hi };
  };
  const q = (a, c, { lo, hi }, signed) => {
    const max = signed ? 32767 : 65535;
    const out = signed ? new Int16Array(a.length) : new Uint16Array(a.length);
    for (let i = 0; i < a.length; i++) {
      const k = i % c;
      const s = hi[k] - lo[k] || 1;
      out[i] = Math.round(((a[i] - lo[k]) / s) * max);
    }
    return out;
  };
  const pb = box(P, 3);
  const tb = box(T, 2);
  const nb = { lo: [0, 0, 0], hi: [1, 1, 1] };
  const streams = [
    { ...best('pos', q(P, 3, pb, false), 'uint16', 3), quant: pb },
    { ...best('nor', q(N, 3, nb, true), 'int16', 3), quant: { ...nb, unit: true } },
    { ...best('uv', q(T, 2, tb, false), 'uint16', 2), quant: tb },
    // (32-bit, as FORMAT.md has it: the face is drawn with UNSIGNED_INT)
    best('index', idx, 'uint32', 1, true),
    ...Object.entries(per).map(([k, a]) => best(k, a, 'uint8', 1)),
  ];
  const packed = packStreams(streams);
  const back = (await unpack(packed)).arrays;
  // (checked: every corner of every triangle where it was, within the quantisation)
  let worst = { pos: 0, nor: 0, uv: 0 };
  if (back.index.length !== index.length) throw new Error('head: index count');
  for (let t = 0; t < index.length; t++) {
    // (the index codec may start a triangle at another corner: the same triangle, the same way round)
    const tri = t - (t % 3);
    const r = [0, 1, 2].find((r) => [0, 1, 2].every((e) => back.index[tri + ((e + r) % 3)] === remap[index[tri + e]]));
    if (r === undefined) throw new Error(`head: triangle ${tri / 3} changed`);
    const a = index[t];
    const b = back.index[tri + (((t % 3) + r) % 3)];
    for (let e = 0; e < 3; e++) worst.pos = Math.max(worst.pos, Math.abs(pos[a * 3 + e] - back.pos[b * 3 + e]));
    for (let e = 0; e < 3; e++) worst.nor = Math.max(worst.nor, Math.abs(nor[a * 3 + e] - back.nor[b * 3 + e]));
    for (let e = 0; e < 2; e++) worst.uv = Math.max(worst.uv, Math.abs(uv[a * 2 + e] - back.uv[b * 2 + e]));
    for (const k of Object.keys(per)) if (per[k][remap[a]] !== back[k][b]) throw new Error(`head: ${k} moved`);
  }
  if (worst.pos > 2e-5 || worst.nor > 1e-3 || worst.uv > 2e-5) throw new Error(`head: off by ${JSON.stringify(worst)}`);
  const keep = { ...H };
  for (const k of ['pos', 'nor', 'uv', 'index', ...Object.keys(per)]) delete keep[k];
  keep.packed = packed;
  keep.notes = `${H.notes ?? ''} Packed by scripts/proof/25-shrink.mjs (16-bit places, normals and picture places; vertices in fetch order): the loader unpacks it with proof/unpack.js. Worst moved: ${JSON.stringify(worst)}.`.trim();
  const lead = text.slice(0, at);
  write(FILE, `${lead}export const HEAD = ${JSON.stringify(keep)};\n`);
  sizes('head module', src0, FILE);
  console.log('head streams', streams.map((s) => `${s.name}:${s.codec}:${s.deflated}`).join(' '), 'worst', JSON.stringify(worst));
}

// ---------------------------------------------------------------- pictures
if (want('pictures')) {
  for (const name of ['head_tripo.normal.webp', 'head_tripo.normal.half.webp']) {
    const FILE = `proof/assets/scare3d/${name}`;
    // (a lossless picture is an original; a lossy one is ours)
    const keep = `${KEEP}/${name}`;
    const lossless = (f) => execFileSync('webpinfo', [f]).toString().includes('Lossless');
    if (lossless(FILE) || !existsSync(keep)) copyFileSync(FILE, keep);
    if (!lossless(keep)) throw new Error(`${keep} is not the lossless original`);
    // (the decoded picture is a passing file: it goes to the system's temp folder, not next to the originals)
    const png = `${mkdtempSync(`${tmpdir()}/shrink-`)}/${name}.png`;
    execFileSync('dwebp', ['-quiet', keep, '-o', png]);
    execFileSync('cwebp', ['-quiet', '-q', '92', '-m', '6', '-sharp_yuv', png, '-o', `${FILE}.tmp-shrink`]);
    unlinkSync(png);
    renameSync(`${FILE}.tmp-shrink`, FILE);
    sizes(name, keep, FILE);
  }
}

console.log(JSON.stringify(report, null, 1));
