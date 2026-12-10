// Check: Jo stays in the room. Plays the whole lamp sequence headless (Chrome, 1440 x 900, the strict policy),
// stepped by hand at 60 a second, and looks at every joint of him on every frame:
//
//   bounds   every joint inside the room's walls (his trunk and head by 20 cm, hands and feet by 5 cm)
//   buried   no joint behind anything that stands at the back wall (the wall itself, the bookcase, the television
//            and its unit, the lamp): read from the room's own exact depth picture, as the page hides him by it
//   floor    on his feet, his hips over the open floor of the walking map
//   lamp     no joint in the lamp's pole or shade while it stands, no foot on it when it lies
//   jump     his hips never move faster than a man can (a rebase that puts him somewhere else)
//
//   node scripts/proof/17-jo-room.mjs [dir=proof] [--kick | --no-kick] [--strips <outdir>] [--scenario rounds|interrupted|fright|all] [--jobody old]
//
// `fright`: he is startled (as when he sees her) seated, walking to the lamp and at the lamp, and runs out by the
// door; the same tests on every frame until he is through it (his joints may pass the wall in the doorway only),
// and he must be gone within 15 s.
//
// --kick turns the kick on if the page has it off (Man.KICKS), --no-kick off if it has it on. Exit code 1 if
// anything fails.
// It fails on the page as published on 9 December (proof-checked/): after the kick he stood in the bookcase.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, d) => (args.includes(name) ? args[args.indexOf(name) + 1] : d);
const dir = args.find((a, i) => !a.startsWith('--') && !['--strips', '--scenario', '--jobody'].includes(args[i - 1])) ?? 'proof';
const stripsDir = value('--strips', null);
const which = value('--scenario', 'all');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 6300 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', dir, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const DT = 1 / 60;

