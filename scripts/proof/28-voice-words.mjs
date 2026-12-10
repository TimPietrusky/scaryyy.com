// What each raw voice take actually says (so a take that read its [tag] aloud, or lost a word, is caught without
// ears): fal-ai/wizper through fal.mjs, the mp3 sent as a data URI. Writes docs/proof/voice/words.json.
//   node scripts/proof/28-voice-words.mjs
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { run } from './fal.mjs';
const DIR = 'assets-src/proof/voice/raw';
const OUT = 'docs/proof/voice/words.json';
const have = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const files = readdirSync(DIR).filter((f) => f.endsWith('.mp3') && !f.startsWith('test_') && !(f.replace('.mp3', '') in have));
await Promise.all(
  files.map(async (f) => {
    const name = f.replace('.mp3', '');
    const audio_url = `data:audio/mpeg;base64,${readFileSync(`${DIR}/${f}`).toString('base64')}`;
    try {
      const res = await run('fal-ai/wizper', { audio_url, task: 'transcribe', language: 'en', chunk_level: 'segment' }, { note: `voice words check ${name}`, cost: 0.001 });
      have[name] = (res.text ?? '').trim();
    } catch (e) {
      have[name] = `FAILED: ${String(e.message).slice(0, 200)}`;
      process.exitCode = 1;
    }
  }),
);
writeFileSync(OUT, JSON.stringify(Object.fromEntries(Object.entries(have).sort()), null, 1));
for (const [k, v] of Object.entries(have).sort()) console.log(k.padEnd(16), JSON.stringify(v));
