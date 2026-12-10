# Queue

Rules:
- Tick an item, have the orchestrator snapshot and publish it through the checked pipeline, write a 5-line status, and start the next item in the same turn.
- A status report never ends the turn.
- Heavy jobs run as resumable scripts that pick up where the last one stopped.
- Stop at every look gate and wait for Tim.
- No git commits unless Tim asks.

Run: `/goal every item in QUEUE.md is ticked, or stop after 40 turns`.

- [x] 1. (2026-12-10, scripts/proof/24-perf-path.mjs) Fixed perf path: prints all PERF-BUDGET lines, stable ±5% (tester)
- [ ] 2. (parked by Tim 2026-12-10: no trailer work until the game is further) Trailer from v26 (builder)
- [x] 3. (dropped by Tim 2026-12-10 via the voice thread: "it already looks awesome, no need for this"; the current lunge stays) One motion-from-video clip (artist)
- [x] 4. (v27) Scream echo, outside muffling, onset synced ≤ 1 frame (builder) [look gate]
- [x] 5. (v27) Head and body bytes down ≥ 40% with no visible difference (artist)
- [ ] 6. Her walk out front (builder) [waits on Tim's desktop test]
- [x] 7. (built, goes in v31; desktop 1% low still to re-measure on a quiet machine) Perf fixes: layout thrash at the glass (resize() and per-frame style writes), the 91 ms texture upload after Begin, second tap → face ≤ 200 ms at 4x (builder)
- [x] 8. (v29) Rebuilt Jo: proportions, joints, real walk and run (artist)
- [x] 9. (v30) Scare start and end animation (builder)
- [x] 10. (goes in v31) AnyHair hair as default, old hair behind ?hair=old (builder)
- [x] 11. (goes in v31) TV: smudged signs redrawn as plain shapes, 10 shots (artist)
- [ ] 12. Jo frightened by scares he only hears; remove the caption commentary and hints (builder)
- [ ] 13. Film-like intro: 9–12 s path-traced clip from 3–4 angles, ending on the game camera (artist) [look gate]
- [ ] 14. New scare, Tim's pick "B + C's cheap fixes": she vanishes, a random wait, she strikes from a frame edge and stays. Piece 1 is the glass, then the room (builder) [look gate after piece 1]. Tim, later on 2026-12-10: the hit becomes one scripted clip of fixed length (about 1.4 s). It goes in as a fast-forward rush to an extreme close-up final pose, holds briefly, and goes out as a fast rewind, with uneven frame speeds, reverse twitches and one-frame tears. The scream varies in pitch and intensity, spins up on the way in and rewinds on the way out. This replaces "she stays where she struck".
- [ ] 15. Voice pad: her whispers, Jo's lines, Jo's reaction ladder (builder) [listen gate]
- [ ] 16. Atmosphere pass, Tim approved all of it: a live house tone that drops near her; the house gets worse over time (TV static or channel change, lamp brownout, a crooked frame, the hall door creeping open); true-black dark spaces; handheld sway and a push-in with Jo's fear; a film finish (grain, edge softness, darker exposure); Jo's human idle (phone, glances, TV volume) (builder + artist) [look gate]
- Bar (Tim, 2026-12-10): the X share must blow minds. Nothing ships to X until every piece passes Tim's eyes.
