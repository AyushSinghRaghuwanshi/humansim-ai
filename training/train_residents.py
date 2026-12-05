"""Train, resume and export a shared PPO actor. Invoke from the repository root."""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import CheckpointCallback

from environments.resident_town import ResidentTown
from environments.shared_vec_env import SharedVecEnv
from simulation.assistance import ASSISTANCE_HORIZON

PROFILES = {"smoke": (8192, 12, 32), "laptop": (65536, 16, 64), "extended": (524288, 24, 128)}
GROUPS = {
    "personality": tuple(range(8)),
    "emotions": tuple(range(12, 20)),
    "social": (20, 21, 22, 23, 56),
    "memory": (24, 25, 53, 54),
    "plan": tuple(range(57, 66)),
}
VARIANTS = ("conditioned", "basic", "no-memory")


def mask_for(variant: str) -> tuple[int, ...]:
    if variant == "basic":
        return tuple(sorted(index for indices in GROUPS.values() for index in indices))
    return GROUPS["memory"] if variant == "no-memory" else ()


def imitate_rules(model, town, mask, samples, seed, epochs=6, batch=512, lr=1e-3):
    """Behaviour cloning: fit the actor to the rule controller before PPO.

    Random exploration almost never strings together "go to work, stay for hours" or "two people
    choose to chat side by side", so PPO never sees those rewards. Starting from a policy that
    already does them lets PPO judge them on their merits. Returns the final cross-entropy and
    how often the actor's most likely action matches the rule.
    """
    rows, labels = [], []
    rng = np.random.default_rng(seed)
    observations, _ = town.reset(seed=seed)
    while len(labels) < samples:
        if not town.agents:
            observations, _ = town.reset(seed=int(rng.integers(0, 2**31)))
        world = town.world
        actions = {agent: int(world.rule(r, row)) for agent, r, row in zip(town.agents, world.residents, town.rows, strict=True)}
        for agent in town.agents:
            rows.append(observations[agent])
            labels.append(actions[agent])
        observations, *_ = town.step(actions)
    x = np.stack(rows[:samples]).astype(np.float32)
    x[:, list(mask)] = 0.5
    y = np.asarray(labels[:samples])
    policy = model.policy
    optimiser = torch.optim.Adam(policy.parameters(), lr=lr)
    xt, yt = torch.as_tensor(x), torch.as_tensor(y)
    for _ in range(epochs):
        order = torch.randperm(len(yt))
        for start in range(0, len(yt), batch):
            index = order[start:start + batch]
            _, log_prob, _ = policy.evaluate_actions(xt[index], yt[index])
            loss = -log_prob.mean()
            optimiser.zero_grad()
            loss.backward()
            optimiser.step()
    with torch.no_grad():
        distribution = policy.get_distribution(xt)
        agreement = float((distribution.distribution.probs.argmax(dim=1) == yt).float().mean())
        loss = float(-distribution.log_prob(yt).mean())
    return {"samples": int(len(yt)), "cross_entropy": round(loss, 4), "agreement": round(agreement, 4)}


