import { backgroundFetch, LOCAL_MODEL } from './modelGate.js';
// Daily plans: the slow, deliberate layer above the PPO policy. Mirrors simulation/plans.py.
//
// A plan is an ordered list of slots {start, end, activity, with, place, note}. The policy
// sees what the plan says now and may break it for hunger, fatigue, danger or a closed café:
// the plan proposes, the policy decides.
//
// Plans come from the seeded procedural planner, or from a local LLM (Ollama). The model's
// output is untrusted text: validatePlan() keeps only known activities, people the resident
// actually knows and sane, ordered times, and counts what it threw away.

export const PLAN_ACTIVITIES = ['work', 'eat', 'socialise', 'shop', 'explore', 'rest', 'home'];
// Which action carries out each activity (indices into society.js ACTIONS).
export const ACTIVITY_ACTION = { work: 3, eat: 1, socialise: 5, shop: 11, explore: 6, rest: 2, home: 4 };
const FREE = new Set(['shop', 'explore', 'rest']);
const DAY_START = 6, DAY_END = 24;
export const WORK_HOURS = 130 / 60; // the simulator's job takes 130 minutes of work

const FIRST = ['Marisol', 'Theo', 'Priya', 'Dale', 'Lucía', 'Kenji', 'Amara', 'Bram', 'Rosa', 'Felix', 'Hana',
  'Omar', 'Celeste', 'Jamal', 'Ingrid', 'Rafael', 'Nadia', 'Wes', 'Tomás', 'Grace', 'Ayo', 'Mei', 'Dmitri',
  'Lena', 'Carlos', 'Fatima', 'Owen', 'Sunita', 'Marco', 'Keisha', 'Viktor', 'Elena', 'Jun', 'Rhea', 'Abel'];
const LAST = ['Vega', 'Okafor', 'Raman', 'Whitcombe', 'Ferreira', 'Mori', 'Diallo', 'de Vries', 'Delgado',
  'Novak', 'Sato', 'Haddad', 'Moreau', 'Brooks', 'Holm', 'Cruz', 'Petrova', 'Callahan', 'Lindqvist', 'Mensah',
  'Ortiz', 'Kowalski', 'Nakamura', 'Reyes', 'Byrne', 'Adeyemi', 'Rossi', 'Chen', 'Duarte'];
// Stepping through both lists at different strides gives a few hundred distinct names.
export const defaultName = (id) => `${FIRST[(id * 7) % FIRST.length]} ${LAST[(id * 11 + 3) % LAST.length]}`;
// The game swaps in the family layer's British names (setNameSource); Python fixtures and tests
// keep the default list.
let nameSource = null;
export const nameFor = (id) => nameSource?.(id) ?? defaultName(id);
export function setNameSource(fn) { nameSource = fn; }
const OCCUPATIONS = ['Accountant', 'Designer', 'Technician', 'Administrator'];

const round3 = (x) => Math.round(x * 1000) / 1000;
const slot = (start, end, activity, withId = null, place = null, note = '') =>
  ({ start: round3(start), end: round3(end), activity, with: withId, place, note });

export function proceduralPlan(r, rand, partner, meetPlace) {
  const [o, c, e] = r.traits;
  const { shift, sleep } = r;
  const breakfast = Math.max(DAY_START, shift - 0.9 - rand() * 0.4);
  const workStart = shift + (1 - c) * rand() * 0.8;
  const workEnd = workStart + WORK_HOURS + 0.3;
  const plan = [slot(DAY_START, breakfast, 'home', null, null, 'morning at home'),
    slot(breakfast, breakfast + 0.6, 'eat', null, null, 'breakfast'),
    slot(workStart, workEnd, 'work', null, null, "the day's work")];
  const ideas = [];
  if (partner != null && e + rand() * 0.4 > 0.6) ideas.push(['socialise', 1 + e, 'meeting a friend']);
  if (o + rand() * 0.3 > 0.6) ideas.push(['explore', 0.6 + o * 0.8, 'somewhere new']);
  ideas.push(['shop', 0.5, 'errands'], ['rest', 0.8, 'a quiet hour']);
  const meals = [[Math.max(workEnd, 12 + rand() * 1.2), 'lunch'], [18.5 + rand() * 0.8, 'dinner']];
  let t = workEnd, turn = 0;
  while (t < sleep - 0.5) {
    if (meals.length && t >= meals[0][0] - 0.25) {
      plan.push(slot(t, t + 0.75, 'eat', null, null, meals.shift()[1]));
      t += 0.75;
      continue;
    }
    const [activity, length, note] = ideas[turn % ideas.length];
    turn++;
    const stop = Math.min(t + length, sleep - 0.2, meals.length ? meals[0][0] : DAY_END);
    if (stop <= t) continue;
    const social = activity === 'socialise';
    plan.push(slot(t, stop, activity, social ? partner : null, social ? meetPlace : null, note));
    t = stop;
  }
  plan.push(slot(t, Math.min(sleep, DAY_END), 'home', null, null, 'evening at home'));
  plan.push(slot(Math.min(sleep, DAY_END), DAY_END, 'home', null, null, 'sleep'));
  return plan.filter((s) => s.end - s.start > 0.05);
}

