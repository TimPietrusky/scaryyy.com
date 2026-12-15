// The generated mask lives in pixels of the unpanned 2560 × 1440 room.
// Each photo keeps the part of that mask it intercepted when the wave hit.
const uniforms=`
uniform vec4 photoAt[6],photoQ[6];
uniform vec2 halfPrint[6];
vec3 rotatePhoto(vec4 r,vec3 p){
  return p+2.*cross(r.xyz,cross(r.xyz,p)+r.w*p);
}`;

export const frameVertex=`${uniforms}
uniform mat3 impression[6];
out vec2 stainPx;
flat out int attached;
out vec4 cut[6];
vec3 placeStain(vec2 pixels, vec2 corner){
  attached=gl_InstanceID-1;
  vec3 world;
  if(attached<0){
    stainPx=pixels;
    vec2 p=pixels/445.82043;
    world=vec3(p.x-.2,(2.3-p.y+.079*.15643447)/.98768834,.079);
  }else{
    vec2 local=corner*halfPrint[attached];
    stainPx=(impression[attached]*vec3(local,1.)).xy;
    world=photoAt[attached].xyz+rotatePhoto(photoQ[attached],vec3(local,.019));
  }
  for(int j=0;j<6;j++){
    // xy cuts the original holes in the wall. zw also masks the two
    // pivoting frames when they swing across fresh wallpaper.
    cut[j]=vec4(99.);
    if(impression[j][2].z>0.)
      cut[j].xy=(inverse(impression[j])*vec3(stainPx,1.)).xy;
    if(attached<0&&j<2&&photoAt[j].w>0.){
      vec3 v=world-photoAt[j].xyz;
      v.y-=.158384*(v.z-.019);
      cut[j].zw=rotatePhoto(vec4(-photoQ[j].xyz,photoQ[j].w),vec3(v.xy,0.)).xy;
    }
  }
  return world;
}`;

export const frameFragment=`${uniforms}
in vec2 stainPx;
flat in int attached;
in vec4 cut[6];
void clipStain(vec3 world){
  if(attached>=0){
    // Leave the wooden back clean as a released frame turns away.
    if(cut[attached].x>1.||dot(rotatePhoto(photoQ[attached],vec3(0.,0.,1.)),eye.xyz)>=0.)discard;
    clipRoom(world);
  }else{
    for(int j=0;j<6;j++){
      if(all(lessThanEqual(abs(cut[j].xy),halfPrint[j])))discard;
      if(j<2&&all(lessThanEqual(abs(cut[j].zw),halfPrint[j])))discard;
    }
  }
}`;

const PANELS=6;
export class StainFrames {
  constructor(){
    this.centres=new Float32Array(PANELS*4);
    this.rotations=new Float32Array(PANELS*4);
    this.limits=new Float32Array(PANELS*2);
    this.impressions=new Float32Array(PANELS*9);
    this.contacts=[];
    this.reset();
  }
  reset(){
    this.contacts.length=0;
    this.locked=false;
    this.impressions.fill(0);
  }
  update(effects,age){
    if(!this.locked)this.contacts.length=0;
    for(const f of effects.frames){
      const j=f.i,r=j*4;
      this.limits[j*2]=f.width/2;
      this.limits[j*2+1]=f.height/2;
      if(f.age===null){
        // Same hinge and initial tilt as the gallery vertex shader.
        const a=f.tilt+effects.frameAngle(j), h=f.height/2-.015;
        this.centres[r]=f.pose[0]+h*(Math.sin(f.tilt)-Math.sin(a));
        this.centres[r+1]=f.pose[1]+h*(Math.cos(f.tilt)-Math.cos(a));
        this.centres[r+2]=.102;
        this.centres[r+3]=1;
        this.rotations[r]=this.rotations[r+1]=0;
        this.rotations[r+2]=-Math.sin(a/2);
        this.rotations[r+3]=Math.cos(a/2);
      }else{
        this.centres.set(f.pose,r);
        this.centres[r+3]=0;
        this.rotations.set(f.q,r);
      }
      if(this.locked)continue;
      // Project each local frame axis into the original plate. This also
      // handles a frame already partway through its fall at impact.
      const m=j*9,ppm=445.82043,cy=.98768834,sz=.15643447;
      const a=this.rotations[r],b=this.rotations[r+1],c=this.rotations[r+2],d=this.rotations[r+3];
      const nx=2*(a*c+b*d),ny=2*(b*c-a*d),nz=1-2*(a*a+b*b);
      if(f.down||cy*nz+sz*ny<.015){
        this.impressions[m+8]=0;
        continue;
      }
      const x=this.centres[r]+.019*nx;
      const y=this.centres[r+1]+.019*ny;
      const z=this.centres[r+2]+.019*nz;
      this.impressions.set([
        ppm*(1-2*(b*b+c*c)),ppm*2*(sz*(a*c-b*d)-cy*(a*b+c*d)),0,
        ppm*2*(a*b-c*d),ppm*(2*sz*(b*c+a*d)-cy*(1-2*(a*a+c*c))),0,
        ppm*(x+.2),ppm*(2.3-cy*y+sz*z),1
      ],m);
      this.contacts.push(j);
    }
    if(age>=.39)this.locked=true;
  }
  bind(gl,u,effects,age){
    this.update(effects,age);
    gl.uniform4fv(u['photoAt[0]'],this.centres);
    gl.uniform4fv(u['photoQ[0]'],this.rotations);
    gl.uniform2fv(u['halfPrint[0]'],this.limits);
    gl.uniformMatrix3fv(u['impression[0]'],false,this.impressions);
  }
}
