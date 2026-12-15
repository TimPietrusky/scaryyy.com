// The book is gone on the contact tick. Paper has much more drag than
// the torn boards. None of the strips participate in gameplay contacts.
import {roomMask,bindRoom} from './stage.js';
import {bindings} from './bindings.js';
import {sideTable} from './debris.js';

const strips=30, boards=4, stride=24, hz=90;
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
const tau=2*Math.PI;
const grain=.025, cols=200, rows=174;
const index=(x,z)=>Math.round(z/grain)*cols+Math.round(x/grain);
const ground=(x,z)=>Math.abs(x-2.175)<1.025 && Math.abs(z-2.15)<.9?.0265:0;

// A local height field stores the actual landed footprints. A sheet can
// drape over two stacks and the rug edge. Only landing updates this field.
function lay(p,heights,data) {
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw);
  const a=p.w*.5,b=p.h*.5;
  const radius=Math.hypot(a,b);
  const thickness=p.cover?.0048:.0019;
  for(let j=0;j<3;j++)for(let i=0;i<3;i++){
    const u=(i-1)*a,v=(j-1)*b;
    const x=p.x+u*c-v*s, z=p.z+u*s+v*c;
    const lift=heights[index(x,z)]||0;
    data[p.offset+15+j*3+i]=ground(x,z)+lift+thickness;
  }
  for(let y=Math.floor((p.z-radius)/grain);y<=Math.ceil((p.z+radius)/grain);y++){
    for(let x=Math.floor((p.x-radius)/grain);x<=Math.ceil((p.x+radius)/grain);x++){
      const dx=x*grain-p.x,dz=y*grain-p.z;
      if(Math.abs(c*dx+s*dz)<=a && Math.abs(c*dz-s*dx)<=b)
        heights[y*cols+x]+=thickness;
    }
  }
}

function advance(p,heights,data) {
  const dt=1/hz, t=++p.frame*dt;
  const phase=p.phase+t*p.beat;
  const flutter=Math.sin(phase);
  const drag=p.cover?.7:3.3+1.25*flutter;
  p.vx+=(Math.cos(phase)*p.wind-drag*p.vx)*dt;
  p.vz+=(Math.sin(phase+.4)*p.wind-drag*p.vz)*dt;
  p.vy-=dt*(9.81+p.vy*(p.cover?.5:p.vy>0?3.5:6.9+flutter*2.7));
  p.x+=dt*p.vx;
  p.y+=dt*p.vy;
  p.z+=dt*p.vz;
  p.yaw+=dt*(p.spin/(1+3*t)+flutter);
  if(p.x<.56||p.x>4.55){p.x=clamp(p.x,.56,4.55);p.vx*=-.4}
  if(p.z<.64||p.z>4){p.z=clamp(p.z,.64,4);p.vz*=-.4}
  const roof=Math.min(2.46,1.96+.157*p.z);
  if(p.y>roof){p.y=roof;p.vy=-Math.abs(p.vy)*.22}

  // Slip off the nearest edge of a cushion or the table. Cap the
  // sideways motion so a page landing centrally never teleports.
  if(p.y<1.10 && p.x>1.22 && p.x<3.08 && p.z>2.42 && p.z<3.53){
    const dx=p.x-2.15,dz=p.z-2.975;
    if(p.y-dt*p.vy>=1.10 || p.onBack){
      p.onBack=true;
      p.y=1.10;p.vy=0;
    }
    if(dx<0 && .93+dx<.555-Math.abs(dz)){
      p.x=Math.max(1.22,p.x-dt*1.35);p.vx=-.4;
    }else{
      p.z=clamp(p.z+Math.sign(dz)*dt*1.35,2.42,3.53);
      p.vz=Math.sign(dz)*.4;
    }
  }else p.onBack=false;
  if(p.y<.74){
    const dx=p.x-sideTable.x,dz=p.z-sideTable.z;
    const distance=Math.hypot(dx,dz),r=sideTable.r+.085;
    if(distance<r){
      // The narrow slit on the sofa side is smaller than a page.
      const a=clamp(Math.atan2(dz,dx),-2.13,2.13);
      const step=Math.min(r-distance,dt*1.3);
      p.x+=Math.cos(a)*step;
      p.z+=Math.sin(a)*step;
      p.vx=Math.cos(a)*.32;p.vz=Math.sin(a)*.32;
      if(p.y-dt*p.vy>=.74 || p.onTable){
        p.onTable=true;
        p.y=.74;p.vy=0;
      }
    }else p.onTable=false;
  }
  const floor=ground(p.x,p.z)+heights[index(p.x,p.z)];
  if(p.y<=floor+.004 && p.vy<0){
    p.settled=true;
    p.y=floor;
    lay(p,heights,data);
  }
}

