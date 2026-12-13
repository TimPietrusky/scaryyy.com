// Fixed room returns and short sounds driven by the animated body. No loops,
// additional downloads or polling. Every branch ends upstream of master mute.
const panAt = x => Math.max(-.84,Math.min(.84,(x-2.46)*.37));
export class Foley {
  constructor(ctx, master) {
    this.ctx=ctx;
    this.master=master;
    this.counts={book:0,cloth:0,breath:0,wood:0,rug:0};
    this.send=ctx.createGain();
    const low=ctx.createBiquadFilter();
    low.frequency.value=2950;
    this.send.connect(low);
    for(const [seconds,pan,level] of [[.013,-.6,.105],[.026,.68,.078]]){
      const delay=ctx.createDelay(.04), gain=ctx.createGain();
      delay.delayTime.value=seconds;
      gain.gain.value=level;
      const tap=low.connect(delay).connect(gain);
      this.output(tap,pan,false);
    }
    // Noise excites the cloth and breath resonances. Seed separately from play.
    this.noise=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*1.25),ctx.sampleRate);
    const data=this.noise.getChannelData(0);
    let seed=91017;
    for(let i=0;i<data.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      data[i]=seed/2147483648-1;
    }
  }
  output(node,pan,wet=true){
    if(this.ctx.createStereoPanner){
      const lr=this.ctx.createStereoPanner();
      lr.pan.value=pan;
      node=node.connect(lr);
    }
    node.connect(this.master);
    if(wet)node.connect(this.send);
  }
  burst(kind,pan,freq,amp,length){
    const c=this.ctx, t=c.currentTime;
    const src=c.createBufferSource(), gain=c.createGain(), band=c.createBiquadFilter();
    src.buffer=this.noise;
    band.type='bandpass';
    band.frequency.setValueAtTime(freq,t);
    band.frequency.exponentialRampToValueAtTime(freq*.65,t+length);
    band.Q.value=kind==='cloth' ? .6 : 1.55;
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(amp,t+length*.29);
    gain.gain.exponentialRampToValueAtTime(.00005,t+length);
    this.output(src.connect(band).connect(gain),pan);
    src.start(t,.041*(this.counts[kind]++%5),length);
  }
  book(x,shelf){
    const pan=panAt(x);
    this.burst('book',pan,shelf>1?185:245,.33,.083);
    this.burst('book',pan,1740,.096,.041);
  }
  step(man,active){
    if(!active || !man?.respiration){
      this.phase=this.last=null;
      return;
    }
    const {phase,stress}=man.respiration;
    const pan=panAt(man.root.x);
    const action=man.state==='sit'?man.idle?.action:man.state;
    if(this.last!==action && ['shift','scratch','stretch','lean','rise','sitdown','recoil','reach','door'].includes(action)){
      this.burst('cloth',pan,2150,.033+stress*.021,.28);
    }
    if(this.phase!=null && stress>.16){
      if(this.phase>phase)this.burst('breath',pan,1470,.014+.062*stress,.65-.27*stress);
      else if(this.phase<Math.PI && phase>=Math.PI)this.burst('breath',pan,865,.018+.08*stress,.94-.35*stress);
    }
    this.phase=phase;
    this.last=action;
  }
  resident(sound,man,name,gain,delay,foot){
    const x=foot?.[0] ?? man.root.x, z=foot?.[2] ?? man.root.z;
    const pan=panAt(x);
    if(!name.startsWith('step_'))return sound.play(name,{gain,delay,pan});
    // Use the surface beneath the actual landing ankle. The rug is
    // recorded in the floor map in millimetres, furniture is higher.
    const height=man.live.floor.height(x,z);
    const rug=height>.008 && height<.05;
    this.counts[rug?'rug':'wood']++;
    return sound.play(name,{gain:gain*(rug ? .72 : 1),delay,pan,hz:rug?1080:6200,
      rate:(rug ? .89 : 1.01)+(this.counts.wood+this.counts.rug)%4*.017,reflect:true});
  }
}
