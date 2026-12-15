import {FinishSplash} from './finish-splash.js';
import {Spectral} from './spectral.js';
import {propTip} from './prop-tip.js';
// Compare live props against the static room at the same parallax offset.
export const roomMask=`
uniform sampler2D depthTex;
uniform vec4 eye;
uniform vec2 span,drift;
uniform float pivot;
void clipRoom(vec3 world){
  vec2 uv=vec2(world.x+.2,2.3-.98768834*world.y+.15643447*world.z)*445.82043/vec2(2560.,1440.);
  float mine=(dot(world,eye.xyz)-eye.w-span.x)/(span.y-span.x);
  vec2 base=uv-drift*(mine-pivot);
  for(int i=0;i<2;i++){
    vec2 d=texelFetch(depthTex,ivec2(clamp(uv,0.,.99999)*vec2(textureSize(depthTex,0))),0).rg;
    float front=dot(d,vec2(65280.,255.))/65535.;
    if(i==1 && front<mine-.003)discard;
    uv=base+drift*(front-pivot);
  }
}`;
export function bindRoom(gl,u,live,view){
    const {camera,depth16}=live.meta;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,live.pictures.depth16);
    gl.uniform1i(u.depthTex,0);
    gl.uniform4f(u.eye,...camera.forward,camera.along);
    gl.uniform2f(u.span,depth16.near,depth16.far);
    gl.uniform2fv(u.drift,view.shear);
    gl.uniform1f(u.pivot,view.pivot);
}
// The door meets the back wall at the left jamb. The leaf,
// handle and wrist all use the same local coordinates in metres.
// Leave a strip of the back wall beyond the bookcase cornice (x=4.75).
export const DOOR_SHIFT=.175;
const hinge=[5.288+DOOR_SHIFT,0,2.17], angle=1.112;
function point(o,a,x,y,z) {
  return [o[0]+x*Math.cos(a)-z*Math.sin(a),o[1]+y,o[2]+x*Math.sin(a)+z*Math.cos(a)];
}
export function latch(open,pull) {
  const r=-.52*pull;
  return point(hinge,angle+open*1.35,-.95+.105*Math.cos(r),1.032+.105*Math.sin(r),.139);
}
export function brace(open){
  return point(hinge,angle+open*1.35,-.75,1.48,.065);
}
const vert=`#version 300 es
uniform mat4 vp;
uniform int hardware;
layout(location=0) in vec3 centre;
layout(location=1) in vec3 size;
layout(location=2) in vec3 ink;
layout(location=3) in vec3 pose;
out vec3 local,n,material,world;
out float glow;
const vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
mat2 spin(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
  int side=(gl_VertexID/6)%6;
  vec2 q=corners[gl_VertexID%6];
  n=vec3(0.); n[side/2]=side%2==0?1.:-1.;
  local=n+abs(n.yzx)*q.x+abs(n.zxy)*q.y;
  vec3 p=local*.5*size;
  if(hardware>0){
    // Revolve the rose, shank and lever, with radiused caps.
    int slice=gl_VertexID/6;
    float a=6.2831853*(float(slice%20)+.5+.5*q.x)/20.;
    float t=(float(slice/20)+.5+.5*q.y)/6.;
    float z=(t-.5)*2.;
    float profile=max(0.,(abs(z)-.66)/.34);
    float radius=sqrt(max(0.,1.-profile*profile));
    vec2 radial=vec2(cos(a),sin(a));
    n=vec3(radial*radius,sign(z)*profile);
    local=vec3(radial*radius,z);
    if(hardware==2){local=local.zyx;n=n.zyx;}
    p=local*.5*size;
  }
  p.xy=spin(pose.y)*p.xy;n.xy=spin(pose.y)*n.xy;
  p.xz=spin(pose.x)*p.xz;n.xz=spin(pose.x)*n.xz;
  material=ink;glow=pose.z;
  world=centre+p;
  // Give the side wall the convergence of the reference camera,
  // anchored to the floor and lever as the door swings.
  if(glow<0. || hardware>0)world.y+=max(0.,world.y-1.04)*clamp(world.z-1.28,-.45,1.15)*.29;
  gl_Position=vp*vec4(world,1.);
  // The garden is a distant backdrop projected into the opening. Keep
  // its framing, but let Jo cross the sill in front of it. The jamb,
  // threshold and moving door still use their real depth.
  if(glow < -2.5)gl_Position.z=gl_Position.w;
}`;
const frag=`#version 300 es
precision highp float;
in vec3 local,n,material,world;
${roomMask}
in float glow;
uniform vec3 lamp,tv;
uniform sampler2D garden;
uniform float enc;
out vec4 colour;
void main(){
  if(glow>=0. && world.x<4.64)clipRoom(world);
  float l=.19+.81*max(0.,dot(n,normalize(vec3(-.72,.87,.38))));
  float vein=local.x*67.+sin(local.y*3.+local.x*18.);
  if(glow<0.)vein=world.z*168.+world.x*90.+sin(world.y*3.+local.x*6.)*1.8;
  float grain=1.+.055*sin(vein)+.03*sin(5.*vein);
  vec3 c=material*(l*grain*(lamp*vec3(.11,.072,.054)+tv*.037)+vec3(.003,.004,.008)+max(0.,glow));
  if(glow<0.)c*=.46+.28*smoothstep(0.,.39,world.y)+.11*sin(vein*.23);
  if(glow< -1.5){
    float stripe=.94+.055*cos(44.*world.z)+.018*sin(235.*world.z);
    c=material*stripe*(vec3(.045,.033,.026)*lamp+tv*.003+vec3(.001,.0012,.002));
    c*=.64+.36*smoothstep(.0,.32,world.y);
  }
  if(material.r>.88 && glow==0.){
    vec3 normal=normalize(n);
    float reflection=dot(normal,normalize(vec3(-.6,.56,.58)));
    float shine=pow(max(0.,reflection),24.)+.4*pow(1.-abs(normal.y-.25),12.);
    c=vec3(.35,.188,.055)*(.065+.12*max(0.,normal.y)+.72*shine)*(.16+.84*lamp.r)+tv*.009;
  }
  if(glow< -2.5){
    // Keep the horizon level through the foreshortened door.
    vec2 uv=vec2((world.x-5.01)*1.95,(2.14-.98768834*world.y+.15643447*world.z)/2.55);
    vec3 dusk=texture(garden,uv).rgb;
    c=dusk*dusk*.39;
  }
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,1.);
}`;

