// A 30 s demo of the Voice pad over the room, rendered with ffmpeg: docs/proof/voice/demo.wav.
//   node scripts/proof/28-voice-demo.mjs
// The beds at the page's own gains (sound.js BEDS: room 0.5, music 0.2; the television tv.js LOUD 0.3 through its
// 2.4 kHz low-pass; all under the master 0.8). Six taps of the pad, each varied as PLAN.md has the page do it: a
// take not among the last three, pitch ±1.5 semitones (as playbackRate: it changes speed too), pan ±0.8 (equal
// power), and a distance (near: the _room take; mid: _room 4 dB down and 6 kHz low-passed; far: the _far take).
// Jo answers by the ladder in PLAN.md: 1st he mutes the television; 2nd "Hello?"; 3rd "Mara?"; then shaken
// ("Okay. Okay.", "…no. No no no no."), and the last he bolts. Seeded: the same file every time.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const S = process.env.SCRATCH ?? 'assets-src/proof/voice';
const B = 'assets-src/proof/voice/baked';
const BEDS = 'assets-src/proof/pack-tmp/audio';
const OUT = 'docs/proof/voice/demo.wav';
mkdirSync('docs/proof/voice', { recursive: true });
let seed = 20261210;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const MASTER = 0.8;
const HER_GAIN = 0.85;
const JO_GAIN = 0.6;
// (her takes, by name; the demo draws from all of them)
const HER = ['jo', 'jo_long', 'jo_rev', 'turn', 'never', 'never_rev', 'sit', 'dont', 'dont_dbl', 'cold', 'shh', 'laugh', 'inhale', 'hum', 'hum_broken'];
// [tap time, forced take or null, distance or null, Jo's answer [take, seconds after her take has ended] or 'mute']
const TAPS = [
  [1.0, 'jo', 'near', 'mute'],
  [5.4, null, null, ['hello', 0.5]],
  [9.8, 'hum', 'mid', ['mara', 0.45]],
  [15.2, null, null, ['okay', 0.5]],
  [20.0, null, null, ['no', 0.35]],
  [24.6, 'inhale', 'near', ['bolt', 0.12]],
];
const inputs = [];
const graph = [];
const mixes = [];
const add = (file) => (inputs.push('-i', file), inputs.length / 2 - 1);
// ---- the beds (30 s, from a little way in; a fade at each end)
const room = add(`${BEDS}/room.mp3`);
const music = add(`${BEDS}/music.mp3`);
const tv = add(`${S}/tv.mp3`);
// (the room bed is 22 s: it loops, each pass faded into the next over 1.5 s, as sound.js `bed` does; it is the
// mix's first input and sets its length, so nothing that ends sooner can end the mix)
graph.push(`[${room}:a]aresample=44100,aformat=channel_layouts=stereo,asplit[r1][r2];[r2]atrim=0:10,asetpts=N/SR/TB[r2b];[r1][r2b]acrossfade=d=1.5:c1=tri:c2=tri,atrim=0:30,asetpts=N/SR/TB,volume=${0.5 * MASTER}[room]`);
graph.push(`[${music}:a]atrim=8:38,asetpts=N/SR/TB,aresample=44100,aformat=channel_layouts=stereo,volume=${0.2 * MASTER}[music]`);
// the television: muted by Jo 0.7 s after the first tap (down 24 dB over 0.25 s), back up at the bolt? no: he leaves it
const secs = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }));
const muteAt = TAPS[0][0] + secs(`${B}/her_jo_room.mp3`) + 0.25;
graph.push(`[${tv}:a]atrim=20:50,asetpts=N/SR/TB,aresample=44100,aformat=channel_layouts=stereo,lowpass=f=2400,volume=${0.3 * MASTER},volume='if(lt(t,${muteAt}),1,max(0.063,1-(t-${muteAt})/0.25*0.937))':eval=frame[tv]`);
mixes.push('[room]', '[music]', '[tv]');
const log = [];
const last = [];
TAPS.forEach(([t, force, dist, jo], i) => {
  let take = force ?? pick(HER.filter((h) => !last.includes(h)));
  last.push(take);
  if (last.length > 3) last.shift();
  const d = dist ?? pick(['near', 'near', 'mid', 'far']);
  const semis = (rnd() * 2 - 1) * 1.5;
  const pan = (rnd() * 2 - 1) * 0.8;
  const file = `${B}/her_${take}_${d === 'far' ? 'far' : 'room'}.mp3`;
  const k = add(file);
  const rate = Math.pow(2, semis / 12);
  const a = (pan + 1) * Math.PI / 4;
  const gain = HER_GAIN * MASTER * (d === 'mid' ? Math.pow(10, -4 / 20) : 1);
  const lp = d === 'mid' ? ',lowpass=f=6000' : '';
  graph.push(`[${k}:a]aresample=44100,asetrate=${(44100 * rate).toFixed(1)},aresample=44100${lp},volume=${gain.toFixed(4)},pan=stereo|c0=${Math.cos(a).toFixed(4)}*c0|c1=${Math.sin(a).toFixed(4)}*c0,adelay=${Math.round(t * 1000)}:all=1[h${i}]`);
  mixes.push(`[h${i}]`);
  log.push({ tap: i + 1, t, take: `her_${take}_${d === 'far' ? 'far' : 'room'}`, distance: d, semitones: +semis.toFixed(2), pan: +pan.toFixed(2) });
  if (Array.isArray(jo)) {
    const [line, after] = jo;
    const j = add(`${B}/jo_${line}_room.mp3`);
    const jt = t + secs(file) / rate + after;
    // (Jo is across the room, left of centre as the camera sees the couch)
    const ja = (-0.35 + 1) * Math.PI / 4;
    const g = (line === 'bolt' ? 0.75 : JO_GAIN) * MASTER;
    graph.push(`[${j}:a]aresample=44100,volume=${g.toFixed(4)},pan=stereo|c0=${Math.cos(ja).toFixed(4)}*c0|c1=${Math.sin(ja).toFixed(4)}*c0,adelay=${Math.round(jt * 1000)}:all=1[j${i}]`);
    mixes.push(`[j${i}]`);
    log.push({ jo: `jo_${line}_room`, t: +jt.toFixed(2) });
  } else log.push({ jo: 'mutes the television', t: muteAt });
});
graph.push(`${mixes.join('')}amix=inputs=${mixes.length}:normalize=0:duration=first,atrim=0:30,afade=t=in:d=0.4,afade=t=out:st=28.8:d=1.2[out]`);
execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', graph.join(';'), '-map', '[out]', '-ar', '44100', '-c:a', 'pcm_s16le', OUT]);
writeFileSync('docs/proof/voice/demo.json', JSON.stringify(log, null, 1));
for (const l of log) console.log(JSON.stringify(l));
