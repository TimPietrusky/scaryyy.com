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
// Stable print ids also index the lighting atlas and the stain coordinates.
// Start with the narrow street print, in the open space beside the lamp.
export const dropOrder=[2,0,1,3,4,5];
export function dropFrame(frames,selected,swayAt){
  const f=selected ?? frames[dropOrder.find(i=>frames[i].age===null)];
  if(!f || f.age!==null)return false;
  f.startSway=swayAt?.(f.i)??0;
  f.age=0;
  return true;
}
// Both the wall and the fall use this same metric pose. Rotate the centre
// about the nail so the top rail stays pinned as the photograph sways.
export function swayPrint(f,angle){
  const a=f.tilt+angle,h=f.height/2-.015;
  f.pose[0]=f.home[0]+h*(Math.sin(f.tilt)-Math.sin(a));
  f.pose[1]=f.home[1]+h*(Math.cos(f.tilt)-Math.cos(a));
  f.q[2]=-Math.sin(a/2);
  f.q[3]=Math.cos(a/2);
}
const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
// In seconds, then radians around local horizontal, vertical and screen
// axes at release. The rigid-body solver takes over at this orientation.
const styles=[
  [.63,-.28, .52, .26], // slip sideways from one nail
  [.66, .44,-.19,-.12], // top rail pitches forward
  [.69,-.10, .18,-.24], // crooked swing, return and catch
  [.61,-.15,-.76, .10], // peel away from the right edge
  [.72,-.22, .24,-.66], // wire slips down on one side
  [.74, .14, .32, .41], // two heavy rocks over a corner
];
function swingOff(dt,foley){
  const f=this;
  const [duration,pitch,yaw,roll]=styles[f.style];
  const before=f.age/duration,t=Math.min(1,(f.age+=dt)/duration);
  const a=ease(t/.32),b=ease((t-.32)/.32),c=ease((t-.64)/.36);
  // Start at the current TV-induced sway, then change which support
  // bears the weight. Narrow gaps limit roll until clear of the wall.
  const room=f.i===2?1:f.i===1||f.i===3?.34:f.i===5?.46:.54;
  let bank,tip=0,turn=0,pivot=0;
  switch(f.style){
    case 0: bank=.16*a-.08*b; turn=.26*b; pivot=.32; break;
    case 1: bank=-.055*a+.12*b; tip=.19*a-.11*b; break;
    case 2: bank=-.235*a+.34*b; turn=.06*(a-b); break;
    case 3: bank=.04*a; turn=-.2*a+.13*b; tip=-.11*b; break;
    case 4: bank=-.05*a-.125*b; pivot=-.41; break;
    case 5: bank=.12*a-.24*b; tip=.12*a-.22*b; pivot=.29; break;
  }
  const pull=Math.max(0,(t-.63)/.37);
  const slide=pull*pull*(2.5-1.5*pull);
  const lift=f.i===2?.128:.668;
  const swivel=ease((t-.66)/.34);
  const u=(tip+(pitch-tip)*swivel)*.5,v=(turn+(yaw-turn)*swivel)*.5;
  const w=(bank*room*(1-c)+roll*c-f.tilt-(f.startSway||0)*(1-a))*.5;
  const cu=Math.cos(u),su=Math.sin(u),cv=Math.cos(v),sv=Math.sin(v),cw=Math.cos(w),sw=Math.sin(w);
  const q=f.q;
  q[0]=cw*cv*su-sw*sv*cu;
  q[1]=cw*sv*cu+sw*cv*su;
  q[2]=sw*cv*cu-cw*sv*su;
  q[3]=cw*cv*cu+sw*sv*su;
  const h=f.height/2-.015,side=pivot*f.width*a;
  // Rotate about the pin, then draw the print clear. As the wire
  // unhooks, the centre carries on down rather than lifting with it.
  const hinge=(1-slide);
  f.pose[0]=f.home[0]+hinge*(h*(Math.sin(f.tilt)+Math.sin(2*w))+side*(Math.cos(f.tilt)-Math.cos(2*w)));
  f.pose[1]=f.home[1]+hinge*(h*(Math.cos(f.tilt)-Math.cos(2*w))-side*(Math.sin(f.tilt)+Math.sin(2*w)))-.038*pull*pull;
  // Pitch and yaw pivot away from the wall. Use the projected half
  // depth of the full box so the rearmost corner never crosses the
  // resting back-board plane, even on the widest wedding photograph.
  const depth=(f.width/2+.009)*Math.abs(Math.sin(2*v))
    +(f.height/2+.009)*Math.abs(Math.cos(2*v)*Math.sin(2*u))
    +.018*Math.abs(Math.cos(2*v)*Math.cos(2*u));
  f.pose[2]=f.home[2]+Math.max(lift*slide,depth-.018);
  f.pose[3]=1;
  f.roll=-2*w-f.tilt;
  if(before===0)foley?.frameCreak?.(f.home[0],f.height);
  if(before<.65 && t>=.65)foley?.frameCatch?.(f.home[0]);
  return t>=1;
}
export function wallPrints(round=0){
  return prints.map((f,i)=>{
    const home=[f.x/445.82043-.2,(2.316-f.y/445.82043)/.98768834,.102,0];
    return {...f,i,style:(i+round)%6,sign:i%2?1:-1,age:null,down:false,home,swingOff,
      pose:new Float32Array(home),q:[0,0,-Math.sin(f.tilt/2),Math.cos(f.tilt/2)]};
  });
}

