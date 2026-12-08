import { DOLLARS } from '../economy/rules.js';
import { backgroundFetch, LOCAL_MODEL } from './modelGate.js';
// Residents talking to each other. When two residents stop to chat near the camera, they have a
// short conversation about something one of them actually knows: family news, a shut café, a
// friend who is unwell, how their day is going. The words come from British-English templates,
// or from the optional local LLM, which gets the same facts and must stay inside them.
//
// What a conversation can change is fixed in code, not chosen by the model: the listener hears
// the news (an episode in their mind), and the tone moves the relationship a little. The model
// only picks which of the offered facts to talk about, the tone, and the words; the validator
// rejects invented people and lines that drop the chosen fact, and the template version is used
// instead. You overhear conversations within earshot; with voices on (V) they are spoken aloud.

import { knownOpinions, opinionText } from './reflection.js';

const TONES = ['warm', 'neutral', 'tense'];
const EARSHOT = 14;
const REPEAT_MINUTES = 45;
const pick = (items, rand) => items[Math.floor(rand() * items.length) % items.length];
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// What a speaker can bring up with a listener, most interesting first. Each fact has an id the
// model must cite, a keyword a line about it must contain, and who it is about.
export function conversationFacts(world, family, speaker, listener, { raining = false } = {}) {
  const facts = [];
  const first = (id) => family?.first(id) ?? `Resident ${id + 1}`;
  const day = 1440;
  for (const e of family?.timeline ?? []) {
    if (e.secret || world.minute - e.minute > day) continue;
    if (e.a !== speaker.id && e.b !== speaker.id) continue;
    if (!['engaged', 'married', 'baby', 'expecting', 'living together', 'split', 'together'].includes(e.kind)) continue;
    const other = e.a === speaker.id ? e.b : e.a;
    const keyword = { engaged: 'engaged', married: 'married', baby: 'baby', expecting: 'baby', 'living together': 'moved in', split: 'split', together: first(other) }[e.kind];
    facts.push({ id: `news-${facts.length}`, kind: 'news', news: e.kind, keyword, about: other, text: e.text });
  }
  for (const m of speaker.memories) {
    if ((m.kind === 'closed' || m.kind === 'closure report') && world.memoryWeight(m) >= 0.3) {
      const place = world.places.get(m.who)?.name;
      if (!place || facts.some((f) => f.kind === 'closure')) continue;
      const keyword = place.replace(/\s+\d+$/, '');
      facts.push({ id: `closure-${facts.length}`, kind: 'closure', keyword, place: keyword, text: `${keyword} is shut${m.kind === 'closure report' && m.source != null ? ` (heard from ${first(m.source)})` : ''}` });
    }
  }
  const mind = world.minds?.[speaker.id];
  for (const opinion of knownOpinions(mind, world.minute)) {
    if (opinion.about === listener.id) continue;
    const keyword = first(opinion.about);
    facts.push({ id: `opinion-${facts.length}`, kind: 'opinion', keyword, about: opinion.about, text: opinionText(opinion, keyword) });
  }
  for (const [oid, b] of Object.entries(mind?.beliefs ?? {})) {
    const id = Number(oid);
    if (id === listener.id || !(b.unwell > 0.3) || world.minute - b.unwellAt > day / 2) continue;
    facts.push({ id: `unwell-${facts.length}`, kind: 'unwell', keyword: first(id), about: id, text: `${first(id)} is unwell` });
    break;
  }
  const kids = family?.kidsOf(speaker.id) ?? [];
  if (kids.length) {
    const k = kids[0];
    facts.push({ id: `kids-${facts.length}`, kind: 'kids', keyword: k.first, text: `${first(speaker.id)}'s ${k.gender === 'f' ? 'daughter' : 'son'} ${k.first} is ${k.age === 0 ? 'a new baby' : `${k.age}`}` });
  }
  if (speaker.fatigue > 0.6) facts.push({ id: `tired-${facts.length}`, kind: 'tired', keyword: 'tired', text: `${first(speaker.id)} is worn out` });
  else if (speaker.workDone > 0.9) facts.push({ id: `work-${facts.length}`, kind: 'work', keyword: 'work', text: `${first(speaker.id)} has finished work for the day` });
  if (raining) facts.push({ id: `weather-${facts.length}`, kind: 'weather', keyword: 'rain', text: 'it is raining' });
  return facts;
}

// How the two know each other, as the model and the templates see it.
export function bond(world, family, a, b) {
  const c = family?.couple(a.id, b.id);
  if (c) return c.status === 'dating' ? 'going out together' : c.status === 'married' ? 'married' : c.status;
  if (family?.people[a.id]?.exes.includes(b.id)) return 'exes';
  const h = family?.household(a.id);
  if (h && h.members.includes(b.id)) return 'flatmates';
  const f = a.relationships[b.id]?.friendship ?? 0;
  return f > 0.45 ? 'good friends' : f > 0.15 ? 'acquaintances' : 'neighbours who barely know each other';
}

