"""MAPPO vs IPPO for the residents: does a centralised critic help agents coordinate?

    python -m training.mappo --critic central --seed 7
    python -m training.mappo --critic local --seed 7

Both variants share everything except the critic:
- the actor is the same shared 2x32 tanh network, warm-started from the round 5 imitation actor
  (experiments/runs/v5/.../actor-bc.json) and executed from each resident's own observation;
- the reward mixes each resident's own reward with the town's mean (team weight 0.5);
- PPO with clipping, GAE, the same steps, learning rates and seeds.

The critic is only used in training, so the trained actor runs in the browser unchanged:
- local (IPPO) sees the resident's own observation;
- central (MAPPO) also sees the mean observation of the whole town and the observation of the
  person the resident's plan says to meet. Meeting someone is a joint outcome; a critic that
  can see the partner should assign credit for it better.

Written from scratch in PyTorch (stable-baselines3 has no centralised critic). The exported
actor has the same JSON format as training/train_residents.py.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

from environments.resident_town import ResidentTown
from simulation.residents import schema

TEAM_WEIGHT = 0.5


def actor_from_json(path: Path) -> nn.Sequential:
    spec = json.loads(path.read_text(encoding="utf-8"))
    modules = []
    for i, layer in enumerate(spec["layers"]):
        w = torch.tensor(layer["weights"], dtype=torch.float32)
        linear = nn.Linear(w.shape[1], w.shape[0])
        with torch.no_grad():
            linear.weight.copy_(w)
            linear.bias.copy_(torch.tensor(layer["bias"], dtype=torch.float32))
        modules.append(linear)
        if i < len(spec["layers"]) - 1:
            modules.append(nn.Tanh())
    return nn.Sequential(*modules)


def critic(inputs: int) -> nn.Sequential:
    return nn.Sequential(nn.Linear(inputs, 64), nn.Tanh(), nn.Linear(64, 64), nn.Tanh(), nn.Linear(64, 1))


def critic_inputs(world, obs: np.ndarray, central: bool) -> np.ndarray:
    """Per-agent critic input. Central: own obs, town mean, planned partner's obs and a flag."""
    if not central:
        return obs
    mean = np.repeat(obs.mean(axis=0, keepdims=True), len(obs), axis=0)
    partner = np.zeros_like(obs)
    flag = np.zeros((len(obs), 1), np.float32)
    for i, r in enumerate(world.residents):
        slot = world.plan_slot(r)
        if slot and slot["with"] is not None and 0 <= slot["with"] < len(obs):
            partner[i] = obs[slot["with"]]
            flag[i] = 1
    return np.concatenate([obs, mean, partner, flag], axis=1)


GAMMA, LAMBDA, CLIP, EPOCHS, MINIBATCH, ENTROPY = 0.995, 0.95, 0.2, 4, 1024, 0.005


def collect(make_town, actor, value, central: bool, rng, episodes: int):
    """Play `episodes` episodes (each from make_town()) and return a PPO batch with GAE."""
    batch = {k: [] for k in ("obs", "cin", "act", "logp", "adv", "ret")}
    stats = {"reward": 0.0, "meetups": 0.0, "informs": 0.0}
    for _ in range(episodes):
        town = make_town()
        obs_dict, _ = town.reset(seed=int(rng.integers(1 << 30)))
        agents = town.possible_agents
        O, C, A, L, R, V = [], [], [], [], [], []
        masks = []
        action_masks = getattr(town, "action_masks", None)
        obs = np.stack([obs_dict[a] for a in agents])
        while town.agents:
            cin = critic_inputs(town.world, obs, central)
            with torch.no_grad():
                logits = actor(torch.as_tensor(obs))
                if action_masks is not None:
                    available = action_masks()
                    masks.append(available)
                    logits = logits.masked_fill(~torch.as_tensor(available), -torch.inf)
                dist = torch.distributions.Categorical(logits=logits)
                action = dist.sample()
                v = value(torch.as_tensor(cin, dtype=torch.float32)).squeeze(-1)
            obs_dict, rewards, *_ = town.step(dict(zip(agents, action.tolist(), strict=True)))
            O.append(obs); C.append(cin); A.append(action.numpy()); L.append(dist.log_prob(action).numpy())
            R.append(np.array([rewards[a] for a in agents], np.float32)); V.append(v.numpy())
            obs = np.stack([obs_dict[a] for a in agents])
        with torch.no_grad():  # the episode is cut by the horizon, not ended: bootstrap
            last = value(torch.as_tensor(critic_inputs(town.world, obs, central), dtype=torch.float32)).squeeze(-1).numpy()
        R, V = np.array(R), np.array(V)
        adv = np.zeros_like(R)
        gae = np.zeros(R.shape[1], np.float32)
        for t in reversed(range(len(R))):
            nxt = V[t + 1] if t + 1 < len(R) else last
            gae = R[t] + GAMMA * nxt - V[t] + GAMMA * LAMBDA * gae
            adv[t] = gae
        # Flatten per episode: towns in one batch may have different populations.
        batch["obs"].append(np.concatenate(O)); batch["cin"].append(np.concatenate(C)); batch["act"].append(np.concatenate(A))
        batch["logp"].append(np.concatenate(L)); batch["adv"].append(adv.reshape(-1)); batch["ret"].append((adv + V).reshape(-1))
        if masks:
            batch.setdefault("available", []).append(np.concatenate(masks))
        metrics = town.metrics()
        stats["reward"] += float(R.sum(0).mean()) / episodes
        stats["meetups"] += float(np.mean([m["meetups"] for m in metrics])) / episodes
        stats["informs"] += float(np.mean([m["informs"] for m in metrics])) / episodes
    return batch, stats


