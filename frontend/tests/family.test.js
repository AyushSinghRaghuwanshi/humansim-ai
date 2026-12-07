import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SocialSociety } from '../src/npc/social.js';
import { FamilyLife, attraction, compatible } from '../src/npc/family.js';
import { FamilyDecisions, FAMILY_ACT } from '../src/npc/familyDecisions.js';
import { applyChoice, DecisionCatalogue } from '../src/npc/decisionCatalogue.js';
import { RelationshipChoices } from '../src/npc/relationshipChoices.js';
import { ACT } from '../src/npc/society.js';
import { run } from '../../evaluation/simulate_family.mjs';
import { tripTimes } from '../src/traffic/travelTimes.js';
import schema from '../src/npc/familySchema.json' with { type: 'json' };

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL('../../tests/fixtures/family_fixture.json', import.meta.url)));
const town = (count = 40, seed = 7) => {
  const world = new SocialSociety(layout, count, seed, { startMinute: 9 * 60 });
  const family = new FamilyLife(world, { genders: (id) => (id % 2 ? 'm' : 'f') });
  return { world, family };
};

test('orientation decides who can be attracted to whom', () => {
  const f = { gender: 'f', orientation: 'straight' };
  const m = { gender: 'm', orientation: 'straight' };
  const g = { gender: 'f', orientation: 'gay' };
  const b = { gender: 'm', orientation: 'bi' };
  assert.equal(compatible(f, m), true);
  assert.equal(compatible(f, g), false, 'a straight woman and a lesbian are not a match');
  assert.equal(compatible(g, { gender: 'f', orientation: 'bi' }), true);
  assert.equal(compatible(b, m), false, 'a straight man is not attracted to a man');
  const r = { id: 1, age: 30, traits: [0.5, 0.5, 0.5, 0.5] };
  assert.equal(attraction(r, { ...r, id: 2 }, f, g, 3), 0);
});

test('households, family plans and overnight effects agree with Python', () => {
  const { seed, count, minute, initial, later } = fixture;
  const world = new SocialSociety(layout, count, seed, { startMinute: minute });
  const family = new FamilyLife(world, { genders: (id) => (id % 2 ? 'm' : 'f') });
  const couples = [...family.couples.values()];
  const round = (value) => Number(value.toFixed(8));

  assert.deepEqual(family.people.map((p) => [p.gender, p.orientation, p.first, p.surname, p.partner, p.household]), initial.people);
  assert.deepEqual(couples.map((c) => [c.a, c.b, c.status, round(c.since), round(c.satisfaction), round(c.fit)]), initial.couples);
  assert.deepEqual(family.households.map((h) => [h.home, h.members, h.kids, Boolean(h.flatmates)]), initial.households);
  assert.deepEqual(family.children.map((c) => [c.first, c.surname, c.gender, c.age, c.parents, c.household]), initial.children);
  const slots = world.residents.flatMap((r) => r.plan.filter((s) => /^(school run|picking up|family tea|tea with|date night)/.test(s.note))
    .map((s) => [r.id, s.start, s.end, s.place, s.with, s.note]));
  assert.deepEqual(slots, initial.slots);

  for (const r of world.residents) {
    Object.assign(r, { x: 20 * r.id, z: 0, indoors: false, loneliness: 0.5, fatigue: 0.4, stress: 0.3 });
  }
  const [a, b] = [world.residents[couples[0].a], world.residents[couples[0].b]];
  b.x = a.x + 2;
  b.relationships[a.id].conflict = 0.6;
  const parent = family.households.find((h) => h.members.length === 2);
  family.addChild(parent, parent.members, 0, true);
  world.minute += 24;
  family.update();
  assert.deepEqual(couples.map((c) => round(c.satisfaction)), later.satisfaction);
  assert.deepEqual(world.residents.map((r) => round(r.loneliness)), later.loneliness);
  assert.deepEqual(world.residents.map((r) => round(r.fatigue)), later.fatigue);

  const { policy } = fixture;
  world.minute = 15.25 * 60;
  family.lastMinute = world.minute;
  const choices = new FamilyDecisions(world, family);
  const carer = world.residents[policy.parent];
  const partner = world.residents[family.people[carer.id].partner];
  Object.assign(partner, { x: carer.x + 2, z: carer.z });
  assert.deepEqual(choices.features(carer, [partner]).map(round), policy.before);
  choices.assign(carer, FAMILY_ACT.CARE, [partner]);
  assert.equal(carer.goal, policy.destination);
  const node = world.nav.nodes[carer.goal];
  Object.assign(carer, { x: node.x, z: node.z, reached: true });
  world.minute += 4;
  choices.advance();
  assert.equal(choices.pickups.get(policy.child), 0);
  assert.deepEqual(choices.features(carer, []).map(round), policy.after);
  const expanded = new RelationshipChoices(world, family);
  const [first, second] = fixture.birth.partners;
  const expecting = family.coupleOf(first);
  assert.equal(expanded.canPlanChild(expecting), true);
  expanded.choose(world.residents[first], FAMILY_ACT.PLAN_CHILD, [], FAMILY_ACT);
  assert.equal(expecting.expecting ?? null, fixture.birth.first_vote);
  expanded.choose(world.residents[second], FAMILY_ACT.PLAN_CHILD, [], FAMILY_ACT);
  assert.equal(expecting.expecting, fixture.birth.both_vote);

  const senses = world.senses()[carer.id];
  const catalogue = new DecisionCatalogue(world, choices, expanded, carer, senses);
  assert.deepEqual(catalogue.mask, fixture.choice.mask);
  assert.deepEqual(catalogue.features.map(round), fixture.choice.features);
  assert.equal(catalogue.resolve(ACT.EAT), null);
  applyChoice(world, choices, expanded, carer, catalogue.resolve(fixture.choice.meal_action), senses);
  assert.equal(carer.goal, fixture.choice.meal_node);
});

