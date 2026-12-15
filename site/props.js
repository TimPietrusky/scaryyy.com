// The actual Blender vertices, in the same depth-tested layer as the actors.
// During the offline bake each prop saw the room lights but no other camera-
// visible surfaces. The material coordinates stay attached as vertices move.
import {BookRenderer} from './books.js';
import {PageRenderer} from './pages.js';
import {mug} from './room-effects.js';
import {mesh,vertices,batches} from './assets/moving.js';
import {positions,indices} from './assets/table.js';

// The table is already lit in all the room passes. Its matching Blender
// geometry supplies only depth for the live door and props behind the rim.
const tableVertex = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
void main(){gl_Position=uVP*vec4(aPos/8192.,1.);}`;
const tableFragment = `#version 300 es
precision highp float;
out vec4 colour;
void main(){colour=vec4(0.);}`;

const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
uniform int uKind;
uniform vec2 uTile;
uniform vec4 uMotion;
out vec2 uv;
out vec3 world;

mat2 tilt(float r){
  float s=sin(r),c=cos(r);
  return mat2(c,s,-s,c);
}
void main(){
  vec3 p=aPos/8192.;
  vec2 pixel=vec2(p.x+.2,2.3-.98768834*p.y+.15643447*p.z)*445.82043;
  uv=(pixel+uTile)/vec2(768.,1680.);
  if(uKind==0){
    // Flex above the soil. All points on a stem share a continuous bend.
    // The away side of the crown trails the near side on the return.
    float h=max(0.,p.y-.425);
    float side=p.x-.51, depth=p.z-4.08;
    float bend=h*(.84+.32*sin(8.*side+12.*depth)+depth*.36);
    float angle=bend*uMotion.x;
    p.xy=vec2(.51,.425)+tilt(angle)*vec2(side,p.y-.425);
    p.zy=vec2(4.08,.425)+tilt(angle*.32)*vec2(depth,p.y-.425);
  } else if(uKind==1){
    // The cup rocks on its foot. The saucer and the books stay put.
    vec2 foot=vec2(${mug[0]},.543);
    p.xy=foot+tilt(uMotion.y)*(p.xy-foot);
    p.y+=.061*abs(sin(uMotion.y));
  } else {
    vec2 stand=vec2(4.152,.97);
    p.xy=stand+tilt(uMotion.z)*(p.xy-stand);
    p.y+=.16*abs(sin(uMotion.z));
    p.x-=uMotion.w;
  }
  world=p;
  gl_Position=uVP*vec4(p,1.);
}`;

const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
in vec3 world;
uniform sampler2D uMaps;
uniform vec3 uLamp,uTv;
uniform float uEnc;
uniform int uKind;
out vec4 colour;
vec3 pass(float i){
  vec3 t=texture(uMaps,uv+vec2(0.,i/3.)).rgb;
  return t*t;
}
void main(){
  vec3 c;
  float alpha=1.;
  if(uKind==3){
    // Transparent sea glass, over the smaller ship and the cork.
    vec3 n=normalize(cross(dFdx(world),dFdy(world)));
    float rim=pow(1.-abs(dot(n,vec3(0.,.15643447,.98768834))),3.);
    alpha=.015+.095*rim;
    c=vec3(.006,.013,.012)*(.12+.46*uLamp+.4*uTv);
  }else{
    float front=smoothstep(1.7,3.65,world.z);
    vec3 ambient=vec3(.63,1.,1.65)+front*vec3(.585,1.593,3.023);
    vec3 tv=pass(1.)*.5;
    c=pass(0.)*uLamp*mix(.84,.72,front)+tv*uTv*.70+pass(2.)*.425*ambient;
    // Calibrated against the three room passes. The two foreground props
    // receive cool window fill and TV bounce, the recessed shelf much less.
    if(uKind==0) {
      c+=min(tv,vec3(.012))*vec3(.45,1.13,2.0)*(.46+.54*min(1.,uLamp.r));
      c+=vec3(.00016,.00023,.00037)*(.33+uLamp.r);
    } else if(uKind==1) {
      c+=min(tv,vec3(.012))*vec3(.31,.82,1.65)*(.40+.60*min(1.,uLamp.r));
    } else {
      c*=vec3(.78,.89,.98);
    }
  }
  colour=vec4((uEnc>.5?sqrt(min(c/8.,1.)):c)*alpha,alpha);
}`;

function upload(gl,points,triangles) {
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,3,gl.UNSIGNED_SHORT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,triangles,gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return vao;
}

export class MovingProps {
  constructor(gl,program) {
    this.gl=gl;
    this.books=new BookRenderer(gl,program);
    this.pages=new PageRenderer(gl,program);
    this.program=program(vertex,fragment);
    this.vao=upload(gl,mesh.subarray(0,vertices*3),mesh.subarray(vertices*3));
    this.depth=program(tableVertex,tableFragment);
    this.table=upload(gl,positions,indices);
  }
  draw(vp,maps,lamp,tv,fx,enc,live,view) {
    const {gl,program:{p,u}}=this;
    // Keep the existing multisample depth and any actors in front of it.
    gl.useProgram(this.depth.p);
    gl.bindVertexArray(this.table);
    gl.uniformMatrix4fv(this.depth.u.uVP,false,vp);
    gl.depthMask(true);
    gl.colorMask(false,false,false,false);
    gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
    gl.colorMask(true,true,true,true);
    this.books.draw(vp,lamp,tv,fx.books,enc,live,view);
    this.pages.draw(vp,lamp,tv,fx,enc,live,view);
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,maps);
    gl.uniform1i(u.uMaps,0);
    gl.uniformMatrix4fv(u.uVP,false,vp);
    gl.uniform3fv(u.uLamp,lamp);
    gl.uniform3fv(u.uTv,tv);
    gl.uniform1f(u.uEnc,enc);
    const k=fx.still?0:1;
    gl.uniform4f(u.uMotion,k*.105*Math.tanh(fx.leaf*.115),k*.065*Math.tanh(fx.surge),
      k*.066*Math.tanh(fx.rock*13),k*fx.travel*.003);
    for(let i=0;i<batches.length;i++){
      const [name,first,count,x,y]=batches[i];
      if(name==='glass'){
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.uniform1i(u.uKind,i);
      gl.uniform2f(u.uTile,x,y);
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,2*first);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
