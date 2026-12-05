"""Round 8: a week in the society. How does the community change over time?

    python -m evaluation.evaluate_multiday

Each run is one persistent town of 12 residents for 7 simulated days (2,520 decisions each): nobody
is reset, so relationships, beliefs, reputations and commitments carry over. Held-out seeds
11001-11006 on the game's layout. At the end of each day the friendship graph (directed edge when
a resident's friendship towards another exceeds 0.3) is analysed with NetworkX:

- edges, reciprocity, friendships formed and dissolved since the previous day, Jaccard stability;
- clustering and communities (greedy modularity on mutual friendships), modularity;
- isolation: residents with no friendship in either direction;
- reputation: spread of the mean respect each resident receives from others;
- information propagation: warnings, unwell news passed on, invitations;
- reciprocal cooperation: help given back to someone who had helped you;
- commitments kept and broken, individual and community wellbeing.

The log separates scripted circumstances (illness, lost property, closures, shifts, scheduled
gatherings) from resident-initiated activity (gatherings residents organise) and decision outcomes.
"""

from __future__ import annotations

import argparse
import json
import time
from multiprocessing import Pool
from pathlib import Path

import networkx as nx
import numpy as np

from agents.resident_actor import ResidentActor
from environments.social_town import SocialTown
from evaluation.evaluate_v2 import paired
from simulation.minds import FRIEND

DAY = 360
RUNS = Path("experiments/runs/v8")


def controllers():
    return [("rules (round 7)", "rules"), ("cooperative teacher", "teacher"),
            ("MAPPO round 6 (shipped)", "frontend/public/models/residents-ppo.json"),
            *[(f"PPO multi-objective seed {s}", str(RUNS / f"moo-{s}/actor.json")) for s in (7, 21, 43)]]


def graph(world) -> nx.DiGraph:
    g = nx.DiGraph()
    g.add_nodes_from(r.id for r in world.residents)
    for r in world.residents:
        for other, edge in r.relationships.items():
            if edge.friendship > FRIEND:
                g.add_edge(r.id, other, weight=edge.friendship)
    return g


def snapshot(world, g: nx.DiGraph, previous: set | None) -> dict:
    edges = set(g.edges())
    mutual = nx.Graph([(a, b) for a, b in edges if (b, a) in edges])
    mutual.add_nodes_from(g.nodes())
    communities = list(nx.community.greedy_modularity_communities(mutual)) if mutual.number_of_edges() else []
    respect = [np.mean([world.minds[o].ties[r.id].respect for o in range(len(world.residents)) if r.id in world.minds[o].ties] or [0.5])
               for r in world.residents]
    isolated = sum(1 for n in g.nodes() if g.degree(n) == 0)
    return {
        "friend_edges": len(edges),
        "reciprocity": nx.reciprocity(g) if edges else 0.0,
        "formed": len(edges - previous) if previous is not None else len(edges),
        "dissolved": len(previous - edges) if previous is not None else 0,
        "stability_jaccard": (len(edges & previous) / len(edges | previous)) if previous and (edges | previous) else float("nan"),
        "clustering": nx.average_clustering(mutual) if mutual.number_of_edges() else 0.0,
        "communities": len([c for c in communities if len(c) > 1]),
        "modularity": nx.community.modularity(mutual, communities) if communities else 0.0,
        "isolated": isolated,
        "reputation_sd": float(np.std(respect)),
        "wellbeing": float(np.mean([world.wellbeing(r) for r in world.residents])),
        "wellbeing_min": float(np.min([world.wellbeing(r) for r in world.residents])),
        "loneliness": float(np.mean([r.loneliness for r in world.residents])),
    }


