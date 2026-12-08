import { ACTIONS7, DecisionCatalogue, intents, OBSERVATIONS7, SLOTS } from './decisionCatalogue.js';
import { FAMILY_ACT } from './familyDecisions.js';
import { FRIEND } from './social.js';
import { ACT } from './society.js';
import { minutesToClose } from '../world/openingHours.js';
import spec from './communitySchema.json' with { type: 'json' };

const clip = (value) => Math.max(0, Math.min(value, 1));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const friendship = (person, otherId) => person.relationships[otherId]?.friendship ?? 0;
const MEETUP_ACTIONS = spec.actions;
const MEETUP_LABELS = MEETUP_ACTIONS.flatMap((action) =>
  Array.from({ length: SLOTS }, (_, i) => `${action} · option ${i + 1}`));
const TARGET_LABELS = [...ACTIONS7.slice(-intents.length * SLOTS), ...MEETUP_LABELS];
const TARGET_FEATURES = TARGET_LABELS.flatMap((action) => spec.target_features.map((feature) => `${action}: ${feature}`));
const NON_RESIDENT_TARGETS = new Set([FAMILY_ACT.CARE, FAMILY_ACT.DISCLOSE, FAMILY_ACT.KEEP_PRIVATE]);
export const POLICY_SCHEMA8 = spec.version;
export const REWARD_REVISION8 = spec.reward_revision;
export const PLAYER_ACTIONS = spec.player_actions;
export const PLAYER_WALK_MINUTES = spec.player_walk_minutes; // [shortest, longest] a walk with the player lasts
export const ACTIONS8 = [...ACTIONS7, ...MEETUP_LABELS, ...PLAYER_ACTIONS];
export const OBSERVATIONS8 = [...OBSERVATIONS7, ...spec.features,
  ...MEETUP_LABELS.flatMap((action) => ['available', 'distance', 'context'].map((feature) => `${action}: ${feature}`)),
  ...TARGET_FEATURES, ...spec.player_features];
// Loneliness eased per minute walking with the player (simulation/community.py PLAYER_COMPANY).
const PLAYER_COMPANY = 0.02;

export class Meetups {
  constructor(world, decisions) {
    this.world = world;
    this.decisions = decisions;
    this.groups = new Map();
    this.membership = new Map();
    this.commit = false; // schema 9: a meetup choice lasts until it happens (simulation/community.py)
    this.player = new PlayerInvites(world);
  }

  committed(resident) {
    if (!this.commit || resident.unavailable) return false;
    const group = this.groups.get(this.membership.get(resident.id));
    if (!group || this.world.minute >= group.until) return false;
    if (group.metAt.has(resident.id)) return this.world.minute - group.metAt.get(resident.id) < spec.meetup_stay_minutes;
    return group.invited.size > 0 || group.joined.size > 1;
  }

  invitations(resident) {
    return [...this.groups.values()].filter((group) => group.invited.has(resident.id) && this.world.minute < group.until);
  }

  options(resident, nearby, action) {
    const w = this.world;
    const closed = w.knownClosed(resident);
    const listedOpen = (node) => w.scheduledOpen(node) && !closed.has(node);
    if (action !== 'Invite to meet') {
      return this.invitations(resident).filter(({ venue }) => action === 'Decline meetup' || listedOpen(venue))
        .map(({ venue, host }) => ({ node: venue, who: host, context: 0.5 }));
    }
    const known = new Set(nearby.map((other) => other.id));
    for (const [id, edge] of Object.entries(resident.relationships)) if (edge.friendship > FRIEND) known.add(Number(id));
    const people = [...known].filter((id) => id !== resident.id && !w.residents[id].unavailable)
      .sort((a, b) => friendship(resident, b) - friendship(resident, a) || a - b);
    const venues = [...(w.groups.food ?? []), ...(w.groups.park ?? [])].filter((node) => listedOpen(node.id))
      .sort((a, b) => distance(resident, a) - distance(resident, b) || a.id - b.id).slice(0, SLOTS);
    const group = this.groups.get(resident.id);
    return people.flatMap((who, personRank) => venues.flatMap((venue, venueRank) => {
      if (group?.venue === venue.id && (group.invited.has(who) || group.joined.has(who))) return [];
      return [{ node: venue.id, who, context: friendship(resident, who), personRank, venueRank }];
    })).sort((a, b) => a.personRank + a.venueRank - b.personRank - b.venueRank || a.venueRank - b.venueRank)
      .slice(0, SLOTS);
  }