export class PaperPile {
  constructor(){
    this.data=new Float32Array(bindings.length*(strips+boards)*stride);
    this.heights=new Float32Array(rows*cols);
    this.clear();
  }
  clear(){
    this.heights.fill(0);
    this.flying=[];
    this.count=0;
    this.events=0;
    this.first=null;
  }
  scatter(event){
    let seed=event.seed>>>0;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const [x,y,z]=event.point,[vx,vy,vz]=event.incoming;
    const book=event.book;
    const colour=bindings[book.edition];
    const start=tau*rand();
    for(let i=0;i<strips+boards;i++){
      const cover=i>=strips;
      const cut=cover?.53+rand()*.32:i%6===0?.34:.60+rand()*.38;
      const w=book.d*cut,h=book.h*(cover?.4:.9)*(.64+.36*rand());
      const angle=start+2.399963*i;
      // A few leaves peel off near the spine. The rest take the full
      // impulse and a small part of the book's incoming momentum.
      const speed=(cover?1.7:2.1)*(.35+rand()*2.2);
      const offset=this.count++*stride;
      const p={event,offset,cover,x,y,z,w,h,frame:0,settled:false,
        vx:Math.cos(angle)*speed+.075*vx,vy:.065*vy+rand()*6.3-1.6,
        vz:Math.sin(angle)*speed+.075*vz,wind:cover?0:4+rand()*9,
        phase:tau*rand(),beat:9+rand()*9,yaw:angle,spin:rand()*18-9};
      this.flying.push(p);
      const tone=.58+rand()*.42;
      this.data.set([w,h,cover?1:0,p.phase],offset+7);
      this.data.set(cover?colour:[.80*tone,.705*tone,.528*tone,0],offset+11);
    }
  }
  update(events,still){
    if(this.first!==events[0] || events.length<this.events){
      this.clear();
      this.first=events[0];
    }
    while(this.events<events.length)this.scatter(events[this.events++]);
    if(!this.flying.length)return false;
    let active=0;
    for(const p of this.flying) {
      const t=still?6:Math.min(6,p.event.age);
      const target=Math.round(t*hz);
      while(!p.settled && p.frame<target)advance(p,this.heights,this.data);
      const i=p.offset,d=this.data;
      d[i]=p.x;d[i+1]=p.y;d[i+2]=p.z;
      d[i+3]=p.yaw;d[i+4]=p.phase+p.beat*t;
      d[i+5]=p.settled?0:clamp((p.y-ground(p.x,p.z))/.33,0,1);
      d[i+6]=p.settled?1:0;
      d[i+14]=Math.max(0,1-t/.105);
      if(!p.settled)this.flying[active++]=p;
    }
    this.flying.length=active;
    return true;
  }
}

