import { Vector3 } from 'three';

// Mapped streets don't use the grid traffic controller. Leave an empty car on a wide
// street close to the opening so those maps can still be driven by the player.
export function mappedParking(layout, opening, collision) {
  const probe = new Vector3();
  let closest = null;
  let best = Infinity;
  for (const road of layout.roads) {
    if (road.width < 5.5) continue;
    const path = road.path ?? [];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
      if (length < 6) continue;
      const along = Math.max(2.6, Math.min(length - 2.6, ((opening.x - a.x) * dx + (opening.z - a.z) * dz) / length));
      for (const side of [-1, 1]) {
        const offset = side * (road.width / 2 - 1.4);
        const x = a.x + (dx * along - dz * offset) / length;
        const z = a.z + (dz * along + dx * offset) / length;
        const distance = Math.hypot(opening.x - x, opening.z - z);
        if (distance >= best || Math.max(Math.abs(x), Math.abs(z)) >= layout.half_extent - 2.8) continue;
        const fx = dx / length, fz = dz / length;
        const clear = [-1.3, 0, 1.3].every((end) => {
          probe.set(x + fx * end, 0, z + fz * end);
          collision.resolve(probe, 1);
          return Math.hypot(probe.x - x - fx * end, probe.z - z - fz * end) < 0.02;
        });
        if (!clear) continue;
        best = distance;
        closest = { x, z, heading: Math.atan2(-side * dx, -side * dz) };
      }
    }
  }
  return closest;
}
