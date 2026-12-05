// Runs the game's own traffic code headless (no rendering) under each signal policy and
// measures what drivers experience. This is the transfer test for the controller trained in
// the Python junction environment: the policy runs unchanged in the real game's traffic.
//
//   node evaluation/benchmark_signals.mjs [--seconds 600] [--seeds 10] [--out experiments/signals_game.json]
//
// Cars only: pedestrians belong to the resident simulation, which this script doesn't run,
// so walker counts are zero here (the Python environment covers pedestrians).

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Traffic } from '../frontend/src/traffic/traffic.js';
import { learnedPolicy, axisOf } from '../frontend/src/traffic/signals.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []));
const SECONDS = Number(args.seconds ?? 600);
const SEEDS = Number(args.seeds ?? 10);
const OUT = args.out ?? 'experiments/signals_game.json';
const DT = 0.05;
const WARMUP = 60;
const layout = JSON.parse(readFileSync('frontend/public/city/city_layout.json'));
const modelPath = args.model ?? 'frontend/public/models/signals-ppo.json';
const policies = { fixed: 'fixed', actuated: 'actuated' };
if (existsSync(modelPath)) policies.learned = learnedPolicy(JSON.parse(readFileSync(modelPath)));

function episode(policy, cars, seed) {
  const traffic = new Traffic(null, layout, cars, false, null, 1000 + seed, { signalPolicy: policy });
  const player = { x: 1e4, z: 1e4 };
  let stopped = 0, entries = 0, queueSum = 0, samples = 0, maxQueue = 0, redRuns = 0;
  const lastEntry = new Map(); // junction -> time of the previous entry while a queue waited
  const headways = [];
  const steps = Math.round((WARMUP + SECONDS) / DT);
  for (let step = 0; step < steps; step++) {
    const time = step * DT;
    const measuring = time >= WARMUP;
    const before = traffic.cars.map((c) => ({ seg: c.segment, to: c.to, light: c.to.junction ? traffic.signals.light(c.to.id, axisOf(c.dir)) : null, committed: c.committed }));
    const queues = traffic.queues();
    traffic.update(DT, [], 0, player);
    if (!measuring) continue;
    traffic.cars.forEach((c, i) => {
      if (c.speed < 0.5) stopped += DT;
      const b = before[i];
      if (b.seg.kind === 'straight' && c.segment.kind === 'turn' && b.to.junction) {
        entries++;
        if (b.light === 'red' && !b.committed) redRuns++;
        const q = queues.get(b.to.id);
        if (q && q.ns + q.ew > 1 && lastEntry.has(b.to.id)) headways.push(time - lastEntry.get(b.to.id));
        lastEntry.set(b.to.id, time);
      }
    });
    if (step % 20 === 0) {
      let total = 0;
      for (const q of traffic.queues().values()) { total += q.ns + q.ew; maxQueue = Math.max(maxQueue, q.ns, q.ew); }
      queueSum += total;
      samples++;
    }
  }
  headways.sort((a, b) => a - b);
  return {
    stopped_seconds_per_car_minute: (stopped / cars) / (SECONDS / 60),
    delay_per_junction: stopped / Math.max(entries, 1),
    throughput_per_minute: entries / (SECONDS / 60),
    mean_queued_cars: queueSum / samples,
    max_queue: maxQueue,
    red_light_entries: redRuns,
    switches: traffic.signals.stats().switches,
    median_queue_headway: headways.length ? headways[Math.floor(headways.length / 2)] : null,
  };
}

const results = [];
const started = Date.now();
for (const cars of [22, 40, 60]) {
  for (const [name, policy] of Object.entries(policies)) {
    for (let seed = 0; seed < SEEDS; seed++) {
      results.push({ policy: name, cars, seed, ...episode(policy, cars, seed) });
    }
    const rows = results.filter((r) => r.policy === name && r.cars === cars);
    const mean = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
    console.log(`${String(cars).padStart(2)} cars  ${name.padEnd(9)} delay/junction ${mean('delay_per_junction').toFixed(2)} s  ` +
      `throughput ${mean('throughput_per_minute').toFixed(1)}/min  queued ${mean('mean_queued_cars').toFixed(2)}  red runs ${mean('red_light_entries').toFixed(1)}`);
  }
}
writeFileSync(OUT, JSON.stringify({ seconds: SECONDS, warmup: WARMUP, seeds: SEEDS, wall_seconds: (Date.now() - started) / 1000, results }, null, 1) + '\n');
console.log(`wrote ${OUT}`);
