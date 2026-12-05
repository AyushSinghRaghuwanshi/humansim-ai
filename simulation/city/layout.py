"""Deterministic, seeded city-layout generator.

Produces a small grid neighbourhood (default 240 m x 240 m, 18 buildings, a park)
together with a pedestrian navigation graph. Different seeds shuffle building
functions, sizes and the park location, which gives unseen layouts for the
generalisation experiments (training stage 6) without touching any code.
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
    half_extent: float = 120.0
    road_centers: tuple[float, ...] = (-80.0, 0.0, 80.0)
    road_width: float = 10.0
    sidewalk_width: float = 3.0
    sidewalk_height: float = 0.15
    edge_blocks_with_buildings: int = 6
    nav_spacing: float = 12.0
    palm_spacing: float = 14.0
    light_spacing: float = 24.0


BUILDING_KINDS: list[BuildingKind] = (
    ["home"] * 5
    + ["apartment"] * 3
    + ["office"] * 3
    + ["shop"] * 3
    + ["cafe", "restaurant", "market", "community_centre"]
)

HEIGHT_RANGE: dict[str, tuple[float, float]] = {
    "home": (7.0, 9.5),
    "apartment": (13.0, 19.0),
    "office": (20.0, 32.0),
    "shop": (6.0, 8.0),
    "cafe": (5.0, 6.5),
    "restaurant": (6.0, 7.5),
    "market": (7.0, 8.5),
    "community_centre": (9.0, 11.0),
}

NAMES: dict[str, list[str]] = {
    "home": ["3 Coral Lane", "8 Heron Walk", "14 Mango Row", "21 Lido Close", "5 Starfish Way",
             "11 Pelican Path", "2 Tamarind Court"],
    "apartment": ["Tidewater Apartments", "Marina Heights", "Lagoon Court", "Seabreeze Flats"],
    "office": ["Azure Tower", "Harbour Point Offices", "Neon Ridge Plaza", "Bayfront Exchange"],
    "shop": ["Palm Threads", "Lighthouse Records", "Flamingo Pharmacy", "Seaside Hardware"],
    "cafe": ["Coral Bean Café"],
    "restaurant": ["Pelican Grill"],
    "market": ["Sunset Market"],
    "community_centre": ["Bayside Community Centre"],
}

DESTINATION_KIND: dict[str, DestinationKind] = {
    "home": "home",
    "apartment": "home",
    "office": "work",
    "shop": "shop",
    "cafe": "food",
    "restaurant": "food",
    "market": "food",
    "community_centre": "community",
}


def _intervals(cfg: CityConfig) -> list[tuple[float, float]]:
    """Block intervals along one axis, separated by roads."""
    hw = cfg.road_width / 2
    edges = [-cfg.half_extent]
    for c in cfg.road_centers:
        edges += [c - hw, c + hw]
    edges.append(cfg.half_extent)
    return [(edges[k], edges[k + 1]) for k in range(0, len(edges), 2)]


@dataclass
class _Builder:
    cfg: CityConfig
    rng: random.Random
    nodes: list[NavNode] = field(default_factory=list)
    edges: list[NavEdge] = field(default_factory=list)
    _edge_set: set[tuple[int, int]] = field(default_factory=set)

    def add_node(self, x: float, z: float, kind: NavKind, ref: str | None = None) -> int:
        nid = len(self.nodes)
        self.nodes.append(NavNode(id=nid, x=round(x, 3), z=round(z, 3), kind=kind, ref=ref))
        return nid

    def add_edge(self, a: int, b: int, crossing: bool = False) -> None:
        key = (min(a, b), max(a, b))
        if a == b or key in self._edge_set:
            return
        self._edge_set.add(key)
        na, nb = self.nodes[a], self.nodes[b]
        length = math.hypot(na.x - nb.x, na.z - nb.z)
        self.edges.append(NavEdge(a=key[0], b=key[1], length=round(length, 3), crossing=crossing))


def _ring_point(rect: tuple[float, float, float, float], s: float) -> tuple[float, float]:
    """Point at arc-length ``s`` along a clockwise rectangle ring starting at the NW corner."""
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
    s -= w
    return x0, z1 - s


def _ring_param(rect: tuple[float, float, float, float], x: float, z: float, side: Facing) -> float:
    x0, x1, z0, z1 = rect
    w, d = x1 - x0, z1 - z0
    if side == "n":
        return x - x0
    if side == "e":
        return w + (z - z0)
    if side == "s":
        return w + d + (x1 - x)
    return 2 * w + d + (z1 - z)


def generate_city(cfg: CityConfig | None = None) -> CityLayout:
    cfg = cfg or CityConfig()
    rng = random.Random(cfg.seed)
    b = _Builder(cfg, rng)
    sw, inset = cfg.sidewalk_width, cfg.sidewalk_width / 2
    H = cfg.half_extent
    intervals = _intervals(cfg)
    n = len(intervals)

    roads: list[Road] = []
    for k, c in enumerate(cfg.road_centers):
        roads.append(Road(id=f"road_x{k}", axis="z", center=c, start=-H, end=H, width=cfg.road_width))
        roads.append(Road(id=f"road_z{k}", axis="x", center=c, start=-H, end=H, width=cfg.road_width))

    inner = [(i, j) for i in range(1, n - 1) for j in range(1, n - 1)]
    park_ij = rng.choice(inner)
    edge_blocks = [
        (i, j) for i in range(n) for j in range(n)
        if (i in (0, n - 1)) != (j in (0, n - 1))
    ]
    edge_with_buildings = set(rng.sample(edge_blocks, min(cfg.edge_blocks_with_buildings, len(edge_blocks))))

    blocks: list[Block] = []
    for i, (x0, x1) in enumerate(intervals):
        for j, (z0, z1) in enumerate(intervals):
            if (i, j) == park_ij:
                kind = "park"
            elif (i, j) in inner or (i, j) in edge_with_buildings:
                kind = "buildings"
            else:
                kind = "greenery"
            blocks.append(Block(id=f"block_{i}_{j}", i=i, j=j, x0=x0, x1=x1, z0=z0, z1=z1, kind=kind))

    # ---- building slots -------------------------------------------------------------
    slots: list[tuple[Block, float, float, float, float, Facing]] = []  # (block, qx0,qx1,qz0,qz1, facing)
    for blk in blocks:
        if blk.kind != "buildings":
            continue
        ux0, ux1, uz0, uz1 = blk.x0 + sw, blk.x1 - sw, blk.z0 + sw, blk.z1 - sw
        if 0 < blk.i < n - 1 and 0 < blk.j < n - 1:
            mx, mz = (ux0 + ux1) / 2, (uz0 + uz1) / 2
            for qx0, qx1 in ((ux0, mx), (mx, ux1)):
                slots.append((blk, qx0, qx1, uz0, mz, "n"))
                slots.append((blk, qx0, qx1, mz, uz1, "s"))
        else:
            facing: Facing = "e" if blk.i == 0 else "w" if blk.i == n - 1 else "s" if blk.j == 0 else "n"
            slots.append((blk, ux0, ux1, uz0, uz1, facing))

    kinds = list(BUILDING_KINDS)
    essentials = ["cafe", "restaurant", "market", "community_centre", "office", "home", "apartment", "shop"]
    if len(slots) < len(kinds):
        rest = [k for k in kinds if k not in essentials or kinds.count(k) > 1]
        kinds = essentials + rest[: len(slots) - len(essentials)]
    while len(kinds) < len(slots):
        kinds.append(rng.choice(["home", "apartment", "shop"]))
    kinds = kinds[: len(slots)]
    rng.shuffle(kinds)

    name_pools = {k: list(v) for k, v in NAMES.items()}
    for pool in name_pools.values():
        rng.shuffle(pool)
    name_counts: dict[str, int] = {}

    buildings: list[Building] = []
    entrance_requests: dict[str, list[tuple[float, float, Facing, str]]] = {}
    for idx, ((blk, qx0, qx1, qz0, qz1, facing), kind) in enumerate(zip(slots, kinds)):
        along_x = facing in ("n", "s")
        span_front = (qx1 - qx0) if along_x else (qz1 - qz0)
        span_depth = (qz1 - qz0) if along_x else (qx1 - qx0)
        front = min(span_front - 4.0, rng.uniform(18.0, 26.0) if kind != "office" else rng.uniform(22.0, 28.0))
        deep = min(span_depth - 3.0, rng.uniform(15.0, 23.0))
        setback = 1.0
        if along_x:
            cx = (qx0 + qx1) / 2 + rng.uniform(-1, 1) * max(0.0, (span_front - front) / 2 - 2.0)
            cz = qz0 + setback + deep / 2 if facing == "n" else qz1 - setback - deep / 2
            width, depth = front, deep
            ez = cz - deep / 2 - 0.6 if facing == "n" else cz + deep / 2 + 0.6
            ex = cx
        else:
            cz = (qz0 + qz1) / 2 + rng.uniform(-1, 1) * max(0.0, (span_front - front) / 2 - 2.0)
            cx = qx0 + setback + deep / 2 if facing == "w" else qx1 - setback - deep / 2
            width, depth = deep, front
            ex = cx - deep / 2 - 0.6 if facing == "w" else cx + deep / 2 + 0.6
            ez = cz
        lo, hi = HEIGHT_RANGE[kind]
        count = name_counts.get(kind, 0)
        name_counts[kind] = count + 1
        pool = name_pools[kind]
        name = pool[count % len(pool)] + ("" if count < len(pool) else f" {count // len(pool) + 1}")
        bid = f"bld_{idx:02d}"
        buildings.append(
            Building(
                id=bid, name=name, kind=kind,
                x=round(cx, 3), z=round(cz, 3), width=round(width, 3), depth=round(depth, 3),
                height=round(rng.uniform(lo, hi), 2), facing=facing,
                entrance=Vec2(x=round(ex, 3), z=round(ez, 3)),
                style=rng.randrange(8), accessible=True,
            )
        )
        entrance_requests.setdefault(blk.id, []).append((ex, ez, facing, bid))

    # ---- navigation graph: sidewalk ring per block ------------------------------------
    corner_ids: dict[tuple[int, int], dict[str, int]] = {}
    destinations: list[Destination] = []
    props: list[Prop] = []

    for blk in blocks:
        rect = (blk.x0 + inset, blk.x1 - inset, blk.z0 + inset, blk.z1 - inset)
        w, d = rect[1] - rect[0], rect[3] - rect[2]
        perim = 2 * (w + d)
        params: dict[float, tuple[str, str | None]] = {}

        def add_param(s: float, tag: str, ref: str | None = None) -> float:
            for existing in params:
                if abs(existing - s) < 1.0:
                    if tag != "sub":
                        params[existing] = (tag, ref) if params[existing][0] == "sub" else params[existing]
                    return existing
            params[s] = (tag, ref)
            return s

        for corner, s in zip(("nw", "ne", "se", "sw"), (0.0, w, w + d, 2 * w + d)):
            params[s] = ("corner_" + corner, None)
        for side_start, side_len in ((0.0, w), (w, d), (w + d, w), (2 * w + d, d)):
            segs = max(2, math.ceil(side_len / cfg.nav_spacing))
            if segs % 2:
                segs += 1  # keep the side mid-point as a node (park paths attach there)
            for k in range(1, segs):
                add_param(side_start + side_len * k / segs, "sub")

        entrance_params: list[tuple[float, float, float, str]] = []
        for ex, ez, facing, bid in entrance_requests.get(blk.id, []):
            if facing in ("n", "s"):
                px, pz = ex, rect[2] if facing == "n" else rect[3]
            else:
                px, pz = rect[0] if facing == "w" else rect[1], ez
            s = add_param(_ring_param(rect, px, pz, facing), "sub")
            entrance_params.append((s, ex, ez, bid))

        ordered = sorted(params)
        sid: dict[float, int] = {}
        for s in ordered:
            x, z = _ring_point(rect, s)
            sid[s] = b.add_node(x, z, "sidewalk", blk.id)
        for a, c in zip(ordered, ordered[1:] + ordered[:1]):
            b.add_edge(sid[a], sid[c])
        corner_ids[(blk.i, blk.j)] = {
            tag.removeprefix("corner_"): sid[s] for s, (tag, _) in params.items() if tag.startswith("corner_")
        }

        for s, ex, ez, bid in entrance_params:
            bld = next(bb for bb in buildings if bb.id == bid)
            en = b.add_node(ex, ez, "entrance", bid)
            b.add_edge(en, sid[s])
            destinations.append(
                Destination(id=f"dest_{bid}", name=bld.name, kind=DESTINATION_KIND[bld.kind], node=en, building=bid)
            )

        # ---- props along the block edge (palms on the curb, lights on road sides) ----
        curb = (blk.x0 + 0.7, blk.x1 - 0.7, blk.z0 + 0.7, blk.z1 - 0.7)
        sides = {
            "n": blk.j > 0, "s": blk.j < n - 1, "w": blk.i > 0, "e": blk.i < n - 1,
        }
        ent_pts = [(ex, ez) for _, ex, ez, _ in entrance_params]
        for side, is_road in sides.items():
            horizontal = side in ("n", "s")
            lo, hi = (curb[0], curb[1]) if horizontal else (curb[2], curb[3])
            fixed = {"n": curb[2], "s": curb[3], "w": curb[0], "e": curb[1]}[side]
            length = hi - lo
            count = int(length // cfg.palm_spacing)
            for k in range(count):
                t = lo + (k + 0.5) * length / count
                x, z = (t, fixed) if horizontal else (fixed, t)
                if min(abs(t - lo), abs(hi - t)) < 5 or any(math.hypot(x - a, z - c) < 4 for a, c in ent_pts):
                    continue
                props.append(Prop(kind="palm", x=round(x, 2), z=round(z, 2),
                                  rotation=round(rng.uniform(0, math.tau), 3), scale=round(rng.uniform(0.85, 1.2), 2)))
            if is_road:
                lfixed = {"n": blk.z0 + 0.45, "s": blk.z1 - 0.45, "w": blk.x0 + 0.45, "e": blk.x1 - 0.45}[side]
                lcount = max(1, int(length // cfg.light_spacing))
                rot = {"n": math.pi, "s": 0.0, "w": -math.pi / 2, "e": math.pi / 2}[side]
                for k in range(lcount):
                    t = lo + (k + 0.25) * length / lcount
                    x, z = (t, lfixed) if horizontal else (lfixed, t)
                    if any(math.hypot(x - p.x, z - p.z) < 2.5 for p in props if p.kind == "palm"):
                        t += 3.0
                        x, z = (t, lfixed) if horizontal else (lfixed, t)
                    props.append(Prop(kind="streetlight", x=round(x, 2), z=round(z, 2), rotation=rot))

        # ---- park interior ------------------------------------------------------------
        if blk.kind == "park":
            cx, cz = (blk.x0 + blk.x1) / 2, (blk.z0 + blk.z1) / 2
            centre = b.add_node(cx, cz, "park", blk.id)
            for s_mid in (w / 2, w + d / 2, w + d + w / 2, 2 * w + d + d / 2):
                mid = sid[min(sid, key=lambda s: abs(s - s_mid))]
                mx, mz = b.nodes[mid].x, b.nodes[mid].z
                prev = mid
                for frac in (1 / 3, 2 / 3):
                    nid = b.add_node(mx + (cx - mx) * frac, mz + (cz - mz) * frac, "park", blk.id)
                    b.add_edge(prev, nid)
                    prev = nid
                b.add_edge(prev, centre)
            destinations.append(Destination(id="dest_park_centre", name="Palmetto Park", kind="park", node=centre))
            for k, ang in enumerate((math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4)):
                bx, bz = cx + math.cos(ang) * 7.5, cz + math.sin(ang) * 7.5
                bench_node = b.add_node(cx + math.cos(ang) * 6.3, cz + math.sin(ang) * 6.3, "bench", f"bench_{k}")
                b.add_edge(bench_node, centre)
                props.append(Prop(kind="bench", x=round(bx, 2), z=round(bz, 2), rotation=round(-ang - math.pi / 2, 3)))
                destinations.append(
                    Destination(id=f"dest_bench_{k}", name=f"Park bench {k + 1}", kind="rest", node=bench_node)
                )
            for _ in range(14):
                for _attempt in range(20):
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

    # ---- crossings between neighbouring blocks -----------------------------------------
    for (i, j), corners in corner_ids.items():
        right = corner_ids.get((i + 1, j))
        if right:
            b.add_edge(corners["ne"], right["nw"], crossing=True)
            b.add_edge(corners["se"], right["sw"], crossing=True)
        below = corner_ids.get((i, j + 1))
        if below:
            b.add_edge(corners["sw"], below["nw"], crossing=True)
            b.add_edge(corners["se"], below["ne"], crossing=True)

    return CityLayout(
        seed=cfg.seed,
        half_extent=H,
        road_width=cfg.road_width,
        sidewalk_width=sw,
        sidewalk_height=cfg.sidewalk_height,
        roads=roads,
        blocks=blocks,
        buildings=buildings,
        props=props,
        nav_nodes=b.nodes,
        nav_edges=b.edges,
        destinations=destinations,
    )
