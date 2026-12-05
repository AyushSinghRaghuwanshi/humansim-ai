"""Phase 1 stack check: versions, PettingZoo API conformance, and a tiny PPO throughput probe.

Runs in well under a minute on CPU. Not a training run: it only proves the pinned versions
work together on this machine and gives a first throughput number for planning.

    python -m scripts.check_stack
"""

from __future__ import annotations

import functools
import platform
import time

import gymnasium as gym
import numpy as np
import pettingzoo
import stable_baselines3 as sb3
import torch
from gymnasium import spaces
from pettingzoo import ParallelEnv
from pettingzoo.test import parallel_api_test
from stable_baselines3 import PPO


class _TinyParallel(ParallelEnv):
    """Minimal ParallelEnv used only to exercise PettingZoo's API checker."""

    metadata = {"name": "tiny_v0", "render_modes": []}

    def __init__(self, n: int = 3) -> None:
        self.possible_agents = [f"npc_{i}" for i in range(n)]
        self.agents: list[str] = []
        self._t = 0

    @functools.lru_cache(maxsize=None)
    def observation_space(self, agent: str) -> spaces.Box:
        return spaces.Box(-1.0, 1.0, shape=(8,), dtype=np.float32)

    @functools.lru_cache(maxsize=None)
    def action_space(self, agent: str) -> spaces.Discrete:
        return spaces.Discrete(4)

    def reset(self, seed: int | None = None, options: dict | None = None):
        self.agents = list(self.possible_agents)
        self._t = 0
        self._rng = np.random.default_rng(seed)
        obs = {a: self._rng.uniform(-1, 1, 8).astype(np.float32) for a in self.agents}
        return obs, {a: {} for a in self.agents}

    def step(self, actions: dict):
        self._t += 1
        obs = {a: self._rng.uniform(-1, 1, 8).astype(np.float32) for a in self.agents}
        rew = {a: float(actions[a] == 0) for a in self.agents}
        trunc = {a: self._t >= 20 for a in self.agents}
        term = {a: False for a in self.agents}
        infos = {a: {} for a in self.agents}
        if self._t >= 20:
            self.agents = []
        return obs, rew, term, trunc, infos


def main() -> None:
    print(f"python {platform.python_version()} | torch {torch.__version__} | gymnasium {gym.__version__} | "
          f"pettingzoo {pettingzoo.__version__} | sb3 {sb3.__version__} | numpy {np.__version__}")
    print(f"torch threads: {torch.get_num_threads()} | CUDA available: {torch.cuda.is_available()}")

    parallel_api_test(_TinyParallel(), num_cycles=50)
    print("PettingZoo parallel_api_test: passed")

    env = gym.make("CartPole-v1")
    model = PPO("MlpPolicy", env, n_steps=512, batch_size=128, policy_kwargs={"net_arch": [64, 64]},
                seed=0, device="cpu", verbose=0)
    steps = 4096
    t0 = time.perf_counter()
    model.learn(total_timesteps=steps)
    dt = time.perf_counter() - t0
    print(f"SB3 PPO (CartPole, 2x64 MLP, CPU): {steps} steps in {dt:.1f}s = {steps / dt:.0f} env-steps/s "
          "(upper bound: CartPole steps are far cheaper than the city simulation)")

    obs = np.random.default_rng(0).standard_normal((30, 4)).astype(np.float32)
    with torch.no_grad():
        t0 = time.perf_counter()
        for _ in range(200):
            model.policy.predict(obs, deterministic=True)
        per = (time.perf_counter() - t0) / 200 * 1000
    print(f"Batched inference, 30 agents: {per:.2f} ms per batch")


if __name__ == "__main__":
    main()
