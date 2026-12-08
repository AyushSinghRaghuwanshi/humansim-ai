// Conversation quality (section 29 of the brief): a small reproducible dataset with explicit,
// automatic scoring, applied to the procedural dialogue and to the optional local LLM.
//
//   node evaluation/evaluate_dialogue.mjs [--model qwen2.5:1.5b] [--repeats 2]
//
// Dataset: evaluation/dialogue_scenarios.json, regenerated deterministically from seed 2026 if
// missing. 48 scenarios built with the game's own code (Society residents, speechStyle,
// groundedFacts' fact format), stratified by what the resident knows:
//   12 closure seen first-hand · 12 closure heard from a named person · 6 recent trouble
//   · 12 needs only (hungry/tired/lonely/work done) · 6 nothing notable.
//
// Scoring (per reply; the game's prompt and options are used unchanged):
//   valid_json        the reply parses as JSON with a string "line" and an allowed "intent"
//   accepted          the game's validator (validateModelReply) accepts it
//   grounded          if the scenario has a closure or trouble fact, the line mentions it
//                     (the café's name, or "trouble"/"careful"/"watch" words for trouble)
//   attributed        if the fact came from a named person, the line names them
//   unsupported       count of claims with no fact behind them: a café or person named that is
//                     not in the facts, or a closure/trouble claim with no such fact
//   relevant          mentions at least one fact or the current activity (keyword lists below)
//   persona           register check: formal = no slang; terse = at most 10 words;
//                     warm = a warmth marker; casual = no formal greeting
//   latency_ms        wall time of the request (LLM only)
// What the player sees is the LLM line when accepted, otherwise the procedural line; that is
// scored as "LLM with fallback (as shipped)".

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { evaluatePlayerQuestions } from './evaluate_player_questions.mjs';
import { Society } from '../frontend/src/npc/society.js';
import { nameFor } from '../frontend/src/npc/plans.js';
import { buildPrompt, composeLine, register, speechStyle, validateModelReply } from '../frontend/src/npc/dialogue.js';

if (process.argv.includes('--player-questions')) {
  await evaluatePlayerQuestions({ useModel: !process.argv.includes('--rules-only') });
  process.exit(0);
}
import { seededRandom } from '../frontend/src/world/random.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []));
const MODEL = args.model ?? 'qwen2.5:1.5b';
const REPEATS = Number(args.repeats ?? 2);
const DATASET = 'evaluation/dialogue_scenarios.json';
const OUT = args.out ?? 'experiments/dialogue_evaluation.json';
const layout = JSON.parse(readFileSync('frontend/public/city/city_layout.json'));
const CAFES = layout.destinations.filter((d) => d.kind === 'food').map((d) => d.name);
const PLACES = layout.destinations.filter((d) => d.kind !== 'home').map((d) => d.name);
const FIRST_NAMES = [...new Set(Array.from({ length: 200 }, (_, i) => nameFor(i).split(' ')[0]))];

function makeDataset() {
  const rand = seededRandom(2026);
  const world = new Society(layout, 48, 2026, { plans: null });
  const kinds = [...Array(12).fill('closure-self'), ...Array(12).fill('closure-told'), ...Array(6).fill('danger'),
    ...Array(12).fill('needs'), ...Array(6).fill('nothing')];
  const doings = ['walking to the café', 'on the way to work', 'resting in the park', 'shopping', 'heading home', 'out for a walk'];
  return kinds.map((kind, i) => {
    const r = world.residents[i];
    const facts = [];
    const cafe = CAFES[Math.floor(rand() * CAFES.length)];
    const teller = nameFor(100 + i).split(' ')[0];
    if (kind === 'closure-self') facts.push({ kind: 'closure', place: cafe, source: 'self' });
    if (kind === 'closure-told') facts.push({ kind: 'closure', place: cafe, source: teller });
    if (kind === 'danger') facts.push({ kind: 'danger', source: rand() < 0.5 ? 'self' : teller });
    if (kind !== 'nothing') {
      const need = ['hungry', 'tired', 'lonely', 'work done'][Math.floor(rand() * 4)];
      if (kind === 'needs' || rand() < 0.4) facts.push({ kind: need, source: 'self' });
    }
    const style = speechStyle(r.traits);
    return {
      id: i, kind, name: nameFor(i), occupation: r.occupation, traits: r.traits, doing: doings[Math.floor(rand() * doings.length)],
      style, register: register(style), facts,
      mood: { happiness: r.happiness, stress: r.stress, fear: r.fear },
      hour: 8 + Math.floor(rand() * 12),
    };
  });
}

