// Step 1 of the proof: the house and its people out of the browser, for Blender.
//
//   node scripts/proof/01-export.mjs [what]        what: scene, jo, ghost (default: all three)
//
// Starts a dev server of its own, opens scripts/proof/harness.html in a headless browser (the game's own Stage
// builds the house; the game's own poses drive the people) and writes, into assets-src/proof/export/:
//   house.glb      every mesh of the house with its real materials (colour, roughness, normal maps)
//   jo.glb         Jo, skinned, with one animation (idle loop, then the reaction)
//   ghost.glb      the pale woman, skinned, with her sway loop
//   manifest.json  lamps, television, door, clip ranges and beats
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const what = process.argv[2] ? process.argv[2].split(',') : ['scene', 'jo', 'ghost'];
const out = 'assets-src/proof/export';
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 5197, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5197/';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('console', m.text().slice(0, 200));
  });
  await page.goto(`${base}scripts/proof/harness.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__proof && window.__proof.ready() > 30, null, { timeout: 180000 });
  await page.waitForTimeout(6000); // the furniture models and every texture
  const fetchPiece = async (key, call) => {
    const { length } = await page.evaluate(call);
    const parts = [];
    const STEP = 6 * 1024 * 1024;
    for (let i = 0; i < length; i += STEP) parts.push(await page.evaluate(([k, a, b]) => window.__proof.piece(k, a, b), [key, i, i + STEP]));
    await page.evaluate((k) => window.__proof.drop(k), key);
    return Buffer.from(parts.join(''), 'base64');
  };
  if (what.includes('scene')) {
    const glb = await fetchPiece('scene', () => window.__proof.scene());
    writeFileSync(`${out}/house.glb`, glb);
    console.log('house.glb', Math.round(glb.length / 1024), 'KB');
  }
  for (const id of ['jo', 'ghost']) {
    if (!what.includes(id)) continue;
    const glb = await fetchPiece(id, `window.__proof.person('${id}')`);
    writeFileSync(`${out}/${id}.glb`, glb);
    console.log(`${id}.glb`, Math.round(glb.length / 1024), 'KB');
  }
  writeFileSync(`${out}/manifest.json`, JSON.stringify(await page.evaluate(() => window.__proof.manifest()), null, 1));
} finally {
  await browser.close();
  await server.close();
}
