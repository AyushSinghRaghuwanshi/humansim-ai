import { NavGraph } from '../nav/navGraph.js';
import { seededRandom } from '../world/random.js';
import { Neighbourhood, canSee } from './perception.js';
import { ACTIVITY_ACTION, PLAN_ACTIVITIES, currentSlot, proceduralPlan, reconcile } from './plans.js';
import { hoursByNode, isOpen } from '../world/openingHours.js';

export const ACTIONS = ['Continue', 'Eat', 'Rest', 'Work', 'Go home', 'Socialise', 'Explore', 'Help', 'Seek help', 'Avoid', 'Investigate', 'Shop',
  'Eat elsewhere', 'Inform'];
export const ACT = Object.freeze(Object.fromEntries(ACTIONS.map((name, index) => [name.toUpperCase().replaceAll(' ', '_'), index])));
export const OBSERVATIONS = [
  'openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'courage', 'empathy', 'risk tolerance',
  'health', 'hunger', 'energy', 'fatigue', 'fear', 'anger', 'happiness', 'sadness', 'stress', 'confidence', 'trust', 'loneliness',
  'nearby residents', 'familiarity', 'friendship', 'need for help nearby', 'recent danger memory', 'recent social memory',
  'time sine', 'time cosine', 'work hours', 'sleep hours',
  'food distance', 'home distance', 'work distance', 'park distance', 'shop distance', 'local danger', 'event distance',
  'at destination', 'work progress', ...ACTIONS.map((action) => `activity: ${action}`),
  // Schema 2 appends these, so the first 51 features are still schema 1.
  'remembered closure: usual meal', 'heard closure: usual meal', 'open alternative distance',
  'nearby resident heading to a known closure',
  // Schema 3 appends the day plan.
  ...PLAN_ACTIVITIES.map((activity) => `plan: ${activity}`), 'plan: companion nearby', 'plan: meeting place distance',
];
export const POLICY_SCHEMA = 3;
export const REWARD_REVISION = 9;
// A shut café is remembered for hours, not days.
const MEMORY_DAYS = { closed: 1 / 3, 'closure report': 1 / 3 };
const KNOWN = 0.3;
const SEE_CLOSURE = 8;
const CLOSURE_KINDS = ['closed', 'closure report'];
export const DECISION_SECONDS = 4;
const RADIUS = 20;
const REACH = 1;
const MAX_MEMORIES = 20;
const MAX_RELATIONSHIPS = 16;
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const eatingAction = (action) => action === ACT.EAT || action === ACT.EAT_ELSEWHERE;

export class Society {
  // plans: null, 'procedural', or 'external' (set with setPlans, e.g. from the LLM planner).
  constructor(layout, count, seed, { nav = new NavGraph(layout), startMinute = 6 * 60, closures = true, plans = 'procedural' } = {}) {
    this.layout = layout;
    this.nav = nav;
    this.seed = seed;
    this.rand = seededRandom(seed);
    this.minute = startMinute;
    this.eventDue = this.minute + 75;
    this.closures = closures;
    this.closed = new Map();
    this.openingHours = hoursByNode(layout);
    this.enforceBusinessHours = false;
    this.closureDue = this.minute;
    this.events = [];
    this.places = new Map(layout.destinations.map((place) => [place.node, place]));
    this.groups = {};
    for (const place of layout.destinations) (this.groups[place.kind] ??= []).push(nav.nodes[place.node]);
    this.map = new Neighbourhood(layout);
    this.residents = Array.from({ length: count }, (_, id) => this.makeResident(id));
    this.planSource = plans;
    this.planDay = null;
    this.planRand = seededRandom(seed * 31 + 7);
    if (plans === 'procedural') this.makePlans();
  }

  // ---- Day plans (schema 3) ----
  planningDay() { return Math.floor((this.minute - 360) / 1440); }

