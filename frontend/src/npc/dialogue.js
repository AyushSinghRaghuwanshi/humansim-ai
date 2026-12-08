import { backgroundFetch, LOCAL_MODEL } from './modelGate.js';
import { naturalVoice } from './naturalVoice.js';
import { DOLLARS, spokenMoney } from '../economy/rules.js';
// What residents say. Every line is built from the speaker's own state: personality shapes how
// they talk, and their memories, needs, mood and history with the player decide what they talk
// about. A resident can only mention a closure or a hazard they saw themselves or were told about,
// and they say which.
//
// An optional local model (Ollama) can rephrase the same grounded facts. It never sees anything
// the resident doesn't know, never blocks the game, and can't change the world: its proposed
// intent is checked against a fixed list and is only displayed.

const pick = (items, rand) => items[Math.floor(rand() * items.length) % items.length];

export function speechStyle(traits) {
  const [openness, conscientious, extravert, agreeable, neurotic] = traits;
  return {
    formality: conscientious * 0.7 + (1 - extravert) * 0.3, // "Good afternoon" vs "Hey"
    warmth: agreeable,
    verbosity: extravert * 0.6 + openness * 0.4, // how much they volunteer
    nerves: neurotic,
    disclosure: (agreeable + extravert) / 2, // willingness to pass on what they know
  };
}

// The facts a resident may draw on, most pressing first. Each fact says where it came from.
export function groundedFacts(resident, society, names) {
  const facts = [];
  const player = resident.relationships.player;
  if ((player?.conflict ?? 0) > 0.28 || resident.memories.some((m) => m.kind === 'harm' && m.who === 'player')) {
    facts.push({ kind: 'grudge', source: 'self' });
  }
  for (const m of resident.memories) {
    if ((m.kind === 'closed' || m.kind === 'closure report') && society.memoryWeight(m) >= 0.3) {
      const place = society.places.get(m.who)?.name ?? 'the café round the corner';
      facts.push({ kind: 'closure', place, source: m.kind === 'closed' ? 'self' : names(m.source) });
    }
    if ((m.kind === 'danger' || m.kind === 'warning') && society.minute - m.at < 120 && society.memoryWeight(m) > 0.3) {
      facts.push({ kind: 'danger', source: m.kind === 'danger' ? 'self' : names(m.source) });
    }
  }
  if (resident.hunger > 0.6) facts.push({ kind: 'hungry', source: 'self' });
  if (resident.fatigue > 0.65 || resident.energy < 0.3) facts.push({ kind: 'tired', source: 'self' });
  if (resident.loneliness > 0.6) facts.push({ kind: 'lonely', source: 'self' });
  if (resident.workDone > 0.9) facts.push({ kind: 'work done', source: 'self' });
  // Keep one of each kind, in the order found.
  const seen = new Set();
  return facts.filter((f) => !seen.has(f.kind) && seen.add(f.kind));
}

// Four registers, so a reserved accountant and a chatty designer don't sound alike.
export function register(style) {
  if (style.formality > 0.62) return 'formal';
  if (style.verbosity < 0.35) return 'terse';
  if (style.warmth > 0.6) return 'warm';
  return 'casual';
}

const OPENERS = {
  formal: { morning: ['Good morning.', 'Morning. Lovely to see you.'], afternoon: ['Good afternoon.', 'Hello, how do you do?'],
    evening: ['Good evening.', "Evening. Getting late, isn't it?"] },
  casual: { any: ['Hey.', 'Hi there.', 'Alright?', 'Oh, hey.', 'Yo.'] },
  terse: { any: ['Hm?', 'Yes?', 'Hi.', 'What is it?'] },
  warm: { any: ['Oh, hello!', 'Hi! Nice day for it.', 'Hello there, you alright?', 'Hey, lovely to see someone.'] },
};
const AGAIN = {
  formal: ['Ah, we meet again.', 'Hello again.'], casual: ['Oh, hi again!', 'Hey, you!', 'You again, ha.'],
  terse: ['You again.', 'Hi again.'], warm: ["Oh, it's you! Hello again!", 'There you are again!'],
};
const NERVES = { formal: "Forgive me, I'm a little on edge.", casual: 'Sorry, bit jumpy right now.', terse: 'Make it quick.',
  warm: "Sorry, I'm a bit shaken, to be honest." };
