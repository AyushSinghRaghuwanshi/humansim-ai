"""Schema 5 family observations and actions, mirrored in npc/familyDecisions.js."""

from __future__ import annotations

import json
import os
from enum import IntEnum
from math import exp, floor
from pathlib import Path
from typing import NamedTuple

from simulation.family import DAY, TOGETHER, FamilyLife, attraction, compatible
from simulation.family_choices import RelationshipChoices
from simulation.residents import Action, clip, distance
from simulation.social import ACTIONS4, FEATURES4, SocialSimulation

SCHEMA = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/src/npc/familySchema.json").read_text(encoding="utf-8")
)
ACTIONS5 = (*ACTIONS4, *SCHEMA["actions"])
FEATURES5 = (*FEATURES4, *SCHEMA["features"])
FAMILY_SCHEMA = {
    "version": SCHEMA["version"], "reward_revision": SCHEMA["reward_revision"],
    "actions": list(ACTIONS5), "features": list(FEATURES5),
}
EXPANDED = SCHEMA["expanded"]
ACTIONS6 = (*ACTIONS5, *EXPANDED["actions"])
FEATURES6 = (*FEATURES5, *EXPANDED["features"])
HOURS_SCHEMA = {"version": EXPANDED["version"], "reward_revision": EXPANDED["reward_revision"],
                "actions": list(ACTIONS6), "features": list(FEATURES6)}
NEEDS_REWARD = SCHEMA["needs_reward"]
FAMILY_NEEDS_REVISION = NEEDS_REWARD["revision"]
# How much the body's needs count against the family's. HUMANSIM_PHYSICAL_SCALE overrides it
# for weighting pilots; the chosen value is stored in familySchema.json.
PHYSICAL_SCALE = float(os.environ.get("HUMANSIM_PHYSICAL_SCALE", NEEDS_REWARD.get("scale", 1)))
# Changes in a child's wellbeing sum to its final value, so a dip recovered later costs
# almost nothing. CHILD_LEVEL also charges each decision for how far the children are below
# full wellbeing. HUMANSIM_CHILD_LEVEL overrides it for pilots.
CHILD_LEVEL = float(os.environ.get("HUMANSIM_CHILD_LEVEL", NEEDS_REWARD.get("child_level", 0)))


class Needs(NamedTuple):
    loneliness: float
    stress: float
    guilt: float
    partner: int | None
    satisfaction: float | None
    children: dict[int, float]
    physical: float


def physical_wellbeing(resident):
    return PHYSICAL_SCALE * (NEEDS_REWARD["health"] * resident.health + NEEDS_REWARD["energy"] * resident.energy
                             - NEEDS_REWARD["hunger"] * resident.hunger - NEEDS_REWARD["fatigue"] * resident.fatigue)


class FamilyAction(IntEnum):
    PARTNER_TIME = len(ACTIONS4)
    CARE = len(ACTIONS4) + 1
    ASK_OUT = len(ACTIONS4) + 2
    ACCEPT = len(ACTIONS4) + 3
    DECLINE = len(ACTIONS4) + 4
    AVOID_EX = len(ACTIONS4) + 5
    COMMIT = len(ACTIONS4) + 6
    SPLIT = len(ACTIONS4) + 7
    PLAN_CHILD = len(ACTIONS5)
    ARGUE = len(ACTIONS5) + 1
    AFFAIR = len(ACTIONS5) + 2
    DISCLOSE = len(ACTIONS5) + 3
    KEEP_PRIVATE = len(ACTIONS5) + 4
    FORGIVE = len(ACTIONS5) + 5


CONTACT = 4
DECISION_WINDOW = 60
PICKUP = 15.25
END_OF_SCHOOL = 18
# A child left waiting at school after pickup time gets upset much faster than one at home.
WAITING_AT_SCHOOL = -0.004
STAGES = {"dating": ("living together", 2), "living together": ("engaged", 3), "engaged": ("married", 2)}


