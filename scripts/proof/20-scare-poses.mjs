// Her head as it is wrenched, scare after scare: a sheet of so many in a row at the glass (held, a moment into
// it) and so many in the room (as the scream lands). Each is a scare of its own, begun as a press begins one, so
// each has its own wrench; none is as the one before. Headless and muted, under the published page's policy.
//   node scripts/proof/20-scare-poses.mjs [--glass 6] [--room 3] [--size desktop|phone] [--out docs/proof/scare3d]
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const arg = (name, or) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? or : process.argv[i + 1];
};
const OUT = arg('out', 'docs/proof/scare3d');
const GLASS = Number(arg('glass', '6'));
const ROOM = Number(arg('room', '3'));
const SIZE = arg('size', 'desktop');
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7700 + Math.floor(Math.random() * 200);
const server = spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const deg = (r) => Math.round((r * 180) / Math.PI);
try {
  const phone = SIZE === 'phone';
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/?drift=0`);
  await page.waitForFunction(() => window.__proof?.ready, null, { timeout: 90000 });
  await (phone ? page.tap('#begin') : page.click('#begin'));
  await page.waitForFunction(() => window.__proof.scare3d?.ready, null, { timeout: 30000 });
  const dir = mkdtempSync(join(tmpdir(), 'poses-'));
  const shots = [];
  // (the room's first: once she has been out at the glass the page's camera is not where it was)
  const plays = [...Array(ROOM)].map(() => ({ mode: 'room', her: { x: 3.55, z: 1.6, yaw: -0.6 }, t: 0.45 })).concat([...Array(GLASS)].map(() => ({ mode: 'lens', her: { x: 2.4, z: 'glass', yaw: 0 }, t: 1.0 })));
  for (const [n, c] of plays.entries()) {
    const said = await page.evaluate(async (c) => {
      const P = window.__proof;
      P.scare3d.frame(null);
      P.phase('prepare');
      const z = c.her.z === 'glass' ? P.her.floor().end + 2.9 : c.her.z;
      P.hold({ lamp: true, ghost: true, her: { x: c.her.x, z, yaw: c.her.yaw, hold: 9 } });
      for (let i = 0; i < 20; i++) P.tick(1 / 60);
      for (let s = 0; s <= c.t + 1e-6; s += 1 / 60) {
        P.scare3d.frame(s, c.mode);
        P.tick(1 / 60);
      }
      P.scare3d.frame(c.t, c.mode);
      P.tick(0);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const st = P.scare3d.state;
      return { mode: st.mode, pose: st.pose, twist: st.twist };
    }, c);
    const file = join(dir, `${String(n).padStart(2, '0')}.png`);
    await page.screenshot({ path: file });
    const p = said.pose ?? {};
    const label = `${n + 1} ${said.mode === 'lens' ? 'glass' : 'room'}  roll ${deg(p.roll ?? 0)}  yaw ${deg(p.yaw ?? 0)}  pitch ${deg(p.pitch ?? 0)}${p.jerk && said.mode === 'lens' ? `  + ${deg(p.jerk.roll)} at ${p.jerk.at.toFixed(1)}s held` : ''}`;
    shots.push({ file, label, mode: said.mode, pose: p });
    console.log(label);
  }
  await page.evaluate(() => window.__proof.scare3d.frame(null));
  await context.close();
  // (the room's: only the part of the page she is in, as large as the glass's are)
  const [W, H] = phone ? [260, 563] : [480, 300];
  const tile = (s) => ['(', s.file, ...(s.mode === 'room' && !phone ? ['-gravity', 'northwest', '-crop', '416x260+700+250', '+repage'] : []), '-resize', `${W}x${H}!`, '-font', '/System/Library/Fonts/Supplemental/Arial.ttf', '-fill', '#fff', '-undercolor', '#000a', '-pointsize', phone ? '15' : '17', '-gravity', 'north', '-annotate', '+0+6', s.label, '+gravity', '-bordercolor', '#111', '-border', '2', ')'];
  const per = 3;
  const rows = [];
  for (let i = 0; i < shots.length; i += per) rows.push('(', ...shots.slice(i, i + per).flatMap(tile), '+append', ')');
  const sheet = `${OUT}/poses-${SIZE}.png`;
  execFileSync('magick', [...rows, '-background', '#111', '-append', `${sheet}.tmp.png`]);
  renameSync(`${sheet}.tmp.png`, sheet);
  writeFileSync(`${sheet}.json.tmp`, JSON.stringify(shots.map(({ label, mode, pose }) => ({ label, mode, pose })), null, 1));
  renameSync(`${sheet}.json.tmp`, `${OUT}/poses-${SIZE}.json`);
  // (no two in a row the same: to the other side, or far enough round)
  const rolls = shots.map((s) => deg(s.pose.roll ?? 0));
  const same = rolls.slice(1).filter((r, i) => Math.sign(r) === Math.sign(rolls[i]) && Math.abs(r - rolls[i]) <= 25);
  console.log(sheet, 'rolls', rolls.join(' '), same.length ? `SAME AS THE ONE BEFORE: ${same.join(' ')}` : 'none as the one before');
  if (same.length) errors.push('a wrench as the one before');
} finally {
  await browser.close();
  server.kill();
}
console.log(errors.length ? `ERRORS ${JSON.stringify(errors.slice(0, 5))}` : 'no page errors');
process.exit(errors.length ? 1 : 0);
