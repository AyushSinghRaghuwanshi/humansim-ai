"""Append meetup actions, venue observations and the player's invitations to the resident target policy."""

from __future__ import annotations

import json
from pathlib import Path

from simulation.community import Meetups, PlayerInvites
from simulation.decision_catalogue import ACTIONS7, FEATURES7, INTENTS, SLOTS, ChoiceSimulation, DecisionCatalogue
from simulation.family_decisions import FamilyAction
from simulation.minds import FRIEND
from simulation.opening_hours import minutes_to_close
from simulation.residents import Action, clip, distance

SPEC = json.loads((Path(__file__).resolve().parents[1] / "frontend/src/npc/communitySchema.json").read_text(encoding="utf-8"))
MEETUP_ACTIONS = tuple(SPEC["actions"])
MEETUP_LABELS = tuple(f"{action} · option {i + 1}" for action in MEETUP_ACTIONS for i in range(SLOTS))
TARGET_LABELS = (*ACTIONS7[-len(INTENTS) * SLOTS:], *MEETUP_LABELS)
TARGET_FEATURES = tuple(f"{label}: {feature}" for label in TARGET_LABELS for feature in SPEC["target_features"])
FEATURES8 = (*FEATURES7, *SPEC["features"],
             *(f"{label}: {feature}" for label in MEETUP_LABELS for feature in ("available", "distance", "context")),
             *TARGET_FEATURES, *SPEC["player_features"])
PLAYER_ACTIONS = tuple(SPEC["player_actions"])
ACTIONS8 = (*ACTIONS7, *MEETUP_LABELS, *PLAYER_ACTIONS)
# Hunger counts by its level as well as its changes (schema 9): changes alone sum to the day's net
# change, so hours spent very hungry and fixed later cost almost nothing.
HUNGER_LEVEL = SPEC["hunger_level"]
COMMUNITY_SCHEMA = {"version": SPEC["version"], "reward_revision": SPEC["reward_revision"],
                    "actions": list(ACTIONS8), "features": list(FEATURES8)}

NON_RESIDENT_TARGETS = {FamilyAction.CARE, FamilyAction.DISCLOSE, FamilyAction.KEEP_PRIVATE}


class CommunityCatalogue(DecisionCatalogue):
    def __init__(self, world, resident, senses):
        super().__init__(world, resident, senses)
        self.meetup_options = []
        self.features.extend([0.0] * len(SPEC["features"]) if resident.unavailable
                             else world.meetups.features(resident, senses.nearby))
        if resident.unavailable:
            self.meetup_options = [None] * len(MEETUP_LABELS)
            self.mask.extend([False] * (len(MEETUP_LABELS) + len(PLAYER_ACTIONS)))
            self.features.extend([0.0] * (len(MEETUP_LABELS) * 3 + len(TARGET_FEATURES) + len(SPEC["player_features"])))
            return
        for action in MEETUP_ACTIONS:
            choices = world.meetups.options(resident, senses.nearby, action)
            if action != "Invite to meet":
                choices.sort(key=lambda option: (distance(resident, world.nodes[option.node]), option.who))
            for index in range(SLOTS):
                option = choices[index] if index < len(choices) else None
                self.meetup_options.append(option)
                self.mask.append(option is not None)
                self.features.extend((1.0, clip(distance(resident, world.nodes[option.node]) / 160), option.context)
                                     if option else (0.0, 0.0, 0.0))
        closed = world.known_closed(resident)
        friends = [person for person in senses.nearby if world.meetups.friendship(resident, person.id) > FRIEND]
        familiarity = {}
        for memory in resident.memories:
            if memory.kind in ("visited", "meetup"):
                familiarity[memory.who] = max(familiarity.get(memory.who, 0), world.memory_weight(memory))
        for index, option in enumerate([*self.options, *self.meetup_options]):
            if option is None:
                self.features.extend([0.0] * len(SPEC["target_features"]))
                continue
            intent = INTENTS[index // SLOTS] if index < len(self.options) else None
            edge = resident.relationships.get(option.who) if intent not in NON_RESIDENT_TARGETS else None
            node = world.nodes[option.node]
            remaining = minutes_to_close(world.opening_hours.get(option.node), world.minute)
            self.features.extend((float(world.scheduled_open(option.node)),
                                  1.0 if remaining is None else clip(remaining / SPEC["closing_scale_minutes"]),
                                  float(option.node in closed),
                                  edge.familiarity if edge else familiarity.get(option.node, 0.0),
                                  clip(sum(distance(friend, node) <= 3 for friend in friends) / 6)))
        player = world.player
        self.features.extend(player.features(resident))
        self.mask.extend([player.offered(resident)] * len(PLAYER_ACTIONS))
        decisions = getattr(world, "family_decisions", None)
        pending = decisions is not None and decisions.pending(resident.id) is not None
        if not pending and (world.meetups.committed(resident) or player.walking(resident)):
            # Committed to a meetup or a walk: carry on (an invitation from the player can still be answered).
            self.mask[1:len(ACTIONS7) + len(MEETUP_LABELS)] = [False] * (len(ACTIONS7) + len(MEETUP_LABELS) - 1)
            self.mask[0] = True

    def resolve(self, action):
        if action < len(ACTIONS7):
            return super().resolve(action)
        if action >= len(self.mask) or not self.mask[action]:
            return None, None
        index = action - len(ACTIONS7)
        if index >= len(MEETUP_LABELS):
            return PLAYER_ACTIONS[index - len(MEETUP_LABELS)], None
        return MEETUP_ACTIONS[index // SLOTS], self.meetup_options[index]


class CommunitySimulation(ChoiceSimulation):
    catalogue_class = CommunityCatalogue
    enforce_business_hours = True

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.meetups = Meetups(self, SPEC["invitation_minutes"], SLOTS, SPEC["closing_scale_minutes"],
                               SPEC["meetup_stay_minutes"], SPEC["repeat_meetup"])
        self.player = PlayerInvites(self, SPEC, seed=kwargs.get("seed", args[3] if len(args) > 3 else 0))

    def schema(self):
        return COMMUNITY_SCHEMA

    def assign(self, resident, action, senses):
        intent, option = self.catalogues[resident.id].resolve(action)
        if intent in PLAYER_ACTIONS and not resident.unavailable:
            if intent == PLAYER_ACTIONS[0]:
                self.meetups.leave(resident.id)
            self.player.choose(resident, intent == PLAYER_ACTIONS[0])
        elif intent in MEETUP_ACTIONS and not resident.unavailable:
            self.meetups.choose(resident, intent, option)
        elif intent is not None:
            if intent in (Action.SOCIALISE, FamilyAction.PARTNER_TIME):
                self.meetups.leave(resident.id)
            super().assign(resident, action, senses)

    def interact(self, minutes):
        super().interact(minutes)
        self.meetups.advance(minutes)
        self.player.advance(minutes)

    def family_needs_reward(self, previous):
        changes = super().family_needs_reward(previous)
        threshold, rate = HUNGER_LEVEL["threshold"], HUNGER_LEVEL["rate"]
        return [change - rate * max(0.0, resident.hunger - threshold)
                for change, resident in zip(changes, self.residents, strict=True)]
