// Step 29 of the proof (QUEUE item 16): the fill cut, tried in the page itself with nothing in proof/ changed.
//
// What a director of photography would do: cut the fill, keep the key. The room's pictures are light groups
// (lamp, tv, rest), and the page already knows, for every point of the room, how much of the lamp's light there is
// straight light and how much came by a bounce (gStraight.x, live.js "where the lights' straight light is", from the
// measured probe grid; .y the same for the television). So the bounce can be turned down and the straight light
// kept: true fall-off from the lamp, a warm floor under it, the shelf's lit edge, black corners.
//
// A script set before the page's own rewrites three shader sources as they are compiled:
//   ROOM_FRAG  `vec3 c = lamp + tv + rest;`  ->  lamp's bounce x B, the TV's bounce x BT (not on its glass), rest x R
//   live.js    the bounce grid her and Jo are lit by  x B  (they sit in the same light as the room)
//   POST_FRAG  the old corner darkening  ->  scripts/proof/finish.py's toe, cool darks and corners (its key
//              fall-off is not used: the light does that now); grain GRAIN, true black kept black
//
//   node scripts/proof/29-atmos-cut.mjs [dir=proof-checked] [tag=cut] [B=0.25] [BT=0.5] [R=0.25] [cool=0.4] [base=1] [tv=r,g,b]
//
// Serves <dir> under the locked-down policy, headless, muted, 1440x900 at DSF 2, the frame held (TV shot fixed), and
// captures the room's canvas with the lamp on and with it cut. Out: docs/proof/atmosphere/<tag>-lamp.png,
// <tag>-dark.png, <tag>.json (the patches applied and counted, errors).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const A = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const DIR = A.dir ?? 'proof-checked';
const TAG = A.tag ?? 'cut';
const BASE = A.base === '1';
const K = {
  B: Number(A.B ?? 0.25),
  BT: Number(A.BT ?? 0.5),
  R: Number(A.R ?? 0.25),
  KEEP_LO: Number(A.keepLo ?? 1.0),
  KEEP_HI: Number(A.keepHi ?? 3.0),
  MID_POW: Number(A.mid ?? 1.0),
  BT_DARK: Number(A.BTd ?? A.BT ?? 0.5),
  BT_FIG: Number(A.BTf ?? A.BT ?? 0.5),
  TD0: Number(A.td0 ?? 0.0),
  TD1: Number(A.td1 ?? 0.001),
  D0: Number(A.d0 ?? 0.0),
  D1: Number(A.d1 ?? 0.001),
  SAT: Number(A.sat ?? 0.0),
  SAT_DARK: Number(A.satD ?? A.sat ?? 0.0),
  EXPO: 2.1,
  FLAG: Number(A.flag ?? 1.0),
  F0: Number(A.f0 ?? 2.0),
  F1: Number(A.f1 ?? 3.5),
  TOE_LO: Number(A.toeLo ?? 0.014),
  TOE_HI: Number(A.toeHi ?? 0.075),
  COOL_AMT: Number(A.cool ?? 0.4),
  COOL_DARK: Number(A.coolD ?? A.cool ?? 0.4),
  COOL_IN: 0.03,
  COOL_MID: 0.04,
  COOL_HI: Number(A.coolHi ?? 0.35),
  VIG: Number(A.vig ?? 0.3),
  VIG_R0: 0.5,
  VIG_R1: 1.3,
  GRAIN: Number(A.grain ?? 0.06),
};
const OUT = 'docs/proof/atmosphere';
mkdirSync(OUT, { recursive: true });
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'";
const PORT = 7600 + Math.floor(Math.random() * 300);
const server = spawn('node', ['scripts/serve-static.mjs', DIR, String(PORT), '127.0.0.1', CSP], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 700));
const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));
const PATCHES = BASE
  ? []
  : [
      {
        what: 'ROOM_FRAG: the bounce cut',
        find: '  vec3 c = lamp + tv + rest;',
        // (the shade and the bulb's glow are the lamp's own light, not light it threw: where the lamp's picture is
        // as bright as the shade, nothing is cut)
        put: `  float bFar = mix(1.0, ${f(K.B)}, smoothstep(${f(K.D0)}, ${f(K.D1)}, distance(at, uLampAt)));
  float fFar = mix(1.0, ${f(K.FLAG)}, smoothstep(${f(K.F0)}, ${f(K.F1)}, distance(at, uLampAt)));
  lamp *= mix(gStraight.x * fFar + (1.0 - gStraight.x) * bFar, 1.0, smoothstep(${f(K.KEEP_LO)}, ${f(K.KEEP_HI)}, dot(lamp, vec3(0.2126, 0.7152, 0.0722))));
  // (with the lamp out the TV is the only light, and its bounce paints the room in the programme's colours)
  float btFar = mix(${f(K.BT_DARK)}, ${f(K.BT)}, clamp(uLampW.r, 0.0, 1.0));
  float bTvP = mix(mix(1.0, ${f(K.BT)}, clamp(uLampW.r, 0.0, 1.0)), btFar, smoothstep(${f(K.TD0)}, ${f(K.TD1)}, distance(at, uTvAt)));
  tv *= mix(1.0, gStraight.y + (1.0 - gStraight.y) * bTvP, 1.0 - onScreen);
  rest *= ${f(K.R)};
  vec3 c = lamp + tv + rest;`,
      },
      {
        what: 'live.js: the bounce grid her and Jo are lit by',
        find: A.lenient ? '  return uBounceCut * texture(uBounce, vec2(' : '  return texture(uBounce, vec2(',
        put: `  return vec2(${f(K.B)}, ${f(K.BT_FIG)}) * texture(uBounce, vec2(`,
      },
      {
        what: 'POST_FRAG: mid depth, toe, cool darks, corners (finish.py steps 2 to 5)',
        find: '  c *= 1.0 - 0.2 * smoothstep(0.6, 1.25, length((at - 0.5) * vec2(uAspect, 1.0)));',
        put: `  {
    const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
    float l = dot(c, LW);
    float deep = 0.5 * pow(max(l, 0.0) / 0.5, ${f(K.MID_POW)});
    float l2 = mix(deep, l, smoothstep(0.25, 0.75, l));
    float l3 = l2 * smoothstep(${f(K.TOE_LO)}, ${f(K.TOE_HI)}, l2);
    c *= l3 / max(l, 1e-6);
    float lampOut = clamp((uExposure / ${f(K.EXPO)} - 1.0) / 0.6, 0.0, 1.0);
    float s = (1.0 - smoothstep(${f(K.COOL_MID)}, ${f(K.COOL_HI)}, l3)) * smoothstep(${f(K.TOE_LO)}, ${f(K.COOL_IN)}, l3) * mix(${f(K.COOL_AMT)}, ${f(K.COOL_DARK)}, lampOut);
    vec3 cool = vec3(0.78, 0.95, 1.30) / dot(vec3(0.78, 0.95, 1.30), LW);
    vec3 keepHue = c * (cool / max(dot(c * cool, LW) / max(l3, 1e-6), 1e-6));
    // (with the lamp out the TV is the only light, and the darks keep more of its colour: the eye adapts to the
    // dark, uExposure rises from 2.1 to 2.1 x 1.6, and that says how far out the lamp is)
    c = mix(c, mix(l3 * cool, keepHue, mix(${f(K.SAT)}, ${f(K.SAT_DARK)}, lampOut)), s);
    c *= 1.0 - ${f(K.VIG)} * smoothstep(${f(K.VIG_R0)}, ${f(K.VIG_R1)}, length((at - 0.5) * vec2(uAspect, 1.0)));
  }`,
      },
      {
        what: 'POST_FRAG: grain amount, true black kept black',
        find: '  c += n * (0.05 * (1.0 - 0.6 * dot(c, vec3(0.333))) + 1.0 / 255.0);',
        put: `  c += n * (${f(K.GRAIN)} * (1.0 - 0.6 * dot(c, vec3(0.333))) + 1.0 / 255.0) * step(1e-5, max(c.r, max(c.g, c.b)));`,
      },
    ];

