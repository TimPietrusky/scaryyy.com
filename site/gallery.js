import {roomMask,bindRoom} from './stage.js';
// Orthographic camera and frame dimensions from living_room.gallery and plib.
// Model each frame in metres around its hanging point. The original three
// light passes supply detail on the wood, mat and print, never the wallpaper.
export const prints = [
  { width:.306, height:.300, x:784.64, y:358.74, tilt:-.013 },
  { width:.330, height:.408, x:1249.19, y:272.87, tilt:.018 },
  { width:.24, height:.36, x:613.00, y:266.27, tilt:0 },
  { width:.26, height:.42, x:1408.79, y:235.45, tilt:0 },
  { width:.292, height:.304, x:784.64, y:189.66, tilt:.012 },
  { width:.476, height:.504, x:1017.81, y:260.99, tilt:0 },
];
export function wallPrints(){
  return prints.map((f,i)=>({...f,i,sign:i%2?1:-1,age:null,down:false,
    pose:new Float32Array([f.x/445.82043-.2,(2.316-f.y/445.82043)/.98768834,.102,0]),
    q:[0,0,-Math.sin(f.tilt/2),Math.cos(f.tilt/2)]}));
}

export function galleryMesh(gl,program) {
  const vertices=[];
  for(const f of prints) {
    const ring=(inset,z)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>
      [x*(f.width/2-inset),y*(f.height/2-inset),z,1]);
    const face=(a,b,c,d)=>vertices.push(...a,...b,...c,...a,...c,...d);
    // Back to front, including the outer edge, bevel and lip around the mount.
    const mount=ring(.018,.021);
    face(...mount);
    face(...ring(-.009,0).reverse());
    let last=ring(-.009,0);
    for(const [inset,z] of [[.002,.032],[.005,.036],[.016,.036],[.020,.032],[.020,.021]]) {
      const next=ring(inset,z);
      for(let i=0;i<4;i++) {
        const j=(i+1)%4;
        face(last[i],last[j],next[j],next[i]);
      }
      last=next;
    }
  }
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
  gl.enableVertexAttribArray(0);
  gl.bindVertexArray(null);
  return {buffer,vao,program:program(freeVert,freeFrag),count:vertices.length/4/prints.length};
}

export function drawGallery(gl,u,mesh,frames) {
  gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
  for(let i=0;i<prints.length;i++) {
    if(frames[i].age!==null)continue;
    gl.uniform1i(u.uPrint,i+1);
    gl.drawArrays(gl.TRIANGLES,i*mesh.count,mesh.count);
  }
  gl.uniform1i(u.uPrint,0);
  gl.disable(gl.BLEND);
}

const shared = `
uniform int uPrint;
uniform vec2 uSwing;
uniform vec4 uFall[6];
float sway(int i){return i==0?uSwing.x:i==1?uSwing.y:0.;}
const vec2 film=vec2(2560.,1440.);
const float ppm=445.82043;
const vec2 pitch=vec2(.98768834,.15643447);
const vec2 centre[6]=vec2[6](${prints.map(f=>'vec2('+f.x+','+f.y+')').join(',')});
const vec2 extent[6]=vec2[6](${prints.map(f=>'vec2('+f.width/2+','+f.height/2+')').join(',')});
const float initial[6]=float[6](${prints.map(f=>f.tilt.toFixed(5)).join(',')});
mat2 roll(float a) {float s=sin(a), c=cos(a); return mat2(c,s,-s,c);}
vec2 pin(int i) {return vec2(0.,.015-extent[i].y);}
`;

export const ROOM_VERT = `#version 300 es
precision highp float;
precision highp int;
in vec4 aPos;
out vec2 vUv;
out vec2 vEdge;
uniform vec2 uShear,uPan;
uniform float uPivot,uZoom;
${shared}
void main() {
  vEdge=vec2(1.);
  if(uPrint==0) {
    vUv=vec2(aPos.x*.5+.5,.5-aPos.y*.5);
    gl_Position=vec4(aPos.xy,0.,1.);
    return;
  }
  int i=uPrint-1;
  vec2 size=extent[i];
  vec2 p=aPos.xy;
  vEdge=p;
  // Clamp in local space so even the half-resolution bilinear footprint
  // stays on the walnut, well inside the old frame silhouette.
  vec2 source=roll(initial[i])*clamp(p,-size+.006,size-.006);
  vUv=(centre[i]+ppm*vec2(source.x,source.y*pitch.x))/film;
  vec2 hung=roll(initial[i])*(pin(i)+roll(sway(i))*(p-pin(i)));
  vec2 screen=centre[i]+ppm*vec2(hung.x,hung.y*pitch.x+(aPos.z-.018)*pitch.y);
  float depth=.328-(aPos.z+(.18-hung.y)*pitch.y)/14.245;
  vec2 clip=(screen/film-uShear*(depth-uPivot)-.5-uPan)*uZoom;
  gl_Position=vec4(clip*vec2(2.,-2.),0.,1.);
}`;