export function galleryMesh(gl,program) {
  const vertices=[];
  for(const f of prints) {
    const ring=(inset,z)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>
      [x*(f.width/2-inset),y*(f.height/2-inset),z,1]);
    const face=(a,b,c,d)=>vertices.push(...a,...b,...c,...a,...c,...d);
    // Back to front, including the outer edge, bevel and lip around the mount.
    const mount=ring(.018,.021);
    face(...ring(-.009,0).reverse());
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
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);
  gl.enableVertexAttribArray(0);
  gl.bindVertexArray(null);
  return {buffer,vao,program:program(freeVert,freeFrag),count:vertices.length/4/prints.length};
}

export const WALL = `
uniform vec4 uFall[6];
float sway(int i){return uFall[i].w;}
const vec2 film=vec2(2560.,1440.);
const float ppm=445.82043;
const vec2 pitch=vec2(.98768834,.15643447);
const vec2 centre[6]=vec2[6](${prints.map(f=>'vec2('+f.x+','+f.y+')').join(',')});
const vec2 extent[6]=vec2[6](${prints.map(f=>'vec2('+f.width/2+','+f.height/2+')').join(',')});
const float initial[6]=float[6](${prints.map(f=>f.tilt.toFixed(5)).join(',')});
mat2 roll(float a) {float s=sin(a), c=cos(a); return mat2(c,s,-s,c);}
vec2 pin(int i) {return vec2(0.,.015-extent[i].y);}
uniform sampler2D uWallpaper;
uniform vec4 uPrintAxes[6];
// Project each rigid rectangle into the floor plane. Only the boards
// and raised rug receive this shadow. Keep it soft during a bounce.
float printShade(vec3 p){
  if(p.y>.045 || p.z<.25)return 1.;
  float light=1.;
  for(int i=0;i<6;i++){
    vec3 at=uFall[i].xyz;
    float gap=max(at.y-p.y-.018,0.);
    if(gap>.45)continue;
    vec2 delta=p.xz-at.xz;
    if(dot(delta,delta)>.24)continue;
    vec4 axes=uPrintAxes[i];
    vec2 x=axes.xy,y=axes.zw;
    vec2 q=abs(vec2(dot(delta,x),dot(delta,y)))-extent[i];
    float blur=.024+gap*.31;
    light*=1.-.52*(1.-smoothstep(-.012,blur,max(q.x,q.y)))*exp(-gap*6.);
  }
  return light;
}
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
    shade=(1.-smoothstep(0.,.033,length(max(q,vec2(0.)))))*(1.-smoothstep(.102,.205,uFall[i].z));
  }
  lamp=mix(lamp,l*l*uLampW*(1.-.49*shade),weight);
  tv=mix(tv,t*t*uTvW.z*(1.-.22*shade),weight);
  rest=mix(rest,r*r*uRestW*(1.-.16*shade),weight);
}`;

