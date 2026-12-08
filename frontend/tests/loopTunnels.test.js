import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { townRingRoad } from '../src/world/ringRoad.js';
import { townTunnels, loopJump } from '../src/world/scenery.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../public/city/${name}`, import.meta.url)));

for (const file of ['city_layout_uk.json', 'city_layout_coventry.json', 'city_layout.json']) {
  test(`${file}: every loop tunnel hands over to its partner, facing the same way`, () => {
    const layout = load(file);
    const roads = townRingRoad(layout);
    const tunnels = townTunnels(layout, roads, () => 0);
    assert.ok(tunnels.length >= 2, 'at least one pair of tunnels');
    for (const t of tunnels) {
      assert.equal(t.partner.partner, t);
      assert.equal(t.partner.axis, t.axis);
      assert.equal(t.partner.side, -t.side);
      const past = t.wrap + 0.5;
      const [x, z] = t.axis === 'z' ? [t.cross, t.side * past] : [t.side * past, t.cross];
      const jump = loopJump(tunnels, x, z);
      assert.ok(jump, 'past the middle of the tunnel');
      const nx = x + jump.dx, nz = z + jump.dz;
      const along = t.axis === 'z' ? nz : nx, cross = t.axis === 'z' ? nx : nz;
      // Now just inside the partner tunnel's town half, still travelling the same way.
      assert.ok(Math.abs(cross - t.partner.cross) < 1e-6);
      assert.ok(along * t.partner.side < t.partner.wrap && along * t.partner.side > t.partner.mouth);
      assert.equal(loopJump(tunnels, nx, nz), null, 'no jump straight back');
      // Before the middle nothing happens.
      const before = t.wrap - 1;
      assert.equal(loopJump(tunnels, ...(t.axis === 'z' ? [t.cross, t.side * before] : [t.side * before, t.cross])), null);
    }
  });
}

test('the coastal tunnels never run out to sea', () => {
  const layout = load('city_layout.json');
  const tunnels = townTunnels(layout, townRingRoad(layout), () => 0);
  assert.ok(tunnels.every((t) => t.axis === 'x'));
});
