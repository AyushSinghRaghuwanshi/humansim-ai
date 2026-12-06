// Family life (browser layer): households, British names, romance, moving in, marriage, babies,
// breakups and affairs. Like the town events, it acts only through things residents already have:
// homes, day-plan slots, relationships, minds (messages, episodes, feelings). No observation
// feature is added, so every trained actor still loads. It is not mirrored in Python and no
// research claim rests on it: the dynamics are hand-written rules with seeded randomness, and the
// timescale is compressed (a pregnancy lasts two game days) so that things happen while you play.
//
// What each resident knows is limited to what they saw or were told: an affair is discovered only
// when the betrayed partner sees the couple, or a friend who saw them decides to tell.

import { seededRandom } from '../world/random.js';
import { canSee } from './perception.js';
import { insertSlot, freeFor } from './townEvents.js';

const F_YOUNG = ['Amelia', 'Olivia', 'Isla', 'Ava', 'Poppy', 'Freya', 'Ellie', 'Chloe', 'Megan', 'Niamh', 'Aisha', 'Zara', 'Priya', 'Imogen', 'Bethan', 'Holly'];
const F_MID = ['Sarah', 'Claire', 'Gemma', 'Rachel', 'Emma', 'Laura', 'Joanne', 'Lisa', 'Kirsty', 'Siobhan', 'Rhiannon', 'Simran', 'Ngozi', 'Ayesha', 'Helen', 'Nicola'];
const F_OLD = ['Margaret', 'Pauline', 'Janet', 'Shirley', 'Linda', 'Susan', 'Carol', 'Brenda', 'Jean', 'Maureen', 'Valerie', 'Patricia'];
const M_YOUNG = ['Oliver', 'Harry', 'Jack', 'Charlie', 'Alfie', 'Callum', 'Kieran', 'Rhys', 'Ewan', 'Liam', 'Arjun', 'Tariq', 'Kwame', 'Josh', 'Finn', 'Reece'];
const M_MID = ['James', 'Daniel', 'Matthew', 'Mark', 'Darren', 'Gareth', 'Craig', 'Steve', 'Paul', 'Ravi', 'Mohammed', 'Andrew', 'Lee', 'Neil', 'Fraser', 'Sanjay'];
const M_OLD = ['Graham', 'Nigel', 'Colin', 'Barry', 'Keith', 'Trevor', 'Derek', 'Roger', 'Malcolm', 'Geoffrey', 'Clive', 'Brian'];
const KIDS = { f: ['Lily', 'Ivy', 'Rosie', 'Maisie', 'Daisy', 'Willow', 'Evie', 'Florence', 'Aria', 'Hafsa'], m: ['Freddie', 'Teddy', 'Arlo', 'Noah', 'Leo', 'Oscar', 'Muhammad', 'Albie', 'Jude', 'Rory'] };
const SURNAMES = ['Smith', 'Jones', 'Taylor', 'Brown', 'Williams', 'Wilson', 'Davies', 'Patel', 'Robinson', 'Wright', 'Thompson',
  'Evans', 'Walker', 'Roberts', 'Green', 'Hall', 'Wood', 'Clarke', 'Khan', 'Hughes', 'Lewis', 'Harris', 'Edwards', 'Turner',
  'Murphy', 'Campbell', 'MacDonald', 'Begum', 'Okafor', 'Shah', 'Kaur', "O'Brien", 'Kelly', 'Fletcher', 'Hussain', 'Chen',
  'Mensah', 'Price', 'Morgan', 'Fraser'];

export const STATUSES = ['single', 'dating', 'living together', 'engaged', 'married'];
const DAY = 1440;
const SEE = 20;
const TOGETHER = 6;
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// Deterministic 0..1 "chemistry" for a pair: the part of attraction nobody can explain.
export function chemistry(a, b, seed) {
  let h = Math.imul((Math.min(a, b) + 1) * 73856093 ^ (Math.max(a, b) + 1) * 19349663 ^ (seed + 1) * 83492791, 2654435761);
  h ^= h >>> 15;
  return ((h >>> 0) % 10007) / 10006;
}

const wants = (x, y) => (x.orientation === 'gay' ? x.gender === y.gender : x.orientation === 'straight' ? x.gender !== y.gender : true);
export const compatible = (p, q) => wants(p, q) && wants(q, p);

