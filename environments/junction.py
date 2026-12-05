"""One signalled junction, for training the traffic-light controller.

A queueing model of the game's junctions (frontend/src/traffic/signals.js and traffic.js):
- two axes (NS, EW), each with car and pedestrian arrivals;
- the game lets one car through a junction at a time; the headless game benchmark measured a
  median gap of about 4 s between cars leaving a queue, so service takes 3.5-4.5 s per car;
- arrivals come in platoons, as cars leave the upstream junction together, and demand drifts
  during an episode;
- the same safety envelope as the game: minimum green 6 s, maximum green 60 s, amber 3 s,
  all-red 1.5 s. Every step is one second: keep (0) or switch (1). The action only counts while
  a switch is allowed; the last feature tells the agent when that is.

Every step is the same length on purpose. A first version skipped the seconds where no decision
was possible, so one "switch" step bundled ten seconds of waiting while "keep" paid one second
per step; with per-step discounting, switching looked dearer than it is and PPO learned never to
switch.

The observation is exactly the game's SIGNAL_FEATURES, so the trained network runs unchanged
in the browser. The reward is minus the people waiting each second: cars, plus pedestrians
counted double (a pedestrian has no engine to keep warm, and nobody else to wait with).
"""

from __future__ import annotations

import gymnasium as gym
import numpy as np

MIN_GREEN, MAX_GREEN, AMBER, ALL_RED = 6.0, 60.0, 3.0, 1.5
QUEUE_SCALE = 10.0
PEDESTRIAN_WEIGHT = 2.0
FEATURES = ("queue on green axis", "queue on red axis", "pedestrians waiting with green",
            "pedestrians waiting with red", "time in green / max green", "past minimum green")


class Junction(gym.Env):
    metadata = {"render_modes": []}

    def __init__(self, horizon: float = 600.0, dt: float = 1.0):
        self.horizon, self.dt = horizon, dt
        self.observation_space = gym.spaces.Box(0.0, 1.5, (len(FEATURES),), np.float32)
        self.action_space = gym.spaces.Discrete(2)

    # Demand for this episode: a total rate, an axis split, burstiness and drift.
    def _draw_demand(self):
        r = self.np_random
        self.total = r.uniform(0.02, 0.22)  # cars per second at this junction
        self.split = r.uniform(0.15, 0.85)  # share on NS
        self.platoon = r.uniform(1.0, 3.0)  # mean cars per arrival burst
        self.ped_rate = r.uniform(0.0, 0.04, 2)  # pedestrians per second per axis
        self.drift = r.uniform(-0.6, 0.6)  # how far the split moves over the episode
        self.service = r.uniform(3.5, 4.5)

    def _rates(self):
        split = np.clip(self.split + self.drift * (self.clock / self.horizon - 0.5), 0.05, 0.95)
        return np.array([split, 1 - split]) * self.total

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        self._draw_demand()
        self.clock = 0.0
        self.axis = int(self.np_random.integers(2))  # 0 = NS, 1 = EW
        self.stage = "green"
        self.time = float(self.np_random.uniform(0, 12))
        self.queue = np.zeros(2, int)
        self.walkers = np.zeros(2, int)
        self.busy = 0.0  # seconds until the junction is clear
        self.stats = {"car_wait": 0.0, "walker_wait": 0.0, "served": 0, "crossed": 0, "switches": 0}
        return self._obs(), {}

    def _obs(self):
        g, r = self.axis, 1 - self.axis
        green = self.stage == "green"
        return np.array([min(self.queue[g] / QUEUE_SCALE, 1.5), min(self.queue[r] / QUEUE_SCALE, 1.5),
                         min(self.walkers[g] / 4, 1), min(self.walkers[r] / 4, 1),
                         min(self.time / MAX_GREEN, 1) if green else 0.0, float(self.decision_due())], np.float32)

    def _tick(self):
        """One second of the world. Returns this second's reward."""
        r, dt = self.np_random, self.dt
        # Arrivals: platoons of cars, single pedestrians.
        for axis, rate in enumerate(self._rates()):
            bursts = r.poisson(rate * dt / self.platoon)
            self.queue[axis] += sum(1 + r.poisson(self.platoon - 1) for _ in range(bursts))
            self.walkers[axis] += r.poisson(self.ped_rate[axis] * dt)
        # Service: one car at a time on green (and in the first second of amber, as the game lets
        # a close car commit).
        self.busy = max(0.0, self.busy - dt)
        flowing = self.stage == "green" or (self.stage == "amber" and self.time < 1.0)
        if flowing and self.busy == 0 and self.queue[self.axis] > 0:
            self.queue[self.axis] -= 1
            self.busy = self.service
            self.stats["served"] += 1
        # Pedestrians step off the kerb only early enough in a green.
        if self.stage == "green" and self.time < MAX_GREEN - 6:
            self.stats["crossed"] += int(self.walkers[self.axis])
            self.walkers[self.axis] = 0
        waiting_cars, waiting_walkers = self.queue.sum(), self.walkers.sum()
        self.stats["car_wait"] += waiting_cars * dt
        self.stats["walker_wait"] += waiting_walkers * dt
        # Phase timing.
        self.time += dt
        self.clock += dt
        if self.stage == "green" and self.time >= MAX_GREEN:
            self._set("amber")
        elif self.stage == "amber" and self.time >= AMBER:
            self._set("red")
        elif self.stage == "red" and self.time >= ALL_RED:
            self.axis = 1 - self.axis
            self.stats["switches"] += 1
            self._set("green")
        return -(waiting_cars + PEDESTRIAN_WEIGHT * waiting_walkers) / QUEUE_SCALE

    def _set(self, stage):
        self.stage, self.time = stage, 0.0

    def decision_due(self):
        return self.stage == "green" and MIN_GREEN <= self.time < MAX_GREEN

    def step(self, action):
        if action == 1 and self.decision_due():
            self._set("amber")
        reward = self._tick()
        done = self.clock >= self.horizon
        return self._obs(), reward, done, False, {}


# Baselines, written against the same observation the agent sees.
def fixed_policy(obs, green=20.0):
    return int(obs[4] * MAX_GREEN >= green)


def actuated_policy(obs):
    green = obs[0] * QUEUE_SCALE + 2 * obs[2] * 4
    red = obs[1] * QUEUE_SCALE + 2 * obs[3] * 4
    return int(red > green + 1 or (green == 0 and red > 0))
