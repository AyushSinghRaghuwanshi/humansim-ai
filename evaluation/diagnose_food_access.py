"""Measure nutrition over complete days in the original British town."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from agents.resident_actor import ResidentActor
from environments.social_town import HoursTown
from evaluation.evaluate_family import play
from training.curriculum import layout_path

SEEDS = (10201, 10203, 10205)
LAYOUT = 42
METRICS = ("end_hunger", "end_health", "parents_home_at_night", "school_pickups", "child_alone_hours",
           "partner_minutes", "hunger_episode_mean", "time_hunger_above_0_9", "meals_per_resident_day")
OVERNIGHT_SEEDS = (7, 11, 13)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--actor", type=Path, default=Path("experiments/runs/pilot-expanded/expanded-7/actor.json"))
    source.add_argument("--overnight", type=Path, help="Read the three completed overnight actor exports")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    controllers = [("archived rules", None, False)]
    if args.overnight:
        for seed in OVERNIGHT_SEEDS:
            actor = ResidentActor(args.overnight / f"seed-{seed}" / f"expanded-{seed}" / "actor.json")
            controllers.append((f"overnight seed {seed}", actor, False))
        metrics = (*METRICS, "parents_home_share", "meal_arrivals_per_resident_day")
        input_details = {"training_seeds": OVERNIGHT_SEEDS}
    else:
        actor = ResidentActor(args.actor)
        controllers.extend([("learned", actor, False), ("masked", actor, True)])
        metrics = METRICS
        input_details = {"actor": str(args.actor)}
    rows = []
    for label, model, masked in controllers:
        town = HoursTown(count=20, horizon=1080, layout=layout_path(LAYOUT, theme="british"))
        town.publish_baselines = model is None
        for seed in SEEDS:
            measured = play(town, seed, model, masked, measure_night_presence=True)
            row = {"controller": label, "seed": seed, **{metric: measured[metric] for metric in metrics}}
            rows.append(row)
            print(json.dumps(row), flush=True)
    default_output = "overnight_nutrition_diagnostic.json" if args.overnight else "hourstown_nutrition_diagnostic.json"
    output = args.output or Path("experiments") / default_output
    output.write_text(json.dumps({"layout": LAYOUT, **input_details, "rows": rows}, indent=2) + "\n",
                      encoding="utf-8")


if __name__ == "__main__":
    main()
