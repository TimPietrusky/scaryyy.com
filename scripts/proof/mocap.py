"""Real motion for Jo's way out of the room: motion capture, put on his skeleton.

Two takes from the Carnegie Mellon University Graphics Lab Motion Capture Database (mocap.cs.cmu.edu; the data is
free for any use; the BVH conversion is Bruce Hahne's, from cgspeed.com, fetched from
github.com/una-dinosauria/cmu-mocap into assets-src/proof/mocap/):

  13_05   "sit on stepstool, hands against chin, fidget, stand up": its last part, where the man gets up from a
          low seat, turns to his right and steps off
  07_12   "brisk walk"

What is taken from them is how every joint turns and how the hips rise and bob. Where Jo goes is the game's: up
off the couch, along it, round its end and out by the hall door (the same way points as before). A take is laid
on his skeleton joint by joint in world space: each of his bones is turned from its rest by what the captured
bone turned from the take's T-pose, with the difference between the two rest poses (arms out against arms down)
taken out first. Up to the moment he starts to rise he is the game's own seated pose (the couch hides him from
the chest down there in any case), and the two are blended over a third of a second.
"""
import math
import os

import bpy
from mathutils import Matrix, Quaternion, Vector

MAP = {
    "Hips": "pelvis",
    "LowerBack": "spine_01",
    "Spine": "spine_02",
    "Spine1": "spine_03",
    "Neck1": "neck_01",
    "Head": "head",
    "LeftShoulder": "clavicle_l",
    "LeftArm": "upperarm_l",
    "LeftForeArm": "lowerarm_l",
    "LeftHand": "hand_l",
    "LeftUpLeg": "thigh_l",
    "LeftLeg": "calf_l",
    "LeftFoot": "foot_l",
    "LeftToeBase": "ball_l",
    "RightShoulder": "clavicle_r",
    "RightArm": "upperarm_r",
    "RightForeArm": "lowerarm_r",
    "RightHand": "hand_r",
    "RightUpLeg": "thigh_r",
    "RightLeg": "calf_r",
    "RightFoot": "foot_r",
    "RightToeBase": "ball_r",
}
# Which joint each bone points at (for telling which way it lies at rest), in the take and in Jo.
AIM_SRC = {"LeftShoulder": "LeftArm", "LeftArm": "LeftForeArm", "LeftForeArm": "LeftHand", "LeftUpLeg": "LeftLeg", "LeftLeg": "LeftFoot", "LeftFoot": "LeftToeBase", "RightShoulder": "RightArm", "RightArm": "RightForeArm", "RightForeArm": "RightHand", "RightUpLeg": "RightLeg", "RightLeg": "RightFoot", "RightFoot": "RightToeBase"}
AIM_TGT = {"clavicle_l": "upperarm_l", "upperarm_l": "lowerarm_l", "lowerarm_l": "hand_l", "thigh_l": "calf_l", "calf_l": "foot_l", "foot_l": "ball_l", "clavicle_r": "upperarm_r", "upperarm_r": "lowerarm_r", "lowerarm_r": "hand_r", "thigh_r": "calf_r", "calf_r": "foot_r", "foot_r": "ball_r"}
ORDER = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head", "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r", "thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r"]
UP = Vector((0.0, 0.0, 1.0))


def facing(left, right):
    """Which way a body faces, flat on the ground, from where its two hips are."""
    side = left - right
    f = side.cross(UP)
    f.z = 0.0
    return f.normalized()


def yaw_between(a, b):
    """The turn about the vertical that takes flat direction a to flat direction b."""
    return Quaternion(UP, math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y))


