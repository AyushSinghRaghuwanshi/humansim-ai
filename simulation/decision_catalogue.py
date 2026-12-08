"""Present feasible destinations and people to schema 7 actors."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from simulation.family import DAY, compatible
from simulation.family_decisions import ACTIONS6, FEATURES6, FamilyAction, HoursSimulation
from simulation.residents import Action, clip, distance
from simulation.social import CHECK_ON, UNWELL

SPEC = json.loads((Path(__file__).resolve().parents[1] / "frontend/src/npc/decisionSchema.json").read_text(encoding="utf-8"))
SLOTS = SPEC["slots"]
INTENTS = tuple(ACTIONS6.index(name) for name in SPEC["targeted"])
ACTIONS7 = (*ACTIONS6, *(f"{name} · option {slot + 1}" for name in SPEC["targeted"] for slot in range(SLOTS)))
FEATURES7 = (*FEATURES6, *(f"{name} · option {slot + 1}: {feature}"
                           for name in SPEC["targeted"] for slot in range(SLOTS) for feature in SPEC["features"]))
DECISION_SCHEMA = {"version": SPEC["version"], "reward_revision": SPEC["reward_revision"],
                   "actions": list(ACTIONS7), "features": list(FEATURES7)}


@dataclass(frozen=True, slots=True)
class Option:
    node: int
    who: int | None = None
    context: float = 0.5


def options_for_intent(world, resident, nearby, event, intent):
    family = world.family_decisions
    choices = world.relationship_choices
    member = family.family.people[resident.id]
    other_at = lambda other, strength=0.5: Option(world.approach(resident, other), other.id, strength)
    belief = world.minds[resident.id]
    if intent in (Action.EAT, Action.EAT_ELSEWHERE, Action.SHOP):
        known_closed = world.known_closed(resident)
        group = "shop" if intent == Action.SHOP else "food"
        return [Option(node.id, context=float(node.id == resident.preferred_food))
                for node in world.groups[group]
                if node.id not in known_closed and world.scheduled_open(node.id)
                and (intent != Action.EAT_ELSEWHERE or node.id != resident.preferred_food)]
    if intent == Action.REST:
        return [Option(resident.home, context=1), Option(world.nav.nearest_node(resident.x, resident.z), context=0.25),
                *(Option(node.id) for kind in ("rest", "park", "community") for node in world.groups[kind])]
    if intent == Action.EXPLORE:
        return [Option(node.id, context=float(node.id == resident.preferred_park)) for node in world.groups["park"]]
    if intent == Action.SOCIALISE:
        return [other_at(other, resident.relationships[other.id].friendship if other.id in resident.relationships else 0)
                for other in nearby if not other.indoors]
    if intent == Action.HELP:
        return [other_at(other, 1 - other.health) for other in nearby
                if other.health < UNWELL or (other.action == Action.SEEK_HELP and other.health < 0.91)]
    if intent == Action.SEEK_HELP:
        return [other_at(other) for other in nearby] + [Option(node.id) for node in world.groups["community"]]
    if intent == Action.INFORM:
        return [other_at(other) for other in nearby] if world.known_closed(resident) else []
    if intent == CHECK_ON:
        return [Option(world.nav.nearest_node(seen.x, seen.z), ident, belief.believed_unwell(ident, world.minute))
                for ident, seen in sorted(belief.beliefs.items()) if belief.believed_unwell(ident, world.minute) > 0.2]
    if intent == Action.INVESTIGATE:
        return [Option(world.nav.nearest_node(event.x, event.z), context=event.intensity)] if event else []
    if intent in (Action.AVOID, FamilyAction.AVOID_EX):
        source = event if intent == Action.AVOID else family.nearest_ex(resident, nearby)
        if source is None:
            return []
        here = world.nav.nearest_node(resident.x, resident.z)
        nodes = [resident.home, *sorted(world.nav.graph.neighbors(here))]
        return [Option(node, context=clip(distance(source, world.nodes[node]) / 60)) for node in nodes]
    if intent == FamilyAction.PARTNER_TIME:
        partner, seen = family.partner(resident, nearby)
        if member.partner is None:
            return []
        result = [Option(world.residents[member.partner].home, member.partner)]
        if partner:
            result.append(other_at(partner))
        elif seen:
            result.append(Option(world.nav.nearest_node(seen[1], seen[2]), member.partner))
        slot = world.plan_slot(resident)
        if slot and slot["with"] == member.partner and slot["place"] is not None:
            result.append(Option(slot["place"], member.partner))
        return result
    if intent == FamilyAction.CARE:
        schools = world.groups["community"]
        return [Option(schools[0].id if schools and family.pickup_due(child) else family.family.households[child.household].home,
                       child.id, 1 - child.wellbeing)
                for child in family.family.kids_of(resident.id)]
    if intent == FamilyAction.ASK_OUT:
        if member.partner is not None or not 9 <= world.hour <= 22 or world.minute - member.rejected_at < DAY:
            return []
        return [other_at(other, member.crushes.get(other.id, 0)) for other in nearby
                if distance(resident, other) <= 4 and family.family.people[other.id].partner is None
                and compatible(member, family.family.people[other.id])]
    if intent == FamilyAction.AFFAIR:
        source = choices.proposal(resident)
        if source and distance(source, resident) <= 4:
            return [other_at(source, member.crushes.get(source.id, 0))]
        return [other_at(other, member.crushes.get(other.id, 0)) for other in nearby
                if choices.affair_match(resident, [other], explicit=True)]
    if intent in (FamilyAction.DISCLOSE, FamilyAction.KEEP_PRIVATE):
        seen = {other.id: other for other in nearby if distance(resident, other) <= 4}
        return [Option(world.approach(resident, seen[affair.partner]), index)
                for index in sorted(choices.disclosures.get(resident.id, ()))
                if (affair := choices.affairs[index]).state == "secret" and affair.partner in seen]
    return []


class DecisionCatalogue:
    def __init__(self, world, resident, senses):
        self.options = []
        self.features = []
        self.mask = [False] * len(ACTIONS7)
        self.mask[Action.CONTINUE] = True
        if resident.unavailable:
            self.options = [None] * (len(INTENTS) * SLOTS)
            self.features = [0.0] * (len(FEATURES7) - len(FEATURES6))
            return
        family, choices = world.family_decisions, world.relationship_choices
        couple = family.family.couple_of(resident.id)
        pending = family.pending(resident.id) is not None
        for action in (Action.WORK, Action.GO_HOME):
            self.mask[action] = True
        for action in (FamilyAction.ACCEPT, FamilyAction.DECLINE):
            self.mask[action] = pending
        self.mask[FamilyAction.COMMIT] = family.stage(couple) is not None
        self.mask[FamilyAction.SPLIT] = couple is not None
        self.mask[FamilyAction.PLAN_CHILD] = choices.can_plan_child(couple)
        self.mask[FamilyAction.ARGUE] = bool(couple and any(o.id == family.family.people[resident.id].partner
                                                            and distance(resident, o) < 4 for o in senses.nearby))
        self.mask[FamilyAction.FORGIVE] = bool(couple and choices.discovered(resident.id))
        for intent in INTENTS:
            options = options_for_intent(world, resident, senses.nearby, senses.event, intent)
            unique = {(option.node, option.who): option for option in reversed(options)}
            ranked = sorted(unique.values(), key=lambda option: (distance(resident, world.nodes[option.node]),
                                                                  option.node, -1 if option.who is None else option.who))
            for slot in range(SLOTS):
                option = ranked[slot] if slot < len(ranked) else None
                self.mask[len(ACTIONS6) + len(self.options)] = option is not None
                self.options.append(option)
                self.features.extend((1.0, clip(distance(resident, world.nodes[option.node]) / 160), option.context)
                                     if option else (0.0, 0.0, 0.0))

    def resolve(self, action):
        if not 0 <= action < len(self.mask) or not self.mask[action]:
            return None, None
        if action < len(ACTIONS6):
            return action, None
        offset = action - len(ACTIONS6)
        return INTENTS[offset // SLOTS], self.options[offset]


class ChoiceSimulation(HoursSimulation):
    """The live controller and trainer use the same indexed choices."""

    catalogue_class = DecisionCatalogue

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.catalogues = []
        self.selected = {}
        self.explicit_choices = True

    def schema(self):
        return DECISION_SCHEMA

    def observe(self):
        rows = super().observe()
        self.catalogues = [self.catalogue_class(self, resident, row.senses)
                           for resident, row in zip(self.residents, rows, strict=True)]
        for row, catalogue in zip(rows, self.catalogues, strict=True):
            row.features.extend(catalogue.features)
        return rows

    def assign(self, resident, action, senses):
        intent, option = self.catalogues[resident.id].resolve(action)
        if resident.unavailable or intent is None or intent == Action.CONTINUE:
            return
        self.selected.pop(resident.id, None)
        self.family_decisions.care_goals.pop(resident.id, None)
        self.minds[resident.id].checking = None
        if option is None:
            if intent in (Action.GO_HOME, Action.WORK):
                self.route_choice(resident, intent, resident.home if intent == Action.GO_HOME else resident.work)
            else:
                super().assign(resident, intent, senses)
            return
        if intent in (FamilyAction.ASK_OUT, FamilyAction.CARE):
            self.family_decisions.assign(resident, intent, senses.nearby, option=option)
            return
        if intent in (FamilyAction.AFFAIR, FamilyAction.DISCLOSE, FamilyAction.KEEP_PRIVATE):
            self.relationship_choices.choose(resident, intent, senses.nearby, FamilyAction, target=option.who)
            return
        move = intent
        if intent in (Action.HELP, CHECK_ON) and option.who is not None:
            self.minds[resident.id].checking = option.who
            move = Action.HELP
        elif intent == FamilyAction.PARTNER_TIME:
            move = Action.SOCIALISE
        elif intent == FamilyAction.AVOID_EX:
            move = Action.GO_HOME if option.node == resident.home else Action.EXPLORE
        self.selected[resident.id] = option.who
        self.route_choice(resident, Action(move), option.node)

    def route_choice(self, resident, action, node):
        if (resident.action, resident.goal) != (action, node):
            self.go(resident, action, node)
