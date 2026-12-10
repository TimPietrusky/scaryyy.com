// The television's sound: one piece exactly as long as the programme, cut to its shots, heard as a cartoon from a
// small speaker across a room. proof/tv.js plays it in step with the picture.
//
//   node scripts/proof/tv/sound.mjs            the effects (fal, a few cents, cached), then the mix
//   node scripts/proof/tv/sound.mjs mix        only the mix, from what is there
//
// What it is made of:
//   the voices   assets-src/proof/sound/tv_voices.mp3 (scripts/proof/14-sounds.mjs: 22 s of gabble with no words).
//                Whoever talks in a shot gets a piece of it at their own pitch: Pip high and quick, Moth lower
//                with a robot's flutter, Mama Volt low and loud. Under the other shots it is a murmur.
//   the music    assets-src/proof/sound/tv_music.mp3 (17 s of cheap synthesizer), in sections: easy at the cart,
//                up for the ride, quicker and louder for the chase, down at the tower, gone for the joke, back
//                for the end, out before the programme comes round.
//   the effects  seven short ones made for it (below), set on the shots they belong to: a horn in the jam, a
//                falling whistle for the dive, wings when the bowl is stolen, a doorbell, a zap for the
//                lightning, a slurp, and a sad trombone on the joke. Two thumps are made here with ffmpeg.
// and writes assets-src/proof/tv/sound/programme.mp3 and proof/assets/tv/sound.js (the same, as base64 in a
// module: so it plays where the page may fetch nothing).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const OUT = 'assets-src/proof/tv/sound';
const OLD = 'assets-src/proof/sound';
mkdirSync(OUT, { recursive: true });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const show = (await import('../../../proof/assets/tv/show.js')).default;
const shot = (n) => show.shots.find((s) => s.n === n);

// ------------------------------------------------------------------ the effects (generated once)
// name: [seconds, how closely to keep to the words, the words]
const EFFECTS = {
  horn: [1.2, 0.6, 'A small squeaky rubber-bulb toy horn honks twice, comic. Close, dry.'],
  whistle: [2.0, 0.6, 'A cartoon slide whistle sliding all the way down, something falling, ending in a small boing. Close, dry.'],
  wings: [2.4, 0.5, 'A flock of pigeons takes off suddenly: a burst of flapping wings and a few startled coos. Close, dry.'],
  doorbell: [1.5, 0.6, 'A cheerful two-note ding-dong doorbell. Close, dry.'],
  zap: [1.5, 0.6, 'A cartoon electric zap: two quick crackling bolts of electricity and a sizzle. Close, dry.'],
  slurp: [2.0, 0.6, 'Someone slurps noodles loudly and happily, then a satisfied "aah". Close, dry. No words.'],
  trombone: [3.0, 0.6, 'The comic "sad trombone" of a cartoon: four slow descending wah-wah notes on a muted trombone, a failure sting. Close, dry.'],
};
if (process.argv[2] !== 'mix') {
  const { get, run: fal } = await import('../fal.mjs');
  for (const [name, [seconds, influence, text]] of Object.entries(EFFECTS)) {
    const file = `${OUT}/${name}.mp3`;
    if (existsSync(file)) continue;
    try {
      const res = await fal('elevenlabs/sound-effects/v3', { text, duration_seconds: seconds, prompt_influence: influence, output_format: 'mp3_44100_128' }, { note: `television programme, sound: ${name}, ${seconds} s`, cost: seconds * 0.002 });
      writeFileSync(file, await get(res.audio.url));
      console.log('wrote', file);
    } catch (e) {
      console.log(name, 'failed:', String(e.message || e).slice(0, 200));
    }
  }
}

