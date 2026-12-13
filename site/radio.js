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
      this.stopAudio = tune(this.sound.ctx, this.sound.master, this.sound.foley);
      this.caption('The old radio tunes itself. Three short notes, three long, three short.');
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

// A shortwave receiver hunting for a signal. Only this bus is stopped by
// the switch. Audio stays behind the game's master mute, including in tests.
function tune(ctx, master, foley) {
  if (!ctx || !master) return null;
  const now = ctx.currentTime;
  const bus = ctx.createGain();
  const pan = ctx.createStereoPanner?.();
  if (pan) pan.pan.value = 0.4;
  const output = pan ? bus.connect(pan) : bus;
  output.connect(master);
  if (foley) output.connect(foley.send);
  bus.gain.setValueAtTime(0, now);
  bus.gain.linearRampToValueAtTime(1, now + 0.09);
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.7), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const hiss = ctx.createBufferSource();
  hiss.buffer = buffer;
  hiss.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 3;
  filter.frequency.setValueAtTime(1800, now);
  filter.frequency.exponentialRampToValueAtTime(410, now + 0.65);
  filter.frequency.exponentialRampToValueAtTime(1150, now + 1.25);
  const noise = ctx.createGain();
  noise.gain.setValueAtTime(0.22, now);
  noise.gain.linearRampToValueAtTime(0.056, now + 1.4);
  hiss.connect(filter).connect(noise).connect(bus);
  const tone = ctx.createOscillator();
  const key = ctx.createGain();
  tone.frequency.setValueAtTime(850, now);
  tone.frequency.exponentialRampToValueAtTime(220, now + 0.65);
  tone.frequency.exponentialRampToValueAtTime(525, now + 1.25);
  key.gain.setValueAtTime(0.021, now);
  key.gain.linearRampToValueAtTime(0, now + 1.25);
  for (let t = 1.4; t < duration - 3.2; t += 4.25) {
    let at = now + t;
    for (const units of [1, 1, 1, 3, 3, 3, 1, 1, 1]) {
      key.gain.setValueAtTime(0, at);
      key.gain.linearRampToValueAtTime(0.047, at + 0.014);
      at += units * 0.105;
      key.gain.setValueAtTime(0.047, at);
      key.gain.linearRampToValueAtTime(0, at + 0.022);
      at += 0.105;
    }
  }
  tone.connect(key).connect(bus);
  for (const node of [tone, hiss]) {
    node.start(now);
    node.stop(now + duration);
  }
  return () => {
    const t = ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(0, t, 0.009);
    for (const node of [tone, hiss]) node.stop(t + 0.06);
  };
}
