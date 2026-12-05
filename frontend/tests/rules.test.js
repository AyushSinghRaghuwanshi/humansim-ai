import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  starsFor, coolHeat, inPunchRange, reactionTo, HEAT_COOL_DELAY, PUNCH_DAMAGE, NPC_MAX_HEALTH,
} from '../src/combat/rules.js';
import { canArrest } from '../src/police/arrestRules.js';

test('stars round heat up and cap at five', () => {
  assert.equal(starsFor(0), 0);
  assert.equal(starsFor(0.45), 1);
  assert.equal(starsFor(1), 1);
  assert.equal(starsFor(1.01), 2);
  assert.equal(starsFor(99), 5);
});

test('heat only cools after a quiet spell', () => {
  assert.equal(coolHeat(2, HEAT_COOL_DELAY - 1, 1), 2);
  assert.ok(coolHeat(2, HEAT_COOL_DELAY + 1, 1) < 2);
  assert.equal(coolHeat(0.01, 999, 10), 0);
});

test('punches land in front, not behind or far away', () => {
  const me = { x: 0, z: 0 };
  assert.ok(inPunchRange(me, 0, { x: 0, z: 1 }));
  assert.ok(!inPunchRange(me, 0, { x: 0, z: -1 }));
  assert.ok(!inPunchRange(me, 0, { x: 0, z: 3 }));
  assert.ok(inPunchRange(me, Math.PI / 2, { x: 1, z: 0.2 }));
});

test('four punches knock a fresh person down', () => {
  assert.ok(PUNCH_DAMAGE * 3 < NPC_MAX_HEALTH && PUNCH_DAMAGE * 4 >= NPC_MAX_HEALTH);
});

test('an officer needs at least three landed punches and has to win their exchange to arrest', () => {
  assert.equal(canArrest(0, 0), false);
  assert.equal(canArrest(2, 0), false);
  assert.equal(canArrest(3, 3), false);
  assert.equal(canArrest(3, 4), false);
  assert.equal(canArrest(3, 2), true);
  assert.equal(canArrest(4, 3), true);
});

test('reactions: victims fight or flee, bystanders never fight, a bad reputation scares people', () => {
  assert.equal(reactionTo({ victim: true, bravery: 0.9, health: 80 }), 'fight');
  assert.equal(reactionTo({ victim: true, bravery: 0.9, health: 20 }), 'flee');
  assert.equal(reactionTo({ victim: true, bravery: 0.2, health: 80 }), 'flee');
  assert.equal(reactionTo({ bravery: 0.5, distance: 40, stars: 0 }), 'ignore');
  for (const bravery of [0, 0.5, 0.99]) {
    for (const distance of [1, 4, 10, 20]) {
      for (const stars of [0, 2, 5]) assert.notEqual(reactionTo({ bravery, distance, stars, victim: false }), 'fight');
    }
  }
  assert.equal(reactionTo({ bravery: 0.95, distance: 4, stars: 5 }), 'flee');
  assert.equal(reactionTo({ bravery: 0.6, distance: 12, stars: 0 }), 'watch');
});
