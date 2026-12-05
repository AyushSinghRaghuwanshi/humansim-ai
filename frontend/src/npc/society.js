import { NavGraph } from '../nav/navGraph.js';
import { seededRandom } from '../world/random.js';
import { Neighbourhood, canSee } from './perception.js';

export const ACTIONS = ['Continue', 'Eat', 'Rest', 'Work', 'Go home', 'Socialise', 'Explore', 'Help', 'Seek help', 'Avoid', 'Investigate', 'Shop'];
export const ACT = Object.freeze(Object.fromEntries(ACTIONS.map((name, index) => [name.toUpperCase().replaceAll(' ', '_'), index])));
export const OBSERVATIONS = [
  'openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism', 'courage', 'empathy', 'risk tolerance',
  'health', 'hunger', 'energy', 'fatigue', 'fear', 'anger', 'happiness', 'sadness', 'stress', 'confidence', 'trust', 'loneliness',
  'nearby residents', 'familiarity', 'friendship', 'need for help nearby', 'recent danger memory', 'recent social memory',
  'time sine', 'time cosine', 'work hours', 'sleep hours',
  'food distance', 'home distance', 'work distance', 'park distance', 'shop distance', 'local danger', 'event distance',
  'at destination', 'work progress', ...ACTIONS.map((action) => `activity: ${action}`),
];
export const POLICY_SCHEMA = 1;
export const REWARD_REVISION = 3;
export const DECISION_SECONDS = 4;
const RADIUS = 20;
const REACH = 1;
const MAX_MEMORIES = 20;
const MAX_RELATIONSHIPS = 16;
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Society {
  constructor(layout, count, seed, { nav = new NavGraph(layout), startMinute = 6 * 60 } = {}) {
    this.layout = layout;
    this.nav = nav;
    this.seed = seed;
    this.rand = seededRandom(seed);
    this.minute = startMinute;
    this.eventDue = this.minute + 75;
    this.events = [];
    this.places = new Map(layout.destinations.map((place) => [place.node, place]));
    this.groups = {};
    for (const place of layout.destinations) (this.groups[place.kind] ??= []).push(nav.nodes[place.node]);
    this.map = new Neighbourhood(layout);
    this.residents = Array.from({ length: count }, (_, id) => this.makeResident(id));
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
    return memory.importance * Math.exp(-Math.max(0, this.minute - memory.at) / 1440);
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
      return {
        nearby, event, friend, needsHelp, nearest,
        food: meal,
        park: range(r, park) < 95 ? park : nearest('park', 'rest'),
        shop: nearest('shop'), home: this.nav.nodes[r.home], work: this.nav.nodes[r.work],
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
      ];
      return { obs, senses: s };
    });
  }

  rule(r, row) {
    const o = row.obs;
    if (o[35] > 0.4 && (r.fear + 0.38 * (1 - r.traits[5]) + 0.3 * o[24]) > 0.48) return ACT.AVOID;
    if (r.hunger > 0.45) return ACT.EAT;
    if (r.fatigue > 0.62 || r.energy < 0.34) return ACT.REST;
    if (r.health < 0.52) return row.senses.nearby.length ? ACT.SEEK_HELP : ACT.REST;
    if (o[29]) return ACT.GO_HOME;
    if (o[23] && r.traits[6] > 0.5) return ACT.HELP;
    if (o[28] && r.workDone < 0.93) return ACT.WORK;
    if (r.loneliness > 0.45 - r.traits[2] * 0.15) return ACT.SOCIALISE;
    if (o[35] > 0.4 && r.traits[0] + r.traits[7] > 1.15) return ACT.INVESTIGATE;
    if (!r.reached) return ACT.CONTINUE;
    return r.hunger > 0.24 ? ACT.SHOP : ACT.EXPLORE;
  }

  assign(r, action, s) {
    if (r.unavailable || action === ACT.CONTINUE) return;
    // Meals and rest are commitments. A resident can break them for an observed hazard.
    if (action !== ACT.AVOID) {
      if (r.action === ACT.EAT && (!r.reached || r.hunger > 0.22)) return;
      if (r.action === ACT.REST && (!r.reached || r.fatigue > 0.33 || r.energy < 0.58)) return;
      if (!r.reached && this.minute - r.activitySince < 24) return;
    }
    let target;
    const nearOther = (other) => other && (range(r, other) < 3 ? this.nav.nearest(r.x, r.z) : this.nav.nearest(other.x, other.z));
    switch (action) {
      case ACT.EAT: target = s.food?.id; break;
      case ACT.REST: {
        const publicRest = s.nearest('park', 'rest', 'community');
        const rest = publicRest && range(r, publicRest) < range(r, s.home) ? publicRest : s.home;
        target = range(r, rest) < 38 ? rest.id : this.nav.nearest(r.x, r.z);
        break;
      }
      case ACT.WORK: target = r.work; break;
      case ACT.GO_HOME: target = r.home; break;
      case ACT.SOCIALISE: target = nearOther(s.friend) ?? s.park?.id; break;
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
    if (this.minute >= this.eventDue && this.residents.length) {
      const resident = this.residents[Math.floor(this.rand() * this.residents.length)];
      this.event(resident.x + 4, resident.z, 'disturbance', 0.45 + this.rand() * 0.45);
      this.eventDue = this.minute + 65 + this.rand() * 35;
    }
    for (const r of this.residents) {
      if (Math.floor(this.minute / 1440) > fromDay) r.workDone = 0;
      const atGoal = range(r, this.nav.nodes[r.goal]) <= REACH;
      if (atGoal && !r.reached && !r.unavailable) {
        this.remember(r, 'visited', r.goal, r.x, r.z, 0.26);
      }
      r.reached = atGoal;
      const active = atGoal && !r.unavailable ? r.action : ACT.CONTINUE;
      const sleeping = active === ACT.GO_HOME && (hour >= r.sleep || hour < 5.5);
      const resting = sleeping || active === ACT.REST || active === ACT.GO_HOME;
      const eating = active === ACT.EAT || active === ACT.SHOP;
      r.indoors = Boolean(this.places.get(r.goal)?.building) &&
        (sleeping || active === ACT.GO_HOME || active === ACT.WORK || eating || active === ACT.REST);
      r.hunger = clip(r.hunger + minutes * (eating ? (active === ACT.EAT ? -0.035 : -0.015) : 0.00155));
      const restQuality = !this.places.has(r.goal) && active === ACT.REST ? 0.65 : 1;
      r.energy = clip(r.energy + minutes * (resting ? (sleeping ? 0.023 : 0.013) * restQuality : -0.00115));
      r.fatigue = clip(r.fatigue + minutes * (resting ? -0.019 * restQuality : 0.00135));
      r.health = clip(r.health + minutes * (r.hunger > 0.88 || r.fatigue > 0.94 ? -0.002 : resting ? 0.0032 : 0.00055));
      r.loneliness = clip(r.loneliness + minutes * (0.0007 + r.traits[2] * 0.00055));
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
      if (r.indoors || r.unavailable || (r.action !== ACT.SOCIALISE && r.action !== ACT.HELP)) continue;
      const candidates = this.map.near(r, 3).filter((other) => other !== r && this.map.clear(r, other));
      const other = candidates.find((person) => r.action === ACT.SOCIALISE
        ? person.action === ACT.SOCIALISE && person.id > r.id
        : person.health < 0.74 || (person.action === ACT.SEEK_HELP && person.health < 0.91));
      if (!other) continue;
      if (r.action === ACT.HELP) {
        const help = Math.min(0.95 - other.health, minutes * 0.018);
        if (help <= 0) continue;
        other.health += help;
      } else {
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
      }
    }
  }
}
