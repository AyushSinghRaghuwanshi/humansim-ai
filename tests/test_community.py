import json

from environments.social_town import CommunityTown
from scripts.make_community_fixture import OUT, replay
from simulation.community_policy import ACTIONS8, FEATURES8
from simulation.decision_catalogue import ACTIONS7, FEATURES7


def test_new_actions_and_world_effects_match_shared_fixture():
    assert replay() == json.loads(OUT.read_text(encoding="utf-8"))
    assert ACTIONS8[:len(ACTIONS7)] == ACTIONS7
    assert FEATURES8[:len(FEATURES7)] == FEATURES7


def test_community_environment_returns_append_only_observations_and_masks():
    town = CommunityTown(count=8, horizon=1)
    rows, _ = town.reset(seed=7)
    assert all(town.observation_space(agent).contains(row) for agent, row in rows.items())
    assert town.action_masks().shape == (8, len(ACTIONS8))
    assert not town.teacher
