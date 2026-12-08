import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FamilyLife } from '../src/npc/family.js';
import { answerPlayerQuestion } from '../src/npc/playerQuestions.js';
import { NightlyReflection, knownOpinions } from '../src/npc/reflection.js';
import { SocialSociety } from '../src/npc/social.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout_uk.json', import.meta.url)));

const replies = (...bodies) => {
  let i = 0;
  const fetcher = async () => {
    const body = bodies[Math.min(i++, bodies.length - 1)];
    return { ok: true, json: async () => ({ response: JSON.stringify(body) }) };
  };
  fetcher.calls = () => i;
  return fetcher;
};

const setup = () => {
  const world = new SocialSociety(layout, 8, 19);
  const resident = world.residents[0];
  const family = new FamilyLife(world);
  return { world, resident, family, context: { resident, world, family, doing: 'at home', raining: false, hour: 12, stars: 0 } };
};

test('voice questions need a model, and residents answer in their own words', async () => {
  const { family, context } = setup();
  const first = family.first(0);
  const own = `Oh, I'm ${first}, nice to meet you.`;
  const result = await answerPlayerQuestion('What is your name?', context, { useModel: true, fetcher: replies({ fact: 'name-0', line: own }) });
  assert.equal(result.line, own);
  assert.match(result.source, /own words/);
  const invented = replies({ fact: 'invented-0', line: 'Something' });
  assert.equal((await answerPlayerQuestion('Who won the lottery?', context, { useModel: true, fetcher: invented })).line, null);
  assert.equal((await answerPlayerQuestion('What is your name?', context)).line, null);
});

test('a reply that drops the fact, flips a no, or brings in another resident is retried, then shows the chosen fact', async () => {
  const { world, family, context } = setup();
  const stranger = family.first(world.residents[1].id);
  const kidsFact = family.kidsOf(0).length ? null : "I don't have any children.";
  const dropped = replies({ fact: 'name-0' }, { line: 'Lovely day, isn\'t it?' }, { line: `I'm ${stranger}'s neighbour.` });
  const result = await answerPlayerQuestion('What is your name?', context, { useModel: true, fetcher: dropped });
  assert.equal(dropped.calls(), 3);
  assert.equal(result.line, `I'm ${family.name(0)}.`);
  assert.match(result.source, /wording rejected/);
  if (kidsFact) {
    const id = (await import('../src/npc/playerQuestions.js')).questionFacts(context.resident, world, family, context).find((f) => f.id.startsWith('children')).id;
    const flipped = replies({ fact: id }, { line: 'Yes, three lovely kids.' }, { line: 'Nope, no kids for me.' });
    const answer = await answerPlayerQuestion('Got kids?', context, { useModel: true, fetcher: flipped });
    assert.equal(answer.line, 'Nope, no kids for me.');
  }
  const made = replies({ fact: null }, { line: 'It is Paris.' }, { line: "No idea, I'm afraid." });
  assert.equal((await answerPlayerQuestion('Capital of France?', context, { useModel: true, fetcher: made })).line, "No idea, I'm afraid.");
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