const vertex=`#version 300 es
uniform mat4 vp;
uniform bool shadow;
layout(location=0) in vec3 centre;
layout(location=1) in vec4 spin;
layout(location=2) in vec4 size;
layout(location=3) in vec4 tint;
layout(location=4) in vec3 nearRow;
layout(location=5) in vec3 midRow;
layout(location=6) in vec3 farRow;
out vec3 world;
out vec2 uv;
flat out vec4 paper;
flat out float shade;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float edge(vec3 row, float u){return mix(row.y,u<0.?row.x:row.z,abs(u));}
void main(){
  int id=gl_VertexID;
  vec2 q=vec2(id%5,id/5)*.5-1.;
  float phase=spin.y,k=spin.z;
  bool board=size.z>.5;
  paper=vec4(tint.rgb+vec3(.50,.023,.012)*tint.a,size.z);
  uv=q;
  vec2 cut=q;
  cut.x+=max(0.,q.x)*(.07*sin(8.*q.y+size.w)-.06)*(board?1.65:1.);
  if(board)cut.y-=.40*(1.+q.x)*max(0.,cut.y);
  vec2 sheet=cut*.5*size.xy;
  float lift=board?0.:(.003+k*.040)*(.5+.5*cos(cut.y*3.+phase+cut.x));
  vec3 p=vec3(sheet.x,lift,sheet.y);
  if(!shadow){
    p.yz=turn(k*(2.6*sin(.64*phase)+.61*cos(phase)))*p.yz;
    p.xy=turn(k*(1.55*sin(phase*.74)+.33*cos(size.w)))*p.xy;
  }else{
    p.xz*=1.24;
    p.y=0.;
  }
  p.xz=turn(spin.x)*p.xz;
  world=centre+p;
  float y=mix(edge(midRow,q.x),edge(q.y<0.?nearRow:farRow,q.x),abs(q.y));
  shade=spin.w>.5?.62:.42*exp(-centre.y*8.);
  if(spin.w>.5)world.y=y+(shadow?-.001:p.y);
  else if(shadow)world.y=.004;
  gl_Position=vp*vec4(world,1.);
}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
${roomMask}
uniform vec3 lamp,tv;
uniform float enc;
uniform bool shadow;
in vec3 world;
in vec2 uv;
flat in vec4 paper;
flat in float shade;
out vec4 colour;
void main(){
  vec3 n=normalize(cross(dFdx(world),dFdy(world)));
  clipRoom(world);
  if(shadow){
    float a=shade*(1.-smoothstep(.59,1.,max(abs(uv.x),abs(uv.y))));
    colour=vec4(0.,0.,0.,a);
    return;
  }
  if(n.z<-.158*n.y)n=-n;
  // Thin paper transmits warm light and picks up moving colour from the TV.
  float left=1.-smoothstep(.7,4.6,world.x);
  float incidence=dot(n,normalize(vec3(-.72,.74,.46)));
  vec3 ink=paper.rgb;
  if(paper.a<.5){
    vec2 q=abs(uv);
    float line=uv.y*8.;
    float text=1.-smoothstep(.72,.76,q.y);
    text*=1.-smoothstep(.65,.69,q.x+.36*step(.91,fract(floor(line)*.683)));
    float fade=1.-smoothstep(.25,1.,fwidth(line));
    ink*=1.-text*(.12+fade*.29*step(.61,fract(line)));
  }else ink*=1.-.33*smoothstep(.86,1.,abs(uv.y));
  float lit=.39+.66*max(0.,incidence)+.13*max(0.,-incidence);
  vec3 c=ink*(lit*lamp*vec3(.39,.27,.15)*(.53+.82*left)+tv*.058+vec3(.005,.007,.012));
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,enc>.5?254./255.:1.00390625);
}`;

// A 5 × 5 bent grid per sheet. All bursts share a single instance buffer,
// including older piles. Once at rest only the light uniforms can change.
export class PageRenderer {
  constructor(gl,program){
    this.gl=gl;
    this.pile=new PaperPile();
    this.program=program(vertex,fragment);
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,this.pile.data.byteLength,gl.DYNAMIC_DRAW);
    let offset=0;
    for(const [i,n] of [3,4,4,4,3,3,3].entries()){
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,4*stride,offset*4);
      gl.vertexAttribDivisor(i,1);
      offset+=n;
    }
    const idx=[];
    for(let i=0;i<20;i++)if(i%5!==4)idx.push(i,i+1,i+5,i+5,i+1,i+6);
    this.elements=gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint8Array(idx),gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }
  draw(vp,lamp,tv,fx,enc,live,view){
    if(!fx.paperBursts?.length){
      if(this.pile.count)this.pile.clear();
      return;
    }
    const {gl,program:{p,u},pile}=this;
    if(pile.update(fx.paperBursts,fx.still)){
      gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,pile.data,0,pile.count*stride);
    }
    gl.useProgram(p);
    bindRoom(gl,u,live,view);
    gl.uniformMatrix4fv(u.vp,false,vp);
    gl.uniform3fv(u.lamp,lamp);
    gl.uniform3fv(u.tv,tv);
    gl.uniform1f(u.enc,enc);
    gl.bindVertexArray(this.vao);
    gl.uniform1i(u.shadow,0);
    gl.drawElementsInstanced(gl.TRIANGLES,96,gl.UNSIGNED_BYTE,0,pile.count);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1i(u.shadow,1);
    gl.drawElementsInstanced(gl.TRIANGLES,96,gl.UNSIGNED_BYTE,0,pile.count);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
