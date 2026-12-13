import {roomMask,bindRoom} from './stage.js';
// A volume keeps its identity from shelf to floor. Short books come
// from the lower shelves; the top row has a range of taller spines.
const cloths=[[.28,.062,.032],[.038,.106,.075],[.24,.104,.047],[.12,.046,.023],[.056,.054,.064]];
// Uneven runs of spines leave space on each of the three shelves.
// Interleave rows to avoid releasing adjacent volumes together.
const slots=[8,27,41,2,20,45,13,31,34,9,21,40,1,29,46,3,19,35,14,30];
export function shelvedBooks(){
  return slots.map((slot,i)=>{
    const row=Math.floor(slot/17);
    const home=3.264+(slot%17)*.085+(row===2?.045:0);
    const shelf=[.126,.551,1.401][row];
    const w=.051+((slot*17)%29)*.001, h=.25+(slot*37%83)*.001, d=.198+(slot*13%31)*.001;

    return {i,home,shelf,w,h,d,q:[0,0,0,1],
      scatter:Math.random()*2-1,sign:i%2?1:-1,cloth:cloths[slot%5],
      x:home,y:shelf+h/2,z:.424-d/2,age:null,landed:false,rest:false};
  });
}
export function dropBook(books) {
  const b=books.find(book=>book.age===null);
  if(!b)return false;
  b.age=0;
  return true;
}
// Six faces generated from a unit box. Binding, page edges, tooling and
// shadows use local coordinates so they follow the book through each turn.
const vertex=`#version 300 es
precision highp float;
uniform mat4 uVP;
in vec3 uSize,uCentre,uCloth;
in vec4 rotation;
uniform bool uShadow;
out vec3 local,normal,world,cloth;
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
in vec3 cloth;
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
  vec3 p=abs(local), leather=cloth;
  vec3 gilt=vec3(.65,.39,.115);
  if(local.z>.999){
    float rib=min(abs(p.y-.7),abs(p.y-.83));
    leather*=1.-.55*p.x*p.x;
    leather=mix(leather,gilt,1.-smoothstep(.009,.025,rib));
    if(abs(local.y-.32)<.17)leather*=.52;
  }else if(p.x>.999){
    float border=max(p.y,p.z);
    leather*=1.-.42*smoothstep(.86,1.,border);
    leather=mix(leather,gilt,.48*(1.-smoothstep(.006,.026,abs(border-.78))));
    if(p.y+p.z*.7<.135)leather=gilt;
  }else if(p.x<.83 && local.z<.94){
    leather=vec3(.5,.36,.19)*(.84+.12*sin(local.x*56.));
  }
  float floorLight=smoothstep(.44,1.1,world.z);
  float light=.18+.82*max(0.,dot(normal,normalize(vec3(-.72,.87,.38))));
  vec3 c=leather*(light*(uLamp*vec3(.083,.051,.035)+uTv*.026)+vec3(.0009,.001,.0016));
  c*=mix(.47,1.,floorLight);
  colour=vec4(uEnc>.5?sqrt(min(c/8.,1.)):c,1.);
}`;

export class BookRenderer {
  constructor(gl,program){
    this.gl=gl;
    this.program=program(vertex,fragment);
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    this.data=new Float32Array(slots.length*13);
    gl.bufferData(gl.ARRAY_BUFFER,this.data.byteLength,gl.DYNAMIC_DRAW);
    for(const [name,n,offset] of [['uCentre',3,0],['uSize',3,3],['uCloth',3,6],['rotation',4,9]]){
      const i=gl.getAttribLocation(this.program.p,name);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,52,offset*4);
      gl.vertexAttribDivisor(i,1);
    }
    gl.bindVertexArray(null);
  }
  draw(vp,lamp,tv,books,enc,live,view){
    const {gl,program:{p,u}}=this;
    gl.useProgram(p);
    bindRoom(gl,u,live,view);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    let front=0, back=books.length;
    for(const b of books) {
      let i=13*(b.age!==null && b.y<.35?front++:--back);
      const data=this.data;
      data[i++]=b.x;data[i++]=b.y;data[i++]=b.z;
      data[i++]=b.w;data[i++]=b.h;data[i++]=b.d;
      data.set(b.cloth,i);data.set(b.q,i+3);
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
    gl.drawArraysInstanced(gl.TRIANGLES,0,36,books.length);
    gl.bindVertexArray(null);
  }
}

