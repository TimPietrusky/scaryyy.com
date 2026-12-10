# The pre-rendered proof: how it is made

One room of the house (the living room, by night) rendered offline with a path tracer and played back in the
browser, to decide whether the whole house should be made this way. The page is `proof/`; its frames for the
critics and what it cost are in `docs/proof/`.

Nothing about the room is changed: the house comes out of the game itself (the same code that builds it for
play), the people are the game's models in the game's poses, and the camera is the game's cutaway camera
(orthographic, tipped 9 degrees down), cropped to the living room.

Run from the project root. Needs Blender 5.x on the PATH (Cycles; Metal on an Apple GPU), Node with the project's
dev dependencies, ImageMagick (`magick`), `cwebp` and `ffmpeg`. Steps 0 spend money on fal (`FAL_API_KEY`); they
are cached and do nothing while their files exist. One Blender at a time.

| step | command | makes |
| --- | --- | --- |
| 0 film | `node scripts/proof/00-film.mjs` | two more frames of the film on the television, `assets-src/proof/film/` (fal, 9 cents with the third shot made again) |
| 0 sound | `node scripts/proof/00-sound.mjs` (later: `14-sounds.mjs`, `14b-jo-voice.mjs`) | the sounds, `assets-src/proof/sound/` (fal, about 73 cents; the live round's and Jo's frightened voice a few cents more) |
| 1 export | `node scripts/proof/01-export.mjs [scene,jo,ghost]` | `assets-src/proof/export/house.glb`, `jo.glb`, `ghost.glb`, `manifest.json` |
| 2 scene | `blender -b -P scripts/proof/02-scene.py` | `assets-src/proof/room.blend`: the house made ready for Cycles |
| 3 people | `blender -b -P scripts/proof/03-people.py` | `assets-src/proof/people.blend`: Jo and the pale woman in it, with MPFB skin, hands and (Jo) head, hair in strands, Jo on captured motion; `assets-src/proof/export/motion.json`. Needs the MPFB extension and its CC0 "makehuman system assets" pack, as `scripts/people/make.py` does |
| 4 render | `blender -b assets-src/proof/people.blend -P scripts/proof/04-render.py -- all` | EXRs in `assets-src/proof/renders/`, 8-bit pictures and `meta.json` in `assets-src/proof/frames/` |
| 5 pack | `node scripts/proof/05-pack.mjs` | `proof/assets/`: WebP pictures at full and half size, atlases, sound, `manifest.js` |
| 6 capture | `node scripts/proof/06-capture.mjs frames` (also `check`, `fps`) | `docs/proof/*.png`, `check.json`, `fps-*.json` |
| 7 head | `blender -b assets-src/proof/people.blend -P scripts/proof/07-head.py -- <out.png> [frame] [soft]` | Jo's head alone and large from four sides, in the room's light and in soft light: for looking at him closely (`docs/proof/jo-head-before.png`, `jo-head-after.png`) |
| 8 live | `blender -b -P scripts/proof/08-live.py [-- look]` | `assets-src/proof/live/live.json`, `live.bin`: the pale woman as a live figure (her mesh, a skeleton, weights, a captured slow walk, her hair as ribbons, her own shade) and the room for her (a light copy of the furniture, where she can walk, the camera, the lamp). `look`: a sheet of her walk, `live/walk-check.png` |
| 9 probes | `blender -b -P scripts/proof/09-probes.py` (`-- fit`: measure again from the renders that are there; `-- depth`: only the depth) | `live/probes.json`, `probes.bin`: the room's light, measured in Cycles on a grid of matte balls (ten renders, about seven minutes); `live/room_depth16.png`: the room's depth, exact |
| 10 pack | `node scripts/proof/10-live-pack.mjs` | `proof/assets/live/live.js` (her numbers as a module), `jo.js` (Jo's, loaded when J is pressed), her and his pictures and the exact depth in `proof/assets/full/` and `half/` |
| 11 live Jo | `blender -b -P scripts/proof/11-live-jo.py` | `live/jo.json`, `jo.bin`, `jo_face.png`: Jo as a live figure too (the page's J key), doing what his film does |
| 19 her look | `node scripts/proof/19-her-cloth.mjs` (fal, 12 cents, cached), then `node scripts/proof/19-her-dirt.mjs`; `node scripts/proof/19-her-look.mjs shots <label>` to look | `live/cloth/a.png`, `live/her_dirt.png`, and `proof/assets/full/ghost_dirt.webp`, `half/ghost_dirt.webp`: the dirt on her gown; captures in `docs/proof/her-look/` |
| 10b Jo's pack | `node scripts/proof/10b-jo-pack.mjs` (step 10 calls it) | `proof/assets/live/jo.js`, `jo_face.webp`, `jo_hair.webp`: Jo's numbers and pictures, and his hair (see "Jo's hair" below). No Blender. Each file is written whole and renamed into place |
| 18 sound | `node scripts/proof/18-sound-pack.mjs` (the audio steps of 5 and 15 run it) | every sound of the page, trimmed, levelled and encoded small, as base64 in two modules: `proof/assets/audio/fx.js` (every one-shot, Jo's voice and the jump scare's scream; the first tap waits for it) and `beds.js` (the room and the music; nothing waits for them). The encoded mp3s stay in `assets-src/proof/pack-tmp/audio/` |
| 19 sound check | `node scripts/proof/19-sound-check.mjs`, `node scripts/proof/19b-scare-probe.mjs` | `docs/proof/sound/`: a run played in Chrome and WebKit without a window under both policies, with nothing to the loudspeakers: which sounds started, when and how loud (see its README) |
| 25 shrink | `node scripts/proof/25-shrink.mjs [body] [head] [pictures] [triangles]` (run with `body triangles head pictures`); `node scripts/proof/25-shrink-check.mjs shots <label> [dir]`, `diff <a> <b>` to look | `proof/assets/live/live.js` and `proof/assets/scare3d/head_tripo.js` packed (meshoptimizer codecs, then deflate; unpacked in the page by `proof/unpack.js` with `proof/meshopt_decode.js`, plain JS, no WebAssembly), the head's two normal pictures lossy (`cwebp -q 92 -sharp_yuv`). The originals are kept in `assets-src/proof/shrink/` and every run starts from them. Body: lossless but for uv rounded to 13 bits, triangles put in vertex-cache order (`triangles`; checked the same set). Head: positions and uv 16 bit over their box, normals 16 bit. Step 10 writes `live.js` unpacked again, with step 8's hair: run 25 `body triangles hair` after it (`hair`: step 26's ribbons in place of step 8's). Captures in `docs/proof/shrink/` |
| 26 hair | `assets-src/tools/blender-5.3/Blender.app/Contents/MacOS/Blender -b --factory-startup -P scripts/proof/26-hair-next.py -- [groom] [bake]`, then `node scripts/proof/25-shrink.mjs body triangles hair` and `node scripts/proof/26-hair-pack.mjs`; to look: `OUT=docs/proof/hair-next ONLY=stand,glass-hold,room-scare node scripts/proof/25-shrink-check.mjs shots <label>` (`QUERY='&hair=old'` for step 8's) | her hair's ribbons made again by AnyHair 1.0.0 (Apache-2.0, a Blender 5.3 add-on; both in `assets-src/tools/`, see their SOURCE.md), and since then the default: her hair shell from step 8 grown into strands with a centre parting (`groom`: `assets-src/proof/hair-next/groom.npz`, `groom.blend`), made into ribbons by step 8's rules within step 8's budget (`bake`: `hair.json`, `hair.bin`), each point laid at least 3 mm out of her hair (AnyHair grows them a little under it, where her shell hides them), packed into her body `proof/assets/live/live.js` by step 25's `hair`. Step 8's ribbons go to `proof/assets/live/hair_old.js`, loaded by the page with `?hair=old` only. AnyHair's flyaways stay within 0.3 mm of her hair, so step 8's 108 loose ribbons are kept as they are; strands that turn back on themselves are left out, and a ribbon gets more points where its strand turns. Captures in `docs/proof/hair-next/` |
| 24 screams | `24-scream-bake.py` (run by step 18), `node scripts/proof/24-scream-check.mjs` | her and Jo's screams in a room take and a far take (Pedalboard), `ONSET` in `fx.js`; the check: decoded count, peaks, takes by where she is, onset on the hit frame (`docs/proof/sound/scream-check.json`) |
| 25 scare start and end | `25-stinger-bake.py` (run by step 18), `node scripts/proof/25-scare-loudness.mjs`, `node scripts/proof/25-scare-windup-check.mjs [--plays 50] [--size desktop\|phone]`, `node scripts/proof/25-scare-startend-strip.mjs [--wind 0.5]` | the stinger's layers and the lamp's buzz; the hit's loudness over the beds, rise, true peak (`docs/proof/scare3d/loudness.json`); many plays: tap to first change, the windup drawn, onset on the hit frame, struck by a second tap (`windup-check-*.json`); 60 fps strips of the start and the end at both sizes (`docs/proof/scare3d/startend/`) |
| 25 perf probe (queue item 7) | `node scripts/proof/25-perf-probe.mjs [--size desktop\|phone] [--what begin,held,tap,shots] [--throttle 4] [--taps 7] [--label L] [--gltime] [--profile]`; `diff <a> <b>` | one size, `proof/` as served (strict policy, headless, muted): the frames after Begin (`--gltime` every GL call of 1 ms or more, `--profile` self time by function), the held glass Scare and its release (fps, long frames, how often the blur changed), the second tap to full face at 4x CPU, and stills of the held glass with the page's blur and, of the same frame, the CSS one (RMSE). `docs/proof/perf/item7/probe-<label>-<size>.json` |
| 27 Jo hears | `node scripts/proof/27-jo-hears.mjs [out=docs/proof/jo-hears] [--webkit] [--no-loads]` | Jo hears a scream he does not see (`jo.js` `hear`, `meter.js` 'heard') and the captions are gone: loads in Chrome and WebKit at 1440x900 and 390x844 (0 errors, `#caption` visually hidden, nothing drawn where it was); a run with her hidden behind him, the Scare pad four times (his jolt within 300 ms of the scream's onset, his head turned to it, the meter's 'heard' by 1, 0.5, 0.3, never the same way twice in a row), twice at the glass, and once shown behind him (heard, then the full 'ghost'). Strips and `hears.json` in `docs/proof/jo-hears/` |

To look at the page: `node scripts/serve-static.mjs proof 8080` and open `http://127.0.0.1:8080/`
(`?set=half` or `?set=full` forces a picture size, `?ui=0` hides the pads, `?drift=0` holds the camera still,
`?ghost=film` shows the film of her at her one spot instead of the live figure, `?jo=live` starts with Jo live).
Steps 8 to 11 come after 3 and 4 and need no step before them run again; 10 after 8, 9 and 11.

## What each step does

**1 export** (`harness.html`, `harness.ts`). A dev page builds the game's `Stage` and hands over every mesh of the
house in its real materials (colour, roughness and normal maps; the lightmap bake's export, `scripts/bake`, keeps
only flat colours). Each material says which cut group it is in, so Blender knows the front walls. Jo goes over as
a skinned model with ONE animation, sampled twenty-four times a second from the game's own pose code
(`poseJoints` in `src/render/figures.ts`, `poseRig` in `src/render/people.ts`): four seconds of the `tv` pose
breathing, then his reaction (head round, a beat, the `recoil` pose seated with a jolt through his chest and
shoulders). What the export has him do after that (up, and out by the hall door) is only what step 3 blends
out of: from the moment he rises he is on captured motion. The pale woman's packed model has no skeleton; where she stands
(the game's `shelf` node, beside the bookcase) and which way she faces go into the manifest. The two export
helpers this needed in `src/` are `Stage.proofParts()` and `poseJoints`; nothing in the game calls them.

**2 scene** (`02-scene.py`, `plib.py`). Imports the house and upgrades it for a path tracer without moving or
exchanging anything: the game's painted-on shade (contact shadows, wear washes, glow cards) comes off; the window
gets real glass, the television an emitting screen under glass, the floor lamp a frosted bulb inside a linen
shade that glows, the hall its pendant and the stairwell the landing's light; cloth gets sheen, finished wood a
clear coat, hard edges a render-time bevel, papered walls a little wear toward the skirting and the corners;
outside are the street lamp down the road (the game's `SPILL_DIR`), the moon (`MOON_DIR`) and a dim night sky;
the living room's air gets a touch of haze. The front walls stay in the scene and are only hidden from the
camera, so the room is lit as a closed room. Every light is in one of three light groups: `lamp`, `tv`, `rest`.
No light is added that is not in the house or outside its window. Three things are shown to the camera other than
they light the room, and are marked so in the file: the television's screen and the lamp's shade are held under
white for the camera (a camera exposed for the room would burn both out; that goes for the inside of the shade's
open top too, which this camera looks down into). The lamp's shade passes about twice the light it did in round A
(a linen shade is a lamp's side light: it is what lights the couch's top, a head and shoulders in front of it,
and the lamp side of someone standing two metres off). The television lights the room as an area light the size
of its screen (its own light group, its colour and strength taken from the shot that is on), which does not light
the haze; the three shots of its film are graded to one palette (`00-film.mjs`). The hall's pendant is a dim one.

The cut is modelled (`section.py`), not drawn, and kept quiet: the floor over the room as lath and plaster,
old dark joists set out a little unevenly (one doubled here and there, strutting deep in some bays, the bays
themselves the dark under a floor) and floorboards of three widths, cut back to 3 m from the back wall so that
the pictures on that wall are whole; the outer wall as weatherboard, studs, wool and plasterboard; the partition
as a stud wall; the ground floor as boards on joists. The plaster's lower edge and the boards' top lips are
rounded with wear: they are the only parts of the cut the room's light reaches, and they show as thin warm lines.
The rest is lit by a faint moon. The game's own flat section faces, the storey above, the block the game stands
the house on, and the curtains and their pole on the left wall (which run straight at the camera and showed only
as a murky upright) are hidden from the camera. The frame is 5.74 m wide: from outside the left wall to the hall
door, from the cut ends of the ground floor to the top of the cut floor over the room; the footing and the
ground in front of the house are below it.

Furniture: the couch's cushions sag and are pressed where Jo sits, and it has piping (its mesh is one soft skin
with no seams, so the cords are laid where an upholsterer puts them, found by dropping points onto the cloth);
the rug has a thickness and a bound border; the floor is darkened where things stand on it (an occlusion node,
16 cm reach).

**3 people** (`03-people.py`, `skin.py`, `mocap.py`). The game's people are generated meshes: good clothes, soft
faces, and hands that are mittens. Their skeleton is MPFB's "game_engine" one, moved onto the generated figure's
joints, so an MPFB (MakeHuman) body, which has five fingers on each hand, ears, a nose and lips, and skin
weights for exactly these bones, is stood in the same skeleton (`skin.py`): an MPFB man with Jo's build is posed
bone by bone onto Jo's joints, and of him only what shows as skin is kept: head and neck down to the collar, arms
from under the sleeves' hems, hands. The generated mesh gives up its own skin and hair there, and keeps the
clothes and the shoes. The new skin hangs on the game's skeleton by MPFB's own weights, so the game's poses and
the captured motion move it, fingers and all; in his start his fingers are spread.

His head is brought to his own character sheet (`face.py`; the sheet is the front and right views the game's Jo
was generated from, `assets-src/people-trial/jo/upload_front.jpg` and `upload_right.jpg`). Everything is measured
in distances between his eyes, so nothing depends on how large the pictures are. Pass 1, proportions: the marks
down the middle of the MPFB face (under the nose, between the lips, the chin) are found on the mesh and moved
most of the way to the heights the sheet's front view has them at. Pass 2, features: the tip of the nose, the
lips and the chin are moved to stand as far forward of the eye as the sheet's profile has them. Then the skin's
picture is painted from the sheet: the front view is laid on the head from the front and the profile from each
side, each only where the surface faces that way and is in plain sight of it, mark by mark, into the MPFB skin's
own layout; where no view sees the head (the crown, the back of the neck) the MPFB skin is kept, brought to his
tone. So his brows, the shadow of his eye sockets, his lips, his stubble (a darkening of the jaw in the skin's
picture: there are no beard strands), his sideburns and his hairline are his sheet's. His eyes are MPFB's
(brown), their whites held down. His hair (about 70,000 strands) grows by a soft measure read off the same
pictures (and, for the crown and the back, by where hair grows on any head): it thins out to its edge at the
temples, the sideburns and the nape, instead of stopping at a line; it is tousled, in tufts, longer on top. The
new neck goes down inside his collar (narrowed to fit its opening), and every scrap of the generated head and
neck skin is gone, whatever the parts picture took it for. The pale woman's packed model has no
skeleton: her hands are MPFB hands, fingers a little curled, set rigidly at the ends of her sleeves, a ninth
of her height long (her mittens were paddles half as long again). Her head is her own: her hair hangs over all
of it from this camera. Her hair is long, straight and black, combed down over the hair mesh she already has
(20,000 strands, one in thirty of them loose). She is lit by the room like everything in it: no light of her
own, no tint, no see-through edges; she is pale because her cloth is white and her skin is pale. The light that
was baked into the colour of Jo's trousers is taken out of his colour map, and his clothes crease (a bump) at
the knees, across the hips, round the waist and under the arms.

Jo's motion from the moment he rises is captured motion (`mocap.py`): two takes from the Carnegie Mellon
University Graphics Lab Motion Capture Database, laid on his skeleton joint by joint. Where he goes is the
game's (up off the couch, along it, round its end, out by the hall door); how he gets up, turns, and walks is the
captured man's. The reaction's beats and the frame at which he is out of the picture go to
`assets-src/proof/export/motion.json`, which the render and the pack read. His lower foot is put on the floor
in every frame (the captured man's legs are not quite his).

**4 render** (`04-render.py`, `exrio.py`). Cycles, 2560x1440 for the room, denoised (OpenImageDenoise, each light
group on its own in the compositor). See the top of the file for the passes and their encoding. In short: the
empty room once per light from ONE render (light groups); the same again with the front of the house really gone
(the `open` render), from which the cut and the ground are taken, so that they are lit by what reaches them (the
moon, the sky, the room's spill) and by nothing else; the television twice more showing two other shots of its
film; a depth pass without the haze, whose second channel marks where the picture is the cut (the page holds
that part's exposure still when the lamp goes); each person alone per light at the room's own pixel density
(everything else a holdout), the reaction at twenty-four sharp frames a second (no shutter blur: with it he read
as a smeared cut-out against a pin-sharp room); and each person's shadow as the room rendered again with them in
it (out of the camera's sight), divided by the room without, for every frame of the reaction, over a region that
reaches further on the side away from the lamp and, for her, as high as she stands (her shadow is on the
bookcase). `PROOF_QUICK=1` renders the room
at half size and a quarter of the samples for looking; `PROOF_RESUME=1` keeps what is already rendered (clear
`assets-src/proof/renders/` of an older round's person renders first: it trusts the files it finds).

Blender has hung in three long runs out of four, each time forty to fifty-five shadow renders into one process.
The shadow renders are therefore best run a few at a time:

    until PROOF_RESUME=1 PROOF_SHADOWS_A_RUN=28 blender -b assets-src/proof/people.blend \
        -P scripts/proof/04-render.py -- jo; do :; done

(a process stops with exit code 3 after 28 shadow renders and with 0 when nothing is left to do).

**5 pack** (`05-pack.mjs`). WebP, at full and half size. People go into atlases, one layout per person shared by
their three lights and their alpha.

**6 capture** (`06-capture.mjs`). Serves `proof/` under the locked-down policy
(`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
connect-src 'self'; media-src 'self' data: blob:; font-src 'none'`), opens it in real Chrome and WebKit, and takes
the critics' frames from the page.

## How the page puts it together (`proof/main.js`)

Everything is added up in linear light, in a half-float render target: `lamp * level + tv * film + rest`, each
decoded from its square-root encoding. Then the people's shadows multiply the room, dust is added in the lamp's
cones, the people are laid over it by their own alpha (each lit by the same three strengths; a moving figure's
frames are held, not dissolved), and one last pass does the soft edges, the glow of what is bright, the exposure,
one curve (AgX, the same in every state) and a little grain. Cutting the lamp takes its pass, and its share of
every person's light and shadow, out of the sum; nothing is swapped for another picture.

## Motion capture, MPFB, and other tools

- Motion: Jo's look round and his recoil in the seat are the game's poses with eased timing (the head leads, his
  chest and shoulders follow, a jolt). Getting up, turning and walking out are motion capture, from the Carnegie
  Mellon University Graphics Lab Motion Capture Database (mocap.cs.cmu.edu; "The data used in this project was
  obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217."). The BVH
  conversion is Bruce Hahne's (cgspeed), fetched from github.com/una-dinosauria/cmu-mocap into
  `assets-src/proof/mocap/`. Take 13_05 (subject 13, "sit on stepstool, hands against chin, fidget, stand up"),
  frames 1240 to 1566 of it at 1.3 times its speed, is the getting up and the turn; take 07_12 (subject 7,
  "brisk walk"), looped over one stride pair, is the walk. `mocap.py` does the retargeting itself (no add-on):
  each of Jo's bones is turned from its rest by what the captured bone turned from the take's T-pose, in world
  space, with the difference between the two rest poses taken out. His fingers keep the game's grips.
- Heads and hands: MPFB (MakeHuman for Blender, with the CC0 system assets pack: base mesh, young_caucasian_male and
  young_asian_female skins, low-poly eyes, eyebrow001). See step 3. Jo: head, neck, arms and hands. The pale
  woman: hands.
- UniRig, Motion2MixamoRig and the claude-blender-skills workflows were not installed or used.

## The live pale woman (steps 8 to 11, `proof/live.js`)

The owner's decision: she is not a film, she is walked about like a game character. So she is drawn in the page,
live, and what has to be shown is that she can stand in a path-traced room and belong to it. Nothing about the
room's pictures changed.

**8 live** (`08-live.py`). The game's model of her has no skeleton (in the game she glides). A skeleton of 22
bones is put where her proportions say her joints are. Her upper body is weighted to it by Blender's bone heat;
the gown below her hips by rule (it hangs between two legs and goes most of the way with each, more at the hem);
her hair follows her head, her hands (the film's MPFB hands) ride the hand bones. The walk is the Carnegie Mellon
database's 07_04, "slow walk" (free for any use; fetched from github.com/una-dinosauria/cmu-mocap), put on her
skeleton the way `mocap.py` put Jo's on his, with her arms and head kept mostly as she holds them. One stride is
kept, looped, with the travel taken out. Frame by frame the lower ankle is put at the height it has when she
stands, and the distance the planted foot has gone back under her by each frame is written down: the page plays
the stride by how far she has gone, not by the clock, so a foot that is down stays where it was put. Her hair for
the page is 522 ribbons, each one of the film's own 20,000 strands. Each point of her also carries how much of
the sky it sees (her own body's shade on herself). For the room: every piece of furniture, thinned, as what can
stand between the lamp and her (16,000 triangles); and a grid of 5 cm squares saying where her middle can be (the
furniture grown by her half-width, the doorway open).

**9 probes** (`09-probes.py`). Her light is the room's own, measured with the scene and the light groups the
room's pictures were rendered with. On a grid through the room (every 40 cm, five heights from her ankles to over
her head, 612 places that are not inside furniture) hangs a white matte ball 4.4 cm across that the camera sees
and nothing else does: it throws no shadow and bounces no light. The room is hidden from the camera only. Five
orthographic cameras look at the balls from five sides. Each is rendered twice: as the film was, and with no
bounces at all, which is the light that comes straight from a lamp. From them: for each ball and each light
group, the light arriving on each of fourteen sides (kept as it was measured: nine fitted numbers were tried and
went negative on a ball's dark side); and the floor lamp's straight light as strength by the angle it leaves the
lamp (twenty times stronger down through the open shade than sideways through the linen), fitted over the balls
that see the whole lamp. The television's straight light is treated the same way: taken out of the fourteen
sides and kept as a light (its screen's brightness, fitted over the balls that see it whole, and for every ball
how much of it the furniture leaves), because a strong light from one side kept as fourteen sides spreads a
third of the way round a figure. The television's light is measured with the scene's own setting and then given
each shot's colour and strength as `04-render.py` gives them. The same script renders the room's depth again at the
picture's full size and keeps it exact (two bytes a point).

**The page** (`proof/live.js`, plain WebGL2, no library). One frame:

1. her bones for this moment (the walk at how far she has gone, as much of it as she is walking; a breath and a
   sway when she stands), as a small float picture;
2. shadow maps: the lamp's about her (the furniture's copy and she herself), and her outline from the lamp and
   from the television;
3. the room, as before, with three things more in its shader: where her outline from the lamp falls the lamp's
   picture is taken away (the lamp's alone, at most nine tenths of it: the rest is the lamp's light off the
   walls), the television's likewise and softer, and the floor is darkened round each foot that is down. Where a
   point of the room is in the world comes from the exact depth;
4. she, drawn through the room's own camera into a layer with four samples a point, in linear light: her colour
   times (the measured light from everywhere at her place and height, by the way each surface faces, less her
   own shade; plus the lamp's straight light by angle and distance, through the shadow map, wrapped a little
   round skin; plus the television's straight light from six points of its screen). Each of the room's pictures has a weight at every moment (the lamp's filament, the television's
   shot and shimmer); her light from that group has the same weight. Point by point she is hidden by whatever of
   the room is nearer the camera (the exact depth, read at five points for a soft edge). The camera's drift
   shifts every point of her by its own depth, as it shifts the room;
5. the layer over the room; then the glow, the tone curve and the grain over both.

She is walked with the arrow keys or W A S D, or by a click or tap on the floor (a way round the furniture is
found on the grid). She turns to face the way she goes, gathers speed and loses it, slows as she arrives. Jo's
film is kept; he reacts when she is to be seen and he can see her (before him, within 75 degrees of where he
looks).

Everything she needs comes as scripts and pictures (`assets/live/live.js` holds her numbers in base64), so the
page runs where nothing may be fetched; its sound comes as scripts too (`assets/audio/fx.js`, `beds.js`: step 18).

**Her body and motion** (after the critics' second look). The gown below her waist is on bones of its own:
eight chains of three, hung from her hips, simulated in the page as weights on threads that her legs push out;
each bone leans the cloth, it does not turn it. Her legs are solved to her feet with two-bone reaching (`twoBone`),
and a foot that is down stays put; standing, she steps to turn. Her steps are a little over half the captured
man's, because her gown is 90 cm round. Her head turns to Jo and her arm rises to him by moves made in code
(`Move`: wind-up, move, hold, let go), aimed each frame at where he is. `__proof.her.measure()` walks her and
gives the numbers: gown stretch, foot slip, depth under the floor.

**Jo's hair** (`10b-jo-pack.mjs`, and the body shader in `proof/live.js`). He is seen from behind, about fifty
pixels wide, in front of the television, so the line where his hair ends on his neck is what has to be right. It
was a line from point to point of his head's mesh (two centimetres apart at the back): hard and ragged, over
dark streaks that the film's paint had left on his neck. Now where hair is, is a picture (`jo_hair.webp`: red, how
much hair; green, its streaks), laid out as his skin's picture is and worked out for every point of it from where
that point is on his head: all hair above a line, none under it, thinning out over three to four centimetres
between. The line is level across the nape, rises behind each ear and goes over it; his ears are skin. In front
it is where the film grew hair, thinning toward its edge the same way. The page reads the picture per pixel on his
skin and on a shell lifted off his scalp (4 mm at the sides, 17 on top, uneven, nothing at its edge), which gives
his outline; the shell has his skin's own layout, so the hairline on it is the picture's too. The back and sides
of his neck in his skin's picture are painted over with his own tone. To change the cut: the numbers at the top
of `10b-jo-pack.mjs` (or `PROOF_JO_HAIR='{"nape":1.59}'`), then
`node assets-src/proof/scratch/jo-look.mjs <dir> <tag> seated,turn` to see him in the page from behind and from
eight sides. Before and after, from the page: `docs/proof/jo-look/`.

**19 her look** (`19-her-cloth.mjs`, `19-her-dirt.mjs`, `19-her-look.mjs`; in the page `deadSkin` and `gownDirt` in `proof/live.js`). She is the dead woman of the jump scare: black hair, bloodless skin, a white gown ruined by wet earth. Nothing of her shape, her data or the game's two pictures of her changed (step 10 still packs those as they are); it is all in her shader, and one more picture.

- Her hair is one colour, a cold near-black, with a cold sheen: the floor lamp is orange, and under it a neutral black comes out brown. Her picture's painted fringe (white between the strands, on the gown) is all hair now.
- Her skin has no picture of its own that could be painted (her hands have none at all, her feet's is cut into pieces), so it is made in the shader from where a point of her is as she stands at rest: white, mottled grey-blue, no red where the light turns away; black from the boards up her feet and at her toes, and down her fingers to their ends. A ring of points round each ankle that the model marks as gown is taken as ankle.
- Her gown's dirt is a picture of its own (`ghost_dirt.webp`, 512 by 768), laid round her as round a post: across is the way round her from her back, down is her height, 1.44 m. So no seam of her own picture shows in it and nothing repeats or mirrors. It starts from a generated photograph of ruined cloth (take a), taken as a share of its own clean cloth, its two ends faded into each other behind her, its browns held back and its stains deepened; over it, by seed: old blood dried dark at a hip and low at her back with runs, soot behind her, her cuffs and collar, the hem black all the way round. In the shader the dirt is deeper where her own picture paints the shade of a fold.
- `Live.LOOK = 0` (in the page: `__proof.her.tune('LOOK', 0)`) shows her as she was, for a capture of before and after in the same page at the same moment; `19-her-look.mjs shots was proof "" was` does that. `Live.DIRT` is how much of the dirt is on.
- **Up close** (`19-her-close.mjs shots <label> [dir] [only] [was]`, then `pairs was now`; captures in `docs/proof/her-look/close/`). Out before the room, through the near lens, she is seen at six times her room size. There her hair's shell showed its triangles: a stair-stepped outline, pale zig-zag ribbons over her crown, and a star where the strands met on top. `uClose` (0 in the room, 1 from a metre out) lets go of ribbons that stand off the shell and of every ribbon over her crown. It narrows ribbons that turn edge-on and breaks the shell's outline into strands. The grain on her crown runs from her parting to each side. `uNear` (`Live.NEAR`) adds a little cold light from the camera's side and a cold sheen along her strands, so she is not one black shape. `was` is `Live.CLOSE = 0`.
- **Her hair parted** (`live.hairPart`, for the scare; `19-her-part.mjs stills|run <label> [dir] [show]`, captures in `docs/proof/her-look/part/`, the current set `final-*`). How it works is in `docs/proof/scare3d/CONTROLS.md`, section 2. In short: the front of her hair is turned round her head on three springs and stirs while held. Below her chin the shell turns into her gown where it is drawn. Every value the parting reads from the angle round her head changes slowly with it, or a hanging strand zig-zags. After any shader edit, load the page headless: `node --check` does not see GLSL errors.

**11 live Jo.** The J key puts the game's own Jo in place of his film: his meshes skinned to his skeleton, at the
same frames his film was rendered from (every third while he sits, every second of his reaction), lit as she
is. It is loaded when it is first asked for.

## Jo and the lamp (`proof/jo.js`, `proof/lamp.js`, `17-jo-room.mjs`)

In a run, when the lamp goes out Jo wonders at it (head first, his chest a few frames behind), gets up after four
seconds, walks to it, switches it on and sits down again; cut again, he turns back, shorter of temper each time;
on the third cut (`ENOUGH` in `proof/jo.js`) he kicks it over, and it stays out until Start over. `Man.KICKS =
false` takes the kick out (he then goes on switching it on).

- **His motion** is captured: the rise and the sit are CMU 13_05, the walk 07_12, the kick 74_03, the start on
  his feet 79_73 and the turn 36_02 (Carnegie Mellon University Graphics Lab Motion Capture Database, mocap.cs.cmu.edu; "The data used in
  this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.").
  `11-live-jo.py` puts them on his skeleton; the page blends them, plants his feet and walks him over the room's
  walking map (`live.floor`).
- **Where he kicks from** is found, not written down (`kickFrom()`): the captured kick strides a metre on, so the
  page tries it from every side of the lamp and keeps the one whose every frame is on free floor and that puts
  him most opposite the way the lamp falls. He comes round the coffee table from the television's side; the lamp
  goes over to the right, away from him. (Kicked from where he switches it, the capture ended in the bookcase.)
- **The lamp** (`04-render.py lamp`, `16-room-pack.mjs`, `proof/lamp.js`): two patches of the room's pictures
  (the room without it, and with it lying) and the lamp as a mesh for the second it is in the air. The mesh is lit
  from the measured light where its shade is at each moment, and its colours are set against the two pictures it
  has to pass for (`Lamp.LINEN_UP`, `Lamp.LINEN_LIES`, `Lamp.LINING`): standing, the linen is lit evenly all
  round and dark toward its upper rim, as the path-traced one is. Under white, blue and red television light the
  live shade is within 2 to 4 levels of 255 of the picture at both ends.
- **The check** (`node scripts/proof/17-jo-room.mjs [dir] [--kick | --no-kick] [--strips <dir>]`): plays the lamp
  sequence headless and muted under the locked-down policy, twice (cut after cut; and cut behind his back, put on
  by the player while he is on his way, cut again), sixty steps a second, and fails if any joint is outside the
  room, behind a surface of the room's exact depth, off the walking map or in the lamp. It fails on the page as
  it was on 9 December, when he ended the kick in the bookcase. `--scenario fright` startles him seated, walking
  to the lamp and at the lamp, and follows him out of the door (his joints may cross the wall's line in the
  doorway only; he must be gone within 15 s). `--jobody old` plays step 11's Jo.

## Jo rebuilt (`26-jo-rebuild.py`, `26-jo-body.mjs`, `26-jo-gait.mjs`, `26-jo-look.mjs`)

The page's Jo is the rebuilt one (`proof/assets/live/jo-next.js`); `?jobody=old` loads step 11's (`jo.js`). What
was wrong, what was done and every number: `docs/proof/jo-rebuild/diagnosis.md`.

- `blender -b -P scripts/proof/26-jo-rebuild.py -- name=jo-next`, then `PROOF_JO_NAME=jo-next node
  scripts/proof/10b-jo-pack.mjs`: his elbows where an adult man's are, his clothes weighted from an MPFB body, the
  walk laid on again from heel and toe with its halves mirrored, and a run (CMU 35_22). Reads `people.blend` only.
- `node scripts/proof/26-jo-body.mjs [--dqs] <json> <bin> [out]`: his proportions against an adult man's, and the
  volume lost at each big joint bent 90 degrees (linear or dual-quaternion skinning, as the page draws him).
- `node scripts/proof/26-jo-gait.mjs [out] [--module <packed Jo>]`: his walk and run with the page's own code,
  30 s each: step lengths and times left and right, stance, flight, foot slide, corrective steps, joint ranges.
- `[ENGINE=webkit] node scripts/proof/26-jo-look.mjs load`: the page loads at desk and phone, with him and with
  `?jobody=old`; `... shots <dir> next|old`: stills and strips of him standing, walking and running.


## How she travels, the page's flow, and the approach (`16-glitch.mjs`, `17-flow.mjs`, `18-approach.mjs`, `proof/front.js`)

All three run headless and muted in real Chrome (`channel: 'chrome'`, `--mute-audio`), serve `proof/` under the
locked-down policy with `scripts/serve-static.mjs`, and use ports from 7300 up.

- `node scripts/proof/16-glitch.mjs measure` writes `docs/proof/glitch.json` and `glitch-joints.json`
  (`measureJumps()` in `proof/live.js`: 45 s at sixty steps a second). `... strips [dir]` writes the burst strips.
- `node scripts/proof/17-flow.mjs [dir] [scare|flow|approach]` plays the page with real clicks and taps at
  1440x900 and 390x844 under `connect-src 'none'` and `'self'`, and fails on any step that does not hold or any
  page error: begin, the pads, Scare (by pad and key 3), Prepare, Ready and Cancel, the run, Jo reacting, Start
  over; then the approach: out by tapping the front of the floor twice, back by a tap on the room, out by a tap
  below the floor, head and shoulders filling the page, Scare out there (twice, walked meanwhile), the arrows,
  hidden and shown out there, Start over out there, Jo not seeing her out there, and walked back in.
- `node scripts/proof/18-approach.mjs strips [dir]` writes `docs/proof/approach-*.png` and `approach.json`;
  `look <dir>` and `controls <dir>` are for looking while building (the controls: `live.stare` and
  `front.lunge`, see `docs/proof/scare3d/CONTROLS.md`).

How the approach is made: the room's walking map (`Floor` in `live.js`) runs on past the room's open side for
`Live.REACH` metres, shut until `floor.open` is set (by `Front.load`, once the second canvas is ready). Her vertex
shaders bend every point through `lens()` (the `SKIN` chunk): nothing within `Front.FROM` metres of the room's
front edge is touched, and from there on she is seen in true perspective toward a lens placed so that at the
glass her face is where `Front.FACE_AT` puts it on the page. `Live.fronted` says when she is out; then the room's
canvas does not draw her and `Front.frame` does, on `#front`, with a second `Live` that copies her pose every
frame (`Live.mirror`) and the room's tone (exposure, the cold of the cut lamp, filmic curve, grain).
