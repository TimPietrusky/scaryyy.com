// The glass spans pixels [1647,1745) × [576,594) in the 2560 × 1440
// room plate. Its depth is the recessed face, not the shelf's front lip.
// The light, hit target and Jo's reach all use metres in the room.
export const DIAL = [3.6042, 1.027, 0.1767];
export const KNOB = [3.436, 1.028, 0.1838];
const duration = 11;

export const RADIO_GLSL = `
uniform vec4 uDial; // centre, filament brightness
uniform float uNeedle;
vec3 radioLight(vec3 p, vec3 c) {
  vec3 d = p - uDial.xyz;
  if (uDial.w <= 0.0 || abs(d.x) > 0.68 || abs(d.y) > 0.53 || abs(d.z) > 0.4) return c;
  // Warm light reflected in the polished wood, then the backlit glass itself.
  float spill = exp(-8.0 * length(d * vec3(0.78, 1.15, 1.7)));
  // Follow the slight yaw of the set. Keep a dark rim and exclude
  // neighbouring shelf surfaces that share the same world height.
  vec2 face = vec2(d.x, d.y - .15838*d.z);
  vec2 edge = smoothstep(vec2(.101,.013),vec2(.109,.019),abs(face));
  float glass = (1.-edge.x)*(1.-edge.y)*(1.-smoothstep(.009,.02,abs(d.z)));
  float mark = abs(fract(face.x * 65.0 + .5)-.5);
  float tick = (1.-smoothstep(.025,.20,mark))*smoothstep(-.002,.003,face.y);
  float line = 1.0 - smoothstep(0.002, 0.007, abs(face.x - uNeedle));
  vec3 glow = vec3(1.0, 0.34, 0.05) * spill * (0.045 + 2.5 * c);
  glow += vec3(1.1, 0.44, 0.069) * glass * (1.0 - 0.75*tick) * (1.0 - 0.98*line);
  return c + uDial.w * glow;
}`;

export class Radio {
  constructor(pad, sound, caption) {
    this.pad = pad;
    this.sound = sound;
    this.caption = caption;
    this.reset();
  }

  reset() {
    this.stopAudio?.();
    this.stopAudio = null;
    this.on = false;
    this.age = this.level = 0;
    this.pad.classList.remove('is-on');
    this.pad.setAttribute('aria-pressed', 'false');
  }

  toggle(byJo = false) {
    if (this.on) {
      this.reset();
      this.caption(byJo ? 'Jo switches off the radio.' : 'The radio goes silent.');
    } else {
      this.on = true;
      this.pad.classList.add('is-on');
      this.pad.setAttribute('aria-pressed', 'true');
      this.stopAudio = tune(this.sound);
      this.caption('The radio crackles and plays a 1920s foxtrot, “The Crooked Step”.');
    }
    this.sound.play('click', { pan: 0.4, gain: 0.35 });
  }

  step(dt) {
    if (!this.on) return;
    this.age += dt;
    if (this.age >= duration) return this.toggle();
    this.level = Math.min(1, this.age * 4) * (0.88 + 0.08 * Math.sin(this.age * 13) + 0.04 * Math.sin(this.age * 31));
  }

  bind(gl, u) {
    gl.uniform4f(u.uDial, ...DIAL, this.level);
    gl.uniform1f(u.uNeedle, 0.085 * Math.sin(Math.min(1.25, this.age) * 4.7));
  }
}

// A short sweep through static gives way to the record's own surface noise.
// Keep the dial, the music and the room reflection on one cancellable bus.
function tune(sound) {
  const { ctx, foley } = sound;
  if (!ctx || !foley) return null;
  const now = ctx.currentTime;
  const bus = ctx.createGain();
  foley.output(bus, 0.4);
  bus.gain.setValueAtTime(0, now);
  bus.gain.linearRampToValueAtTime(1, now + 0.065);
  const hiss = ctx.createBufferSource();
  hiss.buffer = foley.noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 3;
  filter.frequency.setValueAtTime(2100, now);
  filter.frequency.exponentialRampToValueAtTime(480, now + 0.17);
  filter.frequency.exponentialRampToValueAtTime(1250, now + 0.31);
  const noise = ctx.createGain();
  noise.gain.setValueAtTime(0.13, now);
  noise.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
  hiss.connect(filter).connect(noise).connect(bus);
  hiss.start(now, 0, 0.42);

  let song, stopped = false;
  function play() {
    // The first tap starts the decoder. Join at the dial's elapsed time,
    // even if that tap was Radio. A switch-off also cancels a pending decode.
    const buffer = sound.buffers.radio;
    const t = ctx.currentTime, elapsed = t - now;
    if (stopped || !buffer || elapsed >= duration) return;
    song = ctx.createBufferSource();
    song.buffer = buffer;
    song.connect(bus);
    song.start(t, elapsed + (sound.lag.radio || 0), duration - elapsed);
  }
  if (sound.buffers.radio) play();
  else sound.decoding.radio?.then(play);
  return () => {
    stopped = true;
    const t = ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(0, t, 0.009);
    hiss.stop(t + 0.06);
    song?.stop(t + 0.06);
  };
}
