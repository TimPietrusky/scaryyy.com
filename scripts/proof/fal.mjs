// A small client for fal's queue API for the proof (the same shape as scripts/props-family/fal.mjs).
// The key comes from FAL_API_KEY and is never printed. Every finished call is noted in docs/proof/spend.md.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
const KEY = process.env.FAL_API_KEY;
if (!KEY) throw new Error('FAL_API_KEY is not set');
const headers = { Authorization: `Key ${KEY}`, 'Content-Type': 'application/json' };
const SPEND = 'docs/proof/spend.md';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn) {
  let last;
  for (let i = 0; i < 5; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await sleep(1500 * (i + 1));
    }
  }
  throw last;
}
/** Runs one request to the end. `cost` is the price in dollars this call is expected to be billed. */
export async function run(model, body, { note, cost, limit = 600000 }) {
  const sub = await retry(() => fetch(`https://queue.fal.run/${model}`, { method: 'POST', headers, body: JSON.stringify(body) }));
  const job = await sub.json();
  if (!sub.ok || !job.status_url) throw new Error(`submit ${model} ${sub.status}: ${JSON.stringify(job).slice(0, 400)}`);
  const t0 = Date.now();
  for (;;) {
    await sleep(2500);
    const st = await (await retry(() => fetch(job.status_url, { headers }))).json();
    if (st.status === 'COMPLETED') break;
    if (st.status !== 'IN_QUEUE' && st.status !== 'IN_PROGRESS') throw new Error(`status ${JSON.stringify(st).slice(0, 400)}`);
    if (Date.now() - t0 > limit) throw new Error(`timeout ${model} ${job.request_id}`);
  }
  const res = await (await retry(() => fetch(job.response_url, { headers }))).json();
  const failed = res.detail !== undefined;
  spend(`| ${new Date().toISOString().slice(0, 19)} | ${model} | ${note} | ${failed ? 'failed, not charged' : `$${cost.toFixed(3)}`} | ${job.request_id} |`);
  if (failed) throw new Error(`${model}: ${JSON.stringify(res.detail).slice(0, 600)}`);
  return res;
}
export function spend(line) {
  mkdirSync('docs/proof', { recursive: true });
  if (!existsSync(SPEND)) writeFileSync(SPEND, "# What the proof spent on fal\n\nOne line per call. Costs are fal's listed prices for the request as sent; the budget was 10 dollars.\n\n| when (UTC) | endpoint | what for | cost | request |\n| --- | --- | --- | --- | --- |\n");
  appendFileSync(SPEND, `${line}\n`);
}
export const get = async (url) => Buffer.from(await (await retry(() => fetch(url))).arrayBuffer());
