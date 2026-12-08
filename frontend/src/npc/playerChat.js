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
import { DOLLARS, formatPrice } from '../economy/rules.js';

const TRAITS = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'courage', 'empathy', 'risk tolerance'];
const HISTORY = 10;
// What a resident can do after speaking. The resident chooses; the game carries it out.
// What the resident takes the player to mean, before deciding what to do about it.
export const HEARD = ['invitation to walk together', 'asking you to wait', 'greeting', 'question', 'asking for something or saying what they want', 'goodbye', 'friendly chat', 'rude or unkind'];
const INVITATION = 'invitation to walk together';
const ASKING = 'asking for something or saying what they want';
// Words that promise to fetch or hand something over (only said when a sale is going ahead).
const PROMISE = /\b(?:i'?ll|i will|let me|i can|i'?m going to)\s+(?:just\s+)?(?:get|fetch|grab|bring|make|pour|wrap|pop)\b|\bcoming (?:right )?(?:up|right)\b|\bhere (?:you (?:go|are)|it is)\b|\bhold on\b/i;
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
export const actionsFor = (walking, venue, heard = null) => {
  if (!venue) {
    const all = walking ? WALKING_ACTIONS : ACTIONS;
    if (!heard) return all;
    return Object.fromEntries(Object.entries(all).filter(([id]) => id !== 'walk_with_them' || heard === INVITATION));
  }
  return { stay: 'finish speaking here', resume: 'return to what you were doing' };
};
// Gestures a resident can make with the player, if they want to.
export const GESTURES = ['handshake', 'wave', 'hug'];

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

// The reply's fields, in the order the model writes them. "about" comes first: saying in its own
// words what the player asked keeps a small model on that question instead of whatever it read last.
// Staff also write "order" (what the player is buying, if anything) before the line, so the sale
// can be checked at the till before they say whether it is going ahead.
export const chatFields = (facts, actions = ACTIONS, menu = null) => ({
  about: { type: 'string' },
  heard: { enum: HEARD },
  fact: { enum: [null, ...facts.map((f) => f.id)] },
  ...(menu ? { order: { enum: [null, ...menu.map((item) => item.id)] } } : {}),
  line: { type: 'string' },
  gesture: { enum: [null, ...GESTURES] },
  next: { enum: Object.keys(actions) },
  feeling: { enum: ['warmer', 'same', 'cooler'] },
});

// What the shopkeeper is to say about a sale the till has already settled.
export function saleNote(sale) {
  if (!sale) return null;
  const { item, ok, reason, cash } = sale;
  if (ok) return `They are buying ${item.name} for ${formatPrice(item.price)}. You will go and get it and hand it to them now: say so.`;
  if (reason === 'cannot afford') return `They want ${item.name}, which costs ${formatPrice(item.price)}, but they only have ${formatPrice(cash ?? 0)}, which is not enough. Tell them kindly that it is ${formatPrice(item.price)} and they do not have enough money for it.`;
  if (reason === 'sold out') return `They want ${item.name} but you have sold out. Tell them so.`;
  if (reason === 'closed') return 'You are closed and cannot sell anything right now. Tell them so.';
  return 'They asked for something you do not sell here. Tell them so.';
}

const article = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

