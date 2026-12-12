// Same mixer for the live worker and synchronous offline renders. All times are audio seconds.
let kernel;
export function mixClip({ sr, voice, onset, layers, spans, plan }) {
  const S = plan.sound;
  const n = Math.ceil((plan.outEnd / 60 + 0.01) * sr);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const [cl, cr] = voice;
  const len = cl.length;
  const g = Math.pow(10, plan.gainDb / 20);
  const drive = plan.hot ? plan.drive : 0;
  const norm = drive ? Math.tanh(drive) : 1;
  const per = sr / 60;
  const fadeN = Math.max(1, Math.round(S.fade * sr));
  const drops = [];
  let was = null;
  let chunk = null;
  // (the clip's first frame is the picture as it was, nothing new in it yet: its sound comes `lead` frames in, on
  // the first frame that is (the trailer's measure: the scream had led it by 1.3-1.4 frames). The cut stays on the
  // frame she is gone.)
  const lead = Math.max(0, Math.round(S.lead ?? 0));
  for (let k = lead; k < plan.outEnd; k++) {
    let [a0,a1] = spans[k-lead];
    const tear = plan.tears.find((q) => q[0] === k - lead);
    const i0 = Math.round(k * per);
    const i1 = Math.min(n, Math.round((k + 1) * per));
    if (tear && tear[4] === 'drop') {
      drops.push([i0, i1]);
      was = null;
      continue;
    }
    if (tear && chunk) [a0, a1] = chunk;
    // (a jump: the frame before faded out at its end, this one faded in)
    const jump = was !== null && Math.abs(a0 - was) * sr > 2;
    if (jump) for (let i = Math.max(0, i0 - fadeN); i < i0; i++) {
      const e = (i0 - i) / fadeN;
      L[i] *= e;
      R[i] *= e;
    }
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / (i1 - i0);
      const p = (a0 + (a1 - a0) * u + onset) * sr;
      if (p < 0 || p >= len - 1) continue;
      // A decreasing span reads backwards directly. No reversed PCM copy needed.
      const j = Math.floor(p);
      const fr = p - j;
      let l = (cl[j] + (cl[j + 1] - cl[j]) * fr) * g;
      let r = (cr[j] + (cr[j + 1] - cr[j]) * fr) * g;
      if (drive) {
        l = Math.tanh(drive * l) / norm;
        r = Math.tanh(drive * r) / norm;
      }
      const e = jump ? Math.min(1, (i - i0) / fadeN) : 1;
      L[i] = l * e;
      R[i] = r * e;
    }
    was = a1;
    chunk = [a0, a1];
  }
  // the stinger, every layer's onset on the hit
  for (const { pair: [cl, cr], gain, rate, from, sampleRate } of layers) {
    const i00 = Math.round(lead * per);
    for (let i = i00; i < n; i++) {
      const p = from + (i - i00) * rate * (sampleRate / sr);
      const j = Math.floor(p);
      if (j >= cl.length - 1) break;
      const fr = p - j;
      L[i] += (cl[j] + (cl[j + 1] - cl[j]) * fr) * gain;
      R[i] += (cr[j] + (cr[j + 1] - cr[j]) * fr) * gain;
    }
  }
  // dropouts (all of it), and the hard cut at the end of OUT
  for (const [i0, i1] of drops) for (let i = Math.max(0, i0 - fadeN); i < Math.min(n, i1 + fadeN); i++) {
    const e = i < i0 ? (i0 - i) / fadeN : i >= i1 ? (i - i1) / fadeN : 0;
    L[i] *= e;
    R[i] *= e;
  }
  const cut = Math.round((plan.outEnd / 60) * sr);
  for (let i = Math.max(0, cut - fadeN); i < n; i++) {
    const e = i < cut ? (cut - i) / fadeN : 0;
    L[i] *= e;
    R[i] *= e;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  // (and its true peak: between the samples a hot, pitched-up take can go some 3 dB over them. 4x over-sampled
  // by a windowed sinc, 12 taps each side, about every sample near the top: under `S.truePeak` dBTP)
  const KT = (kernel ??= [0.25, 0.5, 0.75].map((fr) => Array.from({ length: 24 }, (_, j) => {
    const u = fr - (j - 11);
    return (Math.sin(Math.PI * u) / (Math.PI * u)) * (0.5 + 0.5 * Math.cos((Math.PI * u) / 12.5));
  })));
  let tp = peak;
  for (const X of [L, R]) {
    for (let i = 11; i < n - 13; i++) {
      if (Math.abs(X[i]) < 0.6 * peak && Math.abs(X[i + 1]) < 0.6 * peak) continue;
      for (const ker of KT) {
        let v = 0;
        for (let j = 0; j < 24; j++) v += X[i + j - 11] * ker[j];
        if (Math.abs(v) > tp) tp = Math.abs(v);
      }
    }
  }
  const ceiling = Math.pow(10, S.ceiling / 20);
  const tpCeiling = Math.pow(10, (S.truePeak ?? -2.2) / 20);
  const k = Math.min(1, ceiling / Math.max(peak, 1e-9), tpCeiling / Math.max(tp, 1e-9));
  if (k < 1) {
    for (let i = 0; i < n; i++) {
      L[i] *= k;
      R[i] *= k;
    }
  }
  return { L, R, sr, peak:peak*k, truePeak:tp*k, peakBefore:peak };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data: { id, input } }) => {
    const result = mixClip(input);
    self.postMessage({ id, result }, [result.L.buffer, result.R.buffer]);
  };
}
