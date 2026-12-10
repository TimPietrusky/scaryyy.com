#!/usr/bin/env bash
# Step 27 of the proof, part 6: the intro's render as one bundle for a rented Linux GPU (no Blender is run here).
#
#   bash scripts/proof/27-intro-bundle.sh            -> assets-src/proof/intro/cloud/intro-render.tar.gz
#
# The bundle is the project's own tree, cut down to what 27-intro.py reads (so every path in the scripts holds):
# people.blend, the scripts, the manifest and motion, the television's sheet and clock, the pictures people.blend
# names outside itself (two of them in the MPFB add-on's folder, under ext/mpfb/), and run.sh and README.md beside
# them. On the card: `bash run.sh [frames]` (see README.md). It renders into
# scaryscarygame/assets-src/proof/intro/exr/ and packs those EXRs as exr.tar for the way back.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/assets-src/proof/intro/cloud"
STAGE="$OUT/stage"
P="$STAGE/scaryscarygame"
MPFB="$HOME/Library/Application Support/Blender/5.2/extensions/.user/blender_org/mpfb/data"

if [ -e "$STAGE" ]; then
  echo "bundle: $STAGE is there already; move it away first" >&2
  exit 1
fi
mkdir -p "$P/scripts/proof" "$P/assets-src/proof/export" "$P/assets-src/proof/intro/exr" "$P/assets-src/proof/film" \
  "$P/public/people" "$P/ext/mpfb/eyes/materials" "$P/ext/mpfb/skins/young_asian_female"

cp "$ROOT"/scripts/proof/*.py "$P/scripts/proof/"
cp "$ROOT/assets-src/proof/people.blend" "$ROOT/assets-src/proof/jo_parts.png" "$ROOT/assets-src/proof/ghost_parts.png" "$P/assets-src/proof/"
cp "$ROOT/assets-src/proof/export/manifest.json" "$ROOT/assets-src/proof/export/motion.json" "$P/assets-src/proof/export/"
cp "$ROOT/assets-src/proof/film/"* "$P/assets-src/proof/film/"
cp "$ROOT/assets-src/proof/intro/tv.json" "$ROOT/assets-src/proof/intro/show_full.png" "$ROOT/assets-src/proof/intro/grade.json" "$P/assets-src/proof/intro/"
cp -R "$ROOT/public/people/jo" "$ROOT/public/people/ghost" "$P/public/people/"
cp "$MPFB/eyes/materials/brown_eye.png" "$P/ext/mpfb/eyes/materials/"
cp "$MPFB/skins/young_asian_female/young_lightskinned_female_diffuse3.png" "$P/ext/mpfb/skins/young_asian_female/"

cat > "$STAGE/run.sh" <<'RUN'
#!/usr/bin/env bash
# The intro's frames on this machine's card. bash run.sh [frames=0-239] [samples=96]
set -euo pipefail
cd "$(dirname "$0")"
FRAMES="${1:-0-239}"
SAMPLES="${2:-96}"
BL=blender-5.2.1-linux-x64
if [ ! -x "$BL/blender" ]; then
  if command -v apt-get >/dev/null; then
    (apt-get update -qq && apt-get install -y -qq xz-utils libxi6 libxxf86vm1 libxfixes3 libxrender1 libgl1 libegl1 libxkbcommon0 libsm6 libice6 >/dev/null) || echo "run: apt-get could not add Blender's libraries; going on" >&2
  fi
  curl -fsSL -o "$BL.tar.xz" "https://download.blender.org/release/Blender5.2/$BL.tar.xz"
  tar -xJf "$BL.tar.xz"
fi
"$BL/blender" --version | head -1
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader || true
cd scaryscarygame
start=$(date +%s)
"../$BL/blender" -b assets-src/proof/people.blend -P scripts/proof/27-intro-cloud.py -P scripts/proof/27-intro.py -- render "samples=$SAMPLES" "frames=$FRAMES" 2>&1 | tee "../render-$FRAMES.log" | grep -E "^intro|Traceback|Error" || true
echo "run: $(ls assets-src/proof/intro/exr | wc -l) EXRs in $(( $(date +%s) - start )) s"
# the grade (27-intro-grade.py, today's grade.json) here too: Blender's own OIIO and numpy, no scene
"../$BL/blender" -b --factory-startup -P scripts/proof/27-intro-grade.py -- frames 2>&1 | grep -E "intro grade|Traceback|Error" || true
echo "run: $(ls assets-src/proof/intro/png | wc -l) PNGs graded"
tar -cf "../png-$FRAMES.tar" -C assets-src/proof/intro png render-render.json shots.json
tar -cf "../exr-$FRAMES.tar" -C assets-src/proof/intro exr
ls -l "../png-$FRAMES.tar" "../exr-$FRAMES.tar"
RUN
chmod +x "$STAGE/run.sh"

cat > "$STAGE/README.md" <<'TXT'
# Scary Scary Game: intro render bundle

Renders the intro's 240 frames (1280x720, 96 samples, OIDN, fixed seed 7) with Blender 5.2.1 on one NVIDIA card.
The bundle needs at least 32 GB of system RAM: the scene held 11 GB on the Mac. Card memory: 16 GB or more.

    tar -xzf intro-render.tar.gz && cd intro-render && bash run.sh 0-239

`run.sh` downloads Blender 5.2.1 for Linux (about 400 MB), checks the card, and renders. A picture that cannot be
found, or a missing card, stops it before the first frame. It then grades the frames (27-intro-grade.py, grade.json)
and packs `png-0-239.tar` (graded PNGs) and `exr-0-239.tar` (the linear EXRs, kept for a later re-grade); bring both
back and unpack them into `assets-src/proof/intro/` of the project.

To split the frames over two cards: `bash run.sh 0-119` on one and `bash run.sh 120-239` on the other.
The script skips frames that are already there, so a stopped run picks up where it left off.
TXT

tar -czf "$OUT/intro-render.tar.gz" -C "$OUT" --exclude='.DS_Store' -s '/^stage/intro-render/' stage
ls -l "$OUT/intro-render.tar.gz"
find "$STAGE" -type f | wc -l
du -sh "$STAGE"
