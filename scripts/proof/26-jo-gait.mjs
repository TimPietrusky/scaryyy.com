// Step 26 (Jo rebuild), part 2: Jo's walk and run as the page moves him, measured. No browser.
//
//   node scripts/proof/26-jo-gait.mjs [out.json] [--module proof/assets/live/jo.js (step 11's Jo; default: the page's, jo-next.js)]
//
// The page's own proof/jo.js (state machine, clip sampling, foot locks, two-bone IK) is run in Node with a stand-in
// for WebGL, on open floor, at sixty steps a second: a long straight walk at the pace he walks to the lamp, and a
// long straight run at the pace he leaves the room (`flee`). Every bone's place is read off `man.wp` each step.
// For each it prints and writes:
//   step length left and right (heel strike to the other heel strike, along the way he goes), cadence, speed;
//   stance share of a stride per foot (how long each foot is on the floor), and whether both are ever off it;
//   how much his hips rise and fall; knee and elbow angle ranges (0 = straight) and hip flexion range;
//   foot sliding: how far a foot moves over the floor while the page says it is down (ankle, and the ball);
//   knee hinge error: how far off his thigh's own hinge axis his knee bends (a knee that bends sideways of its
//   own crease reads as a twisted leg).
// `--module` measures another packed Jo (a candidate, e.g. proof/assets/live/jo-next.js), with the same page code
// (proof/jo.js's Man.ASSET).
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const outPath = args.find((a) => a.endsWith('.json'));
const mi = args.indexOf('--module');
const modulePath = mi >= 0 ? args[mi + 1] : null;
const codeArg = args.indexOf('--code');
const codePath = resolve(codeArg >= 0 ? args[codeArg + 1] : 'proof/jo.js');

// ------------------------------------------------------------------ a WebGL that does nothing
const noop = () => ({});
const gl = new Proxy({}, { get: (_, k) => (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 0 : noop) });
const lampAt = [2.6, 1.3, 0.4];
const live = {
  meta: { lamp: { at: lampAt }, door: { ax: 50, az: 0, bz: 1 }, tv: { at: [0, 1, -3] } },
  floor: null,
  pictures: {},
  picture: async () => null,
  shadowTarget: () => ({ t: {}, f: {} }),
  maskSize: 64,
};
const { Man } = await import(codePath);
if (modulePath) Man.ASSET = resolve(modulePath);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const deg = (r) => (r * 180) / Math.PI;
const angle = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))));
const qrot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};

async function session(kind) {
  const man = new Man(gl, live, { sound: () => null, caption: () => {}, lamp: () => {}, kick: () => {}, flinch: () => {} });
  await man.load();
  // (the capture's own foot, before the page's foot lock moves it: read just before the lock is applied)
  const feet = man.feet.bind(man);
  man.feet = (dt, down) => { man.fkFoot = { l: [...man.wp[man.legs[0].foot]], r: [...man.wp[man.legs[1].foot]] }; return feet(dt, down); };
  // on his feet, at the origin, facing +x, walking a long straight way (no room in the way)
  man.state = 'halt';
  man.rebase(0, 0, Math.PI / 2);
  man.pose(0);
  const far = 400;
  if (kind === 'run') {
    man.anger = 3;
    man.walk = { way: [[far, 0]], speed: 0, dist: 0, then: 'halt', face: null, stopping: false, haste: 1.35 };
  } else {
    man.anger = 0;
    man.walk = { way: [[far, 0]], speed: 0, dist: 0, then: 'halt', face: null, stopping: false };
  }
  man.go('walk', 0.3);
  const B = man.B;
  // his thigh's own hinge (the axis the knee crease is built round): his left, in the thigh bone's axes at rest
  const hingeL = man.axisOf(B.thigh_l, [1, 0, 0]);
  const hingeR = man.axisOf(B.thigh_r, [1, 0, 0]);
  const frames = [];
  const DT = 1 / 60;
  const fixes = { l: 0, r: 0 };
  const drift = { l: 0, r: 0 };
  for (let i = 0; i < 60 * 30; i++) {
    const had = man.legs.map((l) => !!l.step);
    // (how far the capture's own planted foot has gone from where the page holds it: what the foot lock hides)
    const fkBefore = man.legs.map((l) => (l.lock ? [...l.lock] : null));
    man.step(DT, { lampOn: true, run: false, her: null });
    man.legs.forEach((l, s) => { if (l.step && !had[s] && i > 120) fixes[l.s]++; });
    if (i > 120) for (const l of man.legs) if (l.lock && l.down && !l.step && man.fkFoot) drift[l.s] = Math.max(drift[l.s], Math.hypot(man.fkFoot[l.s][0] - l.lock[0], man.fkFoot[l.s][2] - l.lock[2]));
    const wp = man.wp.map((p) => [...p]);
    const wr = man.wr.map((q) => [...q]);
    const heelOf = (l) => { const h = man.axisOf(l.foot, [0, -man.meta.footHeight, -(Man.HEEL_BACK ?? 0.045)]); return wp[l.foot].map((v, c) => v + qrot(wr[l.foot], h)[c]); };
    const contact = man.legs.map((l) => { const heel = heelOf(l); const ball = wp[man.B[`ball_${l.s}`]]; const ballY = man.restAt ? man.restAt(man.B[`ball_${l.s}`])[1] : 0.03; return ball[1] - (man.root.y + ballY) < heel[1] - man.root.y ? { on: 'ball', p: ball } : { on: 'heel', p: heel }; });
    frames.push({ contact, t: i * DT, wp, wr, down: man.legs.map((l) => l.down && !l.step && l.w > 0.5), speed: man.walk?.speed ?? 0, state: man.state, running: man.running ?? 0 });
  }
  return { man, frames, hinge: { l: hingeL, r: hingeR }, fixes, drift };
}

