// Step 19 of the proof: its sound, checked without ears.
//
//   node scripts/proof/19-sound-check.mjs [out dir=docs/proof/sound] [engines=chrome,webkit] [policies=none,self]
//
// proof/ is served under the two locked-down policies (connect-src 'none' and connect-src 'self') and opened
// without a window in real Chrome and in WebKit. In each of the four a run is played with real taps:
//
//   1  the first tap, Ready, the count; she shows herself before Jo; he sees her, screams and leaves
//   2  start over; the lamp is cut, Jo gets up to it; she shows herself while he is on his feet; he leaves
//   3  start over; she shows herself before Jo again (his other scream); then the lamp cut; then the Scare pad
//
// Nothing reaches the loudspeakers: before the page's own scripts run, whatever is connected to the sound
// card is sent through a meter and then a gain of nothing, and every <audio> is muted (the jump scare's scream
// is the page's own sound too, sound.js's scare(); its <audio> is only what is tried if that cannot play).
// What is written down:
//
//   what arrived    which sound modules loaded, what was refused, how many sounds were decoded
//   what started    proof/sound.js keeps a log of every sound it starts (name, gain, the moment)
//   the live meter  the peak of what the page really sent to the sound card around each of them
//   how loud        every sound alone, and the whole run, rendered again through the page's own Sound class into
//                   an OfflineAudioContext (the same code, the same gains), and measured: peak (dBFS) and
//                   loudness (the highest 400 ms, K-weighted as in ITU-R BS.1770: LUFS)
//
// Written to the out dir: run-<engine>-<policy>.json (everything), table-<engine>-<policy>.md (the table), and
// run-chrome-none.mp3: the whole run as it was rendered, to listen to.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [OUT = 'docs/proof/sound', ENGINES = 'chrome,webkit', WHICH = 'none,self'] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const POLICIES = {
  none: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'",
  self: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' data: blob:; font-src 'none'",
};
// (scripts/serve-static.mjs answers no byte ranges, which is the harder case for sound; RANGES=1: a server that does.)
const SERVER = process.env.RANGES === '1' ? 'scripts/proof/serve-ranges.mjs' : 'scripts/serve-static.mjs';
const PORT = 6400 + Math.floor(Math.random() * 200);
const servers = Object.values(POLICIES).map((csp, i) => spawn('node', [SERVER, 'proof', String(PORT + i), '127.0.0.1', csp], { stdio: 'ignore' }));
await new Promise((r) => setTimeout(r, 700));
const stop = () => servers.forEach((s) => s.kill());
process.on('exit', stop);

/** Before the page's scripts: nothing to the loudspeakers, a meter on what would have gone there. */
const SILENCE = () => {
  const real = AudioNode.prototype.connect;
  const taps = new WeakMap();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(to.context instanceof OfflineAudioContext)) {
      const ctx = to.context;
      let tap = taps.get(ctx);
      if (!tap) {
        tap = ctx.createGain();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 16384;
        const nothing = ctx.createGain();
        nothing.gain.value = 0;
        real.call(tap, analyser);
        real.call(analyser, nothing);
        real.call(nothing, to);
        taps.set(ctx, tap);
        const series = [];
        const buf = new Float32Array(analyser.fftSize);
        setInterval(() => {
          analyser.getFloatTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
          series.push([Math.round(ctx.currentTime * 1000) / 1000, peak]);
        }, 100);
        window.__meter = { series, window: analyser.fftSize / ctx.sampleRate, rate: ctx.sampleRate };
      }
      return real.call(this, tap, ...rest);
    }
    return real.call(this, to, ...rest);
  };
  const A = window.Audio;
  window.__audios = [];
  window.Audio = function (...a) {
    const el = new A(...a);
    el.muted = true;
    const seen = { src: a[0], events: [] };
    for (const type of ['playing', 'ended', 'error']) el.addEventListener(type, () => seen.events.push([type, window.__proofSound?.ctx?.currentTime ?? -1, el.currentTime]));
    window.__audios.push({ el, seen });
    return el;
  };
  window.Audio.prototype = A.prototype;
};