def play(job):
    label, source, episode, days = job
    town = SocialTown(count=12, horizon=DAY * days)
    rng = np.random.default_rng(episode)
    actor = ResidentActor(Path(source)) if source.endswith(".json") else None
    obs, _ = town.reset(seed=episode, options={"hour": 6.0})
    agents = town.possible_agents
    w = town.world
    daily, previous, step = [], None, 0
    counted: dict = {}
    while town.agents:
        if actor is None:
            actions = [(town.rules if source == "rules" else town.teacher)[a] for a in agents]
        else:
            actions = [int(rng.choice(len(p), p=p / p.sum())) for p in actor.probabilities(np.stack([obs[a] for a in agents]))]
        obs, *_ = town.step(dict(zip(agents, actions, strict=True)))
        step += 1
        if step % DAY == 0:
            g = graph(w)
            row = snapshot(w, g, previous)
            previous = set(g.edges())
            now = dict(w.counts)
            row.update({k: v - counted.get(k, 0) for k, v in now.items()})
            counted = now
            daily.append(row)
    helps = [e for e in w.log if e["kind"] == "help"]
    pairs = {(e["helper"], e["recipient"]) for e in helps}
    reciprocal = sum(1 for a, b in pairs if (b, a) in pairs) / len(pairs) if pairs else float("nan")
    origins: dict = {}
    for e in w.log + (town.town_events.log if town.town_events else []):
        origins[e.get("origin", "scripted circumstance")] = origins.get(e.get("origin", "scripted circumstance"), 0) + 1
    ev = town.event_metrics()
    return {"controller": label, "episode": episode, "daily": daily, "reciprocal_help_pairs": reciprocal,
            "origins": origins, "events": {k: v for k, v in ev.items() if isinstance(v, (int, float))},
            "friends_final": float(np.mean([sum(1 for e in r.relationships.values() if e.friendship > FRIEND) for r in w.residents]))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=6)
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--output", type=Path, default=Path("experiments/v8_multiday.json"))
    args = parser.parse_args()
    started = time.perf_counter()
    episodes = list(range(11001, 11001 + args.episodes))
    jobs = [(label, src, e, args.days) for label, src in controllers() for e in episodes]
    with Pool(11) as pool:
        rows = pool.map(play, jobs)
    summary: dict = {}
    for label, _ in controllers():
        mine = [r for r in rows if r["controller"] == label]
        keys = [k for k in mine[0]["daily"][0] if isinstance(mine[0]["daily"][0][k], (int, float))]
        summary[label] = {"by_day": {k: [float(np.nanmean([r["daily"][d].get(k, 0) for r in mine])) for d in range(args.days)]
                                     for k in keys},
                          "reciprocal_help_pairs": float(np.nanmean([r["reciprocal_help_pairs"] for r in mine])),
                          "friends_final": float(np.mean([r["friends_final"] for r in mine]))}
    # Learned seeds pooled into one controller for tests (episode = unit).
    def per_episode(label_prefix, metric, day=-1):
        vals = []
        for e in episodes:
            mine = [r for r in rows if r["controller"].startswith(label_prefix) and r["episode"] == e]
            vals.append(np.mean([r["daily"][day].get(metric, 0) for r in mine]))
        return np.array(vals)
    rng = np.random.default_rng(2026)
    tests = {}
    for metric in ("friend_edges", "reciprocity", "isolated", "wellbeing", "clustering"):
        tests[f"day 7 {metric}: PPO multi-objective - round 6 MAPPO"] = paired(per_episode("PPO multi-objective", metric),
                                                                             per_episode("MAPPO round 6", metric), rng)
        tests[f"day 7 {metric}: PPO multi-objective - rules"] = paired(per_episode("PPO multi-objective", metric),
                                                                     per_episode("rules", metric), rng)
    args.output.write_text(json.dumps({"seconds": round(time.perf_counter() - started, 1), "episodes": episodes, "days": args.days,
                                       "summary": summary, "tests": tests, "rows": rows}, indent=1) + "\n", encoding="utf-8")
    for label, s in summary.items():
        d = s["by_day"]
        print(f"{label:34s} edges {[round(x, 1) for x in d['friend_edges']]} recip {d['reciprocity'][-1]:.2f} "
              f"isolated {d['isolated'][-1]:.1f} comm {d['communities'][-1]:.1f} wellbeing {d['wellbeing'][-1]:.3f} "
              f"help-recip {s['reciprocal_help_pairs']:.2f}")
    for k, r in tests.items():
        print(f"{k:60s} {r['mean_difference']:+.3f} [{r['ci95'][0]:+.3f}, {r['ci95'][1]:+.3f}] p={r['p_permutation']:.4f}")


if __name__ == "__main__":
    main()
