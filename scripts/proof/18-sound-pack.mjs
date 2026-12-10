// Step 18 of the proof: every sound the page plays, packed. One place for all of them (the first sounds of
// 00-sound.mjs, the live round's of 14-sounds.mjs, Jo's frightened voice of 14b-jo-voice.mjs).
//
//   node scripts/proof/18-sound-pack.mjs
//
// From assets-src/proof/sound/*.mp3: each trimmed, levelled and re-encoded small (kept beside the sources, in
// assets-src/proof/pack-tmp/audio/), then written as base64 into two modules of the page:
//
//   proof/assets/audio/fx.js     every one-shot: the tap to begin waits for it
//   proof/assets/audio/beds.js   the two long beds (the room, the music): asked for after it, and started when
//                                they have come; nothing waits for them
//
// Modules, because a page may be hosted where it may fetch nothing (connect-src 'none'): a script from beside
// the page still loads there, and an mp3 asked for with fetch() does not. base64 costs a third more than the
// bytes it carries. (The television's sound is its own module, scripts/proof/tv/sound.mjs. The jump scare's
// scream, made by scripts/jumpscare/, is taken into fx.js as it is.)
//
// Needs `ffmpeg` and `ffprobe` on the PATH.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';

const SRC = 'assets-src/proof/sound';
const TMP = 'assets-src/proof/pack-tmp/audio';
const OUT = 'proof/assets/audio';
for (const d of [TMP, OUT]) mkdirSync(d, { recursive: true });
const ff = (args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-nostats', ...args], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });

// ---- the first sounds: all brought to one loudness (-20 LUFS), then set by the numbers here; a short fade in.
// name: [seconds kept (0: all of it), level in dB, kbit/s, mono]
const FIRST = {
  room: [0, -3, 64, false],
  music: [0, -4, 96, false],
  click: [0.5, 0, 64, true],
  tick: [0, -4, 64, true],
  sting: [0, 0, 96, false],
  breath: [0, -3, 64, true],
  gasp: [0, -1, 64, true],
  couch: [0, -3, 64, true],
  steps: [0, -3, 64, true],
  press: [0.4, -2, 64, true],
  static: [1.0, -4, 64, true],
};
const BEDS = ['room', 'music'];
// ---- the live round's: the silence before each cut off, -18 LUFS, mono.
// name: [level in dB, kbit/s]
const ROUND = { hm: [0, 64], sigh: [0, 64], grunt: [0, 64], rage: [0, 64], couch_sit: [0, 64], step_a: [0, 48], step_b: [0, 48], step_c: [0, 48], kick: [0, 64], crash: [0, 64], bulb: [0, 64] };
// ---- Jo's frightened voice. Not through the loudness filter (on two seconds of one held scream it pumps): the
// silence at both ends cut off, a fade at each end, and then one plain gain that puts its highest peak where the
// number says. The screams are the loudest files there are: sound.js plays them at full.
// name: [peak in dBFS, kbit/s, fade in (s), squeeze (the quiet breaths of the panic brought up toward its moans)]
const VOICE = {
  jo_scream: [-1, 80, 0.03, false],
  jo_scream_b: [-1, 80, 0.008, false],
  jo_yelp: [-1, 72, 0.004, false],
  jo_panic: [-2, 64, 0.02, true],
};

const packed = {};
const out = (name) => `${TMP}/${name}.mp3`;
for (const [name, [keep, gain, rate, mono]] of Object.entries(FIRST)) {
  const filters = ['loudnorm=I=-20:TP=-2:LRA=11', `volume=${gain}dB`];
  // (the gasp starts at once: Jo's scream comes straight out of it, and a tenth of a second of nothing first is late)
  if (name === 'gasp') filters.unshift('silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.01');
  if (!BEDS.includes(name)) filters.push('afade=t=in:d=0.005');
  ff(['-loglevel', 'error', '-i', `${SRC}/${name}.mp3`, ...(keep ? ['-t', String(keep)] : []), '-af', filters.join(','), '-ac', mono ? '1' : '2', '-ar', '44100', '-b:a', `${rate}k`, out(name)]);
  packed[name] = out(name);
}
for (const [name, [gain, rate]] of Object.entries(ROUND)) {
  const filters = ['silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.01', 'loudnorm=I=-18:TP=-2'];
  if (gain) filters.push(`volume=${gain}dB`);
  ff(['-loglevel', 'error', '-i', `${SRC}/${name}.mp3`, '-af', filters.join(','), '-ac', '1', '-ar', '44100', '-b:a', `${rate}k`, out(name)]);
  packed[name] = out(name);
}
const measure = (file) => {
  const r = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${file}" -af volumedetect -f null - 2>&1`], { encoding: 'utf8' });
  return { peak: Number(r.match(/max_volume: (-?[\d.]+)/)[1]), mean: Number(r.match(/mean_volume: (-?[\d.]+)/)[1]) };
};
const seconds = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }));
for (const [name, [peak, rate, fadeIn, squeeze]] of Object.entries(VOICE)) {
  // 1: the ends cut, the breaths brought up, as a wave file
  const cut = 'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.004';
  const first = [cut, 'areverse', cut, 'areverse'];
  if (squeeze) first.push('acompressor=threshold=-26dB:ratio=2:attack=4:release=90:knee=6');
  const wav = `${TMP}/${name}.wav`;
  ff(['-loglevel', 'error', '-i', `${SRC}/${name}.mp3`, '-af', first.join(','), '-ac', '1', '-ar', '44100', wav]);
  // 2: its fades, and the one gain
  const len = seconds(wav);
  const up = peak - measure(wav).peak;
  const filters = [`afade=t=in:d=${fadeIn}`, `afade=t=out:st=${(len - 0.05).toFixed(3)}:d=0.05`, `volume=${up.toFixed(2)}dB`];
  ff(['-loglevel', 'error', '-i', wav, '-af', filters.join(','), '-ac', '1', '-ar', '44100', '-b:a', `${rate}k`, out(name)]);
  packed[name] = out(name);
}

