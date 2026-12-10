// Headless check of a served proof page: errors, failed requests, frames.
//   node check.mjs <url> <outPrefix> [chrome|webkit] [w] [h]
import { chromium, webkit } from '@playwright/test';
const [url, out, which = 'chrome', w = '1440', h = '900'] = process.argv.slice(2);
const browser = which === 'webkit' ? await webkit.launch({ headless: !process.env.HEADED }) : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const touch = +w < 600;
const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch && which !== 'webkit' ? true : undefined });
const page = await ctx.newPage();
const errs = [], bad = [];
page.on('pageerror', (e) => errs.push('pageerror ' + String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text().slice(0, 300)); });
page.on('requestfailed', (r) => bad.push(r.url().replace(/^.*?\/\/[^/]+/, '') + ' ' + (r.failure()?.errorText || '')));
page.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url().replace(/^.*?\/\/[^/]+/, '')); });
await page.goto(url, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => document.getElementById('app')?.dataset.loading !== 'true', null, { timeout: 60000 }).catch(() => errs.push('still loading after 60 s'));
await page.screenshot({ path: out + '-0-begin.png' });
const begin = page.locator('#begin');
if (await begin.isVisible().catch(() => false)) { if (touch) await begin.tap(); else await begin.click(); }
await page.waitForTimeout(3000);
await page.screenshot({ path: out + '-1-room.png' });
const info = await page.evaluate(() => ({ built: document.getElementById('built')?.textContent, failed: document.getElementById('failed')?.hidden === false ? document.getElementById('failed').textContent : null, pads: [...document.querySelectorAll('#deck .pad')].map((p) => p.id), caption: document.getElementById('caption')?.textContent, proof: Object.keys(window.__proof || {}) }));
console.log(which, w + 'x' + h, JSON.stringify(info));
console.log('errors', JSON.stringify(errs)); console.log('bad', JSON.stringify(bad));
await browser.close();
