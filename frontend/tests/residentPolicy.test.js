import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NavGraph } from '../src/nav/navGraph.js';
import { ResidentPolicy, sampleAction } from '../src/npc/residentPolicy.js';
import { ResidentDirector } from '../src/npc/residentDirector.js';
import { ACTIONS7, OBSERVATIONS7, POLICY_SCHEMA7, REWARD_REVISION7 } from '../src/npc/decisionCatalogue.js';
import { ACT } from '../src/npc/society.js';
import { centralPlace, chooseOpeningSpot } from '../src/player/openingSpot.js';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const layout = read('../public/city/city_layout.json');
const actor = read('../public/models/residents-ppo.json');

function pedestrian() {
  return {
    state: 'wander', health: 100, body: { setTalking() {} }, lane: 0,
    position: { set(x, y, z) { Object.assign(this, { x, y, z }); } },
    setRoute(route) { this.assignedRoute = route; },
  };
}

test('the shipped PyTorch checkpoint matches the browser forward pass', () => {
  const model = new ResidentPolicy(actor);
  const observation = actor.parity.observation;
  const [probabilities] = model.batch([observation]);
  assert.ok(probabilities.every((p, i) => Math.abs(p - actor.parity.probabilities[i]) < 1e-6));
  assert.ok(Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) < 1e-10);
  assert.equal(model.explain(observation).ablations.length, 5);
  const sweep = model.sweep(observation, "fatigue", "Rest");
  assert.equal(sweep.length, 5);
  assert.ok(sweep.every((p) => p >= 0 && p <= 1));
  assert.equal(model.sweep(observation, "no such input", "Rest"), null);
  assert.deepEqual(model.explain(observation).before, probabilities);
  assert.equal(sampleAction([0.1, 0.3, 0.6], () => 0.2), 1);
  assert.throws(() => new ResidentPolicy({ ...actor, version: 0 }), /schema/);
  assert.throws(() => new ResidentPolicy({ ...actor, layers: [{ weights: [], bias: [0], activation: 'linear' }] }), /weights/);
});

test('the game director uses PPO and pauses decisions when loading fails', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => ({
    ok: url === 'model',
    json: async () => actor,
    status: 404,
  }));
  const oldWindow = globalThis.window;
  globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = oldWindow; });
  const person = pedestrian();
  const settings = { residentController: 'learned', decisionSeconds: 4 };
  const town = { layout, nav: new NavGraph(layout), heightAt: () => 0 };
  const director = new ResidentDirector(town, [person], settings, { hours: 17.5 });
  await director.loadPolicy('missing');
  director.update(0.25, 17.5);
  assert.equal(person.resident.controller, 'Waiting for resident model');
  assert.equal(person.resident.decision, null);
  await director.loadPolicy('model');
  director.update(0.25, 17.51);
  assert.equal(person.resident.controller, 'Shared PPO');
  assert.equal(person.resident.decision.probs.length, actor.actions.length);
  assert.ok(Array.isArray(person.assignedRoute));
  person.state = 'flee';
  director.update(4, 17.56);
  assert.equal(person.resident.controller, 'Gameplay reaction');
  assert.equal(person.resident.decision, null);
  person.state = 'wander';
  settings.residentController = 'legacy';
  director.update(4, 17.61);
  assert.equal(person.residentEnabled, true);
});

test('the target-choice actor routes to the selected venue and masks legacy actions', async (t) => {
  const action = ACTIONS7.indexOf('Eat · option 2');
  const actor = {
    version: POLICY_SCHEMA7, reward_revision: REWARD_REVISION7, steps: 0, mask: [],
    actions: ACTIONS7, features: OBSERVATIONS7,
    layers: [{
      weights: ACTIONS7.map(() => Array(OBSERVATIONS7.length).fill(0)),
      bias: ACTIONS7.map((_, i) => i === ACT.EAT ? 200 : i === action ? 100 : 0),
      activation: 'linear',
    }],
  };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => actor }));
  t.mock.property(globalThis, 'window', new EventTarget());
  const person = pedestrian();
  const town = { layout, nav: new NavGraph(layout), heightAt: () => 0 };
  const director = new ResidentDirector(town, [person], { residentController: 'learned' }, { hours: 15 });
  await director.loadPolicy('model', 'Learned target choice', true);
  const secondNearestMeal = [...director.world.groups.food].sort((a, b) => {
    const { x, z } = person.resident;
    return Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z) || a.id - b.id;
  })[1];
  director.update(0, 15);
  assert.equal(director.world.explicitChoices, true);
  assert.equal(person.resident.decision.action, action);
  assert.equal(person.resident.decision.probs[ACT.EAT], 0);
  assert.equal(person.resident.goal, secondNearestMeal.id);
  assert.equal(person.resident.decision.target, director.world.places.get(secondNearestMeal.id).name);
});

test('the opening faces outdoor residents with the default population and shipped policy', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => actor }));
  t.mock.property(globalThis, 'window', new EventTarget());
  const residents = Array.from({ length: 70 }, pedestrian);
  const town = { layout, nav: new NavGraph(layout), heightAt: () => 0 };
  const director = new ResidentDirector(town, residents, { residentController: 'compare' }, { hours: 17.5 });
  await director.loadPolicy('model');
  director.update(0, 17.5);
  const cafe = centralPlace(layout);
  const outdoors = residents.filter((person) => !person.resident.indoors).map((person) => person.position);
  const opening = chooseOpeningSpot(layout, cafe, outdoors, director.world.map);
  assert.ok(Math.hypot(opening.node.x, opening.node.z) <= 120, 'the player starts in the town centre');
  const ahead = outdoors.filter((position) => {
    const dx = position.x - opening.node.x, dz = position.z - opening.node.z;
    const distance = Math.hypot(dx, dz);
    return distance > 2 && distance < 45 && -Math.sin(opening.yaw) * dx - Math.cos(opening.yaw) * dz > distance * 0.75
      && director.world.map.clear(opening.node, position);
  });
  assert.ok(ahead.length >= 2);
  const empty = chooseOpeningSpot(layout, cafe, [], director.world.map);
  assert.equal(empty.node.id, cafe.node);
});

test('in Coventry the player starts near Broadgate, the centre of the map', async () => {
  const { readFileSync } = await import('node:fs');
  const coventry = JSON.parse(readFileSync(new URL('../public/city/city_layout_coventry.json', import.meta.url)));
  const centre = centralPlace(coventry);
  const node = coventry.nav_nodes[centre.node];
  assert.ok(Math.hypot(node.x, node.z) < 120, `${centre.name} is ${Math.round(Math.hypot(node.x, node.z))} m from the centre`);
});