// ---- the jump scare's scream (scripts/jumpscare/ makes it, proof/assets/scare/scream.mp3): as it is, not encoded
// again. sound.js plays it at full, past the page's own level, as scare.js's <audio> element did; that element
// needs a server that answers byte ranges to play a second time in WebKit, and a module needs nothing.
packed.scare = 'proof/assets/scare/scream.mp3';

// ---- the screams as they are heard where she is (PLAN.md queue item 4): her scream and Jo's two, each in the
// living room's short echo (`_room`) and muffled from out before the room (`_far`), made offline by
// scripts/proof/24-scream-bake.py (Pedalboard; librosa finds where each begins: `ONSET` in fx.js, by which
// sound.js lands a scream on the hit). It needs its own Python (assets-src/proof/pack-tmp/venv-audio: uv venv
// --python 3.12, then uv pip install pedalboard librosa soundfile); without it the page plays the screams as they are.
const PY = 'assets-src/proof/pack-tmp/venv-audio/bin/python';
let onsets = null;
if (existsSync(PY)) {
  execFileSync(PY, ['scripts/proof/24-scream-bake.py', TMP, packed.scare], { stdio: ['ignore', 'inherit', 'inherit'] });
  for (const name of ['scare_room', 'scare_far', 'jo_scream_room', 'jo_scream_far', 'jo_scream_b_room', 'jo_scream_b_far']) packed[name] = out(name);
  onsets = JSON.parse(readFileSync(`${TMP}/onsets.json`, 'utf8'));
  // (and the scare's stinger and its small sounds, made from nothing: scripts/proof/25-stinger-bake.py)
  execFileSync(PY, ['scripts/proof/25-stinger-bake.py', TMP], { stdio: ['ignore', 'inherit', 'inherit'] });
  const stingers = JSON.parse(readFileSync(`${TMP}/stingers.json`, 'utf8'));
  for (const [name, s] of Object.entries(stingers)) {
    packed[name] = out(name);
    onsets[name] = s.onset;
  }
} else console.warn(`no ${PY}: the screams are packed without their rooms (see scripts/proof/24-scream-bake.py)`);

// ---- the two modules (each written beside its place and then moved into it: a half-written one is never there)
const write = (file, names, what, more = '') => {
  const body = Object.fromEntries(names.map((n) => [n, readFileSync(packed[n]).toString('base64')]));
  const text = `// Written by scripts/proof/18-sound-pack.mjs: do not edit. ${what}\n// Each is an mp3 as base64 (a module, so that it arrives where the page may fetch nothing). proof/sound.js plays them.\nexport default ${JSON.stringify(body)};\n${more}`;
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
  return text.length;
};
const fx = Object.keys(packed).filter((n) => !BEDS.includes(n));
const onsetLine = onsets ? `// Where each scream begins, seconds into it as decoded (librosa, scripts/proof/24-scream-bake.py).\nexport const ONSET = ${JSON.stringify(onsets)};\n` : '';
// (and each one's true length, as a decoder that honours the mp3's gapless header gives it (ffmpeg, Chrome): WebKit
// does not always, and a sound decoded longer than this has the encoder's lead-in still before it; sound.js `lag`)
const length = Object.fromEntries(fx.map((n) => [n, Math.round((execFileSync('ffmpeg', ['-v', 'error', '-i', packed[n], '-f', 's16le', '-ac', '1', '-ar', '44100', '-'], { maxBuffer: 1 << 26 }).length / 2 / 44100) * 1e5) / 1e5]));
const lengthLine = `// How long each is, in seconds, decoded without the encoder's lead-in and tail.\nexport const LENGTH = ${JSON.stringify(length)};\n`;
const sizes = { fx: write(`${OUT}/fx.js`, fx, 'Every one-shot sound of the page.', onsetLine + lengthLine), beds: write(`${OUT}/beds.js`, BEDS, 'The two long beds: the room, the music.') };

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const raw = (names) => names.reduce((n, name) => n + statSync(packed[name]).size, 0);
console.log('name          seconds   peak dB   mean dB    bytes');
for (const name of Object.keys(packed)) {
  const m = measure(packed[name]);
  console.log(`${name.padEnd(13)} ${seconds(packed[name]).toFixed(2).padStart(7)} ${m.peak.toFixed(1).padStart(9)} ${m.mean.toFixed(1).padStart(9)} ${String(statSync(packed[name]).size).padStart(8)}`);
}
console.log(`fx.js   ${fx.length} sounds, ${kb(sizes.fx)} (the mp3s in it: ${kb(raw(fx))})`);
console.log(`beds.js ${BEDS.length} sounds, ${kb(sizes.beds)} (the mp3s in it: ${kb(raw(BEDS))})`);
if (!existsSync(`${OUT}/fx.js`) || !existsSync(`${OUT}/beds.js`)) process.exitCode = 1;
