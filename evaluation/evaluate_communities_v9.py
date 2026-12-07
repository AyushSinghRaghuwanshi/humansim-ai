"""Community schema 9 against schema 8 (H38-H41 in docs/HYPOTHESES_V2.md).

    python -m evaluation.evaluate_communities_v9 --new experiments/runs/communities-v9 \
        --old experiments/runs/communities-v8 --coventry frontend/public/city/city_layout_coventry.json

Arms, each with training seeds 7, 11 and 13:
- v9: schema 9 actors in the schema 9 town (committed meetups, simulated player);
- v8: schema 8 actors in the schema 8 town (no commitment, no player);
- v8_committed (descriptive): schema 8 actors in the schema 9 town, to separate the commitment
  from what training learned. Schema 8 actors cannot answer the player.
"""

from __future__ import annotations

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

TRAINING_SEEDS = (7, 11, 13)
EPISODE_SEEDS = tuple(range(12101, 12109))
ARMS = {"v9": ("new", True), "v8": ("old", False), "v8_committed": ("old", True)}
METRICS = ("friend_edges", "persistent_edges", "isolated", "repeat_attendees", "meetups_attended",
           "hunger_episode_mean", "time_hunger_above_0_9", "meals_per_resident_day")


def play(job):
    from agents.resident_actor import ResidentActor
    from environments.social_town import CommunityTown
    from evaluation.evaluate_family import NutritionMetrics
    from evaluation.evaluate_multiday import DAY, graph, snapshot

    arm, actor_path, layout, layout_path, seed = job
    world9 = ARMS[arm][1]
    town = CommunityTown(count=20, horizon=7 * DAY, layout=Path(layout_path), commit_meetups=world9, simulated_player=world9)
    actor = ResidentActor(Path(actor_path))
    rng = np.random.default_rng(seed)
    observations, _ = town.reset(seed=seed, options={"hour": 6})
    agent_ids = town.possible_agents
    world = town.world
    nutrition = NutritionMetrics(world)
    attended, answers, edges, day = {}, [], None, None
    meetups, offset = 0, 0
    while town.agents:
        rows = np.stack([observations[agent] for agent in agent_ids])
        probabilities = actor.probabilities(rows, town.action_masks()[:, :actor.actions])
        cumulative = np.cumsum(probabilities, axis=1, dtype=np.float64)
        draws = rng.random(len(agent_ids)) * cumulative[:, -1]
        actions = (cumulative <= draws[:, None]).sum(axis=1)
        observations, *_ = town.step(dict(zip(agent_ids, actions.tolist(), strict=True)))
        nutrition.observe()
        for event in world.log[offset:]:
            if event["kind"] == "meetup attended":
                meetups += 1
                attended.setdefault((event["guest"], event["venue"]), set()).add((town.elapsed - 1) // DAY)
            elif event["kind"].startswith("player invitation "):
                answers.append((event["kind"].endswith("accepted"), event["hunger"], event["loneliness"]))
        offset = len(world.log)
        if town.elapsed % DAY == 0:
            current = graph(world)
            day = snapshot(world, current, edges)
            day["persistent_edges"] = len(set(current.edges()) & edges) if edges is not None else 0
            edges = set(current.edges())
    offers = len(answers)
    accepted = [a for a, *_ in answers]
    def rate(rows):
        return float(np.mean([a for a, *_ in rows])) if rows else None
    final = {key: day[key] for key in ("friend_edges", "isolated", "persistent_edges")}
    final.update(nutrition.results())
    final.update({"repeat_attendees": len({guest for (guest, _), days in attended.items() if len(days) > 1}),
                  "meetups_attended": meetups, "player_answers": offers,
                  "player_accept_rate": float(np.mean(accepted)) if accepted else None,
                  "accept_rate_hungry": rate([r for r in answers if r[1] > 0.7]),
                  "accept_rate_fed": rate([r for r in answers if r[1] < 0.4]),
                  "accept_rate_lonely": rate([r for r in answers if r[2] > 0.5]),
                  "accept_rate_not_lonely": rate([r for r in answers if r[2] < 0.2]),
                  "answers": [[int(a), round(h, 3), round(lo, 3)] for a, h, lo in answers]})
    return {"arm": arm, "actor": actor_path, "layout": layout, "seed": seed, "final": final}


def main():
    from evaluation.evaluate_v2 import paired
    from training.curriculum import layout_path

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--new", type=Path, required=True, help="Directory with communities-SEED/actor.json (schema 9)")
    parser.add_argument("--old", type=Path, required=True, help="Directory with communities-SEED/actor.json (schema 8)")
    parser.add_argument("--coventry", type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--output", type=Path, default=Path("experiments/results/communities-v9-evaluation.json"))
    args = parser.parse_args()
    layouts = {str(seed): str(layout_path(seed, theme="british")) for seed in (42, 77)}
    if args.coventry:
        layouts["Coventry"] = str(args.coventry)
    jobs = [(arm, str((args.new if source == "new" else args.old) / f"communities-{training}/actor.json"), name, path, seed)
            for arm, (source, _) in ARMS.items() for training in TRAINING_SEEDS
            for name, path in layouts.items() for seed in EPISODE_SEEDS]
    rows = []
    with ProcessPoolExecutor(args.workers) as pool:
        for row in pool.map(play, jobs):
            rows.append(row)
            print(f"{row['arm']} {row['actor']} {row['layout']} {row['seed']}", flush=True)
    rng = np.random.default_rng(2026)
    tests = {}
    for group, names in (("generated", ("42", "77")), ("Coventry", ("Coventry",))):
        if not all(name in layouts for name in names):
            continue
        tests[group] = {}
        for metric in METRICS:
            per_arm = {arm: np.asarray([np.mean([r["final"][metric] for r in rows if r["arm"] == arm
                                                 and r["layout"] in names and r["seed"] == seed])
                                        for seed in EPISODE_SEEDS]) for arm in ARMS}
            tests[group][metric] = {"v9_minus_v8": paired(per_arm["v9"], per_arm["v8"], rng),
                                    "v8_committed_minus_v8": paired(per_arm["v8_committed"], per_arm["v8"], rng),
                                    "means": {arm: float(values.mean()) for arm, values in per_arm.items()}}
        answers = [a for r in rows if r["arm"] == "v9" and r["layout"] in names for a in r["final"]["answers"]]
        hungry = [a for a, h, _ in answers if h > 0.7]
        fed = [a for a, h, _ in answers if h < 0.4]
        tests[group]["player_invitations"] = {
            "answers": len(answers), "accept_rate": float(np.mean([a for a, *_ in answers])) if answers else None,
            "accept_rate_hungry": float(np.mean(hungry)) if hungry else None, "hungry_answers": len(hungry),
            "accept_rate_fed": float(np.mean(fed)) if fed else None, "fed_answers": len(fed)}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"rows": rows, "tests": tests}, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps(tests, indent=1))


if __name__ == "__main__":
    main()
