# Performance budget (browser)

Measure these on the published snapshot as served (strict CSP, headless, muted), never on a dev setup, on the same fixed path every time:
- load the page and Begin;
- 20 s with her walking the room;
- a room Scare;
- the walk to the glass;
- a held glass Scare;
- release.

The tester prints each line with its measured number after every big change.

| Line | Budget |
| --- | --- |
| Chrome desktop 1440x900 | avg ≥ 58 fps, 1% low ≥ 45 fps, no frame > 50 ms |
| Chrome phone 390x844 DSF 3 | avg ≥ 50 fps, 1% low ≥ 30 fps |
| Chrome phone, 4x CPU throttle | tap → full face at glass ≤ 200 ms |
| WebKit desktop and phone | avg ≥ 30 fps while scaring (measured 37–41 on v26) |
| Page and console errors, refused requests, 404s | 0 |
| Bytes needed at first load | ≤ 22 MB (v26: 21.66 MB); no single file > 14.5 MB |
| Scare sound | sounds on the tap, on desktop and phone |
| Trailer | -14 LUFS ±1, true peak ≤ -1 dBFS, no clipped samples |

Repeatability: two runs agree within ±5%. For numbers that move in whole frames (1% low, tap times), they agree within one frame (16.7 ms). Tap times are the mean of 15 taps. The glass tap budget is measured from the second tap (or from the hit, with windup=0) to full face. The windup is by design.

If a change costs a budget line, roll it back and say why, or bring it to Tim with the number.
