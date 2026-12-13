// Two gaps in f476_side_1, measured in metres. The spines face +Z.
// Alternate the direction of the roll so the covers fan out on the boards.
const volumes = [
  // spine X, shelf Y, thickness, height, depth, landing X/Z, pitch, roll sign, cloth
  [3.932,.551,.046,.312,.207,3.46,1.35,2.4,-1,[.32,.049,.025]],
  [3.989,.551,.052,.283,.193,3.87,1.70,1.18,1,[.065,.122,.099]],
  [4.044,1.401,.056,.326,.219,3.62,2.59,3.72,1,[.27,.105,.032]],
];
export function shelvedBooks(){
  return volumes.map(([home,shelf,w,h,d,endX,endZ,pitch,sign,cloth])=>({
    home,shelf,w,h,d,endX,endZ,pitch,sign,cloth,
    x:home,y:shelf+h/2,z:.424-d/2,turn:0,roll:0,age:null,landed:false,rest:false,
  }));
}
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>1-(1-clamp(t))**2;

// Slide over the lip, then free fall under gravity. The half extent along
// world Y includes all three rotated axes, even on the first corner strike.
export function stepBooks(books,dt,foley){
  for(const b of books){
    if(b.age===null || b.rest || (b.age+=dt)<=0)continue;
    const {w,h,d,shelf,home,sign}=b;
    const slide=.17, t=b.age-slide;
    const flight=Math.sqrt(2*(shelf+(h-w)/2)/9.81);
    const air=clamp(t/flight), after=t-flight;
    const settle=ease(after/.22);
    const travel=.84*air+.16*settle;
    b.x=home+(b.endX-home)*travel;
    b.z=.424-d/2+(.18+d/2)*clamp(b.age/slide)**1.55+(b.endZ-.604)*travel;
    b.turn=b.pitch*(.91*air+.09*settle);
    b.roll=sign*(Math.PI*.5*air-.19*Math.sin(Math.PI*clamp(after/.13)));
    const half=(w*Math.abs(Math.sin(b.roll))+Math.abs(Math.cos(b.roll))*
      (h*Math.abs(Math.cos(b.turn))+d*Math.abs(Math.sin(b.turn))))*.5;
    const bounce=Math.max(0,4.905*after*(.13-after));
    b.y=Math.max(half+bounce,shelf+h/2-4.905*Math.max(0,t)**2);
    if(!b.landed && b.y<=half+bounce){
      b.landed=true;
      foley?.book(b.x,shelf);
    }
    b.rest=settle===1;
  }
}

// Six faces generated from a unit box. Binding, page edges, tooling and
// shadows use local coordinates so they follow the book through each turn.
const vertex=`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec3 uSize,uCentre;
uniform vec2 uAngles;
uniform bool uShadow;
out vec3 local,normal;
const vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),
  vec2(-1,-1),vec2(1,1),vec2(-1,1));
mat2 turn(float t){
  return mat2(cos(t),sin(t),-sin(t),cos(t));
}
void main(){
  int face=gl_VertexID/6;
  vec2 q=corners[gl_VertexID%6];
  vec3 n=vec3(0.);
  n[face/2]=face%2==0?1.:-1.;
  local=n+abs(n.yzx)*q.x+abs(n.zxy)*q.y;
  vec3 p=local*.5*uSize;
  mat2 pitch=turn(uAngles.x),roll=turn(uAngles.y);
  p.yz=pitch*p.yz;
  p.xy=roll*p.xy;
  n.yz=pitch*n.yz;
  n.xy=roll*n.xy;
  normal=n;
  p+=uCentre;
  if(uShadow){
    local=vec3(q,0.);
    vec2 spread=pitch*(q*(uSize.yz*.5+.068));
    p=vec3(uCentre.x,.002,uCentre.z)+vec3(-sign(uAngles.y)*spread.x,0.,spread.y);
  }
  gl_Position=uVP*vec4(p,1.);
}`;
const fragment=`#version 300 es
precision highp float;
uniform vec3 uCloth,uLamp,uTv,uCentre;
uniform float uEnc;
uniform bool uShadow;
in vec3 local,normal;
out vec4 colour;
void main(){
  if(uShadow){
    float a=(1.-smoothstep(.57,1.,max(abs(local.x),abs(local.y))))*.77*exp(-7.*uCentre.y);
    colour=vec4(0.,0.,0.,a);
    return;
  }
  vec3 p=abs(local), leather=uCloth;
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
  float floorLight=smoothstep(.44,1.1,uCentre.z);
  float light=.18+.82*max(0.,dot(normal,normalize(vec3(-.72,.87,.38))));
  vec3 c=leather*(light*(uLamp*vec3(.083,.051,.035)+uTv*.026)+vec3(.0009,.001,.0016));
  c*=mix(.61,1.,floorLight);
  colour=vec4(uEnc>.5?sqrt(min(c/8.,1.)):c,1.);
}`;

export class BookRenderer {
  constructor(gl,program){
    this.gl=gl;
    this.program=program(vertex,fragment);
  }
  draw(vp,lamp,tv,books,enc){
    const {gl,program:{p,u}}=this;
    gl.useProgram(p);
    gl.bindVertexArray(null);
    gl.uniformMatrix4fv(u.uVP,false,vp);
    gl.uniform3fv(u.uLamp,lamp);
    gl.uniform3fv(u.uTv,tv);
    gl.uniform1f(u.uEnc,enc);
    if(books.some(b=>b.y<.35)){
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(u.uShadow,1);
      for(const b of books)if(b.y<.35){
        gl.uniform3f(u.uCentre,b.x,b.y,b.z);
        gl.drawArrays(gl.TRIANGLES,0,6);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
    gl.uniform1i(u.uShadow,0);
    for(const b of books){
      gl.uniform3f(u.uCentre,b.x,b.y,b.z);
      gl.uniform3f(u.uSize,b.w,b.h,b.d);
      gl.uniform2f(u.uAngles,b.turn,b.roll);
      gl.uniform3fv(u.uCloth,b.cloth);
      gl.drawArrays(gl.TRIANGLES,0,36);
    }
  }
}
