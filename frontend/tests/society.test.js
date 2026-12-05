import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIONS, ACT, OBSERVATIONS, Society } from '../src/npc/society.js';
import { ResidentSave } from '../src/npc/residentSave.js';
import { Neighbourhood, canSee } from '../src/npc/perception.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const fresh = (count = 4, seed = 7) => new Society(layout, count, seed);

test('society has reproducible individual identities and an explicit observation schema', () => {
  const first = fresh(), second = fresh();
  assert.deepEqual(first.residents, second.residents);
  assert.notDeepEqual(first.residents[0].traits, first.residents[1].traits);
  assert.equal(new Set(first.residents.map((r) => r.id)).size, 4);
  for (const { obs } of first.observe()) {
    assert.equal(obs.length, OBSERVATIONS.length);
    assert.ok(obs.every((value) => value >= 0 && value <= 1));
  }
});

test('live hunger relief starts when the walking avatar reaches its food destination', () => {
  const world = fresh(1);
  const r = world.residents[0];
  r.hunger = 0.7;
  const { senses } = world.observe()[0];
  world.assign(r, ACT.EAT, senses);
  assert.equal(r.reached, false);
  world.advance(0.1);
  assert.ok(r.hunger > 0.7);
  const goal = world.nav.nodes[r.goal];
  r.x = goal.x;
  r.z = goal.z;
  world.advance(4);
  assert.equal(r.reached, true);
  assert.ok(r.memories.some((memory) => memory.kind === 'visited' && memory.who === r.goal));
  const before = r.hunger;
  world.advance(4);
  assert.ok(r.hunger < before);
});

test('agents can help other agents and both remember the encounter', () => {
  const world = fresh(2);
  const [helper, receiver] = world.residents;
  receiver.x = helper.x;
  receiver.z = helper.z;
  receiver.health = 0.45;
  const rows = world.observe();
  world.assign(helper, ACT.HELP, rows[0].senses);
  world.assign(receiver, ACT.SEEK_HELP, rows[1].senses);
  world.advance(4);
  assert.ok(receiver.health > 0.48);
  assert.ok(helper.relationships[receiver.id].trust > 0.5);
  assert.equal(receiver.memories[0].who, helper.id);
});

test('bounded memories decay and player relationships survive save and load', () => {
  const world = fresh();
  const r = world.residents[0];
  world.encounter(r, 'harm');
  for (let i = 0; i < 30; i++) world.remember(r, 'visited', i, r.x + i * 10, r.z, 0.2);
  assert.equal(r.memories.length, 20);
  const memory = r.memories.find((event) => event.who === 'player');
  assert.ok(memory);
  world.minute += 1440;
  assert.ok(world.memoryWeight(memory) < 0.4);
  r.hunger = 0.42;
  const data = new Map();
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  assert.equal(new ResidentSave(world, storage).save(), true);
  const restored = fresh();
  assert.equal(new ResidentSave(restored, storage).load(), true);
  assert.equal(restored.residents[0].hunger, 0.42);
  assert.ok(restored.residents[0].relationships.player.trust < 0.5);
  assert.equal(restored.minute, world.minute);
  assert.equal(ACTIONS.length, 14);
});

test('line of sight and field of view both limit perception', () => {
  const map = new Neighbourhood({ buildings: [{ x: 2, z: 0, width: 1, depth: 1 }] });
  const from = { x: 0, z: 0, heading: Math.PI / 2 };
  assert.equal(canSee(from, { x: 4, z: 0 }, map), false);
  assert.equal(canSee(from, { x: -2, z: 0 }, map), false);
  assert.equal(canSee(from, { x: 1, z: 0 }, map), true);
});

