import json
from types import SimpleNamespace

import pytest

from environments.social_town import ChoiceTown, FamilyTown, HoursTown
from evaluation.evaluate_family import NutritionMetrics
from scripts.make_family_fixture import OUT, replay
from simulation.decision_catalogue import ACTIONS7
from simulation.family_decisions import PHYSICAL_SCALE, FamilyAction
from simulation.residents import Action


def test_nutrition_uses_the_whole_day_and_counts_one_session_per_meal():
    resident = SimpleNamespace(id=0, hunger=0.95, action=Action.CONTINUE, goal=2, home=1, reached=True, unavailable=False)
    world = SimpleNamespace(residents=[resident], closed={}, scheduled_open=lambda _: True)
    metrics = NutritionMetrics(world)
    for _ in range(90):
        metrics.observe()
    resident.action = Action.EAT
    for level in (0.8, 0.5, 0.2):
        resident.hunger = level
        metrics.observe()
    resident.action = Action.CONTINUE
    for _ in range(267):
        metrics.observe()
    outcome = metrics.results()
    assert abs(outcome["hunger_episode_mean"] - 0.39) < 1e-10
    assert outcome["time_hunger_above_0_9"] == 0.25
    assert outcome["meals_per_resident_day"] == 1


def test_family_fixture_matches_the_python_simulator():
    fixture = json.loads(OUT.read_text(encoding="utf-8"))
    assert replay(fixture["seed"], fixture["count"], fixture["minute"]) == fixture
    assert fixture["initial"]["couples"]
    assert fixture["initial"]["children"]
    assert any(slot[-1].startswith("picking up") for slot in fixture["initial"]["slots"])
    assert min(fixture["later"]["loneliness"]) < 0.5
    assert max(fixture["later"]["fatigue"]) > 0.4
    assert fixture["policy"]["picked_up"]
    assert fixture["birth"]["first_vote"] is None
    assert fixture["birth"]["both_vote"] > 0
    unscaled = [[0.4, 0], [0.1, 0], [0.1, 0], [0.2, 0], [-0.8, 0]]
    assert [case["reward"] for case in fixture["needs_reward"]] == [
        [round(PHYSICAL_SCALE * a, 8), b] for a, b in unscaled
    ]


def test_needs_reward_in_the_training_step_includes_eating():
    town = HoursTown(count=2, horizon=1, needs_reward=True, plans=False, closures=False, events=())
    town.reset(seed=7, options={"hour": 14})
    world = town.world
    resident = world.residents[0]
    food = next(node for node in world.groups["food"] if world.scheduled_open(node.id))
    resident.x, resident.z, resident.hunger = food.x, food.z, 0.7
    world.go(resident, Action.EAT, food.id)
    before = world.family_needs()
    town.rows = world.observe()
    actions = dict.fromkeys(town.agents, Action.CONTINUE)
    _, rewards, *_ = town.step(actions)
    assert resident.hunger < 0.7
    assert rewards["resident_0"] > 0
    assert list(rewards.values()) == pytest.approx(world.family_needs_reward(before))


def test_training_step_uses_family_schema_and_appends_both_spaces():
    env = FamilyTown(count=8, horizon=2)
    observations, _ = env.reset(seed=7)
    assert env.schema["version"] == 5
    assert all(env.observation_space(agent).contains(row) for agent, row in observations.items())
    assert all(env.action_space(agent).contains(int(action)) for agent, action in env.teacher.items())
    observations, rewards, *_ = env.step(env.teacher)
    assert observations.keys() == rewards.keys()


def test_target_policy_routes_to_selected_option_and_has_no_teacher():
    town = ChoiceTown(count=12, horizon=2, practice_pickups=True)
    rows, _ = town.reset(seed=7)
    assert not town.teacher
    assert all(town.observation_space(agent).contains(row) for agent, row in rows.items())
    masks = town.action_masks()
    assert masks[:, Action.CONTINUE].all()
    assert not masks[:, Action.EAT].any()
    action = ACTIONS7.index("Eat · option 2")
    carer, catalogue = next((r, c) for r, c in zip(town.world.residents, town.world.catalogues) if c.mask[action])
    _, option = catalogue.resolve(action)
    _, first = catalogue.resolve(action - 1)
    assert option.node != first.node
    actions = dict.fromkeys(town.agents, Action.CONTINUE)
    actions[town.agents[carer.id]] = action
    town.step(actions)
    assert carer.goal == option.node


