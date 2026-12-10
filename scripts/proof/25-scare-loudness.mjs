// The hit, measured: the page's own sound code (proof/sound.js) rendered offline in the page (headless, muted),
// the beds and the television's programme under it, a tap at 4 s: the beds cut, the lamp's buzz, then the hit at
// 4.6 s (the scream and the stinger, as a press would have them). Three renders: everything; the stinger alone
// (no scream); the beds alone. Then, by pyloudnorm and numpy (assets-src/proof/pack-tmp/venv-audio):
//   - the beds' short-term loudness (3 s) before the tap, and how far under it the drop-out is (>= 30 dB);
//   - the stinger's peak against the beds' short-term loudness (>= +20 dB, as docs/proof/scare-research.md sets it),
//     and its momentary loudness (0.4 s) against them too, and the hit's (with the scream), for the record;
//   - the stinger's rise, 10 % to 90 % of its first peak (<= 5 ms);
//   - true peak of everything (4x over-sampled, <= -1 dBTP);
//   - the stinger's energy at 110-140 Hz (a phone's low end): its share, and its level against the stinger's.
// Five hits in a row, each its own: so their variance is shown too.
//   node scripts/proof/25-scare-loudness.mjs [--out docs/proof/scare3d/loudness.json]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { chromium, webkit } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/scare3d/loudness.json');
mkdirSync(dirname(OUT), { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7100 + Math.floor(Math.random() * 150);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
// (`--engine webkit`: rendered by WebKit's own audio code instead, which decodes and resamples on its own)
const ENGINE = process.argv.includes('--engine') ? process.argv[process.argv.indexOf('--engine') + 1] : 'chrome';
const browser = ENGINE === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ headless: true, channel: 'chrome', args: ['--mute-audio'] });
const dir = mkdtempSync(join(tmpdir(), 'loud-'));
const TAP = 4.0;
const HIT = 0.6;
const SECONDS = 7;
let errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  for (const [name, what] of [['all', { scream: true, sting: true }], ['sting', { scream: false, sting: true }], ['beds', null]]) {
    for (let n = 0; n < (name === 'beds' ? 1 : 5); n++) {
      const b64 = await page.evaluate(async ([what, TAP, HIT, SECONDS]) => {
        const { Sound } = await import('./sound.js');
        const s = new Sound();
        await s.fetchAll();
        await s.late;
        const ctx = new OfflineAudioContext(2, 44100 * SECONDS, 44100);
        await s.start(ctx);
        // (the television's programme, as tv.js plays it: into the page's television filter, at its level)
        const tv = (await import('./assets/tv/sound.js')).default;
        const raw = atob(tv.mp3);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        const buf = await ctx.decodeAudioData(bytes.buffer);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const g = ctx.createGain();
        g.gain.value = 0.3;
        src.connect(g).connect(s.tvFilter);
        src.start(0, 20);
        if (what) {
          s.drop(true, TAP);
          s.buzz(TAP);
          s.scare(TAP, HIT, what);
        }
        const out = await ctx.startRendering();
        const l = out.getChannelData(0);
        const r = out.getChannelData(1);
        const both = new Float32Array(l.length * 2);
        for (let i = 0; i < l.length; i++) {
          both[2 * i] = l[i];
          both[2 * i + 1] = r[i];
        }
        let s2 = '';
        const u8 = new Uint8Array(both.buffer);
        for (let i = 0; i < u8.length; i += 0x8000) s2 += String.fromCharCode(...u8.subarray(i, i + 0x8000));
        return { data: btoa(s2), log: s.log.filter((e) => e.call !== 'bed') };
      }, [what, TAP, HIT, SECONDS]);
      writeFileSync(join(dir, `${name}-${n}.f32`), Buffer.from(b64.data, 'base64'));
      writeFileSync(join(dir, `${name}-${n}.json`), JSON.stringify(b64.log));
    }
  }
} finally {
  await browser.close();
  server.kill();
}
const PY = 'assets-src/proof/pack-tmp/venv-audio/bin/python';
const result = JSON.parse(
  execFileSync(PY, ['-c', `
import json, glob, numpy as np, pyloudnorm as pyln
from scipy.signal import resample_poly
SR = 44100
TAP, HIT = ${TAP}, ${HIT}
d = ${JSON.stringify(dir)}
def load(n): return np.fromfile(f'{d}/{n}.f32', dtype=np.float32).reshape(-1, 2)
meter = pyln.Meter(SR)
def lufs(y, a, b):
    seg = y[int(a * SR):int(b * SR)]
    if b - a < 0.4: return None
    return float(meter.integrated_loudness(seg))
def db(x): return float(20 * np.log10(max(x, 1e-12)))
def rms(y, a, b): return float(np.sqrt(np.mean(y[int(a * SR):int(b * SR)] ** 2)))
beds = load('beds-0')
out = {'beds_short_term_lufs': lufs(beds, TAP - 3, TAP), 'hits': []}
h = TAP + HIT
for n in range(5):
    a = load(f'all-{n}')
    s = load(f'sting-{n}')
    bed_rms = rms(a, TAP - 3, TAP)
    drop_rms = rms(a, TAP + 0.22, h - 0.08)
    # (the drop-out, after the lamp's buzz (0.2 s) and before the scream's take begins (its onset is up to 60 ms in): what is left of the beds, against the beds before)
    m = np.abs(s).max(1)
    first = int(h * SR) - int(0.05 * SR) + int(np.argmax(m[int(h * SR) - int(0.05 * SR):] > 0.02))
    w = m[first:first + int(0.02 * SR)]
    top = float(w.max())
    i10 = int(np.argmax(w >= 0.1 * top))
    i90 = int(np.argmax(w >= 0.9 * top))
    seg = s[int(h * SR):int((h + 0.4) * SR)].mean(1)
    spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg)))) ** 2
    f = np.fft.rfftfreq(len(seg), 1 / SR)
    band = float(spec[(f >= 110) & (f <= 140)].sum() / spec.sum())
    tp = max(float(np.abs(resample_poly(a[:, c], 4, 1)).max()) for c in range(2))
    out['hits'].append({
        'drop_under_beds_db': db(drop_rms) - db(bed_rms),
        'sting_peak_dbfs': db(np.abs(s).max()),
        'sting_momentary_lufs': lufs(s, h, h + 0.4),
        'hit_momentary_lufs': lufs(a, h, h + 0.4),
        'sting_peak_over_beds_db': db(np.abs(s).max()) - out['beds_short_term_lufs'],
        'sting_over_beds_db': lufs(s, h, h + 0.4) - out['beds_short_term_lufs'],
        'hit_over_beds_db': lufs(a, h, h + 0.4) - out['beds_short_term_lufs'],
        'sting_rise_10_90_ms': (i90 - i10) / SR * 1000,
        'sting_onset_ms_after_hit': (first - h * SR) / SR * 1000,
        'true_peak_dbtp_all': db(tp),
        'sample_peak_dbfs_all': db(np.abs(a).max()),
        'band_110_140_share': band,
        'band_110_140_db_of_sting': 10 * np.log10(max(band, 1e-12)),
    })
print(json.dumps(out))
`], { encoding: 'utf8', maxBuffer: 1 << 24 }),
);
const logs = [0, 1, 2, 3, 4].map((n) => JSON.parse(execFileSync('cat', [join(dir, `all-${n}.json`)], { encoding: 'utf8' })));
result.layers = logs.map((l) => l.filter((e) => e.call === 'sting' || e.call === 'scare').map((e) => `${e.take}${e.rate ? `@${e.rate.toFixed(3)}` : ''}`).join(' '));
result.errors = errors;
writeFileSync(`${OUT}.tmp`, JSON.stringify(result, null, 1));
renameSync(`${OUT}.tmp`, OUT);
const r1 = (x) => (x === null ? 'n/a' : x.toFixed(1));
console.log(`beds before the tap: ${r1(result.beds_short_term_lufs)} LUFS (3 s)`);
for (const [i, h] of result.hits.entries()) console.log(`hit ${i + 1}: drop ${r1(h.drop_under_beds_db)} dB under the beds; stinger peak ${r1(h.sting_peak_dbfs)} dBFS = +${r1(h.sting_peak_over_beds_db)} dB over the beds; ${r1(h.sting_momentary_lufs)} LUFS (0.4 s) = +${r1(h.sting_over_beds_db)} LU (with the scream +${r1(h.hit_over_beds_db)}); rise ${h.sting_rise_10_90_ms.toFixed(2)} ms at ${r1(h.sting_onset_ms_after_hit)} ms; true peak ${r1(h.true_peak_dbtp_all)} dBTP (sample ${r1(h.sample_peak_dbfs_all)}); 110-140 Hz ${(100 * h.band_110_140_share).toFixed(1)} % of the stinger  [${result.layers[i]}]`);
const ok = result.hits.every((h) => h.drop_under_beds_db <= -30 && h.sting_peak_over_beds_db >= 20 && h.sting_rise_10_90_ms <= 5 && h.true_peak_dbtp_all <= -1 && h.band_110_140_share > 0.01) && !errors.length;
console.log(ok ? `ALL OK ${OUT}` : `FAIL ${OUT} ${JSON.stringify(errors)}`);
process.exit(ok ? 0 : 1);
