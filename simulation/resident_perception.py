"""Spatial queries for the headless resident model."""

from __future__ import annotations

from collections import defaultdict
from math import cos, floor, hypot, sin
from typing import Protocol

from simulation.city.schema import CityLayout


class Point(Protocol):
    x: float
    z: float


class Observer(Point, Protocol):
    heading: float


CELL_SIZE = 16


def cells(x0: float, z0: float, x1: float, z1: float):
    for x in range(floor(x0 / CELL_SIZE), floor(x1 / CELL_SIZE) + 1):
        for z in range(floor(z0 / CELL_SIZE), floor(z1 / CELL_SIZE) + 1):
            yield x, z


def crosses(a: Point, b: Point, bounds: tuple[float, float, float, float]) -> bool:
    x0, x1, z0, z1 = bounds
    enter, leave = 0.0, 1.0
    for start, finish, low, high in ((a.x, b.x, x0, x1), (a.z, b.z, z0, z1)):
        change = finish - start
        if abs(change) < 1e-7:
            if start <= low or start >= high:
                return False
            continue
        u, v = (low - start) / change, (high - start) / change
        enter, leave = max(enter, min(u, v)), min(leave, max(u, v))
        if enter >= leave:
            return False
    return enter < 0.999 and leave > 0.001


class Neighbourhood[T: Point]:
    def __init__(self, layout: CityLayout):
        self.people: dict[tuple[int, int], list[T]] = defaultdict(list)
        self.walls = defaultdict(list)
        for building in layout.buildings:
            bounds = building.aabb()
            x0, x1, z0, z1 = bounds
            for cell in cells(x0, z0, x1, z1):
                self.walls[cell].append(bounds)

    def rebuild(self, people):
        self.people.clear()
        for person in people:
            self.people[floor(person.x / CELL_SIZE), floor(person.z / CELL_SIZE)].append(person)

    def near(self, position: Point, radius: float) -> list[T]:
        return [other
                for cell in cells(position.x - radius, position.z - radius, position.x + radius, position.z + radius)
                for other in self.people.get(cell, ())
                if (position.x - other.x) ** 2 + (position.z - other.z) ** 2 <= radius ** 2]

    def clear(self, a: Point, b: Point) -> bool:
        return not any(crosses(a, b, bounds)
                       for cell in cells(min(a.x, b.x), min(a.z, b.z), max(a.x, b.x), max(a.z, b.z))
                       for bounds in self.walls.get(cell, ()))

    def can_see(self, source: Observer, target: Point) -> bool:
        dx, dz = target.x - source.x, target.z - source.z
        return dx * sin(source.heading) + dz * cos(source.heading) >= hypot(dx, dz) * 0.32 and self.clear(source, target)
