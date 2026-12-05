"""Round 3: does personality change behaviour? (H5 and H6 in docs/HYPOTHESES_V2.md)

For every held-out episode and controller, this script records each resident's action shares,
their count of new places, and their traits. Within each episode it computes:
- Spearman correlations between personality traits and behaviour;
- the mean pairwise Jensen-Shannon divergence between residents' action distributions.

Episodes are the unit of analysis. PPO values are averaged over the three training seeds
before the paired comparison.

    python -m evaluation.evaluate_diversity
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
from simulation.residents import Action

SEEDS = (7, 21, 43)
LINKS = {  # trait index, behaviour. Pre-registered: shares of decisions.
    "extraversion ~ socialise share": (2, "socialise"),
    "conscientiousness ~ work share": (1, "work"),
    "openness ~ new places": (0, "novel_places"),
}
# Exploratory, added after the first run: what residents actually did, not what they chose.
# A single Work decision is followed by many Continue decisions at work, so decision shares
# understate sustained activities.
OUTCOME_LINKS = {
    "extraversion ~ company gained": (2, "social_gain"),
    "conscientiousness ~ work completed": (1, "work_total"),
    "extraversion ~ minutes socialising": (2, "social_time"),
}


def ranks(x):
    order = np.argsort(np.argsort(x, kind="stable"), kind="stable").astype(float)
    # Average ties so constant columns give no spurious correlation.
    for value in np.unique(x):
        same = x == value
        order[same] = order[same].mean()
    return order


def spearman(x, y):
    rx, ry = ranks(np.asarray(x, float)), ranks(np.asarray(y, float))
    if rx.std() == 0 or ry.std() == 0:
        return 0.0
    return float(np.corrcoef(rx, ry)[0, 1])


def jensen_shannon(p, q):
    m = (p + q) / 2

    def kl(a, b):
        mask = a > 0
        return float(np.sum(a[mask] * np.log2(a[mask] / b[mask])))

    return (kl(p, m) + kl(q, m)) / 2


def play(job):
    label, seed, source, layout_name, layout, episode = job
    town = ResidentTown(count=12, horizon=360, layout=Path(layout) if layout else None)
    rng = np.random.default_rng(episode * 7919 + (seed or 0))
    actor = ResidentActor(Path(source)) if source.endswith(".json") else None
    observations, _ = town.reset(seed=episode, options={"hour": 6.0})
    agents = town.possible_agents
    n = len(town.schema["actions"])
    counts = np.zeros((len(agents), n))
    work_total = np.zeros(len(agents))
    social_time = np.zeros(len(agents))
    while town.agents:
        world = town.world
        before = np.array([r.work_done for r in world.residents])
        if actor is not None:
            probabilities = actor.probabilities(np.stack([observations[a] for a in agents]))
            actions = np.array([rng.choice(len(p), p=p / p.sum()) for p in probabilities])
        else:
            actions = np.array([int(world.rule(r, row)) for r, row in zip(world.residents, town.rows, strict=True)])
        counts[np.arange(len(agents)), actions] += 1
        observations, *_ = town.step(dict(zip(agents, actions.tolist(), strict=True)))
        after = np.array([r.work_done for r in world.residents])
        work_total += np.clip(after - before, 0, None)  # work_done resets at midnight
        social_time += [4.0 * (r.reached and r.action == Action.SOCIALISE and not r.indoors) for r in world.residents]
    shares = counts / counts.sum(axis=1, keepdims=True)
    residents = town.world.residents
    behaviour = {"socialise": shares[:, Action.SOCIALISE], "work": shares[:, Action.WORK],
                 "novel_places": np.array([r.novel_places for r in residents], float),
                 "social_gain": np.array([r.social for r in residents]), "work_total": work_total, "social_time": social_time}
    traits = np.array([r.traits for r in residents])
    row = {name: spearman(traits[:, t], behaviour[b]) for name, (t, b) in {**LINKS, **OUTCOME_LINKS}.items()}
    row["pairwise JS divergence"] = float(np.mean([jensen_shannon(shares[i], shares[j])
                                                   for i in range(len(agents)) for j in range(i + 1, len(agents))]))
    row["hunger"] = float(np.mean([r.hunger for r in residents]))
    row["fatigue"] = float(np.mean([r.fatigue for r in residents]))
    row["socialise share"] = float(behaviour["socialise"].mean())
    row["work share"] = float(behaviour["work"].mean())
    row["new places"] = float(behaviour["novel_places"].mean())
    row["work completed"] = float(work_total.mean())
    row["company gained"] = float(behaviour["social_gain"].mean())
    row["minutes socialising"] = float(social_time.mean())
    return {"controller": label, "training_seed": seed, "layout": layout_name, "episode": episode, **row}


METRICS = (*LINKS, *OUTCOME_LINKS, "pairwise JS divergence", "hunger", "fatigue", "socialise share", "work share", "new places",
           "work completed", "company gained", "minutes socialising")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=12)
    parser.add_argument("--first-seed", type=int, default=9301)
    parser.add_argument("--runs", default="experiments/runs/v3b")
    parser.add_argument("--suffix", default="", help="run-name suffix, e.g. -bc for warm-started runs")
    parser.add_argument("--output", type=Path, default=Path("experiments/v3_diversity.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    controllers = [("rules (memory)", None, "rules")]
    tag = args.suffix
    controllers += [("PPO shared rewards", s, f"{args.runs}/conditioned{tag}-{s}/actor.json") for s in SEEDS]
    controllers += [("PPO personality rewards", s, f"{args.runs}/conditioned-personal{tag}-{s}/actor.json") for s in SEEDS]
    if tag:
        controllers += [("imitation only (personality)", s, f"{args.runs}/conditioned-personal{tag}-{s}/actor-bc.json") for s in SEEDS]
    episodes = range(args.first_seed, args.first_seed + args.episodes)
    with tempfile.TemporaryDirectory() as temporary:
        unseen = Path(temporary) / "city42.json"
        unseen.write_text(generate_city(CityConfig(seed=42)).model_dump_json(), encoding="utf-8")
        jobs = [(label, seed, source, name, layout, e) for name, layout in (("training layout", None), ("unseen layout (seed 42)", str(unseen)))
                for label, seed, source in controllers for e in episodes]
        with Pool(10) as pool:
            rows = pool.map(play, jobs, chunksize=3)

    table = {}
    for row in rows:
        table.setdefault(row["layout"], {}).setdefault(row["controller"], {}).setdefault(row["episode"], []).append(row)
    means = {layout: {c: {e: {m: float(np.mean([r[m] for r in batch])) for m in METRICS} for e, batch in eps.items()}
                      for c, eps in cs.items()} for layout, cs in table.items()}
    rng = np.random.default_rng(2026)
    summary, tests = {}, {}
    for layout, cs in means.items():
        summary[layout] = {c: {m: float(np.mean([v[m] for v in eps.values()])) for m in METRICS} for c, eps in cs.items()}
        new, old = cs["PPO personality rewards"], cs["PPO shared rewards"]
        tests[layout] = {m: paired(np.array([new[e][m] for e in sorted(new)]), np.array([old[e][m] for e in sorted(new)]), rng)
                         for m in METRICS}
    args.output.write_text(json.dumps({"seconds": round(time.perf_counter() - started, 1), "episode_seeds": list(episodes),
                                       "summary": summary, "personality_minus_shared": tests, "episodes": rows}, indent=1) + "\n",
                           encoding="utf-8")
    for layout in summary:
        print(f"\n{layout}")
        for c, values in summary[layout].items():
            print(f"  {c:30s}", "  ".join(f"{m}={v:.3f}" for m, v in values.items()))
        for m, r in tests[layout].items():
            print(f"    diff {m:34s} {r['mean_difference']:+.3f} CI [{r['ci95'][0]:+.3f}, {r['ci95'][1]:+.3f}] p={r['p_permutation']:.4f}")


if __name__ == "__main__":
    main()