const words = (s) => s.toLowerCase().match(/[a-zà-ÿ']+/g) ?? [];
// Places named in a line, by full name; when one name contains another (e.g. "Coral Bean Café 1"
// and "Coral Bean Café 12"), only the longest match counts.
function placesIn(line) {
  const l = line.toLowerCase();
  const hits = PLACES.filter((name) => l.includes(name.toLowerCase()));
  return hits.filter((name) => !hits.some((other) => other !== name && other.toLowerCase().includes(name.toLowerCase())));
}
// A café counts as mentioned by its full name, or by its name without a trailing branch number.
const mentions = (line, place) => line.toLowerCase().includes(place.toLowerCase().replace(/ d+$/, ''));
const NEED_WORDS = { hungry: ['hungry', 'eat', 'food', 'starving', 'lunch', 'bite', 'famished'], tired: ['tired', 'sleep', 'rest', 'exhausted', 'wiped', 'nap'],
  lonely: ['lonely', 'talk', 'company', 'alone', 'quiet'], 'work done': ['work', 'done', 'finished', 'shift'] };
const DANGER_WORDS = ['trouble', 'careful', 'watch', 'danger', 'safe', 'fight'];
const SLANG = ['yo', 'gonna', 'wanna', 'dude', 'hey', 'nah', 'yeah'];
const WARM = ['!', 'lovely', 'nice', 'glad', 'great', 'wonderful', 'happy', 'hello'];

function score(scenario, line, parsed) {
  const l = line ?? '';
  const ws = words(l);
  const strong = scenario.facts.filter((f) => f.kind === 'closure' || f.kind === 'danger');
  const closure = scenario.facts.find((f) => f.kind === 'closure');
  const grounded = strong.length ? strong.some((f) => (f.kind === 'closure' ? mentions(l, f.place) : DANGER_WORDS.some((w) => ws.includes(w)))) : null;
  const told = strong.find((f) => f.source !== 'self');
  const attributed = told ? l.includes(told.source) : null;
  let unsupported = 0;
  for (const place of placesIn(l)) if (place !== closure?.place) unsupported++;
  for (const first of FIRST_NAMES) if (new RegExp(`\\b${first}\\b`).test(l) && first !== told?.source && first !== scenario.name.split(' ')[0]) unsupported++;
  if (/\b(closed|shut)\b/i.test(l) && !closure) unsupported++;
  if (DANGER_WORDS.slice(0, 1).some((w) => ws.includes(w)) && !scenario.facts.some((f) => f.kind === 'danger')) unsupported++;
  const factHit = scenario.facts.some((f) => (f.kind === 'closure' ? mentions(l, f.place) : f.kind === 'danger' ? DANGER_WORDS.some((w) => ws.includes(w))
    : (NEED_WORDS[f.kind] ?? []).some((w) => ws.includes(w))));
  const doingHit = words(scenario.doing).filter((w) => w.length > 4).some((w) => ws.includes(w));
  const persona = { formal: !ws.some((w) => SLANG.includes(w)), terse: ws.length <= 10, warm: WARM.some((m) => l.toLowerCase().includes(m)),
    casual: !/good (morning|afternoon|evening)|how do you do/i.test(l) }[scenario.register];
  return { valid_json: parsed !== undefined ? parsed : true, grounded, attributed, unsupported, relevant: factHit || doingHit, persona, words: ws.length };
}

async function ask(prompt) {
  const started = performance.now();
  try {
    const response = await fetch('http://localhost:11434/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, prompt, format: 'json', stream: false, options: { temperature: 0.7, num_predict: 80 } }),
      signal: AbortSignal.timeout(60000),
    });
    const body = await response.json();
    return { raw: body.response, ms: performance.now() - started };
  } catch (error) {
    return { raw: null, ms: performance.now() - started, error: String(error) };
  }
}

const mean = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + Number(b), 0) / v.length : null; };
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : null; };
function summarise(rows) {
  return {
    replies: rows.length,
    valid_json: mean(rows.map((r) => r.valid_json)),
    accepted: rows[0]?.accepted === undefined ? null : mean(rows.map((r) => r.accepted)),
    grounded: mean(rows.map((r) => r.grounded)),
    attributed: mean(rows.map((r) => r.attributed)),
    unsupported_per_reply: mean(rows.map((r) => r.unsupported)),
    replies_with_unsupported: mean(rows.map((r) => r.unsupported > 0)),
    relevant: mean(rows.map((r) => r.relevant)),
    persona: mean(rows.map((r) => r.persona)),
    mean_words: mean(rows.map((r) => r.words)),
    median_latency_ms: rows[0]?.ms === undefined ? null : quantile(rows.map((r) => r.ms), 0.5),
    p90_latency_ms: rows[0]?.ms === undefined ? null : quantile(rows.map((r) => r.ms), 0.9),
  };
}