const NEEDS = {
  hungry: { formal: 'I really must find something to eat.', casual: "I'm starving, need food.", terse: 'Hungry.', warm: "Ooh, I'm famished, I need a bite." },
  tired: { formal: "I'm rather tired today.", casual: "I'm wiped out, honestly.", terse: 'Tired.', warm: "I'm so tired, I could nap on a bench." },
  lonely: { formal: "I've hardly spoken to anyone today.", casual: "Haven't really talked to anyone today.", terse: 'Quiet day.',
    warm: "It's nice to talk, it's been a lonely day." },
  'work done': { formal: 'My work is done for the day, thankfully.', casual: 'Done with work, finally.', terse: "Work's done.",
    warm: 'Finished work! Feels good.' },
};
const MOOD = {
  happy: { formal: 'All is well, thank you.', casual: 'Good day so far.', terse: 'Fine.', warm: "I'm having a lovely day, actually." },
  stressed: { formal: "It's been a trying day.", casual: 'Rough day, honestly.', terse: 'Busy.', warm: "Bit of a stressful one today, if I'm honest." },
};
// Small talk that follows a strong trait: [trait index, threshold, lines].
const INTERESTS = [
  [0, 0.65, ['Have you seen the park lately? Always something new there.', 'I keep meaning to try somewhere new for lunch.']],
  [2, 0.65, ['Everyone seems to be out today.', 'I was hoping to catch up with friends later.']],
  [1, 0.65, ['Got a lot on my list today.', 'I like to keep to my schedule.']],
  [4, 0.65, ['Streets feel a bit tense lately.', 'I try not to stay out too late.']],
];
const DOING = { formal: (d) => `I'm ${d}, as it happens.`, casual: (d) => `Just ${d}.`, terse: (d) => `${d[0].toUpperCase()}${d.slice(1)}.`,
  warm: (d) => `I'm ${d}, nothing exciting!` };