export const WALL = `
${shared}
in vec2 vEdge;
float frameCoverage(){
  // Projected footprint of a fragment on the outer lip. Let the subpixel
  // silhouette soften into the wall even when the scene target has no MSAA.
  vec2 delta=extent[uPrint-1]-abs(vEdge);
  vec2 w=max(fwidth(vEdge)*.8,vec2(.0025));
  vec2 a=smoothstep(-w,w,delta);
  return min(a.x,a.y);
}
uniform sampler2D uWallpaper;
// Coordinates in the stationary Blender render never use either swing angle.
// Only the penumbra cast by each physical frame follows its hinge.
void wall(vec2 uv, inout vec3 lamp,inout vec3 tv,inout vec3 rest) {
  vec2 px=uv*film;
  bool shelf=px.x>=1504.;
  bool upper=px.y<480.;
  vec2 tile=px-(shelf?vec2(1504.,upper?248.:624.):vec2(496.,64.));
  vec2 size=shelf?vec2(704.,upper?192.:384.):vec2(1024.,448.);
  vec2 edge=min(tile,size-tile);
  float inset=min(edge.x,edge.y);
  if(inset<=2.)return;
  float weight=smoothstep(2.,shelf?11.:22.,inset);
  vec2 at=(tile+vec2(0.,shelf?(upper?448.:640.):0.))/vec2(1024.,3072.);
  vec3 l=texture(uWallpaper,at).rgb;
  vec3 t=texture(uWallpaper,at+vec2(0.,1./3.)).rgb;
  vec3 r=texture(uWallpaper,at+vec2(0.,2./3.)).rgb;
  float shade=0.;
  if(!shelf){
    int i=px.x<689.?2:px.x<883.?(px.y<275.?4:0):px.x<1146.?5:px.x<1337.?1:3;
    vec2 local=roll(-initial[i])*((px-centre[i]-vec2(6.,1.))/vec2(1.,pitch.x)/ppm);
    vec2 q=abs(roll(-sway(i))*(local-pin(i))+pin(i))-extent[i];
    shade=(1.-smoothstep(0.,.033,length(max(q,vec2(0.)))))*(1.-smoothstep(.102,.31,uFall[i].z));
  }
  lamp=mix(lamp,l*l*uLampW*(1.-.49*shade),weight);
  tv=mix(tv,t*t*uTvW.z*(1.-.22*shade),weight);
  rest=mix(rest,r*r*uRestW*(1.-.16*shade),weight);
}`;

// A released frame shares the live depth buffer with the actors, table,
// plant and books. The static furniture is tested at the same camera offset.
const freeVert=`#version 300 es
precision highp float;
layout(location=0) in vec4 aPos;
uniform mat4 vp;
uniform vec3 at;
uniform vec4 orientation;
uniform vec2 origin, extent;
uniform float angle;
out vec3 world;
out vec2 uv;
out float thickness;
void main(){
  vec3 v=vec3(aPos.x,-aPos.y,aPos.z-.018);
  world=at+v+2.*cross(orientation.xyz,cross(orientation.xyz,v)+orientation.w*v);
  gl_Position=vp*vec4(world,1.);
  vec2 p=clamp(aPos.xy,-extent+.006,extent-.006);
  vec2 source=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p;
  uv=(origin+445.82043*source*vec2(1.,.98768834))/vec2(2560.,1440.);
  thickness=aPos.z;
}`;
const freeFrag=`#version 300 es
precision highp float;
${roomMask}
uniform vec3 lamp,tv;
uniform sampler2D printLamp,printTv,printRest;
uniform float enc,ambient;
in vec2 uv;
in vec3 world;
in float thickness;
out vec4 colour;
void main(){
  clipRoom(world);
  vec3 l=texture(printLamp,uv).rgb,t=texture(printTv,uv).rgb,r=texture(printRest,uv).rgb;
  vec3 c=(l*l*lamp+t*t*tv+r*r*ambient)*.66;
  if(thickness<.009)c=vec3(.014,.007,.003)*(.04+lamp*.24+tv*.19);
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,1.);
}`;
export function drawLooseFrames(gl,mesh,frames,vp,live,view,enc,tex,lamp,tv,k){
  if(!frames.some(f=>f.age!==null))return;
  const {p,u}=mesh.program;
  gl.useProgram(p);
  gl.bindVertexArray(mesh.vao);
  bindRoom(gl,u,live,view);
  for(const [unit,name,map] of [[1,'printLamp',tex.room_lamp_lo],[2,'printTv',tex.room_tv_lo],[3,'printRest',tex.room_rest_lo]]){
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,map);
    gl.uniform1i(u[name],unit);
  }
  gl.uniformMatrix4fv(u.vp,false,vp);
  gl.uniform3fv(u.lamp,lamp.map(x=>x*k('room_lamp')));
  gl.uniform3fv(u.tv,tv.map(x=>x*k('room_tv')));
  gl.uniform1f(u.ambient,k('room_rest'));
  gl.uniform1f(u.enc,enc);
  for(const f of frames){
    if(f.age===null)continue;
    gl.uniform3f(u.at,f.pose[0],f.pose[1],f.pose[2]);
    gl.uniform4fv(u.orientation,f.q);
    gl.uniform2f(u.origin,f.x,f.y);
    gl.uniform2f(u.extent,f.width/2,f.height/2);
    gl.uniform1f(u.angle,f.tilt);
    gl.drawArrays(gl.TRIANGLES,f.i*mesh.count,mesh.count);
  }
  gl.bindVertexArray(null);
}
