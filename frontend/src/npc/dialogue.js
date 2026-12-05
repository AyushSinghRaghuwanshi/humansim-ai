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

export function composeLine({ resident, style, facts, doing, occupation, stars, hour }, rand) {
  const familiar = (resident.relationships.player?.familiarity ?? 0) > 0.15;
  const friendly = (resident.relationships.player?.friendship ?? 0) > 0.08;
  const tense = resident.fear > 0.4 || stars >= 2;
  const parts = [];
  const grudge = facts.find((f) => f.kind === 'grudge');
  if (grudge) {
    return { text: style.warmth > 0.6 ? "I haven't forgotten what you did. Please, just leave me be."
      : pick(['I remember you. Keep walking.', "You've got a nerve, after last time."], rand), facts: [grudge] };
  }
  if (tense) parts.push(style.nerves > 0.5 ? "Sorry, I'm a bit on edge." : 'Make it quick.');
  else if (style.formality > 0.6) parts.push(hour < 12 ? 'Good morning.' : hour < 18 ? 'Good afternoon.' : 'Good evening.');
  else parts.push(familiar ? pick(['Oh, hi again!', 'Hey, you!'], rand) : pick(['Hey.', 'Hi there.', 'Alright?'], rand));
  if (friendly && style.warmth > 0.5) parts.push('Nice to see a familiar face.');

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
  const need = facts.find((f) => f.kind === 'hungry' || f.kind === 'tired' || f.kind === 'lonely');
  if (need && (style.verbosity > 0.45 || !said.length)) {
    parts.push({ hungry: "I'm starving, I need to eat something.", tired: "I'm worn out, honestly.",
      lonely: "Haven't really talked to anyone today." }[need.kind]);
    said.push(need);
  }
  if (style.verbosity > 0.55 || parts.length < 2) {
    parts.push(style.formality > 0.6 ? `I'm ${doing}, as it happens.` : `Just ${doing}.`);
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
  if (!line || line.length > 240 || /[\n<>{}]|https?:|```/.test(line)) return null;
  if (!INTENTS.includes(reply.intent)) return null;
  // It may not invent closures: any "closed/shut" claim needs a closure fact behind it.
  if (/\b(closed|shut)\b/i.test(line) && !facts.some((f) => f.kind === 'closure')) return null;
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
  constructor({ url = 'http://localhost:11434', model = 'qwen2.5:0.5b', timeoutMs = 6000, fetcher = globalThis.fetch } = {}) {
    Object.assign(this, { url, model, timeoutMs, fetcher });
    this.busy = false;
    this.cache = new Map();
    this.status = 'off';
    this.lastLatencyMs = null;
  }

  // Resolves to a validated reply or null. Never throws and never queues more than one request.
  async rephrase(key, prompt, facts) {
    if (this.cache.has(key)) return this.cache.get(key);
    if (this.busy || !this.fetcher) return null;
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
    } catch {
      this.status = 'unavailable';
      return null;
    } finally {
      this.busy = false;
    }
  }
}

// Optional browser speech with a per-resident voice. Off unless the player turns it on.
export function speak(text, resident) {
  const synth = globalThis.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
  const utterance = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices().filter((v) => v.lang?.startsWith('en'));
  if (voices.length) utterance.voice = voices[resident.id % voices.length];
  utterance.pitch = 0.8 + resident.traits[2] * 0.4;
  utterance.rate = 0.85 + resident.traits[2] * 0.25 + resident.traits[4] * 0.1;
  synth.cancel();
  synth.speak(utterance);
  return true;
}
