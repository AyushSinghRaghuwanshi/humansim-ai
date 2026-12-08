"""Train a family actor from scratch or compare it with balanced imitation followed by MAPPO."""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch

from environments.social_town import ChoiceTown, CommunityTown, FamilyTown, HoursTown
from simulation.family_decisions import CHILD_LEVEL, FAMILY_NEEDS_REVISION, PHYSICAL_SCALE
from training.curriculum import POPULATIONS, STAGES, TRAIN_LAYOUTS, layout_path
from training.mappo import actor_from_json, collect, critic, ppo_update
from training.train_social import export, imitate, make_actor


def demonstrations(rng, town, samples):
    rows, labels = [], []
    while len(labels) < samples:
        observations, _ = town.reset(seed=int(rng.integers(1 << 30)))
        while town.agents and len(labels) < samples:
            actions = dict(town.teacher)
            rows.extend(observations[a] for a in town.agents)
            labels.extend(actions[a] for a in town.agents)
            observations, *_ = town.step(actions)
    return np.stack(rows[:samples]), np.asarray(labels[:samples])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--demonstrations", type=int, default=48_000)
    parser.add_argument("--steps", type=int, default=131_072)
    parser.add_argument("--days", type=int, default=2)
    parser.add_argument("--horizon", type=int, help="Override episode length for smoke tests")
    action_set = parser.add_mutually_exclusive_group()
    action_set.add_argument("--expanded", action="store_true", help="Use the British town and the expanded family actions")
    action_set.add_argument("--choose-targets", action="store_true", help="Learn the person or place as well as the activity")
    action_set.add_argument("--communities", action="store_true", help="Learn invitations and meetups with venue observations")
    start = parser.add_mutually_exclusive_group()
    start.add_argument("--from-scratch", action="store_true", help="Train with MAPPO alone and no teacher queries")
    start.add_argument("--warm-start", type=Path, help="Load an archived imitation actor for a matched comparison")
    rewards = parser.add_mutually_exclusive_group()
    rewards.add_argument("--needs-reward", dest="needs_reward", action="store_true", help="Use social, family and physical need changes (default)")
    rewards.add_argument("--archived-reward", dest="needs_reward", action="store_false", help="Reproduce the registered schema 5 scorer")
    parser.set_defaults(needs_reward=True)
    parser.add_argument("--run-dir", type=Path, default=Path("experiments/runs/family"))
    parser.add_argument("--commit-trips", action="store_true", help="With --expanded, a chosen trip carries on until arrival")
    parser.add_argument("--collect-children", action="store_true",
                        help="With --expanded, a child waits at school until a parent collects them")
    args = parser.parse_args()
    if (args.commit_trips or args.collect_children) and not args.expanded:
        parser.error("trip commitment and collecting children are defined for the expanded town")
    if args.expanded and not args.from_scratch:
        parser.error("the expanded action set trains from scratch")
    explicit_targets = args.choose_targets or args.communities
    if explicit_targets and (not args.from_scratch or not args.needs_reward):
        parser.error("target choice training requires --from-scratch with the needs reward")
    if min(args.days, args.steps, args.demonstrations) < 1 or (args.horizon is not None and args.horizon < 1):
        parser.error("days, steps, demonstrations and horizon must be positive")
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)
    rng = np.random.default_rng(args.seed)
    horizon = args.horizon or 360 * args.days
    started = time.perf_counter()
    if args.communities:
        town_type, prefix = CommunityTown, "communities"
    elif args.choose_targets:
        town_type, prefix = ChoiceTown, "choices"
    elif args.expanded:
        town_type, prefix = HoursTown, "expanded"
    else:
        town_type = FamilyTown
        prefix = "scratch" if args.from_scratch else "warm" if args.warm_start else "seed"
    schema = town_type.observation_schema
    input_count, action_count = len(schema["features"]), len(schema["actions"])
    actor = make_actor(input_count, action_count)
    if args.warm_start:
        actor = actor_from_json(args.warm_start)
        if actor[0].in_features != input_count or actor[-1].out_features != action_count:
            parser.error("the warm-start actor does not match the training schema")
    run = args.run_dir / f"{prefix}-{args.seed}"
    common = {"seed": args.seed, "team_weight": 0.25, **({"commit_trips": True} if args.commit_trips else {}),
              **({"collect_children": True} if args.collect_children else {})}
    needs_metadata = ({"family_needs_revision": FAMILY_NEEDS_REVISION, "physical_scale": PHYSICAL_SCALE,
                       "child_level": CHILD_LEVEL}
                      if args.needs_reward else {})
    warm_start = str(args.warm_start) if args.warm_start else None
    if not args.from_scratch and args.warm_start is None:
        baseline = town_type(count=12, horizon=horizon)
        rows, labels = demonstrations(rng, baseline, args.demonstrations)
        warm_start = imitate(actor, rows, labels, balanced=True, seed=args.seed)
        export(actor, run / "imitation.json", {**common, "algorithm": "Balanced family imitation", "steps": 0}, schema)
        print(json.dumps({"imitation": warm_start}), flush=True)
    torch.manual_seed(args.seed)
    value = critic(input_count * 3 + 1)
    actor_opt = torch.optim.Adam(actor.parameters(), lr=1e-4)
    critic_opt = torch.optim.Adam(value.parameters(), lr=5e-4)
    towns = {}
    done, history = 0, []
    while done < args.steps:
        fraction = done / args.steps
        if args.from_scratch or args.needs_reward:
            stage = 0 if fraction < 0.2 else 2 if fraction < 0.4 else 4 if fraction < 0.7 else 6
        else:
            stage = 2 if fraction < 0.35 else 4 if fraction < 0.7 else 6
        _, variation, varied = STAGES[stage]
        layout = TRAIN_LAYOUTS[int(rng.integers(len(TRAIN_LAYOUTS)))] if varied else None
        count = int(rng.choice(POPULATIONS)) if varied else 12
        key = stage, layout, count
        if key not in towns:
            if explicit_targets:
                options = {"practice_pickups": stage == 0}
                episode_length = min(horizon, {0: 90, 2: 180}.get(stage, horizon))
            else:
                options = {"needs_reward": args.needs_reward, "plans": variation.plans and not args.needs_reward}
                if args.commit_trips:
                    options["commit_trips"] = True
                if args.collect_children:
                    options["collect_children"] = True
                if not args.expanded:
                    options["publish_baselines"] = not (args.from_scratch or args.warm_start)
                episode_length = horizon
            theme = "british" if args.expanded or explicit_targets else "coastal"
            towns[key] = town_type(count=count, horizon=episode_length, layout=layout_path(layout, theme=theme),
                                    team_weight=common["team_weight"], variation=variation,
                                    events=variation.events, closures=variation.closures, **options)
        town = towns[key]
        batch, stats = collect(lambda: town, actor, value, True, rng, 1)
        done += ppo_update(actor, value, actor_opt, critic_opt, batch, train_actor=bool(history))
        report = {"steps": done, "stage": STAGES[stage][0], **stats, "value_loss": batch["v_loss"]}
        history.append(report)
        print(json.dumps(report), flush=True)
    algorithm = "Family MAPPO from scratch" if args.from_scratch else "Family MAPPO from balanced imitation"
    export(actor, run / "actor.json", {**common, **needs_metadata, "algorithm": algorithm, "steps": done}, schema)
    report = {**common, "horizon": horizon, "steps": done, "seconds": time.perf_counter() - started,
              "imitation": warm_start, "needs_reward": args.needs_reward, **needs_metadata, "updates": history}
    (run / "training.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
