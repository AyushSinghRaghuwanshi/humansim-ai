"""Seeded generator for the neighbourhood: streets, buildings, props and the walking graph.

The default seed gives a 400 m square town on a 5x5 road grid with about 150 buildings
lining the streets, two parks and a police station. Other seeds reshuffle building
types, sizes and the park position, which is how we get unseen towns for the
generalisation experiments.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field

from simulation.city.schema import (
    Block,
    Building,
    BuildingKind,
    CityLayout,
    Destination,
    DestinationKind,
    Facing,
    NavEdge,
    NavKind,
    NavNode,
    Prop,
    Road,
    Vec2,
)


@dataclass(frozen=True)
class CityConfig:
    seed: int = 7
    half_extent: float = 200.0
    road_centers: tuple[float, ...] = (-160.0, -80.0, 0.0, 80.0, 160.0)
    road_width: float = 10.0
    sidewalk_width: float = 3.0
    sidewalk_height: float = 0.15
    corner_blocks_with_buildings: int = 2
    parks: int = 2
    nav_spacing: float = 12.0
    palm_spacing: float = 14.0
    light_spacing: float = 24.0
    theme: str = "coastal"


HEIGHTS: dict[str, tuple[float, float]] = {
    "home": (7.0, 10.0),
    "apartment": (12.0, 21.0),
    "office": (18.0, 34.0),
    "shop": (6.0, 9.0),
    "cafe": (5.0, 7.0),
    "restaurant": (6.0, 8.0),
    "market": (7.0, 9.0),
    "community_centre": (9.0, 11.0),
    "police": (9.0, 12.0),
}

# One of each of these always exists, the rest of the lots are filled by weight.
MUST_HAVE: list[BuildingKind] = ["police", "cafe", "restaurant", "market", "community_centre", "office", "home"]
FILL_WEIGHTS: dict[str, float] = {
    "home": 0.24, "apartment": 0.22, "office": 0.16, "shop": 0.24,
    "cafe": 0.05, "restaurant": 0.05, "market": 0.04,
}

STREETS = ["Coral Lane", "Heron Walk", "Mango Row", "Lido Close", "Starfish Way", "Pelican Path",
           "Tamarind Court", "Ocean Terrace", "Flamingo Drive", "Seagrape Avenue", "Hibiscus Street",
           "Conch Road", "Manatee Lane", "Driftwood Way", "Key Lime Row", "Sailfish Court"]
NAMES: dict[str, list[str]] = {
    "apartment": ["Tidewater Apartments", "Marina Heights", "Lagoon Court", "Seabreeze Flats", "Palmera House",
                  "The Coralline", "Bayview Mansions", "Casa Turquesa", "Sunrise Towers", "Pastel Point"],
    "office": ["Azure Tower", "Harbour Point Offices", "Neon Ridge Plaza", "Bayfront Exchange", "Meridian House",
               "Atlantic Trust Building", "Keystone Centre", "Starline Media", "Brightwater Insurance"],
    "shop": ["Palm Threads", "Lighthouse Records", "Flamingo Pharmacy", "Seaside Hardware", "Riptide Surf Co.",
             "Velvet Electronics", "Sandy's Books", "Cobalt Sneakers", "Tropic Florist", "Island Optics",
             "Sunburst Videos", "Dolphin Toys", "Gulfstream Games", "Pastel Pawn", "Coconut Cuts Barber",
             "Marlin Music", "Shell Shack Gifts", "Tidal Tailors", "Neon Nights Arcade", "Bay Bikes",
             "Mangrove Deli Supplies", "Sunray Laundry", "Atlantic Jewellers", "Palmside Pets"],
    "cafe": ["Coral Bean Café", "The Sundial Café", "Breakers Coffee", "Lagoon Espresso", "Morning Tide Café"],
    "restaurant": ["Pelican Grill", "Mama Rosa's Trattoria", "Blue Marlin Diner", "Casa Habana",
                   "The Crab Pot", "Golden Lotus"],
    "market": ["Sunset Market", "Harbourside Grocers", "Fresh Catch Market"],
    "community_centre": ["Bayside Community Centre"],
    "police": ["Bayside Police Station"],
}

PARK_NAMES = ["Palmetto Park", "Seagrove Gardens", "Pelican Green"]

BRITISH_STREETS = (
    "Albion Road", "Ash Grove", "Cedar Close", "Chapel Lane", "Church Street", "Elm Terrace", "High Street",
    "King Street", "Mill Lane", "New Road", "Oak Avenue", "Park Road", "Station Road", "Victoria Street",
)
BRITISH_NAMES = {
    "apartment": ("Railway Court", "Station Flats", "Mill Court", "Beech House", "Queens Court"),
    "office": ("Crown House", "The Old Exchange", "Bramley Offices", "Foundry Works", "Kingfisher House"),
    "shop": ("Chapel Lane Corner Shop", "Bramley Pharmacy", "Hawthorn Bakery", "Old Mill Books", "Station Barbers",
             "Albion Records", "Cedar Hardware", "Beech Florist", "Crown Tailors"),
    "cafe": ("The Station Café", "Hawthorn Tea Rooms", "Mill Lane Coffee", "Bramley Café"),
    "restaurant": ("The Chippy", "The Old Kitchen", "Bramley Tandoori", "King Street Kitchen"),
    "market": ("Bramley Market", "High Street Grocers", "Station Road Grocers"),
    "community_centre": ("Bramley Community Centre",),
    "police": ("Bramley Police Station",),
}


def british_names(buildings, destinations, props):
    """Keep the navigation of the original town and change the buildings and landscape it serves."""
    names = {}
    counts = {}
    for building in buildings:
        kind = building.kind
        index = counts.get(kind, 0)
        counts[kind] = index + 1
        if kind == "home":
            street = BRITISH_STREETS[index % len(BRITISH_STREETS)]
            building.name = f"{2 + index // len(BRITISH_STREETS) * 2} {street}"
        elif kind == "restaurant" and index == 0:
            building.kind, building.name = "pub", "The Crown and Anchor"
        else:
            choices = BRITISH_NAMES[kind]
            choice = index - 1 if kind == "restaurant" else index
            # The chippy keeps its name even on a layout with only one restaurant slot.
            base = choices[choice % len(choices)]
            building.name = base if choice < len(choices) else f"{base} {choice // len(choices) + 1}"
        names[building.id] = building.name
    for destination in destinations:
        if destination.building in names:
            destination.name = names[destination.building]
        elif destination.kind in ("park", "rest"):
            for original, replacement in zip(PARK_NAMES, ("Bramley Green", "Hawthorn Park", "Crown Gardens"), strict=True):
                if destination.name.startswith(original):
                    destination.name = destination.name.replace(original, replacement, 1)
                    break
    for prop in props:
        if prop.kind == "palm":
            prop.kind = "tree" if int(abs(prop.x + prop.z)) % 3 == 0 else "bush"

DESTINATION_KIND: dict[str, DestinationKind] = {
    "home": "home",
    "apartment": "home",
    "office": "work",
    "shop": "shop",
    "cafe": "food",
    "restaurant": "food",
    "market": "food",
    "community_centre": "community",
    "police": "police",
}

Rect = tuple[float, float, float, float]  # x0, x1, z0, z1


def _intervals(cfg: CityConfig) -> list[tuple[float, float]]:
    """Strips of land between the roads along one axis."""
    half_road = cfg.road_width / 2
    edges = [-cfg.half_extent]
    for c in cfg.road_centers:
        edges += [c - half_road, c + half_road]
    edges.append(cfg.half_extent)
    return [(edges[k], edges[k + 1]) for k in range(0, len(edges), 2)]


def _street_row(rng: random.Random, usable: Rect, side: Facing, span: tuple[float, float],
                depth_max: float, count: int) -> list[tuple[Rect, Facing]]:
    """Line one side of a block with `count` buildings that face the street on that side.

    Buildings sit half a metre back from the sidewalk and leave a small alley between
    neighbours, so the street reads as a continuous frontage.
    """
    weights = [rng.uniform(0.8, 1.25) for _ in range(count)]
    total = sum(weights)
    lots, start = [], span[0]
    for w in weights:
        end = start + (span[1] - span[0]) * w / total
        lots.append((start + 0.8, end - 0.8))
        start = end

    ux0, ux1, uz0, uz1 = usable
    out = []
    for a, b in lots:
        depth = rng.uniform(0.7, 1.0) * depth_max
        if side == "n":
            rect = (a, b, uz0 + 0.5, uz0 + 0.5 + depth)
        elif side == "s":
            rect = (a, b, uz1 - 0.5 - depth, uz1 - 0.5)
        elif side == "w":
            rect = (ux0 + 0.5, ux0 + 0.5 + depth, a, b)
        else:
            rect = (ux1 - 0.5 - depth, ux1 - 0.5, a, b)
        out.append((rect, side))
    return out


@dataclass
class _Graph:
    nodes: list[NavNode] = field(default_factory=list)
    edges: list[NavEdge] = field(default_factory=list)
    seen: set[tuple[int, int]] = field(default_factory=set)

    def node(self, x: float, z: float, kind: NavKind, ref: str | None = None) -> int:
        self.nodes.append(NavNode(id=len(self.nodes), x=round(x, 3), z=round(z, 3), kind=kind, ref=ref))
        return len(self.nodes) - 1

    def link(self, a: int, b: int, crossing: bool = False) -> None:
        key = (min(a, b), max(a, b))
        if a == b or key in self.seen:
            return
        self.seen.add(key)
        na, nb = self.nodes[a], self.nodes[b]
        length = round(math.hypot(na.x - nb.x, na.z - nb.z), 3)
        self.edges.append(NavEdge(a=key[0], b=key[1], length=length, crossing=crossing))


def _ring_point(rect: Rect, s: float) -> tuple[float, float]:
    """Point `s` metres clockwise around a rectangle, starting from its north-west corner."""
    x0, x1, z0, z1 = rect
    w, d = x1 - x0, z1 - z0
    s %= 2 * (w + d)
    if s <= w:
        return x0 + s, z0
    s -= w
    if s <= d:
        return x1, z0 + s
    s -= d
    if s <= w:
        return x1 - s, z1
    return x0, z1 - (s - w)


def _ring_distance(rect: Rect, x: float, z: float, side: Facing) -> float:
    x0, x1, z0, z1 = rect
    w, d = x1 - x0, z1 - z0
    if side == "n":
        return x - x0
    if side == "e":
        return w + (z - z0)
    if side == "s":
        return w + d + (x1 - x)
    return 2 * w + d + (z1 - z)


def _pick_kinds(rng: random.Random, count: int) -> list[BuildingKind]:
    kinds = list(MUST_HAVE[:count])
    options, weights = zip(*FILL_WEIGHTS.items())
    while len(kinds) < count:
        kinds.append(rng.choices(options, weights)[0])
    rng.shuffle(kinds)
    return kinds


def _name_for(kind: str, rng: random.Random, used: set[str]) -> str:
    if kind == "home":
        while True:
            name = f"{rng.randint(2, 98)} {rng.choice(STREETS)}"
            if name not in used:
                return name
    for name in NAMES[kind]:
        if name not in used:
            return name
    n = 2
    while f"{NAMES[kind][0]} {n}" in used:
        n += 1
    return f"{NAMES[kind][0]} {n}"


def generate_city(cfg: CityConfig | None = None) -> CityLayout:
    cfg = cfg or CityConfig()
    rng = random.Random(cfg.seed)
    graph = _Graph()
    sw = cfg.sidewalk_width
    half = cfg.half_extent
    strips = _intervals(cfg)
    n = len(strips)
    last = n - 1

    roads: list[Road] = []
    for k, c in enumerate(cfg.road_centers):
        roads.append(Road(id=f"road_x{k}", axis="z", center=c, start=-half, end=half, width=cfg.road_width))
        roads.append(Road(id=f"road_z{k}", axis="x", center=c, start=-half, end=half, width=cfg.road_width))

    middle = [(i, j) for i in range(1, last) for j in range(1, last)]
    parks = rng.sample(middle, min(cfg.parks, len(middle)))
    corners = [(0, 0), (0, last), (last, 0), (last, last)]
    built_corners = set(rng.sample(corners, min(cfg.corner_blocks_with_buildings, 4)))

    blocks: list[Block] = []
    for i, (x0, x1) in enumerate(strips):
        for j, (z0, z1) in enumerate(strips):
            if (i, j) in parks:
                kind = "park"
            elif (i, j) in corners and (i, j) not in built_corners:
                kind = "greenery"
            else:
                kind = "buildings"
            blocks.append(Block(id=f"block_{i}_{j}", i=i, j=j, x0=x0, x1=x1, z0=z0, z1=z1, kind=kind))

    # Work out every building footprint first, then decide what each one is.
    footprints: list[tuple[Block, Rect, Facing]] = []
    for blk in blocks:
        if blk.kind != "buildings":
            continue
        usable = (blk.x0 + sw, blk.x1 - sw, blk.z0 + sw, blk.z1 - sw)
        ux0, ux1, uz0, uz1 = usable
        rows: list[tuple[Rect, Facing]] = []
        if 0 < blk.i < last and 0 < blk.j < last:
            # Middle block: streets on all four sides.
            rows += _street_row(rng, usable, "n", (ux0, ux1), 20.0, 3)
            rows += _street_row(rng, usable, "s", (ux0, ux1), 20.0, 3)
            rows += _street_row(rng, usable, "w", (uz0 + 21.0, uz1 - 21.0), 17.0, 1)
            rows += _street_row(rng, usable, "e", (uz0 + 21.0, uz1 - 21.0), 17.0, 1)
        elif (blk.i, blk.j) in corners:
            side: Facing = "s" if blk.j == 0 else "n"
            rows += _street_row(rng, usable, side, (ux0, ux1), min(18.0, uz1 - uz0 - 4), 1)
        else:
            # Edge block: only the side that faces into town has a street.
            side = "e" if blk.i == 0 else "w" if blk.i == last else "s" if blk.j == 0 else "n"
            span = (uz0, uz1) if side in ("e", "w") else (ux0, ux1)
            depth = min(20.0, (ux1 - ux0 if side in ("e", "w") else uz1 - uz0) - 4)
            rows += _street_row(rng, usable, side, span, depth, 3)
        footprints += [(blk, rect, facing) for rect, facing in rows]

    kinds = _pick_kinds(rng, len(footprints))
    used_names: set[str] = set()
    buildings: list[Building] = []
    doors_by_block: dict[str, list[tuple[float, float, Facing, str]]] = {}
    for idx, ((blk, (x0, x1, z0, z1), facing), kind) in enumerate(zip(footprints, kinds)):
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        door_x = {"w": x0 - 0.6, "e": x1 + 0.6}.get(facing, cx)
        door_z = {"n": z0 - 0.6, "s": z1 + 0.6}.get(facing, cz)
        name = _name_for(kind, rng, used_names)
        used_names.add(name)
        bid = f"bld_{idx:03d}"
        lo, hi = HEIGHTS[kind]
        buildings.append(Building(
            id=bid, name=name, kind=kind,
            x=round(cx, 3), z=round(cz, 3), width=round(x1 - x0, 3), depth=round(z1 - z0, 3),
            height=round(rng.uniform(lo, hi), 2), facing=facing,
            entrance=Vec2(x=round(door_x, 3), z=round(door_z, 3)),
            style=rng.randrange(8), accessible=True,
        ))
        doors_by_block.setdefault(blk.id, []).append((door_x, door_z, facing, bid))

    by_id = {b.id: b for b in buildings}
    corner_nodes: dict[tuple[int, int], dict[str, int]] = {}
    destinations: list[Destination] = []
    props: list[Prop] = []

    for blk in blocks:
        # A walking loop runs around the middle of each block's sidewalk.
        inset = sw / 2
        ring = (blk.x0 + inset, blk.x1 - inset, blk.z0 + inset, blk.z1 - inset)
        w, d = ring[1] - ring[0], ring[3] - ring[2]
        stops: dict[float, str] = {0.0: "nw", w: "ne", w + d: "se", 2 * w + d: "sw"}

        def add_stop(s: float) -> float:
            for existing in stops:
                if abs(existing - s) < 1.0:
                    return existing
            stops[s] = ""
            return s

        for start, length in ((0.0, w), (w, d), (w + d, w), (2 * w + d, d)):
            pieces = max(2, math.ceil(length / cfg.nav_spacing))
            pieces += pieces % 2  # keep a node at the middle of each side, the park paths join there
            for k in range(1, pieces):
                add_stop(start + length * k / pieces)

        doors = []
        for door_x, door_z, facing, bid in doors_by_block.get(blk.id, []):
            if facing in ("n", "s"):
                px, pz = door_x, ring[2] if facing == "n" else ring[3]
            else:
                px, pz = ring[0] if facing == "w" else ring[1], door_z
            doors.append((add_stop(_ring_distance(ring, px, pz, facing)), door_x, door_z, bid))

        order = sorted(stops)
        node_at: dict[float, int] = {}
        for s in order:
            node_at[s] = graph.node(*_ring_point(ring, s), "sidewalk", blk.id)
        for a, b in zip(order, order[1:] + order[:1]):
            graph.link(node_at[a], node_at[b])
        corner_nodes[(blk.i, blk.j)] = {tag: node_at[s] for s, tag in stops.items() if tag}

        for s, door_x, door_z, bid in doors:
            door = graph.node(door_x, door_z, "entrance", bid)
            graph.link(door, node_at[s])
            bld = by_id[bid]
            destinations.append(Destination(id=f"dest_{bid}", name=bld.name, kind=DESTINATION_KIND[bld.kind],
                                            node=door, building=bid))

        # Palms along the kerb, street lights on the sides that face a road.
        kerb = (blk.x0 + 0.7, blk.x1 - 0.7, blk.z0 + 0.7, blk.z1 - 0.7)
        faces_road = {"n": blk.j > 0, "s": blk.j < last, "w": blk.i > 0, "e": blk.i < last}
        door_spots = [(dx, dz) for _, dx, dz, _ in doors]
        for side, is_road in faces_road.items():
            along_x = side in ("n", "s")
            lo, hi = (kerb[0], kerb[1]) if along_x else (kerb[2], kerb[3])
            fixed = {"n": kerb[2], "s": kerb[3], "w": kerb[0], "e": kerb[1]}[side]
            length = hi - lo
            count = int(length // cfg.palm_spacing)
            for k in range(count):
                t = lo + (k + 0.5) * length / count
                x, z = (t, fixed) if along_x else (fixed, t)
                near_corner = min(t - lo, hi - t) < 5
                near_door = any(math.hypot(x - a, z - c) < 4 for a, c in door_spots)
                if not near_corner and not near_door:
                    props.append(Prop(kind="palm", x=round(x, 2), z=round(z, 2),
                                      rotation=round(rng.uniform(0, math.tau), 3),
                                      scale=round(rng.uniform(0.85, 1.2), 2)))
            if is_road:
                light_line = {"n": blk.z0 + 0.45, "s": blk.z1 - 0.45, "w": blk.x0 + 0.45, "e": blk.x1 - 0.45}[side]
                facing_road = {"n": math.pi, "s": 0.0, "w": -math.pi / 2, "e": math.pi / 2}[side]
                for k in range(max(1, int(length // cfg.light_spacing))):
                    t = lo + (k + 0.25) * length / max(1, int(length // cfg.light_spacing))
                    x, z = (t, light_line) if along_x else (light_line, t)
                    if any(p.kind == "palm" and math.hypot(x - p.x, z - p.z) < 2.5 for p in props):
                        t += 3.0
                        x, z = (t, light_line) if along_x else (light_line, t)
                    props.append(Prop(kind="streetlight", x=round(x, 2), z=round(z, 2), rotation=facing_road))

        if blk.kind == "park":
            park_no = parks.index((blk.i, blk.j))
            park_name = PARK_NAMES[park_no % len(PARK_NAMES)]
            cx, cz = (blk.x0 + blk.x1) / 2, (blk.z0 + blk.z1) / 2
            centre = graph.node(cx, cz, "park", blk.id)
            for s_mid in (w / 2, w + d / 2, w + d + w / 2, 2 * w + d + d / 2):
                mid = node_at[min(node_at, key=lambda s: abs(s - s_mid))]
                mx, mz = graph.nodes[mid].x, graph.nodes[mid].z
                prev = mid
                for frac in (1 / 3, 2 / 3):
                    step = graph.node(mx + (cx - mx) * frac, mz + (cz - mz) * frac, "park", blk.id)
                    graph.link(prev, step)
                    prev = step
                graph.link(prev, centre)
            destinations.append(Destination(id=f"dest_park_{park_no}", name=park_name, kind="park", node=centre))
            for k, angle in enumerate((math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4)):
                bench_id = f"bench_{park_no}_{k}"
                seat = graph.node(cx + math.cos(angle) * 6.3, cz + math.sin(angle) * 6.3, "bench", bench_id)
                graph.link(seat, centre)
                props.append(Prop(kind="bench", x=round(cx + math.cos(angle) * 7.5, 2),
                                  z=round(cz + math.sin(angle) * 7.5, 2), rotation=round(-angle - math.pi / 2, 3)))
                destinations.append(Destination(id=f"dest_{bench_id}", name=f"{park_name} bench {k + 1}",
                                                kind="rest", node=seat))
            for _ in range(14):
                for _try in range(20):
                    tx = rng.uniform(blk.x0 + 6, blk.x1 - 6)
                    tz = rng.uniform(blk.z0 + 6, blk.z1 - 6)
                    if abs(tx - cx) > 4 and abs(tz - cz) > 4 and math.hypot(tx - cx, tz - cz) > 12:
                        props.append(Prop(kind="tree", x=round(tx, 2), z=round(tz, 2),
                                          rotation=round(rng.uniform(0, math.tau), 3),
                                          scale=round(rng.uniform(0.8, 1.3), 2)))
                        break
        elif blk.kind == "greenery":
            for _ in range(5):
                tx = rng.uniform(blk.x0 + sw + 3, blk.x1 - sw - 3)
                tz = rng.uniform(blk.z0 + sw + 3, blk.z1 - sw - 3)
                props.append(Prop(kind=rng.choice(["palm", "tree", "bush"]), x=round(tx, 2), z=round(tz, 2),
                                  rotation=round(rng.uniform(0, math.tau), 3), scale=round(rng.uniform(0.8, 1.3), 2)))

    # Zebra crossings join the corners of neighbouring blocks.
    for (i, j), corner in corner_nodes.items():
        if right := corner_nodes.get((i + 1, j)):
            graph.link(corner["ne"], right["nw"], crossing=True)
            graph.link(corner["se"], right["sw"], crossing=True)
        if below := corner_nodes.get((i, j + 1)):
            graph.link(corner["sw"], below["nw"], crossing=True)
            graph.link(corner["se"], below["ne"], crossing=True)

    if cfg.theme == "british":
        british_names(buildings, destinations, props)
    return CityLayout(
        seed=cfg.seed,
        theme=cfg.theme,
        half_extent=half,
        road_width=cfg.road_width,
        sidewalk_width=sw,
        sidewalk_height=cfg.sidewalk_height,
        roads=roads,
        blocks=blocks,
        buildings=buildings,
        props=props,
        nav_nodes=graph.nodes,
        nav_edges=graph.edges,
        destinations=destinations,
    )
