"""Business timetables shared with frontend/src/world/openingHours.js."""

import json
from pathlib import Path

HOURS = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/src/world/openingHours.json").read_text(encoding="utf-8")
)


def hours_by_node(layout) -> dict[int, tuple[int, int, int]]:
    if layout.theme != "british":
        return {}
    buildings = {b.id: b for b in layout.buildings}
    result = {}
    for destination in layout.destinations:
        building = buildings.get(destination.building)
        if building is None or building.kind not in HOURS:
            continue
        number = int(building.id.removeprefix("bld_"))
        closed_day = (number // 5) % 5 if number % 5 == 0 else -1
        result[destination.node] = (*HOURS[building.kind], closed_day)
    return result


def is_open(hours: tuple[int, int, int] | None, minute: float) -> bool:
    if hours is None:
        return True
    start, end, closed_day = hours
    return (minute // 1440) % 7 != closed_day and start <= minute % 1440 < end


def minutes_to_close(hours, minute: float) -> float | None:
    """None denotes a place without closing hours."""
    if hours is None:
        return None
    return hours[1] - minute % 1440 if is_open(hours, minute) else 0
