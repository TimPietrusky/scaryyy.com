// One fixed set of fluid strands and satellite drops. Flight and spreading
// use the finisher clock, so a held frame or a slow device cannot lose a mark.
import {frameVertex,frameFragment,StainFrames} from './stain-frames.js';
const vertex=`#version 300 es
layout(location=0) in vec4 jet; // velocity in m/s, radius
layout(location=1) in vec4 shape; // lag, variation, floor, stretch
uniform mat4 vp;
uniform vec3 origin;
uniform float age;
out vec3 world;
out vec2 q;
flat out vec3 mark;
const vec2 corners[4]=vec2[4](vec2(-1,-1),vec2(1,-1),vec2(-1,1),vec2(1,1));
void main(){
  q=corners[gl_VertexID];
  float seed=shape.y;
  float t=max(0.,age-shape.x);
  float floorY=shape.z+.002;
  vec3 v=jet.xyz;
  float land=(v.y+sqrt(v.y*v.y+19.62*max(0.,origin.y-floorY)))/9.81;
  // Drops which clear the backrest can catch its upper seam on descent.
  // The actual depth pass below clips the stain to curved upholstery.
  bool seam=shape.z<0.;
  float wall=seam?-shape.z:v.z<-.01?(origin.z-.075)/-v.z:100.;
  float hit=min(land,wall);
  float a=min(t,hit);
  vec3 centre=origin+a*v-vec3(0.,4.905*a*a,0.);
  float r=jet.w;
  float kind=0.;
  if(gl_InstanceID==0){
    // A broad, irregular wet edge moves slowly after the initial splash.
    float spread=.14+.36*(1.-exp(-t*7.))+.29*(1.-exp(-t*.71));
    world=vec3(origin.x+.17*spread,floorY,origin.z)+vec3(1.34*q.x,0.,1.02*q.y)*spread;
    kind=3.;
  }else if(t<hit){
    // Elongate each drop along its projected tangent, then round it as it slows.
    vec2 speed=vec2(v.x,v.y-9.81*t-.158*v.z);
    vec2 along=normalize(speed+vec2(.0001));
    float tail=length(speed)*min(t*.58,shape.w)*exp(-t*4.1);
    float width=r*(1.+.62*exp(-t*12.));
    vec2 offset=along*(q.y*(r+tail)-tail*.43)+vec2(-along.y,along.x)*q.x*width;
    world=centre+vec3(offset,0.);
  }else{
    float soak=1.+1.16*smoothstep(0.,.09,t-hit);
    if(wall<land){
      // The room receives a single continuous deposition map. Stop
      // rear-going particles at contact instead of stamping a decal per drop.
      if(!seam){gl_Position=vec4(2.,2.,2.,1.);return;}
      float run=(.04+.16*fract(seed*18.))*(1.-exp(-(t-hit)*1.76));
      float width=(.004+r*(.42+.85*seed))*soak;
      vec2 offset=q*width*2.35;
      offset.y-=.5*run*(1.-q.y);
      world=centre+vec3(offset,.004);
      q=offset/width;
      r=run/width;
      kind=4.;
    }else{
      vec2 along=normalize(v.xz+vec2(.0001));
      vec2 offset=along*q.x*(1.3+.14*length(v.xz))+vec2(-along.y,along.x)*q.y;
      world=centre+vec3(offset.x,0.,offset.y)*r*soak;
      kind=1.;
    }
  }
  mark=vec3(kind,seed,r);
  gl_Position=vp*vec4(world,1.);
}`;
const fragment=mask=>`#version 300 es
precision highp float;
precision highp int;
${mask}
uniform sampler2D room;
uniform float enc;
uniform vec3 lamp,tv;
in vec3 world;
in vec2 q;
flat in vec3 mark;
out vec4 colour;
void main(){
  if(world.x<.012 || world.z<.01 || world.z>4.49 || world.y<-.002)discard;
  float kind=mark.x,seed=mark.y;
  float d=length(q);
  if(kind==3.){
    float angle=atan(q.y,q.x);
    float lip=.748+.098*sin(3.*angle+.7)+.062*cos(5.*angle-1.6)+.047*sin(8.*angle+.8)
      +.033*cos(13.*angle)+.017*sin(22.*angle+1.6)+.012*sin(40.*angle);
    d/=lip;
  }else if(kind==0.){
    d=length(vec2(q.x*(1.13-.31*q.y),q.y));
  }else if(kind==4.){
    float angle=seed*17.+world.x*4.;
    vec2 axis=vec2(cos(angle),sin(angle));
    vec2 e=vec2(dot(q,axis),dot(q,vec2(-axis.y,axis.x)));
    float a=atan(e.y,e.x);
    float edge=.13*cos(a*3.+seed*21.)+.085*sin(a*7.+seed*34.)+.077*cos(a*11.);
    d=length(e*vec2(.86,1.58+.5*seed))+edge;
    d=min(d,length(e-vec2(1.69,.39))*(3.3+seed*6.));
    d=min(d,length(e-vec2(-1.36,-.18))*(5.+seed*3.));
    d=min(d,length(e-vec2(.29,-1.05))*(6.-seed*2.));
    if(mark.z>0.){
      // Narrow capillary tracks with a bead at the advancing edge.
      float run=mark.z;
      float x=q.x-.067*sin(q.y*3.+angle);
      d=min(d,length(vec2(x,q.y-clamp(q.y,-run,0.)))*8.);
      d=min(d,length(vec2(x,q.y+run)) * 4.);
    }
  }else{
    float a=atan(q.y,q.x);
    d+=.09*sin(5.*a+seed*12.)+.066*sin(3.*a+seed*7.);
  }
  if(d>1.)discard;
  vec3 c;
  if(kind==0.){
    clipRoom(world);
    float key=.18+.69*lamp.r+.19*tv.r;
    float glint=pow(max(0.,1.-length(q-vec2(-.3,.35))),6.);
    c=vec3(.101,.0024,.0036)*key*(.56+.86*seed)*(1.-.44*d)+vec3(.115,.065,.044)*key*glint;
  }else{
    // Reject the sofa and any other intervening surface. Reconstruct the
    // floor height from the same 16-bit depth pass that lights the rug.
    float vv=.98768834*world.y-.15643447*world.z;
    vec2 uv=vec2(world.x+.2,2.3-vv)*445.82043/vec2(2560.,1440.);
    vec2 rg=texelFetch(depthTex,ivec2(clamp(uv,0.,.99999)*vec2(textureSize(depthTex,0))),0).rg;
    float s=mix(span.x,span.y,dot(rg,vec2(65280.,255.))/65535.)+eye.w;
    float y=vv*.98768834-s*.15643447;
    float z=-vv*.15643447-s*.98768834;
    if(kind==4.){
      if(z<3.05 || z>3.44 || y<.66 || y>1.085)discard;
    }else if(abs(y-.013)>.023 || abs(z-world.z)>.22) discard;
    vec3 surface=texelFetch(room,ivec2(gl_FragCoord.xy),0).rgb;
    if(enc>.5)surface*=surface*8.;
    float light=dot(surface,vec3(.46,.42,.12));
    float rim=smoothstep(.35,1.,d);
    c=surface*vec3(.13,.027,.039)+light*vec3(.28+.26*rim,.009,.012);
    c*=.81+.34*seed;
    if(kind==4.){
      c=vec3(.039,.0009,.0019)*light/(.009+light)*(.62+.52*seed);
    }else{
      c+=min(.024,light*.18)*vec3(.92,.56,.47)*smoothstep(.88,.97,d)*max(0.,q.y);
    }
  }
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,1.);
}`;

