// Schema 5 family observations and choices. The Python mirror is simulation/family_decisions.py.
import { ACT } from './society.js';
import { ACTIONS4, OBSERVATIONS4 } from './social.js';
import { attraction, compatible } from './family.js';
import schema from './familySchema.json' with { type: 'json' };

export const ACTIONS5 = [...ACTIONS4, ...schema.actions];
export const OBSERVATIONS5 = [...OBSERVATIONS4, ...schema.features];
export const POLICY_SCHEMA5 = schema.version;
export const REWARD_REVISION5 = schema.reward_revision;
export const ACTIONS6 = [...ACTIONS5, ...schema.expanded.actions];
export const OBSERVATIONS6 = [...OBSERVATIONS5, ...schema.expanded.features];
export const POLICY_SCHEMA6 = schema.expanded.version;
export const REWARD_REVISION6 = schema.expanded.reward_revision;
export const FAMILY_NEEDS_REVISION = schema.needs_reward.revision;
export const FAMILY_ACT = Object.freeze({
  PARTNER_TIME: ACTIONS4.length,
  CARE: ACTIONS4.length + 1,
  ASK_OUT: ACTIONS4.length + 2,
  ACCEPT: ACTIONS4.length + 3,
  DECLINE: ACTIONS4.length + 4,
  AVOID_EX: ACTIONS4.length + 5,
  COMMIT: ACTIONS4.length + 6,
  SPLIT: ACTIONS4.length + 7,
  PLAN_CHILD: ACTIONS5.length,
  ARGUE: ACTIONS5.length + 1,
  AFFAIR: ACTIONS5.length + 2,
  DISCLOSE: ACTIONS5.length + 3,
  KEEP_PRIVATE: ACTIONS5.length + 4,
  FORGIVE: ACTIONS5.length + 5,
});

const DAY = 1440;
const CONTACT = 4;
const DECISION_WINDOW = 60;
const PICKUP = 15.25;
const END_OF_SCHOOL = 18;
// A child left waiting at school after pickup time gets upset much faster than one at home.
const WAITING_AT_SCHOOL = -0.004;
const STAGES = {
  dating: ['living together', 2],
  'living together': ['engaged', 3],
  engaged: ['married', 2],
};
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const obligation = /^(family tea|date night|school run|picking up)/;

function physicalWellbeing(resident) {
  const weights = schema.needs_reward;
  return (weights.scale ?? 1) * (weights.health * resident.health + weights.energy * resident.energy
    - weights.hunger * resident.hunger - weights.fatigue * resident.fatigue);
}

export class FamilyDecisions {
  constructor(world, family) {
    this.world = world;
    this.family = family;
    this.invites = new Map();
    this.votes = new Map();
    this.lastSeen = new Map();
    this.careGoals = new Map();
    this.pickups = new Map();
    this.lastMinute = world.minute;
    this.crushHour = Math.floor(world.minute / 60);
  }

  get hour() { return this.world.minute % DAY / 60; }

  get day() { return Math.floor(this.world.minute / DAY); }

  needs() {
    return this.world.residents.map((resident) => {
      const { id, loneliness, stress } = resident;
      const { partner } = this.family.people[id];
      const children = new Map(this.family.kidsOf(id).map((child) => [child.id, child.wellbeing ?? 1]));
      return { loneliness, stress, guilt: this.world.minds[id].guilt, partner,
        satisfaction: this.family.coupleOf(id)?.satisfaction, children, physical: physicalWellbeing(resident) };
    });
  }

  needsReward(previous) {
    return this.needs().map((after, index) => {
      const before = previous[index];
      const partnership = before.partner != null && before.partner === after.partner
        ? after.satisfaction - before.satisfaction : 0;
      let childDelta = 0;
      let childLevel = 0;
      let continuingChildren = 0;
      for (const [id, wellbeing] of after.children) {
        if (!before.children.has(id)) continue;
        childDelta += wellbeing - before.children.get(id);
        childLevel += wellbeing;
        continuingChildren++;
      }
      // As family_decisions.py: changes, plus a charge for how far the children are below full wellbeing.
      const childWellbeing = continuingChildren
        ? (childDelta + (schema.needs_reward.child_level ?? 0) * (childLevel - continuingChildren)) / continuingChildren : 0;
      return before.loneliness - after.loneliness + (before.stress - after.stress) + (before.guilt - after.guilt)
        + partnership + childWellbeing + (after.physical - before.physical);
    });
  }