/** In the page: what is wrong with him on this frame (a list), and what he is doing. */
function inPage() {
  const P = window.__proof;
  const man = P.man();
  const lamp = P.lamp?.();
  const live = man.live;
  const K = (window.__room ??= {});
  if (!K.ready) {
    K.ready = true;
    K.bits0 = live.floor.bits.slice();
    K.depth = new Map();
    K.names = Object.entries(man.B);
    K.was = null;
  }
  const out = [];
  const st = man.gone ? 'gone' : man.state;
  const cam = live.meta.camera;
  const d16 = live.meta.depth16;
  const room = live.meta.nav.room;
  // (running out: in the doorway his joints go through the wall's line, and his hips off the floor's map)
  const door = live.meta.door;
  const leaving = man.walk?.then === 'gone';
  const inDoor = (p) => leaving && p[0] > door.ax - 0.6 && p[2] > Math.min(door.az, door.bz) - 0.05 && p[2] < Math.max(door.az, door.bz) + 0.05;
  const L = live.meta.lamp;
  const lampState = lamp?.state ?? 'stands';
  // the room's exact depth, as the page has it now (the lamp standing, gone or lying): read back once each
  const tex = live.pictures.depth16;
  let D = K.depth.get(tex);
  if (!D) {
    const gl = man.gl;
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let w = d16.size[0];
    let h = d16.size[1];
    if (P.set === 'half') { w >>= 1; h >>= 1; }
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    D = { w, h, px };
    K.depth.set(tex, D);
  }
  const span = d16.far - d16.near;
  const cos = Math.cos(cam.pitch);
  const sin = Math.sin(cam.pitch);
  const f = cam.forward;
  /** How far behind the room's surface a point is (metres; negative: in front), and where that surface is. */
  const behind = (p) => {
    const u = (p[0] - cam.x0) / cam.frameW;
    const v = (-cos * p[1] + sin * p[2] + cam.vTop) / cam.frameH;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
    const i = (Math.floor(v * D.h) * D.w + Math.floor(u * D.w)) * 4;
    const surface = ((D.px[i] * 65280 + D.px[i + 1] * 255) / 65535) * span + d16.near;
    const mine = p[0] * f[0] + p[1] * f[1] + p[2] * f[2] - cam.along;
    const by = mine - surface;
    return { by, at: [p[0] - f[0] * by, p[1] - f[1] * by, p[2] - f[2] * by] };
  };
  const seated = ['sit', 'wonder', 'recoil'].includes(st);
  const onFeet = ['walk', 'settle', 'halt', 'ponder', 'turn', 'reach', 'kick', 'fume', 'scared'].includes(st);
  const r2 = (v) => Math.round(v * 100) / 100;
  if (st !== 'gone') {
    for (const [name, n] of K.names) {
      const p = man.wp[n];
      if (!p) continue;
      const trunk = /^(pelvis|spine_0\d|neck_0\d|head)$/.test(name);
      const hand = /hand|thumb|index|middle|ring|pinky|lowerarm/.test(name);
      const low = /foot|ball|calf/.test(name);
      // bounds
      const m = trunk ? 0.2 : 0.05;
      const over = Math.max(room.x0 + m - p[0], p[0] - (room.x1 - m), room.z0 + m - p[2], p[2] - (room.z1 - m));
      if (over > 0 && !inDoor(p)) out.push(['bounds', name, r2(over), `(${r2(p[0])}, ${r2(p[2])})`]);
      // buried: behind something that stands at the back wall
      const probes = trunk ? [p, [p[0] - 0.12, p[1], p[2]], [p[0] + 0.12, p[1], p[2]], [p[0], p[1], p[2] - 0.1]] : [p];
      let worst = null;
      for (const q of probes) {
        const b = behind(q);
        if (!b || b.by < 0.04 || b.at[2] >= 1.0) continue;
        if (hand && st === 'reach') continue;
        if (lampState === 'fallen' && b.at[1] < 0.6 && q[1] < 0.6) continue;
        if (!worst || b.by > worst.by) worst = b;
      }
      if (worst) out.push(['buried', name, r2(worst.by), `(${r2(p[0])}, ${r2(p[1])}, ${r2(p[2])}) behind something at (${r2(worst.at[0])}, ${r2(worst.at[1])}, ${r2(worst.at[2])})`]);
      // the lamp
      if (lampState === 'stands') {
        const dx = Math.hypot(p[0] - L.at[0], p[2] - L.at[2]);
        if (dx < 0.07 && p[1] < 1.3 && !(hand && st === 'reach')) out.push(['lamp', name, r2(dx), 'in its pole']);
        // (the shade is a cone, 24 cm out at its foot and 15 at its top; his head is a ball of 10 cm about its joint)
        const g = name === 'head' ? 0.1 : 0.05;
        const y0 = Math.min(L.shade.lo[1], L.shade.hi[1]);
        const y1 = Math.max(L.shade.lo[1], L.shade.hi[1]);
        const wide = Math.abs(L.shade.hi[0] - L.shade.lo[0]) / 2;
        const out_ = wide - (wide - 0.15) * Math.max(0, Math.min(1, (p[1] - y0) / (y1 - y0)));
        if (p[1] > y0 - g && p[1] < y1 + g && dx < out_ + g) out.push(['lamp', name, r2(dx), 'in its shade']);
      } else if (lampState === 'fallen' && low && lamp.lies) {
        const [a, b] = lamp.lies;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[2] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)));
        const d = Math.hypot(p[0] - a[0] - (b[0] - a[0]) * t, p[2] - a[1] - (b[1] - a[1]) * t);
        if (d < 0.1 && p[1] < 0.3) out.push(['lamp', name, r2(d), 'on it where it lies']);
      }
    }
    // his hips over the open floor (the map as it was with the lamp standing; where the lamp stood is open once it is down)
    const hips = man.wp[man.pelvis];
    if (onFeet) {
      const fl = live.floor;
      const now = fl.bits;
      fl.bits = K.bits0;
      const near = fl.nearest(hips[0], hips[2]);
      fl.bits = now;
      const off = Math.hypot(near[0] - hips[0], near[1] - hips[2]);
      const byLamp = lampState !== 'stands' && Math.hypot(hips[0] - L.at[0], hips[2] - L.at[2]) < 0.5;
      if (off > 0.08 && !byLamp && !inDoor(hips)) out.push(['floor', 'pelvis', r2(off), `(${r2(hips[0])}, ${r2(hips[2])}) is not open floor (his root at (${r2(man.root.x)}, ${r2(man.root.z)}), ${man.running ? "running" : "walking"} at ${r2(man.walk?.speed ?? 0)} m/s)`]);
    }
    if (K.was && K.was.st !== 'gone') {
      const v = Math.hypot(hips[0] - K.was.hips[0], hips[2] - K.was.hips[2]) * 60;
      if (v > 4.5) out.push(['jump', 'pelvis', r2(v), `from (${r2(K.was.hips[0])}, ${r2(K.was.hips[2])}) to (${r2(hips[0])}, ${r2(hips[2])})`]);
    }
    K.was = { st, hips: [...hips] };
    K.wall = Math.min(K.wall ?? 9, ...K.names.map(([, n]) => man.wp[n]?.[2] ?? 9));
    K.hipsWall = Math.min(K.hipsWall ?? 9, hips[2]);
  }
  const S = P.state();
  return { st, out, seated, lampOn: S.lampOn, broken: !!S.lampBroken, lamp: lampState, anger: man.anger, root: [r2(man.root.x), r2(man.root.z)], wall: K.wall, hipsWall: K.hipsWall };
}