// The source study is a clean orthographic crop. Only its extracted
// coverage is stored in the game. Project each point once and keep it in
// that frame of reference when its share of a mark tumbles off the wall.
const bounds=`const vec2 first=vec2(144.,96.), extent=vec2(1408.,792.);`;
const wallVertex=`#version 300 es
${bounds}
${frameVertex}
uniform mat4 vp;
out vec3 world;
void main(){
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  vec2 px=first+extent*(q*vec2(.5,-.5)+.5);
  world=placeStain(px,q);
  gl_Position=vp*vec4(world,1.);
}`;
const wallFragment=mask=>`#version 300 es
precision highp float;
precision highp int;
${bounds}
${mask}
${frameFragment}
uniform sampler2D pigment,room;
uniform float enc,age;
uniform vec3 origin;
uniform vec3 lamp,tv;
in vec3 world;
out vec4 colour;
// Low-frequency changes in film thickness stay in the same coordinates
// as the mask, so they turn with the glass rather than swimming over it.
float mottling(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 v=fract(dot(i,vec2(.137,.319))+vec4(0.,.137,.319,.456));
  v=fract((v+19.15)*v*37.53);
  return mix(mix(v.x,v.y,f.x),mix(v.z,v.w,f.x),f.y);
}
// Expose the narrowing runs in the glass mask from their wet roots down.
// The rounded, denser leading edge accelerates and then collects at the tip.
// Coordinates use the same 1040 × 585 plate as 75-wall-coverage.mjs.
float rivulet(vec2 p,float ink,vec3 line,vec2 times){
  float t=clamp((age-times.x)/(times.y-times.x),0.,1.);
  float y=p.y-line.y;
  if(t>=1.||y<0.||y>line.z-line.y+3.)return ink;
  float dx=abs(p.x-line.x);
  float width=mix(2.26,1.58,smoothstep(0.,19.,y));
  float track=1.-smoothstep(width,width+.85,dx);
  float front=mix(line.y,line.z+5.,t*(.36+.64*t))-p.y;
  float bead=1.-smoothstep(.15,2.7,length(vec2(dx,front*.64)));
  float flow=1.-smoothstep(-1.,1.,-front+.28*dx*dx);
  return mix(ink,min(1.,ink*(1.+.69*bead))*flow,track);
}
void main(){
  vec2 coord=(stainPx-first)/extent;
  if(any(lessThan(coord,vec2(0.)))||any(greaterThan(coord,vec2(1.)))) discard;
  float ink=texture(pigment,coord).r;
  // A few wet edges catch the high light from the left. Differentiate
  // before clipping so a frame boundary cannot create an artificial bevel.
  float slope=.77*dFdx(ink)-.64*dFdy(ink);
  if(ink<.024)discard;
  clipStain(world);
  bool shade=false,glass=false,bezel=false;
  float receiver=.121;
  if(attached<0){
    vec2 uv=stainPx/vec2(2560.,1440.);
    vec2 rg=texelFetch(depthTex,ivec2(uv*vec2(textureSize(depthTex,0))),0).rg;
    float s=mix(span.x,span.y,dot(rg,vec2(65280.,255.))/65535.)+eye.w;
    float vv=2.3-stainPx.y/445.82043;
    float y=vv*.98768834-s*.15643447;
    float z=-vv*.15643447-s*.98768834;
    // The top bevel recedes to z=.31 and the display lies at z=.334.
    // Let a continuous splash cross both, stopping at nearer furniture.
    bool setFace=z>.29 && z<.39 && abs(world.x-2.15)<.628 && abs(y-.86)<.374;
    glass=setFace && z>.332 && abs(world.x-2.15)<.60 && abs(y-.86)<.34;
    bezel=setFace&&!glass;
    shade=z>.16 && z<.68 && abs(world.x-.73)<.25 && abs(y-1.5)<.164;
    if(y<.11 || (z>.18 && !setFace && !shade))discard;
    receiver=z;
  }
  // Each jet travels from the actual impact. Unequal speeds between
  // adjacent directions keep separate patches arriving in quick succession.
  // The coordinates stay on the original plate even if a photo swings.
  if(age<.77){
    vec2 m=stainPx/445.82043;
    vec3 travel=vec3(m.x-.2,(2.3-m.y+.15643447*receiver)/.98768834,receiver)-origin;
    float angle=atan(travel.x,max(.02,travel.y));
    float lobe=sin(21.*angle+.7)+.48*sin(53.*angle+2.1);
    float flight=length(travel)*(.169+.020*lobe);
    float arrive=max(.263,flight+.022*(1.-ink)+.013*sin(30.*travel.x+7.*travel.y));
    ink*=smoothstep(arrive,arrive+.036,age);
    if(ink<.024)discard;
  }
  if(glass&&age<1.54){
    vec2 p=coord*vec2(1040.,585.);
    if(abs(p.x-484.)<3.2)ink=rivulet(p,ink,vec3(484.,381.,432.),vec2(.53,1.36));
    else if(abs(p.x-758.)<3.2)ink=rivulet(p,ink,vec3(758.,363.,416.),vec2(.45,1.54));
    else if(abs(p.x-800.)<3.2)ink=rivulet(p,ink,vec3(800.,322.,354.),vec2(.55,1.21));
    else if(abs(p.x-853.)<3.2)ink=rivulet(p,ink,vec3(853.,475.,505.),vec2(.62,1.32));
    if(ink<.024)discard;
  }
  vec3 surface=texelFetch(room,ivec2(gl_FragCoord.xy),0).rgb;
  if(enc>.5)surface*=surface*8.;
  float light=dot(surface,vec3(.46,.42,.12));
  if(attached>=0&&photoAt[attached].w==0.){
    // Detached glass gets light from the room and the normal, not the
    // changing TV or the floor underneath it.
    vec3 n=rotatePhoto(photoQ[attached],vec3(0.,0.,1.));
    light=.02+.19*lamp.r*(.28+.72*max(0.,dot(n,normalize(vec3(.58,1.58,.85)-world))))+.07*tv.r;
    surface=vec3(light,light*.63,light*.38);
  }
  bool hard=glass||bezel||attached>=0;
  // Fluid pools along the lower edge. Paper absorbs the fine surface
  // detail, while the smooth glass shows narrow vertical changes in depth.
  float vein=mottling(stainPx*vec2(.12,.028));
  float wash=mottling(stainPx*vec2(.037,.045)+vein*.69);
  float above=textureLod(pigment,coord-vec2(0.,2.)/extent,0.).r;
  float pool=max(0.,above-ink);
  if(shade)ink=1.-pow(1.-ink,4.6);
  if(glass)ink=pow(ink,.76);
  float depth=ink*(.76+.35*wash+.20*vein)+pool*.22*ink;
  // Light reflected from the film is separate from light transmitted by
  // the material behind it. A dark patch of hair in a photo should not
  // make the top of a wet drop go black.
  float bounce=lamp.r*(.18+.08*wash)+.042*tv.r;
  float reflection=mix(bounce,1.,light/(.27+light));
  vec3 body=mix(vec3(.114,.0041,.0055),vec3(.036,.0012,.0023),smoothstep(.22,1.22,depth))*reflection;
  vec3 extinction=glass?vec3(4.85,8.4,8.8):vec3(6.,9.,10.);
  vec3 through=surface*exp2(-extinction*depth);
  vec3 c=through+body*(1.-exp2(-4.3*depth));
  // A soft broken reflection at the lamp-facing edge. Keep its narrow
  // peak on glass and let the highlight die back as the paper absorbs it.
  float wet=smoothstep(.13,.60,slope)*smoothstep(.15,.59,ink);
  float gloss=hard?.127:shade?.009:.041;
  c+=vec3(1.,.72,.50)*wet*gloss*lamp.r*(.37+.88*vein);
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,1.);
}`;

