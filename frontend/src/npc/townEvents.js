import { ACT } from './society.js';

// Town events (section 23 of the brief). Same rules as simulation/events.py, plus rain and a
// log of café closures. Events act only through what residents already perceive (a plan slot,
// someone visibly unwell, a shut café), so the trained policy meets them with no new inputs.
//
// Labels say what decides each response:
//   gathering: who hears is procedural; joining is a rule (extraversion + loneliness); going is
//              the resident's controller following its plan (PPO or rules).
//   illness:   helping is the resident's controller (PPO or rules); the police welfare check is
//              the dispatcher (police/dispatch.js).
//   shift:     procedural replanning.
//   rain:      presentation, plus a rule that rains off outdoor plans.

export const EVENT_KINDS = ['gathering', 'illness', 'shift', 'rain'];
const HEAR_RADIUS = 30;
const VENUE_RADIUS = 8;
const HELP_RADIUS = 3;
const GATHERING_MINUTES = 120;
const WALK_PER_MINUTE = 1.45;
const UNWELL = 0.45;
const RECOVERED = 0.74;
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clip = (x) => Math.max(0, Math.min(1, x));
const hourOf = (minute) => (minute % 1440) / 60;

export function freeFor(plan, start, end) {
  return !(plan ?? []).some((s) => s.activity === 'work' && s.start < end && start < s.end);
}

// Put a slot into a plan, trimming whatever overlaps it.
export function insertSlot(plan, slot) {
  const out = [];
  for (const s of plan ?? []) {
    if (s.end <= slot.start || s.start >= slot.end) { out.push(s); continue; }
    if (s.start < slot.start) out.push({ ...s, end: slot.start });
    if (s.end > slot.end) out.push({ ...s, start: slot.end });
  }
  out.push(slot);
  return out.sort((a, b) => a.start - b.start);
}

export class TownEvents {
  constructor(world, { kinds = EVENT_KINDS, gap = [90, 150], first = 40, names = (id) => `Resident ${id}` } = {}) {
    this.world = world;
    this.kinds = kinds;
    this.gap = gap;
    this.names = names;
    this.due = world.minute + first;
    this.turn = 0;
    this.timeline = [];
    this.gatherings = [];
    this.illnesses = [];
    this.rain = null;
    this.knownClosures = new Set(world.closed.keys());
    this.nextId = 1;
  }

  get raining() { return Boolean(this.rain && this.world.minute < this.rain.until); }

  log(kind, text, label, extra = {}) {
    const entry = { id: this.nextId++, minute: this.world.minute, kind, text, label, outcome: '', ...extra };
    this.timeline.unshift(entry);
    if (this.timeline.length > 40) this.timeline.pop();
    return entry;
  }

  place(node) { return this.world.places.get(node)?.name ?? 'the park'; }

  update() {
    const w = this.world;
    if (this.kinds.length && w.minute >= this.due) {
      this.trigger(this.kinds[this.turn++ % this.kinds.length]);
      this.due = w.minute + this.gap[0] + w.rand() * (this.gap[1] - this.gap[0]);
    }
    for (const node of w.closed.keys()) {
      if (!this.knownClosures.has(node)) this.log('closure', `${this.place(node)} shut for a few hours`, 'service interruption');
    }
    this.knownClosures = new Set(w.closed.keys());
    for (const g of this.gatherings) this.updateGathering(g);
    for (const ill of this.illnesses) this.updateIllness(ill);
    if (this.rain && !this.raining && !this.rain.over) {
      this.rain.over = true;
      this.rain.entry.outcome = `${this.rain.rainedOff} outdoor plans rained off · stopped`;
    }
  }

  // Start an event now (also used by the scenario menu). Returns the timeline entry or null.
  trigger(kind) {
    return { gathering: () => this.startGathering(), illness: () => this.startIllness(), shift: () => this.startShift(),
      rain: () => this.startRain(), closure: () => this.startClosure() }[kind]?.() ?? null;
  }

