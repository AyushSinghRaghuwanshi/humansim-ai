"""Round 5: do residents carry out day plans, including plans written by a local LLM?
(H10-H12 in docs/HYPOTHESES_V2.md)

Controllers × plan conditions on the same held-out episodes, paired by episode. PPO results
are averaged over the three training seeds within each episode.

    python -m evaluation.evaluate_plans
"""

from __future__ import annotations

import argparse
import json
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.resident_town import ResidentTown
from evaluation.evaluate_v2 import paired
from training.train_residents import GROUPS

SEEDS = (7, 21, 43)
METRICS = ("plan_adherence", "meetups", "meetups_planned", "hunger", "fatigue", "social", "wasted_trips", "novel_places",
           "work_completed", "reward")


def controllers(v5: Path, v4: Path):
    jobs = [("rules (plan-aware)", None, "rules", ()), ("rules (ignore plan)", None, "rules-noplan", ())]
    for s in SEEDS:
        jobs += [("PPO v5 (plans)", s, str(v5 / f"conditioned-personal-bc-plans-{s}/actor.json"), ()),
                 ("PPO v5, plan masked", s, str(v5 / f"conditioned-personal-bc-plans-{s}/actor.json"), GROUPS["plan"]),
                 ("PPO v4 (no plan training)", s, str(v4 / f"conditioned-personal-bc-{s}/actor.json"), ()),
                 # Exploratory, added after round 6 showed the SB3 fine-tune undid the imitation:
                 # the conservative from-scratch PPO actor (training/mappo.py, central critic).
                 ("MAPPO actor (exploratory)", s, f"experiments/runs/mappo/central-{s}/actor.json", ()),
                 ("MAPPO actor, plan masked", s, f"experiments/runs/mappo/central-{s}/actor.json", GROUPS["plan"])]
    return jobs


def llm_plans_for(cache, episode, residents):
    """The LLM's plan where it was usable, else the procedural one (as in the game)."""
    fallback = ResidentTown(count=residents, horizon=1, plans="procedural")
    fallback.reset(seed=episode, options={"hour": 6.0})
    plans, used = {}, 0
    for r in fallback.world.residents:
        entry = cache["plans"].get(f"{episode}:{r.id}")
        if entry and entry["usable"]:
            plans[r.id] = entry["plan"]
            used += 1
        else:
            plans[r.id] = [dict(s, **{"with": None}) for s in r.plan]  # fallback plans keep no meetup
    return plans, used


