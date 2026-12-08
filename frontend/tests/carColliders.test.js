import test from 'node:test';
import assert from 'node:assert/strict';
import { Traffic } from '../src/traffic/traffic.js';
import { VEHICLE_TYPES } from '../src/traffic/vehicleTypes.js';

// The player is a circle 0.35 m across the middle; no gap between a car's circles may let them through.
test('every vehicle is solid end to end for someone on foot', () => {
  for (const [type, spec] of Object.entries(VEHICLE_TYPES)) {
    const car = { heading: 0, halfWidth: spec.width / 2, length: spec.length, position: { x: 0, z: 0 } };
    const circles = Traffic.prototype.colliders.call({ cars: [car] });
    for (let z = -spec.length / 2 + 0.3; z <= spec.length / 2 - 0.3; z += 0.05) {
      const inside = circles.some((c) => Math.hypot(0 - c.x, z - c.z) < c.r + 0.35 - 0.05);
      assert.ok(inside, `${type}: someone on foot could stand at z = ${z.toFixed(2)} inside the car`);
    }
  }
});
