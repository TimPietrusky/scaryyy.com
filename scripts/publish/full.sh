#!/bin/zsh
# Snapshot, two-browser load checks, logged play-through at both sizes, upload plan.   zsh full.sh <name>
S=/private/tmp/claude-501/-Users-nerddisco--t3-projects-scaryscarygame/6c581372-2a74-4393-8bd2-d1c13907e428/scratchpad
P=/Users/nerddisco/.t3/projects/scaryscarygame
N=$1
zsh $S/pub/run.sh $N ${2:-} 2>&1 | grep -v "^errors \[\"console \(Connecting\|Refused to connect\)" | grep -v "^needed\|^published but" | cut -c1-200
CSP="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; media-src 'self' data: blob:; font-src 'none'"
: > $S/pub/$N.c.log
node $S/rel/serve-log.mjs $S/pub/$N 4351 $S/pub/$N.c.log "$CSP" & C=$!
sleep 1; cd $P
echo "--- play 1440x900"; node scripts/pub-play.mjs http://127.0.0.1:4351/ $S/pub/$N-play 1440 900 2>&1 | cut -c1-230
echo "--- play 390x844"; node scripts/pub-play.mjs http://127.0.0.1:4351/ $S/pub/$N-phone 390 844 2>&1 | grep -v '^\(walked\|lamp later\|cancelled\) ' | cut -c1-200
kill $C
python3 $S/pub/prep.py $S/pub/$N $S/pub/$N.a.log $S/pub/$N.b.log $S/pub/$N.c.log -- $S/proof-replica $S/artifact-proof/scary-game-room-proof.html > $S/pub/$N.plan.txt
head -1 $S/pub/$N.plan.txt; sed -n 3p $S/pub/$N.plan.txt; echo "404s: $(cat $S/pub/$N.a.log $S/pub/$N.b.log $S/pub/$N.c.log | grep -c '^404')"
cd $S/pub
ffmpeg -v error -y -i $N-play-0-begin.png -i $N-play-1-begun.png -i $N-play-1c-count.png -i $N-play-3-walked.png -i $N-play-7-lamp-cut.png -i $N-play-9-again.png -filter_complex "[0][1][2]hstack=3[a];[3][4][5]hstack=3[b];[a][b]vstack,scale=2400:-1" $N-sheet.jpg
ffmpeg -v error -y -i $N-phone-0-begin.png -i $N-phone-1-begun.png -i $N-phone-1c-count.png -i $N-phone-3-walked.png -i $N-phone-5-scare.png -i $N-phone-9-again.png -filter_complex "hstack=6,scale=2400:-1" $N-phone-sheet.jpg
