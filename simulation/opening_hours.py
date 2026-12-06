"""Business timetables shared with frontend/src/world/openingHours.js."""

import json
from pathlib import Path

HOURS = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/src/world/openingHours.json").read_text(encoding="utf-8")
)


def hours_by_node(layout) -> dict:
    if layout.theme != "british":
        return {}
    buildings = {b.id: b for b in layout.buildings}
    result = {}
    for destination in layout.destinations:
        building = buildings.get(destination.building)
        if building is None:
            continue
        if building.opening_hours is not None:
            result[destination.node] = building.opening_hours
            continue
        if building.kind not in HOURS:
            continue
        number = int(building.id.removeprefix("bld_"))
        closed_day = (number // 5) % 5 if number % 5 == 0 else -1
        result[destination.node] = (*HOURS[building.kind], closed_day)
    return result


def periods_on(hours, day):
    if isinstance(hours[0], int):
        start, end, closed_day = hours
        return () if day % 7 == closed_day else ((start, end),)
    return hours[day % 7]


def is_open(hours, minute: float) -> bool:
    if hours is None:
        return True
    day, local = int(minute // 1440), minute % 1440
    return any(start <= local < end for start, end in periods_on(hours, day))


def minutes_to_close(hours, minute: float) -> float | None:
    """None denotes a place without closing hours."""
    if hours is None:
        return None
    day, local = int(minute // 1440), minute % 1440
    end = next((end for start, end in periods_on(hours, day) if start <= local < end), 0)
    if end == 0:
        return 0
    remaining = end - local
    for offset in range(1, 8):
        if end < 1440:
            return remaining
        next_day = periods_on(hours, day + offset)
        if not next_day or next_day[0][0] != 0:
            return remaining
        end = next_day[0][1]
        remaining += end
    return None