class Take:
    """One captured take, read into memory: every mapped bone's world turn and the hips' place, frame by frame."""

    def __init__(self, scene, path, first, last):
        before = set(bpy.data.objects)
        bpy.ops.import_anim.bvh(filepath=path, global_scale=1.0, frame_start=1, use_fps_scale=False, rotate_mode="NATIVE", axis_forward="-Z", axis_up="Y")
        arm = next(o for o in bpy.data.objects if o not in before)
        self.first, self.last = first, last
        grab = lambda: ({n: (arm.matrix_world @ arm.pose.bones[n].matrix).to_quaternion() for n in MAP}, {n: arm.matrix_world @ arm.pose.bones[n].head for n in arm.pose.bones.keys()})
        scene.frame_set(1)
        bpy.context.view_layer.update()
        self.t_rot, t_pos = grab()
        self.t_dir = {n: (t_pos[AIM_SRC[n]] - t_pos[n]).normalized() for n in AIM_SRC}
        self.t_facing = facing(t_pos["LeftUpLeg"], t_pos["RightUpLeg"])
        self.t_hips_z = t_pos["Hips"].z - min(p.z for p in t_pos.values())  # how high his hips are when he stands straight
        self.rot, self.hips, self.face = {}, {}, {}
        for f in range(first, last + 1):
            scene.frame_set(f)
            bpy.context.view_layer.update()
            r, p = grab()
            self.rot[f] = r
            self.hips[f] = p["Hips"].copy()
            self.face[f] = facing(p["LeftUpLeg"], p["RightUpLeg"])
        bpy.data.objects.remove(arm, do_unlink=True)

    def at(self, f):
        """The take at a (fractional) frame: world turns and hips, blended between the two frames either side."""
        f = max(self.first, min(self.last - 1e-4, f))
        a = int(math.floor(f))
        k = f - a
        rot = {n: self.rot[a][n].slerp(self.rot[a + 1][n], k) for n in MAP}
        return rot, self.hips[a].lerp(self.hips[a + 1], k), self.face[a].lerp(self.face[a + 1], k).normalized()

    def travelled(self, chunk=12):
        """How far the hips have gone over the ground by each frame (in steps of a tenth of a second, so that their shake is not counted as going anywhere)."""
        marks = list(range(self.first, self.last, chunk)) + [self.last]
        cum = [0.0]
        for a, b_ in zip(marks, marks[1:]):
            cum.append(cum[-1] + (self.hips[b_].xy - self.hips[a].xy).length)

        def at(f):
            f = max(self.first, min(self.last, f))
            i = min(len(marks) - 2, max(0, int((f - self.first) // chunk)))
            return cum[i] + (cum[i + 1] - cum[i]) * (f - marks[i]) / max(1, marks[i + 1] - marks[i])

        return at

    def cycle(self, lead=16, shortest=100):
        """Two frames of a walk a whole number of strides apart at which the body is most nearly in the same pose: the loop."""
        legs = ["LeftUpLeg", "LeftLeg", "RightUpLeg", "RightLeg", "LeftArm", "RightArm"]
        best = None
        for a in range(self.first + lead, self.first + lead + 60):
            for b_ in range(a + shortest, self.last - 1):
                # (Against the hips, so that which way he is walking does not come into it.)
                d = 0.0
                for n in legs:
                    qa = self.rot[a]["Hips"].inverted() @ self.rot[a][n]
                    qb = self.rot[b_]["Hips"].inverted() @ self.rot[b_][n]
                    qa1 = self.rot[a + 1]["Hips"].inverted() @ self.rot[a + 1][n]
                    qb1 = self.rot[b_ + 1]["Hips"].inverted() @ self.rot[b_ + 1][n]
                    d += qa.rotation_difference(qb).angle ** 2 + qa1.rotation_difference(qb1).angle ** 2
                if best is None or d < best[0]:
                    best = (d, a, b_)
        return best[1], best[2], math.sqrt(best[0])


def yaw_angle(a, b):
    """The angle, about the vertical, from flat direction a to flat direction b."""
    return math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)


def smooth(x, a, b):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def way(points):
    """A smooth run through the way's points (game x, z), by distance."""
    pts = []
    P = lambda i: points[max(0, min(len(points) - 1, i))]
    for i in range(len(points) - 1):
        for k in range(40):
            t = k / 40
            p0, p1, p2, p3 = P(i - 1), P(i), P(i + 1), P(i + 2)
            c = lambda a, b_, c_, d: 0.5 * (2 * b_ + (-a + c_) * t + (2 * a - 5 * b_ + 4 * c_ - d) * t * t + (-a + 3 * b_ - 3 * c_ + d) * t * t * t)
            pts.append((c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])))
    pts.append(points[-1])
    dist = [0.0]
    for i in range(1, len(pts)):
        dist.append(dist[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))

    def at(d):
        d = max(0.0, min(dist[-1] - 1e-4, d))
        i = 1
        while dist[i] < d:
            i += 1
        t = (d - dist[i - 1]) / max(1e-9, dist[i] - dist[i - 1])
        x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t
        z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t
        j, k = max(0, i - 6), min(len(pts) - 1, i + 6)
        return x, z, Vector((pts[k][0] - pts[j][0], -(pts[k][1] - pts[j][1]), 0.0)).normalized()  # heading in Blender's axes

    return at, dist[-1]


