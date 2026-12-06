// Headless sanity run of the family layer: residents follow the cooperative rules and are moved
// straight to their goal each step (no walking), so this checks the family rules, not movement.
//
//   node evaluation/simulate_family.mjs [--days 10] [--residents 60] [--seeds 2026,7,42]
//
// Writes experiments/family_dynamics.json. These are counts from hand-written rules with seeded
// randomness, a check that the dynamics are neither frozen nor runaway, not a research result.
import { readFileSync, writeFileSync } from 'node:fs';
import { SocialSociety } from '../frontend/src/npc/social.js';
import { FamilyLife } from '../frontend/src/npc/family.js';

const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : fallback; };
const days = Number(opt('days', 10));
const count = Number(opt('residents', 60));
const seeds = String(opt('seeds', '2026,7,42')).split(',').map(Number);
const layout = JSON.parse(readFileSync(new URL('../frontend/public/city/city_layout.json', import.meta.url)));

export function run(seed, { days: d = days, residents = count, step = 4 } = {}) {
  const world = new SocialSociety(layout, residents, seed, { startMinute: 6 * 60 });
  const family = new FamilyLife(world, { genders: (id) => (id % 2 ? 'm' : 'f') });
  const start = {
    couples: family.couples.size, children: family.children.length,
    households: family.households.filter((h) => h.members.length).length,
  };
  for (let t = 0; t < (d * 1440) / step; t++) {
    const rows = world.observe();
    world.residents.forEach((r, i) => {
      world.assign(r, world.socialRuleWithReason(r, rows[i]).action, rows[i].senses);
      const goal = world.nav.nodes[r.goal];
      if (goal) { r.x = goal.x + ((r.id % 5) - 2) * 0.4; r.z = goal.z + ((r.id % 3) - 1) * 0.4; }
    });
    world.advance(step);
    family.update();
  }
  const kinds = {};
  for (const e of family.timeline) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
  const counts = Object.fromEntries(Object.entries(world.counts).filter(([k]) => k.startsWith('family: ')).map(([k, v]) => [k.slice(8), v]));
  return {
    seed, start,
    end: { couples: family.couples.size, children: family.children.length, households: family.households.filter((h) => h.members.length).length,
      statuses: [...family.couples.values()].reduce((acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }), {}) },
    events: counts,
    sample: family.timeline.slice(0, 12).map((e) => `day ${Math.floor(e.minute / 1440)} ${String(Math.floor((e.minute % 1440) / 60)).padStart(2, '0')}:00 ${e.text}`),
  };
}

if (process.argv[1]?.endsWith('simulate_family.mjs')) {
  const results = seeds.map((seed) => run(seed));
  for (const r of results) {
    console.log(`seed ${r.seed}: couples ${r.start.couples} -> ${r.end.couples}, children ${r.start.children} -> ${r.end.children}`, JSON.stringify(r.end.statuses));
    console.log('  events', JSON.stringify(r.events));
    for (const line of r.sample) console.log('   ', line);
  }
  writeFileSync(new URL('../experiments/family_dynamics.json', import.meta.url),
    JSON.stringify({ days, residents: count, note: 'Rules with seeded randomness; teleporting movement. A sanity check, not a research result.', results }, null, 2));
}
