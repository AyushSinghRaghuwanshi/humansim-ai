// Keeps people out of walls. Everything is flat 2D on the ground plane: characters are
// circles, buildings are boxes, palms and lamp posts are small circles. A coarse grid means
// each check only looks at things nearby.

export class CollisionWorld {
  constructor(colliders, halfExtent, cellSize = 16, { bounded = true } = {}) {
    this.half = halfExtent;
    this.cell = cellSize;
    this.bounded = bounded;
    this.cols = Math.ceil((halfExtent * 2) / cellSize);
    this.grid = new Map();
    for (const box of colliders.boxes) this._insert({ type: 'box', ...box }, box.x0, box.x1, box.z0, box.z1);
    for (const c of colliders.circles) this._insert({ type: 'circle', ...c }, c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r);
  }

  _key(ix, iz) {
    return ix * 4096 + iz;
  }

  _cellIndex(v) {
    return Math.floor((v + this.half) / this.cell);
  }

  _insert(item, x0, x1, z0, z1) {
    for (let ix = this._cellIndex(x0); ix <= this._cellIndex(x1); ix++) {
      for (let iz = this._cellIndex(z0); iz <= this._cellIndex(z1); iz++) {
        const k = this._key(ix, iz);
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(item);
      }
    }
  }

  query(x, z, r) {
    const out = new Set();
    for (let ix = this._cellIndex(x - r); ix <= this._cellIndex(x + r); ix++) {
      for (let iz = this._cellIndex(z - r); iz <= this._cellIndex(z + r); iz++) {
        const items = this.grid.get(this._key(ix, iz));
        if (items) for (const it of items) out.add(it);
      }
    }
    return out;
  }

  /** Push a circle at `pos` (Vector3, uses x/z) out of every overlapping collider. */
  resolve(pos, radius, dynamicCircles = []) {
    for (let iter = 0; iter < 2; iter++) {
      for (const it of this.query(pos.x, pos.z, radius)) {
        if (it.type === 'box') {
          const cx = Math.max(it.x0, Math.min(pos.x, it.x1));
          const cz = Math.max(it.z0, Math.min(pos.z, it.z1));
          let dx = pos.x - cx, dz = pos.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < radius * radius) {
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              pos.x = cx + (dx / d) * radius;
              pos.z = cz + (dz / d) * radius;
            } else {
              // centre inside the box: exit through the nearest face
              const exits = [pos.x - it.x0, it.x1 - pos.x, pos.z - it.z0, it.z1 - pos.z];
              const m = exits.indexOf(Math.min(...exits));
              if (m === 0) pos.x = it.x0 - radius;
              else if (m === 1) pos.x = it.x1 + radius;
              else if (m === 2) pos.z = it.z0 - radius;
              else pos.z = it.z1 + radius;
            }
          }
        } else {
          this._pushCircle(pos, radius, it);
        }
      }
      for (const c of dynamicCircles) this._pushCircle(pos, radius, c);
    }
    if (this.bounded) {
      const lim = this.half - radius - 0.5;
      pos.x = Math.max(-lim, Math.min(lim, pos.x));
      pos.z = Math.max(-lim, Math.min(lim, pos.z));
    }
  }

  _pushCircle(pos, radius, c) {
    if (c.down) return; // a knocked-over lamp post
    const dx = pos.x - c.x, dz = pos.z - c.z;
    const min = radius + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min && d2 > 1e-8) {
      const d = Math.sqrt(d2);
      pos.x = c.x + (dx / d) * min;
      pos.z = c.z + (dz / d) * min;
    }
  }
}
