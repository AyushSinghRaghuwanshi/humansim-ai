"""Round 7: curriculum vs domain randomisation vs fixed training. H15-H19 in docs/HYPOTHESES_V2.md.

    python -m evaluation.evaluate_curriculum

Held-out seeds 9801-9812. Every episode has plans, café closures and all town events.
- unseen: layouts from generator seeds 42 and 77 (never trained on), 20 residents (a size
  never trained on); each episode is played on both layouts and averaged.
- home: the game's own layout with 12 residents.

Within an episode, results are averaged over training seeds 7, 21 and 43, then compared by
episode (paired bootstrap CI, sign-flip permutation p).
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
from simulation.events import KINDS, Variation
from training.curriculum import layout_path
from training.train_residents import GROUPS

SEEDS = (7, 21, 43)
METRICS = ("plan_adherence", "meetups", "hunger", "fatigue", "wasted_trips", "informs", "assists", "team_return",
           "gathering_attendance", "helped_share", "minutes_to_help")
CONDITIONS = {"unseen": ((42, 77), 20), "home": ((None,), 12)}
EVAL = Variation(plans=True, closures=True, events=KINDS)


def controllers():
    out = [("rules", None, None, ())]
    for s in SEEDS:
        out += [("imitation start", s, f"experiments/runs/v5/conditioned-personal-bc-plans-{s}/actor-bc.json", ()),
                ("fixed (round 6 MAPPO)", s, f"experiments/runs/mappo/central-{s}/actor.json", ()),
                ("randomised", s, f"experiments/runs/curriculum/randomised-{s}/actor.json", ()),
                ("curriculum", s, f"experiments/runs/curriculum/curriculum-{s}/actor.json", ()),
                ("curriculum, memory masked", s, f"experiments/runs/curriculum/curriculum-{s}/actor.json", GROUPS["memory"])]
    return out


def play(job):
    label, seed, source, mask, condition, layout, count, episode = job
    town = ResidentTown(count=count, horizon=360, layout=layout_path(layout), personal_rewards=True, team_weight=0.5, variation=EVAL)
    rng = np.random.default_rng(episode * 7919 + (seed or 0))
    actor = ResidentActor(Path(source)) if source else None
    observations, _ = town.reset(seed=episode, options={"hour": 6.0})
    agents = town.possible_agents
    team = 0.0
    while town.agents:
        if actor is None:
            actions = [town.rules[a] for a in agents]
        else:
            rows = np.stack([observations[a] for a in agents])
            if mask:
                rows[:, list(mask)] = 0.5
            actions = [int(rng.choice(len(p), p=p / p.sum())) for p in actor.probabilities(rows)]
        observations, rewards, *_ = town.step(dict(zip(agents, actions, strict=True)))
        team += float(np.mean(list(rewards.values())))
    final = town.metrics()
    row = {m: float(np.mean([r[m] for r in final])) for m in METRICS if m in final[0]}
    row["team_return"] = team
    row.update({k: v for k, v in town.event_metrics().items() if k in METRICS})
    return {"controller": label, "training_seed": seed, "condition": condition, "layout": layout, "episode": episode, **row}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=12)
    parser.add_argument("--first-seed", type=int, default=9801)
    parser.add_argument("--output", type=Path, default=Path("experiments/v7_curriculum_evaluation.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    episodes = list(range(args.first_seed, args.first_seed + args.episodes))
    for layouts, _ in CONDITIONS.values():
        for layout in layouts:
            layout_path(layout)  # write once, before the workers start
    jobs = [(label, seed, source, mask, condition, layout, count, e)
            for condition, (layouts, count) in CONDITIONS.items() for layout in layouts
            for label, seed, source, mask in controllers() for e in episodes]
    with Pool(10) as pool:
        rows = pool.map(play, jobs, chunksize=2)

    # Episode value: mean over training seeds and layouts (NaN-aware: some episodes have no
    # finished gathering or no help given).
    cells = {}
    for row in rows:
        cells.setdefault((row["condition"], row["controller"], row["episode"]), []).append(row)
    table = {}
    for (condition, controller, episode), batch in cells.items():
        table.setdefault(condition, {}).setdefault(controller, {})[episode] = {
            m: float(np.nanmean(v)) if not np.all(np.isnan(v := np.array([r.get(m, np.nan) for r in batch], float))) else float("nan")
            for m in METRICS}
    summary = {c: {k: {m: float(np.nanmean([e[m] for e in eps.values()])) for m in METRICS} for k, eps in cs.items()}
               for c, cs in table.items()}
    rng = np.random.default_rng(2026)

    def test(condition, a, b, metric):
        x = np.array([table[condition][a][e][metric] for e in episodes])
        y = np.array([table[condition][b][e][metric] for e in episodes])
        keep = ~(np.isnan(x) | np.isnan(y))
        return paired(x[keep], y[keep], rng) if keep.sum() >= 3 else {"episodes": int(keep.sum()), "note": "too few episodes"}

    tests = {
        "H15 randomised - fixed, plan adherence (unseen)": test("unseen", "randomised", "fixed (round 6 MAPPO)", "plan_adherence"),
        "H16 curriculum - randomised, plan adherence (unseen)": test("unseen", "curriculum", "randomised", "plan_adherence"),
        "H17 randomised - fixed, gathering attendance (unseen)": test("unseen", "randomised", "fixed (round 6 MAPPO)", "gathering_attendance"),
        "H18 curriculum masked - curriculum, wasted trips (home)": test("home", "curriculum, memory masked", "curriculum", "wasted_trips"),
        "H19 randomised - fixed, hunger (home)": test("home", "randomised", "fixed (round 6 MAPPO)", "hunger"),
        "H19 curriculum - fixed, hunger (home)": test("home", "curriculum", "fixed (round 6 MAPPO)", "hunger"),
        "curriculum - fixed, plan adherence (unseen)": test("unseen", "curriculum", "fixed (round 6 MAPPO)", "plan_adherence"),
        "curriculum - fixed, gathering attendance (unseen)": test("unseen", "curriculum", "fixed (round 6 MAPPO)", "gathering_attendance"),
        "randomised - fixed, meetups (unseen)": test("unseen", "randomised", "fixed (round 6 MAPPO)", "meetups"),
        "randomised - fixed, plan adherence (home)": test("home", "randomised", "fixed (round 6 MAPPO)", "plan_adherence"),
        "curriculum - fixed, plan adherence (home)": test("home", "curriculum", "fixed (round 6 MAPPO)", "plan_adherence"),
        "randomised - fixed, team return (unseen)": test("unseen", "randomised", "fixed (round 6 MAPPO)", "team_return"),
    }
    args.output.write_text(json.dumps({"seconds": round(time.perf_counter() - started, 1), "episodes": episodes,
                                       "conditions": {k: {"layouts": [l if l is not None else 7 for l in v[0]], "residents": v[1]}
                                                      for k, v in CONDITIONS.items()},
                                       "summary": summary, "tests": tests, "rows": rows}, indent=1) + "\n", encoding="utf-8")
    for condition, cs in summary.items():
        print(f"\n{condition}")
        for c, v in cs.items():
            print(f"  {c:28s}", " ".join(f"{m}={v[m]:.3f}" for m in METRICS))
    print()
    for name, r in tests.items():
        if "mean_difference" in r:
            print(f"{name:58s} {r['mean_difference']:+.3f} CI [{r['ci95'][0]:+.3f}, {r['ci95'][1]:+.3f}] p={r['p_permutation']:.4f} n={r['episodes']}")
        else:
            print(f"{name:58s} {r}")


if __name__ == "__main__":
    main()
