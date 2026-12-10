# Team and queue

## Seats (`.claude/agents/`)
| Seat | Role |
| --- | --- |
| director | Plans and reviews. Owns GAME.md, PLAN.md and QUEUE.md, and never edits game files. |
| builder | One task and one system at a time. |
| artist | Blender (one at a time, headless), Tripo and nano-banana through `scripts/proof/fal.mjs`, motion from video, mesh size cuts. |
| tester | Bot tests and perf against PERF-BUDGET.md. Never fixes anything. |

Builders run on Opus 5.5 at effort high (Tim's setting). Run as many builders in parallel as there are independent tasks, each with separate file ownership. Shared files (`live.js`, `main.js`) need line-level notes on who changed what.

## A task, start to finish
1. **Brief.** Give the goal, the files it may touch, the numeric check, what must not change, what is already ruled out, and the constraints (headless, muted, no publish or commit).
2. **Builder restates** "done" and what must not change.
3. **Work in small pieces.** If two fixes fail, go back to the last good snapshot and try a smaller piece. If a route fails, stop and say so.
4. **Report** the numbers, the files touched with numbers, and still paths. No look verdicts.
5. **The orchestrator** looks at the stills, runs the publish pipeline and publishes.

## Interruptions
- Keep the state in QUEUE.md and PLAN.md, and re-read them after any interruption (rate limit, context reset).
- When a model hits its limit, move the threads to another model with their context intact, then resume them, rather than starting fresh.
- A status question from Tim does not replace the work in progress.

## Independent review
When a change is big (look or motion), give a reviewer on another model the raw captures and the rubric, and ask for concrete defects rather than a score that endorses the builder. Critics run on Opus and Sonnet at high effort. Average their scores, and any "not real" verdict is a fail. Tim's own eye on the link outranks all of it.

## Bug shape
Steps / Expected / Actual. Find the cause before changing anything. Name the file and line.

## Talking to Tim
Lead with the answer, in lowercase, in a few sentences. Relay his words verbatim to builders. Ask only when his choice changes the work, and give 2–3 concrete options with a pick.