test('British business hours and walk-or-drive estimates match Python', () => {
  const townLayout = JSON.parse(readFileSync(new URL('../public/city/city_layout_uk.json', import.meta.url)));
  const world = new SocialSociety(townLayout, 2, 7);
  assert.ok(townLayout.buildings.some((b) => b.kind === 'pub'));
  assert.ok(!townLayout.props.some((prop) => prop.kind === 'palm'));
  for (const [node, minute, open] of fixture.timetable) {
    world.minute = minute;
    assert.equal(world.scheduledOpen(node), open);
  }
  for (const [direct, toCar, toDoor, speed, estimates] of fixture.travel) {
    assert.deepEqual(tripTimes(direct, toCar, toDoor, speed), estimates);
  }
});

test('hunger, fatigue, energy and health contribute to family reward as in Python', () => {
  const { family, world } = town(2);
  const decisions = new FamilyDecisions(world, family);
  const resident = world.residents[0];
  for (const { changes, reward } of fixture.needs_reward) {
    Object.assign(resident, { hunger: 0.5, fatigue: 0.5, energy: 0.5, health: 0.5 });
    const before = decisions.needs();
    for (const [field, delta] of Object.entries(changes)) resident[field] += delta;
    assert.deepEqual(decisions.needsReward(before).map((value) => Number(value.toFixed(8))), reward);
  }
});

test('a child below full wellbeing costs each decision with a level charge, as in Python', () => {
  const { family, world } = town(20);
  const decisions = new FamilyDecisions(world, family);
  const parent = world.residents.find((r) => family.kidsOf(r.id).length);
  for (const child of family.kidsOf(parent.id)) child.wellbeing = 0.5;
  const before = decisions.needs();
  const saved = schema.needs_reward.child_level;
  try {
    schema.needs_reward.child_level = 0;
    const plain = decisions.needsReward(before)[parent.id];
    schema.needs_reward.child_level = 0.02;
    const charged = decisions.needsReward(before)[parent.id];
    assert.ok(Math.abs(charged - plain - 0.02 * (0.5 - 1)) < 1e-12);
  } finally {
    schema.needs_reward.child_level = saved;
  }
});

test('a child left waiting at school after pickup time gets upset faster than one at home, as in Python', () => {
  const { family, world } = town(2);
  const decisions = new FamilyDecisions(world, family);
  world.minute = 2 * 1440 + 16 * 60;
  const child = { id: 999, age: 7 };
  assert.equal(decisions.careRate(child, false, true), -0.004);
  world.minute = 2 * 1440 + 12 * 60;
  assert.equal(decisions.careRate(child, false, true), 0);
});

