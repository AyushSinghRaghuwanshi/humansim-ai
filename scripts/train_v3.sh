#!/usr/bin/env bash
# Round 3c (reward revision 8): shared vs personality-weighted rewards, three seeds each, in parallel on CPU.
set -euo pipefail
STEPS=${1:-262144}
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/v3c
mkdir -p "$OUT"
for seed in 7 21 43; do
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --seed "$seed" --run-dir "$OUT" > "$OUT/log-shared-$seed.txt" 2>&1 &
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --seed "$seed" --personal-rewards --run-dir "$OUT" > "$OUT/log-personal-$seed.txt" 2>&1 &
done
wait
