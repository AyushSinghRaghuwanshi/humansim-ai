const CELL = 16;
const bucket = (value) => Math.floor(value / CELL);
const key = (x, z) => `${x},${z}`;

function add(grid, x, z, value) {
  const id = key(x, z);
  const values = grid.get(id);
  if (values) values.push(value);
  else grid.set(id, [value]);
}

function crosses(a, b, bounds) {
  let enter = 0, leave = 1;
  for (const [axis, min, max] of [['x', bounds.x0, bounds.x1], ['z', bounds.z0, bounds.z1]]) {
    const change = b[axis] - a[axis];
    if (Math.abs(change) < 1e-7) {
      if (a[axis] <= min || a[axis] >= max) return false;
      continue;
    }
    const u = (min - a[axis]) / change;
    const v = (max - a[axis]) / change;
    enter = Math.max(enter, Math.min(u, v));
    leave = Math.min(leave, Math.max(u, v));
    if (enter >= leave) return false;
  }
  return enter < 0.999 && leave > 0.001;
}

export class Neighbourhood {
  constructor(layout) {
    this.walls = new Map();
    this.people = new Map();
    for (const b of layout.buildings) {
      const walls = { x0: b.x - b.width / 2, x1: b.x + b.width / 2, z0: b.z - b.depth / 2, z1: b.z + b.depth / 2 };
      for (let x = bucket(walls.x0); x <= bucket(walls.x1); x++) {
        for (let z = bucket(walls.z0); z <= bucket(walls.z1); z++) add(this.walls, x, z, walls);
      }
    }
  }

  rebuild(residents) {
    this.people.clear();
    for (const resident of residents) add(this.people, bucket(resident.x), bucket(resident.z), resident);
  }

  near(position, radius) {
    const found = [];
    for (let x = bucket(position.x - radius); x <= bucket(position.x + radius); x++) {
      for (let z = bucket(position.z - radius); z <= bucket(position.z + radius); z++) {
        for (const other of this.people.get(key(x, z)) ?? []) {
          if ((position.x - other.x) ** 2 + (position.z - other.z) ** 2 <= radius * radius) found.push(other);
        }
      }
    }
    return found;
  }

  clear(a, b) {
    for (let x = bucket(Math.min(a.x, b.x)); x <= bucket(Math.max(a.x, b.x)); x++) {
      for (let z = bucket(Math.min(a.z, b.z)); z <= bucket(Math.max(a.z, b.z)); z++) {
        if (this.walls.get(key(x, z))?.some((wall) => crosses(a, b, wall))) return false;
      }
    }
    return true;
  }
}

export function canSee(from, to, map) {
  const dx = to.x - from.x, dz = to.z - from.z;
  if (dx * Math.sin(from.heading) + dz * Math.cos(from.heading) < Math.hypot(dx, dz) * 0.32) return false;
  return map.clear(from, to);
}
