// The finish owns her existing rig for the duration of the shot. Measure all
// movement in room metres and sample poses on Jo's clock, including dropped frames.
const sat = t => Math.max(0, Math.min(1, t));
const mix = (a,b,t) => a+(b-a)*t;
function ease(t,a,b) {
  const u = sat((t-a)/(b-a));
  return u*u*(3-2*u);
}
const upright = [0,0,0,1];
function turn(from=upright,to=upright,u) {
  const s = from.reduce((dot,v,i)=>dot+v*to[i],0) < 0 ? -1 : 1;
  const q = from.map((v,i)=>mix(s*v,to[i],u));
  const n = Math.hypot(...q);
  return q.map(v=>v/n);
}

// The root is her displayed position, not her navigation target. Approach
// either shoulder so she never needs to turn round in the air to make contact.
const direction=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
function takeoffPlan(live) {
  const {x,y,z,yaw}=live.at;
  const side=x<2?-1:1, tx=2+.36*side, tz=1.76;
  const distance=Math.hypot(tx-x,tz-z);
  const reach=ease(distance,.18,1.53);
  const facing=-side*Math.PI/2;
  const heading=facing+direction(facing,Math.atan2(tx-x,tz-z))*ease(distance,.34,.82);
  const front=ease(z,3.54,4.35);
  const height=mix(.70,1.21,reach)+.12*front-.14*sat(1.70-z);
  return {x,y,z,yaw,tx,tz,side,facing,heading,reach,height,front,
    floor:live.floor.height(x,z),landing:live.floor.height(tx,tz)};
}

const pitch = a => [Math.sin(.5*a),0,0,Math.cos(.5*a)];
// Model-space roll after pitch.
function tip(x,z) {
  const s=Math.sin(x*.5), c=Math.cos(x*.5), a=Math.sin(z*.5), b=Math.cos(z*.5);
  return [s*b,s*a,c*a,c*b];
}

// Seconds, left upper arm from vertical, elbow, wrist, counter-arm,
// forward bend, chin pitch, knee compression. Angles in radians.
// The wrist catches up last on each change of direction.
const marks = [
  [0,    .02,.02, .04,  .02, .06,  .13, 0],
  [.09, 1.53,.08,-.28,  .01, .11, -.16, 0],
  [.15, 1.70,.04, .06, -.03, .14, -.18, 0],
  [.33, 2.67,.13, .20, -.04,-.05, -.56, 0],
  [.67, 2.72,.05, .24, -.03,-.08, -.64, 0],
  [1.90,2.68,.08, .27,  .02,-.06, -.62, 0],
  [2.07,1.34,1.64,.31,  .03, .02, -.49, .03],
  [2.23,1.88,.03,-.22, -.19, .45, -.28, .10],
  [2.50,1.81,.05,-.08, -.15, .42, -.23, .06],
  [3.07,1.79,.08,-.04, -.03, .32, -.17, 0],
  [3.29,2.66,.12, .20, -.11,-.06, -.48, 0],
  [3.34,2.58,.21, .29, -.12,-.09, -.47, 0],
  [3.56, .54,.08,-.23, -.28, .47,  .12, .09],
  [3.88, .37,.18,-.13, -.09, .29,  .23, .03],
  [4.21, .03,.06,-.12, -.04, .12,  .23, 0],
  [4.91, .03,.06,-.12, -.04, .12,  .23, 0],
  [5.18,-.94,.18,-.21, -.98,1.42, -.53, .87],
  [5.24,-.89,.23,-.17,-1.12,1.51, -.51, .90],
  [5.375,1.57,.22,-.05,1.42, .61, -.34, .14],
  [5.51,1.88,.09,-.22, 1.75, .85, -.41, .40],
  [5.63,1.72,.03,-.12, 1.67,1.00, -.54, .69],
  [5.75,1.24,.07,-.10, 1.17,1.11, -.45, .90],
  [5.88, .43,.14,-.11,  .40,1.46, -.39, .99],
  [5.96, .19,.11,-.03,  .24,1.77, -.59,1.00],
  [6.06, .14,.13,-.09,  .18,2.01, -.48,1.00],
  [6.26, .17,.10,-.10,  .19,1.61, -.99,1.00],
  [6.50, .14,.09,-.09,  .17,1.74, -.88,1.00],
  [6.90, .14,.09,-.09,  .17,1.70, -.96,1.00],
  [7.30, .14,.09,-.09,  .17,1.64,-1.22,1.00],
];
function poseAt(t) {
  const i=marks.findIndex(p=>p[0]>=t);
  if(i<=0) return marks.at(i);
  const a=marks[i-1], b=marks[i], u=ease(t,a[0],b[0]);
  return a.map((v,k)=>mix(v,b[k],u));
}

