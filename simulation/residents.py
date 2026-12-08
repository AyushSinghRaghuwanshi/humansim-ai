"""Python resident dynamics used by PettingZoo and scientific evaluation."""

from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass, field
from enum import IntEnum
from math import atan2, cos, exp, floor, hypot, pi, sin
from typing import Callable

from simulation.city.navgraph import NavGraph
from simulation.plans import ACTIVITY_ACTION, PLAN_ACTIVITIES, current, procedural_plan, reconcile
from simulation.city.schema import CityLayout, NavNode
from simulation.opening_hours import hours_by_node, is_open
from simulation.resident_perception import Neighbourhood, Point


class Action(IntEnum):
    CONTINUE = 0
    EAT = 1
    REST = 2
    WORK = 3
    GO_HOME = 4
    SOCIALISE = 5
    EXPLORE = 6
    HELP = 7
    SEEK_HELP = 8
    AVOID = 9
    INVESTIGATE = 10
    SHOP = 11
    EAT_ELSEWHERE = 12
    INFORM = 13


ACTIONS = tuple(action.name.replace("_", " ").capitalize() for action in Action)
FEATURES = (
    "openness", "conscientiousness", "extraversion", "agreeableness", "neuroticism", "courage", "empathy", "risk tolerance",
    "health", "hunger", "energy", "fatigue", "fear", "anger", "happiness", "sadness", "stress", "confidence", "trust", "loneliness",
    "nearby residents", "familiarity", "friendship", "need for help nearby", "recent danger memory", "recent social memory",
    "time sine", "time cosine", "work hours", "sleep hours",
    "food distance", "home distance", "work distance", "park distance", "shop distance", "local danger", "event distance",
    "at destination", "work progress", *(f"activity: {name}" for name in ACTIONS),
    # Schema 2. The first 51 features are schema 1 unchanged, so older actors still run on a prefix.
    "remembered closure: usual meal", "heard closure: usual meal", "open alternative distance",
    "nearby resident heading to a known closure",
    # Schema 3 appends the day plan: what it says now, and the planned companion and meeting place.
    *(f"plan: {activity}" for activity in PLAN_ACTIVITIES), "plan: companion nearby", "plan: meeting place distance",
)
DECISION_SECONDS = 4
SCHEMA_VERSION = 3
REWARD_REVISION = 9
# Revision 8: with the old weights, a day's work or company was worth less than the hunger and
# rest time it cost, so the rules scored higher by never working (+5.3) or never socialising (+4.3),
# and PPO learned to do neither. These scales make both worth doing for an average resident.
WORK_VALUE = 10.0
SOCIAL_VALUE = 8.0
MEAL_PRICE = 0.05  # revision 5: eating is no longer free
LOST_TIME = 0.1  # revision 5: a wasted trip costs time
PLAN_VALUE = 0.004  # revision 9, plans only: per minute spent doing what the plan says
MEETUP = 0.5  # revision 9, plans only: meeting the person the plan named
NOVELTY = 0.25  # revision 6, personal rewards only: a place not visited today, scaled by openness


def priorities(traits) -> dict[str, float]:
    """How much one resident values company, work and new places (revision 6).

    Personality is observed by the policy anyway. Weighting the rewards by it is what makes a shared
    policy treat an outgoing designer differently from a reserved accountant."""
    return {"social": 0.4 + 1.6 * traits[2], "work": 0.3 + 1.4 * traits[1], "novelty": traits[0]}
# Memories of a shut café fade faster than memories of danger: shops reopen.
MEMORY_DAYS = {"closed": 1 / 3, "closure report": 1 / 3}
KNOWN = 0.3
SEE_CLOSURE = 8
EATING = (Action.EAT, Action.EAT_ELSEWHERE)
MASK_32 = 0xFFFFFFFF


def schema():
    return {"version": SCHEMA_VERSION, "reward_revision": REWARD_REVISION, "actions": list(ACTIONS), "features": list(FEATURES)}


def seeded_random(seed: int) -> Callable[[], float]:
    """Match the unsigned 32-bit generator used by the browser."""
    state = seed & MASK_32

    def sample() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & MASK_32
        value = ((state ^ (state >> 15)) * (state | 1)) & MASK_32
        value ^= (value + (((value ^ (value >> 7)) * (value | 61)) & MASK_32)) & MASK_32
        return (value ^ (value >> 14)) / (MASK_32 + 1)

    return sample


def clip(value: float) -> float:
    return max(0.0, min(1.0, value))


def distance(a: Point, b: Point) -> float:
    return hypot(a.x - b.x, a.z - b.z)