/** In the page, after the run: every sound alone and the whole run, rendered again and measured. */
const RENDER = async ({ log, tv, until }) => {
  const { Sound } = await import('./sound.js');
  const RATE = 48000;
  const bytesOf = (b64) => {
    const raw = atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  };
  const decode = (ctx, bytes) => new Promise((res, rej) => ctx.decodeAudioData(bytes.buffer, res, rej));
  // K-weighting at 48 kHz (ITU-R BS.1770), then the mean square of every 400 ms, every 100 ms.
  const kWeight = (x) => {
    const stage = (inp, b, a) => {
      const y = new Float32Array(inp.length);
      let x1 = 0;
      let x2 = 0;
      let y1 = 0;
      let y2 = 0;
      for (let i = 0; i < inp.length; i++) {
        const v = b[0] * inp[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
        x2 = x1;
        x1 = inp[i];
        y2 = y1;
        y1 = v;
        y[i] = v;
      }
      return y;
    };
    return stage(stage(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]), [1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
  };
  const measure = (buffer) => {
    const chans = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c));
    const hop = RATE / 10;
    const peaks = [];
    let peak = 0;
    for (let i = 0; i < buffer.length; i += hop) {
      let p = 0;
      for (const d of chans) for (let j = i; j < Math.min(i + hop, d.length); j++) p = Math.max(p, Math.abs(d[j]));
      peaks.push(p);
      peak = Math.max(peak, p);
    }
    const weighted = chans.map(kWeight);
    const energy = [];
    for (let i = 0; i < buffer.length; i += hop) {
      let e = 0;
      for (const d of weighted) for (let j = i; j < Math.min(i + hop, d.length); j++) e += d[j] * d[j];
      energy.push(e);
    }
    const lufs = [];
    for (let i = 0; i + 4 <= energy.length; i++) lufs.push(-0.691 + 10 * Math.log10((energy[i] + energy[i + 1] + energy[i + 2] + energy[i + 3]) / (4 * hop) + 1e-12));
    return { peak, peaks, lufs, loudest: Math.max(...lufs, -120) };
  };
  const dB = (v) => Math.round(200 * Math.log10(Math.max(v, 1e-9))) / 10;
  const r1 = (v) => Math.round(v * 10) / 10;

  // ---- the sounds, decoded once for every render (the modules again: they are what the page has)
  const first = new Sound();
  await first.fetchAll();
  await first.late;
  const arrived = { ...first.arrived };
  const seed = new OfflineAudioContext(2, RATE, RATE);
  first.ctx = seed;
  await first.decode(Object.keys(first.data));
  const buffers = first.buffers;
  const tvBuffer = tv ? await decode(seed, bytesOf((await import('./assets/tv/sound.js')).default.mp3)).catch(() => null) : null;
  const sounder = async (ctx, names) => {
    const s = new Sound();
    s.buffers = Object.fromEntries(Object.entries(buffers).filter(([name]) => names === 'all' || names.includes(name)));
    await s.start(ctx);
    return s;
  };

  // ---- every sound alone, at the gain it was played with, through the page's own graph
  const alone = {};
  const plays = log.filter((e) => e.call === 'play');
  for (const e of plays) {
    const key = `${e.name}@${e.gain}`;
    if (alone[key] || !buffers[e.name]) continue;
    const ctx = new OfflineAudioContext(2, Math.ceil((buffers[e.name].duration + 0.9) * RATE), RATE);
    const s = await sounder(ctx, [e.name]);
    s.play(e.name, { gain: e.gain, delay: 0.1 });
    const m = measure(await ctx.startRendering());
    alone[key] = { name: e.name, gain: e.gain, seconds: r1(buffers[e.name].duration * 100) / 100, peak: dB(m.peak), loudest: r1(m.loudest) };
  }
  for (const last of [false, true]) {
    const ctx = new OfflineAudioContext(2, RATE, RATE);
    const s = await sounder(ctx, []);
    s.tock(last, 0.1);
    const m = measure(await ctx.startRendering());
    alone[`tock${last ? ' (last)' : ''}`] = { name: `the count's knock${last ? ', the last' : ''}`, gain: null, seconds: last ? 0.5 : 0.16, peak: dB(m.peak), loudest: r1(m.loudest) };
  }
  if (buffers.scare) {
    const ctx = new OfflineAudioContext(2, Math.ceil((buffers.scare.duration + 0.9) * RATE), RATE);
    const s = await sounder(ctx, ['scare']);
    s.scare(0.1);
    const m = measure(await ctx.startRendering());
    alone.scare = { name: 'the jump scare (at full, past the page\'s own level)', gain: 1, seconds: r1(buffers.scare.duration * 100) / 100, peak: dB(m.peak), loudest: r1(m.loudest) };
  }

  // ---- the run again: everything; and what lies under it alone (the beds, the television)
  const again = async (what) => {
    const ctx = new OfflineAudioContext(2, Math.ceil(until * RATE), RATE);
    const s = await sounder(ctx, what === 'tv' ? [] : what === 'beds' ? ['room', 'music'] : 'all');
    const handles = {};
    if (what !== 'tv') {
      log.forEach((e, n) => {
        if (e.call === 'lamp') s.lamp(e.on, e.t);
        if (what !== 'all') return;
        if (e.call === 'play') handles[n] = s.play(e.name, { gain: e.gain, delay: e.t, over: e.over });
        else if (e.call === 'fade') handles[e.of]?.fade(e.seconds, e.t);
        else if (e.call === 'tock') s.tock(e.last, e.t);
        else if (e.call === 'scare') s.scare(e.t);
      });
    }
    if (tvBuffer && tv && what !== 'beds') {
      // (the programme from where it was when its sound started, round and round, through the page's filter)
      const g = ctx.createGain();
      g.gain.value = tv.loud;
      g.connect(s.tvFilter);
      const src = ctx.createBufferSource();
      src.buffer = tvBuffer;
      src.loop = true;
      src.connect(g);
      const off = (((tv.t - tv.from) % tvBuffer.duration) + tvBuffer.duration) % tvBuffer.duration;
      src.start(tv.t, off);
    }
    return ctx.startRendering();
  };
  const mixBuffer = await again('all');
  const mix = measure(mixBuffer);
  const beds = measure(await again('beds'));
  const telly = tv ? measure(await again('tv')) : null;
  const middle = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  // the whole run, for the ear: 16 bits, kept on the window for the script to fetch in pieces
  const pcm = new Int16Array(mixBuffer.length * 2);
  const L = mixBuffer.getChannelData(0);
  const R = mixBuffer.getChannelData(1);
  let over = 0;
  for (let i = 0; i < mixBuffer.length; i++) {
    if (Math.abs(L[i]) > 1 || Math.abs(R[i]) > 1) over++;
    pcm[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767;
    pcm[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
  }
  window.__pcm = new Uint8Array(pcm.buffer);
  return {
    arrived,
    decoded: Object.keys(buffers).sort(),
    alone,
    mix: { peak: dB(mix.peak), samplesOverFull: over, peaks: mix.peaks.map(dB), lufs: mix.lufs.map(r1) },
    beds: { peak: dB(beds.peak), usual: r1(middle(beds.lufs)), loudest: r1(beds.loudest) },
    tv: telly && { peak: dB(telly.peak), usual: r1(middle(telly.lufs.filter((v) => v > -70))), loudest: r1(telly.loudest) },
    pcmBytes: window.__pcm.length,
  };
};

const sizeOf = (f) => statSync(f).size;
const all = [];
for (const engine of ENGINES.split(',')) {
  const browser = engine === 'webkit' ? await webkit.launch({ headless: !process.env.HEADED }) : await chromium.launch({ headless: !process.env.HEADED, channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  for (const policy of WHICH.split(',')) {
    const name = `${engine}-${policy}`;
    console.log(`---- ${name}`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.addInitScript(SILENCE);
    const page = await context.newPage();
    const run = { run: name, engine, policy, errors: [], refused: [], requests: [], marks: [] };
    page.on('pageerror', (e) => run.errors.push(String(e).slice(0, 300)));
    page.on('console', (m) => {
      if (m.type() === 'error') (/(Content Security Policy|Refused|violat)/i.test(m.text()) ? run.refused : run.errors).push(m.text().slice(0, 240));
    });
    page.on('requestfinished', (r) => {
      if (/audio|scare|tv\/sound|\.mp3/.test(r.url())) run.requests.push(r.url().replace(/^.*?:\d+\//, ''));
    });
    page.on('requestfailed', (r) => run.refused.push(`request failed: ${r.url().replace(/^.*?:\d+\//, '')}`));
    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${PORT + Object.keys(POLICIES).indexOf(policy)}/?drift=0`);
    await page.waitForFunction(() => window.__proof && (window.__proof.ready || document.getElementById('failed')?.textContent), null, { timeout: 90000 });
    run.loadedAfter = (Date.now() - t0) / 1000;
    run.failed = await page.evaluate(() => window.__proof.loads.failed);
    run.beforeTap = await page.evaluate(() => ({ arrived: { ...window.__proofSound.arrived }, context: !!window.__proofSound.ctx }));
    const now = () => page.evaluate(() => window.__proofSound.ctx?.currentTime ?? -1);
    const mark = async (what) => {
      const t = await now();
      run.marks.push({ what, t });
      console.log(`  ${t.toFixed(2).padStart(7)}  ${what}`);
    };
    const jo = () => page.evaluate(() => {
      const m = window.__proof.man();
      return { state: m.state, gone: m.gone, fright: !!m.fright, x: m.root.x, z: m.root.z, yaw: m.root.yaw, then: m.walk?.then ?? null };
    });
    const until = async (what, test, seconds = 20) => {
      const end = Date.now() + seconds * 1000;
      while (Date.now() < end) {
        if (await test()) return mark(what);
        await page.waitForTimeout(40);
      }
      run.errors.push(`never: ${what}`);
      return mark(`NEVER: ${what}`);
    };
    const phase = () => page.evaluate(() => window.__proof.state().phase);
    const ready = async () => {
      await page.click('#ready');
      await mark('Ready: the count');
      await until('the run starts', async () => (await phase()) === 'run', 12);
    };
    // (Jo's states as they change, and when the television's sound starts)
    await page.evaluate(() => {
      window.__jo = [];
      window.__tvAt = null;
      let was = '';
      setInterval(() => {
        const s = window.__proofSound;
        const m = window.__proof.man?.();
        if (!s?.ctx || !m) return;
        const is = `${m.gone ? 'gone' : m.state}${m.fright ? ' (frightened)' : ''}`;
        if (is !== was) window.__jo.push([s.ctx.currentTime, (was = is)]);
        const tv = window.__tv;
        if (!window.__tvAt && tv?.playing) window.__tvAt = { t: s.ctx.currentTime, from: tv.playing.from, loud: tv.gain.gain.value };
      }, 25);
    });

    // ---- 1: the first tap, the count, she shows herself before him
    await page.click('#begin');
    await page.waitForFunction(() => window.__proofSound.ctx, null, { timeout: 5000 });
    await mark('the first tap');
    await until('the beds have started', () => page.evaluate(() => window.__proofSound.log.filter((e) => e.call === 'bed').length === 2), 30);
    run.afterTap = await page.evaluate(() => ({ state: window.__proofSound.ctx.state, rate: window.__proofSound.ctx.sampleRate, arrived: { ...window.__proofSound.arrived }, decoded: Object.keys(window.__proofSound.buffers).length, tv: !!window.__tv?.buffer }));
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.__proof.her.place({ x: 2.7, z: 1.15 }));
    await ready();
    await page.waitForTimeout(1200);
    await page.click('#pad-ghost');
    await mark('Ghost pad: she shows herself before Jo');
    await until('Jo sees her', async () => (await jo()).fright, 8);
    await until('Jo has left the room', async () => (await jo()).gone, 20);
    await page.waitForTimeout(2500);

    // ---- 2: start over; the lamp cut, he gets up; she shows herself while he is on his feet
    const over = async () => {
      await page.click('#pad-again');
      await mark('Start over');
      await until('prepare again', async () => (await phase()) === 'prepare' && (await page.evaluate(() => window.__proof.state().again < 0 && window.__proof.state().fade > 0.9)), 10);
      await page.evaluate(() => window.__proof.her.place({ x: 2.7, z: 1.15 }));
      if (await page.evaluate(() => window.__proof.state().ghost)) await page.click('#pad-ghost');
      await page.waitForTimeout(300);
    };
    await over();
    await ready();
    await page.waitForTimeout(600);
    await page.click('#pad-lamp');
    await mark('Lamp pad: the lamp is cut');
    await until('Jo is on his feet, on his way to the lamp', async () => {
      const j = await jo();
      return j.state === 'walk' && j.then === 'reach';
    }, 25);
    await page.waitForTimeout(450);
    await page.evaluate(() => {
      const m = window.__proof.man();
      window.__proof.her.place({ x: m.root.x + Math.sin(m.root.yaw) * 1.1, z: m.root.z + Math.cos(m.root.yaw) * 1.1 });
    });
    await page.click('#pad-ghost');
    await mark('Ghost pad: she shows herself in his way');
    await until('Jo sees her (on his feet)', async () => (await jo()).fright, 8);
    await until('Jo has left the room (2)', async () => (await jo()).gone, 20);
    await page.waitForTimeout(2000);

    // ---- 3: start over; before him again; then the lamp; then the scare
    await over();
    await ready();
    await page.waitForTimeout(1000);
    await page.click('#pad-ghost');
    await mark('Ghost pad: she shows herself before Jo (again)');
    await until('Jo sees her (again)', async () => (await jo()).fright, 8);
    await until('Jo has left the room (3)', async () => (await jo()).gone, 20);
    await page.waitForTimeout(2200);
    await page.click('#pad-lamp');
    await mark('Lamp pad: the lamp is cut (the room empty)');
    await page.waitForTimeout(3600);
    await page.click('#pad-scare');
    await mark('Scare pad');
    await page.waitForTimeout(3200);
    await mark('the end');

    // ---- what happened
    Object.assign(run, await page.evaluate(() => ({
      log: window.__proofSound.log,
      jo: window.__jo,
      tv: window.__tvAt,
      meter: window.__meter,
      audios: window.__audios.map(({ el, seen }) => ({ src: String(seen.src).replace(/^.*?:\d+\//, ''), events: seen.events, seconds: el.duration, at: el.currentTime, muted: el.muted, volume: el.volume, error: el.error?.message ?? null })),
    })));
    const end = run.marks.at(-1).t;
    run.render = await page.evaluate(RENDER, { log: run.log, tv: run.tv, until: end });
    if (name === 'chrome-none' || ENGINES.split(',').length === 1) {
      const parts = [];
      const STEP = 3 << 20;
      for (let at = 0; at < run.render.pcmBytes; at += STEP) {
        parts.push(Buffer.from(await page.evaluate(([a, b]) => {
          const d = window.__pcm.subarray(a, b);
          let s = '';
          for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode.apply(null, d.subarray(i, i + 32768));
          return btoa(s);
        }, [at, Math.min(at + STEP, run.render.pcmBytes)]), 'base64'));
      }
      const raw = `${OUT}/run-${name}.s16`;
      writeFileSync(raw, Buffer.concat(parts));
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', raw, '-b:a', '128k', `${OUT}/run-${name}.mp3`]);
      execFileSync('rm', [raw]);
    }
    await context.close();

    // ---- the table
    const first = run.marks[0].t;
    const rel = (t) => (t - first).toFixed(2);
    const livePeak = (t, seconds) => {
      let p = 0;
      for (const [at, peak] of run.meter.series) if (at >= t && at <= t + seconds + run.meter.window + 0.15) p = Math.max(p, peak);
      return p > 0 ? (20 * Math.log10(p)).toFixed(1) : 'silent';
    };
    const WHY = { press: 'a pad is pressed', sting: 'she shows herself', breath: 'she shows herself', static: 'she shows herself', gasp: 'Jo sees her', jo_scream: 'Jo sees her', jo_scream_b: 'Jo sees her', jo_yelp: 'Jo sees her (on his feet)', jo_panic: 'Jo gets up and out', couch: 'Jo gets up', click: 'the lamp', tick: 'the lamp is cut', hm: 'Jo wonders at the lamp', sigh: 'Jo and the lamp', grunt: 'Jo and the lamp', rage: 'Jo and the lamp', couch_sit: 'Jo sits down', kick: 'Jo kicks the lamp', crash: 'the lamp lands', bulb: 'the lamp lands' };
    const rows = [];
    const steps = [];
    for (const e of run.log) {
      if (e.call === 'play' && /^step_/.test(e.name)) steps.push(e);
      else if (e.call === 'play') {
        const a = run.render.alone[`${e.name}@${e.gain}`];
        rows.push({ t: e.t, why: WHY[e.name] ?? '', sound: e.name, gain: e.gain, seconds: e.seconds, peak: a?.peak, loudest: a?.loudest, live: livePeak(e.t, Math.min(e.seconds, 1.2)) });
      } else if (e.call === 'tock') {
        const a = run.render.alone[`tock${e.last ? ' (last)' : ''}`];
        rows.push({ t: e.t, why: 'the count', sound: e.last ? 'knock (made in the page), the last' : 'knock (made in the page)', gain: null, seconds: a.seconds, peak: a.peak, loudest: a.loudest, live: livePeak(e.t, 0.3) });
      } else if (e.call === 'bed') rows.push({ t: e.t, why: 'under everything, looping', sound: `${e.name} (bed)`, gain: e.gain, seconds: null, peak: null, loudest: null, live: '' });
      else if (e.call === 'fade') rows.push({ t: e.t, why: 'Jo is out of the door', sound: `${e.name} fades over ${e.seconds} s`, gain: null, seconds: null, peak: null, loudest: null, live: '' });
    }
    for (const e of run.log.filter((x) => x.call === 'scare')) rows.push({ t: e.t, why: 'the Scare pad', sound: 'scare (her scream, at full)', gain: 1, seconds: e.seconds, peak: run.render.alone.scare?.peak, loudest: run.render.alone.scare?.loudest, live: livePeak(e.t, 1.2) });
    // (the <audio> element, which is only tried if the page's own sound cannot play)
    run.audioElementPlayed = run.audios.flatMap((a) => a.events.map((e) => e[0]));
    if (run.tv) rows.push({ t: run.tv.t, why: 'under everything', sound: 'the television (its own module)', gain: run.tv.loud, seconds: null, peak: run.render.tv?.peak, loudest: run.render.tv?.loudest, live: '' });
    // (his steps: one line for each stretch of them)
    for (let i = 0; i < steps.length; ) {
      let j = i;
      while (j + 1 < steps.length && steps[j + 1].t - steps[j].t < 2.5) j++;
      const some = steps.slice(i, j + 1);
      const loud = some.map((e) => run.render.alone[`${e.name}@${e.gain}`]).filter(Boolean);
      rows.push({ t: some[0].t, why: `Jo's steps, ${some.length} of them over ${(some.at(-1).t - some[0].t).toFixed(1)} s`, sound: 'step_a, step_b, step_c', gain: `${Math.min(...some.map((e) => e.gain)).toFixed(2)} to ${Math.max(...some.map((e) => e.gain)).toFixed(2)}`, seconds: 0.48, peak: Math.max(...loud.map((a) => a.peak)), loudest: Math.max(...loud.map((a) => a.loudest)), live: livePeak(some[0].t, some.at(-1).t - some[0].t + 0.5) });
      i = j + 1;
    }
    rows.sort((a, b) => a.t - b.t);
    const marksAt = run.marks.map((m) => ({ t: m.t, mark: m.what }));
    const lines = [...rows, ...marksAt].sort((a, b) => a.t - b.t);
    const cell = (v) => (v === null || v === undefined || v === '' ? '' : String(v));
    let md = `| at (s) | what happens | sound | gain | long (s) | peak alone (dBFS) | loudest 0.4 s alone (LUFS) | live meter peak (dBFS) |\n| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |\n`;
    for (const r of lines) md += r.mark ? `| ${rel(r.t)} | **${r.mark}** | | | | | | |\n` : `| ${rel(r.t)} | ${r.why} | ${r.sound} | ${cell(typeof r.gain === 'number' ? Math.round(r.gain * 1000) / 1000 : r.gain)} | ${cell(r.seconds && Math.round(r.seconds * 100) / 100)} | ${cell(r.peak)} | ${cell(r.loudest)} | ${cell(r.live)} |\n`;
    // ---- the ranking: is Jo's scream the loudest thing after the jump scare?
    const A = run.render.alone;
    const rank = Object.entries(A).map(([key, a]) => ({ key, ...a })).sort((a, b) => b.loudest - a.loudest);
    const scare = A.scare;
    const screams = rank.filter((a) => /^jo_scream/.test(a.name));
    const others = rank.filter((a) => a.key !== 'scare' && !/^jo_scream/.test(a.name));
    run.verdict = {
      scare: scare && { peak: scare.peak, loudest: scare.loudest },
      screams: screams.map((a) => ({ name: a.name, gain: a.gain, peak: a.peak, loudest: a.loudest })),
      next: others.slice(0, 4).map((a) => ({ name: a.name, gain: a.gain, peak: a.peak, loudest: a.loudest })),
      screamIsLoudestAfterScare: screams.length > 0 && !!scare && screams.every((s) => s.loudest < scare.loudest && s.loudest > others[0].loudest && s.peak > Math.max(...others.map((o) => o.peak))),
      mixPeak: run.render.mix.peak,
      samplesOverFull: run.render.mix.samplesOverFull,
    };
    run.table = md;
    run.started = [...new Set(run.log.filter((e) => e.call === 'play').map((e) => e.name))].sort();
    writeFileSync(`${OUT}/table-${name}.md`, md);
    const { meter, ...rest } = run;
    writeFileSync(`${OUT}/run-${name}.json`, JSON.stringify({ ...rest, meter: { window: meter.window, rate: meter.rate, series: meter.series.map(([t, p]) => [t, Math.round(p * 10000) / 10000]) } }));
    console.log(`  arrived ${JSON.stringify(run.afterTap)}; refused ${run.refused.length}; errors ${run.errors.length}; sounds started: ${run.started.join(' ')}`);
    console.log(`  the scare ${JSON.stringify(run.verdict.scare)}; his screams ${JSON.stringify(run.verdict.screams)}; next ${JSON.stringify(run.verdict.next)}`);
    console.log(`  scream is the loudest after the scare: ${run.verdict.screamIsLoudestAfterScare}; the run's peak ${run.verdict.mixPeak} dBFS, ${run.verdict.samplesOverFull} samples over full; beds ${JSON.stringify(run.render.beds)}; tv ${JSON.stringify(run.render.tv)}`);
    all.push(run);
  }
  await browser.close();
}
// ---- what differs between the four
const base = all[0];
const diff = all.slice(1).map((r) => ({
  run: r.run,
  against: base.run,
  startedOnlyHere: r.started.filter((n) => !base.started.includes(n)),
  startedOnlyThere: base.started.filter((n) => !r.started.includes(n)),
  alone: Object.keys(base.render.alone).map((k) => ({ k, peak: Math.round(((r.render.alone[k]?.peak ?? NaN) - base.render.alone[k].peak) * 10) / 10, loudest: Math.round(((r.render.alone[k]?.loudest ?? NaN) - base.render.alone[k].loudest) * 10) / 10 })).filter((d) => !(Math.abs(d.peak) < 0.25 && Math.abs(d.loudest) < 0.25)),
}));
writeFileSync(`${OUT}/summary.json`, JSON.stringify({ made: new Date().toISOString(), bytes: { fx: sizeOf('proof/assets/audio/fx.js'), beds: sizeOf('proof/assets/audio/beds.js'), tv: sizeOf('proof/assets/tv/sound.js') }, runs: all.map((r) => ({ run: r.run, loadedAfter: r.loadedAfter, beforeTap: r.beforeTap, afterTap: r.afterTap, refused: r.refused, errors: r.errors, requests: r.requests, started: r.started, verdict: r.verdict, beds: r.render.beds, tv: r.render.tv, jo: r.jo, marks: r.marks, audios: r.audios, audioElementPlayed: r.audioElementPlayed })), diff }, null, 1));
console.log(JSON.stringify(diff));
stop();
