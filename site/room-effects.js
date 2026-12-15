import {Debris} from './debris.js';
import {wallPrints,swayPrint} from './gallery.js';
import {shelvedBooks} from './books.js';
// The disturbance follows the actual animation clock, including early strikes.
// Only explicit inputs and physical contact can disturb objects.
const decay = (x,k,dt) => x * Math.exp(-k*dt);
// Ground-plane positions in metres, from living_room.py and bottle.py. Use
// the same footprint under an inverted ghost. Perspective and zoom never
// change which props are nearby. The two prints have separate pivots.
const plant = [.51,4.08], bottle = [4.25,.258];
export const mug = [3.218,2.994];
const beach = [1.56,.10], portrait = [2.602,.10];
function strength(at, [x,z], radius=1.5) {
  const d = Math.hypot(at.x-x,at.z-z);
  if (d>=radius) return 0;
  const t = Math.max(0,(d-.6)/(radius-.6));
  return 1-t*t*(3-2*t);
}

export class RoomEffects {
  constructor() { this.reset(); }
  reset(photoRound=0) {
    this.books=shelvedBooks();
    this.frames=wallPrints(photoRound);
    this.debris=new Debris(this.books,this.frames);
    this.paperBursts=[];
    this.debris.onBookReaction=(kind,point,incoming,book)=>{
      if(kind==='beam'){
        // The shelf has a finite inventory. Keep each book's paper in the
        // room until reset, without drawing from the simulation's RNG.
        this.paperBursts.push({point,incoming,book,age:0,seed:1+book.i});
      }
      this.onBookReaction?.(kind,point,incoming,book);
    };
    this.fall=new Float32Array(24);
    this.printAxes=new Float32Array(24);
    this.time = this.impacts = this.spill = this.smallTarget = this.target = this.travel = this.ship = this.stain = 0;
    this.small = this.smallV = this.leaf = this.swing = this.rock = this.cushion = this.surge = 0;
    this.leafV = this.swingV = this.rockV = this.cushionV = this.surgeV = 0;
    this.stress = 0;
    this.wave = null;
    this.last = this.hit = this.pose = null;
    this.nearPlant = this.tuned = false;
  }
  // When the last loose book has burst, a throw can pull one volume back
  // together. Retire its own paper so repeated use never grows the pile
  // beyond the twenty books in the room. Keep every other cover in place.
  recallBook(){
    const burst=this.paperBursts.shift();
    const b=burst.book;
    b.burstPages=false;
    b.x=burst.point[0];
    b.z=burst.point[2];
    b.y=Math.max(.08,burst.point[1]-4.905*burst.age*burst.age);
    b.q=[0,0,Math.SQRT1_2,Math.SQRT1_2];
    this.debris.release(b,{side:1,up:0,vx:0,vz:0});
  }
  // Response to the player's pace and to who can actually see her. The director
  // has no timers that can fire a scare and never controls her position.
  direct(mode, man, live, fear) {
    const gap = this.last ? this.time - this.last.at : Infinity;
    const facing = !!(mode === 'room' && man?.ready && !man.gone && !man.dead && man.sees(live.at.x,live.at.z));
    const near = !!(man?.ready && Math.hypot(man.root.x-live.at.x,man.root.z-live.at.z)<1.55);
    const pressure = gap < 6 ? (this.last?.pressure ?? 0)+1 : 0;
    const style = pressure>=2 && this.last.style!=='linger' ? 'linger' :
      (facing && near || fear>.62) && this.last?.style!=='pounce' ? 'pounce' :
      gap>13 && this.last ? 'ambush' : 'watch';
    this.last={style,pressure,at:this.time,mode,near,facing};
    return style;
  }
  tvHit([x,y,z]) {
    const speed=5.8;
    const targets=[[beach,1.5],[portrait,1.73],[plant,.64],[bottle,1.18],[mug,.56]];
    const hits=targets.map(([prop,h])=>({prop,at:Math.hypot(prop[0]-x,h-y-.156*(prop[1]-z))/speed}));
    this.wave={x,y,z,speed,age:0,hits};
  }
  impact(at, power, only=null) {
    this.impacts++;
    const kickFor=prop=>only ? (prop===only?power:0) : strength(at,prop)*power;
    const big = kickFor(portrait);
    const little = kickFor(beach);
    const shelf = kickFor(bottle);
    const table = kickFor(mug);
    // Leave remote frames at their existing angle, even on repeated hits.
    // The bottom of each frame swings away from the source.
    if(big) {
      const kick = at.x<portrait[0] ? -big : big;
      this.target = Math.max(-.064,Math.min(.064,this.target+.045*kick));
      this.swingV += 1.65*kick;
    }
    if(little) {
      const kick = at.x<beach[0] ? -little : little;
      this.smallTarget = Math.max(-.04,Math.min(.04,this.smallTarget+.027*kick));
      this.smallV += 1.35*kick;
    }
    this.rockV -= shelf*2.15;
    this.ship = Math.min(10,this.ship+4*shelf);
    this.leafV += (at.x<plant[0] ? -135 : 135)*kickFor(plant);
    this.surgeV += (at.x<mug[0] ? -32 : 32)*table;
    // A weak tremor can rattle the cup without spilling anything.
    if(table>.5) this.stain = Math.min(1,this.stain+.9*(table-.5));
  }
  step(dt, man, live, scare, radio, fear, still, foley) {
    this.time+=dt;
    const w=this.wave;
    if(w){
      w.age+=dt;
      for(const hit of w.hits)if(!hit.done && w.age>=hit.at){
        hit.done=true;
        if(!still)this.impact(w,hit.prop===mug ? .45 : .76,hit.prop);
      }
      if(w.age>.62)this.wave=null;
    }
    const s=scare.three;
    if(s?.running && !s.winding && s.count!==this.hit && s.held===null) {
      this.hit=s.count;
      if(s.mode==='room' && !live.outside) {
        const at=s.ceiling ?? live.at;
        this.impact(at,1);

      }
    }
    for(const burst of this.paperBursts)burst.age+=dt;
    this.debris.advance(dt,man,foley,this.onHit);
    if(man?.ready){
      const moving=man.state==='walk' && !man.gone;
      const near=moving && strength(man.root,plant,1.05)>0;
      if(near && !this.nearPlant) this.leafV+=man.fright?168:85;
      this.nearPlant=near;
      if(this.pose!==man.state) {
        this.pose=man.state;
        if(this.pose==='sitdown')this.cushionV=50;
        if(this.pose==='rise')this.cushionV=-27;
        if(this.pose==='down')this.impact(man.root,.8);
      }
    }
    if(radio.on && !this.tuned){ this.rockV+=1.24; this.ship=Math.min(10,this.ship+2.8); }
    this.tuned=radio.on;
    if(radio.on && radio.age<1.2) this.rockV+=dt*8*Math.sin(radio.age*24);
    this.stress+=(fear-this.stress)*(1-Math.exp(-dt*1.35));
    this.travel+=(this.ship-this.travel)*(1-Math.exp(-dt*4));
    this.spill+=(this.stain-this.spill)*(1-Math.exp(-dt*1.8));
    // Damped hinges. Small substeps keep a dropped frame from adding energy.
    for(let n=dt;n>0;n-=1/120) {
      const t=Math.min(n,1/120);
      this.swingV=decay(this.swingV+(this.target-this.swing)*155*t,4,t);
      this.swing+=this.swingV*t;
      this.smallV=decay(this.smallV+(this.smallTarget-this.small)*218*t,5,t);
      this.small+=this.smallV*t;
      this.rockV=decay(this.rockV-this.rock*390*t,6,t);
      this.rock+=this.rockV*t;
      this.leafV=decay(this.leafV-this.leaf*123*t,4.7,t);
      this.leaf+=this.leafV*t;
      this.cushionV=decay(this.cushionV+((this.pose==='sit'?2.4:0)-this.cushion)*175*t,10,t);
      this.cushion+=this.cushionV*t;
      this.surgeV=decay(this.surgeV-this.surge*435*t,7,t);
      this.surge+=this.surgeV*t;
    }
    this.still=still;
    for(let i=0;i<2;i++){
      const frame=this.frames[i];
      if(frame.age===null)swayPrint(frame,this.frameAngle(i));
    }
  }
  frameAngle(i) {
    if(this.still)return 0;
    return i===0?.11*Math.tanh(this.small/.11):i===1?.132*Math.tanh(this.swing/.132):0;
  }
  bind(gl,u) {
    const k=this.still?0:1;
    for(let i=0;i<this.frames.length;i++){
      const frame=this.frames[i];
      this.fall.set(frame.pose,i*4);
      this.fall[i*4+3]=frame.roll??this.frameAngle(i);
      if(frame.body){
        const [x,y,z,w]=frame.q;
        const gx=1-2*(y*y+z*z),gz=2*(x*z-w*y);
        const d=Math.max(.001,Math.hypot(gx,gz));
        this.printAxes[i*4]=gx/d;
        this.printAxes[i*4+1]=gz/d;
        this.printAxes[i*4+2]=-gz/d;
        this.printAxes[i*4+3]=gx/d;
      }
    }
    gl.uniform4fv(u['uFall[0]'],this.fall);
    gl.uniform4fv(u['uPrintAxes[0]'],this.printAxes);
    gl.uniform1f(u.uCushion,this.cushion*k);
    gl.uniform1f(u.uSpill,this.spill);
  }
}

