#!/bin/zsh
# Step 29 of the proof (QUEUE item 16), phase 1: a look reference for the film finish and the true-black dark
# spaces, graded with ImageMagick from a current capture of the room. A mock only: the real thing is the GL post
# pass in proof/main.js (POST_FRAG) and the hall's path-traced plates (docs/proof/atmosphere/PLAN.md).
#
#   zsh scripts/proof/29-atmos-mock.sh [capture.png]
#
# Steps, in the order the shader will do them:
#   1. exposure down 0.4 stop (in linear light)
#   2. the hall (right of the partition) to near black: the plates will have its pendant off; here it is taken
#      down to 10 % with a 40 px soft edge
#   3. a toe: everything under about 4 % goes to true black, the darks below 20 % are pressed down
#   4. the edges: a blurred copy (sigma 3 px) mixed in from 45 % of the way out, and a vignette to 55 % at the corners
#   5. a breath of colour fringe at the edges (red out 0.12 %, blue in 0.12 %)
#   6. grain: two noise layers (1.6 px clumps and fine), strongest in the mid-tones
# Out: docs/proof/atmosphere/finish-mock-full.png (the mock), finish-mock.png (now | mock, half size, labelled)
set -e
cd "$(dirname "$0")/../.."
SRC=${1:-docs/proof/tv-signs/page/desk-22.png}
OUT=docs/proof/atmosphere
T=${MOCK_TMP:-${TMPDIR:-/tmp}/atmos-mock}
mkdir -p $T
mkdir -p $OUT
W=$(magick identify -format %w "$SRC"); H=$(magick identify -format %h "$SRC")
# the hall: right of the partition, in this capture's pixels (2880 x 1800: x from 2690, y 160 to 1640)
HX=$(( W * 2690 / 2880 )); HY0=$(( H * 160 / 1800 )); HY1=$(( H * 1640 / 1800 ))

# 1. exposure, in linear light
magick "$SRC" -colorspace RGB -evaluate multiply 0.758 -colorspace sRGB $T/a.png
# 2. the hall's mask (white = hall), soft edge; the hall taken down to 28 % (in sRGB: about 7 % of its light)
# (no -draw: in ImageMagick 7.1.2-27 a drawn rectangle fills far more than itself; a white block is laid on instead)
magick -size ${W}x${H} xc:black \( -size $((W - HX))x$((HY1 - HY0)) xc:white \) -geometry +${HX}+${HY0} -composite -blur 0x14 $T/hall.png
magick $T/a.png $T/hall.png -fx "u[0]*(1-0.72*u[1])" $T/b.png
# 3. the toe: 0..4 % to black, then a gentle curve that presses the darks
magick $T/b.png -level 4%,100%,0.85 $T/c.png
# 4. edge softness (a blurred copy mixed in from 45 % of the way out) and a vignette to 55 % at the corners
magick -size ${W}x${H} radial-gradient:white-black -negate -level 45%,100% $T/edge.png
magick $T/c.png -blur 0x3 $T/cb.png
magick $T/c.png $T/cb.png $T/edge.png -fx "u[0]*(1-u[2])+u[1]*u[2]" $T/d.png
magick -size ${W}x${H} radial-gradient:white-black -level 0%,85% +level 55%,100% $T/vig.png
magick $T/d.png $T/vig.png -compose multiply -composite $T/e.png
# 5. colour fringe toward the edges
magick $T/e.png -alpha off -colorspace sRGB -type TrueColor -channel RGB -separate +channel $T/ch_%d.png
magick $T/ch_0.png -distort SRT "$((W/2)),$((H/2)) 1.0012 0" $T/ch_0s.png
magick $T/ch_2.png -distort SRT "$((W/2)),$((H/2)) 0.9988 0" $T/ch_2s.png
magick $T/ch_0s.png $T/ch_1.png $T/ch_2s.png -combine -colorspace sRGB $T/f.png
# 6. grain: mid-grey noise, clumped and fine, overlaid (overlay is strongest in the mid-tones, as film's is)
magick -size $((W*10/16))x$((H*10/16)) xc:gray50 -seed 29 -attenuate 0.6 +noise Gaussian -colorspace gray -resize ${W}x${H}! $T/g1.png
magick -size ${W}x${H} xc:gray50 -seed 31 -attenuate 0.6 +noise Gaussian -colorspace gray $T/g2.png
magick $T/g1.png $T/g2.png -compose blend -define compose:args=60 -composite -level 30%,70% +level 42%,58% $T/grain.png
magick $T/f.png $T/grain.png -compose overlay -composite -type TrueColor $OUT/finish-mock-full.png

# now | mock, half size, labelled
magick \( "$SRC" -resize 50% -gravity north -background '#111' -splice 0x44 -font /System/Library/Fonts/Supplemental/Arial.ttf -fill '#ddd' -pointsize 28 -annotate +0+8 'now (v31 capture)' \) \
       \( $OUT/finish-mock-full.png -resize 50% -gravity north -background '#111' -splice 0x44 -font /System/Library/Fonts/Supplemental/Arial.ttf -fill '#ddd' -pointsize 28 -annotate +0+8 'mock: film finish + true-black dark spaces' \) \
       +append +repage $OUT/finish-mock.png
echo "wrote $OUT/finish-mock.png and $OUT/finish-mock-full.png"