def apply(scene, arm, root, manifest, mocap_dir, at_rest, ghost_at, hurry=1.3, pace=1.05, gone_x=6.6):
    """Writes the takes over Jo's reaction from the moment he rises. Returns the reaction's new beats."""
    fps = manifest["fps"]
    react0 = manifest["clips"]["jo"]["react"]["from"]
    react1 = manifest["clips"]["jo"]["react"]["to"]
    rise = manifest["beats"]["rise"]
    # ---- the two takes
    STAND0, STAND1 = 1240, 1566
    stand = Take(scene, os.path.join(mocap_dir, "13_05.bvh"), STAND0, STAND1)
    walk = Take(scene, os.path.join(mocap_dir, "07_12.bvh"), 2, 262)
    loop_a, loop_b, loop_miss = walk.cycle()
    LEAD = 14  # frames over which the loop's end is eased into its start
    # (hurry: he gets up faster than a man asked to get up off a stool. pace: and walks faster than "brisk".)
    t_stand_end = rise + (STAND1 - STAND0) / 120.0 / hurry
    t_blend0, t_blend1 = t_stand_end - 0.8, t_stand_end - 0.4  # the take's last steps give way to the walk

    # ---- Jo at rest: where every bone lies, in the world, with him at the origin
    def rest():
        w = arm.matrix_world.copy()
        return w, {b_.name: w @ b_.matrix_local for b_ in arm.data.bones}

    arm_world_rest, rest_world = at_rest(rest)
    rest_rot = {n: m.to_quaternion() for n, m in rest_world.items()}
    rest_pos = {n: m.translation.copy() for n, m in rest_world.items()}
    jo_facing = facing(rest_pos["thigh_l"], rest_pos["thigh_r"])
    stand_height = rest_pos["pelvis"].z
    to_arm = arm_world_rest.to_quaternion().inverted()

    def calibrate(take):
        z0 = yaw_between(take.t_facing, jo_facing)
        fix = {}
        for src, tgt in MAP.items():
            if src in AIM_SRC:
                d_t = (rest_pos[AIM_TGT[tgt]] - rest_pos[tgt]).normalized()
                d_s = z0 @ take.t_dir[src]
                fix[tgt] = d_t.rotation_difference(d_s)
            else:
                fix[tgt] = Quaternion()
        for side in "lr":
            fix["hand_" + side] = fix["lowerarm_" + side]
            fix["ball_" + side] = fix["foot_" + side]
        return z0, fix

    z_stand, fix_stand = calibrate(stand)
    z_walk, fix_walk = calibrate(walk)

    def pose_from(take, z0, fix, rot, turn):
        """Jo's bones as world turns, with him at the origin facing as at rest, then turned about the vertical by `turn`."""
        out = {}
        for src, tgt in MAP.items():
            delta = z0 @ (rot[src] @ take.t_rot[src].inverted()) @ z0.inverted()
            out[tgt] = turn @ delta @ fix[tgt] @ rest_rot[tgt]
        return out

    # ---- where he is while he still sits, and how he (the thing the skeleton hangs on) is turned in the room
    f_first = round((react0 + rise - 0.1) * fps)
    f_last = round(react1 * fps)
    scene.frame_set(f_first)
    bpy.context.view_layer.update()
    root.rotation_mode = "QUATERNION"
    root_loc, root_rot = root.location.copy(), root.rotation_quaternion.copy()
    arm_world = arm.matrix_world.copy()
    inv_arm = arm_world.inverted()
    pelvis0 = (arm_world @ arm.pose.bones["pelvis"].matrix).translation.copy()
    in_room = arm_world.to_quaternion() @ to_arm  # from "him at the origin, as at rest" to the room
    out_of_room = in_room.inverted()

    # The stand take, seated, faces some way of its own; Jo, seated, faces the television. One turn puts them together.
    seat_turn = yaw_between(z_stand @ stand.face[STAND0], jo_facing)
    seat_z = stand.hips[STAND0].z
    up_z = max(stand.hips[f].z for f in range(STAND0, STAND1))
    # (Heights and distances go over by the length of his legs against the captured man's; his rise is from the
    # couch's seat, which is higher than the take's stool, to as high as the take ends.)
    across = stand_height / stand.t_hips_z
    scale = (up_z * across - pelvis0.z) / (up_z - seat_z)
    walk_z = sum(walk.hips[f].z for f in range(loop_a, loop_b)) / (loop_b - loop_a)
    per_unit = stand_height / walk.t_hips_z
    walk_speed = (walk.hips[loop_b].xy - walk.hips[loop_a].xy).length / ((loop_b - loop_a) / 120.0) * per_unit * pace
    walk_face = walk.hips[loop_b] - walk.hips[loop_a]
    walk_face.z = 0
    walk_face.normalize()
    end_face = in_room @ seat_turn @ z_stand @ stand.face[STAND1]
    print("mocap: jo faces", tuple(round(v, 2) for v in in_room @ jo_facing), "seated; the stand take leaves him facing", tuple(round(v, 2) for v in end_face), "| walk loop", loop_a, loop_b, "miss", round(loop_miss, 3), "| scale", round(scale, 4), round(per_unit, 4))

    # ---- where he goes: up off the couch, along it, round its end, out by the hall door (game x, z)
    couch = manifest["couch"]
    seat = (pelvis0.x, -pelvis0.y)
    points = [seat, (couch["x"] + 0.06, couch["z"] + 0.04), (2.65, 2.3), (3.2, 2.38), (4.5, 2.95), (5.5, 2.95), (7.4, 2.9)]
    at_way, way_len = way(points)

    # How far along it he is at each moment: as far as the take's hips have gone, then at the walk's pace.
    gone_far = stand.travelled()
    step = 1.0 / 240.0
    travelled = {}
    d = 0.0
    t = rise
    while t <= react1 - react0 + 0.5:
        travelled[round(t / step)] = d
        f = STAND0 + (t - rise) * 120.0 * hurry
        v_take = (gone_far(f + 120.0 * hurry * step) - gone_far(f)) * across / step if f < STAND1 - 1 else walk_speed
        k = smooth(t, t_blend0, t_blend1)
        d += (v_take * (1 - k) + walk_speed * k) * step
        t += step
    lo, hi = min(travelled), max(travelled)
    dist_at = lambda tt: travelled[max(lo, min(hi, round(tt / step)))]

    def walk_pose(tw, heading):
        """The walk at tw seconds into it, looped, facing along `heading` (as at rest)."""
        span = loop_b - loop_a
        f = loop_a + (tw * 120.0 * pace) % span
        rot, hips, _ = walk.at(f)
        near_end = (f - (loop_b - LEAD)) / LEAD
        if near_end > 0:
            # (The loop's last frames are eased into the frames before its start, which is where it goes next.)
            rot2, hips2, _ = walk.at(f - span)
            rot = {n: rot[n].slerp(rot2[n], smooth(near_end, 0, 1)) for n in MAP}
            hips = hips.lerp(hips2, smooth(near_end, 0, 1))
        return pose_from(walk, z_walk, fix_walk, rot, yaw_between(z_walk @ walk_face, heading)), hips.z

    # ---- frame by frame
    bones = arm.data.bones
    ghost = Vector((ghost_at[0], -ghost_at[1], 0.0))
    scene.frame_set(f_first - 1)
    bpy.context.view_layer.update()
    for n in ORDER:
        arm.pose.bones[n].rotation_mode = "QUATERNION"
    last_q = {n: arm.pose.bones[n].rotation_quaternion.copy() for n in ORDER}
    beats = {"up": None, "walk": round(t_blend0 - 0.15, 3), "door": None, "gone": None}
    feet = []
    for f in range(f_first, f_last + 1):
        t = f / fps - react0
        scene.frame_set(f)
        bpy.context.view_layer.update()
        # What the game's own pose has him doing at this frame, in the skeleton's space (it is what he blends out of).
        own = {n: arm.pose.bones[n].matrix.to_quaternion() for n in ORDER}
        own_pelvis = arm.pose.bones["pelvis"].matrix.translation.copy()
        tt = max(rise, t)
        x, z, heading = at_way(dist_at(tt))
        fs = STAND0 + (tt - rise) * 120.0 * hurry
        rot_s, hips_s, _ = stand.at(fs)
        pose = pose_from(stand, z_stand, fix_stand, rot_s, seat_turn)
        height = pelvis0.z + (hips_s.z - seat_z) * scale
        if beats["up"] is None and hips_s.z - seat_z > 0.93 * (up_z - seat_z):
            beats["up"] = round(t, 3)
        k_walk = smooth(t, t_blend0, t_blend1)
        if k_walk > 0:
            pose_w, hz = walk_pose(t - t_blend0, out_of_room @ heading)
            pose = {n: pose[n].slerp(pose_w[n], k_walk) for n in ORDER}
            height = height * (1 - k_walk) + hz * per_unit * k_walk
        # His head stays on her while he gets up and for his first steps, then goes to where he is going.
        look = smooth(t, rise, rise + 0.4) * (1 - smooth(t, t_blend1 + 0.5, t_blend1 + 1.1))
        if look > 0:
            chest = in_room @ (pose["spine_03"] @ rest_rot["spine_03"].inverted() @ jo_facing)
            chest.z = 0
            to_her = ghost - Vector((x, -z, 0.0))
            if chest.length > 1e-4 and to_her.length > 1e-4:
                ang = max(-1.2, min(1.2, yaw_angle(chest.normalized(), to_her.normalized()))) * look
                pose["neck_01"] = Quaternion(UP, ang * 0.4) @ pose["neck_01"]
                pose["head"] = Quaternion(UP, ang) @ pose["head"]
        world_pelvis = Vector((x, -z, height))
        # Out of the game's own seated pose into the take, over a third of a second.
        k_in = smooth(t, rise - 0.1, rise + 0.25)
        done = {}
        for n in ORDER:
            want = own[n].slerp(to_arm @ pose[n], k_in)
            pb = arm.pose.bones[n]
            parent = bones[n].parent
            rest_local = (parent.matrix_local.inverted() @ bones[n].matrix_local) if parent else bones[n].matrix_local
            if parent is None:
                parent_rot, parent_m = Quaternion(), Matrix.Identity(4)
            else:
                parent_m = arm.pose.bones[parent.name].matrix
                parent_rot = done.get(parent.name, parent_m.to_quaternion())
            q = (parent_rot @ rest_local.to_quaternion()).inverted() @ want
            # (The same turn can be written two ways; the one nearer the frame before is the one that does not spin between frames.)
            if q.dot(last_q[n]) < 0:
                q.negate()
            last_q[n] = q.copy()
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=f)
            done[n] = want
            if n == "pelvis":
                want_pos = own_pelvis.lerp(inv_arm @ world_pelvis, k_in)
                pb.location = (parent_m @ rest_local).inverted() @ want_pos
                pb.keyframe_insert("location", frame=f)
        # He himself stays where he sat, facing the television: from here on it is his hips that carry him.
        root.location = root_loc
        root.rotation_quaternion = root_rot
        root.keyframe_insert("location", frame=f)
        root.keyframe_insert("rotation_quaternion", frame=f)
        if beats["door"] is None and x > manifest["door"]["ax"]:
            beats["door"] = round(t, 3)
        if beats["gone"] is None and x > gone_x:
            beats["gone"] = round(t, 3)
    scene.frame_set(0)
    print("mocap: walks at", round(walk_speed, 2), "m/s; rises at", rise, "up", beats["up"], "walk", beats["walk"], "door", beats["door"], "gone", beats["gone"], "| way", round(way_len, 2), "m")
    return beats
