import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld } from '../src/world/collision.js';
import { roomRoutes } from '../src/world/roomRoutes.js';
import { VenueService } from '../src/world/venueService.js';

test('walking routes go around an indoor obstruction', () => {
  const collision = new CollisionWorld({ boxes: [{ x0: -0.5, x1: 0.5, z0: -1, z1: 1 }], circles: [] }, 8);
  const routes = roomRoutes(collision, 6, 7);
  const start = routes.nearest(-1, 0), goal = routes.nearest(1, 0);
  const path = routes.path(start, goal);
  assert.equal(path.at(-1), goal);
  assert.ok(path.some((node) => Math.abs(routes.nodes[node].z) > 1.2));
});

test('stock persists across visits and changes only when a sale is paid for', () => {
  const building = { id: 'cafe-1', name: 'Station Café' };
  const service = new VenueService(building, 10, 'cafe');
  const world = { minute: 12 * 60, scheduledOpen: () => true, closed: new Map() };
  const wallet = { cash: 2, spend(price) { this.cash -= price; } };
  assert.equal(service.staff.name, new VenueService(building, 10, 'cafe').staff.name);
  const { price, stock } = service.offer(world);
  assert.equal(service.deliver(world, wallet), null);
  assert.equal(service.offer(world).stock, stock);
  wallet.cash = 10;
  world.closed.set(10, true);
  assert.equal(service.deliver(world, wallet), null);
  assert.equal(wallet.cash, 10);
  world.closed.clear();
  assert.equal(service.deliver(world, wallet).price, price);
  assert.equal(wallet.cash, 10 - price);
  assert.equal(service.offer(world).stock, stock - 1);
  world.minute += 1440;
  assert.equal(service.offer(world).stock, stock);
});
