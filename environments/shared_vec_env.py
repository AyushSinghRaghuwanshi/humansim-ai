"""Give each resident a rollout slot while applying their actions in the same town."""

from __future__ import annotations

import numpy as np
from stable_baselines3.common.vec_env import VecEnv

from environments.resident_town import ResidentTown


class SharedVecEnv(VecEnv):
    def __init__(self, town: ResidentTown, masked: tuple[int, ...] = ()):
        self.town = town
        self.ids = town.possible_agents
        self.masked = list(masked)
        self.actions = None
        super().__init__(len(self.ids), town.observation_space(self.ids[0]), town.action_space(self.ids[0]))

    def _stack(self, observations):
        rows = np.stack([observations[agent] for agent in self.ids])
        rows[:, self.masked] = 0.5
        return rows

    def reset(self):
        observations, infos = self.town.reset(seed=self._seeds[0], options=self._options[0])
        self._reset_seeds()
        self._reset_options()
        self.reset_infos = [infos[agent] for agent in self.ids]
        return self._stack(observations)

    def step_async(self, actions):
        self.actions = dict(zip(self.ids, np.asarray(actions).reshape(-1), strict=True))

    def step_wait(self):
        if self.actions is None:
            raise RuntimeError("step_async must precede step_wait")
        observations, rewards, terminated, truncated, infos = self.town.step(self.actions)
        self.actions = None
        rows = self._stack(observations)
        dones = np.asarray([terminated[agent] or truncated[agent] for agent in self.ids])
        details = [{"TimeLimit.truncated": truncated[agent] and not terminated[agent], **infos[agent]}
                   for agent in self.ids]
        if dones.all():
            for index, info in enumerate(details):
                info["terminal_observation"] = rows[index].copy()
            rows = self.reset()
        return rows, np.asarray([rewards[agent] for agent in self.ids], dtype=np.float32), dones, details

    def close(self):
        self.town.close()

    def get_attr(self, attr_name, indices=None):
        return [getattr(self.town, attr_name) for _ in self._get_indices(indices)]

    def has_attr(self, attr_name):
        return hasattr(self.town, attr_name)

    def set_attr(self, attr_name, value, indices=None):
        if list(self._get_indices(indices)):
            setattr(self.town, attr_name, value)

    def env_method(self, method_name, *method_args, indices=None, **method_kwargs):
        selected = list(self._get_indices(indices))
        if not selected:
            return []
        result = getattr(self.town, method_name)(*method_args, **method_kwargs)
        return [result for _ in selected]

    def env_is_wrapped(self, wrapper_class, indices=None):
        return [False for _ in self._get_indices(indices)]
