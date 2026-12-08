"""Resident-selected meetups and the observations that make them possible.

Schema 9 adds three things. A resident who invites or joins keeps going to the meetup until it
happens, ends, or they have stayed a while (choosing whom and where is still the policy's; this
only sets how long one choice lasts, like trips.py). Meeting again somewhere they met before is
rewarded. And a simulated player sometimes asks a resident to walk along with them, which the
policy can accept or decline.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from itertools import combinations

from simulation.decision_catalogue import Option
from simulation.minds import FRIEND
from simulation.opening_hours import minutes_to_close
from simulation.residents import SOCIAL_VALUE, Action, clip, distance

PLAYER_COMPANY = 0.02  # loneliness eased per minute walking with the player (a resident chat: 0.026)


@dataclass
class Meetup:
    host: int
    venue: int
    until: float
    invited: set[int] = field(default_factory=set)
    joined: set[int] = field(default_factory=set)
    met: set[int] = field(default_factory=set)
    met_at: dict[int, float] = field(default_factory=dict)


class Meetups:
    def __init__(self, world, invitation_minutes, slots, closing_scale, stay_minutes=45, repeat_reward=0.0):
        self.world = world
        self.invitation_minutes = invitation_minutes
        self.slots = slots
        self.closing_scale = closing_scale
        self.stay_minutes = stay_minutes
        self.repeat_reward = repeat_reward
        self.commit = False  # schema 9 training and play: a meetup choice lasts until it happens
        self.groups: dict[int, Meetup] = {}
        self.membership: dict[int, int] = {}

    def committed(self, resident) -> bool:
        """Still on the way to (or at) a meetup that can still happen."""
        if not self.commit or resident.unavailable:
            return False
        group = self.groups.get(self.membership.get(resident.id))
        if group is None or self.world.minute >= group.until:
            return False
        if resident.id in group.met_at:
            return self.world.minute - group.met_at[resident.id] < self.stay_minutes
        # Nobody else is coming: stop waiting.
        return bool(group.invited) or len(group.joined) > 1

    def open(self, venue):
        return self.world.scheduled_open(venue) and venue not in self.world.closed

    def invitations(self, resident):
        return [group for group in self.groups.values()
                if resident.id in group.invited and self.world.minute < group.until]

    def options(self, resident, nearby, action):
        w = self.world
        known_closed = w.known_closed(resident)
        def listed_open(venue):
            return w.scheduled_open(venue) and venue not in known_closed

        if action != "Invite to meet":
            return [Option(group.venue, group.host) for group in self.invitations(resident)
                    if action == "Decline meetup" or listed_open(group.venue)]
        known = {other.id for other in nearby}
        known.update(ident for ident, edge in resident.relationships.items() if edge.friendship > FRIEND)
        people = sorted(ident for ident in known if ident != resident.id and not w.residents[ident].unavailable)
        people.sort(key=lambda ident: (-self.friendship(resident, ident), ident))
        venues = [node for node in (*w.groups["food"], *w.groups["park"]) if listed_open(node.id)]
        venues.sort(key=lambda node: (distance(resident, node), node.id))
        ranked = []
        group = self.groups.get(resident.id)
        for person_rank, ident in enumerate(people):
            for venue_rank, venue in enumerate(venues[:self.slots]):
                if group and group.venue == venue.id and (ident in group.invited or ident in group.joined):
                    continue
                ranked.append((person_rank + venue_rank, venue_rank, person_rank,
                               Option(venue.id, ident, self.friendship(resident, ident))))
        return [option for *_, option in sorted(ranked, key=lambda row: row[:3])[:self.slots]]

    @staticmethod
    def friendship(resident, ident):
        edge = resident.relationships.get(ident)
        return edge.friendship if edge else 0.0

    def features(self, resident, nearby):
        w = self.world
        friends = {ident for ident, edge in resident.relationships.items() if edge.friendship > FRIEND}
        seen = [belief.seen_at for ident, belief in w.minds[resident.id].beliefs.items() if ident in friends]
        last = next((memory for memory in resident.memories if memory.kind == "meetup"), None)
        remaining = minutes_to_close(w.opening_hours.get(resident.goal), w.minute)
        return [clip(sum(person.id in friends for person in nearby) / 6),
                clip((w.minute - max(seen, default=w.minute - 1440)) / 1440),
                float(last is not None and w.scheduled_open(last.who)),
                clip(len(self.invitations(resident)) / 3), float(w.scheduled_open(resident.goal)),
                1.0 if remaining is None else clip(remaining / self.closing_scale)]

    def choose(self, resident, action, option):
        w = self.world
        ident, venue = resident.id, option.node
        if action == "Invite to meet":
            if not w.scheduled_open(venue):
                return
            group = self.groups.get(ident)
            if group is None or group.venue != venue or group.until <= w.minute:
                self.remove_group(ident)
                group = self.groups[ident] = Meetup(ident, venue, w.minute + self.invitation_minutes)
            group.invited.add(option.who)
            self.join(resident, group)
            w.note("meetup invited", f"{ident} invited {option.who}", host=ident, guest=option.who, venue=venue)
            return
        group = self.groups.get(option.who)
        if group is None or group.venue != venue or group.until <= w.minute or ident not in group.invited:
            return
        if action == "Decline meetup":
            group.invited.remove(ident)
        elif w.scheduled_open(venue):
            group.invited.remove(ident)
            self.join(resident, group)

    def join(self, resident, group):
        if self.membership.get(resident.id) != group.host:
            self.leave(resident.id)
        group.joined.add(resident.id)
        self.membership[resident.id] = group.host
        self.world.selected.pop(resident.id, None)
        self.world.family_decisions.care_goals.pop(resident.id, None)
        self.world.minds[resident.id].checking = None
        self.world.route_choice(resident, Action.SOCIALISE, group.venue)

    def leave(self, ident):
        host = self.membership.pop(ident, None)
        if host in self.groups:
            self.groups[host].joined.discard(ident)

    def remove_group(self, host):
        group = self.groups.pop(host, None)
        if group:
            for ident in group.joined:
                self.membership.pop(ident, None)

    def advance(self, minutes):
        w = self.world
        for host, group in list(self.groups.items()):
            if w.minute >= group.until or not self.open(group.venue):
                self.remove_group(host)
                continue
            present = []
            for ident in sorted(group.joined):
                person = w.residents[ident]
                if person.action != Action.SOCIALISE or person.goal != group.venue:
                    self.leave(ident)
                elif person.reached and not person.unavailable:
                    present.append(person)
                    person.indoors = bool(w.places[group.venue].building)
            if len(present) < 2:
                continue
            for person in present:
                if person.id in group.met:
                    continue
                group.met.add(person.id)
                group.met_at[person.id] = w.minute
                if self.repeat_reward and any(memory.kind == "meetup" and memory.who == group.venue
                                              for memory in person.memories):
                    w.part(person, "social", self.repeat_reward)
                    w.note("meetup repeated", f"{person.id} met again at {group.venue}", guest=person.id, venue=group.venue)
                w.remember(person, "meetup", group.venue, w.nodes[group.venue], 0.8)
                w.note("meetup attended", f"{person.id} attended {host}'s meetup", guest=person.id, venue=group.venue)
            for first, second in combinations(present, 2):
                w.chat(first, second, minutes / (len(present) - 1))


class PlayerInvites:
    """The player asking residents to walk along with them.

    In play the game calls invite(); in training a simulated player invites available residents
    at random (simulated=True). Accepting means walking together for a while: company that eases
    loneliness, at the cost of whatever else the resident would have done. Whether to accept is
    the policy's choice."""

    def __init__(self, world, spec, seed=0):
        self.world = world
        self.offer_minutes = spec["player_invite_minutes"]
        self.walk_minutes = spec["player_walk_minutes"]
        self.rate = spec["player_invites_per_day"] / 1440
        self.rng = random.Random(seed * 7919 + 17)
        self.simulated = False
        self.offers: dict[int, float] = {}
        self.walks: dict[int, float] = {}
        self.familiarity: dict[int, float] = {}

    def invite(self, resident):
        if not resident.unavailable and resident.id not in self.walks:
            self.offers[resident.id] = self.world.minute + self.offer_minutes

    def offered(self, resident) -> bool:
        return resident.id in self.offers and not resident.unavailable

    def walking(self, resident) -> bool:
        return resident.id in self.walks and not resident.unavailable

    def features(self, resident):
        return [float(self.offered(resident)), self.familiarity.get(resident.id, 0.0)]

    def choose(self, resident, accept: bool):
        w = self.world
        if self.offers.pop(resident.id, None) is None:
            return
        w.note("player invitation " + ("accepted" if accept else "declined"), f"{resident.id} answered the player",
               guest=resident.id, hunger=resident.hunger, loneliness=resident.loneliness)
        if not accept:
            return
        self.walks[resident.id] = w.minute + self.rng.uniform(*self.walk_minutes)
        parks = w.groups.get("park") or []
        if parks:
            park = min(parks, key=lambda node: (distance(resident, node), node.id))
            w.selected.pop(resident.id, None)
            w.route_choice(resident, Action.SOCIALISE, park.id)

    def advance(self, minutes):
        w = self.world
        for ident, until in list(self.offers.items()):
            if w.minute >= until:
                del self.offers[ident]
        for ident, until in list(self.walks.items()):
            person = w.residents[ident]
            if w.minute >= until or person.unavailable:
                del self.walks[ident]
                continue
            gain = min(person.loneliness, minutes * PLAYER_COMPANY)
            person.loneliness -= gain
            person.social += gain
            w.part(person, "social", gain * SOCIAL_VALUE)
            self.familiarity[ident] = min(1.0, self.familiarity.get(ident, 0.0) + minutes * 0.004)
        if not self.simulated:
            return
        for person in w.residents:
            if (person.unavailable or person.id in self.offers or person.id in self.walks
                    or self.rng.random() >= self.rate * minutes):
                continue
            self.invite(person)
