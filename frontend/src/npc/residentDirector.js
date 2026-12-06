import { NPC_MAX_HEALTH } from '../combat/rules.js';
import { seededRandom } from '../world/random.js';
import { ACT, ACTIONS, DECISION_SECONDS } from './society.js';
import { ACTIONS4, SocialSociety } from './social.js';
import { ResidentSave } from './residentSave.js';
import { ResidentPolicy, sampleAction } from './residentPolicy.js';
import { LlmPlanner, setNameSource } from './plans.js';
import { FamilyLife } from './family.js';
import { SocialEvents } from './socialEvents.js';

function browserStorage() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export { ACTIONS4 };

export class ResidentDirector {
  constructor(town, people, settings, dayNight) {
    this.town = town;
    this.people = people.slice();
    this.settings = settings;
    this.world = new SocialSociety(town.layout, people.length, 2026, { nav: town.nav, startMinute: dayNight.hours * 60 });
    this.storage = new ResidentSave(this.world, browserStorage());
    const restored = this.storage.load();
    if (restored && settings.residentController !== 'legacy') dayNight.hours = this.world.minute % 1440 / 60;
    this.lastHour = dayNight.hours;
    this.updateLeft = 0;
    this.decisionLeft = 0;
    this.saveLeft = 15;
    this.modelStatus = 'Loading PPO actor';
    this.policy = null;
    this.random = seededRandom(2026);
    this.lastInferenceMs = 0;
    // With the local model switched on, residents near the camera get their day planned by the
    // LLM, one at a time; everyone else keeps the procedural plan.
    this.planner = new LlmPlanner();
    this.planFocus = null;
    this.llmPlanned = new Set();
    // Gatherings, illness, moved shifts, rain, lost property and get-togethers residents organise
    // (npc/socialEvents.js); the inspector shows the log.
    this.events = new SocialEvents(this.world, { names: (id) => this.people[id]?.name ?? `Resident ${id + 1}` });
    // Households, romance, children, break-ups and affairs (npc/family.js). Names follow the avatar:
    // a woman's outfit gets a woman's name, and married couples share a surname.
    this.family = new FamilyLife(this.world, {
      genders: (id) => (/Female/.test(this.people[id]?.outfit ?? '') ? 'f' : 'm'),
      onName: (id, name) => { if (this.people[id]) this.people[id].name = name; },
    });
    this.familyKey = `${this.storage.key}.family`;
    try {
      if (restored) this.family.load(JSON.parse(browserStorage()?.getItem(this.familyKey) ?? 'null'));
    } catch {
      // A damaged family save starts the households afresh.
    }
    setNameSource((id) => this.family.name(id));
    this.people.forEach((person, i) => {
      const r = this.world.residents[i];
      person.resident = r;
      person.originalBravery = person.bravery;
      person.originalWalkSpeed = person.walkSpeed;
      r.timeline = [];
      if (settings.residentController !== 'legacy') {
        person.position.set(r.x, town.heightAt(r.x, r.z), r.z);
        person.heading = person.targetHeading = r.heading;
        person.health = Math.max(1, r.health * NPC_MAX_HEALTH);
      }
    });
    window.addEventListener('pagehide', () => this.save());
  }