  partnerFor(r) {
    const ties = Object.entries(r.relationships);
    if (ties.length) {
      return Number(ties.reduce((best, cur) => (cur[1].friendship > best[1].friendship
        || (cur[1].friendship === best[1].friendship && Number(cur[0]) < Number(best[0])) ? cur : best))[0]);
    }
    const home = this.nav.nodes[r.home];
    const others = this.residents.filter((o) => o !== r)
      .sort((a, b) => range(home, this.nav.nodes[a.home]) - range(home, this.nav.nodes[b.home]) || a.id - b.id);
    return others.length ? others[Math.floor(this.planRand() * Math.min(3, others.length))].id : null;
  }

  makePlans() {
    const plans = new Map(this.residents.map((r) => {
      const partner = this.partnerFor(r);
      return [r.id, proceduralPlan(r, this.planRand, partner, r.preferredPark)];
    }));
    this.setPlans(plans);
  }

  // Redraw one resident's plan (a moved shift). Others keep theirs.
  makePlanFor(r) {
    if (this.planSource === 'external') return;
    r.plan = proceduralPlan(r, this.planRand, this.partnerFor(r), r.preferredPark);
    r.planBy = 'procedural planner';
    r.metSlots = new Set();
    r.meetupsPlanned += r.plan.filter((s) => s.activity === 'socialise' && s.with != null).length;
  }

  // plans: Map(resident id -> plan). Residents missing from the map keep the plan they had.
  setPlans(plans) {
    if (this.planSource !== 'external') reconcile(plans);
    for (const r of this.residents) {
      if (!plans.has(r.id)) continue;
      r.plan = plans.get(r.id);
      r.planBy = plans.by?.get(r.id) ?? 'procedural planner';
      r.metSlots = new Set();
      r.meetupsPlanned += r.plan.filter((s) => s.activity === 'socialise' && s.with != null).length;
    }
    this.planDay = this.planningDay();
  }

  planSlot(r) { return this.planSource ? currentSlot(r.plan, (this.minute % 1440) / 60) : null; }

  followsPlan(r, action, slot) {
    const wanted = ACTIVITY_ACTION[slot.activity];
    const hour = (this.minute % 1440) / 60;
    if (wanted === ACT.EAT) return eatingAction(action);
    if (wanted === ACT.WORK) return action === ACT.WORK && hour >= r.shift && hour < r.shift + 8;
    return action === wanted;
  }

  planFeatures(r, s, distance) {
    const slot = this.planSlot(r);
    return [
      ...PLAN_ACTIVITIES.map((a) => Number(slot?.activity === a)),
      Number(Boolean(slot && slot.with != null && s.nearby.some((o) => o.id === slot.with))),
      slot && slot.place != null ? distance(this.nav.nodes[slot.place]) : 1,
    ];
  }

  makeResident(id) {
    const rand = seededRandom(Math.imul(this.seed + 11, 65537) + id);
    const homes = this.groups.home;
    const home = homes[Math.floor(rand() * homes.length)];
    const preferred = (kind) => {
      const choices = [...(this.groups[kind] ?? homes)].sort((a, b) => range(home, a) - range(home, b));
      return choices[Math.floor(rand() * Math.min(4, choices.length))].id;
    };
    const traits = Array.from({ length: 8 }, () => 0.15 + 0.7 * rand());
    const shift = 7.5 + rand() * 2;
    const work = preferred('work');
    return {
      id, x: home.x, z: home.z, heading: rand() * 2 * Math.PI, home: home.id, work,
      age: 19 + Math.floor(rand() * 53), occupation: ['Accountant', 'Designer', 'Technician', 'Administrator'][id % 4],
      shift, sleep: 21.5 + rand() * 2.5, traits, preferredFood: preferred('food'), preferredPark: preferred('park'),
      health: 0.85 + rand() * 0.15, hunger: rand() * 0.55, energy: 0.45 + rand() * 0.55, fatigue: rand() * 0.55,
      fear: 0, anger: 0, happiness: 0.55, sadness: 0.1, stress: 0.12, confidence: 0.6, trust: 0.5, loneliness: rand() * 0.4,
      action: ACT.GO_HOME, goal: home.id, workDone: 0, unavailable: false,
      memories: [], relationships: {}, activitySince: this.minute,
      reached: true, controller: 'Resident rules', decision: null,
      meals: 0, wastedTrips: 0, informs: 0, usefulInforms: 0,
      plan: null, planMinutes: 0, plannedMinutes: 0, meetups: 0, meetupsPlanned: 0, metSlots: new Set(),
    };
  }

