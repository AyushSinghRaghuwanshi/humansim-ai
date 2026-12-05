"""Round 6: MAPPO (centralised critic) vs IPPO (local critic). H13-H14 in docs/HYPOTHESES_V2.md.

    python -m evaluation.evaluate_mappo

Held-out seeds 9701-9712 on the training layout and the unseen layout (seed 42). Procedural
plans, so planned meetups exist to be achieved. Within each episode, results are averaged over
the three training seeds; the comparison is paired by episode.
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
from evaluation.evaluate_v2 import paired
from simulation.city import CityConfig, generate_city

SEEDS = (7, 21, 43)
METRICS = ("meetups", "meetups_planned", "plan_adherence", "informs", "useful_informs", "social", "hunger", "fatigue", "team_return")


def play(job):
    label, seed, source, layout_name, layout, episode = job
    town = ResidentTown(count=12, horizon=360, layout=Path(layout) if layout else None, plans="procedural",
                        personal_rewards=True, team_weight=0.5)
    rng = np.random.default_rng(episode * 7919 + (seed or 0))
    actor = ResidentActor(Path(source))
    observations, _ = town.reset(seed=episode, options={"hour": 6.0})
    agents = town.possible_agents
    team = 0.0
    while town.agents:
        probabilities = actor.probabilities(np.stack([observations[a] for a in agents]))
        actions = [int(rng.choice(len(p), p=p / p.sum())) for p in probabilities]
        observations, rewards, *_ = town.step(dict(zip(agents, actions, strict=True)))
        team += float(np.mean(list(rewards.values())))
    final = town.metrics()
    row = {m: float(np.mean([r[m] for r in final])) for m in METRICS if m in final[0]}
    row["team_return"] = team
    return {"controller": label, "training_seed": seed, "layout": layout_name, "episode": episode, **row}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", type=Path, default=Path("experiments/runs/mappo"))
    parser.add_argument("--v5", type=Path, default=Path("experiments/runs/v5"))
    parser.add_argument("--episodes", type=int, default=12)
    parser.add_argument("--first-seed", type=int, default=9701)
    parser.add_argument("--output", type=Path, default=Path("experiments/v6_mappo_evaluation.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    controllers = []
    for s in SEEDS:
        controllers += [("MAPPO (central critic)", s, str(args.runs / f"central-{s}/actor.json")),
                        ("IPPO (local critic)", s, str(args.runs / f"local-{s}/actor.json")),
                        ("imitation start", s, str(args.v5 / f"conditioned-personal-bc-plans-{s}/actor-bc.json")),
                        ("SB3 PPO v5", s, str(args.v5 / f"conditioned-personal-bc-plans-{s}/actor.json"))]
    episodes = range(args.first_seed, args.first_seed + args.episodes)
    with tempfile.TemporaryDirectory() as temporary:
        unseen = Path(temporary) / "city42.json"
        unseen.write_text(generate_city(CityConfig(seed=42)).model_dump_json(), encoding="utf-8")
        jobs = [(label, seed, source, name, layout, e) for name, layout in (("training layout", None), ("unseen layout (seed 42)", str(unseen)))
                for label, seed, source in controllers for e in episodes]
        with Pool(10) as pool:
            rows = pool.map(play, jobs, chunksize=2)
    table = {}
    for row in rows:
        table.setdefault(row["layout"], {}).setdefault(row["controller"], {}).setdefault(row["episode"], []).append(row)
    means = {l: {c: {e: {m: float(np.mean([r[m] for r in b])) for m in METRICS} for e, b in eps.items()} for c, eps in cs.items()}
             for l, cs in table.items()}
    summary = {l: {c: {m: float(np.mean([v[m] for v in eps.values()])) for m in METRICS} for c, eps in cs.items()} for l, cs in means.items()}
    rng = np.random.default_rng(2026)
    tests = {}
    for layout, cs in means.items():
        a, b = cs["MAPPO (central critic)"], cs["IPPO (local critic)"]
        tests[layout] = {m: paired(np.array([a[e][m] for e in episodes]), np.array([b[e][m] for e in episodes]), rng) for m in METRICS}
    args.output.write_text(json.dumps({"seconds": round(time.perf_counter() - started, 1), "episodes": list(episodes), "summary": summary,
                                       "mappo_minus_ippo": tests, "rows": rows}, indent=1) + "\n", encoding="utf-8")
    for layout in summary:
        print(f"\n{layout}")
        for c, v in summary[layout].items():
            print(f"  {c:24s}", " ".join(f"{m}={v[m]:.3f}" for m in METRICS))
        for m, r in tests[layout].items():
            print(f"    MAPPO-IPPO {m:16s} {r['mean_difference']:+.3f} CI [{r['ci95'][0]:+.3f}, {r['ci95'][1]:+.3f}] p={r['p_permutation']:.4f}")


if __name__ == "__main__":
    main()
