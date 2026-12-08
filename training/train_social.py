"""Round 8: cooperative residents in the society (schema 4). See AI_RESEARCH.md, round 8.

    python -m training.train_social --condition bc --seed 7
    python -m training.train_social --condition moo --seed 7

The round 8 audit (evaluation/diagnose_cooperation.py) found that learned helping failed mainly
because imitation erased it: Help was 0.26% of the teacher's labels, and the cloned actor gave it
a 0.03% probability where the rules gave 27%, so PPO never experienced helping. Conditions:

- bc-plain: imitation of the cooperative teacher with an ordinary (unweighted) loss;
- bc: imitation with class-balanced weights (rare cooperative actions are not drowned out);
- individual: bc, then PPO on the resident's own wellbeing, goals, company and curiosity;
- team: bc, then PPO on own objectives mixed 50/50 with the town mean (round 6's credit scheme);
- moo: bc, then PPO on personality-weighted objectives, which include direct credit for health
  actually restored to someone else and for news someone actually needed, plus moral and
  community terms, mixed 25% with the town mean.

Every PPO condition uses the same learner as round 6 (training/mappo.py: centralised critic,
clipped PPO, conservative learning rate, critic-only first update).
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

from environments.social_town import SocialTown
from training.mappo import collect, critic, ppo_update

CONDITIONS = {
    "bc-plain": None,
    "bc": None,
    "individual": {"objectives": "individual", "team_weight": 0.0},
    "team": {"objectives": "individual", "team_weight": 0.5},
    "moo": {"objectives": "personal", "team_weight": 0.25},
}
HIDDEN = 64


def make_actor(inputs: int, outputs: int) -> nn.Sequential:
    return nn.Sequential(nn.Linear(inputs, HIDDEN), nn.Tanh(), nn.Linear(HIDDEN, HIDDEN), nn.Tanh(), nn.Linear(HIDDEN, outputs))


def demonstrations(samples: int, seed: int):
    """Teacher decisions on varied days: starting hours, all events, 8-16 residents."""
    rng = np.random.default_rng(seed)
    rows, labels, opportunity = [], [], []
    towns = {n: SocialTown(count=n, horizon=360) for n in (8, 12, 16)}
    while len(labels) < samples:
        town = towns[int(rng.choice((8, 12, 16)))]
        obs, _ = town.reset(seed=int(rng.integers(1 << 30)))
        while town.agents and len(labels) < samples:
            actions = dict(town.teacher)
            for a in town.agents:
                rows.append(obs[a])
                labels.append(actions[a])
            opportunity.extend(row.senses.needs_help is not None for row in town.rows)
            obs, *_ = town.step(actions)
    return np.stack(rows).astype(np.float32), np.asarray(labels), np.asarray(opportunity)


def imitate(actor, x, y, balanced: bool, seed: int, epochs: int = 12, batch: int = 1024, lr: float = 2e-3) -> dict:
    n_actions = actor[-1].out_features
    counts = np.bincount(y, minlength=n_actions).astype(np.float64)
    if balanced:
        # Square-root inverse frequency, capped: rare actions count more without dominating.
        weights = np.clip(np.sqrt(len(y) / (n_actions * np.maximum(counts, 1))), 0.5, 12.0)
    else:
        weights = np.ones(n_actions)
    loss_fn = nn.CrossEntropyLoss(weight=torch.as_tensor(weights, dtype=torch.float32))
    opt = torch.optim.Adam(actor.parameters(), lr=lr)
    xt, yt = torch.as_tensor(x), torch.as_tensor(y)
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        order = torch.randperm(len(yt), generator=g)
        for i in range(0, len(yt), batch):
            idx = order[i:i + batch]
            loss = loss_fn(actor(xt[idx]), yt[idx])
            opt.zero_grad()
            loss.backward()
            opt.step()
    with torch.no_grad():
        probs = torch.softmax(actor(xt), -1).numpy()
    return {"samples": int(len(y)), "balanced": balanced, "class_weights": weights.round(3).tolist(),
            "label_share": (counts / len(y)).round(5).tolist(), "agreement": float((probs.argmax(1) == y).mean())}


def export(actor: nn.Sequential, path: Path, info: dict, schema: dict | None = None):
    s = SocialTown.observation_schema if schema is None else schema
    linears = [m for m in actor if isinstance(m, nn.Linear)]
    layers = [{"weights": m.weight.detach().tolist(), "bias": m.bias.detach().tolist(),
               "activation": "linear" if i == len(linears) - 1 else "tanh"} for i, m in enumerate(linears)]
    sample = np.linspace(0.05, 0.95, len(s["features"]), dtype=np.float32)
    with torch.no_grad():
        probs = torch.softmax(actor(torch.as_tensor(sample[None])), -1)[0].tolist()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({**s, "variant": "conditioned", "mask": [], "layers": layers, **info,
                                "parity": {"observation": sample.tolist(), "probabilities": probs}},
                               separators=(",", ":")) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--condition", choices=tuple(CONDITIONS), required=True)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--demonstrations", type=int, default=240_000)
    parser.add_argument("--steps", type=int, default=262_144, help="PPO resident decisions")
    parser.add_argument("--residents", type=int, default=12)
    parser.add_argument("--run-dir", type=Path, default=Path("experiments/runs/v8"))
    args = parser.parse_args()
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)
    rng = np.random.default_rng(args.seed)
    run = args.run_dir / f"{args.condition}-{args.seed}"
    run.mkdir(parents=True, exist_ok=True)
    started = time.perf_counter()
    bc_path = args.run_dir / f"bc-{args.seed}" / "actor.json"
    town = SocialTown(count=args.residents, horizon=360)
    n_in, n_out = len(town.schema["features"]), len(town.schema["actions"])
    log: dict = {"condition": args.condition, "seed": args.seed}

    if args.condition in ("bc", "bc-plain") or not bc_path.exists():
        cache = args.run_dir / f"demonstrations-{args.seed}.npz"
        if cache.exists():
            d = np.load(cache)
            x, y, opp = d["x"], d["y"], d["opportunity"]
        else:
            x, y, opp = demonstrations(args.demonstrations, args.seed)
            np.savez_compressed(cache, x=x, y=y, opportunity=opp)
        actor = make_actor(n_in, n_out)
        stats = imitate(actor, x, y, balanced=args.condition != "bc-plain", seed=args.seed)
        with torch.no_grad():
            p = torch.softmax(actor(torch.as_tensor(x[opp])), -1).numpy()
        stats["p_help_given_opportunity"] = float(p[:, 7].mean()) if len(p) else None
        stats["teacher_help_given_opportunity"] = float((y[opp] == 7).mean()) if opp.any() else None
        log["imitation"] = stats
        print(json.dumps(stats)[:600], flush=True)
        if args.condition in ("bc", "bc-plain"):
            export(actor, run / "actor.json", {"algorithm": f"behaviour cloning ({'balanced' if args.condition == 'bc' else 'plain'})",
                                               "steps": 0, "seed": args.seed, "objectives": "n/a", "team_weight": 0})
            (run / "training.json").write_text(json.dumps({**log, "seconds": round(time.perf_counter() - started, 1)}, indent=1) + "\n")
            return
    else:
        from training.mappo import actor_from_json
        actor = actor_from_json(bc_path)

    cfg = CONDITIONS[args.condition]
    town = SocialTown(count=args.residents, horizon=360, objectives=cfg["objectives"], team_weight=cfg["team_weight"])
    value = critic(n_in * 3 + 1)
    actor_opt = torch.optim.Adam(actor.parameters(), lr=1e-4)
    critic_opt = torch.optim.Adam(value.parameters(), lr=5e-4)
    history, done, update = [], 0, 0
    while done < args.steps:
        batch, stats = collect(lambda: town, actor, value, True, rng, 2)
        done += ppo_update(actor, value, actor_opt, critic_opt, batch, train_actor=update > 0)
        update += 1
        aid = float(np.mean([m["assists"] for m in town.metrics()]))
        history.append({"update": update, "steps": done, **{k: round(v, 4) for k, v in stats.items()}, "aid": round(aid, 4),
                        "value_loss": round(batch["v_loss"], 4)})
        print(json.dumps(history[-1]), flush=True)
    export(actor, run / "actor.json", {"algorithm": f"MAPPO from balanced imitation, {args.condition} objectives",
                                       "steps": done, "seed": args.seed, "objectives": cfg["objectives"],
                                       "team_weight": cfg["team_weight"], "warm_start": str(bc_path)})
    log.update(steps=done, seconds=round(time.perf_counter() - started, 1), log=history, **cfg)
    (run / "training.json").write_text(json.dumps(log, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
