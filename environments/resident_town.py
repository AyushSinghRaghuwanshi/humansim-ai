"""PettingZoo ParallelEnv for the Python resident simulation."""

from __future__ import annotations

import copy
from pathlib import Path

import numpy as np
from gymnasium import spaces
from pettingzoo import ParallelEnv

from simulation.assistance import INCIDENT_STEP, AssistanceScenario
from simulation.events import TownEvents, Variation, apply_variation
from simulation.city.navgraph import NavGraph
from simulation.city.schema import CityLayout
from simulation.residents import Action, Observation, ResidentSimulation, schema

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_LAYOUT = ROOT / "frontend/public/city/city_layout.json"


class ResidentTown(ParallelEnv):
    metadata = {"name": "humansim_residents_v1", "render_modes": [], "is_parallelizable": True}
    render_mode = None

    def __init__(self, count: int = 16, horizon: int = 360, layout: Path | None = None, scenario: str = "town",
                 assistance_credit: float = 0, team_weight: float = 0, closures: bool | None = None,
                 personal_rewards: bool = False, plans: str | None = None, events: tuple[str, ...] = (),
                 variation: Variation | None = None):
        """events: town events to run (simulation/events.py). variation: per-episode randomisation;
        when given, its plans and closures settings replace the plans and closures arguments."""
        if count < 2 or horizon < 1:
            raise ValueError("The town needs at least two residents and one decision")
        self.possible_agents = [f"resident_{index}" for index in range(count)]
        self.agents: list[str] = []
        self.horizon = horizon
        if scenario not in ("town", "assistance"):
            raise ValueError(f"Unknown resident scenario {scenario!r}")
        if scenario == "assistance" and horizon < INCIDENT_STEP:
            raise ValueError("An assistance episode must include the incident step")
        if not np.isfinite(assistance_credit) or assistance_credit < 0 or (assistance_credit and scenario != "assistance"):
            raise ValueError("Assistance credit must be nonnegative and used in the assistance scenario")
        if not 0 <= team_weight <= 1:
            raise ValueError("Team weight must lie between 0 and 1")
        # Mixed reward: (1 - w) * own change + w * the town's mean change. w = 0 is fully individual.
        self.team_weight = team_weight
        self.personal_rewards = personal_rewards
        self.plans = plans
        self.closures = scenario == "town" if closures is None else closures
        self.scenario = scenario
        self.assistance_credit = assistance_credit
        self.assistance: AssistanceScenario | None = None
        self.rng = np.random.default_rng()
        self.layout = CityLayout.model_validate_json((layout or DEFAULT_LAYOUT).read_bytes())
        self.nav = NavGraph(self.layout)
        self.world: ResidentSimulation | None = None
        self.rows: list[Observation] = []
        self.schema = schema()
        self._observation_space = spaces.Box(0.0, 1.0, (len(self.schema["features"]),), np.float32)
        self._action_space = spaces.Discrete(len(self.schema["actions"]))
        self.rules: dict[str, int] = {}
        self.events = tuple(events)
        self.variation = variation
        self.town_events: TownEvents | None = None

    def observation_space(self, agent: str) -> spaces.Space:
        return self._observation_space

    def action_space(self, agent: str) -> spaces.Space:
        return self._action_space

    def _result(self, world: ResidentSimulation) -> dict[str, np.ndarray]:
        self.rules = {agent: world.rule(resident, row) for agent, resident, row
                      in zip(self.agents, world.residents, self.rows, strict=True)}
        return {agent: np.asarray(row.features, dtype=np.float32)
                for agent, row in zip(self.agents, self.rows, strict=True)}

    def reset(self, seed: int | None = None, options: dict | None = None):
        if seed is not None:
            self.rng = np.random.default_rng(seed)
        seed = int(self.rng.integers(0, 2**31))
        self.agents = self.possible_agents.copy()
        self.elapsed = 0
        hour = float((options or {}).get("hour", self.rng.choice([6.0, 12.0, 17.5, 22.0])))
        v = self.variation
        self.world = ResidentSimulation(self.layout, self.nav, len(self.agents), seed, hour * 60,
                                        closures=v.closures if v else self.closures, personal_rewards=self.personal_rewards,
                                        plans=("procedural" if v.plans else None) if v else self.plans)
        if v:
            apply_variation(self.world, v, self.rng)
        kinds = v.events if v else self.events
        self.town_events = TownEvents(self.world, kinds) if kinds else None
        if self.scenario == "assistance":
            incident = options["incident"] if options and "incident" in options else self.rng.random() < 0.75
            onset = int(self.rng.integers(0, INCIDENT_STEP + 1)) if self.assistance_credit else INCIDENT_STEP
            self.assistance = AssistanceScenario(self.world, incident, onset)
            self.assistance.apply(0)
        if options and options.get("plans") is not None:
            # External plans (e.g. from an LLM), keyed by resident id. Copied: reconcile edits them.
            self.world.set_plans(copy.deepcopy(options["plans"]))
        self.rows = self.world.observe()
        observations = self._result(self.world)
        return observations, {agent: {"seed": seed} for agent in self.agents}

    def step(self, actions: dict[str, int]):
        if not self.agents:
            return {}, {}, {}, {}, {}
        if actions.keys() != set(self.agents) or any(not self._action_space.contains(a) for a in actions.values()):
            raise ValueError("Provide one valid discrete action for every active resident")
        assert self.world is not None
        previous = [r.reward for r in self.world.residents]
        previous_aid = [r.assists for r in self.world.residents] if self.assistance_credit else ()
        self.rows = self.world.step([Action(actions[agent]) for agent in self.agents], self.rows)
        self.elapsed += 1
        if self.town_events is not None:
            logged = len(self.town_events.log)
            self.town_events.step()
            if len(self.town_events.log) != logged:
                self.rows = self.world.observe()
        if self.assistance is not None and self.elapsed == self.assistance.onset:
            self.assistance.apply(self.elapsed)
            self.rows = self.world.observe()
        observations = self._result(self.world)
        rewards = {agent: resident.reward - before for agent, resident, before
                   in zip(self.agents, self.world.residents, previous, strict=True)}
        if self.assistance_credit:
            for agent, resident, before in zip(self.agents, self.world.residents, previous_aid, strict=True):
                rewards[agent] += self.assistance_credit * (resident.assists - before)
        if self.team_weight:
            mean = float(np.mean(list(rewards.values())))
            rewards = {agent: (1 - self.team_weight) * value + self.team_weight * mean for agent, value in rewards.items()}
        done = self.elapsed >= self.horizon
        terminations = dict.fromkeys(self.agents, False)
        truncations = dict.fromkeys(self.agents, done)
        infos = {agent: {} for agent in self.agents}
        if done:
            self.agents = []
        return observations, rewards, terminations, truncations, infos

    def metrics(self) -> list[dict[str, float]]:
        if self.world is None:
            raise RuntimeError("Reset the town before reading resident metrics")
        return self.world.metrics()

    def event_metrics(self) -> dict[str, float]:
        return self.town_events.metrics() if self.town_events is not None else {}