// ------------------------------------------------------------------ the mix
// Every piece is one input to ffmpeg: a file, from a place in it, for a while, through its own filters, set down
// at a moment of the programme. `loop`: the file goes round for as long as is asked.
const pieces = [];
const piece = (file, { from = 0, seconds, at, gain = 1, filters = [], loop = false, fade = 0.04 }) => {
  if (!existsSync(file)) return console.log('(missing, left out:', file, ')');
  pieces.push({ file, from, seconds, at, gain, filters, loop, fade });
};
const VOICES = `${OLD}/tv_voices.mp3`;
const MUSIC = `${OLD}/tv_music.mp3`;
// (The gabble as it was made is very quiet, the music nearly full: both to one loudness first.)
const level = (src, name, target) => {
  const out = `${OUT}/${name}.wav`;
  if (!existsSync(out)) run('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-af', `loudnorm=I=${target}:TP=-2:LRA=7`, '-ac', '1', '-ar', '44100', out]);
  return out;
};
const voices = level(VOICES, 'voices_level', -18);
const music = level(MUSIC, 'music_level', -20);

// Who talks how: pitch (and speed with it), and what else.
const pitch = (k) => [`asetrate=${Math.round(44100 * k)}`, 'aresample=44100'];
const WHO = {
  pip: { filters: [...pitch(1.24)], gain: 1.0 },
  moth: { filters: [...pitch(0.9), 'tremolo=f=34:d=0.75'], gain: 1.05 },
  mama: { filters: [...pitch(0.76), 'bass=g=4'], gain: 1.3 },
};
// the murmur under everything: the gabble, far back
piece(voices, { seconds: show.seconds, at: 0, gain: 0.1, loop: true, fade: 0.5 });
// whoever talks
let turn = 0;
for (const s of show.shots) {
  if (!s.talks) continue;
  const who = WHO[s.talks];
  // (each from another place in the gabble; a pitched piece runs out sooner or later than it was cut)
  const from = (turn++ * 3.7 + 1.1) % 18;
  piece(voices, { from, seconds: s.seconds - 0.2, at: s.at + 0.08, gain: who.gain, filters: who.filters });
}
// the two-shots and reactions where nobody's mouth is drawn open but somebody would be heard
for (const [n, who, gain] of [[1, 'mama', 0.5], [5, 'moth', 0.45], [18, 'moth', 0.5], [26, 'pip', 0.5], [33, 'pip', 0.6], [37, 'pip', 0.5], [39, 'mama', 0.8]]) {
  const s = shot(n);
  piece(voices, { from: (turn++ * 3.7 + 1.1) % 18, seconds: Math.min(1.3, s.seconds - 0.5), at: s.at + 0.35, gain: WHO[who].gain * gain, filters: WHO[who].filters });
}

// the music, in sections: [first shot, last shot, gain, tempo]
const joke = shot(42);
for (const [a, b, gain, tempo] of [[1, 6, 0.5, 1], [7, 20, 0.62, 1], [21, 35, 0.85, 1.13], [36, 41, 0.45, 0.94], [44, 48, 0.6, 1]]) {
  const at = shot(a).at;
  const end = shot(b).at + shot(b).seconds;
  // (the last section is out a moment before the programme comes round: the first shot starts in the quiet)
  const seconds = b === 48 ? end - at - 0.35 : end - at;
  piece(music, { seconds, at, gain, loop: true, fade: b === 48 ? 1.2 : 0.3, filters: tempo === 1 ? [] : [`atempo=${tempo}`] });
}
void joke;

// the effects
const fx = (name, n, after, gain, extra = {}) => piece(`${OUT}/${name}.mp3`, { seconds: EFFECTS[name][0], at: shot(n).at + after, gain, filters: ['silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.01'], ...extra });
fx('horn', 11, 0.25, 0.8);
fx('whistle', 15, 0.1, 0.75);
fx('wings', 19, 0.9, 0.35);
fx('wings', 21, 0.05, 0.85);
fx('wings', 31, 0.5, 0.6);
fx('whistle', 32, 0.0, 0.55);
fx('doorbell', 38, 0.55, 0.9);
fx('zap', 45, 0.15, 1.0);
fx('slurp', 46, 0.1, 0.9);
// the joke: the dial is cold (nothing but a tick), she says one word, and the trombone answers over Pip sinking
fx('trombone', 43, 1.35, 1.1);

