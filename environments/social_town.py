"""PettingZoo environment for the round 8 society (simulation/social.py), schema 4.

Same interface as environments/resident_town.ResidentTown. Differences:
- the world is a SocialSimulation with SocialEvents (illness that needs help, lost property,
  gatherings residents organise themselves, closures, moved shifts);
- fifteen actions (Check on added) and 82 inputs;
- `rules` holds the original round 7 rules, `teacher` the cooperative teacher used for imitation;
- the reward is the resident's personality-weighted objectives (or own wellbeing only), optionally
  mixed with the town mean (team_weight), as in round 6.
- days > 1 runs a persistent multi-day episode (360 decisions per simulated day).
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from gymnasium import spaces

from environments.resident_town import DEFAULT_LAYOUT, ResidentTown
from simulation.trips import Trips
from simulation.city.navgraph import NavGraph
from simulation.city.schema import CityLayout
from simulation.community_policy import COMMUNITY_SCHEMA, CommunitySimulation
from simulation.decision_catalogue import DECISION_SCHEMA, ChoiceSimulation
from simulation.events import apply_variation
from simulation.family_decisions import FAMILY_SCHEMA, HOURS_SCHEMA, FamilySimulation, HoursSimulation
from simulation.residents import Action
from simulation.social import ACTIONS4, FEATURES4, REWARD_REVISION4, SCHEMA4, SocialSimulation
from simulation.social_events import SOCIAL_KINDS, SocialEvents


class SocialTown(ResidentTown):
    metadata = {"name": "humansim_society_v4", "render_modes": [], "is_parallelizable": True}
    simulation_class = SocialSimulation
    observation_schema = {"version": SCHEMA4, "reward_revision": REWARD_REVISION4,
                          "actions": list(ACTIONS4), "features": list(FEATURES4)}

    def __init__(self, count: int = 12, horizon: int = 360, layout: Path | None = None, team_weight: float = 0.0,
                 objectives: str = "personal", beliefs: bool = True, events: tuple[str, ...] = SOCIAL_KINDS,
                 event_gap=(90.0, 150.0), variation=None, hosting: bool = True, closures: bool = True,
                 publish_baselines: bool = True, needs_reward: bool = False, plans: bool = True):
        if count < 2 or horizon < 1:
            raise ValueError("The town needs at least two residents and one decision")
        self.possible_agents = [f"resident_{i}" for i in range(count)]
        self.agents = []
        self.horizon = horizon
        self.team_weight = team_weight
        self.objectives = objectives
        self.beliefs = beliefs
        self.events = tuple(events)
        self.event_gap = event_gap
        self.variation = variation
        self.hosting = hosting
        self.closures = closures
        self.publish_baselines = publish_baselines
        self.needs_reward = needs_reward
        self.plans = plans
        self.rng = np.random.default_rng()
        self.layout = CityLayout.model_validate_json((layout or DEFAULT_LAYOUT).read_bytes())
        self.nav = NavGraph(self.layout)
        self.world: SocialSimulation | None = None
        self.rows = []
        self.schema = {**self.observation_schema, "actions": self.observation_schema["actions"].copy(),
                       "features": self.observation_schema["features"].copy()}
        self._observation_space = spaces.Box(0.0, 1.0, (len(self.schema["features"]),), np.float32)
        self._action_space = spaces.Discrete(len(self.schema["actions"]))
        self.rules, self.teacher = {}, {}
        self.town_events: SocialEvents | None = None
        self.scenario = "society"
        self.assistance = None
        self.assistance_credit = 0

    def _result(self, world):
        if self.publish_baselines:
            self.rules = {a: int(world.rule(r, row)) for a, r, row in zip(self.agents, world.residents, self.rows, strict=True)}
            self.teacher = {a: int(world.social_rule(r, row)) for a, r, row in zip(self.agents, world.residents, self.rows, strict=True)}
        return {a: np.asarray(row.features, dtype=np.float32) for a, row in zip(self.agents, self.rows, strict=True)}

    def reset(self, seed: int | None = None, options: dict | None = None):
        if seed is not None:
            self.rng = np.random.default_rng(seed)
        world_seed = int(self.rng.integers(0, 2**31))
        self.agents = self.possible_agents.copy()
        self.elapsed = 0
        hour = float((options or {}).get("hour", self.rng.choice([6.0, 12.0, 17.5])))
        self.world = self.simulation_class(self.layout, self.nav, len(self.agents), world_seed, hour * 60,
                                           closures=self.closures, plans="procedural" if self.plans else None, beliefs=self.beliefs,
                                           objectives=self.objectives)
        if self.variation is not None:
            apply_variation(self.world, self.variation, self.rng)
            self.world.commit_to_plans()
        self.town_events = SocialEvents(self.world, self.events, self.event_gap, hosting=self.hosting) if self.events else None
        self.rows = self.world.observe()
        return self._result(self.world), {a: {"seed": world_seed} for a in self.agents}

    def step(self, actions: dict[str, int]):
        if not self.agents:
            return {}, {}, {}, {}, {}
        if actions.keys() != set(self.agents):
            raise ValueError("Provide one action for every active resident")
        previous = [r.reward for r in self.world.residents]
        needs_before = self.world.family_needs() if self.needs_reward else None
        self.rows = self.world.step([int(actions[a]) for a in self.agents], self.rows)
        self.elapsed += 1
        if self.town_events is not None:
            logged = len(self.town_events.log)
            self.town_events.step()
            if len(self.town_events.log) != logged:
                self.rows = self.world.observe()
        obs = self._result(self.world)
        if needs_before is not None:
            changes = self.world.family_needs_reward(needs_before)
            for resident, before, change in zip(self.world.residents, previous, changes, strict=True):
                resident.reward = before + change
        rewards = {a: r.reward - before for a, r, before in zip(self.agents, self.world.residents, previous, strict=True)}
        if self.team_weight:
            mean = float(np.mean(list(rewards.values())))
            rewards = {a: (1 - self.team_weight) * v + self.team_weight * mean for a, v in rewards.items()}
        done = self.elapsed >= self.horizon
        terminations = dict.fromkeys(self.agents, False)
        truncations = dict.fromkeys(self.agents, done)
        infos = {a: {} for a in self.agents}
        if done:
            self.agents = []
        return obs, rewards, terminations, truncations, infos


class FamilyTown(SocialTown):
    metadata = {**SocialTown.metadata, "name": "humansim_family_v5"}
    simulation_class = FamilySimulation
    observation_schema = FAMILY_SCHEMA


class HoursTown(FamilyTown):
    metadata = {**FamilyTown.metadata, "name": "humansim_opening_hours_v6"}
    simulation_class = HoursSimulation
    observation_schema = HOURS_SCHEMA

    def __init__(self, *args, layout=None, commit_trips=False, collect_children=False, **kwargs):
        super().__init__(*args, layout=layout or DEFAULT_LAYOUT.with_name("city_layout_uk.json"),
                         publish_baselines=False, **kwargs)
        self.commit_trips = commit_trips
        self.collect_children = collect_children
        self.trips = None
        if commit_trips:
            if hasattr(type(self), "action_masks"):
                raise ValueError("Trip commitment is defined only for the opening-hours town")
            # An instance attribute, so towns without trip commitment keep their original sampling.
            self.action_masks = self.trip_masks

    def reset(self, seed=None, options=None):
        result = super().reset(seed, options)
        self.trips = Trips(self.world) if self.commit_trips else None
        # Episodes start before 18:00, so the first observation is the same either way.
        self.world.family_decisions.collect_children = self.collect_children
        return result

    def step(self, actions):
        if self.trips is None or not self.agents:
            return super().step(actions)
        minute = self.world.minute
        chosen = [(resident, int(actions[a])) for a, resident in zip(self.agents, self.world.residents, strict=True)]
        result = super().step(actions)
        for resident, action in chosen:
            self.trips.chose(resident, action, minute)
        return result

    def trip_masks(self):
        masks = np.ones((len(self.world.residents), len(self.schema["actions"])), dtype=bool)
        for row, resident in zip(masks, self.world.residents, strict=True):
            if self.trips.committed(resident):
                row[1:] = False
        return masks


class ChoiceTown(HoursTown):
    metadata = {**HoursTown.metadata, "name": "humansim_resident_choices_v7"}
    simulation_class = ChoiceSimulation
    observation_schema = DECISION_SCHEMA

    def __init__(self, *args, events=SOCIAL_KINDS, practice_pickups=False, **kwargs):
        # Illness and shift changes are exogenous. Hosting and found-property decisions
        # need their own model outputs before training with them.
        events = tuple(kind for kind in events if kind in ("illness", "shift"))
        super().__init__(*args, events=events, hosting=False, plans=False, needs_reward=True, **kwargs)
        self.practice_pickups = practice_pickups

    def reset(self, seed=None, options=None):
        if not self.practice_pickups:
            return super().reset(seed, options)
        observations, infos = super().reset(seed, {"hour": 15.25, **(options or {})})
        world = self.world
        schools = world.groups["community"]
        if not schools:
            return observations, infos
        school = schools[0]
        family = world.family_decisions.family
        for child in family.children:
            if not world.family_decisions.pickup_due(child):
                continue
            child.wellbeing = float(self.rng.uniform(0.25, 0.65))
            parent = world.residents[int(self.rng.choice(child.parents))]
            parent.x, parent.z = school.x, school.z
            parent.action, parent.goal = Action.CONTINUE, school.id
            parent.route.clear()
            parent.reached, parent.indoors = True, False
        self.rows = world.observe()
        return self._result(world), infos

    def action_masks(self):
        return np.asarray([catalogue.mask for catalogue in self.world.catalogues], dtype=bool)


class CommunityTown(ChoiceTown):
    metadata = {**ChoiceTown.metadata, "name": "humansim_communities_v9"}
    simulation_class = CommunitySimulation
    observation_schema = COMMUNITY_SCHEMA

    def __init__(self, *args, commit_meetups=True, simulated_player=True, **kwargs):
        """commit_meetups: a meetup choice lasts until it happens (schema 9). simulated_player: a
        stand-in for the player sometimes invites residents to walk along. Both off reproduces schema 8's world."""
        super().__init__(*args, **kwargs)
        self.commit_meetups = commit_meetups
        self.simulated_player = simulated_player

    def reset(self, seed=None, options=None):
        result = super().reset(seed, options)
        self.world.meetups.commit = self.commit_meetups
        self.world.player.simulated = self.simulated_player
        return result


__all__ = ["SocialTown", "FamilyTown", "HoursTown", "ChoiceTown", "CommunityTown", "Action"]
