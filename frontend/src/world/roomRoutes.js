import * as THREE from 'three';
import { NavGraph } from '../nav/navGraph.js';

export function roomRoutes(collision, width, depth) {
  const step = 0.35;
  const radius = 0.22;
  const grid = new Map();
  const nodes = [], edges = [];
  const point = new THREE.Vector3();
  const clear = (x, z) => {
    point.set(x, 0, z);
    collision.resolve(point, radius);
    return Math.hypot(point.x - x, point.z - z) < 0.01;
  };
  const columns = Math.floor(width / (2 * step));
  const rows = Math.floor(depth / (2 * step));
  for (let j = -rows; j <= rows; j++) for (let i = -columns; i <= columns; i++) {
    const x = i * step, z = j * step;
    if (!clear(x, z)) continue;
    const node = { id: nodes.length, x, z };
    nodes.push(node);
    grid.set(`${i},${j}`, node);
    for (const previous of [grid.get(`${i - 1},${j}`), grid.get(`${i},${j - 1}`)]) {
      if (previous && clear((x + previous.x) / 2, (z + previous.z) / 2)) {
        edges.push({ a: previous.id, b: node.id, length: step });
      }
    }
  }
  return new NavGraph({ nav_nodes: nodes, nav_edges: edges });
}
