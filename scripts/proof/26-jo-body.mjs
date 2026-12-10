// Step 26 (Jo rebuild), part 1: Jo's body as the page has it, measured. No browser, no Blender.
//
//   node scripts/proof/26-jo-body.mjs [jo.json] [jo.bin] [out.json]
//
// Reads the live figure (default assets-src/proof/live/jo.json, jo.bin: what 10b packs for the page) and prints:
//   - his skeleton's proportions against an adult man's (segment lengths over standing height), and his mesh's
//     own landmarks (crotch, shoulder line, chin) against where his joints are;
//   - how much volume each big joint loses when bent 90 degrees by the page's own skinning (linear blend, the
//     same 4 weights the page uploads): shoulder (forward and out), elbow, hip, knee. The volume is the signed
//     volume of the skin and clothes round the joint against the joint's centre; parts that move rigidly keep
//     theirs, so what changes is what the weights blend.
// Writes the numbers as JSON to out.json if given.
import { readFileSync, writeFileSync } from 'node:fs';

const ARGS = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const DQS = process.argv.includes('--dqs');
const [jsonPath = 'assets-src/proof/live/jo.json', binPath = 'assets-src/proof/live/jo.bin', outPath] = ARGS;
const J = JSON.parse(readFileSync(jsonPath, 'utf8'));
const bin = readFileSync(binPath);
const TYPES = { float32: Float32Array, uint16: Uint16Array, uint32: Uint32Array, uint8: Uint8Array, int8: Int8Array, int16: Int16Array };
const A = {};
for (const [name, a] of Object.entries(J.arrays)) A[name] = new TYPES[a.type](bin.buffer.slice(bin.byteOffset + a.offset, bin.byteOffset + a.offset + a.count * TYPES[a.type].BYTES_PER_ELEMENT));

// ------------------------------------------------------------------ small mathematics (as in proof/jo.js)
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
const qaxis = (ax, a) => [ax[0] * Math.sin(a / 2), ax[1] * Math.sin(a / 2), ax[2] * Math.sin(a / 2), Math.cos(a / 2)];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const r3 = (x) => Math.round(x * 1000) / 1000;

// ------------------------------------------------------------------ his skeleton at rest, in his own space (y up, faces +z, +x is his left)
const nb = J.bones.length;
const B = Object.fromEntries(J.bones.map((n, i) => [n, i]));
const restT = [], restQ = [];
for (let i = 0; i < nb; i++) {
  restT.push([A.rest_t[i * 3], A.rest_t[i * 3 + 1], A.rest_t[i * 3 + 2]]);
  restQ.push([A.rest_q[i * 4], A.rest_q[i * 4 + 1], A.rest_q[i * 4 + 2], A.rest_q[i * 4 + 3]]);
}
const below = J.bones.map(() => []);
for (let i = 0; i < nb; i++) for (let p = J.parents[i]; p >= 0; p = J.parents[p]) below[p].push(i);
function restPose() {
  const wp = [], wr = [];
  for (let n = 0; n < nb; n++) {
    const p = J.parents[n];
    const prt = p < 0 ? J.root : wr[p];
    const ppos = p < 0 ? [0, 0, 0] : wp[p];
    wp[n] = add(ppos, qrot(prt, restT[n]));
    wr[n] = qmul(prt, restQ[n]);
  }
  return { wp, wr };
}
const rest = restPose();
const P = (n) => rest.wp[B[n]];

// ------------------------------------------------------------------ his meshes
const { lo, hi } = J.box;
const meshes = J.parts.map((name) => {
  const pos = A[`${name}_pos`];
  const n = pos.length / 3;
  const co = new Float64Array(n * 3);
  for (let i = 0; i < n * 3; i++) co[i] = lo[i % 3] + (pos[i] / 65535) * (hi[i % 3] - lo[i % 3]);
  return { name, n, co, joints: A[`${name}_joints`], weights: A[`${name}_weights`], index: A[`${name}_index`], kind: A[`${name}_shade`] };
});
const body = meshes.filter((m) => m.name === 'jo_body' || m.name === 'jo_skin');
let top = -1e9, bottom = 1e9;
for (const m of body) for (let i = 0; i < m.n; i++) { top = Math.max(top, m.co[i * 3 + 1]); bottom = Math.min(bottom, m.co[i * 3 + 1]); }
const H = top - bottom;

