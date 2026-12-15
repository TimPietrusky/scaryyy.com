// One pre-solved performance on Jo's own skeleton. No simulation or readback
// of thousands of skinned points on a phone. See scripts/proof/finish-bake.mjs.
import {data,fps,names,rest} from './finish-track.js';
const samples = new Int16Array(Uint8Array.from(atob(data), c=>c.charCodeAt(0)).buffer);
const stride=7+4*names.length;
const last=samples.length/stride-1;
const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
const mix=(a,b,t)=>a+(b-a)*t;
function turn(a,i,b,j,t,out,k){
  const sign=a[i]*b[j]+a[i+1]*b[j+1]+a[i+2]*b[j+2]+a[i+3]*b[j+3]<0?-1:1;
  let length=0;
  for(let n=0;n<4;n++){
    const v=mix(a[i+n],sign*b[j+n],t);
    out[k+n]=v;
    length+=v*v;
  }
  const norm=1/Math.sqrt(length||1);
  for(let n=0;n<4;n++)out[k+n]*=norm;
}
export function createJoFinish(man){
  const initial=man.capturePose();
  const base=Float32Array.from(rest,v=>v/32767);
  const channel=names.map(n=>4*man.B[n]);
  const pose={q:base.slice(),pr:new Float32Array(4),pp:[0,0,0],lean:0,u:0};
  const door=man.doorOpen;
  // Pull the seated figure clear of the backrest before carrying him
  // toward the foreground. From the doorway, he rises in the open aisle.
  const sofa=initial.pp[0]>.95&&initial.pp[0]<3.32&&initial.pp[2]>2.28&&initial.pp[2]<3.35;
  man.voice?.stop?.();
  Object.assign(man,{walk:null,next:null,turn:null,alarm:null,jolt:null,fright:null,
    voice:null,reach:0,reachTo:null,releaseArm:null,grip:0,pull:0,from:null,blend:1,
    state:'seized',t:0,hasProp:false,defiance:null,pendingReveal:null});
  return t=>{
    const f=Math.min(t*fps,last),i=Math.floor(f),frac=f-i;
    const a=i*stride,b=Math.min(i+1,last)*stride;
    pose.q.set(base);
    turn(samples,a+3,samples,b+3,frac,pose.pr,0);
    channel.forEach((offset,n)=>turn(samples,a+7+n*4,samples,b+7+n*4,frac,pose.q,offset));
    // Preserve his exact seated, reclined, walking or reaching pose. His
    // shoulders are pulled first. The hips are carried across as he lifts.
    const blend=ease((t-.012)/.55);
    if(blend<1){
      for(let k=0;k<pose.q.length;k+=4)turn(initial.q,k,pose.q,k,blend,pose.q,k);
      turn(initial.pr,0,pose.pr,0,blend,pose.pr,0);
    }
    const pull=sofa?ease((t-.31)/.36):ease((t-.105)/.55);
    for(let n=0;n<3;n++){
      const target=mix(samples[a+n],samples[b+n],frac)/6000;
      const origin=samples[n]/6000;
      pose.pp[n]=mix(initial.pp[n],target,n===1?blend:pull);
      if(n!==1)pose.pp[n]+=(target-origin)*(1-pull)*blend;
    }
    const clear=ease((t-.05)/.29)*(1-ease((t-.34)/.17));
    pose.pp[1]+=(sofa ? .49 : .19)*clear;
    man.doorOpen=door*(1-blend);
    man.root.x=pose.pp[0];
    man.root.z=pose.pp[2];
    man.root.y=0;
    man.t=t;
    man.pose(0,pose);
  };
}