// Two thumps, made here: the sock landing on Pip, the bowl caught.
const thump = `${OUT}/thump.wav`;
if (!existsSync(thump)) run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', "aevalsrc='0.9*sin(2*PI*(95-260*t)*t)*exp(-t*16)':s=44100:d=0.4", '-ac', '1', thump]);
piece(thump, { seconds: 0.4, at: shot(17).at + 0.02, gain: 1.2, fade: 0.005 });
piece(thump, { seconds: 0.4, at: shot(33).at + 0.3, gain: 1.0, fade: 0.005 });
// A small tick as each dial comes up (the thermometer on the lid).
const tick = `${OUT}/tick.wav`;
if (!existsSync(tick)) run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', "aevalsrc='0.7*sin(2*PI*1750*t)*exp(-t*38)':s=44100:d=0.2", '-ac', '1', tick]);
for (const n of [3, 13, 35, 42]) piece(tick, { seconds: 0.2, at: shot(n).at + 0.25, gain: n === 42 ? 1.0 : 0.6, fade: 0.003 });

// One ffmpeg: every piece cut, filtered, faded at both ends, set down at its moment; all added up; then the
// speaker and the room.
const args = ['-y', '-loglevel', 'error'];
const chains = [];
pieces.forEach((p, i) => {
  if (p.loop) args.push('-stream_loop', '-1');
  args.push('-ss', String(p.from), '-i', p.file);
  const f = [`atrim=0:${p.seconds.toFixed(3)}`, 'asetpts=PTS-STARTPTS', ...p.filters, 'aformat=sample_rates=44100:channel_layouts=mono'];
  // (cut again after the filters: a pitched or re-timed piece is not as long as it was)
  f.push(`atrim=0:${p.seconds.toFixed(3)}`, `afade=t=in:d=${p.fade}`, `areverse`, `afade=t=in:d=${Math.max(p.fade, 0.06)}`, 'areverse', `volume=${p.gain}`, `adelay=${Math.round(p.at * 1000)}:all=1`);
  chains.push(`[${i}:a]${f.join(',')}[p${i}]`);
});
// The speaker of a small set (no bottom, not much top, pushed hard), the room it is heard across (a short
// slap off the walls), and one level for the whole programme.
const SPEAKER = ['highpass=f=260', 'lowpass=f=3600', 'acompressor=threshold=-22dB:ratio=3.5:attack=8:release=160:makeup=3', 'aecho=0.8:0.55:19|43:0.24|0.13', 'highpass=f=180'];
const total = show.seconds.toFixed(3);
chains.push(`${pieces.map((_, i) => `[p${i}]`).join('')}amix=inputs=${pieces.length}:normalize=0:duration=longest,apad,atrim=0:${total},${SPEAKER.join(',')},loudnorm=I=-21:TP=-2.5:LRA=9,atrim=0:${total},afade=t=in:d=0.03,afade=t=out:st=${(show.seconds - 0.2).toFixed(3)}:d=0.2[out]`);
const wav = `${OUT}/programme.wav`;
run('ffmpeg', [...args, '-filter_complex', chains.join(';'), '-map', '[out]', '-ac', '1', '-ar', '44100', wav]);
const mp3 = `${OUT}/programme.mp3`;
run('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-ac', '1', '-ar', '22050', '-c:a', 'libmp3lame', '-b:a', '40k', mp3]);
const seconds = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]).toString());
const b64 = readFileSync(mp3).toString('base64');
mkdirSync('proof/assets/tv', { recursive: true });
writeFileSync('proof/assets/tv/sound.js', `// Written by scripts/proof/tv/sound.mjs: do not edit. The programme's sound, an mp3 as base64 (a module, so that\n// it arrives where the page may fetch nothing). proof/tv.js plays it in step with the picture.\nexport default ${JSON.stringify({ seconds: show.seconds, mp3: b64 })};\n`);
// (to look at, since nobody here can listen: the whole piece as a picture, time across, pitch up)
run('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-lavfi', 'showspectrumpic=s=2192x360:legend=0:scale=log:fscale=lin:stop=5000', `${OUT}/programme.png`]);
console.log(`${pieces.length} pieces; ${seconds.toFixed(2)} s (the programme: ${show.seconds} s); mp3 ${(statSync(mp3).size / 1024).toFixed(0)} KB, sound.js ${(statSync('proof/assets/tv/sound.js').size / 1024).toFixed(0)} KB`);