export const currentSlot = (plan, hour) => plan?.find((s) => s.start <= hour && hour < s.end) ?? null;

// Copy each invitation into the invitee's plan when they're free then.
export function reconcile(plans) {
  let confirmed = 0;
  for (const [key, plan] of plans) {
    const inviter = Number(key);
    for (const s of plan) {
      if (s.activity !== 'socialise' || s.with == null || !plans.has(s.with)) continue;
      const other = plans.get(s.with);
      const overlaps = (o) => o.start < s.end && s.start < o.end;
      if (other.some((o) => o.activity === 'socialise' && o.with === inviter && overlaps(o))) { confirmed++; continue; }
      const clash = other.filter(overlaps);
      if (clash.length && clash.every((o) => FREE.has(o.activity))) {
        for (const o of clash) {
          if (o.start < s.start) other.push(slot(o.start, s.start, o.activity, o.with, o.place, o.note));
          if (o.end > s.end) other.push(slot(s.end, o.end, o.activity, o.with, o.place, o.note));
          other.splice(other.indexOf(o), 1);
        }
        other.push(slot(s.start, s.end, 'socialise', inviter, s.place, `meeting ${nameFor(inviter)}`));
        other.sort((a, b) => a.start - b.start);
        confirmed++;
      } else {
        s.with = null; // they can't make it; socialise with whoever is around
      }
    }
  }
  return confirmed;
}

// ---- The LLM planner ------------------------------------------------------------------------

const describe = (v, low, high) => (v > 0.62 ? high : v < 0.38 ? low : `neither very ${high} nor very ${low}`);
const article = (noun) => `${'aeiou'.includes(noun[0]) ? 'an' : 'a'} ${noun}`;
export const hhmm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60) % 60).padStart(2, '0')}`;

export function planPrompt(r, known, places) {
  const t = r.traits;
  return [
    `You plan one day for ${nameFor(r.id)}, age ${r.age}, who works as ${article(OCCUPATIONS[r.id % 4].toLowerCase())} in a small town.`,
    `Personality: ${describe(t[2], 'reserved', 'outgoing')}, ${describe(t[1], 'easy-going', 'disciplined')}, ${describe(t[0], 'set in their ways', 'curious')}.`,
    `They can work any time between ${hhmm(r.shift)} and ${hhmm(r.shift + 8)}; the day's work takes about 2 hours 15 minutes. Bedtime ${hhmm(r.sleep)}.`,
    `Favourite café: ${places.food}. Favourite park: ${places.park}.`,
    ...(places.opinions?.length ? [`Remembered experiences with friends: ${places.opinions.join('; ')}.`] : []),
    `People they know: ${known.map(nameFor).join(', ') || 'nobody yet'}.`,
    `Allowed activities: ${PLAN_ACTIVITIES.join(', ')}.`,
    'Reply with JSON only: {"plan": [{"start": "HH:MM", "end": "HH:MM", "activity": "...", "with": "a name from the list or null", "note": "under 8 words"}]}',
    'Cover 06:00 to 24:00 in order, 5 to 10 entries, include the work and three meals, and only use people from the list.',
  ].join('\n');
}

