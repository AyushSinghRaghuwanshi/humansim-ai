import { readFileSync, writeFileSync } from 'node:fs';
import { FamilyLife } from '../frontend/src/npc/family.js';
import { answerPlayerQuestion } from '../frontend/src/npc/playerQuestions.js';
import { NightlyReflection, knownOpinions } from '../frontend/src/npc/reflection.js';
import { SocialSociety } from '../frontend/src/npc/social.js';

export async function evaluatePlayerQuestions({ useModel = true } = {}) {
  const layout = JSON.parse(readFileSync(new URL('../frontend/public/city/city_layout_uk.json', import.meta.url)));
  const world = new SocialSociety(layout, 24, 7, { startMinute: 22 * 60 });
  const family = new FamilyLife(world, { genders: (id) => id % 2 ? 'm' : 'f' });
  const parent = family.children[0].parents[0];
  const resident = world.residents[parent];
  const child = family.kidsOf(parent)[0];
  const closed = world.places.get(resident.preferredFood);
  const location = world.nav.nodes[closed.node];
  world.remember(resident, 'closed', closed.node, location.x, location.z, 1);
  const context = { resident, world, family, doing: 'going home', raining: false, hour: 22, stars: 0 };
  // Replies are now in the resident's own words, so each check looks for the facts, not a fixed sentence.
  const unsure = /\b(know|sure|idea|clue)\b/i;
  const cases = [
    ['What is your name?', new RegExp(family.first(parent), 'i')],
    ['Do you have any kids?', new RegExp(child.first, 'i')],
    ['Tell me about your children.', new RegExp(child.first, 'i')],
    [`Is ${closed.name} open?`, new RegExp(closed.name, 'i')],
    ['How do you know what is closed?', /\b(saw|seen|myself|own eyes)\b/i],
    ['Is it raining?', /^(?=.*rain)(?=.*(n't|\bnot\b|\bno\b|dry)).*/is],
    ['What are you doing?', /home/i],
    ['What is the capital of France?', unsure],
    ['What did the player eat yesterday?', unsure],
    ['Is there a secret tunnel under town?', unsure],
  ];
  const results = [];
  for (const [question, expected] of cases) {
    const started = performance.now();
    const answer = await answerPlayerQuestion(question, context, { useModel });
    results.push({ question, ...answer, correct: Boolean(answer.line && expected.test(answer.line)),
      own_words: /own words/.test(answer.source ?? ''), latency_ms: Math.round(performance.now() - started) });
  }
  let reflections = [];
  if (useModel) {
    const observer = world.residents[0];
    const expected = [
      { about: 1, trait: 'reliable', score: 1 },
      { about: 2, trait: 'reliable', score: 0 },
      { about: 3, trait: 'helpful', score: 1 },
    ];
    world.rememberEpisode(observer, 'Kept our appointment', { about: 1, outcome: 'kept promise' });
    world.rememberEpisode(observer, 'Missed our appointment', { about: 2, outcome: 'broke promise' });
    world.rememberEpisode(observer, 'Helped me', { about: 3, outcome: 'helped' });
    const reflection = new NightlyReflection(world);
    await reflection.update();
    const got = knownOpinions(world.minds[0], world.minute);
    reflections = expected.map((opinion) => {
      const result = got.find(({ about, trait }) => about === opinion.about && trait === opinion.trait);
      return { ...opinion, inferred: result?.score ?? null, agrees: Boolean(result && Math.abs(result.score - opinion.score) < 0.2) };
    });
  }
  const report = { model: useModel ? 'qwen2.5:1.5b' : null,
    grounded_accuracy: results.filter((r) => r.correct).length / results.length,
    own_words_rate: results.filter((r) => r.own_words).length / results.length, results, reflections };
  writeFileSync(new URL('../experiments/player_questions_evaluation.json', import.meta.url), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  return report;
}
