import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FamilyLife } from '../src/npc/family.js';
import { applyFeeling, checkChatLine, PlayerChat } from '../src/npc/playerChat.js';
import { sentences } from '../src/npc/naturalVoice.js';
import { SocialSociety } from '../src/npc/social.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout_uk.json', import.meta.url)));
const replies = (...bodies) => {
  let i = 0;
  const fetcher = async () => {
    const body = bodies[Math.min(i++, bodies.length - 1)];
    return { ok: true, json: async () => ({ response: typeof body === 'string' ? body : JSON.stringify(body) }) };
  };
  fetcher.calls = () => i;
  return fetcher;
};
const setup = (fetcher) => {
  const world = new SocialSociety(layout, 8, 19);
  const family = new FamilyLife(world);
  return { world, family, resident: world.residents[0], chat: new PlayerChat({ world, family, fetcher, storage: null }) };
};
const where = { doing: 'walking to work', hour: 9, raining: false };

test('a resident answers in their own words, remembers the exchange, and it moves how they feel about you', async () => {
  const { resident, chat } = setup(replies({ line: "Go on then, why not. What's your name?", fact: null, feeling: 'warmer' }));
  const before = resident.relationships.player?.friendship ?? 0;
  const reply = await chat.reply(resident, 'Will you be my friend?', where);
  assert.equal(reply.line, "Go on then, why not. What's your name?");
  assert.ok(resident.relationships.player.friendship > before);
  assert.deepEqual(chat.history(resident.id).map((t) => t.from), ['player', 'resident']);
});

test('assistant talk, echoes, broken JSON and changed facts are retried, then reported', async () => {
  const echo = setup(replies({ line: 'Will you be my friend?', fact: null, feeling: 'same' }, 'not json'));
  assert.equal(await echo.chat.reply(echo.resident, 'Will you be my friend?', where), null);
  assert.equal(echo.chat.status, 'rejected output');
  const assistant = setup(replies({ line: 'How can I assist you today?', fact: null, feeling: 'same' }, { line: "Alright? Can't stop, I'm late.", fact: null, feeling: 'same' }));
  assert.equal((await assistant.chat.reply(assistant.resident, null, where)).line, "Alright? Can't stop, I'm late.");
  const named = setup();
  const nameFact = `name-0`;
  assert.match(checkChatLine("I'm somebody else.", { names: new Set(), allowed: new Set(), fact: { keys: [named.family.first(0)], negative: false, id: nameFact } }), /changed the fact/);
  assert.match(checkChatLine('Warmer! Nice to meet you.', { names: new Set(), allowed: new Set() }), /feeling out loud/);
  assert.match(checkChatLine('Lovely 😊', { names: new Set(), allowed: new Set() }), /emojis/);
});

test('feelings move the relationship by fixed amounts, and lines are spoken a sentence at a time', () => {
  const { resident } = setup();
  const start = { ...(resident.relationships.player ?? { familiarity: 0, friendship: 0, trust: 0.5, conflict: 0 }) };
  applyFeeling(resident, 'cooler');
  assert.ok(resident.relationships.player.friendship <= start.friendship);
  assert.ok(resident.relationships.player.familiarity > start.familiarity);
  assert.deepEqual(sentences('Well… maybe. Who knows? I could always use another friend round here!'),
    ['Well… maybe. Who knows?', 'I could always use another friend round here!']);
});
