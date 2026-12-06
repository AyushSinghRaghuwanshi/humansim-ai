import { ACT } from './society.js';
import { CHECK_ON, believedUnwell } from './social.js';
import { compatible } from './family.js';
import { ACTIONS6, FAMILY_ACT, OBSERVATIONS6 } from './familyDecisions.js';
import spec from './decisionSchema.json' with { type: 'json' };

const DAY = 1440;
export const SLOTS = spec.slots;
export const intents = spec.targeted.map((name) => ACTIONS6.indexOf(name));
export const POLICY_SCHEMA7 = spec.version;
export const REWARD_REVISION7 = spec.reward_revision;
export const ACTIONS7 = [...ACTIONS6, ...spec.targeted.flatMap((name) => Array.from({ length: SLOTS },
  (_, slot) => `${name} · option ${slot + 1}`))];
export const OBSERVATIONS7 = [...OBSERVATIONS6, ...ACTIONS7.slice(ACTIONS6.length)
  .flatMap((name) => spec.features.map((feature) => `${name}: ${feature}`))];

const clip = (value) => Math.max(0, Math.min(value, 1));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const optionAt = (node, who = null, context = 0.5) => ({ node, who, context });

function optionsFor(world, decisions, choices, r, { nearby, event }, intent) {
  const family = decisions.family;
  const member = family.people[r.id];
  const mind = world.minds[r.id];
  const group = (kind) => world.groups[kind] ?? [];
  const nearPerson = (other, context) => optionAt(world.approach(r, other), other.id, context);
  if ([ACT.EAT, ACT.EAT_ELSEWHERE, ACT.SHOP].includes(intent)) {
    const closed = world.knownClosed(r);
    return group(intent === ACT.SHOP ? 'shop' : 'food')
      .filter((node) => !closed.has(node.id) && world.scheduledOpen(node.id)
        && (intent !== ACT.EAT_ELSEWHERE || node.id !== r.preferredFood))
      .map((node) => optionAt(node.id, null, Number(node.id === r.preferredFood)));
  }
  if (intent === ACT.REST) {
    return [optionAt(r.home, null, 1), optionAt(world.nav.nearest(r.x, r.z), null, 0.25),
      ...['rest', 'park', 'community'].flatMap((kind) => group(kind).map((node) => optionAt(node.id)))];
  }
  if (intent === ACT.EXPLORE) return group('park').map((node) => optionAt(node.id, null, Number(node.id === r.preferredPark)));
  if (intent === ACT.SOCIALISE) {
    return nearby.filter((other) => !other.indoors)
      .map((other) => nearPerson(other, r.relationships[other.id]?.friendship ?? 0));
  }
  if (intent === ACT.HELP) {
    return nearby.filter((other) => other.health < 0.74 || (other.action === ACT.SEEK_HELP && other.health < 0.91))
      .map((other) => nearPerson(other, 1 - other.health));
  }
  if (intent === ACT.SEEK_HELP) return [...nearby.map((other) => nearPerson(other)), ...group('community').map((node) => optionAt(node.id))];
  if (intent === ACT.INFORM) return world.knownClosed(r).size ? nearby.map((other) => nearPerson(other)) : [];
  if (intent === CHECK_ON) {
    return Object.entries(mind.beliefs).filter(([id]) => believedUnwell(mind, id, world.minute) > 0.2)
      .map(([id, seen]) => optionAt(world.nav.nearest(seen.x, seen.z), Number(id), believedUnwell(mind, id, world.minute)));
  }
  if (intent === ACT.INVESTIGATE) return event ? [optionAt(world.nav.nearest(event.x, event.z), null, event.intensity)] : [];
  if (intent === ACT.AVOID || intent === FAMILY_ACT.AVOID_EX) {
    const source = intent === ACT.AVOID ? event : decisions.nearestEx(r, nearby);
    if (!source) return [];
    const here = world.nav.nearest(r.x, r.z);
    const nodes = [r.home, ...world.nav.adj.get(here).map(({ to }) => to)];
    return nodes.map((node) => optionAt(node, null, clip(range(source, world.nav.nodes[node]) / 60)));
  }
  if (intent === FAMILY_ACT.PARTNER_TIME) {
    if (member.partner == null) return [];
    const { visible, seen } = decisions.partner(r, nearby);
    const result = [optionAt(world.residents[member.partner].home, member.partner)];
    if (visible) result.push(nearPerson(visible));
    else if (seen) result.push(optionAt(world.nav.nearest(seen.x, seen.z), member.partner));
    const slot = world.planSlot(r);
    if (slot?.with === member.partner && slot.place != null) result.push(optionAt(slot.place, member.partner));
    return result;
  }
  if (intent === FAMILY_ACT.CARE) {
    const school = group('community')[0]?.id;
    return family.kidsOf(r.id).map((child) => {
      const home = family.households[child.household].home;
      return optionAt(decisions.pickupDue(child) ? school ?? home : home, child.id, 1 - (child.wellbeing ?? 1));
    });
  }
  if (intent === FAMILY_ACT.ASK_OUT) {
    if (member.partner != null || decisions.hour < 9 || decisions.hour > 22 || world.minute - member.rejectedAt < DAY) return [];
    return nearby.filter((other) => range(r, other) <= 4 && family.people[other.id].partner == null
      && compatible(member, family.people[other.id])).map((other) => nearPerson(other, member.crushes[other.id] ?? 0));
  }
  if (intent === FAMILY_ACT.AFFAIR) {
    const source = choices.proposal(r);
    if (source && range(r, source) <= 4) return [nearPerson(source, member.crushes[source.id] ?? 0)];
    return nearby.filter((other) => choices.affairMatch(r, [other], { explicit: true }))
      .map((other) => nearPerson(other, member.crushes[other.id] ?? 0));
  }
  if (intent === FAMILY_ACT.DISCLOSE || intent === FAMILY_ACT.KEEP_PRIVATE) {
    const heard = new Map(nearby.filter((other) => range(r, other) <= 4).map((other) => [other.id, other]));
    return [...(family.secrets.get(r.id) ?? [])].flatMap((id) => {
      const affair = family.affairs[id];
      return affair?.state === 'secret' && heard.has(affair.partner)
        ? [optionAt(world.approach(r, heard.get(affair.partner)), id)] : [];
    });
  }
  return [];
}