// Every frame shares the live depth buffer with the actors, table,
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
out vec2 uv,board;
out float thickness;
void main(){
  vec3 v=vec3(aPos.x,-aPos.y,aPos.z-.018);
  world=at+v+2.*cross(orientation.xyz,cross(orientation.xyz,v)+orientation.w*v);
  gl_Position=vp*vec4(world,1.);
  board=aPos.xy;
  vec2 p=clamp(aPos.xy,-extent+.006,extent-.006);
  vec2 source=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*p;
  uv=(origin+445.82043*source*vec2(1.,.98768834))/vec2(2560.,1440.);
  thickness=aPos.z;
}`;
const freeFrag=`#version 300 es
precision highp float;
${roomMask}
// The glass sheen travels with the wedding photograph, never the wall.
vec3 printGlass(vec2 uv,float level){
  vec2 p=(uv-vec2(.471,.495))*vec2(926.,520.875)*1.218+vec2(462.,259.);
  vec2 f=(p-vec2(379.,60.))/vec2(66.,71.);
  float matte=1.-smoothstep(.46,.5,max(abs(f.x),abs(f.y)));
  return vec3(.009,.007,.004)*level*matte*smoothstep(.04,.5,f.x-f.y);
}
uniform float lampLevel;
uniform vec3 lamp,tv;
uniform sampler2D printLamp,printTv,printRest;
uniform float enc,ambient;
uniform vec3 lampAt,tvAt;
uniform vec4 cut,cutD;
in vec2 uv,board;
uniform vec2 extent;
in vec3 world;
in float thickness;
out vec4 colour;
void main(){
  // The static depth map still contains the original raised moulding.
  // Test against real furniture, never the obsolete print under a tilt.
  clipRoom(vec3(world.xy,max(world.z,.15)));
  vec3 l=texture(printLamp,uv).rgb,t=texture(printTv,uv).rgb,r=texture(printRest,uv).rgb;
  // Preserve the wall pass's split between direct light and bounce.
  vec2 direct=texelFetch(depthTex,ivec2(uv*vec2(textureSize(depthTex,0))),0).ba;
  float lampFill=mix(1.,cut.x,smoothstep(cutD.x,cutD.y,distance(world,lampAt)));
  float tvFill=mix(cut.y,cut.z,smoothstep(cutD.z,cutD.w,distance(world,tvAt)));
  vec3 c=l*l*lamp*mix(lampFill,1.,direct.x)+t*t*tv*mix(tvFill,1.,direct.y)
        +r*r*ambient*cut.w*vec3(.63,1.,1.65);
  c*=mix(1.,.61,smoothstep(.102,1.3,world.z));
  vec3 n=normalize(cross(dFdx(world),dFdy(world)));
  vec3 toLamp=normalize(vec3(.71,1.56,.36)-world);
  float facing=max(0.,dot(n,toLamp));
  // The bevel, walnut rails and pressed fibreboard backing stay attached
  // through the entire turn. No mirrored print on the back of the frame.
  if(thickness<.001 || (thickness<.019 && abs(n.z)<.55)){
    vec2 gap=extent-abs(board);
    float edge=min(gap.x,gap.y);
    float grain=sin(board.y*752.+2.*sin(17.*board.x));
    vec3 surface=vec3(.115,.046,.017)*(.94+.06*grain);
    if(thickness<.001 && edge>.015){
      surface=vec3(.25,.145,.076)*(.93+.03*grain);
      float tab=min(max(gap.y-.026,abs(abs(board.x)-extent.x*.6)-.009),
                    max(gap.x-.026,abs(abs(board.y)-extent.y*.6)-.009));
      if(tab<0.)surface=vec3(.025,.022,.018);
    }
    vec3 wood=surface*(vec3(.022,.027,.039)+lamp*(.13+.47*facing)+tv*.17);
    // Keep the baked rail colour at the wall. Only reveal the deeper
    // side grain once the edge peels away from the hanging position.
    c=mix(c,wood,thickness<.001?1.:smoothstep(.15,.40,world.z));
  }else{
    c+=printGlass(uv,lampLevel)*(1.-smoothstep(.15,.55,world.z));
    float glint=pow(max(0.,dot(n,normalize(toLamp+vec3(0.,.156,.988)))),24.);
    c+=lamp*glint*.048*smoothstep(.15,.55,world.z);
  }
  // Tag the whole print, including its bevel, for the composite in live.js.
  float coverage=enc>.5?254./255.:1.00390625;
  colour=vec4(enc>.5?sqrt(min(c/8.,1.)):c,coverage);
}`;
export function drawGallery(gl,mesh,frames,vp,live,view,enc,tex,lamp,tv,k,cut,lampLevel){
  const {p,u}=mesh.program;
  gl.useProgram(p);
  gl.bindVertexArray(mesh.vao);
  bindRoom(gl,u,live,view);
  // Same depth RG as bindRoom, plus the measured direct-light fractions
  // in BA used for the hanging photo. The plain depth texture lacks BA.
  const lightDepth=live.seen?.get(live.pictures.depth16);
  if(lightDepth)gl.bindTexture(gl.TEXTURE_2D,lightDepth);
  for(const [unit,name,map] of [[1,'printLamp',tex.room_lamp_lo],[2,'printTv',tex.room_tv_lo],[3,'printRest',tex.room_rest_lo]]){
    gl.activeTexture(gl.TEXTURE0+unit);
    gl.bindTexture(gl.TEXTURE_2D,map);
    gl.uniform1i(u[name],unit);
  }
  gl.uniformMatrix4fv(u.vp,false,vp);
  gl.uniform3fv(u.lamp,lamp.map(x=>x*k('room_lamp')));
  gl.uniform3fv(u.tv,tv.map(x=>x*k('room_tv')));
  gl.uniform1f(u.ambient,k('room_rest'));
  gl.uniform1f(u.lampLevel,lampLevel);
  gl.uniform4fv(u.cut,cut.k);
  gl.uniform4fv(u.cutD,cut.d);
  gl.uniform3fv(u.lampAt,live.meta.lamp.at);
  const t=live.meta.tv.at;
  gl.uniform3f(u.tvAt,t[0],t[1],t[2]-.45);
  gl.uniform1f(u.enc,enc);
  for(const f of frames){
    gl.uniform3f(u.at,f.pose[0],f.pose[1],f.pose[2]);
    gl.uniform4fv(u.orientation,f.q);
    gl.uniform2f(u.origin,f.x,f.y);
    gl.uniform2f(u.extent,f.width/2,f.height/2);
    gl.uniform1f(u.angle,f.tilt);
    gl.drawArrays(gl.TRIANGLES,f.i*mesh.count,mesh.count);
  }
  gl.bindVertexArray(null);
}
