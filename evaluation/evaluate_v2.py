"""Round 2 study: memory under service closures and cooperation through a mixed reward.

Every controller plays the same held-out episodes, so each comparison is paired by episode. The
episode is the unit of analysis: residents who share a town are not independent. Policies run
through the exported JSON actors, which is the same arithmetic the browser uses.

    python -m evaluation.evaluate_v2 --runs experiments/runs/v2 --episodes 12
"""

from __future__ import annotations

import argparse
import json
import tempfile
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.resident_town import ResidentTown
from simulation.city import CityConfig, generate_city

TRAINING_SEEDS = (7, 21, 43)
METRICS = ("reward", "meals", "wasted_trips", "hunger", "informs", "useful_informs", "goals", "social",
           "action_entropy", "inactive_share")
V1_ACTOR = Path("frontend/public/models/residents-ppo-v1.json")


def controllers(runs: Path):
    from training.train_residents import GROUPS

    """(label, training seed, actor path or rule name, extra mask)."""
    jobs = [("random", None, "random", ()), ("rules (no memory)", None, "rules-nomem", ()),
            ("rules (memory)", None, "rules", ()), ("PPO v1 baseline", None, str(V1_ACTOR), ())]
    for seed in TRAINING_SEEDS:
        jobs += [
            ("PPO memory", seed, str(runs / f"conditioned-{seed}/actor.json"), ()),
            ("PPO memory, masked at test", seed, str(runs / f"conditioned-{seed}/actor.json"), GROUPS["memory"]),
            ("PPO trained without memory", seed, str(runs / f"no-memory-{seed}/actor.json"), ()),
            ("PPO team reward", seed, str(runs / f"conditioned-team0.5-{seed}/actor.json"), ()),
        ]
    return jobs


def play(job):
    label, train_seed, source, extra_mask, layout_name, layout, episode_seed = job
    town = ResidentTown(count=12, horizon=360, layout=Path(layout) if layout else None)
    rng = np.random.default_rng(episode_seed * 7919 + (train_seed or 0))
    actor = ResidentActor(Path(source)) if source.endswith(".json") else None
    observations, _ = town.reset(seed=episode_seed, options={"hour": 6.0})
    agents = town.possible_agents
    actions_n = len(town.schema["actions"])
    counts = np.zeros(actions_n, dtype=np.int64)
    inactive = 0
    started = time.perf_counter()
    while town.agents:
        world = town.world
        if actor is not None:
            rows = np.stack([observations[a] for a in agents])
            rows[:, list(extra_mask)] = 0.5
            probabilities = actor.probabilities(rows)
            actions = np.array([rng.choice(len(p), p=p / p.sum()) for p in probabilities])
        elif source == "random":
            actions = rng.integers(0, actions_n, len(agents))
        else:
            memory = source == "rules"
            actions = np.array([int(world.rule(r, row, memory)) for r, row in zip(world.residents, town.rows, strict=True)])
        counts += np.bincount(actions, minlength=actions_n)
        inactive += sum(r.reached and r.action == 0 for r in world.residents)
        observations, *_ = town.step(dict(zip(agents, actions.tolist(), strict=True)))
    final = town.metrics()
    row = {field: float(np.mean([resident[field] for resident in final])) for field in final[0]}
    shares = counts[counts > 0] / counts.sum()
    row.update(action_entropy=float(-(shares * np.log(shares)).sum() / np.log(actions_n)),
               inactive_share=inactive / (360 * len(agents)), seconds=time.perf_counter() - started,
               action_mix=(counts / counts.sum()).tolist())
    return {"controller": label, "training_seed": train_seed, "layout": layout_name, "episode": episode_seed, **row}


def paired(a: np.ndarray, b: np.ndarray, rng, draws=10000):
    """Mean paired difference a - b with a bootstrap CI, sign-flip permutation p and Cohen's dz."""
    d = a - b
    boot = rng.choice(d, (draws, d.size)).mean(axis=1)
    flips = rng.choice((-1.0, 1.0), (draws, d.size))
    null = np.abs((flips * d).mean(axis=1))
    sd = d.std(ddof=1)
    return {"mean_difference": float(d.mean()), "ci95": [float(np.percentile(boot, 2.5)), float(np.percentile(boot, 97.5))],
            "p_permutation": float((np.sum(null >= abs(d.mean()) - 1e-12) + 1) / (draws + 1)),
            "cohens_dz": float(d.mean() / sd) if sd > 0 else 0.0, "episodes": int(d.size)}


