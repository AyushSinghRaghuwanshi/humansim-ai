import { DOLLARS } from '../economy/rules.js';
import { conversationFacts } from './conversations.js';
import { LOCAL_MODEL } from './modelGate.js';
import { groundedFacts } from './dialogue.js';

const MAX_LINE = 220;
const NEGATION = /\b(no|not|none|never|nobody|haven't|hasn't|don't|doesn't|isn't|aren't|wasn't|single)\b|n't\b/i;
const UNSURE = /\b(know|sure|idea|clue|couldn't say|can't say|no one told me|haven't heard)\b/i;
const article =(word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

// Each fact is something the resident actually knows. `answer` is the plain statement of it, `keys`
// are the words a reply must keep (names, places), and `negative` facts must still be said as a no.
export function questionFacts(resident, world, family, { doing, raining }) {
  const facts = [];
  const add = (kind, answer, { keys = [], negative = false } = {}) =>
    facts.push({ id: `${kind}-${facts.length}`, answer, keys: keys.filter(Boolean), negative });
  const household = family.describe(resident.id);
  add('name', `I'm ${household.name}.`, { keys: [family.first(resident.id)] });
  if (resident.occupation) {
    const job = resident.occupation.toLowerCase();
    add('work', `I work as ${article(job)} ${job}.`, { keys: [job] });
  }
  if (!resident.occupation && resident.age >= 65) add('work', "I'm retired.", { keys: ['retired'] });
  if (doing) add('doing', `Right now I'm ${doing}.`);
  // A real place in town they can recommend, so "know anywhere to eat?" points somewhere you can go.
  const food = world.places?.get(resident.preferredFood)?.name;
  if (food) add('food', `My favourite place to eat is ${food}.`, { keys: [food] });
  if (household.partner == null) add('partner', "I'm single.", { negative: true });
  else add('partner', `I'm ${household.status} with ${family.first(household.partner)}.`, { keys: [family.first(household.partner)] });
  const children = family.kidsOf(resident.id);
  if (children.length) add('children', `My children are ${children.map((child) => child.first).join(' and ')}.`, { keys: children.map((child) => child.first) });
  else add('children', "I don't have any children.", { negative: true });
  const known = groundedFacts(resident, world, (id) => family.first(id));
  for (const fact of known) {
    if (fact.kind !== 'closure') continue;
    const source = fact.source === 'self' ? 'I saw it myself' : `${fact.source} told me`;
    add('closure', `${fact.place} was shut last I heard. ${source}.`, { keys: [fact.place, fact.source === 'self' ? null : fact.source] });
  }
  for (const fact of conversationFacts(world, family, resident, { id: -1 }, { raining })) {
    if (fact.kind === 'news') add('news', `${fact.text}.`, { keys: [fact.keyword] });
    if (fact.kind === 'unwell') add('unwell', `I think ${fact.text}.`, { keys: [fact.keyword] });
    if (fact.kind === 'opinion') add('opinion', `${fact.text}.`, { keys: [fact.keyword] });
  }
  if (raining) add('weather', "It's raining at the moment.", { keys: ['rain'] });
  else add('weather', "It isn't raining at the moment.", { keys: ['rain'], negative: true });
  return facts;
}

function residentNames(world, family) {
  const names = new Set();
  for (const r of world.residents) names.add(family.first(r.id));
  for (const child of family.children ?? []) names.add(child.first);
  return names;
}

// Checks a reply worded by the model. It must stay on the chosen fact: keep its names and places,
// keep a "no" a no, mention nobody the fact doesn't, and stay short.
export function checkReply(line, fact, { names, self }) {
  if (typeof line !== 'string' || !line.trim()) return 'empty reply';
  const text = line.trim();
  if (text.length > MAX_LINE) return 'reply too long';
  if (DOLLARS.test(text)) return 'reply used dollars';
  const lower = text.toLowerCase();
  if (fact) {
    const missing = fact.keys.find((key) => !lower.includes(key.toLowerCase()));
    if (missing) return `reply dropped "${missing}"`;
    if (fact.negative && !NEGATION.test(text)) return 'reply turned a no into a yes';
  } else if (!UNSURE.test(text)) return 'reply answered without a supporting fact';
  const allowed = new Set([self, ...(fact?.keys ?? [])].map((n) => n.toLowerCase()));
  const factText = (fact?.answer ?? '').toLowerCase();
  for (const word of text.match(/\b[A-Z][a-z]+\b/g) ?? []) {
    const name = word.toLowerCase();
    if (names.has(word) && !allowed.has(name) && !factText.includes(name)) return `reply mentions ${word}, who is not in the fact`;
  }
  return null;
}

const ask = async (fetcher, model, prompt, format, temperature) => {
  const response = await fetcher('http://localhost:11434/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt, format, stream: false, options: { temperature, num_predict: 120 } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`model replied ${response.status}`);
  return JSON.parse((await response.json()).response);
};

// Step 1: the model decides which thing it knows answers the question (or that nothing does).
const choosePrompt = (resident, family, facts, question) => [
  'Pick the one supplied fact that directly answers the player’s question.',
  'A negative fact can answer a yes-or-no question. A remembered fact can answer what you last heard, with its source.',
  'Return the exact id of the best matching fact, even if the question asks how you know it.',
  'Reply only as JSON {"fact":"id"}. Use {"fact":null} only if none of the facts address the question.',
  `Resident: ${family.name(resident.id)}. Familiarity with player: ${resident.relationships.player?.familiarity ?? 0}.`,
  `Facts: ${JSON.stringify(facts.map(({ id, answer }) => ({ id, answer })))}`,
  `Player question: ${JSON.stringify(question)}`,
].join('\n');

// Step 2: the resident says it in their own words.
const wordPrompt = (resident, family, fact, question, rejected) => [
  `You are ${family.name(resident.id)}, who lives in a small British town. Someone in the street asks you: ${JSON.stringify(question)}`,
  fact
    ? `What you know that answers it: ${JSON.stringify(fact.answer)}`
    : 'You know nothing that answers it.',
  fact
    ? 'Reply in your own words, casually, one or two short sentences of British English. Say what you know, keep every name and place exactly as written, and add no new facts.'
    : 'Reply in your own words, casually, in one short sentence, saying you don\'t know. Make nothing up.',
  `How well you know them: ${(resident.relationships.player?.familiarity ?? 0).toFixed(2)} (0 = stranger, 1 = old friend).`,
  rejected ? `Your last reply was rejected because the ${rejected}. Try again.` : '',
  'Reply only as JSON {"line":"what you say"}.',
].filter(Boolean).join('\n');

// Says why there is no reply, so a slow model doesn't look like a missing one.
function unavailable(error) {
  if (error?.name === 'TimeoutError') return 'The local model took too long to answer. Try again.';
  if (error instanceof TypeError) return "Can't reach the local model. Is Ollama running?";
  return 'The local model gave no usable answer. Try again.';
}

export async function answerPlayerQuestion(question, context, { useModel = false, fetcher = globalThis.fetch, model = LOCAL_MODEL } = {}) {
  const text = question.trim().slice(0, 320);
  if (!text) return { line: null, source: 'No question heard.' };
  if (!useModel || !fetcher) return { line: null, source: 'Press L to turn on local resident dialogue.' };
  const { resident, world, family } = context;
  const facts = questionFacts(resident, world, family, context);
  let chosen;
  try {
    const choice = await ask(fetcher, model, choosePrompt(resident, family, facts, text),
      { type: 'object', properties: { fact: { enum: [null, ...facts.map((fact) => fact.id)] } }, required: ['fact'], additionalProperties: false }, 0);
    if (choice.fact !== null && !facts.some((f) => f.id === choice.fact)) throw new Error('unknown fact');
    chosen = choice.fact === null ? null : facts.find((f) => f.id === choice.fact);
  } catch (error) {
    return { line: null, source: unavailable(error) };
  }

  const names = residentNames(world, family);
  const self = family.first(resident.id);
  const format = { type: 'object', properties: { line: { type: 'string' } }, required: ['line'], additionalProperties: false };
  let rejected = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { line } = await ask(fetcher, model, wordPrompt(resident, family, chosen, text, rejected), format, attempt ? 0.6 : 0.4);
      rejected = checkReply(line, chosen, { names, self });
      if (!rejected) return { line: line.trim(), fact: chosen?.id ?? null, source: 'local LLM · own words, checked' };
    } catch {
      rejected = 'model did not reply';
      break;
    }
  }
  // The model chose what to say, but its wording failed the checks: show the plain fact it chose.
  return { line: chosen ? chosen.answer : "I don't know about that, sorry.", fact: chosen?.id ?? null,
    source: `local LLM · chosen fact (wording rejected: ${rejected})` };
}
