from __future__ import annotations

import numpy as np
import pytest

pytest.importorskip("pettingzoo")
pytest.importorskip("stable_baselines3")

from pettingzoo.test import parallel_api_test

from environments.resident_town import ResidentTown
from environments.shared_vec_env import SharedVecEnv
from simulation.assistance import INCIDENT_STEP
from simulation.residents import Action, Relationship


def test_resident_town_parallel_api_and_seeded_initial_state():
    town = ResidentTown(4, 8)
    try:
        parallel_api_test(town, num_cycles=12)
        a, _ = town.reset(seed=23)
        b, _ = town.reset(seed=23)
        for key in a:
            np.testing.assert_array_equal(a[key], b[key])
    finally:
        town.close()


def test_shared_slots_reset_together_and_deliver_terminal_observations():
    env = SharedVecEnv(ResidentTown(4, 2), (0, 3))
    try:
        env.seed(12)
        obs = env.reset()
        np.testing.assert_array_equal(obs[:, [0, 3]], np.full((4, 2), .5))
        _, rewards, finished, _ = env.step(np.zeros(4, dtype=np.int64))
        assert not finished.any()
        assert np.isfinite(rewards).all()
        obs, _, finished, infos = env.step(np.zeros(4, dtype=np.int64))
        assert finished.all()
        assert obs.shape == (4, env.observation_space.shape[0])
        assert all(info["TimeLimit.truncated"] and "terminal_observation" in info for info in infos)
    finally:
        env.close()


def test_python_resident_walks_the_route_before_eating():
    town = ResidentTown(2, 100)
    town.reset(seed=7)
    world = town.world
    assert world is not None
    resident = world.residents[0]
    resident.hunger = 0.65
    actions = dict.fromkeys(town.agents, Action.EAT)
    town.step(actions)
    assert resident.metres > 0
    assert not resident.reached
    assert resident.hunger > 0.65
    while town.agents and resident.hunger >= 0.65:
        town.step(actions)
    assert resident.reached
    assert resident.hunger < 0.65


def test_assistance_incident_is_matched_until_onset_and_help_changes_another_resident():
    trial = ResidentTown(3, 10, scenario="assistance")
    control = ResidentTown(3, 10, scenario="assistance")
    left, _ = trial.reset(seed=701, options={"hour": 12, "incident": True})
    right, _ = control.reset(seed=701, options={"hour": 12, "incident": False})
    actions = dict.fromkeys(trial.agents, Action.CONTINUE)
    for _ in range(INCIDENT_STEP):
        for agent in trial.agents:
            np.testing.assert_array_equal(left[agent], right[agent])
        left, *_ = trial.step(actions)
        right, *_ = control.step(actions)
    assert trial.assistance is not None and control.assistance is not None
    injured = trial.assistance.recipients[0]
    comparison = control.assistance.recipients[0]
    assert injured.id == comparison.id and injured.health < 0.51 < comparison.health
    before = injured.health
    helper = trial.assistance.helpers[0]
    actions[trial.agents[helper.id]] = Action.HELP
    trial.step(actions)
    assert helper.assists > 0
    assert injured.health - before > 0.06
    assert helper.id in injured.relationships


def test_a_trusted_warning_can_redirect_a_meal_without_spreading_as_firsthand_information():
    town = ResidentTown(3, 20)
    town.reset(seed=7)
    world = town.world
    assert world is not None
    speaker, listener, stranger = world.residents
    destination = world.nodes[listener.preferred_food]
    listener.x, listener.z = destination.x, destination.z
    listener.hunger = 0.4
    assert world.observe()[listener.id].senses.food == destination
    world.remember(speaker, "danger", "disturbance:market", destination, 1)
    world.share_warning(speaker, listener)
    assert not listener.memories
    listener.relationships[speaker.id] = Relationship(trust=0.8)
    world.share_warning(speaker, listener)
    assert listener.memories[0].source == speaker.id
    assert world.observe()[listener.id].senses.food != destination
    stranger.relationships[listener.id] = Relationship(trust=0.8)
    world.share_warning(listener, stranger)
    assert not stranger.memories
    world.minute += 121
    assert world.observe()[listener.id].senses.food == destination