// ---- template conversations (British English) ----
const OPEN = {
  warm: ['Alright, love?', 'Oh hiya! How are you doing?', 'There you are! You alright?'],
  neutral: ['Morning.', 'Alright?', 'Hiya.'],
  tense: ['Oh. It\'s you.', 'Hi.', 'Right.'],
};
const REPLY_OPEN = { warm: ['Not bad, ta. You?', 'Can\'t complain! You?'], neutral: ['Fine, thanks.', 'Alright. You?'], tense: ['What do you want?', 'Yeah. Fine.'] };

function templateLines(fact, A, B, tone, rand) {
  const o = pick(OPEN[tone], rand);
  const r = pick(REPLY_OPEN[tone], rand);
  if (!fact) {
    return [[A, o], [B, r], [A, pick(['Same old, same old.', 'Busy day. Anyway, best crack on.', 'Could murder a cup of tea, honestly.'], rand)]];
  }
  const k = fact.keyword;
  const lines = {
    news: {
      engaged: [[A, o], [B, r], [A, 'Guess what. We got engaged!'], [B, pick(['Oh my days, congratulations!', 'No way! That\'s brilliant news.'], rand)]],
      married: [[A, o], [B, r], [A, 'We only went and got married!'], [B, 'Congratulations, the pair of you!']],
      baby: [[A, o], [B, 'Look at you, beaming. The baby?'], [A, 'Yeah, the baby\'s here. Shattered, mind.'], [B, 'Aw, that\'s lovely. Give us a shout if you need anything.']],
      expecting: [[A, o], [B, r], [A, 'Can you keep a secret? We\'re having a baby.'], [B, 'Oh, that\'s wonderful! Congratulations!']],
      'living together': [[A, o], [B, r], [A, 'We\'ve moved in together, finally.'], [B, 'About time! Hope you\'ve sorted the washing-up rota.']],
      split: [[A, o], [B, 'You look a bit down. Everything alright?'], [A, 'We split up. Bit of a rough one.'], [B, 'Oh, I\'m so sorry. Fancy a brew and a chat?']],
    },
    closure: [[A, o], [B, r], [A, `Don't bother with ${k}, it's shut.`], [B, pick([`Shut? ${k}? Typical. Cheers for the heads-up.`, `Ah, thanks. I'd have gone straight to ${k}.`], rand)]],
    unwell: [[A, o], [B, r], [A, `Have you heard? ${k}'s not well.`], [B, `Oh no. I'll pop round and check on ${k}.`]],
    kids: [[A, o], [B, `How's ${k} getting on?`], [A, pick([`${k}'s doing great, keeps me on my toes.`, `${k}? Running rings round me, as usual.`], rand)], [B, 'Bless. They grow up so fast.']],
    tired: [[A, o], [B, r], [A, 'Honestly, I\'m so tired I could sleep standing up.'], [B, 'Get yourself home and put the kettle on.']],
    work: [[A, o], [B, r], [A, 'Finally done with work for the day.'], [B, 'Lucky you. Enjoy your evening.']],
    weather: [[A, o], [B, 'Grim out, isn\'t it?'], [A, 'This rain. Absolutely chucking it down.'], [B, 'Typical. Should\'ve brought a brolly.']],
  }[fact.kind];
  const chosen = Array.isArray(lines) ? lines : lines?.[fact.news] ?? null;
  return chosen ?? [[A, o], [B, r], [A, `By the way: ${fact.text}.`]];
}

// ---- the local model ----
export function buildConversationPrompt(ctx) {
  const who = (p, label) => `${label}: ${p.name}, ${p.age}, ${p.occupation.toLowerCase()}, ${p.manner}${p.mood ? `, ${p.mood}` : ''}.`;
  return [
    'Write a short, natural conversation between two people in a British town, in British English.',
    who(ctx.A, 'A'), who(ctx.B, 'B'),
    `They are ${ctx.bond}.`,
    'Things A could bring up (use the id):',
    ...ctx.facts.map((f) => `[${f.id}] ${f.text}`),
    '[small talk] nothing in particular',
    ctx.facts.length ? 'A brings up one of the numbered items (prefer the first) and B reacts to it. Use small talk only if nothing fits.' : 'They just make small talk.',
    'Rules: 2 to 4 lines, alternating speakers, each under 20 words. Only mention A, B and people or places in the list. Do not invent news.',
    'Reply with JSON only: {"topic": "<one id from the list>", "tone": "warm|neutral|tense", "lines": [{"speaker": "A", "text": "..."}, {"speaker": "B", "text": "..."}]}',
  ].join('\n');
}