  pending(id) {
    const invite = this.invites.get(id);
    return invite && invite.at < this.world.minute && invite.until > this.world.minute ? invite.from : null;
  }

  partner(r, nearby) {
    const id = this.family.people[r.id].partner;
    if (id == null) return { visible: null, seen: null };
    const other = this.world.residents[id];
    const visible = !other.unavailable && (r.indoors || other.indoors
      ? r.indoors && other.indoors && r.goal === other.goal : nearby.some((p) => p.id === id));
    if (visible) {
      const seen = { id, x: other.x, z: other.z, mood: clip((other.happiness + 1 - other.stress) / 2), at: this.world.minute };
      this.lastSeen.set(r.id, seen);
      return { visible: other, seen };
    }
    const seen = this.lastSeen.get(r.id);
    return { visible: null, seen: seen?.id === id ? seen : null };
  }

  crush(r, nearby) {
    const person = this.family.people[r.id];
    if (person.partner != null || this.world.minute - person.rejectedAt < DAY) return null;
    return nearby.filter((other) => !other.unavailable && range(r, other) <= CONTACT
      && this.family.people[other.id].partner == null && person.crushes[other.id] >= 0.5
      && compatible(person, this.family.people[other.id]))
      .sort((a, b) => person.crushes[b.id] - person.crushes[a.id] || a.id - b.id)[0] ?? null;
  }

  nearestEx(r, nearby) {
    const exes = this.family.people[r.id].exes;
    return nearby.filter((p) => exes.includes(p.id)).sort((a, b) => range(r, a) - range(r, b))[0] ?? null;
  }

  pickupDue(child) {
    // With collectChildren a child waits at school until collected, as collect_children in Python.
    return child.age >= 4 && child.age <= 11 && this.hour >= PICKUP && (this.collectChildren || this.hour < END_OF_SCHOOL)
      && this.pickups.get(child.id) !== this.day;
  }

  careTarget(r) {
    const children = this.family.kidsOf(r.id);
    const child = children.sort((a, b) => Number(this.pickupDue(b)) - Number(this.pickupDue(a))
      || (a.wellbeing ?? 1) - (b.wellbeing ?? 1) || a.id - b.id)[0];
    if (!child) return null;
    const home = this.family.households[child.household].home;
    const school = this.world.groups.community?.[0]?.id;
    return { child, place: this.pickupDue(child) ? school ?? home : home };
  }

  atPlace(r, place) {
    return !r.unavailable && ((r.reached && r.goal === place) || (!r.indoors && range(r, this.world.nav.nodes[place]) <= 6));
  }

  alone(child) {
    const household = this.family.households[child.household];
    return !household.members.some((id) => this.atPlace(this.world.residents[id], household.home));
  }

  careRate(child, attended, schoolSupervision) {
    if (attended) return 0.012;
    if (schoolSupervision && child.age >= 4 && child.age <= 11) {
      if (this.hour >= 8.75 && this.hour < PICKUP) return 0;
      if (this.pickupDue(child)) return WAITING_AT_SCHOOL;
    }
    return this.alone(child) ? -0.001 : -0.00035;
  }

  stage(couple) {
    const next = STAGES[couple?.status];
    return next && this.world.minute - couple.stageSince >= next[1] * DAY ? next[0] : null;
  }