  remember(resident, kind, who, x, z, importance = 1, source) {
    const index = resident.memories.findIndex((m) => m.kind === kind && m.who === who && range(m, { x, z }) < 8);
    if (index >= 0) resident.memories.splice(index, 1);
    resident.memories.unshift({ kind, who, x, z, importance, at: this.minute, source });
    if (resident.memories.length > MAX_MEMORIES) {
      resident.memories.sort((a, b) => this.memoryWeight(b) - this.memoryWeight(a));
      resident.memories.length = MAX_MEMORIES;
      resident.memories.sort((a, b) => b.at - a.at);
    }
  }

  memoryWeight(memory) {
    return memory.importance * Math.exp(-Math.max(0, this.minute - memory.at) / (1440 * (MEMORY_DAYS[memory.kind] ?? 1)));
  }

  knowsClosed(r, node, kinds = CLOSURE_KINDS) {
    if (node == null) return 0;
    return Math.max(0, ...r.memories.filter((m) => kinds.includes(m.kind) && m.who === node).map((m) => this.memoryWeight(m)));
  }

  // Service disruptions: any café may shut for several hours, chosen uniformly so that
  // avoiding one's usual café is no shortcut around remembering which ones are shut.
  scheduleClosures() {
    for (const [node, until] of this.closed) if (until <= this.minute) this.closed.delete(node);
    if (!this.closures || this.minute < this.closureDue || !this.residents.length) return;
    const foods = this.groups.food;
    this.closed.set(foods[Math.floor(this.rand() * foods.length)].id, this.minute + 360 + this.rand() * 240);
    this.closureDue = this.minute + 60 + this.rand() * 30;
  }

  // A closure is only seen at the door. Seeing a café open corrects stale or wrong reports,
  // and the person who passed the report on is trusted a little more or less.
  noticeClosures(r) {
    const relevant = new Set([...this.closed.keys(), ...r.memories.filter((m) => CLOSURE_KINDS.includes(m.kind)).map((m) => m.who)]);
    for (const node of relevant) {
      const food = this.nav.nodes[node];
      if (!food || range(r, food) > SEE_CLOSURE) continue;
      const shut = this.closed.has(node);
      for (const report of r.memories.filter((m) => m.kind === 'closure report' && m.who === node)) {
        const edge = r.relationships[report.source];
        if (edge) edge.trust = clip(edge.trust + (shut ? 0.05 : -0.08));
      }
      if (shut) this.remember(r, 'closed', node, food.x, food.z, 1);
      else r.memories = r.memories.filter((m) => !(m.who === node && CLOSURE_KINDS.includes(m.kind)));
    }
  }

  shareClosure(speaker, listener, deliberate = false) {
    const trust = listener.relationships[speaker.id]?.trust ?? 0.5;
    if (!deliberate && trust < 0.55) return false;
    const known = speaker.memories.filter((m) => CLOSURE_KINDS.includes(m.kind) && this.memoryWeight(m) >= KNOWN)
      .sort((a, b) => (a.who !== listener.goal) - (b.who !== listener.goal) || this.memoryWeight(b) - this.memoryWeight(a));
    for (const memory of known) {
      if (this.knowsClosed(listener, memory.who) >= KNOWN) continue;
      this.remember(listener, 'closure report', memory.who, memory.x, memory.z, this.memoryWeight(memory) * (0.6 + 0.4 * trust), speaker.id);
      return true;
    }
    return false;
  }

  shareWarning(speaker, listener) {
    const trust = listener.relationships[speaker.id]?.trust ?? 0.5;
    if (trust < 0.55) return;
    const firsthand = speaker.memories.find((memory) => memory.kind === 'danger'
      && this.minute - memory.at <= 60 && this.memoryWeight(memory) >= 0.45);
    if (!firsthand || listener.memories.some((memory) => memory.who === firsthand.who
      && (memory.kind === 'danger' || memory.kind === 'warning') && this.minute - memory.at <= 120)) return;
    this.remember(listener, 'warning', firsthand.who, firsthand.x, firsthand.z,
      this.memoryWeight(firsthand) * trust * 0.8, speaker.id);
  }

