"""Resident-selected meetups and the observations that make them possible."""

from __future__ import annotations

from dataclasses import dataclass, field
from itertools import combinations

from simulation.decision_catalogue import Option
from simulation.minds import FRIEND
from simulation.opening_hours import minutes_to_close
from simulation.residents import Action, clip, distance


@dataclass
class Meetup:
    host: int
    venue: int
    until: float
    invited: set[int] = field(default_factory=set)
    joined: set[int] = field(default_factory=set)
    met: set[int] = field(default_factory=set)


class Meetups:
    def __init__(self, world, invitation_minutes, slots, closing_scale):
        self.world = world
        self.invitation_minutes = invitation_minutes
        self.slots = slots
        self.closing_scale = closing_scale
        self.groups: dict[int, Meetup] = {}
        self.membership: dict[int, int] = {}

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
                w.remember(person, "meetup", group.venue, w.nodes[group.venue], 0.8)
                w.note("meetup attended", f"{person.id} attended {host}'s meetup", guest=person.id, venue=group.venue)
            for first, second in combinations(present, 2):
                w.chat(first, second, minutes / (len(present) - 1))
