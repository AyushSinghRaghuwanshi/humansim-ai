import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seededRandom } from '../src/world/random.js';
import { ACT } from '../src/npc/society.js';
import { CHECK_ON, OBSERVATIONS4, SocialSociety } from '../src/npc/social.js';
import { DILEMMAS, appraise, choose } from '../src/npc/morality.js';
import { ResidentPolicy } from '../src/npc/residentPolicy.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL('../../tests/fixtures/social_fixture.json', import.meta.url)));
const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

function scripted() {
  const w = new SocialSociety(layout, fixture.count, fixture.seed, { startMinute: fixture.minute });
  for (const row of fixture.residents) {
    const r = w.residents[row.id];
    Object.assign(r, { x: row.x, z: row.z, heading: row.heading, health: row.health, hunger: row.hunger, fatigue: row.fatigue,
      energy: row.energy, loneliness: row.loneliness, action: row.action, goal: row.goal, reached: row.reached, indoors: row.indoors });
    r.relationships = Object.fromEntries(Object.entries(row.relationships).map(([k, e]) => [k, { ...e }]));
    r.memories = row.memories.map((m) => ({ ...m, source: m.source ?? undefined }));
  }
  fixture.minds.forEach((m, i) => {
    const mind = w.minds[i];
    Object.assign(mind, { guilt: m.guilt, gratitude: m.gratitude, satisfaction: m.satisfaction, ill: m.ill });
    mind.ties = Object.fromEntries(Object.entries(m.ties).map(([k, t]) => [k, { ...w.tie(mind, Number(k)), ...t }]));
    mind.beliefs = Object.fromEntries(Object.entries(m.beliefs).map(([k, b]) => [k, { knowsClosed: {}, usualFood: null, unwellSource: null, ...b }]));
    mind.commitments = m.commitments.map((c) => ({ ...c }));
  });
  return w;
}

test('moral profiles and ambitions match the Python simulator', () => {
  const w = new SocialSociety(layout, fixture.count, fixture.seed, { startMinute: fixture.minute });
  w.minds.forEach((mind, i) => {
    for (const [k, v] of Object.entries(fixture.profiles[i])) assert.ok(close(mind.profile[k], v), `resident ${i} ${k}`);
    assert.equal(mind.ambition, fixture.ambitions[i]);
  });
});

test('moral choices, probabilities and feelings match the Python model', () => {
  const w = new SocialSociety(layout, fixture.count, fixture.seed, { startMinute: fixture.minute });
  const rand = seededRandom(99);
  for (const c of fixture.choices) {
    const { option, probs } = choose(w.minds[c.resident].profile, DILEMMAS[c.dilemma](...c.args), rand);
    assert.equal(option.name, c.choice, c.dilemma);
    probs.forEach((p, i) => assert.ok(close(p, c.probabilities[i]), `${c.dilemma} p${i}`));
    assert.deepEqual(appraise(w.minds[c.resident].profile, option), c.feelings);
  }
});

test('the 16 round 8 inputs match the Python simulator on a scripted scene', () => {
  const w = scripted();
  const rows = w.observe();
  assert.equal(rows[0].obs.length, OBSERVATIONS4.length);
  assert.equal(OBSERVATIONS4.length, 82);
  fixture.expected.forEach((expected, i) => {
    const got = rows[i].obs.slice(-16);
    expected.forEach((value, j) => assert.ok(close(got[j], value), `resident ${i} input ${OBSERVATIONS4[66 + j]}: ${got[j]} vs ${value}`));
  });
});

test('a warning changes what the listener remembers, and the speaker remembers telling them', () => {
  const w = scripted();
  const rows = w.observe();
  const [speaker, listener] = w.residents;
  assert.equal(w.targets.get(0).inform, listener);
  w.assign(speaker, ACT.INFORM, rows[0].senses);
  w.interact(4);
  assert.ok(listener.memories.some((m) => m.kind === 'closure report' && m.source === speaker.id));
  assert.ok(Object.keys(w.minds[0].beliefs[1].knowsClosed).length === 1);
  assert.equal(w.minds[1].messages[0].kind, 'warn');
});

