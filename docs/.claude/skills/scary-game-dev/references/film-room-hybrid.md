# Film rooms with live characters

## Why this route
Three rounds of a live three.js house stayed at about 5.5/10 with critics. One room path-traced offline in Blender Cycles and played back in the browser scored 6, with light at 7, and Tim said "omg this feels amazing". Pre-rendered rooms carry the realism; the characters stay live, so the game still plays like a game.

## How the room works
- The room is a set of path-traced pictures from a fixed camera, one per light state (lamp on, lamp off, TV glow), blended live by the state's levels (`S.lampLevel`, the TV light). Exposure stays fixed: when the lamp dies the room must really go dark, so do not let the "eyes" adapt.
- The live characters (her, Jo) are drawn in WebGL2 over the pictures with the same camera. Depth comes from a baked depth or occluder of the furniture, so the TV, the sofa and Jo occlude correctly. The bug "TV seen through the sofa" (v17) was the TV drawn on top instead of only on its own glass.
- Shadows and contact: soft contact shadows under feet, and the character darkens near furniture. Glow from the room must not bleed onto figures (v18).

## Matching light
- Every live surface is lit only by light that exists in the room: the warm lamp (key when on), the TV's colour of the moment (sample the cartoon canvas each frame and use it as a flickering key from the TV's side), a faint warm bounce, and a rim from the room behind when she is outside it.
- No cold studio fill. `uNear` and `Live.NEAR` go out with the lamp.
- Grade live surfaces like the pictures: the same black level, no crisper than the room. A face sharper than the gown reads as pasted.
- Known weak spots: a bright white TV shot lights the room a lot even with the lamp dead; a pink shot turns her face pink (`Scare3D.KEY` sets the strength).

## Her look (the ghost)
- She has a filthy gown with dirt, pure-black hair, and corpse-white dirty hands and feet.
- Her hair is a shell plus ribbons. Close up, break the shell's outline into strands, run the crown grain from the parting, and have no star at the crown. When the hair parts, the hidden chest turns into gown with a curved neckline, lock by lock.
- Values read round the head (raggedness, stuck strands, stir phase) must change slowly with angle, or the strands zig-zag (663 sharp bends dropped to 105 once fixed).

## The 3D scare head
- Made from our own scary-face picture. nano-banana edits produce multiview images, and Tripo h3.5 multiview-to-3D builds the head. The jaw, inner mouth, teeth, tongue and eyeballs are tagged per vertex (FORMAT.md v3).
- Fit it to her neck, and fade the neck into the gown (dithered, ending sooner at the back) so no pale square shows. A dark hairline on the head covers the bald scalp where it is bigger than her hair shell. Cloud the eyes. Light the teeth by their colour picture, not with wet highlights (those smear white).
- Keep a fallback: `?scare=2d` is the flat picture scare.

## Jo
- He reacts to the lamp (wonders, gets up after about 4 s, switches it on, gets angrier, kicks it over). He startles and screams when he sees her, and a fear meter rises.
- A kicked lamp leaves the pad struck through until Start over. He must never end up inside a wall at the kick.
