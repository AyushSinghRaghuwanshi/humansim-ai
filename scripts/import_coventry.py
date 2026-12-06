"""Convert a small OpenStreetMap XML extract to the HumanSim town format.

Download the permitted extract with scripts documented in docs/COVENTRY.md. The
converter is an offline, deterministic transform and never requests more data.
"""

from __future__ import annotations

import argparse
import hashlib
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

import networkx as nx

from simulation.city.layout import DESTINATION_KIND, HEIGHTS
from simulation.city.schema import Block, Building, CityLayout, Destination, MapSource, NavEdge, NavNode, Prop, Road, Vec2

DAY_NAMES = ("Mo", "Tu", "We", "Th", "Fr", "Sa", "Su")
DAY_SELECTOR = r"(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?"
FOOD_AMENITIES = {"cafe": "cafe", "restaurant": "restaurant", "fast_food": "restaurant",
                  "pub": "pub", "bar": "pub", "food_court": "restaurant", "marketplace": "market"}
CIVIC_AMENITIES = {"school", "library", "community_centre", "townhall", "college", "university"}
PATHS = {"footway", "cycleway", "path", "pedestrian", "steps", "corridor", "bridleway", "track", "elevator"}
ROAD_WIDTHS = {"trunk": 11, "trunk_link": 7, "primary": 9, "primary_link": 7, "secondary": 8,
               "secondary_link": 6, "tertiary": 7, "tertiary_link": 6, "residential": 6,
               "unclassified": 6, "living_street": 5, "service": 4}
BUILDING_LABELS = {"home": "House", "apartment": "Flats", "office": "Office", "shop": "Shop",
                   "cafe": "Café", "restaurant": "Restaurant", "pub": "Pub", "market": "Market",
                   "community_centre": "Community building", "police": "Police station"}


def parse_opening_hours(value):
    """Read weekly clock ranges, overnight hours, split shifts and explicit days off."""
    if value == "24/7":
        return [[(0, 1440)] for _ in DAY_NAMES]
    if not value:
        return None
    schedule = [[] for _ in DAY_NAMES]
    for rule in value.split(";"):
        normalized = re.sub(r"\s*,\s*", ",", rule.strip())
        match = re.fullmatch(rf"(?:(?P<days>{DAY_SELECTOR}(?:,{DAY_SELECTOR})*)\s+)?(?P<hours>.+)", normalized)
        if not match:
            return None
        selectors = match["days"].split(",") if match["days"] else ["Mo-Su"]
        days = set()
        for selector in selectors:
            first, _, last = selector.partition("-")
            first, last = DAY_NAMES.index(first), DAY_NAMES.index(last or first)
            days.update((first + offset) % 7 for offset in range((last - first) % 7 + 1))
        if match["hours"] in ("off", "closed"):
            for day in days:
                schedule[day].clear()
            continue
        ranges = []
        for interval in match["hours"].split(","):
            times = re.fullmatch(r"([01]\d|2[0-4]):([0-5]\d)-([01]\d|2[0-9]):([0-5]\d)", interval)
            if not times:
                return None
            h0, m0, h1, m1 = map(int, times.groups())
            start, end = h0 * 60 + m0, h1 * 60 + m1
            if start >= 1440 or start == end:
                return None
            if end < start:
                end += 1440
            ranges.append((start, end))
        for day in days:
            for start, end in ranges:
                schedule[day].append((start, min(end, 1440)))
                if end > 1440:
                    schedule[(day + 1) % 7].append((0, end - 1440))
    for day, periods in enumerate(schedule):
        merged = []
        for start, end in sorted(periods):
            if merged and start <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
            else:
                merged.append((start, end))
        schedule[day] = merged
    return schedule


def tags(element):
    return {tag.attrib["k"]: tag.attrib["v"] for tag in element.findall("tag")}


def footprint(points):
    x, z = zip(*points)
    return min(x), max(x), min(z), max(z)


def contains(points, outline, point):
    x, z = point
    x0, x1, z0, z1 = outline
    if not (x0 <= x <= x1 and z0 <= z <= z1):
        return False
    inside = False
    for (ax, az), (bx, bz) in zip(points, points[1:]):
        if (az > z) != (bz > z) and x < ax + (bx - ax) * (z - az) / (bz - az):
            inside = not inside
    return inside


def venue_kind(properties):
    amenity = properties.get("amenity")
    if amenity in FOOD_AMENITIES:
        return FOOD_AMENITIES[amenity]
    if amenity in CIVIC_AMENITIES:
        return "community_centre"
    if amenity == "police":
        return "police"
    if properties.get("shop") in {"supermarket", "convenience", "greengrocer"}:
        return "market"
    return "shop" if properties.get("shop") not in (None, "no", "vacant") else None