const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const page = await context.newPage();
const log = { dir: DIR, tag: TAG, base: BASE, numbers: K, errors: [], refused: [] };
page.on('pageerror', (e) => log.errors.push(String(e).slice(0, 300)));
page.on('console', (m) => m.type() === 'error' && log.errors.push(m.text().slice(0, 240)));
page.on('requestfailed', (r) => log.refused.push(r.url()));
const TVL = A.tv ? A.tv.split(',').map(Number) : null;
log.tvLight = TVL;
await page.addInitScript(([patches, tvl]) => {
  window.__patched = patches.map(() => 0);
  const P = WebGL2RenderingContext.prototype;
  // (the television's light on the room held to one colour, so that two runs differ only by what is tried: its
  // programme runs on its own clock, and __proof cannot hold it)
  const get = P.getUniformLocation;
  P.getUniformLocation = function (prog, name) {
    const loc = get.call(this, prog, name);
    if (loc) loc.__name = name;
    return loc;
  };
  const u3v = P.uniform3fv;
  P.uniform3fv = function (loc, v, ...rest) {
    if (loc && loc.__name === 'uTvLight') {
      window.__tvSeen = Array.from(v);
      if (tvl) v = new Float32Array(tvl);
    }
    return u3v.call(this, loc, v, ...rest);
  };
  const src = P.shaderSource;
  P.shaderSource = function (sh, text) {
    patches.forEach((p, i) => {
      if (text.includes(p.find)) {
        text = text.split(p.find).join(p.put);
        window.__patched[i]++;
      }
    });
    return src.call(this, sh, text);
  };
}, [PATCHES, TVL]);
await page.goto(`http://127.0.0.1:${PORT}/?drift=0${A.q ? "&" + A.q : ""}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 120000 });
log.didNotLoad = await page.evaluate(() => document.getElementById('failed')?.textContent || '');
log.patched = Object.fromEntries(PATCHES.map((p, i) => [p.what, 0]));
const counts = await page.evaluate(() => window.__patched);
PATCHES.forEach((p, i) => (log.patched[p.what] = counts[i]));
if (log.didNotLoad || counts.some((n, i) => n === 0 && !(A.lenient && PATCHES[i].what.startsWith("POST_FRAG: grain")))) {
  writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(log, null, 1));
  console.log(JSON.stringify(log));
  throw new Error(log.didNotLoad ? `did not load: ${log.didNotLoad}` : 'a patch found nothing to change');
}
await page.click('#begin');
await page.waitForTimeout(2500);
await page.addStyleTag({ content: '#deck, #stage, #caption, #label, #built, #spot, #countdown, #phase, #ready, #jo-meter { visibility: hidden !important; }' });
const canvas = page.locator('#view canvas, canvas').first();
for (const [name, lamp] of [['lamp', true], ['dark', false]]) {
  await page.evaluate((on) => window.__proof.hold({ lamp: on, ghost: false, time: 40, tv: { shot: 22, at: 0.5 } }), lamp);
  await page.waitForTimeout(900);
  await canvas.screenshot({ path: `${OUT}/${TAG}-${name}.png` });
  log[`tvSeen_${name}`] = await page.evaluate(() => window.__tvSeen);
}
// (the lamp out, a few moments apart: the programme's colours moving on the room; held still, the frame would not
// show them, so the time runs on between them)
for (let i = 0; i < Number(A.flick ?? 0); i++) {
  await page.evaluate((t) => window.__proof.hold({ lamp: false, ghost: false, time: t, tv: { shot: 22, at: 0.5 } }), 40 + 1.3 * (i + 1));
  await page.waitForTimeout(700 + 400 * i);
  await canvas.screenshot({ path: `${OUT}/${TAG}-dark-${i + 1}.png` });
  log[`tvSeen_dark_${i + 1}`] = await page.evaluate(() => window.__tvSeen);
}
writeFileSync(`${OUT}/${TAG}.json`, JSON.stringify(log, null, 1));
console.log(JSON.stringify({ tag: TAG, tvSeen: log.tvSeen_lamp, patched: log.patched, errors: log.errors.length, refused: log.refused.length }));
await browser.close();
process.exit(0);