// Plate coordinates refer to the unpanned 926 x 521 room, never the device.
// Leaf, cup, bottle and picture motion is entirely in the live object passes.
export const PROPS = `
uniform float uCushion, uSpill;
const vec2 plateScale=vec2(926.,520.875)*1.218;
vec2 plate(vec2 uv){return (uv-vec2(.471,.495))*plateScale+vec2(462.,259.);}
float insideBox(vec2 p,vec2 size,float feather){
  vec2 q=abs(p)-size;
  return 1.-smoothstep(0.,feather,max(q.x,q.y));
}
// The only remaining deformation is internal to the seat fabric.
vec2 disturbed(vec2 uv){
  vec2 p=plate(uv), d=vec2(0.);
  if(p.y>306. && p.y<343.) d.y-=uCushion*insideBox(p-vec2(338,324),vec2(48,1),16.);
  return uv+d/plateScale;
}
vec3 glassAndWood(vec3 c,vec3 world,vec2 screen,float glass){
  if(glass>.5){
    float stripe=1.-smoothstep(.0,.19,abs(screen.x+.28*screen.y-.28));
    c+=vec3(.012,.008,.004)*stripe*uLampLevel;
  }
  // Tea spreads over the horizontal walnut surface next to the saucer.
  if(uSpill>.001 && abs(world.y-.535)<.012){
    vec2 v=(world.xz-vec2(${mug[0]},${mug[1]}+.078))/vec2(.132,.12);
    float rim=length(v)-.063*sin(v.x*8.)-.06*cos(v.y*7.);
    float wet=1.-smoothstep(uSpill,uSpill+.085,rim);
    c*=mix(vec3(1.),vec3(.42,.27,.15),wet);
    c+=wet*vec3(.013,.009,.006)*uLampLevel*smoothstep(.42,.97,v.y);
  }
  return c;
}
`;
