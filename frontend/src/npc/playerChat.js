// Talking with a resident face to face (E to say hello, hold R to speak).
//
// The resident replies as themself: the local model is given who they are (personality, mood,
// what they're doing), their life as the simulation knows it, how they know the player and what
// the two of them have said before, and decides what to say and how the exchange leaves them
// feeling about the player. Checks keep it honest: no residents or places that aren't part of
// their life, no assistant talk, no emojis. How a feeling changes the relationship is a fixed
// world rule (applyFeeling).
import { questionFacts } from './playerQuestions.js';
import { LOCAL_MODEL } from './modelGate.js';

const TRAITS = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'courage', 'empathy', 'risk tolerance'];
const HISTORY = 10;
// What a resident can do after speaking. The resident chooses; the game carries it out.
// What the resident takes the player to mean, before deciding what to do about it.
export const HEARD = ['greeting', 'question', 'asking for something or saying what they want', 'invitation to walk together', 'goodbye', 'asking you to wait', 'friendly chat', 'rude or unkind'];
export const ACTIONS = {
  stay: 'keep talking here',
  walk_with_them: 'go along with them (only if you are willing)',
  wait_here: 'wait here for them because they asked you to',
  leave: 'end the conversation and go on your way',
};
// While already walking together, what makes sense to do is different.
export const WALKING_ACTIONS = {
  stay: 'carry on walking together',
  stop_walking_with_them: 'part ways here and go your own way (you have said goodbye)',
  wait_here: 'stop and wait here for them because they asked you to',
};
export const actionsFor = (walking, venue) => {
  if (!venue) return walking ? WALKING_ACTIONS : ACTIONS;
  const actions = { stay: 'finish speaking here', resume: 'return to what you were doing' };
  if (venue.mayServe) actions.serve = `accept their order for ${venue.offer.item} at $${venue.offer.price}`;
  return actions;
};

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

export function buildChatPrompt({ resident, family, facts, history, said, doing, hour, raining, edge, walking = false, rejected, venue }) {
  const name = venue?.staff ?? family.name(resident.id);
  const lines = [
    `You are ${name}, ${resident.age}, ${resident.occupation ? `a ${resident.occupation.toLowerCase()}` : 'a local'} in a small English town.`,
    `Personality: ${personality(resident.traits)}.`,
    `How you feel right now: ${moodWords(resident)}. Right now you are ${doing || 'out and about'}. It is ${timeOfDay(hour)}${raining ? ' and raining' : ''}.`,
    'Facts about your life (only these are true; never contradict them or make up other people, places or events):',
    ...facts.map((f) => `- [${f.id}] ${f.answer}`),
    `The person talking to you is ${howTheyKnowPlayer(edge, history.length)}.`,
    venue ? `You and the player are inside ${venue.place}.`
      : walking ? 'You are walking along with them at the moment.' : 'You are standing with them in the street.',
  ];
  if (history.length) {
    lines.push('What you two have said so far:');
    for (const turn of history) lines.push(`${turn.from === 'player' ? 'Them' : 'You'}: ${turn.text}`);
  }
  lines.push(said ? `They just said: ${JSON.stringify(said)}` : 'They have just walked up to you and said hello.');
  lines.push(
    'Answer as yourself in natural spoken British English.',
    'Use one complete sentence in spoken English, around 8–20 words. Answer the current message first.',
    'Your first sentence answers exactly what they just said (a question gets an answer, a suggestion gets a yes or a no); anything else comes after.',
    'You may ask something back, joke, disagree, be wary of a stranger, or say you are busy, whatever fits your personality and mood.',
    'Do not greet them again if you already have, and do not repeat what you said before.',
    'Never talk like an assistant or customer service, no emojis, no actions in asterisks.',
    'If they ask a factual question, use the matching fact, including its negation and source. If you have no matching fact, say you are unsure.',
    'Think before you speak, in this order:',
    `1. "heard": what they mean by what they just said: ${HEARD.map((h) => `"${h}"`).join(', ')}.`,
    '2. "fact": the id of the fact your answer uses (keep its names exactly), or null.',
    '3. "line": what you say out loud. If they asked something of you (to come along, to wait), say plainly whether you will; nobody has to.',
    '4. "feeling": how this leaves you feeling about them, "warmer", "same" or "cooler" (never said out loud).',
  );
  if (venue?.staff) {
    if (venue.offer) lines.push(`The available item is ${venue.offer.item} for $${venue.offer.price}. You have ${venue.offer.stock} left.`);
    lines.push(venue.mayServe ? 'They have placed an order for that item. You may accept or decline it.'
      : 'Only answer questions or chat. The player places orders through the counter prompt.');
  }
  if (rejected) lines.push(`Your last answer was not usable because ${rejected}. Answer again.`);
  lines.push('Reply only as JSON {"heard":"what they mean","fact":"id or null","line":"what you say","feeling":"warmer|same|cooler"}.');
  return lines.join('\n');
}