  features(r, nearby) {
    const children = this.family.kidsOf(r.id);
    const pickup = children.some((child) => this.pickupDue(child));
    const alone = children.some((child) => (child.age < 4 || this.hour < 8.25 || this.hour >= END_OF_SCHOOL
      || this.pickups.get(child.id) === this.day) && this.alone(child) && !this.pickupDue(child));
    const { visible, seen } = this.partner(r, nearby);
    const far = seen ? clip(range(r, seen) / 160) : 1;
    const mood = seen ? 0.5 + (seen.mood - 0.5) * Math.exp(-(this.world.minute - seen.at) / 180) : 0.5;
    const couple = this.family.coupleOf(r.id);
    return [
      Number(Boolean(visible)), far, mood, couple?.satisfaction ?? 0.5, Number(pickup), Number(alone),
      Number(Boolean(this.crush(r, nearby))), Number(Boolean(this.nearestEx(r, nearby))),
      Number(pickup || obligation.test(this.world.planSlot(r)?.note ?? '')), Number(this.pending(r.id) != null),
      Math.max(0, ...children.map((child) => 1 - (child.wellbeing ?? 1))), Number(Boolean(this.stage(couple))),
    ];
  }

  teacher(r, row, otherwise) {
    if ([ACT.AVOID, ACT.SEEK_HELP].includes(otherwise.action) || r.hunger > 0.65 || r.fatigue > 0.85) return otherwise;
    const family = this.family;
    const person = family.people[r.id];
    const couple = family.coupleOf(r.id);
    const asker = this.pending(r.id);
    if (asker != null) {
      const other = this.world.residents[asker];
      const score = (person.crushes[asker] ?? 0) + 0.5 * attraction(r, other, person, family.people[asker], family.seed);
      return score > 0.65
        ? { action: FAMILY_ACT.ACCEPT, reason: 'accepted an invitation from someone they like' }
        : { action: FAMILY_ACT.DECLINE, reason: 'turned down a date invitation' };
    }
    const target = this.careTarget(r);
    if (target && (this.pickupDue(target.child) || (target.child.wellbeing ?? 1) < 0.65)) {
      return { action: FAMILY_ACT.CARE, reason: 'child needs care or picking up' };
    }
    if (couple) {
      if (couple.satisfaction < 0.23 && couple.lowSince != null && this.world.minute - couple.lowSince > DAY) {
        return { action: FAMILY_ACT.SPLIT, reason: 'relationship satisfaction stayed low' };
      }
      if (this.stage(couple) && couple.satisfaction > 0.7 && this.hour >= 10) {
        return { action: FAMILY_ACT.COMMIT, reason: 'ready for the next step in the relationship' };
      }
      if (r.loneliness > 0.5 || this.world.planSlot(r)?.note?.startsWith('date night')) {
        return { action: FAMILY_ACT.PARTNER_TIME, reason: 'lonely or due to spend time with their partner' };
      }
    }
    if (this.crush(r, row.senses.nearby) && this.hour >= 9 && this.hour <= 22) {
      return { action: FAMILY_ACT.ASK_OUT, reason: 'a crush is nearby' };
    }
    return otherwise;
  }