// ------------------------------------------------------------------ proportions
// Adult male segment lengths over standing height (Drillis and Contini 1966, as tabled by Winter, Biomechanics and
// Motor Control of Human Movement, 4th ed., fig. 4.1).
const NORM = { upperarm: 0.186, forearm: 0.146, hand: 0.108, thigh: 0.245, shank: 0.246, footHeight: 0.039, hipHeight: 0.530, kneeHeight: 0.285, shoulderHeight: 0.818, chinHeight: 0.870, headTopToChin: 0.130, shoulderWidth: 0.259, hipWidth: 0.191, torsoHipToShoulder: 0.288 };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const side = (s) => ({
  upperarm: len(sub(P(`lowerarm_${s}`), P(`upperarm_${s}`))),
  forearm: len(sub(P(`hand_${s}`), P(`lowerarm_${s}`))),
  thigh: len(sub(P(`calf_${s}`), P(`thigh_${s}`))),
  shank: len(sub(P(`foot_${s}`), P(`calf_${s}`))),
});
const L = side('l');
const R = side('r');
// the hand: wrist to the end of the middle finger (the farthest point of the skin weighted to that hand's fingers)
function farthestFrom(bonesSet, from) {
  let far = 0;
  for (const m of body) for (let i = 0; i < m.n; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (bonesSet.has(m.joints[i * 4 + k])) w += m.weights[i * 4 + k];
    if (w < 200) continue;
    far = Math.max(far, len(sub([m.co[i * 3], m.co[i * 3 + 1], m.co[i * 3 + 2]], from)));
  }
  return far;
}
const handBones = (s) => new Set([B[`hand_${s}`], ...below[B[`hand_${s}`]]]);
const handL = farthestFrom(handBones('l'), P('hand_l'));
// the chin: lowest point of the skin mesh in front of the neck that is weighted to the head
let chin = 1e9;
{
  const m = meshes.find((m) => m.name === 'jo_skin');
  for (let i = 0; i < m.n; i++) {
    const y = m.co[i * 3 + 1], z = m.co[i * 3 + 2], x = m.co[i * 3];
    let w = 0;
    for (let k = 0; k < 4; k++) if (m.joints[i * 4 + k] === B.head) w += m.weights[i * 4 + k];
    if (w > 240 && z > P('head')[2] + 0.04 && Math.abs(x) < 0.03) chin = Math.min(chin, y);
  }
}
// the crotch: the highest point between the legs, from the clothes (the lowest y of trouser points with |x| < 1.5 cm, above the knees)
let crotch = -1;
{
  const m = meshes.find((m) => m.name === 'jo_body');
  let best = 1e9;
  for (let i = 0; i < m.n; i++) {
    const x = m.co[i * 3], y = m.co[i * 3 + 1];
    if (Math.abs(x) < 0.012 && y > P('calf_l')[1] + 0.1 && y < P('pelvis')[1] + 0.05) best = Math.min(best, y);
  }
  crotch = best;
}
const prop = {
  height: H,
  standHeight: J.standHeight,
  upperarm: { l: L.upperarm / H, r: R.upperarm / H, norm: NORM.upperarm },
  forearm: { l: L.forearm / H, r: R.forearm / H, norm: NORM.forearm },
  hand: { l: handL / H, norm: NORM.hand },
  thigh: { l: L.thigh / H, r: R.thigh / H, norm: NORM.thigh },
  shank: { l: L.shank / H, r: R.shank / H, norm: NORM.shank },
  thighOverShank: { jo: L.thigh / L.shank, norm: NORM.thigh / NORM.shank },
  forearmOverUpperarm: { jo: L.forearm / L.upperarm, norm: NORM.forearm / NORM.upperarm },
  armOverLeg: { jo: (L.upperarm + L.forearm) / (L.thigh + L.shank), norm: (NORM.upperarm + NORM.forearm) / (NORM.thigh + NORM.shank) },
  hipJointHeight: { jo: (P('thigh_l')[1] - bottom) / H, norm: NORM.hipHeight },
  kneeHeight: { jo: (P('calf_l')[1] - bottom) / H, norm: NORM.kneeHeight },
  ankleHeight: { jo: (P('foot_l')[1] - bottom) / H, norm: NORM.footHeight },
  shoulderHeight: { jo: (P('upperarm_l')[1] - bottom) / H, norm: NORM.shoulderHeight },
  shoulderWidth: { jo: len(sub(P('upperarm_l'), P('upperarm_r'))) / H, norm: NORM.shoulderWidth },
  hipWidth: { jo: len(sub(P('thigh_l'), P('thigh_r'))) / H, norm: NORM.hipWidth },
  torsoHipToShoulder: { jo: (mid(P('upperarm_l'), P('upperarm_r'))[1] - mid(P('thigh_l'), P('thigh_r'))[1]) / H, norm: NORM.torsoHipToShoulder },
  chinHeight: { jo: (chin - bottom) / H, norm: NORM.chinHeight },
  headTopToChin: { jo: (top - chin) / H, norm: NORM.headTopToChin },
  crotchHeight: { jo: (crotch - bottom) / H, note: 'mesh; the hip joint should sit 5 to 9 cm above it' },
  hipJointOverCrotch_cm: (P('thigh_l')[1] - crotch) * 100,
  armRestAngleDeg: { l: (Math.acos(dot(unit(sub(P('lowerarm_l'), P('upperarm_l'))), [0, -1, 0])) * 180) / Math.PI },
  kneeRestBendDeg: { l: (Math.acos(Math.min(1, dot(unit(sub(P('calf_l'), P('thigh_l'))), unit(sub(P('foot_l'), P('calf_l')))))) * 180) / Math.PI },
  elbowRestBendDeg: { l: (Math.acos(Math.min(1, dot(unit(sub(P('lowerarm_l'), P('upperarm_l'))), unit(sub(P('hand_l'), P('lowerarm_l')))))) * 180) / Math.PI },
  legSymmetry: { thigh: L.thigh / R.thigh, shank: L.shank / R.shank, upperarm: L.upperarm / R.upperarm, forearm: L.forearm / R.forearm },
};