// A narrow slice of the street beyond the porch. Paint once at startup.
function gardenView(gl){
  const canvas=document.createElement('canvas');
  canvas.width=256;canvas.height=1280;
  const g=canvas.getContext('2d');
  let seed=931;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function rect(x,y,w,h,c){g.fillStyle=c;g.fillRect(x,y,w,h);}
  function line(x,y,x1,y1,w,c){
    g.beginPath();g.moveTo(x,y);g.lineTo(x1,y1);g.strokeStyle=c;g.lineWidth=w;g.stroke();
  }
  function fade(y,end,a,b){
    const f=g.createLinearGradient(0,y,0,end);
    f.addColorStop(0,a);f.addColorStop(1,b);rect(0,y,256,end-y,f);
  }
  function haze(x,y,r,c){
    const f=g.createRadialGradient(x,y,0,x,y,r);f.addColorStop(0,c);f.addColorStop(1,'transparent');
    rect(x-r,y-r,2*r,2*r,f);
  }
  fade(0,745,'#192437','#9ab0bb');
  haze(65,400,240,'#a5bac899');
  function branch(x,y,a,s,w,c){
    const x1=x+s*Math.sin(a),y1=y-s*Math.cos(a);
    line(x,y,x1,y1,w,c);
    if(w<1)return;
    branch(x1,y1,a+rand()*.5-.25,s*.81,w*.73,c);
    branch(x1,y1,a+(rand()<.5?-1:1)*(.35+.6*rand()),s*.64,w*.59,c);
  }
  for(let i=0;i<14;i++)branch(rand()*256,750,rand()*.4-.2,55+rand()*55,6+rand()*9,'#35486199');
  // Neighbour's eaves, divided windows and light behind the curtains.
  rect(-5,620,113,139,'#273543');
  for(let y=622;y<743;y+=8)rect(0,y,106,1,'#42505a');
  rect(13,528,25,78,'#243444');
  line(-20,550,119,626,18,'#182633');
  for(let i=0;i<66;i++)rect(0,561+i,i*1.8,1.25,'#253441');
  for(const x of [3,57]){
    rect(x-5,635,35,55,'#17202b');
    for(let i=0;i<2;i++)for(let j=0;j<2;j++)
      rect(x+i*14,640+j*22,11,19,x>5?(i?'#d2965c':'#f6ba76'):'#405467');
    rect(x-6,685,37,4,'#59616a');
  }
  haze(69,659,88,'#ffb04e44');
  fade(735,1280,'#506372','#0b1118');
  for(let i=0;i<400;i++)rect(rand()*256,735+rand()*510,rand()*69,rand()*2,'#0e161f55');
  for(let i=0;i<140;i++)rect(51+rand()*37-rand()*27,737+rand()*44,rand()*21,1,'#e3ac6699');
  // A damp path and the rails of the garden fence.
  line(-20,787,292,792,11,'#17202b');
  line(-20,843,292,858,14,'#171e27');
  for(let x=-7;x<278;x+=34){
    const y=748+x*.06;
    rect(x,y,18,128,'#111a22');rect(x,y,3,118,'#384655');
    rect(x-2,y,22,6,'#293948');rect(x-2,y,22,2,'#657789');
  }
  for(let y=876;y<1280;y+=50+(y-870)*.33){
    line(0,y,256,y+13,5,'#141e2b');line(0,y+3,256,y+16,2,'#495969');
  }
  branch(175,911,-.07,228,38,'#0a1119');
  branch(-24,865,.03,177,24,'#111b24');
  line(184,984,119,895,29,'#0d191e');
  line(122,898,66,871,11,'#101d24');
  line(13,878,-10,822,37,'#0d191e');
  for(let i=0;i<420;i++){
    const x=rand()*280,y=818+rand()*124-45*Math.cos(x*.033)+x*.18;
    line(x,y,x+rand()*24-12,y-12,9,rand()<.8?'#0c161b':'#19282c');
  }
  fade(1075,1280,'#30292200','#352c27');
  const tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  return tex;
}

