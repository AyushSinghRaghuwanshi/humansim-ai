"""Family choices beyond the original schema 5 action set."""

from __future__ import annotations

from dataclasses import dataclass, field

from simulation.family import DAY, compatible
from simulation.residents import clip, distance


@dataclass(slots=True)
class Affair:
    cheat: int
    lover: int
    partner: int
    state: str = "secret"
    seen_by: set[int] = field(default_factory=set)


class RelationshipChoices:
    def __init__(self, decisions):
        self.decisions = decisions
        self.family = decisions.family
        self.world = decisions.world
        self.affairs: list[Affair] = []
        self.birth_votes: dict[int, tuple[int, float]] = {}
        self.secret_offers: dict[int, tuple[int, float]] = {}
        self.disclosures: dict[int, set[int]] = {}

    def can_plan_child(self, couple):
        if couple is None or couple.status == "dating" or couple.expecting is not None:
            return False
        a, b = (self.world.residents[ident] for ident in (couple.a, couple.b))
        return (self.family.people[a.id].household == self.family.people[b.id].household
                and min(a.age, b.age) <= 43 and sum(b.id in child.parents for child in self.family.kids_of(a.id)) < 3)

    def affair_match(self, resident, nearby, *, explicit=False):
        person = self.family.people[resident.id]
        couple = self.family.couple_of(resident.id)
        if not couple or (not explicit and (couple.status == "dating" or couple.satisfaction > 0.45)):
            return None
        active = {ident for affair in self.affairs if affair.state != "ended" for ident in (affair.cheat, affair.lover)}
        if resident.id in active:
            return None
        candidates = [
            other for other in nearby if other.id != person.partner and other.id not in active
            and not other.unavailable and not other.indoors and distance(other, resident) <= 4
            and self.family.people[other.id].partner is None
            and (explicit or person.crushes.get(other.id, 0) >= 0.5)
            and compatible(person, self.family.people[other.id])
        ]
        return max(candidates, key=lambda other: (person.crushes.get(other.id, 0), -other.id), default=None)

    def proposal(self, resident):
        offer = self.secret_offers.get(resident.id)
        if offer and offer[1] > self.world.minute and self.family.people[resident.id].partner is None:
            return self.world.residents[offer[0]]
        return None

    def witnessed(self, ident, nearby):
        seen = {other.id for other in nearby if distance(self.world.residents[ident], other) <= 4}
        return next((i for i in sorted(self.disclosures.get(ident, ()))
                     if self.affairs[i].state == "secret" and self.affairs[i].partner in seen), None)

    def discovered(self, ident):
        return next((a for a in self.affairs if a.state == "discovered" and a.partner == ident), None)

    def features(self, resident, nearby):
        couple = self.family.couple_of(resident.id)
        partner = self.family.people[resident.id].partner
        edge = resident.relationships.get(partner)
        return [
            float(self.world.scheduled_open(resident.preferred_food)), float(self.can_plan_child(couple)),
            float(self.affair_match(resident, nearby) is not None or self.proposal(resident) is not None),
            float(self.witnessed(resident.id, nearby) is not None), float(self.discovered(resident.id) is not None),
            edge.conflict if edge else 0,
        ]

    def choose(self, resident, action, nearby, actions, *, target=None):
        world, family, ident = self.world, self.family, resident.id
        couple = family.couple_of(ident)
        partner = family.people[ident].partner
        if action == actions.PLAN_CHILD and self.can_plan_child(couple):
            vote = self.birth_votes.get(partner)
            if vote and vote[0] == ident and vote[1] > world.minute:
                couple.expecting = world.minute + 2 * DAY
                self.birth_votes.pop(partner)
                self.birth_votes.pop(ident, None)
                world.note("family: expecting", "Couple decided to welcome a child", "family decision", a=ident, b=partner)
            else:
                self.birth_votes[ident] = (partner, world.minute + 60)
        elif action == actions.ARGUE and couple and any(other.id == partner and distance(resident, other) < 4 for other in nearby):
            other = world.residents[partner]
            for a, b in ((resident, other), (other, resident)):
                edge = a.relationships.get(b.id)
                if edge:
                    edge.conflict = clip(edge.conflict + 0.1)
                a.stress = clip(a.stress + 0.1)
            couple.satisfaction = clip(couple.satisfaction - 0.08)
            world.note("family: argument", "Couple argued", "family decision", a=ident, b=partner)
        elif action == actions.AFFAIR:
            source = self.proposal(resident)
            explicit = target is not None
            if (source and (not explicit or source.id == target) and distance(source, resident) <= 4
                    and self.affair_match(source, [resident], explicit=explicit)):
                their_partner = family.people[source.id].partner
                self.secret_offers.pop(ident)
                self.affairs.append(Affair(source.id, ident, their_partner))
                for member in (source.id, ident):
                    mind = world.minds[member]
                    guilt = 0.3 * (mind.profile["honesty"] + mind.profile["promises"]) / 2
                    mind.guilt = clip(mind.guilt + guilt)
                    world.part(world.residents[member], "moral", -guilt)
                world.note("family: affair", "Residents began a secret relationship", "family decision", a=source.id, b=ident, secret=True)
            else:
                alternatives = nearby if target is None else [other for other in nearby if other.id == target]
                other = self.affair_match(resident, alternatives, explicit=explicit)
                if other:
                    self.secret_offers[other.id] = (ident, world.minute + 60)
        elif action in (actions.DISCLOSE, actions.KEEP_PRIVATE):
            witness = self.witnessed(ident, nearby) if target is None else target
            if witness not in self.disclosures.get(ident, ()) or self.affairs[witness].state != "secret":
                return
            if witness is not None:
                self.disclosures[ident].discard(witness)
                if action == actions.DISCLOSE:
                    self.discover(self.affairs[witness], ident)
        elif action == actions.FORGIVE:
            affair = self.discovered(ident)
            if affair and couple:
                affair.state = "ended"
                couple.satisfaction = max(0.2, couple.satisfaction)
                world.note("family: forgiven", "Resident forgave their partner", "family decision", a=ident, b=partner)

    def discover(self, affair, witness=None):
        affair.state = "discovered"
        world = self.world
        r = world.residents[affair.partner]
        for name, amount in (("anger", 0.5), ("sadness", 0.4), ("stress", 0.3)):
            setattr(r, name, clip(getattr(r, name) + amount))
        edge = r.relationships.get(affair.cheat)
        if edge:
            edge.trust, edge.conflict = 0.1, clip(edge.conflict + 0.6)
        lover = r.relationships.get(affair.lover)
        if lover:
            lover.trust, lover.conflict = clip(lover.trust - 0.4), clip(lover.conflict + 0.5)
        world.note("family: found out", "Resident discovered a partner's affair", "observed event", a=r.id, b=affair.cheat)
        world.minds[r.id].remember_episode(world.minute, "Found out about a partner's affair", about=affair.cheat)
        world.minds[affair.cheat].guilt = clip(world.minds[affair.cheat].guilt + 0.5)
        if witness is not None:
            world.send("tell", world.residents[witness], r, "saw your partner with someone", "belief: partner unfaithful")

    def advance(self):
        world = self.world
        for affair_id, affair in enumerate(self.affairs):
            if affair.state == "ended":
                continue
            if self.family.people[affair.cheat].partner != affair.partner:
                affair.state = "ended"
                continue
            if affair.state != "secret":
                continue
            a, b = world.residents[affair.cheat], world.residents[affair.lover]
            if a.indoors or b.indoors or a.unavailable or b.unavailable or distance(a, b) > 4:
                continue
            for witness in world.area.near(a, 20):
                if (witness.id in (a.id, b.id) or witness.id in affair.seen_by or witness.indoors
                        or not world.area.can_see(witness, a) or not world.area.can_see(witness, b)):
                    continue
                if witness.id == affair.partner:
                    self.discover(affair)
                    break
                affair.seen_by.add(witness.id)
                self.disclosures.setdefault(witness.id, set()).add(affair_id)
