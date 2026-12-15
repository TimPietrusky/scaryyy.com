// The ghost catcher is a small, single-draw sculpture. The facets, ceramic
// scales and luminous glass share the room and hand depth buffers.
function sculpture(){
  const data=[];
  const graphite=0, ivory=1, copper=2, enamel=3, crystal=4, ruby=5;
  // Convex silhouettes with a broad light-catching chamfer on both faces.
  function panel(mat,z,bevel,points){
    const n=points.length;
    const normal=points.map(([x,y],i)=>{
      const [a,b]=points[(i+1)%n],l=Math.hypot(a-x,b-y);
      return [(b-y)/l,(x-a)/l];
    });
    const cut=points.map(([x,y],i)=>{
      const [a,b]=normal[(i+n-1)%n],[c,d]=normal[i];
      const k=bevel/(1+a*c+b*d);
      return [x-k*(a+c),y-k*(b+d)];
    });
    const face=(vertices,x,y,h)=>{
      const l=Math.hypot(x,y,h);
      for(const p of vertices)data.push(...p,x/l,y/l,h/l,mat);
    };
    for(let i=0;i<n;i++){
      const j=(i+1)%n,[x,y]=normal[i];
      const corner=(k,s)=>[...points[k],s*(z-bevel)];
      const a=corner(i,-1),b=corner(j,-1),c=corner(j,1),d=corner(i,1);
      face([a,b,c,a,c,d],x,y,0);
      for(const s of [-1,1]){
        const p=corner(i,s),q=corner(j,s),u=[...cut[i],s*z],v=[...cut[j],s*z];
        face([p,q,v,p,v,u],x,y,s);
        if(i>0&&j)face([[...cut[0],s*z],u,v],0,0,s);
      }
    }
  }
  // Drawn in art units, relative to the contact point on his palm.
  panel(graphite,29,6,[[24,-5],[36,-15],[79,-15],[110,74],[87,104],[50,83]]);
  panel(copper,30,3,[[24,-5],[36,-15],[79,-15],[83,-4],[28,4]]);
  panel(enamel,32,3,[[35,8],[74,8],[96,74],[57,74]]);
  panel(graphite,39,9,[[-8,122],[9,94],[143,68],[218,72],[282,105],[269,157],[39,167],[-8,153]]);
  panel(ivory,42,6,[[-8,143],[39,124],[86,152],[71,178],[10,174],[-8,160]]);
  panel(copper,41,4,[[114,79],[152,68],[217,72],[244,90],[157,90]]);
  panel(ivory,43,7,[[130,147],[170,141],[277,141],[260,174],[122,181]]);
  panel(enamel,45,4,[[114,119],[137,100],[277,100],[277,141],[125,141]]);
  panel(crystal,46,3,[[130,128],[153,109],[273,109],[273,127]]);
  panel(graphite,46,5,[[245,96],[258,85],[295,96],[315,117],[315,144],[294,163],[269,163]]);
  panel(copper,48,3,[[268,99],[279,99],[296,154],[285,154]]);
  panel(crystal,36,3,[[304,117],[317,117],[317,139],[304,139]]);
  // Setting and jewel. Two faces keep the same icon readable as he turns.
  for(const [mat,z,r] of [[copper,45,40],[enamel,48,34],[ruby,54,24]]){
    panel(mat,z,mat===ruby?9:4,Array.from({length:20},(_,i)=>
      [98+r*Math.cos(i*Math.PI/10),130+r*Math.sin(i*Math.PI/10)]));
  }
  return new Float32Array(data);
}
const vertex=`#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 facet;
layout(location=2) in float material;
uniform mat4 vp;
uniform vec3 origin,goal;
uniform vec2 rotation;
uniform float time,age;
uniform highp int effect;
out vec3 world,norm;
out vec2 uv;
flat out int kind;
flat out float rangeM;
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
    kind=int(material);
    norm=pose(facet);
    world=origin+pose(aPos*.001);
    uv=aPos.xy;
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
    float t=max(0.,age);
    uv=q*2.-1.;
    if(kind==2){
      uv=vec2(q.x*rangeM,uv.y*.19);
      world=mix(origin,goal,q.x)+up*uv.y;
    }else if(kind<=6){
      float i=float(kind-3);
      float s=.07+.21*i+.045*sin(t*5.2-i*1.35);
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
  float beat=age<0.?0.:.9+.068*sin(time*20.)+.032*sin(time*53.);
  vec3 c=vec3(0);
  if(effect==0){
    clipRoom(world);
    vec3 n=normalize(norm);
    float key=max(0.,dot(n,normalize(vec3(-.69,.67,.38))));
    float shine=pow(max(0.,dot(n,normalize(vec3(-.53,.39,.73)))),22.);
    float rim=pow(1.-abs(dot(n,vec3(0,.1564,.9877))),2.);
    vec3 surface=kind==1?vec3(.78,.69,.51):kind==2?vec3(.62,.27,.11):
                 kind==0?vec3(.064,.076,.094):vec3(.014,.019,.027);
    // Warm light from upper left, subdued cool bounce, hand occlusion and
    // soft falloff towards the bookcase. Keep the enamel below lamp white.
    float wash=(.59+.41*smoothstep(83.,174.,uv.y))*(1.-.48*smoothstep(1.7,4.1,world.x));
    float wear=fract(sin(dot(floor(uv*1.7),vec2(41.8,12.5)))*9437.2);
    c=surface*(vec3(.16,.16,.17)+key*vec3(.83,.56,.32)+max(n.y,0.)*.23);
    c=(c+.23*shine+rim*vec3(.041,.052,.064))*ambient*wash*(.94+.1*wear);
    if(kind==1){
      // Three diagonal breaks in the pale ceramic cap.
      float x=uv.x+.39*(uv.y-146.);
      float cut=smoothstep(145.,149.,x)*(1.-smoothstep(193.,197.,x))*smoothstep(149.,153.,uv.y);
      c*=1.-.87*cut*smoothstep(.15,.43,cos(x*.393));
    }
    float power=charge+.38*beat;
    if(kind==4){
      c+=power*(red*(.84+.27*sin(uv.x*.037-time*8.))+hot*thread(uv.y-119.,2.3));
    }else if(kind==5){
      vec2 p=(uv-vec2(98,130))/24.;
      float r=length(p);
      float flare=thread(length(p+vec2(.24,-.26)),.22);
      c+=power*(red*(.14+thread(r-.82,.11))+hot*(.35*thread(r,.5)+flare*2.7));
    }else{
      c+=red*power*(.09*thread(uv.y-119.,11.)*smoothstep(102.,170.,uv.x)+.07*thread(length(uv-vec2(98,130))-24.,6.));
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
        float travel=fract(age*(1.9+seed*3.4)+seed);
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
    const data=sculpture();
    this.count=data.length/7;
    this.vao=gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    for(let i=0;i<3;i++){
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,i===2?1:3,gl.FLOAT,false,28,i*12);
    }
    gl.bindVertexArray(null);
  }
  draw(vp,lamp,enc,info,bind){
    const {gl,shader:{p,u}}=this;
    gl.useProgram(p);
    bind(u);
    gl.uniformMatrix4fv(u.vp,false,vp);
    gl.uniform3fv(u.origin,info.origin);
    gl.uniform3fv(u.goal,info.goal);
    gl.uniform2f(u.rotation,info.a,info.r);
    gl.uniform1f(u.ambient,.044+.33*lamp[0]);
    gl.uniform1f(u.charge,info.charge);
    gl.uniform1f(u.time,info.now);
    gl.uniform1f(u.age,info.age);
    gl.uniform1f(u.enc,enc);
    gl.uniform1i(u.effect,0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES,0,this.count);
    gl.bindVertexArray(null);
    if(info.age<0)return;
    gl.uniform3fv(u.origin,info.tip);
    gl.uniform1i(u.effect,1);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES,0,6,8);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
}