  relationship(r, other, change) {
    if (!(other in r.relationships) && Object.keys(r.relationships).length >= MAX_RELATIONSHIPS) {
      const least = Object.entries(r.relationships).sort((a, b) => a[1].at - b[1].at)[0][0];
      delete r.relationships[least];
    }
    const edge = r.relationships[other] ?? { familiarity: 0, friendship: 0, trust: 0.5, conflict: 0, encounters: 0, at: this.minute };
    if (this.minute - edge.at >= 5 || edge.encounters === 0) edge.encounters++;
    edge.familiarity = clip(edge.familiarity + Math.abs(change));
    edge.friendship = clip(edge.friendship + change * 0.8);
    edge.trust = clip(edge.trust + change);
    edge.conflict = clip(edge.conflict - change * 0.6);
    edge.at = this.minute;
    r.relationships[other] = edge;
  }

  encounter(r, kind) {
    const hostile = kind === 'harm';
    this.remember(r, kind, 'player', r.x, r.z, hostile ? 1 : 0.55);
    this.relationship(r, 'player', hostile ? -0.28 : 0.13);
    if (hostile) {
      r.fear = clip(r.fear + 0.3 * (1 - r.traits[5]));
      r.anger = clip(r.anger + 0.25);
    }
  }

  event(x, z, kind = 'disturbance', intensity = 0.8, minutes = 26) {
    this.events.push({ id: `${kind}:${Math.round(x)}:${Math.round(z)}`, x, z, kind, intensity, expires: this.minute + minutes });
    if (this.events.length > 24) this.events.shift();
  }

  scheduledOpen(node) {
    return isOpen(this.openingHours.get(node), this.minute);
  }

  senses() {
    this.map.rebuild(this.residents.filter((r) => !r.unavailable && !r.indoors));
    return this.residents.map((r) => {
      const nearby = this.map.near(r, RADIUS).filter((other) => other !== r && canSee(r, other, this.map));
      nearby.sort((a, b) => range(r, a) - range(r, b) || a.id - b.id);
      const event = this.events.filter((e) => range(r, e) <= 9 || (range(r, e) < RADIUS && canSee(r, e, this.map)))
        .sort((a, b) => range(r, a) - range(r, b))[0];
      const friend = nearby.reduce((best, other) => (r.relationships[other.id]?.friendship ?? 0) >
        (r.relationships[best?.id]?.friendship ?? -1) ? other : best, null);
      const needsHelp = nearby.find((other) => other.health < 0.74 || other.action === ACT.SEEK_HELP);
      const nearest = (...kinds) => kinds.flatMap((kind) => this.groups[kind] ?? [])
        .reduce((best, node) => !best || range(r, node) < range(r, best) ? node : best, null);
      const dangerous = (node) => this.events.some((e) => range(node, e) < 11 && (e === event ||
        r.memories.some((m) => m.kind === 'danger' && range(m, e) < 10 && this.memoryWeight(m) > 0.15)));
      const food = this.nav.nodes[r.preferredFood];
      const park = this.nav.nodes[r.preferredPark];
      let meal = r.hunger < 0.66 && range(r, food) < 65 && !dangerous(food) ? food : nearest('food');
      const warnsAbout = (node) => r.memories.some((memory) => memory.kind === 'warning'
        && this.minute - memory.at <= 120 && this.memoryWeight(memory) > 0.24 && range(memory, node) < 9);
      if (meal && warnsAbout(meal)) {
        meal = this.groups.food.filter((node) => !warnsAbout(node))
          .reduce((best, node) => !best || range(r, node) < range(r, best) ? node : best, null) ?? meal;
      }
      const knownClosed = new Set(r.memories.filter((m) => CLOSURE_KINDS.includes(m.kind) && this.memoryWeight(m) >= KNOWN).map((m) => m.who));
      const alternative = this.groups.food.filter((node) => node !== meal && !knownClosed.has(node.id) && this.scheduledOpen(node.id))
        .reduce((best, node) => !best || range(r, node) < range(r, best) ? node : best, null);
      const informee = nearby.find((other) => eatingAction(other.action) && !other.reached && knownClosed.has(other.goal));
      return {
        nearby, event, friend, needsHelp, nearest, alternative, informee,
        food: meal,
        park: range(r, park) < 95 ? park : nearest('park', 'rest'),
        shop: this.openingHours.size ? (this.groups.shop ?? []).filter((node) => this.scheduledOpen(node.id))
          .reduce((best, node) => !best || range(r, node) < range(r, best) ? node : best, null) : nearest('shop'),
        home: this.nav.nodes[r.home], work: this.nav.nodes[r.work],
      };
    });
  }

