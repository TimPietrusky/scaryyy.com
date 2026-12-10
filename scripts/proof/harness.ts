// Dev only: hands the house and its people to Blender for the pre-rendered proof (scripts/proof/README.md).
//
//   window.__proof.scene()          the whole house as a binary glTF, in the materials the game draws it in
//                                   (colour, roughness and normal maps kept; each material says which cut group
//                                   it belongs to, so Blender knows the front walls)
//   window.__proof.person(id)       Jo or the pale woman as a binary glTF with a skeleton and ONE animation: the
//                                   game's own poses (figures.ts) played through the proof's choreography, sampled
//                                   thirty times a second
//   window.__proof.manifest()       where things are: lamps, television, the door, the clips and their frames
//
// The house is built by the game's own Stage, exactly as the lightmap bake does (scripts/look-harness.ts).
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RESTING } from '../../src/game/intro';
import { capture } from '../../src/game/session';
import { BEDSIDE, DOORS, LANDING_LIGHT, LIGHTS, MIRROR, NODES, SPEAKER, TV, W } from '../../src/level/house';
import { poseJoints } from '../../src/render/figures';
import { groupOf } from '../../src/render/materials';
import { EXTRA_REST, loadPerson, poseRig, type Rig, type RigPose } from '../../src/render/people';
import { Stage } from '../../src/render/stage';
import { createSim } from '../../src/sim/sim';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const stage = new Stage(canvas);
const sim = createSim(7);
sim.ghost.visible = false;
const prev = capture(sim);
stage.resize(innerWidth, innerHeight, { top: 0, right: 0, bottom: 0, left: 0 });
stage.setView({ mode: 'cutaway' });
let frames = 0;
function frame(now: number): void {
  stage.render({ sim, prev, alpha: 1, selection: null, clean: true, still: true, extras: RESTING, shot: null, letterbox: 0, pulses: [], effects: false, look: 'photo', day: false, time: now / 1000 }, 0.016);
  frames++;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const b64 = (buf: ArrayBuffer): string => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** A big answer is handed over in pieces (a hundred megabytes in one string is more than the bridge likes). */
const held = new Map<string, string>();
const hold = (key: string, buf: ArrayBuffer): { key: string; length: number } => {
  const s = b64(buf);
  held.set(key, s);
  return { key, length: s.length };
};

// ------------------------------------------------------------------ the house

async function exportScene(): Promise<{ key: string; length: number }> {
  const { structure, furniture } = stage.proofParts();
  const scene = new THREE.Scene();
  let n = 0;
  const seen = new Set<THREE.Material>();
  const note = (m: THREE.Material) => {
    if (seen.has(m)) return;
    seen.add(m);
    const sm = m as THREE.MeshStandardMaterial;
    m.userData = {
      group: groupOf(m) ?? '',
      basic: (m as THREE.MeshBasicMaterial).isMeshBasicMaterial === true,
      shader: (m as THREE.ShaderMaterial).isShaderMaterial === true,
      transparent: m.transparent,
      opacity: m.opacity,
      additive: m.blending === THREE.AdditiveBlending,
      vertexColors: m.vertexColors,
      emissiveIntensity: sm.emissiveIntensity ?? 0,
      normalScale: sm.normalScale ? sm.normalScale.x : 1,
      side: m.side,
      colorWrite: m.colorWrite,
    };
    if (!m.name) m.name = `m${seen.size}`;
    // Photographs and scans go over as JPEG (they came as JPEG); drawn textures stay PNG.
    for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'emissiveMap', 'metalnessMap'] as const) {
      const t = sm[key] as THREE.Texture | null | undefined;
      const img = t?.image as HTMLImageElement | undefined;
      if (t && img && typeof img.src === 'string' && /\.jpe?g($|\?)/.test(img.src)) t.userData.mimeType = 'image/jpeg';
    }
  };
  for (const [root, tag] of [[structure, 's'], [furniture, 'f']] as const) {
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // (Click targets and the like are meshes that are never shown.)
      let shown = true;
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible) shown = false;
      if (!shown) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach(note);
      let geo = mesh.geometry.clone();
      for (const key of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) geo.deleteAttribute(key);
      const many = mesh as THREE.InstancedMesh;
      if (many.isInstancedMesh) {
        const copies: THREE.BufferGeometry[] = [];
        const m4 = new THREE.Matrix4();
        for (let i = 0; i < many.count; i++) {
          many.getMatrixAt(i, m4);
          copies.push(geo.clone().applyMatrix4(m4));
        }
        geo = mergeGeometries(copies, false) ?? geo;
      }
      geo.applyMatrix4(mesh.matrixWorld);
      const copy = new THREE.Mesh(geo, mesh.material);
      let owner = '';
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) {
        if (p.userData.fitting) owner += 'fitting ';
        if (p.userData.prop) owner += 'prop ';
      }
      copy.name = `${tag}${n++}_${(mesh.name || mats[0].name || 'mesh').replace(/[^A-Za-z0-9_-]/g, '-')}`;
      copy.userData = { from: mesh.name, owner: owner.trim() };
      scene.add(copy);
    });
  }
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
  return hold('scene', glb);
}

