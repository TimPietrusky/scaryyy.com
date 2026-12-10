// The proof's sound, generated once with fal and kept in assets-src/proof/sound/ (cached: a file that exists is
// not made again). scripts/proof/05-pack.mjs trims, levels and re-encodes them into proof/audio/.
//   node scripts/proof/00-sound.mjs [name]
// Models (looked up in fal's model list on 2026-12-06): ElevenLabs Sound Effects v3 for every effect and
// ambience (it can make a sound that loops), ElevenLabs Music v2.5 for the one music bed.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';
const out = 'assets-src/proof/sound';
mkdirSync(out, { recursive: true });
const only = process.argv[2];
// name: [seconds, loops, how closely to keep to the words, the words]
const EFFECTS = {
  room: [22, true, 0.4, 'Room tone inside a quiet suburban house at night: very soft still air, a faint low electrical hum, a clock ticking faintly in another room, an occasional tiny creak of timber. No voices, no music, no traffic.'],
  tv: [22, true, 0.45, 'The muffled sound of a television playing an old black-and-white film at low volume, heard from across a living room: indistinct mumbled dialogue between a man and a woman, unintelligible, with a faint old orchestral underscore. Soft, warm, small speaker. No recognisable words, no recognisable tune.'],
  click: [0.6, false, 0.6, 'One single dry click of a floor lamp switch, close microphone, no reverb.'],
  tick: [3.5, false, 0.5, 'An incandescent light bulb cooling just after being switched off: four or five tiny, quiet, irregular metallic ticks, far apart. Very quiet, close microphone, nothing else.'],
  sting: [6, false, 0.45, 'A low, cold horror sting for a ghost appearing: a deep sub-bass swell with an icy, glassy high shimmer over it, swelling for one second and dying away slowly. No melody, no drums, no voice.'],
  breath: [3, false, 0.5, 'A slow, cold, whispery exhale of a woman close to the microphone, breathy and eerie, with a slight shiver at the end. No words.'],
  gasp: [1.5, false, 0.6, 'A man gives one sharp, sudden, startled intake of breath, a frightened gasp. Close, dry, no words.'],
  couch: [2.5, false, 0.5, 'An old fabric couch creaks, its springs shift and its cushions rustle as a man gets up from it in a hurry.'],
  steps: [3.5, false, 0.55, 'A man hurries away across a wooden floor indoors in soft slippers: eight quick, soft footsteps on creaky floorboards, getting a little further away.'],
  press: [0.5, false, 0.6, 'One soft, short, muted wooden tap, like a felt mallet on a small wood block. Gentle, warm, dry.'],
  static: [1.2, false, 0.5, 'An old television picture rolls and buzzes for a moment: a short burst of analogue static and a low vertical-hold buzz, then it recovers.'],
};
for (const [name, [seconds, loop, influence, text]] of Object.entries(EFFECTS)) {
  const file = `${out}/${name}.mp3`;
  if (existsSync(file) || (only && only !== name)) continue;
  // (fal's list gave no price for v3; v2 is listed at 0.2 cents a second, which is what is noted.)
  const res = await run('elevenlabs/sound-effects/v3', { text, duration_seconds: seconds, loop, prompt_influence: influence, output_format: 'mp3_44100_128' }, { note: `sound: ${name}, ${seconds} s${loop ? ', looping' : ''}`, cost: seconds * 0.002 });
  writeFileSync(file, await get(res.audio.url));
  console.log('wrote', file);
}
if (!existsSync(`${out}/music.mp3`) && (!only || only === 'music')) {
  const prompt = 'A very quiet, sparse, slow ambient score for a ghost story set in an ordinary house at night. A few soft felt-piano notes, far apart, over a low, warm, sustained string pad; long silences; close, dark room reverb. Minor key, tender and uneasy. No drums, no percussion, no vocals, nothing that builds.';
  const res = await run('elevenlabs/music/v2.5', { prompt, music_length_ms: 48000, force_instrumental: true, output_format: 'mp3_44100_128' }, { note: 'music bed, 48 s (billed as one minute)', cost: 0.6 });
  writeFileSync(`${out}/music.mp3`, await get(res.audio.url));
  console.log('wrote', `${out}/music.mp3`);
}