  observe() {
    const senses = this.senses();
    const hour = (this.minute % 1440) / 60;
    return this.residents.map((r, i) => {
      const s = senses[i];
      const distance = (place) => place ? clip(range(r, place) / 160) : 1;
      const memory = (kind) => Math.max(0, ...r.memories.filter((m) => m.kind === kind).map((m) => this.memoryWeight(m)));
      const edge = r.relationships[s.friend?.id];
      const clock = hour / 24 * 2 * Math.PI;
      const obs = [
        ...r.traits, r.health, r.hunger, r.energy, r.fatigue, r.fear, r.anger, r.happiness, r.sadness, r.stress, r.confidence, r.trust, r.loneliness,
        clip(s.nearby.length / 6), edge?.familiarity ?? 0, edge?.friendship ?? 0, Number(Boolean(s.needsHelp)),
        Math.max(memory('danger'), memory('harm'), memory('warning')), Math.max(memory('met'), memory('greet')),
        (1 + Math.sin(clock)) / 2, (1 + Math.cos(clock)) / 2, Number(hour >= r.shift && hour < r.shift + 8),
        Number(hour >= r.sleep || hour < 5.5), distance(s.food), distance(s.home), distance(s.work), distance(s.park), distance(s.shop),
        s.event?.intensity ?? 0, distance(s.event), Number(r.reached), r.workDone, ...ACTIONS.map((_, a) => Number(a === r.action)),
        this.knowsClosed(r, s.food?.id, ['closed']), this.knowsClosed(r, s.food?.id, ['closure report']),
        distance(s.alternative), Number(Boolean(s.informee)),
        ...this.planFeatures(r, s, distance),
      ];
      return { obs, senses: s };
    });
  }

  // Hand-written controller. With memory off it ignores what it knows about closures; with plan
  // off it ignores the day plan.
  rule(r, row, memory = true, plan = true) {
    return this.ruleWithReason(r, row, memory, plan).action;
  }

  // The same rules, also returning which one fired (the inspector's explanation for rule-driven
  // residents: for rules, the rule that fired is the whole explanation).
  ruleWithReason(r, row, memory = true, plan = true) {
    const o = row.obs;
    const pick = (action, reason) => ({ action, reason });
    if (o[35] > 0.4 && (r.fear + 0.38 * (1 - r.traits[5]) + 0.3 * o[24]) > 0.48) return pick(ACT.AVOID, 'danger nearby and fear (with low courage) above the threshold');
    if (r.hunger > 0.45) {
      return memory && Math.max(o[53], o[54]) >= KNOWN && row.senses.alternative
        ? pick(ACT.EAT_ELSEWHERE, 'hungry, and remembers that the usual café is shut') : pick(ACT.EAT, 'hunger above 45%');
    }
    if (r.fatigue > 0.62 || r.energy < 0.34) return pick(ACT.REST, 'fatigue above 62% or energy below 34%');
    if (r.health < 0.52) return row.senses.nearby.length ? pick(ACT.SEEK_HELP, 'unwell, with people nearby') : pick(ACT.REST, 'unwell, nobody nearby');
    if (o[29]) return pick(ACT.GO_HOME, 'bedtime');
    if (o[23] && r.traits[6] > 0.5) return pick(ACT.HELP, 'someone nearby needs help, and empathy above 50%');
    if (memory && row.senses.informee && r.traits[6] > 0.45) return pick(ACT.INFORM, 'someone nearby is heading to a café it knows is shut');
    const slot = plan ? this.planSlot(r) : null;
    if (slot) {
      const wanted = ACTIVITY_ACTION[slot.activity];
      const sensible = { [ACT.WORK]: o[28] && r.workDone < 0.93, [ACT.EAT]: r.hunger > 0.15, [ACT.REST]: r.fatigue > 0.15 || r.energy < 0.85 };
      if (sensible[wanted] ?? true) {
        if (wanted === ACT.EAT && memory && Math.max(o[53], o[54]) >= KNOWN && row.senses.alternative) return pick(ACT.EAT_ELSEWHERE, 'plan says eat, and the usual café is known to be shut');
        return pick(wanted, `the day plan says ${slot.activity}${slot.note ? ` (${slot.note})` : ''}`);
      }
    }
    if (o[28] && r.workDone < 0.93) return pick(ACT.WORK, 'within shift hours and the day\'s work is unfinished');
    if (r.loneliness > 0.45 - r.traits[2] * 0.15) return pick(ACT.SOCIALISE, 'loneliness above a threshold that falls with extraversion');
    if (o[35] > 0.4 && r.traits[0] + r.traits[7] > 1.15) return pick(ACT.INVESTIGATE, 'something is happening nearby, and curious and bold enough');
    if (!r.reached) return pick(ACT.CONTINUE, 'still on the way to the current goal');
    return r.hunger > 0.24 ? pick(ACT.SHOP, 'nothing pressing, a little peckish') : pick(ACT.EXPLORE, 'nothing pressing');
  }

