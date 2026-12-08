"""Compare learned community actions and explicit-target controls in persistent towns."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.social_town import CommunityTown
from evaluation.evaluate_family import NutritionMetrics
from evaluation.evaluate_multiday import DAY, graph, snapshot
from evaluation.evaluate_v2 import paired

TRAINING_SEEDS = (7, 11, 13)
EPISODE_SEEDS = tuple(range(12101, 12109))
METRICS = ("friend_edges", "reciprocity", "clustering", "communities", "isolated", "persistent_edges",
           "repeat_attendees", "hunger_episode_mean")


def play(town, actor, seed):
    rng = np.random.default_rng(seed)
    observations, _ = town.reset(seed=seed, options={"hour": 6})
    agent_ids = town.possible_agents
    world = town.world
    nutrition = NutritionMetrics(world)
    attended, edges, daily = {}, None, []
    log_offset = 0
    while town.agents:
        rows = np.stack([observations[agent] for agent in agent_ids])
        probabilities = actor.probabilities(rows, town.action_masks()[:, :actor.actions])
        cumulative = np.cumsum(probabilities, axis=1, dtype=np.float64)
        draws = rng.random(len(agent_ids)) * cumulative[:, -1]
        actions = (cumulative <= draws[:, None]).sum(axis=1)
        observations, *_ = town.step(dict(zip(agent_ids, actions.tolist(), strict=True)))
        nutrition.observe()
        for event in world.log[log_offset:]:
            if event["kind"] == "meetup attended":
                key = event["guest"], event["venue"]
                attended.setdefault(key, set()).add((town.elapsed - 1) // DAY)
        log_offset = len(world.log)
        if town.elapsed % DAY == 0:
            current = graph(world)
            day = snapshot(world, current, edges)
            day["persistent_edges"] = len(set(current.edges()) & edges) if edges is not None else 0
            if not np.isfinite(day["stability_jaccard"]):
                day["stability_jaccard"] = None
            daily.append(day)
            edges = set(current.edges())
    return {"daily": daily,
            "final": {**daily[-1], **nutrition.results(),
                      "repeat_attendees": len({guest for (guest, _), days in attended.items() if len(days) > 1})}}


def main():
    from training.curriculum import layout_path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=Path, required=True, help="Directory containing communities-SEED and choices-SEED")
    parser.add_argument("--coventry", type=Path, help="Optionally include the held-out Coventry layout")
    parser.add_argument("--output", type=Path, default=Path("experiments/community_evaluation.json"))
    args = parser.parse_args()
    layouts = {str(seed): layout_path(seed, theme="british") for seed in (42, 77)}
    if args.coventry:
        layouts["Coventry"] = args.coventry
    towns = {label: CommunityTown(count=20, horizon=7 * DAY, layout=path) for label, path in layouts.items()}
    controllers = ("communities", "choices")
    rows = []
    for label in controllers:
        for training_seed in TRAINING_SEEDS:
            actor = ResidentActor(args.runs / f"{label}-{training_seed}/actor.json")
            if actor.version != {"communities": 8, "choices": 7}[label]:
                raise ValueError(f"Wrong actor schema for {label} seed {training_seed}")
            for layout, town in towns.items():
                for seed in EPISODE_SEEDS:
                    rows.append({"controller": label, "training_seed": training_seed, "layout": layout, "seed": seed,
                                 **play(town, actor, seed)})
                    print(f"{label}, training seed {training_seed}, layout {layout}, episode {seed}", flush=True)
    rng = np.random.default_rng(2026)
    comparisons = {}
    for layout_group, names in [("generated", ("42", "77")), ("Coventry", ("Coventry",))]:
        if not all(name in layouts for name in names):
            continue
        comparisons[layout_group] = {}
        for metric in METRICS:
            left, right = [np.asarray([np.mean([r["final"][metric] for r in rows if r["controller"] == label
                                              and r["layout"] in names and r["seed"] == seed])
                                       for seed in EPISODE_SEEDS]) for label in controllers]
            comparisons[layout_group][metric] = paired(left, right, rng)
    args.output.write_text(json.dumps({"rows": rows, "tests": comparisons}, indent=2, allow_nan=False) + "\n",
                           encoding="utf-8")


if __name__ == "__main__":
    main()
