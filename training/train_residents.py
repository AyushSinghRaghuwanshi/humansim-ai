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
}
VARIANTS = ("conditioned", "basic", "no-memory")


def mask_for(variant: str) -> tuple[int, ...]:
    if variant == "basic":
        return tuple(sorted(index for indices in GROUPS.values() for index in indices))
    return GROUPS["memory"] if variant == "no-memory" else ()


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
    parser.add_argument("--personal-rewards", action="store_true",
                        help="Weight social, work and novelty rewards by each resident's personality")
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
    team = (f"-team{args.team_weight:g}" if args.team_weight else "") + ("-personal" if args.personal_rewards else "")
    run = (args.run_dir or default_dir) / f"{args.variant}{team}-{args.seed}"
    run.mkdir(parents=True, exist_ok=True)
    town = ResidentTown(count, horizon=ASSISTANCE_HORIZON if args.scenario == "assistance" else 360,
                        layout=args.layout, scenario=args.scenario, assistance_credit=args.assistance_credit,
                        team_weight=args.team_weight, personal_rewards=args.personal_rewards)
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
        before = model.num_timesteps
        started = time.perf_counter()
        model.learn(total_timesteps=steps, callback=checkpoint, reset_num_timesteps=not args.resume,
                    tb_log_name=args.variant)
        seconds = time.perf_counter() - started
        trained = model.num_timesteps - before
        model.save(run / "checkpoint")
        artifact = args.export or run / "actor.json"
        export_actor(model, town.schema, args.variant, artifact, model.num_timesteps, args.seed)
        results = {"variant": args.variant, "team_weight": args.team_weight, "personal_rewards": args.personal_rewards, "scenario": args.scenario, "assistance_credit": args.assistance_credit,
                   "seed": args.seed, "residents": count, "steps": model.num_timesteps,
                   "trained_steps": trained, "seconds": round(seconds, 3), "samples_per_second": round(trained / seconds, 1),
                   "town_steps_per_second": round(trained / count / seconds, 1)}
        (run / "training.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(results), flush=True)
    finally:
        env.close()


if __name__ == "__main__":
    main()