test('help restores health, earns gratitude, and is not given to someone who is well', () => {
  const w = scripted();
  const rows = w.observe();
  const helper = w.residents[1];
  const ill = w.residents[2];
  helper.x = ill.x + 1; helper.z = ill.z;
  const before = ill.health;
  w.assign(helper, ACT.HELP, rows[1].senses);
  w.interact(4);
  assert.ok(ill.health > before);
  assert.ok(w.minds[2].ties[1].gratitude > 0);
  ill.health = 0.9;
  w.minds[2].ill = false;
  const after = ill.health;
  w.interact(4);
  assert.equal(ill.health, after);
});

test('Check on needs a belief: a perception-only resident has no target', () => {
  const w = scripted();
  w.observe();
  assert.ok(w.targets.get(0).check);
  const blind = scripted();
  blind.beliefsOn = false;
  blind.observe();
  assert.equal(blind.targets.get(0).check, null);
  const rows = blind.observe();
  const goal = blind.residents[0].goal;
  blind.assign(blind.residents[0], CHECK_ON, rows[0].senses);
  assert.equal(blind.residents[0].goal, goal);
});

test('schema 4 actors load; schema 3 actors still load on a prefix', () => {
  const layer = (out, inp) => ({ weights: Array.from({ length: out }, () => Array(inp).fill(0)), bias: Array(out).fill(0) });
  const actor = (features, actions, version, revision) => ({ version, reward_revision: revision, steps: 1, mask: [], features, actions,
    layers: [{ ...layer(4, features.length), activation: 'tanh' }, { ...layer(actions.length, 4), activation: 'linear' }] });
  const names = ['Continue', 'Eat', 'Rest', 'Work', 'Go home', 'Socialise', 'Explore', 'Help', 'Seek help', 'Avoid', 'Investigate',
    'Shop', 'Eat elsewhere', 'Inform'];
  const v4 = new ResidentPolicy(actor(OBSERVATIONS4, [...names, 'Check on'], 4, 10));
  assert.equal(v4.inputs, 82);
  assert.equal(v4.batch([Array(82).fill(0.5)])[0].length, 15);
  const v3 = new ResidentPolicy(actor(OBSERVATIONS4.slice(0, 66), names, 3, 9));
  assert.equal(v3.batch([Array(82).fill(0.5)])[0].length, 14);
});

test('social events: lost property is decided by the finder, and hosted get-togethers come from residents', async () => {
  const { SocialEvents } = await import('../src/npc/socialEvents.js');
  const w = new SocialSociety(layout, 16, 7, { startMinute: 9 * 60 });
  const events = new SocialEvents(w, { kinds: [] });
  const entry = events.trigger('lost property');
  assert.ok(entry && entry.kind === 'lost property');
  const item = events.items[0];
  const finder = w.residents.find((r) => r.id !== item.owner);
  Object.assign(finder, { x: item.x + 1, z: item.z, indoors: false, unavailable: false });
  w.map.rebuild(w.residents.filter((r) => !r.indoors));
  events.maybeFound(item);
  assert.ok(item.choice != null);
  assert.ok(item.choice === 'leave it' ? item.state === 'lost' && item.passedBy.has(finder.id) : ['carried', 'at police', 'kept'].includes(item.state));
  assert.equal(item.probabilities.length, 4);
  assert.ok(Math.abs(item.probabilities.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  // A resident with friends can organise a get-together; nobody without friends can.
  assert.equal(events.maybeHost(true), null);
  const [a, b] = w.residents;
  a.relationships[b.id] = { familiarity: 0.6, friendship: 0.6, trust: 0.6, conflict: 0, encounters: 5, at: w.minute };
  const hosted = events.maybeHost(true);
  assert.ok(hosted && hosted.label.startsWith('resident-initiated'));
});