  // ---- gathering ----
  startGathering({ soon = false } = {}) {
    const w = this.world;
    if (!w.planSource) return null;
    const venues = [...(w.groups.park ?? []), ...(w.groups.community ?? [])];
    if (!venues.length) return null;
    const start = w.minute + (soon ? 45 : 90 + w.rand() * 60);
    const hour = hourOf(start);
    if (hour < 8 || hour + GATHERING_MINUTES / 60 > 21.5) return null;
    const venue = venues[Math.floor(w.rand() * venues.length)];
    const g = { venue: venue.id, x: venue.x, z: venue.z, start, end: start + GATHERING_MINUTES, informed: new Map(), joined: new Set(), present: new Set() };
    g.entry = this.log('gathering', `Gathering at ${this.place(venue.id)}`, 'procedural event · rules decide who joins · controller decides who goes', { x: venue.x, z: venue.z });
    this.gatherings.push(g);
    if (this.gatherings.length > 6) this.gatherings.shift();
    const n = w.residents.length;
    const first = Math.floor(w.rand() * n);
    const organisers = n > 1 ? [w.residents[first], w.residents[(first + 1 + Math.floor(w.rand() * (n - 1))) % n]] : w.residents.slice(0, 1);
    for (const r of w.residents) if (organisers.includes(r) || range(r, venue) <= HEAR_RADIUS) this.hear(g, r, 'first-hand');
    this.describeGathering(g);
    return g.entry;
  }

  hear(g, r, how, source) {
    if (g.informed.has(r.id)) return;
    const w = this.world;
    g.informed.set(r.id, how);
    w.remember(r, 'gathering', g.venue, g.x, g.z, 1, source);
    const walk = range(r, g) * 1.3 / WALK_PER_MINUTE;
    const start = hourOf(Math.max(w.minute, g.start - walk));
    const end = hourOf(g.end);
    const keen = r.traits[2] + r.loneliness + 0.15 * r.traits[0];
    if (end > start && keen > 0.7 && freeFor(r.plan, start, end)) {
      r.plan = insertSlot(r.plan, { start: +start.toFixed(3), end: +end.toFixed(3), activity: 'socialise', with: null, place: g.venue, note: 'community gathering' });
      g.joined.add(r.id);
    }
  }

  updateGathering(g) {
    const w = this.world;
    if (w.minute > g.end) {
      if (!g.done) { g.done = true; this.describeGathering(g); }
      return;
    }
    for (const r of w.residents) {
      if (!g.informed.has(r.id) || r.indoors || r.unavailable || r.action !== ACT.SOCIALISE) continue;
      for (const other of w.map.near(r, 3)) if (other !== r && !g.informed.has(other.id)) this.hear(g, other, 'conversation', r.id);
    }
    if (w.minute >= g.start) for (const r of w.residents) if (!r.indoors && range(r, g) <= VENUE_RADIUS) g.present.add(r.id);
    this.describeGathering(g);
  }

  describeGathering(g) {
    const told = [...g.informed.values()].filter((how) => how === 'conversation').length;
    const came = [...g.present].filter((id) => g.informed.has(id)).length;
    const when = this.world.minute < g.start ? 'starts soon' : this.world.minute <= g.end ? 'under way' : 'over';
    g.entry.outcome = `${g.informed.size} heard (${told} in conversation) · ${g.joined.size} planned to go · ${came} came · ${when}`;
  }

  // ---- illness ----
  startIllness() {
    const w = this.world;
    const busy = new Set(this.illnesses.filter((i) => i.recoveredAt == null).map((i) => i.resident));
    const candidates = w.residents.filter((r) => !r.indoors && !r.unavailable && r.health > RECOVERED && !busy.has(r.id));
    if (!candidates.length) return null;
    const r = candidates[Math.floor(w.rand() * candidates.length)];
    r.health = UNWELL;
    r.fear = clip(r.fear + 0.2);
    r.stress = clip(r.stress + 0.3);
    const ill = { resident: r.id, onset: w.minute, helpedAt: null, helper: null, recoveredAt: null };
    ill.entry = this.log('illness', `${this.names(r.id)} feels unwell`, 'controller decides who helps', { resident: r.id, x: r.x, z: r.z });
    ill.entry.outcome = 'waiting for help';
    this.illnesses.push(ill);
    if (this.illnesses.length > 12) this.illnesses.shift();
    return ill.entry;
  }

