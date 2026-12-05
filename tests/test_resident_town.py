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


def test_closures_are_learned_at_the_door_and_shared_with_their_source():
    from simulation.residents import Action, ResidentSimulation
    town = ResidentTown(2, horizon=4)
    world = ResidentSimulation(town.layout, town.nav, 2, 5, closures=False)
    teller, diner = world.residents
    cafe = world.nodes[diner.preferred_food]
    world.closed[cafe.id] = world.minute + 600
    rows = world.observe()
    assert rows[1].features[53] == 0 and rows[1].features[54] == 0
    teller.x, teller.z = cafe.x + 2, cafe.z
    world.notice_closures(teller)
    assert world.knows_closed(teller, cafe.id, ("closed",)) > 0.9
    diner.action, diner.goal, diner.reached = Action.EAT, cafe.id, False
    assert world.share_closure(teller, diner, deliberate=True)
    report = next(m for m in diner.memories if m.kind == "closure report")
    assert report.source == teller.id and report.who == cafe.id
    rows = world.observe()
    world.assign(diner, Action.EAT_ELSEWHERE, rows[1].senses)
    assert diner.goal != cafe.id


def test_a_wasted_trip_is_counted_and_memory_changes_the_rule():
    from simulation.residents import Action, ResidentSimulation
    town = ResidentTown(2, horizon=4)
    world = ResidentSimulation(town.layout, town.nav, 1, 3, closures=False)
    r = world.residents[0]
    cafe = world.nodes[r.preferred_food]
    world.closed[cafe.id] = world.minute + 600
    r.action, r.goal, r.reached, r.x, r.z, r.hunger = Action.EAT, cafe.id, False, cafe.x, cafe.z, 0.6
    world.step([Action.CONTINUE], world.observe())
    assert r.wasted_trips == 1 and r.meals == 0 and r.hunger >= 0.6
    row = world.observe()[0]
    assert world.rule(r, row, memory=False) == Action.EAT
    assert world.rule(r, row, memory=True) == Action.EAT_ELSEWHERE


def test_team_reward_mixes_individual_and_mean_rewards():
    town = ResidentTown(3, horizon=2, team_weight=0.5)
    town.reset(seed=1)
    _, rewards, *_ = town.step({agent: 0 for agent in town.agents})
    solo = ResidentTown(3, horizon=2)
    solo.reset(seed=1)
    _, own, *_ = solo.step({agent: 0 for agent in solo.agents})
    mean = sum(own.values()) / 3
    for agent in own:
        assert abs(rewards[agent] - (0.5 * own[agent] + 0.5 * mean)) < 1e-9


def test_personal_rewards_scale_with_personality_and_novelty_pays_once_a_day():
    from simulation.residents import Action, ResidentSimulation, priorities
    assert priorities([0.2, 0.8, 0.9] + [0.5] * 5)["social"] > priorities([0.2, 0.8, 0.1] + [0.5] * 5)["social"]
    town = ResidentTown(2, horizon=4)
    world = ResidentSimulation(town.layout, town.nav, 1, 3, closures=False, personal_rewards=True)
    r = world.residents[0]
    park = world.nodes[r.preferred_park]
    for visit in range(2):
        r.action, r.goal, r.reached, r.x, r.z = Action.EXPLORE, park.id, False, park.x, park.z
        before = r.reward
        world.activity_effects(r, 4, 4)
        gained = r.reward - before
        if visit == 0:
            first = gained
    assert r.novel_places == 1
    assert first > gained  # the second visit the same day earns no novelty


def test_a_resident_at_work_in_their_shift_stays_unless_a_need_becomes_urgent():
    from simulation.residents import Action, ResidentSimulation
    town = ResidentTown(2, horizon=4)
    world = ResidentSimulation(town.layout, town.nav, 1, 3, closures=False, start_minute=0)
    r = world.residents[0]
    work = world.nodes[r.work]
    world.minute = (r.shift + 1) * 60
    r.action, r.goal, r.reached, r.x, r.z = Action.WORK, work.id, True, work.x, work.z
    r.work_done, r.hunger, r.fatigue = 0.4, 0.3, 0.2
    world.assign(r, Action.EXPLORE, world.observe()[0].senses)
    assert r.action == Action.WORK
    r.hunger = 0.8
    world.assign(r, Action.EAT, world.observe()[0].senses)
    assert r.action == Action.EAT
