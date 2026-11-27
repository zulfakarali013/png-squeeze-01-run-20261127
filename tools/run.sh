#!/bin/bash
# Run main.ts on the practice set and score it. usage: tools/run.sh <tag>
cd "$(dirname "$0")/.."
K=$(realpath ../kit/png-squeeze-01-run-20261127-kit)
O=../out/${1:-run}
rm -rf "$O" && mkdir -p "$O"
s=$(date +%s.%N)
MAKEFUN_INPUT_DIR=$K/practice/input MAKEFUN_OUTPUT_DIR=$O node main.ts
e=$(date +%s.%N)
python3 -c "print(\"wall\", round($e-$s,1))"
node tools/score.mjs "$K" "$O"