  assign(r, action, s) {
    if (r.unavailable || action === ACT.CONTINUE) return;
    // Meals and rest are commitments. A resident can break them for an observed hazard.
    // Plans are commitments, broken by an observed hazard or by learning the destination is shut.
    if (action !== ACT.AVOID && !(eatingAction(r.action) && (this.knowsClosed(r, r.goal) >= KNOWN || !this.scheduledOpen(r.goal)))) {
      if (eatingAction(r.action) && (!r.reached || r.hunger > 0.22)) return;
      if (r.action === ACT.REST && (!r.reached || r.fatigue > 0.33 || r.energy < 0.58)) return;
      if (!r.reached && this.minute - r.activitySince < 24) return;
      // Revision 7: work and company are commitments too. The policy picks the activity;
      // this layer carries it out unless the resident gets very hungry or tired.
      const urgent = r.hunger > 0.7 || r.fatigue > 0.8 || r.health < 0.5;
      const hour = (this.minute % 1440) / 60;
      if (r.action === ACT.WORK && r.reached && !urgent && r.workDone < 1 && hour >= r.shift && hour < r.shift + 8) return;
      if (r.action === ACT.SOCIALISE && r.reached && !urgent && r.loneliness > 0.05 && this.minute - r.activitySince < 30) return;
    }
    let target;
    const nearOther = (other) => other && (range(r, other) < 3 ? this.nav.nearest(r.x, r.z) : this.nav.nearest(other.x, other.z));
    switch (action) {
      case ACT.EAT: target = s.food?.id; break;
      case ACT.EAT_ELSEWHERE: target = s.alternative?.id; break;
      case ACT.INFORM: target = nearOther(s.informee); break;
      case ACT.REST: {
        const publicRest = s.nearest('park', 'rest', 'community');
        const rest = publicRest && range(r, publicRest) < range(r, s.home) ? publicRest : s.home;
        target = range(r, rest) < 38 ? rest.id : this.nav.nearest(r.x, r.z);
        break;
      }
      case ACT.WORK: target = r.work; break;
      case ACT.GO_HOME: target = r.home; break;
      case ACT.SOCIALISE: {
        const slot = this.planSlot(r);
        if (slot?.activity === 'socialise' && slot.place != null) {
          const partner = s.nearby.find((o) => o.id === slot.with);
          target = partner && range(r, partner) < 8 ? nearOther(partner) : slot.place;
        } else {
          target = nearOther(s.friend) ?? s.park?.id;
        }
        break;
      }
      case ACT.EXPLORE: target = s.park?.id; break;
      case ACT.HELP: target = nearOther(s.needsHelp) ?? r.goal; break;
      case ACT.SEEK_HELP: target = nearOther(s.nearby.find((other) => other.traits[6] > 0.42)) ?? s.nearest('community', 'police')?.id; break;
      case ACT.INVESTIGATE: target = s.event ? this.nav.nearest(s.event.x, s.event.z) : r.goal; break;
      case ACT.SHOP: target = s.shop?.id; break;
      case ACT.AVOID: {
        const from = s.event;
        if (!from) return;
        const current = this.nav.nearest(r.x, r.z);
        target = [current, ...this.nav.adj.get(current).map((edge) => edge.to)]
          .reduce((best, node) => range(this.nav.nodes[node], from) > range(this.nav.nodes[best], from) ? node : best);
        // At the safest junction, home gives a meaningful fallback goal.
        if (target === current && range(r, from) > 10) target = r.home;
        break;
      }
      default: return;
    }
    if (target == null || (target === r.goal && action === r.action)) return;
    const place = this.nav.nodes[target];
    r.action = action;
    r.goal = target;
    r.reached = range(r, place) <= REACH;
    r.indoors = false;
    r.activitySince = this.minute;
  }