// The planted shin solve changes at a discrete joint angle. Blend only the
// eight affected joints before skinning, both on approach and when rising.
function legTransition(live) {
  const B=live.bone, w=live.world;
  const joints=[B.thigh_l,B.calf_l,B.foot_l,B.ball_l,B.thigh_r,B.calf_r,B.foot_r,B.ball_r];
  let folded=false, previous=null, elapsed=1;
  return dt=>{
    const planted=w[B.calf_l].t[1]<.075;
    if(planted!==folded) {
      elapsed=0;
      folded=planted;
    }
    elapsed+=dt;
    const duration=folded?.096:.15;
    if(elapsed<duration && previous) {
      const u=ease(elapsed,0,duration);
      for(let i=0;i<joints.length;i++) {
        const joint=w[joints[i]], last=previous[i];
        joint.q=turn(last.q,joint.q,u);
        joint.t=joint.t.map((v,k)=>mix(last.t[k],v,u));
      }
    } else if(live.kneel>.72) {
      previous??=joints.map(()=>({q:[],t:[]}));
      for(let i=0;i<joints.length;i++){
        const joint=w[joints[i]];
        for(let k=0;k<4;k++) previous[i].q[k]=joint.q[k];
        for(let k=0;k<3;k++) previous[i].t[k]=joint.t[k];
      }
    }
  };
}

function command(live,t,dt,man,start) {
  const rise=ease(t,7.30,7.96);
  const [,raise,elbow,wrist,rear,bend,chin,knee]=poseAt(t).map(v=>v*(1-rise));
  const u=sat((t-5.375)/.585);
  const touch=ease(t,5.78,5.945)*(1-ease(t,7.30,7.59));
  const arc=4*u*(1-u), chest=man.wp[man.B.spine_03];
  const {tx,tz,side,front}=start;
  // Pivot toward Jo as he rises and sweeps across the ceiling. At very
  // close range keep her last heading instead of snapping through him.
  const dx=chest[0]-start.x, dz=chest[2]-start.z;
  if(t<4.64 && dx*dx+dz*dz>.09) {
    const d=direction(start.yaw,Math.atan2(dx,dz));
    start.yaw+=Math.sign(d)*Math.min(Math.abs(d)*(1-Math.exp(-dt*17)),dt*9.5);
  }
  const takeoff=ease(t,4.65,5.32);
  const aim=start.yaw+direction(start.yaw,start.heading)*takeoff;
  const yaw=aim+direction(aim,start.facing)*ease(t,5.61,5.91);
  // From the near edge of the couch, lift before crossing its back.
  // From the glass, cover more ground early to clear it on the descent.
  const cross=mix(ease(u,.075,1),1-(1-u)**1.65,ease(start.z,4.20,7.15));
  const travel=mix(u,cross,front);
  const x=mix(start.x,tx,travel), z=mix(start.z,tz,travel);
  const ground=mix(start.y,start.floor,ease(t,0,.15));
  const y=mix(ground,start.landing,travel)+start.height*arc;
  Object.assign(live.at,{x,y,z,yaw});
  live.kneel=knee+.20*(1-start.reach)*arc*(1-ease(t,5.65,5.89));
  live.hunch=bend;
  live.twist=[.065-.17*ease(t,.28,.46)+.14*ease(t,2.84,3.2),-.19*(1-takeoff)+.33*ease(t,6.65,7.23),0].map(v=>v*(1-rise));
  const g=live.glitch;
  g.head=pitch(chin);
  const release=ease(t,2.12,2.30)*(1-ease(t,3.07,3.33));
  const spread=(.09+.11*arc+.21*release)*(1-ease(t,5.66,5.88));
  const left=side>0?'l':'r', right=side>0?'r':'l';
  g.limbs={
    ['upperarm_'+left]:tip(-bend-raise,side*spread),
    ['lowerarm_'+left]:pitch(-elbow), ['hand_'+left]:pitch(-wrist+.83*touch),
    ['upperarm_'+right]:tip(-bend-rear,-.08*side*(1-ease(t,5.66,5.88))),
    ['lowerarm_'+right]:pitch((-.09-.04*arc)*(1-rise)), ['hand_'+right]:tip(.83*touch,-.09*side*(1-rise)),
  };
  // Blend into two-bone contact while descending. Her wrists stay planted
  // through compression and rebound even if the body underneath moves.
  live.hands=t<5.78 || t>=7.59 ? null : [side,-side].map(s=>[
    mix(x-side*(.55-rise*.68),chest[0]-.13,touch), mix(y+.59+rise*.40,chest[1]+.164,touch), z+s*.104
  ]);
  if (t>=5.96) live.blood=.68+.32*ease(t,5.96,6.20);
}

