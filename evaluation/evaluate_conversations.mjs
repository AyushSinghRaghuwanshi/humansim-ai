// Resident-to-resident conversations with the local LLM: how often does the model's conversation
// pass the validator (grounded in a fact the speaker knows, no invented people, well formed)?
//
//   node evaluation/evaluate_conversations.mjs [--n 30] [--model qwen2.5:1.5b]
//
// Pairs and facts come from the game's own society and family layers (seed 2026, 60 residents,
// after two simulated days so there is family news). Needs Ollama running locally.
// Writes experiments/conversation_evaluation.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { SocialSociety } from '../frontend/src/npc/social.js';
import { FamilyLife } from '../frontend/src/npc/family.js';
import { Conversations, buildConversationPrompt, validateConversation } from '../frontend/src/npc/conversations.js';

const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const n = Number(opt('n', 30));
const model = opt('model', 'qwen2.5:1.5b');
const layout = JSON.parse(readFileSync(new URL('../frontend/public/city/city_layout.json', import.meta.url)));

const world = new SocialSociety(layout, 60, 2026, { startMinute: 6 * 60 });
const family = new FamilyLife(world, { genders: (id) => (id % 2 ? 'm' : 'f') });
for (let t = 0; t < 2 * 360; t++) {
  const rows = world.observe();
  world.residents.forEach((r, i) => {
    world.assign(r, world.socialRuleWithReason(r, rows[i]).action, rows[i].senses);
    const g = world.nav.nodes[r.goal];
    if (g) { r.x = g.x + ((r.id % 5) - 2) * 0.4; r.z = g.z + ((r.id % 3) - 1) * 0.4; }
  });
  world.advance(4);
  family.update();
}
const talks = new Conversations({ world, family });
const names = [...new Set(family.people.map((p) => p.first))];
const rand = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

const rows = [];
let factCases = 0;
for (let k = 0; rows.length < n && k < n * 20; k++) {
  const a = world.residents[Math.floor(rand() * world.residents.length)];
  const b = world.residents[Math.floor(rand() * world.residents.length)];
  if (a === b) continue;
  const ctx = talks.context(a, b, false);
  // Half the sample must have something to talk about, so the grounding check is exercised.
  if (!ctx.facts.length && factCases < rows.length / 2) continue;
  factCases += Number(ctx.facts.length > 0);
  const started = performance.now();
  let raw = null;
  try {
    const res = await fetch('http://localhost:11434/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: buildConversationPrompt(ctx), format: 'json', stream: false, options: { temperature: 0.8, num_predict: 260 } }),
    });
    raw = (await res.json()).response;
  } catch (e) {
    console.error('Ollama not reachable:', e.message);
    process.exit(1);
  }
  const ms = performance.now() - started;
  const valid = validateConversation(raw, ctx, names);
  let reason = 'ok';
  if (!valid) {
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { reason = 'not JSON'; }
    if (parsed) {
      const ids = new Set([...ctx.facts.map((f) => f.id), 'small talk']);
      if (!Array.isArray(parsed.lines) || parsed.lines.length < 2 || parsed.lines.length > 6) reason = 'bad line count';
      else if (!ids.has(parsed.topic)) reason = 'unknown topic id';
      else if (parsed.lines.some((l, i) => i > 0 && l?.speaker === parsed.lines[i - 1]?.speaker)) reason = 'speakers not alternating';
      else if (ctx.facts.find((f) => f.id === parsed.topic)) reason = 'fact dropped or invented person';
      else reason = 'invented person or bad field';
    }
  }
  rows.push({ facts: ctx.facts.length, bond: ctx.bond, topic: valid?.topic ?? null, usedFact: Boolean(valid && valid.topic !== 'small talk'), valid: Boolean(valid), reason, ms: Math.round(ms), sample: valid ? valid.lines.map((l) => `${l.speaker}: ${l.text}`) : raw?.slice(0, 300) });
  process.stdout.write(valid ? '+' : '.');
}
const share = (f) => rows.filter(f).length / rows.length;
const lat = rows.map((r) => r.ms).sort((x, y) => x - y);
const summary = {
  model, n: rows.length,
  valid: share((r) => r.valid),
  withFacts: rows.filter((r) => r.facts).length,
  validWithFacts: rows.filter((r) => r.facts && r.valid).length / Math.max(1, rows.filter((r) => r.facts).length),
  topicIsFactWhenValid: rows.filter((r) => r.valid && r.usedFact).length / Math.max(1, rows.filter((r) => r.valid).length),
  reasons: rows.reduce((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {}),
  latency_ms: { median: lat[Math.floor(lat.length / 2)], p90: lat[Math.floor(lat.length * 0.9)] },
};
console.log('\n', JSON.stringify(summary, null, 1));
writeFileSync(new URL('../experiments/conversation_evaluation.json', import.meta.url), JSON.stringify({ summary, rows }, null, 2));
