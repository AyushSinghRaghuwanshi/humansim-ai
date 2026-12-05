"""Computational moral preferences and appraisal for residents (round 8).

This is a small, hand-designed utility model, not a claim about how people reason. Each resident
weighs ten considerations differently, derived from their personality plus a seeded individual
offset. A choice between options is a softmax over weighted considerations, so residents with
similar weights usually, but not always, choose alike, and nobody automatically takes the most
altruistic option. After acting, a resident appraises the outcome against their own weights,
which produces simulated guilt, satisfaction, disappointment or gratitude.

Universal simulation constraints (no physical harm, no theft from a person, no false reports) are
separate: they are enforced by the simulator and are never options, whatever someone's weights.

frontend/src/npc/morality.js mirrors this file; tests/fixtures/morality_fixture.json checks they agree.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import exp
from typing import Callable

VALUES = ("harm", "fairness", "honesty", "empathy", "reciprocity", "responsibility",
          "self_interest", "community", "promises", "reputation")

# Things no resident can choose, whatever their preferences. The simulator enforces them.
CONSTRAINTS = (
    "no physical harm to another resident",
    "no taking property from a person",
    "messages only carry what the speaker actually remembers or believes",
)

# traits: openness, conscientiousness, extraversion, agreeableness, neuroticism, courage, empathy, risk tolerance
_BASE = {
    "harm": (0.30, {3: 0.35, 6: 0.25}),
    "fairness": (0.25, {3: 0.40, 1: 0.20}),
    "honesty": (0.25, {1: 0.45, 3: 0.15}),
    "empathy": (0.15, {6: 0.70}),
    "reciprocity": (0.25, {3: 0.30, 2: 0.25}),
    "responsibility": (0.20, {1: 0.60}),
    "self_interest": (0.25, {4: 0.35, 3: -0.30, 7: 0.20}),
    "community": (0.15, {2: 0.35, 3: 0.30}),
    "promises": (0.25, {1: 0.50}),
    "reputation": (0.15, {4: 0.35, 2: 0.30}),
}
SPREAD = 0.15  # individual offset, so two people with the same traits still differ
TEMPERATURE = 0.12  # lower: more consistent choices


def clip(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def moral_profile(traits: tuple[float, ...], rand: Callable[[], float]) -> dict[str, float]:
    """Weights in [0.05, 1] for each consideration. Draws exactly len(VALUES) numbers from rand."""
    out = {}
    for value in VALUES:
        base, terms = _BASE[value]
        weight = base + sum(coef * traits[i] for i, coef in terms.items())
        out[value] = round(clip(weight + (rand() * 2 - 1) * SPREAD, 0.05, 1.0), 4)
    return out


@dataclass(frozen=True, slots=True)
class Option:
    """One thing a resident could do, scored on each consideration in [-1, 1]."""
    name: str
    effects: dict[str, float]


def utility(profile: dict[str, float], option: Option) -> float:
    return sum(profile[v] * option.effects.get(v, 0.0) for v in VALUES)


def choose(profile: dict[str, float], options: list[Option], rand: Callable[[], float],
           temperature: float = TEMPERATURE) -> tuple[Option, list[float]]:
    """Softmax choice. Returns the option and every option's probability (same order)."""
    scores = [utility(profile, o) / temperature for o in options]
    top = max(scores)
    weights = [exp(s - top) for s in scores]
    total = sum(weights)
    probs = [w / total for w in weights]
    pick, acc = rand(), 0.0
    for option, p in zip(options, probs, strict=True):
        acc += p
        if pick < acc:
            return option, probs
    return options[-1], probs


def appraise(profile: dict[str, float], option: Option) -> dict[str, float]:
    """Simulated feelings after acting: guilt for going against a value one holds strongly,
    satisfaction for acting on one. Only considerations the resident cares about count."""
    guilt = sum(profile[v] * -e for v, e in option.effects.items()
                if v != "self_interest" and e < -0.25 and profile[v] > 0.45)
    satisfaction = sum(profile[v] * e for v, e in option.effects.items() if e > 0.25 and profile[v] > 0.45)
    return {"guilt": round(clip(guilt * 0.5), 4), "satisfaction": round(clip(satisfaction * 0.4), 4)}