@dataclass(slots=True)
class Memory:
    kind: str
    who: str | int
    x: float
    z: float
    importance: float
    at: float
    source: int | None = None


@dataclass(slots=True)
class Relationship:
    familiarity: float = 0.0
    friendship: float = 0.0
    trust: float = 0.5
    conflict: float = 0.0
    encounters: int = 0
    at: float = 0.0


@dataclass(slots=True)
class Event:
    id: str
    x: float
    z: float
    intensity: float
    expires: float


@dataclass(slots=True)
class Resident:
    id: int
    x: float
    z: float
    heading: float
    home: int
    work: int
    age: int
    shift: float
    sleep: float
    traits: tuple[float, ...]
    preferred_food: int
    preferred_park: int
    health: float
    hunger: float
    energy: float
    fatigue: float
    loneliness: float
    goal: int
    activity_since: float
    action: Action = Action.GO_HOME
    reached: bool = True
    indoors: bool = False
    unavailable: bool = False
    fear: float = 0.0
    anger: float = 0.0
    happiness: float = 0.55
    sadness: float = 0.1
    stress: float = 0.12
    confidence: float = 0.6
    trust: float = 0.5
    work_done: float = 0.0
    reward: float = 0.0
    goals: int = 0
    assists: float = 0.0
    social: float = 0.0
    metres: float = 0.0
    meals: int = 0
    wasted_trips: int = 0
    informs: int = 0
    useful_informs: int = 0
    novel_places: int = 0
    plan: list[dict] | None = None
    plan_minutes: float = 0.0  # minutes doing what the plan said
    planned_minutes: float = 0.0  # minutes the plan had something to say
    meetups: int = 0
    meetups_planned: int = 0
    met_slots: set = field(default_factory=set)
    route: deque[int] = field(default_factory=deque)
    memories: list[Memory] = field(default_factory=list)
    relationships: dict[int, Relationship] = field(default_factory=dict)

    @property
    def need(self) -> float:
        return ((1 - self.health) * 1.6 + self.hunger * 0.8 + (1 - self.energy) * 0.65
                + self.fatigue * 0.6 + self.loneliness * 0.45)


@dataclass(slots=True)
class Perception:
    nearby: list[Resident]
    event: Event | None
    friend: Resident | None
    needs_help: Resident | None
    food: NavNode | None
    alternative: NavNode | None
    informee: Resident | None
    park: NavNode | None
    shop: NavNode | None
    home: NavNode
    work: NavNode


@dataclass(slots=True)
class Observation:
    features: list[float]
    senses: Perception


