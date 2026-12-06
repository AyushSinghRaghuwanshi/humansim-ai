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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--actor", type=Path, default=Path("experiments/runs/pilot-expanded/expanded-7/actor.json"))
    parser.add_argument("--output", type=Path, default=Path("experiments/hourstown_nutrition_diagnostic.json"))
    args = parser.parse_args()
    actor = ResidentActor(args.actor)
    controllers = [("archived rules", None, False), ("learned", actor, False), ("masked", actor, True)]
    rows = []
    for label, model, masked in controllers:
        town = HoursTown(count=20, horizon=1080, layout=layout_path(LAYOUT, theme="british"))
        town.publish_baselines = model is None
        for seed in SEEDS:
            measured = play(town, seed, model, masked, measure_night_presence=True)
            row = {"controller": label, "seed": seed, **{metric: measured[metric] for metric in METRICS}}
            rows.append(row)
            print(json.dumps(row), flush=True)
    args.output.write_text(json.dumps({"layout": LAYOUT, "actor": str(args.actor), "rows": rows}, indent=2) + "\n",
                           encoding="utf-8")


if __name__ == "__main__":
    main()