  async loadPolicy(url, label = 'Shared PPO') {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const actor = await response.json();
      this.policy = new ResidentPolicy(actor);
      this.policyLabel = label;
      this.policyAlgorithm = actor.algorithm ?? 'PPO (stable-baselines3)';
      this.decisionLeft = 0;
      this.modelStatus = `${label} · ${this.policy.steps.toLocaleString()} decisions trained`;
    } catch {
      this.modelStatus = `${label} unavailable`;
    }
  }

  save() {
    if (this.settings.residentController === 'legacy') return;
    this.storage.save();
    try {
      browserStorage()?.setItem(this.familyKey, JSON.stringify(this.family));
    } catch {
      // Storage full or blocked: the family state lives on in memory.
    }
  }

  greet(person) {
    if (person.residentEnabled) this.world.encounter(person.resident, 'greet');
  }

  harm(person, where) {
    if (!person.residentEnabled) return;
    const r = person.resident;
    r.x = person.position.x;
    r.z = person.position.z;
    r.health = person.health / NPC_MAX_HEALTH;
    this.world.encounter(r, 'harm');
    this.world.event(where.x, where.z, 'player conflict', 0.92);
  }

  sync() {
    this.people.forEach((person, i) => {
      const r = this.world.residents[i];
      r.unavailable = person.state !== 'wander' || person.pinned;
      r.x = person.position.x;
      r.z = person.position.z;
      r.heading = person.heading;
      if (r.unavailable) r.health = Math.max(0, person.health / NPC_MAX_HEALTH);
    });
  }

  update(seconds, hour) {
    const mode = this.settings.residentController;
    if (this.mode !== mode) {
      this.mode = mode;
      this.decisionLeft = 0;
      this.people.forEach((person) => {
        person.residentEnabled = mode !== 'legacy';
        person.bravery = person.residentEnabled ? person.resident.traits[5] : person.originalBravery;
        person.walkSpeed = person.residentEnabled ? (1.35 + person.resident.traits[4] * 0.2) * (person.profile?.walkScale ?? 1) : person.originalWalkSpeed;
        person.residentGoal = null;
        person.resident.indoors = false;
        if (person.state === 'wander') person.route = [];
      });
    }
    if (mode === 'legacy') {
      this.lastHour = hour;
      return;
    }
    this.updateLeft -= seconds;
    this.decisionLeft -= seconds;
    this.saveLeft -= seconds;
    if (this.updateLeft <= 0) {
      const minutes = ((hour - this.lastHour + 24) % 24) * 60;
      this.lastHour = hour;
      this.updateLeft = 0.25;
      this.sync();
      this.world.advance(minutes);
      if (this.settings.townEvents !== false) this.events.update();
      this.family.update();
      for (const person of this.people) {
        const r = person.resident;
        if (!r.unavailable) {
          person.health = Math.max(1, r.health * NPC_MAX_HEALTH);
          const checking = this.world.minds[r.id].checking;
          person.doing = checking != null ? `checking on ${this.people[checking]?.name.split(' ')[0] ?? 'a friend'}`
            : this.world.minds[r.id].item ? 'returning something someone lost' : r.reached ? `${ACTIONS[r.action].toLowerCase()} at ${this.world.places.get(r.goal)?.name ?? 'the street'}`
            : `walking to ${this.world.places.get(r.goal)?.name ?? 'a spot nearby'}`;
          person.body.setTalking(r.action === ACT.SOCIALISE && r.reached && r.decision?.nearby > 0);
        } else {
          person.residentGoal = null;
        }
      }
    }
    if (this.decisionLeft <= 0) this.decide(mode);
    if (this.settings.localModel && !this.planner.busy && performance.now() >= (this.planRetryAt ?? 0)) this.planNext();
    if (this.saveLeft <= 0) {
      this.saveLeft = 15;
      this.save();
    }
  }

  // Ask the LLM to plan the nearest resident it hasn't planned today.
  planNext() {
    const world = this.world;
    if (world.planDay !== this.plannedDay) {
      this.plannedDay = world.planDay;
      this.llmPlanned.clear();
    }
    const focus = this.planFocus;
    const candidates = world.residents.filter((r) => !this.llmPlanned.has(r.id) && !r.unavailable);
    if (!focus || !candidates.length) return;
    const r = candidates.reduce((best, c) => (Math.hypot(c.x - focus.x, c.z - focus.z) < Math.hypot(best.x - focus.x, best.z - focus.z) ? c : best));
    this.llmPlanned.add(r.id);
    const known = Object.entries(r.relationships).sort((a, b) => b[1].friendship - a[1].friendship).slice(0, 3).map(([id]) => Number(id));
    if (!known.length) known.push(world.partnerFor(r));
    const places = { food: world.places.get(r.preferredFood)?.name ?? 'the café', park: world.places.get(r.preferredPark)?.name ?? 'the park' };
    const failedBefore = this.planner.stats.failed;
    this.planner.plan(r, known.filter((id) => id != null), places, r.preferredPark).then((plan) => {
      // Ollama missing or erroring: put the resident back in the queue and wait before retrying.
      if (this.planner.stats.failed > failedBefore) {
        this.llmPlanned.delete(r.id);
        this.planRetryAt = performance.now() + 30000;
      }
      if (!plan || world.planDay !== this.plannedDay) return;
      const plans = new Map([[r.id, plan]]);
      // Invitees come along so reconcile can write the meetup into their day too.
      for (const s of plan) if (s.with != null && !plans.has(s.with)) plans.set(s.with, world.residents[s.with].plan ?? []);
      plans.by = new Map([[r.id, `LLM (${this.planner.model})`]]);
      for (const id of plans.keys()) if (id !== r.id) plans.by.set(id, world.residents[id].planBy);
      world.setPlans(plans);
    });
  }

  decide(mode) {
    const refresh = this.settings.decisionSeconds || DECISION_SECONDS;
    this.decisionLeft = refresh;
    const rows = this.world.observe();
    const learning = this.world.residents.filter((r) => this.policy && !r.unavailable &&
      (mode === 'learned' || (mode === 'compare' && r.id % 2 === 0)));
    const start = performance.now();
    const predictions = learning.length ? this.policy.batch(learning.map((r) => rows[r.id].obs)) : [];
    this.lastInferenceMs = learning.length ? performance.now() - start : 0;
    const results = new Map(learning.map((r, i) => [r.id, predictions[i]]));
    this.people.forEach((person, i) => {
      const r = person.resident;
      const { obs, senses } = rows[i];
      if (r.unavailable) {
        r.controller = 'Gameplay reaction';
        r.decision = null;
        return;
      }
      const probs = results.get(r.id);
      const ruled = probs ? null : this.world.socialRuleWithReason(r, rows[i]);
      const action = probs ? sampleAction(probs, this.random) : ruled.action;
      const controller = probs ? 'Shared PPO' : 'Cooperative rules';
      const previous = r.goal;
      const previousAction = r.action;
      this.world.assign(r, action, senses);
      if (!r.timeline.length || r.action !== previousAction || r.goal !== previous || r.controller !== controller) {
        r.timeline.unshift({ at: this.world.minute, action: r.action, chose: action, goal: r.goal, controller });
        if (r.timeline.length > 16) r.timeline.pop();
      }
      r.controller = controller;
      r.decision = { obs, probs, action, at: this.world.minute, nearby: senses.nearby.length, reason: ruled?.reason };
      if (previous !== r.goal || person.residentGoal !== r.goal) {
        person.residentGoal = r.goal;
        const startNode = this.town.nav.nearest(r.x, r.z);
        person.setRoute(r.reached ? [] : this.town.nav.path(startNode, r.goal), person.lane * 0.25);
      }
    });
  }
}