export class Stage {
  constructor(gl,program) {
    this.gl=gl;
    this.program=program(vert,frag);
    this.garden=gardenView(gl);
    this.spectral=new Spectral(gl,program,roomMask);
    this.splash=new FinishSplash(gl,program,roomMask);
    this.data=new Float32Array(128*12);
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,this.data.byteLength,gl.DYNAMIC_DRAW);
    for(let i=0;i<4;i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,3,gl.FLOAT,false,48,12*i);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
  }
  block(at,w,h,d,c,a=0,r=0,emit=0) {
    this.data.set([...at,w,h,d,...c,a,r,emit],this.count++*12);
  }
  door(open,pull) {
    const a=angle+open*1.35;
    const wood=[.226,.104,.052],trim=[.34,.174,.084],dark=[.054,.024,.016],brass=[.91,.54,.18];
    const part=(x,y,z,w,h,d,c)=>this.block(point(hinge,a,x,y,z),w,h,d,c,a,0,-1);
    const fixed=(x,y,z,w,h,d,c)=>this.block(point(hinge,angle,x,y,z),w,h,d,c,angle,0,-1);
    // One uninterrupted panel from the bookcase to the latch jamb.
    // The skirting follows the same plane all the way to the casing.
    const jamb=point(hinge,angle,-1.11,0,.087);
    const dx=jamb[0]-4.766,dz=jamb[2]-.04;
    const run=Math.hypot(dx,dz),wallAngle=Math.atan2(dz,dx);
    const wall=(y,h,d,c)=>this.block([4.766+dx/2,y,.04+dz/2],run,h,d,c,wallAngle,0,-2);
    const paper=[.26,.162,.09];
    wall(1.38,2.77,.008,paper);
    wall(.058,.116,.031,[.315,.217,.132]);
    wall(.115,.012,.034,[.363,.259,.157]);
    this.block([hinge[0]-.04,2.38,.05],1.12,.68,.018,paper,0,0,-2);
    for(const x of [-1.108,.026]){
      fixed(x,1.1,0,.068,2.20,.148,dark);
      fixed(x,1.1,.078,.061,2.20,.018,wood);
      fixed(x,1.1,.092,.032,2.20,.015,trim);
    }
    fixed(-.54,2.207,.034,1.20,.105,.134,wood);
    fixed(-.54,2.254,.075,1.22,.025,.067,trim);
    this.block(point(hinge,angle,-.54,1.094,-.046),1.09,2.19,.004,dark,angle,0,-3);
    fixed(-.54,.014,.025,1.11,.028,.21,trim);
    part(-.54,1.086,0,1.074,2.17,.064,wood);
    for(const [y,h] of [[.5,.75],[1.557,.912]])for(const x of [-.747,-.333]){
      part(x,y,.031,.353,h,.006,dark);
      part(x,y,.037,.339,h-.018,.009,trim);
      part(x,y,.042,.312,h-.05,.01,[.105,.045,.023]);
      part(x,y,.05,.286,h-.092,.012,[.27,.136,.068]);
      part(x,y,.058,.259,h-.121,.012,wood);
    }
    part(-.95,1.009,.036,.061,.162,.012,[.118,.064,.022]);
    part(-.95,1.009,.044,.051,.15,.008,[.54,.32,.13]);
    part(-.95,.969,.051,.008,.024,.008,dark);
    this.metal={a,pull,brass};
  }
  handle(){
    const {a,pull,brass}=this.metal;
    const rose=(z,r,d)=>this.block(point(hinge,a,-.95,1.032,z),r,r,d,brass,a);
    this.count=0;
    rose(.05,.088,.023);rose(.065,.067,.022);rose(.098,.034,.084);rose(.137,.048,.045);
    this.batch(1);
    this.count=0;
    const r=-.52*pull;
    const lever=(x,w,h)=>this.block(point(hinge,a,-.95+x*Math.cos(r),1.032+x*Math.sin(r),.139),w,h,h,brass,a,r);
    lever(.09,.217,.032); lever(.16,.063,.041);
    this.batch(2);
  }
  batch(kind){
    const {gl,program:{u}}=this;
    if(!kind){
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,this.garden);
      gl.uniform1i(u.garden,1);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.uniform1i(u.hardware,kind);
    gl.bufferSubData(gl.ARRAY_BUFFER,0,this.data,0,this.count*12);
    gl.drawArraysInstanced(gl.TRIANGLES,0,kind?720:36,this.count);
  }
  prop(man) {
    const f=man.defiance, now=man.elapsed, held=man.hasProp;
    this.halo=null;
    // Nothing peeks through the sofa before his hand lifts it.
    if(!man.hooks.game || ((!held || man.dead) && !f?.cast)) return;
    let at=held&&!f?.cast?man.propOrigin:null, a=man.propAngle, r=0;
    if(f?.cast) {
      const t=Math.min(1,(now-f.cast.time)/.77);
      const {origin,end}=f.cast;
      at=origin.map((v,i)=>v+(end[i]-v)*t);
      at[1]+=3.8*t*(1-t)+.115*t;
      r=3*Math.PI*t;
      a=f.cast.angle+t*3.3;
    }
    // At book contact the light has already reached its endpoint.
    const book=man.bookBeam;
    const age=book ? .09 : f?.beam && !f.cast ? now-f.litAt : -1;
    const tip=propTip(at,a,r);
    this.halo={origin:at,tip,a,r,now,age,charge:f?.cast?0:.43+.12*Math.sin(now*6),
      goal:book ?? (age>=0?f.beam:tip)};
  }
  draw(vp,lamp,tv,man,enc,live,view,room,still,effects,pigment) {
    this.count=0;
    this.door(man?.doorOpen||0,man?.pull||0);
    this.halo=null;
    if(man?.ready)this.prop(man);
    const {gl,program:{p,u}}=this;
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    bindRoom(gl,u,live,view);
    gl.uniformMatrix4fv(u.vp,false,vp);
    gl.uniform3fv(u.lamp,lamp);
    gl.uniform3fv(u.tv,tv);
    gl.uniform1f(u.enc,enc);
    this.batch(0);
    this.handle();
    gl.bindVertexArray(null);
    if(man?.impactAt)this.splash.draw(vp,lamp,tv,man,enc,live.floor,room,still,u=>bindRoom(gl,u,live,view),effects,pigment);
    else if(this.splash.origin)this.splash.reset();
    if(this.halo)this.spectral.draw(vp,lamp,enc,this.halo,u=>bindRoom(gl,u,live,view));
  }
}