  updateIllness(ill) {
    const w = this.world;
    if (ill.recoveredAt != null) return;
    const r = w.residents[ill.resident];
    if (!r) return;
    ill.entry.x = r.x;
    ill.entry.z = r.z;
    if (ill.helpedAt == null) {
      const helper = w.residents.find((o) => o !== r && o.action === ACT.HELP && range(o, r) <= HELP_RADIUS);
      if (helper) {
        ill.helpedAt = w.minute;
        ill.helper = helper.id;
        ill.entry.outcome = `helped by ${this.names(helper.id)} after ${Math.round(w.minute - ill.onset)} min`;
      }
    }
    if (r.health >= RECOVERED) {
      ill.recoveredAt = w.minute;
      ill.entry.outcome = `${ill.helpedAt != null ? `${ill.entry.outcome} · ` : 'nobody helped · '}recovered after ${Math.round(w.minute - ill.onset)} min`;
    }
  }

  // ---- moved shift ----
  startShift() {
    const w = this.world;
    if (!w.planSource || !w.residents.length) return null;
    const r = w.residents[Math.floor(w.rand() * w.residents.length)];
    const move = (0.5 + w.rand()) * (w.rand() < 0.5 ? 1 : -1);
    r.shift = Math.min(11, Math.max(6.5, r.shift + move));
    w.makePlanFor(r);
    return this.log('shift', `${this.names(r.id)}'s shift moved ${move > 0 ? 'later' : 'earlier'} by ${Math.abs(move).toFixed(1)} h`,
      'procedural replanning', { resident: r.id, x: r.x, z: r.z });
  }

  // ---- café closure (also scheduled by Society) ----
  startClosure() {
    const w = this.world;
    const foods = w.groups.food ?? [];
    const open = foods.filter((f) => !w.closed.has(f.id));
    if (!open.length) return null;
    const food = open[Math.floor(w.rand() * open.length)];
    w.closed.set(food.id, w.minute + 360);
    this.knownClosures.add(food.id);
    return this.log('closure', `${this.place(food.id)} shut for a few hours`, 'service interruption · memory decides who wastes a trip', { x: food.x, z: food.z });
  }

  // ---- rain ----
  startRain() {
    const w = this.world;
    if (this.raining) return null;
    const until = w.minute + 60 + w.rand() * 60;
    const from = hourOf(w.minute);
    const to = hourOf(until);
    let rainedOff = 0;
    for (const r of w.residents) {
      if (!r.plan) continue;
      r.plan = r.plan.map((s) => {
        if (s.activity !== 'explore' || s.end <= from || s.start >= (to > from ? to : 24)) return s;
        rainedOff++;
        return { ...s, activity: 'rest', note: 'rained off' };
      });
    }
    const entry = this.log('rain', 'Rain shower', 'presentation · a rule rains off outdoor plans');
    this.rain = { until, rainedOff, entry, over: false };
    entry.outcome = `${rainedOff} outdoor plans rained off`;
    return entry;
  }

  // Open incidents the police can attend (fictional welfare checks and event presence).
  incidents() {
    const w = this.world;
    const out = [];
    for (const ill of this.illnesses) {
      if (ill.recoveredAt == null) out.push({ id: `illness:${ill.entry.id}`, kind: 'welfare check', x: ill.entry.x, z: ill.entry.z, since: ill.onset, entry: ill.entry });
    }
    for (const g of this.gatherings) {
      if (w.minute >= g.start - 20 && w.minute <= g.end) out.push({ id: `gathering:${g.entry.id}`, kind: 'community event', x: g.x, z: g.z, since: g.start, entry: g.entry });
    }
    return out;
  }
}
