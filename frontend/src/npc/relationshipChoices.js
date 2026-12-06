import { canSee } from './perception.js';
import { compatible } from './family.js';

const DAY = 1440;
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class RelationshipChoices {
  constructor(world, family) {
    this.world = world;
    this.family = family;
    this.birthVotes = new Map();
    this.secretOffers = new Map();
  }

  canPlanChild(c) {
    if (!c || c.status === 'dating' || c.expecting) return false;
    const { world, family } = this;
    return family.people[c.a].household === family.people[c.b].household
      && Math.min(world.residents[c.a].age, world.residents[c.b].age) <= 43
      && family.kidsOf(c.a).filter((child) => child.parents.includes(c.b)).length < 3;
  }

  affairMatch(r, nearby, { explicit = false } = {}) {
    const { family } = this;
    const couple = family.coupleOf(r.id);
    if (!couple || (!explicit && (couple.status === 'dating' || couple.satisfaction > 0.45))) return null;
    const active = new Set(family.affairs.filter((a) => a.state !== 'ended').flatMap((a) => [a.cheat, a.lover]));
    if (active.has(r.id)) return null;
    const p = family.people[r.id];
    return nearby.filter((other) => other.id !== p.partner && !active.has(other.id) && !other.unavailable && !other.indoors
      && range(r, other) <= 4 && family.people[other.id].partner == null && (explicit || p.crushes[other.id] >= 0.5)
      && compatible(p, family.people[other.id])).sort((a, b) => p.crushes[b.id] - p.crushes[a.id] || a.id - b.id)[0] ?? null;
  }

  proposal(r) {
    const offer = this.secretOffers.get(r.id);
    return offer?.until > this.world.minute && this.family.people[r.id].partner == null ? this.world.residents[offer.from] : null;
  }

  witnessed(r, nearby) {
    return [...(this.family.secrets.get(r.id) ?? [])].sort((a, b) => a - b).find((id) => {
      const affair = this.family.affairs[id];
      return affair.state === 'secret' && nearby.some((other) => other.id === affair.partner && range(r, other) <= 4);
    });
  }

  discovered(r) { return this.family.affairs.find((a) => a.state === 'discovered' && a.partner === r.id); }

  features(r, nearby) {
    const { family, world } = this;
    const edge = r.relationships[family.people[r.id].partner];
    return [
      Number(world.scheduledOpen(r.preferredFood)), Number(this.canPlanChild(family.coupleOf(r.id))),
      Number(Boolean(this.affairMatch(r, nearby) || this.proposal(r))),
      Number(this.witnessed(r, nearby) != null), Number(Boolean(this.discovered(r))), edge?.conflict ?? 0,
    ];
  }

  choose(r, action, nearby, actions, target = null) {
    const { world, family } = this;
    const p = family.people[r.id];
    const partner = p.partner;
    const couple = family.coupleOf(r.id);
    if (action === actions.PLAN_CHILD && this.canPlanChild(couple)) {
      const vote = this.birthVotes.get(partner);
      if (vote?.to === r.id && vote.until > world.minute) {
        couple.expecting = world.minute + 2 * DAY;
        this.birthVotes.delete(partner);
        this.birthVotes.delete(r.id);
        const event = p.gender === family.people[partner].gender ? 'are adopting a baby' : 'are expecting a baby';
        family.note('expecting', `${family.first(r.id)} and ${family.first(partner)} ${event}`, { a: r.id, b: partner });
      } else this.birthVotes.set(r.id, { to: partner, until: world.minute + 60 });
    } else if (action === actions.ARGUE && couple && nearby.some((other) => other.id === partner && range(r, other) < 4)) {
      const other = world.residents[partner];
      for (const [a, b] of [[r, other], [other, r]]) {
        const edge = a.relationships[b.id];
        if (edge) edge.conflict = clip(edge.conflict + 0.1);
        a.stress = clip(a.stress + 0.1);
      }
      couple.satisfaction = clip(couple.satisfaction - 0.08);
      family.note('argument', `${family.first(r.id)} and ${family.first(partner)} had a row`, { a: r.id, b: partner });
    } else if (action === actions.AFFAIR) {
      const source = this.proposal(r);
      const explicit = target != null;
      if (source && (!explicit || source.id === target) && range(source, r) <= 4 && this.affairMatch(source, [r], { explicit })) {
        this.secretOffers.delete(r.id);
        const theirPartner = family.people[source.id].partner;
        family.affairs.push({ id: family.affairs.length, cheat: source.id, lover: r.id, partner: theirPartner,
          state: 'secret', knownBy: [], since: world.minute });
        for (const id of [source.id, r.id]) {
          const mind = world.minds[id];
          mind.guilt = clip(mind.guilt + 0.3 * (mind.profile.honesty + mind.profile.promises) / 2);
        }
        family.note('affair', `${family.first(source.id)} began seeing ${family.first(r.id)} in secret`,
          { a: source.id, b: r.id, secret: true });
      } else {
        const other = this.affairMatch(r, explicit ? nearby.filter((candidate) => candidate.id === target) : nearby, { explicit });
        if (other) this.secretOffers.set(other.id, { from: r.id, until: world.minute + 60 });
      }
    } else if (action === actions.DISCLOSE || action === actions.KEEP_PRIVATE) {
      const id = target ?? this.witnessed(r, nearby);
      if (id != null && family.secrets.get(r.id)?.has(id) && family.affairs[id]?.state === 'secret') {
        family.secrets.get(r.id).delete(id);
        if (action === actions.DISCLOSE) this.discover(family.affairs[id], r.id);
      }
    } else if (action === actions.FORGIVE) {
      const affair = this.discovered(r);
      if (affair && couple) {
        affair.state = 'ended';
        couple.satisfaction = Math.max(0.2, couple.satisfaction);
        family.note('forgiven', `${family.first(r.id)} forgave ${family.first(partner)}`, { a: r.id, b: partner });
      }
    }
  }

  discover(affair, witness = null) {
    const { world, family } = this;
    affair.state = 'discovered';
    const r = world.residents[affair.partner];
    r.anger = clip(r.anger + 0.5);
    r.sadness = clip(r.sadness + 0.4);
    r.stress = clip(r.stress + 0.3);
    const edge = r.relationships[affair.cheat];
    if (edge) { edge.trust = 0.1; edge.conflict = clip(edge.conflict + 0.6); }
    const lover = r.relationships[affair.lover];
    if (lover) { lover.trust = clip(lover.trust - 0.4); lover.conflict = clip(lover.conflict + 0.5); }
    const text = `${family.first(r.id)} found out about ${family.first(affair.cheat)} and ${family.first(affair.lover)}`;
    family.note('found out', text, { a: r.id, b: affair.cheat });
    family.episode(r.id, text);
    const mind = world.minds[affair.cheat];
    mind.guilt = clip(mind.guilt + 0.5);
    if (witness != null) world.send('tell', world.residents[witness], r, 'saw your partner with someone', 'belief: partner unfaithful');
  }

  advance() {
    const { world, family } = this;
    for (const affair of family.affairs) {
      if (affair.state === 'ended') continue;
      if (family.people[affair.cheat].partner !== affair.partner) {
        affair.state = 'ended';
        continue;
      }
      if (affair.state !== 'secret') continue;
      const a = world.residents[affair.cheat], b = world.residents[affair.lover];
      if (a.indoors || b.indoors || a.unavailable || b.unavailable || range(a, b) > 4) continue;
      for (const witness of world.map.near(a, 20)) {
        if (witness === a || witness === b || affair.knownBy.includes(witness.id) || witness.indoors
          || !canSee(witness, a, world.map) || !canSee(witness, b, world.map)) continue;
        if (witness.id === affair.partner) { this.discover(affair); break; }
        affair.knownBy.push(witness.id);
        if (!family.secrets.has(witness.id)) family.secrets.set(witness.id, new Set());
        family.secrets.get(witness.id).add(affair.id);
      }
    }
  }
}