  advance(minutes) {
    const fromDay = Math.floor(this.minute / 1440);
    this.minute += minutes;
    const hour = (this.minute % 1440) / 60;
    this.events = this.events.filter((event) => event.expires > this.minute);
    this.scheduleClosures();
    if (this.minute >= this.eventDue && this.residents.length) {
      const resident = this.residents[Math.floor(this.rand() * this.residents.length)];
      this.event(resident.x + 4, resident.z, 'disturbance', 0.45 + this.rand() * 0.45);
      this.eventDue = this.minute + 65 + this.rand() * 35;
    }
    if (this.planSource === 'procedural' && this.planningDay() !== this.planDay) this.makePlans();
    for (const r of this.residents) {
      if (Math.floor(this.minute / 1440) > fromDay) r.workDone = 0;
      const atGoal = range(r, this.nav.nodes[r.goal]) <= REACH;
      const shut = this.closed.has(r.goal) || !this.scheduledOpen(r.goal);
      if (atGoal && !r.reached && !r.unavailable) {
        if (eatingAction(r.action) && shut) {
          // Appraisal: a wasted trip annoys impatient, disagreeable residents more.
          r.wastedTrips++;
          r.anger = clip(r.anger + 0.12 * (1.2 - r.traits[3]));
          r.stress = clip(r.stress + 0.06 + 0.06 * r.traits[4]);
        } else {
          r.meals += Number(eatingAction(r.action));
          this.remember(r, 'visited', r.goal, r.x, r.z, 0.26);
        }
      }
      if (!r.unavailable) this.noticeClosures(r);
      r.reached = atGoal;
      let active = atGoal && !r.unavailable ? r.action : ACT.CONTINUE;
      if ((eatingAction(active) && shut) || (active === ACT.SHOP && !this.scheduledOpen(r.goal))) active = ACT.CONTINUE;
      if (this.enforceBusinessHours && shut && (active === ACT.SHOP || active === ACT.WORK)) active = ACT.CONTINUE;
      const sleeping = active === ACT.GO_HOME && (hour >= r.sleep || hour < 5.5);
      const resting = sleeping || active === ACT.REST || active === ACT.GO_HOME;
      const eating = eatingAction(active) || active === ACT.SHOP;
      r.indoors = Boolean(this.places.get(r.goal)?.building) &&
        (sleeping || active === ACT.GO_HOME || active === ACT.WORK || eating || active === ACT.REST)
        && (!this.enforceBusinessHours || !shut);
      r.hunger = clip(r.hunger + minutes * (eating ? (eatingAction(active) ? -0.035 : -0.015) : 0.00155));
      const restQuality = !this.places.has(r.goal) && active === ACT.REST ? 0.65 : 1;
      r.energy = clip(r.energy + minutes * (resting ? (sleeping ? 0.023 : 0.013) * restQuality : -0.00115));
      r.fatigue = clip(r.fatigue + minutes * (resting ? -0.019 * restQuality : 0.00135));
      r.health = clip(r.health + minutes * (r.hunger > 0.88 || r.fatigue > 0.94 ? -0.002 : resting ? 0.0032 : 0.00055));
      r.loneliness = clip(r.loneliness + minutes * (0.0007 + r.traits[2] * 0.00055));
      const slot = this.planSlot(r);
      if (slot && !r.unavailable) {
        r.plannedMinutes += minutes;
        if (this.followsPlan(r, r.action, slot)) r.planMinutes += minutes;
      }
      const working = active === ACT.WORK && hour >= r.shift && hour < r.shift + 8;
      if (working) {
        r.workDone = Math.min(1, r.workDone + minutes / 130);
      }
      const threat = this.events.find((e) => range(r, e) < 17 &&
        (range(r, e) <= 9 || canSee(r, e, this.map)));
      const threatIntensity = threat ? threat.intensity * Math.max(0, 1 - range(r, threat) / 18) : 0;
      r.fear = clip(r.fear + minutes * (threatIntensity * (1 - r.traits[5]) * 0.025 - 0.007));
      r.anger = clip(r.anger - minutes * 0.003);
      if (threat) this.remember(r, 'danger', threat.id, threat.x, threat.z, threat.intensity);
      r.stress = clip(r.stress + minutes * (threatIntensity * 0.022 + (r.hunger + r.fatigue - 0.72) * 0.004 - 0.002));
      r.happiness = clip(1 - (r.hunger * 0.25 + r.fatigue * 0.21 + r.loneliness * 0.3 + r.stress * 0.25));
      r.sadness = clip(r.loneliness * 0.62 + (1 - r.health) * 0.25);
      r.confidence = clip(0.45 + r.traits[5] * 0.33 + r.workDone * 0.13 - r.fear * 0.4);
    }
    this.interact(minutes);
  }