export class DecisionCatalogue {
  constructor(world, decisions, choices, resident, senses) {
    this.options = [];
    this.features = [];
    this.mask = Array(ACTIONS7.length).fill(false);
    this.mask[ACT.CONTINUE] = true;
    if (resident.unavailable) {
      this.options = Array(intents.length * SLOTS).fill(null);
      this.features = Array(OBSERVATIONS7.length - OBSERVATIONS6.length).fill(0);
      return;
    }
    const { family } = decisions;
    const couple = family.coupleOf(resident.id);
    this.mask[ACT.WORK] = true;
    this.mask[ACT.GO_HOME] = true;
    this.mask[FAMILY_ACT.ACCEPT] = this.mask[FAMILY_ACT.DECLINE] = decisions.pending(resident.id) != null;
    this.mask[FAMILY_ACT.COMMIT] = Boolean(decisions.stage(couple));
    this.mask[FAMILY_ACT.SPLIT] = Boolean(couple);
    this.mask[FAMILY_ACT.PLAN_CHILD] = choices.canPlanChild(couple);
    this.mask[FAMILY_ACT.ARGUE] = Boolean(couple && senses.nearby.some((other) => other.id === family.people[resident.id].partner
      && range(resident, other) < 4));
    this.mask[FAMILY_ACT.FORGIVE] = Boolean(couple && choices.discovered(resident));
    const distance = (option) => range(resident, world.nav.nodes[option.node]);
    for (const intent of intents) {
      const unique = new Map();
      for (const option of optionsFor(world, decisions, choices, resident, senses, intent)) {
        const key = `${option.node}:${option.who}`;
        if (!unique.has(key)) unique.set(key, option);
      }
      const ranked = [...unique.values()].sort((a, b) => distance(a) - distance(b) || a.node - b.node || (a.who ?? -1) - (b.who ?? -1));
      for (let slot = 0; slot < SLOTS; slot++) {
        const option = ranked[slot] ?? null;
        this.mask[ACTIONS6.length + this.options.length] = Boolean(option);
        this.options.push(option);
        this.features.push(...(option ? [1, clip(distance(option) / 160), option.context] : [0, 0, 0]));
      }
    }
  }

  resolve(action) {
    if (!this.mask[action]) return null;
    if (action < ACTIONS6.length) return { intent: action, option: null };
    const offset = action - ACTIONS6.length;
    return { intent: intents[Math.floor(offset / SLOTS)], option: this.options[offset] };
  }
}

export function applyChoice(world, decisions, relationships, resident, choice, senses) {
  if (!choice || resident.unavailable || choice.intent === ACT.CONTINUE) return;
  const { intent, option } = choice;
  world.selected.delete(resident.id);
  decisions.careGoals.delete(resident.id);
  const mind = world.minds[resident.id];
  mind.checking = null;
  const go = (move, node) => {
    if (resident.action !== move || resident.goal !== node) world.go(resident, move, node);
  };
  if (!option) {
    if (intent === ACT.WORK || intent === ACT.GO_HOME) go(intent, intent === ACT.WORK ? resident.work : resident.home);
    else if (intent >= FAMILY_ACT.PLAN_CHILD) relationships.choose(resident, intent, senses.nearby, FAMILY_ACT);
    else decisions.assign(resident, intent, senses.nearby);
    return;
  }
  if (intent === FAMILY_ACT.ASK_OUT || intent === FAMILY_ACT.CARE) {
    decisions.assign(resident, intent, senses.nearby, option);
    return;
  }
  if ([FAMILY_ACT.AFFAIR, FAMILY_ACT.DISCLOSE, FAMILY_ACT.KEEP_PRIVATE].includes(intent)) {
    relationships.choose(resident, intent, senses.nearby, FAMILY_ACT, option.who);
    return;
  }
  let move = intent;
  if (intent === ACT.HELP || intent === CHECK_ON) {
    mind.checking = option.who;
    move = ACT.HELP;
  } else if (intent === FAMILY_ACT.PARTNER_TIME) move = ACT.SOCIALISE;
  else if (intent === FAMILY_ACT.AVOID_EX) move = option.node === resident.home ? ACT.GO_HOME : ACT.EXPLORE;
  world.selected.set(resident.id, option.who);
  go(move, option.node);
}