test('a child waits at school until collected only with the option, as in Python', () => {
  for (const collect of [false, true]) {
    const { family, world } = town(2);
    const decisions = new FamilyDecisions(world, family);
    decisions.collectChildren = collect;
    const child = { id: 999, age: 7 };
    world.minute = 2 * 1440 + 20 * 60;
    assert.equal(decisions.pickupDue(child), collect);
    if (collect) assert.equal(decisions.careRate(child, false, true), -0.004, 'still upset at 20:00');
    decisions.pickups.set(child.id, decisions.day);
    assert.equal(decisions.pickupDue(child), false, 'a collected child is home');
  }
});

test('households: partners who live together share a home, names follow gender, couples are compatible', () => {
  const { world, family } = town();
  assert.ok(family.couples.size > 0);
  for (const c of family.couples.values()) {
    assert.ok(compatible(family.people[c.a], family.people[c.b]));
    if (c.status !== 'dating') assert.equal(world.residents[c.a].home, world.residents[c.b].home);
    assert.equal(family.people[c.a].partner, c.b);
  }
  for (const h of family.households) for (const id of h.members) assert.equal(world.residents[id].home, h.home);
  for (const child of family.children) assert.ok(family.households[child.household].kids.includes(child.id));
  assert.match(family.name(0), /^\S+ \S+/);
});

test('a moved-in couple splitting up leaves one of them in a different home', () => {
  const { world, family } = town();
  const c = [...family.couples.values()].find((x) => x.status !== 'dating');
  family.breakUp(c, 'test');
  assert.equal(family.people[c.a].partner, null);
  assert.notEqual(world.residents[c.a].home, world.residents[c.b].home);
  assert.match(family.timeline[0].text, /split up/);
});

test('an affair is discovered when the partner sees the lovers together', () => {
  const { world, family } = town();
  const c = [...family.couples.values()].find((x) => x.status !== 'dating');
  const lover = world.residents.find((r) => r.id !== c.a && r.id !== c.b);
  family.affairs.push({ id: 0, cheat: c.a, lover: lover.id, partner: c.b, since: world.minute, state: 'secret', knownBy: [] });
  const [x, y, p] = [world.residents[c.a], lover, world.residents[c.b]];
  for (const r of world.residents) Object.assign(r, { x: 400, z: 400, indoors: true });
  Object.assign(x, { x: 0, z: 0, indoors: false, unavailable: false });
  Object.assign(y, { x: 1, z: 0, indoors: false, unavailable: false });
  Object.assign(p, { x: 0, z: 6, heading: Math.PI, indoors: false, unavailable: false });
  world.map.rebuild(world.residents.filter((r) => !r.indoors));
  family.watchAffairs();
  assert.equal(family.affairs[0].state, 'ended');
  assert.ok(family.timeline.some((e) => e.kind === 'found out'));
});

test('family plans: households with children get school runs and family tea', () => {
  const { world, family } = town(60);
  const h = family.households.find((x) => x.kids.some((k) => family.children[k].age >= 4 && family.children[k].age <= 11));
  assert.ok(h, 'some household has a school-age child');
  const slots = h.members.flatMap((id) => world.residents[id].plan ?? []);
  assert.ok(slots.some((s) => /school run|picking up/.test(s.note ?? '')));
});

test('saves round-trip', () => {
  const { world, family } = town();
  const copy = new FamilyLife(world, { genders: () => 'f' });
  assert.equal(copy.load(JSON.parse(JSON.stringify(family))), true);
  assert.equal(copy.couples.size, family.couples.size);
  assert.equal(copy.name(3), family.name(3));
  assert.equal(copy.load({ version: 9 }), false);
});

test('over several days couples form, change and sometimes end; nothing runs away', () => {
  const result = run(42, { days: 4, residents: 40 });
  assert.ok(result.end.couples > 0 && result.end.couples <= 20);
  assert.ok(Object.values(result.events).reduce((a, b) => a + b, 0) > 0, 'something happens');
});