/** One play of the lamp sequence. `rule(h)` decides, frame by frame, whether to press the lamp pad. */
async function play(name, rule, { strips = null, seconds = 110, mustLeave = false } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack ?? e).slice(0, 400)));
  await page.goto(`http://127.0.0.1:${PORT}/?ui=0&set=full&drift=0${value('--jobody', null) ? `&jobody=${value('--jobody', null)}` : ''}`);
  await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 40000 });
  const kicks = await page.evaluate(([on, off]) => {
    window.__proof.hold({ time: 12.4, lamp: 1, ghost: 0 });
    const Man = window.__proof.man().constructor;
    if (on && Man.KICKS === false) Man.KICKS = true;
    if (off) Man.KICKS = false;
    return Man.KICKS !== false;
  }, [flag('--kick'), flag('--no-kick')]);
  const h = { t: 0, st: 'sit', since: 0, cuts: 0, presses: 0, story: [], seq: [], done: false };
  const bad = new Map();
  const shots = [];
  let end = null;
  for (let i = 0; i < seconds / DT && !h.done; i++) {
    h.t = i * DT;
    const press = rule(h);
    if (press?.startle) {
      await page.evaluate((at) => window.__proof.man().startle({ x: at[0], z: at[1] }), press.startle);
      h.story.push(`${h.t.toFixed(1)} ${press.note}`);
    } else if (press) {
      await page.evaluate(() => window.__proof.press('pad-lamp'));
      h.presses++;
      h.story.push(`${h.t.toFixed(1)} ${press}`);
    }
    const r = await page.evaluate(`(() => { window.__proof.tick(${DT}); return (${inPage.toString()})(); })()`);
    if (r.st !== h.st) {
      h.seq.push(r.st);
      h.story.push(`${h.t.toFixed(1)} ${r.st} at (${r.root.join(', ')})`);
      h.st = r.st;
      h.since = h.t;
    }
    Object.assign(h, { lampOn: r.lampOn, broken: r.broken, lamp: r.lamp, anger: r.anger });
    for (const [kind, bone, much, what] of r.out) {
      const key = `${kind} ${bone}`;
      const b = bad.get(key) ?? { kind, bone, frames: 0, worst: 0, first: h.t, state: r.st, what };
      b.frames++;
      if (much >= b.worst && kind !== 'lamp') Object.assign(b, { worst: much, what, at: h.t, state: r.st });
      bad.set(key, b);
    }
    if (strips && strips.want(h) && i % 3 === 0) {
      const file = `${strips.dir}/_${name}_${String(shots.length).padStart(4, '0')}.png`;
      await page.screenshot({ path: file, clip: { x: 250, y: 170, width: 900, height: 580 } });
      shots.push({ file, st: r.st, cuts: h.cuts, t: h.t });
    }
    end = r;
  }
  await page.close();
  return { name, kicks, story: h.story, bad: [...bad.values()], errors, end, shots, cuts: h.cuts, seconds: h.t, mustLeave, leftIn: h.leftIn ?? null };
}

