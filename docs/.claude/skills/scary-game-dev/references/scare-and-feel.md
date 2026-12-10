# Scares, motion and feel

## The order of game feel (fix in this order)
1. **Input latency.** Tap → visible response ≤ 100 ms, and tap → full face at the glass ≤ 200 ms on a 4x-throttled phone. Nothing else matters until this holds.
2. **Response curve.** Snaps, overshoot and a jolt on the hit. No easing that reads as "slow".
3. **Contact.** The hit frame carries the scream, a camera jolt and the head wrench.
4. **Camera.** A short handheld shake at the hit only, then stillness. No slow sine sway (it reads as a screensaver).
5. **Audio-visual sync.** The scream onset lands on the hit frame (within 1 frame). Vary repeats.

## Two scare modes (Tim's spec)
- **In the room.** She screams where she stands, in the direction she faces. If Jo can see her (she is shown and faces him), he takes fright and the meter jumps. If she is hidden or faces away, nothing happens to him.
- **At the glass.** She is walked out of the room to the camera. The lamp flickers out in about 0.14 s, alongside a snap of 3 jumps over 0.08 s to her face. The room stays behind her, blurred and dark, and the TV colour lights her. She stays screaming, mouth gaping (`JAW_HELD`), until Scare is pressed again (or Escape, the Ghost pad, Start over, or the tab losing focus). On release, the lamp comes back.

## Never the same twice
- Each Scare draws a new head pose: roll 25–70° to either side (always more than 25° from the last), yaw ±18°, pitch −12..+16°. The top of the spine takes 0.18 of the roll, and the hair follows.
- There is a 60% chance of a second wrench 0.5–1.6 s into the hold. While held: uneven, stepped twitches of a few degrees, never a sine wave.
- Snap into the pose at the hit, 25% past it, and back.

## How she moves
- Glitchy, jumpy and unpredictable: bursts with head snaps, never a smooth walk. Timing is in real seconds (`dt`).
- Prepare → Ready → 5-to-0 countdown (which can be cancelled) → run. She starts where the player put her.
- The hand-over from the room canvas to the page canvas at the front edge must not jump in size (403 px on both sides at 1440x900).

## What failed and why
- **A studio-lit face on black (v22–v24):** "unreal, not the scene's style". Fix: stay in the room's light.
- **An eased 0.32 s push plus a 0.5 s flicker (v25):** "too slow". Fix: a 0.08 s snap, with the scream on the tap.
- **The same tilt every time:** "has to turn her head into a shitty position every time different".
- **A name clash** between a picture `this.scream` and a method `scream()` ("this.scream is not a function"). Name methods as verbs (`shriek()`).
