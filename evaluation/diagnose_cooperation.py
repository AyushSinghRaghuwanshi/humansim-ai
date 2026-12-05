"""Round 8 audit: why learned cooperation stays near zero.

    python -m evaluation.diagnose_cooperation

Plays held-out days (seeds 9901-9908, game layout, 12 residents, plans, closures and every town
event) with the rules, the round 5 imitation actor and the round 6 MAPPO actor (the shipped
default), and follows every decision where cooperation was possible:

- help opportunity: someone in view is unwell (the `need for help nearby` input is 1);
- inform opportunity: someone in view is walking to a café this resident knows is shut.

For each opportunity it records what the controller chose, the policy's probability of the
cooperative action, whether the commitment layer let the choice through, whether help was
actually delivered, and what competed with it (hunger, fatigue, work shift, a plan slot). It
also measures how rare the cooperative label is in the imitation data and what helping is worth
in reward compared with the alternatives. The output feeds the diagnosis in AI_RESEARCH.md.
"""

from __future__ import annotations

import argparse
import json
from multiprocessing import Pool
from pathlib import Path

import numpy as np

from agents.resident_actor import ResidentActor
from environments.resident_town import ResidentTown
from simulation.events import KINDS, Variation
from simulation.residents import Action

CONTROLLERS = {
    "rules": None,
    "imitation start (round 5)": "experiments/runs/v5/conditioned-personal-bc-plans-7/actor-bc.json",
    "MAPPO (round 6, shipped)": "frontend/public/models/residents-ppo.json",
}
EVAL = Variation(plans=True, closures=True, events=KINDS)


def play(job):
    label, source, episode = job
    town = ResidentTown(count=12, horizon=360, personal_rewards=True, team_weight=0.5, variation=EVAL)
    rng = np.random.default_rng(episode)
    actor = ResidentActor(Path(source)) if source else None
    obs, _ = town.reset(seed=episode, options={"hour": 6.0})
    agents = town.possible_agents
    out = {k: 0.0 for k in (
        "decisions", "help_opportunities", "help_chosen", "help_probability", "help_accepted", "help_delivered_steps",
        "competing_hunger", "competing_fatigue", "competing_shift", "competing_plan", "low_empathy",
        "inform_opportunities", "inform_chosen", "inform_probability", "informs_delivered",
        "helper_reward_while_helping", "steps_helping", "reward_other_steps", "other_steps")}
    while town.agents:
        world = town.world
        rows = town.rows
        if actor is None:
            actions = [town.rules[a] for a in agents]
            probs = None
        else:
            x = np.stack([obs[a] for a in agents])
            probs = actor.probabilities(x)
            actions = [int(rng.choice(len(p), p=p / p.sum())) for p in probs]
        before_assists = [r.assists for r in world.residents]
        before_reward = [r.reward for r in world.residents]
        before_informs = [r.informs for r in world.residents]
        opportunity = []
        for i, (r, row) in enumerate(zip(world.residents, rows, strict=True)):
            out["decisions"] += 1
            help_op = row.senses.needs_help is not None and not r.indoors
            inform_op = row.senses.informee is not None and not r.indoors
            opportunity.append(help_op)
            if help_op:
                out["help_opportunities"] += 1
                out["help_chosen"] += actions[i] == Action.HELP
                out["help_probability"] += float(probs[i][Action.HELP]) if probs is not None else float(actions[i] == Action.HELP)
                out["competing_hunger"] += r.hunger > 0.45
                out["competing_fatigue"] += r.fatigue > 0.62 or r.energy < 0.34
                out["competing_shift"] += r.shift <= world.hour < r.shift + 8 and r.work_done < 0.93
                out["competing_plan"] += world.plan_slot(r) is not None
                out["low_empathy"] += r.traits[6] <= 0.5
            if inform_op:
                out["inform_opportunities"] += 1
                out["inform_chosen"] += actions[i] == Action.INFORM
                out["inform_probability"] += float(probs[i][Action.INFORM]) if probs is not None else float(actions[i] == Action.INFORM)
        chose_help = [a == Action.HELP for a in actions]
        obs, *_ = town.step(dict(zip(agents, actions, strict=True)))
        for i, r in enumerate(world.residents):
            if chose_help[i] and opportunity[i]:
                out["help_accepted"] += r.action == Action.HELP
            gained = r.assists - before_assists[i]
            reward = r.reward - before_reward[i]
            if gained > 0:
                out["help_delivered_steps"] += 1
                out["helper_reward_while_helping"] += reward
                out["steps_helping"] += 1
            else:
                out["reward_other_steps"] += reward
                out["other_steps"] += 1
            out["informs_delivered"] += r.informs - before_informs[i]
    out.update({f"event_{k}": v for k, v in town.event_metrics().items()})
    return label, episode, out


