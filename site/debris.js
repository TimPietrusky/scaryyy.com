// Fixed 120 Hz box contacts in room metres. A prop is attached until a
// key releases it. Only the short pull clear of its mounting is guided.
import {World,Body,Box,Vec3,SAPBroadphase} from './vendor/cannon-es.js';
import {propTip} from './prop-tip.js';

const step=1/120;
const clamp=t=>Math.max(0,Math.min(1,t));
const box=(x,y,z)=>new Box(new Vec3(x*.5,y*.5,z*.5));
// Same room coordinates as the walnut table mesh in living_room.py.
export const sideTable={x:3.37,z:2.95,r:.346,top:.535};

// Twelve sides keep a falling cover off the invisible corners of a box.
// The compact Cannon bundle includes convex hulls as the box's narrow phase.
function disk(radius,height){
  const Hull=box(1,1,1).convexPolyhedronRepresentation.constructor;
  const n=12,ring=Array.from({length:n},(_,i)=>i);
  const vertices=[-height/2,height/2].flatMap(y=>ring.map(i=>{
    const a=2*Math.PI*i/n;
    return new Vec3(radius*Math.cos(a),y,radius*Math.sin(a));
  }));
  const faces=ring.map(i=>{
    const j=(i+1)%n;
    return [i,i+n,j+n,j];
  });
  faces.push(ring,ring.map(i=>2*n-1-i));
  return new Hull({vertices,faces});
}
// A body exists from the instant the cover clears the shelf until it
// bursts. Only the guided part of a throw temporarily detaches it.
const liftable=p=>!!p.body && !p.burstPages;
// The bound wool surface in the baked room is 26–27 mm above the boards.
const pile=.0265;
// Image-space vertical in the locked 9° room view. The open face of
// the cutaway is slightly narrower than the collision shell for prints.
const up=new Vec3(0,.98768834,-.15643447),local=new Vec3();
function roofOverlap(b,y,z){
  const h=b.shapes[0].halfExtents;
  b.vectorToLocalFrame(up,local);
  return (up.y*y+up.z*z+Math.abs(local.x)*h.x+Math.abs(local.y)*h.y+Math.abs(local.z)*h.z-2.062)/up.y;
}
const LEFT=1,RIGHT=2,FLOOR=4,TOP=8,BACK=16,FRONT=32;
const circle=Math.PI*2,fan=Math.PI*(3-Math.sqrt(5));

// Probe the live skeleton, including a turned shoulder and the extended
// forearm. The thinner limbs have a midpoint between their two joints.
const zones=[
  ['head',.135],['neck_01',.115],['spine_03',.185],['spine_02',.168],
  ['spine_01',.158],['pelvis',.172],
];
for(const side of ['_l','_r']){
  for(const [joint,r,next] of [
    ['upperarm',.096,'lowerarm'],['lowerarm',.071,'hand'],['hand',.082],
    ['thigh',.109,'calf'],['calf',.081,'foot'],['foot',.068],['ball',.062],
  ])zones.push([joint+side,r,next && next+side]);
}
const sample=new Vec3(),nearest=new Vec3(),beamEnd=new Vec3();
function contact(b,centre,r){
  const {x,y,z}=b.shapes[0].halfExtents;
  b.pointToLocalFrame(centre,nearest);
  nearest.set(Math.max(-x,Math.min(x,nearest.x)),Math.max(-y,Math.min(y,nearest.y)),Math.max(-z,Math.min(z,nearest.z)));
  b.pointToWorldFrame(nearest,nearest);
  return nearest.distanceSquared(centre)<=r*r;
}
function touched(b,man,parts,side){
  for(const [name,r,next] of parts){
    if(side && !name.endsWith(side))continue;
    const a=man.wp[man.B[name]];
    if(!a)continue;
    sample.set(a[0],a[1],a[2]);
    if(contact(b,sample,r))return true;
    if(next){
      const end=man.wp[man.B[next]];
      if(!end)continue;
      sample.set((a[0]+end[0])*.5,(a[1]+end[1])*.5,(a[2]+end[2])*.5);
      if(contact(b,sample,r))return true;
    }
  }
  return false;
}
const fists=[['hand_l',.12],['hand_r',.12]];
const feet=[['ball_l',.115],['ball_r',.115],['foot_l',.103],['foot_r',.103]];

