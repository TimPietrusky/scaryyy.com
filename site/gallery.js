// Orthographic camera and frame dimensions from living_room.gallery and plib.
// Model each frame in metres around its hanging point. The original three
// light passes supply detail on the wood, mat and print, never the wallpaper.
const prints = [
  { width:.306, height:.300, x:784.64, y:358.74, tilt:-.013 },
  { width:.330, height:.408, x:1249.19, y:272.87, tilt:.018 },
];

export function galleryMesh(gl) {
  const vertices=[];
  for(const f of prints) {
    const ring=(inset,z)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>
      [x*(f.width/2-inset),y*(f.height/2-inset),z,1]);
    const face=(a,b,c,d)=>vertices.push(...a,...b,...c,...a,...c,...d);
    // Back to front, including the outer edge, bevel and lip around the mount.
    const mount=ring(.018,.021);
    face(...mount);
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
  return {buffer,count:vertices.length/4/prints.length};
}

export function drawGallery(gl,u,mesh) {
  gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
  for(let i=0;i<prints.length;i++) {
    gl.uniform1i(u.uPrint,i+1);
    gl.drawArrays(gl.TRIANGLES,i*mesh.count,mesh.count);
  }
  gl.uniform1i(u.uPrint,0);
  gl.disable(gl.BLEND);
}

const shared = `
uniform int uPrint;
uniform vec2 uSwing;
const vec2 film=vec2(2560.,1440.);
const float ppm=445.82043;
const vec2 pitch=vec2(.98768834,.15643447);
const vec2 centre[2]=vec2[2](${prints.map(f=>'vec2('+f.x+','+f.y+')').join(',')});
const vec2 extent[2]=vec2[2](${prints.map(f=>'vec2('+f.width/2+','+f.height/2+')').join(',')});
const vec2 initial=vec2(${prints.map(f=>f.tilt).join(',')});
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
  vec2 hung=roll(initial[i])*(pin(i)+roll(uSwing[i])*(p-pin(i)));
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
  int i=px.x<1000.?0:1;
  vec2 tile=px-(i==0?vec2(680.,264.):vec2(1144.,144.));
  vec2 edge=min(tile,vec2(224.,240.)-tile);
  if(min(edge.x,edge.y)<=2.)return;
  float weight=smoothstep(2.,18.,min(edge.x,edge.y));
  vec2 at=(tile+vec2(float(i)*224.,0.))/vec2(448.,720.);
  vec3 l=texture(uWallpaper,at).rgb;
  vec3 t=texture(uWallpaper,at+vec2(0.,1./3.)).rgb;
  vec3 r=texture(uWallpaper,at+vec2(0.,2./3.)).rgb;
  vec2 local=roll(-initial[i])*((px-centre[i]-vec2(6.,1.))/vec2(1.,pitch.x)/ppm);
  vec2 q=abs(roll(-uSwing[i])*(local-pin(i))+pin(i))-extent[i];
  float distanceToFrame=length(max(q,vec2(0.)));
  float shade=1.-smoothstep(0.,.033,distanceToFrame);
  lamp=mix(lamp,l*l*uLampW*(1.-.49*shade),weight);
  tv=mix(tv,t*t*uTvW.z*(1.-.22*shade),weight);
  rest=mix(rest,r*r*uRestW*(1.-.16*shade),weight);
}`;
