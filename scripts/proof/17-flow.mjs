// Step 17 of the proof: the page played start to finish, as a visitor plays it, and checked.
//
//   node scripts/proof/17-flow.mjs [out dir=docs/proof] [only: scare|flow|approach]
//
// proof/ is served under both locked-down policies (connect-src 'none' and connect-src 'self') and opened in
// real Chrome without a window, at 1440x900 with a mouse and keys and at 390x844 with touch: four runs. In each:
// the first tap, the Scare pad (her face shows, the pad is lit, nothing in the room changes), prepare (Jo does
// not react to her), Ready and Cancel, the count to nothing, the run (she is hidden, where she was left; shown,
// she is there; Jo reacts), start over (prepare again, her spot kept). Pictures of each moment and flow.json.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [OUT = 'docs/proof', only = ''] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const POLICIES = {
  none: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'",
  self: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' data: blob:; font-src 'none'",
};
const PORT = 7300 + Math.floor(Math.random() * 400);
const servers = Object.values(POLICIES).map((csp, i) => spawn('node', ['scripts/serve-static.mjs', 'proof', String(PORT + i), '127.0.0.1', csp], { stdio: 'ignore' }));
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const report = [];
const state = (page) => page.evaluate(() => {
  const s = window.__proof.state();
  const man = window.__proof.man?.();
  // (Jo: 'idle' while he sits and watches, whatever draws him)
  return { phase: s.phase, jo: man?.ready ? (man.state === 'sit' ? 'idle' : man.state) : s.jo, lampOn: s.lampOn, ghost: s.ghost, opacity: s.ghostOpacity, her: s.her && { x: s.her.x, z: s.her.z, inSight: s.her.inSight }, scaring: window.__proof.scaring?.() };
});