  assign(r, action, nearby, option = null) {
    const { world, family } = this;
    if (action !== ACT.CONTINUE) this.careGoals.delete(r.id);
    if (r.unavailable || action < ACTIONS4.length) return false;
    const person = family.people[r.id];
    const couple = family.coupleOf(r.id);
    if (action === FAMILY_ACT.PARTNER_TIME && couple) {
      const { visible, seen } = this.partner(r, nearby);
      const current = world.planSlot(r);
      let place = world.residents[person.partner].home;
      if (current?.with === person.partner && current.place != null) place = current.place;
      else if (visible) place = world.approach(r, visible);
      else if (seen) place = world.nav.nearest(seen.x, seen.z);
      this.go(r, ACT.SOCIALISE, place);
    } else if (action === FAMILY_ACT.CARE) {
      const target = option ? { child: family.children[option.who], place: option.node } : this.careTarget(r);
      if (target) {
        this.careGoals.set(r.id, target);
        this.go(r, target.place === r.home ? ACT.GO_HOME : ACT.SOCIALISE, target.place);
      }
    } else if (action === FAMILY_ACT.ASK_OUT) {
      const other = option ? world.residents[option.who] : this.crush(r, nearby);
      const sent = [...this.invites.values()].some((invite) => invite.from === r.id);
      if (other && this.hour >= 9 && this.hour <= 22 && !this.invites.has(other.id) && !sent
        && person.partner == null && family.people[other.id].partner == null) {
        this.invites.set(other.id, { from: r.id, at: world.minute, until: world.minute + DECISION_WINDOW });
        world.send('ask out', r, other, 'fancy a drink sometime?', 'awaiting an answer');
      }
    } else if (action === FAMILY_ACT.ACCEPT || action === FAMILY_ACT.DECLINE) {
      const asker = this.pending(r.id);
      if (asker != null) {
        this.invites.delete(r.id);
        const source = family.people[asker];
        const other = world.residents[asker];
        if (action === FAMILY_ACT.ACCEPT && person.partner == null && source.partner == null) {
          family.pair(asker, r.id, 'dating');
          world.send('accept', r, other, 'date invitation', 'now dating');
          family.episode(r.id, `started going out with ${family.first(asker)}`);
          family.episode(asker, `started going out with ${family.first(r.id)}`);
        } else if (action === FAMILY_ACT.DECLINE) {
          source.rejectedAt = world.minute;
          source.crushes[r.id] = (source.crushes[r.id] ?? 0) * 0.5;
          other.sadness = clip(other.sadness + 0.15);
          world.send('decline', r, other, 'date invitation', 'turned down');
        }
      }
    } else if (action === FAMILY_ACT.AVOID_EX) {
      const former = this.nearestEx(r, nearby);
      if (former) {
        const home = world.nav.nodes[r.home];
        const park = world.nav.nodes[r.preferredPark];
        const place = range(former, home) >= range(former, park) ? home.id : park.id;
        this.go(r, place === r.home ? ACT.GO_HOME : ACT.EXPLORE, place);
      }
    } else if (action === FAMILY_ACT.COMMIT) {
      const status = this.stage(couple);
      if (status) {
        const vote = this.votes.get(person.partner);
        if (vote?.partner === r.id && vote.status === status && vote.until > world.minute) {
          family.setStatus(couple, status);
          this.votes.delete(person.partner);
          this.votes.delete(r.id);
        } else {
          this.votes.set(r.id, { partner: person.partner, status, until: world.minute + DECISION_WINDOW });
        }
      }
    } else if (action === FAMILY_ACT.SPLIT && couple) {
      family.breakUp(couple, 'decided to leave', r.id);
      this.votes.delete(r.id);
    }
    return true;
  }

  go(r, action, place) {
    this.world.minds[r.id].checking = null;
    if (r.action !== action || r.goal !== place) this.world.go(r, action, place);
  }

  advance({ schoolSupervision = false } = {}) {
    const { world, family } = this;
    const minutes = Math.max(0, world.minute - this.lastMinute);
    this.lastMinute = world.minute;
    family.update({ automatic: false });
    for (const [id, invite] of this.invites) if (invite.until <= world.minute) this.invites.delete(id);
    for (const [id, vote] of this.votes) if (vote.until <= world.minute) this.votes.delete(id);
    const attended = new Set();
    for (const [id, { child, place }] of this.careGoals) {
      const r = world.residents[id];
      if (!this.atPlace(r, place)) continue;
      attended.add(child.id);
      const pickupPlace = schoolSupervision ? world.groups.community?.[0]?.id : this.careTarget(r)?.place;
      if (this.pickupDue(child) && place === pickupPlace) this.pickups.set(child.id, this.day);
    }
    for (const child of family.children) {
      const rate = this.careRate(child, attended.has(child.id), schoolSupervision);
      child.wellbeing = clip((child.wellbeing ?? 1) + minutes * rate);
    }
    const hour = Math.floor(world.minute / 60);
    if (hour === this.crushHour) return;
    this.crushHour = hour;
    family.updateCrushes();
    for (const couple of family.couples.values()) {
      if (couple.satisfaction < 0.25) couple.lowSince ??= world.minute;
      else if (couple.satisfaction > 0.35) couple.lowSince = null;
    }
  }
}