class FamilyDecisions:
    def __init__(self, world: SocialSimulation, family: FamilyLife, *, school_supervision: bool = False,
                 collect_children: bool = False):
        self.world = world
        self.family = family
        self.school_supervision = school_supervision
        # With collect_children a child stays at school, waiting, until a parent comes for them,
        # instead of counting as home once school supervision ends at 18:00.
        self.collect_children = collect_children
        self.invites: dict[int, tuple[int, float, float]] = {}
        self.votes: dict[int, tuple[int, str, float]] = {}
        self.last_seen: dict[int, tuple[int, float, float, float, float]] = {}
        self.care_goals: dict[int, tuple[int, int]] = {}
        self.pickups: dict[int, int] = {}
        self.school_runs: dict[int, int] = {}
        self.partner_minutes: dict[int, float] = {}
        # Measured over the whole episode, not at its last minute: wellbeing x minutes, minutes
        # counted, and minutes a child spent at home with no adult of the household there.
        self.child_wellbeing_minutes: dict[int, float] = {}
        self.child_minutes: dict[int, float] = {}
        self.child_alone_minutes: dict[int, float] = {}
        self.child_waiting_minutes: dict[int, float] = {}
        self.child_reward: dict[int, float] = {}
        self.last_minute = world.minute
        self.crush_hour = floor(world.minute / 60)

    def pending(self, ident):
        invitation = self.invites.get(ident)
        if invitation and invitation[1] < self.world.minute < invitation[2]:
            return invitation[0]
        return None

    def knows(self, resident, other, nearby):
        if other.unavailable:
            return False
        if resident.indoors or other.indoors:
            return resident.indoors and other.indoors and resident.goal == other.goal
        return any(person.id == other.id for person in nearby)

    def partner(self, resident, nearby):
        ident = self.family.people[resident.id].partner
        if ident is None:
            return None, None
        partner = self.world.residents[ident]
        if self.knows(resident, partner, nearby):
            mood = clip((partner.happiness + 1 - partner.stress) / 2)
            self.last_seen[resident.id] = (ident, partner.x, partner.z, mood, self.world.minute)
            return partner, self.last_seen[resident.id]
        seen = self.last_seen.get(resident.id)
        return None, seen if seen and seen[0] == ident else None

    def crush(self, resident, nearby):
        person = self.family.people[resident.id]
        if person.partner is not None or self.world.minute - person.rejected_at < DAY:
            return None
        candidates = [
            other for other in nearby
            if not other.unavailable and distance(resident, other) <= CONTACT
            and self.family.people[other.id].partner is None
            and person.crushes.get(other.id, 0) >= 0.5
            and compatible(person, self.family.people[other.id])
        ]
        return max(candidates, key=lambda other: (person.crushes[other.id], -other.id), default=None)

    def nearest_ex(self, resident, nearby):
        exes = self.family.people[resident.id].exes
        return min((other for other in nearby if other.id in exes), key=lambda other: distance(resident, other), default=None)

    def pickup_due(self, child):
        day = floor(self.world.minute / DAY)
        hour = self.world.hour
        return (4 <= child.age <= 11 and PICKUP <= hour and (self.collect_children or hour < END_OF_SCHOOL)
                and self.pickups.get(child.id) != day)

    def care_target(self, resident):
        children = self.family.kids_of(resident.id)
        if not children:
            return None
        child = min(children, key=lambda c: (not self.pickup_due(c), c.wellbeing, c.id))
        school = self.world.groups.get("community")
        home = self.family.households[child.household].home
        return child, school[0].id if school and self.pickup_due(child) else home

    def at_place(self, resident, place):
        return not resident.unavailable and (
            (resident.reached and resident.goal == place) or
            (not resident.indoors and distance(resident, self.world.nodes[place]) <= TOGETHER)
        )

    def child_wellbeing_mean(self, ident):
        minutes = self.child_minutes.get(ident, 0)
        return self.child_wellbeing_minutes.get(ident, 0) / minutes if minutes else None

    def alone(self, child):
        household = self.family.households[child.household]
        return not any(self.at_place(self.world.residents[ident], household.home) for ident in household.members)

    def at_school(self, child):
        return self.school_supervision and 4 <= child.age <= 11 and 8.75 <= self.world.hour < PICKUP

    def care_rate(self, child, attended):
        if attended:
            return 0.012
        if self.school_supervision and 4 <= child.age <= 11:
            if self.at_school(child):
                return 0
            if self.pickup_due(child):
                return WAITING_AT_SCHOOL
        return -0.001 if self.alone(child) else -0.00035

    def stage(self, couple):
        if couple and couple.status in STAGES:
            status, days = STAGES[couple.status]
            if self.world.minute - couple.stage_since >= days * DAY:
                return status
        return None

    def features(self, resident, nearby):
        world = self.world
        couple = self.family.couple_of(resident.id)
        partner, seen = self.partner(resident, nearby)
        far, mood = 1, 0.5
        if seen:
            _, x, z, last_mood, seen_at = seen
            far = clip(((resident.x - x) ** 2 + (resident.z - z) ** 2) ** 0.5 / 160)
            mood += (last_mood - mood) * exp(-(world.minute - seen_at) / 180)
        children = self.family.kids_of(resident.id)
        pickup = any(self.pickup_due(child) for child in children)
        home_alone = any((child.age < 4 or world.hour < 8.25 or world.hour >= END_OF_SCHOOL
                          or self.pickups.get(child.id) == floor(world.minute / DAY))
                         and self.alone(child) and not self.pickup_due(child) for child in children)
        slot = world.plan_slot(resident)
        obligation = bool(slot and slot["note"].startswith(("family tea", "date night", "school run", "picking up")))
        return [
            float(partner is not None), far, mood, couple.satisfaction if couple else 0.5,
            float(pickup), float(home_alone), float(self.crush(resident, nearby) is not None),
            float(self.nearest_ex(resident, nearby) is not None), float(obligation or pickup),
            float(self.pending(resident.id) is not None), max((1 - child.wellbeing for child in children), default=0),
            float(self.stage(couple) is not None),
        ]

    def teacher(self, resident, row, otherwise):
        if otherwise in (Action.AVOID, Action.SEEK_HELP) or resident.hunger > 0.65 or resident.fatigue > 0.85:
            return otherwise
        family = self.family
        ident = resident.id
        person = family.people[ident]
        couple = family.couple_of(ident)
        asker = self.pending(ident)
        if asker is not None:
            other = self.world.residents[asker]
            score = person.crushes.get(asker, 0) + 0.5 * attraction(resident, other, person, family.people[asker], family.seed)
            return FamilyAction.ACCEPT if score > 0.65 else FamilyAction.DECLINE
        target = self.care_target(resident)
        if target and (self.pickup_due(target[0]) or target[0].wellbeing < 0.65):
            return FamilyAction.CARE
        if couple:
            if couple.satisfaction < 0.23 and couple.low_since is not None and self.world.minute - couple.low_since > DAY:
                return FamilyAction.SPLIT
            if self.stage(couple) and couple.satisfaction > 0.7 and self.world.hour >= 10:
                return FamilyAction.COMMIT
            slot = self.world.plan_slot(resident)
            if resident.loneliness > 0.5 or (slot and slot["note"].startswith("date night")):
                return FamilyAction.PARTNER_TIME
        if self.crush(resident, row.senses.nearby) and 9 <= self.world.hour <= 22:
            return FamilyAction.ASK_OUT
        return otherwise

    def assign(self, resident, action, nearby, *, option=None):
        world, family, ident = self.world, self.family, resident.id
        if action != Action.CONTINUE:
            self.care_goals.pop(ident, None)
        if resident.unavailable or action < len(ACTIONS4):
            return False
        person = family.people[ident]
        couple = family.couple_of(ident)

        if action == FamilyAction.PARTNER_TIME and couple:
            partner, seen = self.partner(resident, nearby)
            current = world.plan_slot(resident)
            target = world.residents[person.partner].home
            if current and current["with"] == person.partner and current["place"] is not None:
                target = current["place"]
            elif partner is not None:
                target = world.approach(resident, partner)
            elif seen:
                target = world.nav.nearest_node(seen[1], seen[2])
            self.go(resident, Action.SOCIALISE, target)
        elif action == FamilyAction.CARE:
            target = ((family.children[option.who], option.node) if option else self.care_target(resident))
            if target:
                child, place = target
                self.care_goals[ident] = (child.id, place)
                self.go(resident, Action.GO_HOME if place == resident.home else Action.SOCIALISE, place)
        elif action == FamilyAction.ASK_OUT:
            other = world.residents[option.who] if option else self.crush(resident, nearby)
            if (other and 9 <= world.hour <= 22 and other.id not in self.invites
                    and person.partner is None and family.people[other.id].partner is None
                    and not any(source == ident for source, _, _ in self.invites.values())):
                self.invites[other.id] = (ident, world.minute, world.minute + DECISION_WINDOW)
                world.send("ask out", resident, other, "fancy a drink sometime?", "awaiting an answer")
        elif action in (FamilyAction.ACCEPT, FamilyAction.DECLINE):
            asker = self.pending(ident)
            if asker is not None:
                self.invites.pop(ident)
                source = family.people[asker]
                if action == FamilyAction.ACCEPT and person.partner is None and source.partner is None:
                    family.pair(asker, ident, "dating", world.minute)
                    world.send("accept", resident, world.residents[asker], "date invitation", "now dating")
                    for member, other in ((ident, asker), (asker, ident)):
                        world.minds[member].remember_episode(world.minute, f"started going out with {family.people[other].first}")
                elif action == FamilyAction.DECLINE:
                    source.rejected_at = world.minute
                    source.crushes[ident] = source.crushes.get(ident, 0) * 0.5
                    other = world.residents[asker]
                    other.sadness = clip(other.sadness + 0.15)
                    world.send("decline", resident, other, "date invitation", "turned down")
        elif action == FamilyAction.AVOID_EX:
            former = self.nearest_ex(resident, nearby)
            if former:
                locations = (world.nodes[resident.home], world.nodes[resident.preferred_park])
                target = max(locations, key=lambda node: distance(former, node))
                self.go(resident, Action.GO_HOME if target.id == resident.home else Action.EXPLORE, target.id)
        elif action == FamilyAction.COMMIT:
            status = self.stage(couple)
            if status:
                vote = self.votes.get(person.partner)
                if vote and vote[:2] == (ident, status) and vote[2] > world.minute:
                    family.set_status(couple, status)
                    self.votes.pop(person.partner, None)
                    self.votes.pop(ident, None)
                else:
                    self.votes[ident] = (person.partner, status, world.minute + DECISION_WINDOW)
        elif action == FamilyAction.SPLIT and couple:
            family.break_up(couple, ident)
            self.votes.pop(ident, None)
        return True

    def go(self, resident, action, place):
        self.world.minds[resident.id].checking = None
        if resident.action != action or resident.goal != place:
            self.world.go(resident, action, place)

    def advance(self):
        world, family = self.world, self.family
        minutes = max(0, world.minute - self.last_minute)
        self.last_minute = world.minute
        self.child_reward.clear()
        family.advance()
        day = floor(world.minute / DAY)
        self.invites = {ident: offer for ident, offer in self.invites.items() if offer[2] > world.minute}
        self.votes = {ident: vote for ident, vote in self.votes.items() if vote[2] > world.minute}
        attended = {}
        for couple in family.couples.values():
            a, b = world.residents[couple.a], world.residents[couple.b]
            if family.together(a, b):
                for ident in (a.id, b.id):
                    self.partner_minutes[ident] = self.partner_minutes.get(ident, 0) + minutes
        for ident, (child, place) in self.care_goals.items():
            if self.at_place(world.residents[ident], place):
                attended.setdefault(child, []).append(ident)
                if self.pickup_due(family.children[child]):
                    schools = world.groups["community"]
                    expected = schools[0].id if self.school_supervision and schools else None
                    if not self.school_supervision:
                        care_target = self.care_target(world.residents[ident])
                        expected = care_target[1] if care_target else None
                    if place == expected:
                        self.pickups[child] = day
                        self.school_runs[ident] = self.school_runs.get(ident, 0) + 1
        for child in family.children:
            caregivers = attended.get(child.id, ())
            before = child.wellbeing
            rate = self.care_rate(child, caregivers)
            child.wellbeing = clip(before + minutes * rate)
            self.child_wellbeing_minutes[child.id] = self.child_wellbeing_minutes.get(child.id, 0) + child.wellbeing * minutes
            self.child_minutes[child.id] = self.child_minutes.get(child.id, 0) + minutes
            waiting = self.collect_children and self.pickup_due(child)
            if waiting and not caregivers:
                self.child_waiting_minutes[child.id] = self.child_waiting_minutes.get(child.id, 0) + minutes
            elif not caregivers and not self.at_school(child) and self.alone(child):
                self.child_alone_minutes[child.id] = self.child_alone_minutes.get(child.id, 0) + minutes
            for ident in child.parents:
                self.child_reward[ident] = self.child_reward.get(ident, 0) + (child.wellbeing - before) * 2

        hour = floor(world.minute / 60)
        if hour != self.crush_hour:
            self.crush_hour = hour
            for resident in world.residents:
                person = family.people[resident.id]
                couple = family.couple_of(resident.id)
                if couple:
                    if couple.satisfaction < 0.25 and couple.low_since is None:
                        couple.low_since = world.minute
                    elif couple.satisfaction > 0.35:
                        couple.low_since = None
                for other, edge in resident.relationships.items():
                    if other == person.partner or edge.friendship < 0.3:
                        continue
                    pull = attraction(resident, world.residents[other], person, family.people[other], family.seed)
                    drift = pull * edge.friendship * 0.06 - 0.01 if not couple or couple.satisfaction < 0.45 else -0.02
                    person.crushes[other] = clip(person.crushes.get(other, 0) + drift)


