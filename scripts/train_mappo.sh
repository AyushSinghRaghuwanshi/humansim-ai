#!/usr/bin/env bash
# Round 6: MAPPO (centralised critic) vs IPPO (local critic), same actor warm start, 3 seeds each.
set -euo pipefail
STEPS=${1:-262144}
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/mappo
mkdir -p "$OUT"
for seed in 7 21 43; do
  for critic in central local; do
    "$PY" -m training.mappo --critic "$critic" --seed "$seed" --steps "$STEPS" --run-dir "$OUT" > "$OUT/log-$critic-$seed.txt" 2>&1 &
  done
done
wait
