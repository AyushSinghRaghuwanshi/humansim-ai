"""Checks that generated towns are sane: nothing overlaps and you can walk everywhere."""

from __future__ import annotations

import math

import pytest

from simulation.city import CityConfig, CityLayout, NavGraph, generate_city

SEEDS = [0, 1, 7, 42, 1234]


def _overlap(a: tuple[float, float, float, float], b: tuple[float, float, float, float], margin: float = 0.0) -> bool:
    return a[0] - margin < b[1] and b[0] - margin < a[1] and a[2] - margin < b[3] and b[2] - margin < a[3]


@pytest.fixture(scope="module", params=SEEDS)
def layout(request: pytest.FixtureRequest) -> CityLayout:
    return generate_city(CityConfig(seed=request.param))


def test_generation_is_deterministic() -> None:
    a = generate_city(CityConfig(seed=3)).model_dump_json()
    b = generate_city(CityConfig(seed=3)).model_dump_json()
    assert a == b


def test_different_seeds_give_different_layouts() -> None:
    assert generate_city(CityConfig(seed=1)).model_dump_json() != generate_city(CityConfig(seed=2)).model_dump_json()


def test_building_count_in_scope(layout: CityLayout) -> None:
    assert 110 <= len(layout.buildings) <= 220
    kinds = {b.kind for b in layout.buildings}
    assert {"police", "cafe", "restaurant", "market", "office", "home"} <= kinds


def test_buildings_do_not_overlap(layout: CityLayout) -> None:
    for i, a in enumerate(layout.buildings):
        for b in layout.buildings[i + 1:]:
            assert not _overlap(a.aabb(), b.aabb(), margin=1.0), (a.id, b.id)


def test_buildings_stay_inside_their_block_and_off_sidewalks(layout: CityLayout) -> None:
    sw = layout.sidewalk_width
    for bld in layout.buildings:
        x0, x1, z0, z1 = bld.aabb()
        assert any(
            x0 >= blk.x0 + sw and x1 <= blk.x1 - sw and z0 >= blk.z0 + sw and z1 <= blk.z1 - sw
            for blk in layout.blocks
        ), bld.id


def test_nav_nodes_not_inside_buildings(layout: CityLayout) -> None:
    for node in layout.nav_nodes:
        for bld in layout.buildings:
            x0, x1, z0, z1 = bld.aabb()
            assert not (x0 < node.x < x1 and z0 < node.z < z1), (node.id, bld.id)


def test_nav_edges_do_not_pass_through_buildings(layout: CityLayout) -> None:
    nodes = {n.id: n for n in layout.nav_nodes}
    for edge in layout.nav_edges:
        a, b = nodes[edge.a], nodes[edge.b]
        for t in [k / 10 for k in range(11)]:
            x, z = a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t
            for bld in layout.buildings:
                x0, x1, z0, z1 = bld.aabb()
                assert not (x0 + 0.05 < x < x1 - 0.05 and z0 + 0.05 < z < z1 - 0.05), (edge, bld.id)


def test_props_not_inside_buildings(layout: CityLayout) -> None:
    for prop in layout.props:
        for bld in layout.buildings:
            assert not _overlap((prop.x, prop.x, prop.z, prop.z), bld.aabb(), margin=0.5), (prop, bld.id)


def test_nav_graph_connected_and_destinations_reachable(layout: CityLayout) -> None:
    nav = NavGraph(layout)
    assert nav.is_connected()
    dest_nodes = [d.node for d in layout.destinations]
    assert len(set(dest_nodes)) == len(dest_nodes)
    start = dest_nodes[0]
    for goal in dest_nodes[1:]:
        path = nav.shortest_path(start, goal)
        assert path[0] == start and path[-1] == goal
        straight = math.hypot(*(p - q for p, q in zip(nav.position(start), nav.position(goal))))
        assert nav.path_length(path) >= straight - 1e-6


def test_every_building_has_a_destination(layout: CityLayout) -> None:
    by_building = {d.building for d in layout.destinations if d.building}
    assert by_building == {b.id for b in layout.buildings}
    assert any(d.kind == "park" for d in layout.destinations)


def test_nearest_node() -> None:
    layout = generate_city()
    nav = NavGraph(layout)
    node = layout.nav_nodes[10]
    assert nav.nearest_node(node.x + 0.1, node.z - 0.1) == node.id


def test_json_roundtrip() -> None:
    layout = generate_city()
    again = CityLayout.model_validate_json(layout.model_dump_json())
    assert again == layout
