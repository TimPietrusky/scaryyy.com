// Jo's voice when he is frightened (Tim: "why is he not screaming? where are the human sounds?"). Raw takes
// into assets-src/proof/sound/, cached like 00-sound.mjs: a file that exists is not made again.
//   node scripts/proof/14b-jo-voice.mjs [name]
import { existsSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';
const out = 'assets-src/proof/sound';
const only = process.argv[2];
// name: [seconds, how closely to keep to the words, the words]
const VOICE = {
  jo_scream: [2.6, 0.6, 'A grown man screams in sheer terror: one long, raw, full-throated, cracking scream of fright from the chest, as if he has just seen a ghost standing in his living room. Close microphone, dry small room, no words, no music, no other sound.'],
  jo_scream_b: [2.2, 0.6, 'A man in his thirties shrieks in panic, a loud, high, breaking scream of pure fear that ends in a gasp for air. Close, dry, indoors. No words, no music.'],
  jo_yelp: [1.0, 0.65, 'A man gives one short, sharp, startled shout of fright, a loud "aah!", cut off at once. Close, dry, no words, nothing else.'],
  jo_panic: [4.0, 0.5, 'A terrified man scrambling away indoors: fast, shaky, panicked breathing with small frightened whimpers and one choked moan. Close microphone, dry room. No words, no music, no footsteps.'],
  jo_whimper: [2.0, 0.55, 'A frightened man lets out a low, trembling, drawn-out whimper of dread through closed lips, then a shaky breath in. Close, dry, quiet. No words.'],
};
for (const [name, [seconds, influence, text]] of Object.entries(VOICE)) {
  const file = `${out}/${name}.mp3`;
  if (existsSync(file) || (only && only !== name)) continue;
  const res = await run('elevenlabs/sound-effects/v3', { text, duration_seconds: seconds, loop: false, prompt_influence: influence, output_format: 'mp3_44100_128' }, { note: `Jo's voice: ${name}, ${seconds} s`, cost: seconds * 0.002 });
  writeFileSync(file, await get(res.audio.url));
  console.log('wrote', file);
}
