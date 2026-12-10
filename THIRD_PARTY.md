# Third-party notices

Scaryyy's own code is MIT-licensed (see `LICENSE`). It ships with, or was made with, the following.

## Shipped in `site/`

- **meshoptimizer decoder** (`site/meshopt_decode.js`) by Arseny Kapoulkine, MIT License.
  The original copyright header is kept in the file. https://github.com/zeux/meshoptimizer

## Used offline only (not shipped)

- **AnyHair**, Apache License 2.0. Used offline to make hair strands; no AnyHair code ships in `site/`.
- **Blender**, GNU GPL. Used offline to build, light and path-trace the rooms and characters
  (`scripts/proof/*.py` run inside it). Blender itself is not shipped or bundled.

## Generated pictures and sounds

Some pictures, textures, voices and sounds in `site/assets/` were generated through
[fal.ai](https://fal.ai), using models including FLUX.2 (images), ElevenLabs v4 TTS (voices) and
sound-effect models. Those outputs are subject to the terms of the respective model providers and
of fal.ai, not only to this repository's MIT licence. Check those terms before reusing them.
