"""Evaluate target selection on held-out British towns with paired context ablation."""

from __future__ import annotations

import argparse
import json
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.social_town import ChoiceTown
from evaluation.evaluate_family import LAYOUTS, SEEDS, play
from evaluation.evaluate_v2 import paired

TRAINING_SEEDS = (7, 21, 43)
METRICS = ("school_pickups", "child_wellbeing_mean", "child_alone_hours", "partner_minutes", "hunger", "children")


def evaluate_seed(job):
    seed, layouts, checkpoints = job
    actors = {training_seed: ResidentActor(path) for training_seed, path in checkpoints.items()}
    rows = []
    for layout, path in layouts.items():
        town = ChoiceTown(count=20, horizon=720, layout=path)
        for training_seed, actor in actors.items():
            for masked in (False, True):
                metrics = play(town, seed, actor, mask_target_context=masked)
                rows.append({"seed": seed, "layout": layout, "training_seed": training_seed,
                             "controller": "masked context" if masked else "learned", **metrics})
    return rows


def main():
    from training.curriculum import layout_path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=Path, default=Path("experiments/runs/choices"))
    parser.add_argument("--output", type=Path, default=Path("experiments/resident_choice_evaluation.json"))
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()
    checkpoints = {seed: args.runs / f"choices-{seed}/actor.json" for seed in TRAINING_SEEDS}
    training_decisions = {seed: ResidentActor(path).steps for seed, path in checkpoints.items()}
    layouts = {layout: layout_path(layout, theme="british") for layout in LAYOUTS}
    jobs = [(seed, layouts, checkpoints) for seed in SEEDS]
    rows = []
    with Pool(args.workers) as pool:
        for seed, batch in zip(SEEDS, pool.imap(evaluate_seed, jobs), strict=True):
            rows.extend(batch)
            print(f"Held-out seed {seed} complete", flush=True)

    rng = np.random.default_rng(2026)
    comparisons = {}
    for metric in METRICS:
        left, right = [], []
        for seed in SEEDS:
            groups = [[row[metric] for row in rows if row["seed"] == seed and row["controller"] == label
                       and row[metric] is not None] for label in ("learned", "masked context")]
            if all(groups):
                left.append(float(np.mean(groups[0])))
                right.append(float(np.mean(groups[1])))
        report = paired(np.asarray(left), np.asarray(right), rng) if len(left) >= 3 else {"episodes": len(left)}
        if left:
            report.update(learned_mean=float(np.mean(left)), masked_mean=float(np.mean(right)))
        comparisons[metric] = report
    args.output.write_text(json.dumps({"layouts": LAYOUTS, "held_out_seeds": list(SEEDS),
                                       "training_decisions": training_decisions, "tests": comparisons, "rows": rows},
                                      indent=2) + "\n", encoding="utf-8")
    print(json.dumps(comparisons, indent=2))


if __name__ == "__main__":
    main()
