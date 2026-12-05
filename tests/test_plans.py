import json
from pathlib import Path
from types import SimpleNamespace

from simulation.city.navgraph import NavGraph
from simulation.city.schema import CityLayout
from simulation.plans import PLAN_ACTIVITIES, name_for, procedural_plan, reconcile, shift_coverage, usable, validate
from simulation.residents import FEATURES, ResidentSimulation, seeded_random

ROOT = Path(__file__).resolve().parents[1]
LAYOUT = CityLayout.model_validate_json((ROOT / "frontend/public/city/city_layout.json").read_bytes())


def town(**options):
    return ResidentSimulation(LAYOUT, NavGraph(LAYOUT), 12, 2026, 360.0, **options)


def test_procedural_plans_are_ordered_and_match_the_browser_fixture():
    world = town(plans="procedural")
    for r in world.residents:
        assert all(a["end"] <= b["start"] + 1e-9 for a, b in zip(r.plan, r.plan[1:]))
        assert all(s["activity"] in PLAN_ACTIVITIES for s in r.plan)
        assert shift_coverage(r.plan, r.shift) == 1.0
    # The browser test reads the same file, so both languages make the same days.
    fixture = json.loads((ROOT / "tests/fixtures/plans_seed2026.json").read_text(encoding="utf-8"))
    assert {int(k): v for k, v in fixture.items()} == {r.id: r.plan for r in world.residents}


def test_plan_features_and_meetups():
    world = town(plans="procedural")
    rows = world.observe()
    assert len(rows[0].features) == len(FEATURES) == 66
    assert sum(rows[0].features[57:64]) == 1  # one activity planned at 06:00
    assert town().observe()[0].features[57:66] == [0.0] * 8 + [1.0]  # no plans: neutral


def test_validator_keeps_only_grounded_content():
    raw = json.dumps({"plan": [
        {"start": "07:00", "end": "08:00", "activity": "eat", "with": None},
        {"start": "08:00", "end": "11:00", "activity": "work"},
        {"start": "11:00", "end": "12:00", "activity": "socialise", "with": name_for(4)},
        {"start": "12:00", "end": "13:00", "activity": "socialise", "with": "Gandalf the Grey"},
        {"start": "13:00", "end": "14:00", "activity": "skydive"},
        {"start": "15:00", "end": "14:00", "activity": "rest"},
        {"start": "13:30", "end": "15:00", "activity": "shop"},
    ]})
    plan, counts = validate(raw, known=[4, 9], meet_place=77)
    assert [s["activity"] for s in plan] == ["eat", "work", "socialise", "socialise", "shop"]
    assert plan[2]["with"] == 4 and plan[2]["place"] == 77
    assert plan[3]["with"] is None  # the invented person is dropped, the activity kept
    assert counts["unknown_person"] == 1 and counts["bad_activity"] == 1 and counts["bad_time"] == 1
    assert validate("not json", [], None)[1]["not_json"] == 1
    assert usable(plan, 8.0) and not usable(plan[:2], 14.0)


def test_reconcile_writes_the_meetup_into_the_invitees_free_time():
    a = SimpleNamespace(traits=(0.5, 0.9, 0.95), shift=8.0, sleep=23.0)
    plans = {0: [{"start": 18.0, "end": 19.0, "activity": "socialise", "with": 1, "place": 5, "note": ""}],
             1: [{"start": 17.5, "end": 20.0, "activity": "rest", "with": None, "place": None, "note": ""}]}
    assert reconcile(plans) == 2  # written into 1's day, then found there from 1's side
    assert [(s["start"], s["activity"]) for s in plans[1]] == [(17.5, "rest"), (18.0, "socialise"), (19.0, "rest")]
    assert plans[1][1]["with"] == 0
    busy = {0: [{"start": 9.0, "end": 10.0, "activity": "socialise", "with": 1, "place": 5, "note": ""}],
            1: [{"start": 8.0, "end": 11.0, "activity": "work", "with": None, "place": None, "note": ""}]}
    reconcile(busy)
    assert busy[0][0]["with"] is None  # work is never overwritten
    assert procedural_plan(a, seeded_random(3), 1, 5)[-1]["end"] == 24.0


def test_plan_aware_rules_follow_the_plan_more():
    from environments.resident_town import ResidentTown
    adherence = {}
    for follow in (True, False):
        env = ResidentTown(count=8, horizon=200, plans="procedural")
        env.reset(seed=3, options={"hour": 6.0})
        while env.agents:
            w = env.world
            env.step({a: int(w.rule(r, row, True, follow)) for a, r, row in zip(env.agents, w.residents, env.rows)})
        adherence[follow] = sum(m["plan_adherence"] for m in env.metrics()) / 8
    assert adherence[True] > adherence[False] + 0.15
