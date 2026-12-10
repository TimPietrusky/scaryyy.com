// Scare B, the clip, as a film for Tim (docs/proof/scare-b/PLAN.md): three scares at the glass, 60 fps, with sound,
// headless and muted, under the published page's policy. The picture is stepped by hand (`__proof.scare3d.frame`,
// a frame every 1/60 s, each scare pinned by `FIX_ENTRY`, `FIX_WIND`, `FIX_LIE`, `FIX_SEED`); the sound is the page's
// own sound code (proof/sound.js) rendered offline in the page from the same plans (`Scare3D.clipPlan`, made again
// from the same seed and the same last pick), the beds and the television under it, the tap's step-down, the cue in
// the wait, the clip, the beds back. Then ffmpeg puts them together (H.264 + AAC).
// Printed: each scare's clip (take, semitones, gain, tears), where the picture's IN begins and the sound's clip
// begins (frames), where the picture's OUT ends and the sound's hard cut is, and the film's true peak (4x).
//   node scripts/proof/27-scare-b-film.mjs [--dir proof] [--out docs/proof/scare-b/three-scares.mp4]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/scare-b/three-scares.mp4');
mkdirSync(dirname(OUT), { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7900 + Math.floor(Math.random() * 90);
const server = spawn('node', ['scripts/serve-static.mjs', arg('dir', 'proof'), String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
// (each: where she comes from, the wait, the lie, the seed; the film's time before the tap and after the clip)
const SCARES = [
  { entry: 'left', wind: 1.6, lie: false, seed: 101 },
  { entry: 'bottom', wind: 0.9, lie: true, seed: 202 },
  { entry: 'right', wind: 2.4, lie: false, seed: 303 },
];
const BEFORE = 1.0;
const AFTER = 1.2;
const LENGTH = 1.4;
const dir = mkdtempSync(join(tmpdir(), 'scare-b-film-'));
const plays = [];
let n = 0;
let seconds = 0;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await page.click('#begin');
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  for (const one of SCARES) {
    const last = await page.evaluate(async ([one]) => {
      const P = window.__proof;
      const { Scare3D } = await import('./scare3d.js');
      P.scare3d.frame(null);
      P.scare3d.tune('FIX_WIND', one.wind);
      P.scare3d.tune('FIX_ENTRY', one.entry);
      P.scare3d.tune('FIX_LIE', one.lie);
      P.scare3d.tune('FIX_SEED', one.seed);
      P.phase('prepare');
      P.hold({ lamp: true, ghost: true, her: { x: 2.4, z: P.her.floor().end + 2.9, yaw: 0, hold: 9 } });
      for (let k = 0; k < 30; k++) P.tick(1 / 60);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__done = false;
      window.__begun = false;
      // (what the plan's pick was made against: the audio's plan is made again from the same)
      return { lastSemis: Scare3D.lastSemis ?? null, lastTake: Scare3D.lastTake ?? null };
    }, [one]);
    const tap = seconds + BEFORE;
    const first = -Math.round(BEFORE * 60);
    const end = Math.round((one.wind + LENGTH + AFTER) * 60);
    const play = { ...one, last, tap, frames: [], clip: null, hunt: null };
    for (let f = first; f < end; f++) {
      const row = await page.evaluate(async (s) => {
        const P = window.__proof;
        if (s >= 0 && !window.__done) {
          const on = P.scare3d.frame(s, 'lens');
          if (!on && window.__begun) window.__done = true;
          window.__begun = true;
        }
        P.tick(1 / 60);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const st = P.scare3d.state;
        return { phase: st?.phase ?? null, running: !!st?.running, clip: st?.clip ?? null, hunt: st?.hunt ?? null };
      }, f / 60);
      if (row.running && !play.clip) {
        play.clip = row.clip;
        play.hunt = row.hunt;
      }
      play.frames.push(row.phase);
      await page.screenshot({ path: join(dir, `${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
    }
    await page.evaluate(() => {
      const P = window.__proof;
      P.scare3d.frame(null);
      for (const k of ['FIX_WIND', 'FIX_ENTRY', 'FIX_LIE', 'FIX_SEED']) P.scare3d.tune(k, null);
      P.release();
    });
    seconds += (end - first) / 60;
    plays.push(play);
    console.log(`scare ${plays.length}: ${one.entry}, wait ${one.wind} s, seed ${one.seed}: take ${play.clip?.take} ${play.clip?.semis?.toFixed(2)} st, ${play.clip?.gainDb?.toFixed(1)} dB${play.clip?.hot ? ' hot' : ''}, tears ${JSON.stringify(play.clip?.tears?.map((x) => [x[0], x[1], x[4]]))}`);
  }
  // the sound, offline, from the same plans
  const audio = await page.evaluate(async ([plays, seconds]) => {
    const { Sound } = await import('./sound.js');
    const { Scare3D } = await import('./scare3d.js');
    const s = new Sound();
    await s.fetchAll();
    await s.late;
    const ctx = new OfflineAudioContext(2, Math.ceil(44100 * seconds), 44100);
    await s.start(ctx);
    const tv = (await import('./assets/tv/sound.js')).default;
    const raw = atob(tv.mp3);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const src = ctx.createBufferSource();
    src.buffer = await ctx.decodeAudioData(bytes.buffer);
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0.3;
    src.connect(g).connect(s.tvFilter);
    src.start(0, 20);
    const takes = ['scare', 'scare_room', 'scare_far'].filter((x) => s.buffers?.[x]);
    const made = [];
    for (const p of plays) {
      Scare3D.lastSemis = p.last.lastSemis;
      Scare3D.lastTake = p.last.lastTake;
      const plan = Scare3D.clipPlan(p.seed, false, takes);
      made.push({ take: plan.take, semis: plan.semis, tears: plan.tears.length, same: plan.take === p.clip?.take && Math.abs(plan.semis - (p.clip?.semis ?? 99)) < 1e-9 && plan.tears.length === p.clip?.tears?.length });
      s.steps(Scare3D.STEPS, p.tap);
      const h = p.hunt;
      if (h?.cueAt !== undefined && h.cueAt < p.wind) s.play(h.cue === 'step' ? 'step_a' : 'breath', { gain: Scare3D.CUE_GAIN[h.cue], pan: h.cueSide, delay: p.tap + h.cueAt });
      s.scare(p.tap, p.wind, { clip: plan });
      s.drop(false, p.tap + p.wind + plan.outEnd / 60, Scare3D.BEDS_BACK[0]);
    }
    const out = await ctx.startRendering();
    const l = out.getChannelData(0);
    const r = out.getChannelData(1);
    const both = new Float32Array(l.length * 2);
    for (let i = 0; i < l.length; i++) {
      both[2 * i] = l[i];
      both[2 * i + 1] = r[i];
    }
    let str = '';
    const u8 = new Uint8Array(both.buffer);
    for (let i = 0; i < u8.length; i += 0x8000) str += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return { data: btoa(str), made, clips: s.log.filter((e) => e.call === 'clip') };
  }, [plays.map((p) => ({ seed: p.seed, wind: p.wind, tap: p.tap, last: p.last, clip: p.clip, hunt: p.hunt })), seconds]);
  writeFileSync(join(dir, 'audio.f32'), Buffer.from(audio.data, 'base64'));
  for (const [i, m] of audio.made.entries()) console.log(`scare ${i + 1} sound plan: take ${m.take} ${m.semis.toFixed(2)} st, ${m.tears} tears, same as the picture's: ${m.same}`);
  // in sync? the picture's first 'in' frame and last 'out' frame against the sound's clip
  let base = 0;
  for (const [i, p] of plays.entries()) {
    const inAt = p.frames.indexOf('in');
    const outAt = p.frames.lastIndexOf('out');
    const pictureIn = base + inAt;
    const pictureGone = base + outAt + 1;
    const c = audio.clips[i];
    const soundIn = c ? c.t * 60 : null;
    const soundCut = c ? (c.t + p.clip.outEnd / 60) * 60 : null;
    console.log(`scare ${i + 1}: picture IN at frame ${pictureIn}, sound's clip at ${soundIn?.toFixed(2)} (${(soundIn - pictureIn).toFixed(2)} frames); picture gone at ${pictureGone}, sound cut at ${soundCut?.toFixed(2)} (${(soundCut - pictureGone).toFixed(2)} frames); peak ${c?.peak?.toFixed(3)}`);
    base += p.frames.length;
  }
} finally {
  await browser.close();
  server.kill();
}
const PY = 'assets-src/proof/pack-tmp/venv-audio/bin/python';
const tp = execFileSync(PY, ['-c', `
import numpy as np
from scipy.signal import resample_poly
a = np.fromfile(${JSON.stringify(join(dir, 'audio.f32'))}, dtype=np.float32).reshape(-1, 2)
tp = max(float(np.abs(resample_poly(a[:, c], 4, 1)).max()) for c in range(2))
print(f'{20*np.log10(max(tp,1e-12)):.2f} {20*np.log10(max(float(np.abs(a).max()),1e-12)):.2f}')
`]).toString().trim().split(' ');
console.log(`film audio: true peak ${tp[0]} dBTP, sample peak ${tp[1]} dBFS`);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', join(dir, '%05d.jpg'), '-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', join(dir, 'audio.f32'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-r', '60', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', `${OUT}.tmp.mp4`]);
renameSync(`${OUT}.tmp.mp4`, OUT);
console.log(`${OUT}: ${n} frames, ${seconds.toFixed(2)} s`);
console.log(errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 3))}` : 'no page errors');