// Clip the visible red segment against the rotating cover, in book space.
// Neither its infinite extension nor the screen-space glow counts.
function crosses(b,start,end){
  const h=b.shapes[0].halfExtents;
  sample.set(...start);b.pointToLocalFrame(sample,nearest);
  sample.set(...end);b.pointToLocalFrame(sample,beamEnd);
  let lo=0,hi=1;
  for(const axis of ['x','y','z']){
    const from=nearest[axis],dir=beamEnd[axis]-from,r=h[axis]+.012;
    if(Math.abs(dir)<1e-8){
      if(Math.abs(from)>r)return false;
    }else{
      const a=(-r-from)/dir,c=(r-from)/dir;
      lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c));
      if(lo>hi)return false;
    }
  }
  return true;
}
// Velocities in room metres per second, indexed by photo then release
// style. The different pivots change which edge bites first and how far
// each frame slides. All six trajectories start at the actual hook pose.
// Nothing on the floor is pinned or moved after the fact.
const releases=[
  // Small landscape into the left aisle.
  [[-.89,.07,2.91],[-.99,-.07,2.66],[-.45,.47,2.98],[-.62,.59,1.58],[-1.24,.17,2.17],[-.68,.06,3.05]],
  // Portrait crosses under the low shelf.
  [[2.13,-.51,.95],[2.01,.24,.37],[1.99,-.44,1.31],[1.79,-.38,.07],[1.75,.01,.11],[1.63,.25,.19]],
  // Street print falls beside the lamp.
  [[-.06,-.47,1.98],[.20,-.25,1.58],[-.05,-.30,2.1],[.35,-.49,.92],[-.46,-.44,1.49],[-.38,-.61,1.43]],
  // Tree to the far end of the shelf, clear of the door.
  [[2.25,-.25,1.44],[2.18,-.27,.73],[1.97,-.29,1.59],[1.58,.05,.58],[1.88,-.39,.85],[1.98,.01,.54]],
  // The high print sails over the couch into the foreground.
  [[.53,2.72,5.86],[1.18,2.17,7.90],[1.30,2.60,7.03],[1.04,2.96,7.73],[.21,2.66,7.41],[.09,2.38,6.71]],
  // The heavy wedding portrait crosses the room to the near side of the book pile.
  [[3.32,-.12,3.06],[3.46,-.15,1.69],[3.49,-.26,2.71],[2.38,-.30,1.93],[2.72,.33,1.63],[2.54,-.19,1.81]],
];
// Pitch, yaw, roll. Preserve each style through the rigid-body handoff.
const spins=[[-.58,1.27,.88],[.92,-.72,-.34],[-1.23,.23,-.28],[-.56,-3.18,.41],[-.65,.43,-2.14],[.21,.71,1.17]];

