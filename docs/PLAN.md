# Plan (living room first, then the house)

Each task has an owner seat, the files it may touch, a numeric check and, where there is something to look at, a look gate (Tim approves stills or the link). The first task of a new system is one small piece, then stop.

1. **Fixed perf path.** Owner: tester.
   - Files: new `scripts/proof/24-perf-path.mjs`.
   - Check: it prints every PERF-BUDGET.md line with its number, twice in a row within ±5%.
2. **(Parked by Tim, 2026-12-10: game first)** **Trailer re-cut from v26** (abrupt scare, head wrench). Owner: builder (trailer).
   - Files: `scripts/proof/22-trailer*.mjs`, `assets-src/proof/trailer/`.
   - Check: 30–60 s, 1080p H.264+AAC, -14 LUFS ±1, true peak ≤ -1 dBFS, 0 clipped samples; a Telegram copy under 50 MB.
   - Look gate: Tim watches it.
3. **Motion from video, one clip** (GVHMR). Owner: artist.
   - Waits on: Tim filming the ghost's broken-neck lunge (5–10 s, full body, phone).
   - Files: `assets-src/motion/`, a new clip asset.
   - Check: the clip plays on her rig; frame count, foot sliding ≤ 2 cm, missing bones 0.
   - Look gate: a side-by-side of video and rig.
   - Stop after this one clip.
4. **Scream acoustics.** Owner: builder.
   - Files: `scripts/proof/` sound bake, `proof/assets/audio/`.
   - Approach: render the room's echo and an outside-the-room muffled variant offline (Pedalboard), and sync the scream onset to the hit frame (librosa onset).
   - Check: decoded sounds unchanged in count, onset-to-hit ≤ 1 frame, peaks ≤ -1 dBFS.
   - Look gate: Tim listens.
5. **Smaller head and body** (meshoptimizer). Owner: artist.
   - Files: `proof/assets/scare3d/`, her body asset.
   - Check: bytes down ≥ 40%, pixel difference against the current frames below the noise level at both sizes, fps unchanged.
6. **Her walk out front.** Owner: builder.
   - Waits on: Tim's desktop test of v26 (he felt she moved slowly in front of him).
   - Files: the shared walk code in `proof/live.js`, behind the outside-the-room flag only.
   - Check: the measured pace out front, and the time from the room edge to the glass.
7. **Whole house.** Owner: director, which plans it once the room passes all budget lines and Tim signs off. Same house, same pads, same simulation.
