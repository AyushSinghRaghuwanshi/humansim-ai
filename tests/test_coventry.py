import json
from pathlib import Path

from environments.social_town import CommunityTown
from scripts.import_coventry import parse_opening_hours
from simulation.opening_hours import is_open, minutes_to_close


def test_coventry_layout_is_connected_and_supports_the_resident_environment():
    path = Path("frontend/public/city/city_layout_coventry.json")
    town = CommunityTown(layout=path, count=8, horizon=1)
    rows, _ = town.reset(seed=7)
    assert town.layout.source.provider == "OpenStreetMap"
    assert town.nav.is_connected()
    assert all(town.observation_space(agent).contains(row) for agent, row in rows.items())
    assert any(building.opening_hours for building in town.layout.buildings)
    assert all(road.path for road in town.layout.roads)


def test_imported_business_hours_match_the_browser_fixture():
    fixture = json.loads(Path("tests/fixtures/coventry_hours.json").read_text(encoding="utf-8"))
    week = parse_opening_hours(fixture["source"])
    assert [list(map(list, day)) for day in week] == fixture["week"]
    for minute, expected_open, expected_remaining in fixture["checks"]:
        assert is_open(week, minute) == expected_open
        assert minutes_to_close(week, minute) == expected_remaining
    assert minutes_to_close(parse_opening_hours("24/7"), 1102) is None
    assert parse_opening_hours("sunrise-sunset") is None