  features(resident, nearby) {
    const w = this.world;
    const seen = Object.entries(w.minds[resident.id].beliefs)
      .filter(([id]) => friendship(resident, id) > FRIEND).map(([, belief]) => belief.seenAt);
    const last = resident.memories.find((memory) => memory.kind === 'meetup');
    const remaining = minutesToClose(w.openingHours.get(resident.goal), w.minute);
    return [clip(nearby.filter((person) => friendship(resident, person.id) > FRIEND).length / 6),
      clip((w.minute - (seen.length ? Math.max(...seen) : w.minute - 1440)) / 1440),
      Number(Boolean(last && w.scheduledOpen(last.who))), clip(this.invitations(resident).length / 3),
      Number(w.scheduledOpen(resident.goal)), remaining == null ? 1 : clip(remaining / spec.closing_scale_minutes)];
  }

  choose(resident, action, option) {
    if (!option || resident.unavailable) return;
    const w = this.world;
    const { id } = resident;
    const { node: venue, who } = option;
    if (action === 'Invite to meet') {
      if (!w.scheduledOpen(venue)) return;
      let group = this.groups.get(id);
      if (!group || group.venue !== venue || group.until <= w.minute) {
        this.removeGroup(id);
        group = { host: id, venue, until: w.minute + spec.invitation_minutes,
          invited: new Set(), joined: new Set(), met: new Set(), metAt: new Map() };
        this.groups.set(id, group);
      }
      group.invited.add(who);
      this.join(resident, group);
      w.note('meetup invited', `${id} invited ${who}`, 'learned decision', { host: id, guest: who, venue });
      return;
    }
    const group = this.groups.get(who);
    if (!group || group.venue !== venue || group.until <= w.minute || !group.invited.has(id)) return;
    if (action === 'Decline meetup') group.invited.delete(id);
    else if (w.scheduledOpen(venue)) {
      group.invited.delete(id);
      this.join(resident, group);
    }
  }

  join(resident, group) {
    const { id } = resident;
    if (this.membership.get(id) !== group.host) this.leave(id);
    group.joined.add(id);
    this.membership.set(id, group.host);
    this.world.selected.delete(id);
    this.decisions.careGoals.delete(id);
    this.world.minds[id].checking = null;
    if (resident.action !== ACT.SOCIALISE || resident.goal !== group.venue) this.world.go(resident, ACT.SOCIALISE, group.venue);
  }

  leave(id) {
    this.groups.get(this.membership.get(id))?.joined.delete(id);
    this.membership.delete(id);
  }

  removeGroup(host) {
    const group = this.groups.get(host);
    if (!group) return;
    for (const id of group.joined) this.membership.delete(id);
    this.groups.delete(host);
  }

  advance(minutes) {
    const w = this.world;
    for (const [host, group] of this.groups) {
      if (w.minute >= group.until || !w.scheduledOpen(group.venue) || w.closed.has(group.venue)) {
        this.removeGroup(host);
        continue;
      }
      const present = [];
      for (const id of [...group.joined].sort((a, b) => a - b)) {
        const person = w.residents[id];
        if (person.action !== ACT.SOCIALISE || person.goal !== group.venue) this.leave(id);
        else if (person.reached && !person.unavailable) {
          present.push(person);
          person.indoors = Boolean(w.places.get(group.venue)?.building);
        }
      }
      if (present.length < 2) continue;
      const { x, z } = w.nav.nodes[group.venue];
      for (const person of present) {
        if (group.met.has(person.id)) continue;
        group.met.add(person.id);
        group.metAt.set(person.id, w.minute);
        w.remember(person, 'meetup', group.venue, x, z, 0.8);
        w.note('meetup attended', `${person.id} attended ${host}'s meetup`, 'outcome', { guest: person.id, venue: group.venue });
      }
      for (let i = 0; i < present.length; i++) {
        for (const other of present.slice(i + 1)) w.chat(present[i], other, minutes / (present.length - 1));
      }
    }
  }
}

// The player asking a resident to walk along with them (simulation/community.py PlayerInvites).
// The game calls invite(); the resident's policy accepts or declines.
export class PlayerInvites {
  constructor(world) {
    this.world = world;
    this.offers = new Map();
    this.walks = new Map();
    this.familiarity = new Map();
  }

  // Returns whether the invitation was made (not to someone away or already walking along).
  invite(resident) {
    if (resident.unavailable || this.walks.has(resident.id)) return false;
    this.offers.set(resident.id, this.world.minute + spec.player_invite_minutes);
    return true;
  }

  offered(resident) { return this.offers.has(resident.id) && !resident.unavailable; }
  walking(resident) { return this.walks.has(resident.id) && !resident.unavailable; }
  features(resident) { return [Number(this.offered(resident)), this.familiarity.get(resident.id) ?? 0]; }

