import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TrafficSignals, TIMING, learnedPolicy, SIGNAL_FEATURES, SIGNAL_VERSION, axisOf } from '../src/traffic/signals.js';
import { Traffic } from '../src/traffic/traffic.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const junction = [{ id: 1, x: 0, z: 0 }];
const roads = [{ axis: 'z', center: 0, width: 10 }, { axis: 'x', center: 0, width: 10 }];
const make = (policy) => {
  const s = new TrafficSignals(junction, roads, { policy, rand: () => 0 });
  s.list[0].axis = 'ns';
  return s;
};
const run = (s, seconds, queues) => { for (let t = 0; t < seconds; t += 0.1) s.update(0.1, queues); };

test('fixed timer cycles green, amber, all red and never shows two greens', () => {
  const s = make('fixed');
  const seen = new Set();
  for (let t = 0; t < 200; t += 0.1) {
    s.update(0.1);
    const ns = s.light(1, 'ns'), ew = s.light(1, 'ew');
    assert.ok(ns === 'red' || ew === 'red', 'conflicting greens');
    seen.add(`${ns}/${ew}`);
  }
  for (const state of ['green/red', 'amber/red', 'red/red', 'red/green', 'red/amber']) assert.ok(seen.has(state), state);
  assert.ok(s.stats().switches >= 7);
});

test('minimum and maximum green hold whatever the policy says', () => {
  const eager = make(() => true);
  run(eager, TIMING.minGreen - 0.5);
  assert.equal(eager.light(1, 'ns'), 'green');
  run(eager, 1);
  assert.equal(eager.light(1, 'ns'), 'amber');
  const stubborn = make(() => false);
  run(stubborn, TIMING.maxGreen + 0.5);
  assert.notEqual(stubborn.light(1, 'ns'), 'green');
});

test('max pressure serves the longer queue and holds an empty junction', () => {
  const s = make('actuated');
  run(s, 30, new Map([[1, { ns: 0, ew: 0 }]]));
  assert.equal(s.light(1, 'ns'), 'green', 'no demand anywhere: keep the green');
  run(s, TIMING.amber + TIMING.allRed + 1, new Map([[1, { ns: 1, ew: 6 }]]));
  assert.equal(s.light(1, 'ew'), 'green');
});

test('cars stop for red but may go through a late amber', () => {
  const s = make('fixed');
  assert.equal(s.mayEnter(1, 'ns'), true);
  assert.equal(s.mayEnter(1, 'ew'), false);
  s.advance(s.list[0], 'amber');
  assert.equal(s.mayEnter(1, 'ns', 30, 9), false, 'far away: stop');
  assert.equal(s.mayEnter(1, 'ns', 2, 9), true, 'too close to stop');
  assert.equal(axisOf({ x: 0, z: -1 }), 'ns');
  assert.equal(axisOf({ x: 1, z: 0 }), 'ew');
});

test('pedestrians cross with the parallel traffic and are counted while they wait', () => {
  const s = make('fixed'); // NS green: traffic moving along z
  assert.equal(s.mayCross(-6.5, 6.5, -6.5, -6.5), true, 'walking along z on NS green');
  assert.equal(s.mayCross(-6.5, 6.5, 6.5, 6.5), false, 'walking along x across moving NS traffic');
  assert.equal(s.list[0].walkers.ew, 1);
  assert.equal(s.mayCross(-2, 6.5, 6.5, 6.5), true, 'already on the road: keep going');
  assert.equal(s.mayCross(-30, 6.5, -20, 6.5), true, 'nowhere near a road');
});

test('a learned policy file is checked and run', () => {
  const zeros = (r, c) => Array.from({ length: r }, () => Array(c).fill(0));
  const model = { version: SIGNAL_VERSION, inputs: SIGNAL_FEATURES.length,
    hidden: [{ weight: zeros(4, SIGNAL_FEATURES.length), bias: [0, 0, 0, 0] }],
    output: { weight: zeros(2, 4), bias: [0, 1] } }; // always prefers "switch"
  const s = make(learnedPolicy(model));
  run(s, TIMING.minGreen + 0.5);
  assert.equal(s.light(1, 'ns'), 'amber');
  assert.throws(() => learnedPolicy({ ...model, version: 99 }));
});

test('headless town traffic obeys the lights: nobody enters on red', () => {
  const traffic = new Traffic(null, layout, 30, false, null, 5, { signalPolicy: 'fixed' });
  let violations = 0;
  for (let step = 0; step < 3000; step++) {
    const before = traffic.cars.map((c) => ({ kind: c.segment.kind, to: c.to, axis: axisOf(c.dir), committed: c.committed }));
    const light = before.map((b) => (b.to.junction ? traffic.signals.light(b.to.id, b.axis) : null));
    traffic.update(0.05, [], 0, { x: 0, z: 0 });
    traffic.cars.forEach((c, i) => {
      if (!(before[i].kind === 'straight' && c.segment.kind === 'turn' && before[i].to.junction && light[i] === 'red')) return;
      // A car that committed on amber may still be crossing the line in the all-red clearance.
      const j = traffic.signals.byId.get(before[i].to.id);
      if (!(before[i].committed && j.stage === 'red' && j.time <= TIMING.allRed)) violations++;
    });
  }
  assert.equal(violations, 0);
  assert.ok(traffic.crossings > 50, `cars kept moving (${traffic.crossings} junction entries)`);
});
