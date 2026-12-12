// The disturbance follows the actual animation clock, including early strikes.
// Only explicit inputs and physical contact can disturb objects.
const decay = (x,k,dt) => x * Math.exp(-k*dt);
export class RoomEffects {
  constructor() { this.reset(); }
  reset() {
    this.time = this.impacts = this.spill = this.target = this.travel = this.ship = this.stain = 0;
    this.small = this.smallV = this.leaf = this.swing = this.rock = this.cushion = this.surge = 0;
    this.leafV = this.swingV = this.rockV = this.cushionV = this.surgeV = 0;
    this.stress = 0;
    this.last = this.hit = this.pose = null;
    this.nearPlant = this.tuned = false;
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
  impact(x, power) {
    this.impacts++;
    const side = x<2.1 ? -1 : 1;
    this.target=side*Math.min(.064, .035+.01*this.impacts)*power;
    this.swingV+=side*1.65*power;
    this.smallV-=side*1.35*power;
    this.rockV-=power*2.15;
    this.leafV+=(x<2?135:68)*power;
    this.surgeV-=power*32;
    this.ship=Math.min(10,this.ship+(x>2.65?4:1)*power);
    if(x>2.65 || this.impacts>=2) this.stain=Math.min(1,this.stain+.45*power);
  }
  step(dt, man, live, scare, radio, fear, still) {
    this.time+=dt;
    const s=scare.three;
    if(s?.running && !s.winding && s.count!==this.hit && s.held===null) {
      this.hit=s.count;
      this.impact(live.at.x,s.mode==='room'?1:.6);
    }
    if(man?.ready){
      const moving=man.state==='walk' && !man.gone;
      const near=moving && man.root.x<1.32;
      if(near && !this.nearPlant) this.leafV+=man.fright?168:85;
      this.nearPlant=near;
      if(this.pose!==man.state) {
        this.pose=man.state;
        if(this.pose==='sitdown')this.cushionV=50;
        if(this.pose==='rise')this.cushionV=-27;
        if(this.pose==='down')this.impact(man.root.x,.8);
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
      this.smallV=decay(this.smallV-(this.small+.55*this.target)*218*t,5,t);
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
  }
  bind(gl,u) {
    const k=this.still?0:1;
    gl.uniform2f(u.uSwing,k*.11*Math.tanh(this.small/.11),k*.132*Math.tanh(this.swing/.132));
    gl.uniform3f(u.uHinges,
      this.rock*k, this.leaf*k,this.cushion*k);
    gl.uniform3f(u.uTable,this.travel*k,this.surge*k,this.spill);
  }
}

// Plate coordinates refer to the unpanned 926 x 521 room, never the device.
// Deform the source before reading depth, direct light and indirect light so
// the moving parts stay behind both characters with their original shading.
export const PROPS = `
uniform vec3 uHinges;
uniform vec3 uTable;
const vec2 plateScale=vec2(926.,520.875)*1.218;
vec2 plate(vec2 uv){return (uv-vec2(.471,.495))*plateScale+vec2(462.,259.);}
float insideBox(vec2 p,vec2 size,float feather){
  vec2 q=abs(p)-size;
  return 1.-smoothstep(0.,feather,max(q.x,q.y));
}
vec2 hinge(vec2 p,float a){
  float s=sin(a), c=cos(a);
  return mat2(c,-s,s,c)*p-p;
}
vec2 disturbed(vec2 uv){
  vec2 p=plate(uv), d=vec2(0.);
  if(p.x>732. && p.y>138. && p.y<220.){
    vec2 h=p-vec2(790.,209.);
    d+= (hinge(h,uHinges.x)+vec2(uTable.x,0.))*insideBox(p-vec2(781.,183.),vec2(44.,26.),8.);
  }
  if(p.x<164. && p.y>280.){
    float leaf=smoothstep(0.,105.,445.-p.y)*(1.-smoothstep(131.,164.,p.x));
    d.x+=leaf*uHinges.y*(.67+.33*sin(.09*p.y+.031*p.x));
    d.y+=leaf*uHinges.y*.13*cos(.12*p.x);
  }
  if(p.y>306. && p.y<343.) d.y-=uHinges.z*insideBox(p-vec2(338,324),vec2(48,1),16.);
  if(p.x>770. && p.y>375.)d.x+=uTable.y*insideBox(p-vec2(807.,405.),vec2(20.,14.),6.);
  return uv+d/plateScale;
}
vec3 glassAndWood(vec3 c,vec2 uv,vec2 screen,float glass,vec3 world){
  vec2 p=plate(uv);
  if(glass>.5){
    float stripe=1.-smoothstep(.0,.19,abs(screen.x+.28*screen.y-.28));
    c+=vec3(.012,.008,.004)*stripe*uLampLevel;
  }
  if(p.x>330. && p.x<429. && p.y<111.){
    vec2 f=(p-vec2(379.,60.))/vec2(66.,71.);
    float matte=insideBox(f,vec2(.46),.04);
    c+=vec3(.009,.007,.004)*uLampLevel*matte*smoothstep(.04,.5,f.x-f.y);
  }
  if(p.x>765. && p.y>405. && uTable.z>.001){
    vec2 v=(p-vec2(811.,422.))/vec2(25.,5.);
    float rim=length(v)-.063*sin(v.x*8.)-.06*cos(v.y*7.);
    float wet=1.-smoothstep(uTable.z,uTable.z+.085,rim);
    c*=mix(vec3(1.),vec3(.42,.27,.15),wet);
    c+=wet*vec3(.013,.009,.006)*uLampLevel*smoothstep(.42,.97,v.y);
  }
  if(world.y<.045){
    // Sliver under the closed door, then the open door's existing wider shaft.
    vec2 jamb=vec2(5.-world.x,world.z-2.95);
    float seam=(1.-smoothstep(.34,.45,abs(jamb.y)))*exp(-max(0.,jamb.x)*6.);
    c+=seam*vec3(.013,.031,.067)*(1.-uDoorOpen);
  }
  return c;
}
`;