// ---- the plays
/** Round after round: the lamp is cut whenever he has sat for a second with it on; ends when it lies broken and he sits, or after five cuts. */
const rounds = (h) => {
  const sat = h.st === 'sit' && h.t - h.since > 1.2;
  if (h.broken && sat) h.done = h.t - h.since > 2.5;
  if (h.cuts >= 5 && sat && h.lampOn) h.done = true;
  if (h.t < 0.5 || !sat || !h.lampOn || h.broken || h.cuts >= 5 || h.done) return null;
  h.cuts++;
  return `cut ${h.cuts}`;
};
/** Meddling: cut again as he walks back, put it on again as he walks to it, then cut it for good. */
const interrupted = (h) => {
  const n = h.seq.length;
  const last = h.seq[n - 1];
  const before = h.seq.slice(Math.max(0, n - 4), n - 1);
  const into = h.t - h.since;
  if (h.t >= 0.5 && h.cuts === 0) { h.cuts++; return 'cut 1'; }
  // walking back after the first switching-on: out again behind him
  if (h.cuts === 1 && last === 'walk' && before.includes('reach') && into > 0.6 && h.lampOn) { h.cuts++; return 'cut 2 (behind him as he walks back)'; }
  // seated again: cut, and as he walks to it, on again by the player
  if (h.cuts === 2 && h.st === 'sit' && into > 1.2 && h.lampOn) { h.cuts++; h.mark = n; return 'cut 3'; }
  if (h.cuts === 3 && !h.restored && n > h.mark && last === 'walk' && into > 0.7 && !h.lampOn) { h.restored = true; return 'on again by the player (he is on his way)'; }
  if (h.cuts === 3 && h.restored && h.st === 'sit' && into > 1.2 && h.lampOn) { h.cuts++; return 'cut 4'; }
  if (h.cuts === 4 && h.st === 'sit' && into > 1.2 && (h.broken || h.lampOn)) h.done = h.broken || into > 3;
  return null;
};

/** Startled (where she might be: before him in the room), in one of three places; done when he is gone. */
const SHE = [3.6, 2.0];
const fright = (when) => (h) => {
  if (h.st === 'gone') { h.leftIn ??= h.t - h.startledAt; h.done = h.t - h.startledAt > h.leftIn + 0.5; return null; }
  if (h.startledAt != null) { if (h.t - h.startledAt > 15) h.done = true; return null; }
  const into = h.t - h.since;
  if (when === 'seated' && h.st === 'sit' && h.t > 1) return go(h, 'startled, seated');
  if (when !== 'seated' && h.t >= 0.5 && h.cuts === 0) { h.cuts++; return 'cut 1'; }
  if (when === 'walking' && h.st === 'walk' && into > 0.6) return go(h, 'startled, walking to the lamp');
  if (when === 'at-lamp' && h.st === 'reach' && into > 0.3) return go(h, 'startled, at the lamp');
  return null;
};
function go(h, note) { h.startledAt = h.t; return { startle: SHE, note }; }

const plays = [];
if (stripsDir) mkdirSync(stripsDir, { recursive: true });
if (which === 'all' || which === 'rounds') {
  // (the strips: the round that ends in the kick if he kicks, the first round if he does not)
  plays.push(await play('rounds', rounds, { strips: stripsDir ? { dir: stripsDir, want: (h) => h.cuts >= 1 && !['sit', 'wonder'].includes(h.st) } : null }));
}
if (which === 'all' || which === 'interrupted') plays.push(await play('interrupted', interrupted));
if (which === 'all' || which === 'fright') for (const when of ['seated', 'walking', 'at-lamp']) plays.push(await play(`fright ${when}`, fright(when), { seconds: 40, mustLeave: true }));