// How drawn a is to b: chemistry, age fit and similar temperament. Zero when orientations don't fit.
export function attraction(a, b, pa, pb, seed) {
  if (!compatible(pa, pb)) return 0;
  const ageFit = Math.max(0, 1 - Math.abs(a.age - b.age) / 12);
  const similar = 1 - [0, 1, 3].reduce((s, i) => s + Math.abs(a.traits[i] - b.traits[i]), 0) / 3;
  return clip(0.45 * chemistry(a.id, b.id, seed) + 0.3 * ageFit + 0.25 * similar);
}

export class FamilyLife {
  // genders: id -> 'f' | 'm' (from the avatar). names: called with (id, full name) when names change.
  constructor(world, { genders = () => 'f', seed = world.seed, onName = () => {} } = {}) {
    this.world = world;
    this.seed = seed;
    this.rand = seededRandom(seed * 4099 + 21);
    this.onName = onName;
    this.people = world.residents.map((r) => this.makePerson(r, genders(r.id)));
    this.couples = new Map();
    this.children = [];
    this.households = [];
    this.affairs = [];
    this.secrets = new Map(); // witness id -> Set(affair index) they saw and haven't decided about
    this.timeline = [];
    this.planDay = null;
    this.lastMinute = world.minute;
    this.hourDue = world.minute + 60;
    this.formHouseholds();
    this.applyPlans();
  }

  makePerson(r, gender) {
    const u = this.rand();
    const orientation = u < 0.9 ? 'straight' : u < 0.96 ? 'gay' : 'bi';
    const band = r.age < 35 ? 0 : r.age < 55 ? 1 : 2;
    const lists = gender === 'f' ? [F_YOUNG, F_MID, F_OLD] : [M_YOUNG, M_MID, M_OLD];
    const first = lists[band][Math.floor(this.rand() * lists[band].length)];
    return { id: r.id, gender, orientation, first, surname: SURNAMES[Math.floor(this.rand() * SURNAMES.length)],
      partner: null, crushes: {}, exes: [], household: null, expecting: null, rejectedAt: -1e9 };
  }

  name(id) { const p = this.people[id]; return p ? `${p.first} ${p.surname}` : `Resident ${id + 1}`; }
  first(id) { return this.people[id]?.first ?? `Resident ${id + 1}`; }
  couple(a, b) { return this.couples.get(key(a, b)); }
  coupleOf(id) { const p = this.people[id]; return p?.partner == null ? null : this.couple(id, p.partner); }
  household(id) { return this.households[this.people[id]?.household] ?? null; }
  kidsOf(id) { return this.children.filter((c) => c.parents.includes(id)); }

  note(kind, text, extra = {}) {
    const entry = { minute: this.world.minute, kind, text, ...extra };
    this.timeline.unshift(entry);
    if (this.timeline.length > 80) this.timeline.pop();
    this.world.note?.(`family: ${kind}`, text, 'family life (rules)', extra);
    return entry;
  }

  episode(id, text) { this.world.rememberEpisode?.(this.world.residents[id], text); }

  // ---- households at the start ----
  formHouseholds() {
    const w = this.world;
    const adults = w.residents.slice();
    for (let i = adults.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [adults[i], adults[j]] = [adults[j], adults[i]];
    }
    for (const r of adults) {
      const p = this.people[r.id];
      if (p.partner != null || this.rand() > 0.6) continue;
      const ranked = adults.filter((o) => o !== r && this.people[o.id].partner == null && Math.abs(o.age - r.age) <= 10
        && compatible(p, this.people[o.id])).sort((a, b) => attraction(r, b, p, this.people[b.id], this.seed) - attraction(r, a, p, this.people[a.id], this.seed));
      const match = ranked[Math.floor(this.rand() * Math.min(3, ranked.length))];
      if (!match) continue;
      const u = this.rand();
      const status = r.age < 26 && u < 0.5 ? 'dating' : u < 0.5 ? 'married' : u < 0.85 ? 'living together' : 'dating';
      this.pair(r.id, match.id, status, w.minute - (2 + this.rand() * 20) * DAY, { quiet: true });
      if (status === 'married') this.people[match.id].surname = p.surname;
    }
    const homes = (w.groups.home ?? []).map((n) => n.id);
    const taken = new Set();
    const homeFor = (r) => {
      if (!taken.has(r.home)) return r.home;
      return homes.find((h) => !taken.has(h)) ?? r.home;
    };
    for (const r of w.residents) {
      const p = this.people[r.id];
      if (p.household != null) continue;
      const c = this.coupleOf(r.id);
      const members = c && c.status !== 'dating' ? [r.id, p.partner] : [r.id];
      const home = homeFor(r);
      taken.add(home);
      const h = { id: this.households.length, home, members, kids: [] };
      this.households.push(h);
      for (const id of members) this.moveTo(id, h, true);
      // Children: couples who live together, and some single parents.
      const parentAge = Math.min(...members.map((id) => w.residents[id].age));
      const chance = members.length === 2 ? 0.6 : 0.18;
      if (parentAge >= 24 && parentAge <= 52 && this.rand() < chance) {
        const n = 1 + Math.floor(this.rand() * (members.length === 2 ? 3 : 2));
        for (let k = 0; k < n; k++) this.addChild(h, members, Math.max(0, Math.min(17, Math.floor(this.rand() * (parentAge - 20)))), true);
      }
    }
    // Young singles sometimes share a flat.
    const singles = this.households.filter((h) => h.members.length === 1 && !h.kids.length && w.residents[h.members[0]].age < 32);
    for (let i = 0; i + 1 < singles.length; i += 2) {
      if (this.rand() > 0.35) continue;
      const [a, b] = [singles[i], singles[i + 1]];
      for (const id of b.members) this.moveTo(id, a, true);
      b.members = [];
      a.flatmates = true;
    }
    for (const r of w.residents) this.onName(r.id, this.name(r.id));
  }

