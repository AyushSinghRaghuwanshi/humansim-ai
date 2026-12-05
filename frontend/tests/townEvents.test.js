import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACT, Society } from '../src/npc/society.js';
import { TownEvents, freeFor, insertSlot } from '../src/npc/townEvents.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const town = (count = 12, seed = 3) => new Society(layout, count, seed, { startMinute: 9 * 60 });

test('insertSlot trims overlapping slots and keeps the plan ordered', () => {
  const plan = [{ start: 8, end: 12, activity: 'work' }, { start: 12, end: 14, activity: 'eat' }, { start: 14, end: 18, activity: 'explore' }];
  const out = insertSlot(plan, { start: 13, end: 15, activity: 'socialise' });
  assert.deepEqual(out.map((s) => [s.start, s.end, s.activity]),
    [[8, 12, 'work'], [12, 13, 'eat'], [13, 15, 'socialise'], [15, 18, 'explore']]);
  assert.equal(freeFor(plan, 9, 10), false);
  assert.equal(freeFor(plan, 13, 15), true);
});

test('a gathering is heard first-hand near the venue, written into keen residents\' plans and logged', () => {
  const world = town();
  world.minute = 10 * 60;
  const events = new TownEvents(world, { kinds: [] });
  const entry = events.startGathering({ soon: true });
  assert.ok(entry, 'a daytime gathering starts');
  const g = events.gatherings[0];
  assert.ok(g.informed.size >= 2, 'organisers and neighbours hear about it');
  for (const id of g.informed.keys()) assert.ok(world.residents[id].memories.some((m) => m.kind === 'gathering' && m.who === g.venue));
  for (const id of g.joined) {
    const slot = world.residents[id].plan.find((s) => s.note === 'community gathering');
    assert.equal(slot.place, g.venue);
    assert.equal(slot.activity, 'socialise');
  }
  assert.match(events.timeline[0].outcome, /heard/);
});

test('news of a gathering spreads to people a knower is socialising with', () => {
  const world = town(4);
  world.minute = 10 * 60;
  const events = new TownEvents(world, { kinds: [] });
  events.startGathering({ soon: true });
  const g = events.gatherings[0];
  const knower = world.residents.find((r) => g.informed.has(r.id));
  const stranger = world.residents.find((r) => !g.informed.has(r.id));
  if (!stranger) return; // everyone already heard first-hand
  Object.assign(stranger, { x: knower.x + 1, z: knower.z, indoors: false, unavailable: false });
  Object.assign(knower, { action: ACT.SOCIALISE, indoors: false, unavailable: false });
  world.map.rebuild(world.residents);
  events.updateGathering(g);
  assert.equal(g.informed.get(stranger.id), 'conversation');
  assert.equal(stranger.memories.find((m) => m.kind === 'gathering').source, knower.id);
});

test('an illness makes someone visibly need help, and help is detected and logged', () => {
  const world = town(6);
  for (const r of world.residents) Object.assign(r, { indoors: false, unavailable: false });
  const events = new TownEvents(world, { kinds: [] });
  events.startIllness();
  const ill = events.illnesses[0];
  const patient = world.residents[ill.resident];
  assert.equal(patient.health, 0.45);
  const helper = world.residents.find((r) => r !== patient);
  Object.assign(helper, { x: patient.x + 1, z: patient.z, heading: -Math.PI / 2 }); // facing the patient
  const row = world.observe()[helper.id];
  assert.equal(row.obs[23], 1, 'need for help nearby is observed');
  helper.action = ACT.HELP;
  events.updateIllness(ill);
  assert.equal(ill.helper, helper.id);
  assert.match(ill.entry.outcome, /helped by/);
  assert.equal(events.incidents()[0].kind, 'welfare check');
});

test('rain rains off outdoor plans and stops; a moved shift redraws one plan', () => {
  const world = town(8);
  world.minute = 9 * 60;
  for (const r of world.residents) r.plan = [{ start: 9, end: 11, activity: 'explore', with: null, place: null, note: '' }];
  const events = new TownEvents(world, { kinds: [] });
  events.startRain();
  assert.ok(events.raining);
  assert.ok(world.residents.every((r) => r.plan[0].activity === 'rest'));
  world.minute += 200;
  events.update();
  assert.equal(events.raining, false);
  const before = world.residents.map((r) => r.shift);
  events.startShift();
  assert.equal(world.residents.filter((r, i) => r.shift !== before[i]).length, 1);
});
