import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CommunityCatalogue, Meetups, ACTIONS8, OBSERVATIONS8 } from '../src/npc/community.js';
import { FamilyLife } from '../src/npc/family.js';
import { FamilyDecisions } from '../src/npc/familyDecisions.js';
import { RelationshipChoices } from '../src/npc/relationshipChoices.js';
import { SocialSociety } from '../src/npc/social.js';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url)));

test('invitation outcomes, candidate features and closing match Python', () => {
  const layout = read('../public/city/city_layout_uk.json');
  const expected = read('../../tests/fixtures/community_fixture.json');
  const world = new SocialSociety(layout, 2, 7, { startMinute: 952, plans: null, closures: false });
  world.explicitChoices = true;
  world.enforceBusinessHours = true;
  const family = new FamilyLife(world, { automaticPlans: false, genders: (id) => id % 2 ? 'm' : 'f' });
  const decisions = new FamilyDecisions(world, family);
  const relationships = new RelationshipChoices(world, family);
  const meetups = new Meetups(world, decisions);
  const [host, guest] = world.residents;
  const node = world.nav.nodes[expected.venue];
  for (const resident of [host, guest]) Object.assign(resident, { x: node.x, z: node.z, indoors: false, loneliness: 0.5 });
  world.relationship(host, guest.id, 0.5);
  world.remember(host, 'met', guest.id, guest.x, guest.z, 0.62);
  const catalogueFor = (resident, other) =>
    new CommunityCatalogue(world, decisions, relationships, resident, { nearby: [other], event: null }, meetups);
  const round = (value) => Number(value.toFixed(8));
  const initial = catalogueFor(host, guest);
  const invite = initial.resolve(expected.invite);
  assert.equal(invite.option.node, expected.venue);
  assert.deepEqual(initial.mask, expected.host_mask);
  assert.deepEqual(initial.features.map(round), expected.host_features);
  assert.equal(ACTIONS8.length, expected.action_size);
  assert.equal(OBSERVATIONS8.length, expected.observation_size);
  meetups.choose(host, invite.intent, invite.option);

  const offered = catalogueFor(guest, host);
  assert.equal(meetups.membership.has(guest.id), false);
  assert.deepEqual(offered.mask, expected.guest_mask);
  assert.deepEqual(offered.features.map(round), expected.guest_features);
  const decline = offered.resolve(expected.decline);
  meetups.choose(guest, decline.intent, decline.option);
  assert.equal(catalogueFor(guest, host).resolve(expected.join), null);
  meetups.choose(host, invite.intent, invite.option);
  const join = offered.resolve(expected.join);
  meetups.choose(guest, join.intent, join.option);
  meetups.advance(4);
  assert.deepEqual(world.residents.map((r) => round(r.loneliness)), expected.together);
  assert.ok(world.residents.every((r) => r.indoors));

  for (let i = 0; i < 2; i++) {
    world.advance(4);
    meetups.advance(4);
  }
  assert.equal(world.minute, expected.closed_at);
  assert.equal(meetups.groups.size, 0);
  assert.ok(world.residents.every((r) => !r.indoors && r.goal === expected.venue));

  // The player asks the guest to walk along; the guest accepts and is eased while walking.
  meetups.player.invite(guest);
  const asked = catalogueFor(guest, host);
  assert.deepEqual(asked.mask.slice(-2), expected.asked_mask);
  assert.deepEqual(asked.features.slice(-2), expected.asked_features);
  assert.equal(asked.resolve(expected.accept).intent, 'Walk with the player');
  guest.loneliness = 0.5;
  meetups.player.choose(guest, true);
  meetups.player.advance(4);
  assert.equal(guest.goal, expected.walk_goal);
  assert.equal(round(guest.loneliness), expected.walk_loneliness);
  const walking = catalogueFor(guest, host);
  assert.deepEqual(walking.features.slice(-2).map(round), expected.walking_features);
  assert.ok(walking.mask[0] && !walking.mask.slice(1, expected.accept).some(Boolean));
});