export function composeLine({ resident, style, facts, doing, occupation, stars, hour }, rand) {
  const familiar = (resident.relationships.player?.familiarity ?? 0) > 0.15;
  const friendly = (resident.relationships.player?.friendship ?? 0) > 0.08;
  const tense = resident.fear > 0.4 || stars >= 2;
  const voice = register(style);
  const parts = [];
  const grudge = facts.find((f) => f.kind === 'grudge');
  if (grudge) {
    return { text: style.warmth > 0.6 ? "I haven't forgotten what you did. Please, just leave me be."
      : pick(['I remember you. Keep walking.', "You've got a nerve, after last time."], rand), facts: [grudge] };
  }
  if (tense) parts.push(NERVES[voice]);
  else if (familiar) parts.push(pick(AGAIN[voice], rand));
  else {
    const bank = OPENERS[voice];
    parts.push(pick(bank.any ?? bank[hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'], rand));
  }
  if (friendly && style.warmth > 0.5 && !tense) parts.push('Nice to see a familiar face.');

  const said = [];
  const share = facts.filter((f) => f.kind === 'closure' || f.kind === 'danger');
  if (share.length && style.disclosure > 0.3) {
    const f = share[0];
    const how = f.source === 'self' ? 'I saw it myself' : `${f.source} told me`;
    parts.push(f.kind === 'closure'
      ? `Don't bother with ${f.place}, it's shut. ${how}.`
      : `Watch yourself, there was trouble near here. ${how}.`);
    said.push(f);
  }
  const need = facts.find((f) => NEEDS[f.kind]);
  if (need && (style.verbosity > 0.45 || !said.length)) {
    parts.push(NEEDS[need.kind][voice]);
    said.push(need);
  }
  const room = voice !== 'terse' && parts.length < 4;
  if (room && !tense && style.verbosity > 0.5) {
    if (resident.happiness > 0.7) parts.push(MOOD.happy[voice]);
    else if (resident.stress > 0.5) parts.push(MOOD.stressed[voice]);
  }
  if (room && style.verbosity > 0.6 && rand() < 0.6) {
    const topics = INTERESTS.filter(([trait, above]) => resident.traits[trait] > above).flatMap(([, , lines]) => lines);
    if (topics.length) parts.push(pick(topics, rand));
  }
  if (style.verbosity > 0.55 || parts.length < 2) {
    parts.push(DOING[voice](doing));
    if (style.verbosity > 0.7 && occupation) parts.push(`Work as ${/^[AEIOU]/.test(occupation) ? 'an' : 'a'} ${occupation.toLowerCase()}, keeps me busy.`);
  }
  return { text: parts.join(' '), facts: said };
}

const INTENTS = ['chat', 'warn', 'ask for help', 'end conversation'];

// Strict checks on anything the model returns. Bad output falls back to the procedural line.
export function validateModelReply(raw, facts) {
  let reply;
  try {
    reply = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  const line = typeof reply?.line === 'string' ? reply.line.trim() : '';
  if (!line || line.length > 240 || /[\n<>{}]|https?:|```/.test(line) || DOLLARS.test(line)) return null;
  if (!INTENTS.includes(reply.intent)) return null;
  // It may not invent closures: any "closed/shut" claim needs a closure fact behind it.
  if (/\b(closed|shut)\b/i.test(line) && !facts.some((f) => f.kind === 'closure')) return null;
  // And it may not drop what matters (evaluation/evaluate_dialogue.mjs: the 1.5B model left the
  // key fact out of most replies). A known closure must name the café; recent trouble must be
  // mentioned. Otherwise the procedural line, which always includes them, is used.
  const closure = facts.find((f) => f.kind === 'closure');
  if (closure && !line.toLowerCase().includes(closure.place.toLowerCase().replace(/ \d+$/, ''))) return null;
  if (facts.some((f) => f.kind === 'danger') && !/\b(trouble|careful|watch|danger|safe)\b/i.test(line)) return null;
  return { line, intent: reply.intent };
}

export function buildPrompt({ name, occupation, doing, style, facts, mood }) {
  // Only structured state goes in: the player can't type into this prompt.
  return [
    'You voice one resident of a small fictional town in a video game. Reply with JSON only:',
    `{"line": "<one or two short spoken sentences>", "intent": one of ${JSON.stringify(INTENTS)}}.`,
    'Use only the facts given. Do not invent places, people or events.',
    `Resident: ${name}, ${occupation}. Currently: ${doing}.`,
    `Speaking style: formality ${style.formality.toFixed(1)}, warmth ${style.warmth.toFixed(1)}, talkativeness ${style.verbosity.toFixed(1)}.`,
    `Mood: ${Object.entries(mood).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}.`,
    `Facts they know: ${facts.length ? JSON.stringify(facts) : 'nothing notable'}.`,
    'They are greeting the player.',
  ].join('\n');
}

// One shared, optional local model with a single-request queue, a timeout and a cache.
export class LocalVoice {
  constructor({ url = 'http://localhost:11434', model = LOCAL_MODEL, timeoutMs = 6000, fetcher = backgroundFetch } = {}) {
    Object.assign(this, { url, model, timeoutMs, fetcher });
    this.busy = false;
    this.cache = new Map();
    this.status = 'off';
    this.lastLatencyMs = null;
  }

  // Resolves to a validated reply or null. Never throws and never queues more than one request.
  async rephrase(key, prompt, facts) {
    if (this.cache.has(key)) return this.cache.get(key);
    if (this.busy || !this.fetcher) {
      this.status = this.fetcher ? 'busy' : 'off';
      return null;
    }
    this.busy = true;
    const started = performance.now();
    try {
      const response = await this.fetcher(`${this.url}/api/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, prompt, format: 'json', stream: false, options: { temperature: 0.7, num_predict: 80 } }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const reply = validateModelReply((await response.json()).response, facts);
      this.status = reply ? 'ready' : 'rejected output';
      this.lastLatencyMs = performance.now() - started;
      if (reply) {
        this.cache.set(key, reply);
        if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value);
      }
      return reply;
    } catch (error) {
      this.status = error?.name === 'TimeoutError' ? 'timed out' : error instanceof TypeError ? 'unreachable' : 'unavailable';
      return null;
    } finally {
      this.busy = false;
    }
  }
}

// Voices that come with Windows, Edge and Chrome, by the name they report, so a woman resident
// gets a woman's voice. British voices first; any English voice is the fallback.
const FEMALE_VOICES = /hazel|susan|libby|sonia|maisie|mia|abbi|bella|hollie|olivia|kate|serena|martha|female|zira|aria|jenny|emma|natasha|clara/i;
const MALE_VOICES = /george|ryan|thomas|alfie|elliot|ethan|noah|oliver|arthur|daniel|male|david|mark|guy|william|james/i;

export function pickVoice(voices, gender, id = 0) {
  const english = voices.filter((v) => v.lang?.startsWith('en'));
  const british = english.filter((v) => /en[-_]GB/i.test(v.lang));
  const wanted = gender === 'f' ? FEMALE_VOICES : gender === 'm' ? MALE_VOICES : null;
  for (const pool of [british, english]) {
    const matching = wanted ? pool.filter((v) => wanted.test(v.name) && !(gender === 'm' && /female/i.test(v.name))) : pool;
    if (matching.length) return matching[id % matching.length];
  }
  return british[id % (british.length || 1)] ?? english[id % (english.length || 1)] ?? null;
}

// How long browser speech gets to start before it is tried once more, then given up on.
export const BROWSER_START_MS = 2500;
// Chrome drops an utterance spoken straight after cancel(); a short gap avoids it.
const AFTER_CANCEL_MS = 80;

// The browser's own voices: instant, but flatter than the natural voice. Chrome sometimes never
// starts an utterance (no start, end or error event); a watchdog cancels and tries once more,
// then calls onNoStart (or finishes with an error).
function browserSpeak(text, resident, { gender, queue, localOnly, onStart, finish, signal, onNoStart = null }) {
  const synth = globalThis.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  const voice = pickVoice(localOnly ? voices.filter((candidate) => candidate.localService) : voices, gender, resident.id);
  if (localOnly && !voice) return false;
  if (voice) { utterance.voice = voice; utterance.lang = voice.lang; } else utterance.lang = 'en-GB';
  utterance.pitch = 0.85 + resident.traits[2] * 0.3;
  utterance.rate = 0.9 + resident.traits[2] * 0.2 + resident.traits[4] * 0.08;
  let started = false;
  let stopped = false;
  let tries = 0;
  let watchdog = null;
  let gap = null;
  utterance.onstart = () => { started = true; clearTimeout(watchdog); onStart?.('Browser speech'); };
  utterance.onend = () => { clearTimeout(watchdog); if (started) finish(); };
  utterance.onerror = (event) => {
    clearTimeout(watchdog);
    // An utterance cancelled before it began is retried by the watchdog, not reported.
    if (started || stopped || !['canceled', 'interrupted'].includes(event.error)) finish(event.error);
  };
  const stop = () => { stopped = true; clearTimeout(watchdog); clearTimeout(gap); synth.cancel(); };
  signal?.addEventListener('abort', stop, { once: true });
  const attempt = () => {
    if (stopped) return;
    tries++;
    synth.resume?.(); // Chrome can be left paused, silently queueing everything
    synth.speak(utterance);
    // Queued lines (overheard chatter) wait their turn, so only the player's own lines are timed.
    if (queue) return;
    watchdog = setTimeout(() => {
      if (started || stopped) return;
      synth.cancel();
      if (tries < 2) { gap = setTimeout(attempt, AFTER_CANCEL_MS); return; }
      if (onNoStart) onNoStart(); else finish('Browser speech did not start');
    }, BROWSER_START_MS);
  };
  if (!queue && (synth.speaking || synth.pending)) {
    synth.cancel();
    gap = setTimeout(attempt, AFTER_CANCEL_MS);
  } else attempt();
  return stop;
}

// How long the player waits for the natural voice before a resident answers in the browser's
// voice instead. The natural voice often takes 3-5 s for the first sentence while the local model
// is busy too; on a slow or battery-saving computer it can take 10-25 s a sentence, and after it
// is too slow once the browser's voice is used for a while.
export const NATURAL_WAIT_MS = 5000;
const SLOW_PAUSE_MS = 5 * 60_000;
let naturalSlowUntil = 0;

// Residents speaking aloud (O turns it off). With the natural voice installed this returns a
// promise that resolves when the first words are heard.
// queue: wait for the current line instead of cutting it off (conversations between residents).
export function speak(text, resident, { gender = null, queue = false, localOnly = false, onStart, onEnd, signal } = {}) {
  if (signal?.aborted) return false;
  text = spokenMoney(text); // "£3.20" is said "3 pounds 20".
  let stops = [];
  let ended = false;
  const finish = (error) => {
    if (ended) return;
    ended = true;
    for (const stop of stops) signal?.removeEventListener('abort', stop);
    onEnd?.(error);
  };
  const hasBrowserVoice = () => Boolean(globalThis.speechSynthesis?.getVoices()
    .some((v) => v.lang?.startsWith('en') && (!localOnly || v.localService)));
  // Natural local voice when the voice server is installed (see naturalVoice.js). With
  // `fallback`, a player's line that is slow to start switches to the browser's voice.
  const natural = (fallback) => {
    let switched = false;
    let heard = false;
    const stopNatural = () => naturalVoice.stop();
    stops.push(stopNatural);
    signal?.addEventListener('abort', stopNatural, { once: true });
    // Only the player's own conversation switches voice; overheard chatter just waits.
    const timer = !fallback || queue || !hasBrowserVoice() ? null : setTimeout(() => {
      if (heard || ended || signal?.aborted) return;
      switched = true;
      naturalSlowUntil = performance.now() + SLOW_PAUSE_MS;
      naturalVoice.stop();
      if (!browser()) finish('No local audio');
    }, NATURAL_WAIT_MS);
    return naturalVoice.speak(text, resident, {
      gender, urgent: !queue,
      onStart(engine) { heard = true; clearTimeout(timer); onStart?.(engine); },
      onEnd(error) { clearTimeout(timer); if (!switched) finish(error); },
    });
  };
  // If the browser's voice never starts, it is not to be relied on: the natural voice (when
  // there is one) says the line after all, late rather than never.
  const browser = () => {
    const onNoStart = naturalVoice.ready ? () => {
      naturalSlowUntil = 0;
      if (!ended && !signal?.aborted) natural(false);
    } : null;
    const stop = browserSpeak(text, resident, { gender, queue, localOnly, onStart, finish, signal, onNoStart });
    if (stop) stops.push(stop);
    return Boolean(stop);
  };
  if (naturalVoice.ready && (performance.now() >= naturalSlowUntil || !hasBrowserVoice())) return natural(true);
  return browser();
}