// ------------------------------------------------------------------ joints bent 90 degrees: how much volume the skinning keeps
function skinMatrices(wp, wr) {
  const IB = A.inv_bind;
  const M = new Float64Array(nb * 12);
  for (let n = 0; n < nb; n++) {
    const [x, y, z, w] = wr[n];
    const R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      M[n * 12 + r * 4 + c] = R[r][0] * IB[n * 12 + c] + R[r][1] * IB[n * 12 + 4 + c] + R[r][2] * IB[n * 12 + 8 + c] + (c === 3 ? wp[n][r] : 0);
    }
  }
  return M;
}
// (dual quaternion skinning: each bone's rigid move as a dual quaternion, blended, normalised; it keeps volume where
// linear blending pinches. `--dqs` measures the joints with it.)
function dualOf(M, j) {
  const r = (a, b) => M[j * 12 + a * 4 + b];
  const tr = r(0, 0) + r(1, 1) + r(2, 2);
  let q;
  if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(r(2, 1) - r(1, 2)) / S, (r(0, 2) - r(2, 0)) / S, (r(1, 0) - r(0, 1)) / S, 0.25 * S]; }
  else if (r(0, 0) > r(1, 1) && r(0, 0) > r(2, 2)) { const S = Math.sqrt(1 + r(0, 0) - r(1, 1) - r(2, 2)) * 2; q = [0.25 * S, (r(0, 1) + r(1, 0)) / S, (r(0, 2) + r(2, 0)) / S, (r(2, 1) - r(1, 2)) / S]; }
  else if (r(1, 1) > r(2, 2)) { const S = Math.sqrt(1 + r(1, 1) - r(0, 0) - r(2, 2)) * 2; q = [(r(0, 1) + r(1, 0)) / S, 0.25 * S, (r(1, 2) + r(2, 1)) / S, (r(0, 2) - r(2, 0)) / S]; }
  else { const S = Math.sqrt(1 + r(2, 2) - r(0, 0) - r(1, 1)) * 2; q = [(r(0, 2) + r(2, 0)) / S, (r(1, 2) + r(2, 1)) / S, 0.25 * S, (r(1, 0) - r(0, 1)) / S]; }
  const t = [r(0, 3), r(1, 3), r(2, 3)];
  const d = qmul([t[0], t[1], t[2], 0], q).map((x) => x * 0.5);
  return [q, d];
}
function skinDQ(m, M, i) {
  const v = [m.co[i * 3], m.co[i * 3 + 1], m.co[i * 3 + 2]];
  let q0 = null;
  const R = [0, 0, 0, 0], D = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const w = m.weights[i * 4 + k] / 255;
    if (!w) continue;
    let [q, d] = dualOf(M, m.joints[i * 4 + k]);
    if (!q0) q0 = q;
    const s = q[0] * q0[0] + q[1] * q0[1] + q[2] * q0[2] + q[3] * q0[3] < 0 ? -w : w;
    for (let c = 0; c < 4; c++) { R[c] += q[c] * s; D[c] += d[c] * s; }
  }
  const l = Math.hypot(...R);
  for (let c = 0; c < 4; c++) { R[c] /= l; D[c] /= l; }
  const p = qrot(R, v);
  const t = qmul(D, [-R[0], -R[1], -R[2], R[3]]);
  return [p[0] + 2 * t[0], p[1] + 2 * t[1], p[2] + 2 * t[2]];
}
function skin(m, M, i) {
  if (DQS) return skinDQ(m, M, i);
  const out = [0, 0, 0];
  const v = [m.co[i * 3], m.co[i * 3 + 1], m.co[i * 3 + 2]];
  for (let k = 0; k < 4; k++) {
    const w = m.weights[i * 4 + k] / 255;
    if (!w) continue;
    const j = m.joints[i * 4 + k];
    for (let r = 0; r < 3; r++) out[r] += w * (M[j * 12 + r * 4] * v[0] + M[j * 12 + r * 4 + 1] * v[1] + M[j * 12 + r * 4 + 2] * v[2] + M[j * 12 + r * 4 + 3]);
  }
  return out;
}
function bent(bone, axis, angle) {
  const { wp, wr } = restPose();
  const q = qaxis(unit(axis), angle);
  const at = wp[B[bone]];
  for (const d of [B[bone], ...below[B[bone]]]) {
    wr[d] = qmul(q, wr[d]);
    wp[d] = add(at, qrot(q, sub(wp[d], at)));
  }
  return { wp, wr };
}
function regionVolume(centre, radius, pose, onlyBones) {
  const M = skinMatrices(pose.wp, pose.wr);
  const restM = skinMatrices(rest.wp, rest.wr);
  let v0 = 0, v1 = 0, tris = 0;
  let thin0 = 0, thin1 = 0;
  for (const m of body) {
    const inR = new Uint8Array(m.n);
    const p1 = new Array(m.n);
    const p0 = new Array(m.n);
    for (let i = 0; i < m.n; i++) {
      const v = [m.co[i * 3], m.co[i * 3 + 1], m.co[i * 3 + 2]];
      if (len(sub(v, centre)) > radius) continue;
      let w = 0;
      for (let k = 0; k < 4; k++) if (onlyBones.has(m.joints[i * 4 + k])) w += m.weights[i * 4 + k];
      if (w < 128) continue;
      inR[i] = 1;
      p0[i] = skin(m, restM, i);
      p1[i] = skin(m, M, i);
    }
    const I = m.index;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2];
      if (!inR[a] || !inR[b] || !inR[c]) continue;
      tris++;
      const vol = (p, o) => dot(sub(p[a], o), cross(sub(p[b], o), sub(p[c], o))) / 6;
      v0 += vol(p0, centre);
      v1 += vol(p1, centre);
    }
  }
  return { rest: v0, bent: v1, change: v1 / v0 - 1, tris };
}
const fwd = [0, 0, 1];
const lat = [1, 0, 0];
function elbowAxis(s) {
  // the axis about which the forearm comes forward: across the upper arm and the way he faces
  const u = unit(sub(P(`lowerarm_${s}`), P(`upperarm_${s}`)));
  let a = unit(cross(u, fwd));
  // pick the sign that brings the hand forward
  const h = sub(P(`hand_${s}`), P(`lowerarm_${s}`));
  if (qrot(qaxis(a, Math.PI / 2), h)[2] < 0) a = a.map((x) => -x);
  return a;
}
function signFor(axis, vec, want) {
  return qrot(qaxis(axis, Math.PI / 2), vec)[2] * want > 0 ? 1 : -1;
}
const tests = [];
for (const s of ['l', 'r']) {
  const kneeC = P(`calf_${s}`);
  const shinV = sub(P(`foot_${s}`), kneeC);
  const thighV = sub(kneeC, P(`thigh_${s}`));
  const legBones = (a, b) => new Set([B[a], B[b]]);
  tests.push({ joint: `knee_${s}`, ...regionVolume(kneeC, 0.13, bent(`calf_${s}`, lat, (signFor(lat, shinV, -1) * Math.PI) / 2), legBones(`thigh_${s}`, `calf_${s}`)) });
  tests.push({ joint: `hip_${s} (flexed, as sitting)`, ...regionVolume(P(`thigh_${s}`), 0.17, bent(`thigh_${s}`, lat, (signFor(lat, thighV, 1) * Math.PI) / 2), legBones(`thigh_${s}`, 'pelvis')) });
  const ea = elbowAxis(s);
  tests.push({ joint: `elbow_${s}`, ...regionVolume(P(`lowerarm_${s}`), 0.1, bent(`lowerarm_${s}`, ea, Math.PI / 2), legBones(`upperarm_${s}`, `lowerarm_${s}`)) });
  const upV = sub(P(`lowerarm_${s}`), P(`upperarm_${s}`));
  tests.push({ joint: `shoulder_${s} (forward 90)`, ...regionVolume(P(`upperarm_${s}`), 0.13, bent(`upperarm_${s}`, lat, (signFor(lat, upV, 1) * Math.PI) / 2), legBones(`upperarm_${s}`, `clavicle_${s}`)) });
  // out to the side, to level: about the way he faces, by as much as the arm hangs below level
  const hang = Math.atan2(-upV[1], Math.abs(upV[0]));
  tests.push({ joint: `shoulder_${s} (out to level, ${Math.round((hang * 180) / Math.PI)} deg)`, ...regionVolume(P(`upperarm_${s}`), 0.13, bent(`upperarm_${s}`, fwd, (s === 'l' ? 1 : -1) * hang), legBones(`upperarm_${s}`, `clavicle_${s}`)) });
}
// How many points of skin and clothes carry how many bones (the weights the page gets)
const wcount = [0, 0, 0, 0, 0];
for (const m of body) for (let i = 0; i < m.n; i++) { let c = 0; for (let k = 0; k < 4; k++) if (m.weights[i * 4 + k] > 0) c++; wcount[c]++; }

const out = { height: r3(H), proportions: prop, joints90: tests.map((t) => ({ joint: t.joint, change_pct: Math.round(t.change * 1000) / 10, tris: t.tris })), weightsPerPoint: wcount, points: body.map((m) => [m.name, m.n]) };
const fmt = (o) => JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));
console.log('height', r3(H), 'm (mesh feet to crown); his skeleton stands', r3(J.standHeight), 'm at the hips');
for (const [k, v] of Object.entries(prop)) console.log(' ', k, fmt(v));
console.log('joints bent 90 degrees, volume change (negative is lost):');
for (const t of tests) console.log(' ', t.joint.padEnd(34), (Math.round(t.change * 1000) / 10).toFixed(1).padStart(6), '%', `(${t.tris} triangles)`);
console.log('points by how many bones move them', wcount.join(' / '));
if (outPath) writeFileSync(outPath, JSON.stringify(out, null, 1));