const parseHour = (v) => {
  if (typeof v === 'number') return v;
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(String(v));
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
};

export function validatePlan(raw, known, meetPlace) {
  const counts = { slots: 0, kept: 0, bad_activity: 0, bad_time: 0, unknown_person: 0, overlap: 0, not_json: 0 };
  let data = raw;
  if (typeof raw === 'string') {
    try { data = JSON.parse(raw); } catch { counts.not_json = 1; return { plan: [], counts }; }
  }
  const items = Array.isArray(data) ? data : data?.plan;
  if (!Array.isArray(items)) { counts.not_json = 1; return { plan: [], counts }; }
  const full = new Map(known.map((k) => [nameFor(k).toLowerCase(), k]));
  const first = new Map(known.map((k) => [nameFor(k).split(' ')[0].toLowerCase(), k]));
  const plan = [];
  let lastEnd = DAY_START;
  for (const item of items) {
    counts.slots++;
    if (!item || typeof item !== 'object') { counts.bad_activity++; continue; }
    const activity = String(item.activity ?? '').trim().toLowerCase().replace('socialize', 'socialise');
    if (!PLAN_ACTIVITIES.includes(activity)) { counts.bad_activity++; continue; }
    let start = parseHour(item.start), end = parseHour(item.end);
    if (end === 0 && start != null && start > 12) end = 24;
    if (start == null || end == null || !(start >= 0 && start < end && end <= 24)) { counts.bad_time++; continue; }
    start = Math.max(start, DAY_START);
    if (end <= start) { counts.bad_time++; continue; }
    if (start < lastEnd - 0.01) {
      if (end <= lastEnd) { counts.overlap++; continue; }
      start = lastEnd;
    }
    let withId = null;
    const who = item.with;
    if (activity === 'socialise' && who != null && !['', 'null', 'none'].includes(String(who).toLowerCase())) {
      const key = String(who).trim().toLowerCase();
      withId = full.get(key) ?? first.get(key.split(' ')[0]) ?? null;
      if (withId == null) counts.unknown_person++;
    }
    const note = String(item.note ?? '').replace(/[^\p{L}\p{N} ,.'-]/gu, '').slice(0, 60);
    plan.push(slot(start, end, activity, withId, withId != null ? meetPlace : null, note));
    lastEnd = end;
    counts.kept++;
  }
  return { plan, counts };
}

export function shiftCoverage(plan, shift) {
  const booked = plan.filter((s) => s.activity === 'work')
    .reduce((sum, s) => sum + Math.max(0, Math.min(s.end, shift + 8) - Math.max(s.start, shift)), 0);
  return Math.min(1, booked / WORK_HOURS);
}

export const usablePlan = (plan, shift) => plan.length >= 3 && shiftCoverage(plan, shift) >= 0.5;

// Asks a local Ollama model for plans, one at a time, and keeps the procedural plan whenever
// the model is missing, slow or its plan doesn't survive validation.
export class LlmPlanner {
  constructor({ url = 'http://localhost:11434', model = LOCAL_MODEL, timeoutMs = 45000, fetcher = backgroundFetch } = {}) {
    Object.assign(this, { url, model, timeoutMs, fetcher });
    this.busy = false;
    this.stats = { asked: 0, used: 0, fallback: 0, failed: 0, slots: 0, kept: 0, unknown_person: 0, seconds: 0 };
  }

  async plan(r, known, places, meetPlace) {
    if (this.busy) return null;
    this.busy = true;
    this.stats.asked++;
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetcher(`${this.url}/api/generate`, {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, prompt: planPrompt(r, known, places), stream: false, format: 'json',
          options: { temperature: 0.7, num_predict: 1500 } }),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
      const { plan, counts } = validatePlan((await response.json()).response, known, meetPlace);
      for (const k of ['slots', 'kept', 'unknown_person']) this.stats[k] += counts[k];
      if (!usablePlan(plan, r.shift)) { this.stats.fallback++; return null; }
      this.stats.used++;
      return plan;
    } catch {
      this.stats.failed++;
      return null;
    } finally {
      clearTimeout(timer);
      this.stats.seconds += (performance.now() - started) / 1000;
      this.busy = false;
    }
  }
}
