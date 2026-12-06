"""Paired family policy evaluation on held-out towns (H22–H24)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.social_town import FamilyTown
from evaluation.evaluate_v2 import paired
from simulation.social import FEATURES4
from training.curriculum import layout_path

LAYOUTS = (42, 77)
SEEDS = range(10201, 10211)


def play(town, seed, actor=None, masked=False):
    rng = np.random.default_rng(seed * 7919)
    observations, _ = town.reset(seed=seed, options={"hour": 6})
    agents = town.possible_agents
    while town.agents:
        if actor is None:
            actions = town.teacher
        else:
            rows = np.stack([observations[a] for a in agents])
            if masked:
                rows[:, len(FEATURES4):] = 0.5
            probs = actor.probabilities(rows)
            draws = rng.random(len(agents))
            picks = np.minimum((np.cumsum(probs, axis=1) < draws[:, None]).sum(axis=1), probs.shape[1] - 1)
            actions = dict(zip(agents, picks.tolist(), strict=True))
        observations, *_ = town.step(actions)
    final = town.metrics()
    children = town.world.family_decisions.family.children
    return {
        "school_pickups": sum(r["school_pickups"] for r in final),
        "partner_minutes": float(np.mean([r["partner_minutes"] for r in final])),
        "children": len(children),
        "child_wellbeing": float(np.mean([c.wellbeing for c in children])) if children else None,
        "hunger": float(np.mean([r["hunger"] for r in final])),
        "social_reward": float(np.mean([r["objective: social"] for r in final])),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, default=Path("experiments/runs/family/seed-7"))
    parser.add_argument("--output", type=Path, default=Path("experiments/family_policy_evaluation.json"))
    parser.add_argument("--matched-starts", type=Path, help="Evaluate scratch-7 and warm-7 under the same needs-only reward")
    args = parser.parse_args()
    matched = args.matched_starts is not None
    if matched:
        root = args.matched_starts
        scratch = ResidentActor(root / "scratch-7/actor.json")
        warm = ResidentActor(root / "warm-7/actor.json")
        controllers = {"scratch": (scratch, False), "imitation start": (warm, False)}
    else:
        controllers = {
            "teacher": (None, False),
            "imitation": (ResidentActor(args.run / "imitation.json"), False),
            "mappo": (ResidentActor(args.run / "actor.json"), False),
            "masked": (ResidentActor(args.run / "actor.json"), True),
        }
    towns = {layout: FamilyTown(count=20, horizon=3 * 360, layout=layout_path(layout), needs_reward=matched,
                               publish_baselines=not matched, plans=not matched) for layout in LAYOUTS}
    rows = []
    for seed in SEEDS:
        for layout, town in towns.items():
            for label, (actor, masked) in controllers.items():
                rows.append({"seed": seed, "layout": layout, "controller": label, **play(town, seed, actor, masked)})
        print(f"Held-out seed {seed} complete", flush=True)
    rng = np.random.default_rng(2026)

    def compare(left, right, metric):
        samples = {label: [] for label in (left, right)}
        for seed in SEEDS:
            means = {}
            for label in samples:
                values = [r[metric] for r in rows if r["seed"] == seed and r["controller"] == label and r[metric] is not None]
                if values:
                    means[label] = float(np.mean(values))
            if len(means) == 2:
                for label in samples:
                    samples[label].append(means[label])
        count = len(samples[left])
        return paired(np.asarray(samples[left]), np.asarray(samples[right]), rng) if count >= 3 else {"episodes": count}

    tests = {
        "H22 mappo vs teacher school pickups": compare("mappo", "teacher", "school_pickups"),
        "H23 mappo vs masked partner minutes": compare("mappo", "masked", "partner_minutes"),
        "H24 mappo vs masked child wellbeing": compare("mappo", "masked", "child_wellbeing"),
    } if not matched else {
        metric: compare("scratch", "imitation start", metric)
        for metric in ("school_pickups", "partner_minutes", "child_wellbeing", "hunger", "social_reward")
    }
    output = args.output
    if matched and output == Path("experiments/family_policy_evaluation.json"):
        output = output.with_name("family_start_comparison.json")
    output.write_text(json.dumps({"layouts": LAYOUTS, "seeds": list(SEEDS), "tests": tests, "rows": rows}, indent=2) + "\n",
                           encoding="utf-8")
    print(json.dumps(tests, indent=2))


if __name__ == "__main__":
    main()
