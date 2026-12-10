// Several captures side by side in one picture, to look at a run of them at once (laid out in a page without a
// window, and that page captured).
//   node scripts/proof/first-sheet.mjs <out.png> <height> <a.png> <b.png> ...
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, height, ...files] = process.argv.slice(2);
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 800, height: Number(height) } });
await page.setContent(`<body style="margin:0;background:#303030;display:flex;gap:8px;width:max-content">${files.map((f) => `<img style="height:${Number(height)}px;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('')}</body>`);
await page.waitForFunction(() => [...document.images].every((i) => i.complete));
await page.locator('body').screenshot({ path: out });
await browser.close();
