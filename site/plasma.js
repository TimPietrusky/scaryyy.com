// One continuous sound per visible beam. Everything, including the two
// short room reflections, ends upstream of its own release and master mute.
export class Plasma {
  constructor(ctx,master,noise) {
    this.ctx=ctx;
    this.noise=noise;
    this.output=ctx.createGain();
    this.output.connect(master);
    this.active=null;
    this.releasing=new Set();
    // Soft, asymmetric harmonics. The second and third carry the weight
    // on a phone speaker where there is very little of the fundamental.
    this.wave=ctx.createPeriodicWave(new Float32Array(9),
      Float32Array.from([0,1,.57,.29,-.13,0,.082,-.043,.022]));
  }
  update(target,x) {
    if(!target) {
      if(this.active)this.stop();
      return;
    }
    if(this.active)return;
    const c=this.ctx,t=c.currentTime, sources=[], tones=[];
    const gain=(level=1)=>{
      const g=c.createGain();
      g.gain.value=level;
      return g;
    };
    const body=gain(), gate=gain(), lift=gain(0);
    const pan=Math.max(-.36,Math.min(.36,((x+target[0])*.5-2.45)*.26));
    const route=(node,pos,out)=>{
      const p=c.createStereoPanner();
      p.pan.value=pos;
      node.connect(p).connect(out);
    };
    // Pitch dives once, then drifts slowly through the hollow overtones.
    // Modulations run on the audio clock, independent of display cadence.
    const drift=(param,rate,depth)=>{
      const lfo=c.createOscillator();
      lfo.frequency.value=rate;
      lfo.connect(gain(depth)).connect(param);
      sources.push(lfo);
    };
    const sweep=(param,start,peak,rest)=>{
      param.setValueAtTime(start,t);
      param.exponentialRampToValueAtTime(peak,t+.068);
      param.exponentialRampToValueAtTime(rest,t+.41);
    };
    for(const [hz,amp,pos,rate] of [[76,.057,0,.29],[152.9,.024,-.36,.71],[228.3,.014,.43,.48]]){
      const osc=c.createOscillator();
      osc.setPeriodicWave(this.wave);
      sweep(osc.frequency,hz*.65,hz*1.41,hz);
      drift(osc.detune,rate,12);
      drift(osc.detune,rate*4.6,4.7);
      route(osc.connect(gain(amp)),pan+pos,body);
      sources.push(osc);
      tones.push(osc);
    }
    // Two different speeds through the seeded foley noise, with a bright
    // intake at ignition and slow movement in opposite stereo channels.
    for(const [freq,q,amp,pos,speed] of [[485,1.8,.24,-.58,.81],[1120,.84,.079,.58,1.21]]){
      const air=c.createBufferSource(),band=c.createBiquadFilter(),wind=gain(amp);
      air.buffer=this.noise;
      air.loop=true;
      air.playbackRate.value=speed;
      band.type='bandpass';
      band.Q.value=q;
      sweep(band.frequency,freq*.52,freq*2.7,freq);
      drift(band.detune,speed*.45,330);
      drift(band.detune,speed*3.1,52);
      drift(wind.gain,speed*.63,amp*.14);
      route(air.connect(band).connect(wind),pan+pos,body);
      sources.push(air);
    }
    body.connect(lift);
    for(const seconds of [.026,.047]){
      const d=c.createDelay(.05);
      d.delayTime.value=seconds;
      body.connect(d).connect(gain(.105)).connect(lift);
    }
    lift.gain.setValueAtTime(0,t);
    lift.gain.linearRampToValueAtTime(1.45,t+.032);
    lift.gain.exponentialRampToValueAtTime(1.04,t+.43);
    lift.connect(gate).connect(this.output);
    const voice=this.active={sources,tones,gate};
    sources[0].onended=()=>{
      gate.disconnect();
      this.releasing.delete(voice);
    };
    for(const node of sources)node.start(t);
  }
  stop(immediate=false) {
    const t=this.ctx.currentTime;
    if(immediate) {
      // A restart can happen partway through the normal release.
      for(const voice of this.releasing){
        voice.gate.disconnect();
        for(const node of voice.sources)node.stop(t);
      }
      this.releasing.clear();
    }
    const voice=this.active;
    if(!voice)return;
    this.active=null;
    this.releasing.add(voice);
    const end=t+(immediate ? .006 : .069);
    if(!immediate)for(const osc of voice.tones)
      osc.detune.setTargetAtTime(-860,t,.036);
    voice.gate.gain.setValueAtTime(1,t);
    voice.gate.gain.linearRampToValueAtTime(0,end);
    for(const node of voice.sources)node.stop(end);
  }
}
