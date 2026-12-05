#!/usr/bin/env bash
# Round 5: day plans (schema 3, reward revision 9). Behaviour-clone the plan-aware rules, then
# PPO with personality rewards, three seeds.
set -euo pipefail
STEPS=${1:-262144}
IMITATE=${2:-131072}
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/v5
mkdir -p "$OUT"
for seed in 7 21 43; do
  "$PY" -m training.train_residents --profile laptop --steps "$STEPS" --imitate "$IMITATE" --seed "$seed" --personal-rewards --plans --run-dir "$OUT" > "$OUT/log-plans-$seed.txt" 2>&1 &
done
wait