def summarise(rows):
    """Average PPO over its three training seeds within each episode, then compare episodes."""
    table, by = {}, {}
    for row in rows:
        by.setdefault((row["layout"], row["controller"], row["episode"]), []).append(row)
    for (layout, controller, episode), batch in by.items():
        table.setdefault(layout, {}).setdefault(controller, {})[episode] = {m: float(np.mean([r[m] for r in batch])) for m in METRICS}
    descriptive = {layout: {controller: {m: {"mean": float(np.mean(v := [e[m] for e in episodes.values()])),
                                             "sd": float(np.std(v, ddof=1)), "median": float(np.median(v)),
                                             "iqr": [float(np.percentile(v, 25)), float(np.percentile(v, 75))]}
                                         for m in METRICS}
                            for controller, episodes in controllers_.items()}
                   for layout, controllers_ in table.items()}
    rng = np.random.default_rng(2026)
    tests = {}
    comparisons = {
        "H1 memory vs trained without memory": ("PPO memory", "PPO trained without memory", ("wasted_trips", "reward", "meals")),
        "H2 memory vs masked at test": ("PPO memory", "PPO memory, masked at test", ("wasted_trips", "reward")),
        "H3 team vs individual reward": ("PPO team reward", "PPO memory", ("informs", "useful_informs", "reward")),
        "RQ1 PPO memory vs rules (memory)": ("PPO memory", "rules (memory)", ("reward", "hunger", "wasted_trips")),
        "RQ2 PPO memory vs v1 baseline": ("PPO memory", "PPO v1 baseline", ("reward", "wasted_trips", "action_entropy")),
    }
    for layout, controllers_ in table.items():
        for name, (a, b, metrics) in comparisons.items():
            episodes = sorted(set(controllers_[a]) & set(controllers_[b]))
            tests.setdefault(layout, {})[name] = {m: paired(np.array([controllers_[a][e][m] for e in episodes]),
                                                            np.array([controllers_[b][e][m] for e in episodes]), rng)
                                                  for m in metrics}
    return descriptive, tests


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=Path, default=Path("experiments/runs/v2"))
    parser.add_argument("--episodes", type=int, default=12)
    parser.add_argument("--first-seed", type=int, default=9001)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--output", type=Path, default=Path("experiments/v2_evaluation.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    episode_seeds = range(args.first_seed, args.first_seed + args.episodes)
    with tempfile.TemporaryDirectory() as temporary:
        unseen = Path(temporary) / "city42.json"
        unseen.write_text(generate_city(CityConfig(seed=42)).model_dump_json(), encoding="utf-8")
        jobs = [(label, seed, source, mask, layout_name, layout, episode)
                for layout_name, layout in (("training layout", None), ("unseen layout (seed 42)", str(unseen)))
                for label, seed, source, mask in controllers(args.runs) for episode in episode_seeds]
        with Pool(args.workers) as pool:
            rows = pool.map(play, jobs, chunksize=4)
    descriptive, tests = summarise(rows)
    result = {"seconds": round(time.perf_counter() - started, 1), "residents_per_episode": 12, "decisions_per_episode": 360,
              "episode_seeds": list(episode_seeds), "training_seeds": TRAINING_SEEDS, "descriptive": descriptive,
              "paired_tests": tests, "episodes": rows}
    args.output.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")
    for layout, controllers_ in descriptive.items():
        print(f"\n{layout}")
        for controller, metrics in controllers_.items():
            print(f"  {controller:28s}", " ".join(f"{m}={metrics[m]['mean']:.3f}" for m in
                                                  ("reward", "wasted_trips", "meals", "hunger", "informs", "useful_informs", "action_entropy")))
    print(json.dumps(tests, indent=1))


if __name__ == "__main__":
    main()
