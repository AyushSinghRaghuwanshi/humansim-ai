"""Per-resident cognitive state for the round 8 society (simulation/social.py).

Every resident keeps their own copy of everything here. The policy network is shared, but what it
sees comes only from this resident's own perception, memories, beliefs and relationships: nobody
reads another resident's internal state directly. Beliefs about other people are formed from what
a resident saw or was told, so they can be incomplete, uncertain or out of date.

The belief model is a simplified, theory-of-mind-inspired mechanism: a few explicit guesses about
what someone else needs, knows and intends. It is not a model of human social cognition.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from math import exp

from simulation.morality import moral_profile

AMBITIONS = ("career", "friendship", "community", "discovery", "comfort")
UNWELL_DAYS = 0.5  # a belief that someone is unwell fades over about half a day
FRIEND = 0.3  # friendship above this counts as a friend in the social-network analysis


@dataclass(slots=True)
class Ties:
    """What one resident thinks of another (directional). Friendship, familiarity, trust and
    conflict live in simulation.residents.Relationship; these are the round 8 additions."""
    respect: float = 0.5
    gratitude: float = 0.0
    reliability: float = 0.5
    helped_me: float = 0.0  # health this person restored to me
    i_helped: float = 0.0
    shared: int = 0  # experiences together: meetups, gatherings, help
    promises_kept: int = 0
    promises_broken: int = 0
    apologies: int = 0


@dataclass(slots=True)
class Belief:
    """What one resident believes about another. Every field has a time: beliefs go stale."""
    unwell: float = 0.0
    unwell_at: float = -1e9
    unwell_source: int | None = None  # None: seen first-hand; else who told me
    x: float = 0.0
    z: float = 0.0
    seen_at: float = -1e9
    went_home: bool = False
    knows_closed: dict[int, float] = field(default_factory=dict)  # café node -> when I believe they learned
    usual_food: int | None = None  # where I believe they usually eat (known for friends)


@dataclass(slots=True)
class Commitment:
    kind: str  # "meet", "return item"
    to: int
    due: float  # absolute minute
    until: float
    place: int | None
    made_at: float
    state: str = "open"  # open, kept, cancelled, broken, settled (apologised for)
    attended: bool = False  # this resident turned up at the place


@dataclass(slots=True)
class Message:
    kind: str  # warn, ask help, offer help, invite, thank, commit, share, apologise
    sender: int
    receiver: int
    minute: float
    about: str
    effect: str  # what changed in the receiver


@dataclass(slots=True)
class Mind:
    profile: dict[str, float]
    ambition: str
    guilt: float = 0.0
    gratitude: float = 0.0
    satisfaction: float = 0.0
    disappointment: float = 0.0
    ill: bool = False
    ill_since: float = -1e9
    last_helped: float = -1e9
    snack: bool = False
    item: tuple | None = None  # found property being carried: (owner, kind, value, found_at)
    checking: int | None = None  # resident being checked on
    hosted_day: int = -1
    ties: dict[int, Ties] = field(default_factory=dict)
    beliefs: dict[int, Belief] = field(default_factory=dict)
    commitments: list[Commitment] = field(default_factory=list)
    messages: deque = field(default_factory=lambda: deque(maxlen=40))
    history: deque = field(default_factory=lambda: deque(maxlen=60))
    objectives: dict[str, float] = field(default_factory=dict)
    decisions: dict = field(default_factory=dict)  # (situation, person) -> (minute, chose to help)

    def tie(self, other: int) -> Ties:
        return self.ties.setdefault(other, Ties())

    def belief(self, other: int) -> Belief:
        return self.beliefs.setdefault(other, Belief())

    def believed_unwell(self, other: int, minute: float) -> float:
        b = self.beliefs.get(other)
        if b is None or b.unwell <= 0:
            return 0.0
        return b.unwell * exp(-max(0.0, minute - b.unwell_at) / (1440 * UNWELL_DAYS))

    def remember_episode(self, minute: float, text: str, **extra):
        self.history.appendleft({"minute": minute, "text": text, **extra})


def make_mind(traits, rand) -> Mind:
    profile = moral_profile(traits, rand)
    scores = {"career": traits[1] + profile["responsibility"], "friendship": traits[2] + profile["reciprocity"],
              "community": profile["community"] + profile["empathy"], "discovery": traits[0] + traits[7],
              "comfort": profile["self_interest"] + traits[4]}
    ambition = max(AMBITIONS, key=lambda a: (scores[a] + rand() * 0.3, a))
    return Mind(profile, ambition)
