"""Round 8 evaluation: cooperation, communication, beliefs, memory and wellbeing in the society.

    python -m evaluation.evaluate_society

Held-out episodes 10001-10012, one simulated day each, every round 8 event on (illness, lost
property, gatherings residents organise, closures, moved shifts):
- home: the game's layout, 12 residents;
- unseen: generated layouts 42 and 77 (never trained on), 16 residents.

Every controller plays the same episodes, so comparisons are paired by episode. Learned results
are averaged over training seeds 7, 21 and 43 inside each episode. Tests: paired bootstrap 95% CI,
sign-flip permutation p, Cohen's dz (evaluation/evaluate_v2.py). No correction for multiple
comparisons; the primary tests are marked.
"""

from __future__ import annotations

import argparse
import json
import time
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.social_town import SocialTown
from evaluation.evaluate_v2 import paired
from simulation.social import FEATURES4, OBJECTIVES
from training.curriculum import layout_path

SEEDS = (7, 21, 43)
RUNS = Path("experiments/runs/v8")
MEMORY = (24, 25, 53, 54)
BELIEF = tuple(FEATURES4.index(f) for f in ("belief: friend unwell", "belief: unwell friend distance",
                                             "belief: someone nearby lacks my news"))
CONDITIONS = {"home": ((None,), 12), "unseen": ((42, 77), 16)}
METRICS = ("helped_share", "minutes_to_help", "unwell_minutes", "assists", "aid_by_belief", "useful_informs", "informs",
           "wasted_trips", "hunger", "wellbeing", "plan_adherence", "meetups", "items_returned_share", "items_kept_share",
           "friends", "guilt", "team_return", "help_events", *(f"objective: {k}" for k in OBJECTIVES),
           "rho empathy-aid", "rho extraversion-social", "rho conscientiousness-plan")


def controllers():
    out = [("rules (round 7)", None, "rules", (), True), ("cooperative teacher", None, "teacher", (), True),
           ("teacher, perception only", None, "teacher", (), False),
           ("MAPPO round 6 (shipped)", None, "frontend/public/models/residents-ppo.json", (), True),
           ("memory actor round 3", None, "frontend/public/models/residents-ppo-memory.json", (), True)]
    for s in SEEDS:
        out += [("imitation, plain", s, str(RUNS / f"bc-plain-{s}/actor.json"), (), True),
                ("imitation, balanced", s, str(RUNS / f"bc-{s}/actor.json"), (), True),
                ("PPO individual", s, str(RUNS / f"individual-{s}/actor.json"), (), True),
                ("PPO team 0.5", s, str(RUNS / f"team-{s}/actor.json"), (), True),
                ("PPO multi-objective", s, str(RUNS / f"moo-{s}/actor.json"), (), True),
                ("PPO multi-objective, perception only", s, str(RUNS / f"moo-{s}/actor.json"), BELIEF, False),
                ("PPO multi-objective, memory masked", s, str(RUNS / f"moo-{s}/actor.json"), MEMORY, True)]
    return out


def spearman(a, b) -> float:
    a, b = np.argsort(np.argsort(a)), np.argsort(np.argsort(b))
    if np.std(a) == 0 or np.std(b) == 0:
        return float("nan")
    return float(np.corrcoef(a, b)[0, 1])


