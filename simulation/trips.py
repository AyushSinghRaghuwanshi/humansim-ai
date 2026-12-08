"""Trips carry on until arrival.

A resident who chooses somewhere to go keeps going until they arrive. They decide again
sooner if two hours pass, they become unavailable, or someone asks them out. Where to go
and when is still the policy's choice; this only sets how long one choice lasts.
"""

from __future__ import annotations

TRIP_LIMIT = 120  # simulated minutes


class Trips:
    def __init__(self, world):
        self.world = world
        self.since: dict[int, float] = {}

    def committed(self, resident) -> bool:
        started = self.since.get(resident.id)
        if started is None or resident.unavailable or resident.goal is None or resident.reached:
            return False
        decisions = getattr(self.world, "family_decisions", None)
        if decisions is not None and decisions.pending(resident.id) is not None:
            return False
        return self.world.minute - started < TRIP_LIMIT

    def chose(self, resident, action: int, minute: float):
        """Record a decision taken at `minute`; a committed resident is not deciding."""
        if action != 0 and not resident.unavailable:
            self.since[resident.id] = minute