let failed = false;
const report = [];
for (const p of plays) {
  report.push(`\n== ${p.name}: ${p.cuts} cuts in ${p.seconds.toFixed(0)} s, the kick ${p.kicks ? 'on' : 'off'}; ends ${p.end.st}, lamp ${p.end.lamp}${p.end.broken ? ' (broken)' : ''}`);
  report.push(p.story.join('\n'));
  report.push(`nearest the back wall (it is at z 0.13): any joint z ${p.end.wall.toFixed(2)}, his hips z ${p.end.hipsWall.toFixed(2)}`);
  if (p.errors.length) { failed = true; report.push(`PAGE ERRORS: ${JSON.stringify(p.errors)}`); }
  if (p.mustLeave) {
    if (p.end.st === 'gone' && p.leftIn != null) report.push(`out of the room ${p.leftIn.toFixed(2)} s after he was startled`);
    else { failed = true; report.push(`FAIL not gone: ${p.end.st} at (${p.end.root.join(', ')}) 15 s after he was startled`); }
  }
  if (!p.bad.length) report.push('no joint out of the room, buried, off the floor or in the lamp, on any frame');
  for (const b of p.bad.sort((a, c) => c.frames - a.frames)) {
    failed = true;
    report.push(`FAIL ${b.kind.padEnd(6)} ${b.bone.padEnd(12)} ${String(b.frames).padStart(4)} frames, first at ${b.first.toFixed(1)} s (${b.state}), worst ${b.worst}: ${b.what}`);
  }
}

// ---- the strips (of the kick's round, or the first round): to the lamp, at the lamp, back to the couch
if (stripsDir && plays[0]?.shots.length) {
  const all = plays[0].shots;
  const round = plays[0].end.broken ? Math.max(...all.map((s) => s.cuts)) : 1;
  const mine = all.filter((s) => s.cuts === round);
  const at = mine.findIndex((s) => ['reach', 'kick'].includes(s.st));
  const after = mine.findIndex((s, i) => i > at && !['reach', 'kick', 'fume'].includes(s.st));
  const parts = { 'to-the-lamp': mine.slice(0, at), 'at-the-lamp': mine.slice(at, after), 'back-to-the-couch': mine.slice(after) };
  for (const [name, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const pick = Array.from({ length: Math.min(16, list.length) }, (_, k) => list[Math.round((k * (list.length - 1)) / Math.max(1, Math.min(16, list.length) - 1))].file);
    const half = Math.ceil(pick.length / 2);
    execFileSync('magick', [...pick.slice(0, half), '+append', `${stripsDir}/_a.png`]);
    execFileSync('magick', [...pick.slice(half), '+append', `${stripsDir}/_b.png`]);
    execFileSync('magick', [`${stripsDir}/_a.png`, `${stripsDir}/_b.png`, '-append', '-resize', '50%', `${stripsDir}/room-${name}.png`]);
    report.push(`strip: ${stripsDir}/room-${name}.png (${pick.length} frames of round ${round}, ${(list[list.length - 1].t - list[0].t).toFixed(1)} s)`);
  }
  for (const f of [...all.map((s) => s.file), `${stripsDir}/_a.png`, `${stripsDir}/_b.png`]) if (existsSync(f)) unlinkSync(f);
}
report.push(failed ? '\nFAILED: Jo does not stay in the room' : '\nPASSED: Jo stays in the room');
console.log(report.join('\n'));
if (stripsDir) writeFileSync(`${stripsDir}/room-check.txt`, `${report.join('\n')}\n`);
await browser.close();
server.kill();
process.exit(failed ? 1 : 0);
