// Packed numbers (scripts/proof/25-shrink.mjs): her body's (assets/live/live.js) and a head's (assets/scare3d/*.js).
// The page may not fetch() its own files (connect-src 'none'), so numbers come in a module as base64; packed, that
// base64 is of one deflate-raw stream, inflated here by the browser's own DecompressionStream (no library, no
// WebAssembly: the policy has no 'wasm-unsafe-eval'). Inside it, stream after stream, each in its own codec:
//   raw  the bytes as they are
//   t    each component apart, each byte of a value apart (planes), so like bytes lie together
//   td   the same, each component's values as differences from the one before (wrapping in the value's width)
//   mi   meshoptimizer's index codec, a triangle list (meshopt_decode.js: its reference decoder, plain JS)
//   mv   meshoptimizer's vertex codec, each element padded to a stride of whole 4 bytes
// A stream with `quant` was made smaller than it is used: it comes back as Float32Array, `lo + (hi - lo) * v / max`
// a component (and, with `unit`, each 3 made unit length again).
import { MeshoptDecoder } from './meshopt_decode.js';

const TYPES = { uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, int16: Int16Array, uint32: Uint32Array, int32: Int32Array, float32: Float32Array };
const UNSIGNED = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array };

async function inflate(b64) {
  const s = atob(b64);
  const packed = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) packed[i] = s.charCodeAt(i);
  const out = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

function decode(src, st) {
  const C = TYPES[st.type];
  const w = C.BYTES_PER_ELEMENT;
  const c = st.comps ?? 1;
  const n = st.count;
  const out = new Uint8Array(n * w);
  if (st.codec === 'raw') out.set(src);
  else if (st.codec === 't' || st.codec === 'td') {
    const U = UNSIGNED[w];
    const v = new U(out.buffer);
    const per = n / c;
    let o = 0;
    for (let k = 0; k < c; k++) {
      for (let b = 0; b < w; b++) {
        const shift = 8 * b;
        for (let i = 0; i < per; i++) v[i * c + k] += src[o++] * 2 ** shift;
      }
      if (st.codec === 'td') for (let i = 1; i < per; i++) v[i * c + k] += v[(i - 1) * c + k];
    }
  } else if (st.codec === 'mi') {
    const t = new Uint8Array(n * w);
    MeshoptDecoder.decodeIndexBuffer(t, n, w, src);
    out.set(t);
  } else if (st.codec === 'mv') {
    const per = n / c;
    const t = new Uint8Array(per * st.stride);
    MeshoptDecoder.decodeVertexBuffer(t, per, st.stride, src);
    for (let i = 0; i < per; i++) out.set(t.subarray(i * st.stride, i * st.stride + c * w), i * c * w);
  } else throw new Error(`unpack: no codec ${st.codec}`);
  const typed = new C(out.buffer);
  if (!st.quant) return typed;
  const { lo, hi, unit } = st.quant;
  const max = 2 ** (8 * w - (st.type.startsWith('int') ? 1 : 0)) - 1;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = i % c;
    f[i] = lo[k] + ((hi[k] - lo[k]) * typed[i]) / max;
  }
  if (unit) {
    for (let i = 0; i < n; i += 3) {
      const l = Math.hypot(f[i], f[i + 1], f[i + 2]) || 1;
      f[i] /= l;
      f[i + 1] /= l;
      f[i + 2] /= l;
    }
  }
  return f;
}

/**
 * `{ data, streams, size? }` as 25-shrink.mjs writes it. Gives `{ arrays: { name: TypedArray }, bytes }`: `bytes`
 * (with `size`) is every stream laid at its `at`, the layout the unpacked module had.
 */
export async function unpack(packed) {
  const all = await inflate(packed.data);
  const arrays = {};
  const bytes = packed.size ? new Uint8Array(packed.size) : null;
  let o = 0;
  for (const st of packed.streams) {
    const a = decode(all.subarray(o, o + st.len), st);
    o += st.len;
    arrays[st.name] = a;
    if (bytes && st.at !== undefined) bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), st.at);
  }
  if (o !== all.length) throw new Error(`unpack: ${all.length - o} bytes left over`);
  return { arrays, bytes };
}
