"""Households and family state shared with the live town in npc/family.js."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from math import floor
from pathlib import Path
from typing import TYPE_CHECKING, Callable

from simulation.events import free_for, insert_slot
from simulation.minds import Commitment
from simulation.plans import slot
from simulation.residents import MASK_32, Action, Relationship, Resident, clip, distance, seeded_random

if TYPE_CHECKING:
    from simulation.social import SocialSimulation


DAY = 1440
TOGETHER = 6
NAMES = json.loads(
    (Path(__file__).resolve().parents[1] / "frontend/src/npc/familyNames.json").read_text(encoding="utf-8")
)


@dataclass(slots=True)
class FamilyMember:
    id: int
    gender: str
    orientation: str
    first: str
    surname: str
    partner: int | None = None
    household: int | None = None
    crushes: dict[int, float] = field(default_factory=dict)
    exes: list[int] = field(default_factory=list)
    rejected_at: float = -1e9


@dataclass(slots=True)
class Couple:
    a: int
    b: int
    status: str
    since: float
    stage_since: float
    satisfaction: float
    fit: float
    low_since: float | None = None
    moved_in: int | None = None
    expecting: float | None = None


@dataclass(slots=True)
class Child:
    id: int
    first: str
    surname: str
    gender: str
    age: int
    parents: list[int]
    household: int
    born: float
    wellbeing: float = 1.0


@dataclass(slots=True)
class Household:
    id: int
    home: int
    members: list[int]
    kids: list[int] = field(default_factory=list)
    flatmates: bool = False


def compatible(a: FamilyMember, b: FamilyMember) -> bool:
    same_gender = a.gender == b.gender
    return all(member.orientation == "bi" or (member.orientation == "gay") == same_gender for member in (a, b))


def attraction(a: Resident, b: Resident, person_a: FamilyMember, person_b: FamilyMember, seed: int) -> float:
    if not compatible(person_a, person_b):
        return 0.0
    # Match JavaScript's unsigned 32-bit pair hash.
    low, high = sorted((a.id + 1, b.id + 1))
    mixed = low * 73856093 ^ high * 19349663 ^ (seed + 1) * 83492791
    hashed = (mixed * 2654435761) & MASK_32
    chemistry = ((hashed ^ (hashed >> 15)) % 10007) / 10006
    age_fit = max(0, 1 - abs(a.age - b.age) / 12)
    similar = 1 - sum(abs(a.traits[i] - b.traits[i]) for i in (0, 1, 3)) / 3
    return clip(0.45 * chemistry + 0.3 * age_fit + 0.25 * similar)


class FamilyLife:
    def __init__(self, world: SocialSimulation, *, seed: int, genders: Callable[[int], str]):
        self.world = world
        self.seed = seed
        self.rand = seeded_random(seed * 4099 + 21)
        self.people = [self.make_person(r, genders(r.id)) for r in world.residents]
        self.couples: dict[tuple[int, int], Couple] = {}
        self.children: list[Child] = []
        self.households: list[Household] = []
        self.last_minute = world.minute
        self.plan_day = None
        self.form_households()
        self.apply_plans()

    def make_person(self, resident: Resident, gender: str) -> FamilyMember:
        draw = self.rand()
        orientation = "straight" if draw < 0.9 else "gay" if draw < 0.96 else "bi"
        band = 0 if resident.age < 35 else 1 if resident.age < 55 else 2
        names = NAMES["females" if gender == "f" else "males"][band]
        surnames = NAMES["surnames"]
        first = names[int(self.rand() * len(names))]
        surname = surnames[int(self.rand() * len(surnames))]
        return FamilyMember(resident.id, gender, orientation, first, surname)

    def couple_of(self, ident: int) -> Couple | None:
        partner = self.people[ident].partner
        return None if partner is None else self.couples.get((min(ident, partner), max(ident, partner)))

    def household_of(self, ident: int) -> Household | None:
        household = self.people[ident].household
        return None if household is None else self.households[household]

    def kids_of(self, ident: int) -> list[Child]:
        return [child for child in self.children if ident in child.parents]

    def form_households(self):
        adults = self.world.residents.copy()
        for i in range(len(adults) - 1, 0, -1):
            j = int(self.rand() * (i + 1))
            adults[i], adults[j] = adults[j], adults[i]
        for resident in adults:
            person = self.people[resident.id]
            if person.partner is not None or self.rand() > 0.6:
                continue
            candidates = [other for other in adults if other is not resident and self.people[other.id].partner is None
                          and abs(other.age - resident.age) <= 10 and compatible(person, self.people[other.id])]
            candidates.sort(key=lambda other: -attraction(resident, other, person, self.people[other.id], self.seed))
            pick = int(self.rand() * min(3, len(candidates)))
            if not candidates:
                continue
            match = candidates[pick]
            draw = self.rand()
            if resident.age < 26 and draw < 0.5:
                status = "dating"
            else:
                status = "married" if draw < 0.5 else "living together" if draw < 0.85 else "dating"
            self.pair(resident.id, match.id, status, self.world.minute - (2 + self.rand() * 20) * DAY)
            if status == "married":
                self.people[match.id].surname = person.surname

        homes = [node.id for node in self.world.groups["home"]]
        taken = set()
        for resident in self.world.residents:
            if self.people[resident.id].household is not None:
                continue
            couple = self.couple_of(resident.id)
            members = [resident.id]
            if couple and couple.status != "dating":
                members.append(self.people[resident.id].partner)
            home = resident.home
            if home in taken:
                home = next((node for node in homes if node not in taken), home)
            taken.add(home)
            household = Household(len(self.households), home, members)
            self.households.append(household)
            for ident in members:
                self.move_to(ident, household, initialise=True)
            parent_age = min(self.world.residents[ident].age for ident in members)
            chance = 0.6 if len(members) == 2 else 0.18
            if 24 <= parent_age <= 52 and self.rand() < chance:
                count = 1 + int(self.rand() * (3 if len(members) == 2 else 2))
                for _ in range(count):
                    age = min(17, int(self.rand() * (parent_age - 20)))
                    self.add_child(household, members, age)

        singles = [h for h in self.households if len(h.members) == 1 and not h.kids
                   and self.world.residents[h.members[0]].age < 32]
        for a, b in zip(singles[::2], singles[1::2]):
            if self.rand() <= 0.35:
                self.move_to(b.members[0], a, initialise=True)
                a.flatmates = True

    def move_to(self, ident: int, household: Household, *, initialise: bool = False):
        previous = self.household_of(ident)
        if previous is not None and previous is not household:
            previous.members.remove(ident)
        if ident not in household.members:
            household.members.append(ident)
        self.people[ident].household = household.id
        resident = self.world.residents[ident]
        resident.home = household.home
        if initialise and (resident.action == Action.GO_HOME or resident.reached):
            node = self.world.nodes[household.home]
            resident.x, resident.z, resident.goal = node.x, node.z, node.id

    def add_child(self, household: Household, parents: list[int], age: int) -> Child:
        gender = "f" if self.rand() < 0.5 else "m"
        names = NAMES["children"][gender]
        child = Child(len(self.children), names[int(self.rand() * len(names))], self.people[parents[0]].surname,
                      gender, age, parents.copy(), household.id, self.world.minute - age * 365 * DAY)
        self.children.append(child)
        household.kids.append(child.id)
        return child

    def pair(self, a: int, b: int, status: str, since: float) -> Couple:
        key = (min(a, b), max(a, b))
        residents = self.world.residents
        fit = attraction(residents[a], residents[b], self.people[a], self.people[b], self.seed)
        couple = Couple(*key, status, since, since, 0.55 + self.rand() * 0.3, fit)
        self.couples[key] = couple
        for resident, partner in ((a, b), (b, a)):
            self.people[resident].partner = partner
            self.people[resident].crushes[partner] = 1
            edge = residents[resident].relationships.setdefault(partner, Relationship())
            edge.familiarity = max(edge.familiarity, 0.8)
            edge.friendship = max(edge.friendship, 0.7)
            edge.trust = max(edge.trust, 0.75)
            edge.at = self.world.minute
        return couple

    def set_status(self, couple: Couple, status: str):
        couple.status, couple.stage_since = status, self.world.minute
        a, b = couple.a, couple.b
        if status == "living together":
            home_a, home_b = self.household_of(a), self.household_of(b)
            if len(home_a.members) + len(home_a.kids) >= len(home_b.members) + len(home_b.kids):
                stay, source, move = home_a, home_b, b
            else:
                stay, source, move = home_b, home_a, a
            self.move_to(move, stay)
            couple.moved_in = move
            if source is not stay and not source.members:
                for ident in source.kids:
                    self.children[ident].household = stay.id
                    stay.kids.append(ident)
                source.kids.clear()
        if status == "married" and self.world.plan_source == "procedural":
            self.people[b].surname = self.people[a].surname
            community = self.world.groups.get("community")
            place = community[0].id if community else self.world.residents[a].home
            guests = {a, b}
            for ident in (a, b):
                guests.update(other for other, edge in self.world.residents[ident].relationships.items()
                              if edge.friendship > 0.3)
            for ident in guests:
                resident = self.world.residents[ident]
                if resident.plan and free_for(resident.plan, 14, 17):
                    note = f"wedding of {self.people[a].first} and {self.people[b].first}"
                    resident.plan = insert_slot(resident.plan, slot(14, 17, "socialise", place=place, note=note))
        self.world.note(f"family: {status}", f"Residents {a} and {b} are {status}", "family decision", a=a, b=b)
        for ident in (a, b):
            self.world.minds[ident].remember_episode(self.world.minute, f"relationship: {status}")

    def break_up(self, couple: Couple, leaver: int):
        world = self.world
        a, b = couple.a, couple.b
        del self.couples[(a, b)]
        for ident, former in ((a, b), (b, a)):
            person, resident = self.people[ident], world.residents[ident]
            person.partner = None
            person.exes.append(former)
            person.crushes[former] = 0
            resident.sadness = clip(resident.sadness + 0.3)
            resident.stress = clip(resident.stress + 0.2)
            edge = resident.relationships.get(former)
            if edge:
                edge.friendship = clip(edge.friendship - 0.4)
                edge.conflict = clip(edge.conflict + 0.5)
                edge.trust = clip(edge.trust - 0.3)
            world.minds[ident].remember_episode(world.minute, f"split up with {self.people[former].first}")
        if couple.status != "dating":
            current_home = self.household_of(b if leaver == a else a).home
            occupied = {}
            for household in self.households:
                if household.members:
                    occupied[household.home] = occupied.get(household.home, 0) + 1
            choices = [node.id for node in world.groups["home"] if node.id != current_home]
            home = min(choices, key=lambda ident: occupied.get(ident, 0), default=current_home)
            household = Household(len(self.households), home, [])
            self.households.append(household)
            self.move_to(leaver, household)
        world.note("family: split", f"Residents {a} and {b} split up", "family decision", a=a, b=b)

    def together(self, a: Resident, b: Resident) -> bool:
        return not (a.unavailable or b.unavailable) and (
            distance(a, b) < TOGETHER or
            (a.indoors and b.indoors and a.home == b.home and a.goal == a.home and b.goal == b.home)
        )

    def advance(self):
        """Advance the consequences of living together and childcare as town time passes."""
        world = self.world
        minutes = max(0, world.minute - self.last_minute)
        self.last_minute = world.minute
        if minutes == 0:
            return
        if self.plan_day != world.plan_day:
            self.apply_plans()
        for couple in self.couples.values():
            a, b = world.residents[couple.a], world.residents[couple.b]
            together = self.together(a, b)
            conflict = sum(edge.conflict for edge in (a.relationships.get(b.id), b.relationships.get(a.id)) if edge) / 2
            target = clip(-0.15 + 1.1 * couple.fit - 0.35 * conflict - 0.2 * (a.stress + b.stress) / 2)
            couple.satisfaction = clip(couple.satisfaction + (target - couple.satisfaction) * min(1, minutes / (1.5 * DAY))
                                       + minutes * (0.00003 if together else 0))
            if together:
                for resident in (a, b):
                    resident.loneliness = max(0, resident.loneliness - minutes * 0.01)
        if world.hour < 5:
            for child in self.children:
                if world.minute - child.born > 120 * DAY:
                    continue
                for ident in child.parents:
                    if self.people[ident].household == child.household:
                        resident = world.residents[ident]
                        resident.fatigue = clip(resident.fatigue + minutes * 0.0005)
        for couple in self.couples.values():
            if couple.expecting is not None and world.minute >= couple.expecting:
                couple.expecting = None
                household = self.household_of(couple.a)
                child = self.add_child(household, [couple.a, couple.b], 0)
                for ident in child.parents:
                    resident = world.residents[ident]
                    resident.happiness = clip(resident.happiness + 0.2)
                world.note("family: baby", f"{child.first} was born", "family life", a=couple.a, b=couple.b)

    def apply_plans(self):
        world = self.world
        self.plan_day = world.plan_day
        day = max(0, world.plan_day or 0)
        community = world.groups.get("community", ())
        school = community[0].id if community else None

        def add(ident, new):
            resident = world.residents[ident]
            if not resident.plan or not free_for(resident.plan, new["start"], new["end"]):
                return False
            resident.plan = insert_slot(resident.plan, new)
            return True

        for household in self.households:
            if not household.members:
                continue
            pupils = [self.children[i].first for i in household.kids if 4 <= self.children[i].age <= 11]
            if pupils and school is not None:
                order = sorted(household.members, key=lambda ident: (ident + day) % 2)
                first = order[0]
                second = order[min(1, len(order) - 1)]
                names = " and ".join(pupils)
                morning = slot(8.25, 8.75, "socialise", place=school, note=f"school run with {names}")
                if not add(first, morning):
                    add(second, morning)
                add(second, slot(15.25, 15.75, "socialise", place=school, note=f"picking up {names}"))
            if len(household.members) > 1 or household.kids:
                note = "tea with the flatmates" if household.flatmates else "family tea"
                for ident in household.members:
                    add(ident, slot(18.5, 19.5, "home", place=household.home, note=note))

        base = floor(world.minute / DAY) * DAY
        for couple in self.couples.values():
            if (couple.a + couple.b + day) % 3 and couple.satisfaction > 0.5:
                continue
            place = world.residents[couple.a].preferred_food
            for ident, partner in ((couple.a, couple.b), (couple.b, couple.a)):
                note = f"date night with {self.people[partner].first}"
                if add(ident, slot(19.75, 21.25, "socialise", partner, place, note)):
                    world.minds[ident].commitments.append(
                        Commitment("meet", partner, base + 19.75 * 60, base + 21.25 * 60, place, world.minute)
                    )