def ppo_update(actor, value, actor_opt, critic_opt, batch, train_actor: bool) -> int:
    """Clipped PPO on one batch. Returns the number of samples; stores the last value loss in batch."""
    obs_t = torch.as_tensor(np.concatenate(batch["obs"]))
    cin_t = torch.as_tensor(np.concatenate(batch["cin"]), dtype=torch.float32)
    act_t = torch.as_tensor(np.concatenate(batch["act"]))
    logp_t = torch.as_tensor(np.concatenate(batch["logp"]))
    adv_t = torch.as_tensor(np.concatenate(batch["adv"]))
    ret_t = torch.as_tensor(np.concatenate(batch["ret"]))
    available = torch.as_tensor(np.concatenate(batch["available"])) if "available" in batch else None
    adv_t = (adv_t - adv_t.mean()) / (adv_t.std() + 1e-8)
    # The first update only fits the critic, so a random critic can't wreck the cloned actor.
    for _ in range(EPOCHS):
        for idx in torch.randperm(len(obs_t)).split(MINIBATCH):
            v_loss = ((value(cin_t[idx]).squeeze(-1) - ret_t[idx]) ** 2).mean()
            critic_opt.zero_grad(); v_loss.backward(); critic_opt.step()
            if train_actor:
                logits = actor(obs_t[idx])
                if available is not None:
                    logits = logits.masked_fill(~available[idx], -torch.inf)
                dist = torch.distributions.Categorical(logits=logits)
                ratio = torch.exp(dist.log_prob(act_t[idx]) - logp_t[idx])
                a = adv_t[idx]
                loss = -torch.min(ratio * a, torch.clamp(ratio, 1 - CLIP, 1 + CLIP) * a).mean() - ENTROPY * dist.entropy().mean()
                actor_opt.zero_grad(); loss.backward(); actor_opt.step()
    batch["v_loss"] = float(v_loss.detach())
    return len(obs_t)


def export(actor: nn.Sequential, path: Path, central: bool, steps: int, seed: int):
    linears = [m for m in actor if isinstance(m, nn.Linear)]
    layers = [{"weights": m.weight.detach().tolist(), "bias": m.bias.detach().tolist(),
               "activation": "linear" if i == len(linears) - 1 else "tanh"} for i, m in enumerate(linears)]
    s = schema()
    sample = np.linspace(0.05, 0.95, len(s["features"]), dtype=np.float32)
    with torch.no_grad():
        probs = torch.softmax(actor(torch.as_tensor(sample[None])), -1)[0].tolist()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({**s, "variant": "conditioned", "algorithm": "MAPPO (centralised critic)" if central else "IPPO (local critic)",
                                "steps": steps, "seed": seed, "scenario": "town", "assistance_credit": 0, "team_weight": TEAM_WEIGHT,
                                "personal_rewards": True, "plans": True, "mask": [], "layers": layers,
                                "parity": {"observation": sample.tolist(), "probabilities": probs}}) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--critic", choices=("central", "local"), required=True)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--steps", type=int, default=262_144, help="resident decisions")
    parser.add_argument("--residents", type=int, default=12)
    parser.add_argument("--episodes-per-update", type=int, default=2)
    parser.add_argument("--warm-start", type=Path, help="defaults to the round 5 imitation actor for this seed")
    parser.add_argument("--run-dir", type=Path, default=Path("experiments/runs/mappo"))
    args = parser.parse_args()
    central = args.critic == "central"
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)  # six runs share the CPU
    rng = np.random.default_rng(args.seed)
    warm = args.warm_start or Path(f"experiments/runs/v5/conditioned-personal-bc-plans-{args.seed}/actor-bc.json")
    actor = actor_from_json(warm)
    town = ResidentTown(count=args.residents, horizon=360, plans="procedural", personal_rewards=True, team_weight=TEAM_WEIGHT)
    n_features = len(town.schema["features"])
    value = critic(n_features * 3 + 1 if central else n_features)
    actor_opt = torch.optim.Adam(actor.parameters(), lr=1e-4)
    critic_opt = torch.optim.Adam(value.parameters(), lr=5e-4)
    run = args.run_dir / f"{args.critic}-{args.seed}"
    run.mkdir(parents=True, exist_ok=True)
    log, done_steps, update, started = [], 0, 0, time.perf_counter()
    while done_steps < args.steps:
        batch, stats = collect(lambda: town, actor, value, central, rng, args.episodes_per_update)
        done_steps += ppo_update(actor, value, actor_opt, critic_opt, batch, train_actor=update > 0)
        update += 1
        log.append({"update": update, "steps": done_steps, **{k: round(v, 4) for k, v in stats.items()}, "value_loss": round(batch["v_loss"], 4)})
        print(json.dumps(log[-1]), flush=True)
    export(actor, run / "actor.json", central, done_steps, args.seed)
    (run / "training.json").write_text(json.dumps({"critic": args.critic, "seed": args.seed, "steps": done_steps,
                                                   "seconds": round(time.perf_counter() - started, 1), "warm_start": str(warm),
                                                   "team_weight": TEAM_WEIGHT, "log": log}, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
