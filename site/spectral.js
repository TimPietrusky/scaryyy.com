// The ghost catcher. The halo and glass sphere are solids in the same
// depth buffer as Jo's hand. A second draw adds only the travelling light.
const vertex=`#version 300 es
uniform mat4 vp;
uniform vec3 origin,goal;
uniform vec2 rotation;
uniform float time,age;
uniform highp int effect;
out vec3 world,norm;
out vec2 uv;
flat out int kind;
flat out float rangeM;
const float tau=6.2831853;
const vec2 corners[6]=vec2[](vec2(0,0),vec2(1,0),vec2(1,1),vec2(0,0),vec2(1,1),vec2(0,1));
mat2 spin(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
vec3 pose(vec3 p){
  p.xy=spin(rotation.y)*p.xy;
  p.xz=spin(rotation.x)*p.xz;
  return p;
}
void main(){
  vec2 q=corners[gl_VertexID%6];
  rangeM=0.;
  norm=vec3(0);
  if(effect==0){
    int cell=gl_VertexID/6;
    bool sphere=cell>=64*10;
    kind=sphere?1:0;
    int i=sphere?cell-640:cell;
    int count=sphere?32:64;
    uv=(vec2(i%count,i/count)+q)/vec2(count,sphere?14:10);
    float a=uv.x*tau, b=sphere?(uv.y-.5)*tau*.5:uv.y*tau;
    vec3 wheel=vec3(0,cos(a),sin(a));
    vec3 n=vec3(sin(b),0,0)+wheel*cos(b);
    norm=pose(n);
    world=origin+pose(sphere?n*.065:wheel*.109+n*.021);
  }else{
    // One thin strip for the core, four slanted discs and two pools
    // of reflected light. Project into metres along the camera axes.
    kind=gl_InstanceID+2;
    vec3 sky=vec3(0,.987688,-.156434);
    vec3 d=goal-origin;
    vec2 axis=vec2(d.x,dot(d,sky));
    rangeM=max(.004,length(axis));
    axis=length(axis)<.004?vec2(1,0):axis/rangeM;
    vec3 along=vec3(axis.x,0,0)+axis.y*sky;
    vec3 up=vec3(-axis.y,0,0)+axis.x*sky;
    float t=clamp(age/.22,0.,1.);
    uv=q*2.-1.;
    if(kind==2){
      uv=vec2(q.x*rangeM,uv.y*.19);
      world=mix(origin,goal,q.x)+up*uv.y;
    }else if(kind<=6){
      float i=float(kind-3);
      float s=(i*.215+.065+t*.245);
      float size=(.105+.295*s)*min(1.,.55+rangeM*.43);
      world=mix(origin,goal,s)+size*(up*uv.y+along*uv.x*.46);
    }else if(kind<=8){
      world=(kind==7?origin:goal)+(.47+(kind==8?.12:0.))*(along*uv.x+up*uv.y);
    }else{
      world=vec3(goal.x,.018,goal.z)+vec3(uv.x*.82,0,uv.y*1.35);
    }
  }
  gl_Position=vp*vec4(world,1.);
}`;