// Returns {topic, tone, lines} or null. knownNames: first names of everyone in town.
export function validateConversation(raw, ctx, knownNames = []) {
  let reply;
  try {
    reply = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!reply || !Array.isArray(reply.lines) || reply.lines.length < 2 || reply.lines.length > 6) return null;
  const tone = TONES.includes(reply.tone) ? reply.tone : 'neutral';
  const ids = new Set([...ctx.facts.map((f) => f.id), 'small talk']);
  // Small models often name an option by its label instead of its id ("nothing in particular",
  // "[closure-0]", or the fact's own text): map those back; anything else is rejected.
  const said = String(reply.topic ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  const topic = ids.has(said) ? said
    : ['nothing in particular', 'small_talk', 'smalltalk', 'none'].includes(said) ? 'small talk'
      : ctx.facts.find((f) => f.text.toLowerCase() === said)?.id ?? null;
  if (!topic) return null;
  const lines = [];
  for (const [i, line] of reply.lines.entries()) {
    if (!line || !['A', 'B'].includes(line.speaker) || typeof line.text !== 'string') return null;
    const text = line.text.trim();
    if (!text || text.length > 160 || DOLLARS.test(text)) return null;
    if (i > 0 && line.speaker === reply.lines[i - 1].speaker) return null;
    lines.push({ speaker: line.speaker, text });
  }
  const all = lines.map((l) => l.text).join(' ');
  const fact = ctx.facts.find((f) => f.id === topic);
  if (fact && !all.toLowerCase().includes(fact.keyword.toLowerCase())) return null; // dropped the point
  // Invented people: a known resident's first name that is neither speaker nor in the facts.
  const allowed = new Set([ctx.A.first, ctx.B.first, ...ctx.facts.map((f) => f.text)].join(' ').toLowerCase().split(/[^a-z']+/));
  for (const name of knownNames) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(all) && !allowed.has(name.toLowerCase())) return null;
  }
  return { topic, tone, lines };
}

export class ConversationModel {
  constructor({ url = 'http://localhost:11434', model = LOCAL_MODEL, timeoutMs = 9000, fetcher = backgroundFetch } = {}) {
    Object.assign(this, { url, model, timeoutMs, fetcher });
    this.busy = false;
    this.stats = { asked: 0, used: 0, rejected: 0, failed: 0 };
    this.retryAt = 0;
  }

  async converse(ctx, knownNames) {
    if (this.busy || performance.now() < this.retryAt) return null;
    this.busy = true;
    this.stats.asked++;
    try {
      const response = await this.fetcher(`${this.url}/api/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, prompt: buildConversationPrompt(ctx), format: 'json', stream: false, options: { temperature: 0.8, num_predict: 260 } }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const valid = validateConversation((await response.json()).response, ctx, knownNames);
      this.stats[valid ? 'used' : 'rejected']++;
      return valid;
    } catch {
      this.stats.failed++;
      this.retryAt = performance.now() + 30000;
      return null;
    } finally {
      this.busy = false;
    }
  }
}

const manner = (t) => `${t[2] > 0.6 ? 'chatty' : t[2] < 0.35 ? 'quiet' : 'friendly enough'}${t[3] > 0.65 ? ' and kind' : t[3] < 0.3 ? ' and blunt' : ''}`;

export class Conversations {
  // together(a, b): whether two residents chose to be at the same meetup (community models).
  constructor({ world, family, rand = Math.random, model = new ConversationModel(), requireModel = false, together = null }) {
    Object.assign(this, { world, family, rand, model, requireModel, together });
    this.last = new Map();
    this.recent = [];
    this.playing = null;
    this.checkLeft = 0;
  }

  context(a, b, raining) {
    const person = (r) => ({
      id: r.id, name: this.family?.name(r.id) ?? `Resident ${r.id + 1}`, first: this.family?.first(r.id) ?? `Resident ${r.id + 1}`,
      age: r.age, occupation: r.occupation, manner: manner(r.traits),
      mood: r.stress > 0.5 ? 'stressed' : r.happiness > 0.7 ? 'cheerful' : r.fatigue > 0.6 ? 'tired' : '',
    });
    return { A: person(a), B: person(b), bond: bond(this.world, this.family, a, b), facts: conversationFacts(this.world, this.family, a, b, { raining }).slice(0, 5) };
  }

  // The tone follows how they get on: conflict makes it tense, friendship warm.
  tone(a, b) {
    const e = a.relationships[b.id];
    if ((e?.conflict ?? 0) > 0.35) return 'tense';
    return (e?.friendship ?? 0) > 0.35 ? 'warm' : 'neutral';
  }

  start(a, b, { raining = false, useModel = false, onLine = null } = {}) {
    const ctx = this.context(a, b, raining);
    const fact = ctx.facts[0] ?? null;
    const tone = this.tone(a, b);
    const lines = templateLines(fact, 'A', 'B', tone, this.rand).map(([s, text]) => ({ speaker: s, text }));
    const convo = { minute: this.world.minute, a: a.id, b: b.id, ctx, topic: fact?.id ?? 'small talk', tone, lines, by: 'templates', applied: false };
    this.last.set(pairKey(a.id, b.id), this.world.minute);
    this.apply(convo);
    this.remember(convo);
    if (useModel) {
      const names = this.family ? [...new Set(this.family.people.map((p) => p.first))] : [];
      this.model.converse(ctx, names).then((reply) => {
        if (!reply) return;
        convo.lines = reply.lines;
        convo.tone = reply.tone;
        convo.topic = reply.topic;
        convo.by = `local LLM (${this.model.model})`;
        onLine?.(convo, true);
      });
    }
    return convo;
  }

  // Fixed effects: hearing the news, and the tone nudging the relationship. Applied once.
  apply(convo) {
    if (convo.applied) return;
    convo.applied = true;
    const w = this.world;
    const [a, b] = [w.residents[convo.a], w.residents[convo.b]];
    const fact = convo.ctx.facts.find((f) => f.id === convo.topic);
    if (fact && ['news', 'unwell', 'closure'].includes(fact.kind)) w.rememberEpisode?.(b, `heard from ${convo.ctx.A.first} that ${fact.text}`);
    const change = { warm: 0.03, neutral: 0.01, tense: -0.03 }[convo.tone];
    for (const [x, y] of [[a, b], [b, a]]) {
      w.relationship?.(x, y.id, change);
      const edge = x.relationships[y.id];
      if (edge && convo.tone === 'tense') edge.conflict = clip(edge.conflict + 0.04);
      x.loneliness = Math.max(0, x.loneliness - 0.04);
    }
  }

  remember(convo) {
    this.recent.unshift(convo);
    if (this.recent.length > 30) this.recent.pop();
  }

  recentFor(id) { return this.recent.filter((c) => c.a === id || c.b === id); }

  // Pairs who have stopped to chat (both socialising, within talking distance, outdoors), near
  // the focus point: with models that choose whom to socialise with, they chose each other or
  // came to the same meetup. One new conversation at a time.
  update(seconds, focus, { raining = false, useModel = false, listener = null, onLine = null } = {}) {
    this.checkLeft -= seconds;
    if (this.playing) this.play(seconds, listener, onLine);
    if (this.checkLeft > 0 || this.playing || (this.requireModel && (!useModel || this.model.busy))) return;
    this.checkLeft = 1;
    const w = this.world;
    const talkers = w.residents.filter((r) => !r.unavailable && !r.indoors && r.action === 5 && r.reached && focus && range(r, focus) < 35);
    for (const a of talkers) {
      const b = talkers.find((o) => o.id > a.id && range(a, o) < 3.2 && (!w.explicitChoices
        || (w.selected.get(a.id) === o.id && w.selected.get(o.id) === a.id) || this.together?.(a, o)));
      if (!b || w.minute - (this.last.get(pairKey(a.id, b.id)) ?? -1e9) < REPEAT_MINUTES) continue;
      if (this.requireModel) {
        const ctx = this.context(a, b, raining);
        const names = this.family ? [...new Set(this.family.people.map((p) => p.first))] : [];
        this.last.set(pairKey(a.id, b.id), w.minute);
        this.model.converse(ctx, names).then((reply) => {
          if (!reply || a.unavailable || b.unavailable || a.indoors || b.indoors || range(a, b) > 4) return;
          const convo = { minute: w.minute, a: a.id, b: b.id, ctx, ...reply, by: 'local LLM', applied: false };
          this.apply(convo);
          this.remember(convo);
          this.playing = { convo, index: 0, left: 0 };
        });
        return;
      }
      // The one with more to say opens.
      const [x, y] = conversationFacts(w, this.family, b, a, { raining }).length > conversationFacts(w, this.family, a, b, { raining }).length ? [b, a] : [a, b];
      const convo = this.start(x, y, { raining, useModel, onLine: (c) => { if (this.playing?.convo === c) this.playing.index = 0; } });
      this.playing = { convo, index: 0, left: 0 };
      return;
    }
  }

  play(seconds, listener, onLine) {
    const p = this.playing;
    p.left -= seconds;
    if (p.left > 0) return;
    const convo = p.convo;
    if (p.index >= convo.lines.length) { this.playing = null; return; }
    const line = convo.lines[p.index++];
    const speaker = this.world.residents[line.speaker === 'A' ? convo.a : convo.b];
    p.left = 1.2 + line.text.length * 0.055;
    const heard = listener && range(speaker, listener) < EARSHOT;
    if (heard) onLine?.(convo, false, line, speaker);
  }
}
