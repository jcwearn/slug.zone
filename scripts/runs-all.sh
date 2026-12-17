#!/bin/sh
# Plays 200 runs of each of two players, in four processes, into $1 (a folder).
# Usage: sh scripts/runs-all.sh <out-dir> [explore|bot ...]
out=$1; shift
mkdir -p "$out"
players=${*:-"explore bot"}
for p in $players; do
  node scripts/runs.mjs --player $p --from 1 --to 100 > "$out/$p-a.jsonl" &
  node scripts/runs.mjs --player $p --from 101 --to 200 > "$out/$p-b.jsonl" &
done
wait
