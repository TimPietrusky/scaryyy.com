// One local performance, mixed into the ordinary sound bus. No extra context,
// room bed or changes to the level of anything already playing.
export function createFinishAudio(sound) {
  let decoded, buffer, source, panner, startTime, playing = false, offset = 0;
  // Only steer the ghost's hand, fabric and launch. The listener and the
  // ceiling, wall, floor and landing keep their original stereo positions.
  const cues = [[0,0],[.10,1],[.22,1],[.30,0],[3.10,0],[3.17,1],[3.40,1],[3.47,0],
    [4.82,0],[4.91,1],[5.41,1],[5.88,0]];
  function position(ctx, now, t) {
    if (!ctx.createStereoPanner || !offset || t >= 5.88) return sound.master;
    panner = ctx.createStereoPanner();
    panner.connect(sound.master);
    // If playback resumed mid-ramp, continue from its interpolated value.
    const next = cues.findIndex(([when]) => when > t);
    const [a, left] = cues[next-1], [b, right] = cues[next];
    panner.pan.setValueAtTime(offset * (left + (right-left)*(t-a)/(b-a)), now);
    for(let i=next; i<cues.length; i++) {
      const [when, amount] = cues[i];
      panner.pan.linearRampToValueAtTime(offset * amount, now + when - t);
    }
    return panner;
  }
  function prepare() {
    if (!sound.ctx) return;
    return decoded ??= import('./assets/audio/finish.js').then(async ({default: base64}) => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      buffer = await sound.ctx.decodeAudioData(bytes.buffer);
    }).catch(() => { /* An unavailable sound must never block the animation. */ });
  }
  function stop() {
    playing = false;
    if (source) {
      source.stop();
      source.disconnect();
      source = null;
      panner?.disconnect();
      panner = null;
    }
  }
  function step(t) {
    if (!playing || !buffer) return;
    if (t >= buffer.duration) return stop();
    const ctx = sound.ctx;
    // Keep sample-accurate playback through ordinary frame jitter. Rejoin the
    // animation after a tab suspension or a long stall instead of replaying it.
    if (source && Math.abs(ctx.currentTime - startTime - t) < .085) return;
    stop();
    playing = true;
    source = ctx.createBufferSource();
    source.buffer = buffer;
    const now = ctx.currentTime;
    source.connect(position(ctx,now,t));
    startTime = now - t;
    source.start(now, t);
  }
  function start(x = 3.74) {
    stop();
    offset = Math.max(-.72, Math.min(.13, (x-3.74)*.24));
    prepare();
    playing = true;
    step(0);
  }
  return {prepare, start, step, stop};
}