for (const [pi, policy] of Object.keys(POLICIES).entries()) {
  for (const phone of [false, true]) {
    const name = `${policy}-${phone ? 'phone' : 'desktop'}`;
    const viewport = phone ? { width: 390, height: 844 } : { width: 1440, height: 900 };
    const context = await browser.newContext({ viewport, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone });
    const page = await context.newPage();
    const log = { run: name, errors: [], refused: [], steps: {} };
    page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
    page.on('console', (m) => {
      if (m.type() === 'error') (/(Content Security Policy|Refused)/i.test(m.text()) ? log.refused : log.errors).push(m.text().slice(0, 200));
    });
    const shot = (what) => page.screenshot({ path: `${OUT}/flow-${name}-${what}.png` });
    const tap = (sel) => (phone ? page.tap(sel) : page.click(sel));
    const ok = (what, pass, detail) => {
      log.steps[what] = detail === undefined ? !!pass : { ok: !!pass, ...detail };
      if (!pass) console.log('  NOT OK', name, what, JSON.stringify(detail ?? ''));
    };
    await page.goto(`http://127.0.0.1:${PORT + pi}/?drift=0`);
    await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 60000 });
    ok('loaded', !(await page.evaluate(() => document.getElementById('failed')?.textContent)), { failed: await page.evaluate(() => window.__proof.loads.failed) });
    await page.waitForTimeout(400);
    await shot('0-begin');
    await tap('#begin');
    await page.waitForTimeout(900);
    ok('begun', (await page.evaluate(() => document.getElementById('app').dataset.begun)) === 'true');
    // every pad is on the page, whole, and none lies over another
    const pads = await page.evaluate(() => [...document.querySelectorAll('#deck button')].map((b) => {
      const r = b.getBoundingClientRect();
      return { id: b.id, x: r.left, y: r.top, w: r.width, h: r.height, text: b.innerText.replace(/\s+/g, ' ').trim(), fits: b.scrollWidth <= b.clientWidth + 1 };
    }));
    const inside = pads.every((p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= viewport.width + 0.5 && p.y + p.h <= viewport.height + 0.5 && p.w >= 44 && p.h >= 36);
    const apart = pads.every((p, i) => pads.every((q, j) => i >= j || p.x + p.w <= q.x + 0.5 || q.x + q.w <= p.x + 0.5 || p.y + p.h <= q.y + 0.5 || q.y + q.h <= p.y + 0.5));
    ok('pads', inside && apart && pads.every((p) => p.fits), { pads: pads.map((p) => `${p.id} ${Math.round(p.w)}x${Math.round(p.h)}${p.fits ? '' : ' (text cut)'}`) });
    await shot('1-prepare');

    if (only !== 'flow' && only !== 'approach') {
      // ---- the Scare pad
      const before = await state(page);
      await tap('#pad-scare');
      // (the scare now winds up before its hit: up to 0.2 s in the room, up to 4 s at the glass (she is gone, "where
      // is she"); her face is waited for, up to 4.6 s)
      const over = () => page.waitForFunction(() => !window.__proof.scare3d?.state?.running && !window.__proof.scaring(), null, { timeout: 9000 }).catch(() => undefined);
      // (as her: until her face is drawn, which is a frame or two after her windup, not at a fixed time after the tap)
      await page.waitForFunction(() => {
        const her = window.__proof.scare3d?.state;
        return window.__proof.scaring() && (!her?.running || her.drawn.some((n) => n > 0));
      }, null, { timeout: 4600, polling: 16 }).catch(() => undefined);
      await page.waitForTimeout(100);
      const during = await state(page);
      const lit = await page.evaluate(() => document.getElementById('pad-scare').classList.contains('is-on'));
      // (her face: the scare as her (scare3d.js, the default, once her head has loaded after the first tap), or the
      // flat picture before that)
      const face = await page.evaluate(() => {
        const root = document.getElementById('scare');
        const img = [...root.querySelectorAll('img')].find((i) => i.style.visibility === 'visible');
        const her = window.__proof.scare3d?.state;
        const asHer = !!her?.running && her.face.show > 0.5 && her.drawn.some((n) => n > 0);
        return { asHer, mode: her?.mode ?? null, shown: asHer || getComputedStyle(root).display !== 'none', loaded: asHer || (!!img && img.naturalWidth > 0), sound: !!document.querySelector('audio'), since: her?.running ? Math.round(performance.now() - her.t0) : null, wind: her?.wind ?? null, show: her?.face?.show ?? null, drawn: her?.drawn ?? null };
      });
      await shot('2-scare');
      ok('scare shows', during.scaring && lit && face.shown && face.loaded, { lit, ...face });
      // (and its end, which has its own length now (her stare, then the slide back or the glitch-out): waited for, then a moment more)
      await over();
      await page.waitForTimeout(300);
      const after = await state(page);
      const unlit = !(await page.evaluate(() => document.getElementById('pad-scare').classList.contains('is-on')));
      ok('scare ends, room unchanged', !after.scaring && unlit && after.jo === before.jo && after.lampOn === before.lampOn && after.ghost === before.ghost, { after });
      if (!phone) {
        await page.keyboard.press('3');
        await page.waitForFunction(() => window.__proof.scaring(), null, { timeout: 1300, polling: 16 }).catch(() => undefined);
        ok('scare by key 3', (await state(page)).scaring);
        await over();
        await page.waitForTimeout(300);
      }
    }

    if (only !== 'scare' && only !== 'approach') {
      // ---- prepare: she can be shown, walked, the lamp cut; Jo does not react
      const st0 = await state(page);
      ok('prepare at first', st0.phase === 'prepare', { phase: st0.phase });
      await tap('#pad-ghost');
      await page.waitForTimeout(300);
      // (a tap on the floor before Jo, in his sight)
      const box = await page.evaluate(() => {
        const r = document.getElementById('view').getBoundingClientRect();
        return [r.left, r.top, r.width, r.height];
      });
      // (a place in the room, as a point of the page to tap)
      const at = async (x, z) => {
        const [u, v] = await page.evaluate((p) => window.__proof.her.onScreen(p), [x, 0, z]);
        return [box[0] + box[2] * u, box[1] + box[3] * v];
      };
      // between the couch and the television: where Jo is looking
      const floor = await at(2.7, 1.15);
      if (phone) await page.touchscreen.tap(...floor);
      else await page.mouse.click(...floor);
      await page.waitForTimeout(1500);
      await page.waitForFunction(() => !window.__proof.state().her.moving, null, { timeout: 15000 });
      // (Not moving is not yet arrived: what is seen of her catches up with where she is in one last jump,
      // after a hold. She has arrived when she has stood on one spot for a second and a half.)
      for (let was = null, same = 0, i = 0; i < 40 && same < 5; i++) {
        const h = (await state(page)).her;
        same = was && Math.hypot(h.x - was.x, h.z - was.z) < 0.002 ? same + 1 : 0;
        was = h;
        await page.waitForTimeout(300);
      }
      const st1 = await state(page);
      ok('prepare: she walks where tapped', Math.hypot(st1.her.x - st0.her.x, st1.her.z - st0.her.z) > 0.5, { from: st0.her, to: st1.her });
      await tap('#pad-lamp');
      await page.waitForTimeout(2500);
      const st2 = await state(page);
      ok('prepare: Jo does not react', st2.jo === 'idle' && st2.ghost && !st2.lampOn, { jo: st2.jo, inSight: st1.her.inSight });
      await shot('3-prepare-played');
      // ---- Ready, and Cancel
      await tap('#ready');
      await page.waitForTimeout(1300);
      const c1 = await page.evaluate(() => ({ phase: window.__proof.state().phase, number: document.querySelector('#countdown b')?.textContent, hidden: document.getElementById('countdown').hidden, button: document.getElementById('ready').innerText.trim() }));
      await shot('4-count');
      ok('count runs', c1.phase === 'count' && !c1.hidden && /^[1-5]$/.test(c1.number) && /cancel/i.test(c1.button), c1);
      await tap('#ready');
      await page.waitForTimeout(300);
      const c2 = await page.evaluate(() => ({ phase: window.__proof.state().phase, hidden: document.getElementById('countdown').hidden, button: document.getElementById('ready').innerText.trim() }));
      const st3 = await state(page);
      ok('cancel: back to prepare, nothing lost', c2.phase === 'prepare' && c2.hidden && /ready/i.test(c2.button) && st3.ghost && !st3.lampOn && Math.hypot(st3.her.x - st1.her.x, st3.her.z - st1.her.z) < 0.02, { ...c2, her: st3.her, was: st1.her, ghost: st3.ghost, lampOn: st3.lampOn });
      if (!phone) {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(400);
        const k1 = (await state(page)).phase;
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        ok('Enter starts the count, Escape calls it off', k1 === 'count' && (await state(page)).phase === 'prepare', { afterEnter: k1 });
      }
      // ---- Ready, to nothing; she is moved once more while it counts
      await tap('#ready');
      await page.waitForTimeout(600);
      const spot = await at(3.1, 1.0);
      if (phone) await page.touchscreen.tap(...spot);
      else await page.mouse.click(...spot);
      const numbers = [];
      for (let i = 0; i < 70 && (await state(page)).phase !== 'run'; i++) {
        const n = await page.evaluate(() => document.querySelector('#countdown b')?.textContent);
        if (numbers[numbers.length - 1] !== n) numbers.push(n);
        await page.waitForTimeout(100);
      }
      await page.waitForTimeout(900);
      const r0 = await state(page);
      const left = await page.evaluate(() => window.__proof.state().her);
      ok('the run starts: lamp on, Jo seated, she hidden', r0.phase === 'run' && r0.lampOn && r0.jo === 'idle' && !r0.ghost && r0.opacity < 0.05, { numbers: numbers.join(' '), state: r0 });
      await shot('5-run-started');
      await page.waitForTimeout(1200);
      const r1 = await state(page);
      ok('hidden, Jo sits on', r1.jo === 'idle', { jo: r1.jo });
      await tap('#pad-ghost');
      await page.waitForTimeout(700);
      const r2 = await state(page);
      ok('shown, she is where she was left', r2.ghost && Math.hypot(r2.her.x - left.x, r2.her.z - left.z) < 0.02, { left: [left.x, left.z], shown: r2.her });
      await shot('6-run-she-shows');
      let reacted = false;
      for (let i = 0; i < 40 && !reacted; i++) {
        await page.waitForTimeout(100);
        reacted = (await state(page)).jo !== 'idle';
      }
      ok('in the run Jo reacts', reacted, { inSight: r2.her.inSight, jo: (await state(page)).jo });
      await page.waitForTimeout(1500);
      await shot('7-run-jo-reacts');
      // ---- start over: prepare again, her spot kept
      const b0 = await state(page);
      await tap('#pad-again');
      await page.waitForTimeout(1400);
      const b1 = await state(page);
      ok('start over: prepare again, her spot kept', b1.phase === 'prepare' && b1.jo === 'idle' && b1.lampOn && !b1.ghost && Math.hypot(b1.her.x - b0.her.x, b1.her.z - b0.her.z) < 0.02, { state: b1, was: b0.her });
      await shot('8-prepare-again');
    }
    if (!only || only === 'approach') {
      // ---- she is walked out of the room's open side, toward the camera, until her head fills the page; and back
      const now = () => page.evaluate(() => ({ ...window.__proof.front(), her: window.__proof.state().her, feet: window.__proof.her.feet(), jumping: window.__proof.her.jumps().jumping }));
      // (as she is between two jumps: a jump of hers is a few frames long, and is not what is asked about)
      const front = async () => {
        let f = await now();
        for (let i = 0; i < 12 && f.jumping; i++) {
          await page.waitForTimeout(50);
          f = await now();
        }
        return f;
      };
      // (the scare is over: however long whoever plays it makes it. At the glass, as her, she is held there until
      // Scare is pressed again: it is pressed again)
      const scareOver = async () => {
        // (at the glass she is gone first, up to 4 s, and then comes and is held: waited for)
        await page.waitForFunction(() => !!window.__proof.scare3d?.state?.holding || !window.__proof.scaring(), null, { timeout: 5000 }).catch(() => undefined);
        if (await page.evaluate(() => !!window.__proof.scare3d?.state?.holding)) {
          await page.waitForTimeout(600);
          await tap('#pad-scare');
        }
        for (let i = 0; i < 60 && (await state(page)).scaring; i++) await page.waitForTimeout(100);
        await page.waitForTimeout(300);
      };
      const settle = async (ms = 700) => {
        await page.waitForTimeout(400);
        await page.waitForFunction(() => !window.__proof.state().her.moving, null, { timeout: 15000 });
        await page.waitForTimeout(ms);
      };
      // (she stands on the floor: neither foot's lowest joint is over where it is when she stands, and she is not mid-jump)
      const grounded = (f) => !f.jumping && f.feet.every((p) => p[1] < 0.2) && Math.abs(f.her.y) < 0.03;
      const pageBox = () => page.evaluate(() => {
        const r = document.getElementById('view').getBoundingClientRect();
        return [r.left, r.top, r.width, r.height];
      });
      const pointAt = async (x, z) => {
        const b = await pageBox();
        const [u, v] = await page.evaluate((p) => window.__proof.her.onScreen(p), [x, 0, z]);
        return [b[0] + b[2] * u, b[1] + b[3] * v];
      };
      const press = async (pt) => (phone ? page.touchscreen.tap(...pt) : page.mouse.click(...pt));
      if (!(await state(page)).ghost) await tap('#pad-ghost');
      await press(await pointAt(2.6, 3.3));
      await settle();
      const a0 = await front();
      ok('approach: the second canvas is ready, and not used while she is in the room', a0.ready && !a0.on && !a0.outside, { ready: a0.ready, on: a0.on, z: a0.her.z });
      // the floor at the front of the room, tapped: she goes there, and is told the way out; tapped once more: she comes out
      await press(await pointAt(2.5, 4.1));
      await settle(900);
      const t1 = await front();
      const told = await page.evaluate(() => document.getElementById('caption').textContent);
      await shot('9a-approach-at-the-front');
      await press(await pointAt(2.5, 4.1));
      await settle();
      const t2 = await front();
      ok('approach: the front of the floor tapped, and tapped once more: she comes out, all the way', !t1.outside && t1.her.z > 3.95 && /comes out/.test(told) && t2.on && t2.out > 2.6 && grounded(t2), { first: t1.her.z, told, out: t2.out });
      await press(await pointAt(2.6, 3.4));
      await settle();
      const t3 = await front();
      ok('approach: a tap on the room, and she is back in it', !t3.on && t3.her.z < 4.26 && grounded(t3), { z: t3.her.z });
      // a tap below where the floor ends: she comes out, all the way
      const b = await pageBox();
      const below = [viewport.width / 2, Math.min(b[1] + b[3] - 5, viewport.height - 5)];
      await press(below);
      await settle();
      const a1 = await front();
      // (how much of the page she takes: her shoulders across, her head and shoulders down)
      const size = await page.evaluate(() => {
        const h = window.__proof.state().her;
        const P = (dx, y) => window.__proof.onPage([h.x + dx, y, h.z]);
        const [l, r, top, low] = [P(-0.22, 1.36), P(0.22, 1.36), P(0, 1.56), P(0, 1.0)];
        return { shoulders: Math.abs(r[0] - l[0]) / innerWidth, bust: (low[1] - top[1]) / innerHeight, face: [P(0, 1.42)[0] / innerWidth, P(0, 1.42)[1] / innerHeight] };
      });
      await shot('9-approach-all-the-way');
      ok('approach: a tap below the floor brings her out, all the way, on her feet', a1.on && a1.out > 2.6 && grounded(a1), { out: a1.out, on: a1.on, canvas: a1.size, feet: a1.feet.map((p) => +p[1].toFixed(3)) });
      ok('approach: her head and shoulders fill the page', (size.shoulders > 0.85 || size.bust > 0.8) && size.face[0] > 0.3 && size.face[0] < 0.7 && size.face[1] > 0.2 && size.face[1] < 0.7, size);
      // the Scare pad with her there: the face, and afterwards she is as she was
      await tap('#pad-scare');
      // (she is gone first, up to 4 s: her face is waited for)
      await page.waitForFunction(() => window.__proof.scaring() && !window.__proof.scare3d?.state?.hidden, null, { timeout: 4600, polling: 16 }).catch(() => undefined);
      await page.waitForTimeout(350);
      const s1 = await state(page);
      await shot('10-approach-scare');
      await scareOver();
      const a2 = await front();
      ok('approach: Scare with her out there; afterwards she stands where she stood', s1.scaring && !(await state(page)).scaring && a2.on && Math.abs(a2.out - a1.out) < 0.05 && grounded(a2), { scaring: s1.scaring, still: (await state(page)).scaring, on: a2.on, out: a2.out, was: a1.out, jumping: a2.jumping, feet: a2.feet.map((p) => +p[1].toFixed(3)), stare: await page.evaluate(() => [window.__proof.stare(), window.__proof.lunge()]) });
      // Scare twice, and she is walked while her face is on the page
      await tap('#pad-scare');
      await page.waitForTimeout(120);
      await tap('#pad-scare');
      await press(await pointAt(2.4, 3.2));
      await scareOver();
      await settle();
      const a3 = await front();
      ok('approach: Scare twice and walked meanwhile: she is back in the room, on her feet', !(await state(page)).scaring && !a3.on && !a3.outside && a3.her.z < 4.26 && grounded(a3), { z: a3.her.z, on: a3.on });
      await shot('11-approach-back-in-the-room');
      if (!phone) {
        // by the keys: down, out to the last; up, back in
        await page.keyboard.down('ArrowDown');
        await page.waitForTimeout(3200);
        await page.keyboard.up('ArrowDown');
        await settle();
        const k1 = await front();
        await page.keyboard.down('ArrowUp');
        await page.waitForTimeout(3200);
        await page.keyboard.up('ArrowUp');
        await settle();
        const k2 = await front();
        ok('approach: the down arrow walks her out, the up arrow back', k1.on && k1.out > 2.6 && grounded(k1) && !k2.on && k2.her.z < 4.26 && grounded(k2), { out: k1.out, back: k2.her.z });
      }
      // hidden and shown out there; Start over, Ready and the run with her out there; Jo has his back to her
      await press(below);
      await settle();
      const h0 = await front();
      await tap('#pad-ghost');
      await page.waitForTimeout(900);
      const h1 = await front();
      const spot = await page.evaluate(() => {
        const el = document.getElementById('spot');
        const r = el.getBoundingClientRect();
        return { shown: el.classList.contains('is-shown'), x: r.left, y: r.top };
      });
      await shot('12-approach-hidden');
      await tap('#pad-ghost');
      await page.waitForTimeout(900);
      const h2 = await front();
      ok('approach: hidden and shown again out there', h0.on && !h1.on && spot.shown && spot.x > 0 && spot.x < viewport.width && spot.y > 0 && spot.y <= viewport.height && h2.on && Math.abs(h2.out - h0.out) < 0.05, { out: h0.out, hiddenOn: h1.on, spot, shownOn: h2.on });
      await tap('#pad-again');
      await page.waitForTimeout(1500);
      const o1 = await front();
      const o1s = await state(page);
      ok('approach: Start over with her out there: prepare, she keeps her spot', o1s.phase === 'prepare' && !o1s.ghost && Math.abs(o1.out - h0.out) < 0.05, { phase: o1s.phase, out: o1.out });
      await tap('#ready');
      for (let i = 0; i < 90 && (await state(page)).phase !== 'run'; i++) await page.waitForTimeout(100);
      await page.waitForTimeout(1000);
      await tap('#pad-ghost');
      await page.waitForTimeout(3200);
      const o2 = await front();
      const o2s = await state(page);
      await shot('13-approach-in-a-run');
      ok('approach: in a run, shown out there, Jo (his back to her) sits on', o2s.phase === 'run' && o2.on && Math.abs(o2.out - h0.out) < 0.05 && o2s.jo === 'idle' && !o2s.her.inSight && grounded(o2), { phase: o2s.phase, jo: o2s.jo, inSight: o2s.her.inSight, out: o2.out });
      await press(await pointAt(2.6, 3.6));
      await settle();
      const o3 = await front();
      ok('approach: and she can be walked back in', !o3.on && o3.her.z < 4.26 && grounded(o3), { z: o3.her.z });
      await tap('#pad-again');
      await page.waitForTimeout(1500);
    }
    ok('no errors', log.errors.length === 0, { errors: log.errors, refused: log.refused.length });
    report.push(log);
    console.log(name, Object.entries(log.steps).map(([k, v]) => `${v === true || v.ok ? 'ok' : 'NOT OK'} ${k}`).join(' | '));
    await context.close();
  }
}
writeFileSync(`${OUT}/flow.json`, JSON.stringify({ when: new Date().toISOString(), policies: POLICIES, report }, null, 1));
await browser.close();
for (const s of servers) s.kill();