const COUNT=640;
export class FinishSplash {
  constructor(gl,program,mask){
    this.gl=gl;
    this.shader=program(vertex,fragment(mask));
    this.drops=new Float32Array(COUNT*8);
    this.wall=program(wallVertex,wallFragment(mask));
    this.frames=new StainFrames();
    this.reset();
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,this.drops.byteLength,gl.DYNAMIC_DRAW);
    for(let i=0;i<2;i++){
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,i*16);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
  }
  get contacts(){return this.frames.contacts}
  reset(){
    this.origin=null;
    this.frames.reset();
  }
  burst(origin,floor){
    this.reset();
    const [x,y,z]=origin;
    let seed=8271;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    this.drops.set([0,0,0,0,0,.4,floor.height(x,z),0]);
    // Several connected jets, then separate radial beads. Bias upward and
    // across the open space above the sofa, with some reaching the back wall.
    let vx,vy,vz;
    for(let i=1;i<COUNT;i++){
      if(i>596){
        // Hit the crown after travelling out over the seat. The rear plane
        // is separate from the floor and never receives a floor decal.
        const up=4.62+random()*1.60;
        const t=(up+Math.sqrt(up*up-19.62*(1.025-y)))/9.81;
        const left=1.42+1.23*random();
        this.drops.set([(left-x)/t,up,(3.18-z)/t,.004+random()*.015,random()*.015,random(),-t,.015],i*8);
        continue;
      }
      const n=(i-1)%10, strand=i<=190;
      if(n===0||!strand){
        const angle=random()*2*Math.PI;
        const speed=.7+random()*3.05;
        vx=strand ? -2.96+random()*5.57 : Math.cos(angle)*speed;
        vy=strand ? 4.65+random()*1.72 : 1.37+random()*4.97;
        vz=strand ? -2.4+random()*4 : Math.sin(angle)*speed;
        if(!strand&&i%5===1)vz=-2.9-random()*1.85;
      }
      const k=strand ? .64+.042*n : 1;
      const dx=vx*k+(random()-.5)*.24, dy=vy*k, dz=vz*k;
      const duration=(dy+Math.sqrt(dy*dy+19.62*Math.max(y,0)))/9.81;
      const ground=floor.height(x+dx*duration,z+dz*duration);
      const size=strand ? .010+.022*random() : i<512 ? .003+.012*random()**2 : .002+.003*random();
      this.drops.set([dx,dy,dz,size,random()*.022,random(),ground,strand ? .034 : .008],i*8);
    }
    this.origin=origin;
    const gl=this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,this.drops);
  }
  draw(vp,lamp,tv,man,enc,floor,room,still,bind,effects,pigment){
    if(this.origin!==man.impactAt)this.burst(man.impactAt,floor);
    const age=still?4:Math.min(10,man.impactAge);
    const {gl}=this;
    const setup=({p,u})=>{
      gl.useProgram(p);
      bind(u);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,room);
      gl.uniform1i(u.room,1);
      gl.uniformMatrix4fv(u.vp,false,vp);
      gl.uniform3fv(u.lamp,lamp);
      gl.uniform3fv(u.tv,tv);
      gl.uniform3fv(u.origin,this.origin);
      gl.uniform1f(u.age,age);
      gl.uniform1f(u.enc,enc);
    };
    if(age>=.263){
      setup(this.wall);
      const u=this.wall.u;
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D,pigment);
      gl.uniform1i(u.pigment,2);
      this.frames.bind(gl,u,effects,age);
      gl.bindVertexArray(null);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,7);
    }
    setup(this.shader);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,COUNT);
    gl.bindVertexArray(null);
  }
}
