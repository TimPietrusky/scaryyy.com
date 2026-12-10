// The voice takes (scripts/proof/28-voice-bake.py) as one module of base64 mp3s, decoded like fx.js (sound.js
// `take`): a module loads where the page may fetch nothing (connect-src 'none').
//   node scripts/proof/28-voice-pack.mjs [out]      (default: assets-src/proof/voice/voice.js, staged; phase 2
//                                                    puts it at proof/assets/audio/voice.js: docs/proof/voice/PLAN.md)
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
const DIR = 'assets-src/proof/voice/baked';
const OUT = process.argv[2] ?? 'assets-src/proof/voice/voice.js';
// What each says (for captions and the checks), by take; `_room`/`_far`/`_dry` are added on the files.
const LINES = {
  her_jo: 'Jo…', her_jo_long: 'Jo… Jooo…', her_jo_rev: '(a swell into) Jo…', her_turn: 'Turn around.', her_never: 'I never… left.',
  her_never_rev: '(I never left, backwards)', her_sit: 'Sit with me… Jo.', her_dont: "Don't look away.", her_dont_dbl: "Don't look away. (doubled)",
  her_cold: "It's so cold in here…", her_shh: 'Shhh…', her_laugh: '(a soft laugh that breaks)', her_inhale: '(a rattling breath in)',
  her_hum: '(a hum: four notes, off-key)', her_hum_broken: '(a hum, broken off)',
  jo_hello: 'Hello?', jo_hello_b: '…Hello?', jo_mara: 'Mara? …Is that you?', jo_mara_b: 'Mara…?', jo_whos: "Who's there?",
  jo_laugh: '(a nervous laugh) Okay…', jo_okay: 'Okay. Okay.', jo_breath: '(a held breath, let out shaking)', jo_no: '…no. No no no no.',
  jo_house: "It's just the house. Just the old house.", jo_stop: 'Stop it. Please… stop.', jo_bolt: 'No! Get away!',
};
const files = readdirSync(DIR).filter((f) => f.endsWith('.mp3')).sort();
const body = Object.fromEntries(files.map((f) => [f.replace('.mp3', ''), readFileSync(`${DIR}/${f}`).toString('base64')]));
const length = Object.fromEntries(files.map((f) => [f.replace('.mp3', ''), Math.round((execFileSync('ffmpeg', ['-v', 'error', '-i', `${DIR}/${f}`, '-f', 's16le', '-ac', '1', '-ar', '44100', '-'], { maxBuffer: 1 << 26 }).length / 2 / 44100) * 1e5) / 1e5]));
const text = `// Written by scripts/proof/28-voice-pack.mjs: do not edit. Her voice (the Voice pad) and Jo's spoken lines.
// Each is a mono mp3 as base64 (a module, so that it arrives where the page may fetch nothing), decoded as fx.js is.
// Her takes: <take>_room (in the living room) and <take>_far (out before it). Jo's: <take>_dry and <take>_room.
export default ${JSON.stringify(body)};
// How long each is, in seconds, decoded without the encoder's lead-in and tail.
export const LENGTH = ${JSON.stringify(length)};
// What each take says.
export const LINES = ${JSON.stringify(LINES)};
`;
writeFileSync(`${OUT}.tmp`, text);
renameSync(`${OUT}.tmp`, OUT);
const raw = files.reduce((n, f) => n + readFileSync(`${DIR}/${f}`).length, 0);
const missing = Object.keys(LINES).filter((k) => !files.some((f) => f.startsWith(`${k}_`) && f.replace('.mp3', '').replace(/_(room|far|dry)$/, '') === k));
console.log(`${OUT}: ${files.length} files, ${text.length} bytes (${(text.length / 1024).toFixed(1)} KB; the mp3s in it: ${raw} bytes)`);
if (missing.length) { console.error('no files for', missing); process.exitCode = 1; }