test('a trusted warning affects live destination choices and expires', () => {
  const world = fresh(3);
  const [speaker, listener, stranger] = world.residents;
  const target = world.nav.nodes[listener.preferredFood];
  listener.x = target.x;
  listener.z = target.z;
  listener.hunger = 0.4;
  assert.equal(world.observe()[listener.id].senses.food.id, target.id);
  world.remember(speaker, 'danger', 'disturbance:market', target.x, target.z, 1);
  world.shareWarning(speaker, listener);
  assert.equal(listener.memories.length, 0);
  world.relationship(listener, speaker.id, 0.3);
  world.shareWarning(speaker, listener);
  assert.equal(listener.memories[0].source, speaker.id);
  assert.notEqual(world.observe()[listener.id].senses.food.id, target.id);
  world.relationship(stranger, listener.id, 0.3);
  world.shareWarning(listener, stranger);
  assert.equal(stranger.memories.length, 0);
  world.minute += 121;
  assert.equal(world.observe()[listener.id].senses.food.id, target.id);
});

test('a closure is only known after seeing it, and an informed resident drops the wasted trip', () => {
  const world = new Society(layout, 2, 7, { closures: false });
  const [teller, diner] = world.residents;
  const cafe = world.nav.nodes[diner.preferredFood];
  world.closed.set(cafe.id, world.minute + 600);
  diner.hunger = 0.5;
  // Nobody knows yet: the closure is invisible away from the door.
  let rows = world.observe();
  assert.equal(rows[1].obs[53], 0);
  assert.equal(world.rule(diner, rows[1]), ACT.EAT);
  world.assign(diner, ACT.EAT, rows[1].senses);
  assert.equal(diner.goal, rows[1].senses.food.id);
  // The teller walks past the café and sees the sign.
  Object.assign(teller, { x: cafe.x + 2, z: cafe.z });
  world.advance(1);
  assert.ok(world.knowsClosed(teller, cafe.id, ['closed']) > 0.9);
  // Told in person, the diner holds a second-hand report tagged with its source and re-plans.
  Object.assign(teller, { x: diner.x + 1, z: diner.z, action: ACT.INFORM });
  diner.goal = cafe.id;
  world.interact(1);
  assert.equal(teller.usefulInforms, 1);
  const report = diner.memories.find((m) => m.kind === 'closure report');
  assert.equal(report.source, teller.id);
  rows = world.observe();
  if (rows[1].senses.food.id === cafe.id) assert.ok(rows[1].obs[54] >= 0.3);
  world.assign(diner, ACT.EAT_ELSEWHERE, rows[1].senses);
  assert.notEqual(diner.goal, cafe.id);
});

test('arriving at a shut café is a wasted trip that annoys the resident and is remembered', () => {
  const world = new Society(layout, 1, 3, { closures: false });
  const r = world.residents[0];
  const cafe = world.nav.nodes[r.preferredFood];
  world.closed.set(cafe.id, world.minute + 600);
  Object.assign(r, { action: ACT.EAT, goal: cafe.id, reached: false, x: cafe.x, z: cafe.z, hunger: 0.6 });
  const anger = r.anger;
  world.advance(1);
  assert.equal(r.wastedTrips, 1);
  assert.equal(r.meals, 0);
  assert.ok(r.anger > anger - 0.01);
  assert.ok(r.hunger >= 0.6);
  assert.ok(world.knowsClosed(r, cafe.id) > 0.9);
  // Without memory the rule goes back; with memory it eats elsewhere.
  const row = world.observe()[0];
  assert.equal(world.rule(r, row, false), ACT.EAT);
  assert.equal(world.rule(r, row, true), ACT.EAT_ELSEWHERE);
});

test('a wrong closure report costs its source some trust once the café is seen open', () => {
  const world = new Society(layout, 2, 11, { closures: false });
  const [source, listener] = world.residents;
  const cafe = world.nav.nodes[listener.preferredFood];
  world.relationship(listener, source.id, 0.1);
  const before = listener.relationships[source.id].trust;
  world.remember(listener, 'closure report', cafe.id, cafe.x, cafe.z, 0.8, source.id);
  Object.assign(listener, { x: cafe.x, z: cafe.z });
  world.noticeClosures(listener);
  assert.ok(listener.relationships[source.id].trust < before);
  assert.equal(world.knowsClosed(listener, cafe.id), 0);
});
