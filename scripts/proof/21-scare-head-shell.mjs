// node scripts/proof/21-scare-head-shell.mjs ./proof/assets/live/live.js assets-src/proof/scare3d/her_top.obj
// (the build, 21-scare-head-tripo.py, keeps the head inside her hair shell with this file)
// Measures the hair shell and gown collar of the live woman from proof/assets/live/live.js (rest pose).
import { writeFileSync } from 'node:fs';
const { LIVE, LIVE_DATA } = await import((await import('node:url')).pathToFileURL((await import('node:path')).resolve(process.argv[2])).href);
const buf = Buffer.from(LIVE_DATA, 'base64');
const A = LIVE.arrays;
const T = { uint16: Uint16Array, int8: Int8Array, uint8: Uint8Array, float32: Float32Array };
const arr = (n) => { const a = A[n]; const C = T[a.type]; return new C(buf.buffer.slice(buf.byteOffset + a.offset, buf.byteOffset + a.offset + a.count * C.BYTES_PER_ELEMENT)); };
const pos = arr('pos'), shade = arr('shade'), index = arr('index'), joints = arr('joints'), weights = arr('weights');
const { lo, hi } = LIVE.box;
const n = pos.length / 3;
const P = new Float32Array(n * 3);
for (let i = 0; i < n * 3; i++) P[i] = lo[i % 3] + (pos[i] / 65535) * (hi[i % 3] - lo[i % 3]);
const kind = (i) => shade[i * 2 + 1];
const names = ['skin', 'hair', 'cloth', 'hand'];
const headBone = LIVE.bones.indexOf('head'), neckBone = LIVE.bones.indexOf('neck_01');
// rest positions of bones: inv_bind is 3x4 (12 comps); invert not needed: rest_t are local. Print inv_bind of head.
const ib = arr('inv_bind'); const rt = arr('rest_t');
console.log('head bone', headBone, 'inv_bind', Array.from(ib.slice(headBone * 12, headBone * 12 + 12)).map((v) => +v.toFixed(4)).join(' '));
console.log('neck inv_bind', Array.from(ib.slice(neckBone * 12, neckBone * 12 + 12)).map((v) => +v.toFixed(4)).join(' '));
// per-kind extents above y=1.15
for (let k = 0; k < 4; k++) {
  let b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], c = 0;
  for (let i = 0; i < n; i++) if (kind(i) === k && P[i * 3 + 1] > 1.15) { c++; for (let e = 0; e < 3; e++) { b[e] = Math.min(b[e], P[i * 3 + e]); b[3 + e] = Math.max(b[3 + e], P[i * 3 + e]); } }
  console.log(names[k], 'above 1.15:', c, b.map((v) => +v.toFixed(3)).join(' '));
}
// slices of the hair shell every 1 cm: x range, z range; and cloth
console.log('y     hair x0 x1 z0 z1 (n) | cloth x0 x1 z0 z1 (n) | skin');
for (let y = 1.56; y > 1.14; y -= 0.01) {
  const row = [];
  for (const k of [1, 2, 0]) {
    let b = [9, -9, 9, -9], c = 0;
    for (let i = 0; i < n; i++) if (kind(i) === k && Math.abs(P[i * 3 + 1] - y) < 0.006) { c++; b[0] = Math.min(b[0], P[i * 3]); b[1] = Math.max(b[1], P[i * 3]); b[2] = Math.min(b[2], P[i * 3 + 2]); b[3] = Math.max(b[3], P[i * 3 + 2]); }
    row.push(c ? b.map((v) => v.toFixed(3)).join(' ') + ` (${c})` : '-');
  }
  console.log(y.toFixed(2), row.join(' | '));
}
// weights of hair-kind points: which bones
const cnt = {};
for (let i = 0; i < n; i++) if (kind(i) === 1) for (let e = 0; e < 4; e++) if (weights[i * 4 + e] > 100) cnt[LIVE.bones[joints[i * 4 + e]]] = (cnt[LIVE.bones[joints[i * 4 + e]]] || 0) + 1;
console.log('hair shell bones', cnt);
// dump hair + cloth above 1.1 as OBJ for Blender (rest space)
const keep = new Int32Array(n).fill(-1); let out = '', m = 0;
for (let i = 0; i < n; i++) if (P[i * 3 + 1] > 1.05) { keep[i] = ++m; out += `v ${P[i * 3]} ${P[i * 3 + 1]} ${P[i * 3 + 2]}\n`; }
for (const k of [0, 1, 2, 3]) { out += `g ${names[k]}\n`; for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [index[t], index[t + 1], index[t + 2]]; if (kind(a) === k && keep[a] > 0 && keep[b] > 0 && keep[c] > 0) out += `f ${keep[a]} ${keep[b]} ${keep[c]}\n`; } }
writeFileSync(process.argv[3], out);
// the ribbons
const hp = arr('hair_pos'); const hl = LIVE.hair_box || LIVE.hairBox; console.log('hair ribbons', hp.length / 3, 'box', JSON.stringify(hl || Object.keys(LIVE).filter((k) => /hair/i.test(k)).map((k) => [k, JSON.stringify(LIVE[k]).slice(0, 200)])));