class FamilySimulation(SocialSimulation):
    def __init__(self, layout, nav, count, seed, *args, **kwargs):
        self.family_decisions = None
        super().__init__(layout, nav, count, seed, *args, **kwargs)
        family = FamilyLife(self, seed=seed, genders=lambda ident: "m" if ident % 2 else "f")
        self.homes = {resident.home for resident in self.residents}
        self.refresh_neighbours()
        self.family_decisions = FamilyDecisions(self, family)

    def schema(self):
        return FAMILY_SCHEMA

    def observe(self):
        rows = super().observe()
        if self.family_decisions is not None:
            for resident, row in zip(self.residents, rows, strict=True):
                row.features.extend(self.family_decisions.features(resident, row.senses.nearby))
        return rows

    def assign(self, resident, action, senses):
        if not self.family_decisions.assign(resident, action, senses.nearby):
            super().assign(resident, action, senses)

    def social_rule(self, resident, row):
        return self.family_decisions.teacher(resident, row, super().social_rule(resident, row))

    def interact(self, minutes):
        super().interact(minutes)
        family = self.family_decisions
        previous = {r.id: family.family.couple_of(r.id).satisfaction
                    for r in self.residents if family.family.couple_of(r.id)}
        family.advance()
        for resident in self.residents:
            current = family.family.couple_of(resident.id)
            self.part(resident, "cooperation", family.child_reward.get(resident.id, 0))
            if current and resident.id in previous:
                self.part(resident, "social", 4 * (current.satisfaction - previous[resident.id]))

    def metrics(self):
        rows = super().metrics()
        family = self.family_decisions
        for resident, row in zip(self.residents, rows, strict=True):
            children = family.family.kids_of(resident.id)
            row["partner_minutes"] = family.partner_minutes.get(resident.id, 0)
            row["child_wellbeing"] = sum(child.wellbeing for child in children) / len(children) if children else 0
            means = [m for m in (family.child_wellbeing_mean(child.id) for child in children) if m is not None]
            row["child_wellbeing_mean"] = sum(means) / len(means) if means else 0
            row["children"] = len(children)
            row["school_pickups"] = family.school_runs.get(resident.id, 0)
        return rows

    def family_needs(self):
        family = self.family_decisions.family
        result = []
        for resident, mind in zip(self.residents, self.minds, strict=True):
            couple = family.couple_of(resident.id)
            result.append(Needs(resident.loneliness, resident.stress, mind.guilt, family.people[resident.id].partner,
                                couple.satisfaction if couple else None,
                                {child.id: child.wellbeing for child in family.kids_of(resident.id)},
                                physical_wellbeing(resident)))
        return result

    def family_needs_reward(self, previous):
        # Reward changes in needs. Compare only continuing relationships and children
        # so a change of relationship status or a birth has no immediate reward.
        changes = []
        for before, after in zip(previous, self.family_needs(), strict=True):
            loneliness = before.loneliness - after.loneliness
            stress = before.stress - after.stress
            guilt = before.guilt - after.guilt
            partnership = (after.satisfaction - before.satisfaction
                           if before.partner is not None and before.partner == after.partner else 0)
            children = before.children.keys() & after.children.keys()
            wellbeing = (sum(after.children[ident] - before.children[ident] for ident in children) / len(children)
                         if children else 0)
            if children:
                wellbeing += CHILD_LEVEL * (sum(after.children[ident] for ident in children) / len(children) - 1)
            physical = after.physical - before.physical
            changes.append(loneliness + stress + guilt + partnership + wellbeing + physical)
        return changes


class HoursSimulation(FamilySimulation):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.family_decisions.school_supervision = True
        self.relationship_choices = RelationshipChoices(self.family_decisions)

    def schema(self):
        return HOURS_SCHEMA

    def observe(self):
        rows = super().observe()
        for r, row in zip(self.residents, rows, strict=True):
            row.features.extend(self.relationship_choices.features(r, row.senses.nearby))
        return rows

    def assign(self, resident, action, senses):
        if action >= len(ACTIONS5):
            if not resident.unavailable:
                self.family_decisions.care_goals.pop(resident.id, None)
                self.relationship_choices.choose(resident, action, senses.nearby, FamilyAction)
        else:
            super().assign(resident, action, senses)

    def interact(self, minutes):
        super().interact(minutes)
        self.relationship_choices.advance()
