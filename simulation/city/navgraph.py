"""Pedestrian navigation graph built from a :class:`CityLayout`.

Deterministic A* over the sidewalk/crossing graph. The RL policy chooses *where*
to go; this module decides *how* to get there (see docs/DECISIONS.md, D-004).
"""

from __future__ import annotations

import math

import networkx as nx
import numpy as np

from simulation.city.schema import CityLayout


class NavGraph:
    def __init__(self, layout: CityLayout, crossing_penalty: float = 1.0) -> None:
        self.layout = layout
        self.graph = nx.Graph()
        for node in layout.nav_nodes:
            self.graph.add_node(node.id, x=node.x, z=node.z, kind=node.kind)
        for edge in layout.nav_edges:
            weight = edge.length * (crossing_penalty if edge.crossing else 1.0)
            self.graph.add_edge(edge.a, edge.b, weight=weight, length=edge.length, crossing=edge.crossing)
        self._ids = np.array([n.id for n in layout.nav_nodes], dtype=np.int64)
        self._xz = np.array([[n.x, n.z] for n in layout.nav_nodes], dtype=np.float64)

    def position(self, node_id: int) -> tuple[float, float]:
        data = self.graph.nodes[node_id]
        return data["x"], data["z"]

    def nearest_node(self, x: float, z: float) -> int:
        d2 = np.sum((self._xz - np.array([x, z])) ** 2, axis=1)
        return int(self._ids[int(np.argmin(d2))])

    def _heuristic(self, a: int, b: int) -> float:
        ax, az = self.position(a)
        bx, bz = self.position(b)
        return math.hypot(ax - bx, az - bz)

    def shortest_path(self, start: int, goal: int) -> list[int]:
        return nx.astar_path(self.graph, start, goal, heuristic=self._heuristic, weight="weight")

    def path_length(self, path: list[int]) -> float:
        return float(sum(self.graph.edges[a, b]["length"] for a, b in zip(path, path[1:])))

    def is_connected(self) -> bool:
        return nx.is_connected(self.graph)
