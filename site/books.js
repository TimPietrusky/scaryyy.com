import {roomMask,bindRoom} from './stage.js';
import {bindings,makeBindings} from './bindings.js';

// Three shelves measured in millimetres. Each row is an edition in the art
// palette, specified by thickness, cover height, depth and the forward edge
// of the spine. A signed angle gives the lean, or a full quarter-turn for
// a flat volume. In each stack the bottom album carries the next one.
const slots=[
  // Top shelf. The green trilogy was put back together, the last book
  // is propped against the large hardback. A short stack sits to its right.
  [ 77,324,236,395,  0], [57,289,193,416, 0], [54,289,193,407,0],
  [ 61,290,193,419,  0], [92,242,173,375, 0], [85,348,240,403,0],
  [ 56,301,217,423, 20],
  [ 76,391,272,394,-90], [48,357,254,420,-90], [56,296,187,372,-90],
  // Below the radio. A pair of folios, then a group packed from the right.
  [ 84,404,279,410, 90], [65,347,219,387,90],
  [ 70,309,212,402,-24], [93,343,236,421, 0], [52,265,180,368,0],
  [ 83,305,222,406,  0],
  // Bottom shelf. Large albums and two upright reference volumes.
  [ 93,463,307,419,-90], [71,387,282,387,-90],
  [101,349,228,384,  0], [68,316,230,423, 0],
];
// Choose accessible books across the different shelves. Pull the leaning
// copies before their supports, and the tops of stacks before the bottoms.
const order=[6,11,19,9,12,4,15,17,8,2,14,18,0,10,3,7,13,16,5,1];
export function shelvedBooks(){
  const editions=[];
  function put(edition,left,shelf,rise=0,above=null){
    const [width,height,depth,edge,degrees]=slots[edition];
    const a=degrees*Math.PI/180, c=Math.abs(Math.cos(a)), s=Math.abs(Math.sin(a));
    const span=c*width+s*height, tall=s*width+c*height;
    const home=(left+.5*span)/1000, base=(shelf+rise+.5*tall)/1000, rear=(edge-depth*.5)/1000;
    editions[edition]={edition,home,base,rear,shelf:shelf/1000,above,
      w:width/1000,h:height/1000,d:depth/1000,q:[0,0,Math.sin(.5*a),Math.cos(.5*a)],
      x:home,y:base,z:rear,age:null,landed:false,rest:false};
    return left+span;
  }
  let x=put(0,3234,1401);
  for(const id of [1,2,3,4,5])x=put(id,x+(id===4?8:2),1401,0,id===5?6:null);
  put(6,x,1401);
  put(7,4078,1401,0,8);
  put(8,4116,1401,76,9);
  put(9,4103,1401,124);
  put(10,3292,551,0,11);
  put(11,3336,551,84);
  x=put(12,4200,551);
  x=put(13,x,551,0,12);
  x=put(14,x+2,551);
  put(15,x+5,551);
  x=put(18,3362,126);
  x=put(19,x+1,126);
  put(16,x+2,126,0,17);
  put(17,x+11,126,93);
  return order.map((edition,i)=>({...editions[edition],i,
    scatter:Math.random()*2-1,sign:i%2?1:-1}));
}
export function dropBook(books,selected) {
  let b=selected??books.find(book=>book.age===null);
  if(!b || b.age!==null)return false;
  while(b.above!=null){
    const cover=books.find(other=>other.edition===b.above && other.age===null);
    if(!cover)break;
    b=cover;
  }
  b.age=0;
  return true;
}
// A broad album spine, a narrow upright and a leaning cover are very
// different targets. Measure in each binding's own plane, then give touch
// a little leeway in the gaps. A direct hit always beats a near miss.
export function shelfPick(books,live,view,box,clientX,clientY,pad){
  const {pitch,frameW}=live.meta.camera;
  const scale=box.width*view.zoom/frameW;
  let closest=null, best=pad/scale;
  for(const b of books){
    if(b.age!==null)continue;
    const [u,v]=live.onScreen([b.x,b.y,b.z+b.d/2],view);
    const x=(clientX-box.left-u*box.width)/scale;
    const y=(v*box.height+box.top-clientY)/(scale*Math.cos(pitch));
    const c=1-2*b.q[2]**2,s=2*b.q[2]*b.q[3];
    const dx=Math.abs(x*c+y*s)-b.w/2,dy=Math.abs(y*c-x*s)-b.h/2;
    const d=Math.hypot(Math.max(0,dx),Math.max(0,dy));
    if(d===0)return b;
    if(d<best){best=d;closest=b}
  }
  return closest;
}
// Six faces generated from a unit box. Binding, page edges, tooling and
// shadows use local coordinates so they follow the book through each turn.
const vertex=`#version 300 es
precision highp float;
uniform mat4 uVP;
in vec3 uSize,uCentre;
in vec4 rotation,uCloth;
uniform bool uShadow;
out vec3 local,normal,world;
flat out vec4 cloth;
out float height;
const vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),
  vec2(-1,-1),vec2(1,1),vec2(-1,1));
vec3 rotateProp(vec3 p) {
  return p+2.*cross(rotation.xyz,cross(rotation.xyz,p)+rotation.w*p);
}
void main(){
  cloth=uCloth;height=uCentre.y;
  int face=gl_VertexID/6;
  vec2 q=corners[gl_VertexID%6];
  vec3 n=vec3(0.);
  n[face/2]=face%2==0?1.:-1.;
  local=n+abs(n.yzx)*q.x+abs(n.zxy)*q.y;
  vec3 p=local*.5*uSize;
  p=rotateProp(p)+uCentre;
  // A rounded binding catches the side light. The box keeps the exact
  // dimensions used for the stack contacts and the page block.
  if(face==4)n.x=local.x*(uCloth.w>=40.?.26:.80);
  normal=rotateProp(n);
  if(uShadow){
    local=vec3(q,0.);
    p=vec3(uCentre.x,.002,uCentre.z)+vec3(q.x,0.,q.y)*(.066+max(uSize.y,uSize.z)*.5);
  }
  world=p;
  gl_Position=uVP*vec4(p,1.);
}`;
const fragment=`#version 300 es
precision highp float;
uniform vec3 uLamp,uTv;
uniform sampler2D uBindings;
flat in vec4 cloth;
in float height;
uniform float uEnc;
uniform bool uShadow;
in vec3 local,normal,world;
${roomMask}
out vec4 colour;
void main(){
  if(world.z>.46)clipRoom(world);
  if(uShadow){
    float a=(1.-smoothstep(.57,1.,max(abs(local.x),abs(local.y))))*.77*exp(-7.*height);
    colour=vec4(0.,0.,0.,a);
    return;
  }
  vec3 p=abs(local),cover=cloth.rgb;
  float edition=mod(cloth.w,20.);
  bool leather=cloth.w>=20.&&cloth.w<40.;
  bool paper=cloth.w>=40.;
  bool spine=local.z>.999;
  bool pages=!spine&&p.x<(paper?.935:.83)&&local.z<.915;
  float trim=0.;
  if(spine||local.x>.999){
    vec2 cell=192.*vec2(mod(edition,5.),floor(edition*.2));
    float x=spine?24.+local.x*22.:120.-local.z*68.;
    vec2 uv=cell+vec2(x,96.-local.y*93.);
    float print=texture(uBindings,uv/vec2(960.,768.)).r*2.-1.;
    trim=max(0.,print);
    vec3 foil=leather?vec3(.74,.49,.21):vec3(.71,.61,.41);
    cover=mix(cover*(1.+min(0.,print)*1.20),foil,trim);
  }
  if(spine){
    cover*=1.-.33*p.x*p.x-.21*smoothstep(.938,1.,p.y);
    cover+=vec3(.043,.029,.016)*smoothstep(.955,.999,p.y);
  }else if(pages){
    float edge=.71+.13*fract(edition*.319)+.07*sin(62.*local.x);
    cover=vec3(.48,.372,.226)*edge*(1.-.48*smoothstep(.70,.90,p.x));
  }else{
    float hinge=1.-smoothstep(.012,.065,abs(local.z-.87));
    cover*=1.-.33*hinge-.26*smoothstep(.93,1.,max(p.y,p.z));
  }
  vec3 n=normalize(normal),dir=normalize(vec3(-.72,.68,.46));
  float diffuse=.32+.68*max(0.,dot(n,dir));
  float sheen=max(0.,dot(n,normalize(vec3(-.38,.29,.88))));
  float shine=pow(sheen,22.)*(leather?.024:.008);
  vec3 c=cover*(diffuse*(uLamp*vec3(.102,.078,.060)+uTv*.030)+vec3(.001,.0012,.0018));
  if(!pages)c+=shine*(.4+trim)*uLamp*vec3(.16,.109,.066);
  // Reflected light in the recess is strongest closest to the lamp.
  float recess=mix(.88,.57,smoothstep(3.20,4.68,world.x));
  recess*=.61+.39*smoothstep(.20,.41,world.z);
  c*=mix(recess,1.,smoothstep(.46,1.12,world.z));
  // Use the print coverage tag from gallery.js for every opaque binding
  // and page. The actor blur skips these pixels, but not a soft shadow
  // above or a partially covered multisample edge.
  float coverage=uEnc>.5?254./255.:1.00390625;
  colour=vec4(uEnc>.5?sqrt(min(c/8.,1.)):c,coverage);
}`;