  interact(minutes) {
    this.map.rebuild(this.residents.filter((r) => !r.unavailable && !r.indoors));
    for (const r of this.residents) {
      if (r.indoors || r.unavailable || (r.action !== ACT.SOCIALISE && r.action !== ACT.HELP && r.action !== ACT.INFORM)) continue;
      const candidates = this.map.near(r, 3).filter((other) => other !== r && this.map.clear(r, other));
      if (r.action === ACT.INFORM) {
        const listener = candidates.find((o) => this.knowsClosed(r, o.goal) >= KNOWN && this.knowsClosed(o, o.goal) < KNOWN);
        if (!listener) continue;
        const headingThere = eatingAction(listener.action) && !listener.reached;
        this.shareClosure(r, listener, true);
        r.informs++;
        r.usefulInforms += Number(headingThere);
        r.action = ACT.CONTINUE;
        r.reached = true;
        for (const [from, to] of [[r, listener], [listener, r]]) {
          this.relationship(from, to.id, 0.04);
          this.remember(from, 'met', to.id, to.x, to.z, 0.62);
        }
        continue;
      }
      const other = candidates.find((person) => r.action === ACT.SOCIALISE
        ? person.action === ACT.SOCIALISE && person.id > r.id
        : person.health < 0.74 || (person.action === ACT.SEEK_HELP && person.health < 0.91));
      if (!other) continue;
      if (r.action === ACT.HELP) {
        const help = Math.min(0.95 - other.health, minutes * 0.018);
        if (help <= 0) continue;
        other.health += help;
      } else {
        for (const [a, b] of [[r, other], [other, r]]) {
          const slot = this.planSlot(a);
          if (slot && slot.with === b.id && !a.metSlots.has(slot.start)) {
            a.metSlots.add(slot.start);
            a.meetups++;
          }
        }
        for (const participant of [r, other]) {
          participant.loneliness = Math.max(0, participant.loneliness - minutes * 0.026);
        }
      }
      for (const [from, to] of [[r, other], [other, r]]) {
        this.relationship(from, to.id, Math.min(0.08, minutes * 0.009));
        this.remember(from, 'met', to.id, to.x, to.z, 0.62);
        from.trust = clip(from.trust + minutes * 0.001);
      }
      if (r.action === ACT.SOCIALISE) {
        this.shareWarning(r, other);
        this.shareWarning(other, r);
        this.shareClosure(r, other);
        this.shareClosure(other, r);
      }
    }
  }
}