def building_kind(properties):
    building = properties["building"]
    if building in {"roof", "shed", "shelter", "construction", "ruins", "exit"}:
        return None
    if building in {"house", "detached", "terrace", "semidetached_house"}:
        return "home"
    if building in {"apartments", "residential", "dormitory", "residential;commercial"}:
        return "apartment"
    if building in {"school", "university", "civic", "church", "cathedral", "chapel"}:
        return "community_centre"
    if building == "retail":
        return "shop"
    if building == "market":
        return "market"
    return "office"


def nearest(points, x, z):
    return min(range(len(points)), key=lambda i: (points[i][0] - x) ** 2 + (points[i][1] - z) ** 2)


def entrance_at(x, z, width, depth, street):
    dx, dz = street[0] - x, street[1] - z
    if abs(dx) / width >= abs(dz) / depth:
        side = 1 if dx >= 0 else -1
        return ("e" if side > 0 else "w"), (x + side * (width / 2 + 0.8), z)
    side = 1 if dz >= 0 else -1
    return ("s" if side > 0 else "n"), (x, z + side * (depth / 2 + 0.8))


def street_graph(ways, nodes, extent):
    roads, graph = [], nx.Graph()
    for ident, properties, refs in ways:
        highway = properties.get("highway")
        if highway not in ROAD_WIDTHS and highway not in PATHS:
            continue
        chunk = []
        for ref in refs + [None]:
            point = nodes.get(ref)
            if point is not None and max(map(abs, point)) <= extent:
                chunk.append(ref)
                continue
            if len(chunk) < 2:
                chunk.clear()
                continue
            path = [nodes[ref] for ref in chunk]
            x0, x1, z0, z1 = footprint(path)
            along_x = x1 - x0 >= z1 - z0
            roads.append(Road(id=f"road_{ident}_{len(roads)}", axis="x" if along_x else "z",
                              center=(z0 + z1) / 2 if along_x else (x0 + x1) / 2,
                              start=x0 if along_x else z0, end=x1 if along_x else z1,
                              width=ROAD_WIDTHS.get(highway, 3.2 if highway == "pedestrian" else 1.8),
                              path=[Vec2(x=x, z=z) for x, z in path]))
            walking = properties.get("foot") != "no" and properties.get("access") != "private"
            if walking and highway not in {"trunk", "trunk_link"}:
                crossing = properties.get("footway") == "crossing"
                for a, b in zip(chunk, chunk[1:]):
                    if a != b and math.dist(nodes[a], nodes[b]) > 0:
                        graph.add_edge(a, b, crossing=crossing)
            chunk.clear()
    return roads, graph


