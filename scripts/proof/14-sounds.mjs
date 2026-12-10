// Step 14 of the proof: the sounds of the live round, generated once with fal and kept in assets-src/proof/sound/
// (cached: a file that exists is not made again). scripts/proof/10-live-pack.mjs trims and re-encodes them.
//   node scripts/proof/14-sounds.mjs [name]
// Jo's breath when the lamp goes out on him again, his steps, the couch as he sits back down, the kick, the lamp
// going over, the bulb; and what the television now plays (a cartoon, heard from across the room).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';
const out = 'assets-src/proof/sound';
mkdirSync(out, { recursive: true });
const only = process.argv[2];
// name: [seconds, loops, how closely to keep to the words, the words]
const EFFECTS = {
  hm: [1.0, false, 0.6, 'A man makes one short, quiet, puzzled "hm?" with his mouth closed, a questioning hum rising at the end. Close, dry. No words.'],
  sigh: [1.8, false, 0.6, 'A man gives one annoyed sigh out through his nose, exasperated and tired. Close, dry. No words.'],
  grunt: [1.0, false, 0.6, 'A man gives one short, sharp, angry grunt through clenched teeth, losing his patience. Close, dry. No words.'],
  rage: [1.4, false, 0.6, 'A man lets out one furious, strained shout of effort, "rraah", as he kicks something hard. Close, dry. No words.'],
  couch_sit: [1.6, false, 0.5, 'A man drops himself back down onto an old fabric couch: one soft heavy thump of cushions and a creak of springs.'],
  step_a: [0.5, false, 0.6, 'One single soft footstep of a man in socks on a wooden floorboard. Close, dry, quiet.'],
  step_b: [0.5, false, 0.6, 'One single soft footstep on a slightly creaky wooden floorboard, a man in socks. Close, dry, quiet.'],
  step_c: [0.5, false, 0.6, 'One single heavier footstep of a man in socks stamping across a wooden floor. Close, dry.'],
  kick: [1.0, false, 0.6, 'One hard kick against the thin metal pole of a floor lamp: a dull metallic clank with a short hollow ring. Close, dry.'],
  crash: [2.6, false, 0.5, 'A tall floor lamp with a fabric shade falls over onto a wooden floor: the metal pole clatters, a soft thud of the shade, a rattle, and it settles.'],
  bulb: [1.2, false, 0.6, 'An incandescent light bulb pops and breaks: one small pop and a short tinkle of thin glass. Close, dry.'],
  tv_voices: [22, true, 0.45, 'The muffled sound of a silly cartoon on a television heard from across a living room, through a small speaker: fast squeaky and gruff cartoon voices gabbling nonsense with no recognisable words, quick back-and-forth, a little laugh. Low volume, warm, muffled.'],
  tv_music: [17, true, 0.45, 'Muffled cartoon background music heard from a small television speaker across a room: bouncy cheap synthesizer tune with a silly bass, and now and then a boing, a zap and a short comic sting. Low volume, muffled, no voices.'],
};
for (const [name, [seconds, loop, influence, text]] of Object.entries(EFFECTS)) {
  const file = `${out}/${name}.mp3`;
  if (existsSync(file) || (only && only !== name)) continue;
  try {
    const res = await run('elevenlabs/sound-effects/v3', { text, duration_seconds: seconds, loop, prompt_influence: influence, output_format: 'mp3_44100_128' }, { note: `sound: ${name}, ${seconds} s${loop ? ', looping' : ''}`, cost: seconds * 0.002 });
    writeFileSync(file, await get(res.audio.url));
    console.log('wrote', file);
  } catch (e) {
    console.log(name, 'failed:', String(e.message || e).slice(0, 200));
  }
}