def play(job):
    label, seed, source, mask, beliefs, condition, layout, count, episode = job
    town = SocialTown(count=count, horizon=360, layout=layout_path(layout), objectives="personal", beliefs=beliefs)
    rng = np.random.default_rng(episode * 7919 + (seed or 0))
    actor = ResidentActor(Path(source)) if source.endswith(".json") else None
    obs, _ = town.reset(seed=episode, options={"hour": 6.0})
    agents = town.possible_agents
    team = 0.0
    while town.agents:
        if actor is None:
            actions = [(town.rules if source == "rules" else town.teacher)[a] for a in agents]
        else:
            rows = np.stack([obs[a] for a in agents])
            if mask:
                rows[:, list(mask)] = 0.5 if mask != BELIEF else 0.0
            actions = [int(rng.choice(len(p), p=p / p.sum())) for p in actor.probabilities(rows)]
        obs, rewards, *_ = town.step(dict(zip(agents, actions, strict=True)))
        team += float(np.mean(list(rewards.values())))
    w = town.world
    final = town.metrics()
    row = {m: float(np.mean([r[m] for r in final])) for m in METRICS if m in final[0]}
    row["team_return"] = team
    ev = town.event_metrics()
    row.update({k: v for k, v in ev.items() if k in METRICS})
    helps = [e for e in w.log if e["kind"] == "help"]
    row["help_events"] = len(helps)
    row["aid_by_belief"] = sum(e.get("by_belief", False) for e in helps) / count
    traits = np.array([r.traits for r in w.residents])
    row["rho empathy-aid"] = spearman(traits[:, 6], [r.assists for r in w.residents])
    row["rho extraversion-social"] = spearman(traits[:, 2], [r.social for r in w.residents])
    row["rho conscientiousness-plan"] = spearman(traits[:, 1], [m["plan_adherence"] for m in final])
    row["messages"] = {k[9:]: v for k, v in w.counts.items() if k.startswith("message: ")}
    return {"controller": label, "training_seed": seed, "condition": condition, "layout": layout, "episode": episode, **row}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=12)
    parser.add_argument("--first-seed", type=int, default=10001)
    parser.add_argument("--output", type=Path, default=Path("experiments/v8_society_evaluation.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    episodes = list(range(args.first_seed, args.first_seed + args.episodes))
    for layouts, _ in CONDITIONS.values():
        for layout in layouts:
            layout_path(layout)
    jobs = [(label, seed, src, mask, beliefs, cond, layout, count, e)
            for cond, (layouts, count) in CONDITIONS.items() for layout in layouts
            for label, seed, src, mask, beliefs in controllers() for e in episodes]
    with Pool(11) as pool:
        rows = pool.map(play, jobs, chunksize=4)

    cells: dict = {}
    for row in rows:
        cells.setdefault((row["condition"], row["controller"], row["episode"]), []).append(row)
    table: dict = {}
    for (cond, ctl, ep), batch in cells.items():
        table.setdefault(cond, {}).setdefault(ctl, {})[ep] = {
            m: (float(np.nanmean(v)) if not np.all(np.isnan(v := np.array([r.get(m, np.nan) for r in batch], float))) else float("nan"))
            for m in METRICS}
    summary = {c: {k: {m: float(np.nanmean([e[m] for e in eps.values()])) for m in METRICS} for k, eps in cs.items()}
               for c, cs in table.items()}
    rng = np.random.default_rng(2026)

    def test(cond, a, b, metric):
        x = np.array([table[cond][a][e][metric] for e in episodes])
        y = np.array([table[cond][b][e][metric] for e in episodes])
        keep = ~(np.isnan(x) | np.isnan(y))
        return paired(x[keep], y[keep], rng) if keep.sum() >= 3 else {"episodes": int(keep.sum()), "note": "too few episodes"}

    moo, mappo = "PPO multi-objective", "MAPPO round 6 (shipped)"
    tests = {
        "P1 helped share: multi-objective - round 6 MAPPO (home)": test("home", moo, mappo, "helped_share"),
        "P1 helped share: multi-objective - round 6 MAPPO (unseen)": test("unseen", moo, mappo, "helped_share"),
        "P2 helped share: multi-objective - round 7 rules (home)": test("home", moo, "rules (round 7)", "helped_share"),
        "P3 useful warnings: multi-objective - round 6 MAPPO (home)": test("home", moo, mappo, "useful_informs"),
        "P4 beliefs: unwell minutes, multi-objective perception only - with beliefs (home)":
            test("home", "PPO multi-objective, perception only", moo, "unwell_minutes"),
        "P4 beliefs: helped share, with beliefs - perception only (home)":
            test("home", moo, "PPO multi-objective, perception only", "helped_share"),
        "P5 memory: wasted trips, masked - unmasked (home)": test("home", "PPO multi-objective, memory masked", moo, "wasted_trips"),
        "P6 wellbeing cost: own physical objective, multi-objective - individual (home)":
            test("home", moo, "PPO individual", "objective: physical"),
        "P6 wellbeing: town wellbeing, multi-objective - individual (home)": test("home", moo, "PPO individual", "wellbeing"),
        "imitation: helped share, balanced - plain (home)": test("home", "imitation, balanced", "imitation, plain", "helped_share"),
        "credit: helped share, team 0.5 - individual (home)": test("home", "PPO team 0.5", "PPO individual", "helped_share"),
        "credit: helped share, multi-objective - team 0.5 (home)": test("home", moo, "PPO team 0.5", "helped_share"),
        "PPO vs its imitation start: helped share, multi-objective - balanced imitation (home)":
            test("home", moo, "imitation, balanced", "helped_share"),
        "PPO vs imitation: hunger, multi-objective - balanced imitation (home)": test("home", moo, "imitation, balanced", "hunger"),
        "teacher: helped share, with beliefs - perception only (home)": test("home", "cooperative teacher", "teacher, perception only", "helped_share"),
        "teacher: unwell minutes, perception only - with beliefs (home)": test("home", "teacher, perception only", "cooperative teacher", "unwell_minutes"),
        "memory: wasted trips, multi-objective - round 6 MAPPO (home)": test("home", moo, mappo, "wasted_trips"),
        "memory: wasted trips, multi-objective - round 3 memory actor (home)": test("home", moo, "memory actor round 3", "wasted_trips"),
    }
    args.output.write_text(json.dumps({"seconds": round(time.perf_counter() - started, 1), "episodes": episodes,
                                       "conditions": {k: {"layouts": [l if l is not None else 7 for l in v[0]], "residents": v[1]}
                                                      for k, v in CONDITIONS.items()},
                                       "summary": summary, "tests": tests, "rows": rows}, indent=1) + "\n", encoding="utf-8")
    show = ("helped_share", "unwell_minutes", "assists", "aid_by_belief", "useful_informs", "wasted_trips", "hunger",
            "wellbeing", "plan_adherence", "items_kept_share", "rho empathy-aid")
    for cond, cs in summary.items():
        print(f"\n{cond}")
        for c, v in cs.items():
            print(f"  {c:40s}", " ".join(f"{m.split(':')[-1][:12]}={v[m]:.3f}" for m in show))
    print()
    for name, r in tests.items():
        if "mean_difference" in r:
            print(f"{name:88s} {r['mean_difference']:+.3f} [{r['ci95'][0]:+.3f}, {r['ci95'][1]:+.3f}] p={r['p_permutation']:.4f} n={r['episodes']}")
        else:
            print(f"{name:88s} {r}")


if __name__ == "__main__":
    main()
