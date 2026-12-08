import test from 'node:test';
import assert from 'node:assert/strict';
import { Trips, TRIP_LIMIT } from '../src/npc/trips.js';

test('a chosen trip carries on until arrival, two hours or an invitation, as in Python', () => {
  const world = { minute: 600 };
  let invited = null;
  const trips = new Trips(world, { pending: () => invited });
  const r = { id: 0, goal: 12, reached: false, unavailable: false };
  assert.equal(trips.committed(r), false, 'nobody is committed before choosing');
  trips.chose(r, 0);
  assert.equal(trips.committed(r), false, 'carrying on is not a new choice');
  trips.chose(r, 3);
  world.minute += 4;
  assert.equal(trips.committed(r), true);
  invited = 1;
  assert.equal(trips.committed(r), false, 'being asked out needs an answer');
  invited = null;
  r.reached = true;
  assert.equal(trips.committed(r), false, 'arriving frees the next choice');
  r.reached = false;
  world.minute = 600 + TRIP_LIMIT;
  assert.equal(trips.committed(r), false, 'two hours on, they decide again');
});