def imitation_label_share(samples: int = 40_000) -> dict:
    """How often the rule (the imitation teacher) says Help or Inform."""
    town = ResidentTown(count=12, horizon=360, personal_rewards=True, variation=EVAL)
    obs, _ = town.reset(seed=1)
    counts = np.zeros(len(Action))
    opp = np.zeros(2)
    n = 0
    rng = np.random.default_rng(1)
    while n < samples:
        if not town.agents:
            obs, _ = town.reset(seed=int(rng.integers(1 << 30)))
        for r, row in zip(town.world.residents, town.rows, strict=True):
            opp[0] += row.senses.needs_help is not None
            opp[1] += row.senses.informee is not None
        actions = {a: town.rules[a] for a in town.agents}
        for a in actions.values():
            counts[a] += 1
        n += len(actions)
        obs, *_ = town.step(actions)
    return {"samples": int(n), "label_share": {Action(i).name: round(c / n, 5) for i, c in enumerate(counts)},
            "help_opportunity_share": round(opp[0] / n, 5), "inform_opportunity_share": round(opp[1] / n, 5)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--episodes", type=int, default=8)
    parser.add_argument("--output", type=Path, default=Path("experiments/v8_cooperation_diagnosis.json"))
    args = parser.parse_args()
    jobs = [(label, src, 9901 + e) for label, src in CONTROLLERS.items() for e in range(args.episodes)]
    with Pool(min(10, len(jobs))) as pool:
        results = pool.map(play, jobs)
    summary = {}
    for label in CONTROLLERS:
        rows = [o for l, _, o in results if l == label]
        tot = {k: float(np.nansum([r.get(k, 0) for r in rows])) for k in rows[0]}
        h = max(tot["help_opportunities"], 1)
        f = max(tot["inform_opportunities"], 1)
        summary[label] = {
            "help_opportunities_per_resident_day": tot["help_opportunities"] / (len(rows) * 12),
            "share_of_decisions_with_help_opportunity": tot["help_opportunities"] / tot["decisions"],
            "p_help_given_opportunity": tot["help_probability"] / h,
            "help_chosen_rate": tot["help_chosen"] / h,
            "help_choice_accepted_by_commitments": tot["help_accepted"] / max(tot["help_chosen"], 1),
            "opportunities_with_hunger_over_0.45": tot["competing_hunger"] / h,
            "opportunities_tired": tot["competing_fatigue"] / h,
            "opportunities_during_unfinished_shift": tot["competing_shift"] / h,
            "opportunities_with_low_empathy": tot["low_empathy"] / h,
            "help_delivery_steps_per_episode": tot["help_delivered_steps"] / len(rows),
            "helper_reward_per_step_while_helping": tot["helper_reward_while_helping"] / max(tot["steps_helping"], 1),
            "reward_per_step_otherwise": tot["reward_other_steps"] / max(tot["other_steps"], 1),
            "inform_opportunities_per_resident_day": tot["inform_opportunities"] / (len(rows) * 12),
            "p_inform_given_opportunity": tot["inform_probability"] / f,
            "informs_delivered_per_episode": tot["informs_delivered"] / len(rows),
            "ill_residents_helped": float(np.nanmean([r.get("event_helped_share", np.nan) for r in rows])),
        }
    data = {"episodes": [9901 + e for e in range(args.episodes)], "summary": summary,
            "imitation_data": imitation_label_share(), "rows": [{"controller": l, "episode": e, **o} for l, e, o in results]}
    args.output.write_text(json.dumps(data, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({"summary": summary, "imitation_data": data["imitation_data"]}, indent=1))


if __name__ == "__main__":
    main()
