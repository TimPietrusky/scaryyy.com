---
name: scary-game-dev
description: "How we build Scaryyy and games like it: browser horror games that run inside a claude.ai artifact link, with path-traced (film) rooms, live WebGL2 characters lit to match, and jump scares that land. Covers the film-room plus live-character hybrid, matching light, scare design (abrupt, in-scene, never the same twice), motion and look checks, the perf budget, the publish pipeline under a strict CSP, and how the builder team works (seats, queue, numeric checks, look gates). Use whenever building, fixing, checking, publishing or planning anything in this game, or when starting a new game that should feel like a studio made it in a browser."
---

# Scaryyy: game dev

This is everything learned building the living-room proof (v1 to v26, December 2026). Read the references only for the task at hand:

| Task | Read |
| --- | --- |
| Rooms, light, live characters in pre-rendered pictures | `references/film-room-hybrid.md` |
| Scares, the ghost's motion, game feel | `references/scare-and-feel.md` |
| Checks, perf, publishing to a claude.ai link | `references/verify-and-publish.md` |
| Team, queue, plans, reports | `references/team-and-queue.md` |

## The rules that cost us the most to learn

1. **Tim's eye on the playable link is the final judge.** Critics and scores help, but "feels unreal" from him outranks any number. Ship small and often, and let him play it.
2. **Design is locked.** Keep the same house, furniture, people and clothes. A reference picture sets the look only. Changing the design to match a target picture once made Tim furious.
3. **The ghost is live and free.** No fixed spots, no pre-rendered ghost. She "needs to move like a real game".
4. **Everything live sits in the room's light.** No studio light, no black void, no cut to a different look. A scare that leaves the scene's light reads as fake (v25 fix: the lamp dies, the TV lights her face, the room stays behind her).
5. **Scares are abrupt.** The scream sounds on the tap, and she reaches the face in about 0.1 s (2–4 frames of glitch jumps, not an eased move). Time everything in real seconds, so a slow phone skips frames instead of slowing down.
6. **Never the same twice.** Each scare picks a new broken-neck head pose (roll 25–70°, always more than 25° from the last), with uneven twitches, never a sine wave.
7. **Every task ends in a number.** A screenshot can look finished while a count shows it is not. Builders report numbers and files; Tim and the look gates judge the look.
8. **`node --check` does not see shaders.** After every shader edit, load the page headless and look for the page's "did not load" message. A matrix `mix()` in GLSL ES 3.00 once broke the live page for three minutes.
9. **Muted, headless, no windows.** Every automated browser runs with `--mute-audio`, headless, and never steals focus or plays through Tim's speakers.
10. **Publish every accepted update, after the full check.** Six load checks (Chrome and WebKit, wide and phone, two CSPs), a logged play-through at both sizes that confirms the scare sounded, 0 × 404, then publish, then mark the snapshot as the checked local copy.
11. **The claude.ai link is a hostile host.** The strict CSP applies (`connect-src 'none'`), so no fetch; assets load as modules, images or media. Files requested only on demand must be added to the upload by hand.
12. **Real names never.** The TV cartoon, the sounds and the faces are our own. Never a real show's, game's or studio's characters, names, logos or look, even when Tim names one to describe what he wants.

## Where things are

- **The game:** `proof/` holds plain JS modules with no build step:
  - `main.js`: state `S`, pads, phases, `window.__proof`
  - `live.js`: her
  - `jo.js`: Jo
  - `front.js`: her at the glass
  - `scare.js` and `scare3d.js`: the scares
  - `sound.js`
  - `meter.js`
  - `lamp.js`
- **Controls for her and the scare:** `docs/proof/scare3d/CONTROLS.md`. **Head asset format:** `proof/assets/scare3d/FORMAT.md`.
- **Checks and bakes:** `scripts/proof/NN-*.mjs|py`, numbered by step. `scripts/proof/README.md` says what each one proves.
- **Publish pipeline:** `scripts/publish/` (`full.sh`, `run.sh`, `accept.sh`, `check.mjs`, `prep.py`, `serve-log.mjs`, `fragment.html`). The scripts still point at the session scratchpad (`$S`); set `S` to a work folder before reuse.
- **Plan and team:** `GAME.md`, `PLAN.md`, `QUEUE.md`, `PERF-BUDGET.md`, `CLAUDE.md`, and `.claude/agents/` (director, builder, artist, tester).
- **Published room:** https://claude.ai/artifact/R3yKv96CiauPjWKND2PwWA. The checked local copy is `http://127.0.0.1:8765/proof-checked/`.

## Credits

Some of the working method comes from two public sources, adapted to a browser game:
- Kensei's "AI Game Dev Studio with a Team of Agents" article: seats, queue, numeric checks, look gates, two-strike rollback, a perf budget on a fixed path.
- Majid Manzarpour's MIT-licensed `threejs-game-skills`: evidence declared per pass, motion captures beside stills, the order of game feel, a progress file re-read after interruptions, independent review that is given raw captures.

None of their code is copied here.
