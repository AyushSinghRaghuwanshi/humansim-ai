import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SocialSociety } from '../src/npc/social.js';
import { FamilyLife, attraction, compatible } from '../src/npc/family.js';
import { run } from '../../evaluation/simulate_family.mjs';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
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
