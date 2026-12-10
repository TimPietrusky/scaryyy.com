# Scaryyy: house rules

The game is a browser page. The room is path-traced pictures, and the ghost and the residents are drawn live in WebGL2. It must run inside a claude.ai artifact link under a strict CSP. The playable proof lives in `proof/`, and its checks in `scripts/proof/`. Plan and queue: `GAME.md`, `PLAN.md`, `QUEUE.md`, `PERF-BUDGET.md`.

## Every task
- Before starting, restate what "done" means and what must not change.
- Every task ends with a number that proves it (a count, ms, fps, errors, bytes). A screenshot can look finished while a count shows it isn't.
- At the end, list every file or asset touched, with numbers. Look verdicts belong to Tim and the look gates, not to the builder.
- If a tool or route fails, stop and say so. Never work around it silently.
- Bugs: Steps / Expected / Actual. Find the cause before changing anything. If two fixes fail, go back to the last known-good snapshot and retry in a smaller piece.
- Scale only after one piece passes its numbers and Tim's eyes. Later pieces copy the first one's mistakes.

## Tools and runs
- Set a value, then read it back, and stop on any non-success. Read the status of every tool call: failures often arrive inside a reply that is not an error.
- `node --check` every edited JS file. After every shader edit, load the page headless and confirm there is no "did not load" message (`node --check` misses GLSL errors).
- All automated runs are headless and muted (`--mute-audio`). Never open windows on Tim's screen, inject keys into his apps or steal focus. Test with the in-page autopilot (`window.__proof`) and saved screenshots.
- One heavy job at a time (one Blender, one long render or capture). Save stills to one folder and give the paths. After each batch, take one screenshot and list every new console or page error.
- Builders never publish or commit. Publishing goes through the orchestrator's checked pipeline (load checks under both CSPs, play-through, upload plan).
- fal calls go only through `scripts/proof/fal.mjs`, logged in `docs/proof/spend.md`. Never print keys.

## Design (fixed)
- Same house, rooms, furniture and people. A target picture sets the look only.
- The ghost moves freely and live, never on fixed spots.
- Pads are on the right, one tap each, with no dark-on-dark interface.
- There is no hard stop when a goal is met.
- No real films, shows, games, studios or characters by name or look.