function analyse(name, { man, frames, hinge, fixes, drift }) {
  const B = man.B;
  const top = frames.reduce((a, f) => Math.max(a, f.speed), 0);
  // steady: from when he is at 98% of his top speed, for 8 seconds
  const i0 = frames.findIndex((f) => f.speed > 0.98 * top);
  const F = frames.slice(i0, i0 + 60 * 24);
  const legs = ['l', 'r'];
  const strikes = { l: [], r: [] };
  const stance = { l: 0, r: 0 };
  let flight = 0;
  const slide = { l: [], r: [] };
  const slideBall = { l: [], r: [] };
  const contactSlide = { l: [], r: [] };
  let cur = { l: null, r: null };
  for (let k = 0; k < F.length; k++) {
    const f = F[k];
    for (let s = 0; s < 2; s++) {
      const S = legs[s];
      const ankle = f.wp[B[`foot_${S}`]];
      const ball = f.wp[B[`ball_${S}`]];
      if (f.down[s]) {
        stance[S]++;
        if (!cur[S]) {
          cur[S] = { ankle: [...ankle], ball: [...ball], max: 0, maxBall: 0, maxContact: 0, at: {} };
          strikes[S].push({ k, x: ankle[0], z: ankle[2] });
        }
        cur[S].max = Math.max(cur[S].max, Math.hypot(ankle[0] - cur[S].ankle[0], ankle[2] - cur[S].ankle[2]));
        cur[S].maxBall = Math.max(cur[S].maxBall, Math.hypot(ball[0] - cur[S].ball[0], ball[2] - cur[S].ball[2]));
        // (the point of the foot that is on the floor: heel, then ball; how far it goes from where it first touched)
        const c = f.contact[s];
        const at0 = cur[S].at[c.on] ?? (cur[S].at[c.on] = [...c.p]);
        cur[S].maxContact = Math.max(cur[S].maxContact, Math.hypot(c.p[0] - at0[0], c.p[2] - at0[2]));
      } else if (cur[S]) {
        slide[S].push(cur[S].max);
        contactSlide[S].push(cur[S].maxContact);
        slideBall[S].push(cur[S].maxBall);
        cur[S] = null;
      }
    }
    if (!f.down[0] && !f.down[1]) flight++;
  }
  // step length: from a strike of one foot to the next strike of the other, along +x
  const all = [...strikes.l.map((s) => ({ ...s, S: 'l' })), ...strikes.r.map((s) => ({ ...s, S: 'r' }))].sort((a, b) => a.k - b.k);
  const steps = { l: [], r: [] };
  const stepT = { l: [], r: [] };
  for (let i = 1; i < all.length; i++) {
    if (all[i].S === all[i - 1].S) continue;
    steps[all[i].S].push(all[i].x - all[i - 1].x);
    stepT[all[i].S].push((all[i].k - all[i - 1].k) / 60);
  }
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const max = (a) => (a.length ? Math.max(...a) : NaN);
  const range = (a) => [Math.min(...a), Math.max(...a)];
  const pelvisY = F.map((f) => f.wp[B.pelvis][1]);
  const knee = (f, S) => angle(sub(f.wp[B[`calf_${S}`]], f.wp[B[`thigh_${S}`]]), sub(f.wp[B[`foot_${S}`]], f.wp[B[`calf_${S}`]]));
  const elbow = (f, S) => angle(sub(f.wp[B[`lowerarm_${S}`]], f.wp[B[`upperarm_${S}`]]), sub(f.wp[B[`hand_${S}`]], f.wp[B[`lowerarm_${S}`]]));
  // hip flexion: the thigh against the pelvis's down, in the plane he walks in (+ is forward)
  const hipFlex = (f, S) => {
    const th = unit(sub(f.wp[B[`calf_${S}`]], f.wp[B[`thigh_${S}`]]));
    return deg(Math.atan2(th[0], -th[1]));
  };
  // knee hinge error: the knee's bending plane's normal against the thigh's own hinge axis, while the knee is bent > 15 degrees
  const hingeErr = (f, S) => {
    const a = sub(f.wp[B[`calf_${S}`]], f.wp[B[`thigh_${S}`]]);
    const b = sub(f.wp[B[`foot_${S}`]], f.wp[B[`calf_${S}`]]);
    if (angle(a, b) < 15) return null;
    const n = unit(cross(a, b));
    const h = unit(qrot(f.wr[B[`thigh_${S}`]], hinge[S]));
    return deg(Math.acos(Math.min(1, Math.abs(dot(n, h)))));
  };
  // the foot: which way it points against the way he goes (toe out), at strike
  const toeOut = (f, S) => { const d = sub(f.wp[B[`ball_${S}`]], f.wp[B[`foot_${S}`]]); return deg(Math.atan2(d[2], d[0])) * (S === 'l' ? -1 : 1); };
  const per = {};
  for (const S of legs) {
    const knees = F.map((f) => knee(f, S));
    const elbows = F.map((f) => elbow(f, S));
    const hips = F.map((f) => hipFlex(f, S));
    const errs = F.map((f) => hingeErr(f, S)).filter((x) => x !== null);
    per[S] = {
      step_m: mean(steps[S]),
      step_s: mean(stepT[S]),
      stance_share: stance[S] / F.length,
      slide_contact_cm_max: max(contactSlide[S]) * 100,
      slide_contact_cm_mean: mean(contactSlide[S]) * 100,
      slide_ankle_cm_max: max(slide[S]) * 100,
      slide_ankle_cm_mean: mean(slide[S]) * 100,
      slide_ball_cm_max: max(slideBall[S]) * 100,
      knee_deg: range(knees),
      elbow_deg: range(elbows),
      hip_flex_deg: range(hips),
      knee_hinge_err_deg: { mean: mean(errs), max: max(errs) },
      toe_out_deg_at_strike: mean(strikes[S].map((s) => toeOut(F[s.k], S))),
      strikes: strikes[S].length,
    };
  }
  const travel = F[F.length - 1].wp[B.pelvis][0] - F[0].wp[B.pelvis][0];
  const seconds = F.length / 60;
  const out = {
    name,
    speed_m_s: travel / seconds,
    cadence_steps_min: ((all.length - 1) / ((all[all.length - 1].k - all[0].k) / 60)) * 60,
    flight_share: flight / F.length,
    hip_bounce_cm: (range(pelvisY)[1] - range(pelvisY)[0]) * 100,
    run_clip_share: mean(F.map((f) => f.running)),
    symmetry: { step_length_l_over_r: per.l.step_m / per.r.step_m, step_time_l_over_r: per.l.step_s / per.r.step_s, stance_l_over_r: per.l.stance_share / per.r.stance_share },
    corrective_steps_in_30s: fixes,
    capture_foot_drift_hidden_by_lock_cm: { l: drift.l * 100, r: drift.r * 100 },
    left: per.l,
    right: per.r,
  };
  return out;
}

const res = [];
for (const kind of ['walk', 'run']) res.push(analyse(kind, await session(kind)));
const fmt = (o) => JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));
for (const r of res) {
  console.log(`== ${r.name}: ${r.speed_m_s.toFixed(2)} m/s, ${r.cadence_steps_min.toFixed(0)} steps/min, flight ${(r.flight_share * 100).toFixed(0)}%, hips bounce ${r.hip_bounce_cm.toFixed(1)} cm`);
  console.log('   symmetry', fmt(r.symmetry), 'corrective steps', fmt(r.corrective_steps_in_30s), 'hidden drift cm', fmt(r.capture_foot_drift_hidden_by_lock_cm));
  for (const S of ['left', 'right']) console.log('  ', S, fmt(r[S]));
}
if (outPath) writeFileSync(outPath, JSON.stringify(res, null, 1));
