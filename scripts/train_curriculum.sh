#!/usr/bin/env bash
# Round 7: curriculum vs randomised (domain randomisation) training, 3 seeds each. The "fixed"
# condition is the round 6 MAPPO actors (experiments/runs/mappo/central-*).
set -euo pipefail
STEPS=${1:-262144}
PY=${PYTHON:-.venv/Scripts/python}
OUT=experiments/runs/curriculum
mkdir -p "$OUT"
"$PY" -c "from training.curriculum import TRAIN_LAYOUTS, layout_path; [layout_path(s) for s in TRAIN_LAYOUTS]"
for seed in 7 21 43; do
  for schedule in curriculum randomised; do
    "$PY" -m training.curriculum --schedule "$schedule" --seed "$seed" --steps "$STEPS" > "$OUT/log-$schedule-$seed.txt" 2>&1 &
  done
done
wait
