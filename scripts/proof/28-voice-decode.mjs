// Every take of the voice module decoded by the browser's own decodeAudioData, in Chrome and WebKit, headless and
// muted, under connect-src 'none' (the module is served beside a page that may fetch nothing).
//   node scripts/proof/28-voice-decode.mjs [module]
import { readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright';
const MOD = process.argv[2] ?? 'assets-src/proof/voice/voice.js';
const src = readFileSync(MOD, 'utf8');
const html = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'none'"><script type="module">
const m = await import('./voice.js');
const ctx = new OfflineAudioContext(1, 44100, 44100);
const out = {};
for (const [k, b64] of Object.entries(m.default)) {
  const raw = atob(b64); const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  try { const buf = await new Promise((res, rej) => ctx.decodeAudioData(bytes.buffer, res, rej)); out[k] = { s: buf.duration, want: m.LENGTH[k] }; }
  catch (e) { out[k] = { error: String(e) }; }
}
window.__done = out;
</script>`;
let bad = 0;
for (const [name, type] of [['chrome', chromium], ['webkit', webkit]]) {
  const browser = await type.launch({ headless: true, args: name === 'chrome' ? ['--mute-audio'] : [] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.route('http://voice.test/**', (r) => r.fulfill(r.request().url().endsWith('voice.js') ? { body: src, contentType: 'text/javascript' } : { body: html, contentType: 'text/html' }));
  await page.goto('http://voice.test/index.html');
  const out = await page.waitForFunction(() => window.__done, null, { timeout: 60000 }).then((h) => h.jsonValue());
  const ks = Object.keys(out);
  const failed = ks.filter((k) => out[k].error);
  const worst = Math.max(...ks.filter((k) => !out[k].error).map((k) => out[k].s - out[k].want));
  console.log(`${name}: ${ks.length - failed.length}/${ks.length} decoded, longest decoded over LENGTH ${(worst * 1000).toFixed(1)} ms, page errors ${errors.length}${failed.length ? ' FAILED ' + failed.join(',') : ''}`);
  errors.forEach((e) => console.log('  ', e.slice(0, 200)));
  bad += failed.length + errors.length;
  await browser.close();
}
process.exitCode = bad ? 1 : 0;