export class BookRenderer {
  constructor(gl,program){
    this.gl=gl;
    this.bindings=makeBindings(gl);
    this.program=program(vertex,fragment);
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    this.data=new Float32Array(bindings.length*14);
    gl.bufferData(gl.ARRAY_BUFFER,this.data.byteLength,gl.DYNAMIC_DRAW);
    for(const [name,n,offset] of [['uCentre',3,0],['uSize',3,3],['uCloth',4,6],['rotation',4,10]]){
      const i=gl.getAttribLocation(this.program.p,name);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,56,offset*4);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
  }
  draw(vp,lamp,tv,books,enc,live,view){
    const {gl,program:{p,u}}=this;
    gl.useProgram(p);
    bindRoom(gl,u,live,view);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,this.bindings);
    gl.uniform1i(u.uBindings,1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    let front=0, back=0;
    for(const b of books)if(!b.burstPages)back++;
    const visible=back;
    for(const b of books) {
      if(b.burstPages)continue;
      let i=14*(b.age!==null && b.y<.35?front++:--back);
      const data=this.data;
      data[i++]=b.x;data[i++]=b.y;data[i++]=b.z;
      data[i++]=b.w;data[i++]=b.h;data[i++]=b.d;
      data.set(bindings[b.edition],i);data.set(b.q,i+4);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER,0,this.data);
    gl.uniformMatrix4fv(u.uVP,false,vp);
    gl.uniform3fv(u.uLamp,lamp);
    gl.uniform3fv(u.uTv,tv);
    gl.uniform1f(u.uEnc,enc);
    if(front){
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(u.uShadow,1);
      gl.drawArraysInstanced(gl.TRIANGLES,0,6,front);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
    gl.uniform1i(u.uShadow,0);
    gl.drawArraysInstanced(gl.TRIANGLES,0,36,visible);
    gl.bindVertexArray(null);
  }
}

