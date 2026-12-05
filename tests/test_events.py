import math

import numpy as np

from environments.resident_town import ResidentTown
from simulation.events import KINDS, TownEvents, Variation, free_for, insert_slot
from simulation.residents import Action
from training.curriculum import STAGES, stage_at


def test_insert_slot_trims_overlaps():
    plan = [{"start": 8, "end": 12, "activity": "work"}, {"start": 12, "end": 14, "activity": "eat"},
            {"start": 14, "end": 18, "activity": "explore"}]
    out = insert_slot(plan, {"start": 13, "end": 15, "activity": "socialise"})
    assert [(s["start"], s["end"], s["activity"]) for s in out] == [(8, 12, "work"), (12, 13, "eat"), (13, 15, "socialise"), (15, 18, "explore")]
    assert not free_for(plan, 9, 10)
    assert free_for(plan, 13, 15)


def test_events_run_and_report_metrics():
    town = ResidentTown(count=12, horizon=360, plans="procedural", events=KINDS)
    town.reset(seed=1, options={"hour": 6.0})
    while town.agents:
        town.step(dict(town.rules))
    m = town.event_metrics()
    assert m["gatherings"] >= 1 and m["illnesses"] >= 1 and m["shift_changes"] >= 1
    assert 0 <= m["gathering_attendance"] <= 1
    kinds = {e["kind"] for e in town.town_events.log}
    assert kinds == set(KINDS)


def test_gathering_joiners_get_a_plan_slot_at_the_venue():
    town = ResidentTown(count=12, horizon=10, plans="procedural")
    town.reset(seed=2, options={"hour": 10.0})
    events = TownEvents(town.world, kinds=())
    events.start_gathering()
    g = events.gatherings[0]
    assert len(g.informed) >= 2
    for rid in g.joined:
        slot = next(s for s in town.world.residents[rid].plan if s["note"] == "community gathering")
        assert slot["place"] == g.venue and slot["activity"] == "socialise"


def test_illness_is_seen_as_need_for_help_and_help_is_timed():
    town = ResidentTown(count=6, horizon=10, plans="procedural")
    town.reset(seed=3, options={"hour": 10.0})
    w = town.world
    for r in w.residents:
        r.indoors = r.unavailable = False
    events = TownEvents(w, kinds=())
    events.start_illness()
    ill = events.illnesses[0]
    patient = w.residents[ill.resident]
    helper = next(r for r in w.residents if r is not patient)
    helper.x, helper.z, helper.heading = patient.x + 1, patient.z, -math.pi / 2
    rows = w.observe()
    assert rows[helper.id].features[23] == 1
    helper.action = Action.HELP
    events.update_illness(ill)
    assert ill.helped_at == w.minute


def test_variation_and_curriculum_schedule():
    v = Variation(events=KINDS, random_needs=True, lonely=True, friendships=True, shift_jitter=1.0)
    town = ResidentTown(count=8, horizon=5, variation=v)
    town.reset(seed=4)
    assert any(r.relationships for r in town.world.residents)
    assert all(r.plan for r in town.world.residents)
    planned = [r.meetups_planned for r in town.world.residents]
    assert planned == [sum(1 for s in r.plan if s["activity"] == "socialise" and s["with"] is not None) for r in town.world.residents]
    steps = 262_144
    stages = [stage_at("curriculum", d, steps) for d in np.linspace(0, steps - 1, 50).astype(int)]
    assert stages[0] == 0 and stages[-1] == len(STAGES) - 1 and stages == sorted(stages)
    assert stage_at("randomised", 0, steps) == len(STAGES) - 1
