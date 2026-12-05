#!/usr/bin/env bash
# Round-2 study: memory ablation and mixed team reward, three seeds each, run in parallel on CPU.
# Usage from the repository root: bash scripts/train_v2.sh [steps]
set -euo pipefail
STEPS=${1:-262144}
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/v2
mkdir -p "$OUT"
for seed in 7 21 43; do
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --seed "$seed" --variant conditioned --run-dir "$OUT" > "$OUT/log-conditioned-$seed.txt" 2>&1 &
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --seed "$seed" --variant no-memory --run-dir "$OUT" > "$OUT/log-no-memory-$seed.txt" 2>&1 &
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --seed "$seed" --variant conditioned --team-weight 0.5 --run-dir "$OUT" > "$OUT/log-team-$seed.txt" 2>&1 &
done
wait
cat "$OUT"/*/training.json