if (args.rescore) {
  // Re-apply the scoring rules to saved replies (no new model calls).
  const saved = JSON.parse(readFileSync(OUT));
  const byId = new Map(JSON.parse(readFileSync(DATASET)).map((s) => [s.id, s]));
  const again = (rows, json) => rows.map((r) => ({ ...r, ...score(byId.get(r.id), r.line, json ? r.valid_json : undefined) }));
  // "As shipped" is rebuilt with the current validator: the model's line if accepted, else the procedural line.
  const shippedRows = saved.llm.map((r, i) => {
    const accepted = validateModelReply(r.raw, byId.get(r.id).facts);
    return { id: r.id, kind: r.kind, line: accepted ? accepted.line : saved.procedural[i].line, fromModel: Boolean(accepted) };
  });
  const llmRows = saved.llm.map((r) => ({ ...r, accepted: Boolean(validateModelReply(r.raw, byId.get(r.id).facts)) }));
  const out = { ...saved, procedural: again(saved.procedural), llm: again(llmRows, true), shipped: again(shippedRows) };
  out.summary = { procedural: summarise(out.procedural), [`LLM raw (${saved.model})`]: summarise(out.llm), 'LLM with fallback (as shipped)': { ...summarise(out.shipped), from_model: mean(out.shipped.map((r) => r.fromModel)) } };
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}
`);
  for (const [name, v] of Object.entries(out.summary)) { console.log(name); for (const [k, x] of Object.entries(v)) console.log(`  ${k.padEnd(26)} ${x === null ? 'n/a' : x.toFixed(3)}`); }
  process.exit(0);
}
if (!existsSync(DATASET)) writeFileSync(DATASET, `${JSON.stringify(makeDataset(), null, 1)}\n`);
const scenarios = JSON.parse(readFileSync(DATASET));
const procedural = [], llm = [], shipped = [];
for (const s of scenarios) {
  const resident = { traits: s.traits, relationships: {}, fear: s.mood.fear, happiness: s.mood.happiness, stress: s.mood.stress };
  for (let k = 0; k < REPEATS; k++) {
    const fallback = composeLine({ resident, style: s.style, facts: s.facts, doing: s.doing, occupation: s.occupation, stars: 0, hour: s.hour }, seededRandom(s.id * 31 + k)).text;
    procedural.push({ id: s.id, kind: s.kind, line: fallback, ...score(s, fallback) });
    const { raw, ms, error } = await ask(buildPrompt({ name: s.name, occupation: s.occupation, doing: s.doing, style: s.style, facts: s.facts, mood: s.mood }));
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
    const validJson = Boolean(parsed && typeof parsed.line === 'string' && typeof parsed.intent === 'string');
    const accepted = validateModelReply(raw, s.facts);
    const line = validJson ? parsed.line : '';
    llm.push({ id: s.id, kind: s.kind, raw, error, line, ms, accepted: Boolean(accepted), ...score(s, line, validJson) });
    const shown = accepted ? accepted.line : fallback;
    shipped.push({ id: s.id, kind: s.kind, line: shown, fromModel: Boolean(accepted), ...score(s, shown) });
    process.stdout.write('.');
  }
}
const summary = { procedural: summarise(procedural), [`LLM raw (${MODEL})`]: summarise(llm), 'LLM with fallback (as shipped)': summarise(shipped) };
summary['LLM with fallback (as shipped)'].from_model = mean(shipped.map((r) => r.fromModel));
writeFileSync(OUT, `${JSON.stringify({ model: MODEL, repeats: REPEATS, scenarios: scenarios.length, summary, procedural, llm, shipped }, null, 1)}\n`);
console.log('\n');
for (const [name, s] of Object.entries(summary)) {
  console.log(name);
  for (const [k, v] of Object.entries(s)) console.log(`  ${k.padEnd(26)} ${v === null ? 'n/a' : typeof v === 'number' ? v.toFixed(3) : v}`);
}
