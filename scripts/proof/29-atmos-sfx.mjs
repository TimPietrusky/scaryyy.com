// Step 29 of the proof (QUEUE item 16, the atmosphere pass), phase 1: the raw takes of the house's sounds that are
// hard to make by hand (rain on the glass, the fridge, the hall door's creak in three lengths, the house settling,
// the picture frame slipping on its nail). Made with the sound-effects model the project already uses
// (elevenlabs/sound-effects/v3 through scripts/proof/fal.mjs, $0.002 a second, logged in docs/proof/spend.md).
// The rest (static, the channel blip, the brownout buzz, the clock) are made by hand in 29-atmos-bake.py.
//
//   node scripts/proof/29-atmos-sfx.mjs
//
// Cached: a take that is on disk is not asked for again. Writes assets-src/proof/atmosphere/raw/<name>.mp3.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';

const OUT = 'assets-src/proof/atmosphere/raw';
mkdirSync(OUT, { recursive: true });
const DRY = 'Recorded indoors at night, no music, no voices, nothing else.';
// name: [seconds, loop, prompt influence, text]
const TAKES = {
  rain: [20, true, 0.5, `Steady soft rain on a single-glazed living-room window at night, heard from inside the room: fine drops pattering on the glass, a gentle trickle from a gutter outside, a faint gust now and then. Even and calm, no thunder. ${DRY}`],
  fridge: [16, true, 0.55, `An old refrigerator humming in a kitchen down the hall at night, heard through an open doorway: a steady low electrical hum with a soft compressor drone, very faint rattle. Continuous and even. ${DRY}`],
  creak_short_a: [1.0, false, 0.6, `A heavy old wooden interior door creaks open a few centimetres on dry hinges: one short slow creak, then stops. Close, dry room. ${DRY}`],
  creak_short_b: [1.0, false, 0.6, `One short, slow, high-pitched creak of an old door hinge as a door drifts open a little by itself, then silence. Close, dry. ${DRY}`],
  creak_med_a: [2.0, false, 0.6, `An old wooden door slowly swings open by itself on rusty hinges: a long wavering creak that rises and falls, then stops. Close, dry room. ${DRY}`],
  creak_med_b: [2.0, false, 0.6, `A slow, groaning creak of an old panelled door opening by itself, the hinge squealing softly in uneven steps. Close, dry. ${DRY}`],
  creak_long_a: [3.5, false, 0.6, `An old heavy wooden door opens very slowly by itself on rusty hinges: a long drawn-out creak with uneven stutters and a low groan, ending with a soft knock as it stops. Close, dry room. ${DRY}`],
  creak_long_b: [3.5, false, 0.6, `A very slow, long, squealing creak of an old door swinging open by itself in an empty house, stuttering in small steps, then stopping. Close, dry. ${DRY}`],
  settle_a: [1.5, false, 0.55, `A single quiet creak of old floorboards settling in an empty house at night, one low wooden groan. Distant, in another room. ${DRY}`],
  settle_b: [1.5, false, 0.55, `A wooden house settling at night: two small ticks and a short creak of a timber joist in the ceiling. Quiet, a little distant. ${DRY}`],
  settle_c: [1.5, false, 0.55, `One soft creak of a wooden stair settling by itself in a quiet house, as if under a slow weight. Distant. ${DRY}`],
  frame_a: [1.0, false, 0.6, `A picture frame on a wall slips on its nail: a small metallic scrape of the hanging wire, a light wooden knock of the frame against the wall, then a faint swing. Close, quiet room. ${DRY}`],
  frame_b: [1.0, false, 0.6, `A framed photograph hanging on a nail suddenly drops a few millimetres and tilts: a tiny wire scrape and one hollow knock of wood on plaster. Close, quiet. ${DRY}`],
};

let spent = 0;
for (const [name, [seconds, loop, influence, text]] of Object.entries(TAKES)) {
  const file = `${OUT}/${name}.mp3`;
  if (existsSync(file)) continue;
  try {
    const res = await run('elevenlabs/sound-effects/v3', { text, duration_seconds: seconds, loop, prompt_influence: influence, output_format: 'mp3_44100_128' }, { note: `atmosphere: ${name}, ${seconds} s${loop ? ', looping' : ''}`, cost: seconds * 0.002 });
    writeFileSync(file, await get(res.audio.url));
    spent += seconds * 0.002;
    console.log('wrote', name);
  } catch (e) {
    console.error('FAILED', name, String(e.message).slice(0, 300));
    process.exitCode = 1;
  }
}
console.log(`spent $${spent.toFixed(3)}`);