export class Debris {
  constructor(books,frames){
    this.books=books;
    this.frames=frames;
    this.props=[...books,...frames];
    this.throws=0;
    this.parries=0;
    this.strikes=[];
    this.pending=0;
    this.world=null;
  }
  setup(){
    const w=this.world=new World({gravity:new Vec3(0,-9.81,0),allowSleep:true});
    w.broadphase=new SAPBroadphase(w);
    w.broadphase.axisIndex=0;
    w.solver.iterations=14;
    Object.assign(w.defaultContactMaterial,{friction:.52,restitution:.065,contactEquationRelaxation:3});
    const fixed=(x,y,z,sx,sy,sz)=>{
      const b=new Body({shape:box(sx,sy,sz),position:new Vec3(x,y,z)});
      w.addBody(b);
      return b;
    };
    this.floor=fixed(2.5,-.10,2.4,6,.2,6);
    this.rug=fixed(2.175,pile/2,2.15,2.05,pile,1.8);
    // The small Cannon build exposes its Material via the world. Only frame
    // contacts use these pairs. The wool absorbs more of the strike.
    const Material=w.defaultMaterial.constructor;
    this.wood=new Material({restitution:.5});
    this.floor.material=new Material({restitution:.27});
    this.rug.material=new Material({restitution:.14});
    // The full room holds the photographs. Books also meet the limits
    // of the camera cutaway below, before they can cross a hidden edge.
    this.flying=new Material();
    this.ceiling=fixed(2.35,2.70,2.33,5.1,.20,5.1);
    for(const wall of [
      this.ceiling,
      fixed(2.5,1.3,-.08,5,.16+2.6,.16),
      fixed(2.5,1.3,4.76,5,2.6,.2),
      fixed(-.1,1.3,2.4,.2,2.6,5),
      fixed(4.79,1.3,2.4,.2,2.6,5),
    ])wall.collisionFilterMask=1;
    fixed(3.96,1.06,.22,1.57,2.12,.44); // shelf
    fixed(2.18,.205,.28,1.74,.41,.56);   // television console
    // Close the hidden space behind the screen. A tumbling hardback
    // cannot fit between the panel and the back wall when it turns.
    fixed(2.18,.84,.1675,1.48,.87,.335);
    fixed(2.15,.28,2.97,1.70,.56,.88);   // couch seat
    fixed(2.15,.78,3.2,1.46,.51,.39);     // backrest
    for(const x of [1.39,2.91])fixed(x,.645,2.93,.18,.21,.78);
    const {x,z,r,top}=sideTable;
    const table=new Body({position:new Vec3(x,0,z)});
    table.addShape(disk(r,.068),new Vec3(0,top-.034,0));
    table.addShape(disk(.291,.023),new Vec3(0,top-.389,0));
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2+.56;
      table.addShape(box(.045,.47,.045),new Vec3(.256*Math.cos(a),.235,-.256*Math.sin(a)));
    }
    // The mug and both little stacks of books stay on their shelves.
    table.addShape(box(.14,.14,.13),new Vec3(-.152,top+.07,.044));
    table.addShape(box(.27,.094,.19),new Vec3(.095,top+.047,-.031));
    table.addShape(box(.34,.094,.225),new Vec3(.012,top-.330,-.015));
    w.addBody(table);
    fixed(.51,.21,4.08,.54,.42,.54);
    w.addEventListener('beginContact',({bodyA,bodyB})=>{
      this.touch(bodyA,bodyB);
      this.touch(bodyB,bodyA);
    });
  }
  touch(b,other){
    const p=b.item;
    // The haunt picks up the books. Let a grounded print brace against
    // the floor as the cover arrives, without changing its initial fall.
    if(p?.pose && p.down && !p.braced && other.item && !other.item.pose && b.position.y<.36){
      p.braced=true;
      b.mass=16;
      b.updateMassProperties();
      b.linearDamping=.998;
      b.angularDamping=.994;
    }
    if(!p)return;
    // Only physical contact with a picture charges this individual
    // cover. Store it on the book so a new body after a throw keeps it.
    // Several corners touching at once count as a single launch.
    if(!p.pose && other.item?.pose){
      p.charged=true;
      if(!this.strikes.some(hit=>hit.book===b)){
        this.strikes.push({book:b,frame:other,speed:Math.abs(other.velocity.y-b.velocity.y)});
      }
      if(!p.landed)this.foley?.book(b.position.x,p.shelf??.8);
      p.landed=true;
      return;
    }
    if(p.landed || (!p.spent && other!==this.floor && other!==this.rug && !other.item?.landed))return;
    if(other.position.y>b.position.y)return;
    p.landed=true;
    if(p.pose)p.down=true;
    else this.foley?.book(b.position.x,p.shelf??.8);
  }
  // A flying cover may return from a wall after it leaves Jo's shoulder.
  // Deflect it at the body instead of letting it settle through his legs.
  // Never move sleeping props, the scripted throw or a book above his head.
  glance(b,chest){
    if(b.position.y>chest[1]+.3)return;
    const dx=b.position.x-chest[0],dz=b.position.z-chest[2];
    const r=Math.hypot(dx,dz);
    if(r>=Math.max(.47,.23+b.boundingRadius))return;
    let nx=r?dx/r:1,nz=r?dz/r:0;
    // At the door, deflect down the wall instead of into the jamb.
    if((chest[0]>4.05 && nx>0) || (chest[0]<1 && nx<0)){
      nx=0;nz=dz>=0?1:-1;
    }
    const v=b.velocity,toward=nx*v.x+nz*v.z;
    const push=Math.max(.95,-toward*.52)-toward;
    if(push>0){v.x+=nx*push;v.z+=nz*push}
  }
  // Lead one moving cover at a time. Predict just the free-flight part
  // of the arc, never pull a book toward the hand or script a rebound.
  anticipate(b,man){
    const p=b.position,v=b.velocity,c=man.wp[man.B.spine_03];
    const t=.13,travel=.128;
    const x=p.x+v.x*travel,y=p.y+v.y*travel-4.905*t*t,z=p.z+v.z*travel;
    const dx=x-c[0],dz=z-c[2],d2=dx*dx+dz*dz;
    if(y<.17 || y>2.02 || x<.52 || x>4.57 || z<.12 || z>4.03)return;
    const front=dx*Math.sin(man.root.yaw)+dz*Math.cos(man.root.yaw);
    if(front<-.08)return;
    let kind;
    if(man.canBookBeam){
      if(front<.58 || d2>5 || y<.47 || front*front<.24*d2)return;
      kind='beam';
    }else{
      if(!this.struck && !man.hooks?.game?.hits)return;
      if(d2<.09 || dx*v.x+dz*v.z>1.3)return;
      if(y<.85){
        if(d2>.51 || y>.71)return;
        kind='kick';
      }else{
        if(d2>.43 || Math.abs(y-c[1])>.39)return;
        kind='punch';
      }
    }
    const target=[x,y,z];
    if(man.bookResponse(kind,target,v.toArray())){
      this.response={b,kind,target,at:this.world.time+t};
    }
  }
  shatter(b,man){
    const p=b.item,point=b.position.toArray();
    if(this.response && this.response.b!==b)man.cancelBookResponse();
    this.response=null;
    man.fireBookBeam(point);
    this.ribbon??=propTip(man.propOrigin,man.propAngle);
    this.ribbonEnd=point;
    this.world.removeBody(b);
    p.body=null;
    [p.x,p.y,p.z]=point;
    p.burstPages=p.spent=p.landed=true;
    p.rest=false;
    this.onBookReaction?.('beam',point,b.velocity.toArray(),p);
  }
  // Check the actual contact after the solver. A book that bounced off
  // furniture during the wind-up can miss. It keeps flying unaltered.
  meet(b,man,c){
    const p=b.position,v=b.velocity,now=this.world.time;
    if(this.ribbonEnd && crosses(b,this.ribbon,this.ribbonEnd)){
      this.shatter(b,man);
      return;
    }
    if(!b.item.charged || now<b.clearUntil || v.lengthSquared()<2.2*2.2)return;
    const arm=this.response?.b===b ? this.response : null;
    let kind='hit';
    if(arm && arm.kind==='beam' && now>=arm.at){
      const [x,y,z]=arm.target;
      if(man.canBookBeam && (p.x-x)**2+(p.y-y)**2+(p.z-z)**2<.32**2){
        this.shatter(b,man);
        return;
      }
    }
    const d2=(p.x-c[0])**2+(p.z-c[2])**2;
    if(d2<1.6){
      if(arm && arm.kind!=='beam' && now>=arm.at-.056 && touched(b,man,arm.kind==='kick'?feet:fists)){
        kind=arm.kind;
      }else if(!touched(b,man,zones))kind=null;
    }else kind=null;
    if(!kind){
      if(!this.response && d2<19 && now>=(this.nextReaction??0))this.anticipate(b,man);
      return;
    }
    const incoming=v.toArray(),point=nearest.toArray();
    const dx=p.x-sample.x,dy=p.y-sample.y,dz=p.z-sample.z;
    const n=Math.hypot(dx,dy,dz);
    if(n<.0001)return;
    const nx=dx/n,ny=dy/n,nz=dz/n;
    const inward=-(v.x*nx+v.y*ny+v.z*nz);
    if(kind==='hit'){
      if(inward<=0)return;
      // Lose energy against clothing, including when a second book
      // arrives too soon for another body animation.
      v.set(.72*v.x+1.3*inward*nx,.72*v.y+1.3*inward*ny,.72*v.z+1.3*inward*nz);
      if(arm){man.cancelBookResponse();this.response=null}
    }else{
      this.deflect(b,c,kind,incoming);
      this.response=null;
    }
    b.clearUntil=now+.17;
    if(kind==='hit' && (this.response || !man.bookResponse(kind,point,incoming)))return;
    this.struck=true;
    this.nextReaction=now+.25;
    this.onBookReaction?.(kind,point,incoming,b.item);
  }
  // Use the same response for free ricochets and directed throws.
  deflect(b,c,kind,incoming){
    const x=b.position.x-c[0],z=b.position.z-c[2],length=Math.max(.12,Math.hypot(x,z));
    const push=Math.min(11,3.8+.61*Math.hypot(...incoming));
    const v=b.velocity;
    v.set(push*x/length,kind==='kick'?5.4:2.1-.18*incoming[1],push*z/length);
    b.angularVelocity.set(3.2*v.z,5.2,-2.5*v.x);
  }
  // Reflect each normal once but charge a simultaneous corner as one hit.
  // Tangential speed loses the same fraction as the normal component.
  reflect(b,mask,ny,nz){
    const v=b.velocity;
    if(mask&(LEFT|RIGHT))v.x=-v.x;
    if(mask&(BACK|FRONT))v.z=-v.z;
    if(mask&FLOOR)v.y=-v.y;
    if(mask&TOP){
      const vn=v.y*ny+v.z*nz;
      v.y-=2*vn*ny;
      v.z-=2*vn*nz;
      if(vn>1.1 && this.world.time-(this.lastCeiling??-1)>.085){
        this.lastCeiling=this.world.time;
        this.foley?.book?.(b.position.x,2.6,.62);
      }
    }
    v.scale(.95,v);
    b.angularVelocity.scale(.82,b.angularVelocity);
    b.turn=mask;
    b.turnTime=.024;
  }
  confine(b,dt){
    const p=b.position,v=b.velocity;
    // Ease away from the contact over three fixed ticks. Only the
    // outward travel rounds off, never the incoming flight or speed.
    if(b.turnTime>0){
      b.turnTime-=dt;
      const t=dt*Math.max(0,b.turnTime/.024)**2;
      if(b.turn&(LEFT|RIGHT))p.x-=t*v.x;
      if(b.turn&(FLOOR|TOP))p.y-=t*v.y;
      if(b.turn&(FRONT|BACK))p.z-=t*v.z;
    }
    b.updateAABB();
    // Restore only the pair that has cleared, even in a pile.
    const shape=b.shapes[0];
    if(shape.collisionFilterMask!==-1){
      for(const f of this.frames)if(f.body){
        const bit=f.body.shapes[0].collisionFilterGroup;
        if(!(shape.collisionFilterMask&bit) && !b.aabb.overlaps(f.body.aabb))
          shape.collisionFilterMask|=bit;
      }
    }
    const lo=b.aabb.lowerBound,hi=b.aabb.upperBound;
    let hit=0,active=0,ny=1,nz=0;
    if(lo.x<.42){
      p.x+=.42-lo.x;
      if(v.x<0)hit|=LEFT;
    }else if(hi.x>4.69){
      p.x-=hi.x-4.69;
      if(v.x>0)hit|=RIGHT;
    }
    if(lo.z<0){
      p.z-=lo.z;
      if(v.z<0)hit|=BACK;
    }else if(hi.z>4.15){
      p.z-=hi.z-4.15;
      if(v.z>0)hit|=FRONT;
    }
    let roof=hi.y-2.6;
    if(hi.y>2.07){
      // Exact support of the oriented cover in the projected vertical.
      // Using independent y and z extremes would bounce oblique books early.
      const crop=roofOverlap(b,p.y,p.z);
      if(crop>roof){roof=crop;ny=up.y;nz=up.z}
    }
    if(roof>0){
      p.y-=roof;
      if(v.y*ny+v.z*nz>0)hit|=TOP;
    }
    // Below walking speed the contact solver takes over for tumbling,
    // static friction, resting stacks and the soft bound edge of the rug.
    if(b.item.charged && lo.y<0 && v.y<-1.7){
      p.y-=lo.y;
      this.touch(b,this.floor);
      hit|=FLOOR;
    }else if(lo.y<-.006){
      // Leave room for the slow ground solver without letting an edge
      // tilted into the boards peek through the cutaway's lower lip.
      p.y-=lo.y+.003;
    }
    if(lo.x<.43)active|=LEFT;
    if(hi.x>4.68)active|=RIGHT;
    if(lo.z<.01)active|=BACK;
    if(hi.z>4.14)active|=FRONT;
    if(roof>-.01)active|=TOP;
    if(lo.y<.01)active|=FLOOR;
    b.faces=(b.faces||0)&active;
    // Another object may press a cover back into the same wall. Remove
    // that inward velocity without replaying the rebound or its sound.
    const pinned=hit&b.faces;
    if(pinned&(LEFT|RIGHT))v.x=0;
    if(pinned&(FRONT|BACK))v.z=0;
    if(pinned&FLOOR)v.y=0;
    if(pinned&TOP){
      const vn=v.y*ny+v.z*nz;
      v.y-=vn*ny;v.z-=vn*nz;
    }
    const fresh=hit&~b.faces;
    if(fresh && b.item.charged)this.reflect(b,fresh,ny,nz);
    else if(fresh){
      // A regular hardback thuds against the cutaway. Leave floor
      // restitution and friction to the normal rigid-body solver.
      if(fresh&(LEFT|RIGHT))v.x*=-.12;
      if(fresh&(FRONT|BACK))v.z*=-.12;
      if(fresh&TOP){
        const normal=1.12*(v.y*ny+v.z*nz);
        v.y-=normal*ny;v.z-=normal*nz;
      }
    }
    b.faces|=hit;
    b.aabbNeedsUpdate=true;
  }
  burst({book,frame}){
    // Kick after the solver separates the covers. Only charged covers in
    // this ripple share the gain, so a stronger strike reads as one event.
    const gain=1+.5*Math.random();
    const kick=8.8*gain;
    const origin=book.position;
    const across=origin.x>2.35?-1:1;
    // Start anywhere, then turn by roughly the golden angle per strike.
    // The small variation keeps consecutive paths at least 120° apart.
    const heading=this.heading=this.heading===undefined ? Math.random()*circle :
      (this.heading+fan+.6*(Math.random()-.5))%circle;
    // Keep the lift. Vary only the lateral component, from a steep pop
    // almost straight up to a long diagonal across the room.
    const reach=.14+1.02*Math.random();
    let spoke=0;
    // The struck rim rocks and skids a little. Other prints do not get
    // the supernatural impulse, even when their edges overlap this one.
    // When a falling print covers a book, let the launch pass up
    // through that rim once. Otherwise the solver squeezes the cover
    // between wood and floor and treats each vibration as a new hit.
    if(frame && frame.position.y>origin.y+.015 && origin.y<.36)
      book.shapes[0].collisionFilterMask&=~frame.shapes[0].collisionFilterGroup;
    if(frame?.item.down){
      frame.wakeUp();
      frame.velocity.set(-across*.13,0,.097);
      frame.angularVelocity.set(.55,across*.22,-across*.47);
    }
    for(const p of this.books){
      const b=p.body;
      if(!b || !p.landed || !p.charged)continue;
      const source=b===book;
      // Another primary in this substep gets its own full kick. Never
      // dilute it with the secondary fan from a simultaneous impact.
      if(!source && this.strikes.length>1 && this.strikes.some(hit=>hit.book===b))continue;
      if(!source && b.position.y>.46)continue;
      const dx=b.position.x-origin.x,dz=b.position.z-origin.z;
      const r=Math.hypot(dx,dz);
      const force=kick*(source?1:.94*(1-(r/1.65)**1.5));
      if(force<.55)continue;
      b.wakeUp();
      b.launched=true;
      b.material=this.flying;
      p.rest=false;p.quiet=p.slow=0;
      // Separate even coincident covers, including a pile by the case.
      const angle=source?heading:heading+fan*++spoke;
      const range=source?reach:.62+.38*Math.abs(Math.sin(angle+reach));
      const x=Math.cos(angle)*range,z=Math.sin(angle)*range;
      b.velocity.set(x*force,force,z*force);
      b.angularVelocity.set(z*force*1.6,across*force*.47,-x*force*1.85);
    }
  }
  release(p,rebound=null){
    const frame=!!p.pose;
    const pos=frame?p.pose:[p.x,p.y,p.z];
    const b=new Body({mass:frame?.73:.45,shape:frame?box(p.width+.018,p.height+.018,.036):box(p.w,p.h,p.d),
      position:new Vec3(pos[0],pos[1],pos[2]),sleepSpeedLimit:.24,sleepTimeLimit:.32,
      linearDamping:.21,angularDamping:.42});
    b.item=p;
    if(!frame)b.collisionFilterGroup=2;
    else b.shapes[0].collisionFilterGroup=4<<p.i;
    p.body=b;
    b.quaternion.set(...p.q);
    const side=p.sign, variation=p.scatter??Math.sin(p.i*19.73);
    if(rebound){
      // Kick outward along the contact normal and deflect into the open
      // aisle. A shoulder at the shelf sends the book towards the viewer,
      // one at the couch sends it back towards the TV. The incoming angle
      // and the cover's spin spread repeated rebounds along the floor.
      const {side,up,vx,vz} = rebound;
      b.velocity.set(side*vx,up,vz);
      b.angularVelocity.set(4.6+variation,side*2.7,-side*(6.9+variation*1.6));
    }else if(frame){
      b.material=this.wood;
      const style=p.style??p.i;
      const [pitch,yaw,roll]=spins[style];
      const inertia=.40/(.21+.5*p.height);
      b.velocity.set(...releases[p.i][style]);
      b.angularVelocity.set(pitch*inertia,yaw*inertia,roll*inertia);
      let last=-1;
      b.addEventListener('collide',({body,contact})=>{
        if(body!==this.floor && body!==this.rug && !body.item?.landed)return;
        const speed=contact.getImpactVelocityAlongNormal();
        if(speed<.48 || this.world.time-last<.043)return;
        const strike=last<0?speed:speed*.2;
        last=this.world.time;
        this.foley?.frameImpact?.(b.position.x,strike,body===this.rug);
      });
    }else{
      // Three natural spreads from the case. High books carry farther,
      // lower books tumble clear of their own column. Set only the
      // initial velocity, with the same scatter even in an empty room.
      const high=p.shelf>1,right=p.home>=3.9;
      const t=(.86+Math.sqrt(.86**2+19.62*(p.y-.13)))/9.81;
      const drift=(1-Math.exp(-.236*t))/.236;
      const sideways=(high?3.73:right?4.02:3.55)-p.home;
      const outward=high?1.38:right?.77:.54;
      b.velocity.set((sideways+.17*variation)/drift,.86,(outward+.11*variation)/drift);
      b.angularVelocity.set(variation*2.7,side*1.25,side*(3.75+.9*variation));
    }
    this.world.addBody(b);
  }
  pull(p){
    if(p.pose){
      if(p.swingOff(step,this.foley))this.release(p);
      return;
    }
    // A rapid series of presses can request a support before the book
    // resting on it has cleared the lip. Keep that request queued here.
    if(p.above!=null){
      const top=this.books.find(b=>b.edition===p.above);
      if(top && !top.body && !top.flight && !top.spent)return;
    }
    p.age+=step;
    const t=clamp(p.age/.19);
    // Keep the cover below the board above until its trailing edge clears.
    p.z=p.rear+(.64-p.rear)*t*t;
    p.y=p.base+.026*t*t;
    if(t===1)this.release(p);
  }
  throwReason(){
    if(this.books.some(b=>b.flight))return 'Book in flight';
    if(this.books.some(liftable))return '';
    return this.books.every(b=>b.burstPages) ? 'No books left' : 'Drop a book first';
  }
  throwBook(blocked){
    if(blocked?.() || this.throwReason())return false;
    // New releases go first, then the least recently thrown cover.
    // Bounces, stacking and changing heights never change whose turn it is.
    let p;
    for(const b of this.books)if(liftable(b) && (!p || (b.lastThrow??0)<(p.lastThrow??0)))p=b;
    p.flight={t:0,x:p.x,y:p.y,z:p.z,q:p.q.slice(),blocked,body:p.body};
    p.lastParry=null;
    p.lastThrow=++this.throws;
    p.spent=true;
    p.rest=p.landed=false;
    p.quiet=p.slow=0;
    this.world.removeBody(p.body);
    p.body=null;
    const from=new Vec3(p.x,p.y,p.z);
    for(const o of this.props)if(o.body && o.body.position.distanceSquared(from)<.32)o.body.wakeUp();
    return true;
  }
  fly(p,man,impact,reacting){
    const s=p.flight;
    // Jo can disappear or enter Finish It while the book is airborne.
    // Keep its momentum and let the next physical contact make the sound.
    if(s.blocked?.() || !man || man.dead || man.killed || man.gone){
      if(s.swing && s.swing===man?.response)man.cancelBookResponse();
      p.flight=null;
      this.release(p,{side:1,up:s.vy||0,vx:s.vx||0,vz:s.vz||0});
      return;
    }
    const chest=man.wp[man.B.spine_03];
    const left=man.wp[man.B.upperarm_l],right=man.wp[man.B.upperarm_r];
    if(!chest.every(Number.isFinite) || !left.every(Number.isFinite) || !right.every(Number.isFinite))return;
    if(!s.t){
      if(reacting)man.trackIncoming?.([p.x,p.y,p.z]);
      if(reacting && man.bookGuard && !man.fright && !man.hasProp &&
        man.elapsed+.36>=(this.recoverUntil??0) && man.idle?.action!=='recline'){
        const low=man.standing && (this.lastParry==='punch' || (!this.lastParry && p.y<.65));
        s.guard=low?'kick':'punch';
      }
    }
    // The final sample spans only part of a 120 Hz tick. Measure contact
    // speed over that interval so a short return still has its full weight.
    const dt=Math.min(step,.63-s.t);
    const u=clamp((s.t+=dt)/.63), a=clamp((u-.29)/.71);
    // Choose the near shoulder and stay on that side as he turns.
    // At a wall there is no space to put the cover behind his shoulder.
    // Use the exposed side even when it started right beside his feet.
    s.side??=chest[0]>4.02?-1:chest[0]<.68?1:s.x>=chest[0]?1:-1;
    const shoulder=(right[0]-left[0])*s.side>0?right:left;
    const b=s.body;
    const seated=man.seated || man.state==='rise';
    const low=s.guard==='kick';
    const joint=low ? man.wp[man.B[shoulder===left?'calf_l':'calf_r']] :
      seated && Math.abs(left[1]-right[1])>.18 ? (left[1]>right[1]?left:right) : shoulder;
    // At the end of the spin, one face lies within the shoulder or knee
    // radius. Approach a seated shoulder from the TV side of the couch.
    if(!s.offset){
      const direction=seated?[.42*s.side,.30,-.85]:[s.side,0,0];
      sample.set(...direction);
      b.vectorToLocalFrame(sample,local);
      const h=b.shapes[0].halfExtents;
      const reach=.055+Math.min(h.x/Math.abs(local.x),h.y/Math.abs(local.y),h.z/Math.abs(local.z));
      s.offset=direction.map(d=>d*reach);
    }
    const tx=joint[0]+s.offset[0],ty=joint[1]+s.offset[1],tz=joint[2]+s.offset[2];
    // A repeat press may start at the shoulder. Pull away first to give
    // that throw a readable arc and a real inward velocity at impact.
    s.draw??=Math.max(0,.62-Math.hypot(tx-s.x,tz-s.z));
    const [x,y,z,w]=s.q,c=Math.cos(u*Math.PI),k=Math.sin(u*Math.PI);
    p.q=[c*x-k*y,c*y+k*x,c*z+k*w,c*w-k*z];
    // A ricochet can be caught right against a wall or the ceiling.
    // Keep the spinning corners inside the same limits as free flight.
    b.quaternion.set(...p.q);
    b.position.setZero();
    b.updateAABB();
    const h=b.aabb.upperBound;
    let px=s.x+(tx-s.x)*a+s.side*s.draw*k,pz=s.z+(tz-s.z)*a;
    let py=s.y+(ty-s.y)*(1-(1-u)**2)+.43*k;
    if(s.guard && s.t>.12){
      // Route the incoming cover through the space in front of Jo.
      // Commit the swing about 130 ms ahead, then stop tracking his hand.
      if(!s.committed){
        const sin=Math.sin(man.root.yaw),cos=Math.cos(man.root.yaw);
        // Stay on the chosen side through a turn instead of snapping
        // across his chest when his facing passes the incoming line.
        const side=s.guardSide??=((s.x-chest[0])*cos-(s.z-chest[2])*sin>=0?1:-1);
        const centre=low?man.wp[man.pelvis]:chest;
        s.target=[centre[0]+.5*sin+.24*side*cos,low?.46:centre[1],centre[2]+.5*cos-.24*side*sin];
        if(s.t>=.37){
          s.committed=true;
          if(reacting && !this.response && man.bookResponse(s.guard,s.target,[s.vx,s.vy,s.vz]))
            s.swing=man.response;
        }
      }
      // Start on the ordinary lifting arc. Continue through the reach
      // point toward his body if the active arm or foot misses.
      const [x,y,z]=s.target;
      if(s.t<=.50){
        const w=(s.t-.12)/.38;
        const blend=1-(1-w)**3;
        px+=blend*(s.x+(x-s.x)*w+s.side*s.draw*Math.sin(w*Math.PI)-px);
        py+=blend*(s.y+(y-s.y)*w+.37*Math.sin(w*Math.PI)-py);
        pz+=blend*(s.z+(z-s.z)*w-pz);
      }else{
        const w=(s.t-.50)/.13;
        px=x+(tx-x)*w;
        py=y+(ty-y)*w;
        pz=z+(tz-z)*w;
      }
    }
    px=Math.max(.42+h.x,Math.min(4.69-h.x,px));
    pz=Math.max(h.z,Math.min(4.15-h.z,pz));
    py=Math.max(h.y,Math.min(2.6-h.y,py));
    if(py+h.y>2.062)py-=Math.max(0,roofOverlap(b,py,pz));
    s.vx=(px-p.x)/dt; s.vy=(py-p.y)/dt; s.vz=(pz-p.z)/dt;
    p.x=px; p.y=py; p.z=pz;
    b.position.set(px,py,pz);
    if(reacting && s.swing && s.swing===man.response && s.swing.weight>.65 && s.swing.cancel===undefined &&
      touched(b,man,low?feet:fists,s.swing.side)){
      const point=nearest.toArray(),incoming=[s.vx,s.vy,s.vz];
      p.flight=null;
      this.release(p,{side:1,up:0,vx:0,vz:0});
      this.deflect(p.body,chest,s.guard,incoming);
      p.body.clearUntil=this.world.time+.17;
      p.body.material=this.flying;
      p.body.launched=true;
      this.parries++;
      this.lastParry=p.lastParry=s.guard;
      this.recoverUntil=man.elapsed+(low?.64:.33+.15*Math.abs(s.swing.turn));
      this.onBookReaction?.(s.guard,point,incoming,p);
      return;
    }
    if(u===1){
      if(s.swing && s.swing===man.response)man.cancelBookResponse();
      if(!touched(b,man,zones)){
        p.flight=null;
        this.release(p,{side:1,up:s.vy,vx:s.vx,vz:s.vz});
        return;
      }
      if(!this.blockBookReactions){
        this.foley?.book(p.x,1.3);
        this.struck=true;
        impact([px,py,pz],[s.vx,s.vy,s.vz]);
      }
      p.flight=null;
      const up=1.12+.18*p.sign;
      // Approximate free flight until a tumbling book reaches cover height.
      // Cannon handles the actual fall, drag, furniture and other books.
      const g=-this.world.gravity.y;
      const duration=(up+Math.sqrt(up*up+2*g*(ty-.1)))/g;
      const offset=p.scatter??Math.sin(p.i*19.73);
      const room=s.side>0?4.7-tx:tx;
      const open=clamp((room-.4)/.86);
      const aisle=1.58+.29*offset;
      // Alongside the wall a shallow glancing blow needs to deflect
      // along the wall, clear of his feet, rather than back into him.
      const along=chest[2]<1.59?2.45+.2*offset:.84+.12*offset;
      const vz=(aisle-tz+(1-open)*(along-aisle))/duration;
      const vx=Math.min(1.83+.41*Math.sin(p.i*4.77)+.12*Math.abs(tx-s.x),Math.max(.35,room*1.12));
      this.release(p,{side:s.side,up,vx,vz});
    }
  }
  advance(dt,man,foley,impact){
    if(!this.world){
      if(!this.props.some(p=>p.age!==null))return;
      this.setup();
    }
    this.foley=foley;
    this.pending+=Math.min(.1,dt);
    while(this.pending>=step){
      this.pending-=step;
      let active=false,substeps=1;
      const onFloor=this.frames.some(f=>f.down);
      const chest=man && !man.gone && !man.dead && !man.killed && man.wp?.[man.B?.spine_03];
      const reacting=chest && man.bookResponse && !this.blockBookReactions && !man.hooks?.game?.fleeing &&
        man.state!=='door' && man.state!=='down' && man.defiance?.wind==null;
      if(this.response && (!reacting || this.response.b.item.flight || this.world.time>this.response.at+.037)){
        this.response=null;
        man?.cancelBookResponse?.();
      }
      for(const p of this.props){
        if(p.age===null || p.burstPages)continue;
        if(p.flight)this.fly(p,man,impact,reacting);
        else if(!p.body)this.pull(p);
        const b=p.body;
        if(!b || b.sleepState===Body.SLEEPING)continue;
        if(chest && !p.rest && (b.launched || p.spent && b.turn) &&
          (!reacting || !p.charged || b.velocity.lengthSquared()<2.2*2.2))this.glance(b,chest);
        active=true;
        // A fast book must not penetrate a sleeping frame before contact.
        // Otherwise waking the frame and shrinking dt in the *next* tick
        // turns the solver's positional correction into an unbounded kick.
        if(b.material===this.flying && !p.rest){
          // A fast edge needs short steps as it reaches a surface. In
          // clear air and as a book settles keep the regular 120 Hz.
          const {x,y,z}=b.position;
          const gap=Math.min(x-.42,4.69-x,y,2.6-y,z,4.15-z)-b.boundingRadius;
          const speed=b.velocity.length()+b.angularVelocity.length()*b.boundingRadius;
          if(gap<speed*step+.012){
            substeps=Math.max(substeps,Math.min(5,Math.ceil(speed/1.45)));
          }else if(speed>8)substeps=Math.max(substeps,2);
          continue;
        }
        const nearFrame=onFloor && !p.pose && !p.rest && b.velocity.y<-.8 && b.position.y<b.boundingRadius+.13 &&
          this.frames.some(f=>f.down && b.position.distanceSquared(f.body.position)<.64);
        if(nearFrame || p.pose && !p.rest && b.position.y<b.boundingRadius+.09){
          const speed=Math.max(0,-b.velocity.y)+b.angularVelocity.length()*b.boundingRadius;
          substeps=Math.max(substeps,Math.min(12,Math.ceil(speed/.42)));
        }
      }
      if(!active)continue;
      this.ribbonEnd=reacting && man.canBookBeam && (man.bookBeam ?? man.defiance?.beam);
      this.ribbon=this.ribbonEnd ? propTip(man.propOrigin,man.propAngle) : null;
      for(let i=0;i<substeps;i++){
        this.world.step(step/substeps);
        for(const p of this.books)if(p.body && p.body.sleepState!==Body.SLEEPING)this.confine(p.body,step/substeps);
        if(this.strikes.length){
          for(const hit of this.strikes)this.burst(hit);
          this.strikes.length=0;
        }
        if(reacting)for(const p of this.books){
          if((p.charged || this.ribbonEnd) && p.body && !p.rest && p.body.sleepState!==Body.SLEEPING)this.meet(p.body,man,chest);
        }
      }
      for(const p of this.props){
        const b=p.body;
        if(!b)continue;
        // A pile can receive a second push from the contact solver when
        // the timestep changes. Bound its energy, including the spin.
        if(onFloor && p.landed && b.sleepState!==Body.SLEEPING && p.pose){
          const v=b.velocity,w=b.angularVelocity;
          const limit=p.braced?.28:7;
          v.y=Math.min(p.braced?.13:5.7,v.y);
          if(v.lengthSquared()>limit*limit)v.scale(limit/v.length(),v);
          const spin=p.braced?1.1:25;
          if(w.lengthSquared()>spin*spin)w.scale(spin/w.length(),w);
          if(p.braced){
            b.updateAABB();
            // Leave a sub-millimetre contact patch for the solver. An
            // exact zero gap would break and re-create contact each tick.
            if(b.aabb.lowerBound.y<-.001){
              b.position.y-=b.aabb.lowerBound.y+.0005;
              b.aabbNeedsUpdate=true;
            }
          }
        }
        const {x,y,z}=b.position,q=b.quaternion;
        if(p.pose)p.pose.set([x,y,z,1]);
        else {p.x=x;p.y=y;p.z=z;}
        p.q[0]=q.x;p.q[1]=q.y;p.q[2]=q.z;p.q[3]=q.w;
        // The small angular corrections of touching corners can prevent
        // a whole stack sleeping. Judge quiet at the cover, in m/s.
        const drift=b.velocity.lengthSquared()+.04*b.angularVelocity.lengthSquared();
        // One small solver correction in a pile shouldn't reset the
        // whole settle timer. A real strike still wakes it immediately.
        const quiet=p.quiet||0;
        p.quiet=!p.landed || drift>.04 ? 0 : drift<.005 ? Math.min(.25,quiet+step) : Math.max(0,quiet-step*2);
        // A cover spanning the rug seam can keep shivering even with
        // its centre still. Sleep it after a sustained slow contact.
        p.slow=p.landed && drift<.03 && b.velocity.lengthSquared()<.008 ? (p.slow||0)+step : 0;
        if((p.quiet>.24 || p.slow>.65) && b.sleepState!==Body.SLEEPING)b.sleep();
        p.rest=p.landed && (b.sleepState===Body.SLEEPING || p.quiet>.075);
        if(b.material===this.flying && (p.rest || y<.4 && b.velocity.y<0 && b.velocity.y>-.6)){
          b.material=null;
        }
      }
    }
  }
}
