#!/usr/bin/env bash
# Round 8: cooperative society. Imitation first (plain and class-balanced), then three PPO reward
# schemes from the balanced imitation actor, 3 seeds each. CPU only.
set -euo pipefail
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/v8
STEPS=${1:-262144}
mkdir -p "$OUT"
for seed in 7 21 43; do
  "$PY" -m training.train_social --condition bc --seed "$seed" > "$OUT/log-bc-$seed.txt" 2>&1 &
done
wait
for seed in 7 21 43; do
  "$PY" -m training.train_social --condition bc-plain --seed "$seed" > "$OUT/log-bc-plain-$seed.txt" 2>&1 &
  for condition in individual team moo; do
    "$PY" -m training.train_social --condition "$condition" --seed "$seed" --steps "$STEPS" > "$OUT/log-$condition-$seed.txt" 2>&1 &
  done
done
wait
