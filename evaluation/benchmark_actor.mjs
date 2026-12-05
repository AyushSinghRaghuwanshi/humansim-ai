import { readFileSync } from 'node:fs';
import { ResidentPolicy } from '../frontend/src/npc/residentPolicy.js';
import { Society } from '../frontend/src/npc/society.js';

const read = (url) => JSON.parse(readFileSync(new URL(url, import.meta.url)));
const world = new Society(read('../frontend/public/city/city_layout.json'), 70, 2026);
const actor = new ResidentPolicy(read('../frontend/public/models/residents-ppo.json'));
const observations = world.observe().map((r) => r.obs);
const durations = [];
for (let i = 0; i < 100; i++) actor.batch(observations);
const cpu = process.cpuUsage();
const start = performance.now();
for (let i = 0; i < 600; i++) {
  const before = performance.now();
  actor.batch(observations);
  durations.push(performance.now() - before);
}
const elapsed = performance.now() - start;
const resources = process.cpuUsage(cpu);
durations.sort((a, b) => a - b);
console.log(JSON.stringify({
  node: process.version,
  agents_per_batch: observations.length,
  batches: durations.length,
  median_ms: durations[Math.floor(durations.length * 0.5)],
  p95_ms: durations[Math.floor(durations.length * 0.95)],
  cpu_ms: (resources.user + resources.system) / 1000,
  elapsed_ms: elapsed,
  process_rss_mib: process.memoryUsage.rss() / (1024 * 1024),
}, null, 2));