class ResidentSimulation:
    enforce_business_hours = False
    def __init__(self, layout: CityLayout, nav: NavGraph, count: int, seed: int, start_minute=360.0,
                 closures: bool = True, personal_rewards: bool = False, plans: str | None = None):
        """plans: None (no plans), "procedural", or "external" (set with set_plans, e.g. from an LLM)."""
        self.plan_source = plans
        self.plan_day: int | None = None
        self.closures = closures
        self.personal_rewards = personal_rewards
        self.closed: dict[int, float] = {}
        self.opening_hours = hours_by_node(layout)
        self.closure_due = start_minute
        self.nodes = {node.id: node for node in layout.nav_nodes}
        self.nav = nav
        self.minute = start_minute
        self.event_due = start_minute + 75
        self.rand = seeded_random(seed)
        self.events: list[Event] = []
        self.places = {place.node: place for place in layout.destinations}
        self.groups: dict[str, list[NavNode]] = defaultdict(list)
        for place in layout.destinations:
            self.groups[place.kind].append(self.nodes[place.node])
        self.area = Neighbourhood[Resident](layout)
        self.residents = [self.make_resident(seed, i) for i in range(count)]
        self.plan_rand = seeded_random(seed * 31 + 7)
        if plans == "procedural":
            self.make_plans()

    # ---- Day plans (schema 3) --------------------------------------------------------------
    def planning_day(self) -> int:
        return floor((self.minute - 360) / 1440)

    def partner_for(self, r: Resident) -> int | None:
        """Who a resident would invite: their closest friend, else a neighbour."""
        if r.relationships:
            return max(r.relationships.items(), key=lambda kv: (kv[1].friendship, -kv[0]))[0]
        others = [o for o in self.residents if o is not r]
        others.sort(key=lambda o: (distance(self.nodes[r.home], self.nodes[o.home]), o.id))
        return others[int(self.plan_rand() * min(3, len(others)))].id if others else None

    def make_plans(self):
        plans = {r.id: procedural_plan(r, self.plan_rand, self.partner_for(r), r.preferred_park) for r in self.residents}
        self.set_plans(plans)

    def set_plans(self, plans: dict[int, list[dict]]):
        reconcile(plans)
        for r in self.residents:
            r.plan = plans.get(r.id)
            r.met_slots = set()
            r.meetups_planned += sum(1 for s in r.plan or () if s["activity"] == "socialise" and s["with"] is not None)
        self.plan_day = self.planning_day()

    def plan_slot(self, r: Resident) -> dict | None:
        return current(r.plan, self.hour) if self.plan_source else None

    def plan_action(self, r: Resident, slot: dict | None) -> Action | None:
        return Action(ACTIVITY_ACTION[slot["activity"]]) if slot else None

    def follows_plan(self, r: Resident, active: Action, slot: dict) -> bool:
        wanted = self.plan_action(r, slot)
        if wanted == Action.EAT:
            return active in EATING
        if wanted == Action.WORK:
            return active == Action.WORK and r.shift <= self.hour < r.shift + 8
        return active == wanted

    @property
    def hour(self) -> float:
        return self.minute % 1440 / 60

    def make_resident(self, seed: int, ident: int) -> Resident:
        rand = seeded_random((seed + 11) * 65537 + ident)
        homes = self.groups["home"]
        home = homes[int(rand() * len(homes))]

        def preferred(kind) -> int:
            nearby = sorted(self.groups.get(kind, homes), key=lambda node: distance(home, node))[:4]
            return nearby[int(rand() * len(nearby))].id

        traits = tuple(0.15 + 0.7 * rand() for _ in range(8))
        shift = 7.5 + rand() * 2
        work = preferred("work")
        return Resident(
            ident, home.x, home.z, rand() * 2 * pi, home.id, work, 19 + int(rand() * 53),
            shift, 21.5 + rand() * 2.5, traits, preferred("food"), preferred("park"),
            0.85 + rand() * 0.15, rand() * 0.55, 0.45 + rand() * 0.55, rand() * 0.55,
            rand() * 0.4, home.id, self.minute,
        )

    def memory_weight(self, memory: Memory) -> float:
        days = MEMORY_DAYS.get(memory.kind, 1.0)
        return memory.importance * exp(-max(0.0, self.minute - memory.at) / (1440 * days))

    def knows_closed(self, r: Resident, node: int | None, kinds=("closed", "closure report")) -> float:
        if node is None:
            return 0.0
        return max((self.memory_weight(m) for m in r.memories if m.kind in kinds and m.who == node), default=0.0)

    def schedule_closures(self):
        """Service disruptions: any café may shut for several hours (uniformly, so avoiding
        one's usual café is not a memory-free shortcut)."""
        self.closed = {node: until for node, until in self.closed.items() if until > self.minute}
        if not self.closures or self.minute < self.closure_due or not self.residents:
            return
        foods = self.groups["food"]
        self.closed[foods[int(self.rand() * len(foods))].id] = self.minute + 360 + self.rand() * 240
        self.closure_due = self.minute + 60 + self.rand() * 30

    def notice_closures(self, r: Resident):
        """Closures are only seen at the door. Seeing a café open corrects stale or wrong reports."""
        relevant = set(self.closed) | {m.who for m in r.memories if m.kind in ("closed", "closure report")}
        for node in relevant:
            food = self.nodes[node]
            if distance(r, food) > SEE_CLOSURE:
                continue
            reports = [m for m in r.memories if m.kind == "closure report" and m.who == food.id]
            shut = food.id in self.closed
            for report in reports:
                edge = r.relationships.get(report.source) if report.source is not None else None
                if edge is not None:
                    edge.trust = clip(edge.trust + (0.05 if shut else -0.08))
            if shut:
                self.remember(r, "closed", food.id, food, 1.0)
            else:
                r.memories = [m for m in r.memories if not (m.who == food.id and m.kind in ("closed", "closure report"))]

    def share_closure(self, speaker: Resident, listener: Resident, deliberate: bool = False) -> bool:
        """Pass on the most relevant closure the speaker knows, tagged with its source."""
        edge = listener.relationships.get(speaker.id)
        trust = edge.trust if edge else 0.5
        if not deliberate and trust < 0.55:
            return False
        known = sorted((m for m in speaker.memories if m.kind in ("closed", "closure report")
                        and self.memory_weight(m) >= KNOWN), key=lambda m: (m.who != listener.goal, -self.memory_weight(m)))
        for memory in known:
            if self.knows_closed(listener, memory.who) >= KNOWN:
                continue
            self.remember(listener, "closure report", memory.who, memory,
                          self.memory_weight(memory) * (0.6 + 0.4 * trust), source=speaker.id)
            return True
        return False

    def remember(self, resident: Resident, kind: str, who: str | int, place: Point, importance: float,
                 source: int | None = None):
        for index, memory in enumerate(resident.memories):
            if memory.kind == kind and memory.who == who and distance(memory, place) < 8:
                resident.memories.pop(index)
                break
        resident.memories.insert(0, Memory(kind, who, place.x, place.z, importance, self.minute, source))
        if len(resident.memories) > 20:
            resident.memories.sort(key=self.memory_weight, reverse=True)
            del resident.memories[20:]
            resident.memories.sort(key=lambda memory: memory.at, reverse=True)

    def meet(self, resident: Resident, other: Resident, change: float):
        if other.id not in resident.relationships and len(resident.relationships) >= 16:
            oldest = min(resident.relationships, key=lambda ident: resident.relationships[ident].at)
            del resident.relationships[oldest]
        edge = resident.relationships.setdefault(other.id, Relationship())
        if self.minute - edge.at >= 5 or edge.encounters == 0:
            edge.encounters += 1
        edge.familiarity = clip(edge.familiarity + abs(change))
        edge.friendship = clip(edge.friendship + change * 0.8)
        edge.trust = clip(edge.trust + change)
        edge.conflict = clip(edge.conflict - change * 0.6)
        edge.at = self.minute
        self.remember(resident, "met", other.id, other, 0.62)

    def share_warning(self, speaker: Resident, listener: Resident):
        edge = listener.relationships.get(speaker.id)
        if edge is None or edge.trust < 0.55:
            return
        firsthand = next((memory for memory in speaker.memories if memory.kind == "danger"
                          and self.minute - memory.at <= 60 and self.memory_weight(memory) >= 0.45), None)
        if firsthand is None or any(memory.who == firsthand.who and memory.kind in ("danger", "warning")
                                    and self.minute - memory.at <= 120 for memory in listener.memories):
            return
        self.remember(listener, "warning", firsthand.who, firsthand,
                      self.memory_weight(firsthand) * edge.trust * 0.8, source=speaker.id)

    def add_event(self, x: float, z: float, intensity: float):
        self.events.append(Event(f"disturbance:{floor(x + .5)}:{floor(z + .5)}", x, z, intensity, self.minute + 26))
        if len(self.events) > 24:
            self.events.pop(0)

    def refresh_neighbours(self):
        self.area.rebuild(r for r in self.residents if not r.indoors and not r.unavailable)

    def nearest(self, resident: Resident, *kinds: str) -> NavNode | None:
        return min((node for kind in kinds for node in self.groups[kind]),
                   key=lambda node: distance(resident, node), default=None)

    def scheduled_open(self, node: int) -> bool:
        return is_open(self.opening_hours.get(node), self.minute)

    def perceive(self, r: Resident) -> Perception:
        nearby = [other for other in self.area.near(r, 20) if other is not r and self.area.can_see(r, other)]
        nearby.sort(key=lambda other: (distance(r, other), other.id))
        event = min((event for event in self.events if distance(r, event) <= 9
                     or (distance(r, event) < 20 and self.area.can_see(r, event))),
                    key=lambda event: distance(r, event), default=None)

        friend = None
        for other in nearby:
            edge = r.relationships.get(other.id)
            best = r.relationships.get(friend.id) if friend else None
            if (edge.friendship if edge else 0) > (best.friendship if best else -1):
                friend = other
        needs_help = next((other for other in nearby if other.health < 0.74 or other.action == Action.SEEK_HELP), None)
        food, park = self.nodes[r.preferred_food], self.nodes[r.preferred_park]
        danger = any(distance(food, e) < 11 and (e is event or any(
            m.kind == "danger" and distance(m, e) < 10 and self.memory_weight(m) > 0.15 for m in r.memories))
            for e in self.events)
        meal = food if r.hunger < 0.66 and distance(r, food) < 65 and not danger else self.nearest(r, "food")
        known_closed = {m.who for m in r.memories if m.kind in ("closed", "closure report")
                        and self.memory_weight(m) >= KNOWN}

        def warns_about(node: NavNode) -> bool:
            return any(m.kind == "warning" and self.minute - m.at <= 120
                       and self.memory_weight(m) > 0.24 and distance(m, node) < 9 for m in r.memories)

        if meal is not None and warns_about(meal):
            meal = min((node for node in self.groups["food"] if not warns_about(node)),
                       key=lambda node: distance(r, node), default=meal)
        alternative = min((node for node in self.groups["food"] if node is not meal and node.id not in known_closed and self.scheduled_open(node.id)),
                          key=lambda node: distance(r, node), default=None)
        # Someone visibly walking to a café this resident knows is shut.
        informee = next((other for other in nearby if other.action in EATING and not other.reached
                         and other.goal in known_closed), None)
        shop = min((node for node in self.groups["shop"] if self.scheduled_open(node.id)),
                   key=lambda node: distance(r, node), default=None)
        return Perception(nearby, event, friend, needs_help, meal, alternative, informee,
                          park if distance(r, park) < 95 else self.nearest(r, "park", "rest"),
                          shop, self.nodes[r.home], self.nodes[r.work])

    def observe(self) -> list[Observation]:
        self.refresh_neighbours()
        hour = self.hour
        clock = hour / 24 * 2 * pi
        rows = []
        for r in self.residents:
            s = self.perceive(r)

            def dist(place: Point | None) -> float:
                return clip(distance(r, place) / 160) if place else 1.0

            def memory(*kinds: str) -> float:
                return max((self.memory_weight(m) for m in r.memories if m.kind in kinds), default=0.0)

            edge = r.relationships.get(s.friend.id) if s.friend else None
            features = [
                *r.traits, r.health, r.hunger, r.energy, r.fatigue, r.fear, r.anger, r.happiness, r.sadness,
                r.stress, r.confidence, r.trust, r.loneliness, clip(len(s.nearby) / 6),
                edge.familiarity if edge else 0.0, edge.friendship if edge else 0.0, float(s.needs_help is not None),
                memory("danger", "harm", "warning"), memory("met", "greet"), (1 + sin(clock)) / 2, (1 + cos(clock)) / 2,
                float(r.shift <= hour < r.shift + 8), float(hour >= r.sleep or hour < 5.5),
                dist(s.food), dist(s.home), dist(s.work), dist(s.park), dist(s.shop),
                s.event.intensity if s.event else 0.0, dist(s.event), float(r.reached), r.work_done,
                *(float(r.action == a) for a in Action),
                self.knows_closed(r, s.food.id if s.food else None, ("closed",)),
                self.knows_closed(r, s.food.id if s.food else None, ("closure report",)),
                dist(s.alternative), float(s.informee is not None),
                *self.plan_features(r, s, dist),
            ]
            rows.append(Observation(features, s))
        return rows

    def plan_features(self, r: Resident, s: Perception, dist) -> list[float]:
        slot = self.plan_slot(r)
        onehot = [float(slot is not None and slot["activity"] == a) for a in PLAN_ACTIVITIES]
        companion = float(bool(slot and slot["with"] is not None and any(o.id == slot["with"] for o in s.nearby)))
        place = dist(self.nodes[slot["place"]]) if slot and slot["place"] is not None else 1.0
        return [*onehot, companion, place]

    def rule(self, r: Resident, row: Observation, memory: bool = True, plan: bool = True) -> Action:
        """Hand-written controller. With memory=False it ignores what it knows about closures;
        with plan=False it ignores the day plan."""
        danger = row.senses.event.intensity if row.senses.event else 0
        if danger > 0.4 and r.fear + 0.38 * (1 - r.traits[5]) + 0.3 * row.features[24] > 0.48:
            return Action.AVOID
        if r.hunger > 0.45:
            known = max(row.features[53], row.features[54]) >= KNOWN
            return Action.EAT_ELSEWHERE if memory and known and row.senses.alternative else Action.EAT
        if r.fatigue > 0.62 or r.energy < 0.34:
            return Action.REST
        if r.health < 0.52:
            return Action.SEEK_HELP if row.senses.nearby else Action.REST
        if self.hour >= r.sleep or self.hour < 5.5:
            return Action.GO_HOME
        if row.senses.needs_help and r.traits[6] > 0.5:
            return Action.HELP
        if memory and row.senses.informee and r.traits[6] > 0.45:
            return Action.INFORM
        slot = self.plan_slot(r) if plan else None
        if slot is not None:
            wanted = self.plan_action(r, slot)
            in_shift = r.shift <= self.hour < r.shift + 8 and r.work_done < 0.93
            sensible = {Action.WORK: in_shift, Action.EAT: r.hunger > 0.15, Action.REST: r.fatigue > 0.15 or r.energy < 0.85}
            if sensible.get(wanted, True):
                if wanted == Action.EAT and memory and max(row.features[53], row.features[54]) >= KNOWN and row.senses.alternative:
                    return Action.EAT_ELSEWHERE
                return wanted
        if r.shift <= self.hour < r.shift + 8 and r.work_done < 0.93:
            return Action.WORK
        if r.loneliness > 0.45 - r.traits[2] * 0.15:
            return Action.SOCIALISE
        if danger > 0.4 and r.traits[0] + r.traits[7] > 1.15:
            return Action.INVESTIGATE
        if not r.reached:
            return Action.CONTINUE
        return Action.SHOP if r.hunger > 0.24 else Action.EXPLORE

    def target(self, r: Resident, action: Action, s: Perception) -> int | None:
        def approach(other: Resident) -> int:
            location = r if distance(r, other) < 3 else other
            return self.nav.nearest_node(location.x, location.z)

        match action:
            case Action.EAT:
                return s.food.id if s.food else None
            case Action.EAT_ELSEWHERE:
                return s.alternative.id if s.alternative else None
            case Action.INFORM:
                return approach(s.informee) if s.informee else None
            case Action.REST:
                public = self.nearest(r, "park", "rest", "community")
                rest = public if public and distance(r, public) < distance(r, s.home) else s.home
                return rest.id if distance(r, rest) < 38 else self.nav.nearest_node(r.x, r.z)
            case Action.WORK:
                return r.work
            case Action.GO_HOME:
                return r.home
            case Action.SOCIALISE:
                slot = self.plan_slot(r)
                if slot and slot["activity"] == "socialise" and slot["place"] is not None:
                    partner = next((o for o in s.nearby if o.id == slot["with"]), None)
                    return approach(partner) if partner and distance(r, partner) < 8 else slot["place"]
                return approach(s.friend) if s.friend else (s.park.id if s.park else None)
            case Action.EXPLORE:
                return s.park.id if s.park else None
            case Action.HELP:
                return approach(s.needs_help) if s.needs_help else r.goal
            case Action.SEEK_HELP:
                helper = next((other for other in s.nearby if other.traits[6] > 0.42), None)
                shelter = self.nearest(r, "community", "police") if helper is None else None
                return approach(helper) if helper else (shelter.id if shelter else None)
            case Action.INVESTIGATE:
                return self.nav.nearest_node(s.event.x, s.event.z) if s.event else r.goal
            case Action.SHOP:
                return s.shop.id if s.shop else None
            case Action.AVOID if s.event:
                current = self.nav.nearest_node(r.x, r.z)
                safest = max((current, *self.nav.graph.neighbors(current)),
                             key=lambda node_id: distance(self.nodes[node_id], s.event))
                return r.home if safest == current and distance(r, s.event) > 10 else safest
        return None

    def assign(self, r: Resident, action: Action, s: Perception):
        if r.unavailable or action == Action.CONTINUE:
            return
        # Plans are commitments, broken by an observed hazard or by learning the destination is shut.
        if action != Action.AVOID and not (r.action in EATING and
                                           (self.knows_closed(r, r.goal) >= KNOWN or not self.scheduled_open(r.goal))):
            if r.action in EATING and (not r.reached or r.hunger > 0.22):
                return
            if r.action == Action.REST and (not r.reached or r.fatigue > 0.33 or r.energy < 0.58):
                return
            if not r.reached and self.minute - r.activity_since < 24:
                return
            # Revision 7: work and company are commitments too. Once at work in their shift, a
            # resident stays until the job is done unless they get very hungry or tired. A chat
            # lasts a while. The policy picks the activity; this layer carries it out.
            urgent = r.hunger > 0.7 or r.fatigue > 0.8 or r.health < 0.5
            if (r.action == Action.WORK and r.reached and not urgent and r.work_done < 1
                    and r.shift <= self.hour < r.shift + 8):
                return
            if (r.action == Action.SOCIALISE and r.reached and not urgent and r.loneliness > 0.05
                    and self.minute - r.activity_since < 30):
                return
        target = self.target(r, action, s)
        if target is None or (target == r.goal and action == r.action):
            return
        if not r.reached and r.goal != target:
            r.reward -= 0.015
        r.action, r.goal = action, target
        r.reached = distance(r, self.nodes[target]) <= 1
        r.indoors = False
        r.activity_since = self.minute
        r.route = deque() if r.reached else deque(self.nav.shortest_path(self.nav.nearest_node(r.x, r.z), target))

    def walk(self, r: Resident, seconds: float):
        if r.unavailable or r.reached:
            return
        budget = 1.45 * seconds
        while r.route and budget > 0:
            target = self.nodes[r.route[0]]
            length = distance(r, target)
            if length < 1e-8:
                r.route.popleft()
                continue
            step = min(length, budget)
            r.heading = atan2(target.x - r.x, target.z - r.z)
            r.x += (target.x - r.x) * (step / length)
            r.z += (target.z - r.z) * (step / length)
            r.metres += step
            budget -= step
            if step == length:
                r.route.popleft()

    def activity_effects(self, r: Resident, seconds: float, minutes: float):
        before = r.need
        self.walk(r, seconds)
        at_goal = distance(r, self.nodes[r.goal]) <= 1
        shut = r.goal in self.closed or not self.scheduled_open(r.goal)
        if at_goal and not r.reached and not r.unavailable:
            if r.action in EATING and shut:
                # Appraisal: a wasted trip annoys impatient, disagreeable residents more.
                r.wasted_trips += 1
                r.reward -= LOST_TIME
                r.anger = clip(r.anger + 0.12 * (1.2 - r.traits[3]))
                r.stress = clip(r.stress + 0.06 + 0.06 * r.traits[4])
            else:
                r.goals += 1
                if r.action in EATING:
                    r.meals += 1
                    r.reward -= MEAL_PRICE
                # Only places they chose to go, and only the first visit in a day, so pacing between
                # two spots earns nothing.
                new_today = not any(m.kind == "visited" and m.who == r.goal and self.minute - m.at < 1440
                                    for m in r.memories)
                if new_today and r.goal != r.home and r.action in (Action.EXPLORE, Action.SHOP, Action.SOCIALISE, *EATING):
                    r.novel_places += 1
                    if self.personal_rewards:
                        r.reward += NOVELTY * priorities(r.traits)["novelty"]
                self.remember(r, "visited", r.goal, r, 0.26)
        if not r.unavailable:
            self.notice_closures(r)
        r.reached = at_goal
        active = r.action if at_goal and not r.unavailable else Action.CONTINUE
        if (active in EATING and shut) or (active == Action.SHOP and not self.scheduled_open(r.goal)):
            active = Action.CONTINUE
        if self.enforce_business_hours and shut and active in (Action.SHOP, Action.WORK):
            active = Action.CONTINUE
        sleeping = active == Action.GO_HOME and (self.hour >= r.sleep or self.hour < 5.5)
        resting = active in (Action.REST, Action.GO_HOME)
        eating = active in (*EATING, Action.SHOP)
        place = self.places.get(r.goal)
        r.indoors = bool(place and place.building and (resting or eating or active == Action.WORK)
                         and (not self.enforce_business_hours or not shut))
        food_rate = (-0.035 if active in EATING else -0.015) if eating else 0.00155
        r.hunger = clip(r.hunger + minutes * food_rate)
        quality = 0.65 if not place and active == Action.REST else 1.0
        r.energy = clip(r.energy + minutes * ((0.023 if sleeping else 0.013) * quality if resting else -0.00115))
        r.fatigue = clip(r.fatigue + minutes * (-0.019 * quality if resting else 0.00135))
        health_rate = -0.002 if r.hunger > 0.88 or r.fatigue > 0.94 else (0.0032 if resting else 0.00055)
        r.health = clip(r.health + minutes * health_rate)
        r.loneliness = clip(r.loneliness + minutes * (0.0007 + r.traits[2] * 0.00055))
        slot = self.plan_slot(r)
        if slot is not None and not r.unavailable:
            r.planned_minutes += minutes
            # Heading to the planned activity counts: the walk is part of doing it.
            if self.follows_plan(r, r.action, slot):
                r.plan_minutes += minutes
                r.reward += PLAN_VALUE * minutes
        if active == Action.WORK and r.shift <= self.hour < r.shift + 8:
            progress = min(1 - r.work_done, minutes / 130)
            r.work_done += progress
            r.reward += progress * WORK_VALUE * (priorities(r.traits)["work"] if self.personal_rewards else 1.0)

        threat = next((event for event in self.events if distance(r, event) < 17 and (
            distance(r, event) <= 9 or self.area.can_see(r, event))), None)
        intensity = threat.intensity * max(0, 1 - distance(r, threat) / 18) if threat else 0
        r.fear = clip(r.fear + minutes * (intensity * (1 - r.traits[5]) * 0.025 - 0.007))
        r.anger = clip(r.anger - minutes * 0.003)
        if threat:
            self.remember(r, "danger", threat.id, threat, threat.intensity)
        r.stress = clip(r.stress + minutes * (intensity * 0.022 + (r.hunger + r.fatigue - 0.72) * 0.004 - 0.002))
        r.happiness = clip(1 - (r.hunger * 0.25 + r.fatigue * 0.21 + r.loneliness * 0.3 + r.stress * 0.25))
        r.sadness = clip(r.loneliness * 0.62 + (1 - r.health) * 0.25)
        r.confidence = clip(0.45 + r.traits[5] * 0.33 + r.work_done * 0.13 - r.fear * 0.4)
        burden = (0.045 * r.hunger ** 2 + 0.024 * r.fatigue ** 2 + 0.015 * (1 - r.energy) ** 2
                  + 0.045 * (1 - r.health) ** 2 + 0.009 * r.loneliness ** 2)
        r.reward += (before - r.need) * 1.8 - minutes * (burden + intensity * 0.014 + (0 if at_goal else 0.0012))

    def interact(self, minutes: float):
        self.refresh_neighbours()
        for r in self.residents:
            if r.indoors or r.unavailable or r.action not in (Action.SOCIALISE, Action.HELP, Action.INFORM):
                continue
            nearby = (other for other in self.area.near(r, 3) if other is not r and self.area.clear(r, other))
            if r.action == Action.INFORM:
                other = next((other for other in nearby if self.knows_closed(r, other.goal) >= KNOWN
                              and self.knows_closed(other, other.goal) < KNOWN), None)
                if other is None:
                    continue
                heading_there = other.action in EATING and not other.reached
                self.share_closure(r, other, deliberate=True)
                r.informs += 1
                r.useful_informs += heading_there
                r.action, r.reached = Action.CONTINUE, True
                for source, target in ((r, other), (other, r)):
                    self.meet(source, target, 0.04)
                continue
            if r.action == Action.HELP:
                other = next((other for other in nearby if other.health < 0.74
                              or (other.action == Action.SEEK_HELP and other.health < 0.91)), None)
                if other is None:
                    continue
                help_given = min(0.95 - other.health, minutes * 0.018)
                if help_given <= 0:
                    continue
                other.health += help_given
                r.reward += help_given * (1.2 + r.traits[6])
                other.reward += help_given * 1.6
                r.assists += help_given
            else:
                other = next((other for other in nearby if other.action == Action.SOCIALISE and other.id > r.id), None)
                if other is None:
                    continue
                for a, b in ((r, other), (other, r)):
                    slot = self.plan_slot(a)
                    if slot and slot["with"] == b.id and slot["start"] not in a.met_slots:
                        a.met_slots.add(slot["start"])
                        a.meetups += 1
                        a.reward += MEETUP
                for participant in (r, other):
                    gain = min(participant.loneliness, minutes * 0.026)
                    participant.loneliness -= gain
                    participant.reward += gain * SOCIAL_VALUE * (priorities(participant.traits)["social"] if self.personal_rewards else 1.0)
                    participant.social += gain
            for source, target in ((r, other), (other, r)):
                self.meet(source, target, min(0.08, minutes * 0.009))
                source.trust = clip(source.trust + minutes * 0.001)
            if r.action == Action.SOCIALISE:
                self.share_warning(r, other)
                self.share_warning(other, r)
                self.share_closure(r, other)
                self.share_closure(other, r)

    def step(self, actions: list[Action], rows: list[Observation]) -> list[Observation]:
        if self.plan_source == "procedural" and self.planning_day() != self.plan_day:
            self.make_plans()
        for resident, action, row in zip(self.residents, actions, rows, strict=True):
            self.assign(resident, action, row.senses)
        seconds = DECISION_SECONDS
        previous_day = floor(self.minute / 1440)
        self.minute += seconds
        self.events = [event for event in self.events if event.expires > self.minute]
        self.schedule_closures()
        if self.minute >= self.event_due and self.residents:
            nearby = self.residents[int(self.rand() * len(self.residents))]
            self.add_event(nearby.x + 4, nearby.z, 0.45 + self.rand() * 0.45)
            self.event_due = self.minute + 65 + self.rand() * 35
        for resident in self.residents:
            if floor(self.minute / 1440) > previous_day:
                resident.work_done = 0
            self.activity_effects(resident, seconds, seconds)
        self.interact(seconds)
        return self.observe()

    def metrics(self) -> list[dict[str, float]]:
        fields = ("health", "hunger", "energy", "fatigue", "loneliness", "goals", "assists", "social", "metres", "reward",
                  "meals", "wasted_trips", "informs", "useful_informs", "novel_places", "meetups", "meetups_planned")
        return [{**{field: getattr(r, field) for field in fields}, "workDone": r.work_done,
                 "plan_adherence": r.plan_minutes / r.planned_minutes if r.planned_minutes else 0.0} for r in self.residents]