  addChild(h, parents, age, quiet = false) {
    const gender = this.rand() < 0.5 ? 'f' : 'm';
    const surname = this.people[parents[0]].surname;
    const child = { id: this.children.length, first: KIDS[gender][Math.floor(this.rand() * KIDS[gender].length)], surname,
      gender, age, parents: parents.slice(), household: h.id, born: this.world.minute - age * 365 * DAY };
    this.children.push(child);
    h.kids.push(child.id);
    if (!quiet) {
      for (const id of parents) {
        const r = this.world.residents[id];
        r.happiness = clip(r.happiness + 0.2);
        this.episode(id, `${child.first} was born`);
      }
    }
    return child;
  }

  moveTo(id, h, quiet = false) {
    const p = this.people[id];
    const old = this.households[p.household];
    if (old && old !== h) old.members = old.members.filter((m) => m !== id);
    p.household = h.id;
    if (!h.members.includes(id)) h.members.push(id);
    const r = this.world.residents[id];
    r.home = h.home;
    if (quiet) {
      const node = this.world.nav.nodes[h.home];
      if (node && r.goal != null && (r.action === 4 || r.reached)) { r.x = node.x; r.z = node.z; r.goal = h.home; }
    }
  }

  freeHome(except) {
    const used = new Map();
    for (const h of this.households) if (h.members.length) used.set(h.home, (used.get(h.home) ?? 0) + 1);
    const homes = (this.world.groups.home ?? []).map((n) => n.id).filter((n) => n !== except);
    return homes.find((n) => !used.has(n)) ?? homes.sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0))[0];
  }

  // ---- relationships ----
  pair(a, b, status, since = this.world.minute, { quiet = false } = {}) {
    const c = { a: Math.min(a, b), b: Math.max(a, b), status, since, stageSince: since, satisfaction: 0.55 + this.rand() * 0.3, lowSince: null, movedIn: null };
    c.fit = this.fit(c);
    this.couples.set(key(a, b), c);
    this.people[a].partner = b;
    this.people[b].partner = a;
    const w = this.world;
    for (const [x, y] of [[a, b], [b, a]]) {
      const edge = w.residents[x].relationships[y] ?? { familiarity: 0, friendship: 0, trust: 0.5, conflict: 0, encounters: 0, at: w.minute };
      Object.assign(edge, { familiarity: Math.max(edge.familiarity, 0.8), friendship: Math.max(edge.friendship, 0.7), trust: Math.max(edge.trust, 0.75), at: w.minute });
      w.residents[x].relationships[y] = edge;
      this.people[x].crushes[y] = 1;
    }
    if (!quiet) this.note('together', `${this.first(a)} and ${this.first(b)} are now ${status === 'dating' ? 'going out' : status}`, { a, b });
    return c;
  }

  // How well suited a couple is (mean attraction both ways); satisfaction drifts towards a level set by it.
  fit(c) {
    const w = this.world;
    const [a, b] = [w.residents[c.a], w.residents[c.b]];
    return (attraction(a, b, this.people[c.a], this.people[c.b], this.seed) + attraction(b, a, this.people[c.b], this.people[c.a], this.seed)) / 2;
  }

  setStatus(c, status) {
    c.status = status;
    c.stageSince = this.world.minute;
    const [a, b] = [this.first(c.a), this.first(c.b)];
    const text = { 'living together': `${a} and ${b} moved in together`, engaged: `${a} and ${b} got engaged`, married: `${a} and ${b} got married` }[status];
    this.note(status, text, { a: c.a, b: c.b });
    for (const id of [c.a, c.b]) this.episode(id, text);
    if (status === 'living together') this.moveIn(c);
    if (status === 'married') {
      this.people[c.b].surname = this.people[c.a].surname;
      for (const id of [c.a, c.b]) this.onName(id, this.name(id));
      this.wedding(c);
    }
  }

  moveIn(c) {
    const ha = this.household(c.a);
    const hb = this.household(c.b);
    // The one whose household is smaller moves (kids and flatmates stay put).
    const [stay, move] = (ha?.members.length ?? 0) + (ha?.kids.length ?? 0) >= (hb?.members.length ?? 0) + (hb?.kids.length ?? 0) ? [ha, c.b] : [hb, c.a];
    const from = this.household(move);
    this.moveTo(move, stay);
    c.movedIn = move;
    if (from && !from.members.length && from.kids.length) {
      for (const k of from.kids) { this.children[k].household = stay.id; stay.kids.push(k); }
      from.kids = [];
    }
  }

  // Friends of the couple get the wedding in their plans for the next afternoon.
  wedding(c) {
    const w = this.world;
    const venue = w.groups.community?.[0]?.id ?? w.residents[c.a].home;
    const guests = new Set([c.a, c.b]);
    for (const id of [c.a, c.b]) {
      for (const [other, edge] of Object.entries(w.residents[id].relationships)) if (edge.friendship > 0.3 && other !== 'player') guests.add(Number(other));
    }
    for (const id of guests) {
      const r = w.residents[id];
      if (!r || !freeFor(r.plan, 14, 17)) continue;
      r.plan = insertSlot(r.plan, { start: 14, end: 17, activity: 'socialise', with: null, place: venue, note: `wedding of ${this.first(c.a)} and ${this.first(c.b)}` });
    }
  }

  breakUp(c, reason, leaver = c.movedIn ?? c.b) {
    const w = this.world;
    this.couples.delete(key(c.a, c.b));
    const other = leaver === c.a ? c.b : c.a;
    for (const id of [c.a, c.b]) {
      const p = this.people[id];
      p.partner = null;
      p.exes.push(id === c.a ? c.b : c.a);
      p.crushes[id === c.a ? c.b : c.a] = 0;
      const r = w.residents[id];
      r.sadness = clip(r.sadness + 0.3);
      r.stress = clip(r.stress + 0.2);
      const edge = r.relationships[id === c.a ? c.b : c.a];
      if (edge) { edge.friendship = clip(edge.friendship - 0.4); edge.conflict = clip(edge.conflict + 0.5); edge.trust = clip(edge.trust - 0.3); }
    }
    if (c.status !== 'dating') {
      const h = { id: this.households.length, home: this.freeHome(this.household(other)?.home), members: [], kids: [] };
      this.households.push(h);
      this.moveTo(leaver, h);
    }
    const text = `${this.first(c.a)} and ${this.first(c.b)} split up (${reason})`;
    this.note('split', text, { a: c.a, b: c.b, reason });
    for (const id of [c.a, c.b]) this.episode(id, text);
  }

  // ---- the passage of time ----
  update() {
    const w = this.world;
    const minutes = Math.max(0, w.minute - this.lastMinute);
    this.lastMinute = w.minute;
    if (!minutes) return;
    if (w.planDay !== this.planDay) this.applyPlans();
    const hour = (w.minute % DAY) / 60;
    for (const c of this.couples.values()) {
      const [a, b] = [w.residents[c.a], w.residents[c.b]];
      const together = !a.unavailable && !b.unavailable && (range(a, b) < TOGETHER || (a.indoors && b.indoors && a.home === b.home && a.goal === a.home && b.goal === b.home));
      const conflict = ((a.relationships[c.b]?.conflict ?? 0) + (b.relationships[c.a]?.conflict ?? 0)) / 2;
      c.fit ??= this.fit(c);
      const target = clip(-0.15 + 1.1 * c.fit - 0.35 * conflict - 0.2 * (a.stress + b.stress) / 2);
      c.satisfaction = clip(c.satisfaction + (target - c.satisfaction) * Math.min(1, minutes / (1.5 * DAY)) + minutes * (together ? 0.00003 : 0));
      if (together) for (const x of [a, b]) x.loneliness = Math.max(0, x.loneliness - minutes * 0.01);
    }
    // New babies keep their parents up at night.
    if (hour < 5) {
      for (const child of this.children) {
        if (w.minute - child.born > 120 * DAY) continue;
        for (const id of child.parents) {
          const r = w.residents[id];
          if (r && this.people[id].household === child.household) r.fatigue = clip(r.fatigue + minutes * 0.0005);
        }
      }
    }
    this.watchAffairs();
    if (w.minute >= this.hourDue) {
      this.hourDue = w.minute + 60;
      this.hourly();
    }
  }

  hourly() {
    const w = this.world;
    const hour = (w.minute % DAY) / 60;
    // Crushes grow on friends one finds attractive.
    for (const r of w.residents) {
      const p = this.people[r.id];
      const c = this.coupleOf(r.id);
      const open = !c || c.satisfaction < 0.45;
      for (const [oid, edge] of Object.entries(r.relationships)) {
        if (oid === 'player' || edge.friendship < 0.3) continue;
        const o = Number(oid);
        if (o === p.partner) continue;
        const pull = attraction(r, w.residents[o], p, this.people[o], this.seed);
        p.crushes[o] = clip((p.crushes[o] ?? 0) + (open ? pull * edge.friendship * 0.06 - 0.01 : -0.02));
      }
    }
    if (hour >= 9 && hour <= 22) this.askOut();
    for (const c of [...this.couples.values()]) {
      c.satisfaction = clip(c.satisfaction + (this.rand() - 0.5) * 0.05); // good days and bad days
      this.stage(c);
    }
    this.maybeAffair();
    this.births();
  }

  askOut() {
    const w = this.world;
    for (const r of w.residents) {
      const p = this.people[r.id];
      if (p.partner != null || r.unavailable || w.minute - p.rejectedAt < DAY) continue;
      const [oid, crush] = Object.entries(p.crushes).sort((x, y) => y[1] - x[1])[0] ?? [];
      if (crush == null || crush < 0.5) continue;
      const o = Number(oid);
      const q = this.people[o];
      if (!q || q.partner != null || range(r, w.residents[o]) > 4) continue;
      const nerve = 0.3 * r.traits[2] + 0.3 * r.confidence + 0.4 * crush;
      if (nerve < 0.45 + this.rand() * 0.3) continue;
      const yes = (q.crushes[r.id] ?? 0) + attraction(w.residents[o], r, q, p, this.seed) * 0.5 > 0.55 + this.rand() * 0.25;
      if (yes) {
        this.pair(r.id, o, 'dating');
        for (const id of [r.id, o]) this.episode(id, `started going out with ${this.first(id === r.id ? o : r.id)}`);
        this.world.send?.('ask out', r, w.residents[o], 'fancy a drink sometime?', 'yes: now dating');
      } else {
        p.rejectedAt = w.minute;
        p.crushes[o] = crush * 0.5;
        r.sadness = clip(r.sadness + 0.15);
        this.world.send?.('ask out', r, w.residents[o], 'fancy a drink sometime?', 'turned down');
        this.note('turned down', `${this.first(r.id)} asked ${this.first(o)} out and was turned down`, { a: r.id, b: o });
      }
      return; // at most one per hour keeps the town believable
    }
  }

  stage(c) {
    const w = this.world;
    const days = (w.minute - c.stageSince) / DAY;
    const hour = (w.minute % DAY) / 60;
    const step = { dating: ['living together', 2, 0.7], 'living together': ['engaged', 3, 0.75], engaged: ['married', 2, 0.7] }[c.status];
    if (step && hour >= 10 && hour <= 21 && days >= step[1] && c.satisfaction >= step[2] && this.rand() < 0.06) this.setStatus(c, step[0]);
    if (c.satisfaction < 0.25) {
      c.lowSince ??= w.minute;
      if (this.rand() < 0.15) {
        for (const [x, y] of [[c.a, c.b], [c.b, c.a]]) {
          const edge = w.residents[x].relationships[y];
          if (edge) edge.conflict = clip(edge.conflict + 0.1);
        }
        this.note('argument', `${this.first(c.a)} and ${this.first(c.b)} had a row`, { a: c.a, b: c.b });
      }
      if (w.minute - c.lowSince > DAY && this.rand() < 0.3) this.breakUp(c, 'they had grown apart');
    } else if (c.satisfaction > 0.35) c.lowSince = null;
  }

  // An affair needs an unhappy partnership, a mutual attraction, and someone whose own moral
  // weights put little on honesty and promises and who is willing to take risks.
  maybeAffair() {
    const w = this.world;
    if (this.affairs.some((x) => x.state === 'secret') && this.rand() < 0.7) return;
    for (const c of this.couples.values()) {
      if (c.status === 'dating' || c.satisfaction > 0.45) continue;
      for (const id of [c.a, c.b]) {
        const r = w.residents[id];
        const p = this.people[id];
        const morals = w.minds?.[id]?.profile;
        const scruples = morals ? (morals.honesty ?? 0.5) + morals.promises : 1;
        if (scruples > 0.95 || r.traits[7] < 0.5 || this.affairs.some((x) => x.state === 'secret' && (x.cheat === id || x.lover === id))) continue;
        const [oid, crush] = Object.entries(p.crushes).filter(([o]) => Number(o) !== p.partner).sort((x, y) => y[1] - x[1])[0] ?? [];
        if (crush == null || crush < 0.55) continue;
        const o = Number(oid);
        if ((this.people[o].crushes[id] ?? 0) < 0.4 || this.rand() > 0.3) continue;
        const affair = { id: this.affairs.length, cheat: id, lover: o, partner: p.partner, since: w.minute, state: 'secret', knownBy: [] };
        this.affairs.push(affair);
        this.note('affair', `${this.first(id)} began seeing ${this.first(o)} behind ${this.first(p.partner)}'s back`, { a: id, b: o, secret: true });
        this.episode(id, `began seeing ${this.first(o)} in secret`);
        this.secretMeeting(affair);
        return;
      }
    }
  }

  secretMeeting(affair) {
    const w = this.world;
    const parks = w.groups.park ?? [];
    const home = w.nav.nodes[w.residents[affair.partner].home];
    const far = parks.slice().sort((a, b) => range(b, home) - range(a, home))[0];
    if (!far) return;
    for (const [x, y] of [[affair.cheat, affair.lover], [affair.lover, affair.cheat]]) {
      const r = w.residents[x];
      if (!freeFor(r.plan, 12.5, 13.5)) continue;
      r.plan = insertSlot(r.plan, { start: 12.5, end: 13.5, activity: 'socialise', with: y, place: far.id, note: `meeting ${this.first(y)}` });
    }
  }

  // Who saw the lovers together, and what they do with it.
  watchAffairs() {
    const w = this.world;
    for (const a of this.affairs) {
      if (a.state !== 'secret') continue;
      const [x, y] = [w.residents[a.cheat], w.residents[a.lover]];
      if (x.indoors || y.indoors || x.unavailable || y.unavailable || range(x, y) > 4) continue;
      for (const wit of w.map.near(x, SEE)) {
        if (wit === x || wit === y || wit.indoors || a.knownBy.includes(wit.id) || !canSee(wit, x, w.map)) continue;
        if (wit.id === a.partner) { this.discover(a, null); break; }
        const toPartner = wit.relationships[a.partner]?.friendship ?? 0;
        if (toPartner < 0.25) continue;
        a.knownBy.push(wit.id);
        if (!this.secrets.has(wit.id)) this.secrets.set(wit.id, new Set());
        this.secrets.get(wit.id).add(a.id);
        this.episode(wit.id, `saw ${this.first(a.cheat)} with ${this.first(a.lover)}`);
        this.note('seen', `${this.first(wit.id)} saw ${this.first(a.cheat)} and ${this.first(a.lover)} together`, { witness: wit.id, secret: true });
      }
    }
    // A witness who meets the betrayed partner decides whether to tell.
    for (const [wid, set] of this.secrets) {
      const wit = w.residents[wid];
      for (const aid of [...set]) {
        const a = this.affairs[aid];
        if (a.state !== 'secret') { set.delete(aid); continue; }
        const p = w.residents[a.partner];
        if (range(wit, p) > 3 || wit.indoors || p.indoors) continue;
        set.delete(aid);
        const morals = w.minds?.[wid]?.profile;
        const loyalty = (wit.relationships[a.partner]?.friendship ?? 0) - (wit.relationships[a.cheat]?.friendship ?? 0);
        const tells = loyalty + (morals?.honesty ?? 0.5) * 0.6 > 0.45 + this.rand() * 0.3;
        if (tells) {
          this.world.send?.('tell', wit, p, `saw ${this.first(a.cheat)} with ${this.first(a.lover)}`, 'belief: partner unfaithful');
          this.discover(a, wid);
        } else {
          this.note('kept quiet', `${this.first(wid)} said nothing to ${this.first(a.partner)} about what they saw`, { witness: wid, secret: true });
        }
      }
    }
  }

  discover(a, source) {
    const w = this.world;
    a.state = 'discovered';
    const p = w.residents[a.partner];
    p.anger = clip(p.anger + 0.5);
    p.sadness = clip(p.sadness + 0.4);
    p.stress = clip(p.stress + 0.3);
    const edge = p.relationships[a.cheat];
    if (edge) { edge.trust = 0.1; edge.conflict = clip(edge.conflict + 0.6); }
    const lover = p.relationships[a.lover];
    if (lover) { lover.trust = clip(lover.trust - 0.4); lover.conflict = clip(lover.conflict + 0.5); }
    const how = source == null ? 'saw them together' : `was told by ${this.first(source)}`;
    this.note('found out', `${this.first(a.partner)} found out about ${this.first(a.cheat)} and ${this.first(a.lover)} (${how})`, { a: a.partner, b: a.cheat });
    this.episode(a.partner, `found out about ${this.first(a.cheat)} and ${this.first(a.lover)}`);
    const guilt = w.minds?.[a.cheat];
    if (guilt) guilt.guilt = clip(guilt.guilt + 0.5);
    const c = this.couple(a.partner, a.cheat);
    if (!c) return;
    const empathy = w.minds?.[a.partner]?.profile?.empathy ?? 0.5;
    const forgive = empathy + c.satisfaction + (this.kidsOf(a.partner).length ? 0.2 : 0) > 0.95 + this.rand() * 0.4;
    if (forgive) {
      a.state = 'ended';
      c.satisfaction = 0.2;
      this.note('forgiven', `${this.first(a.partner)} decided to give ${this.first(a.cheat)} another chance`, { a: a.partner, b: a.cheat });
    } else {
      a.state = 'ended';
      this.breakUp(c, 'an affair', a.cheat);
      if (this.people[a.lover].partner == null && (this.people[a.lover].crushes[a.cheat] ?? 0) > 0.5) this.pair(a.cheat, a.lover, 'dating');
    }
  }

  births() {
    const w = this.world;
    for (const c of this.couples.values()) {
      if (c.status === 'dating' || c.expecting) {
        if (c.expecting && w.minute >= c.expecting) {
          c.expecting = null;
          const h = this.household(c.a);
          const child = this.addChild(h, [c.a, c.b], 0);
          this.note('baby', `${this.first(c.a)} and ${this.first(c.b)} welcomed a baby ${child.gender === 'f' ? 'girl' : 'boy'}, ${child.first}`, { a: c.a, b: c.b });
        }
        continue;
      }
      const ages = [w.residents[c.a].age, w.residents[c.b].age];
      const kids = this.kidsOf(c.a).filter((k) => k.parents.includes(c.b)).length;
      if (Math.min(...ages) > 43 || kids >= 3 || c.satisfaction < 0.65 || this.rand() > 0.0012) continue;
      c.expecting = w.minute + 2 * DAY;
      const same = this.people[c.a].gender === this.people[c.b].gender;
      const text = same ? `${this.first(c.a)} and ${this.first(c.b)} are adopting a baby` : `${this.first(c.a)} and ${this.first(c.b)} are expecting a baby`;
      this.note('expecting', text, { a: c.a, b: c.b });
      for (const id of [c.a, c.b]) this.episode(id, text);
    }
  }

  // ---- day plans: school runs, family dinners, date nights ----
  applyPlans() {
    const w = this.world;
    this.planDay = w.planDay;
    const day = Math.max(0, w.planDay ?? 0);
    const school = w.groups.community?.[0]?.id;
    const add = (id, slot) => {
      const r = w.residents[id];
      if (!r?.plan || !freeFor(r.plan, slot.start, slot.end)) return false;
      r.plan = insertSlot(r.plan, slot);
      return true;
    };
    for (const h of this.households) {
      if (!h.members.length) continue;
      const schoolKids = h.kids.map((k) => this.children[k]).filter((k) => k.age >= 4 && k.age <= 11);
      if (schoolKids.length && school != null) {
        const order = h.members.slice().sort((a, b) => ((a + day) % 2) - ((b + day) % 2));
        const names = schoolKids.map((k) => k.first).join(' and ');
        if (!add(order[0], { start: 8.25, end: 8.75, activity: 'socialise', with: null, place: school, note: `school run with ${names}` })) add(order[1] ?? order[0], { start: 8.25, end: 8.75, activity: 'socialise', with: null, place: school, note: `school run with ${names}` });
        add(order[1] ?? order[0], { start: 15.25, end: 15.75, activity: 'socialise', with: null, place: school, note: `picking up ${names}` });
      }
      if (h.members.length > 1 || h.kids.length) {
        for (const id of h.members) add(id, { start: 18.5, end: 19.5, activity: 'home', with: null, place: h.home, note: h.flatmates ? 'tea with the flatmates' : 'family tea' });
      }
    }
    const base = Math.floor(w.minute / DAY) * DAY;
    for (const c of this.couples.values()) {
      if ((c.a + c.b + day) % 3 !== 0 && c.satisfaction > 0.5) continue;
      const place = w.residents[c.a].preferredFood;
      for (const [x, y] of [[c.a, c.b], [c.b, c.a]]) {
        if (!add(x, { start: 19.75, end: 21.25, activity: 'socialise', with: y, place, note: `date night with ${this.first(y)}` })) continue;
        w.minds?.[x]?.commitments.push({ kind: 'meet', to: y, due: base + 19.75 * 60, until: base + 21.25 * 60, place, madeAt: w.minute, state: 'open', attended: false });
      }
    }
    for (const a of this.affairs) if (a.state === 'secret') this.secretMeeting(a);
  }

  // ---- what the inspector and conversations read ----
  describe(id) {
    const p = this.people[id];
    const c = this.coupleOf(id);
    const h = this.household(id);
    return {
      name: this.name(id), gender: p.gender, orientation: p.orientation,
      status: c ? c.status : 'single', partner: c ? p.partner : null, satisfaction: c?.satisfaction ?? null,
      expecting: Boolean(c?.expecting),
      household: h ? { members: h.members.filter((m) => m !== id), kids: h.kids.map((k) => this.children[k]), flatmates: Boolean(h.flatmates) } : null,
      kids: this.kidsOf(id),
      crushes: Object.entries(p.crushes).filter(([o, v]) => v > 0.25 && Number(o) !== p.partner).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([o, v]) => ({ id: Number(o), level: v })),
      exes: p.exes.slice(-3),
      affair: this.affairs.find((a) => a.state === 'secret' && (a.cheat === id || a.lover === id)) ?? null,
      knowsSecret: [...(this.secrets.get(id) ?? [])].map((aid) => this.affairs[aid]),
    };
  }

  // ---- saving ----
  toJSON() {
    return { version: 1, people: this.people.map(({ id, gender, orientation, first, surname, partner, crushes, exes, household, rejectedAt }) =>
      ({ id, gender, orientation, first, surname, partner, crushes, exes, household, rejectedAt })),
    couples: [...this.couples.values()], children: this.children, households: this.households, affairs: this.affairs,
    secrets: [...this.secrets].map(([k, v]) => [k, [...v]]), timeline: this.timeline.slice(0, 40), hourDue: this.hourDue };
  }

  load(data) {
    const n = this.world.residents.length;
    if (!data || data.version !== 1 || !Array.isArray(data.people) || data.people.length !== n) return false;
    const valid = (id) => id == null || (Number.isInteger(id) && id >= 0 && id < n);
    if (!data.people.every((p) => p && valid(p.partner) && typeof p.first === 'string' && typeof p.surname === 'string')) return false;
    this.people = data.people.map((p) => ({ ...p, crushes: { ...(p.crushes ?? {}) }, exes: Array.isArray(p.exes) ? p.exes.filter(valid) : [], expecting: null }));
    this.couples = new Map((data.couples ?? []).filter((c) => valid(c.a) && valid(c.b) && STATUSES.includes(c.status)).map((c) => [key(c.a, c.b), c]));
    this.children = Array.isArray(data.children) ? data.children : [];
    this.households = Array.isArray(data.households) ? data.households : [];
    this.affairs = Array.isArray(data.affairs) ? data.affairs : [];
    this.secrets = new Map((data.secrets ?? []).map(([k, v]) => [k, new Set(v)]));
    this.timeline = Array.isArray(data.timeline) ? data.timeline : [];
    if (Number.isFinite(data.hourDue)) this.hourDue = data.hourDue;
    for (const h of this.households) {
      if (!this.world.nav.nodes[h.home]) return false;
      for (const id of h.members) if (valid(id)) this.world.residents[id].home = h.home;
    }
    for (const r of this.world.residents) this.onName(r.id, this.name(r.id));
    this.planDay = null;
    return true;
  }
}
