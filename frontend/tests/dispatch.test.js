import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NavGraph } from '../src/nav/navGraph.js';
import { seededRandom } from '../src/world/random.js';
import { WalkingDistances, assign, dispatch, incidentStream, patrolZones, simulateDispatch } from '../src/police/dispatch.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const nav = new NavGraph(layout);
const walking = new WalkingDistances(nav);

test('walking distances match the game\'s A* path lengths', () => {
  const length = (path) => path.slice(1).reduce((sum, id, i) => sum + nav.adj.get(path[i]).find((e) => e.to === id).w, 0);
  for (const [a, b] of [[0, 500], [37, 900], [120, 121]]) {
    assert.ok(Math.abs(walking.distance(a, b) - length(nav.path(a, b))) < 1e-6);
    const route = walking.route(a, b);
    assert.equal(route[0], a);
    assert.equal(route.at(-1), b);
    assert.ok(Math.abs(length(route) - walking.distance(a, b)) < 1e-6);
  }
});

test('exact assignment beats greedy on a case where greedy is wrong', () => {
  // Greedy takes row 0 -> column 0 (cost 1), forcing row 1 -> column 1 (cost 10): total 11.
  // The optimum is 2 + 3 = 5.
  const cost = [[1, 2], [3, 10]];
  const pairs = assign(cost);
  assert.equal(pairs.reduce((s, [i, j]) => s + cost[i][j], 0), 5);
  assert.deepEqual(assign([[4], [1], [3]]), [[1, 0]]);
});

test('zones partition the walking graph, one per officer', () => {
  const zones = patrolZones(nav, 8, seededRandom(1));
  assert.equal(zones.length, 8);
  assert.equal(zones.reduce((s, z) => s + z.nodes.length, 0), nav.nodes.length);
  assert.equal(new Set(zones.flatMap((z) => z.nodes)).size, nav.nodes.length);
});

test('strategies differ only in who is sent: broadcast may send several, the others one each', () => {
  const officers = [0, 5, 10, 400].map((node, id) => ({ id, node, idle: true, zone: id }));
  const node = 3;
  const incident = [{ id: 'a', node, x: nav.nodes[node].x, z: nav.nodes[node].z }];
  assert.ok(dispatch('broadcast', officers, incident, nav, walking).size >= 1);
  assert.equal(dispatch('nearest', officers, incident, nav, walking).size, 1);
  assert.equal(dispatch('coordinated', officers, incident, nav, walking).size, 1);
});

test('the headless benchmark is reproducible and reports every metric', () => {
  const incidents = incidentStream(layout, seededRandom(7), { seconds: 400, every: 40 });
  const run = () => simulateDispatch({ nav, walking, strategy: 'coordinated', officers: 4, incidents, seconds: 400, rand: seededRandom(3) });
  const a = run(), b = run();
  assert.deepEqual(a, b);
  for (const key of ['response_seconds', 'completed_within_deadline', 'redundant_per_incident', 'coverage', 'utilisation']) assert.equal(typeof a[key], 'number');
  assert.equal(a.redundant_per_incident, 0);
});
