// Her non-verbal breath takes, which the TTS model's content checker refused as words (her_inhale, flagged
// 2026-12-10, not charged): made with the sound-effects model the project already uses for Jo's breaths
// (elevenlabs/sound-effects/v3, $0.002 per second, as scripts/proof/14b-jo-voice.mjs). Cached like 28-voice-takes.mjs.
import { existsSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';
const OUT = 'assets-src/proof/voice/raw';
const SFX = {
  her_inhale: [2.0, 0.6, 'A woman takes one slow, ragged, gurgling inhale through her throat, a choked rattling breath in, very close to the microphone, in a quiet room. No words, no music, nothing else.'],
  her_inhale_b: [1.6, 0.6, 'A woman draws one sharp, shuddering breath in with a crackling rattle deep in her chest, very close, dry. No words, no music.'],
};
for (const [name, [seconds, influence, text]] of Object.entries(SFX)) {
  const file = `${OUT}/${name}.mp3`;
  if (existsSync(file)) continue;
  try {
    const res = await run('elevenlabs/sound-effects/v3', { text, duration_seconds: seconds, loop: false, prompt_influence: influence, output_format: 'mp3_44100_128' }, { note: `voice take ${name}, ${seconds} s`, cost: seconds * 0.002 });
    writeFileSync(file, await get(res.audio.url));
    console.log('wrote', name);
  } catch (e) {
    console.error('FAILED', name, String(e.message).slice(0, 300));
    process.exitCode = 1;
  }
}
