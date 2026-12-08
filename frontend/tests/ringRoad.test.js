import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { townRingRoad, ringRoadPaths } from '../src/world/ringRoad.js';
import { CollisionWorld } from '../src/world/collision.js';
import { mappedParking } from '../src/traffic/mappedParking.js';

const layout = (name) => JSON.parse(readFileSync(new URL(`../public/city/${name}.json`, import.meta.url)));

for (const name of ['city_layout_uk', 'city_layout', 'city_layout_coventry']) {
  test(`${name} reaches the same continuous ring from every side`, () => {
    const town = layout(name);
    const roads = townRingRoad(town);
    const { ring, links } = roads;
    assert.deepEqual(ring.pointAt(0), ring.pointAt(ring.length));
    assert.deepEqual(new Set(links.map(({ axis, side }) => `${axis}:${side}`)), new Set(['x:-1', 'x:1', 'z:-1', 'z:1']));
    const points = ringRoadPaths(roads, 1)[0].points;
    for (const [i, { x, z }] of points.entries()) {
      assert.ok(Math.max(Math.abs(x), Math.abs(z)) > town.half_extent);
      if (i) assert.ok(Math.hypot(points[i - 1].x - x, points[i - 1].z - z) < 1.01);
    }
    for (const { pointAt, length } of links) {
      const start = pointAt(0), end = pointAt(length);
      assert.ok(Math.max(Math.abs(start.x), Math.abs(start.z)) <= town.half_extent);
      assert.ok(points.some(({ x, z }) => Math.hypot(end.x - x, end.z - z) < 0.52));
    }
  });
}

test('the mapped starter car fits by a city street near the opening', () => {
  const town = layout('city_layout_coventry');
  const boxes = town.buildings.map(({ x, z, width, depth }) => ({
    x0: x - width / 2, x1: x + width / 2, z0: z - depth / 2, z1: z + depth / 2,
  }));
  const collision = new CollisionWorld({ boxes, circles: [] }, town.half_extent);
  const node = town.nav_nodes[town.destinations.find((place) => place.name === 'Café 1').node];
  const car = mappedParking(town, node, collision);
  assert.ok(car);
  assert.ok(Math.hypot(car.x - node.x, car.z - node.z) < 45);
});