// The shot owns the root directly, bypassing normal navigation.
function settle(live,dt,t) {
  const n=Math.max(1,Math.ceil(dt/.008)),h=dt/n;
  const {p,v}=live.lagHair;
  const fall=-.09*ease(t,5.96,6.26)*(1-ease(t,7.30,7.88));
  for(let k=0;k<n;k++) for(let i=0;i<3;i++){
    v[i]-=(46*(p[i]-(i===1?fall:0))+5.5*v[i])*h;
    p[i]=Math.max(-.11,Math.min(.11,p[i]+h*v[i]));
  }
}

function clearPose(live) {
  live.path.length=0;
  live.vel.fill(0);
  live.keys.x=live.keys.z=0;
  Object.assign(live,{hunch:0,kneel:0,blend:0,jumpHeight:0,faceTo:null,force:null,
    hands:null,scarePose:null,ceiling:null,stare:0,jolt:0,hairPart:0,twist:[0,0,0]});
  Object.assign(live.glitch,{snap:null,went:false,twitch:-1,hold:.65,head:upright,
    headTo:upright,limbs:{},limbsTo:{},last:null});
  live.glitch.echo.length=0;
  Object.assign(live.reach,{on:false,t:0,value:0,from:0});
}

export function createGhostFinish(live) {
  const g=live.glitch;
  const start=takeoffPlan(live);
  const from={head:g.head,limbs:g.limbs,blend:live.blend};
  clearPose(live);
  live.force={reach:0};
  live.finishLegs=legTransition(live);
  let done=false;
  return {
    step(t,dt,man) {
      if(done) return;
      live.time+=dt;
      live.joAt=null;
      live.path.length=0;
      command(live,t,dt,man,start);
      const a=live.at;
      if(t<.15) {
        const u=ease(t,0,.15);
        live.blend=from.blend*(1-u);
        g.head=turn(from.head,g.head,u);
        for(const name in g.limbs)g.limbs[name]=turn(from.limbs[name],g.limbs[name],u);
      } else live.blend=0;
      a.speed=a.turn=0;
      Object.assign(live.go,{x:a.x,z:a.z,yaw:a.yaw,speed:0});
      settle(live,dt,t);
      live.partStep(dt);
      live.finishDive=start.reach*ease(t,5.38,5.57)*(1-ease(t,5.73,5.95));
      live.finishTrail=live.finishDive*(-.25+.41*ease(t,5.49,5.79));
      live.finishAir=live.quietFabric?.matches?0:live.finishDive;
      live.pose(dt);
      // The roots follow the head. The wet lengths lag as she travels,
      // sweep past her face and whip upwards when her torso recoils.
      if(t>=5.375 && t<6.68 && !live.quietFabric?.matches){
        const air=ease(t,5.375,5.66)*(1-ease(t,5.77,6.01));
        const spill=ease(t,5.81,6.05)*(1-ease(t,6.18,6.56));
        const whip=ease(t,6.03,6.24)*(1-ease(t,6.24,6.56));
        const lift=ease(t,5.59,5.90)*(1-ease(t,5.90,6.08));
        live.lagHair.p[1]=.10*air+.32*lift+.31*whip-.09*ease(t,5.96,6.26);
        const lag=.16*air*start.reach-.20*spill;
        live.lagHair.p[0]=-Math.sin(a.yaw)*lag;
        live.lagHair.p[2]=-Math.cos(a.yaw)*lag;
      }
    },
    end() {
      if(done) return;
      done=true;
      live.finishLegs=null;
      live.finishAir=live.finishDive=live.finishTrail=0;
      clearPose(live);
      const {x,z,yaw}=live.at;
      live.place({x,z,yaw,y:live.floor.height(x,z),hold:.65});
    },
  };
}
