"""Town events (section 23 of the brief) and the variations used for curriculum training.

Events act only through things residents already perceive, so a trained policy meets them
without new observation features or rewards (schema 3, reward revision 9 are unchanged):

- gathering: a community get-together at a park. Residents near the venue, and a couple of
  organisers, hear about it first-hand; others hear about it in conversation. Someone who knows
  and is free may add it to their day plan (plan: socialise, meeting place = the venue).
- illness: a resident is suddenly unwell. Nearby residents see someone needing help.
- shift: a resident's shift moves; their day plan is redrawn around it.

frontend/src/npc/townEvents.js has the same events for the game, plus rain (presentation and
rules only).
"""

from __future__ import annotations

from dataclasses import dataclass, field

from simulation.plans import procedural_plan, slot
from simulation.residents import Action, Resident, ResidentSimulation, clip, distance

KINDS = ("gathering", "illness", "shift")
HEAR_RADIUS = 30.0  # metres: hearing about a gathering first-hand
VENUE_RADIUS = 8.0  # metres: counts as being at the gathering
HELP_RADIUS = 3.0
GATHERING_MINUTES = 120
WALK_PER_MINUTE = 1.45  # metres per simulated minute (ResidentSimulation.walk)
UNWELL = 0.45
RECOVERED = 0.74


def free_for(plan: list[dict] | None, start: float, end: float) -> bool:
    """Free unless working then; anything else can be moved for a gathering."""
    return not any(s["activity"] == "work" and s["start"] < end and start < s["end"] for s in plan or ())


def insert_slot(plan: list[dict], new: dict) -> list[dict]:
    """Put new into the plan, trimming whatever overlaps it."""
    out = []
    for s in plan:
        if s["end"] <= new["start"] or s["start"] >= new["end"]:
            out.append(s)
            continue
        if s["start"] < new["start"]:
            out.append({**s, "end": new["start"]})
        if s["end"] > new["end"]:
            out.append({**s, "start": new["end"]})
    out.append(new)
    return sorted(out, key=lambda s: s["start"])


@dataclass
class Gathering:
    venue: int
    start: float  # absolute minutes
    end: float
    informed: dict[int, str] = field(default_factory=dict)  # resident -> "first-hand" or "told by N"
    joined: set[int] = field(default_factory=set)
    present: set[int] = field(default_factory=set)


@dataclass
class Illness:
    resident: int
    onset: float
    helped_at: float | None = None
    recovered_at: float | None = None


