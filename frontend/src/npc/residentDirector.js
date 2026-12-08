import { NPC_MAX_HEALTH } from '../combat/rules.js';
import { seededRandom } from '../world/random.js';
import { ACT, ACTIONS, DECISION_SECONDS } from './society.js';
import { ACTIONS4, SocialSociety } from './social.js';
import { ResidentSave } from './residentSave.js';
import { ResidentPolicy, sampleAction } from './residentPolicy.js';
import { LlmPlanner, setNameSource } from './plans.js';
import { FamilyLife } from './family.js';
import {
  ACTIONS5, FAMILY_ACT, FAMILY_NEEDS_REVISION, FamilyDecisions, POLICY_SCHEMA5, POLICY_SCHEMA6,
} from './familyDecisions.js';
import { RelationshipChoices } from './relationshipChoices.js';
import { applyChoice, DecisionCatalogue, POLICY_SCHEMA7 } from './decisionCatalogue.js';
import { CommunityCatalogue, Meetups, PLAYER_ACTIONS, PLAYER_WALK_MINUTES, POLICY_SCHEMA8 } from './community.js';
import { formatHours } from '../world/openingHours.js';
import { NightlyReflection, knownOpinions, opinionText } from './reflection.js';
import { SocialEvents } from './socialEvents.js';
import { Trips } from './trips.js';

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
    this.world = new SocialSociety(town.layout, people.length, 2026, {
      nav: town.nav, startMinute: dayNight.hours * 60, plans: 'external',
    });
    this.storage = new ResidentSave(this.world, browserStorage());
    const restored = this.storage.load();
    if (restored && settings.residentController !== 'legacy') dayNight.hours = this.world.minute % 1440 / 60;
    this.lastHour = dayNight.hours;
    this.updateLeft = 0;
    this.decisionLeft = 0;
    this.saveLeft = 15;
    this.modelStatus = 'Loading PPO actor';
    this.policy = null;
    this.meetups = null;
    this.playerAnswers = new Map(); // resident id -> waiting for their answer to the player
    this.random = seededRandom(2026);
    this.lastInferenceMs = 0;
    // Residents near the camera can get proposed plans from the local LLM, one at a time.
    this.planner = new LlmPlanner();
    this.reflection = new NightlyReflection(this.world);
    this.planFocus = null;
    this.llmPlanned = new Set();
    // Gatherings, illness, moved shifts, rain, lost property and get-togethers residents organise
    // (npc/socialEvents.js); the inspector shows the log.
    this.events = new SocialEvents(this.world, { names: (id) => this.people[id]?.name ?? `Resident ${id + 1}` });
    // Households, romance, children, break-ups and affairs (npc/family.js). Names follow the avatar:
    // a woman's outfit gets a woman's name, and married couples share a surname.
    this.family = new FamilyLife(this.world, {
      automaticPlans: false,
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
    this.familyDecisions = new FamilyDecisions(this.world, this.family);
    this.trips = new Trips(this.world, this.familyDecisions);
    this.relationshipChoices = new RelationshipChoices(this.world, this.family);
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

  async loadPolicy(url, label = 'Shared PPO', family = false, minimumSchema = family ? POLICY_SCHEMA5 : 1) {
    const request = Symbol('policy load');
    this.policyRequest = request;
    this.policy = null;
    this.familyPolicyRequested = family;
    if (minimumSchema >= POLICY_SCHEMA7) this.world.explicitChoices = true;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const actor = await response.json();
      if (this.policyRequest !== request) return;
      const policy = new ResidentPolicy(actor);
      if (policy.version < minimumSchema) throw new Error(`Resident actor must use schema ${minimumSchema} or later`);
      this.policy = policy;
      this.world.explicitChoices = policy.version >= POLICY_SCHEMA7;
      this.world.enforceBusinessHours = policy.version >= POLICY_SCHEMA8;
      this.familyDecisions.collectChildren = policy.collectChildren;
      this.meetups = this.world.enforceBusinessHours ? new Meetups(this.world, this.familyDecisions) : null;
      this.world.selected.clear();
      this.policyLabel = label;
      this.policyAlgorithm = actor.algorithm ?? 'PPO (stable-baselines3)';
      this.decisionLeft = 0;
      this.modelStatus = `${label} · ${this.policy.steps.toLocaleString()} decisions trained`;
    } catch {
      if (this.policyRequest === request) this.modelStatus = `${label} unavailable · decisions paused`;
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
      // Walking along with the player still counts as being out in town (the resident model was
      // trained with those walks), unlike fighting, fleeing or being knocked down.
      r.unavailable = !(person.state === 'wander' || person.state === 'companion') || person.pinned;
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
        person.residentEnabled = true;
        person.bravery = person.residentEnabled ? person.resident.traits[5] : person.originalBravery;
        person.walkSpeed = person.residentEnabled ? (1.35 + person.resident.traits[4] * 0.2) * (person.profile?.walkScale ?? 1) : person.originalWalkSpeed;
        person.residentGoal = null;
        person.resident.indoors = false;
        if (person.state === 'wander') person.route = [];
      });
    }
    this.updateLeft -= seconds;
    this.decisionLeft -= seconds;
    this.saveLeft -= seconds;
    if (this.updateLeft <= 0) {
      const minutes = ((hour - this.lastHour + 24) % 24) * 60;
      this.lastHour = hour;
      this.updateLeft = 0.25;
      const trackedNeeds = this.policy?.familyNeedsRevision === FAMILY_NEEDS_REVISION
        ? this.familyDecisions.needs() : null;
      this.sync();
      this.world.advance(minutes);
      if (this.settings.townEvents !== false) this.events.update();
      this.family.choiceMode = this.usesFamilyPolicy;
      if (this.usesFamilyPolicy) {
        this.familyDecisions.advance({ schoolSupervision: this.policy?.version >= POLICY_SCHEMA6 });
        if (this.policy?.version >= POLICY_SCHEMA6) this.relationshipChoices.advance();
      }
      else {
        this.family.update({ automatic: false });
        this.familyDecisions.lastMinute = this.world.minute;
      }
      this.meetups?.advance(minutes);
      this.meetups?.player.advance(minutes);
      const needsRewards = trackedNeeds && this.familyDecisions.needsReward(trackedNeeds);
      for (const person of this.people) {
        const r = person.resident;
        r.lastNeedsReward = needsRewards?.[r.id] ?? null;
        if (!r.unavailable && person.state === 'companion') {
          person.health = Math.max(1, r.health * NPC_MAX_HEALTH);
          person.doing = 'walking with you';
        } else if (!r.unavailable) {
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
    if (this.decisionLeft <= 0) this.decide();
    if (this.settings.localModel && !this.planner.busy && !this.reflection.busy) {
      if (this.world.minute % 1440 >= 22 * 60) this.reflection.update();
      else if (performance.now() >= (this.planRetryAt ?? 0)) this.planNext();
    }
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
    const opinions = knownOpinions(world.minds[r.id], world.minute)
      .filter((opinion) => known.includes(opinion.about))
      .map((opinion) => opinionText(opinion, this.family.first(opinion.about)));
    const places = { food: world.places.get(r.preferredFood)?.name ?? 'the café',
      park: world.places.get(r.preferredPark)?.name ?? 'the park', opinions };
    const hours = world.openingHours.get(r.preferredFood);
    if (hours) places.food = `${places.food} (${formatHours(hours, world.minute)})`;
    const failedBefore = this.planner.stats.failed;
    this.planner.plan(r, known.filter((id) => id != null), places, r.preferredPark).then((plan) => {
      // Ollama missing or erroring: put the resident back in the queue and wait before retrying.
      if (this.planner.stats.failed > failedBefore) {
        this.llmPlanned.delete(r.id);
        this.planRetryAt = performance.now() + 30000;
      }
      if (!plan || world.planDay !== this.plannedDay) return;
      const plans = new Map([[r.id, plan]]);
      plans.by = new Map([[r.id, `LLM (${this.planner.model})`]]);
      world.setPlans(plans);
    });
  }

  // The player asked this resident to walk along. A schema 9 actor answers it itself, as in
  // training; the next round of decisions is brought forward so the answer comes at once.
  // Resolves to true or false, or null if they made no answer (the invitation is then withdrawn).
  answerPlayer(r, timeoutMs = 6000) {
    if (!this.meetups?.commit || !this.meetups.player.invite(r)) return Promise.resolve(null);
    this.decisionLeft = 0;
    return new Promise((resolve) => {
      const done = (answer) => {
        clearTimeout(timer);
        this.playerAnswers.delete(r.id);
        resolve(answer);
      };
      const timer = setTimeout(() => {
        this.meetups.player.offers.delete(r.id);
        done(null);
      }, timeoutMs);
      this.playerAnswers.set(r.id, done);
    });
  }

  decide() {
    const refresh = this.settings.decisionSeconds || DECISION_SECONDS;
    this.decisionLeft = refresh;
    const rows = this.world.observe();
    if (this.usesFamilyPolicy) {
      rows.forEach((row, i) => row.obs.push(...this.familyDecisions.features(this.world.residents[i], row.senses.nearby)));
    }
    if (this.policy?.version >= POLICY_SCHEMA6) {
      rows.forEach((row, i) => row.obs.push(...this.relationshipChoices.features(this.world.residents[i], row.senses.nearby)));
    }
    // A schema 9 actor was trained with meetup choices that last until the meetup happens.
    if (this.meetups) this.meetups.commit = this.policy?.version >= 9;
    if (this.policy?.version >= POLICY_SCHEMA7) {
      rows.forEach((row, i) => {
        const Catalogue = this.meetups ? CommunityCatalogue : DecisionCatalogue;
        row.catalogue = new Catalogue(this.world, this.familyDecisions, this.relationshipChoices, this.world.residents[i], row.senses,
          this.meetups);
        row.obs.push(...row.catalogue.features);
      });
    }
    const learning = this.world.residents.filter((r) => this.policy && !r.unavailable);
    const start = performance.now();
    const masks = learning[0] && rows[learning[0].id].catalogue ? learning.map((r) => rows[r.id].catalogue.mask) : null;
    const predictions = learning.length ? this.policy.batch(learning.map((r) => rows[r.id].obs), masks) : [];
    this.lastInferenceMs = learning.length ? performance.now() - start : 0;
    const results = new Map(learning.map((r, i) => [r.id, predictions[i]]));
    this.people.forEach((person, i) => {
      const r = person.resident;
      const { obs, senses, catalogue } = rows[i];
      if (r.unavailable) {
        r.controller = 'Gameplay reaction';
        r.decision = null;
        return;
      }
      const probs = results.get(r.id);
      if (!probs) {
        r.controller = 'Waiting for resident model';
        r.decision = null;
        return;
      }
      // An actor trained with trips that carry on keeps going until it arrives, as in training.
      const action = this.policy.commitTrips && this.trips.committed(r) ? ACT.CONTINUE : sampleAction(probs, this.random);
      if (this.policy.commitTrips) this.trips.chose(r, action);
      const controller = this.usesFamilyPolicy ? 'Family MAPPO' : 'Shared PPO';
      const previous = r.goal;
      const previousAction = r.action;
      const choice = catalogue?.resolve(action);
      if (PLAYER_ACTIONS.includes(choice?.intent)) {
        // A walk with the real player lasts the longest the model was trained with (in game minutes).
        const accepted = this.meetups.player.choose(r, choice.intent === PLAYER_ACTIONS[0], PLAYER_WALK_MINUTES[1]);
        if (accepted) this.meetups.leave(r.id);
        this.playerAnswers.get(r.id)?.(accepted);
        this.onPlayerAnswer?.(r, accepted);
      } else if (typeof choice?.intent === 'string') {
        this.meetups.choose(r, choice.intent, choice.option);
      } else if (catalogue) {
        if (choice?.intent === ACT.SOCIALISE || choice?.intent === FAMILY_ACT.PARTNER_TIME) this.meetups?.leave(r.id);
        applyChoice(this.world, this.familyDecisions, this.relationshipChoices, r, choice, senses);
      } else if (action >= ACTIONS5.length) {
        this.familyDecisions.careGoals.delete(r.id);
        this.relationshipChoices.choose(r, action, senses.nearby, FAMILY_ACT);
      } else if (!this.usesFamilyPolicy || !this.familyDecisions.assign(r, action, senses.nearby)) {
        this.world.assign(r, action, senses);
      }
      if (!r.timeline.length || r.action !== previousAction || r.goal !== previous || r.controller !== controller) {
        r.timeline.unshift({ at: this.world.minute, action: r.action, chose: action, goal: r.goal, controller });
        if (r.timeline.length > 16) r.timeline.pop();
      }
      r.controller = controller;
      const option = choice?.option;
      let target = option && (this.world.places.get(option.node)?.name ?? 'Street');
      if (option?.who != null) {
        if (choice.intent === FAMILY_ACT.CARE) target = this.family.children[option.who].first;
        else if (choice.intent === FAMILY_ACT.DISCLOSE || choice.intent === FAMILY_ACT.KEEP_PRIVATE) {
          target = this.family.name(this.family.affairs[option.who].partner);
        } else target = this.family.name(option.who);
      }
      r.decision = { obs, probs, action, target, available: catalogue?.mask, at: this.world.minute, nearby: senses.nearby.length };
      if (previous !== r.goal || person.residentGoal !== r.goal) {
        person.residentGoal = r.goal;
        const startNode = this.town.nav.nearest(r.x, r.z);
        person.setRoute(r.reached ? [] : this.town.nav.path(startNode, r.goal), person.lane * 0.25);
      }
    });
  }

  get usesFamilyPolicy() {
    return this.familyPolicyRequested || this.policy?.version >= POLICY_SCHEMA5;
  }
}
