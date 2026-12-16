# Third-party notices

## Code included in the game

| Component | Use | License |
| --- | --- | --- |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) by Arseny Kapoulkine, reference decoder by Jasper St. Pierre | [Mesh decoding](site/meshopt_decode.js) | [MIT](site/vendor/meshoptimizer.LICENSE.txt) |
| [cannon-es 0.20.0](https://github.com/pmndrs/cannon-es) | [Physics](site/vendor/cannon-es.js) | [MIT](site/vendor/cannon-es.LICENSE.txt) |
| [Expanding Capillary Wave Packet](https://github.com/gokayfem/glsl-studies/blob/main/liquids/lib/02_expanding_capillary_wave_packet.glsl) by Gökay Aydoğan | Adapted for the TV effect in [the renderer](site/main.js) | [MIT](site/vendor/glsl-studies-LICENSE.txt) |

## Motion and character assets

Motion capture comes from the [Carnegie Mellon University Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/).
The database was created with funding from NSF EIA-0196217.
The project used Bruce Hahne’s cgspeed BVH conversions via [cmu-mocap](https://github.com/una-dinosauria/cmu-mocap)
and retargeted the motion to the characters. Character work also used the CC0
MakeHuman system assets for MPFB.

## Generated media

The project used [fal](https://fal.ai/) for image, model and audio generation.
Tools included FLUX.2 and Nano Banana for images, Meshy and Tripo for 3D assets,
and ElevenLabs for stock voices, sound effects and music. The radio plays an
excerpt of “The Crooked Step”, generated using ElevenLabs Music v2.5.

The game includes these assets for playback. This repository offers no separate
license to extract or redistribute them. Check the [fal terms](https://fal.ai/legal/terms-of-service)
and applicable provider terms before reuse.

## Offline tools

Blender and Cycles were used to model, light and render the room. AnyHair was
used to generate hair strands. The browser build contains no Blender or AnyHair code.
