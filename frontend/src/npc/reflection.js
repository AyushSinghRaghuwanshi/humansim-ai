import { backgroundFetch, LOCAL_MODEL } from './modelGate.js';
const DAY = 1440;
const MAX_EPISODES = 24;
const OPINION_AGE = 5 * DAY;
const outcomes = new Set(['helped', 'kept promise', 'broke promise']);

export function reflectionEvidence(history, minute) {
  return history.filter((event) => Number.isInteger(event.about) && outcomes.has(event.outcome)
    && event.minute <= minute && minute - event.minute <= DAY)
    .slice(0, MAX_EPISODES);
}

function evidenceScore(events, about, trait) {
  const related = events.filter((event) => event.about === about);
  if (trait === 'helpful') return related.some((event) => event.outcome === 'helped') ? 1 : null;
  if (trait !== 'reliable') return null;
  const promises = related.filter((event) => event.outcome !== 'helped');
  return promises.length ? promises.filter((event) => event.outcome === 'kept promise').length / promises.length : null;
}

export function validateReflections(raw, events) {
  let entries;
  try { entries = JSON.parse(raw).opinions; } catch { return []; }
  if (!Array.isArray(entries)) return [];
  const result = new Map();
  for (const opinion of entries.slice(0, 4)) {
    if (!opinion || !Number.isInteger(opinion.about) || !Number.isFinite(opinion.score)) continue;
    const expected = evidenceScore(events, opinion.about, opinion.trait);
    if (expected == null || opinion.score < 0 || opinion.score > 1 || Math.abs(expected - opinion.score) > 0.2) continue;
    result.set(`${opinion.about}:${opinion.trait}`, { about: opinion.about, trait: opinion.trait, score: opinion.score });
  }
  return [...result.values()];
}

export function knownOpinions(mind, minute) {
  return Object.entries(mind?.beliefs ?? {}).flatMap(([id, belief]) => Object.entries(belief.opinions ?? {})
    .filter(([trait, opinion]) => ['helpful', 'reliable'].includes(trait) && Number.isFinite(opinion?.score)
      && Number.isFinite(opinion?.at) && minute >= opinion.at && minute - opinion.at <= OPINION_AGE)
    .map(([trait, opinion]) => ({ about: Number(id), trait, ...opinion })))
    .sort((a, b) => b.at - a.at).slice(0, 4);
}

export function opinionText(opinion, name) {
  if (opinion.trait === 'helpful') return `In my experience, ${name} is helpful`;
  return opinion.score > 0.65 ? `In my experience, ${name} keeps their promises`
    : opinion.score < 0.35 ? `In my experience, ${name} doesn't always keep their promises`
      : `I've had mixed experiences with ${name} keeping promises`;
}

export class NightlyReflection {
  constructor(world, { fetcher = backgroundFetch } = {}) {
    this.world = world;
    this.fetcher = fetcher;
    this.busy = false;
    this.retryAt = 0;
  }

  async update() {
    const w = this.world;
    if (this.busy || performance.now() < this.retryAt || w.minute % DAY < 22 * 60) return;
    const day = Math.floor(w.minute / DAY);
    const resident = w.residents.find((r) => w.minds[r.id].reflectedDay !== day && reflectionEvidence(w.minds[r.id].history, w.minute).length);
    if (!resident) return;
    const mind = w.minds[resident.id];
    const evidence = reflectionEvidence(mind.history, w.minute);
    this.busy = true;
    try {
      const format = {
        type: 'object',
        properties: { opinions: { type: 'array', maxItems: 4, items: {
          type: 'object',
          properties: { about: { enum: [...new Set(evidence.map((entry) => entry.about))] },
            trait: { enum: ['helpful', 'reliable'] }, score: { type: 'number', minimum: 0, maximum: 1 } },
          required: ['about', 'trait', 'score'], additionalProperties: false,
        } } },
        required: ['opinions'], additionalProperties: false,
      };
      const prompt = [
        'Summarise the evidence as opinions about people in this JSON format.',
        'Example: if person 5 missed one promise and kept one, and person 8 helped,',
        'reply {"opinions":[{"about":5,"trait":"reliable","score":0.5},{"about":8,"trait":"helpful","score":1}]}',
        'Use only ids in the real evidence below. Reliable is the fraction of promises kept.',
        'Helpful has score 1 if they helped. Omit unsupported opinions.',
        `Evidence: ${JSON.stringify(evidence.map(({ about, outcome }) => ({ about, outcome })))}`,
      ].join('\n');
      const response = await this.fetcher('http://localhost:11434/api/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: LOCAL_MODEL, prompt, stream: false, format,
          options: { temperature: 0, num_predict: 260 } }),
        signal: AbortSignal.timeout(16000),
      });
      if (!response.ok) throw new Error('Local reflection model unavailable');
      const entries = validateReflections((await response.json()).response, evidence);
      for (const { about, trait, score } of entries) {
        const belief = w.belief(mind, about);
        (belief.opinions ??= {})[trait] = { score, at: w.minute };
      }
      mind.reflectedDay = day;
    } catch {
      this.retryAt = performance.now() + 30_000;
    } finally {
      this.busy = false;
    }
  }
}