def convert(source: bytes) -> CityLayout:
    root = ET.fromstring(source)
    bounds = root.find("bounds")
    if bounds is None:
        raise ValueError("The OSM extract needs a bounds element")
    west, south, east, north = (float(bounds.attrib[key]) for key in ("minlon", "minlat", "maxlon", "maxlat"))
    mid_lon, mid_lat = (west + east) / 2, (south + north) / 2
    metres = 111195
    lon_scale = metres * math.cos(math.radians(mid_lat))
    extent = 502
    nodes = {int(node.attrib["id"]):
             (round((float(node.attrib["lon"]) - mid_lon) * lon_scale, 2),
              round((mid_lat - float(node.attrib["lat"])) * metres, 2)) for node in root.findall("node")}
    nodes_with_tags = [(nodes[int(node.attrib["id"])], tags(node)) for node in root.findall("node") if node.find("tag") is not None]
    ways = [(int(way.attrib["id"]), tags(way), [int(node.attrib["ref"]) for node in way.findall("nd")])
            for way in root.findall("way")]
    roads, graph = street_graph(ways, nodes, extent)
    if not graph.number_of_edges():
        raise ValueError("No connected walking routes were found")
    connected = max(nx.connected_components(graph), key=len)
    nav_nodes, nav_edges, places, buildings, props, blocks = [], [], [], [], [], []
    street_ids = {}

    def add_node(point, kind, ref=None):
        ident = len(nav_nodes)
        nav_nodes.append(NavNode(id=ident, x=point[0], z=point[1], kind=kind, ref=ref))
        return ident

    def edge(a, b, crossing=False):
        first, second = nav_nodes[a], nav_nodes[b]
        length = math.hypot(first.x - second.x, first.z - second.z)
        nav_edges.append(NavEdge(a=a, b=b, length=max(length, 0.01), crossing=crossing))

    for ref in sorted(connected):
        street_ids[ref] = add_node(nodes[ref], "sidewalk")
    for a, b in sorted(graph.subgraph(connected).edges()):
        x, z = nodes[a]
        end_x, end_z = nodes[b]
        pieces = max(1, math.ceil(math.dist(nodes[a], nodes[b]) / 14))
        last = street_ids[a]
        crossing = graph[a][b]["crossing"]
        for i in range(1, pieces):
            node = add_node((round(x + (end_x - x) * i / pieces, 2), round(z + (end_z - z) * i / pieces, 2)), "sidewalk")
            edge(last, node, crossing)
            last = node
        edge(last, street_ids[b], crossing)
    pavement = [(node.x, node.z) for node in nav_nodes]

    def add_place(name, kind, point, node_kind, building=None):
        node = add_node(point, node_kind, building)
        edge(node, nearest(pavement, *point))
        places.append(Destination(id=f"dest_{node}", name=name, kind=kind, node=node, building=building))

    venues = [(point, properties) for point, properties in nodes_with_tags if venue_kind(properties)]
    names = Counter()
    for ident, properties, refs in ways:
        points = [nodes[ref] for ref in refs if ref in nodes]
        if len(points) < 4 or points[0] != points[-1]:
            continue
        x0, x1, z0, z1 = outline = footprint(points)
        x, z = (x0 + x1) / 2, (z0 + z1) / 2
        if max(abs(x), abs(z)) > extent or min(x1 - x0, z1 - z0) < 2:
            continue
        if properties.get("leisure") in {"park", "garden"} and properties.get("access") != "private":
            if (x1 - x0) * (z1 - z0) >= 55:
                names["green"] += 1
                park = f"Public green {names['green']}"
                blocks.append(Block(id=f"park_{ident}", i=0, j=0, x0=x0, x1=x1, z0=z0, z1=z1, kind="park"))
                add_place(park, "park", (x, z), "park")
        if "building" not in properties or (default := building_kind(properties)) is None:
            continue
        local_venues = [tag for point, tag in venues if contains(points, outline, point)]
        if venue_kind(properties):
            classification = properties
        else:
            classification = max(local_venues, key=lambda tag: bool(tag.get("opening_hours")), default=properties)
        kind = venue_kind(classification) or default
        names[kind] += 1
        name = f"{BUILDING_LABELS[kind]} {names[kind]}"
        width, depth = round((x1 - x0) * 0.86, 2), round((z1 - z0) * 0.86, 2)
        building_id = f"bld_{ident}"
        facing, entry = entrance_at(x, z, width, depth, pavement[nearest(pavement, x, z)])
        low, high = HEIGHTS.get(kind, (6.0, 10.0))
        height = (low + high) / 2
        if re.fullmatch(r"[1-9]\d?", properties.get("building:levels", "")):
            height = min(55, int(properties["building:levels"]) * 3.1)
        buildings.append(Building(id=building_id, name=name, kind=kind, x=x, z=z, width=width, depth=depth,
                                  height=height, facing=facing, entrance=Vec2(x=entry[0], z=entry[1]),
                                  style=ident % 6, accessible=True,
                                  opening_hours=parse_opening_hours(classification.get("opening_hours"))))
        add_place(name, "food" if kind == "pub" else DESTINATION_KIND[kind], entry, "entrance", building_id)

    for (x, z), properties in nodes_with_tags:
        if max(abs(x), abs(z)) > extent:
            continue
        if properties.get("amenity") == "bench":
            props.append(Prop(kind="bench", x=x, z=z))
            add_place("Public bench", "rest", (x, z), "bench")
        elif properties.get("natural") == "tree":
            props.append(Prop(kind="tree", x=x, z=z))
        elif properties.get("highway") == "street_lamp":
            props.append(Prop(kind="streetlight", x=x, z=z))
    missing = {"home", "work", "food", "park"} - {place.kind for place in places}
    if missing:
        raise ValueError(f"The town extract is missing destination types: {', '.join(sorted(missing))}")
    return CityLayout(theme="british", seed=520408, half_extent=extent, road_width=7, sidewalk_width=1.8,
                      sidewalk_height=0, roads=roads, blocks=blocks, buildings=buildings, props=props,
                      nav_nodes=nav_nodes, nav_edges=nav_edges, destinations=places,
                      source=MapSource(provider="OpenStreetMap", area="Coventry city centre",
                                       bounds=(west, south, east, north), extract_sha256=hashlib.sha256(source).hexdigest()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("--output", type=Path, default=Path("frontend/public/city/city_layout_coventry.json"))
    args = parser.parse_args()
    layout = convert(args.extract.read_bytes())
    args.output.write_text(layout.model_dump_json(exclude_none=True) + "\n", encoding="utf-8")
    print(f"{len(layout.roads)} road and path sections, {len(layout.buildings)} buildings, "
          f"{len(layout.nav_nodes)} walking nodes, {sum(b.opening_hours is not None for b in layout.buildings)} mapped timetables")


if __name__ == "__main__":
    main()