const fragment=mask=>`#version 300 es
precision highp float;
${mask}
uniform float time,age,charge,enc,ambient;
uniform highp int effect;
in vec3 world,norm;
in vec2 uv;
flat in int kind;
flat in float rangeM;
out vec4 colour;
const vec3 red=vec3(1.,.003,.016);
const vec3 hot=vec3(1.,.31,.27);
float sq(float x){return x*x;}
float thread(float d,float s){return 1./(1.+sq(d/s));}
void main(){
  float beat=1.-smoothstep(.085,.218,age);
  vec3 c=vec3(0);
  if(effect==0){
    clipRoom(world);
    vec3 n=normalize(norm);
    if(kind==0){
      // Polished graphite, brushed perimeter inlay and twin insulators.
      float key=max(0.,dot(n,normalize(vec3(-.69,.67,.38))));
      float shine=pow(max(0.,dot(n,normalize(vec3(-.53,.39,.73)))),20.);
      float stripe=abs(cos(uv.y*6.283185));
      float rib=smoothstep(.19,.42,fract(uv.x*52.));
      float trim=smoothstep(.28,.50,stripe)*(1.-smoothstep(.77,.98,stripe));
      vec3 metal=mix(vec3(.032,.036,.048),vec3(.52,.39,.27),trim);
      c=(metal*(.19+.57*key)+.39*shine)*ambient;
      c*=.66+.34*rib;
      float seam=abs(sin(uv.x*6.283185));
      c*=.28+.72*smoothstep(.045,.09,seam);
      c+=red*(charge+.5*beat)*smoothstep(.52,.98,-cos(uv.y*6.283185))*.39;
    }else{
      float rim=1.-abs(dot(n,vec3(0,.1564,.9877)));
      float a=atan(n.y,n.x+.001);
      float plasma=sin(4.*a+sin(n.z*7.-time*3.)+sin(a*8.+time*2.)*.62);
      float fire=thread(plasma,.12);
      c=vec3(.026,.002,.006)+charge*(red*(.15+.86*rim+fire)+hot*.4*fire);
      c+=beat*(red*(.24+fire)+hot*thread(rim,.02)*2.1);
    }
    colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,1.);
    return;
  }
  float front=smoothstep(.0,.046,age);
  if(kind==2){
    float t=uv.x/max(.01,rangeM);
    float flow=time*57.-uv.x*24.;
    float wave=.009*sin(flow)+.004*sin(2.4*flow+3.);
    float d=abs(uv.y-wave*sin(t*3.14159)*.42);
    float edge=max(.0025,fwidth(uv.y)*.55);
    float core=thread(d,.004+edge);
    float arc=thread(uv.y-.018*sin(flow*.65)*sin(t*3.14159),.0025+edge*.4);
    c=(hot*core*4.5+red*(thread(d,.017)*1.28+thread(d,.065)*.14+arc*.78))
        *beat*(1.-smoothstep(.0,.17,t-age*25.))*(1.-smoothstep(.06,.18,abs(uv.y)));
  }else if(kind<=6){
    float r=length(uv);
    if(r>1.)discard;
    float p=float(kind),a=atan(uv.y,uv.x);
    float wobble=.015*sin(6.*a+p+time*16.)+.009*sin(11.*a-time*28.+p);
    float dist=r+wobble;
    float rim=thread(dist-.864,.013);
    float ripples=sin(dist*19.-time*24.+p+sin(a*4.+time*16.)*.62+.65*sin(uv.y*11.+time*9.));
    float lattice=thread(ripples,.15);
    float caustic=.32+.68*sq(sin(3.*a+sin(7.*a+time*10.)+p+time*9.));
    float glint=thread(ripples+.58*sin(a*8.-time*15.+r*15.),.09);
    float fade=smoothstep(.12,.48,r)*(1.-smoothstep(.83,1.,r));
    c=(red*(.033+lattice*1.4+rim*1.65+glint*.79)+hot*(.29*rim+.075*lattice+.28*glint))
        *fade*caustic*beat*smoothstep(.0,.02,age-.009*(p-3.));
  }else{
    float r=length(uv);
    if(r>=1.)discard;
    if(kind==9){
      clipRoom(world);
      c=red*.044*sq(1.-r)*beat*front*(.79+.21*sin(world.z*146.));
    }else{
      float gain=kind==7?beat:beat*front;
      float radius=kind==7?.041:.052;
      c=gain*(hot*3.*thread(r,radius*.42)+red*(1.9*thread(r,radius)+.134*sq(1.-r)));
      c+=red*.24*gain*sq(1.-r)*thread(uv.y,.013);
      if(kind==8 && r>.05){
        float a=atan(uv.y,uv.x);
        float spoke=floor(a*4.);
        float seed=fract(sin(spoke*87.13)*543.7);
        float travel=age*(1.9+seed*3.4);
        float shards=thread(fract(a*4.)-.5,.036)*thread(r-travel,.024);
        c+=(red+hot*.21)*shards*3.8*front*smoothstep(.4,.6,seed);
      }
    }
    c*=1.-smoothstep(.78,1.,r);
  }
  // Premultiplied additive radiance over both the transparent actor layer
  // and opaque meshes without altering the room's coverage channel.
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,0.);
}`;

export class Spectral {
  constructor(gl,program,mask){
    this.gl=gl;
    this.shader=program(vertex,fragment(mask));
  }
  draw(vp,lamp,enc,info,bind){
    const {gl,shader:{p,u}}=this;
    gl.useProgram(p);
    bind(u);
    gl.uniformMatrix4fv(u.vp,false,vp);
    gl.uniform3fv(u.origin,info.origin);
    gl.uniform3fv(u.goal,info.goal);
    gl.uniform2f(u.rotation,info.a,info.r);
    gl.uniform1f(u.ambient,.11+.89*lamp[0]);
    gl.uniform1f(u.charge,info.charge);
    gl.uniform1f(u.time,info.now);
    gl.uniform1f(u.age,info.age);
    gl.uniform1f(u.enc,enc);
    gl.uniform1i(u.effect,0);
    gl.drawArrays(gl.TRIANGLES,0,(640+448)*6);
    if(info.age<0 || info.age>=.22)return;
    gl.uniform1i(u.effect,1);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES,0,6,8);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}
