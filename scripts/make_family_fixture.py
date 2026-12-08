"""Generate the family parity fixture: python -m scripts.make_family_fixture."""

import json
from pathlib import Path

from environments.resident_town import DEFAULT_LAYOUT
from environments.social_town import HoursTown
from simulation.city.navgraph import NavGraph
from simulation.city.schema import CityLayout
from simulation.decision_catalogue import ACTIONS7, DecisionCatalogue
from simulation.family import FamilyLife
from simulation.family_choices import RelationshipChoices
from simulation.family_decisions import FamilyAction, FamilyDecisions
from simulation.social import SocialSimulation
from simulation.travel import trip_times

OUT = Path(__file__).resolve().parents[1] / "tests/fixtures/family_fixture.json"


def needs_replay(world):
    resident = world.residents[0]
    scenarios = [
        {"hunger": -0.2},
        {"fatigue": -0.2},
        {"energy": 0.2},
        {"health": 0.2},
        {"hunger": 0.2, "fatigue": 0.2, "energy": -0.2, "health": -0.2},
    ]
    results = []
    for changes in scenarios:
        for name in ("hunger", "fatigue", "energy", "health"):
            setattr(resident, name, 0.5)
        before = world.family_needs()
        for name, change in changes.items():
            setattr(resident, name, getattr(resident, name) + change)
        results.append({"changes": changes, "reward": [round(x, 8) for x in world.family_needs_reward(before)]})
    return results


def replay(seed: int, count: int, minute: float) -> dict:
    layout = CityLayout.model_validate_json(DEFAULT_LAYOUT.read_bytes())
    world = SocialSimulation(layout, NavGraph(layout), count, seed, minute)
    family = FamilyLife(world, seed=seed, genders=lambda ident: "m" if ident % 2 else "f")
    couples = list(family.couples.values())
    initial = {
        "people": [[p.gender, p.orientation, p.first, p.surname, p.partner, p.household] for p in family.people],
        "couples": [[c.a, c.b, c.status, round(c.since, 8), round(c.satisfaction, 8), round(c.fit, 8)] for c in couples],
        "households": [[h.home, h.members.copy(), h.kids.copy(), h.flatmates] for h in family.households],
        "children": [[c.first, c.surname, c.gender, c.age, c.parents, c.household] for c in family.children],
        "slots": [[r.id, s["start"], s["end"], s["place"], s["with"], s["note"]] for r in world.residents
                  for s in r.plan or () if s["note"].startswith(("school run", "picking up", "family tea", "tea with", "date night"))],
    }
    for ident, r in enumerate(world.residents):
        r.x, r.z = 20 * ident, 0
        r.indoors = False
        r.loneliness, r.fatigue, r.stress = 0.5, 0.4, 0.3
    a, b = world.residents[couples[0].a], world.residents[couples[0].b]
    b.x = a.x + 2
    b.relationships[a.id].conflict = 0.6

    # Exercise a newborn's overnight effect. No hourly decisions run in this scene.
    parent = next(h for h in family.households if len(h.members) == 2)
    family.add_child(parent, parent.members, 0)
    world.minute += 24
    family.advance()
    later = {
        "satisfaction": [round(c.satisfaction, 8) for c in couples],
        "loneliness": [round(r.loneliness, 8) for r in world.residents],
        "fatigue": [round(r.fatigue, 8) for r in world.residents],
    }
    world.minute = 15.25 * 60
    family.last_minute = world.minute
    decisions = FamilyDecisions(world, family)
    child = next(c for c in family.children if 4 <= c.age <= 11)
    parent = world.residents[child.parents[0]]
    partner_id = family.people[parent.id].partner
    partner = world.residents[partner_id]
    partner.x, partner.z = parent.x + 2, parent.z
    near = [partner]
    before = decisions.features(parent, near)
    decisions.assign(parent, FamilyAction.CARE, near)
    destination = parent.goal
    node = world.nodes[destination]
    parent.x, parent.z, parent.reached = node.x, node.z, True
    world.minute += 4
    decisions.advance()
    after = decisions.features(parent, [])
    policy = {"parent": parent.id, "child": child.id, "destination": destination,
              "before": [round(value, 8) for value in before], "after": [round(value, 8) for value in after],
              "picked_up": decisions.pickups.get(child.id) == 0}
    expanded = RelationshipChoices(decisions)
    couple = next(c for c in couples if expanded.can_plan_child(c))
    expanded.choose(world.residents[couple.a], FamilyAction.PLAN_CHILD, [], FamilyAction)
    first_vote = couple.expecting
    expanded.choose(world.residents[couple.b], FamilyAction.PLAN_CHILD, [], FamilyAction)
    birth = {"partners": [couple.a, couple.b], "first_vote": first_vote, "both_vote": couple.expecting}
    world.family_decisions, world.relationship_choices = decisions, expanded
    options = DecisionCatalogue(world, parent, world.perceive(parent))
    alternate_meal = ACTIONS7.index("Eat · option 2")
    _, meal = options.resolve(alternate_meal)
    choice = {"carer": parent.id, "mask": options.mask, "features": [round(value, 8) for value in options.features],
              "meal_action": alternate_meal, "meal_node": meal.node}
    hours = HoursTown(count=2, horizon=1)
    hours.reset(seed=seed)
    timetable = hours.world
    visits = []
    for kind in ("cafe", "shop", "restaurant", "pub"):
        building = next(b for b in hours.layout.buildings if b.kind == kind)
        place = next(d for d in hours.layout.destinations if d.building == building.id)
        start, end, weekday = timetable.opening_hours[place.node]
        for check in (start - 1, start, end - 1, end, max(0, weekday) * 1440 + start):
            timetable.minute = check
            visits.append([place.node, check, timetable.scheduled_open(place.node)])
    travel = [(85, 15, 7, 1.4), (120, 110, 4, 1.4), (79, 0, 0, 1.4), (180, 10, 8, 1.6)]
    return {"seed": seed, "count": count, "minute": minute, "initial": initial, "later": later, "policy": policy,
            "birth": birth, "choice": choice, "timetable": visits, "needs_reward": needs_replay(timetable),
            "travel": [[*case, trip_times(*case)] for case in travel]}


if __name__ == "__main__":
    OUT.write_text(json.dumps(replay(7, 24, 180), indent=2) + "\n", encoding="utf-8")