def export_actor(model, schema, variant, destination, steps, seed):
    actor = model.policy
    layers = [*actor.mlp_extractor.policy_net, actor.action_net]
    dense = []
    for index, layer in enumerate(layers):
        if isinstance(layer, torch.nn.Tanh):
            continue
        if not isinstance(layer, torch.nn.Linear):
            raise ValueError(f"Unsupported actor layer {layer}")
        dense.append({
            "weights": layer.weight.detach().cpu().tolist(), "bias": layer.bias.detach().cpu().tolist(),
            "activation": "linear" if index == len(layers) - 1 else "tanh",
        })
    sample = np.linspace(0.05, 0.95, len(schema["features"]), dtype=np.float32)
    sample[list(mask_for(variant))] = 0.5
    with torch.no_grad():
        tensor, _ = actor.obs_to_tensor(sample)
        probs = actor.get_distribution(tensor).distribution.probs.cpu().numpy()[0]
    artifact = {
        **schema, "variant": variant, "algorithm": "parameter-sharing PPO", "steps": steps, "seed": seed,
        "scenario": getattr(model, "resident_scenario", "town"),
        "assistance_credit": getattr(model, "resident_assistance_credit", 0),
        "team_weight": getattr(model, "resident_team_weight", 0),
        "personal_rewards": getattr(model, "resident_personal_rewards", False),
        "plans": getattr(model, "resident_plans", False),
        "mask": mask_for(variant), "layers": dense, "parity": {"observation": sample.tolist(), "probabilities": probs.tolist()},
    }
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    temporary.write_text(json.dumps(artifact, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf-8")
    temporary.replace(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=PROFILES, default="smoke")
    parser.add_argument("--variant", choices=VARIANTS, default="conditioned")
    parser.add_argument("--team-weight", type=float, default=0,
                        help="Share of each reward taken from the town's mean reward (0 = individual)")
    parser.add_argument("--imitate", type=int, default=0,
                        help="Behaviour-clone this many rule decisions before PPO (0 = off)")
    parser.add_argument("--personal-rewards", action="store_true",
                        help="Weight social, work and novelty rewards by each resident's personality")
    parser.add_argument("--plans", action="store_true", help="Give residents procedural day plans (schema 3, reward revision 9)")
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--steps", type=int)
    parser.add_argument("--layout", type=Path)
    parser.add_argument("--run-dir", type=Path)
    parser.add_argument("--scenario", choices=("town", "assistance"), default="town")
    parser.add_argument("--assistance-credit", type=float, default=0,
                        help="Extra reward per point of health restored, with earlier incidents during training")
    parser.add_argument("--resume", type=Path)
    parser.add_argument("--export", type=Path)
    args = parser.parse_args()
    planned, count, rollout = PROFILES[args.profile]
    steps = args.steps if args.steps is not None else planned
    if steps < 1:
        parser.error("--steps must be positive")

    torch.set_num_threads(1)
    if args.scenario == "town":
        default_dir = Path("experiments/runs")
    else:
        default_dir = Path("experiments/runs") / ("assistance-curriculum" if args.assistance_credit else "assistance")
    team = (f"-team{args.team_weight:g}" if args.team_weight else "") + ("-personal" if args.personal_rewards else "") + ("-bc" if args.imitate else "") + ("-plans" if args.plans else "")
    run = (args.run_dir or default_dir) / f"{args.variant}{team}-{args.seed}"
    run.mkdir(parents=True, exist_ok=True)
    town = ResidentTown(count, horizon=ASSISTANCE_HORIZON if args.scenario == "assistance" else 360,
                        layout=args.layout, scenario=args.scenario, assistance_credit=args.assistance_credit,
                        team_weight=args.team_weight, personal_rewards=args.personal_rewards,
                        plans="procedural" if args.plans else None)
    env = SharedVecEnv(town, mask_for(args.variant))
    checkpoint = CheckpointCallback(save_freq=max(rollout, math.ceil(steps / count / 4)), save_path=str(run),
                                    name_prefix=f"ppo_{args.variant}")
    try:
        if args.resume:
            model = PPO.load(args.resume, env=env, device="cpu", tensorboard_log=str(run / "tensorboard"))
            if (getattr(model, "resident_variant", None) != args.variant or model.resident_schema != town.schema
                    or getattr(model, "resident_scenario", "town") != args.scenario
                    or getattr(model, "resident_assistance_credit", 0) != args.assistance_credit
                    or getattr(model, "resident_team_weight", 0) != args.team_weight
                    or getattr(model, "resident_personal_rewards", False) != args.personal_rewards):
                raise ValueError("Checkpoint variant, scenario or observation schema does not match this run")
        else:
            model = PPO(
                "MlpPolicy", env, n_steps=rollout, batch_size=128 if args.profile == "laptop" else 96, n_epochs=4, gamma=0.995,
                learning_rate=0.00045, ent_coef=0.023, policy_kwargs={"net_arch": [32, 32]},
                seed=args.seed, device="cpu", verbose=0, tensorboard_log=str(run / "tensorboard"),
            )
            model.resident_variant = args.variant
            model.resident_schema = town.schema
            model.resident_scenario = args.scenario
            model.resident_assistance_credit = args.assistance_credit
            model.resident_team_weight = args.team_weight
            model.resident_personal_rewards = args.personal_rewards
            model.resident_plans = args.plans
        imitation = None
        if args.imitate and not args.resume:
            imitation = imitate_rules(model, ResidentTown(count, horizon=360, layout=args.layout, personal_rewards=args.personal_rewards,
                                                   plans="procedural" if args.plans else None),
                                      mask_for(args.variant), args.imitate, args.seed)
            export_actor(model, town.schema, args.variant, run / "actor-bc.json", 1, args.seed)  # 1 step: an imitation-only actor
            print(json.dumps({"imitation": imitation}), flush=True)
        before = model.num_timesteps
        started = time.perf_counter()
        model.learn(total_timesteps=steps, callback=checkpoint, reset_num_timesteps=not args.resume,
                    tb_log_name=args.variant)
        seconds = time.perf_counter() - started
        trained = model.num_timesteps - before
        model.save(run / "checkpoint")
        artifact = args.export or run / "actor.json"
        export_actor(model, town.schema, args.variant, artifact, model.num_timesteps, args.seed)
        results = {"imitation": imitation, "variant": args.variant, "team_weight": args.team_weight, "personal_rewards": args.personal_rewards, "plans": args.plans, "scenario": args.scenario, "assistance_credit": args.assistance_credit,
                   "seed": args.seed, "residents": count, "steps": model.num_timesteps,
                   "trained_steps": trained, "seconds": round(seconds, 3), "samples_per_second": round(trained / seconds, 1),
                   "town_steps_per_second": round(trained / count / seconds, 1)}
        (run / "training.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(results), flush=True)
    finally:
        env.close()


if __name__ == "__main__":
    main()
