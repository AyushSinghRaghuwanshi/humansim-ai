import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NavGraph } from '../src/nav/navGraph.js';
import { SocialSociety } from '../src/npc/social.js';
import { isOpen, minutesToClose, openingHours } from '../src/world/openingHours.js';

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url)));

test('Coventry uses the imported graph and business timetables', () => {
  const layout = read('../public/city/city_layout_coventry.json');
  const graph = new NavGraph(layout);
  const world = new SocialSociety(layout, 8, 7);
  const food = layout.destinations.find((place) => place.kind === 'food');
  assert.equal(layout.source.provider, 'OpenStreetMap');
  assert.equal(world.observe().length, 8);
  assert.equal(graph.path(world.residents[0].home, food.node).at(-1), food.node);
  assert.ok(layout.roads.every((road) => road.path.length >= 2));
});

test('imported split-shift and overnight hours match Python', () => {
  const fixture = read('../../tests/fixtures/coventry_hours.json');
  const hours = openingHours({ opening_hours: fixture.week });
  for (const [minute, expectedOpen, expectedRemaining] of fixture.checks) {
    assert.equal(isOpen(hours, minute), expectedOpen);
    assert.equal(minutesToClose(hours, minute), expectedRemaining);
  }
});
