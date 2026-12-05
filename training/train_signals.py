"""Train the traffic-light controller with PPO and compare it with the timer and max-pressure.

    python -m training.train_signals --steps 300000 --seeds 7 21 43

For each training seed it writes experiments/runs/signals/seed-N/actor.json. It evaluates every
controller on the same held-out episodes (paired by episode seed) and writes
experiments/signals_evaluation.json. The actor of the first seed is copied to
frontend/public/models/signals-ppo.json when --ship is given. Picking a seed by its test score
would leak the test set, so the first seed is used whatever its score.
"""

from __future__ import annotations

import argparse
import json
import shutil
import time
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import PPO
from stable_baselines3.common.env_util import make_vec_env

from environments.junction import FEATURES, Junction, actuated_policy, fixed_policy
from evaluation.evaluate_v2 import paired

VERSION = 1
SHIPPED = Path("frontend/public/models/signals-ppo.json")


def export(model, path: Path, steps: int, seed: int):
    policy = model.policy
    layers = [m for m in policy.mlp_extractor.policy_net if hasattr(m, "weight")] + [policy.action_net]
    as_layer = lambda m: {"weight": m.weight.detach().cpu().numpy().round(6).tolist(),  # noqa: E731
                          "bias": m.bias.detach().cpu().numpy().round(6).tolist()}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"version": VERSION, "inputs": len(FEATURES), "features": list(FEATURES),
                                "actions": ["keep", "switch"], "activation": "tanh",
                                "hidden": [as_layer(m) for m in layers[:-1]], "output": as_layer(layers[-1]),
                                "training": {"algorithm": "PPO (stable-baselines3)", "steps": steps, "seed": seed,
                                             "environment": "environments/junction.py"}}) + "\n", encoding="utf-8")


def imitate(model, samples: int, seed: int, epochs: int = 20):
    """Behaviour-clone max pressure on the states it visits, before PPO. Only decision states
    count: elsewhere the action is ignored, so there is nothing to copy."""
    env, rng = Junction(), np.random.default_rng(seed)
    states, labels = [], []
    while len(states) < samples:
        obs, _ = env.reset(seed=int(rng.integers(1 << 30)))
        done = False
        while not done:
            action = actuated_policy(obs)
            if obs[5] > 0.5:
                states.append(obs)
                labels.append(action)
            obs, _, done, _, _ = env.step(action)
    x = torch.as_tensor(np.array(states[:samples]), dtype=torch.float32)
    y = torch.as_tensor(np.array(labels[:samples]))
    optimiser = torch.optim.Adam(model.policy.parameters(), lr=1e-3)
    for _ in range(epochs):
        for batch in torch.randperm(len(x)).split(512):
            _, log_prob, _ = model.policy.evaluate_actions(x[batch], y[batch])
            loss = -log_prob.mean()
            optimiser.zero_grad()
            loss.backward()
            optimiser.step()
    with torch.no_grad():
        agreement = float((model.policy.get_distribution(x).distribution.probs.argmax(1) == y).float().mean())
    return {"samples": int(len(x)), "agreement": round(agreement, 4), "switch_share": round(float(y.float().mean()), 4)}


def json_policy(path: Path):
    """The exported network, run the way the browser runs it (greedy argmax)."""
    spec = json.loads(path.read_text(encoding="utf-8"))
    layers = [(np.array(l["weight"]), np.array(l["bias"])) for l in spec["hidden"]]
    out = (np.array(spec["output"]["weight"]), np.array(spec["output"]["bias"]))

    def act(obs):
        x = np.asarray(obs, float)
        for w, b in layers:
            x = np.tanh(w @ x + b)
        logits = out[0] @ x + out[1]
        return int(logits[1] > logits[0])
    return act


