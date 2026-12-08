"""Round 7: curriculum and domain randomisation (section 19 of the brief). H15-H19 in docs/HYPOTHESES_V2.md.

    python -m training.curriculum --schedule curriculum --seed 7
    python -m training.curriculum --schedule randomised --seed 7

Same learner as round 6 (training/mappo.py: centralised critic, team weight 0.5, the round 5
imitation actor as the starting point, 262,144 decisions). Only the episodes differ:

- randomised: every episode draws the full set of variations (stage 7 below);
- curriculum: seven stages, each an equal share of the steps, adding one thing at a time.

Training layouts are the game's town (generator seed 7) and generator seeds 101-105. Seeds 42
and 77 are kept for evaluation, as are populations other than 8, 12 and 16.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch

from environments.resident_town import ResidentTown
from simulation.city import CityConfig, generate_city
from simulation.events import KINDS, Variation
from training.mappo import TEAM_WEIGHT, actor_from_json, collect, critic, export, ppo_update

TRAIN_LAYOUTS = (None, 101, 102, 103, 104, 105)  # None: the game's own town
POPULATIONS = (8, 12, 16)
LAYOUT_DIR = Path("experiments/runs/curriculum/layouts")

# Stage i adds one thing to stage i-1.
STAGES = (
    ("needs", Variation(plans=False, closures=False, random_needs=True), False),
    ("daily goals", Variation(plans=True, closures=False, random_needs=True), False),
    ("social", Variation(plans=True, closures=False, random_needs=True, lonely=True, friendships=True), False),
    ("memory", Variation(plans=True, closures=True, random_needs=True, lonely=True, friendships=True), False),
    ("cooperation", Variation(plans=True, closures=True, random_needs=True, lonely=True, friendships=True,
                              events=("illness",)), False),
    ("unexpected changes", Variation(plans=True, closures=True, random_needs=True, lonely=True, friendships=True,
                                     events=KINDS, shift_jitter=1.0), False),
    ("unseen layouts and sizes", Variation(plans=True, closures=True, random_needs=True, lonely=True, friendships=True,
                                           events=KINDS, shift_jitter=1.0), True),
)


def layout_path(seed: int | None, *, theme: str = "coastal") -> Path | None:
    if seed is None:
        return None
    suffix = "" if theme == "coastal" else f"-{theme}"
    path = LAYOUT_DIR / f"city{seed}{suffix}.json"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(generate_city(CityConfig(seed=seed, theme=theme)).model_dump_json(), encoding="utf-8")
    return path


class TownPool:
    """One ResidentTown per (layout, population, stage), built on first use."""

    def __init__(self):
        self.towns: dict[tuple, ResidentTown] = {}

    def get(self, layout: int | None, count: int, stage: int) -> ResidentTown:
        key = (layout, count, stage)
        if key not in self.towns:
            self.towns[key] = ResidentTown(count=count, horizon=360, layout=layout_path(layout), personal_rewards=True,
                                           team_weight=TEAM_WEIGHT, variation=STAGES[stage][1])
        return self.towns[key]


def stage_at(schedule: str, done: int, total: int) -> int:
    return len(STAGES) - 1 if schedule == "randomised" else min(len(STAGES) - 1, done * len(STAGES) // total)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", choices=("curriculum", "randomised"), required=True)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--steps", type=int, default=262_144, help="resident decisions")
    parser.add_argument("--episodes-per-update", type=int, default=2)
    parser.add_argument("--run-dir", type=Path, default=Path("experiments/runs/curriculum"))
    args = parser.parse_args()
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)
    rng = np.random.default_rng(args.seed)
    warm = Path(f"experiments/runs/v5/conditioned-personal-bc-plans-{args.seed}/actor-bc.json")
    actor = actor_from_json(warm)
    pool = TownPool()
    n_features = len(pool.get(None, 12, 0).schema["features"])
    value = critic(n_features * 3 + 1)
    actor_opt = torch.optim.Adam(actor.parameters(), lr=1e-4)
    critic_opt = torch.optim.Adam(value.parameters(), lr=5e-4)
    run = args.run_dir / f"{args.schedule}-{args.seed}"
    run.mkdir(parents=True, exist_ok=True)
    log, done, update, started = [], 0, 0, time.perf_counter()
    while done < args.steps:
        stage = stage_at(args.schedule, done, args.steps)
        _, _, varied = STAGES[stage]

        def make_town():
            layout = TRAIN_LAYOUTS[int(rng.integers(len(TRAIN_LAYOUTS)))] if varied else None
            count = int(rng.choice(POPULATIONS)) if varied else 12
            return pool.get(layout, count, stage)

        batch, stats = collect(make_town, actor, value, True, rng, args.episodes_per_update)
        done += ppo_update(actor, value, actor_opt, critic_opt, batch, train_actor=update > 0)
        update += 1
        log.append({"update": update, "steps": done, "stage": stage + 1, **{k: round(v, 4) for k, v in stats.items()},
                    "value_loss": round(batch["v_loss"], 4)})
        print(json.dumps(log[-1]), flush=True)
    export(actor, run / "actor.json", True, done, args.seed)
    spec = json.loads((run / "actor.json").read_text(encoding="utf-8"))
    spec["algorithm"] = f"MAPPO, {args.schedule} training"
    (run / "actor.json").write_text(json.dumps(spec) + "\n", encoding="utf-8")
    (run / "training.json").write_text(json.dumps({"schedule": args.schedule, "seed": args.seed, "steps": done,
                                                   "seconds": round(time.perf_counter() - started, 1), "warm_start": str(warm),
                                                   "stages": [name for name, *_ in STAGES], "team_weight": TEAM_WEIGHT,
                                                   "log": log}, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