def play(job):
    label, seed, source, mask, condition, episode, llm = job
    plans_mode = {"none": None, "procedural": "procedural", "llm": "external"}[condition]
    town = ResidentTown(count=12, horizon=360, plans=plans_mode)
    options = {"hour": 6.0}
    if condition == "llm":
        options["plans"] = llm
    rng = np.random.default_rng(episode * 7919 + (seed or 0))
    actor = ResidentActor(Path(source)) if source.endswith(".json") else None
    observations, _ = town.reset(seed=episode, options=options)
    agents = town.possible_agents
    work = np.zeros(len(agents))
    while town.agents:
        world = town.world
        before = np.array([r.work_done for r in world.residents])
        if actor is not None:
            rows = np.stack([observations[a] for a in agents])
            rows[:, list(mask)] = 0.5
            probabilities = actor.probabilities(rows)
            actions = np.array([rng.choice(len(p), p=p / p.sum()) for p in probabilities])
        else:
            follow = source == "rules"
            actions = np.array([int(world.rule(r, row, True, follow)) for r, row in zip(world.residents, town.rows, strict=True)])
        observations, *_ = town.step(dict(zip(agents, actions.tolist(), strict=True)))
        work += np.clip(np.array([r.work_done for r in world.residents]) - before, 0, None)
    final = town.metrics()
    row = {m: float(np.mean([r[m] for r in final])) for m in METRICS if m in final[0]}
    row["work_completed"] = float(work.mean())
    return {"controller": label, "training_seed": seed, "condition": condition, "episode": episode, **row}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--v5", type=Path, default=Path("experiments/runs/v5"))
    parser.add_argument("--v4", type=Path, default=Path("experiments/runs/v4"))
    parser.add_argument("--llm", type=Path, default=Path("experiments/llm_plans.json"))
    parser.add_argument("--episodes", type=int, default=8)
    parser.add_argument("--first-seed", type=int, default=9501)
    parser.add_argument("--output", type=Path, default=Path("experiments/v5_plans_evaluation.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    cache = json.loads(args.llm.read_text(encoding="utf-8"))
    episodes = range(args.first_seed, args.first_seed + args.episodes)
    llm = {e: llm_plans_for(cache, e, 12) for e in episodes}
    jobs = [(label, seed, source, mask, condition, e, llm[e][0] if condition == "llm" else None)
            for condition in ("none", "procedural", "llm") for label, seed, source, mask in controllers(args.v5, args.v4)
            for e in episodes]
    with Pool(10) as pool:
        rows = pool.map(play, jobs, chunksize=2)
    table = {}
    for row in rows:
        table.setdefault(row["condition"], {}).setdefault(row["controller"], {}).setdefault(row["episode"], []).append(row)
    means = {c: {k: {e: {m: float(np.mean([r[m] for r in b])) for m in METRICS} for e, b in eps.items()} for k, eps in cs.items()}
             for c, cs in table.items()}
    summary = {c: {k: {m: float(np.mean([v[m] for v in eps.values()])) for m in METRICS} for k, eps in cs.items()}
               for c, cs in means.items()}
    rng = np.random.default_rng(2026)

    def test(condition, a, b, metrics, condition_b=None):
        A, B = means[condition][a], means[condition_b or condition][b]
        return {m: paired(np.array([A[e][m] for e in episodes]), np.array([B[e][m] for e in episodes]), rng) for m in metrics}

    tests = {
        "H10 v5 vs plan masked (procedural plans)": test("procedural", "PPO v5 (plans)", "PPO v5, plan masked", ("plan_adherence", "meetups")),
        "H11 v5 vs plan masked (LLM plans)": test("llm", "PPO v5 (plans)", "PPO v5, plan masked", ("plan_adherence", "meetups")),
        "H12 v5 (procedural plans) vs v4 (procedural plans)": test("procedural", "PPO v5 (plans)", "PPO v4 (no plan training)", ("hunger", "fatigue", "work_completed", "social")),
        "v5 vs plan-aware rules (procedural)": test("procedural", "PPO v5 (plans)", "rules (plan-aware)", ("plan_adherence", "hunger", "meetups")),
        "exploratory: MAPPO actor vs plan masked (procedural)": test("procedural", "MAPPO actor (exploratory)", "MAPPO actor, plan masked", ("plan_adherence", "meetups", "hunger")),
        "exploratory: MAPPO actor vs plan masked (LLM plans)": test("llm", "MAPPO actor (exploratory)", "MAPPO actor, plan masked", ("plan_adherence", "meetups", "hunger")),
        "v5 LLM plans vs v5 procedural plans": test("llm", "PPO v5 (plans)", "PPO v5 (plans)", ("plan_adherence", "meetups", "hunger"), "procedural"),
    }
    entries = list(cache["plans"].values())
    llm_stats = {**cache.get("summary", {}), "usable_in_evaluation": float(np.mean([llm[e][1] / 12 for e in episodes]))}
    args.output.write_text(json.dumps({"seconds": round(time.perf_counter() - started, 1), "episodes": list(episodes),
                                       "model": cache["model"], "llm_plans": llm_stats, "summary": summary,
                                       "paired_tests": tests, "rows": rows}, indent=1) + "\n", encoding="utf-8")
    for condition, cs in summary.items():
        print(f"\n== plans: {condition}")
        for k, v in cs.items():
            print(f"  {k:28s}", " ".join(f"{m}={v[m]:.3f}" for m in ("plan_adherence", "meetups", "meetups_planned", "hunger", "fatigue", "work_completed", "social")))
    for name, t in tests.items():
        print(name)
        for m, r in t.items():
            print(f"   {m:16s} diff {r['mean_difference']:+.3f} CI [{r['ci95'][0]:+.3f}, {r['ci95'][1]:+.3f}] p={r['p_permutation']:.4f} dz={r['cohens_dz']:.2f}")
    print("LLM", json.dumps(llm_stats))


if __name__ == "__main__":
    main()
