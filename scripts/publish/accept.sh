#!/bin/zsh
# After a publish: record the snapshot as what is published, and copy it to proof-checked/ for local viewing.
S=/private/tmp/claude-501/-Users-nerddisco--t3-projects-scaryscarygame/6c581372-2a74-4393-8bd2-d1c13907e428/scratchpad
P=/Users/nerddisco/.t3/projects/scaryscarygame
N=$1
python3 $S/pub/prep.py $S/pub/$N $S/pub/$N.a.log $S/pub/$N.b.log $S/pub/$N.c.log -- $S/proof-replica $S/artifact-proof/scary-game-room-proof.html apply | tail -1
mkdir -p $P/proof-checked && rsync -a $S/pub/$N/ $P/proof-checked/ && echo "proof-checked updated from $N"
