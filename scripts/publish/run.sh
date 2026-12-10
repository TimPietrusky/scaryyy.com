#!/bin/zsh
# Snapshot proof/, serve it under both locked-down policies, check it headless in Chrome and WebKit at laptop
# and phone size, and say what a publish would upload.   zsh run.sh <name>
set -u
S=/private/tmp/claude-501/-Users-nerddisco--t3-projects-scaryscarygame/6c581372-2a74-4393-8bd2-d1c13907e428/scratchpad
P=/Users/nerddisco/.t3/projects/scaryscarygame
N=$1; SNAP=$S/pub/$N; mkdir -p $SNAP; [[ "${2:-}" == keep ]] || rsync -a --delete $P/proof/ $SNAP/
: > $S/pub/$N.a.log; : > $S/pub/$N.b.log
BASE="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'none'"
node $S/rel/serve-log.mjs $SNAP 4321 $S/pub/$N.a.log "$BASE; connect-src 'none'" & A=$!
node $S/rel/serve-log.mjs $SNAP 4322 $S/pub/$N.b.log "$BASE; connect-src 'self'" & B=$!
sleep 1
cd $P
node scripts/pub-check.mjs http://127.0.0.1:4321/ $S/pub/$N-cw chrome 1440 900 2>&1 | grep -v "connect-src\|Fetch API cannot load" | cut -c1-900
node scripts/pub-check.mjs http://127.0.0.1:4321/ $S/pub/$N-cp chrome 390 844 2>&1 | cut -c1-400
node scripts/pub-check.mjs http://127.0.0.1:4321/ $S/pub/$N-ww webkit 1440 900 2>&1 | cut -c1-400
node scripts/pub-check.mjs http://127.0.0.1:4321/ $S/pub/$N-wp webkit 390 844 2>&1 | cut -c1-400
node scripts/pub-check.mjs http://127.0.0.1:4322/ $S/pub/$N-sw chrome 1440 900 2>&1 | cut -c1-400
node scripts/pub-check.mjs "http://127.0.0.1:4322/?set=half" $S/pub/$N-sh chrome 1440 900 2>&1 | cut -c1-400
kill $A $B
python3 $S/pub/prep.py $SNAP $S/pub/$N.a.log $S/pub/$N.b.log -- $S/proof-replica $S/artifact-proof/scary-game-room-proof.html > $S/pub/$N.plan.txt
head -2 $S/pub/$N.plan.txt | cut -c1-1500
grep -h "^404" $S/pub/$N.a.log $S/pub/$N.b.log | sort | uniq -c
