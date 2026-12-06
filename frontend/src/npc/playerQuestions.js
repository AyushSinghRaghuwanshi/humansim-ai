import { conversationFacts } from './conversations.js';
import { groundedFacts } from './dialogue.js';

const unknown = "I don't know about that, sorry.";

export function questionFacts(resident, world, family, { doing, raining }) {
  const facts = [];
  const add = (kind, answer) => facts.push({ id: `${kind}-${facts.length}`, answer });
  const household = family.describe(resident.id);
  add('name', `I'm ${household.name}.`);
  add('work', `I'm ${resident.occupation ? `a ${resident.occupation}` : doing}.`);
  const partner = household.partner == null ? 'I’m single.' : `I'm ${household.status} with ${family.first(household.partner)}.`;
  add('partner', partner);
  const children = family.kidsOf(resident.id);
  add('children', children.length ? `My children are ${children.map((child) => child.first).join(' and ')}.` : "I don't have any children.");
  const known = groundedFacts(resident, world, (id) => family.first(id));
  for (const fact of known) {
    if (fact.kind !== 'closure') continue;
    const source = fact.source === 'self' ? 'I saw it myself' : `${fact.source} told me`;
    add('closure', `${fact.place} was shut last I heard. ${source}.`);
  }
  for (const fact of conversationFacts(world, family, resident, { id: -1 }, { raining })) {
    if (fact.kind === 'news') add('news', `${fact.text}.`);
    if (fact.kind === 'unwell') add('unwell', `I think ${fact.text}.`);
    if (fact.kind === 'opinion') add('opinion', `${fact.text}.`);
  }
  add('weather', raining ? "It's raining at the moment." : "It isn't raining at the moment.");
  return facts;
}

export async function answerPlayerQuestion(question, context, { useModel = false, fetcher = globalThis.fetch } = {}) {
  const text = question.trim().slice(0, 320);
  if (!text || !useModel || !fetcher) return { line: null, source: 'Local resident dialogue is unavailable' };
  const { resident, world, family } = context;
  const facts = questionFacts(resident, world, family, context);
  if (useModel && fetcher) {
    const format = { type: 'object', properties: { fact: { enum: [null, ...facts.map((fact) => fact.id)] } },
      required: ['fact'], additionalProperties: false };
    const prompt = [
      'Pick the one supplied fact that directly answers the player’s question.',
      'A negative fact can answer a yes-or-no question. A remembered fact can answer what you last heard, with its source.',
      'Return the exact id of the best matching fact, even if the question asks how you know it.',
      'Reply only as JSON {"fact":"id"}. Use {"fact":null} only if none of the facts address the question.',
      `Resident: ${family.name(resident.id)}. Familiarity with player: ${resident.relationships.player?.familiarity ?? 0}.`,
      `Facts: ${JSON.stringify(facts.map(({ id, answer }) => ({ id, answer })))}`,
      `Player question: ${JSON.stringify(text)}`,
    ].join('\n');
    try {
      const response = await fetcher('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'qwen2.5:1.5b', prompt, format, stream: false,
          options: { temperature: 0, num_predict: 50 } }),
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) {
        const selected = JSON.parse((await response.json()).response).fact;
        if (selected === null) return { line: unknown, source: 'local LLM · grounded reply' };
        const fact = facts.find((candidate) => candidate.id === selected);
        if (fact) return { line: fact.answer, source: 'local LLM · grounded reply' };
      }
    } catch {
      // A failed request leaves the resident's reply pending.
    }
  }
  return { line: null, source: 'Local resident dialogue is unavailable' };
}
