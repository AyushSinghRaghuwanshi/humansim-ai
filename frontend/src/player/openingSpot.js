const PUBLIC_DESTINATIONS = new Set(['food', 'shop', 'park', 'community']);
const VIEW_DISTANCE = 45;

// The player starts in the town centre (the layout's origin; Broadgate in Coventry), at the
// public place nearby with the most residents in view.
const CENTRE_RADIUS = 120;
const fromCentre = (layout, place) => Math.hypot(layout.nav_nodes[place.node].x, layout.nav_nodes[place.node].z);

export function centralPlace(layout) {
  const places = layout.destinations.filter((place) => PUBLIC_DESTINATIONS.has(place.kind));
  return (places.length ? places : layout.destinations).reduce((best, place) =>
    fromCentre(layout, place) < fromCentre(layout, best) ? place : best);
}

export function chooseOpeningSpot(layout, fallback, pedestrians, neighbourhood) {
  let best;
  const spots = [fallback, ...layout.destinations.filter((place) => place !== fallback && PUBLIC_DESTINATIONS.has(place.kind)
    && fromCentre(layout, place) <= CENTRE_RADIUS)];
  for (const place of spots) {
    const node = layout.nav_nodes[place.node];
    const building = layout.buildings.find((item) => item.id === place.building);
    const outward = building ? Math.atan2(node.x - building.x, node.z - building.z) : 0;
    const near = pedestrians.map((pedestrian) => ({
      position: pedestrian, dx: pedestrian.x - node.x, dz: pedestrian.z - node.z,
      distance: Math.hypot(pedestrian.x - node.x, pedestrian.z - node.z),
    }));
    const headings = building ? [outward + 1.2, outward - 1.2] : [Math.PI, 0, Math.PI / 2, -Math.PI / 2];
    best ??= { node, yaw: headings[0], score: 0 };
    if (near.some(({ distance }) => distance < 2)) continue;
    const visible = near.filter(({ position, distance }) => distance < VIEW_DISTANCE && neighbourhood.clear(node, position));
    for (const yaw of headings) {
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const groups = new Map();
      for (const { position, dx, dz, distance } of visible) {
        if (dx * fx + dz * fz <= distance * 0.75) continue;
        // Several residents leaving one doorway give the same opening view.
        const doorway = `${Math.round(position.x / 3)},${Math.round(position.z / 3)}`;
        groups.set(doorway, Math.max(groups.get(doorway) ?? 0, 1 - distance / (2 * VIEW_DISTANCE)));
      }
      const score = [...groups.values()].reduce((sum, weight) => sum + weight, 0);
      if (score > best.score) best = { node, yaw, score };
    }
  }
  return best;
}
