// The retargeted mesh stops skinning at the wrist despite retaining the
// finger chains. Assign its distal vertices to those chains in bind space.
// The v5 hand is slightly longer and wider than the capture skeleton.
export function skinHands(meta,D) {
  const {lo,hi}=meta.box;
  const {jo_body_pos:p,jo_body_joints:j,jo_body_weights:w}=D;
  const xyz=(i,k)=>lo[k]+(hi[k]-lo[k])*p[3*i+k]/65535;
  const chains=[];
  for(const [side,sign] of [['r',-1],['l',1]]) {
    const hand=meta.bones.indexOf('hand_'+side);
    const fingers=['index','middle','ring','pinky','thumb'].map((name,k)=>{
      const start=k===4?.703:.761-.005*k;
      const stride=k===4?.024:.035-.002*k;
      const bones=[1,2,3].map(n=>meta.bones.indexOf(name+'_0'+n+'_'+side));
      const chain={hand,sign,start,stride,bones,k};
      chains.push(chain);
      return chain;
    });
    for(let i=0;i<p.length/3;i++) {
      const o=4*i;
      if(j[o]!==hand) continue;
      const x=sign*xyz(i,0),z=xyz(i,2);
      const thumb=z>.018 && xyz(i,1)<1.416;
      const f=fingers[thumb?4:z>-.012?0:z>-.035?1:z>-.059?2:3];
      const u=Math.min(3,(x-f.start)/f.stride+.6);
      if(u<=0)continue;
      const k=Math.floor(u);
      j[o]=k===0?hand:f.bones[k-1];
      j[o+1]=f.bones[Math.min(2,k)];
      w[o]=Math.round(255*(1-u+k));
      w[o+1]=255-w[o];
      w[o+2]=w[o+3]=0;
    }
  }
  return chains;
}

// The padded part of the palm meets the side of the hand-held prop.
// In mesh bind space the wrist is (-.656, 1.410, -.055). Measure the
// actual contact point from his skin, independent of the animated wrist.
export const PALM = [-.7193,1.4016,-.0323];
export const CONTACT = [.072,.038,.032];

// Compose successive curls about the fitted knuckles in the palm's local
// space. At zero grip the deformation is exactly the original wrist pose.
export function curlHands(data,chains,hand,grip,cradle=false) {
  const curl=cradle?[.78,1.07,.59]:[.5,.87,.52];
  for(const {hand:h,sign,start,stride,bones,k} of chains) {
    let parent=h*16;
    for(let n=0;n<3;n++) {
      const out=bones[n]*16;
      const angle=hand===h ? -sign*grip*(k===4?(cradle?.47:.32):curl[n]) : 0;
      const x=sign*(start+n*stride),y=1.409;
      const c=Math.cos(angle),s=Math.sin(angle);
      for(let r=0;r<4;r++) {
        const a=data[parent+r], b=data[parent+4+r];
        data[out+r]=c*a+s*b;
        data[out+4+r]=c*b-s*a;
        data[out+8+r]=data[parent+8+r];
        data[out+12+r]=data[parent+12+r]+(a-data[out+r])*x+(b-data[out+4+r])*y;
      }
      parent=out;
    }
  }
}
