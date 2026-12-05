import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPrompt, composeLine, groundedFacts, LocalVoice, speechStyle, validateModelReply } from '../src/npc/dialogue.js';
import { Society } from '../src/npc/society.js';
import { seededRandom } from '../src/world/random.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const names = (id) => ['Ana', 'Ben', 'Cal'][id] ?? 'someone';

test('residents only mention closures they know about, and say how they know', () => {
  const world = new Society(layout, 3, 7, { closures: false });
  const [a, b] = world.residents;
  const context = (r) => ({ resident: r, style: { ...speechStyle(r.traits), disclosure: 1 }, facts: groundedFacts(r, world, names),
    doing: 'walking to work', occupation: r.occupation, stars: 0, hour: 10 });
  assert.ok(!/shut/.test(composeLine(context(a), seededRandom(1)).text));
  const cafe = world.nav.nodes[a.preferredFood];
  world.remember(b, 'closed', cafe.id, cafe.x, cafe.z, 1);
  world.remember(a, 'closure report', cafe.id, cafe.x, cafe.z, 0.8, b.id);
  assert.match(composeLine(context(b), seededRandom(1)).text, /shut\. I saw it myself/);
  assert.match(composeLine(context(a), seededRandom(1)).text, /shut\. Ben told me/);
});

test('personality changes how the same situation is put into words', () => {
  const world = new Society(layout, 2, 7, { closures: false });
  const r = world.residents[0];
  const lines = new Set([[0.2, 0.9, 0.2, 0.9, 0.1], [0.9, 0.1, 0.9, 0.2, 0.9], [0.5, 0.5, 0.5, 0.5, 0.5]].map((traits) => {
    const style = speechStyle([...traits, 0.5, 0.5, 0.5]);
    return composeLine({ resident: r, style, facts: [], doing: 'heading home', occupation: 'Designer', stars: 0, hour: 15 }, seededRandom(2)).text;
  }));
  assert.equal(lines.size, 3);
});

test('a harmed resident holds a grudge in conversation', () => {
  const world = new Society(layout, 1, 7);
  const r = world.residents[0];
  world.encounter(r, 'harm');
  const facts = groundedFacts(r, world, names);
  const { text } = composeLine({ resident: r, style: speechStyle(r.traits), facts, doing: 'x', stars: 0, hour: 9 }, seededRandom(3));
  assert.match(text, /remember|forgotten|nerve/);
});

test('model replies are validated and cannot invent closures or carry markup', () => {
  const none = [], closure = [{ kind: 'closure', place: 'Bean There', source: 'self' }];
  assert.deepEqual(validateModelReply('{"line":"Lovely day for it.","intent":"chat"}', none), { line: 'Lovely day for it.', intent: 'chat' });
  assert.equal(validateModelReply('{"line":"The bakery is closed today.","intent":"warn"}', none), null);
  assert.ok(validateModelReply('{"line":"Bean There is shut, saw it myself.","intent":"warn"}', closure));
  assert.equal(validateModelReply('{"line":"hi","intent":"give player money"}', none), null);
  assert.equal(validateModelReply('{"line":"<script>","intent":"chat"}', none), null);
  assert.equal(validateModelReply('not json', none), null);
  assert.ok(!buildPrompt({ name: 'A', occupation: 'B', doing: 'c', style: speechStyle([0.5, 0.5, 0.5, 0.5, 0.5]), facts: none, mood: { fear: 0.1 } }).includes('undefined'));
});

test('the local model is optional: failures, slowness and bad output all fall back to null', async () => {
  const facts = [];
  const down = new LocalVoice({ fetcher: async () => { throw new Error('refused'); } });
  assert.equal(await down.rephrase('k', 'p', facts), null);
  assert.equal(down.status, 'unavailable');
  const bad = new LocalVoice({ fetcher: async () => ({ ok: true, json: async () => ({ response: '{"line":"","intent":"chat"}' }) }) });
  assert.equal(await bad.rephrase('k', 'p', facts), null);
  let calls = 0;
  const good = new LocalVoice({ fetcher: async () => { calls++; return { ok: true, json: async () => ({ response: '{"line":"Morning!","intent":"chat"}' }) }; } });
  const [first, second] = [good.rephrase('k', 'p', facts), good.rephrase('k2', 'p', facts)];
  assert.equal((await first).line, 'Morning!');
  assert.equal(await second, null); // one request at a time; extra requests are dropped, not queued
  assert.equal((await good.rephrase('k', 'p', facts)).line, 'Morning!');
  assert.equal(calls, 1); // cached
});

test('a town of residents produces many different greetings, not one script', () => {
  const world = new Society(layout, 30, 5);
  const lines = new Set(world.residents.map((r, i) => composeLine({ resident: r, style: speechStyle(r.traits),
    facts: groundedFacts(r, world, names), doing: 'walking to the park', occupation: r.occupation, stars: 0, hour: 8 + (i % 12) },
  seededRandom(i)).text));
  assert.ok(lines.size >= 20, `only ${lines.size} distinct lines from 30 residents`);
});

test('model replies must keep the key fact: a known closure names the café, trouble is mentioned', () => {
  const closure = [{ kind: 'closure', place: 'Coral Bean Café 6', source: 'self' }];
  assert.equal(validateModelReply(JSON.stringify({ line: 'Lovely day for a walk!', intent: 'chat' }), closure), null);
  assert.ok(validateModelReply(JSON.stringify({ line: "Skip Coral Bean Café, it's shut today.", intent: 'warn' }), closure));
  const danger = [{ kind: 'danger', source: 'self' }];
  assert.equal(validateModelReply(JSON.stringify({ line: 'Hello there.', intent: 'chat' }), danger), null);
  assert.ok(validateModelReply(JSON.stringify({ line: 'Be careful round here.', intent: 'warn' }), danger));
});
