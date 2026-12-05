#!/usr/bin/env bash
# Round 4: behaviour-clone the rules, then PPO with reward revision 8. Shared vs personality rewards, 3 seeds each.
set -euo pipefail
STEPS=${1:-262144}
IMITATE=${2:-131072}
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/v4
mkdir -p "$OUT"
for seed in 7 21 43; do
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --imitate "$IMITATE" --seed "$seed" --run-dir "$OUT" > "$OUT/log-shared-$seed.txt" 2>&1 &
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --imitate "$IMITATE" --seed "$seed" --personal-rewards --run-dir "$OUT" > "$OUT/log-personal-$seed.txt" 2>&1 &
done
wait