// ------------------------------------------------------------------ the people

const REST: RigPose = { lean: 0, headX: 0, headY: 0, armL: 0, armR: 0, armLz: 0.06, armRz: -0.06, foreL: -0.12, foreR: -0.12, palmL: 0, palmR: 0, legL: 0, legR: 0, shinL: 0, shinR: 0, drop: 0, back: 0, twist: 0, ...EXTRA_REST };
const mix = (a: RigPose, b: RigPose, t: number): RigPose => {
  const out = { ...a };
  for (const k of Object.keys(a) as (keyof RigPose)[]) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
};
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
/** Eased 0 to 1 between two moments. */
const ease = (t: number, a: number, b: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
/** The same, but running a little past its end and settling back (a body does not stop dead). */
const settle = (t: number, a: number, b: number, over = 0.12) => {
  const x = clamp01((t - a) / (b - a));
  const e = x * x * (3 - 2 * x);
  return e + over * Math.sin(Math.PI * x) * x * (1 - x) * 4 * (x > 0.5 ? 1 : 0.4);
};

export const FPS = 24;
/**
 * The clips, in seconds, and how often each is rendered. The idle loop is a slow thing and is rendered
 * sparsely; the reaction is rendered at every frame, twenty-four a second. (From the moment he rises his motion
 * is captured motion, laid on in Blender by scripts/proof/mocap.py; what is here from then on is only what it
 * blends out of, and the reaction ends when he is out of the frame, which that script works out.)
 */
export const CLIPS = {
  jo: {
    idle: { from: 0, to: 4, step: 3 },
    react: { from: 5, to: 11.25, step: 1 },
  },
  ghost: {
    sway: { from: 0, to: 3, step: 4 },
  },
};
/** The reaction's beats, from its own start: for the page (sounds, the camera's nudge). */
export const BEATS = { look: 0.15, seen: 0.75, recoil: 0.95, rise: 1.5, up: 2.55, walk: 2.6, door: 4.55, gone: 5.3 };

const COUCH = NODES.couch;
const GHOST_AT = { x: NODES.shelf.x, z: NODES.shelf.z };
/** His way out: off the couch, round the end of the coffee table, through the door, down the hall out of the frame. */
const WAY: [number, number][] = [
  [COUCH.x, COUCH.z],
  [NODES.lmid.x - 0.25, NODES.lmid.z - 0.05],
  [NODES.ldoor.x, NODES.ldoor.z],
  [NODES.hdoor.x, NODES.hdoor.z],
  [6.6, 2.9],
];
/** A smooth run through the way's points (Catmull-Rom), by distance walked. */
const waySamples = (() => {
  const pts: [number, number][] = [];
  const P = (i: number) => WAY[Math.max(0, Math.min(WAY.length - 1, i))];
  for (let i = 0; i < WAY.length - 1; i++) {
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const [p0, p1, p2, p3] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
      const c = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t * t + (-a + 3 * b - 3 * cc + d) * t * t * t);
      pts.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  pts.push(WAY[WAY.length - 1]);
  const dist = [0];
  for (let i = 1; i < pts.length; i++) dist.push(dist[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, dist };
})();
function wayAt(d: number): { x: number; z: number; heading: number } {
  const { pts, dist } = waySamples;
  const total = dist[dist.length - 1];
  const dd = Math.max(0, Math.min(total - 1e-4, d));
  let i = 1;
  while (dist[i] < dd) i++;
  const t = (dd - dist[i - 1]) / (dist[i] - dist[i - 1]);
  const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
  const z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
  // Which way he is going, taken a little ahead so that he turns into a corner.
  let k = i;
  while (k < pts.length - 1 && dist[k] < dd + 0.35) k++;
  let j = i - 1;
  while (j > 0 && dist[j] > dd - 0.15) j--;
  return { x, z, heading: Math.atan2(pts[k][0] - pts[j][0], pts[k][1] - pts[j][1]) };
}

interface Posed {
  pose: RigPose;
  x: number;
  z: number;
  /** Which way the body faces, as a turn about the vertical (three.js): 0 looks along +z, toward the camera. */
  yaw: number;
}

/** Jo watching the television: the game's own `tv` pose, breathing, the head never quite still. Loops every four seconds. */
function joIdle(t: number): Posed {
  const j = { ...REST, ...poseJoints('tv', 10, 0, true) };
  const w = (Math.PI * 2) / 4;
  j.lean = 0;
  j.breath = Math.sin(w * t);
  j.headY += 0.022 * Math.sin(w * t + 1.1) + 0.01 * Math.sin(2 * w * t);
  j.headX += 0.012 * Math.sin(w * t + 2.3);
  j.headZ += 0.008 * Math.sin(2 * w * t + 0.4);
  j.foreR += 0.012 * Math.sin(w * t + 0.7);
  j.slump += 0.01 * Math.sin(w * t + Math.PI);
  return { pose: j, x: COUCH.x, z: COUCH.z, yaw: Math.PI };
}

/**
 * What Jo does when she shows herself in his sight: his head comes round, a beat of seeing, he presses back into
 * the cushion with his hands up (the game's `recoil`), scrambles to his feet and goes for the hall door at a fast
 * walk, looking back at her until the door. Joint angles are the game's poses; what is added is the timing between
 * them: nothing starts or stops at once, the head leads, the hands lag, the weight comes over the feet before the
 * seat is left.
 */
function joReact(t: number): Posed {
  const B = BEATS;
  const sit = joIdle(0).pose;
  const rec = { ...REST, ...poseJoints('recoil', 10, 0, true) };
  // 1. The head comes round to her (she is in front of him and to his right), the eyes first, the shoulders after.
  const look = settle(t, B.look, B.seen - 0.1, 0.1);
  let j = { ...sit };
  j.headY = sit.headY - 0.72 * look;
  j.headX = sit.headX - 0.12 * look;
  j.twist = -0.1 * ease(t, B.look + 0.12, B.seen);
  // 2. Recoil, seated: pressed back and up, hands thrown up in front of him, head pulled back.
  const r = settle(t, B.recoil, B.recoil + 0.32, 0.25);
  const seated: RigPose = { ...j };
  seated.tilt = j.tilt - 0.1 * r;
  seated.curl = j.curl - 0.35 * r;
  seated.back = j.back + 0.05 * r;
  seated.drop = j.drop - 0.04 * r;
  seated.headX = j.headX - 0.22 * r;
  seated.slump = j.slump - 0.3 * r;
  seated.hunch = j.hunch + 0.12 * r;
  seated.headZ = j.headZ + 0.08 * r;
  // (The whole of him goes: his chest comes round to her after his head, his shoulders jump, and he is thrown
  // back and a little away from her side before he settles. A start is quick out and slower back.)
  const jolt = clamp01((t - B.recoil) / 0.1) * Math.exp(-Math.max(0, t - B.recoil - 0.1) / 0.22);
  seated.twist = j.twist - 0.2 * r - 0.06 * jolt;
  seated.lean = j.lean - 0.07 * r - 0.06 * jolt;
  seated.hunch += 0.14 * jolt;
  seated.drop -= 0.025 * jolt;
  seated.tilt -= 0.05 * jolt;
  // (Hands up in front of his chest and face, elbows out: a flinch, not a surrender.)
  seated.armL = j.armL + (rec.armL * 0.08 - j.armL) * ease(t, B.recoil + 0.03, B.recoil + 0.3);
  seated.armR = j.armR + (rec.armR * 0.1 - j.armR) * r;
  seated.armLz = j.armLz + (0.46 - j.armLz) * r;
  seated.armRz = j.armRz + (-0.5 - j.armRz) * r;
  seated.armLy = j.armLy * (1 - r);
  seated.armRy = j.armRy * (1 - r);
  seated.foreL = j.foreL + (-2.05 - j.foreL) * ease(t, B.recoil + 0.05, B.recoil + 0.34);
  seated.foreR = j.foreR + (-1.95 - j.foreR) * r;
  seated.palmL = j.palmL * (1 - r);
  seated.palmR = j.palmR * (1 - r);
  seated.gripL = seated.gripR = 0.34 - 0.24 * r;
  seated.legR = j.legR + 0.12 * r;
  seated.shinR = j.shinR - 0.3 * r;
  seated.breath = r;
  j = seated;
  // 3. Up: the weight comes forward over the feet (curl and lean), then the hips leave the seat and he unfolds,
  //    turning toward the door as he comes up. The arms come down a beat behind the body.
  const fwd = ease(t, B.rise - 0.1, B.rise + 0.35);
  const up = ease(t, B.rise + 0.2, B.up);
  const upLate = ease(t, B.rise + 0.45, B.up + 0.25);
  const standing: RigPose = { ...REST, gripL: 0.3, gripR: 0.3 };
  standing.headY = -0.5;
  // (Arms let go, elbows a little bent, hands half closed: nothing held out stiff.)
  standing.armL = -0.12;
  standing.armR = -0.08;
  standing.foreL = -0.5;
  standing.foreR = -0.45;
  standing.handL = 0.15;
  standing.handR = 0.15;
  standing.gripL = 0.5;
  standing.gripR = 0.5;
  standing.lean = 0.12;
  const risen = mix(j, standing, up);
  // The fold forward peaks half-way up.
  const crouch = Math.sin(Math.PI * clamp01((t - (B.rise - 0.1)) / (B.up - B.rise + 0.2)));
  risen.lean += 0.5 * crouch * fwd;
  risen.curl = j.curl * (1 - up) + 0.25 * crouch;
  risen.armL = j.armL + (standing.armL - j.armL) * upLate - 0.25 * crouch;
  risen.armR = j.armR + (standing.armR - j.armR) * upLate - 0.3 * crouch;
  risen.foreL = j.foreL + (standing.foreL - j.foreL) * upLate;
  risen.foreR = j.foreR + (standing.foreR - j.foreR) * upLate;
  risen.headX = j.headX * (1 - up) - 0.25 * crouch;
  j = risen;
  // 4. Away: a fast walk (the game's stride), leaning into it, elbows bent; his head stays on her until the door.
  const walking = t >= B.walk - 0.25;
  const speedUp = ease(t, B.walk - 0.25, B.walk + 0.5);
  // Distance walked: gathers speed over the first half second, then holds 1.95 m/s.
  const V = 1.7;
  const tw = Math.max(0, t - (B.walk - 0.25));
  const walked = tw < 0.75 ? (V * tw * tw) / 1.5 : V * (tw - 0.375);
  const at = wayAt(walked);
  let yaw = Math.PI;
  let x = COUCH.x;
  let z = COUCH.z;
  if (walking) {
    const k = 0.92;
    // (4.1 radians a metre: the stride that the legs' swing covers, so the feet slide least.)
    const ph = walked * 3.9 + 0.6;
    const s = Math.sin(ph);
    const w: RigPose = { ...j };
    w.legL = -s * 0.5 * k;
    w.legR = s * 0.5 * k;
    w.shinL = Math.max(0, Math.cos(ph)) * 0.8 * k + 0.1;
    w.shinR = Math.max(0, -Math.cos(ph)) * 0.8 * k + 0.1;
    // The arms swing against the legs, a little late, elbows bent.
    const sa = Math.sin(ph - 0.35);
    w.armL = sa * 0.5 * k - 0.1;
    w.armR = -sa * 0.5 * k - 0.1;
    w.foreL = -0.72 - 0.28 * sa;
    w.foreR = -0.72 + 0.28 * sa;
    w.handL = 0.18;
    w.handR = 0.18;
    w.lean = 0.13;
    // Heel first, toe last: the foot of the leg that reaches forward is tipped up, the one behind pushes off.
    w.footL = -0.3 * Math.max(0, s) + 0.34 * Math.max(0, -s);
    w.footR = -0.3 * Math.max(0, -s) + 0.34 * Math.max(0, s);
    // The hips drop onto each landing foot and roll a little with it.
    w.tilt = 0.03 * Math.cos(ph * 2);
    w.twist = s * 0.11 * k;
    w.drop = 0.03 + Math.abs(Math.cos(ph)) * 0.045;
    w.slump = -0.05;
    w.hunch = 0.08;
    w.headX = -0.02;
    w.gripL = w.gripR = 0.55;
    j = mix(j, w, speedUp);
    x = at.x;
    z = at.z;
  }
  // Which way his body faces: square to the television while seated, round to his heading as he rises and goes.
  const turn = ease(t, B.rise + 0.35, B.walk + 0.35);
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  yaw = Math.PI + wrap(at.heading - Math.PI) * turn;
  // The head: on her while he rises and for the first steps, then to where he is going.
  const toHer = Math.atan2(GHOST_AT.x - x, GHOST_AT.z - z);
  const want = Math.max(-1.25, Math.min(1.25, wrap(toHer - yaw)));
  const hold = 1 - ease(t, B.walk + 0.9, B.walk + 1.5);
  if (t > B.rise) j.headY = j.headY * (1 - ease(t, B.rise, B.rise + 0.4)) + want * hold * ease(t, B.rise, B.rise + 0.4);
  // The hips: off the seat. The game's `tv` pose sits 0.4 m back; standing is over the feet.
  return { pose: j, x, z, yaw };
}

/**
 * The pale woman: she stands, arms straight down, and barely moves. (Her packed model has no skeleton: what goes
 * over is where she stands and which way she faces; her sway is laid on in Blender.)
 */
function ghostSway(t: number): Posed {
  const j: RigPose = { ...REST };
  const w = (Math.PI * 2) / 3;
  j.gripL = j.gripR = 0.12;
  j.headX = 0.2 + 0.012 * Math.sin(w * t);
  j.headZ = 0.035 + 0.01 * Math.sin(w * t + 1.3);
  j.lean = 0.02 + 0.008 * Math.sin(w * t + 0.5);
  j.twist = 0.012 * Math.sin(w * t + 2.1);
  j.breath = 0.5 * Math.sin(w * t);
  j.armLz = 0.06 + 0.006 * Math.sin(w * t + 0.9);
  j.armRz = -0.06 - 0.006 * Math.sin(w * t + 2.6);
  // She faces him: from beside the bookcase toward the couch.
  return { pose: j, x: GHOST_AT.x, z: GHOST_AT.z, yaw: Math.atan2(COUCH.x - GHOST_AT.x, COUCH.z + 0.4 - GHOST_AT.z) };
}

const rigs: Record<string, Rig> = {};
const loaded = Promise.all(
  ['jo', 'ghost'].map(
    (id) =>
      new Promise<void>((res) =>
        loadPerson(id, (rig) => {
          rigs[id] = rig;
          res();
        }),
      ),
  ),
);

async function exportPerson(id: 'jo' | 'ghost'): Promise<{ key: string; length: number }> {
  await loaded;
  const rig = rigs[id];
  const holder = new THREE.Group();
  holder.name = `${id}_root`;
  holder.add(rig.model);
  const span = id === 'jo' ? [0, CLIPS.jo.react.to] : [0, CLIPS.ghost.sway.to];
  const at = (t: number): Posed => (id === 'ghost' ? ghostSway(t) : t < CLIPS.jo.react.from ? joIdle(Math.min(t, CLIPS.jo.idle.to)) : joReact(t - CLIPS.jo.react.from));
  const bones = Object.values(rig.bones);
  const times: number[] = [];
  const rootP: number[] = [];
  const rootQ: number[] = [];
  const quat = new Map<THREE.Bone, number[]>(bones.map((b) => [b, []]));
  const pelvisP: number[] = [];
  const q = new THREE.Quaternion();
  for (let f = Math.round(span[0] * FPS); f <= Math.round(span[1] * FPS); f++) {
    const t = f / FPS;
    const p = at(t);
    poseRig(rig, p.pose);
    times.push(t);
    rootP.push(p.x, 0, p.z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    rootQ.push(q.x, q.y, q.z, q.w);
    for (const b of bones) {
      const arr = quat.get(b) as number[];
      // (Keep each bone's turn on the same side of the sphere as the frame before, or the curve between them goes the long way.)
      const n = arr.length;
      const s = n >= 4 && arr[n - 4] * b.quaternion.x + arr[n - 3] * b.quaternion.y + arr[n - 2] * b.quaternion.z + arr[n - 1] * b.quaternion.w < 0 ? -1 : 1;
      arr.push(s * b.quaternion.x, s * b.quaternion.y, s * b.quaternion.z, s * b.quaternion.w);
    }
    if (rig.bones.pelvis) pelvisP.push(rig.bones.pelvis.position.x, rig.bones.pelvis.position.y, rig.bones.pelvis.position.z);
  }
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack(`${holder.name}.position`, times, rootP), new THREE.QuaternionKeyframeTrack(`${holder.name}.quaternion`, times, rootQ)];
  for (const b of bones) tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, quat.get(b) as number[]));
  if (rig.bones.pelvis) tracks.push(new THREE.VectorKeyframeTrack(`${rig.bones.pelvis.name}.position`, times, pelvisP));
  const clip = new THREE.AnimationClip(`${id}_proof`, -1, tracks);
  // The rest pose goes over as the model's own: Blender takes the animation from there.
  poseRig(rig, { ...REST });
  if (rig.bones.pelvis) rig.bones.pelvis.position.copy(rig.rest.pelvis.p);
  for (const b of bones) b.quaternion.copy(rig.rest[Object.keys(rig.bones).find((k) => rig.bones[k] === b) as string].q);
  holder.position.set(0, 0, 0);
  holder.quaternion.identity();
  holder.updateMatrixWorld(true);
  holder.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap'] as const) if (m[key]) (m[key] as THREE.Texture).userData.mimeType = 'image/jpeg';
    // (The trace of their own light the game gives people is the game's, not theirs.)
    m.emissiveMap = null;
    m.emissive.set(0x000000);
  });
  const scene = new THREE.Scene();
  scene.add(holder);
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true, animations: [clip] })) as ArrayBuffer;
  return hold(id, glb);
}

function manifest(): unknown {
  const door = DOORS.living;
  return {
    fps: FPS,
    clips: CLIPS,
    beats: BEATS,
    lamp: LIGHTS.lamp,
    pendant: LIGHTS.pendant,
    landing: LANDING_LIGHT,
    tv: TV,
    door,
    couch: COUCH,
    ghost: { ...GHOST_AT, yaw: ghostSway(0).yaw },
    way: WAY,
    // (For the whole-house render, scripts/prerender: the lights that are always on.)
    bedside: BEDSIDE,
    mirror: MIRROR,
    streetlamp: { x: W + 2.22, y: 2.84, z: 0.9 },
    speaker: SPEAKER,
  };
}

(window as unknown as { __proof: unknown }).__proof = {
  ready: () => frames,
  scene: exportScene,
  person: exportPerson,
  manifest,
  piece: (key: string, from: number, to: number) => (held.get(key) ?? '').slice(from, to),
  drop: (key: string) => held.delete(key),
};
