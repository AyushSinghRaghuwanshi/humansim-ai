import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FamilyLife } from '../src/npc/family.js';
import { answerPlayerQuestion } from '../src/npc/playerQuestions.js';
import { NightlyReflection, knownOpinions } from '../src/npc/reflection.js';
import { SocialSociety } from '../src/npc/social.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout_uk.json', import.meta.url)));

test('voice questions require a model and only return supplied resident facts', async () => {
  const world = new SocialSociety(layout, 8, 19);
  const resident = world.residents[0];
  const family = new FamilyLife(world);
  const context = { resident, world, family, doing: 'at home', raining: false, hour: 12, stars: 0 };
  const invented = async () => ({ ok: true, json: async () => ({ response: '{"fact":"invented-0"}' }) });
  const known = async () => ({ ok: true, json: async () => ({ response: '{"fact":"name-0"}' }) });
  const result = await answerPlayerQuestion('What is your name?', context, { useModel: true, fetcher: known });
  assert.equal(result.line, `I'm ${family.name(0)}.`);
  const unknown = await answerPlayerQuestion('Who won the lottery?', context, { useModel: true, fetcher: invented });
  assert.equal(unknown.line, null);
  assert.equal((await answerPlayerQuestion('What is your name?', context)).line, null);
});

test('nightly reflection rejects unsupported people and scores and stores evidence-backed beliefs', async () => {
  const world = new SocialSociety(layout, 4, 19, { startMinute: 22 * 60 });
  const resident = world.residents[0];
  world.rememberEpisode(resident, 'They kept a promise', { about: 1, outcome: 'kept promise' });
  world.rememberEpisode(resident, 'They missed our appointment', { about: 2, outcome: 'broke promise' });
  const body = { opinions: [
    { about: 1, trait: 'reliable', score: 1 },
    { about: 2, trait: 'reliable', score: 0.8 },
    { about: 3, trait: 'helpful', score: 1 },
  ] };
  let calls = 0;
  const reflection = new NightlyReflection(world, { fetcher: async () => {
    calls++;
    return { ok: true, json: async () => ({ response: JSON.stringify(body) }) };
  } });
  await reflection.update();
  await reflection.update();
  assert.equal(calls, 1);
  assert.deepEqual(knownOpinions(world.minds[0], world.minute), [{ about: 1, trait: 'reliable', score: 1, at: world.minute }]);
});
