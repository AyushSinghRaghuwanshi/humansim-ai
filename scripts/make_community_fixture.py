"""Generate the shared community-action and closing-time fixture."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

from environments.resident_town import DEFAULT_LAYOUT
from simulation.city.navgraph import NavGraph
from simulation.city.schema import CityLayout
from simulation.community_policy import ACTIONS8, CommunityCatalogue, CommunitySimulation
from simulation.family_decisions import FEATURES6
from simulation.residents import Action

OUT = Path("tests/fixtures/community_fixture.json")


def replay():
    layout = CityLayout.model_validate_json(DEFAULT_LAYOUT.with_name("city_layout_uk.json").read_bytes())
    world = CommunitySimulation(layout, NavGraph(layout), 2, 7, 952, closures=False, plans=None)
    venue = next(place.node for place in layout.destinations if place.kind == "food"
                 and world.opening_hours[place.node][1] == 960 and world.scheduled_open(place.node))
    host, guest = world.residents
    node = world.nodes[venue]
    for resident in (host, guest):
        resident.x, resident.z = node.x, node.z
        resident.indoors = False
        resident.loneliness = 0.5
    world.meet(host, guest, 0.5)
    senses = SimpleNamespace(nearby=[guest], event=None)
    initial = CommunityCatalogue(world, host, senses)
    invite = ACTIONS8.index("Invite to meet · option 1")
    join = ACTIONS8.index("Join meetup · option 1")
    intent, target = initial.resolve(invite)
    assert target.node == venue
    world.meetups.choose(host, intent, target)

    guest_senses = SimpleNamespace(nearby=[host], event=None)
    offered = CommunityCatalogue(world, guest, guest_senses)
    assert guest.id not in world.meetups.membership
    decline = ACTIONS8.index("Decline meetup · option 1")
    world.meetups.choose(guest, *offered.resolve(decline))
    assert not CommunityCatalogue(world, guest, guest_senses).mask[join]

    world.meetups.choose(host, intent, target)
    world.meetups.choose(guest, *offered.resolve(join))
    world.meetups.advance(4)
    together = [round(r.loneliness, 8) for r in world.residents]
    assert all(r.indoors for r in world.residents)
    assert all(value < 0.5 for value in together)

    world.step([Action.CONTINUE, Action.CONTINUE], world.observe())
    world.step([Action.CONTINUE, Action.CONTINUE], world.observe())
    assert not world.meetups.groups and not any(r.indoors for r in world.residents)
    assert all(r.goal == venue for r in world.residents)

    # The player asks the guest to walk along; the guest accepts and is eased while walking.
    world.player.invite(guest)
    asked = CommunityCatalogue(world, guest, guest_senses)
    accept = ACTIONS8.index("Walk with the player")
    assert asked.mask[accept] and asked.resolve(accept)[0] == "Walk with the player"
    guest.loneliness = 0.5
    world.player.choose(guest, True)
    world.player.advance(4)
    walking = CommunityCatalogue(world, guest, guest_senses)
    assert walking.mask[0] and not any(walking.mask[1:accept])
    return {
        "accept": accept, "asked_mask": asked.mask[-2:], "asked_features": asked.features[-2:],
        "walk_goal": guest.goal, "walk_loneliness": round(guest.loneliness, 8),
        "walking_features": [round(value, 8) for value in walking.features[-2:]],
        "venue": venue, "invite": invite, "join": join, "decline": decline,
        "host_mask": initial.mask, "host_features": [round(value, 8) for value in initial.features],
        "guest_mask": offered.mask, "guest_features": [round(value, 8) for value in offered.features],
        "observation_size": len(FEATURES6) + len(initial.features),
        "action_size": len(ACTIONS8), "together": together, "closed_at": world.minute,
    }


if __name__ == "__main__":
    OUT.write_text(json.dumps(replay(), separators=(",", ":")) + "\n", encoding="utf-8")
