import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Society, OBSERVATIONS } from '../src/npc/society.js';
import { LlmPlanner, nameFor, reconcile, validatePlan, usablePlan, planPrompt } from '../src/npc/plans.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL('../../tests/fixtures/plans_seed2026.json', import.meta.url)));

test('procedural plans match the Python simulator exactly', () => {
  const world = new Society(layout, 12, 2026, { startMinute: 360 });
  for (const r of world.residents) assert.deepEqual(r.plan, fixture[r.id]);
  const obs = world.observe();
  assert.equal(obs[0].obs.length, OBSERVATIONS.length);
  assert.equal(OBSERVATIONS.length, 66);
});

test('the validator keeps grounded content and counts what it drops', () => {
  const raw = JSON.stringify({ plan: [
    { start: '07:00', end: '08:00', activity: 'eat' },
    { start: '08:00', end: '11:00', activity: 'work' },
    { start: '11:00', end: '12:00', activity: 'socialize', with: nameFor(4).split(' ')[0] },
    { start: '12:00', end: '13:00', activity: 'socialise', with: 'Gandalf the Grey' },
    { start: '13:00', end: '14:00', activity: 'skydive' },
  ] });
  const { plan, counts } = validatePlan(raw, [4], 77);
  assert.deepEqual(plan.map((s) => s.activity), ['eat', 'work', 'socialise', 'socialise']);
  assert.equal(plan[2].with, 4);
  assert.equal(plan[3].with, null);
  assert.equal(counts.unknown_person, 1);
  assert.equal(counts.bad_activity, 1);
  assert.ok(usablePlan(plan, 8));
  assert.equal(validatePlan('{oops', [], null).counts.not_json, 1);
});

test('reconcile turns an invitation into a meetup in the free time', () => {
  const plans = new Map([[0, [{ start: 18, end: 19, activity: 'socialise', with: 1, place: 5, note: '' }]],
    [1, [{ start: 17.5, end: 20, activity: 'rest', with: null, place: null, note: '' }]]]);
  reconcile(plans);
  assert.deepEqual(plans.get(1).map((s) => [s.start, s.activity, s.with]), [[17.5, 'rest', null], [18, 'socialise', 0], [19, 'rest', null]]);
});

test('the LLM planner falls back when the model is missing or its plan is unusable', async () => {
  const r = new Society(layout, 4, 7).residents[0];
  const places = { food: 'Harbour Café', park: 'Linden Park' };
  assert.match(planPrompt(r, [1, 2], places), new RegExp(nameFor(1)));
  const down = new LlmPlanner({ fetcher: async () => { throw new Error('offline'); } });
  assert.equal(await down.plan(r, [1], places, 3), null);
  assert.equal(down.stats.failed, 1);
  const lazy = new LlmPlanner({ fetcher: async () => ({ ok: true, json: async () => ({ response: '{"plan":[{"start":"06:00","end":"24:00","activity":"rest"}]}' }) }) });
  assert.equal(await lazy.plan(r, [1], places, 3), null, 'no work booked: rejected');
  assert.equal(lazy.stats.fallback, 1);
  const good = JSON.stringify({ plan: [
    { start: '06:00', end: '07:00', activity: 'home' }, { start: '07:00', end: '07:30', activity: 'eat' },
    { start: `${String(Math.ceil(r.shift)).padStart(2, '0')}:00`, end: `${String(Math.ceil(r.shift) + 3).padStart(2, '0')}:00`, activity: 'work' },
    { start: '18:00', end: '19:00', activity: 'socialise', with: nameFor(1) }] });
  const ok = new LlmPlanner({ fetcher: async () => ({ ok: true, json: async () => ({ response: good }) }) });
  const plan = await ok.plan(r, [1], places, 3);
  assert.equal(plan.length, 4);
  assert.equal(plan[3].with, 1);
});

test('the default fetcher calls fetch unbound, as browsers require', async () => {
  const real = globalThis.fetch;
  // Browsers throw "Illegal invocation" when fetch is called as a method of another object.
  globalThis.fetch = function strictFetch() {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return Promise.resolve({ ok: false, status: 503 });
  };
  try {
    const planner = new LlmPlanner();
    const r = new Society(layout, 4, 7).residents[0];
    await planner.plan(r, [1], { food: 'a', park: 'b' }, 3);
    assert.equal(planner.stats.failed, 1); // a 503 counts as failed, but it got that far
    const { LocalVoice } = await import('../src/npc/dialogue.js');
    assert.doesNotThrow(() => new LocalVoice().fetcher('http://x'));
  } finally {
    globalThis.fetch = real;
  }
});