def play(policy, seed: int):
    env = Junction()
    obs, _ = env.reset(seed=seed)
    done = False
    total = 0.0
    while not done:
        obs, reward, done, _, _ = env.step(policy(obs))
        total += reward
    s = env.stats
    people = s["served"] + s["crossed"]
    return {"reward": total, "car_wait_per_car": s["car_wait"] / max(s["served"], 1),
            "walker_wait_per_walker": s["walker_wait"] / max(s["crossed"], 1),
            "person_seconds_waiting": s["car_wait"] + s["walker_wait"], "served": s["served"], "crossed": s["crossed"],
            "switches": s["switches"], "people": people, "demand": env.total}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--steps", type=int, default=300_000)
    parser.add_argument("--seeds", type=int, nargs="+", default=[7, 21, 43])
    parser.add_argument("--episodes", type=int, default=60)
    parser.add_argument("--first-test-seed", type=int, default=50_000)
    parser.add_argument("--runs", type=Path, default=Path("experiments/runs/signals"))
    parser.add_argument("--output", type=Path, default=Path("experiments/signals_evaluation.json"))
    parser.add_argument("--ship", action="store_true")
    parser.add_argument("--imitate", type=int, default=0, help="behaviour-clone max pressure on this many decisions first")
    args = parser.parse_args()

    actors, training, imitation, cloned = {}, {}, {}, {}
    for seed in args.seeds:
        started = time.perf_counter()
        env = make_vec_env(Junction, n_envs=8, seed=seed)
        warm = args.imitate > 0
        model = PPO("MlpPolicy", env, seed=seed, n_steps=512, batch_size=1024, learning_rate=1e-4 if warm else 3e-4, gamma=0.99,
                    ent_coef=0.001 if warm else 0.005, policy_kwargs={"net_arch": [32, 32]}, verbose=0)
        if warm:
            imitation[seed] = imitate(model, args.imitate, seed)
            cloned[seed] = args.runs / f"seed-{seed}" / "actor-bc.json"
            export(model, cloned[seed], 0, seed)
            print(f"seed {seed}: imitation {imitation[seed]}", flush=True)
        model.learn(args.steps)
        path = args.runs / f"seed-{seed}" / "actor.json"
        export(model, path, args.steps, seed)
        actors[seed] = path
        training[seed] = round(time.perf_counter() - started, 1)
        print(f"seed {seed}: trained {args.steps} steps in {training[seed]} s")

    test = range(args.first_test_seed, args.first_test_seed + args.episodes)
    controllers = {"fixed 20 s": fixed_policy, "max pressure": actuated_policy}
    rows = {name: [play(p, s) for s in test] for name, p in controllers.items()}
    per_seed = {seed: [play(json_policy(path), s) for s in test] for seed, path in actors.items()}
    # PPO averaged over training seeds within each episode.
    average = lambda runs: [{k: float(np.mean([runs[seed][i][k] for seed in runs])) for k in runs[args.seeds[0]][i]}  # noqa: E731
                            for i in range(len(test))]
    rows["PPO"] = average(per_seed)
    if cloned:
        rows["imitation only"] = average({seed: [play(json_policy(path), s) for s in test] for seed, path in cloned.items()})
    metrics = ("person_seconds_waiting", "car_wait_per_car", "walker_wait_per_walker", "served", "switches")
    summary = {name: {m: float(np.mean([r[m] for r in rs])) for m in metrics} for name, rs in rows.items()}
    rng = np.random.default_rng(2026)
    tests = {}
    for baseline in ("fixed 20 s", "max pressure", *(("imitation only",) if cloned else ())):
        tests[f"PPO minus {baseline}"] = {m: paired(np.array([r[m] for r in rows["PPO"]]), np.array([r[m] for r in rows[baseline]]), rng)
                                          for m in metrics}
    # Where does it help? Split by demand.
    demand = np.array([r["demand"] for r in rows["fixed 20 s"]])
    bands = {"light (<0.08 cars/s)": demand < 0.08, "medium": (demand >= 0.08) & (demand < 0.15), "heavy (>=0.15)": demand >= 0.15}
    by_demand = {band: {name: float(np.mean([r["person_seconds_waiting"] for r, keep in zip(rs, mask) if keep]))
                        for name, rs in rows.items()} for band, mask in bands.items() if mask.any()}
    per_seed_summary = {seed: float(np.mean([r["person_seconds_waiting"] for r in rs])) for seed, rs in per_seed.items()}

    args.output.write_text(json.dumps({"training_steps": args.steps, "imitation": imitation, "training_seconds": training, "test_seeds": [test.start, test.stop - 1],
                                       "summary": summary, "paired_tests": tests, "person_seconds_by_demand": by_demand,
                                       "ppo_by_training_seed": per_seed_summary}, indent=1) + "\n", encoding="utf-8")
    for name, values in summary.items():
        print(f"{name:14s}", "  ".join(f"{m}={v:.1f}" for m, v in values.items()))
    for name, t in tests.items():
        r = t["person_seconds_waiting"]
        print(f"{name}: person-seconds diff {r['mean_difference']:+.1f} CI [{r['ci95'][0]:+.1f}, {r['ci95'][1]:+.1f}] p={r['p_permutation']:.4f} dz={r['cohens_dz']:.2f}")
    print("by demand", json.dumps(by_demand, indent=1))
    print("PPO per training seed", per_seed_summary)
    if args.ship:
        shutil.copy(actors[args.seeds[0]], SHIPPED)
        print(f"shipped seed {args.seeds[0]} to {SHIPPED}")


if __name__ == "__main__":
    main()
