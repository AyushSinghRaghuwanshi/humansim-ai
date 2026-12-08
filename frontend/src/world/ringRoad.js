const ROAD_WIDTH = 9;
const CORNER_RADIUS = 32;
const OFFSET = 46;

function gridExits(layout) {
  return layout.roads.flatMap(({ axis, center, width, start, end }) => [
    { axis, side: -1, along: start, across: center, width },
    { axis, side: 1, along: end, across: center, width },
  ]);
}

function mappedExits(layout) {
  const exits = [];
  const half = layout.half_extent;
  const roads = layout.roads.filter(({ width }) => width >= 5.5).sort((a, b) => b.width - a.width);
  for (const road of roads) {
    const path = road.path ?? [];
    for (const [point, inside] of [[path[0], path[1]], [path.at(-1), path.at(-2)]]) {
      if (!point || !inside || Math.max(Math.abs(point.x), Math.abs(point.z)) < half - 16) continue;
      const axis = Math.abs(point.x) > Math.abs(point.z) ? 'x' : 'z';
      const acrossAxis = axis === 'x' ? 'z' : 'x';
      const side = Math.sign(point[axis]);
      const outward = side * (point[axis] - inside[axis]);
      if (outward <= 0.15) continue;
      const across = point[acrossAxis];
      if (exits.some((exit) => exit.axis === axis && exit.side === side && Math.abs(exit.across - across) < 55)) continue;
      const slope = (point[acrossAxis] - inside[acrossAxis]) / outward;
      exits.push({ axis, side, along: point[axis], across, width: road.width, slope: Math.max(-0.9, Math.min(0.9, slope)) });
    }
  }
  return exits;
}

// The outer roads use the published layout only as an input. No positions or junction IDs in
// the trained traffic and resident graphs change.
export function townRingRoad(layout) {
  const edge = layout.half_extent + OFFSET;
  const tangent = edge - CORNER_RADIUS;
  const straight = tangent * 2;
  const arc = Math.PI * CORNER_RADIUS / 2;
  const quarter = straight + arc;
  const length = quarter * 4;

  const ring = {
    length, width: ROAD_WIDTH, loop: true,
    pointAt(distance) {
      const offset = ((distance % length) + length) % length;
      const turn = Math.floor(offset / quarter);
      const s = offset - turn * quarter;
      const angle = (s - straight) / CORNER_RADIUS;
      const x = s <= straight ? s - tangent : tangent + Math.sin(angle) * CORNER_RADIUS;
      const z = s <= straight ? -edge : -tangent - Math.cos(angle) * CORNER_RADIUS;
      return [{ x, z }, { x: -z, z: x }, { x: -x, z: -z }, { x: z, z: -x }][turn];
    },
  };

  const exits = layout.source ? mappedExits(layout) : gridExits(layout);
  const links = exits.map(({ axis, side, along, across, width, slope = 0 }) => {
    const metres = edge - side * along;
    const join = Math.max(-tangent + 2, Math.min(tangent - 2, across + slope * 10));
    const pointAt = (distance) => {
      const u = distance / metres;
      // Match the existing street's direction at the join and straighten before the ring.
      const blend = u * u * (3 - 2 * u);
      const cross = across + (join - across) * blend + slope * distance * (1 - u) ** 2;
      const axisPosition = along + side * distance;
      return axis === 'x' ? { x: axisPosition, z: cross } : { x: cross, z: axisPosition };
    };
    return { length: metres, width, pointAt, axis, across, side, junction: pointAt(metres) };
  });
  return { ring, links, edge };
}

export function ringRoadPaths({ ring, links }, step = 4) {
  return [ring, ...links].map((road) => {
    const count = Math.ceil(road.length / step);
    return { width: road.width, points: Array.from({ length: count + 1 }, (_, i) => road.pointAt(i * road.length / count)) };
  });
}
