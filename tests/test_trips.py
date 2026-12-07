from environments.social_town import HoursTown
from simulation.residents import Action
from simulation.trips import TRIP_LIMIT


def town(**kwargs):
    environment = HoursTown(count=4, horizon=200, events=(), closures=False, plans=False, commit_trips=True, **kwargs)
    environment.reset(seed=7, options={"hour": 10})
    return environment


def far_node(world, resident):
    return max(world.homes, key=lambda node: (world.nodes[node].x - resident.x) ** 2 + (world.nodes[node].z - resident.z) ** 2)


def go_home_far(environment):
    world = environment.world
    resident = world.residents[0]
    resident.home = far_node(world, resident)
    actions = {agent: int(Action.CONTINUE) for agent in environment.agents}
    actions[environment.agents[0]] = int(Action.GO_HOME)
    environment.step(actions)
    return world, resident


def test_a_chosen_trip_carries_on_until_arrival():
    environment = town()
    assert environment.action_masks().all(), "nobody is committed before choosing"
    world, resident = go_home_far(environment)
    assert not resident.reached
    mask = environment.action_masks()[0]
    assert mask[int(Action.CONTINUE)] and mask.sum() == 1
    assert environment.action_masks()[1:].all(), "residents who did not choose stay free"
    while not resident.reached and environment.agents:
        environment.step({agent: 0 for agent in environment.agents})
        if world.minute - environment.trips.since[resident.id] >= TRIP_LIMIT:
            break
    assert environment.action_masks()[0].all(), "arriving or two hours on frees the next choice"


def test_a_trip_ends_after_two_hours_or_an_invitation():
    environment = town()
    world, resident = go_home_far(environment)
    assert not environment.action_masks()[0].all()
    world.family_decisions.invites[resident.id] = (1, world.minute - 1, world.minute + 30)
    assert environment.action_masks()[0].all(), "being asked out needs an answer"
    world.family_decisions.invites.clear()
    world.minute = environment.trips.since[resident.id] + TRIP_LIMIT
    assert environment.action_masks()[0].all()


def test_towns_without_trip_commitment_keep_their_sampling():
    assert not hasattr(HoursTown(count=2, horizon=1), "action_masks")