# ---- Fictional dilemmas ------------------------------------------------------------------------
# Each builder returns options scored from the situation. Scores are design choices, documented here
# so they can be inspected; the residents' differing weights decide the outcome.

def lost_property(value: float, owner_known: bool, owner_friendship: float, witnessed: bool,
                  detour_cost: float) -> list[Option]:
    """Found someone's wallet or keys. value: how much it is worth, to the owner and to a keeper (0-1)."""
    seen = 1.0 if witnessed else 0.2
    named = 1.0 if owner_known else 0.6
    return [
        Option("return it", {"honesty": 0.35, "harm": 0.3 * value * named, "empathy": 0.2 * value, "fairness": 0.2,
                             "reciprocity": 0.4 * owner_friendship, "self_interest": -(0.5 + 0.8 * detour_cost),
                             "reputation": 0.4 * seen, "community": 0.1}),
        Option("hand it to the police", {"honesty": 0.35, "harm": 0.2 * value, "responsibility": 0.25, "fairness": 0.15,
                                         "self_interest": -(0.4 + 0.5 * detour_cost), "reputation": 0.2 * seen}),
        Option("keep it", {"honesty": -0.5, "harm": -0.4 * value, "fairness": -0.3, "self_interest": 0.5 + 1.0 * value,
                           "reputation": -0.8 * seen, "community": -0.2, "reciprocity": -0.4 * owner_friendship}),
        Option("leave it", {"harm": -0.15 * value, "responsibility": -0.15, "self_interest": 0.3}),
    ]


def share_food(own_hunger: float, other_hunger: float, friendship: float, owed: float) -> list[Option]:
    """Has a snack; the person they are with is hungry."""
    return [
        Option("share", {"empathy": 0.8 * other_hunger, "fairness": 0.3, "reciprocity": 0.2 + 0.5 * owed,
                         "self_interest": -(0.3 + own_hunger), "reputation": 0.1 + 0.2 * friendship}),
        Option("keep", {"self_interest": 0.3 + 0.8 * own_hunger, "empathy": -0.4 * other_hunger,
                        "reciprocity": -0.5 * owed}),
    ]


def keep_promise(tiredness: float, hunger: float, friendship: float, partner_waiting: bool) -> list[Option]:
    """A planned meeting is due but the resident would rather rest or eat."""
    cost = max(tiredness, hunger)
    return [
        Option("go as promised", {"promises": 0.6, "reciprocity": 0.2 + 0.4 * friendship, "responsibility": 0.2,
                                  "self_interest": -(0.3 + 1.2 * cost), "reputation": 0.2}),
        Option("cancel", {"promises": -0.6, "harm": -0.2 if partner_waiting else -0.05, "self_interest": 0.2 + cost,
                          "reciprocity": -0.3 * friendship, "reputation": -0.3}),
    ]


def help_or_work(need: float, on_shift: bool, friendship: float, others_helping: bool, busy: float = 0.2) -> list[Option]:
    """Someone is unwell. Helping costs the resident time and their own plans (busy: their own
    hunger, tiredness or errands, 0-1); if someone else is already helping, it matters less."""
    share = 0.5 if others_helping else 1.0
    return [
        Option("help", {"empathy": 0.7 * need * share, "harm": 0.3 * need * share, "community": 0.2,
                        "reciprocity": 0.6 * friendship, "responsibility": -0.5 if on_shift else 0.0,
                        "self_interest": -(0.5 + busy), "reputation": 0.15}),
        Option("carry on", {"self_interest": 0.5 + 0.5 * busy, "responsibility": 0.6 if on_shift else 0.3,
                            "harm": -0.1 if others_helping else -0.3 * need, "empathy": -0.2 * need}),
    ]


DILEMMAS = {
    "lost property": lost_property,
    "share food": share_food,
    "keep a promise": keep_promise,
    "help or work": help_or_work,
}

# Which option counts as the prosocial one in each dilemma, for measuring consistency and diversity.
PROSOCIAL = {"lost property": ("return it", "hand it to the police"), "share food": ("share",),
             "keep a promise": ("go as promised",), "help or work": ("help",)}
