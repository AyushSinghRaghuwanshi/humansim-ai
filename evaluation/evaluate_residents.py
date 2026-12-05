"""Evaluate the exported research checkpoints on common episodes and a held-out city."""

from __future__ import annotations

import argparse
import json
import tempfile
import time
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO

from environments.resident_town import ResidentTown
from simulation.city import CityConfig, generate_city
from training.train_residents import GROUPS, mask_for

SEEDS = (7, 21, 43)
EVALUATION_SEEDS = (701, 2101, 4301)


def evaluate(town, model, mask, seed, hour):
    torch.manual_seed(seed)
    observations, _ = town.reset(seed=seed, options={"hour": hour})
    agents = town.possible_agents
    options = town.schema["actions"]
    danger_index = town.schema["features"].index("local danger")
    counts = np.zeros(len(options), dtype=np.int64)
    repeated, longest, exposed, avoided = 0, 0, 0, 0
    previous = np.full(len(agents), -1)
    streak = np.zeros(len(agents), dtype=np.int64)
    decision_time = 0.0

    while town.agents:
        rows = np.stack([observations[a] for a in agents])
        rows[:, list(mask)] = 0.5
        start = time.perf_counter()
        if model is None:
            actions = np.asarray([town.rules[a] for a in agents])
        else:
            actions, _ = model.predict(rows, deterministic=False)
        decision_time += time.perf_counter() - start
        same = actions == previous
        repeated += int(same.sum())
        streak = np.where(same, streak + 1, 1)
        longest = max(longest, int(streak.max()))
        previous = actions
        under_threat = rows[:, danger_index] > 0.4
        exposed += int(under_threat.sum())
        avoided += int((under_threat & (actions == options.index("Avoid"))).sum())
        counts += np.bincount(actions, minlength=len(options))
        observations, *_ = town.step(dict(zip(agents, actions, strict=True)))

    final = town.metrics()
    summary = {field: float(np.mean([resident[field] for resident in final])) for field in final[0]}
    proportions = counts[counts > 0] / counts.sum()
    summary.update({
        "action_entropy": float(-(proportions * np.log(proportions)).sum() / np.log(len(options))),
        "repeat_rate": repeated / int(counts.sum()), "longest_run": longest,
        "goals_per_100m": summary["goals"] / max(summary["metres"], 1) * 100,
        "decision_ms_batch": decision_time * 1000 / town.horizon,
        "threat_exposures": exposed, "avoid_under_threat": avoided / max(exposed, 1),
        "action_mix": dict(zip(options, (counts / counts.sum()).tolist(), strict=True)),
    })
    return summary


def suite(run_dir, unseen):
    rows = []
    for layout_name, layout in [("seed-7", None), ("held-out-42", unseen)]:
        town = ResidentTown(count=12, horizon=360, layout=layout)
        try:
            for train_seed, eval_seed in zip(SEEDS, EVALUATION_SEEDS, strict=True):
                jobs = [("rules", None, ())]
                for variant in ("basic", "conditioned"):
                    path = run_dir / f"{variant}-{train_seed}" / "checkpoint.zip"
                    model = PPO.load(path, device="cpu")
                    mask = mask_for(variant)
                    jobs.append((variant, model, mask))
                    if variant == "conditioned":
                        jobs.extend((f"no-{name}", model, indices) for name, indices in GROUPS.items())
                for label, model, mask in jobs:
                    hour = 6 if eval_seed % 3 != 2 else 17.5
                    metrics = evaluate(town, model, mask, eval_seed, hour)
                    rows.append({"layout": layout_name, "controller": label, "training_seed": train_seed if model else None,
                                 "evaluation_seed": eval_seed, "hour": hour, **metrics})
        finally:
            town.close()
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=Path, default=Path("experiments/runs/final"))
    parser.add_argument("--output", type=Path, default=Path("experiments/resident_evaluation.json"))
    args = parser.parse_args()
    torch.set_num_threads(1)
    start = time.perf_counter()
    with tempfile.TemporaryDirectory() as temporary:
        unseen = Path(temporary) / "city42.json"
        unseen.write_text(generate_city(CityConfig(seed=42)).model_dump_json(), encoding="utf-8")
        rows = suite(args.runs, unseen)
    duration = time.perf_counter() - start
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"seconds": round(duration, 2), "residents_per_episode": 12,
                                      "decision_steps_per_episode": 360, "episodes": rows}, indent=2) + "\n",
                           encoding="utf-8")
    for layout in ("seed-7", "held-out-42"):
        for name in dict.fromkeys(row["controller"] for row in rows):
            batch = [r for r in rows if r["layout"] == layout and r["controller"] == name]
            print(layout, name, {k: round(float(np.mean([row[k] for row in batch])), 3)
                                 for k in ("reward", "goals", "health", "social", "assists", "action_entropy", "decision_ms_batch")})


if __name__ == "__main__":
    main()
