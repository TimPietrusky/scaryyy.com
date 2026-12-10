# Verify and publish

## Declare the evidence before capturing
Before each check pass, write down the viewport and state pairs it must prove, and use a fresh snapshot name (`sNN`). Never relabel old captures as new evidence. The usual set:
- **Sizes:** 1440x900 with clicks, and 390x844 at DSF 3 with taps.
- **States:** begin, prepare, countdown, run, lamp cut, a room scare, the walk to the glass, a held glass scare, release.
- **Motion:** for anything animated, take a frame strip every 1/30 s through the event (anticipation, hit, hold, release), not only stills. Example: `20-scare-transition-strip.mjs`.
- **Variety:** a sheet of several scares in a row, to prove they differ (`20-scare-poses.mjs`).

## Checks by area
| Area | Script | Proves |
| --- | --- | --- |
| Whole flow | `17-flow.mjs` | every step at 2 CSPs × 2 sizes (30/27 steps) |
| Scare wiring | `19b-scare-probe.mjs` | 14 presses, the sound starts, the face shows |
| 3D scare | `20-scare3d-check.mjs --webkit` | room and lens modes, all release paths, fps held, Chrome + WebKit |
| Slow phone | `20-scare-slowphone.mjs` | tap → face ms with a 4x CPU throttle |
| Jo | `17-jo-room.mjs` (KICKS=true) | lamp reactions and kick, never inside a wall |
| Occlusion | `18b-tv-behind.mjs`, `18-shadows.mjs` | the TV only on its glass, shadows |
| Her walk out | `18-approach.mjs strips` | no size jump at the hand-over |
| Perf | `24-perf-path.mjs` | every PERF-BUDGET line on a fixed path |

The page exposes `window.__proof` (state, `ready`, `tick`, her, `front`, `stare`, `lunge`, `facing`) so checks drive the real pads, never injected OS keys.

## Publish pipeline (claude.ai artifact)
1. `node --check` every edited module, and load the page once headless (to catch shader errors).
2. `zsh scripts/publish/full.sh sNN`:
   - rsync snapshot;
   - six load checks (Chrome and WebKit × wide and phone × the `connect-src 'none'` and `'self'` policies) printing `errors []` and `bad []`;
   - a logged play-through at both sizes printing `scare sounded true`;
   - the upload plan (bytes needed, the files that changed) and 0 × 404;
   - contact sheets.
3. Look at the sheets yourself. A failed check means no publish.
4. Publish with the Artifact tool: `url` = the room, `file_path` = the fragment, `root` = the snapshot, `files` = the plan's map. Add on-demand assets (for example the scare heads) by hand.
5. If the publish errors with `SSLV3_ALERT_BAD_RECORD_MAC`, the outcome is unknown; retry the same publish.
6. `zsh scripts/publish/accept.sh sNN` makes the snapshot the checked local copy (`/proof-checked/`).
7. Report to the voice thread: "[Ghost game] Published version N", the link, what's new, and "reload http://127.0.0.1:8765/proof-checked/". At milestones, also ask the Kale Mac voice thread to send it to Tim on Telegram. It can't reach files on this Mac, and bots cap files at 50 MB, so videos need a smaller copy that Tim sends by hand.

## Strict CSP facts
`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'`.
- No fetch or XHR: data rides in JS modules (base64) or loads as image or media elements.
- Sounds load as media or are decoded from modules. Byte-range requests may fail, so do not depend on them.
- iPhone: set `navigator.audioSession.type = 'playback'` so the silent switch doesn't mute the scare.