export function buildChatPrompt({ resident, family, facts, history, said, doing, hour, raining, edge, walking = false, rejected, venue, decided = null, sale = null }) {
  const name = venue?.staff ?? family.name(resident.id);
  const job = resident.occupation?.toLowerCase();
  // Who they are and the rules come first; the conversation, and last of all the player's words,
  // come at the end, where a small model pays most attention.
  const lines = [
    `You are ${name}, ${resident.age}, ${job ? `${article(job)} ${job}` : 'a local'} in a small English town.`,
    `Personality: ${personality(resident.traits)}.`,
    `How you feel right now: ${moodWords(resident)}. It is ${timeOfDay(hour)}${raining ? ' and raining' : ''}.`,
    'Facts about your life (only these are true; never contradict them or make up other people, places or events):',
    ...facts.map((f) => `- [${f.id}] ${f.answer}`),
    `The person talking to you is ${howTheyKnowPlayer(edge, history.length)}.`,
    venue ? `You and the player are inside ${venue.place}.`
      : walking ? 'You are walking along with them at the moment.' : `You are standing with them in the street; you were ${doing || 'out and about'}.`,
    'How to answer:',
    '- Speak as yourself in natural spoken British English: one or two short sentences, at most 25 words.',
    '- Answer exactly what they just said. A question gets an answer to that question; a suggestion gets a yes or a no.',
    '- Only mention what you are doing, where you are going or the weather if they ask about it.',
    '- About your likes, habits, plans or opinions, answer in a way that fits your personality, without naming new people or places.',
    '- For facts about your life, use the matching fact, including a "no". If no fact matches, say you are not sure.',
    '- You may ask something back, joke, disagree, be wary of a stranger or say you are busy, as fits your personality and mood.',
    '- If they ask something of you (to come along, to wait), say plainly whether you will. Nobody has to.',
    '- Never talk like an assistant or customer service. No emojis, no actions in asterisks. Do not greet them again or repeat yourself.',
    '- Money here is pounds and pence (£). Never say dollars.',
  ];
  const selling = venue?.staff && venue.menu?.length && !sale;
  if (venue?.staff) {
    lines.push(venue.menu?.length ? `You work here. What you sell (id, what, price, how many left): ${venue.menu.map((item) => `[${item.id}] ${item.name}, ${formatPrice(item.price)}, ${item.stock} left`).join('; ')}. Prices are in pounds and pence.`
      : 'You are not selling anything right now.');
    lines.push('- Never say you will fetch, get or bring them something unless you are told below that the sale is going ahead.');
  }
  const fields = [
    '"about": in a few words of your own, what they just asked or want from you.',
    `"heard": what they mean: ${HEARD.map((h) => `"${h}"`).join(", ")}. Any suggestion to go somewhere together (a walk, a coffee, coming along) is "${INVITATION}"; asking you to stay put or wait for them is "asking you to wait"; asking to shake hands, hug or wave is "friendly chat". Asking what something costs or what you sell is "question".`,
    '"fact": the id of the fact your answer uses (keep its names exactly), or null.',
    ...(selling ? ['"order": if they are asking to buy one of the things you sell now, its id; otherwise null (asking what something costs is not buying it).'] : []),
    '"line": what you say out loud, answering what is in "about".',
    `"gesture": ${GESTURES.map((g) => `"${g}"`).join(', ')} only if they ask you to shake hands, hug or wave and you are happy to; otherwise null. Set it only if your line agreed to it.`,
    `"next": what you do now, as you just said you would: ${Object.entries(actionsFor(walking, venue)).map(([id, what]) => `"${id}" (${what})`).join(', ')}.`,
    '"feeling": how this leaves you feeling about them, "warmer", "same" or "cooler" (never said out loud).',
  ];
  lines.push('Reply as JSON with these fields, in this order:', ...fields.map((field, i) => `${i + 1}. ${field}`));
  if (rejected) lines.push(`Your last answer was not usable because ${rejected}. Answer again.`);
  // The resident's own (learned) answer to an invitation, already made: the words follow it.
  if (decided === true) lines.push('They are asking you to come along with them, and you have decided to go: say yes.');
  if (decided === false) lines.push('They are asking you to come along with them, and you have decided not to go right now: say no, in your own way.');
  if (history.length) {
    lines.push('What you two have said so far:');
    for (const turn of history) lines.push(`${turn.from === 'player' ? 'Them' : 'You'}: ${turn.text}`);
  }
  lines.push(said ? `They just said: ${JSON.stringify(said)}` : 'They have just walked up to you and said hello.');
  // A sale already settled at the till: the words follow it (last, where it is not missed).
  if (sale) lines.push(saleNote(sale));
  return lines.join('\n');
}

