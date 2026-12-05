"""Typed schema for the shared city layout.

The layout is the single source of truth for world geometry. Python (simulation,
training, backend) and JavaScript (3D client) both consume the same JSON file, so
the two sides can never disagree about where a building, path or bench is.

Coordinate system (shared with Three.js):
    * Units are metres.
    * Ground plane is X/Z; +X is east, +Z is south, +Y is up (Three.js default).
    * The origin is the centre of the city.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

BuildingKind = Literal[
    "home",
    "apartment",
    "office",
    "shop",
    "cafe",
    "restaurant",
    "market",
    "community_centre",
]
Facing = Literal["n", "s", "e", "w"]
PropKind = Literal["palm", "tree", "bench", "streetlight", "bush"]
NavKind = Literal["sidewalk", "entrance", "park", "bench"]
DestinationKind = Literal[
    "home", "work", "food", "shop", "social", "rest", "park", "community"
]


class Vec2(BaseModel):
    x: float
    z: float


class Road(BaseModel):
    id: str
    axis: Literal["x", "z"] = Field(description="Axis the road runs along.")
    center: float = Field(description="Coordinate of the road centre line on the other axis.")
    start: float
    end: float
    width: float


class Block(BaseModel):
    """A city block bounded by roads (or the city edge). Raised above the road surface."""

    id: str
    i: int
    j: int
    x0: float
    x1: float
    z0: float
    z1: float
    kind: Literal["buildings", "park", "greenery"]


class Building(BaseModel):
    id: str
    name: str
    kind: BuildingKind
    x: float
    z: float
    width: float = Field(description="Extent along X.")
    depth: float = Field(description="Extent along Z.")
    height: float
    facing: Facing
    entrance: Vec2
    style: int = Field(ge=0, description="Index into the client's facade palette.")
    accessible: bool = Field(description="Whether the interior is a destination zone.")

    def aabb(self) -> tuple[float, float, float, float]:
        hw, hd = self.width / 2, self.depth / 2
        return (self.x - hw, self.x + hw, self.z - hd, self.z + hd)


class Prop(BaseModel):
    kind: PropKind
    x: float
    z: float
    rotation: float = 0.0
    scale: float = 1.0


class NavNode(BaseModel):
    id: int
    x: float
    z: float
    kind: NavKind
    ref: str | None = Field(default=None, description="Building/zone id for entrance or bench nodes.")


class NavEdge(BaseModel):
    a: int
    b: int
    length: float
    crossing: bool = Field(description="True if the edge crosses a road.")


class Destination(BaseModel):
    id: str
    name: str
    kind: DestinationKind
    node: int
    building: str | None = None


class CityLayout(BaseModel):
    version: int = 1
    seed: int
    half_extent: float
    road_width: float
    sidewalk_width: float
    sidewalk_height: float
    roads: list[Road]
    blocks: list[Block]
    buildings: list[Building]
    props: list[Prop]
    nav_nodes: list[NavNode]
    nav_edges: list[NavEdge]
    destinations: list[Destination]