def test_commitment_requires_a_current_vote_from_both_partners():
    env = FamilyTown(count=24, horizon=2)
    env.reset(seed=7)
    world = env.world
    decisions = world.family_decisions
    couple = next(c for c in decisions.family.couples.values() if c.status == "dating")
    a, b = world.residents[couple.a], world.residents[couple.b]
    couple.stage_since = world.minute - 4 * 1440
    decisions.assign(a, FamilyAction.COMMIT, [])
    assert couple.status == "dating"
    world.minute += 61
    decisions.assign(b, FamilyAction.COMMIT, [])
    assert couple.status == "dating"
    decisions.assign(a, FamilyAction.COMMIT, [])
    assert couple.status == "living together"
    assert a.home == b.home
    assert not decisions.assign(a, Action.CONTINUE, [])


def test_expanded_environment_has_no_teacher_and_birth_has_no_milestone_reward():
    env = HoursTown(count=24, horizon=2, needs_reward=True, plans=False)
    rows, _ = env.reset(seed=7)
    assert not env.teacher
    assert all(env.observation_space(agent).contains(obs) for agent, obs in rows.items())
    world = env.world
    family = world.family_decisions.family
    couple = next(c for c in family.couples.values() if world.relationship_choices.can_plan_child(c))
    previous = world.family_needs()
    family.add_child(family.household_of(couple.a), [couple.a, couple.b], 0)
    assert world.family_needs_reward(previous) == [0] * len(world.residents)


def test_marriage_without_procedural_plans_leaves_plans_and_surnames_unchanged():
    env = FamilyTown(count=24, horizon=2, needs_reward=True, plans=False, publish_baselines=False)
    env.reset(seed=7)
    family = env.world.family_decisions.family
    couple = next(c for c in family.couples.values() if c.status == "living together")
    names = [person.surname for person in family.people]
    family.set_status(couple, "married")
    assert couple.status == "married"
    assert all(r.plan is None for r in env.world.residents)
    assert [person.surname for person in family.people] == names


def test_a_child_waiting_at_school_after_pickup_time_gets_upset_faster_than_at_home():
    town = HoursTown(count=12, horizon=4)
    town.reset(seed=3, options={"hour": 6})
    decisions = town.world.family_decisions
    child = SimpleNamespace(id=999, age=7)
    town.world.minute = 2 * 1440 + 16 * 60
    assert decisions.care_rate(child, ()) == -0.004
    town.world.minute = 2 * 1440 + 12 * 60
    assert decisions.care_rate(child, ()) == 0


def test_a_child_below_full_wellbeing_costs_each_decision_with_a_level_charge(monkeypatch):
    import simulation.family_decisions as decisions

    town = HoursTown(count=20, horizon=1, needs_reward=True, plans=False, closures=False, events=())
    town.reset(seed=7, options={"hour": 14})
    world = town.world
    parent = next(r for r in world.residents if world.family_decisions.family.kids_of(r.id))
    for child in world.family_decisions.family.kids_of(parent.id):
        child.wellbeing = 0.5
    before = world.family_needs()
    monkeypatch.setattr(decisions, "CHILD_LEVEL", 0)
    plain = world.family_needs_reward(before)[parent.id]
    monkeypatch.setattr(decisions, "CHILD_LEVEL", 0.02)
    charged = world.family_needs_reward(before)[parent.id]
    assert abs((charged - plain) - 0.02 * (0.5 - 1)) < 1e-12


def test_a_child_waits_at_school_until_collected_only_with_the_option():
    for collect in (False, True):
        town = HoursTown(count=20, horizon=1, needs_reward=True, plans=False, closures=False, events=(),
                         collect_children=collect)
        town.reset(seed=7, options={"hour": 14})
        decisions = town.world.family_decisions
        child = next(c for c in decisions.family.children if 4 <= c.age <= 11)
        day = 2 * 1440
        town.world.minute = day + 16 * 60
        assert decisions.pickup_due(child)
        town.world.minute = day + 20 * 60
        assert decisions.pickup_due(child) == collect
        if collect:
            assert decisions.care_rate(child, ()) == -0.004, "still upset at 20:00"
        decisions.pickups[child.id] = 2
        assert not decisions.pickup_due(child), "a collected child is home"