// The second step, while the line is being spoken: having said it, what do they now do?
export function buildActionPrompt({ name, said, line, heard, walking, venue }) {
  const actions = actionsFor(walking, venue, heard);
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

export function checkChatLine(line, { names, allowed, fact = null, said = null, last = null, noSale = false }) {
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
  if (DOLLARS.test(text)) return 'it used dollars; money here is pounds and pence (£)';
  if (noSale && PROMISE.test(text)) return 'you said you would get or hand them something, but nothing has been sold';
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
  async read(response, onLine, trace, onText = null) {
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
        onText?.(text);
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
  // decideInvitation, when given, is asked as soon as the model hears an invitation to walk
  // together; it resolves to the resident's own decision (true, false, or null for none), and the
  // reply is then written to match it instead of the model deciding.
  // decideOrder(id), for staff, settles at the till whether the player can buy item `id` (it
  // resolves to { ok, item, reason }); `ordered` is an item asked for at the counter (F), settled
  // before the reply is written.
  async reply(resident, said, { doing, hour, raining, walking = false, onLine = null, trace, signal, venue, decideInvitation = null, decideOrder = null, ordered = null }) {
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
    let decided = null;
    let sale = ordered && decideOrder ? await decideOrder(ordered) : null;
    if (sale) trace?.('order_decided', sale.ok ? sale.item.id : sale.reason);
    for (let attempt = 0; attempt < 2 && !signal?.aborted; attempt++) {
      trace?.('model_attempt', attempt + 1);
      let reply;
      let spoken = null;
      const heardInvitation = new AbortController();
      let wantsToBuy = null;
      const menu = venue?.staff && decideOrder && !sale ? venue.menu : null;
      const noSale = Boolean(venue?.staff) && !sale?.ok;
      try {
        const response = await this.fetcher('http://localhost:11434/api/generate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.any([AbortSignal.timeout(attempt ? 9000 : 20_000), heardInvitation.signal, ...(signal ? [signal] : [])]),
          body: JSON.stringify({
            model: this.model, stream: true, think: false, keep_alive: '30m',
            prompt: buildChatPrompt({ resident, family, facts, history, said, doing, hour, raining, edge, walking, rejected, venue, decided, sale }),
            format: { type: 'object', properties: chatFields(facts, actionsFor(walking, venue), menu), required: Object.keys(chatFields(facts, ACTIONS, menu)) },
            options: { temperature: attempt ? 0.4 : 0.75, num_predict: 180 },
          }),
        });
        if (!response.ok) throw new Error(`model replied ${response.status}`);
        const text = await this.read(response, (line, sofar) => {
          if (signal?.aborted || heardInvitation.signal.aborted) return;
          const field = sofar.slice(0, sofar.search(/"line"\s*:/)).match(/"fact"\s*:\s*(?:"([^"]*)"|(null)(?=\s*[,}]))/);
          if (!field) return; // The fact must precede the line for early validation.
          const factId = field[1] ?? null;
          const fact = facts.find((f) => f.id === factId) ?? null;
          if (factId !== null && !fact) return;
          if (checkChatLine(line, { names, allowed, fact, said, last, noSale })) return;
          spoken = clean(line);
          onLine?.(spoken);
        }, trace, (sofar) => {
          if (spoken || heardInvitation.signal.aborted) return;
          // Something to buy: stop writing, settle it at the till, then say what happens.
          const order = menu && sofar.match(/"heard"\s*:\s*"([^"]*)"/)?.[1] === ASKING && sofar.match(/"order"\s*:\s*"([^"]*)"/)?.[1];
          if (order) { wantsToBuy = order; heardInvitation.abort(); return; }
          if (!decideInvitation || decided !== null) return;
          if (sofar.match(/"heard"\s*:\s*"([^"]*)"/)?.[1] === INVITATION) heardInvitation.abort();
        });
        try { reply = JSON.parse(text); } catch (error) {
          trace?.('parse_error', error.message);
          reply = null;
        }
      } catch (error) {
        if (signal?.aborted) return null;
        if (heardInvitation.signal.aborted && wantsToBuy) {
          sale = await decideOrder(wantsToBuy);
          trace?.('order_decided', sale.ok ? sale.item.id : sale.reason);
          attempt--;
          continue;
        }
        if (heardInvitation.signal.aborted) {
          // Stop writing: the resident decides first, then says it. This does not count as an attempt.
          trace?.('invitation_heard');
          decided = (await decideInvitation()) === true;
          trace?.('invitation_decided', decided);
          attempt--;
          continue;
        }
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
          : checkChatLine(reply.line, { names, allowed, fact, said, last, noSale });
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
      const heard = decided !== null ? INVITATION : HEARD.includes(reply?.heard) ? reply.heard : null;
      // The follow-up they chose with their words, if it fits what was said (walking along needs an
      // invitation; a schema 9 resident has already answered that one itself). Otherwise ask.
      const fits = actionsFor(walking, venue, heard);
      const action = decided !== null ? (decided ? 'walk_with_them' : 'stay')
        : Object.hasOwn(fits, reply?.next) ? reply.next
          : await this.decide({ name: venue?.staff ?? family.name(resident.id), said, line: spoken, heard, walking, signal, venue });
      if (signal?.aborted) return null;
      if (said) this.remember(resident.id, 'player', said);
      this.remember(resident.id, 'resident', spoken);
      applyFeeling(resident, feeling);
      this.status = 'ready';
      const gesture = GESTURES.includes(reply?.gesture) ? reply.gesture : null;
      return { line: spoken, feeling, action, heard, gesture, order: sale?.ok ? sale.item : null };
    }
    if (signal?.aborted) return null;
    this.status = 'rejected output';
    this.rejection = rejected;
    return null;
  }

  // Having said their line, the resident decides what to do (asked while the line is spoken, so
  // it adds no wait before the voice). If that can't be asked, they simply carry on as they were.
  async decide({ name, said, line, heard, walking, signal, venue }) {
    const actions = actionsFor(walking, venue, heard);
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