class TownEvents:
    def __init__(self, world: ResidentSimulation, kinds=KINDS, gap=(90.0, 150.0), first: float = 40.0):
        unknown = set(kinds) - set(KINDS)
        if unknown:
            raise ValueError(f"Unknown town events {sorted(unknown)}")
        self.world = world
        self.kinds = tuple(kinds)
        self.gap = gap
        self.due = world.minute + first
        self.turn = 0
        self.gatherings: list[Gathering] = []
        self.illnesses: list[Illness] = []
        self.shifts = 0
        self.log: list[dict] = []

    # ---- scheduling -------------------------------------------------------------------------
    def step(self):
        w = self.world
        if self.kinds and w.minute >= self.due:
            kind = self.kinds[self.turn % len(self.kinds)]
            self.turn += 1
            getattr(self, f"start_{kind}")()
            self.due = w.minute + self.gap[0] + w.rand() * (self.gap[1] - self.gap[0])
        for g in self.gatherings:
            self.update_gathering(g)
        for ill in self.illnesses:
            self.update_illness(ill)

    def note(self, kind: str, text: str, **extra):
        self.log.append({"minute": self.world.minute, "kind": kind, "text": text, **extra})

    # ---- gathering --------------------------------------------------------------------------
    def start_gathering(self):
        w = self.world
        if not w.plan_source:
            return
        venues = w.groups.get("park", []) + w.groups.get("community", [])
        if not venues:
            return
        start = w.minute + 90 + w.rand() * 60
        hour = start % 1440 / 60
        if hour < 8 or hour + GATHERING_MINUTES / 60 > 21.5:
            return  # nobody holds a gathering at night
        venue = venues[int(w.rand() * len(venues))]
        g = Gathering(venue.id, start, start + GATHERING_MINUTES)
        self.gatherings.append(g)
        n = len(w.residents)
        first = int(w.rand() * n)
        organisers = [w.residents[first], w.residents[(first + 1 + int(w.rand() * (n - 1))) % n]] if n > 1 else w.residents[:1]
        for r in w.residents:
            if r in organisers or distance(r, venue) <= HEAR_RADIUS:
                self.hear(g, r, "first-hand")
        name = w.places[venue.id].name if venue.id in w.places else "the park"
        self.note("gathering", f"Gathering at {name}", venue=venue.id, start=start, informed=len(g.informed))

    def hear(self, g: Gathering, r: Resident, how: str):
        if r.id in g.informed:
            return
        w = self.world
        g.informed[r.id] = how
        w.remember(r, "gathering", g.venue, w.nodes[g.venue], 1.0, source=None if how == "first-hand" else int(how.split()[-1]))
        # Leave early enough to walk there.
        walk = distance(r, w.nodes[g.venue]) * 1.3 / WALK_PER_MINUTE
        start_h = max(w.minute, g.start - walk) % 1440 / 60
        end_h = g.end % 1440 / 60
        keen = r.traits[2] + r.loneliness + 0.15 * r.traits[0]
        if end_h > start_h and keen > 0.7 and free_for(r.plan, start_h, end_h):
            r.plan = insert_slot(r.plan or [], slot(round(start_h, 3), round(end_h, 3), "socialise", None, g.venue, "community gathering"))
            g.joined.add(r.id)

    def update_gathering(self, g: Gathering):
        w = self.world
        if w.minute > g.end:
            return
        # News spreads between people talking to each other.
        for r in w.residents:
            if r.id not in g.informed or r.indoors or r.unavailable or r.action != Action.SOCIALISE:
                continue
            for other in w.area.near(r, 3):
                if other is not r and other.id not in g.informed:
                    self.hear(g, other, f"told by {r.id}")
        if w.minute >= g.start:
            venue = w.nodes[g.venue]
            for r in w.residents:
                if distance(r, venue) <= VENUE_RADIUS and not r.indoors:
                    g.present.add(r.id)

    # ---- illness ----------------------------------------------------------------------------
    def start_illness(self):
        w = self.world
        candidates = [r for r in w.residents if not r.indoors and not r.unavailable and r.health > RECOVERED
                      and all(i.resident != r.id or i.recovered_at is not None for i in self.illnesses)]
        if not candidates:
            return
        r = candidates[int(w.rand() * len(candidates))]
        r.health, r.fear, r.stress = UNWELL, clip(r.fear + 0.2), clip(r.stress + 0.3)
        self.illnesses.append(Illness(r.id, w.minute))
        self.note("illness", f"Resident {r.id} feels unwell", resident=r.id)

    def update_illness(self, ill: Illness):
        w = self.world
        if ill.recovered_at is not None:
            return
        r = w.residents[ill.resident]
        if ill.helped_at is None and any(o is not r and o.action == Action.HELP and distance(o, r) <= HELP_RADIUS
                                         for o in w.residents):
            ill.helped_at = w.minute
        if r.health >= RECOVERED:
            ill.recovered_at = w.minute

    # ---- moved shift ------------------------------------------------------------------------
    def start_shift(self):
        w = self.world
        if not w.plan_source:
            return
        r = w.residents[int(w.rand() * len(w.residents))]
        move = (0.5 + w.rand()) * (1 if w.rand() < 0.5 else -1)
        r.shift = min(11.0, max(6.5, r.shift + move))
        plan = procedural_plan(r, w.plan_rand, w.partner_for(r), r.preferred_park)
        r.plan = plan
        r.meetups_planned += sum(1 for s in plan if s["activity"] == "socialise" and s["with"] is not None)
        self.shifts += 1
        self.note("shift", f"Resident {r.id}'s shift moved by {move:+.1f} h", resident=r.id)

    # ---- results ----------------------------------------------------------------------------
    def metrics(self) -> dict[str, float]:
        """Episode-level event outcomes. NaN where no such event happened."""
        nan = float("nan")
        finished = [g for g in self.gatherings if g.end <= self.world.minute]
        informed = sum(len(g.informed) for g in finished)
        attended = sum(len(g.present & set(g.informed)) for g in finished)
        heard = sum(sum(1 for how in g.informed.values() if how != "first-hand") for g in finished)
        helped = [i.helped_at - i.onset for i in self.illnesses if i.helped_at is not None]
        return {
            "gatherings": len(finished),
            "gathering_attendance": attended / informed if informed else nan,
            "heard_in_conversation": heard / informed if informed else nan,
            "illnesses": len(self.illnesses),
            "helped_share": len(helped) / len(self.illnesses) if self.illnesses else nan,
            "minutes_to_help": sum(helped) / len(helped) if helped else nan,
            "shift_changes": self.shifts,
        }


@dataclass
class Variation:
    """Per-episode randomisation for curriculum and domain-randomised training."""

    plans: bool = True
    closures: bool = True
    events: tuple[str, ...] = ()
    random_needs: bool = False
    lonely: bool = False
    friendships: bool = False
    shift_jitter: float = 0.0


def apply_variation(world: ResidentSimulation, v: Variation, rng) -> None:
    """Called right after the world is built, before the first observation."""
    for r in world.residents:
        if v.random_needs:
            r.hunger, r.fatigue = float(rng.uniform(0, 0.85)), float(rng.uniform(0, 0.85))
            r.energy = float(clip(1 - r.fatigue + rng.normal(0, 0.1)))
        if v.lonely:
            r.loneliness = float(rng.uniform(0.3, 0.8))
        if v.shift_jitter:
            r.shift = float(min(11.0, max(6.5, r.shift + rng.uniform(-v.shift_jitter, v.shift_jitter))))
    if v.friendships and len(world.residents) > 1:
        for r in world.residents:
            for _ in range(int(rng.integers(0, 3))):
                other = world.residents[int(rng.integers(len(world.residents)))]
                if other is not r:
                    strength = float(rng.uniform(0.1, 0.4))
                    world.meet(r, other, strength)
                    world.meet(other, r, strength)
    if v.plans and (v.shift_jitter or v.friendships):
        for r in world.residents:
            r.meetups_planned = 0
        world.make_plans()  # redraw plans around the new shifts and friends