// The second step, while the line is being spoken: having said it, what do they now do?
export function buildActionPrompt({ name, said, line, heard, walking, venue }) {
  const actions = actionsFor(walking, venue);
  return [
    `You are ${name}. ${venue ? `You are inside ${venue.place}.`
      : walking ? 'You have been walking along with someone.' : 'Someone has stopped you in the street.'}`,
    said ? `They said: ${JSON.stringify(said)}` : 'They came up and said hello.',
    heard ? `You took that as: ${heard}.` : '',
    `You answered: ${JSON.stringify(line)}`,
    `Now do what you just said you would. What do you do next? ${Object.entries(actions).map(([id, what]) => `"${id}" (${what})`).join(', ')}.`,
    `Reply only as JSON {"action":"${Object.keys(actions).join('|')}"}.`,
  ].filter(Boolean).join('\n');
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
  if (text.length > 200) return 'it was too long';
  if (/[\n{}<>]/.test(text) || /^(?:assistant|resident|user)\s*:/i.test(text)) return 'it was formatted as a script instead of speech';
  if (EMOJI.test(text)) return 'it had emojis';
  if (/\*[^*]+\*/.test(text)) return 'it had actions in asterisks';
  if (ASSISTANT.test(text)) return 'it sounded like an assistant, not a person';
  if (!/[.!?]["'”’)]*$/.test(text)) return 'the sentence stopped before it was complete';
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
  constructor({ world, family, fetcher = (...args) => globalThis.fetch(...args), model = LOCAL_MODEL, storage = globalThis.localStorage } = {}) {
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
      signal: AbortSignal.timeout(15_000),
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

  // Reads the model's streamed JSON. onLine(line) is called as soon as the spoken line is
  // complete (fact and line come first), so the voice can start while the rest is still written.
  async read(response, onLine, trace) {
    if (!response.body?.getReader) {
      const { response: text } = await response.json();
      trace?.('raw_model_output', text);
      return text;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let pending = '';
    let sent = false;
    const append = (raw) => {
      const token = JSON.parse(raw).response ?? '';
      if (!text && token) trace?.('first_token');
      text += token;
    };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const raw of lines) if (raw.trim()) append(raw);
        if (!sent) {
          const match = text.match(/"line"\s*:\s*"((?:[^"\\]|\\.)*)"/);
          if (match) { sent = true; try { onLine(JSON.parse(`"${match[1]}"`), text); } catch { /* checked again below */ } }
        }
      }
      if (pending.trim()) append(pending);
      return text;
    } finally {
      trace?.('raw_model_output', text);
    }
  }

  // Resolves to { line, feeling, action } or null with this.status saying why. onLine(line) is
  // called early, as soon as the line itself is written and has passed the checks.
  async reply(resident, said, { doing, hour, raining, walking = false, onLine = null, trace, signal, venue }) {
    const { world, family } = this;
    const first = venue?.staff?.split(' ')[0] ?? family.first(resident.id);
    const facts = venue?.staff ? [
      { id: 'name', answer: `My name is ${venue.staff}.`, keys: [first] },
      { id: 'work', answer: `I work here as a ${resident.occupation}.`, keys: [resident.occupation] },
    ] : questionFacts(resident, world, family, { doing, raining });
    if (venue) facts.push({ id: 'inside', answer: `We are inside ${venue.place}.`, keys: [venue.place] });
    const history = this.history(resident.id);
    const allowed = new Set([first, ...facts.flatMap((f) => f.keys)].map((n) => n.toLowerCase()));
    for (const turn of history) for (const word of turn.text.match(/\b[A-Z][a-z]+\b/g) ?? []) allowed.add(word.toLowerCase());
    for (const word of said?.match(/\b[A-Z][a-z]+\b/g) ?? []) allowed.add(word.toLowerCase());
    const names = this.names();
    const edge = resident.relationships.player;
    const last = [...history].reverse().find((turn) => turn.from === 'resident')?.text ?? null;
    const clean = (line) => line.trim().replace(/^"|"$/g, '');
    let rejected = null;
    // A line that failed only a small check (cut off mid-sentence, a fact's wording changed) is
    // kept as a last resort, so a resident who had an answer is never left saying nothing.
    let nearMiss = null;
    for (let attempt = 0; attempt < 2 && !signal?.aborted; attempt++) {
      trace?.('model_attempt', attempt + 1);
      let reply;
      let spoken = null;
      try {
        const response = await this.fetcher('http://localhost:11434/api/generate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.any([AbortSignal.timeout(attempt ? 9000 : 20_000), ...(signal ? [signal] : [])]),
          body: JSON.stringify({
            model: this.model, stream: true, think: false, keep_alive: '30m',
            prompt: buildChatPrompt({ resident, family, facts, history, said, doing, hour, raining, edge, walking, rejected, venue }),
            format: { type: 'object', properties: { heard: { enum: HEARD }, fact: { enum: [null, ...facts.map((f) => f.id)] },
              line: { type: 'string' }, feeling: { enum: ['warmer', 'same', 'cooler'] } },
            required: ['heard', 'fact', 'line', 'feeling'] },
            options: { temperature: attempt ? 0.4 : 0.75, num_predict: 112 },
          }),
        });
        if (!response.ok) throw new Error(`model replied ${response.status}`);
        const text = await this.read(response, (line, sofar) => {
          if (signal?.aborted) return;
          const field = sofar.slice(0, sofar.search(/"line"\s*:/)).match(/"fact"\s*:\s*(?:"([^"]*)"|(null)(?=\s*[,}]))/);
          if (!field) return; // The fact must precede the line for early validation.
          const factId = field[1] ?? null;
          const fact = facts.find((f) => f.id === factId) ?? null;
          if (factId !== null && !fact) return;
          if (checkChatLine(line, { names, allowed, fact, said, last })) return;
          spoken = clean(line);
          onLine?.(spoken);
        }, trace);
        try { reply = JSON.parse(text); } catch (error) {
          trace?.('parse_error', error.message);
          reply = null;
        }
      } catch (error) {
        if (signal?.aborted) return null;
        trace?.('model_error', error.message);
        reply = null;
        if (!spoken) {
          this.status = error?.name === 'TimeoutError' ? 'timed out' : error instanceof TypeError ? 'unreachable' : 'unavailable';
          return null;
        }
      }
      if (signal?.aborted) return null;
      // Once a line has been said aloud it stands, even if the rest of the reply is cut short.
      if (!spoken) {
        if (!reply) { rejected = 'it was not valid JSON'; continue; }
        const fact = facts.find((f) => f.id === reply.fact) ?? null;
        rejected = reply.fact != null && !fact ? 'it chose a fact outside the supplied list'
          : checkChatLine(reply.line, { names, allowed, fact, said, last });
        if (rejected) {
          trace?.('rejected_line', rejected);
          const usable = typeof reply.line === 'string' ? clean(reply.line) : '';
          if (/^(it changed the fact|it turned a|the sentence stopped)/.test(rejected) && usable.split(/\s+/).length >= 3) {
            nearMiss = { ...reply, line: /[.!?]["'”’)]*$/.test(usable) ? usable : `${usable.replace(/[,;:\s]+$/, '')}.` };
          }
          if (attempt === 1 && nearMiss) {
            trace?.('near_miss_used', nearMiss.line);
            reply = nearMiss;
          } else continue;
        }
        spoken = clean(reply.line);
        onLine?.(spoken);
      }
      const feeling = ['warmer', 'same', 'cooler'].includes(reply?.feeling) ? reply.feeling : 'same';
      const heard = HEARD.includes(reply?.heard) ? reply.heard : null;
      const action = await this.decide({ name: venue?.staff ?? family.name(resident.id), said, line: spoken, heard, walking, signal, venue });
      if (signal?.aborted) return null;
      if (said) this.remember(resident.id, 'player', said);
      this.remember(resident.id, 'resident', spoken);
      applyFeeling(resident, feeling);
      this.status = 'ready';
      return { line: spoken, feeling, action, heard };
    }
    if (signal?.aborted) return null;
    this.status = 'rejected output';
    this.rejection = rejected;
    return null;
  }

  // Having said their line, the resident decides what to do (asked while the line is spoken, so
  // it adds no wait before the voice). If that can't be asked, they simply carry on as they were.
  async decide({ name, said, line, heard, walking, signal, venue }) {
    const actions = actionsFor(walking, venue);
    try {
      const response = await this.fetcher('http://localhost:11434/api/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([AbortSignal.timeout(8_000), ...(signal ? [signal] : [])]),
        body: JSON.stringify({
          model: this.model, stream: false, think: false, keep_alive: '30m',
          prompt: buildActionPrompt({ name, said, line, heard, walking, venue }),
          format: { type: 'object', properties: { action: { enum: Object.keys(actions) } }, required: ['action'] },
          options: { temperature: 0.2, num_predict: 20 },
        }),
      });
      if (!response.ok) return null;
      const text = response.body?.getReader ? await this.read(response, () => {}) : (await response.json()).response;
      const { action } = JSON.parse(text);
      return Object.hasOwn(actions, action) ? action : null;
    } catch {
      return null;
    }
  }

}
