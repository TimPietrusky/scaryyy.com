// The ghost's voice and Jo's spoken lines (docs/proof/voice/PLAN.md). Raw takes into assets-src/proof/voice/raw/,
// cached: a file that exists is not made again. All through fal.mjs (logged in docs/proof/spend.md).
//   node scripts/proof/28-voice-takes.mjs [name-prefix]
// Model: ElevenLabs Eleven v4 TTS on fal (elevenlabs/tts/eleven-v4), licence "commercial" on fal, $0.08 per 1,000
// characters. Stock voices only (no cloning of anyone). Lines are our own words.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { get, run } from './fal.mjs';
const MODEL = 'elevenlabs/tts/eleven-v4';
const OUT = 'assets-src/proof/voice/raw';
mkdirSync(OUT, { recursive: true });
const only = process.argv[2];
import { TAKES } from './28-voice-lines.mjs';
const jobs = Object.entries(TAKES).filter(([name]) => !existsSync(`${OUT}/${name}.mp3`) && (!only || name.startsWith(only)));
let spent = 0;
await Promise.all(
  jobs.map(async ([name, { voice, text, stability = 0.3, seed }]) => {
    const cost = (text.length / 1000) * 0.08;
    try {
      const res = await run(MODEL, { text, voice, stability, similarity_boost: 0.75, output_format: 'mp3_44100_128', ...(seed ? { seed } : {}) }, { note: `voice take ${name} (${voice}, ${text.length} chars)`, cost });
      const url = res.audio?.url;
      if (!url) throw new Error(`no audio url: ${JSON.stringify(res).slice(0, 300)}`);
      writeFileSync(`${OUT}/${name}.mp3`, await get(url));
      spent += cost;
      console.log('wrote', name);
    } catch (e) {
      console.error('FAILED', name, String(e.message).slice(0, 400));
      process.exitCode = 1;
    }
  }),
);
console.log(`made ${jobs.length} requests, about $${spent.toFixed(4)}`);
