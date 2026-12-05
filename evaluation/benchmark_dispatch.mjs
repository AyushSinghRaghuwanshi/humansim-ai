// Police dispatch study (section 22 of the brief): the game's broadcast rule vs nearest-officer
// vs a coordinated planner (zone patrols + exact assignment), on the game's town and walking
// graph. Fictional welfare checks and event presence; nothing here models force.
//
//   node evaluation/benchmark_dispatch.mjs [--seeds 20] [--seconds 1200] [--out experiments/dispatch_benchmark.json]
//
// Each seed draws one incident stream that every strategy faces (paired comparison). Two loads:
// an incident every 45 s on average, and every 20 s (several at once).

import { readFileSync, writeFileSync } from 'node:fs';
import { NavGraph } from '../frontend/src/nav/navGraph.js';
import { seededRandom } from '../frontend/src/world/random.js';
import { STRATEGIES, WalkingDistances, incidentStream, simulateDispatch } from '../frontend/src/police/dispatch.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]]] : pairs), []));
const SEEDS = Number(args.seeds ?? 20);
const SECONDS = Number(args.seconds ?? 1200);
const OUT = args.out ?? 'experiments/dispatch_benchmark.json';
const OFFICERS = 8; // as in the game (frontend/src/main.js)
const METRICS = ['response_seconds', 'completed_within_deadline', 'redundant_per_incident', 'coverage', 'utilisation'];
const layout = JSON.parse(readFileSync('frontend/public/city/city_layout.json'));
const nav = new NavGraph(layout);
const walking = new WalkingDistances(nav);

function paired(a, b, rand, draws = 10000) {
  const d = a.map((x, i) => x - b[i]).filter(Number.isFinite);
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const m = mean(d);
  const boot = Array.from({ length: draws }, () => mean(d.map(() => d[Math.floor(rand() * d.length)]))).sort((x, y) => x - y);
  let extreme = 0;
  for (let k = 0; k < draws; k++) if (Math.abs(mean(d.map((x) => (rand() < 0.5 ? -x : x)))) >= Math.abs(m) - 1e-12) extreme++;
  return { mean_difference: m, ci95: [boot[Math.floor(draws * 0.025)], boot[Math.floor(draws * 0.975)]], p_permutation: (extreme + 1) / (draws + 1), seeds: d.length };
}

const started = performance.now();
const results = {};
for (const every of [45, 20]) {
  const load = `incident every ${every} s`;
  results[load] = Object.fromEntries(STRATEGIES.map((s) => [s, []]));
  for (let seed = 0; seed < SEEDS; seed++) {
    const incidents = incidentStream(layout, seededRandom(5000 + seed), { seconds: SECONDS, every });
    for (const strategy of STRATEGIES) {
      results[load][strategy].push(simulateDispatch({ nav, walking, strategy, officers: OFFICERS, incidents, seconds: SECONDS,
        rand: seededRandom(9000 + seed) }));
    }
  }
}
const rand = seededRandom(2026);
const summary = {}, tests = {};
for (const [load, byStrategy] of Object.entries(results)) {
  summary[load] = Object.fromEntries(Object.entries(byStrategy).map(([s, runs]) => [s,
    Object.fromEntries(METRICS.map((m) => [m, runs.reduce((a, r) => a + r[m], 0) / runs.length]))]));
  tests[load] = {};
  for (const other of ['broadcast', 'nearest']) {
    tests[load][`coordinated - ${other}`] = Object.fromEntries(METRICS.map((m) => [m,
      paired(byStrategy.coordinated.map((r) => r[m]), byStrategy[other].map((r) => r[m]), rand)]));
  }
}
writeFileSync(OUT, `${JSON.stringify({ seeds: SEEDS, seconds: SECONDS, officers: OFFICERS, runtime_seconds: (performance.now() - started) / 1000,
  summary, tests, runs: results }, null, 1)}\n`);
for (const [load, byStrategy] of Object.entries(summary)) {
  console.log(`\n${load}`);
  for (const [s, v] of Object.entries(byStrategy)) console.log(`  ${s.padEnd(12)}`, METRICS.map((m) => `${m}=${v[m].toFixed(3)}`).join(' '));
  for (const [name, t] of Object.entries(tests[load])) {
    console.log(`  ${name}`);
    for (const [m, r] of Object.entries(t)) console.log(`    ${m.padEnd(26)} ${r.mean_difference >= 0 ? '+' : ''}${r.mean_difference.toFixed(3)} CI [${r.ci95[0].toFixed(3)}, ${r.ci95[1].toFixed(3)}] p=${r.p_permutation.toFixed(4)}`);
  }
}
