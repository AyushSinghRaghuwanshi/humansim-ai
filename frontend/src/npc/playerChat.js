// Talking with a resident face to face (E to say hello, hold R to speak).
//
// The resident replies as themself: the local model is given who they are (personality, mood,
// what they're doing), their life as the simulation knows it, how they know the player and what
// the two of them have said before, and decides what to say and how the exchange leaves them
// feeling about the player. Checks keep it honest: no residents or places that aren't part of
// their life, no assistant talk, no emojis. How a feeling changes the relationship is a fixed
// world rule (applyFeeling).
import { questionFacts } from './playerQuestions.js';

const TRAITS = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'courage', 'empathy', 'risk tolerance'];
const HISTORY = 10;
const STORE = 'humansim.playerChats.v1';
const ASSISTANT = /\b(assist you|how (?:can|may) i help|help you with|as an ai|language model|i'?m here to help|feel free to)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;
const clip = (x) => Math.max(0, Math.min(1, x));

// Plain words for a personality, from the eight trait scores.
export function personality(traits) {
  const words = [];
  const say = (i, high, low) => { if (traits[i] > 0.62) words.push(high); else if (traits[i] < 0.38) words.push(low); };
  say(2, 'outgoing and chatty', 'quiet and reserved');
  say(3, 'warm and kind', 'blunt and a bit prickly');
  say(4, 'a worrier', 'laid-back');
  say(0, 'curious', 'set in their ways');
  say(1, 'organised and busy', 'a bit scatty');
  say(6, 'caring', 'not very sentimental');
  say(5, 'confident', 'timid');
  return words.length ? words.join(', ') : 'fairly ordinary and easy-going';
}

export function moodWords(r) {
  const words = [];
  if (r.stress > 0.55) words.push('stressed');
  if (r.fatigue > 0.6) words.push('tired');
  if (r.hunger > 0.65) words.push('hungry');
  if (r.sadness > 0.5) words.push('a bit low');
  if (r.anger > 0.45) words.push('irritable');
  if (r.fear > 0.45) words.push('on edge');
  if (r.loneliness > 0.55) words.push('lonely');
  if (r.happiness > 0.7) words.push('in a good mood');
  return words.length ? words.join(', ') : 'fine, nothing special';
}

function howTheyKnowPlayer(edge, turns) {
  if (!edge || (edge.familiarity ?? 0) < 0.05) return turns ? 'someone you have only just started talking to' : 'a complete stranger';
  const parts = [];
  parts.push(edge.familiarity > 0.5 ? 'someone you know quite well' : 'someone you have met a few times');
  if (edge.conflict > 0.25) parts.push('who has given you trouble before and you do not trust');
  else if (edge.friendship > 0.45) parts.push('and you like them');
  else if (edge.friendship < 0.1) parts.push('but you are not close');
  return parts.join(' ');
}

const timeOfDay = (hour) => (hour < 5 ? 'the middle of the night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'late evening');

export function buildChatPrompt({ resident, family, facts, history, said, doing, hour, raining, edge, rejected }) {
  const name = family.name(resident.id);
  const lines = [
    `You are ${name}, ${resident.age}, ${resident.occupation ? `a ${resident.occupation.toLowerCase()}` : 'a local'} in a small English town.`,
    `Personality: ${personality(resident.traits)}.`,
    `How you feel right now: ${moodWords(resident)}. Right now you are ${doing || 'out and about'}. It is ${timeOfDay(hour)}${raining ? ' and raining' : ''}.`,
    'Facts about your life (only these are true; never contradict them or make up other people, places or events):',
    ...facts.map((f) => `- [${f.id}] ${f.answer}`),
    `The person talking to you is ${howTheyKnowPlayer(edge, history.length)}.`,
  ];
  if (history.length) {
    lines.push('What you two have said so far:');
    for (const turn of history) lines.push(`${turn.from === 'player' ? 'Them' : 'You'}: ${turn.text}`);
  }
  lines.push(said ? `They just said: ${JSON.stringify(said)}` : 'They have just walked up to you and said hello.');
  lines.push(
    'Answer as yourself, the way a real person in an English town talks in the street: casual spoken British English,',
    'one to three short sentences, contractions, your own opinions and feelings, and react to what they actually said.',
    'You may ask something back, joke, disagree, be wary of a stranger, or say you are busy, whatever fits your personality and mood.',
    'Do not greet them again if you already have, and do not repeat what you said before.',
    'Never talk like an assistant or customer service, no emojis, no actions in asterisks.',
    'If they ask about something that is not in your life, say you do not know, in your own way.',
    'If your answer uses one of the facts, give its id in "fact" and keep its names exactly; otherwise "fact" is null.',
    'Separately, decide how this leaves you feeling about them: "warmer", "same" or "cooler" (do not say this out loud).',
  );
  if (rejected) lines.push(`Your last answer was not usable because ${rejected}. Answer again.`);
  lines.push('Reply only as JSON {"line":"what you say","fact":"id or null","feeling":"warmer|same|cooler"}.');
  return lines.join('\n');
}

const same = (a, b) => a.toLowerCase().replace(/[^a-z ]/g, '').trim() === b.toLowerCase().replace(/[^a-z ]/g, '').trim();

export function checkChatLine(line, { names, allowed, fact = null, said = null, last = null }) {
  if (typeof line !== 'string' || !line.trim()) return 'it was empty';
  const text = line.trim();
  if (said && same(text, said)) return 'you repeated their words back instead of answering';
  if (last && same(text, last)) return 'you said exactly the same as last time';
  if (/^(warmer|cooler|same)\b/i.test(text)) return 'you said your feeling out loud';
  if (fact) {
    const missing = fact.keys.find((key) => !text.toLowerCase().includes(key.toLowerCase()));
    if (missing) return `it changed the fact: say "${missing}" as it is`;
    if (fact.negative && !/\b(no|not|none|never|haven't|hasn't|don't|doesn't|isn't|single)\b|n't\b/i.test(text)) return 'it turned a "no" fact into a yes';
  }
  if (text.length > 320) return 'it was too long';
  if (EMOJI.test(text)) return 'it had emojis';
  if (/\*[^*]+\*/.test(text)) return 'it had actions in asterisks';
  if (ASSISTANT.test(text)) return 'it sounded like an assistant, not a person';
  for (const word of text.match(/\b[A-Z][a-z]+\b/g) ?? []) {
    if (names.has(word) && !allowed.has(word.toLowerCase())) return `${word} is not someone in your life`;
  }
  return null;
}

// World rule: how an exchange moves the resident's relationship with the player.
export function applyFeeling(resident, feeling) {
  const edge = resident.relationships.player ?? { familiarity: 0, friendship: 0, trust: 0.5, conflict: 0, encounters: 0, at: 0 };
  edge.familiarity = clip(edge.familiarity + 0.03);
  const change = { warmer: 0.04, same: 0, cooler: -0.04 }[feeling] ?? 0;
  edge.friendship = clip(edge.friendship + change);
  edge.trust = clip(edge.trust + change * 0.5);
  if (change < 0) edge.conflict = clip(edge.conflict + 0.02);
  resident.relationships.player = edge;
  return edge;
}

export class PlayerChat {
  constructor({ world, family, fetcher = (...args) => globalThis.fetch(...args), model = 'qwen2.5:3b', storage = globalThis.localStorage } = {}) {
    Object.assign(this, { world, family, fetcher, model, storage });
    this.memory = new Map();
    try { for (const [id, turns] of Object.entries(JSON.parse(storage?.getItem(STORE) ?? '{}'))) this.memory.set(Number(id), turns); } catch { /* fresh start */ }
    this.status = 'ready';
  }

  history(id) { return this.memory.get(id) ?? []; }

  // Load the model before the first conversation so the first reply isn't slow.
  warmUp() {
    return this.fetcher('http://localhost:11434/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, prompt: '', keep_alive: '30m' }),
    }).catch(() => {});
  }

  remember(id, from, text) {
    const turns = [...this.history(id), { from, text }].slice(-HISTORY);
    this.memory.set(id, turns);
    try { this.storage?.setItem(STORE, JSON.stringify(Object.fromEntries(this.memory))); } catch { /* storage full or off */ }
  }

  names() {
    const names = new Set();
    for (const r of this.world.residents) names.add(this.family.first(r.id));
    for (const child of this.family.children ?? []) names.add(child.first);
    return names;
  }

  // Resolves to { line, feeling } or null with this.status saying why.
  async reply(resident, said, { doing, hour, raining }) {
    const { world, family } = this;
    const facts = questionFacts(resident, world, family, { doing, raining });
    const history = this.history(resident.id);
    const allowed = new Set([family.first(resident.id), ...facts.flatMap((f) => f.keys)].map((n) => n.toLowerCase()));
    for (const turn of history) for (const word of turn.text.match(/\b[A-Z][a-z]+\b/g) ?? []) allowed.add(word.toLowerCase());
    for (const word of said?.match(/\b[A-Z][a-z]+\b/g) ?? []) allowed.add(word.toLowerCase());
    const names = this.names();
    const edge = resident.relationships.player;
    let rejected = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      let reply;
      try {
        const response = await this.fetcher('http://localhost:11434/api/generate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000),
          body: JSON.stringify({
            model: this.model, stream: false, keep_alive: '30m',
            prompt: buildChatPrompt({ resident, family, facts, history, said, doing, hour, raining, edge, rejected }),
            format: { type: 'object', properties: { line: { type: 'string' }, fact: { enum: [null, ...facts.map((f) => f.id)] },
              feeling: { enum: ['warmer', 'same', 'cooler'] } }, required: ['line', 'fact', 'feeling'] },
            options: { temperature: 0.85, num_predict: 160 },
          }),
        });
        if (!response.ok) throw new Error(`model replied ${response.status}`);
        const body = await response.json();
        try { reply = JSON.parse(body.response); } catch { rejected = 'it was not valid JSON'; continue; }
      } catch (error) {
        this.status = error?.name === 'TimeoutError' ? 'timed out' : error instanceof TypeError ? 'unreachable' : 'unavailable';
        return null;
      }
      const fact = facts.find((f) => f.id === reply.fact) ?? null;
      const last = [...history].reverse().find((turn) => turn.from === 'resident')?.text ?? null;
      rejected = checkChatLine(reply.line, { names, allowed, fact, said, last });
      if (!rejected) {
        const line = reply.line.trim().replace(/^"|"$/g, '');
        if (said) this.remember(resident.id, 'player', said);
        this.remember(resident.id, 'resident', line);
        applyFeeling(resident, reply.feeling);
        this.status = 'ready';
        return { line, feeling: reply.feeling };
      }
    }
    this.status = 'rejected output';
    return null;
  }
}
