import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SocialSociety } from '../src/npc/social.js';
import { FamilyLife } from '../src/npc/family.js';
import { Conversations, ConversationModel, buildConversationPrompt, conversationFacts, validateConversation } from '../src/npc/conversations.js';
import { pickVoice } from '../src/npc/dialogue.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const setup = () => {
  const world = new SocialSociety(layout, 30, 7, { startMinute: 10 * 60 });
  const family = new FamilyLife(world, { genders: (id) => (id % 2 ? 'm' : 'f') });
  return { world, family };
};

test('conversation facts are things the speaker knows: their own family news, closures they remember', () => {
  const { world, family } = setup();
  const c = [...family.couples.values()][0];
  family.setStatus(c, 'engaged');
  const [a, b] = [world.residents[c.a], world.residents.find((r) => r.id !== c.a && r.id !== c.b)];
  const food = world.groups.food[0];
  world.remember(a, 'closed', food.id, food.x, food.z, 1);
  const facts = conversationFacts(world, family, a, b);
  assert.ok(facts.some((f) => f.kind === 'news' && f.news === 'engaged'));
  assert.ok(facts.some((f) => f.kind === 'closure'));
  const stranger = world.residents.find((r) => r.id !== c.a && r.id !== c.b && r.id !== b.id);
  assert.ok(!conversationFacts(world, family, stranger, b).some((f) => f.news === 'engaged'), 'others cannot announce it');
});

test('the validator keeps grounded replies and rejects dropped facts, invented people and bad structure', () => {
  const ctx = { A: { first: 'Amelia' }, B: { first: 'Oliver' }, facts: [{ id: 'closure-0', kind: 'closure', keyword: 'Coral Bean Café', text: 'Coral Bean Café is shut' }] };
  const ok = { topic: 'closure-0', tone: 'warm', lines: [{ speaker: 'A', text: "Don't go to Coral Bean Café, it's shut." }, { speaker: 'B', text: 'Cheers, Amelia.' }] };
  assert.deepEqual(validateConversation(JSON.stringify(ok), ctx, ['Amelia', 'Oliver', 'Priya'])?.topic, 'closure-0');
  const dropped = { ...ok, lines: [{ speaker: 'A', text: 'Lovely day.' }, { speaker: 'B', text: 'Isn\'t it.' }] };
  assert.equal(validateConversation(dropped, ctx, []), null);
  const invented = { ...ok, lines: [...ok.lines, { speaker: 'A', text: 'Priya told me.' }] };
  assert.equal(validateConversation(invented, ctx, ['Amelia', 'Oliver', 'Priya']), null);
  assert.equal(validateConversation({ ...ok, topic: 'news-9' }, ctx, []), null, 'unknown topic id');
  assert.equal(validateConversation({ ...ok, lines: [ok.lines[0], ok.lines[0]] }, ctx, []), null, 'speakers must alternate');
  assert.equal(validateConversation('not json', ctx, []), null);
  assert.match(buildConversationPrompt({ ...ctx, A: { name: 'Amelia Smith', age: 30, occupation: 'Designer', manner: 'chatty' }, B: { name: 'Oliver Jones', age: 31, occupation: 'Technician', manner: 'quiet' }, bond: 'neighbours' }), /\[closure-0\]/);
});

test('a template conversation is grounded, applies its effects once and is remembered', () => {
  const { world, family } = setup();
  const [a, b] = world.residents;
  const food = world.groups.food[0];
  world.remember(a, 'closed', food.id, food.x, food.z, 1);
  const talks = new Conversations({ world, family, rand: () => 0.3 });
  const convo = talks.start(a, b);
  assert.ok(convo.lines.length >= 2);
  const fact = convo.ctx.facts.find((f) => f.id === convo.topic);
  if (fact) assert.ok(convo.lines.some((l) => l.text.includes(fact.keyword)));
  assert.equal(talks.recentFor(b.id)[0], convo);
  assert.ok(b.relationships[a.id], 'they now know each other');
});

test('a model reply that passes the validator replaces the template lines; failures fall back quietly', async () => {
  const { world, family } = setup();
  const [a, b] = world.residents;
  const reply = (body) => async () => ({ ok: true, json: async () => ({ response: JSON.stringify(body) }) });
  const good = { topic: 'small talk', tone: 'warm', lines: [{ speaker: 'A', text: 'Alright?' }, { speaker: 'B', text: 'Not bad, ta.' }] };
  const talks = new Conversations({ world, family, model: new ConversationModel({ fetcher: reply(good) }) });
  const convo = await new Promise((resolve) => { talks.start(a, b, { useModel: true, onLine: (c) => resolve(c) }); });
  assert.match(convo.by, /local LLM/);
  assert.equal(convo.lines[1].text, 'Not bad, ta.');
  const broken = new ConversationModel({ fetcher: async () => { throw new Error('offline'); } });
  assert.equal(await broken.converse({ A: a, B: b, facts: [], bond: 'x' }, []), null);
  assert.equal(broken.stats.failed, 1);
});

test('voices: British, matching the speaker where the system has one', () => {
  const voices = [{ name: 'Microsoft David', lang: 'en-US' }, { name: 'Microsoft Hazel', lang: 'en-GB' }, { name: 'Microsoft George', lang: 'en-GB' }, { name: 'Microsoft Zira', lang: 'en-US' }];
  assert.equal(pickVoice(voices, 'f').name, 'Microsoft Hazel');
  assert.equal(pickVoice(voices, 'm').name, 'Microsoft George');
  assert.equal(pickVoice([{ name: 'Microsoft Zira', lang: 'en-US' }], 'f').name, 'Microsoft Zira');
  assert.equal(pickVoice([], 'f'), null);
});

test('residents who came to the same meetup strike up a conversation; strangers who merely stand close do not', () => {
  const { world, family } = setup();
  world.explicitChoices = true; // models that choose whom to socialise with
  const [a, b] = world.residents;
  for (const r of world.residents) r.indoors = true;
  for (const r of [a, b]) Object.assign(r, { indoors: false, unavailable: false, action: 5, reached: true, x: 10, z: 10 });
  b.x = 11;
  const focus = { x: 10, z: 10 };
  const apart = new Conversations({ world, family, rand: () => 0.3 });
  apart.update(1, focus);
  assert.equal(apart.recent.length, 0, 'no mutual choice and no meetup: no conversation');
  const together = new Conversations({ world, family, rand: () => 0.3, together: (x, y) => [x.id, y.id].includes(a.id) && [x.id, y.id].includes(b.id) });
  together.update(1, focus);
  assert.equal(together.recent.length, 1);
  assert.deepEqual([together.recent[0].a, together.recent[0].b].sort(), [a.id, b.id].sort());
});