  // Returns true if they agreed to walk along. `minutes` is how long; the game ends it sooner if the player leaves.
  choose(resident, accept, minutes = (spec.player_walk_minutes[0] + spec.player_walk_minutes[1]) / 2) {
    const w = this.world;
    if (!this.offers.delete(resident.id)) return false;
    w.note(`player invitation ${accept ? 'accepted' : 'declined'}`, `${resident.id} answered the player`, 'learned decision',
      { guest: resident.id });
    if (!accept) return false;
    this.walks.set(resident.id, w.minute + minutes);
    const parks = w.groups.park ?? [];
    if (parks.length) {
      const park = parks.reduce((best, node) => (distance(resident, node) < distance(resident, best)
        || (distance(resident, node) === distance(resident, best) && node.id < best.id) ? node : best));
      w.selected.delete(resident.id);
      w.go(resident, ACT.SOCIALISE, park.id);
    }
    return true;
  }

  end(id) { this.walks.delete(id); }

  advance(minutes) {
    const w = this.world;
    for (const [id, until] of this.offers) if (w.minute >= until) this.offers.delete(id);
    for (const [id, until] of this.walks) {
      const person = w.residents[id];
      if (w.minute >= until || person.unavailable) {
        this.walks.delete(id);
        continue;
      }
      const gain = Math.min(person.loneliness, minutes * PLAYER_COMPANY);
      person.loneliness -= gain;
      if (typeof person.social === 'number') person.social += gain;
      this.familiarity.set(id, Math.min(1, (this.familiarity.get(id) ?? 0) + minutes * 0.004));
    }
  }
}

export class CommunityCatalogue extends DecisionCatalogue {
  constructor(world, decisions, choices, resident, senses, meetups) {
    super(world, decisions, choices, resident, senses);
    this.meetupOptions = [];
    if (resident.unavailable) {
      this.mask.push(...[...MEETUP_LABELS, ...PLAYER_ACTIONS].map(() => false));
      this.features.push(...Array(OBSERVATIONS8.length - OBSERVATIONS7.length).fill(0));
      return;
    }
    this.features.push(...meetups.features(resident, senses.nearby));
    const distanceTo = (option) => distance(resident, world.nav.nodes[option.node]);
    for (const action of MEETUP_ACTIONS) {
      const options = meetups.options(resident, senses.nearby, action);
      if (action !== 'Invite to meet') options.sort((a, b) => distanceTo(a) - distanceTo(b) || a.who - b.who);
      for (let i = 0; i < SLOTS; i++) {
        const option = options[i] ?? null;
        this.meetupOptions.push(option);
        this.mask.push(Boolean(option));
        this.features.push(...(option ? [1, clip(distanceTo(option) / 160), option.context] : [0, 0, 0]));
      }
    }
    const closed = world.knownClosed(resident);
    const friends = senses.nearby.filter((person) => friendship(resident, person.id) > FRIEND);
    const familiarity = new Map();
    for (const memory of resident.memories) {
      if (memory.kind === 'visited' || memory.kind === 'meetup') {
        familiarity.set(memory.who, Math.max(familiarity.get(memory.who) ?? 0, world.memoryWeight(memory)));
      }
    }
    for (const [index, option] of [...this.options, ...this.meetupOptions].entries()) {
      if (!option) {
        this.features.push(...spec.target_features.map(() => 0));
        continue;
      }
      const intent = index < this.options.length ? intents[Math.floor(index / SLOTS)] : null;
      const edge = NON_RESIDENT_TARGETS.has(intent) ? null : resident.relationships[option.who];
      const node = world.nav.nodes[option.node];
      const remaining = minutesToClose(world.openingHours.get(option.node), world.minute);
      this.features.push(Number(world.scheduledOpen(option.node)),
        remaining == null ? 1 : clip(remaining / spec.closing_scale_minutes), Number(closed.has(option.node)),
        edge?.familiarity ?? familiarity.get(option.node) ?? 0,
        clip(friends.filter((person) => distance(person, node) <= 3).length / 6));
    }
    const { player } = meetups;
    this.features.push(...player.features(resident));
    this.mask.push(...PLAYER_ACTIONS.map(() => player.offered(resident)));
    if (decisions.pending(resident.id) == null && (meetups.committed(resident) || player.walking(resident))) {
      // Committed to a meetup or a walk: carry on (an invitation from the player can still be answered).
      const end = ACTIONS7.length + MEETUP_LABELS.length;
      for (let i = 1; i < end; i++) this.mask[i] = false;
      this.mask[0] = true;
    }
  }

  resolve(action) {
    if (action < ACTIONS7.length) return super.resolve(action);
    if (!this.mask[action]) return null;
    const offset = action - ACTIONS7.length;
    if (offset >= MEETUP_LABELS.length) return { intent: PLAYER_ACTIONS[offset - MEETUP_LABELS.length], option: null };
    return { intent: MEETUP_ACTIONS[Math.floor(offset / SLOTS)], option: this.meetupOptions[offset] };
  }
}
