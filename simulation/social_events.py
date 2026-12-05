"""Round 8 events for the society: illness that needs help, lost property, and gatherings that
residents organise themselves.

The scheduler only sets up circumstances (someone falls ill, someone drops their keys). What happens
next - who notices, who helps, who returns the keys, who comes to a resident's get-together - is
decided by the residents' own policies, moral preferences, beliefs and relationships. The log marks
each entry's origin: "scripted circumstance", "resident-initiated" or a decision outcome.
"""

from __future__ import annotations

from simulation.events import GATHERING_MINUTES, Gathering, TownEvents
from simulation.minds import FRIEND, Commitment
from simulation.morality import appraise, choose, lost_property
from simulation.residents import Action, clip, distance
from simulation.social import CALL_RANGE, SEE_RANGE, SocialSimulation

SOCIAL_KINDS = ("gathering", "illness", "shift", "lost property")
ITEMS = (("wallet", 0.9), ("keys", 0.7), ("phone", 0.8), ("bag", 0.5), ("umbrella", 0.2))
FIND_RANGE = 5.0


class SocialEvents(TownEvents):
    def __init__(self, world: SocialSimulation, kinds=SOCIAL_KINDS, gap=(90.0, 150.0), first: float = 40.0,
                 hosting: bool = True):
        self.items: list[dict] = []
        self.hosted: list[Gathering] = []
        self.hosting = hosting
        self.next_host_check = world.minute + 60
        known = set(SOCIAL_KINDS)
        if set(kinds) - known:
            raise ValueError(f"Unknown events {sorted(set(kinds) - known)}")
        super().__init__(world, tuple(k for k in kinds if k != "lost property"), gap, first)
        self.kinds = tuple(kinds)

    # TownEvents validates kinds against its own list; lost property is ours.
    def step(self):
        w: SocialSimulation = self.world
        if self.kinds and w.minute >= self.due:
            kind = self.kinds[self.turn % len(self.kinds)]
            self.turn += 1
            getattr(self, f"start_{kind.replace(' ', '_')}")()
            self.due = w.minute + self.gap[0] + w.rand() * (self.gap[1] - self.gap[0])
        for g in self.gatherings:
            self.update_gathering(g)
            self.bond_at(g)
        for ill in self.illnesses:
            self.update_illness(ill)
        self.update_items()
        if self.hosting and w.minute >= self.next_host_check:
            self.next_host_check = w.minute + 60
            self.maybe_host()
        for g in self.hosted:
            self.invite_friends(g)

    def note(self, kind: str, text: str, **extra):
        extra.setdefault("origin", "scripted circumstance")
        super().note(kind, text, **extra)

    # ---- illness: now someone who needs help -------------------------------------------------------
    def start_illness(self):
        before = len(self.illnesses)
        super().start_illness()
        if len(self.illnesses) > before:
            ill = self.illnesses[-1]
            mind = self.world.minds[ill.resident]
            mind.ill, mind.ill_since = True, self.world.minute
            mind.remember_episode(self.world.minute, "fell ill")

    def update_illness(self, ill):
        w: SocialSimulation = self.world
        if ill.recovered_at is not None:
            return
        r = w.residents[ill.resident]
        if ill.helped_at is None and w.minds[r.id].last_helped >= ill.onset:
            ill.helped_at = w.minds[r.id].last_helped
        if not w.minds[r.id].ill and r.health >= 0.74:
            ill.recovered_at = w.minute

    # ---- lost property ---------------------------------------------------------------------------------
    def start_lost_property(self):
        w: SocialSimulation = self.world
        outside = [r for r in w.residents if not r.indoors and not r.unavailable]
        if not outside:
            return
        owner = outside[int(w.rand() * len(outside))]
        kind, value = ITEMS[int(w.rand() * len(ITEMS))]
        item = {"owner": owner.id, "kind": kind, "value": value, "x": owner.x + (w.rand() - 0.5) * 2,
                "z": owner.z + (w.rand() - 0.5) * 2, "at": w.minute, "state": "lost", "finder": None, "choice": None}
        self.items.append(item)
        owner.stress = clip(owner.stress + 0.15 * value)
        w.minds[owner.id].remember_episode(w.minute, f"lost my {kind}")
        self.note("lost property", f"Resident {owner.id} dropped their {kind}", resident=owner.id, item=kind)

    def update_items(self):
        w: SocialSimulation = self.world
        for item in self.items:
            if item["state"] == "lost":
                self.maybe_found(item)
            elif item["state"] == "carried":
                self.maybe_returned(item)
            elif item["state"] == "at police" and w.minute - item["handed_at"] >= 120:
                self.give_back(item, None)

    def maybe_found(self, item: dict):
        w: SocialSimulation = self.world
        for r in w.residents:
            if r.indoors or r.unavailable or distance(r, _P(item)) > FIND_RANGE:
                continue
            if r.id == item["owner"]:
                if w.minute - item["at"] < 60:
                    continue  # they haven't noticed yet
                item["state"] = "recovered by owner"
                r.stress = clip(r.stress - 0.15 * item["value"])
                return
            owner = w.residents[item["owner"]]
            mind = w.minds[r.id]
            edge = r.relationships.get(owner.id)
            witnesses = [o for o in w.area.near(r, 15) if o is not r and o.id != owner.id and not o.indoors and w.area.can_see(o, r)]
            options = lost_property(item["value"], True, edge.friendship if edge else 0.0, bool(witnesses),
                                    clip(distance(r, w.nodes[owner.home]) / 200))
            option, probs = choose(mind.profile, options, w.moral_rand)
            feel = appraise(mind.profile, option)
            mind.guilt = clip(mind.guilt + feel["guilt"])
            mind.satisfaction = clip(mind.satisfaction + feel["satisfaction"])
            w.part(r, "moral", feel["satisfaction"] - feel["guilt"])
            item.update(finder=r.id, choice=option.name, probabilities=[round(p, 3) for p in probs])
            mind.remember_episode(w.minute, f"found {owner.id}'s {item['kind']} and chose to {option.name}")
            w.note("dilemma", f"{r.id} found {owner.id}'s {item['kind']}: {option.name}", resident=r.id, owner=owner.id,
                   choice=option.name, origin="moral preference")
            w.counts[f"lost property: {option.name}"] += 1
            if option.name == "return it":
                item["state"] = "carried"
                mind.item = (owner.id, item["kind"], item["value"], w.minute)
                mind.commitments.append(Commitment("return item", owner.id, w.minute, w.minute + 1440, owner.home, w.minute))
            elif option.name == "hand it to the police":
                item["state"], item["handed_at"] = "at police", w.minute
            elif option.name == "keep it":
                item["state"] = "kept"
                w.part(r, "physical", 0.2 * item["value"])
                for o in witnesses:
                    t = w.minds[o.id].tie(r.id)
                    t.respect = clip(t.respect - 0.25)
                    e = o.relationships.get(r.id)
                    if e:
                        e.trust = clip(e.trust - 0.1)
                    w.minds[o.id].remember_episode(w.minute, f"saw {r.id} keep {owner.id}'s {item['kind']}")
            # "leave it": stays where it is for the next passer-by
            return

    def maybe_returned(self, item: dict):
        w: SocialSimulation = self.world
        finder, owner = w.residents[item["finder"]], w.residents[item["owner"]]
        at_home = owner.indoors and owner.goal == owner.home and distance(finder, w.nodes[owner.home]) <= 2
        near = distance(finder, owner) <= CALL_RANGE and not owner.indoors and w.area.can_see(finder, owner)
        if at_home or near:
            self.give_back(item, finder)
        elif w.minute - item["at"] > 1440:
            item["state"], item["handed_at"] = "at police", w.minute
            w.minds[finder.id].item = None

    def give_back(self, item: dict, finder):
        w: SocialSimulation = self.world
        owner = w.residents[item["owner"]]
        om = w.minds[owner.id]
        owner.stress = clip(owner.stress - 0.15 * item["value"])
        item["state"] = "returned" if finder is not None else "returned by police"
        w.counts["lost property returned"] += 1
        if finder is None:
            om.remember_episode(w.minute, f"got my {item['kind']} back from the police")
            return
        fm = w.minds[finder.id]
        fm.item = None
        for c in fm.commitments:
            if c.kind == "return item" and c.to == owner.id and c.state == "open":
                c.state = "kept"
        t = om.tie(finder.id)
        t.gratitude = clip(t.gratitude + 0.4 * item["value"])
        t.respect = clip(t.respect + 0.2)
        t.shared += 1
        edge = owner.relationships.get(finder.id)
        if edge:
            edge.trust = clip(edge.trust + 0.1)
        om.gratitude = clip(om.gratitude + 0.3 * item["value"])
        w.part(finder, "cooperation", 0.5 * item["value"])
        w.send("thank", owner, finder, f"thanks for returning my {item['kind']}", "gratitude, respect, trust")
        w.meet(owner, finder, 0.06)
        w.meet(finder, owner, 0.06)
        w.note("returned", f"{finder.id} returned {owner.id}'s {item['kind']}", finder=finder.id, owner=owner.id,
               origin="outcome")

    # ---- gatherings residents organise themselves -------------------------------------------------------
    def maybe_host(self):
        w: SocialSimulation = self.world
        hour = w.hour
        if not w.plan_source or hour < 9 or hour > 17:
            return
        day = int(w.minute // 1440)
        for r in w.residents:
            mind = w.minds[r.id]
            friends = [o for o, e in r.relationships.items() if e.friendship > FRIEND]
            keen = r.traits[2] + mind.profile["community"] + r.loneliness
            if mind.hosted_day == day or len(friends) < 2 or keen < 1.3 or r.unavailable:
                continue
            if w.rand() > 0.25:
                continue
            start = w.minute + 90 + w.rand() * 60
            end_h = (start + GATHERING_MINUTES) % 1440 / 60
            if end_h > 21.5 or end_h < 8:
                continue
            venue = r.preferred_park
            g = Gathering(venue, start, start + GATHERING_MINUTES)
            self.gatherings.append(g)
            self.hosted.append(g)
            mind.hosted_day = day
            self.hear(g, r, "first-hand")
            g.host = r.id  # type: ignore[attr-defined]
            name = w.places[venue].name if venue in w.places else "the park"
            w.note("gathering", f"Resident {r.id} is getting friends together at {name}", host=r.id, venue=venue,
                   origin="resident-initiated")
            mind.remember_episode(w.minute, f"invited friends to {name}")
            return  # one new get-together an hour at most

    def invite_friends(self, g: Gathering):
        w: SocialSimulation = self.world
        if w.minute > g.start:
            return
        for rid in list(g.joined | {getattr(g, "host", -1)}):
            if rid < 0:
                continue
            r = w.residents[rid]
            if r.indoors:
                continue
            for o in w.area.near(r, CALL_RANGE):
                edge = r.relationships.get(o.id)
                if o is r or o.id in g.informed or edge is None or edge.friendship < FRIEND or not w.area.can_see(r, o):
                    continue
                self.hear(g, o, f"told by {r.id}")
                w.send("invite", r, o, "come to our get-together", "plan: socialise at the venue" if o.id in g.joined else "memory: gathering")

    def bond_at(self, g: Gathering):
        """Spending time together at a gathering builds ties between the people there."""
        w: SocialSimulation = self.world
        if not g.start <= w.minute <= g.end:
            return
        venue = w.nodes[g.venue]
        here = [r for r in w.residents if not r.indoors and distance(r, venue) <= 10]
        for i, a in enumerate(here):
            for b in here[i + 1:]:
                w.meet(a, b, 0.012)
                w.meet(b, a, 0.012)
                if w.minute - g.start < 4:
                    w.minds[a.id].tie(b.id).shared += 1
                    w.minds[b.id].tie(a.id).shared += 1
            gain = min(a.loneliness, 0.012 * 4)
            a.loneliness -= gain
            a.social += gain
            w.part(a, "social", gain * 8.0)

    def metrics(self) -> dict[str, float]:
        out = super().metrics()
        nan = float("nan")
        found = [i for i in self.items if i["finder"] is not None]
        out.update({
            "items_lost": len(self.items),
            "items_found": len(found),
            "items_returned_share": (sum(i["state"] in ("returned", "returned by police", "at police", "carried") for i in found)
                                     / len(found)) if found else nan,
            "items_kept_share": sum(i["state"] == "kept" for i in found) / len(found) if found else nan,
            "hosted_gatherings": len(self.hosted),
            "unwell_minutes": (sum((i.recovered_at if i.recovered_at is not None else self.world.minute) - i.onset
                                   for i in self.illnesses) / len(self.illnesses)) if self.illnesses else nan,
        })
        return out


class _P:
    __slots__ = ("x", "z")

    def __init__(self, item):
        self.x, self.z = item["x"], item["z"]


__all__ = ["SocialEvents", "SOCIAL_KINDS", "Action", "SEE_RANGE"]
