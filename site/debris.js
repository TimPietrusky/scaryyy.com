// Fixed 120 Hz box contacts in room metres. A prop is attached until a
// key releases it. Only the short pull clear of its mounting is guided.
import {World,Body,Box,Vec3,SAPBroadphase} from './vendor/cannon-es.js';

const step=1/120;
const clamp=t=>Math.max(0,Math.min(1,t));
const box=(x,y,z)=>new Box(new Vec3(x*.5,y*.5,z*.5));
const liftable=p=>!p.spent && p.landed && (p.rest || p.flat);

export class Debris {
  constructor(books,frames){
    this.books=books;
    this.props=[...books,...frames];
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
    fixed(2.5,1.3,-.08,5,.16+2.6,.16);
    fixed(2.5,1.3,4.76,5,2.6,.2);
    fixed(-.1,1.3,2.4,.2,2.6,5);
    fixed(4.79,1.3,2.4,.2,2.6,5);
    fixed(3.96,1.06,.22,1.57,2.12,.44); // shelf
    fixed(2.18,.205,.28,1.74,.41,.56);   // television console
    fixed(2.18,.84,.29,1.48,.87,.09);
    fixed(2.15,.28,2.97,1.70,.56,.88);   // couch seat
    fixed(2.15,.78,3.2,1.46,.51,.39);     // backrest
    for(const x of [1.39,2.91])fixed(x,.645,2.93,.18,.21,.78);
    fixed(4.25,.25,4.13,.77,.50,.75);
    fixed(.51,.21,4.08,.54,.42,.54);
    w.addEventListener('beginContact',({bodyA,bodyB})=>{
      this.touch(bodyA,bodyB);
      this.touch(bodyB,bodyA);
    });
  }
  touch(b,other){
    const p=b.item;
    if(!p || p.landed || (!p.spent && other!==this.floor && !other.item?.landed))return;
    if(other.position.y>b.position.y)return;
    p.landed=true;
    this.foley?.book(b.position.x,p.shelf??.8);
    if(p.pose) {
      p.down=true;
      this.foley?.burst('wood',b.position.x<2?-.57:.42,3200,.17,.12);
    }
  }
  release(p,rebound=null){
    const frame=!!p.pose;
    const pos=frame?p.pose:[p.x,p.y,p.z];
    const b=new Body({mass:frame?.73:.45,shape:frame?box(p.width+.018,p.height+.018,.036):box(p.w,p.h,p.d),
      position:new Vec3(pos[0],pos[1],pos[2]),sleepSpeedLimit:.24,sleepTimeLimit:.32,
      linearDamping:.21,angularDamping:.42});
    b.item=p;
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
      b.velocity.set((p.pose[0]<2?-1:1)*.84,.22,1.62+variation*.35);
      b.angularVelocity.set(-2.8,side*.77,variation*1.7);
    }else{
      // The shove points out of the shelf, never at a target on the floor.
      b.velocity.set((3.8-p.home)*.72+variation*.71,.86,2.1+.63*Math.sin(p.i*7.9)+variation*.36);
      b.angularVelocity.set(variation*2.7,side*1.25,side*(3.75+.9*variation));
    }
    this.world.addBody(b);
  }
  pull(p){
    // A rapid series of presses can request a support before the book
    // resting on it has cleared the lip. Keep that request queued here.
    if(!p.pose && p.above!=null){
      const top=this.books.find(b=>b.edition===p.above);
      if(top && !top.body && !top.flight && !top.spent)return;
    }
    p.age+=step;
    const t=clamp(p.age/.19);
    if(p.pose){
      p.pose[2]=.102+.59*t*t;
    }else{
      // Pull straight out in the actual shelving orientation. A flat
      // atlas and a tilted spine have different base heights. Keep the
      // cover below the board above until the trailing edge is clear.
      p.z=p.rear+(.64-p.rear)*t*t;
      p.y=p.base+.026*t*t;
    }
    if(t===1)this.release(p);
  }
  throwReason(){
    if(this.books.some(b=>b.flight))return 'Book in flight';
    if(this.books.some(liftable))return '';
    if(this.books.every(b=>b.spent))return 'No books left';
    return this.books.some(b=>!b.spent && b.age!==null) ? 'Let the book settle' : 'Drop a book first';
  }
  throwBook(blocked){
    if(blocked?.() || this.throwReason())return false;
    // Take an exposed cover first, preferring fully settled books over
    // ones still sliding. Preserve drop order within each group.
    const ready=this.books.filter(liftable).sort((a,b)=>Number(b.rest)-Number(a.rest));
    const p=ready.find(b=>!ready.some(o=>o.y>b.y+.018 && Math.hypot(o.x-b.x,o.z-b.z)<.24)) ??
      ready.reduce((a,b)=>a.y>b.y?a:b);
    p.flight={t:0,x:p.x,y:p.y,z:p.z,q:p.q.slice(),blocked};
    p.spent=true;
    p.rest=p.landed=false;
    p.quiet=0;
    this.world.removeBody(p.body);
    p.body=null;
    const from=new Vec3(p.x,p.y,p.z);
    for(const o of this.props)if(o.body && o.body.position.distanceSquared(from)<.32)o.body.wakeUp();
    return true;
  }
  fly(p,man,impact){
    const s=p.flight;
    // Jo can disappear or enter Finish It while the book is airborne.
    // Keep its momentum and let the next physical contact make the sound.
    if(s.blocked?.() || !man || man.dead || man.killed || man.gone){
      p.flight=null;
      this.release(p,{side:1,up:s.vy||0,vx:s.vx||0,vz:s.vz||0});
      return;
    }
    const u=clamp((s.t+=step)/.63), a=clamp((u-.29)/.71);
    const chest=man.wp[man.B.spine_03];
    // Choose the near shoulder and stay on that side as he turns.
    // At a wall there is no space to put the cover behind his shoulder.
    // Use the exposed side even when it started right beside his feet.
    s.side??=chest[0]>4.02?-1:chest[0]<.68?1:s.x>=chest[0]?1:-1;
    const left=man.wp[man.B.upperarm_l], right=man.wp[man.B.upperarm_r];
    const shoulder=(right[0]-left[0])*s.side>0?right:left;
    const [qx,qy,qz,qw]=s.q;
    // Project the oriented cover onto the contact axis at the end of the spin.
    const extent=.5*(p.w*Math.abs(1-2*(qy*qy+qz*qz))+
      p.h*Math.abs(2*(qx*qy-qz*qw))+p.d*Math.abs(2*(qx*qz+qy*qw)));
    const tx=shoulder[0]+s.side*(.065+extent);
    const seated=chest[2]>2.25 && chest[2]<3.45 && chest[0]>1.25 && chest[0]<3.05;
    // Keep the entire cover clear of the backrest and the rolled arm,
    // including the lower shoulder while Jo is lying on his side.
    const radius=.5*Math.hypot(p.w,p.h,p.d);
    const tz=seated?Math.min(shoulder[2],3.00-radius):Math.max(shoulder[2],.46+radius);
    const ty=seated?Math.max(shoulder[1],.83+radius):shoulder[1];
    const px=s.x+(tx-s.x)*a, pz=s.z+(tz-s.z)*a;
    const py=s.y+(ty-s.y)*(1-(1-u)**2)+.43*Math.sin(Math.PI*u);
    s.vx=(px-p.x)/step; s.vy=(py-p.y)/step; s.vz=(pz-p.z)/step;
    p.x=px; p.y=py; p.z=pz;
    const [x,y,z,w]=s.q,c=Math.cos(u*Math.PI),k=Math.sin(u*Math.PI);
    p.q=[c*x-k*y,c*y+k*x,c*z+k*w,c*w-k*z];
    if(u===1){
      this.foley?.book(p.x,1.3);
      impact();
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
      let active=false;
      for(const p of this.props){
        if(p.age===null)continue;
        if(p.flight)this.fly(p,man,impact);
        else if(!p.body)this.pull(p);
        if(p.body && p.body.sleepState!==Body.SLEEPING)active=true;
      }
      if(!active)continue;
      this.world.step(step);
      for(const p of this.props){
        const b=p.body;
        if(!b)continue;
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
        if(p.quiet>.24 && b.sleepState!==Body.SLEEPING)b.sleep();
        p.rest=p.landed && (b.sleepState===Body.SLEEPING || p.quiet>.075);
        // A flat cover can still slide. Let it lift on floor contact
        // without waiting for sleep. Leave a few mm of solver tolerance
        // after that first contact. On piles use the usual rest check.
        if(!p.pose && !p.spent && p.landed){
          p.flat=y<=p.w*.5+(p.flat ? .008 : .003) && (p.flat ? drift<.5 : drift<.18 &&
            this.world.contacts.some(c=>c.enabled &&
              (c.bi===b && c.bj===this.floor || c.bj===b && c.bi===this.floor)));
        }
      }
    }
  }
}
